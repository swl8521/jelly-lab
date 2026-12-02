import { SimulationSession } from "../engine/SimulationSession";
import { MAX_DEMO_JELLY_COUNT } from "../physics/createDemoSimulation";

export interface SharedBodySnapshot {
  id: string;
  /** Opaque number for the client that owns this jelly; 0 means nobody. */
  owner: number;
  positions: number[];
}

export interface SharedSnapshot {
  version: 2;
  epoch: number;
  sequence: number;
  step: number;
  simulationTime: number;
  stepMs: number;
  bodies: SharedBodySnapshot[];
  /** Only in the first message to a client: which owner number it is. */
  you?: number;
}

/** Jellies a single client may hold. One keeps the room usable for everyone. */
export const JELLIES_PER_CLIENT = 1;

/**
 * One authoritative world, independent of client count and tab visibility.
 *
 * Ownership is by opaque token: the transport decides how a client proves it
 * holds one, and this class only ever sees the token as a key. Owner numbers
 * are what other clients see, so a token is never broadcast.
 */
export class SharedWorld {
  private readonly session = new SimulationSession();
  private readonly ownerByBody = new Map<string, string>();
  private readonly ownerNumbers = new Map<string, number>();
  private nextOwnerNumber = 1;
  private epoch = 0;
  private sequence = 0;
  private step = 0;
  private stepMs = 0;

  constructor() {
    // The room belongs to whoever is in it: it starts with nothing of its own.
    this.session.minimumJellies = 0;
    this.session.removeJelly(0);
  }

  /** The number other clients see for this token, assigned on first sight. */
  ownerNumber(token: string): number {
    const existing = this.ownerNumbers.get(token);
    if (existing !== undefined) return existing;

    const assigned = this.nextOwnerNumber++;
    this.ownerNumbers.set(token, assigned);
    return assigned;
  }

  get jellyCount(): number {
    return this.session.simulation.bodies.length;
  }

  countOwnedBy(token: string): number {
    let owned = 0;
    for (const owner of this.ownerByBody.values()) if (owner === token) owned++;
    return owned;
  }

  /** Adds a jelly for this token. Null when the room or the client is full. */
  addJelly(token: string): string | null {
    if (this.countOwnedBy(token) >= JELLIES_PER_CLIENT) return null;
    if (this.jellyCount >= MAX_DEMO_JELLY_COUNT) return null;
    if (!this.session.addJelly()) return null;

    const added = this.session.simulation.bodies.at(-1);
    if (!added) return null;

    // Give the client its number now, so the very next snapshot already
    // shows the jelly in that client's colour.
    this.ownerNumber(token);
    this.ownerByBody.set(added.bodyId, token);
    return added.bodyId;
  }

  /** Removes the jellies this token owns. Returns how many went. */
  removeJellies(token: string): number {
    let removed = 0;

    for (const [bodyId, owner] of [...this.ownerByBody]) {
      if (owner !== token) continue;

      const index = this.session.simulation.bodies.findIndex(
        (body) => body.bodyId === bodyId,
      );
      if (index === -1 || !this.session.removeJelly(index)) continue;

      this.ownerByBody.delete(bodyId);
      removed++;
    }

    return removed;
  }

  /** Starts the room over. Everything owned is released with it. */
  reset(): void {
    // Empty again, not back to one jelly nobody asked for.
    this.session.setJellyCount(1);
    this.session.removeJelly(0);
    this.ownerByBody.clear();
    this.epoch++;
    this.step = 0;
    this.stepMs = 0;
  }

  advance(seconds: number): void {
    this.session.advance(seconds, () => {
      this.step++;
    });
    this.stepMs = this.session.lastStepMs;
  }

  snapshot(you?: number): SharedSnapshot {
    const bodies = this.session.simulation.bodies.map((body) => {
      const owner = this.ownerByBody.get(body.bodyId);

      return {
        id: body.bodyId,
        owner: owner === undefined ? 0 : (this.ownerNumbers.get(owner) ?? 0),
        positions: body.lattice.getParticles().flatMap(
          (particle) => [particle.position.x, particle.position.y, particle.position.z],
        ),
      };
    });

    const snapshot: SharedSnapshot = {
      version: 2,
      epoch: this.epoch,
      sequence: ++this.sequence,
      step: this.step,
      simulationTime: this.step / 60,
      stepMs: this.stepMs,
      bodies,
    };

    if (you !== undefined) snapshot.you = you;
    return snapshot;
  }
}

function isBody(value: unknown): value is SharedBodySnapshot {
  if (!value || typeof value !== "object") return false;
  const body = value as SharedBodySnapshot;

  return typeof body.id === "string" && body.id.length > 0 && body.id.length < 64
    && Number.isSafeInteger(body.owner) && body.owner >= 0
    && Array.isArray(body.positions) && body.positions.length === 192
    && body.positions.every((n) => Number.isFinite(n) && Math.abs(n) < 1000);
}

export function isSharedSnapshot(value: unknown): value is SharedSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as SharedSnapshot;

  return snapshot.version === 2
    && [snapshot.epoch, snapshot.sequence, snapshot.step]
      .every((n) => Number.isSafeInteger(n) && n >= 0)
    && Number.isFinite(snapshot.simulationTime) && Number.isFinite(snapshot.stepMs)
    && Array.isArray(snapshot.bodies)
    && snapshot.bodies.length <= MAX_DEMO_JELLY_COUNT
    && snapshot.bodies.every(isBody)
    && (snapshot.you === undefined
      || (Number.isSafeInteger(snapshot.you) && snapshot.you > 0));
}
