import { expect, it } from "vitest";
import { applyCreatures, NO_CREATURES, readCreatureReply, type CreatureReply } from "./creatureRoom";
import { KEPT_EVENTS, type Creature, type CreatureEvent } from "./creatures";

const ONE: Creature = {
  id: "c1", botType: "googlebot", verified: true, claimed: false,
  level: 1, seed: 7, speed: 0.03, spawnLat: 10, spawnLon: 20,
  spawnedAt: 1_000, firstSeen: 1_000, lastSeen: 2_000,
  totalRequests: 3, effectiveVisits: 1, motion: 1_000, revision: 4,
};

const EVENT = (clock: number, what: CreatureEvent["what"] = "born"): CreatureEvent =>
  ({ id: "c1", botType: "googlebot", what, level: 1, at: 1_000 + clock, clock });

const reply = (over: Partial<CreatureReply> = {}): CreatureReply => ({
  clock: 9, now: 5_000, whole: false, wholeEvents: false,
  creatures: [], gone: [], events: [], past: [], alive: 0, kinds: [], ...over,
});

it("keeps the events a patch did not mention", () => {
  const first = applyCreatures(NO_CREATURES, reply({ whole: true, creatures: [ONE], events: [EVENT(4)] }));
  const next = applyCreatures(first, reply({ clock: 11, events: [EVENT(11, "woke")] }));
  // Newest first, so a board reads down into the past.
  expect(next.events.map(one => one.clock)).toEqual([11, 4]);
});

it("replaces the history when the server sends a whole Moon", () => {
  const first = applyCreatures(NO_CREATURES, reply({ whole: true, wholeEvents: true, events: [EVENT(4)] }));
  const again = applyCreatures(first, reply({ whole: true, wholeEvents: true, events: [EVENT(11, "woke")] }));
  expect(again.events.map(one => one.clock)).toEqual([11]);
});

it("holds no more history than the server itself does", () => {
  let state = NO_CREATURES;
  for (let clock = 1; clock <= KEPT_EVENTS + 25; clock++) {
    state = applyCreatures(state, reply({ clock, events: [EVENT(clock, "woke")] }));
  }
  expect(state.events).toHaveLength(KEPT_EVENTS);
  expect(state.events[0].clock).toBe(KEPT_EVENTS + 25);
});

it("does not count one event twice when a reply repeats it", () => {
  const first = applyCreatures(NO_CREATURES, reply({ whole: true, wholeEvents: true, events: [EVENT(4)] }));
  const again = applyCreatures(first, reply({ events: [EVENT(4)] }));
  expect(again.events).toHaveLength(1);
});

it("keeps the totals it holds when a patch carries none", () => {
  const first = applyCreatures(NO_CREATURES, reply({
    whole: true, past: [{ botType: "googlebot", creatures: 2, requests: 40 }],
  }));
  const next = applyCreatures(first, reply({ clock: 11 }));
  expect(next.past).toEqual([{ botType: "googlebot", creatures: 2, requests: 40 }]);
});

it("reads a reply from a server that knows nothing of events", () => {
  // The board reads as an empty history; the creatures draw as they always did.
  const read = readCreatureReply({ clock: 3, now: 5_000, whole: true, creatures: [], gone: [] });
  expect(read).toMatchObject({ events: [], past: [] });
});

it("throws out an event whose kind this page does not know", () => {
  const read = readCreatureReply({
    clock: 3, now: 5_000, whole: true, creatures: [], gone: [],
    events: [{ id: "c1", botType: "other", what: "exploded", level: 1, at: 1, clock: 2 }, EVENT(3)],
  });
  expect(read?.events.map(one => one.clock)).toEqual([3]);
});

it("reads the leg, the stones and which stone a `took` was about", () => {
  const reply = readCreatureReply({
    clock: 7, now: 5_000, whole: true, gone: [], past: [],
    creatures: [{
      ...ONE,
      stones: 312,
      recent: [1426, 1427, 1428],
      leg: {
        fromLat: 10, fromLon: 20, toLat: -30, toLon: 100,
        startedAt: 1_000, arriveAt: 400_000, stone: 1428,
      },
      next: null,
    }],
    events: [{ id: "c1", botType: "googlebot", what: "took", level: 1, at: 2_000, clock: 7, stone: 1428 }],
  });
  const [one] = reply!.creatures;
  expect(one.stones).toBe(312);
  expect(one.recent).toEqual([1426, 1427, 1428]);
  expect(one.leg?.stone).toBe(1428);
  expect(one.leg?.arriveAt).toBe(400_000);
  expect(one.next).toBeNull();
  expect(reply!.events[0].stone).toBe(1428);
});

it("takes a creature from a server that knows nothing of stones or legs", () => {
  // Every field of the old shape, and nothing of the new one: it is still a
  // creature, with no stones and nowhere in particular to be.
  const reply = readCreatureReply({
    clock: 7, now: 5_000, whole: true, gone: [], past: [], events: [],
    creatures: [{ ...ONE }],
  });
  const [one] = reply!.creatures;
  expect(one.stones).toBe(0);
  expect(one.recent).toEqual([]);
  expect(one.leg).toBeNull();
  // And a `took` with no number is still an event the board can draw.
  const bare = readCreatureReply({
    clock: 8, now: 5_000, whole: true, gone: [], past: [], creatures: [],
    events: [{ id: "c1", botType: "googlebot", what: "took", level: 1, at: 2_000, clock: 8 }],
  });
  expect(bare!.events[0].what).toBe("took");
  expect(bare!.events[0].stone).toBeUndefined();
});

it("lets go of what is no longer near, and keeps the totals it was given", () => {
  // The answer to a page that says where it is looking is whole every time,
  // so a creature that walked out of the circle simply is not in it - and
  // the page must not keep drawing it where it last stood.
  const two: Creature = { ...ONE, id: "c2" };
  const first = applyCreatures(NO_CREATURES, reply({
    whole: true, creatures: [ONE, two], alive: 40,
    kinds: [{ botType: "googlebot", alive: 40, requests: 900 }],
  }));
  expect(first.creatures.map(one => one.id)).toEqual(["c1", "c2"]);
  expect(first.alive).toBe(40);
  expect(first.kinds[0].requests).toBe(900);

  const walked = applyCreatures(first, reply({
    clock: 12, whole: true, creatures: [two], alive: 41, kinds: [],
  }));
  expect(walked.creatures.map(one => one.id)).toEqual(["c2"]);
  // Not "gone": the Moon still holds it, and one more besides - which is
  // what the count says and the list cannot.
  expect(walked.alive).toBe(41);
});

it("takes a server that knows nothing of the circle as sending everything", () => {
  const reply = readCreatureReply({
    clock: 7, now: 5_000, whole: true, gone: [], past: [], events: [],
    creatures: [{ ...ONE }, { ...ONE, id: "c2" }],
  });
  expect(reply!.alive).toBe(2);
  expect(reply!.kinds).toEqual([]);
});

it("keeps the history when only the creatures are sent whole", () => {
  // The bug this exists to stop: a page that says where it is looking is
  // sent the near creatures whole every poll. If that emptied the history
  // too, the board would read "nothing has happened yet" for ever after the
  // first answer, however much had happened.
  const first = applyCreatures(NO_CREATURES, reply({
    whole: true, wholeEvents: true, creatures: [ONE], events: [EVENT(4), EVENT(5, "took")],
  }));
  expect(first.events).toHaveLength(2);

  const again = applyCreatures(first, reply({
    clock: 12, whole: true, wholeEvents: false, creatures: [ONE], events: [],
  }));
  expect(again.events.map(one => one.clock)).toEqual([5, 4]);
  expect(again.creatures.map(one => one.id)).toEqual(["c1"]);
});
