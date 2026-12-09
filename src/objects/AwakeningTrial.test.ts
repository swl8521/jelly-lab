import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { SharedWorld } from "../shared/SharedWorld";
import { AwakeningTrial, type AwakeningView } from "./AwakeningTrial";
import { SEED_CHAPTER_KEY, SEED_ITEMS_KEY, roomSiteCount } from "../shared/awakening";
import { spherePartition } from "../shared/partition";
import { bandCount, columnCount } from "../shared/sphereCells";
import { AutoWalk } from "../interaction/AutoWalk";
import { MOON_SPHERE_RADIUS } from "../world/moon";
import { bodyCentre, settle } from "../shared/roundTesting";
import { MINERAL_INVENTORY_EVENT } from "../shared/lunarMinerals";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function storage() {
  const held = new Map<string, string>();
  vi.stubGlobal("document", { hidden: false });
  vi.stubGlobal("localStorage", { getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => held.set(key, value), removeItem: (key: string) => held.delete(key) });
  return held;
}
function roomWithCount(count: number) {
  for (let band = 0; band < bandCount(); band++) for (let column = 0; column < columnCount(band); column++) {
    if (roomSiteCount(`${band}:${column}`) === count) return `${band}:${column}`;
  }
  throw new Error("Missing room");
}

describe("capturing rooms", () => {
  it("walks to a clicked site and holds in the centre until captured", () => {
    storage();
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const world = new SharedWorld({ now: () => now });
    world.addJelly("mine"); settle(world, 1);
    let view: AwakeningView | undefined;
    const trial = new AwakeningTrial(() => MOON_SPHERE_RADIUS, (next) => { view = next; });
    const send = () => { const snapshot = world.snapshot(); snapshot.you = snapshot.bodies[0].owner; trial.receive(snapshot); };
    send();
    const from = bodyCentre(world);
    const seed = trial.group.children[0].position.clone();
    const up = seed.clone().normalize();
    const target = trial.pick(new THREE.Raycaster(seed.clone().addScaledVector(up, 8), up.negate()));
    expect(target).not.toBeNull();
    const walk = new AutoWalk(); walk.start(target!, now);
    let passedEdge = false;
    for (let i = 0; i < 900 && (view?.awake ?? 0) < 1; i++) {
      now += 1000 / 60;
      if (trial.shouldRest) world.rest("mine");
      else { const push = walk.push(bodyCentre(world), now); if (push) world.push("mine", push.x, push.z); }
      world.advance(1 / 60); send();
      const distance = new THREE.Vector3().copy(bodyCentre(world)).normalize().distanceTo(seed.clone().normalize()) * MOON_SPHERE_RADIUS;
      if (distance > 0.8 && distance < 1.5 && !trial.shouldRest) passedEdge = true;
    }
    expect(view?.awake).toBe(1);
    expect(passedEdge).toBe(true);
    const to = bodyCentre(world);
    expect(new THREE.Vector3(to.x, to.y, to.z).normalize().distanceTo(seed.normalize()) * MOON_SPHERE_RADIUS).toBeLessThan(0.65);
    expect(Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z)).toBeGreaterThan(2);
    trial.dispose();
  });

  it("switches rooms lazily, grants once on unlock, and restores without rerolling", () => {
    const held = storage();
    const inventoryWindow = new EventTarget();
    vi.stubGlobal("window", inventoryWindow);
    let displayedInventory: unknown;
    inventoryWindow.addEventListener(MINERAL_INVENTORY_EVENT, (event) => {
      displayedInventory = (event as CustomEvent).detail;
    });
    let now = 1000;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    const world = new SharedWorld(); world.addJelly("mine");
    const snapshot = world.snapshot(); snapshot.you = snapshot.bodies[0].owner; snapshot.code = "ABCDE";
    const stand = (point: { x: number; y: number; z: number }) => {
      const centre = new THREE.Vector3(point.x, point.y, point.z).normalize().multiplyScalar(174.5);
      snapshot.bodies[0].positions = Array.from({ length: 64 }, () => centre.toArray()).flat();
    };
    let view: AwakeningView | undefined;
    const random = vi.fn(() => 0.3);
    const trial = new AwakeningTrial(() => 174, (next) => { view = next; }, random);
    const firstKey = roomWithCount(4);
    const first = spherePartition().centreOf(firstKey);
    stand({ x: first.x, y: first.y ?? 0, z: first.z }); trial.receive(snapshot);
    expect(view).toMatchObject({ total: 4, complete: false });
    const targets = trial.group.children.slice(0, 4).map((seed) => seed.position.clone());
    const fill = trial.group.children[3].getObjectByName("investigation-fill") as THREE.Mesh;
    const fillGeometry = fill.geometry;
    expect(fillGeometry.drawRange.count).toBe(0);
    expect((fill.material as THREE.MeshBasicMaterial).color.getHex()).not.toBe(0xd96b78);
    expect(new Set(view?.minerals).size).toBe(1);
    // Click inside the circle, outside its tiny core.
    const outward = targets[0].clone().normalize();
    const across = new THREE.Vector3(0, 1, 0).cross(outward).normalize();
    // A rock is a group of meshes. A side ray misses the ground disk and must pick a child mesh.
    trial.group.updateMatrixWorld(true);
    const rock = trial.group.children[0].children[0].children[0] as THREE.Mesh;
    rock.geometry.computeBoundingBox();
    const rockCentre = rock.geometry.boundingBox!.getCenter(new THREE.Vector3()).applyMatrix4(rock.matrixWorld);
    expect(trial.pick(new THREE.Raycaster(rockCentre.clone().addScaledVector(across, 2), across.clone().negate())))
      .not.toBeNull();
    const click = targets[0].clone().addScaledVector(across, 0.75);
    expect(trial.pick(new THREE.Raycaster(click.clone().addScaledVector(outward, 5), outward.negate()))).not.toBeNull();
    let specimens = 0;
    for (const target of targets.toReversed()) {
      stand(target);
      for (let i = 0; i < 32; i++) {
        now += 100; trial.receive(snapshot);
        if (target === targets[3] && i === 15) {
          expect(fillGeometry.drawRange.count).toBeGreaterThan(0);
          expect(fillGeometry.drawRange.count).toBeLessThan(fillGeometry.index!.count);
        }
      }
      specimens++;
      expect(Object.values(displayedInventory as Record<string, number>).reduce((sum, count) => sum + count, 0))
        .toBe(specimens);
    }
    expect((fill.material as THREE.MeshBasicMaterial).color.getHex()).toBe(0xd96b78);
    expect(fill.geometry).toBe(fillGeometry);
    expect(fillGeometry.drawRange.count).toBe(fillGeometry.index!.count);
    expect(view).toMatchObject({ awake: 4, total: 4, complete: true, reward: "달꽃 왕관", collected: 1 });
    expect(view?.inventory).toEqual({ rock: 4 });
    expect(displayedInventory).toEqual({ rock: 4 });
    expect(random).toHaveBeenCalledTimes(1);
    // No beacon or trail: exactly four sites and the wearable group.
    expect(trial.group.children).toHaveLength(5);
    const secondKey = roomWithCount(1);
    const second = spherePartition().centreOf(secondKey);
    stand({ x: second.x, y: second.y ?? 0, z: second.z }); now += 100; trial.receive(snapshot);
    expect(view).toMatchObject({ roomKey: secondKey, total: 1, complete: false });
    expect(trial.group.children).toHaveLength(2);
    stand({ x: first.x, y: first.y ?? 0, z: first.z }); now += 100; trial.receive(snapshot);
    expect(view).toMatchObject({ complete: true, reward: "달꽃 왕관" });
    expect(random).toHaveBeenCalledTimes(1);
    trial.dispose();
    const reroll = vi.fn(() => 0.99);
    const restored = new AwakeningTrial(() => 174, (next) => { view = next; }, reroll);
    restored.receive(snapshot);
    const restoredFill = restored.group.children[0].getObjectByName("investigation-fill") as THREE.Mesh;
    expect((restoredFill.material as THREE.MeshBasicMaterial).color.getHex()).toBe(0xd96b78);
    expect(view).toMatchObject({ complete: true, reward: "달꽃 왕관" });
    expect(reroll).not.toHaveBeenCalled();
    expect(view?.inventory).toEqual({ rock: 4 });
    restored.reset(); restored.receive(snapshot);
    expect(view).toMatchObject({ awake: 0, complete: false, collected: 1 });
    expect(view?.inventory).toEqual({ rock: 4 });
    expect(JSON.parse(held.get(SEED_CHAPTER_KEY)!).rooms[secondKey]).toBeDefined();
    expect(JSON.parse(held.get(SEED_ITEMS_KEY)!)).toEqual(["flower"]);
    restored.dispose();
  });
});
