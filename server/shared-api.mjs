import { createHmac, randomBytes } from "node:crypto";
import { clientIpOf } from "./botClass.mjs";

/**
 * The browser's own name for itself, as this server knows it.
 *
 * No sign-in, and nothing about the person is read or stored: an opaque
 * token in an HttpOnly cookie, so a script cannot take it, and one browser's
 * token is never told to another. It is the name this browser's record and
 * its explorer code belong to.
 */
const COOKIE = "jelly_client";

/**
 * Reads a small JSON body. Anything larger than a point is refused.
 *
 * A caller with more to say than that asks for the room it needs.
 */
async function readBody(request, most = 256) {
  let size = 0;
  const chunks = [];

  for await (const chunk of request) {
    size += chunk.length;
    if (size > most) return null;
    chunks.push(chunk);
  }

  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

function readToken(request) {
  const header = request.headers.cookie;
  if (!header) return null;

  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== COOKIE) continue;

    const value = rest.join("=");
    // Only our own shape is accepted, so a hand-written cookie cannot be used
    // to probe for other tokens.
    return /^[A-Za-z0-9_-]{22}$/.test(value) ? value : null;
  }

  return null;
}

/**
 * How long the cookie lives, in seconds.
 *
 * Four hundred days, which is as long as a browser will keep one however
 * much longer it is asked for. It used to be a day, and a day was shorter
 * than the thing it named: what the token stood for belonged to nobody by
 * morning, because the cookie was gone.
 */
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

/** A token for a browser that arrives without one. */
function freshToken() {
  return randomBytes(16).toString("base64url");
}

/**
 * Whether this request reached us over https.
 *
 * `Secure` is right for the deployed Moon and wrong for a hand test over
 * `http://localhost`, where Safari drops a secure cookie and nothing the
 * token names ever sticks. The tunnel terminates TLS and says so in a header, so
 * that header is the real path; the socket is checked for a server that
 * holds its own certificate.
 */
function overHttps(request) {
  if (request.socket?.encrypted === true) return true;
  const told = String(request.headers["x-forwarded-proto"] ?? "");
  return told.split(",")[0].trim().toLowerCase() === "https";
}

/**
 * The cookie to send back, with its full term in front of it again.
 *
 * Sent on every answer that carries one, not only to a browser that arrives
 * without a token: a Moon visited once a month stays this browser's that
 * way, where a cookie set once would run out on a fixed day whatever its
 * owner did. The value does not change, so what it names does not either.
 */
function cookieFor(request, token) {
  return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/api/shared`
    + `; Max-Age=${COOKIE_MAX_AGE}${overHttps(request) ? "; Secure" : ""}`;
}

/*
 * The cookie, the body reader and the limiter below outlive the analysis
 * they were written for (2026-12-15, 1-b). The stones route asks the same
 * three things of them - name this browser, read a small body, hold one
 * browser and one address to a rate - so they stay here rather than being
 * deleted and written again a commit later (로드맵 A절 7의 2단계).
 */

/**
 * A counter that forgets.
 *
 * In memory only, and emptied by a restart. What it holds - which browser
 * tried a code and when - is not something to write down: it is a rate
 * limit, not a record, and the addresses in it are hashed anyway.
 */
function createLimiter(now = () => Date.now()) {
  /** name -> the times it has tried, newest last. */
  const tries = new Map();
  const MOST_NAMES = 10_000;

  return {
    /** Whether this name may try again, counting this try if it may. */
    allow(name, most, overMs) {
      const at = now();
      const had = (tries.get(name) ?? []).filter(when => at - when < overMs);
      if (had.length >= most) { tries.set(name, had); return false; }
      had.push(at);
      tries.set(name, had);
      // A flood of made-up tokens must not become a flood of memory. The
      // table is small and dropping it only forgives tries.
      if (tries.size > MOST_NAMES) {
        for (const [key, when] of tries) if (at - (when.at(-1) ?? 0) >= overMs) tries.delete(key);
        if (tries.size > MOST_NAMES) tries.clear();
      }
      return true;
    },
  };
}

/**
 * What this server holds for the page: the creatures, each browser's own
 * record, and the analysis that says what a rock was.
 *
 * Nothing here is shared between browsers any more (2026-12-14, 5단계): the
 * country board and the register of who took which rare rock are both gone,
 * and a rock belongs to whoever mined it. Each register is optional. Without
 * one its routes answer 404 and the page plays on alone, which is what a
 * build with no data directory does.
 */
export function createSharedApi(options = {}) {
  const adminToken = options.adminToken ?? process.env.JELLY_ADMIN_TOKEN ?? "";
  /**
   * The Moon's creatures, read off this server's own traffic. Without it
   * the creature route answers 404 and the page draws none.
   */
  const creatures = options.creatures ?? null;
  /**
   * The stones. Without it a visit has nowhere of its own to begin and
   * nothing at its feet, and the page says so rather than inventing a place.
   */
  const stones = options.stones ?? null;

  /**
   * How many codes have been tried, by browser and by address.
   *
   * The address is kept only as a keyed hash and only in memory, the way the
   * creatures' register keeps the one it recognises a robot by.
   */
  const limiter = options.limiter ?? createLimiter();
  const addressSecret = randomBytes(32).toString("hex");
  function addressOf(request) {
    return createHmac("sha256", addressSecret).update(clientIpOf(request)).digest("base64url").slice(0, 20);
  }

  /**
   * Whether this is our own page asking, rather than another site.
   *
   * The header is one a form or an image cannot set, so a cross-site request
   * that reaches here at all is refused before it can change anything.
   */
  function sameOrigin(request, action) {
    return request.headers["x-jelly-action"] === action
      && request.headers["sec-fetch-site"] !== "cross-site";
  }

  return {
    handle(request, response) {
      const url = new URL(request.url ?? "/", "http://localhost");
      const path = url.pathname;
      if (!path.startsWith("/api/shared/")) return false;

      /**
       * Where this visit is, and the stones it can see.
       *
       * The place is the server's to give: the page does not choose where it
       * lands, and `lat`·`lon` in the query say only **where it is looking**,
       * for cutting the first answer down to what is near (로드맵 A절 6-나).
       * A browser that arrives without a cookie is given one in this answer,
       * and its place and its stone come back in the same one.
       *
       * Crawlers and other sites are answered without a visit: a stone is
       * placed for somebody looking at the Moon, and `x-jelly-action` is a
       * header neither of those can set.
       */
      if (path === "/api/shared/stones/map" && request.method === "GET") {
        if (!stones) {
          response.writeHead(404, { "cache-control": "no-store" }).end();
          return true;
        }
        creatures?.advance();
        response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
          .end(JSON.stringify(stones.map()));
        return true;
      }

      if (path === "/api/shared/stones" && request.method === "GET") {
        if (!stones) {
          response.writeHead(404, { "cache-control": "no-store" }).end();
          return true;
        }

        const token = readToken(request);
        const headers = { "content-type": "application/json", "cache-control": "no-store" };
        headers["set-cookie"] = cookieFor(request, token ?? freshToken());

        const since = Number(url.searchParams.get("since"));
        // Asked for, or not at all. `Number(null)` is 0, which would read as
        // "looking at the Atlantic" and cut every stone past 1,200km of it.
        const lat = Number(url.searchParams.get("lat") ?? NaN);
        const lon = Number(url.searchParams.get("lon") ?? NaN);
        const view = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
        // A browser with no token yet has no visit either; it is given one on
        // the next ask, with the cookie it has just been handed.
        creatures?.advance();
        const here = token && sameOrigin(request, "stones")
          ? stones.visit(token, addressOf(request))
          : null;
        const snapshot = stones.since(since, view);
        // A visit can put the browser anywhere, so its stone must travel with here
        // even when that place is outside the requested circle (or row cap).
        const own = here?.stone ? stones.peek(here.stone) : null;
        if (own && !snapshot.stones.some(one => one.n === own.n)) {
          snapshot.stones.push({ n: own.n, lat: own.lat, lon: own.lon, at: own.at });
        }
        response.writeHead(200, headers)
          .end(JSON.stringify({ ...snapshot, here, left: stones.leftFor(token ?? "") }));
        return true;
      }

      /**
       * A stone this visit puts down where it is standing.
       *
       * The one place the page says where something goes. It has to: half an
       * hour of walking happens in the browser and the server never hears a
       * step of it. The coordinate is therefore taken on trust and the
       * **count** is what is enforced - three to a visit (`MOST_PLACED`),
       * and a browser with no visit places nothing at all. Numbers, not
       * coordinates, are what a flood would be made of.
       *
       * `x-jelly-action` keeps another site and a crawler out, as the GET
       * does, and the rate limit keeps a held key from becoming a thousand
       * refused calls a second.
       */
      if (path === "/api/shared/stones" && request.method === "POST") {
        if (!stones) {
          response.writeHead(404, { "cache-control": "no-store" }).end();
          return true;
        }
        const token = readToken(request);
        if (!token || !sameOrigin(request, "stones")) {
          response.writeHead(403, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify({ stone: null, left: 0, why: "nobody" }));
          return true;
        }
        if (!limiter.allow(`place:${token}`, 12, 60_000)) {
          response.writeHead(429, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify({ stone: null, left: stones.leftFor(token), why: "soon" }));
          return true;
        }
        readBody(request).then(value => {
          const put = stones.place(token, value ?? {});
          response.writeHead(put.stone ? 201 : 409,
            { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify(put));
        }).catch(() => {
          response.writeHead(400, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify({ stone: null, left: stones.leftFor(token), why: "nowhere" }));
        });
        return true;
      }

      /**
       * The creatures standing on the Moon, as the register knows them.
       *
       * `since` is the revision the page already holds, so a page that has
       * been open an hour is sent what changed rather than the hundred. The
       * answer carries the server's own clock with it: every creature's
       * position is worked out from it, and a browser's clock cannot be
       * trusted to agree with anyone else's.
       *
       * Read-only, and nobody's secret. What is left out is the identifier a
       * robot is recognised by and the address it came from - neither ever
       * leaves this process.
       */
      if (path === "/api/shared/creatures" && request.method === "GET") {
        if (!creatures) {
          response.writeHead(404, { "cache-control": "no-store" }).end();
          return true;
        }

        // Where the page is looking, when it says: the answer is then what
        // is near that place rather than every creature there has ever been.
        // `?? NaN` rather than the bare value, because `Number(null)` is 0
        // and a page that sent no view would read as looking at 0°, 0°.
        const lat = Number(url.searchParams.get("lat") ?? NaN);
        const lon = Number(url.searchParams.get("lon") ?? NaN);
        const within = Number(url.searchParams.get("within") ?? NaN);
        const view = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, within } : null;
        response
          .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
          .end(JSON.stringify(creatures.since(Number(url.searchParams.get("since")), view)));
        return true;
      }

      /**
       * Hatches a creature from a request this server never had.
       *
       * For whoever runs the Moon, and for nobody else: the whole point of
       * the register is that a creature is evidence of a real crawler, so
       * there is no public way in. It exists because the alternative way to
       * test the pipeline is to wait for Googlebot.
       *
       * A made-up request cannot be confirmed by DNS unless the address
       * given really is the service's, so what it hatches is an unknown
       * robot - which is the honest outcome.
       *
       * `lat` and `lon` put it where the caller asks, which is the only way
       * to watch a creature being born: a real one goes anywhere on the
       * Moon, and the odds of that being within sight of somebody are about
       * three in a hundred.
       */
      if (path === "/api/shared/creatures" && request.method === "POST") {
        if (!creatures || !adminToken || request.headers["x-jelly-admin"] !== adminToken) {
          response.writeHead(403).end();
          return true;
        }

        readBody(request, 2 * 1024).then(async (value) => {
          if (typeof value?.userAgent !== "string") {
            response.writeHead(400).end();
            return;
          }
          creatures.hatch({
            userAgent: value.userAgent,
            ip: value.ip,
            path: value.path,
            lat: value.lat,
            lon: value.lon,
          });
          await creatures.flush();
          response
            .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify(creatures.all()));
        });

        return true;
      }

      response.writeHead(404).end();
      return true;
    },
    /**
     * Nothing to let go of.
     *
     * The registers are closed by whoever made them, and this API holds no
     * connection of its own. It is kept so a host can close the API without
     * knowing which of those two is true.
     */
    close() {},
  };
}
