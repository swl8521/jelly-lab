import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { Jelly, jellyAppearances } from "./Jelly";
import { ParticleColorField } from "./ParticleColorField";
import { inverseToneMapped } from "./colorPreview";
import { ParticleLattice } from "../physics/ParticleLattice";
import { BondConstraint, defaultBondSettings } from "../physics/constraints/BondConstraint";

const DELTA_TIME = 1 / 60;

function createJelly() {
  const lattice = new ParticleLattice(4);
  const jelly = new Jelly(lattice, jellyAppearances[0]);
  const field = new ParticleColorField([
    { particles: lattice.getParticles(), color: jelly.appearanceColor },
  ]);

  return { lattice, jelly, field };
}

describe("transmission budget", () => {
  it("should drop and restore the glassy inside", () => {
    const { jelly } = createJelly();

    try {
      const material = jelly.mesh.material;
      const glassy = material.transmission;

      expect(glassy).toBeGreaterThan(0);

      // A transmissive object costs another pass over the whole scene, so
      // this is what makes room for more jellies.
      jelly.setTransmissionEnabled(false);
      expect(material.transmission).toBe(0);

      jelly.setTransmissionEnabled(true);
      expect(material.transmission).toBe(glassy);
    } finally {
      jelly.dispose();
    }
  });
});

describe("jelly surface colours", () => {
  it("keeps the unmixed palette colour after repaint while storing uncompensated pigment input", () => {
    const { jelly, field, lattice } = createJelly();
    try {
      const original = new THREE.Color(jellyAppearances[0].color);
      expect(jelly.appearanceColor).toEqual({ r: original.r, g: original.g, b: original.b });
      const before = jelly.mesh.geometry.getAttribute("color").array.slice();
      jelly.updateColors(field, lattice.getParticles());
      expect(jelly.mesh.geometry.getAttribute("color").array).toEqual(before);
    } finally { jelly.dispose(); }
  });

  it("renders a fully mixed yellow/blue jelly green", () => {
    const lattice = new ParticleLattice(4);
    const other = new ParticleLattice(4);
    const jelly = new Jelly(lattice, { label: "yellow", color: 0xffff00, attenuationColor: 0xffff00 });
    try {
      const blue = new THREE.Color(0x0000ff);
      const field = new ParticleColorField([
        { particles: lattice.getParticles(), color: jelly.appearanceColor },
        { particles: other.getParticles(), color: { r: blue.r, g: blue.g, b: blue.b } },
      ], 0.1);
      const bonds = lattice.getParticles().map((particle, i) => {
        const bond = new BondConstraint(particle, other.getParticles()[i], { ...defaultBondSettings, maturitySeconds: 0.001 });
        bond.advance(DELTA_TIME);
        return bond;
      });
      for (let step = 0; step < 300; step++) field.diffuse(bonds, DELTA_TIME);
      jelly.updateColors(field, lattice.getParticles());
      const colors = jelly.mesh.geometry.getAttribute("color");
      for (let i = 0; i < colors.count; i++) {
        expect(colors.getY(i)).toBeGreaterThan(colors.getX(i) * 2);
        expect(colors.getY(i)).toBeGreaterThan(colors.getZ(i) * 2);
      }
    } finally { jelly.dispose(); }
  });
  it("should paint the surface from the vertex colours, not the material", () => {
    const { jelly } = createJelly();

    try {
      const material = jelly.mesh.material;
      expect(material.vertexColors).toBe(true);
      // White, so the vertex colour passes through unchanged.
      expect(material.color.getHex()).toBe(0xffffff);

      const colors = jelly.mesh.geometry.getAttribute("color");
      expect(colors).toBeDefined();
      expect(colors.count).toBe(jelly.mesh.geometry.getAttribute("position").count);
    } finally {
      jelly.dispose();
    }
  });

  it("should start every vertex at the jelly's compensated colour", () => {
    const { jelly } = createJelly();

    try {
      // Deeper than the palette entry, so the renderer draws the palette colour.
      const expected = new THREE.Color(inverseToneMapped(jellyAppearances[0].color));
      const colors = jelly.mesh.geometry.getAttribute("color");

      for (let i = 0; i < colors.count; i++) {
        expect(colors.getX(i)).toBeCloseTo(expected.r, 6);
        expect(colors.getY(i)).toBeCloseTo(expected.g, 6);
        expect(colors.getZ(i)).toBeCloseTo(expected.b, 6);
      }
    } finally {
      jelly.dispose();
    }
  });

  it("should keep the hand-picked inner glow while nothing has mixed", () => {
    const { jelly, field, lattice } = createJelly();

    try {
      jelly.updateColors(field, lattice.getParticles());

      const expected = new THREE.Color(inverseToneMapped(jellyAppearances[0].attenuationColor));
      const glow = jelly.mesh.material.attenuationColor;

      expect(glow.r).toBeCloseTo(expected.r, 9);
      expect(glow.g).toBeCloseTo(expected.g, 9);
      expect(glow.b).toBeCloseTo(expected.b, 9);
    } finally {
      jelly.dispose();
    }
  });

  it("should repaint only when a colour moved", () => {
    const { jelly, field, lattice } = createJelly();

    try {
      expect(jelly.updateColors(field, lattice.getParticles())).toBe(true);
      expect(jelly.updateColors(field, lattice.getParticles())).toBe(false);
    } finally {
      jelly.dispose();
    }
  });

  it("should follow the particle colours once mixing moves them", () => {
    const { jelly, lattice } = createJelly();
    const other = new ParticleLattice(4);

    try {
      const mine = lattice.getParticles();
      const theirs = other.getParticles();
      const mixing = new ParticleColorField([
        { particles: mine, color: jelly.appearanceColor },
        { particles: theirs, color: { r: 0, g: 0, b: 1 } },
      ], 0.1);

      // Bond every particle to a blue one, so the whole jelly drifts to blue.
      const bonds = mine.map((particle, i) => {
        theirs[i].position.x += 0.2;
        const bond = new BondConstraint(particle, theirs[i], {
          ...defaultBondSettings, maturitySeconds: 0.001,
        });
        bond.advance(DELTA_TIME);
        return bond;
      });

      const before = new THREE.Color(inverseToneMapped(jellyAppearances[0].color));

      for (let i = 0; i < 300; i++) mixing.diffuse(bonds, DELTA_TIME);
      expect(jelly.updateColors(mixing, mine)).toBe(true);

      const colors = jelly.mesh.geometry.getAttribute("color");
      expect(colors.getZ(0)).toBeGreaterThan(before.b);
      expect(colors.getX(0)).toBeLessThan(before.r);

      // The glow moved with the surface instead of contradicting it.
      const base = new THREE.Color(inverseToneMapped(jellyAppearances[0].attenuationColor));
      expect(jelly.mesh.material.attenuationColor.b).toBeGreaterThan(base.b);
    } finally {
      jelly.dispose();
    }
  });
});
