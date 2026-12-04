import * as THREE from "three";
import { AOI_CELL_SIZE, cellKeyOf, cellOf } from "../shared/aoi";

/**
 * The boundary of the room this viewer is standing in, painted on the floor.
 *
 * A room is sent on its own: with sight of nothing past the boundary, the
 * floor beyond is empty whatever is really there, and a player who crosses a
 * boundary watches the jellies around them vanish. So the boundary has to be
 * visible.
 *
 * It used to be a low wall. A line on the floor says the same thing and says
 * it better: the wall was a wall you walk through - a jelly crosses it under
 * its own force and nothing in the physics stops it - so it lied about what
 * it did, and it stood between the camera and the floor the map is drawn on.
 * A painted line stops nothing and claims to stop nothing.
 *
 * Only this room's four sides, not a grid across the whole world. The world
 * is a square of floor and the rooms in it are made one at a time as people
 * arrive, so a grid drawn over the square would show rooms that nobody has
 * been to - at a world grown twice over it would show forty-nine of them
 * when the server has eleven. Four sides around where you are is the one
 * answer that is true of what you can see.
 *
 * It breathes, because a line that only sits there is scenery. See `breath`.
 */

/**
 * How wide the painted line is, in jelly widths.
 *
 * Thin. A jelly is a whole unit across, and the boundary is there to be
 * read, not to take up floor.
 */
const LINE_WIDTH = 0.12;
/** Just off the floor, above the map, so nothing fights it for the surface. */
const LINE_HEIGHT = 0.05;

/** How faint the line goes at the bottom of a breath, and how strong at the top. */
const QUIETEST = 0.3;
const BRIGHTEST = 0.95;

/** One side of a room: a strip painted on the floor, as wide as the room. */
export interface RoomEdgeStrip {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
}

/** The four sides of the room this point is in. */
export function roomEdgeStrips(
  point: { x: number; z: number },
  cellSize: number = AOI_CELL_SIZE,
): RoomEdgeStrip[] {
  if (!Number.isFinite(cellSize) || cellSize <= 0) return [];

  const room = cellOf(cellKeyOf(point.x, point.z, cellSize), cellSize);
  const middleX = (room.minX + room.maxX) / 2;
  const middleZ = (room.minZ + room.maxZ) / 2;

  // One pair takes the corners and the other stops short of them, so the
  // four sides meet exactly: no gap, and no corner drawn twice. Drawn twice
  // matters because the line is see-through - two of it on top of each other
  // is twice as solid, and the corners stood out as four bright blocks.
  const along = cellSize + LINE_WIDTH;
  const between = Math.max(0, cellSize - LINE_WIDTH);

  return [
    { x: middleX, z: room.minZ, width: along, depth: LINE_WIDTH },
    { x: middleX, z: room.maxZ, width: along, depth: LINE_WIDTH },
    { x: room.minX, z: middleZ, width: LINE_WIDTH, depth: between },
    { x: room.maxX, z: middleZ, width: LINE_WIDTH, depth: between },
  ];
}

/** How long one fade in and out takes, in seconds. */
export const BREATH_SECONDS = 4;

/**
 * How strong the line is at a moment, from 0 to 1.
 *
 * A cosine, which is the one shape that has no corner in it anywhere - not
 * at the top, not at the bottom, and not where one cycle joins the next.
 * That is what makes it read as the line breathing rather than as something
 * switching: anything with a corner, however small, the eye catches as a
 * flicker.
 *
 * This replaced a heartbeat - two sharp knocks and a long wait. The beat
 * was legible but it was an alarm, and a boundary is a fact about the room,
 * not an event.
 */
export function breath(seconds: number): number {
  if (!Number.isFinite(seconds)) return 0;

  const at = ((seconds % BREATH_SECONDS) + BREATH_SECONDS) % BREATH_SECONDS;

  return (1 - Math.cos((at / BREATH_SECONDS) * 2 * Math.PI)) / 2;
}

/** The boundary, moved to whichever room the viewer is in. */
export class RoomBoundary {
  readonly group = new THREE.Group();

  private readonly material: THREE.MeshBasicMaterial;
  private readonly cellSize: number;
  private shown = "";

  constructor(cellSize: number = AOI_CELL_SIZE) {
    this.cellSize = cellSize;
    this.material = new THREE.MeshBasicMaterial({
      // Not a warning red: a boundary is a fact about the room, not a
      // mistake the player has made.
      color: 0xf4718a,
      transparent: true,
      opacity: QUIETEST,
      depthWrite: false,
    });
  }

  /**
   * Puts the boundary around the room this point is in.
   *
   * Nothing is rebuilt while the viewer stays in one room: crossing into
   * another is the only thing that moves it.
   */
  draw(point: { x: number; z: number }): void {
    const key = cellKeyOf(point.x, point.z, this.cellSize);
    if (key === this.shown && this.group.children.length > 0) return;
    this.shown = key;

    this.clear();

    for (const strip of roomEdgeStrips(point, this.cellSize)) {
      const line = new THREE.Mesh(
        new THREE.PlaneGeometry(strip.width, strip.depth),
        this.material,
      );

      // Laid flat, like everything else painted on this floor.
      line.rotation.x = -Math.PI / 2;
      line.position.set(strip.x, LINE_HEIGHT, strip.z);
      line.renderOrder = 3;
      this.group.add(line);
    }
  }

  /** Breathes. Called every frame with the time the room has been open. */
  pulse(seconds: number): void {
    this.material.opacity = QUIETEST + (BRIGHTEST - QUIETEST) * breath(seconds);
  }

  dispose(): void {
    this.clear();
    this.group.removeFromParent();
    this.material.dispose();
  }

  private clear(): void {
    for (const line of [...this.group.children]) {
      this.group.remove(line);
      if (line instanceof THREE.Mesh) line.geometry.dispose();
    }
  }
}
