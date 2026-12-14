import { randomBytes } from "node:crypto";
import { WebSocketServer } from "ws";
import { gradeOf, worthOf } from "./rockGrade.mjs";

const COOKIE = "jelly_client";
/** Where a client opens a socket, which carries snapshots as bytes. */
const SOCKET_PATH = "/api/shared/socket";
/** As many watchers as the room allows, whichever transport they arrive on. */
const MAX_CLIENTS = 32;
/** A socket holding more than this is not sent another snapshot this tick. */
const SOCKET_BACKLOG = 256 * 1024;
/**
 * One message in four carries the whole of what a client can see; the other
 * three carry only what is near it. At 20 messages a second that is the far
 * ring at 5Hz, which is also when a jelly that has gone away stops being
 * drawn. A room with no far ring sends complete messages throughout.
 */
const FULL_EVERY = 4;
/** A client that has been gone this long loses the jelly it was holding. */
/**
 * How long a client may be idle before the room lets its jellies go.
 *
 * Five minutes of sending nothing at all - no push, no jump, no pull, no
 * change of room. A browser that is watching still sends nothing, which is
 * the point: a room full of jellies belonging to tabs nobody is at is a room
 * with nowhere to stand. Coming back means connecting again.
 */
const ABANDON_MS = 5 * 60_000;
/** A blocked socket may recover; disconnect only when it has not drained for this long. */
const DRAIN_TIMEOUT_MS = 10_000;

/** How often personal records are brought up to date. */
const SAMPLE_MS = 5_000;

/** How long a client may say nothing before its time stops being counted. */
const AWAY_MS = 15_000;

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

/**
 * The name of one pull, from the click to the release.
 *
 * Only our own client sends it, and its shape is fixed, so anything else is
 * a client that should be fixed rather than guessed at.
 */
function asDrag(value) {
  if (value === undefined || value === null) return undefined;
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(value) ? value : null;
}

function asPoint(value) {
  if (!value) return null;
  const { x, y, z } = value;
  if (![x, y, z].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  return { x, y, z };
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
 * SSE transport for the single prototype room.
 *
 * A client is recognised by an opaque token the server issues in a cookie:
 * no sign-in, and nothing about the person is read or stored. The cookie is
 * HttpOnly, so a script cannot take it; clients learn only their own owner
 * number, and tokens are never broadcast.
 */
export function createSharedApi(world, options = {}) {
  const adminToken = options.adminToken ?? process.env.JELLY_ADMIN_TOKEN ?? "";
  /** How long a silent client is kept. Shortened by tests; never in service. */
  const abandonMs = options.abandonMs ?? ABANDON_MS;
  /**
   * Turns a snapshot into bytes. Without it there is nothing to put on a
   * socket, so the upgrade is refused and clients stay on the event stream:
   * a build that cannot encode is better off serving text than nothing.
   */
  const encode = options.encodeSnapshot ?? null;
  /**
   * Where personal records are kept, if this room keeps any.
   *
   * Without one the room is what it was: everybody is anonymous, and the
   * `/api/shared/me` routes say there is nobody.
   */
  const players = options.players ?? null;
  /**
   * Who took which rare rock, if this room shares them.
   *
   * Without one the Moon is every browser's own: common rocks always were,
   * and the rare ones stay that way too, which is what a build with no
   * register can honestly promise.
   */
  const rocks = options.rocks ?? null;
  /**
   * The country board, if this room keeps score between countries.
   *
   * Without one nobody is from anywhere and `/api/shared/nations` says there
   * is no board, which is what a build with no register can honestly say.
   */
  const nations = options.nations ?? null;
  /**
   * The Moon's creatures, if this build watches its own traffic for robots.
   *
   * Without one `/api/shared/creatures` says there are none, and the page
   * draws nothing: a build that is not reading its requests has no honest
   * way to show a crawler as a living thing.
   */
  const creatures = options.creatures ?? null;
  const sockets = new Set();
  /** The cookie to hand back on a handshake that is issuing a new token. */
  const freshToken = new Map();
  const wss = encode ? new WebSocketServer({ noServer: true }) : null;
  const clients = new Set();
  /** Which client holds which token, so each is sent the part of the world it is in. */
  const tokenByClient = new Map();
  /** When a client's socket first refused more data, so a stall can be told from a pause. */
  const blockedSince = new Map();
  /** Which token each socket holds, the same question as for a stream client. */
  const tokenBySocket = new Map();
  const lastSeen = new Map();
  /** Which player id each token has claimed, for as long as it is connected. */
  const idByToken = new Map();
  /**
   * Tokens whose id was claimed from somewhere else.
   *
   * They are out until they say who they are again. Kept because the page
   * that lost does not find out at once - it finds out when it next asks
   * who it is - and in the meantime it would notice its jelly was gone and
   * ask for another, which is a second jelly in the room for one player
   * (the user's report).
   */
  const pushedOut = new Set();
  /**
   * What was already counted for each token: when its time was last added
   * up, and how many morsels its jellies had taken by then.
   */
  const countedByToken = new Map();
  let previous = performance.now();
  let sampled = performance.now();
  let tick = 0;

  const timer = setInterval(() => {
    const now = performance.now();

    // Which part of the world each client is in. Clients in the same cell
    // share one payload, so the work of encoding does not grow with the
    // number of people watching, and the parts of the world nobody is in are
    // not stepped at all.
    const cellByClient = new Map();
    for (const client of clients) {
      cellByClient.set(client, world.cellKeyOf(tokenByClient.get(client) ?? ""));
    }
    for (const socket of sockets) {
      cellByClient.set(socket, world.cellKeyOf(tokenBySocket.get(socket) ?? ""));
    }

    world.setWatchedCells?.(cellByClient.values());
    world.advance(Math.min((now - previous) / 1000, 0.1));
    previous = now;

    const whole = tick++ % FULL_EVERY === 0;
    const snapshots = world.snapshotsByCell(cellByClient.values(), !whole);
    // A cell is turned into a message once, and only into the forms somebody
    // in it is actually waiting for.
    const text = new Map();
    const bytes = new Map();
    const asText = (key) => {
      if (!text.has(key)) text.set(key, `data: ${JSON.stringify(snapshots.get(key))}\n\n`);
      return text.get(key);
    };
    const asBytes = (key) => {
      if (!bytes.has(key)) bytes.set(key, encode(snapshots.get(key)));
      return bytes.get(key);
    };

    for (const client of clients) {
      const blockedAt = blockedSince.get(client);
      if (blockedAt !== undefined) {
        // A false write means the current frame WAS accepted, but more should
        // wait. Keeping no backlog is the point: once the socket drains, the
        // next tick sends only the newest snapshot.
        if (now - blockedAt > DRAIN_TIMEOUT_MS) client.destroy();
        continue;
      }

      const key = cellByClient.get(client);
      if (snapshots.has(key)) send(client, asText(key), now);
    }

    for (const socket of sockets) {
      if (socket.readyState !== socket.OPEN) continue;

      // Same rule as the event stream: no backlog. A socket that is behind is
      // skipped rather than queued, and is sent the newest snapshot once it
      // has caught up.
      if (socket.bufferedAmount > SOCKET_BACKLOG) {
        const blockedAt = blockedSince.get(socket) ?? now;
        blockedSince.set(socket, blockedAt);
        if (now - blockedAt > DRAIN_TIMEOUT_MS) socket.terminate();
        continue;
      }

      blockedSince.delete(socket);
      const key = cellByClient.get(socket);
      if (snapshots.has(key)) socket.send(asBytes(key));
    }

    // A client that has sent nothing for five minutes is let go of
    // entirely: its hold, its view and its jellies. The room would
    // otherwise fill up with jellies belonging to nobody who is there.
    if (players && now - sampled >= SAMPLE_MS) {
      const since = (now - sampled) / 1000;
      sampled = now;

      for (const [token, id] of idByToken) {
        // Time only for a client that is actually here. A page left open in
        // a background tab stops reporting, and its jellies are let go; the
        // hours it sat there are not hours anybody played.
        const here = now - (lastSeen.get(token) ?? 0) < AWAY_MS;
        const counted = countedByToken.get(token) ?? { fed: 0 };
        const fed = world.fedBy?.(token) ?? 0;

        // A jelly that goes takes its tally with it, so a smaller number
        // than last time is a new jelly rather than morsels given back.
        const morselsMore = fed >= counted.fed ? fed - counted.fed : fed;
        counted.fed = fed;
        countedByToken.set(token, counted);

        const place = world.whereIsJelly?.(token) ?? null;
        const been = world.visitedPage?.(token, 0, 1) ?? null;

        players.record(id, {
          secondsMore: here ? since : 0,
          morselsMore,
          at: place,
          code: been?.rooms?.[0]?.code,
          rooms: been?.total,
        });
      }
    }

    for (const [token, seen] of lastSeen) {
      if (now - seen < abandonMs) continue;
      lastSeen.delete(token);
      idByToken.delete(token);
      countedByToken.delete(token);
      pushedOut.delete(token);
      world.endGrab(token);
      // Everything of theirs, the purse included: this client is not coming
      // back without connecting again.
      if (world.forget) world.forget(token);
      else { world.clearView?.(token); world.removeJellies(token); }
    }
  }, 50);
  timer.unref();

  function sameOrigin(request, action) {
    return request.headers["x-jelly-action"] === action
      && request.headers["sec-fetch-site"] !== "cross-site";
  }

  function send(response, message, now = performance.now()) {
    if (!response.write(message)) blockedSince.set(response, now);
  }

  function touch(token) {
    lastSeen.set(token, performance.now());
  }

  // A handshake has no place for a response header of our own, so the cookie
  // for a client that arrives without one is added here, on the way out.
  wss?.on("headers", (headers, request) => {
    const token = freshToken.get(request);
    if (token === undefined) return;
    headers.push(
      `Set-Cookie: ${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/api/shared; Max-Age=86400`,
    );
  });

  return {
    handle(request, response) {
      const url = new URL(request.url ?? "/", "http://localhost");
      const path = url.pathname;
      if (!path.startsWith("/api/shared/")) return false;

      if (path === "/api/shared/events" && request.method === "GET") {
        if (clients.size + sockets.size >= MAX_CLIENTS) {
          response.writeHead(503).end();
          return true;
        }

        let token = readToken(request);
        const headers = {
          "content-type": "text/event-stream",
          "cache-control": "no-store, no-transform",
          "connection": "keep-alive",
          "x-accel-buffering": "no",
        };

        if (!token) {
          token = randomBytes(16).toString("base64url");
          // HttpOnly so no script can read or lend it; Strict so another site
          // cannot act as this client.
          headers["set-cookie"] =
            `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/api/shared; Max-Age=86400`;
        }

        touch(token);
        response.writeHead(200, headers);
        clients.add(response);
        tokenByClient.set(response, token);
        response.on("drain", () => blockedSince.delete(response));
        response.on("close", () => {
          clients.delete(response);
          tokenByClient.delete(response);
          blockedSince.delete(response);
        });
        // Only this client is told its own number, and only the part of the
        // world it is standing in.
        const first = world.snapshot(world.ownerNumber(token), world.cellKeyOf(token));
        send(response, `retry: 1000\ndata: ${JSON.stringify(first)}\n\n`);
        return true;
      }

      /**
       * How many rooms the world is made of, for anybody checking on it.
       *
       * Read-only and nobody's secret: the alternative is counting walls on
       * screen, which cannot tell a room somebody has been to from floor
       * nobody has walked on yet.
       */
      if (path === "/api/shared/rooms" && request.method === "GET") {
        const body = JSON.stringify({
          rooms: world.roomCount ?? null,
          halfExtent: world.snapshot()?.halfExtent ?? null,
          jellies: world.jellyCount ?? null,
        });

        response
          .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
          .end(body);
        return true;
      }

      if (path === "/api/shared/jelly") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "jelly")) {
          response.writeHead(403).end();
          return true;
        }

        touch(token);

        if (request.method === "POST") {
          // Not for a page whose id was taken by somebody else: it has no
          // business putting a jelly back in the room under an id that is
          // not its own any more. It may again as soon as it says who it is.
          if (pushedOut.has(token)) {
            response
              .writeHead(409, { "content-type": "application/json", "cache-control": "no-store" })
              .end(JSON.stringify({ why: "taken" }));
            return true;
          }

          const added = world.addJelly(token);

          if (added) {
            response.writeHead(204, { "cache-control": "no-store" }).end();
            return true;
          }

          // Why it was no, because the page answers the two differently. A
          // client that already has a jelly is the usual no: a page that has
          // just reloaded asks before its first snapshot has told it what it
          // owns, and that is nothing to put on the screen. A room with
          // nowhere left to stand is the one worth saying out loud.
          const yours = (world.countOwnedBy?.(token) ?? 0) > 0;
          response
            .writeHead(409, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify({ why: yours ? "yours" : "full" }));
          return true;
        }

        if (request.method === "DELETE") {
          const removed = world.removeJellies(token);
          response.writeHead(removed > 0 ? 204 : 404, { "cache-control": "no-store" }).end();
          return true;
        }

        response.writeHead(405).end();
        return true;
      }

      if (path === "/api/shared/color" && request.method === "POST") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "color")) {
          response.writeHead(403).end();
          return true;
        }

        touch(token);

        readBody(request).then((value) => {
          const color = value?.color;

          if (typeof color !== "number") {
            response.writeHead(400).end();
            return;
          }

          const painted = world.setColor(token, color);

          // Theirs from now on. A new connection is a new owner number, and
          // the colour that follows an owner number is a different colour
          // every visit (the user's report); a colour on the record is the
          // same one tomorrow.
          const id = players ? idByToken.get(token) : undefined;
          if (painted && id) players.record(id, { color });
          response.writeHead(painted ? 204 : 409, { "cache-control": "no-store" }).end();
        });

        return true;
      }

      /**
       * Jumps the jelly this client is moving.
       *
       * Nothing to say but who is asking: which jelly, how high and whether
       * it is standing on anything are all the room's to decide.
       */
      if (path === "/api/shared/jump" && request.method === "POST") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "jump")) {
          response.writeHead(403).end();
          return true;
        }

        touch(token);
        // A jelly already in the air is refused, so a held key is answered
        // with 409 rather than lifting it again.
        const jumped = world.jump?.(token) ?? false;
        response.writeHead(jumped ? 204 : 409, { "cache-control": "no-store" }).end();
        return true;
      }

      /**
       * Where this client's two dials stand, and how far they go.
       *
       * The route kept the purse's name when the coins went. It belongs to
       * one client, and cell payloads are shared by everyone standing in a
       * cell, so this is asked for rather than sent:
       * a few bytes on its own channel instead of a payload per person.
       *
       * Deliberately does not count as activity. A page polling this would
       * otherwise keep a client alive for ever, and the five minutes is
       * about whether anybody is there.
       */
      if (path === "/api/shared/wallet" && request.method === "GET") {
        const token = readToken(request);
        const wallet = token && world.wallet
          ? world.wallet(token)
          : { speedSteps: 0, speedUsing: 0, size: 1, sizeLimit: 1, form: "jelly" };

        response
          .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
          .end(JSON.stringify(wallet));
        return true;
      }

      /**
       * Where this client's own jelly is.
       *
       * For a page that has lost it: a thrown jelly can outrun the view
       * report and end up in a room this client is not being sent, and then
       * nothing on screen knows where it went. Asked for rather than sent,
       * like the wallet, and it does not count as activity.
       */
      if (path === "/api/shared/mine" && request.method === "GET") {
        const token = readToken(request);
        const place = token && world.whereIsJelly ? world.whereIsJelly(token) : null;

        response
          .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
          .end(JSON.stringify(place ?? {}));
        return true;
      }

      /**
       * Which rare rocks are already somebody's, and where a pile is standing.
       *
       * The whole register at first asking, then only what has changed since
       * the version a client names - the Moon holds about 11,700 rare rocks,
       * so even everything is a small answer. Common rocks are not in it:
       * nobody competes for plain material.
       *
       * A browser that arrives without a token is given one here, because
       * this page never opens the jelly room's stream and so has never been
       * handed a cookie. It does not count as being present in that room.
       */
      if (path === "/api/shared/rocks" && request.method === "GET") {
        if (!rocks) {
          response.writeHead(404, { "cache-control": "no-store" }).end();
          return true;
        }

        const headers = { "content-type": "application/json", "cache-control": "no-store" };
        if (!readToken(request)) {
          headers["set-cookie"] =
            `${COOKIE}=${randomBytes(16).toString("base64url")}; HttpOnly; SameSite=Strict; Path=/api/shared; Max-Age=86400`;
        }

        response.writeHead(200, headers).end(JSON.stringify(rocks.since(Number(url.searchParams.get("since")))));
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
       * Which country this browser mines for, and how the countries stand.
       *
       * The board is small - at most one row a country - so it is sent whole
       * every time, and with it the week it belongs to, when that week ends
       * and how the week before it finished. A browser that arrives without a token is given one here,
       * the same as the rock register does, because the mining page never
       * opens the jelly room's stream.
       */
      if (path === "/api/shared/nations" && request.method === "GET") {
        if (!nations) {
          response.writeHead(404, { "cache-control": "no-store" }).end();
          return true;
        }

        const token = readToken(request);
        const headers = { "content-type": "application/json", "cache-control": "no-store" };
        if (!token) {
          headers["set-cookie"] =
            `${COOKIE}=${randomBytes(16).toString("base64url")}; HttpOnly; SameSite=Strict; Path=/api/shared; Max-Age=86400`;
        }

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
       * Who this client says they are, and what the room remembers of them.
       *
       * An id, no password: whoever types an id gets that id's records, and
       * the page says as much before anybody picks one. This is a room for
       * walking jellies around, and what is kept is a count of tunes and
       * minutes - there is nothing here worth a login, and asking for one
       * would cost more players than it would protect records.
       *
       * The page holds the id itself (the browser keeps it) and claims it
       * again on every visit, because the cookie that identifies a client
       * to the room lasts a day and a player does not.
       */
      if (path === "/api/shared/me") {
        const token = readToken(request);

        if (request.method === "GET") {
          const id = token ? idByToken.get(token) : undefined;
          const player = players && id ? players.read(id) : null;

          response
            .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify({
              keeps: Boolean(players),
              player,
              // Said rather than left to be worked out: a page with no
              // player might never have had one.
              taken: Boolean(token && pushedOut.has(token)),
              // How many players like each tune. Part of this answer rather
              // than a route of its own: the page asks for it at the same
              // moments and for the same panel.
              likes: players ? players.likes() : {},
            }));
          return true;
        }

        if (request.method === "DELETE") {
          // Putting the id down. Nothing stored goes: the records are the
          // id's, and the id can be claimed again.
          if (token) {
            idByToken.delete(token);
            countedByToken.delete(token);
            world.setName?.(token, "");
          }

          response.writeHead(204, { "cache-control": "no-store" }).end();
          return true;
        }

        if (request.method !== "POST") {
          response.writeHead(405).end();
          return true;
        }

        if (!token || !sameOrigin(request, "me")) {
          response.writeHead(403).end();
          return true;
        }

        if (!players) {
          response.writeHead(503, { "cache-control": "no-store" }).end();
          return true;
        }

        touch(token);

        readBody(request).then((value) => {
          // One id, one jelly: the same id claimed from two places put two
          // jellies in the room under one name, both writing one record
          // (the user's report). The last place to claim it has it, and
          // whoever held it before is thrown out (the user's call) - which
          // is also what a player on a new device wants, rather than being
          // locked out of their own id by a page they have walked away
          // from. The id a row is stored under is read first, so the
          // comparison is against ids as they are stored.
          const already = players.read(value?.id)?.id ?? null;

          if (already !== null) {
            for (const [other, id] of [...idByToken]) {
              if (id !== already || other === token) continue;

              // Everything of theirs that stands on this id: the binding,
              // the name over their jellies, and the jellies. The page
              // itself finds out when it next asks who it is - it is told
              // nobody, and says so.
              idByToken.delete(other);
              countedByToken.delete(other);
              pushedOut.add(other);
              world.setName?.(other, "");
              world.removeJellies(other);
            }
          }

          const player = players.claim(value?.id);

          if (!player) {
            response.writeHead(400).end();
            return;
          }

          idByToken.set(token, player.id);
          // Back in: whoever says who they are may have a jelly again.
          pushedOut.delete(token);
          // The name is drawn over their jellies, so the room has to know
          // it: records are kept out here, and the room is told.
          world.setName?.(token, player.name);
          // Count from here: whatever this client's jellies had eaten before
          // it said who it was belongs to nobody.
          countedByToken.set(token, { fed: world.fedBy?.(token) ?? 0 });

          // Back where they left off. The view goes first because that is
          // what decides where a new jelly lands, and the jelly is put down
          // here rather than waiting for the page to ask: the page asks on
          // arrival, and by the time it hears this it may already have one
          // somewhere else entirely.
          let back = null;
          if (player.at && (world.countOwnedBy?.(token) ?? 0) === 0) {
            if (world.setView(token, player.at) && world.addJelly(token)) back = player.at;
          }

          // Their own colour, where the jelly to paint is already standing.
          // The page paints it as well, for the jelly it asks for itself.
          if (player.color !== null && player.color !== undefined) {
            world.setColor(token, player.color);
          }

          // And what they are made of, before the first snapshot goes out:
          // arriving as jelly and turning to a blob a moment later would be
          // seen by everybody in the room.
          if (player.form === "blob") world.setForm?.(token, "blob");

          response
            .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify({ keeps: true, player, back, likes: players.likes() }));
        });

        return true;
      }

      /** Renames this client's player. The id stays; the name is theirs. */
      if (path === "/api/shared/name" && request.method === "POST") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "name")) {
          response.writeHead(403).end();
          return true;
        }

        const id = players ? idByToken.get(token) : undefined;

        if (!id) {
          // 409 rather than 403: the asking was allowed, there is just
          // nobody to rename until this client has claimed an id.
          response.writeHead(409, { "cache-control": "no-store" }).end();
          return true;
        }

        touch(token);

        readBody(request).then((value) => {
          const player = players.rename(id, value?.name);

          if (!player) {
            response.writeHead(400).end();
            return;
          }

          world.setName?.(token, player.name);

          response
            .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify({ keeps: true, player }));
        });

        return true;
      }

      /**
       * 좋아요와 즐겨찾기: 한 곡에 대한 이 플레이어의 표시.
       *
       * A heart is counted across everybody, so the list can say which
       * tunes a room likes; a star is this player's own shelf and nobody
       * counts it. Both are sent as what the mark should become rather than
       * as "toggle", so two tabs pressing the same heart do not land on the
       * opposite answer from the one that is drawn.
       */
      if (path === "/api/shared/tune" && request.method === "POST") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "tune")) {
          response.writeHead(403).end();
          return true;
        }

        const id = players ? idByToken.get(token) : undefined;

        if (!id) {
          // Nobody to mark it for until this client has claimed an id.
          response.writeHead(409, { "cache-control": "no-store" }).end();
          return true;
        }

        touch(token);

        readBody(request).then((value) => {
          const tune = value?.tune;
          const what = value?.what;
          const want = value?.want;

          if (typeof tune !== "string" || (what !== "liked" && what !== "starred")
            || typeof want !== "boolean") {
            response.writeHead(400).end();
            return;
          }

          // A tune the room does not know is not stored. Its own list is
          // the only thing that says what a tune's name is, and a record
          // full of names nobody can play is a record of typing mistakes.
          if (world.knowsTest && !world.knowsTest(tune)) {
            response.writeHead(404).end();
            return;
          }

          const player = players.mark(id, tune, what, want);

          if (!player) {
            response.writeHead(400).end();
            return;
          }

          response
            .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify({ keeps: true, player, likes: players.likes() }));
        });

        return true;
      }

      /**
       * A page of the rooms this client has been in, newest first.
       *
       * A page rather than the whole list: the cap is five hundred rooms,
       * and the panel reads it by scrolling. Like the wallet, this is asked
       * for rather than sent (a cell payload is shared by everyone standing
       * in it) and does not count as activity.
       */
      if (path === "/api/shared/visited" && request.method === "GET") {
        const token = readToken(request);
        const from = Number(url.searchParams.get("from") ?? 0);
        const count = Number(url.searchParams.get("count") ?? 20);
        const page = token && world.visitedPage
          ? world.visitedPage(token, Number.isFinite(from) ? from : 0, Number.isFinite(count) ? count : 20)
          : { rooms: [], total: 0 };

        response
          .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
          .end(JSON.stringify(page));
        return true;
      }

      /**
       * Sets this client's speed or size, anywhere the room allows.
       *
       * Nothing is earned or spent in this room, so this is the whole of
       * it - but it changes the world, so it is checked for origin and
       * counts as activity like a push does.
       */
      if (path === "/api/shared/dial" && request.method === "POST") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "dial")) {
          response.writeHead(403).end();
          return true;
        }

        touch(token);

        readBody(request).then((value) => {
          const what = value?.what;
          const to = value?.to;
          // Two of the three dials are numbers and the third is a shape, so
          // what counts as a value depends on which dial is being turned.
          const number = typeof to === "number" && Number.isFinite(to);
          const form = to === "jelly" || to === "blob";

          if (
            (what === "form" && !form)
            || ((what === "size" || what === "speed") && !number)
            || (what !== "form" && what !== "size" && what !== "speed")
          ) {
            response.writeHead(400).end();
            return;
          }

          const set = what === "speed"
            ? world.setSpeed?.(token, to) ?? false
            : what === "form"
              ? world.setForm?.(token, to) ?? false
              : world.setSize?.(token, to) ?? false;

          // Theirs to come back to, like their colour.
          if (set && what === "form") {
            const id = idByToken.get(token);
            if (id) players?.record(id, { form: to });
          }

          // 409 for a client with no jelly to resize: the room knows, and
          // the page asks it again either way.
          response.writeHead(set ? 204 : 409, { "cache-control": "no-store" }).end();
        });

        return true;
      }

      /**
       * Takes this client's jelly to a room by its code.
       *
       * A real request like a push: it changes the world, so it counts as
       * activity and is checked for origin.
       */
      if (path === "/api/shared/go" && request.method === "POST") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "go")) {
          response.writeHead(403).end();
          return true;
        }

        touch(token);

        readBody(request).then((value) => {
          const code = value?.code;

          if (typeof code !== "string" || !/^[A-Z0-9]{5}$/.test(code)) {
            response.writeHead(400).end();
            return;
          }

          // 409 covers every reason the room can refuse - no such room,
          // never been there, nowhere free to stand - because the page's
          // answer is the same: ask the room again.
          const went = world.goTo?.(token, code) ?? false;
          response.writeHead(went ? 204 : 409, { "cache-control": "no-store" }).end();
        });

        return true;
      }

      /** Which of this client's jellies it is moving. */
      if (path === "/api/shared/choose" && request.method === "POST") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "choose")) {
          response.writeHead(403).end();
          return true;
        }

        touch(token);

        readBody(request).then((value) => {
          const id = value?.id;

          if (typeof id !== "string" || id.length === 0 || id.length > 64) {
            response.writeHead(400).end();
            return;
          }

          const chose = world.choose?.(token, id) ?? false;
          response.writeHead(chose ? 204 : 409, { "cache-control": "no-store" }).end();
        });

        return true;
      }

      if (path === "/api/shared/seed-room" && request.method === "POST") {
        const token = readToken(request);
        if (!token || !sameOrigin(request, "seed-room")) {
          response.writeHead(403).end();
          return true;
        }
        touch(token);
        readBody(request).then((value) => {
          const key = value?.key;
          if (key !== null && (typeof key !== "string" || !/^\d+:\d+$/.test(key))) {
            response.writeHead(400).end();
            return;
          }
          response.writeHead(world.setSeedRoom?.(token, key) ? 204 : 409,
            { "cache-control": "no-store" }).end();
        });
        return true;
      }

      if (path === "/api/shared/rest" && request.method === "POST") {
        const token = readToken(request);
        if (!token || !sameOrigin(request, "rest")) {
          response.writeHead(403).end();
          return true;
        }
        touch(token);
        response.writeHead(world.rest?.(token) ? 204 : 409, { "cache-control": "no-store" }).end();
        return true;
      }

      if (path === "/api/shared/push" && request.method === "POST") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "push")) {
          response.writeHead(403).end();
          return true;
        }

        touch(token);

        readBody(request).then((value) => {
          const x = value?.x;
          const z = value?.z;

          if (typeof x !== "number" || typeof z !== "number") {
            response.writeHead(400).end();
            return;
          }

          const pushed = world.push(token, x, z);
          response.writeHead(pushed ? 204 : 409, { "cache-control": "no-store" }).end();
        });

        return true;
      }

      /**
       * Where this client is looking.
       *
       * A watcher is not its jelly. Somebody may take their view to another
       * part of the world and leave their jelly behind, and then this is the
       * only way the room knows which region to send them - and which
       * regions to keep stepping.
       */
      if (path === "/api/shared/view" && request.method === "POST") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "view")) {
          response.writeHead(403).end();
          return true;
        }

        touch(token);

        readBody(request).then((value) => {
          const x = value?.x;
          const y = value?.y;
          const z = value?.z;

          if (typeof x !== "number" || typeof z !== "number") {
            response.writeHead(400).end();
            return;
          }
          // The floor is a ball, so which way a camera lies from the Moon's
          // centre is the whole of where it is looking: all three coordinates
          // count. A client that sends two is taken at its word rather than
          // refused, and the room decides what to make of it.
          if (y !== undefined && typeof y !== "number") {
            response.writeHead(400).end();
            return;
          }
          const moved = world.setView(token, { x, y, z });
          response.writeHead(moved ? 204 : 409, { "cache-control": "no-store" }).end();
        });

        return true;
      }

      if (path === "/api/shared/grab") {
        const token = readToken(request);

        if (!token || !sameOrigin(request, "grab")) {
          response.writeHead(403).end();
          return true;
        }

        touch(token);

        if (request.method === "DELETE") {
          // In the query rather than a body, so the release can still be sent
          // with keepalive as the page goes away.
          const drag = asDrag(url.searchParams.get("drag"));

          if (drag === null) {
            response.writeHead(400).end();
            return true;
          }

          world.endGrab(token, drag);
          response.writeHead(204, { "cache-control": "no-store" }).end();
          return true;
        }

        if (request.method !== "POST") {
          response.writeHead(405).end();
          return true;
        }

        readBody(request).then((value) => {
          const point = asPoint(value);
          const drag = asDrag(value?.drag);

          if (!point || drag === null) {
            response.writeHead(400).end();
            return;
          }

          // Moving an existing hold is the common case; the first call takes
          // hold. Either way the server decides whether this client may, and
          // the drag name keeps a late message from starting a pull nobody
          // asked for.
          const held = world.moveGrab(token, point, drag) || world.beginGrab(token, point, drag);
          response.writeHead(held ? 204 : 409, { "cache-control": "no-store" }).end();
        });

        return true;
      }

      /**
       * Lays one morsel of every key of the piano beside this client.
       *
       * For hearing the whole keyboard in one go. A morsel's note comes from
       * its id, so the floor a room grows offers whatever notes it happens
       * to offer, and a note that never sounds cannot be told from one that
       * never came up. Pressing again lays a clean keyboard.
       *
       * Development only, unless whoever runs the room says otherwise with
       * the admin token: in a room other people are playing in this is a
       * free meal for whoever gets there first.
       */
      if (path === "/api/shared/notes") {
        // Every room will do it: play mode is something a player turns on,
        // not something a room is built as. Only a world that cannot lay
        // notes at all says no, and that is a stub's answer rather than a
        // room's refusal.
        const allowed = Boolean(world.layTest && world.endTest);

        // The page asks before it offers the button, so that it is not shown
        // where pressing it would only be refused. It is told what is laid
        // as well, so a page opened while a test is running says so.
        if (request.method === "GET") {
          // What is laid **where this page is standing**: a tune is laid in
          // a place now, so a player in another part of the Moon is in a
          // room playing as usual (the user's call - one player in play
          // mode used to empty the floor under everybody).
          const token = readToken(request);
          const here = allowed && token && world.testLaidFor
            ? world.testLaidFor(token)
            : null;

          response
            .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify({
              allowed,
              laid: here?.what ?? null,
              back: here?.back ?? false,
            }));
          return true;
        }

        if (request.method !== "POST") {
          response.writeHead(405).end();
          return true;
        }

        if (!allowed) {
          response.writeHead(403).end();
          return true;
        }

        // The same guard every other POST keeps: a request from somebody
        // else's page is not this player asking for anything.
        const token = readToken(request);
        if (!token || !sameOrigin(request, "notes")) {
          response.writeHead(403).end();
          return true;
        }

        readBody(request).then((value) => {
          const lay = value?.lay;
          // Back to front: the same layout walked the other way.
          const back = value?.back;

          if (lay !== undefined && lay !== null && typeof lay !== "string") {
            response.writeHead(400).end();
            return;
          }
          if (back !== undefined && typeof back !== "boolean") {
            response.writeHead(400).end();
            return;
          }

          // Nothing to lay means take the test away, which is how the page
          // turns the mode off.
          if (lay === undefined || lay === null) {
            // Their own tune, not everybody's.
            const gone = world.endTest(token);
            response
              .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
              .end(JSON.stringify({ laid: 0, cleared: gone, test: null }));
            return;
          }

          const laid = world.layTest(token, lay, back === true);

          // One play of a tune, for whoever is keeping records. Counted on
          // laying it rather than on walking it to the end: nothing tells
          // the room that somebody finished.
          const id = players ? idByToken.get(token) : undefined;
          if (laid > 0 && id) players.record(id, { tunesMore: 1, played: lay });

          // A layout this room does not know. Said apart from a refusal:
          // the asking was allowed, the name was not one of them.
          if (laid < 0) {
            response.writeHead(404).end();
            return;
          }

          response
            .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify({ laid, test: lay, back: back === true }));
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
          creatures.note({
            method: "GET",
            url: typeof value.path === "string" ? value.path : "/",
            headers: { "user-agent": value.userAgent, "cf-connecting-ip": value.ip },
            socket: { remoteAddress: "127.0.0.1" },
          });
          await creatures.flush();
          response
            .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
            .end(JSON.stringify(creatures.all()));
        });

        return true;
      }

      if (path === "/api/shared/reset" && request.method === "POST") {
        // Starting the room over is for whoever runs it. Without a configured
        // token there is no way in at all.
        if (!adminToken || request.headers["x-jelly-admin"] !== adminToken) {
          response.writeHead(403).end();
          return true;
        }

        world.reset();
        lastSeen.clear();
        response.writeHead(204, { "cache-control": "no-store" }).end();
        return true;
      }

      response.writeHead(404).end();
      return true;
    },
    /**
     * Takes over a socket handshake, and says whether it did.
     *
     * The host wires this to the HTTP server's upgrade event. Anything that
     * is not this room's path is left alone: the dev server runs its own
     * socket for reloading pages.
     */
    upgrade(request, socket, head) {
      if (new URL(request.url ?? "/", "http://localhost").pathname !== SOCKET_PATH) return false;

      if (!wss || clients.size + sockets.size >= MAX_CLIENTS) {
        // The client falls back to the event stream rather than retrying.
        socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
        return true;
      }

      let token = readToken(request);
      if (!token) {
        token = randomBytes(16).toString("base64url");
        freshToken.set(request, token);
      }

      const owner = token;
      wss.handleUpgrade(request, socket, head, (ws) => {
        freshToken.delete(request);
        touch(owner);
        sockets.add(ws);
        tokenBySocket.set(ws, owner);
        ws.on("close", () => {
          sockets.delete(ws);
          tokenBySocket.delete(ws);
          blockedSince.delete(ws);
        });
        // Nothing a client says comes in on this socket; input is its own
        // request, which the server can answer.
        ws.on("message", () => {});
        ws.on("error", () => ws.terminate());
        ws.send(encode(world.snapshot(world.ownerNumber(owner), world.cellKeyOf(owner))));
      });

      return true;
    },
    close() {
      clearInterval(timer);
      for (const client of clients) client.end();
      for (const socket of sockets) socket.close();
      wss?.close();
      clients.clear();
      sockets.clear();
      tokenByClient.clear();
      tokenBySocket.clear();
      freshToken.clear();
      blockedSince.clear();
      lastSeen.clear();
      idByToken.clear();
      countedByToken.clear();
      pushedOut.clear();
    },
  };
}
