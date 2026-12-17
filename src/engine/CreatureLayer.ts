import * as THREE from "three";
import { MOON_SPHERE_RADIUS } from "../world/moon";
import {
  coreColourOf, coreLightOf, creatureAt, floatOf, justBorn, risenBy, sizeOf,
  type Creature,
} from "../shared/creatures";

/**
 * The creatures, drawn where the clock says they are.
 *
 * A pool rather than a mesh per creature: at most a handful are ever within
 * sight on a Moon a thousand units round, and the ones that are change as the
 * player walks. So a fixed set of bodies is built once and lent to whichever
 * creatures are near, newest lease first - nothing is created or thrown away
 * while the page is open.
 *
 * Each body is a rock with a glowing core and a few chips going round it. The
 * rock is the Moon's own material, because that is what the creature is made
 * of: a signal from the Earth reached the surface and what was lying there
 * stood up. Every one of them is walking - nothing sleeps and nothing is a
 * fossil (로드맵 A절 3-바) - so they are all lit and all turning. **How
 * bright the core is says how many stones it has fetched.**
 */

/** How far from the middle of the view a creature is drawn at all, in units. */
export const SIGHT = 60;
/**
 * How many can be drawn at once.
 *
 * Not a limit on how many may live - there is none of those any more
 * (로드맵 A절 6-라) - but on how many are drawn. Twelve was more than were
 * ever within sight together when a hundred was the ceiling; with the ceiling
 * gone, "the nearest twelve" would become a lie about a crowded Moon. Forty
 * eight bodies, haloes and chips together is some 340 objects, which three.js
 * carries without trouble.
 */
const POOL = 48;
/** How many chips go round a body, at most. One more every other level. */
const CHIPS = 5;

interface Body {
  group: THREE.Group;
  rock: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  core: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  halo: THREE.Sprite;
  chips: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
  /** Which creature is using this body, for the click to answer with. */
  id: string | null;
}

/** A soft round glow, drawn once and worn by every core. */
function haloTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const paint = canvas.getContext("2d")!;
  const glow = paint.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, "rgba(255,255,255,0.9)");
  glow.addColorStop(0.35, "rgba(255,255,255,0.35)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  paint.fillStyle = glow;
  paint.fillRect(0, 0, 64, 64);
  const face = new THREE.CanvasTexture(canvas);
  face.colorSpace = THREE.SRGBColorSpace;
  return face;
}

/** A lump of rock, the shape `LunarMineral` makes but of its own size. */
function lump(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(0.42, 1);
  const positions = geometry.getAttribute("position");
  for (let corner = 0; corner < positions.count; corner++) {
    const x = positions.getX(corner), y = positions.getY(corner), z = positions.getZ(corner);
    const wobble = 1 + Math.sin(x * 17 + y * 11 + z * 7) * 0.12;
    positions.setXYZ(corner, x * wobble, y * wobble * 0.78, z * wobble * 0.9);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export class CreatureLayer {
  readonly group = new THREE.Group();
  private bodies: Body[] = [];
  private rows: readonly Creature[] = [];
  /**
   * When this page first drew each creature, by its own clock.
   *
   * Only a newly born one is ever asked about - see `BIRTH_FRESH_MS` - but
   * the mark is kept for all of them, because which ones count is a question
   * for the drawing and not for this.
   */
  private firstDrawn = new Map<string, number>();
  private halo = haloTexture();
  private lift = 1;
  private shape = lump();
  private chipShape = new THREE.IcosahedronGeometry(0.1, 0);

  constructor() {
    for (let spare = 0; spare < POOL; spare++) {
      const group = new THREE.Group();
      group.visible = false;
      const rock = new THREE.Mesh(this.shape, new THREE.MeshStandardMaterial({
        color: 0x8d8792, roughness: 0.95, flatShading: true,
        emissive: new THREE.Color(0x000000), emissiveIntensity: 1,
      }));
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xffffff }));
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.halo, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      const chips = Array.from({ length: CHIPS }, () => new THREE.Mesh(this.chipShape,
        new THREE.MeshStandardMaterial({ color: 0x9c94a0, roughness: 1, flatShading: true })));
      group.add(rock, core, halo, ...chips);
      this.group.add(group);
      this.bodies.push({ group, rock, core, halo, chips, id: null });
    }
  }

  /** What the room says is on the Moon. Nothing is drawn until this is told. */
  set(rows: readonly Creature[]) {
    this.rows = rows;
    // A creature that has left takes its mark with it, so the map cannot
    // outgrow the Moon.
    if (this.firstDrawn.size > rows.length) {
      const here = new Set(rows.map(one => one.id));
      for (const id of this.firstDrawn.keys()) if (!here.has(id)) this.firstDrawn.delete(id);
    }
  }

  /**
   * Draws the creatures near this point.
   *
   * `now` is the server's clock, which is what every position is worked out
   * from; `drawnAt` is this browser's own, for the bobbing and the spin -
   * nobody compares those between two screens.
   */
  /**
   * How much bigger than life the bodies are drawn, and how much further.
   *
   * One at walking height. From high up a creature is about a unit on a ball
   * of 173.74, which is nothing at all, so the camera's height grows it (and
   * widens what counts as in sight by the same amount) until it reads as a
   * dot the way the map's dots do (2026-12-15 사용자 요청).
   */
  setLift(lift: number): void {
    this.lift = Math.max(1, lift);
  }

  draw(
    focus: THREE.Vector3,
    now: number,
    drawnAt: number,
    radiusAt: (x: number, y: number, z: number) => number,
  ) {
    const middle = focus.clone().normalize();
    const near: { one: Creature; at: THREE.Vector3; away: number }[] = [];
    for (const one of this.rows) {
      const where = creatureAt(one, now);
      const at = new THREE.Vector3(where.x, where.y, where.z);
      // Along the ground, in units: the angle between the two directions.
      const away = Math.acos(Math.min(1, Math.max(-1, at.dot(middle)))) * MOON_SPHERE_RADIUS;
      // Half the way round the ball is as far as sight can reach.
      if (away <= Math.min(SIGHT * this.lift, MOON_SPHERE_RADIUS * Math.PI)) near.push({ one, at, away });
    }
    near.sort((first, second) => first.away - second.away);

    near.slice(0, POOL).forEach(({ one, at }, index) => {
      const body = this.bodies[index];
      const size = sizeOf(one) * this.lift;
      const colour = new THREE.Color(coreColourOf(one.botType, one.id));

      // Being born: still rising out of the ground, and brighter for it.
      // Timed from when this page first saw it rather than from the birth
      // itself, because the news arrives a poll late. `BIRTH_FRESH_MS` says
      // why, and keeps an old creature from rising for every passer-by.
      let began = this.firstDrawn.get(one.id);
      if (began === undefined) {
        began = drawnAt;
        this.firstDrawn.set(one.id, began);
      }
      const risen = justBorn(one, now) ? risenBy(drawnAt - began) : 1;

      body.id = one.id;
      body.group.visible = true;
      body.group.position.copy(at).multiplyScalar(
        radiusAt(at.x, at.y, at.z) + floatOf(one, drawnAt)
        // Buried by its own height at the moment it is born, so it comes up
        // through the surface rather than fading in over it.
        - (1 - risen) * (size + 0.9),
      );
      // Standing up out of the ground, whichever part of the ball it is on.
      body.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), at);
      body.group.scale.setScalar(size);

      // The core's light is the stones it has fetched, from 0.85 to 1.30
      // (로드맵 A절 4). The crawler's visits make it big; the stones make it
      // bright. One a person can add to, one a person cannot - so the one
      // they can has a ceiling.
      const charge = coreLightOf(one);
      // The flare of the signal arriving, gone by the time it stands.
      const flare = (1 - risen) ** 2;
      body.rock.material.color.set(0x8d8792);
      body.rock.material.emissive.copy(colour).multiplyScalar(charge * 0.5);
      body.core.material.color.copy(colour).lerp(new THREE.Color(0xffffff), charge * 0.4);
      body.core.position.set(0, 0.42, 0);
      body.core.scale.setScalar(0.7 + charge * 0.5 + flare * 0.8);
      body.halo.material.color.copy(colour);
      body.halo.material.opacity = Math.min(1, charge * 0.75 + flare * 0.6);
      body.halo.position.set(0, 0.42, 0);
      body.halo.scale.setScalar(1.6 + charge * 1.2 + flare * 2.6);

      // One chip at the first level, one more every other level after it.
      const flying = Math.min(CHIPS, 1 + Math.floor(one.level / 2));
      const spin = drawnAt / 1000;
      body.chips.forEach((chip, place) => {
        chip.visible = place < flying;
        if (!chip.visible) return;
        const turn = spin * (0.5 + place * 0.1) + (place / flying) * Math.PI * 2;
        const lift = 0.3 + place * 0.14;
        // The chips are thrown out as it rises: at the moment of birth they
        // are still in the rock.
        const reach = (0.52 + place * 0.05) * risen;
        chip.position.set(Math.cos(turn) * reach, lift, Math.sin(turn) * reach);
        chip.scale.setScalar(risen);
        chip.material.color.set(0x9c94a0);
      });
    });

    for (let rest = Math.min(near.length, POOL); rest < this.bodies.length; rest++) {
      this.bodies[rest].group.visible = false;
      this.bodies[rest].id = null;
    }
  }

  /** Which creature is under this ray, if any. */
  /**
   * Where one creature is, by its id, or null if it is not on the Moon.
   *
   * For the camera that follows one: it has to know where the creature is
   * whether or not the creature is being drawn, because the whole point is
   * that it is somewhere else now.
   */
  placeOf(id: string, now: number): THREE.Vector3 | null {
    const one = this.rows.find(row => row.id === id);
    if (!one) return null;
    const where = creatureAt(one, now);
    return new THREE.Vector3(where.x, where.y, where.z);
  }

  hit(ray: THREE.Raycaster): { id: string; distance: number } | null {
    const shown = this.bodies.filter(body => body.group.visible);
    const found = ray.intersectObjects(shown.flatMap(body =>
      [body.rock, body.core, ...body.chips.filter(chip => chip.visible)]), false)[0];
    if (!found) return null;
    let node: THREE.Object3D | null = found.object;
    while (node) {
      const body = shown.find(one => one.group === node);
      if (body?.id) return { id: body.id, distance: found.distance };
      node = node.parent;
    }
    return null;
  }

  dispose() {
    for (const body of this.bodies) {
      body.rock.material.dispose();
      body.core.material.dispose();
      body.core.geometry.dispose();
      body.halo.material.dispose();
      for (const chip of body.chips) chip.material.dispose();
    }
    this.shape.dispose();
    this.chipShape.dispose();
    this.halo.dispose();
    this.bodies = [];
    this.firstDrawn.clear();
    this.group.clear();
  }
}
