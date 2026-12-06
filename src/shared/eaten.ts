import type { JellyPiece } from "../physics/JellyPieces";
import type { SharedSnapshot } from "./SharedWorld";

/**
 * Which morsels were eaten between two snapshots, and so which notes to sound.
 *
 * The server does not say. What it sends is a running total per jelly of what
 * it has eaten, and a list of the morsels still on the floor, so an eaten
 * morsel shows up as two things at once: a total that went up, and a morsel
 * that is no longer there.
 *
 * Either on its own would be wrong. A morsel disappears when it leaves the
 * part of the world being sent as well as when it is eaten, so a vanished
 * morsel alone would sound notes for food nobody touched. A total that went
 * up says how much was eaten but not which morsel it was, and the note is the
 * morsel's. Together they settle it: the total is the gate, and the morsels
 * that went missing nearest the jelly, up to what the total says it ate, are
 * the ones it ate.
 *
 * This is worked out from what is already sent rather than added to the wire.
 * If it starts picking the wrong morsel in play, the honest fix is for the
 * server to say outright which notes were eaten - there is nowhere else the
 * truth lives.
 */

/** The furthest a morsel can be from a jelly and still be one it ate, in units. */
export const EATING_REACH = 8;

/**
 * The reach used on the tick a jelly walks into the next room.
 *
 * Inside `ROOM_OVERLAP`, and that is the whole of the reasoning. A payload
 * carries one room's floor and three units past it, so crossing drops every
 * morsel more than three units back - and the jelly is at the boundary as
 * it crosses, so anything dropped that way is at least about three units
 * behind it. Two units cannot reach that far, and a morsel being eaten is
 * all but under the jelly.
 */
export const CROSSING_REACH = 2;

export interface EatenMorsel {
  readonly note: number;
  readonly tier: number;
  readonly bodyId: string;
  /** Where the morsel was, so the page can say so over the spot. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * The middle of a jelly, from the particles the snapshot carries.
 *
 * All three coordinates. It used to drop the height and measure across the
 * floor, which is what the flat world's floor was: a plane, where two things
 * at the same (x, z) really were in the same place. On a ball they are not.
 * The Moon's north and south poles are both at x = 0, z = 0, and a morsel
 * near one measured as being right beside a jelly at the other - so a jelly
 * that ate could have its morsel claimed by somebody three hundred units
 * away, and then find nothing within reach itself and sound no note at all.
 */
function middleOf(
  positions: readonly number[],
): { x: number; y: number; z: number } | null {
  if (positions.length < 3) return null;

  let x = 0;
  let y = 0;
  let z = 0;
  let counted = 0;

  for (let at = 0; at + 2 < positions.length; at += 3) {
    if (![positions[at], positions[at + 1], positions[at + 2]].every(Number.isFinite)) {
      continue;
    }
    x += positions[at];
    y += positions[at + 1];
    z += positions[at + 2];
    counted++;
  }

  return counted === 0
    ? null
    : { x: x / counted, y: y / counted, z: z / counted };
}

export function notesEaten(
  before: SharedSnapshot | null,
  after: SharedSnapshot,
  reach: number = EATING_REACH,
): EatenMorsel[] {
  // A world that has restarted has new ids for everything, so nothing can be
  // compared across it.
  if (!before || before.epoch !== after.epoch) return [];

  // A move between rooms is compared at arm's length instead of not at all.
  // A payload carries one room's floor and three units past it, so the tick
  // a player walks into the next room every morsel further back goes
  // missing at once, and one of those read as the morsel eaten would sound
  // a note belonging to food still lying there.
  //
  // This used to drop the whole tick for that reason, and with it the note
  // for a morsel lying on the boundary - which is where the tick ends for
  // anybody walking a tune across one, so those notes were silent (the
  // user's report: "구역 경계에 먹이 놓인 경우 ... 소리 발생이 안됨"). What
  // the dropped morsels have in common is that they are at least an overlap
  // behind the jelly, so the fix is to look no further than inside it.
  const far = before.code === after.code ? reach : Math.min(reach, CROSSING_REACH);

  const standing = new Set(after.pieces.map((piece) => piece.id));
  const gone = new Map<number, JellyPiece>();

  for (const piece of before.pieces) {
    if (!standing.has(piece.id)) gone.set(piece.id, piece);
  }

  if (gone.size === 0) return [];

  const was = new Map(before.bodies.map((body) => [body.id, body]));
  const eaten: EatenMorsel[] = [];
  const taken = new Set<number>();

  for (const body of after.bodies) {
    const earlier = was.get(body.id);
    if (!earlier) continue;

    const owed = body.fed - earlier.fed;
    if (!Number.isFinite(owed) || owed <= 0) continue;

    // Where the jelly was when it ate, not where it is now.
    const middle = middleOf(earlier.positions);
    if (!middle) continue;

    const near = [...gone.values()]
      .filter((piece) => !taken.has(piece.id))
      .map((piece) => ({
        piece,
        // Straight-line, which over the few units a jelly can reach is the
        // distance along the ground of a 174-unit ball to within a thousandth.
        away: Math.hypot(
          piece.x - middle.x, piece.y - middle.y, piece.z - middle.z,
        ),
      }))
      .filter(({ away }) => away <= far)
      .sort((a, b) => a.away - b.away);

    let left = owed;

    for (const { piece } of near) {
      if (left <= 0) break;

      taken.add(piece.id);
      eaten.push({
        note: piece.note, tier: piece.tier, bodyId: body.id,
        x: piece.x, y: piece.y, z: piece.z,
      });
      left -= piece.tier;
    }
  }

  return eaten;
}
