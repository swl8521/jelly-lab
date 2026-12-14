import { describe, expect, it } from "vitest";
import {
  awake, BIRTH_FRESH_MS, BIRTH_MS, botTypeOf, CORE_COLOURS, creatureAt, energyOf, ENERGY_MS,
  floatOf, justBorn, risenBy, sizeOf, stageOf,
  type Creature,
} from "./creatures";
import {
  applyCreatures, CREATURE_POLL_MS, NO_CREATURES, readCreatureReply,
} from "./creatureRoom";
import { MOON_SPHERE_RADIUS, latLonOf, towards } from "../world/moon";

const BORN = 1_700_000_000_000;

function creature(patch: Partial<Creature> = {}): Creature {
  return {
    id: "c1", botType: "googlebot", verified: true, claimed: false,
    level: 2, seed: 123_456_789, speed: 0.03,
    spawnLat: 12, spawnLon: 34,
    spawnedAt: BORN, firstSeen: BORN, lastSeen: BORN,
    totalRequests: 9, effectiveVisits: 6, motion: 0, revision: 3,
    ...patch,
  };
}

/** How far apart two directions are, along the ground, in units. */
function apart(one: { x: number; y: number; z: number }, two: { x: number; y: number; z: number }) {
  const dot = Math.min(1, Math.max(-1, one.x * two.x + one.y * two.y + one.z * two.z));
  return Math.acos(dot) * MOON_SPHERE_RADIUS;
}

describe("rising out of the ground", () => {
  it("comes all the way up, and stays up", () => {
    expect(risenBy(0)).toBe(0);
    expect(risenBy(BIRTH_MS)).toBe(1);
    expect(risenBy(BIRTH_MS * 10)).toBe(1);
    // Fast out of the ground and slow into place: past halfway by a third
    // of the way through.
    expect(risenBy(BIRTH_MS / 3)).toBeGreaterThan(0.5);
  });

  it("never goes backwards, and survives a clock that does", () => {
    let before = -1;
    for (let step = 0; step <= 40; step++) {
      const risen = risenBy((BIRTH_MS / 20) * step);
      expect(risen).toBeGreaterThanOrEqual(before);
      before = risen;
    }
    expect(risenBy(-5_000)).toBe(0);
    expect(risenBy(Number.NaN)).toBe(0);
  });

  it("is news for a few minutes and then is not", () => {
    // The guard that keeps a creature from being born again for every
    // passer-by. It has to outlast a poll, or a real birth is missed.
    expect(BIRTH_FRESH_MS).toBeGreaterThan(CREATURE_POLL_MS);

    const one = creature({ spawnedAt: BORN });
    expect(justBorn(one, BORN)).toBe(true);
    expect(justBorn(one, BORN + CREATURE_POLL_MS)).toBe(true);
    expect(justBorn(one, BORN + BIRTH_FRESH_MS - 1)).toBe(true);
    expect(justBorn(one, BORN + BIRTH_FRESH_MS)).toBe(false);
    expect(justBorn(one, BORN + 60 * 60_000)).toBe(false);
  });
});

describe("energy and the stages of a life", () => {
  it("runs the energy down over six hours and no further", () => {
    const one = creature();
    expect(energyOf(one, BORN)).toBe(1);
    expect(energyOf(one, BORN + ENERGY_MS / 2)).toBeCloseTo(0.5, 6);
    expect(energyOf(one, BORN + ENERGY_MS)).toBe(0);
    expect(energyOf(one, BORN + ENERGY_MS * 4)).toBe(0);
    // A clock that reads before the last visit is not negative energy.
    expect(energyOf(one, BORN - 5_000)).toBe(1);
  });

  it("names the stage from the last visit alone", () => {
    const one = creature();
    expect(stageOf(one, BORN)).toBe("lively");
    expect(stageOf(one, BORN + 11 * 60_000)).toBe("calm");
    expect(stageOf(one, BORN + 2 * 60 * 60_000)).toBe("slow");
    expect(stageOf(one, BORN + 7 * 60 * 60_000)).toBe("asleep");
    expect(stageOf(one, BORN + 30 * 60 * 60_000)).toBe("fossil");
    expect(stageOf(one, BORN + 8 * 24 * 60 * 60_000)).toBe("gone");
  });

  it("charges up again when a signal arrives", () => {
    const asleep = creature({ lastSeen: BORN });
    const woken = { ...asleep, lastSeen: BORN + 30 * 60 * 60_000 };
    const now = BORN + 30 * 60 * 60_000;
    expect(awake(asleep, now)).toBe(false);
    expect(stageOf(asleep, now)).toBe("fossil");
    expect(awake(woken, now)).toBe(true);
    expect(energyOf(woken, now)).toBe(1);
  });
});

describe("how a creature looks", () => {
  it("grows on a log scale, with a ceiling", () => {
    const sizes = [0, 1, 2, 3, 4, 5].map(level => sizeOf(creature({ level })));
    for (let step = 1; step < sizes.length; step++) expect(sizes[step]).toBeGreaterThan(sizes[step - 1]);
    // Five levels is about twice the first, not a thousand times it.
    expect(sizes[5] / sizes[0]).toBeLessThan(3);
  });

  it("settles when it falls asleep, and bobs while it is awake", () => {
    const one = creature();
    const asleep = floatOf(one, BORN + ENERGY_MS, 0);
    for (const drawn of [0, 300, 900, 2000]) {
      expect(floatOf(one, BORN, drawn)).toBeGreaterThan(asleep);
    }
  });

  it("has a colour for every kind, and falls back to the unknown one", () => {
    expect(botTypeOf("gptbot")).toBe("gptbot");
    expect(botTypeOf("nothing-like-it")).toBe("other");
    expect(CORE_COLOURS[botTypeOf("claudebot")]).toBe(CORE_COLOURS.claudebot);
  });
});

describe("where a creature is", () => {
  it("is the same place for everybody who asks at the same moment", () => {
    const one = creature();
    const at = BORN + 42 * 60_000;
    expect(creatureAt(one, at)).toEqual(creatureAt(one, at));
    // And a different place a minute later: it is wandering.
    expect(apart(creatureAt(one, at), creatureAt(one, at + 60_000))).toBeGreaterThan(0.2);
  });

  it("stays on the ball", () => {
    for (const seed of [1, 77, 123_456_789, 999_999_999]) {
      const where = creatureAt(creature({ seed }), BORN + 3 * 60 * 60_000);
      expect(Math.hypot(where.x, where.y, where.z)).toBeCloseTo(1, 10);
    }
  });

  it("never wanders out of reach of where it was born", () => {
    // A creature's place is read off a map and walked to, so it has to still
    // be about when somebody gets there. Walked along the path by the hour
    // of waking, because that is what moves it.
    const home = towards(creature().spawnLat, creature().spawnLon);
    for (let hour = 0; hour < 200; hour++) {
      const one = creature({ motion: hour * 60 * 60_000 });
      expect(apart(creatureAt(one, BORN), home)).toBeLessThan(45);
    }
  });

  it("moves at about the speed it was given", () => {
    const one = creature({ speed: 0.03 });
    const step = apart(creatureAt(one, BORN + 60_000), creatureAt(one, BORN + 120_000));
    // 0.03 units a second is 1.8 a minute, and a path that doubles back
    // covers less ground than that, never more.
    expect(step).toBeGreaterThan(0.3);
    expect(step).toBeLessThanOrEqual(1.9);
  });

  it("wakes where it lay down, however long it slept", () => {
    // The whole of what `motion` is for. A creature that sleeps three days
    // and is then visited must not reappear three days' walk along its path:
    // somebody read its place off the map and is on the way there.
    const asleep = creature({ motion: 90 * 60_000, lastSeen: BORN });
    const fellAsleep = creatureAt(asleep, BORN + ENERGY_MS);
    // The visit that wakes it. The server adds the waking it did before it
    // ran out, and nothing for the three days it was out.
    const woken = creature({
      motion: 90 * 60_000 + ENERGY_MS,
      lastSeen: BORN + 3 * 24 * 60 * 60_000,
    });
    const wakesAt = creatureAt(woken, woken.lastSeen);

    expect(apart(fellAsleep, wakesAt)).toBeLessThan(0.001);
  });

  it("takes a row with no motion as having been awake since it was born", () => {
    // A server from before `motion`. The old reading was the clock since the
    // spawn, which for an awake creature is exactly this.
    const old = creature({ lastSeen: BORN + 30 * 60_000 });
    delete old.motion;
    const counted = creature({ motion: 30 * 60_000, lastSeen: BORN + 30 * 60_000 });

    expect(apart(creatureAt(old, old.lastSeen), creatureAt(counted, counted.lastSeen)))
      .toBeLessThan(0.001);
  });

  it("stands still once it is asleep", () => {
    const one = creature();
    const slept = creatureAt(one, BORN + ENERGY_MS);
    expect(creatureAt(one, BORN + ENERGY_MS + 60 * 60_000)).toEqual(slept);
    expect(creatureAt(one, BORN + 5 * 24 * 60 * 60_000)).toEqual(slept);
  });

  it("is somewhere different for two creatures born in the same spot", () => {
    const one = creature({ seed: 11 });
    const two = creature({ id: "c2", seed: 22 });
    expect(apart(creatureAt(one, BORN), creatureAt(two, BORN))).toBeGreaterThan(0.5);
  });

  it("is a place a map can write down", () => {
    const where = creatureAt(creature(), BORN + 10 * 60_000);
    const place = latLonOf(where.x, where.y, where.z);
    expect(place.lat).toBeGreaterThan(11);
    expect(place.lat).toBeLessThan(13);
    expect(place.lon).toBeGreaterThan(33);
    expect(place.lon).toBeLessThan(35);
  });
});

describe("what the room says", () => {
  const reply = (patch: Record<string, unknown> = {}) => readCreatureReply({
    clock: 7, now: BORN, whole: true, gone: [],
    creatures: [creature()],
    ...patch,
  });

  it("refuses anything that is not a reply", () => {
    expect(readCreatureReply(null)).toBeNull();
    expect(readCreatureReply({ clock: 1 })).toBeNull();
    expect(readCreatureReply({ clock: 1.5, now: 1, creatures: [], gone: [] })).toBeNull();
    // A creature with a field missing is dropped, and the rest of the reply stands.
    const some = reply({ creatures: [creature(), { id: "c9", botType: "other" }] });
    expect(some?.creatures).toHaveLength(1);
  });

  it("replaces the Moon on a whole reply and patches it on a partial one", () => {
    const first = applyCreatures(NO_CREATURES, reply()!);
    expect(first.creatures).toHaveLength(1);
    expect(first.clock).toBe(7);

    const added = applyCreatures(first, reply({
      clock: 9, whole: false,
      creatures: [creature({ id: "c2", spawnedAt: BORN + 1000 })],
    })!);
    expect(added.creatures.map(one => one.id)).toEqual(["c1", "c2"]);

    const changed = applyCreatures(added, reply({
      clock: 11, whole: false, creatures: [creature({ totalRequests: 40 })],
    })!);
    expect(changed.creatures[0].totalRequests).toBe(40);
    expect(changed.creatures).toHaveLength(2);

    const left = applyCreatures(changed, reply({ clock: 12, whole: false, creatures: [], gone: ["c1"] })!);
    expect(left.creatures.map(one => one.id)).toEqual(["c2"]);

    // A whole reply is the Moon as it stands, so what it leaves out is gone.
    const again = applyCreatures(left, reply({ clock: 20 })!);
    expect(again.creatures.map(one => one.id)).toEqual(["c1"]);
  });
});
