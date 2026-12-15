import { describe, expect, it } from "vitest";
import {
  BIRTH_FRESH_MS, BIRTH_MS, botTypeOf, coreLightOf, CORE_COLOURS, creatureAt, floatOf,
  coreColourOf, justBorn, legAt, numberOf, risenBy, sizeOf, slerp, STONES_FOR_FULL_LIGHT, TAPER_MS, WOBBLE,
  type Creature, type Leg,
} from "./creatures";
import {
  applyCreatures, CREATURE_POLL_MS, NO_CREATURES, readCreatureReply,
} from "./creatureRoom";
import { MOON_SPHERE_RADIUS, latLonOf, towards } from "../world/moon";

const BORN = 1_700_000_000_000;

/**
 * One leg, at the speed the server walks: 0.2 units a second.
 *
 * (12°N, 34°E) to (20°S, 120°E) is 274.1 units along the ground, so the walk
 * takes 1,370.6 seconds - 23 minutes, which is the average leg. The numbers
 * below are that arithmetic, rounded as the server rounds it.
 */
const LEG: Leg = {
  fromLat: 12, fromLon: 34, toLat: -20, toLon: 120,
  startedAt: BORN, arriveAt: BORN + 1_370_625, stone: 7,
};

function creature(patch: Partial<Creature> = {}): Creature {
  return {
    id: "c1", botType: "googlebot", verified: true, claimed: false,
    level: 2, seed: 123_456_789, speed: 0.03,
    spawnLat: 12, spawnLon: 34,
    spawnedAt: BORN, firstSeen: BORN, lastSeen: BORN,
    totalRequests: 9, effectiveVisits: 6, motion: 0, revision: 3,
    leg: { ...LEG }, next: null,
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

describe("how a creature looks", () => {
  it("grows on a log scale, with a ceiling", () => {
    const sizes = [0, 1, 2, 3, 4, 5].map(level => sizeOf(creature({ level })));
    for (let step = 1; step < sizes.length; step++) expect(sizes[step]).toBeGreaterThan(sizes[step - 1]);
    // Five levels is about twice the first, not a thousand times it.
    expect(sizes[5] / sizes[0]).toBeLessThan(3);
  });

  it("bobs above the ground and never sinks into it", () => {
    const one = creature();
    const heights = [0, 300, 900, 2000, 4000].map(drawn => floatOf(one, drawn));
    for (const height of heights) expect(height).toBeGreaterThan(0.2);
    // It is a bob, not a stand: the height is not the same at every moment.
    expect(new Set(heights).size).toBeGreaterThan(1);
  });

  it("shines with the stones it has fetched, and no brighter", () => {
    // The two axes never meet: the crawler's visits are the size, the stones
    // are the light, and the light has a ceiling because a person can make
    // stones and cannot make visits.
    expect(coreLightOf(creature())).toBeCloseTo(0.85, 6);
    expect(coreLightOf(creature({ stones: 0 }))).toBeCloseTo(0.85, 6);
    expect(coreLightOf(creature({ stones: STONES_FOR_FULL_LIGHT / 2 }))).toBeCloseTo(1.075, 6);
    expect(coreLightOf(creature({ stones: STONES_FOR_FULL_LIGHT }))).toBeCloseTo(1.3, 6);
    expect(coreLightOf(creature({ stones: 50_000 }))).toBeCloseTo(1.3, 6);
    // A number a server should never send is still not a dark creature.
    expect(coreLightOf(creature({ stones: -40 }))).toBeCloseTo(0.85, 6);
    // And the size is untouched by any of it.
    expect(sizeOf(creature({ stones: 300 }))).toBe(sizeOf(creature({ stones: 0 })));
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
    const at = BORN + 7 * 60_000;
    expect(creatureAt(one, at)).toEqual(creatureAt(one, at));
    // And a different place a minute later: it is walking. 0.2 units a
    // second is 12 units a minute.
    expect(apart(creatureAt(one, at), creatureAt(one, at + 60_000))).toBeGreaterThan(10);
  });

  it("stays on the ball", () => {
    for (const seed of [1, 77, 123_456_789, 999_999_999]) {
      const where = creatureAt(creature({ seed }), BORN + 5 * 60_000);
      expect(Math.hypot(where.x, where.y, where.z)).toBeCloseTo(1, 10);
    }
  });

  it("sets out from exactly one end and arrives at exactly the other", () => {
    // The whole reason the sway dies away at both ends: the moment of
    // arrival is the moment the stone is taken, and a creature eight
    // kilometres off would be taking a stone it is not standing on.
    const one = creature();
    expect(apart(creatureAt(one, LEG.startedAt), towards(LEG.fromLat, LEG.fromLon)))
      .toBeLessThan(1e-9);
    expect(apart(creatureAt(one, LEG.arriveAt), towards(LEG.toLat, LEG.toLon)))
      .toBeLessThan(1e-9);
    // And before it set out, it is still standing at the near end.
    expect(apart(creatureAt(one, LEG.startedAt - 60_000), towards(LEG.fromLat, LEG.fromLon)))
      .toBeLessThan(1e-9);
  });

  it("never turns back on its way", () => {
    const one = creature();
    const target = towards(LEG.toLat, LEG.toLon);
    let before = Infinity;
    for (let at = LEG.startedAt; at <= LEG.arriveAt; at += 30_000) {
      const left = apart(creatureAt(one, at), target);
      expect(left).toBeLessThan(before);
      before = left;
    }
  });

  it("sways in the middle and not at the ends", () => {
    const one = creature();
    const span = LEG.arriveAt - LEG.startedAt;
    const from = towards(LEG.fromLat, LEG.fromLon);
    const to = towards(LEG.toLat, LEG.toLon);
    const offsets = [0.3, 0.4, 0.5, 0.6, 0.7].map(part => apart(
      creatureAt(one, LEG.startedAt + span * part), slerp(from, to, part),
    ));
    // Off the line, but only a few kilometres off it, at every moment.
    for (const off of offsets) expect(off).toBeLessThanOrEqual(WOBBLE[0] + WOBBLE[1] + 1e-9);
    expect(Math.max(...offsets)).toBeGreaterThan(0.1);
    // A minute from either end, the sway is on its way to nothing.
    const near = apart(creatureAt(one, LEG.arriveAt - TAPER_MS / 2), towards(LEG.toLat, LEG.toLon));
    const far = apart(creatureAt(one, LEG.arriveAt - TAPER_MS * 2), towards(LEG.toLat, LEG.toLon));
    expect(near).toBeLessThan(far);
  });

  it("keeps to the speed the leg was cut to", () => {
    const one = creature();
    const step = apart(creatureAt(one, BORN + 120_000), creatureAt(one, BORN + 180_000));
    // 274.1 units in 1,370.6 seconds is 12 units a minute, give or take the sway.
    expect(step).toBeGreaterThan(10);
    expect(step).toBeLessThan(14);
  });

  it("walks the leg that was sent early once the first one is over", () => {
    const next: Leg = {
      fromLat: LEG.toLat, fromLon: LEG.toLon, toLat: 40, toLon: -60,
      startedAt: LEG.arriveAt, arriveAt: LEG.arriveAt + 600_000, stone: null,
    };
    const one = creature({ next });
    expect(legAt(one, LEG.arriveAt - 1)).toBe(one.leg);
    expect(legAt(one, LEG.arriveAt)).toBe(next);
    // No gap between the two: the second starts where the first ended.
    expect(apart(creatureAt(one, LEG.arriveAt), towards(LEG.toLat, LEG.toLon)))
      .toBeLessThan(1e-9);
  });

  it("gives a place for a creature the server said nothing about", () => {
    // A server from before the legs, or a creature read off an old file. It
    // stands where it was born rather than nowhere.
    const old = creature();
    delete old.leg;
    delete old.next;
    delete old.motion;
    const where = creatureAt(old, BORN + 3 * 60 * 60_000);
    expect(Number.isFinite(where.x + where.y + where.z)).toBe(true);
    expect(Math.hypot(where.x, where.y, where.z)).toBeCloseTo(1, 10);
    expect(apart(where, towards(old.spawnLat, old.spawnLon))).toBeLessThan(2);
  });

  it("is somewhere different for two creatures on the same leg", () => {
    const one = creature({ seed: 11 });
    const two = creature({ id: "c2", seed: 22 });
    const half = (LEG.startedAt + LEG.arriveAt) / 2;
    expect(apart(creatureAt(one, half), creatureAt(two, half))).toBeGreaterThan(0.05);
  });

  it("is a place a map can write down", () => {
    const place = latLonOf(...Object.values(creatureAt(creature(), LEG.startedAt)) as [number, number, number]);
    expect(place.lat).toBeCloseTo(LEG.fromLat, 6);
    expect(place.lon).toBeCloseTo(LEG.fromLon, 6);
  });
});

describe("the great circle between two places", () => {
  it("gives back the ends it was given", () => {
    const a = towards(12, 34);
    const b = towards(-20, 120);
    expect(slerp(a, b, 0)).toBe(a);
    expect(slerp(a, b, 1)).toBe(b);
    expect(apart(slerp(a, b, 0.5), a)).toBeCloseTo(apart(slerp(a, b, 0.5), b), 9);
  });

  it("gives no NaN for the same place twice, or for the antipode", () => {
    const a = towards(12, 34);
    const here = slerp(a, { ...a }, 0.5);
    expect(Number.isFinite(here.x + here.y + here.z)).toBe(true);
    expect(apart(here, a)).toBeLessThan(1e-9);

    const far = { x: -a.x, y: -a.y, z: -a.z };
    for (const t of [0.25, 0.5, 0.75]) {
      const between = slerp(a, far, t);
      expect(Number.isFinite(between.x + between.y + between.z)).toBe(true);
      expect(Math.hypot(between.x, between.y, between.z)).toBeCloseTo(1, 10);
    }
  });

  it("walks a creature across the antipode without losing it", () => {
    const one = creature({
      leg: {
        fromLat: 0, fromLon: 0, toLat: 0, toLon: 180,
        startedAt: BORN, arriveAt: BORN + 600_000, stone: null,
      },
    });
    for (let at = BORN; at <= BORN + 600_000; at += 60_000) {
      const where = creatureAt(one, at);
      expect(Number.isFinite(where.x + where.y + where.z)).toBe(true);
    }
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

/**
 * Four robots that would not say who they are are all `정체불명의 생명체`,
 * so the number they were born with is what tells them apart (2026-12-15
 * 사용자 지적).
 */
describe("the number a creature is known by", () => {
  it("reads the order it was born in out of its id", () => {
    expect(numberOf("c1")).toBe(1);
    expect(numberOf("c42")).toBe(42);
  });

  it("has none for an id that carries none", () => {
    expect(numberOf("c")).toBe(null);
    expect(numberOf("")).toBe(null);
  });
});

/**
 * Four robots that will not say who they are were four dots of one pale
 * mauve, which is no help at all (2026-12-15 사용자 요청).
 */
describe("the colour one creature wears", () => {
  it("leaves a kind that says who it is alone", () => {
    expect(coreColourOf("googlebot", "c3")).toBe(CORE_COLOURS.googlebot);
    expect(coreColourOf("gptbot", "c9")).toBe(CORE_COLOURS.gptbot);
  });

  it("gives each unnamed one a hue of its own", () => {
    const worn = [1, 2, 3, 4, 5, 6].map(number => coreColourOf("other", `c${number}`));
    expect(new Set(worn).size).toBe(worn.length);
  });

  it("works it out from the id, so two pages agree", () => {
    expect(coreColourOf("other", "c7")).toBe(coreColourOf("other", "c7"));
  });

  it("falls back to the one pale colour when the id carries no number", () => {
    expect(coreColourOf("other", "c")).toBe(CORE_COLOURS.other);
  });
});
