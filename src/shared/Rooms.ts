/**
 * The rooms a world is made of, and what is on their floors.
 *
 * A world is not one floor with food scattered over it. It is rooms, each
 * with its own stock of morsels.
 *
 * None of them exist to begin with. The floor is the whole Moon - 1,478
 * rooms of it - and a world that made them all up front would be holding
 * twenty thousand morsels nobody can see. A room is made the moment somebody
 * looks into it and never unmade, so walking out and back finds the same
 * room with the same food on its floor. That is the point of rooms rather
 * than of scattering: what you left is still there.
 */

/** The fewest and most morsels a room's floor is stocked with. */
export const MORSELS_PER_ROOM = { least: 1, most: 20 };

/** How long after a morsel is eaten before that room puts another out. */
export const MORSEL_REGROWTH_MS = 5 * 60 * 1000;

/** How much more a morsel can be worth than the smallest one. */
export const MORSEL_TIERS = 4;

/** The letters and digits a room's code is spelled with. */
export const CODE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** How many characters a room's code is. */
export const CODE_LENGTH = 5;

export interface Room {
  readonly key: string;
  /**
   * This room's own code: five letters and digits.
   *
   * A room needs a name a person can read out. The key is a band of latitude
   * and a column round it, which says where a room is but is no use for
   * telling somebody which room to come to - and it gives away the shape of
   * the world besides. The code is on the floor of the room it belongs to.
   */
  readonly code: string;
  /** How many morsels this room's floor holds when it is full. */
  readonly stock: number;
  /** When the next morsel grows back, or null while the floor is full. */
  regrowsAt: number | null;
  /**
   * Whether this room's floor has ever been stocked.
   *
   * A room is found with food on it: the slow regrowth is what eating costs,
   * not what arriving costs. Without this, walking into a new room would
   * find it bare and five minutes a morsel from being worth anything.
   */
  stocked: boolean;
}

export interface RoomsOptions {
  /** For tests: the same rolls every run. */
  random?: () => number;
  /**
   * Where codes are rolled from, kept apart from `random`.
   *
   * A stub that pins what a room is stocked with should not have its rolls
   * eaten five at a time by the spelling of a name.
   */
  codeRandom?: () => number;
  /**
   * Rooms to make up front, by key. None by default.
   *
   * For tests that want a room to exist without anybody having been there.
   * A world makes its rooms as people arrive in them.
   */
  first?: readonly string[];
}

/**
 * How much a morsel is worth, as a multiple of the smallest.
 *
 * Four tiers, rolled when the morsel is put out rather than when it is
 * eaten: what something is worth has to be decided before somebody walks
 * over to it, or a jelly would be choosing between morsels that are all
 * secretly the same.
 */
export function rollTier(random: () => number): number {
  const roll = random();
  if (!Number.isFinite(roll)) return 1;

  const tier = Math.floor(roll * MORSEL_TIERS) + 1;
  return Math.min(MORSEL_TIERS, Math.max(1, tier));
}

/** One character of a code, from a roll between zero and one. */
function codeCharacter(roll: number): string {
  const at = Number.isFinite(roll) ? Math.floor(roll * CODE_ALPHABET.length) : 0;

  return CODE_ALPHABET[Math.min(CODE_ALPHABET.length - 1, Math.max(0, at))];
}

/** A code of five letters and digits, rolled one character at a time. */
export function rollCode(random: () => number): string {
  let code = "";
  for (let at = 0; at < CODE_LENGTH; at++) code += codeCharacter(random());

  return code;
}

export class Rooms {
  private readonly random: () => number;
  private readonly codeRandom: () => number;
  private readonly live = new Map<string, Room>();
  /** Codes already in use, so no two rooms answer to the same name. */
  private readonly taken = new Set<string>();
  /** Which room each code belongs to, for going to a room by its name. */
  private readonly byCode = new Map<string, string>();

  constructor(options: RoomsOptions = {}) {
    this.random = options.random ?? Math.random;
    this.codeRandom = options.codeRandom ?? Math.random;
    for (const key of options.first ?? []) this.make(key);
  }

  get count(): number {
    return this.live.size;
  }

  keys(): string[] {
    return [...this.live.keys()];
  }

  has(key: string): boolean {
    return this.live.has(key);
  }

  get(key: string): Room | undefined {
    return this.live.get(key);
  }

  /**
   * The room this code names, or undefined if no room answers to it.
   *
   * A code is what one person tells another, so it has to be possible to go
   * the other way: from the name back to the room.
   */
  ofCode(code: string): Room | undefined {
    const key = this.byCode.get(code);

    return key === undefined ? undefined : this.live.get(key);
  }

  /**
   * Forgets every room, so a world starting over starts its rooms over.
   *
   * Without this a reset world's floors would be remembered as picked clean
   * - the morsels went when the world did, which from a room's side of the
   * glass looks exactly like somebody eating them - and the first arrival
   * would find bare ground with five minutes a morsel to wait. Codes go too:
   * a new world is not the one somebody was told the name of.
   */
  clear(): void {
    this.live.clear();
    this.taken.clear();
    this.byCode.clear();
  }

  /** The room at this key, making it if nobody has been there before. */
  enter(key: string): Room {
    return this.live.get(key) ?? this.make(key);
  }

  /**
   * How many morsels this room should have out now.
   *
   * A room is stocked once and then recovers slowly: eating empties a floor
   * and it takes five minutes a morsel to come back. Food is therefore worth
   * walking for, and a room that has just been picked clean is worth leaving.
   */
  quotaOf(key: string, held: number, now: number): number {
    const room = this.live.get(key);
    if (!room) return 0;

    // A room is found with food on it. Only what is eaten grows back slowly.
    if (!room.stocked) {
      room.stocked = true;
      room.regrowsAt = null;
      return room.stock;
    }

    if (held >= room.stock) {
      room.regrowsAt = null;
      return room.stock;
    }

    if (room.regrowsAt === null) {
      room.regrowsAt = now + MORSEL_REGROWTH_MS;
      return held;
    }

    if (now < room.regrowsAt) return held;

    // One at a time, and the clock starts again for the next one.
    room.regrowsAt = held + 1 >= room.stock ? null : now + MORSEL_REGROWTH_MS;
    return held + 1;
  }

  private make(key: string): Room {
    const { least, most } = MORSELS_PER_ROOM;
    const stock = least + Math.floor(this.random() * (most - least + 1));
    const room: Room = {
      key,
      code: this.freeCode(),
      stock: Math.min(most, Math.max(least, stock)),
      regrowsAt: null,
      stocked: false,
    };

    this.live.set(key, room);
    this.byCode.set(room.code, key);
    return room;
  }

  /**
   * A code no other room answers to.
   *
   * Thirty-six to the fifth is sixty million, so a clash is rare - and rare
   * is not never, and a code two rooms share is no use for telling somebody
   * which room to come to. After enough tries it settles for the count,
   * which cannot clash, rather than rolling for ever.
   */
  private freeCode(): string {
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = rollCode(this.codeRandom);
      if (!this.taken.has(code)) {
        this.taken.add(code);
        return code;
      }
    }

    let code = `${this.live.size + 1}`.padStart(CODE_LENGTH, "0");
    while (this.taken.has(code)) code = `${code.slice(1)}X`;
    this.taken.add(code);
    return code;
  }
}
