import { randomBytes } from "node:crypto";
import { gradeOf, worthOf } from "./rockGrade.mjs";

/**
 * The browser's own name for itself, as this server knows it.
 *
 * No sign-in, and nothing about the person is read or stored: an opaque
 * token in an HttpOnly cookie, so a script cannot take it, and one browser's
 * token is never told to another. It is what a claimed rock and a chosen
 * country belong to.
 */
const COOKIE = "jelly_client";

/**
 * Reads a small JSON body. Anything larger than a point is refused.
 *
 * A claim on a handful of rocks is the one body that runs past a point, and
 * it says how much room it needs.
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
 * much longer it is asked for. It used to be a day, and a day is shorter
 * than an analysis: a lab left running overnight belonged to nobody in the
 * morning, because the token that named it was gone.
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
 * `http://localhost`, where Safari drops a secure cookie and the lab never
 * sticks. The tunnel terminates TLS and tells us about it in a header, so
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
 * without a token: a lab opened once a month stays this browser's that way,
 * where a cookie set once would run out on a fixed day whatever its owner
 * did. The value does not change, so what it names does not either.
 */
function cookieFor(request, token) {
  return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/api/shared`
    + `; Max-Age=${COOKIE_MAX_AGE}${overHttps(request) ? "; Secure" : ""}`;
}

/**
 * What the Moon shares between browsers: the rare rocks, the country board
 * and the creatures.
 *
 * Each register is optional. Without one its routes answer 404 and the page
 * plays on alone, which is what a build with no data directory does.
 */
export function createSharedApi(options = {}) {
  const adminToken = options.adminToken ?? process.env.JELLY_ADMIN_TOKEN ?? "";
  /**
   * Who took which rare rock. Without it the Moon is every browser's own.
   */
  const rocks = options.rocks ?? null;
  /** The country board. Without it the Moon keeps no score. */
  const nations = options.nations ?? null;
  /**
   * The Moon's creatures, read off this server's own traffic. Without it
   * the creature route answers 404 and the page draws none.
   */
  const creatures = options.creatures ?? null;
  /**
   * The analysis lab. Without it the page can mine but cannot find out what
   * it has mined, which is why the panel says so rather than guessing.
   */
  const lab = options.lab ?? null;

  /**
   * Whether this is our own page asking, rather than another site.
   *
   * The header is one a form or an image cannot set, so a cross-site request
   * that reaches here at all is refused before it can claim anything.
   */
  /** The lab upgrades the page says it has bought. The register clamps them. */
  function upgradesIn(url) {
    return {
      slots: Number(url.searchParams.get("slots")),
      speed: Number(url.searchParams.get("speed")),
    };
  }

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
       * The rare rocks somebody has already taken.
       *
       * A browser that arrives without a token is given one here, because
       * this page never opened the old jelly room's stream and so has never
       * been handed a cookie.
       */
      if (path === "/api/shared/rocks" && request.method === "GET") {
        if (!rocks) {
          response.writeHead(404, { "cache-control": "no-store" }).end();
          return true;
        }

        const headers = { "content-type": "application/json", "cache-control": "no-store" };
        headers["set-cookie"] = cookieFor(request, readToken(request) ?? freshToken());

        response.writeHead(200, headers)
          .end(JSON.stringify(rocks.since(Number(url.searchParams.get("since")))));
        return true;
      }

      /**
       * A claim on the rare rocks this client has just taken.
       *
       * The answer says which are theirs and which somebody else already
       * has; the page only adds the granted ones to its collection, so two
       * players never hold the same rock. Ids that are not shared at all -
       * plain material - are left out of both lists.
       */
      if (path === "/api/shared/rocks" && request.method === "POST") {
        const token = readToken(request);

        if (!rocks || !token || !sameOrigin(request, "rocks")) {
          response.writeHead(403).end();
          return true;
        }

        readBody(request, 8 * 1024).then((value) => {
          if (!Array.isArray(value?.ids)) {
            response.writeHead(400).end();
            return;
          }

          const reply = rocks.claim(value.ids, token);
          // What the room has just granted is also what this client's country
          // has earned: worked out from the ids, never from a number sent in.
          if (nations) {
            nations.add(token, worthOf(reply.granted));
            // A legendary rock is one in twelve thousand: the room tells everyone.
            for (const id of reply.granted) if (gradeOf(id) === "legendary") nations.found(token);
          }

          response
            .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify(reply));
        });

        return true;
      }

      /**
       * This browser's analysis lab, run forward to now.
       *
       * The upgrades ride in the query, because they are still the page's
       * (`server/lab.mjs` says why) and the register clamps them.
       */
      if (path === "/api/shared/lab" && request.method === "GET") {
        if (!lab) {
          response.writeHead(404, { "cache-control": "no-store" }).end();
          return true;
        }

        const headers = { "content-type": "application/json", "cache-control": "no-store" };
        const token = readToken(request);
        headers["set-cookie"] = cookieFor(request, token ?? freshToken());

        // A browser with no token yet has no lab either; it is given one on
        // the next ask, with the cookie it has just been handed.
        response.writeHead(200, headers).end(JSON.stringify(token
          ? lab.state(token, upgradesIn(url))
          : lab.empty(upgradesIn(url))));
        return true;
      }

      /**
       * Hands the lab what has just come out of the ground.
       *
       * The answer says which ids it took. A full lab takes none, and the
       * page leaves those rocks standing rather than losing them.
       */
      if (path === "/api/shared/lab" && request.method === "POST") {
        const token = readToken(request);

        if (!lab || !token || !sameOrigin(request, "lab")) {
          response.writeHead(403).end();
          return true;
        }

        readBody(request, 8 * 1024).then((value) => {
          if (!Array.isArray(value?.ids)) {
            response.writeHead(400).end();
            return;
          }

          response
            .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify(lab.deposit(token, value.ids, upgradesIn(url))));
        });

        return true;
      }

      /**
       * Collects finished analyses: these ids, or everything that is done.
       *
       * The grade comes back here and nowhere else, worked out from the
       * rock's id by the server. It is handed over once.
       */
      if (path === "/api/shared/lab/collect" && request.method === "POST") {
        const token = readToken(request);

        if (!lab || !token || !sameOrigin(request, "lab")) {
          response.writeHead(403).end();
          return true;
        }

        readBody(request, 8 * 1024).then((value) => {
          const ids = Array.isArray(value?.ids) ? value.ids : [];
          const all = value?.all === true;
          if (!all && ids.length === 0) {
            response.writeHead(400).end();
            return;
          }

          response
            .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify(lab.collect(token, { ids, all }, upgradesIn(url))));
        });

        return true;
      }

      /**
       * Which country this browser mines for, and how the countries stand.
       *
       * The board is small - at most one row a country - so it is sent whole
       * every time, and with it the week it belongs to, when that week ends
       * and how the week before it finished.
       */
      if (path === "/api/shared/nations" && request.method === "GET") {
        if (!nations) {
          response.writeHead(404, { "cache-control": "no-store" }).end();
          return true;
        }

        const token = readToken(request);
        const headers = { "content-type": "application/json", "cache-control": "no-store" };
        headers["set-cookie"] = cookieFor(request, token ?? freshToken());

        // Asking is being here: it is what the miner count on the board means.
        nations.seen(token);
        response.writeHead(200, headers)
          .end(JSON.stringify({
            mine: nations.mineOf(token), board: nations.board(),
            ...nations.current(), last: nations.previous(), finds: nations.told(),
          }));
        return true;
      }

      /**
       * This browser mines for this country from now on.
       *
       * Changing is allowed, and the score stays with the country it was
       * earned for. Anything that is not a country code is refused and the
       * answer gives back the choice that still stands.
       */
      if (path === "/api/shared/nations" && request.method === "POST") {
        const token = readToken(request);

        if (!nations || !token || !sameOrigin(request, "nations")) {
          response.writeHead(403).end();
          return true;
        }

        readBody(request).then((value) => {
          const mine = nations.join(token, value?.code);

          if (!mine) {
            response.writeHead(400).end();
            return;
          }

          response
            .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify({
              mine, board: nations.board(),
              ...nations.current(), last: nations.previous(), finds: nations.told(),
            }));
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

        response
          .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
          .end(JSON.stringify(creatures.since(Number(url.searchParams.get("since")))));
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
