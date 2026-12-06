import type { PhysicsWorld } from "./PhysicsWorld";
import { keyForId } from "../shared/piano";

export interface JellyPiece {
  id: number;
  x: number;
  y: number;
  z: number;
  /**
   * What this one is worth, as a multiple of the smallest.
   *
   * Rolled when it is put out rather than when it is eaten: what something
   * is worth has to be settled before anybody walks over to it, or a jelly
   * would be choosing between morsels that are all secretly the same.
   */
  tier: number;
  /**
   * Which key of a piano this one sounds: 0 for A0, 87 for C8.
   *
   * Rolled apart from the worth, and on purpose. Two morsels sounding the
   * same note can be worth different amounts, so the colour - which is the
   * note - says nothing about what walking to one is worth. Size still says
   * that. See `shared/piano`.
   */
  note: number;
}

/**
 * How much wider a morsel of this tier is than the smallest.
 *
 * The cube root of its worth, so a fourfold morsel is four times the volume
 * rather than four times as wide - which would be a boulder beside a jelly.
 * Both the drawing and the reach that eats it come from here, so what looks
 * like a touch is a touch.
 */
export function morselScale(tier: number): number {
  const whole = Number.isFinite(tier) ? Math.round(tier) : 1;

  return Math.cbrt(Math.max(1, whole));
}

export interface JellyPiecesOptions {
  /** How many are out on the floor at once, when the whole floor is stocked. */
  count?: number;
  /** How far from the middle they are scattered. */
  extent?: number;
  radius?: number;
  /** Volume the smallest one adds, as a fraction of a jelly's own. */
  volumeFraction?: number;
  /** How many kinds there are, by what they are worth. One means all alike. */
  tiers?: number;
  /**
   * Morsels per square of floor, for stocking a region at a time. Defaults to
   * what `count` over `extent` comes to, so both ways of stocking scatter
   * food as thickly as each other.
   */
  density?: number;
  random?: () => number;
  /**
   * How high the floor is where a morsel lands.
   *
   * A morsel sits *on* the floor, and on the Moon the floor is ground: a
   * morsel in Mare Imbrium left at height zero would be buried, and one on a
   * highland would hang in the air. Flat where this is not given, which is
   * the lab and every test that does not ask otherwise.
   */
  floorAt?: (x: number, z: number) => number;
  /**
   * How far above the floor a morsel floats, on top of its own radius.
   *
   * Zero means lying on the ground, which is where food belongs on a floor
   * that is flat. The Moon's is not: a morsel in a dip is below the underside
   * of a jelly that bridges the dip, and the jelly walks over it without ever
   * coming within reach. Lifting every morsel the same amount buys that much
   * tolerance for uneven ground without changing anything about how a morsel
   * is found - it is still a point with a reach around it.
   *
   * Flat and lying down where this is not given, which is the lab and every
   * test that does not ask otherwise.
   */
  hover?: number;
}

/**
 * A patch of floor to keep stocked, and what to call it.
 *
 * A world may be thousands wide while a person sees tens of it, so food
 * cannot be a fixed number of morsels spread over the whole of it: that is
 * hundreds of paces between one morsel and the next. It is stocked where
 * somebody is instead, at the same thickness however wide the world is.
 */
export interface MorselRegion {
  readonly key: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  /**
   * How many morsels this region should have out, if it knows better than
   * the density does. A room is stocked with what that room holds, and
   * recovers on its own clock, which no amount of floor area can say.
   */
  readonly quota?: number;
  /**
   * Where in this region a morsel lands, when a box of the plane cannot say.
   *
   * The shared room's floor is the Moon as a ball, and a ball has no
   * rectangle of `x` and `z` to scatter food over: a region there is a patch
   * of the surface, and only it knows how to pick a place on itself and how
   * high its own ground is. Given one, the four edges above are ignored and
   * this is asked instead.
   *
   * It answers with a point *on* the ground and which way is up there; the
   * morsel is then lifted along it the same amount a flat one is lifted - its
   * own radius, and `hover` - so how high a morsel sits over the floor is
   * settled in one place for every floor. Asked once per
   * morsel and before the worth is rolled, which is the order the plane has
   * always drawn in - place, then worth.
   *
   * Left out everywhere else, which is the plane: the box is the whole of
   * what a flat region needs.
   */
  readonly place?: (random: () => number) => {
    x: number;
    y: number;
    z: number;
    /** Which way is up at that point, as a unit vector. */
    up: { x: number; y: number; z: number };
  };
}

/**
 * Little morsels on the floor that a jelly grows by touching.
 *
 * They are not simulated. A jelly is 726 constraints and solving them is
 * almost the whole cost of a step, so a dozen simulated crumbs would cost a
 * dozen jellies. These are positions with a radius: they do not fall, roll,
 * or get pushed, and the only thing that happens to them is being eaten.
 */
export class JellyPieces {
  private readonly count: number;
  private readonly extent: number;
  private readonly random: () => number;
  private readonly floorAt: (x: number, z: number) => number;
  private readonly hover: number;
  readonly radius: number;
  readonly volumeFraction: number;

  readonly density: number;
  readonly tiers: number;

  private readonly live: JellyPiece[] = [];
  /** Which region each morsel was put out in, so a region can be topped up. */
  private readonly regionById = new Map<number, string>();
  /**
   * The morsels of regions that are no longer offered, kept where they lay.
   *
   * A region nobody is watching is not sent, and its morsels come off the
   * list so the list stays the size of what anybody can see. But taking them
   * off is not the same as them being eaten: leaving a room and coming back
   * to a floor swept bare - or scattered afresh - is not a room. These wait
   * here, in their places, for somebody to come back.
   */
  private readonly dormant = new Map<string, JellyPiece[]>();
  /**
   * Morsels put out by hand rather than by a region, and their notes.
   *
   * The caller is the test mode: a morsel of every piano key, or a tune
   * laid out as a row to walk. They are kept apart
   * from the regions on purpose. A region owns a count of morsels and
   * scatters whatever notes fall out of the ids, so eighty-eight chosen
   * notes are neither something it can place nor something it would leave
   * standing - the next stocking would trim them back to the region's quota.
   *
   * So `stock` steps over these, and `heldIn` does not count them: a room's
   * own floor is a thing it grows back on its own clock, and that clock must
   * not read a hand-laid pile as a floor it has already grown.
   */
  private readonly laid = new Set<number>();
  private nextId = 1;

  constructor(options: JellyPiecesOptions = {}) {
    this.count = options.count ?? 6;
    this.extent = options.extent ?? 5;
    this.radius = options.radius ?? 0.18;
    this.volumeFraction = options.volumeFraction ?? 0.12;
    this.random = options.random ?? Math.random;
    this.floorAt = options.floorAt ?? (() => 0);
    this.hover = Number.isFinite(options.hover) ? Math.max(0, options.hover as number) : 0;
    this.density = options.density ?? this.count / (2 * this.extent) ** 2;
    this.tiers = options.tiers ?? 1;

    if (!Number.isInteger(this.count) || this.count < 0) {
      throw new Error("Piece count must be a non-negative integer");
    }
    if (!Number.isFinite(this.extent) || this.extent <= 0) {
      throw new Error("Piece extent must be finite and positive");
    }
    if (!Number.isFinite(this.radius) || this.radius <= 0) {
      throw new Error("Piece radius must be finite and positive");
    }
    if (!Number.isFinite(this.density) || this.density < 0) {
      throw new Error("Piece density must be finite and non-negative");
    }
    if (!Number.isInteger(this.tiers) || this.tiers < 1) {
      throw new Error("Piece tiers must be a whole number of at least one");
    }
  }

  get pieces(): readonly JellyPiece[] {
    return this.live;
  }

  /** How big a morsel of this tier is: what it is worth, made visible. */
  radiusOf(tier: number): number {
    return this.radius * morselScale(tier);
  }

  /**
   * How far above the ground the middle of a morsel of this size goes.
   *
   * Its own radius, so it rests on the floor, plus `hover` if this world
   * floats its food. Every way of putting a morsel out asks this, so they
   * all sit at the same height over whatever is under them.
   */
  private liftOf(tier: number): number {
    return this.radiusOf(tier) + this.hover;
  }

  /** How high a morsel of this size sits when it is put down on the floor there. */
  private restingOn(x: number, z: number, tier: number): number {
    const floor = this.floorAt(x, z);

    return (Number.isFinite(floor) ? floor : 0) + this.liftOf(tier);
  }

  /** Puts out as many as are missing, at fresh places on the floor. */
  refill(): void {
    while (this.live.length < this.count) {
      // Place, then worth, in that order: the rolls are a sequence, and a
      // test that stubs it expects a morsel's place to be drawn first.
      const x = (this.random() * 2 - 1) * this.extent;
      const z = (this.random() * 2 - 1) * this.extent;
      const tier = this.rollTier();

      const id = this.nextId++;

      this.live.push({
        id, x, y: this.restingOn(x, z, tier), z, tier, note: keyForId(id),
      });
    }
  }

  /**
   * Keeps these regions stocked, and only these.
   *
   * Food is where somebody is. A region nobody can see is not stocked, and
   * its morsels are taken away rather than kept in a list that grows with
   * everywhere anyone has ever been: a jelly left there is not stepping
   * either, so it is not eating while nobody looks.
   */
  stock(regions: Iterable<MorselRegion>): void {
    const wanted = [...regions];
    const offered = new Set(wanted.map((region) => region.key));

    for (let i = this.live.length - 1; i >= 0; i--) {
      const piece = this.live[i];
      if (this.laid.has(piece.id)) continue;
      const was = this.regionById.get(piece.id) ?? "";
      if (offered.has(was)) continue;

      // Set aside rather than thrown away, so the room still has its floor
      // when somebody walks back into it.
      if (was !== "") this.sleeping(was).push(piece);
      this.regionById.delete(piece.id);
      this.live.splice(i, 1);
    }

    const held = new Map<string, number>();
    for (const piece of this.live) {
      const key = this.regionById.get(piece.id);
      if (key !== undefined) held.set(key, (held.get(key) ?? 0) + 1);
    }

    // Asking for fewer than are out takes the extra away, so a region whose
    // stock has shrunk is not left holding yesterday's.
    for (const region of wanted) {
      if (region.quota === undefined) continue;

      for (let out = held.get(region.key) ?? 0; out > region.quota; out--) {
        const i = this.live.findIndex((piece) => this.regionById.get(piece.id) === region.key);
        if (i < 0) break;
        this.regionById.delete(this.live[i].id);
        this.live.splice(i, 1);
        held.set(region.key, out - 1);
      }
    }

    for (const region of wanted) {
      const wide = Math.max(0, region.maxX - region.minX);
      const deep = Math.max(0, region.maxZ - region.minZ);
      const quota = region.quota ?? Math.round(this.density * wide * deep);

      // What this region already had comes back first, in the places it was
      // left. Only what is missing is scattered anew.
      const waiting = this.dormant.get(region.key);
      while (waiting !== undefined && waiting.length > 0 && (held.get(region.key) ?? 0) < quota) {
        const piece = waiting.pop();
        if (!piece) break;
        this.live.push(piece);
        this.regionById.set(piece.id, region.key);
        held.set(region.key, (held.get(region.key) ?? 0) + 1);
      }
      if (waiting !== undefined && waiting.length === 0) this.dormant.delete(region.key);

      for (let out = held.get(region.key) ?? 0; out < quota; out++) {
        const id = this.nextId++;
        // Place, then worth, in that order - the sequence the plane has
        // always drawn in, so a region that places its own morsels does not
        // shift the rolls of a seeded room.
        const ground = region.place?.(this.random);
        const x = ground ? ground.x : region.minX + this.random() * wide;
        const z = ground ? ground.z : region.minZ + this.random() * deep;
        const tier = this.rollTier();
        const lift = this.liftOf(tier);
        const at = ground
          ? {
            x: ground.x + ground.up.x * lift,
            y: ground.y + ground.up.y * lift,
            z: ground.z + ground.up.z * lift,
          }
          : { x, y: this.restingOn(x, z, tier), z };

        this.live.push({ id, x: at.x, y: at.y, z: at.z, tier, note: keyForId(id) });
        this.regionById.set(id, region.key);
      }
    }
  }

  clear(): void {
    this.live.length = 0;
    this.regionById.clear();
    this.dormant.clear();
    this.laid.clear();
  }

  /**
   * Puts out one morsel of a chosen note, lying on the ground at a place.
   *
   * `up` is which way is out of the ground there, so the morsel sits over it
   * by its own radius and `hover` - the same lift a region's own morsels are
   * given, and the reason this takes a direction rather than a height.
   *
   * It belongs to no region. See `laid`: it stays until it is eaten or until
   * `clearLaid`, and the rooms' own floors go on as if it were not there.
   */
  layNote(
    at: { x: number; y: number; z: number },
    up: { x: number; y: number; z: number },
    note: number,
    tier: number = 1,
  ): number | null {
    if (![at.x, at.y, at.z, up.x, up.y, up.z].every(Number.isFinite)) return null;
    if (!Number.isFinite(note)) return null;

    const held = Math.min(this.tiers, Math.max(1, Math.round(tier)));
    const lift = this.liftOf(held);
    const id = this.nextId++;

    this.live.push({
      id,
      x: at.x + up.x * lift,
      y: at.y + up.y * lift,
      z: at.z + up.z * lift,
      tier: held,
      note: Math.round(note),
    });
    this.laid.add(id);

    return id;
  }

  /**
   * Takes away everything the rooms grew, hand-laid morsels left standing.
   *
   * For a test: what is on the floor should be what the test put there, or
   * a note heard between two notes of a tune is a room's own food and not a
   * fault in the tune. The rooms grow their floors back on their own clock
   * once stocking is let go again, so this is not a loss of anything.
   */
  clearGrown(regions?: ReadonlySet<string>): number {
    let gone = 0;

    for (let i = this.live.length - 1; i >= 0; i--) {
      const piece = this.live[i];
      if (this.laid.has(piece.id)) continue;
      // Only the regions asked for, where any were: a tune is laid in one
      // part of the world, and sweeping the whole floor for it would take
      // the food out from under everybody else (the user's report).
      if (regions && !regions.has(this.regionById.get(piece.id) ?? "")) continue;

      this.regionById.delete(piece.id);
      this.live.splice(i, 1);
      gone++;
    }

    // The ones set aside while nobody was watching are the rooms' floors
    // too, and would walk back in with the first player who looked.
    if (!regions) {
      for (const [, waiting] of this.dormant) gone += waiting.length;
      this.dormant.clear();
      return gone;
    }

    for (const key of regions) {
      gone += this.dormant.get(key)?.length ?? 0;
      this.dormant.delete(key);
    }

    return gone;
  }

  /** Takes away the hand-laid morsels still standing, or the named ones. */
  clearLaid(only?: ReadonlySet<number>): number {
    let gone = 0;

    for (let i = this.live.length - 1; i >= 0; i--) {
      if (!this.laid.has(this.live[i].id)) continue;
      if (only && !only.has(this.live[i].id)) continue;
      this.laid.delete(this.live[i].id);
      this.live.splice(i, 1);
      gone++;
    }
    // Any left in the set were eaten; nothing holds their ids now. With a
    // named handful, the rest of the floor's laid morsels are somebody
    // else's tune and stay where they are.
    if (only) for (const id of only) this.laid.delete(id);
    else this.laid.clear();

    return gone;
  }

  /**
   * How many morsels this region has, counting the ones set aside.
   *
   * What a room holds does not change because nobody is looking at it. The
   * room's own clock asks this to tell "eaten" from "not being watched":
   * without the sleeping ones, walking away would read as the floor being
   * picked clean, and the room would grow it all back one morsel every five
   * minutes.
   */
  heldIn(key: string): number {
    let held = this.dormant.get(key)?.length ?? 0;
    for (const piece of this.live) {
      if (this.laid.has(piece.id)) continue;
      if (this.regionById.get(piece.id) === key) held++;
    }

    return held;
  }

  /** Where this region's set-aside morsels are kept. */
  private sleeping(key: string): JellyPiece[] {
    const kept = this.dormant.get(key) ?? [];
    this.dormant.set(key, kept);
    return kept;
  }

  /**
   * Eats whatever the given bodies are touching, and returns which bodies ate.
   *
   * A piece goes to one body only: whoever is found touching it first. Two
   * jellies arriving together is a race, and splitting the morsel between
   * them would be stranger than one of them simply getting it.
   */
  collect(
    world: PhysicsWorld,
    bodyIds: readonly string[],
  ): { bodyId: string; tier: number }[] {
    const fed: { bodyId: string; tier: number }[] = [];

    for (let i = this.live.length - 1; i >= 0; i--) {
      const piece = this.live[i];
      const eater = this.bodyTouching(world, bodyIds, piece);
      if (!eater) continue;

      this.live.splice(i, 1);
      this.regionById.delete(piece.id);
      this.laid.delete(piece.id);
      // What it was worth goes with it: a body that ate a fourfold morsel
      // grows four times as much as one that ate the smallest.
      fed.push({ bodyId: eater, tier: piece.tier });
    }

    return fed;
  }

  /** What the next morsel put out is worth. */
  private rollTier(): number {
    const roll = this.random();
    if (!Number.isFinite(roll)) return 1;

    return Math.min(this.tiers, Math.max(1, Math.floor(roll * this.tiers) + 1));
  }

  private bodyTouching(
    world: PhysicsWorld,
    bodyIds: readonly string[],
    piece: JellyPiece,
  ): string | null {
    for (const bodyId of bodyIds) {
      // A bigger morsel is eaten from further out, because it is bigger.
      const reach = this.radiusOf(piece.tier) + world.bodyCollisionRadiusOf(bodyId);
      const reachSquared = reach * reach;

      for (const particle of world.getBodyParticles(bodyId)) {
        const dx = particle.position.x - piece.x;
        const dy = particle.position.y - piece.y;
        const dz = particle.position.z - piece.z;

        if (dx * dx + dy * dy + dz * dz <= reachSquared) return bodyId;
      }
    }

    return null;
  }
}
