import { describe, expect, it } from "vitest";
import {
  CODE_ALPHABET, CODE_LENGTH, FIRST_ROOMS_ACROSS, MORSELS_PER_ROOM, MORSEL_REGROWTH_MS,
  MORSEL_TIERS, Rooms, rollCode, rollTier,
} from "./Rooms";
import { AOI_CELL_SIZE, cellKeyOf } from "./aoi";

/** The same rolls every run. */
function rolls(values: readonly number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}

describe("the rooms a world is made of", () => {
  it("starts with nine, laid out around the middle", () => {
    const rooms = new Rooms({ random: rolls([0.5]) });

    expect(FIRST_ROOMS_ACROSS).toBe(3);
    expect(rooms.count).toBe(9);
    expect(rooms.has(cellKeyOf(0, 0))).toBe(true);
    for (const corner of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) {
      expect(rooms.has(cellKeyOf(corner[0] * AOI_CELL_SIZE, corner[1] * AOI_CELL_SIZE))).toBe(true);
    }
    // Two rooms out is not made until somebody goes there.
    expect(rooms.has(cellKeyOf(2 * AOI_CELL_SIZE, 0))).toBe(false);
  });

  it("makes one more when somebody walks out of the ones there are", () => {
    const rooms = new Rooms({ random: rolls([0.5]) });
    const beyond = cellKeyOf(2 * AOI_CELL_SIZE, 0);

    const made = rooms.enter(beyond);

    expect(rooms.count).toBe(10);
    expect(made.key).toBe(beyond);
    // One room, not a ring of them.
    expect(rooms.has(cellKeyOf(2 * AOI_CELL_SIZE, AOI_CELL_SIZE))).toBe(false);
  });

  it("gives back the same room, with the same floor, on the way back", () => {
    const rooms = new Rooms({ random: rolls([0.1, 0.9]) });
    const beyond = cellKeyOf(5 * AOI_CELL_SIZE, 0);

    const first = rooms.enter(beyond);
    const again = rooms.enter(beyond);

    // What you left is still there: that is what makes it a room.
    expect(again).toBe(first);
    expect(rooms.count).toBe(10);
  });

  it("stocks each room with somewhere between one and twenty", () => {
    const rooms = new Rooms({ random: rolls([0, 0.999, 0.5]) });

    const stocks = rooms.keys().map((key) => rooms.get(key)?.stock ?? 0);

    expect(Math.min(...stocks)).toBe(MORSELS_PER_ROOM.least);
    expect(Math.max(...stocks)).toBe(MORSELS_PER_ROOM.most);
    for (const stock of stocks) {
      expect(Number.isInteger(stock)).toBe(true);
      expect(stock).toBeGreaterThanOrEqual(MORSELS_PER_ROOM.least);
      expect(stock).toBeLessThanOrEqual(MORSELS_PER_ROOM.most);
    }
  });
});

describe("a floor that has been picked clean", () => {
  const middle = cellKeyOf(0, 0);

  /** A room stocked with exactly five morsels. */
  function roomOfFive(): Rooms {
    // 4/20 of the way from one to twenty is five.
    return new Rooms({ random: rolls([4 / 20]), across: 1 });
  }

  it("is found with food on it rather than bare", () => {
    const rooms = roomOfFive();

    // Arriving does not cost five minutes a morsel. Eating does.
    expect(rooms.quotaOf(middle, 0, 1000)).toBe(5);
    expect(rooms.get(middle)?.stock).toBe(5);
    expect(rooms.get(middle)?.regrowsAt).toBeNull();
  });

  it("asks for its whole stock while it is full", () => {
    const rooms = roomOfFive();
    rooms.quotaOf(middle, 0, 1000);

    expect(rooms.quotaOf(middle, 5, 2000)).toBe(5);
  });

  it("grows one back, five minutes after the floor was emptied", () => {
    const rooms = roomOfFive();
    const begin = 1000;

    rooms.quotaOf(middle, 0, begin);

    // Three left of five: the clock starts now.
    expect(rooms.quotaOf(middle, 3, begin)).toBe(3);
    expect(rooms.quotaOf(middle, 3, begin + MORSEL_REGROWTH_MS - 1)).toBe(3);
    expect(rooms.quotaOf(middle, 3, begin + MORSEL_REGROWTH_MS)).toBe(4);

    // And the clock starts again for the one after it.
    expect(rooms.quotaOf(middle, 4, begin + MORSEL_REGROWTH_MS)).toBe(4);
    expect(rooms.quotaOf(middle, 4, begin + 2 * MORSEL_REGROWTH_MS)).toBe(5);
  });

  it("stops counting once the floor is full again", () => {
    const rooms = roomOfFive();
    rooms.quotaOf(middle, 0, 1000);

    expect(rooms.quotaOf(middle, 5, 1000)).toBe(5);
    expect(rooms.get(middle)?.regrowsAt).toBeNull();
  });

  it("asks for nothing in a room nobody has made", () => {
    const rooms = roomOfFive();

    expect(rooms.quotaOf(cellKeyOf(900, 900), 0, 1000)).toBe(0);
  });
});

describe("what a morsel is worth", () => {
  it("is one of four tiers", () => {
    expect(MORSEL_TIERS).toBe(4);
    expect(rollTier(() => 0)).toBe(1);
    expect(rollTier(() => 0.99)).toBe(4);
    expect(rollTier(() => 0.5)).toBe(3);
  });

  it("stays inside the tiers however the roll comes out", () => {
    for (const roll of [-1, 0, 0.999999, 1, 2, Number.NaN]) {
      const tier = rollTier(() => roll);
      expect(tier).toBeGreaterThanOrEqual(1);
      expect(tier).toBeLessThanOrEqual(MORSEL_TIERS);
    }
  });
});

describe("the code written on a room's floor", () => {
  it("is five letters or digits", () => {
    const rooms = new Rooms({ random: rolls([0.5]) });

    for (const key of rooms.keys()) {
      const code = rooms.get(key)?.code ?? "";
      expect(code).toHaveLength(CODE_LENGTH);
      expect(code).toMatch(/^[A-Z0-9]{5}$/);
    }
  });

  it("spells out whatever was rolled", () => {
    expect(rollCode(rolls([0]))).toBe("AAAAA");
    expect(rollCode(rolls([0.999]))).toBe("99999");
    // Thirty-six characters: twenty-six letters and ten digits.
    expect(CODE_ALPHABET).toHaveLength(36);
    expect(rollCode(rolls([26 / 36]))).toBe("00000");
  });

  it("stays inside the alphabet however the roll comes out", () => {
    for (const roll of [-1, 1, 2, Number.NaN]) {
      expect(rollCode(rolls([roll]))).toMatch(/^[A-Z0-9]{5}$/);
    }
  });

  it("is a room's own, never two rooms' at once", () => {
    // A code two rooms share is no use for telling somebody which room to
    // come to, so an unlucky roll is rolled again.
    const rooms = new Rooms({ random: rolls([0.5]), codeRandom: rolls([0.2]) });

    const codes = rooms.keys().map((key) => rooms.get(key)?.code);

    expect(new Set(codes).size).toBe(rooms.count);
  });

  it("stays with its room, so coming back finds the same name", () => {
    const rooms = new Rooms({ random: rolls([0.5]) });
    const beyond = cellKeyOf(9 * AOI_CELL_SIZE, 0);

    const code = rooms.enter(beyond).code;

    expect(rooms.enter(beyond).code).toBe(code);
  });
});
