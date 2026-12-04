import type { VertexBinding } from "../physics/deformation/LatticeDeformer";
import type { Particle } from "../physics/Particle";

/**
 * What a hand holds, when the hand is a mouse pointer.
 *
 * The lab pulls a jelly by a point on its surface, and that point is spread
 * over the eight particles of the lattice cell it sits in: the mesh knows
 * where it is in the lattice, so the pull is shared out before it is applied.
 * A shared room cannot do that. The client is drawing a copy that arrived
 * over the network and sends only a place, so the room picks the nearest
 * particle itself - and pinning one particle of sixty-four is not holding a
 * jelly, it is pinching it. The held corner goes where the pointer goes and
 * the rest follows late, which is the crease people were seeing.
 *
 * So the pull is shared out here too, by distance rather than by lattice
 * coordinates, which the room does not have. Every particle within reach of
 * the held one is part of the hold, falling off smoothly to nothing at the
 * edge, and the weights are normalised by the constraint.
 */

/**
 * How far a hold reaches, in lattice spacings.
 *
 * Two, which takes in the eight particles of the cell around a point on the
 * surface: the same handful the lab's own pull is spread over, so a jelly in
 * a room is held the way a jelly on the table is. Dragged at a tenth of its
 * own width a step, that brings the worst-stretched pair of particles from
 * 125% past where it belongs down to 45%.
 *
 * Wider is smoother still - three brings it to a third - but three takes in
 * 57 of a jelly's 64 particles, which is not holding a jelly by a point any
 * more, it is carrying the whole thing about rigidly.
 *
 * Measured in spacings rather than world units because a jelly that has
 * eaten its way to twice the size should be held by the same part of itself,
 * not by a quarter as much of it.
 */
export const GRAB_REACH = 2;

function apart(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * The spacing of the lattice a particle sits in, as its nearest neighbour.
 *
 * Read off the body rather than taken from a constant: a grown jelly's
 * lattice is wider, and a squashed one's is narrower where it is squashed.
 */
function spacingAround(particles: readonly Particle[], held: Particle): number {
  let nearest = Infinity;

  for (const particle of particles) {
    if (particle === held) continue;
    const distance = apart(particle.position, held.position);
    if (distance > 1e-6 && distance < nearest) nearest = distance;
  }

  return nearest;
}

/**
 * The particles a pull at this point takes hold of, and how much of it each
 * one takes. Null when there is nothing to hold.
 */
export function holdBinding(
  particles: readonly Particle[],
  held: Particle,
): VertexBinding | null {
  if (!particles.includes(held)) return null;

  const spacing = spacingAround(particles, held);
  // One particle on its own is all there is to hold.
  if (!Number.isFinite(spacing)) return { particles: [held], weights: [1] };

  const reach = spacing * GRAB_REACH;
  const held_: Particle[] = [];
  const weights: number[] = [];

  for (const particle of particles) {
    const distance = apart(particle.position, held.position);
    if (distance >= reach) continue;
    // Smooth to nothing at the edge, so a particle drifting in or out of
    // reach does not jolt the hold.
    const share = (1 - distance / reach) ** 2;
    if (share <= 0) continue;
    held_.push(particle);
    weights.push(share);
  }

  // The held particle is at zero distance, so it is always in.
  if (held_.length === 0) return { particles: [held], weights: [1] };

  return { particles: held_, weights };
}









