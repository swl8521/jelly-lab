import { expect, it } from "vitest";
import { analysedBy, readLabState, NO_LAB } from "./labRoom";

const reply = (over: Record<string, unknown> = {}) => ({
  now: 5_000, slots: 5, held: 2, mostHeld: 100, queued: 1,
  running: [{ id: "17:0/1", startedAt: 1_000, endsAt: 41_000 }],
  done: [{ id: "17:0/2", grade: "rare", at: 4_000 }],
  ...over,
});

it("reads a lab, and nothing that is not one", () => {
  expect(readLabState(reply())).toEqual({
    now: 5_000, slots: 5, held: 2, mostHeld: 100, queued: 1,
    running: [{ id: "17:0/1", startedAt: 1_000, endsAt: 41_000 }],
    done: [{ id: "17:0/2", grade: "rare", at: 4_000 }],
  });
  for (const nonsense of [null, 7, "lab", {}, reply({ now: "soon" }), reply({ running: "many" })]) {
    expect(readLabState(nonsense)).toBeNull();
  }
});

it("throws out a result whose grade is not a grade", () => {
  const read = readLabState(reply({
    done: [{ id: "17:0/2", grade: "mythic", at: 4_000 }, { id: "17:0/3", grade: "hero", at: 4_500 }],
  }));
  expect(read?.done.map(one => one.id)).toEqual(["17:0/3"]);
});

it("draws the bar against the server's clock, and never past its ends", () => {
  const sample = { id: "17:0/1", startedAt: 1_000, endsAt: 41_000 };
  expect(analysedBy(sample, 1_000)).toBe(0);
  expect(analysedBy(sample, 21_000)).toBeCloseTo(0.5);
  expect(analysedBy(sample, 41_000)).toBe(1);
  // A browser whose own clock is behind does not wind the bar backwards.
  expect(analysedBy(sample, 0)).toBe(0);
  expect(analysedBy(sample, 99_000)).toBe(1);
  // A sample with no time at all reads as done rather than as a division.
  expect(analysedBy({ id: "x", startedAt: 5, endsAt: 5 }, 5)).toBe(1);
});

it("starts from an empty lab that says nothing is being analysed", () => {
  expect(NO_LAB.running).toEqual([]);
  expect(NO_LAB.done).toEqual([]);
  expect(NO_LAB.held).toBe(0);
});
