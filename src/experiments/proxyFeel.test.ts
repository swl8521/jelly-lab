import { describe, expect, it } from "vitest";
import { Vector3 } from "../physics/math/Vector3";
import { materialOf } from "../physics/materialPresets";
import {
  FULL_RESOLUTION,
  FeelColumn,
  JELLY_MASS,
  OBSERVER_DEPTH,
  PROXY_RESOLUTION,
  proxyMaterial,
  type FeelMode,
} from "./proxyFeel";

const DELTA_TIME = 1 / 60;
const MATERIAL = materialOf("standard");

function column(mode: FeelMode): FeelColumn {
  return new FeelColumn({ mode, center: new Vector3(0, 3, 0), material: MATERIAL });
}

function advance(target: FeelColumn, steps: number): void {
  for (let i = 0; i < steps; i++) target.step(DELTA_TIME);
}

function centroid(lattice: { getParticles(): readonly { position: Vector3 }[] }): Vector3 {
  const particles = lattice.getParticles();
  const total = new Vector3();

  for (const particle of particles) total.add(particle.position);

  return total.multiplyScalar(1 / particles.length);
}

function distance(a: Vector3, b: Vector3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function totalMass(column: FeelColumn): number {
  let total = 0;
  for (const particle of column.authorityLattice.getParticles()) {
    total += particle.inverseMass === 0 ? 0 : 1 / particle.inverseMass;
  }
  return total;
}

describe("proxyMaterial", () => {
  it("divides compliance, because compliance is inverse stiffness", () => {
    const scaled = proxyMaterial(MATERIAL, 3);

    expect(scaled.structural).toBeCloseTo(MATERIAL.structural / 3, 12);
    expect(scaled.shear).toBeCloseTo(MATERIAL.shear / 3, 12);
  });

  it("refuses a stiffness that is not positive", () => {
    expect(() => proxyMaterial(MATERIAL, 0)).toThrow();
    expect(() => proxyMaterial(MATERIAL, -1)).toThrow();
    expect(() => proxyMaterial(MATERIAL, Number.NaN)).toThrow();
  });
});

describe("the coarse proxy body", () => {
  it("is one cell of eight particles carrying the whole jelly's mass", () => {
    const proxy = column("proxy");

    expect(proxy.renderLattice.resolution).toBe(PROXY_RESOLUTION);
    expect(proxy.renderLattice.particleCount).toBe(8);
    expect(totalMass(proxy)).toBeCloseTo(JELLY_MASS, 9);
    expect(totalMass(column("full"))).toBeCloseTo(JELLY_MASS, 9);
  });

  it("has no bending constraints, since bending needs three particles in a row", () => {
    // 12 edges + 12 face diagonals + 4 body diagonals + 6 volume tetrahedra.
    expect(column("proxy").renderWorld.constraintCount).toBe(34);
    expect(column("full").renderWorld.constraintCount).toBe(726);
  });

  it("falls to the floor and stays on it, like the full jelly", () => {
    for (const mode of ["full", "proxy", "hybrid", "soft", "frame"] as const) {
      const target = column(mode);
      advance(target, 240);

      const lowest = Math.min(
        ...target.renderLattice.getParticles().map((particle) => particle.position.y),
      );

      expect(lowest).toBeGreaterThanOrEqual(-1e-6);
      expect(target.center.y).toBeLessThan(1);
      expect(target.center.y).toBeGreaterThan(0);
    }
  });
});

describe("the hybrid column", () => {
  it("places the eight corners from the proxy rather than simulating them", () => {
    const hybrid = column("hybrid");
    const last = FULL_RESOLUTION - 1;

    advance(hybrid, 120);

    expect(hybrid.proxyLattice).not.toBeNull();
    expect(hybrid.proxyWorld).not.toBe(hybrid.renderWorld);

    for (let z = 0; z < PROXY_RESOLUTION; z++) {
      for (let y = 0; y < PROXY_RESOLUTION; y++) {
        for (let x = 0; x < PROXY_RESOLUTION; x++) {
          const corner = hybrid.renderLattice.getParticle(x * last, y * last, z * last);
          const source = hybrid.proxyLattice!.getParticle(x, y, z);

          expect(corner.isFixed).toBe(true);
          expect(corner.position.x).toBe(source.position.x);
          expect(corner.position.y).toBe(source.position.y);
          expect(corner.position.z).toBe(source.position.z);
        }
      }
    }
  });

  it("lets the other 56 particles move, which is where the wobble comes from", () => {
    const hybrid = column("hybrid");
    const last = FULL_RESOLUTION - 1;
    const free = hybrid.renderLattice
      .getParticles()
      .filter((particle) => !particle.isFixed);

    expect(free).toHaveLength(FULL_RESOLUTION ** 3 - 8);

    const middle = hybrid.renderLattice.getParticle(1, 1, 1);
    const before = middle.position.clone();
    advance(hybrid, 90);

    expect(distance(middle.position, before)).toBeGreaterThan(0.01);

    // The skin follows its corners instead of drifting off on its own.
    const corner = hybrid.renderLattice.getParticle(0, 0, 0);
    const far = hybrid.renderLattice.getParticle(last, last, last);
    expect(distance(middle.position, corner.position)).toBeLessThan(1.5);
    expect(distance(middle.position, far.position)).toBeLessThan(1.5);
  });

  it("takes a push on the proxy and carries the drawn body along", () => {
    const hybrid = column("hybrid");
    advance(hybrid, 180);

    const before = hybrid.center.x;
    hybrid.push(1, 0);
    advance(hybrid, 60);

    expect(hybrid.center.x).toBeGreaterThan(before + 0.1);
  });
});

describe("a column", () => {
  it("returns to its starting place when reset", () => {
    const target = column("hybrid");
    const start = target.center.clone();

    advance(target, 120);
    expect(distance(target.center, start)).toBeGreaterThan(0.5);

    target.reset();
    expect(distance(target.center, start)).toBeLessThan(1e-9);

    for (const particle of target.renderLattice.getParticles()) {
      expect(particle.velocity.length()).toBe(0);
    }
  });

  it("reports what its own step cost, so the saving can be read on the page", () => {
    const full = column("full");
    const proxy = column("proxy");

    advance(full, 10);
    advance(proxy, 10);

    expect(full.lastStepMs).toBeGreaterThan(0);
    expect(proxy.lastStepMs).toBeGreaterThan(0);
  });
});

describe("the soft-corner column", () => {
  it("leaves the corners their mass, so the inside can push them", () => {
    const soft = column("soft");
    const last = FULL_RESOLUTION - 1;
    const corner = soft.renderLattice.getParticle(0, 0, 0);
    const source = soft.proxyLattice!.getParticle(0, 0, 0);

    expect(corner.isFixed).toBe(false);

    advance(soft, 150);

    // Pulled to where the proxy says, but not placed there: a corner that
    // matched exactly would mean the inside had no say.
    const offset = distance(corner.position, source.position);
    expect(offset).toBeGreaterThan(0);
    expect(offset).toBeLessThan(0.5);

    const far = soft.renderLattice.getParticle(last, last, last);
    expect(distance(far.position, soft.proxyLattice!.getParticle(1, 1, 1).position))
      .toBeLessThan(0.5);
  });

  it("follows a push on the proxy", () => {
    const soft = column("soft");
    advance(soft, 180);

    const before = soft.center.x;
    soft.push(1, 0);
    advance(soft, 60);

    expect(soft.center.x).toBeGreaterThan(before + 0.1);
  });
});

describe("the centre-authority column", () => {
  it("holds nothing: all 64 particles stay free", () => {
    const frame = column("frame");

    expect(frame.renderLattice.particleCount).toBe(FULL_RESOLUTION ** 3);
    for (const particle of frame.renderLattice.getParticles()) {
      expect(particle.isFixed).toBe(false);
    }
    // The drawn body is simply the jelly this project already has.
    expect(frame.renderWorld.constraintCount).toBe(726);
  });

  it("is dragged along by the correction when it does not predict", () => {
    const frame = new FeelColumn({
      mode: "frame",
      center: new Vector3(0, 3, 0),
      material: MATERIAL,
      prediction: false,
    });
    advance(frame, 180);

    const started = frame.center.x;
    frame.push(1, 0);

    // The push reached the authority only, so one step moves the drawn body
    // barely at all: the correction is a drift, not a jump.
    frame.step(DELTA_TIME);
    expect(frame.center.x - started).toBeLessThan(0.02);

    advance(frame, 120);
    const authority = centroid(frame.proxyLattice!);

    expect(frame.center.x).toBeGreaterThan(started + 0.1);
    expect(Math.abs(frame.center.x - authority.x)).toBeLessThan(0.35);
  });
});

describe("input prediction", () => {
  /** How far the body is from the shape it rests in, along its long diagonal. */
  function diagonalStrain(target: FeelColumn, rest: number): number {
    const last = FULL_RESOLUTION - 1;
    const near = target.renderLattice.getParticle(0, 0, 0);
    const far = target.renderLattice.getParticle(last, last, last);
    return Math.abs(distance(near.position, far.position) - rest);
  }

  function dragUp(target: FeelColumn, steps: number): number {
    const particle = target.renderLattice.getParticle(0, FULL_RESOLUTION - 1, 0);
    const held = particle.position.clone();
    const rest = distance(
      target.renderLattice.getParticle(0, 0, 0).position,
      target.renderLattice.getParticle(
        FULL_RESOLUTION - 1,
        FULL_RESOLUTION - 1,
        FULL_RESOLUTION - 1,
      ).position,
    );

    target.beginGrab({ particles: [particle], weights: [1] }, held);

    let worst = 0;
    for (let i = 0; i < steps; i++) {
      held.x += 0.02;
      target.moveGrab(held);
      target.step(DELTA_TIME);
      worst = Math.max(worst, diagonalStrain(target, rest));
    }

    target.endGrab();
    return worst;
  }

  it("is what makes a dragged centre-authority jelly deform at all", () => {
    const predicted = new FeelColumn({
      mode: "frame",
      center: new Vector3(0, 3, 0),
      material: MATERIAL,
      prediction: true,
    });
    const authorityOnly = new FeelColumn({
      mode: "frame",
      center: new Vector3(0, 3, 0),
      material: MATERIAL,
      prediction: false,
    });

    const withPrediction = dragUp(predicted, 60);
    const without = dragUp(authorityOnly, 60);

    // Correcting the centre moves every particle by the same vector, so a
    // jelly that is only corrected keeps its shape exactly while being pulled.
    expect(without).toBeLessThan(0.005);
    expect(withPrediction).toBeGreaterThan(0.02);
    expect(withPrediction).toBeGreaterThan(without * 5);
  });

  it("applies a push locally as well, so the shove is not delayed", () => {
    const predicted = new FeelColumn({
      mode: "frame",
      center: new Vector3(0, 3, 0),
      material: MATERIAL,
      prediction: true,
    });
    advance(predicted, 180);

    const before = predicted.center.x;
    predicted.push(1, 0);
    predicted.step(DELTA_TIME);

    expect(predicted.center.x).toBeGreaterThan(before + 0.02);
  });

  it("leaves the authority holding the grab either way", () => {
    const target = column("frame");
    const particle = target.renderLattice.getParticle(0, 0, 0);

    expect(target.beginGrab({ particles: [particle], weights: [1] }, particle.position.clone()))
      .toBe(true);
    expect(target.grabbing).toBe(true);

    target.endGrab();
    expect(target.grabbing).toBe(false);
  });
});

describe("the observer body", () => {
  it("is rebuilt from the eight authoritative points and placed by them", () => {
    const target = new FeelColumn({
      mode: "frame",
      center: new Vector3(0, 3, 0),
      material: MATERIAL,
      observer: true,
    });

    expect(target.observerLattice).not.toBeNull();
    expect(target.observerLattice!.particleCount).toBe(FULL_RESOLUTION ** 3);

    advance(target, 180);

    // Someone watching knows where the jelly is, so their copy does not drift:
    // only its shape is theirs to compute.
    const authority = centroid(target.proxyLattice!);
    const theirs = centroid(target.observerLattice!);

    expect(theirs.x).toBeCloseTo(authority.x, 9);
    expect(theirs.y).toBeCloseTo(authority.y, 9);
    expect(theirs.z).toBeCloseTo(authority.z - OBSERVER_DEPTH, 9);
  });

  it("stays placed while the owner drags the jelly", () => {
    const target = new FeelColumn({
      mode: "frame",
      center: new Vector3(0, 3, 0),
      material: MATERIAL,
      observer: true,
    });
    advance(target, 180);

    const particle = target.renderLattice.getParticle(1, FULL_RESOLUTION - 1, 1);
    const held = particle.position.clone();
    target.beginGrab({ particles: [particle], weights: [1] }, held);

    let worst = 0;
    for (let i = 0; i < 120; i++) {
      held.x += 0.03;
      target.moveGrab(held);
      target.step(DELTA_TIME);

      const authority = centroid(target.proxyLattice!);
      const theirs = centroid(target.observerLattice!);
      worst = Math.max(
        worst,
        Math.hypot(
          theirs.x - authority.x,
          theirs.y - authority.y,
          theirs.z - (authority.z - OBSERVER_DEPTH),
        ),
      );
    }

    target.endGrab();

    // Pulling the corners alone left it a tenth of a jelly behind here.
    expect(worst).toBeLessThan(1e-9);
  });

  it("is not built unless it was asked for", () => {
    expect(column("frame").observerLattice).toBeNull();
    expect(column("full").observerLattice).toBeNull();
  });
});
