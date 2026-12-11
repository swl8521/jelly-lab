import { describe, expect, it, vi } from "vitest";
import { MiningScene } from "./MiningScene";
import { AREA_LIMIT, readMiningSave } from "../shared/mining";
import { CLICKS_PER_ROCK, HOLD_DURATION_MS, MiningHealth } from "../shared/MiningHealth";
import { MOON_SPHERE_RADIUS } from "../world/moon";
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
    down: (event: Partial<PointerEvent>) => void;
    up: (event: Partial<PointerEvent>) => void;
    cancel: () => void; tickHarvest: (now: number) => void;
  };
  Object.assign(scene, { blocked: false, press: null,
    renderer: { domElement: { setPointerCapture: vi.fn() } },
    getSave: () => save,
    hit: vi.fn(() => ({ id: "0:0/0" })), damageAt: vi.fn(() => true) });
  return { scene, save, start };
}
const click = { button: 0, isPrimary: true, pointerId: 1, clientX: 50, clientY: 60 };
const damage = (scene: { damageAt: ReturnType<typeof vi.fn> }) =>
  scene.damageAt.mock.calls.reduce((sum, call) => sum + (call[2] as number), 0);

describe("mining input", () => {
  it("takes a fifth of a rock per click, on release, and nothing while merely held", () => {
    const { scene, start } = input();
    scene.down(click);
    scene.tickHarvest(start + HOLD_DURATION_MS * 2);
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
    save.hold = true;
    scene.down(click);
    scene.tickHarvest(start + 100);
    expect(scene.damageAt).not.toHaveBeenCalled();
    let now = start + 300;
    scene.tickHarvest(now);
    for (let frame = 0; frame < 300; frame++) { now += 1000 / 60; scene.tickHarvest(now); }
    expect(damage(scene)).toBeCloseTo((now - start) / HOLD_DURATION_MS, 1);
    expect(damage(scene)).toBeGreaterThan(1);
  });

  it("stops holding on release and adds no extra click", () => {
    const { scene, save, start } = input();
    save.hold = true;
    scene.down(click); scene.tickHarvest(start + 400);
    const held = scene.damageAt.mock.calls.length;
    scene.up(click);
    scene.tickHarvest(start + 800);
    expect(scene.damageAt).toHaveBeenCalledTimes(held);
  });

  it("blocks collection under the inventory and cancels for rotation or a second finger", () => {
    const { scene, save, start } = input();
    save.hold = true;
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
    save.hold = true; scene.hit.mockReturnValue(null);
    scene.down(click); scene.tickHarvest(start + 1000); scene.up(click);
    expect(scene.damageAt).not.toHaveBeenCalled();
  });
});

// Range mining needs a bar over every rock it drains, not only the clicked one.
function bars(area: boolean) {
  const save = { ...readMiningSave(null), area };
  const spread = 0.5 / MOON_SPHERE_RADIUS; // Half a unit apart, so AREA_RADIUS covers five rocks.
  const sites = Array.from({ length: 8 }, (_, index) => ({
    id: `0:0/${index}`, direction: new THREE.Vector3(1, index * spread, 0).normalize(),
    size: 1, turn: 0, specimen: { kind: "basalt", rarity: "common", id: "basalt:common" },
  }));
  const scene = Object.create(MiningScene.prototype) as {
    hpShown: Map<string, { hp: number; shown: number; until: number }>;
    hpBars: { group: THREE.Group; fill: THREE.Mesh }[];
    damageAt: (x: number, y: number, amount: number) => boolean;
    updateHP: (now: number) => void;
  };
  Object.assign(scene, {
    sites, getSave: () => save, health: new MiningHealth(), hpShown: new Map(),
    hpBars: Array.from({ length: AREA_LIMIT }, () => {
      const group = new THREE.Group(); const fill = new THREE.Mesh();
      group.add(fill); return { group, fill };
    }),
    camera: new THREE.PerspectiveCamera(), ground: { radiusAt: () => 100 },
    lastFrame: 0, hit: () => sites[0],
  });
  return scene;
}

describe("mining health bars", () => {
  it("tracks one bar per rock in range, and only the clicked rock without the upgrade", () => {
    expect(bars(false).damageAt(0, 0, 0.2)).toBe(true);
    const single = bars(false); single.damageAt(0, 0, 0.2);
    expect(single.hpShown.size).toBe(1);
    const ranged = bars(true); ranged.damageAt(0, 0, 0.2);
    expect(ranged.hpShown.size).toBe(AREA_LIMIT);
    expect([...ranged.hpShown.values()].map(shown => shown.hp)).toEqual(Array(AREA_LIMIT).fill(0.8));
  });

  it("shows a bar for each tracked rock, then hides them once they expire", () => {
    const scene = bars(true);
    scene.damageAt(0, 0, 0.2);
    const until = [...scene.hpShown.values()][0].until;
    scene.updateHP(performance.now() + 500);
    expect(scene.hpBars.filter(bar => bar.group.visible)).toHaveLength(AREA_LIMIT);
    for (const bar of scene.hpBars) {
      expect(bar.fill.scale.x).toBeLessThan(1);
      expect(bar.fill.scale.x).toBeGreaterThan(0.8);
      expect(bar.group.position.length()).toBeCloseTo(101.1);
    }
    scene.updateHP(until + 1);
    expect(scene.hpShown.size).toBe(0);
    expect(scene.hpBars.some(bar => bar.group.visible)).toBe(false);
  });
});
