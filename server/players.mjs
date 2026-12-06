// 아이디만으로 본인을 밝히는 개인 기록 저장소.
//
// A player is whoever says they are: an id, no password. This is a room
// people walk jellies around in, not a bank, and the thing being kept is a
// tally of tunes and minutes. Anybody who types somebody else's id gets
// their records - that is the price of having no login, and the page says so.
//
// The store is one JSON file. It is small (a few hundred bytes a player),
// it is read once at startup, and it is written back debounced and
// atomically (temp file then rename), so a kill at the wrong moment leaves
// the last saved file rather than half of one.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

/** How long an id may be, and what may be in one. */
const ID_SHAPE = /^[a-z0-9][a-z0-9_-]{1,23}$/;

/** How long a nickname may be, counted in code points. */
const NAME_MOST = 16;

/** How long to wait for more changes before writing the file. */
const SAVE_AFTER_MS = 2_000;

/** How many players one file keeps. Oldest-seen go first past this. */
const MOST_PLAYERS = 20_000;

/**
 * The id as it is stored, or null if it is not one.
 *
 * Lower case, because a player who types `Mina` tomorrow means the same
 * person as `mina` today. Letters, digits, `-` and `_` only: an id goes in
 * a URL-free JSON key here but also on screen beside other people's, and
 * spaces and punctuation there are a way to look like somebody else.
 */
export function tidyId(value) {
  if (typeof value !== "string") return null;

  const id = value.trim().toLowerCase();

  return ID_SHAPE.test(id) ? id : null;
}

/**
 * The nickname as it is stored, or null if it is not one.
 *
 * Anything printable, because this is what a player calls themselves and
 * the room is not in a position to judge; control characters go, because
 * they are not a name, and the length is capped so one name cannot push
 * the rest of a list off screen.
 */
export function tidyName(value) {
  if (typeof value !== "string") return null;

  const name = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (name.length === 0) return null;

  const letters = [...name];

  return letters.length > NAME_MOST ? letters.slice(0, NAME_MOST).join("") : name;
}

function freshProfile(id, when) {
  return {
    id,
    name: id,
    firstSeen: when,
    lastSeen: when,
    visits: 0,
    seconds: 0,
    tunes: 0,
    morsels: 0,
    rooms: 0,
    at: null,
    code: null,
  };
}

function asNumber(value, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function asPlace(value) {
  if (!value || typeof value !== "object") return null;

  const { x, y, z } = value;
  if (typeof x !== "number" || typeof y !== "number" || typeof z !== "number") return null;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;

  // Rounded to the centimetre. This is a place to put a jelly back down,
  // not a measurement, and a short number keeps the file small.
  const round = (one) => Math.round(one * 100) / 100;

  return { x: round(x), y: round(y), z: round(z) };
}

/** A stored row read back, with anything missing or wrong replaced. */
function asProfile(id, value, when) {
  const base = freshProfile(id, when);
  if (!value || typeof value !== "object") return base;

  const name = tidyName(value.name);

  return {
    ...base,
    name: name ?? id,
    firstSeen: asNumber(value.firstSeen, base.firstSeen),
    lastSeen: asNumber(value.lastSeen, base.lastSeen),
    visits: Math.max(0, Math.round(asNumber(value.visits))),
    seconds: Math.max(0, Math.round(asNumber(value.seconds))),
    tunes: Math.max(0, Math.round(asNumber(value.tunes))),
    morsels: Math.max(0, Math.round(asNumber(value.morsels))),
    rooms: Math.max(0, Math.round(asNumber(value.rooms))),
    at: asPlace(value.at),
    code: typeof value.code === "string" && /^[A-Z0-9]{5}$/.test(value.code)
      ? value.code
      : null,
  };
}

/**
 * Opens the store, reading whatever is already in the file.
 *
 * A file that is missing, empty or not JSON is an empty store rather than a
 * crash: a room that has never had a player is the same thing as one whose
 * records got lost, as far as starting up goes.
 */
export function createPlayers(options = {}) {
  const file = resolve(options.file ?? "data/players.json");
  const now = options.now ?? (() => Date.now());
  const saveAfterMs = options.saveAfterMs ?? SAVE_AFTER_MS;
  const byId = new Map();

  let saveTimer = null;
  let closed = false;

  try {
    const read = JSON.parse(readFileSync(file, "utf8"));
    const rows = Array.isArray(read?.players) ? read.players : [];

    for (const row of rows) {
      const id = tidyId(row?.id);
      if (id === null || byId.has(id)) continue;

      byId.set(id, asProfile(id, row, now()));
    }
  } catch {
    // Nothing stored yet, or nothing readable. Either way: start empty.
  }

  function writeNow() {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }

    const body = JSON.stringify({
      // So a later format can tell what it is reading.
      version: 1,
      saved: now(),
      players: [...byId.values()],
    });

    try {
      mkdirSync(dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      writeFileSync(temp, body, "utf8");
      renameSync(temp, file);
    } catch (trouble) {
      // A room that cannot write its records is still a room worth standing
      // in. Say it once per failed write and carry on.
      console.error("players: 기록을 저장하지 못했습니다", trouble);
    }
  }

  function later() {
    if (closed || saveTimer !== null) return;

    saveTimer = setTimeout(() => {
      saveTimer = null;
      writeNow();
    }, saveAfterMs);
    saveTimer.unref?.();
  }

  function forget() {
    if (byId.size <= MOST_PLAYERS) return;

    // Whoever has not been seen for longest goes first.
    const oldest = [...byId.values()].sort((a, b) => a.lastSeen - b.lastSeen);
    for (const gone of oldest.slice(0, byId.size - MOST_PLAYERS)) byId.delete(gone.id);
  }

  return {
    /** How many players the store holds. */
    get size() {
      return byId.size;
    },

    /** What is stored for this id, or null if nobody has claimed it. */
    read(value) {
      const id = tidyId(value);
      if (id === null) return null;

      const held = byId.get(id);

      return held ? { ...held } : null;
    },

    /**
     * Takes this id as somebody's own, making the row if it is new.
     *
     * Null for an id that is not one. There is no such thing as a refusal
     * for an id somebody else has: that is the whole shape of this - an id
     * is a claim, and the page tells the player as much.
     */
    claim(value) {
      const id = tidyId(value);
      if (id === null) return null;

      const when = now();
      const held = byId.get(id) ?? freshProfile(id, when);

      held.visits += 1;
      held.lastSeen = when;
      byId.set(id, held);
      forget();
      later();

      return { ...held };
    },

    /** Renames a player, or null for an id or a name that is not one. */
    rename(value, to) {
      const id = tidyId(value);
      const name = tidyName(to);
      if (id === null || name === null) return null;

      const held = byId.get(id);
      if (!held) return null;

      held.name = name;
      held.lastSeen = now();
      later();

      return { ...held };
    },

    /**
     * Adds to what is stored for this player.
     *
     * The counters are given as how much more, because that is what the
     * caller knows: the room reports what has happened since it last said
     * anything. The place and the room code are given as they are, being
     * where the player is rather than how far they went.
     */
    record(value, patch = {}) {
      const id = tidyId(value);
      if (id === null) return null;

      const held = byId.get(id);
      if (!held) return null;

      held.seconds += Math.max(0, Math.round(asNumber(patch.secondsMore)));
      held.tunes += Math.max(0, Math.round(asNumber(patch.tunesMore)));
      held.morsels += Math.max(0, Math.round(asNumber(patch.morselsMore)));

      if (patch.rooms !== undefined) {
        // The rooms a client has been in only ever grows while it is here,
        // but a client that came back has a shorter list than its record.
        held.rooms = Math.max(held.rooms, Math.max(0, Math.round(asNumber(patch.rooms))));
      }

      const place = asPlace(patch.at);
      if (place) held.at = place;

      if (typeof patch.code === "string" && /^[A-Z0-9]{5}$/.test(patch.code)) held.code = patch.code;

      held.lastSeen = now();
      later();

      return { ...held };
    },

    /** Writes the file now, without waiting for the debounce. */
    save() {
      writeNow();
    },

    /** Writes the file one last time and stops the timer. */
    close() {
      writeNow();
      closed = true;
    },
  };
}
