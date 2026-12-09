import * as THREE from "three";
import { makeLunarMineral, mineralAt, type LunarMineral } from "./LunarMineral";
import { MINERAL_INVENTORY_EVENT, type MineralInventory } from "../shared/lunarMinerals";
import { spherePartition } from "../shared/partition";
import type { SharedSnapshot } from "../shared/SharedWorld";
import {
  chargeSeed, readConquestBook, readCollectedItems, SEED_CHAPTER_KEY, SEED_ITEMS_KEY,
  SEED_REST_RADIUS, SEED_REWARDS, randomRoomReward, roomSiteCount, seedSites,
  type RoomProgress, type ConquestBook, type SeedReward,
} from "../shared/awakening";

export interface AwakeningView {
  awake: number; total: number; complete: boolean; captured: number[]; charge: number;
  distance: number; wearing: boolean; returnCode: string | null; moving: boolean;
  reward: string | null; roomKey: string; collected: number; epoch: string; minerals: string[];
  inventory: MineralInventory;
}
interface Seed {
  direction: THREE.Vector3; group: THREE.Group; core: THREE.Group; mineral: LunarMineral;
  materials: THREE.MeshStandardMaterial[];
  ring: THREE.Mesh; ringFill: THREE.Mesh; hitArea: THREE.Mesh; garden: THREE.Group; charge: number;
}

const RING_SEGMENTS = 128;

/** Only the current room has meshes; completed rooms and rewards stay in the browser book. */
export class AwakeningTrial {
  readonly group = new THREE.Group();
  private seeds: Seed[] = [];
  private owner: number | undefined;
  private previous = 0;
  private epoch = "";
  private lastView = "";
  private activeKey = "";
  private progress: RoomProgress | null = null;
  private book: ConquestBook = { rooms: {}, wearing: true, equipped: null, inventory: {} };
  private rewardId = "";
  private collected: string[] = [];
  private ornament = new THREE.Group();
  moving = false;
  private resting = false;
  get shouldRest(): boolean { return this.resting; }

  private readonly radiusAt: (x: number, y: number, z: number) => number;
  private readonly report: (view: AwakeningView) => void;
  private readonly random: () => number;

  constructor(radiusAt: (x: number, y: number, z: number) => number,
    report: (view: AwakeningView) => void, random: () => number = Math.random) {
    this.radiusAt = radiusAt;
    this.report = report;
    this.random = random;
    try {
      this.book = readConquestBook(localStorage.getItem(SEED_CHAPTER_KEY));
      this.collected = readCollectedItems(localStorage.getItem(SEED_ITEMS_KEY)
        ?? localStorage.getItem("jelly-lab.seed-items.v1"));
    } catch { /* Storage is optional. */ }
  }

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      }
    });
    this.group.clear();
    this.seeds = [];
    this.previous = 0;
    this.resting = false;
    this.lastView = "";
    this.activeKey = "";
    this.progress = null;
    this.rewardId = "";
    this.ornament = new THREE.Group();
  }

  /** Restart this room for testing; other rooms and collected items are preserved. */
  reset(): void {
    if (this.activeKey) delete this.book.rooms[this.activeKey];
    this.save();
    this.dispose();
    this.moving = false;
  }

  toggleAdornment(): void { this.book.wearing = !this.book.wearing; this.save(); }

  private save(): void {
    try { localStorage.setItem(SEED_CHAPTER_KEY, JSON.stringify(this.book)); } catch { /* Storage is optional. */ }
    // Storage events only reach other tabs; notify an already-open inventory in this page too.
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(MINERAL_INVENTORY_EVENT,
      { detail: { ...this.book.inventory } }));
  }

  pick(ray: THREE.Raycaster): THREE.Vector3 | null {
    this.group.updateMatrixWorld(true);
    const hit = ray.intersectObjects(this.seeds.flatMap((seed) => [seed.core, seed.hitArea]), true)[0];
    if (!hit) return null;
    const seed = this.seeds.find((one) => one.core.getObjectById(hit.object.id) !== undefined || one.hitArea === hit.object);
    if (!seed) return null;
    return ray.ray.origin.clone().sub(seed.group.position).dot(seed.direction) > 0 ? seed.group.position.clone() : null;
  }

  receive(snapshot: SharedSnapshot): void {
    if (snapshot.you !== undefined) this.owner = snapshot.you;
    if (this.epoch !== String(snapshot.epoch)) { this.dispose(); this.epoch = String(snapshot.epoch); }
    const now = performance.now();
    let dt = this.previous ? (now - this.previous) / 1000 : 0;
    this.previous = now;
    const body = snapshot.bodies.find((one) => one.owner === this.owner);
    this.resting = false;
    if (!body || document.hidden) return;
    const centre = new THREE.Vector3();
    for (let i = 0; i < body.positions.length; i += 3) {
      centre.x += body.positions[i]; centre.y += body.positions[i + 1]; centre.z += body.positions[i + 2];
    }
    centre.divideScalar(body.positions.length / 3);
    const roomKey = spherePartition().keyOf(centre);
    if (roomKey !== this.activeKey) {
      this.dispose();
      dt = 0;
      this.previous = now;
      this.activeKey = roomKey;
      this.progress = this.book.rooms[roomKey] ?? { awake: Array<boolean>(roomSiteCount(roomKey)).fill(false), rewardId: null };
      this.book.rooms[roomKey] = this.progress;
      this.save();
      this.plant(centre);
    }
    const progress = this.progress!;
    let nearest = Infinity;
    let active = 0;
    let changed = false;
    const grounded = Math.abs(centre.length() - this.radiusAt(centre.x, centre.y, centre.z)) < 1.8;
    for (const [index, seed] of this.seeds.entries()) {
      const radius = this.radiusAt(seed.direction.x, seed.direction.y, seed.direction.z);
      seed.group.position.copy(seed.direction).multiplyScalar(radius + 0.12);
      const distance = centre.clone().normalize().distanceTo(seed.direction) * radius;
      if (seed.charge < 1 && distance < SEED_REST_RADIUS && grounded) this.resting = true;
      const before = seed.charge;
      seed.charge = chargeSeed(seed.charge, distance < SEED_REST_RADIUS && grounded, dt);
      if (seed.charge > 0.999999) seed.charge = 1;
      if (before < 1 && seed.charge === 1) {
        progress.awake[index] = true;
        const id = seed.mineral.id;
        this.book.inventory[id] = (this.book.inventory[id] ?? 0) + 1;
        changed = true;
      }
      seed.garden.visible = seed.charge === 1;
      seed.core.scale.setScalar(1 + seed.charge * 0.08);
      // The dim full circle stays visible; reveal the bright arc clockwise with progress.
      seed.ringFill.geometry.setDrawRange(0, Math.round(seed.charge * RING_SEGMENTS) * 6);
      if (index === 0 && distance < 2 && snapshot.code
        && (progress.returnCode !== snapshot.code || progress.epoch !== this.epoch)) {
        progress.returnCode = snapshot.code; progress.epoch = this.epoch; changed = true;
      }
      if (seed.charge < 1 && distance < nearest) { nearest = distance; active = seed.charge; }
    }
    const complete = progress.awake.every(Boolean);
    if (complete && !progress.rewardId) {
      const reward = randomRoomReward(this.random);
      progress.rewardId = reward.id;
      this.book.equipped = reward.id;
      if (!this.collected.includes(reward.id)) this.collected.push(reward.id);
      try { localStorage.setItem(SEED_ITEMS_KEY, JSON.stringify(this.collected)); } catch { /* Storage is optional. */ }
      changed = true;
    }
    if (changed) this.save();
    const equipped = SEED_REWARDS.find((reward) => reward.id === this.book.equipped);
    if (equipped && this.rewardId !== equipped.id) { this.makeReward(equipped); this.rewardId = equipped.id; }
    this.ornament.visible = equipped !== undefined && this.book.wearing;
    this.ornament.position.copy(centre).addScaledVector(centre.clone().normalize(), body.scale * 0.65);
    this.ornament.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), centre.clone().normalize());
    const view: AwakeningView = {
      awake: progress.awake.filter(Boolean).length, total: this.seeds.length, complete,
      captured: progress.awake.flatMap((awake, index) => awake ? [index + 1] : []),
      reward: SEED_REWARDS.find((reward) => reward.id === progress.rewardId)?.name ?? null,
      collected: this.collected.length, epoch: this.epoch, roomKey, wearing: this.book.wearing,
      minerals: this.seeds.map((seed) => seed.mineral.name),
      inventory: { ...this.book.inventory },
      returnCode: progress.epoch === this.epoch ? progress.returnCode ?? null : null,
      moving: this.moving, charge: Math.round(active * 100), distance: Number.isFinite(nearest) ? Math.round(nearest) : 0,
    };
    const signature = JSON.stringify(view);
    if (signature !== this.lastView) { this.lastView = signature; this.report(view); }
  }

  animate(time: number): void {
    this.seeds.forEach((seed, i) => {
      const light = 0.08 + seed.charge * 0.2 + Math.sin(time * 1.4 + i) * 0.015;
      seed.materials.forEach((material) => { material.emissiveIntensity = light; });
    });
  }

  private makeReward(reward: SeedReward): void {
    for (const child of this.ornament.children) {
      if (!(child instanceof THREE.Mesh)) continue;
      child.geometry.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach((material) => material.dispose());
    }
    this.ornament.clear();
    const add = (geometry: THREE.BufferGeometry, x: number, y: number, z: number, color = reward.color as number) => {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color }));
      mesh.position.set(x, y, z);
      this.ornament.add(mesh);
      return mesh;
    };
    switch (reward.kind) {
      case "sprout":
        add(new THREE.CylinderGeometry(0.025, 0.035, 0.4, 6), 0, 0.16, 0);
        for (const side of [-1, 1]) {
          const leaf = add(new THREE.SphereGeometry(0.16, 10, 6), side * 0.13, 0.32, 0);
          leaf.scale.set(1.25, 0.35, 0.65);
          leaf.rotation.z = side * 0.45;
        }
        break;
      case "flower":
        add(new THREE.CylinderGeometry(0.025, 0.025, 0.3, 6), 0, 0.12, 0, 0x8de0a4);
        for (let i = 0; i < 5; i++) {
          const angle = i * Math.PI * 2 / 5;
          add(new THREE.SphereGeometry(0.13, 10, 6), Math.cos(angle) * 0.17, 0.3, Math.sin(angle) * 0.17)
            .scale.set(1, 0.5, 1);
        }
        add(new THREE.SphereGeometry(0.1, 10, 6), 0, 0.33, 0, 0xffdb87);
        break;
      case "crystal":
        for (let i = 0; i < 3; i++) add(new THREE.ConeGeometry(0.11, i === 1 ? 0.6 : 0.4, 5), (i - 1) * 0.17, 0.22, 0);
        break;
      case "stars":
        add(new THREE.TorusGeometry(0.32, 0.025, 6, 32), 0, 0.2, 0).rotation.x = Math.PI / 2;
        for (let i = 0; i < 5; i++) {
          const angle = i * Math.PI * 2 / 5;
          add(new THREE.OctahedronGeometry(0.085), Math.cos(angle) * 0.32, 0.2, Math.sin(angle) * 0.32);
        }
        break;
      case "crescent":
        add(new THREE.TorusGeometry(0.24, 0.065, 8, 28, Math.PI * 1.5), 0, 0.25, 0).rotation.z = Math.PI / 4;
        add(new THREE.OctahedronGeometry(0.07), 0.26, 0.43, 0, 0xffdb87);
        break;
      case "mushroom":
        add(new THREE.CylinderGeometry(0.08, 0.1, 0.28, 10), 0, 0.12, 0, 0xffedda);
        add(new THREE.SphereGeometry(0.34, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.24, 0);
        break;
    }
  }

  private plant(centre: THREE.Vector3): void {
    const roomCentre = spherePartition().centreOf(spherePartition().keyOf(centre));
    centre = new THREE.Vector3(roomCentre.x, roomCentre.y ?? 0, roomCentre.z);
    for (const [index, site] of seedSites(centre).entries()) {
      const direction = new THREE.Vector3(site.x, site.y, site.z);
      const group = new THREE.Group();
      group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
      const mineral = mineralAt(this.activeKey, index);
      const core = makeLunarMineral(mineral);
      // The ring is raised 0.12 above the terrain; the specimen rests just 0.02 above it.
      core.position.y = -0.1;
      core.rotation.y = index * 0.9;
      const materials: THREE.MeshStandardMaterial[] = [];
      core.traverse((object) => {
        if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) materials.push(object.material);
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.3, 1.5, 48),
        new THREE.MeshBasicMaterial({ color: mineral.accent, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      const ringFill = new THREE.Mesh(
        new THREE.RingGeometry(1.3, 1.5, RING_SEGMENTS, 1, Math.PI / 2, -Math.PI * 2),
        new THREE.MeshBasicMaterial({ color: mineral.accent, transparent: true, opacity: 0.95,
          side: THREE.DoubleSide, depthWrite: false }),
      );
      ringFill.name = "investigation-fill";
      ringFill.rotation.x = -Math.PI / 2;
      ringFill.position.y = 0.008;
      ringFill.geometry.setDrawRange(0, 0);
      const hitArea = new THREE.Mesh(new THREE.CircleGeometry(1.65, 48),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
      hitArea.rotation.x = -Math.PI / 2;
      const garden = new THREE.Group();
      for (let i = 0; i < 5; i++) {
        const angle = i * Math.PI * 2 / 5;
        const chip = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09 + (i % 2) * 0.03),
          new THREE.MeshStandardMaterial({ color: mineral.color, roughness: mineral.roughness,
            metalness: mineral.metalness, flatShading: true }));
        const chipRadius = 0.09 + (i % 2) * 0.03;
        chip.position.set(Math.cos(angle) * 0.72, chipRadius - 0.1, Math.sin(angle) * 0.72);
        chip.rotation.set(i * 0.3, i, i * 0.6);
        garden.add(chip);
      }
      garden.visible = false;
      const dots = new THREE.Group();
      for (let dot = 0; dot <= index; dot++) {
        const marker = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0xffe4a3 }));
        marker.position.set((dot - index / 2) * 0.2, 1.3, 0);
        dots.add(marker);
      }
      group.add(core, ring, hitArea, garden, dots, ringFill);
      this.group.add(group);
      this.seeds.push({ direction, group, core, mineral, materials, ring, ringFill, hitArea, garden, charge: this.progress?.awake[index] ? 1 : 0 });
    }
    this.group.add(this.ornament);
  }
}
