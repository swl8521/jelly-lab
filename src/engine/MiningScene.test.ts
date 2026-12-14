import { describe, expect, it, vi } from "vitest";
import { MiningScene } from "./MiningScene";
import { readMiningSave } from "../shared/mining";
import { CLICKS_PER_ROCK, MiningHealth } from "../shared/MiningHealth";
import { towards } from "../world/moon";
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
    cancel: () => void;
    move: (event: Partial<PointerEvent>) => void;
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
  it("takes a third of a rock per click, on release, and nothing while merely held", () => {
    const { scene } = input();
    scene.down(click);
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

  it("blocks collection under the inventory and cancels for rotation or a second finger", () => {
    const { scene } = input();
    scene.blocked = true; scene.down(click); scene.up(click);
    expect(scene.damageAt).not.toHaveBeenCalled();
    scene.blocked = false;
    scene.down(click); scene.down({ ...click, button: 2 }); scene.up(click);
    scene.down(click); scene.down({ ...click, isPrimary: false, pointerId: 2 }); scene.up(click);
    expect(scene.damageAt).not.toHaveBeenCalled();
  });

  it("never turns an empty-ground camera drag into collection", () => {
    const { scene } = input();
    scene.hit.mockReturnValue(null);
    scene.down(click); scene.up(click);
    expect(scene.damageAt).not.toHaveBeenCalled();
  });
});

// One rock is drained at a time, so one bar stands over the clicked rock.
function bars() {
  const save = readMiningSave(null);
  const spread = 0.5 / 173.74; // Half a unit apart on the sphere.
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
    hpBars: Array.from({ length: 3 }, () => {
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
  it("tracks a bar for the clicked rock, and for that rock alone", () => {
    const scene = bars().scene;
    expect(scene.damageAt(0, 0, 0.2)).toBe(true);
    expect(scene.hpShown.size).toBe(1);
    expect([...scene.hpShown.values()].map(shown => shown.hp)).toEqual([0.8]);
  });

  it("shows a bar for the tracked rock, then hides it once it expires", () => {
    const scene = bars().scene;
    scene.damageAt(0, 0, 0.2);
    const until = [...scene.hpShown.values()][0].until;
    scene.updateHP(performance.now() + 500);
    const shown = scene.hpBars.filter(bar => bar.group.visible);
    expect(shown).toHaveLength(1);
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
