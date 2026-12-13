import { describe, expect, it, vi } from "vitest";
import { MiningScene } from "./MiningScene";
import { areaLimit, holdDuration, readMiningSave, AREA_TIERS, HOLD_TIERS } from "../shared/mining";
import { CLICKS_PER_ROCK, MiningHealth } from "../shared/MiningHealth";
import { MOON_SPHERE_RADIUS, towards } from "../world/moon";
import { eventAt } from "../shared/miningEvents";
import { rockSites } from "../shared/mining";

/** A real rare rock, so the scene reads its grade the way the page does. */
const prizedSite = rockSites("17:0").find(site => site.specimen.rarity !== "common")!;
import * as THREE from "three";

// Exercise input handlers without creating a WebGL renderer or a browser window.
function input(start = 1000) {
  vi.spyOn(performance, "now").mockReturnValue(start);
  const save = readMiningSave(null);
  const scene = Object.create(MiningScene.prototype) as {
    blocked: boolean; press: unknown;
    renderer: { domElement: { setPointerCapture: ReturnType<typeof vi.fn> } };
    getSave: () => typeof save;
    hit: ReturnType<typeof vi.fn>; damageAt: ReturnType<typeof vi.fn>;
    damageSite: ReturnType<typeof vi.fn>; sites: { id: string }[];
    auto: { site: { id: string } } | null;
    down: (event: Partial<PointerEvent>) => void;
    up: (event: Partial<PointerEvent>) => void;
    cancel: () => void; tickHarvest: (now: number) => void;
    move: (event: Partial<PointerEvent>) => void;
    setAutoHold: (on: boolean) => void; autoHold: boolean;
  };
  Object.assign(scene, { blocked: false, press: null,
    renderer: { domElement: { setPointerCapture: vi.fn() } },
    getSave: () => save,
    hit: vi.fn(() => ({ id: "0:0/0" })), damageAt: vi.fn(() => true),
    damageSite: vi.fn(() => true), auto: null,
    sites: [{ id: "0:0/0" }, { id: "0:0/1" }] });
  return { scene, save, start };
}
const click = { button: 0, isPrimary: true, pointerId: 1, clientX: 50, clientY: 60 };
const damage = (scene: { damageAt: ReturnType<typeof vi.fn>; damageSite: ReturnType<typeof vi.fn> }) =>
  [...scene.damageAt.mock.calls, ...scene.damageSite.mock.calls]
    .reduce((sum, call) => sum + (call[call.length - 1] as number), 0);

describe("mining input", () => {
  it("takes a fifth of a rock per click, on release, and nothing while merely held", () => {
    const { scene, start } = input();
    scene.down(click);
    scene.tickHarvest(start + holdDuration(1) * 2);
    expect(scene.damageAt).not.toHaveBeenCalled();
    scene.up(click);
    expect(scene.damageAt).toHaveBeenCalledTimes(1);
    expect(scene.damageAt).toHaveBeenLastCalledWith(click.clientX, click.clientY, 1 / CLICKS_PER_ROCK);
    for (let rest = 1; rest < CLICKS_PER_ROCK; rest++) { scene.down(click); scene.up(click); }
    expect(scene.damageAt).toHaveBeenCalledTimes(CLICKS_PER_ROCK);
    expect(damage(scene)).toBeCloseTo(1);
  });

  it("never counts a click that slides off the rock it started on", () => {
    const { scene } = input();
    scene.down(click);
    scene.hit.mockReturnValue(null);
    scene.up(click);
    expect(scene.damageAt).not.toHaveBeenCalled();
  });

  it("spends the whole hold duration on one rock after upgrading", () => {
    const { scene, save, start } = input();
    save.hold = 1;
    scene.down(click);
    scene.tickHarvest(start + 100);
    expect(scene.damageAt).not.toHaveBeenCalled();
    let now = start + 300;
    scene.tickHarvest(now);
    for (let frame = 0; frame < 300; frame++) { now += 1000 / 60; scene.tickHarvest(now); }
    expect(damage(scene)).toBeCloseTo((now - start) / holdDuration(1), 1);
    expect(damage(scene)).toBeGreaterThan(1);
  });

  it("follows the level's own duration, so the top level empties a rock sooner", () => {
    const { scene, save, start } = input();
    save.hold = HOLD_TIERS.length;
    const duration = holdDuration(HOLD_TIERS.length);
    expect(duration).toBeLessThan(holdDuration(1));
    scene.down(click);
    let now = start + 300;
    scene.tickHarvest(now);
    for (let frame = 0; frame < 18; frame++) { now += 1000 / 60; scene.tickHarvest(now); }
    expect(damage(scene)).toBeCloseTo((now - start) / duration, 1);
    expect(damage(scene)).toBeGreaterThan(1);
  });

  it("stops holding on release and adds no extra click", () => {
    const { scene, save, start } = input();
    save.hold = 1;
    scene.down(click); scene.tickHarvest(start + 400);
    const held = scene.damageAt.mock.calls.length;
    scene.up(click);
    scene.tickHarvest(start + 800);
    expect(scene.damageAt).toHaveBeenCalledTimes(held);
  });

  it("goes on pressing after the release while the auto item is lit", () => {
    const { scene, save, start } = input();
    save.hold = 1;
    scene.setAutoHold(true);
    scene.down(click); scene.up(click);
    // The press is still down: it keeps draining without a finger on it.
    scene.tickHarvest(start + 400);
    scene.tickHarvest(start + 800);
    expect(damage(scene)).toBeGreaterThan(0);
    // Turning it off drops the press, and nothing is drained after that.
    scene.setAutoHold(false);
    const sofar = damage(scene);
    scene.tickHarvest(start + 1_200);
    expect(damage(scene)).toBe(sofar);
  });

  it("moves to another rock without a gap between them", () => {
    const { scene, save, start } = input();
    save.hold = 1;
    scene.setAutoHold(true);
    scene.down(click); scene.up(click);
    scene.tickHarvest(start + 300);
    const first = damage(scene);
    expect(first).toBeGreaterThan(0);
    // A click on the next rock drains from the first frame: no quarter second
    // of nothing, which is what the gap between two rocks sounded like.
    scene.hit.mockReturnValue({ id: "0:0/1" });
    scene.down({ ...click, clientX: 120 });
    scene.tickHarvest(start + 316);
    expect(damage(scene)).toBeGreaterThan(first);
    expect(scene.damageSite).toHaveBeenLastCalledWith({ id: "0:0/1" }, expect.any(Number), true);
  });

  it("keeps mining its own rock while the empty ground is dragged to turn the view", () => {
    const { scene, save, start } = input();
    save.hold = 1;
    scene.setAutoHold(true);
    scene.down(click); scene.up(click);
    // A drag on bare ground is a press of its own; it must not take the
    // mining with it, which is what "it stops while I turn the view" was.
    scene.hit.mockReturnValue(null);
    scene.down({ ...click, clientX: 300 });
    const sofar = damage(scene);
    scene.tickHarvest(start + 300);
    scene.tickHarvest(start + 400);
    scene.up({ ...click, clientX: 300 });
    scene.tickHarvest(start + 500);
    expect(damage(scene)).toBeGreaterThan(sofar);
    expect(scene.damageSite).toHaveBeenLastCalledWith({ id: "0:0/0" }, expect.any(Number), true);
  });

  it("stops when the rock it was set on breaks, instead of taking the next one", () => {
    const { scene, save, start } = input();
    save.hold = 1;
    scene.setAutoHold(true);
    scene.down(click); scene.up(click);
    scene.tickHarvest(start + 300);
    const sofar = damage(scene);
    scene.sites = [{ id: "0:0/1" }];
    scene.tickHarvest(start + 400);
    scene.tickHarvest(start + 500);
    expect(damage(scene)).toBe(sofar);
    expect(scene.auto).toBe(null);
  });

  it("keeps the auto press off a save with no hold bought", () => {
    const { scene, start } = input();
    scene.setAutoHold(true);
    scene.down(click); scene.up(click);
    // The click itself still counts; what does not happen is the holding.
    const click_damage = damage(scene);
    scene.tickHarvest(start + 1_000);
    expect(damage(scene)).toBe(click_damage);
  });

  it("blocks collection under the inventory and cancels for rotation or a second finger", () => {
    const { scene, save, start } = input();
    save.hold = 1;
    scene.blocked = true; scene.down(click); scene.up(click);
    scene.tickHarvest(start + 1000);
    expect(scene.damageAt).not.toHaveBeenCalled();
    scene.blocked = false;
    scene.down(click); scene.down({ ...click, button: 2 });
    scene.tickHarvest(start + 1000);
    scene.down(click); scene.down({ ...click, isPrimary: false, pointerId: 2 });
    scene.tickHarvest(start + 1000);
    expect(scene.damageAt).not.toHaveBeenCalled();
  });

  it("never turns an empty-ground camera drag into collection", () => {
    const { scene, save, start } = input();
    save.hold = 1; scene.hit.mockReturnValue(null);
    scene.down(click); scene.tickHarvest(start + 1000); scene.up(click);
    expect(scene.damageAt).not.toHaveBeenCalled();
  });
});

// Range mining needs a bar over every rock it drains, not only the clicked one.
function bars(area: number) {
  const save = { ...readMiningSave(null), area };
  const spread = 0.5 / MOON_SPHERE_RADIUS; // Half a unit apart, so AREA_RADIUS covers five rocks.
  const sites = Array.from({ length: 8 }, (_, index) => ({
    id: `0:0/${index}`, direction: new THREE.Vector3(1, index * spread, 0).normalize(),
    size: 1, turn: 0, specimen: { kind: "basalt", rarity: "common", id: "basalt:common" },
  }));
  const scene = Object.create(MiningScene.prototype) as {
    hpShown: Map<string, { hp: number; shown: number; until: number }>;
    hpBars: { group: THREE.Group; fill: THREE.Mesh;
      paint: { back: THREE.MeshBasicMaterial; fill: THREE.MeshBasicMaterial } }[];
    press: { held: boolean; anchor: { x: number; y: number; z: number } | null } | null;
    damageAt: (x: number, y: number, amount: number) => boolean;
    updateHP: (now: number) => void;
  };
  Object.assign(scene, {
    sites, getSave: () => save, health: new MiningHealth(), hpShown: new Map(),
    hpBars: Array.from({ length: areaLimit(AREA_TIERS.length) }, () => {
      const group = new THREE.Group(); const fill = new THREE.Mesh();
      const paint = { back: new THREE.MeshBasicMaterial(), fill: new THREE.MeshBasicMaterial() };
      group.add(fill); return { group, fill, paint };
    }),
    camera: new THREE.PerspectiveCamera(), ground: { radiusAt: () => 100 },
    lastFrame: 0, hit: () => sites[0], press: null, pending: new Set<string>(), taken: new Set<string>(),
    // The chips need a mesh and a pool to fly in; the bars are what is under test.
    chipAt: new Map<string, number>(), spray: () => {},
  });
  return { scene, sites };
}

describe("mining health bars", () => {
  it("tracks one bar per rock in range, and only the clicked rock without the upgrade", () => {
    expect(bars(0).scene.damageAt(0, 0, 0.2)).toBe(true);
    const single = bars(0).scene; single.damageAt(0, 0, 0.2);
    expect(single.hpShown.size).toBe(1);
    const ranged = bars(1).scene; ranged.damageAt(0, 0, 0.2);
    expect(ranged.hpShown.size).toBe(areaLimit(1));
    expect([...ranged.hpShown.values()].map(shown => shown.hp)).toEqual(Array(areaLimit(1)).fill(0.8));
  });

  it("shows a bar for each tracked rock, then hides them once they expire", () => {
    const scene = bars(1).scene;
    scene.damageAt(0, 0, 0.2);
    const until = [...scene.hpShown.values()][0].until;
    scene.updateHP(performance.now() + 500);
    const shown = scene.hpBars.filter(bar => bar.group.visible);
    expect(shown).toHaveLength(areaLimit(1));
    for (const bar of shown) {
      expect(bar.fill.scale.x).toBeLessThan(1);
      expect(bar.fill.scale.x).toBeGreaterThan(0.8);
      expect(bar.group.position.length()).toBeCloseTo(101.1);
    }
    scene.updateHP(until + 1);
    expect(scene.hpShown.size).toBe(0);
    expect(scene.hpBars.some(bar => bar.group.visible)).toBe(false);
  });
});

// Holding must not wander off to a far cluster once the rocks in front are gone.
describe("held mining", () => {
  it("keeps a held press on the patch it started, and follows the pointer to a new one", () => {
    const near = bars(1);
    near.scene.press = { held: true, anchor: near.sites[2].direction };
    expect(near.scene.damageAt(0, 0, 0.2)).toBe(true);

    const far = bars(1);
    far.scene.press = { held: true, anchor: { x: 0, y: 1, z: 0 } };
    expect(far.scene.damageAt(0, 0, 0.2)).toBe(false);
    expect(far.scene.hpShown.size).toBe(0);

    far.scene.press.anchor = null;
    expect(far.scene.damageAt(0, 0, 0.2)).toBe(true);
    expect(far.scene.press.anchor).toBe(far.sites[0].direction);
  });
});

// A scene with two rocks standing, for what the shared room has to say about them.
function roomScene() {
  const save = readMiningSave(null);
  const specimen = { kind: "basalt" as const, rarity: "common" as const, id: "basalt:common" as const };
  const sites = [
    { id: "near", direction: towards(0, 0.5), size: 1, turn: 0, specimen },
    { id: "far", direction: towards(0, 20), size: 1, turn: 0, specimen },
  ];
  const collect = vi.fn();
  const manager = Object.create(MiningScene.prototype) as {
    pops: unknown[];
    setRoom: (events: unknown[], taken: ReadonlySet<string>) => void;
    settle: (ids: readonly string[]) => void;
    events: unknown[]; taken: ReadonlySet<string>; pending: Set<string>; sites: typeof sites;
  };
  Object.assign(manager, {
    blocked: false, sites, getSave: () => save, collect, rebuild: vi.fn(),
    pending: new Set<string>(), taken: new Set<string>(), events: [],
    controls: { target: new THREE.Vector3(towards(0, 0).x, towards(0, 0).y, towards(0, 0).z).multiplyScalar(100) },
    health: new MiningHealth(), hpShown: new Map(), pops: [], scene: new THREE.Scene(),
    mesh: new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial(), 1),
    ground: { radiusAt: () => 100 },
  });
  return { manager, collect, sites };
}

// The room says where the piles are and which rare rocks are gone.
describe("what the room says", () => {
  it("draws the room's piles, and leaves out the rocks somebody else took", () => {
    const { manager, sites } = roomScene();
    const pile = eventAt(5, Date.now() + 1000);
    const rebuild = vi.fn();
    Object.assign(manager, { rebuild, taken: new Set<string>() });
    manager.setRoom([pile], new Set([sites[0].id]));
    expect(rebuild).toHaveBeenCalledTimes(1);
    expect(manager.events).toEqual([pile]);
    expect(manager.taken.has(sites[0].id)).toBe(true);
  });

  it("takes a rare rock out of the ground while the room is being asked", () => {
    const { manager, collect } = roomScene();
    const rebuild = vi.fn();
    Object.assign(manager, { rebuild, sites: [...manager.sites, prizedSite] });
    // A press that empties a rare rock: it stops being drawn before the answer.
    (manager as unknown as { hold: (ids: string[]) => void }).hold([prizedSite.id, manager.sites[0].id]);
    expect(manager.pending.has(prizedSite.id)).toBe(true);
    // A common rock is ours as it is picked up, so it never waits.
    expect(manager.pending.has(manager.sites[0].id)).toBe(false);
    manager.settle([prizedSite.id]);
    expect(manager.pending.size).toBe(0);
    expect(rebuild).toHaveBeenCalledTimes(1);
    // Nothing to settle is nothing to redraw.
    manager.settle([prizedSite.id]);
    expect(rebuild).toHaveBeenCalledTimes(1);
    expect(collect).not.toHaveBeenCalled();
  });
});
