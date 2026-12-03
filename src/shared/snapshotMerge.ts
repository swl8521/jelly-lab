import type { SharedSnapshot } from "./SharedWorld";

/**
 * Puts a near-only message back together with what the viewer already knew.
 *
 * Things at the edge of sight are sent in every fourth message rather than
 * every one: a jelly that far away wobbling at a fifth of the rate is not
 * what anyone is looking at, and it is most of the traffic. The messages in
 * between carry only what is near, and say so.
 *
 * What a near message leaves out cannot be told apart from what has gone
 * away, so a body it does not mention is kept. Removals therefore settle on
 * the next complete message, within a fifth of a second. Everything above
 * this sees whole snapshots and does not know any of it happened.
 */
export function mergeSnapshot(
  previous: SharedSnapshot | null,
  incoming: SharedSnapshot,
): SharedSnapshot {
  // A complete message is the whole truth, including what is no longer there.
  if (incoming.near === undefined) return incoming;

  // Nothing to carry over: a new room, or the first message of a connection.
  // The far ring arrives with the next complete message.
  if (!previous || previous.epoch !== incoming.epoch) return incoming;

  const fresh = new Set(incoming.bodies.map((body) => body.id));
  const carried = previous.bodies.filter((body) => !fresh.has(body.id));

  const freshPieces = new Set(incoming.pieces.map((piece) => piece.id));
  const carriedPieces = previous.pieces.filter((piece) => !freshPieces.has(piece.id));

  if (carried.length === 0 && carriedPieces.length === 0) return incoming;

  return {
    ...incoming,
    bodies: [...incoming.bodies, ...carried],
    pieces: [...incoming.pieces, ...carriedPieces],
  };
}
