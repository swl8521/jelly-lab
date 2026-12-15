import * as THREE from "three";
import { towards } from "../world/moon";
import type { MoonStone } from "../shared/stones";

/** How far from the view a stone is drawn, in units. 28 units is 280km. */
const SIGHT = 28;

/**
 * How many stones can be on screen at once.
 *
 * The Moon keeps every stone ever placed, and nothing but a creature takes
 * one away (2026-12-15 사용자 결정). So the ceiling here is a **drawing**
 * ceiling, not a ceiling on how many may exist: the nearest few hundred are
 * drawn and the rest are still there.
 */
const MOST = 500;

/**
 * How wide a stone is, in units, at walking height.
 *
 * 0.16 - 1.6 km - was a pebble seen from three units up, and against pale
 * grey ground in pale grey paint it could not be made out at all (2026-12-15
 * 사용자 지적). 0.55 is 5.5 km: a boulder the size of a crater floor, which
 * is what it has to be to read as a thing standing on a world this size.
 */
const STONE_SIZE = 0.55;
/**
 * The colour a stone wears.
 *
 * The ground is pale grey and so were the stones. This is the one thing on
 * the Moon that is neither ground nor creature, so it takes a colour no
 * creature wears - a cold teal - and carries its own faint light, or it
 * disappears again in the shadow of a crater wall.
 */
const STONE_COLOUR = 0x2fb8bf;
const STONE_GLOW = 0x125c63;
/** The most a stone is ever grown by, at the top of the climb. */
const MOST_LIFT = 2.5;

/** A lump of rock. The same shape the creatures carry, at a stone's size. */
function lump(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(STONE_SIZE, 1);
  const positions = geometry.getAttribute("position");
  for (let corner = 0; corner < positions.count; corner++) {
    const x = positions.getX(corner), y = positions.getY(corner), z = positions.getZ(corner);
    const wobble = 1 + Math.sin(x * 37 + y * 23 + z * 13) * 0.16;
    positions.setXYZ(corner, x * wobble, y * wobble * 0.72, z * wobble * 0.92);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * The stones on the ground, as one instanced mesh.
 *
 * A stone is a place and a number and nothing else: it does not move, it has
 * no grade, and there is nothing to do to it. So this is only ever told what
 * stands where, and it draws the ones near enough to see.
 */
export class StoneField {
  readonly group = new THREE.Group();
  private shape = lump();
  private mesh: THREE.InstancedMesh;
  private rows: readonly MoonStone[] = [];
  /** What is drawn now, nearest first: the numbers, in instance order. */
  private shown: MoonStone[] = [];
  private at = new THREE.Vector3(0, 0, 0);
  /** Whether the list has changed since it was last drawn. */
  private dirty = true;
  /** How much bigger than life they are drawn, for a camera that has risen. */
  private lift = 1;

  constructor() {
    this.mesh = new THREE.InstancedMesh(this.shape,
      new THREE.MeshStandardMaterial({
        color: STONE_COLOUR, emissive: new THREE.Color(STONE_GLOW),
        roughness: 0.75, flatShading: true,
      }),
      MOST);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
  }

  /**
   * Grows the stones with the camera's height, but not by as much as it rises.
   *
   * A creature keeps the same size on the screen however high the camera
   * goes, because a creature is what the view is about. A stone is a thing
   * standing on the ground, and ten times life size next to craters whose
   * width a person can read made it a mountain (2026-12-15 사용자 지적). So
   * the caller hands in the square root of the climb and this holds it to
   * 2.5: visible from high up, still smaller on the screen than it was
   * underfoot.
   *
   * Only changed when it has moved enough to see: the field is instanced, so
   * a new size means writing every matrix again.
   */
  setLift(lift: number): void {
    const want = Math.min(MOST_LIFT, Math.max(1, lift));
    if (Math.abs(want - this.lift) < this.lift * 0.1) return;
    this.lift = want;
    this.dirty = true;
  }

  /** What the room says is standing. Nothing is drawn until this is told. */
  set(rows: readonly MoonStone[]) {
    this.rows = rows;
    this.dirty = true;
  }

  /** Which stone is under this ray, if any: the number, not the mesh. */
  hit(ray: THREE.Raycaster): number | null {
    if (this.mesh.count === 0) return null;
    const touch = ray.intersectObject(this.mesh)[0];
    if (touch?.instanceId === undefined) return null;
    return this.shown[touch.instanceId]?.n ?? null;
  }

  /**
   * Draws the stones near the view.
   *
   * Only rebuilt when the view has moved a few kilometres or the list has
   * changed: a stone stands still, so there is nothing to do on a frame
   * where neither has happened.
   */
  draw(focus: THREE.Vector3, radiusAt: (x: number, y: number, z: number) => number) {
    if (!this.dirty && this.at.distanceTo(focus) * 174 < 2) return;
    this.at.copy(focus);
    this.dirty = false;
    const near: { stone: MoonStone; direction: THREE.Vector3; away: number }[] = [];
    for (const stone of this.rows) {
      const spot = towards(stone.lat, stone.lon);
      const direction = new THREE.Vector3(spot.x, spot.y, spot.z);
      const away = direction.distanceTo(focus) * 174;
      if (away <= SIGHT) near.push({ stone, direction, away });
    }
    near.sort((a, b) => a.away - b.away);
    const drawn = near.slice(0, MOST);
    const dummy = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);
    drawn.forEach(({ stone, direction }, index) => {
      dummy.position.copy(direction)
        .multiplyScalar(radiusAt(direction.x, direction.y, direction.z) - 0.02 * this.lift);
      dummy.quaternion.setFromUnitVectors(up, direction);
      // Turned by its own number, so two stones side by side are not twins.
      dummy.rotateY((stone.n % 360) * (Math.PI / 180));
      dummy.scale.setScalar(this.lift);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(index, dummy.matrix);
    });
    this.shown = drawn.map(one => one.stone);
    this.mesh.count = drawn.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.computeBoundingSphere();
  }

  dispose() {
    this.shape.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
