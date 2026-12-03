import * as THREE from "three";
import { AOI_CELL_SIZE, cellKeyOf, cellOf } from "../shared/aoi";

/**
 * The walls of the room this viewer is standing in.
 *
 * A room is sent on its own: with sight of nothing past the boundary, the
 * floor beyond is empty whatever is really there, and a player who crosses a
 * boundary watches the jellies around them vanish. So the boundary has to be
 * visible, and a wall divides one room from the next far more plainly than a
 * line painted on the floor.
 *
 * Only this room's four walls, not a grid across the whole world. The world
 * is a square of floor and the rooms in it are made one at a time as people
 * arrive, so a grid drawn over the square would show rooms that nobody has
 * been to - at a world grown twice over it would show forty-nine of them
 * when the server has eleven. Four walls around where you are is the one
 * answer that is true of what you can see.
 *
 * Low on purpose. These are walls you step over: a jelly crosses them under
 * its own force and nothing in the physics stops it. A wall at jelly height
 * would be a wall that lies about what it does, and would stand between the
 * camera and the room as well.
 */

/** How high the walls stand. A jelly is about twice this. */
const WALL_HEIGHT = 0.5;
const WALL_THICKNESS = 0.14;

/** One side of a room: a box on the floor, as wide as the room. */
export interface RoomWallBox {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly depth: number;
}

/** The four sides of the room this point is in. */
export function roomWallBoxes(
  point: { x: number; z: number },
  cellSize: number = AOI_CELL_SIZE,
): RoomWallBox[] {
  if (!Number.isFinite(cellSize) || cellSize <= 0) return [];

  const room = cellOf(cellKeyOf(point.x, point.z, cellSize), cellSize);
  const middleX = (room.minX + room.maxX) / 2;
  const middleZ = (room.minZ + room.maxZ) / 2;
  // The corners are covered by running the two sides the long way, so the
  // room has no gap where two walls meet.
  const across = cellSize + WALL_THICKNESS;

  return [
    { x: middleX, z: room.minZ, width: across, depth: WALL_THICKNESS },
    { x: middleX, z: room.maxZ, width: across, depth: WALL_THICKNESS },
    { x: room.minX, z: middleZ, width: WALL_THICKNESS, depth: across },
    { x: room.maxX, z: middleZ, width: WALL_THICKNESS, depth: across },
  ];
}

/** The walls, moved to whichever room the viewer is in. */
export class RoomWalls {
  readonly group = new THREE.Group();

  private readonly material: THREE.MeshStandardMaterial;
  private readonly cellSize: number;
  private shown = "";

  constructor(cellSize: number = AOI_CELL_SIZE) {
    this.cellSize = cellSize;
    this.material = new THREE.MeshStandardMaterial({
      color: 0x9fb4cf,
      roughness: 0.8,
      metalness: 0,
      transparent: true,
      opacity: 0.4,
      envMapIntensity: 0.2,
    });
  }

  /**
   * Puts the walls around the room this point is in.
   *
   * Nothing is rebuilt while the viewer stays in one room: crossing into
   * another is the only thing that moves them.
   */
  draw(point: { x: number; z: number }): void {
    const key = cellKeyOf(point.x, point.z, this.cellSize);
    if (key === this.shown && this.group.children.length > 0) return;
    this.shown = key;

    this.clear();

    for (const box of roomWallBoxes(point, this.cellSize)) {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(box.width, WALL_HEIGHT, box.depth),
        this.material,
      );

      wall.position.set(box.x, WALL_HEIGHT / 2, box.z);
      wall.receiveShadow = true;
      this.group.add(wall);
    }
  }

  dispose(): void {
    this.clear();
    this.group.removeFromParent();
    this.material.dispose();
  }

  private clear(): void {
    for (const wall of [...this.group.children]) {
      this.group.remove(wall);
      if (wall instanceof THREE.Mesh) wall.geometry.dispose();
    }
  }
}
