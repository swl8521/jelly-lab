import { expect, it } from "vitest";
import { applyStones, NO_STONES, readStoneReply, type StoneReply } from "./stoneRoom";
import { readStone, stoneName } from "./stones";

const REPLY: StoneReply = {
  clock: 4, now: 1_000, whole: true, placed: 2,
  stones: [{ n: 1, lat: 10, lon: 20, at: 100 }, { n: 2, lat: -5, lon: 170, at: 200 }],
  gone: [], here: { lat: -5, lon: 170, stone: 2 },
};

it("names a stone the same in both languages, with no thousands separator", () => {
  // A proper name, not a quantity: `MoonStone 1428`, never `MoonStone 1,428`.
  expect(stoneName(1428)).toBe("MoonStone 1428");
  expect(stoneName(1)).toBe("MoonStone 1");
});

it("refuses anything that is not a stone", () => {
  expect(readStone({ n: 1, lat: 0, lon: 0, at: 5 })).toEqual({ n: 1, lat: 0, lon: 0, at: 5 });
  expect(readStone({ n: 0, lat: 0, lon: 0 })).toBe(null);
  expect(readStone({ n: 1.5, lat: 0, lon: 0 })).toBe(null);
  expect(readStone({ n: 1, lat: "north", lon: 0 })).toBe(null);
  expect(readStone(null)).toBe(null);
  // Out of the world is pulled back into it rather than thrown away.
  expect(readStone({ n: 2, lat: 120, lon: -400 })).toMatchObject({ lat: 90, lon: -180 });
});

it("reads a reply, and takes nothing from one that is not a reply", () => {
  expect(readStoneReply(REPLY)).toEqual(REPLY);
  expect(readStoneReply({ ...REPLY, stones: [{ n: 1, lat: 0, lon: 0 }, "no"] })?.stones)
    .toEqual([{ n: 1, lat: 0, lon: 0, at: 0 }]);
  // A visit with no stone placed is still a place to stand.
  expect(readStoneReply({ ...REPLY, here: { lat: 1, lon: 2, stone: null } })?.here)
    .toEqual({ lat: 1, lon: 2, stone: null });
  expect(readStoneReply({ ...REPLY, here: undefined })?.here).toBe(null);
  expect(readStoneReply({ clock: 1 })).toBe(null);
  expect(readStoneReply(null)).toBe(null);
});

it("patches what it holds, and keeps the place it was given", () => {
  const first = applyStones(NO_STONES, REPLY);
  expect(first.stones.map(one => one.n)).toEqual([1, 2]);
  expect(first.here).toEqual({ lat: -5, lon: 170, stone: 2 });
  expect(first.placed).toBe(2);

  // A patch adds what is new and drops what a creature has taken.
  const next = applyStones(first, {
    ...REPLY, whole: false, clock: 9, placed: 3,
    stones: [{ n: 3, lat: 0, lon: 0, at: 300 }], gone: [1], here: null,
  });
  expect(next.stones.map(one => one.n)).toEqual([2, 3]);
  // The server does not say where this browser is on every answer, and a
  // page that forgot would be thrown back to the landing site.
  expect(next.here).toEqual(first.here);
  expect(next.clock).toBe(9);

  // A whole answer replaces what is near, which is how a page that has
  // walked a long way is told what is around it now.
  const moved = applyStones(next, {
    ...REPLY, whole: true, clock: 11, placed: 3,
    stones: [{ n: 7, lat: 50, lon: 50, at: 700 }], gone: [], here: null,
  });
  expect(moved.stones.map(one => one.n)).toEqual([7]);
  // The count only ever goes up: a nearby-only answer must not shrink it.
  expect(applyStones(moved, { ...REPLY, placed: 0, stones: [], here: null }).placed).toBe(3);
});
