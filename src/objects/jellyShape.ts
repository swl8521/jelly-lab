/**
 * View shapes: rounded box, ball, or a complete Moon sphere.
 *
 * **Only the skin changes.** The body is still the same lattice of
 * particles in the same places, so nothing about how it falls, squashes,
 * collides, bonds or grows is touched by this - and a jelly that looks
 * like a ball to one person looks like a ball to that person alone. It is
 * a view setting, kept on the machine it was chosen on.
 *
 * The ball is the box's own surface pushed out to a fixed distance from
 * the middle, which is how a box of quads becomes a sphere of quads: the
 * mesh keeps every vertex and every triangle it had, so the deformation
 * bindings, the vertex colours and the picking all carry straight over.
 * At `BALL_RADIUS` it is the sphere that fits inside the lattice, touching
 * it at the middle of each face - the floor is where the bottom of the
 * lattice is, so a ball at rest sits on the ground rather than in it.
 */
export type JellyShape = "box" | "ball" | "moon";

/** Half the lattice's width: the ball that fits inside it. */
export const BALL_RADIUS = 0.5;

const KEY = "jelly-lab.shape.v2";

/** Where one vertex of the rest surface goes, for a shape. */
export function shapedVertex(
  shape: JellyShape,
  x: number,
  y: number,
  z: number,
): { x: number; y: number; z: number } {
  if (shape === "box") return { x, y, z };

  const away = Math.hypot(x, y, z);
  // Every vertex of the box is on its surface, so this is never the middle.
  if (away === 0) return { x, y, z };

  const scale = BALL_RADIUS / away;

  return { x: x * scale, y: y * scale, z: z * scale };
}

/** The shape wanted, remembered between visits. New visitors see the Moon sphere. */
export function readShapePreference(storage?: Pick<Storage, "getItem">): JellyShape {
  const store = storage ?? safeStorage();

  try {
    const saved = store?.getItem(KEY);
    return saved === "ball" || saved === "box" || saved === "moon" ? saved : "moon";
  } catch {
    return "moon";
  }
}

export function writeShapePreference(
  shape: JellyShape,
  storage?: Pick<Storage, "setItem">,
): void {
  const store = storage ?? safeStorage();

  try {
    store?.setItem(KEY, shape);
  } catch {
    // Nothing to remember it with. The page still works for this visit.
  }
}

function safeStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
