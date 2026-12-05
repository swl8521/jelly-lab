import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  GROUND_COLOUR, GROUND_HEIGHT, groundGrid, GROUND_STEP, groundQuad, namesThatFit,
} from "./MoonMap";
import type { MoonPlace } from "../world/moonPlaces";
import { boxAround } from "../world/mapClip";
import { MOON_EAST } from "../world/moon";
import { FLOOR_LIGHT, litPreview } from "./colorPreview";

/** How light a colour is to the eye, for a contrast ratio. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  const linear = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));

  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);

  return (light + 0.05) / (dark + 0.05);
}

/** The ground as it looks with the relief multiplied in at `shade`. */
function groundAt(shade: number): string {
  // The relief multiplies the material in linear light, which is what a
  // texture map does, so the albedo is scaled before the light is applied.
  const scaled = [16, 8, 0].reduce((packed, at) => {
    const channel = ((GROUND_COLOUR >> at) & 255) / 255;
    const linear = channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    const lower = linear * (shade / 255);
    const back = lower <= 0.0031308 ? lower * 12.92 : 1.055 * lower ** (1 / 2.4) - 0.055;

    return packed | (Math.round(back * 255) << at);
  }, 0);

  return `#${litPreview(scaled, 0x000000, FLOOR_LIGHT).toString(16).padStart(6, "0")}`;
}

describe("the ground of the Moon", () => {
  it("is a neutral grey the whole way through the relief", () => {
    // Written greener than it looks: this floor gets only five tenths of the
    // green of white light against six of the red and blue, so a neutral
    // material arrives faintly magenta. See GROUND_COLOUR.
    for (const shade of [96, 150, 224]) {
      const [r, g, b] = [1, 3, 5].map((at) => parseInt(groundAt(shade).slice(at, at + 2), 16));

      expect(Math.abs(r - g)).toBeLessThanOrEqual(3);
      expect(Math.abs(g - b)).toBeLessThanOrEqual(3);
    }
  });

  it("gets darker where the ground lies lower", () => {
    expect(luminance(groundAt(96))).toBeLessThan(luminance(groundAt(224)));
  });

  it("leaves the maria dark enough to tell and light enough to stand on", () => {
    // Dark maria against bright highlands is the face everybody knows, so
    // the two have to be told apart - but a jelly standing in a mare still
    // has to be seen against it.
    expect(contrast(groundAt(224), groundAt(96))).toBeGreaterThan(1.8);
    expect(luminance(groundAt(96))).toBeGreaterThan(0.15);
  });
});

describe("the square of ground drawn", () => {
  it("covers the box a player is standing in", () => {
    const box = boxAround({ x: 0, z: 0 });

    expect(groundQuad(box)).toEqual(box);
  });

  it("is a lattice as fine as the step asks, lying just above the floor", () => {
    const box = { minX: 0, maxX: 4, minZ: 0, maxZ: 4 };
    const lattice = groundGrid(box, null);

    const across = Math.round(4 / GROUND_STEP) + 1;
    expect(lattice?.columns).toBe(across);
    expect(lattice?.rows).toBe(across);
    expect(lattice?.positions.length).toBe(across * across * 3);
    expect(lattice?.indices.length).toBe((across - 1) * (across - 1) * 6);
    // Nothing is known about the height yet, so the ground is where a flat
    // floor is: a room is playable before the grid has been fetched.
    for (let i = 1; i < (lattice?.positions.length ?? 0); i += 3) {
      expect(lattice?.positions[i]).toBeCloseTo(GROUND_HEIGHT, 6);
    }
  });

  it("reaches the corners of the square exactly, so rooms meet with no seam", () => {
    const box = { minX: -8, maxX: 8, minZ: -8, maxZ: 8 };
    const lattice = groundGrid(box, null);
    const last = (lattice?.positions.length ?? 0) - 3;

    expect(lattice?.positions[0]).toBeCloseTo(-8, 6);
    expect(lattice?.positions[2]).toBeCloseTo(-8, 6);
    expect(lattice?.positions[last]).toBeCloseTo(8, 6);
    expect(lattice?.positions[last + 2]).toBeCloseTo(8, 6);
  });

  /** A hill in the middle of a small field, in metres of real ground. */
  const hill = { minX: 0, minZ: 0, step: 1, width: 4, height: 4 };
  const hilly = () => {
    const heights = new Int16Array(hill.width * hill.height);
    // The samples sit at the middles of the cells, so this one is the ground
    // at (2.5, 2.5) rather than at (2, 2).
    heights[hill.width * 2 + 2] = 4000;

    return heights;
  };
  const field = { minX: 0, maxX: 3, minZ: 0, maxZ: 3 };

  it("follows the height under each corner, and darkens the low ground", () => {
    const lattice = groundGrid(field, hilly(), 0.5, hill);
    const at = (column: number, row: number) => (row * (lattice?.columns ?? 0) + column) * 3;

    // Lifted threefold and in units of ten kilometres: see HEIGHT_LIFT.
    const top = lattice?.positions[at(5, 5) + 1] ?? 0;
    expect(top - GROUND_HEIGHT).toBeCloseTo(1.2, 3);
    expect(top).toBeGreaterThan(lattice?.positions[at(0, 0) + 1] ?? 0);
    // Where it stands high it is lighter: the maria are the low ground.
    expect(lattice?.colours[at(5, 5)]).toBeGreaterThan(lattice?.colours[at(0, 0)] ?? 1);
  });

  it("faces upward, so the Moon is lit from the sky and not from under it", () => {
    const lattice = groundGrid(field, hilly(), 0.5, hill);

    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(new THREE.BufferAttribute(lattice!.indices, 1));
    geometry.setAttribute("position", new THREE.BufferAttribute(lattice!.positions, 3));
    geometry.computeVertexNormals();

    const normals = geometry.getAttribute("normal");
    for (let i = 0; i < normals.count; i++) expect(normals.getY(i)).toBeGreaterThan(0);
  });

  it("stops at the seam, where the map ends", () => {
    const quad = groundQuad(boxAround({ x: MOON_EAST - 1, z: 0 }));

    expect(quad?.maxX).toBeCloseTo(MOON_EAST, 6);
    expect(quad?.minX).toBeLessThan(MOON_EAST);
  });

  it("is nothing at all past the map, rather than a floor over space", () => {
    expect(groundQuad(boxAround({ x: MOON_EAST + 100, z: 0 }))).toBeNull();
    expect(groundGrid(boxAround({ x: MOON_EAST + 100, z: 0 }), null)).toBeNull();
  });
});

describe("names that would land on one another", () => {
  /** Every name four units wide, so the sums are easy to read. */
  const wide = () => 4;
  const at = (name: string, x: number, z: number): MoonPlace =>
    ({ name, x, z, wide: 10, kind: 1, rank: 1 } as unknown as MoonPlace);

  it("keeps the first and drops what crosses it", () => {
    // The order they arrive in is the order of what matters: a sea before a
    // crater, the near before the far.
    const kept = namesThatFit([at("sea", 0, 0), at("crater", 2, 0)], wide);

    expect(kept.map((one) => one.name)).toEqual(["sea"]);
  });

  it("keeps both where they clear each other", () => {
    const kept = namesThatFit([at("sea", 0, 0), at("crater", 6, 0)], wide);

    expect(kept.map((one) => one.name)).toEqual(["sea", "crater"]);
  });

  it("counts the height of the letters too, not only their length", () => {
    // Directly north, clear of each other sideways by nothing at all.
    expect(namesThatFit([at("sea", 0, 0), at("crater", 0, 1)], wide)).toHaveLength(1);
    expect(namesThatFit([at("sea", 0, 0), at("crater", 0, 4)], wide)).toHaveLength(2);
  });

  it("measures east-west in ground, not in map, where the two differ", () => {
    // Six map units apart clears four units of letters on the flat map. On
    // the ball at sixty degrees the same six units of map is three units of
    // ground, and the two names land on one another.
    expect(namesThatFit([at("sea", 0, 0), at("crater", 6, 0)], wide)).toHaveLength(2);
    expect(namesThatFit(
      [at("sea", 0, 0), at("crater", 6, 0)], wide, undefined, undefined, () => 0.5,
    )).toHaveLength(1);

    // North-south is the same distance either way, so the squeeze leaves it
    // alone: a name due north of another is no further off for it.
    expect(namesThatFit(
      [at("sea", 0, 0), at("crater", 0, 4)], wide, undefined, undefined, () => 0.5,
    )).toHaveLength(2);
  });

  it("drops a name only against what was kept, not against what was dropped", () => {
    // The middle one is lost to the first; the last one clears the first,
    // and the one in between is not there to block it.
    const kept = namesThatFit(
      [at("sea", 0, 0), at("crater", 2, 0), at("far", 5, 0)], wide,
    );

    expect(kept.map((one) => one.name)).toEqual(["sea", "far"]);
  });

  it("measures a real name without a drawing surface to measure on", () => {
    // The tests have no canvas, so the width is guessed from the letters.
    // A long name has to come out longer than a short one or the layout
    // would be nonsense wherever a browser refuses a canvas.
    const kept = namesThatFit([at("Oceanus Procellarum", 0, 0), at("Lalande", 7, 0)]);

    expect(kept).toHaveLength(1);
  });
});
