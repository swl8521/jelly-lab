import { expect, it, vi } from "vitest";
import { analysedBy, readLabState, LabRoom, LAB_POLL_MS, LAB_SOONEST_MS, NO_LAB } from "./labRoom";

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

it("asks again as a slot frees, rather than waiting out the round", async () => {
  // The register runs its clock only when asked, so a sample that is over
  // would sit at 0:00 until the next round (2026-12-14 사용자 보고).
  const ends = (endsAt: number) => ({
    ok: true, status: 200,
    json: async () => reply({ now: 5_000, running: [{ id: "17:0/1", startedAt: 1_000, endsAt }] }),
  });
  const page = 5_000; // The page's own clock, so the skew works out to nothing.
  const room = new LabRoom(() => {}, () => ({ slots: 5, speed: 1 }), () => page);
  // Nothing running: the plain round.
  vi.stubGlobal("fetch", vi.fn(async () => ({
    ok: true, status: 200, json: async () => reply({ now: 5_000, running: [] }),
  })));
  room.start();
  await vi.waitFor(() => expect(room.online).toBe(true));
  expect(room.nextIn()).toBe(LAB_POLL_MS);

  // A sample due in four seconds is asked about then, not in fifteen.
  vi.stubGlobal("fetch", vi.fn(async () => ends(9_000)));
  await (room as unknown as { poll: () => Promise<void> }).poll();
  expect(room.nextIn()).toBe(4_250);

  // One already over is asked about at once, but never in a tight loop.
  vi.stubGlobal("fetch", vi.fn(async () => ends(1)));
  await (room as unknown as { poll: () => Promise<void> }).poll();
  expect(room.nextIn()).toBe(LAB_SOONEST_MS);

  // And one an hour out waits the plain round, not an hour.
  vi.stubGlobal("fetch", vi.fn(async () => ends(3_605_000)));
  await (room as unknown as { poll: () => Promise<void> }).poll();
  expect(room.nextIn()).toBe(LAB_POLL_MS);
  room.stop();
  vi.unstubAllGlobals();
});
