import { MAX_VISIBLE_BODIES, MAX_VISIBLE_PIECES } from "../physics/WorldBounds";
import type { JellyPiece } from "../physics/JellyPieces";
import type { SharedBodySnapshot, SharedSnapshot } from "./SharedWorld";

/**
 * The snapshot as bytes, so it can go over a socket instead of as text.
 *
 * JSON spends about 18 characters on each coordinate; the same number as a
 * millimetre offset from the body's own origin is two bytes. A jelly is about
 * a metre across and the eye cannot see a millimetre of it at arm's length, so
 * the precision thrown away here is precision nobody was looking at.
 *
 * The format carries its own version. A viewer that meets a newer one refuses
 * it rather than reading the wrong fields, which is also why every length is
 * checked before it is used: these bytes come off the network.
 */
export const SNAPSHOT_FORMAT = 6;

/** One millimetre, the step a quantised coordinate moves in. */
export const COORDINATE_STEP = 0.001;

/** What an int16 offset can reach from its origin, in metres. */
export const MAX_OFFSET = 32.767;

const HAS_DIVISION = 1;
const HAS_HALF_EXTENT = 2;
const HAS_YOU = 4;
/** This message holds only what is near; the rest is still there. */
const IS_NEAR = 8;
/** This room has a code of its own, written on its floor. */
const HAS_CODE = 16;
/** How many jellies are in the whole world, which this room is part of. */
const HAS_ALL = 32;

/** Letters and digits, so a code is always this many bytes. */
const CODE_BYTES = 5;

/** Keeps a body's quantised offsets inside int16 even if one flies off. */
function clampOffset(value: number): number {
  const steps = Math.round(value / COORDINATE_STEP);
  return Math.max(-32767, Math.min(32767, Number.isFinite(steps) ? steps : 0));
}

/** The middle of what the body spans, so its offsets reach as far either way. */
function originOf(positions: readonly number[]): [number, number, number] {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];

  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    const value = positions[i];
    if (!Number.isFinite(value)) continue;
    if (value < low[axis]) low[axis] = value;
    if (value > high[axis]) high[axis] = value;
  }

  return [0, 1, 2].map(
    (axis) => (Number.isFinite(low[axis]) ? (low[axis] + high[axis]) / 2 : 0),
  ) as [number, number, number];
}

/** The header every message starts with, before the optional fields. */
export const HEADER_SIZE = 32;

/** Header, then the body and piece counts. */
export const FIXED_SIZE = 36;

/** Per body, everything but its id, its name and its particles. */
export const BODY_SIZE = 29;

/** The most bytes a name may take, which is what a length byte can hold. */
const NAME_BYTES = 255;

/** Per morsel: its number, where it lies, and what it is worth. */
export const PIECE_SIZE = 18;

function sizeOf(snapshot: SharedSnapshot): number {
  let size = FIXED_SIZE;
  if (snapshot.divisionAt !== undefined) size += 4;
  if (snapshot.halfExtent !== undefined) size += 4;
  if (snapshot.you !== undefined) size += 2;
  if (snapshot.code !== undefined) size += CODE_BYTES;
  if (snapshot.all !== undefined) size += 2;

  for (const body of snapshot.bodies) {
    size += BODY_SIZE + new TextEncoder().encode(body.id).length
      + (body.name === undefined ? 0 : new TextEncoder().encode(body.name).length)
      + body.positions.length * 2;
  }

  return size + snapshot.pieces.length * PIECE_SIZE;
}

export function encodeSnapshot(snapshot: SharedSnapshot): Uint8Array {
  const bytes = new Uint8Array(sizeOf(snapshot));
  const view = new DataView(bytes.buffer);
  let at = 0;

  const u8 = (value: number) => { view.setUint8(at, value); at += 1; };
  const u16 = (value: number) => { view.setUint16(at, value, true); at += 2; };
  const u32 = (value: number) => { view.setUint32(at, value, true); at += 4; };
  const i16 = (value: number) => { view.setInt16(at, value, true); at += 2; };
  const f32 = (value: number) => { view.setFloat32(at, value, true); at += 4; };
  // Simulation time is what the viewer runs between snapshots, so it keeps
  // full precision however long the room has been up.
  const f64 = (value: number) => { view.setFloat64(at, value, true); at += 8; };

  u8(SNAPSHOT_FORMAT);
  u8(
    (snapshot.divisionAt === undefined ? 0 : HAS_DIVISION)
 | (snapshot.halfExtent === undefined ? 0 : HAS_HALF_EXTENT)
 | (snapshot.you === undefined ? 0 : HAS_YOU)
 | (snapshot.near === undefined ? 0 : IS_NEAR)
 | (snapshot.code === undefined ? 0 : HAS_CODE)
 | (snapshot.all === undefined ? 0 : HAS_ALL),
  );
  u32(snapshot.epoch);
  u32(snapshot.sequence);
  u32(snapshot.step);
  f64(snapshot.simulationTime);
  f32(snapshot.stepMs);
  u16(snapshot.piecesToFull);
  f32(snapshot.scaleLimit);
  if (snapshot.divisionAt !== undefined) f32(snapshot.divisionAt);
  if (snapshot.halfExtent !== undefined) f32(snapshot.halfExtent);
  if (snapshot.you !== undefined) u16(snapshot.you);
  if (snapshot.code !== undefined) {
    // Five letters and digits, one byte each: a code is never longer and
    // never shorter, so it needs no length of its own.
    for (let i = 0; i < CODE_BYTES; i++) u8(snapshot.code.charCodeAt(i) & 0x7f);
  }
  // Held to what two bytes can say: a world with more jellies than that in
  // it has other problems, and a wrong number is worse than a capped one.
  if (snapshot.all !== undefined) u16(Math.min(65535, Math.max(0, Math.round(snapshot.all))));

  u16(snapshot.bodies.length);
  for (const body of snapshot.bodies) {
    const id = new TextEncoder().encode(body.id);
    u8(id.length);
    bytes.set(id, at);
    at += id.length;
    u16(body.owner);
    // A colour of zero is black, which is why presence is its own byte.
    u8(body.color === null ? 0 : 1);
    u32(body.color ?? 0);
    f32(body.scale);
    u16(body.fed);
    // What to call its owner, if they have said. A length of zero is a
    // jelly nobody has named, which is most of them: one byte, no name.
    const name = body.name === undefined
      ? new Uint8Array(0)
      : new TextEncoder().encode(body.name).subarray(0, NAME_BYTES);
    u8(name.length);
    bytes.set(name, at);
    at += name.length;

    const origin = originOf(body.positions);
    u16(body.positions.length / 3);
    for (const value of origin) f32(value);
    for (let i = 0; i < body.positions.length; i++) {
      i16(clampOffset(body.positions[i] - origin[i % 3]));
    }
  }

  u16(snapshot.pieces.length);
  for (const piece of snapshot.pieces) {
    u32(piece.id);
    f32(piece.x);
    f32(piece.y);
    f32(piece.z);
    u8(piece.tier);
    // The piano key it sounds, which is also what colour it is drawn.
    u8(piece.note);
  }

  return bytes;
}

/**
 * Reads bytes back into a snapshot, or returns null if they are not one.
 *
 * Nothing here trusts a count it has just read: a body list that says it holds
 * a thousand jellies, or a body whose particles run past the end, stops the
 * read instead of allocating. The result still goes through
 * `isSharedSnapshot`, which is what decides the numbers are usable.
 */
export function decodeSnapshot(bytes: Uint8Array): SharedSnapshot | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;

  const left = (count: number) => bytes.byteLength - at >= count;

  if (!left(HEADER_SIZE) || view.getUint8(0) !== SNAPSHOT_FORMAT) return null;
  at = 1;
  const flags = view.getUint8(at); at += 1;
  const epoch = view.getUint32(at, true); at += 4;
  const sequence = view.getUint32(at, true); at += 4;
  const step = view.getUint32(at, true); at += 4;
  const simulationTime = view.getFloat64(at, true); at += 8;
  const stepMs = view.getFloat32(at, true); at += 4;
  const piecesToFull = view.getUint16(at, true); at += 2;
  const scaleLimit = view.getFloat32(at, true); at += 4;

  const optional = (flag: number): number | undefined => {
    if ((flags & flag) === 0) return undefined;
    const value = view.getFloat32(at, true);
    at += 4;
    return value;
  };

  if ((flags & HAS_DIVISION) !== 0 && !left(4)) return null;
  const divisionAt = optional(HAS_DIVISION);
  if ((flags & HAS_HALF_EXTENT) !== 0 && !left(4)) return null;
  const halfExtent = optional(HAS_HALF_EXTENT);

  let you: number | undefined;
  if ((flags & HAS_YOU) !== 0) {
    if (!left(2)) return null;
    you = view.getUint16(at, true);
    at += 2;
  }

  let code: string | undefined;
  if ((flags & HAS_CODE) !== 0) {
    if (!left(CODE_BYTES)) return null;
    code = "";
    for (let i = 0; i < CODE_BYTES; i++) code += String.fromCharCode(view.getUint8(at + i));
    at += CODE_BYTES;
  }

  let all: number | undefined;
  if ((flags & HAS_ALL) !== 0) {
    if (!left(2)) return null;
    all = view.getUint16(at, true);
    at += 2;
  }

  if (!left(2)) return null;
  const bodyCount = view.getUint16(at, true); at += 2;
  if (bodyCount > MAX_VISIBLE_BODIES) return null;

  const decoder = new TextDecoder("utf-8", { fatal: true });
  const bodies: SharedBodySnapshot[] = [];
  for (let b = 0; b < bodyCount; b++) {
    if (!left(1)) return null;
    const idLength = view.getUint8(at); at += 1;
    if (!left(idLength)) return null;

    let id: string;
    try {
      id = decoder.decode(bytes.subarray(at, at + idLength));
    } catch {
      return null;
    }
    at += idLength;

    // Owner, whether it is painted and what with, how big, how fed.
    if (!left(13)) return null;
    const owner = view.getUint16(at, true); at += 2;
    const painted = view.getUint8(at) !== 0; at += 1;
    const color = view.getUint32(at, true); at += 4;
    const scale = view.getFloat32(at, true); at += 4;
    const fed = view.getUint16(at, true); at += 2;

    if (!left(1)) return null;
    const nameLength = view.getUint8(at); at += 1;
    if (!left(nameLength)) return null;

    let name: string | undefined;
    if (nameLength > 0) {
      try {
        name = decoder.decode(bytes.subarray(at, at + nameLength));
      } catch {
        return null;
      }
    }
    at += nameLength;

    if (!left(14)) return null;
    const particles = view.getUint16(at, true); at += 2;
    const origin = [
      view.getFloat32(at, true),
      view.getFloat32(at + 4, true),
      view.getFloat32(at + 8, true),
    ];
    at += 12;

    if (!left(particles * 6)) return null;
    const positions: number[] = [];
    for (let i = 0; i < particles * 3; i++) {
      positions.push(origin[i % 3] + view.getInt16(at, true) * COORDINATE_STEP);
      at += 2;
    }

    bodies.push({
      id, owner, color: painted ? color : null, positions, scale, fed,
      ...(name === undefined ? {} : { name }),
    });
  }

  if (!left(2)) return null;
  const pieceCount = view.getUint16(at, true); at += 2;
  if (pieceCount > MAX_VISIBLE_PIECES) return null;
  if (!left(pieceCount * PIECE_SIZE)) return null;

  const pieces: JellyPiece[] = [];
  for (let p = 0; p < pieceCount; p++) {
    pieces.push({
      id: view.getUint32(at, true),
      x: view.getFloat32(at + 4, true),
      y: view.getFloat32(at + 8, true),
      z: view.getFloat32(at + 12, true),
      tier: view.getUint8(at + 16),
      note: view.getUint8(at + 17),
    });
    at += PIECE_SIZE;
  }

  const snapshot: SharedSnapshot = {
    version: SNAPSHOT_FORMAT,
    epoch,
    sequence,
    step,
    simulationTime,
    stepMs,
    bodies,
    pieces,
    piecesToFull,
    scaleLimit,
  };
  if ((flags & IS_NEAR) !== 0) snapshot.near = true;
  if (divisionAt !== undefined) snapshot.divisionAt = divisionAt;
  if (halfExtent !== undefined) snapshot.halfExtent = halfExtent;
  if (you !== undefined) snapshot.you = you;
  if (code !== undefined) snapshot.code = code;
  if (all !== undefined) snapshot.all = all;

  return snapshot;
}
