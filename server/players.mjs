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

/** What a tune's name looks like, so a stored key is one of them. */
const TUNE_SHAPE = /^[a-z0-9][a-z0-9-]{0,47}$/;

/**
 * How many tunes one player's lists hold.
 *
 * A cap because these are written by whoever is asking: the room checks that
 * a tune is one it knows before it stores it, but a cap is what keeps one
 * player's row from growing past the file.
 */
const MOST_TUNES = 2_000;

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
    /** The colour their jelly is painted, so it is the same tomorrow. */
    color: null,
    /** Jelly or a flowing blob, so they come back as what they chose. */
    form: "jelly",
    /** How many times each tune has been played, by its name. */
    played: {},
    /** Tunes this player has said they like. The room counts them all up. */
    liked: [],
    /** Tunes this player keeps to hand. Theirs alone; nobody is counting. */
    starred: [],
  };
}

/** A colour as it is stored: one RGB number, or null for none. */
function asColour(value) {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;

  return value >= 0 && value <= 0xffffff ? value : null;
}

/** A tune's name as it is stored, or null if it is not one. */
export function tidyTune(value) {
  if (typeof value !== "string") return null;

  const name = value.trim().toLowerCase();

  return TUNE_SHAPE.test(name) ? name : null;
}

/** A stored list of tune names, with anything that is not one dropped. */
function asTunes(value) {
  if (!Array.isArray(value)) return [];

  const names = [];
  for (const one of value) {
    const name = tidyTune(one);
    if (name !== null && !names.includes(name)) names.push(name);
    if (names.length >= MOST_TUNES) break;
  }

  return names;
}

/** A stored count-per-tune, with anything that is not one dropped. */
function asPlayed(value) {
  if (!value || typeof value !== "object") return {};

  const played = {};
  let held = 0;
  for (const [key, count] of Object.entries(value)) {
    const name = tidyTune(key);
    const times = Math.round(asNumber(count));
    if (name === null || times <= 0) continue;

    played[name] = times;
    if (++held >= MOST_TUNES) break;
  }

  return played;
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
    color: asColour(value.color),
    form: value.form === "blob" ? "blob" : "jelly",
    played: asPlayed(value.played),
    liked: asTunes(value.liked),
    starred: asTunes(value.starred),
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

  /**
   * How many players like each tune.
   *
   * Kept beside the rows rather than counted on every ask: the list on
   * screen wants every tune's count at once, and walking twenty thousand
   * rows for that is work nobody needs doing twice a second. Built from the
   * rows at startup, and moved by one whenever somebody presses the heart.
   */
  const likesByTune = new Map();

  let saveTimer = null;
  let closed = false;

  /** A row as callers get it: nothing of the store's own to mutate. */
  const copyOf = (held) => ({
    ...held,
    played: { ...held.played },
    liked: [...held.liked],
    starred: [...held.starred],
  });

  try {
    const read = JSON.parse(readFileSync(file, "utf8"));
    const rows = Array.isArray(read?.players) ? read.players : [];

    for (const row of rows) {
      const id = tidyId(row?.id);
      if (id === null || byId.has(id)) continue;

      byId.set(id, asProfile(id, row, now()));
    }

    for (const held of byId.values()) {
      for (const tune of held.liked) {
        likesByTune.set(tune, (likesByTune.get(tune) ?? 0) + 1);
      }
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
    for (const gone of oldest.slice(0, byId.size - MOST_PLAYERS)) {
      byId.delete(gone.id);
      // Their hearts go with them, or the tally would count rows that are
      // no longer in the file.
      for (const tune of gone.liked) {
        const left = (likesByTune.get(tune) ?? 1) - 1;
        if (left > 0) likesByTune.set(tune, left);
        else likesByTune.delete(tune);
      }
    }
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

      return held ? copyOf(held) : null;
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

      return copyOf(held);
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

      return copyOf(held);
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

      // The colour their jelly is painted. Kept because a new connection is
      // a new owner number, and the colour that follows an owner number is
      // a different colour every visit (the user's report).
      const colour = asColour(patch.color);
      if (colour !== null) held.color = colour;

      // What they are made of. Chosen in the room, kept here, because coming
      // back as somebody else's shape is not coming back.
      if (patch.form === "blob" || patch.form === "jelly") held.form = patch.form;

      // Which tune was played, as well as how many in all: the list on
      // screen marks the ones this player has had out and how often.
      const tune = tidyTune(patch.played);
      if (tune !== null && (held.played[tune] !== undefined
        || Object.keys(held.played).length < MOST_TUNES)) {
        held.played[tune] = (held.played[tune] ?? 0) + 1;
      }

      held.lastSeen = now();
      later();

      return copyOf(held);
    },

    /**
     * Says whether this player likes a tune, or keeps it to hand.
     *
     * `want` is what it should become, so pressing the same heart twice
     * from two tabs does not land on the opposite answer from the one that
     * is drawn. Null for an id or a tune that is not one.
     */
    mark(value, tune, what, want) {
      const id = tidyId(value);
      const name = tidyTune(tune);
      if (id === null || name === null) return null;
      if (what !== "liked" && what !== "starred") return null;

      const held = byId.get(id);
      if (!held) return null;

      const list = held[what];
      const at = list.indexOf(name);

      if (want && at < 0) {
        if (list.length >= MOST_TUNES) return null;
        list.push(name);
        if (what === "liked") likesByTune.set(name, (likesByTune.get(name) ?? 0) + 1);
      } else if (!want && at >= 0) {
        list.splice(at, 1);
        if (what === "liked") {
          const left = (likesByTune.get(name) ?? 1) - 1;
          if (left > 0) likesByTune.set(name, left);
          else likesByTune.delete(name);
        }
      }

      held.lastSeen = now();
      later();

      return copyOf(held);
    },

    /** How many players like each tune, by its name. */
    likes() {
      return Object.fromEntries(likesByTune);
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
