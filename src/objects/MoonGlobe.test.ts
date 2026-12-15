import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  basisAt, drapedOnGlobe, globeShell, groundPatch, patchSpacing,
  PATCH_NEARNESS, SHELL_SINK, shellRadius,
} from "./MoonGlobe";
import { NAME_SIZE } from "./floorNames";
import { MOON_SPHERE_RADIUS, towards } from "../world/moon";
import { HEIGHT_LIFT, type HeightGrid } from "../world/moonHeight";
import { METRES_PER_UNIT, MOON_EAST, MOON_NORTH } from "../world/moon";

/** Four columns by two rows, matching the real grid's two-to-one shape. */
const GRID: HeightGrid = {
  minX: -MOON_EAST, minZ: -MOON_NORTH, step: (MOON_EAST * 2) / 4,
  width: 4, height: 2,
};

/** 300 m of ground everywhere, so a radius is checkable by hand. */
const EVEN = Int16Array.from([300, 300, 300, 300, 300, 300, 300, 300]);
const EVEN_RADIUS = MOON_SPHERE_RADIUS + (300 / METRES_PER_UNIT) * HEIGHT_LIFT;

function cornersOf(mesh: { positions: Float32Array }): number[][] {
  const out: number[][] = [];
  for (let at = 0; at < mesh.positions.length; at += 3) {
    out.push([mesh.positions[at], mesh.positions[at + 1], mesh.positions[at + 2]]);
  }
  return out;
}

/**
 * How much a triangle's front faces away from the centre of the ball.
 *
 * Positive is outward. A triangle with two corners on the same pole has no
 * area and so no direction: it comes out at zero rather than either way.
 */
function facesOut(mesh: { positions: Float32Array; indices: Uint32Array }, triangle: number): number {
  const at = (slot: number) => {
    const i = mesh.indices[triangle * 3 + slot] * 3;
    return [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]];
  };
  const [a, b, c] = [at(0), at(1), at(2)];
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const normal = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];

  return normal[0] * a[0] + normal[1] * a[1] + normal[2] * a[2];
}

describe("the frame at a place on the ball", () => {
  it("points up away from the centre and east across the axis", () => {
    const { up, east, north } = basisAt(0, 0, 10);

    expect([up.x, up.y, up.z].map((n) => Math.round(n * 1e9) / 1e9)).toEqual([0, 0, 1]);
    // Facing the Earth, east is +x, as the flat map had it.
    expect(east.x).toBeCloseTo(1, 9);
    expect(east.y).toBeCloseTo(0, 9);
    // North is toward the north pole, which is +y.
    expect(north.y).toBeCloseTo(1, 9);
  });

  it("gives three unit vectors at right angles, anywhere", () => {
    for (const [lat, lon] of [
      [0, 0], [37, 127], [-62, -14], [89.9, 45], [90, 0], [-90, 0],
    ]) {
      const d = towards(lat, lon);
      const { up, east, north } = basisAt(d.x, d.y, d.z);

      for (const [name, v] of [["up", up], ["east", east], ["north", north]] as const) {
        expect(Math.hypot(v.x, v.y, v.z), `${name} at ${lat},${lon}`).toBeCloseTo(1, 9);
      }

      const dot = (a: typeof up, b: typeof up) => a.x * b.x + a.y * b.y + a.z * b.z;

      expect(dot(up, east), `up.east at ${lat},${lon}`).toBeCloseTo(0, 9);
      expect(dot(up, north), `up.north at ${lat},${lon}`).toBeCloseTo(0, 9);
      expect(dot(east, north), `east.north at ${lat},${lon}`).toBeCloseTo(0, 9);
    }
  });

  it("still gives a frame at the pole, where there is no east", () => {
    // On the axis every direction is east. A zero vector here would turn the
    // whole patch into NaN, so a fixed direction is picked instead.
    const { east, north } = basisAt(0, 5, 0);

    expect(Math.hypot(east.x, east.y, east.z)).toBeCloseTo(1, 9);
    expect(Math.hypot(north.x, north.y, north.z)).toBeCloseTo(1, 9);
  });

  it("does not mind being given the centre", () => {
    const { up } = basisAt(0, 0, 0);
    expect(Math.hypot(up.x, up.y, up.z)).toBeCloseTo(1, 9);
  });
});

describe("the fine ground under the player", () => {
  it("joins the unsunk shell at every rim vertex while keeping underfoot heights", () => {
    for (const centre of [towards(12, 34), towards(89, 179), towards(-60, -179)]) {
      const patch = groundPatch(centre, 56, 31, EVEN, GRID, 64);
      const corners = cornersOf(patch);
      expect(Math.hypot(...corners[15 * 31 + 15])).toBeCloseTo(EVEN_RADIUS, 4);
      for (let row = 0; row < 31; row++) for (let col = 0; col < 31; col++) {
        if (row !== 0 && row !== 30 && col !== 0 && col !== 30) continue;
        const [x, y, z] = corners[row * 31 + col];
        const r = Math.hypot(x, y, z);
        expect(r).toBeCloseTo(shellRadius({ x: x / r, y: y / r, z: z / r }, 64, EVEN, GRID), 4);
      }
    }
  });

  it("matches triangle intersections on uneven shell terrain, including poles and the seam", () => {
    const heights = Int16Array.from([1000, -2000, 4000, 0, -1000, 3000, 200, -500]);
    const shell = globeShell(32, heights, GRID, 0);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(shell.positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(shell.indices, 1));
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    for (const lat of [-89.9, -61, -0.1, 40, 89.9]) for (const lon of [-179.99, -90, 0.1, 78, 179.99]) {
      const d = towards(lat, lon);
      const direction = new THREE.Vector3(d.x, d.y, d.z);
      const ray = new THREE.Raycaster(direction.clone().multiplyScalar(200), direction.clone().negate());
      const hit = ray.intersectObject(mesh)[0];
      expect(hit).toBeDefined();
      expect(shellRadius(d, 32, heights, GRID)).toBeCloseTo(hit.point.length(), 5);
    }
    geometry.dispose();
    material.dispose();
  });

  it("puts every corner on the ground, not on the sphere it was laid out on", () => {
    const patch = groundPatch(towards(12, 34), 8, 17, EVEN, GRID);

    for (const [x, y, z] of cornersOf(patch)) {
      expect(Math.hypot(x, y, z)).toBeCloseTo(EVEN_RADIUS, 4);
    }
  });

  it("is a flat ball's radius where there are no heights yet", () => {
    // The room has to be standable before two megabytes has arrived.
    const patch = groundPatch(towards(0, 0), 4, 17, null);

    for (const [x, y, z] of cornersOf(patch)) {
      expect(Math.hypot(x, y, z)).toBeCloseTo(MOON_SPHERE_RADIUS, 4);
    }
  });

  it("is the size it was asked for, measured along the ground", () => {
    // Same patch at the equator and at the pole: a square of ground is a
    // square of ground wherever it is cut.
    for (const centre of [towards(0, 0), towards(90, 0), towards(-48, 163)]) {
      const patch = groundPatch(centre, 10, 11, null);
      const corners = cornersOf(patch);
      const middle = corners[(patch.rows * patch.columns - 1) / 2];
      const edge = corners[Math.floor(patch.rows / 2) * patch.columns];

      // The straight line from the middle to the edge of a 10-unit patch on a
      // ball of 173.74 is a chord, a touch shorter than the 10 along the
      // ground.
      const chord = Math.hypot(
        edge[0] - middle[0], edge[1] - middle[1], edge[2] - middle[2],
      );

      expect(chord).toBeGreaterThan(9.9);
      expect(chord).toBeLessThan(10.01);
    }
  });

  it("is square, and has two triangles for every cell", () => {
    const patch = groundPatch(towards(0, 0), 6, 9, null);

    expect(patch.columns).toBe(9);
    expect(patch.rows).toBe(9);
    expect(patch.indices.length).toBe(8 * 8 * 6);
    expect(patch.positions.length).toBe(9 * 9 * 3);
    expect(patch.colours.length).toBe(9 * 9 * 3);
  });

  it("is fine underfoot and open at the rim", () => {
    // One mesh that is both, rather than rings of different fineness meeting
    // along a seam that would show as a crack.
    const halfSize = 56;
    const across = 151;
    const patch = groundPatch(towards(0, 0), halfSize, across, null);
    const middle = Math.floor(across / 2);
    const row = middle * across;
    const alongEast = (column: number) => {
      const at = (row + column) * 3;
      return Math.hypot(
        patch.positions[at], patch.positions[at + 1], patch.positions[at + 2] - 0,
      );
    };
    const apart = (column: number) => {
      const a = (row + column) * 3;
      const b = (row + column + 1) * 3;
      return Math.hypot(
        patch.positions[b] - patch.positions[a],
        patch.positions[b + 1] - patch.positions[a + 1],
        patch.positions[b + 2] - patch.positions[a + 2],
      );
    };

    expect(alongEast(middle)).toBeGreaterThan(0);
    // As fine as the flat floor where the player stands.
    expect(apart(middle)).toBeCloseTo(patchSpacing(halfSize, across), 2);
    expect(apart(middle)).toBeCloseTo(0.25, 2);
    // And wider out at the rim, but not so wide the horizon goes blocky.
    expect(apart(1)).toBeGreaterThan(apart(middle) * 4);
    expect(apart(1)).toBeLessThan(2);
  });

  it("reaches exactly as far as it was asked to, graded or not", () => {
    const patch = groundPatch(towards(0, 0), 20, 21, null);
    const middle = Math.floor(21 / 2) * 21;
    const corner = (column: number) => {
      const at = (middle + column) * 3;
      return [patch.positions[at], patch.positions[at + 1], patch.positions[at + 2]];
    };
    const centre = corner(10);
    const [x, y, z] = corner(20);
    const chord = Math.hypot(x - centre[0], y - centre[1], z - centre[2]);

    expect(chord).toBeGreaterThan(19.8);
    expect(chord).toBeLessThan(20.02);
  });

  it("spends a third of its reach on the samples near the middle", () => {
    expect(PATCH_NEARNESS).toBeCloseTo(1 / 3, 9);
    expect(patchSpacing(56, 151)).toBeCloseTo(0.249, 3);
  });

  it("faces away from the centre, so the Moon is not lit from inside", () => {
    const patch = groundPatch(towards(-25, 71), 8, 9, EVEN, GRID);

    for (let triangle = 0; triangle < patch.indices.length / 3; triangle++) {
      expect(facesOut(patch, triangle), `triangle ${triangle}`).toBeGreaterThan(0);
    }
  });

  it("shades the ground from what it is made of, not from how high it is drawn", () => {
    // The lift makes the relief three times deeper; the maria are dark because
    // of the basalt, so the brightness is read back at life size.
    const patch = groundPatch(towards(0, 0), 2, 5, EVEN, GRID);

    expect(patch.colours[0]).toBeGreaterThan(0);
    expect(patch.colours[0]).toBeLessThanOrEqual(1);
  });
});

describe("the whole ball, coarsely", () => {
  it("covers pole to pole and right round", () => {
    const shell = globeShell(8, null);
    const corners = cornersOf(shell);

    const highest = Math.max(...corners.map(([, y]) => y));
    const lowest = Math.min(...corners.map(([, y]) => y));

    expect(highest).toBeCloseTo(MOON_SPHERE_RADIUS - SHELL_SINK, 4);
    expect(lowest).toBeCloseTo(-(MOON_SPHERE_RADIUS - SHELL_SINK), 4);
  });

  it("joins up at the antimeridian", () => {
    // The two end columns are the same meridian. On the flat map they were the
    // two opposite edges of the floor with nothing between them.
    const shell = globeShell(12, EVEN, GRID);
    const corners = cornersOf(shell);

    for (let row = 0; row < shell.rows; row++) {
      const west = corners[row * shell.columns];
      const east = corners[row * shell.columns + shell.columns - 1];

      for (let axis = 0; axis < 3; axis++) {
        expect(east[axis], `row ${row} axis ${axis}`).toBeCloseTo(west[axis], 4);
      }
    }
  });

  it("sits just inside the fine ground, so the two do not fight", () => {
    const shell = globeShell(8, EVEN, GRID);

    for (const [x, y, z] of cornersOf(shell)) {
      expect(Math.hypot(x, y, z)).toBeCloseTo(EVEN_RADIUS - SHELL_SINK, 4);
    }
  });

  it("keeps its cells roughly square: twice as many along as down", () => {
    const shell = globeShell(64, null);

    expect(shell.columns).toBe(65);
    expect(shell.rows).toBe(33);
  });

  it("faces away from the centre too", () => {
    const shell = globeShell(16, EVEN, GRID);

    const perRow = (shell.columns - 1) * 2;
    const lastRow = shell.rows - 2;

    for (let triangle = 0; triangle < shell.indices.length / 3; triangle++) {
      const row = Math.floor(triangle / perRow);
      // The cells that end on a pole have corners that coincide there, so
      // some of their triangles are slivers with no direction at all. They
      // must not face inward; they are allowed to face nowhere.
      const atPole = row === 0 || row === lastRow;

      if (atPole) {
        expect(facesOut(shell, triangle), `pole triangle ${triangle}`)
          .toBeGreaterThanOrEqual(0);
        continue;
      }

      expect(facesOut(shell, triangle), `triangle ${triangle}`).toBeGreaterThan(0);
    }
  });
});

describe("a name draped over the round ground", () => {
  /** Ground that climbs eastward, so a name has a hillside to cross. */
  const hillside = (x: number, _y: number, z: number) =>
    MOON_SPHERE_RADIUS + Math.atan2(x, z) * 4;

  it("holds every part of the name the same height over the ground beneath it", () => {
    // What draping is for. Laid on at one height the letters are buried in
    // the high side of a slope and hang over the low side.
    const clearance = 0.125;
    const draped = drapedOnGlobe(towards(0, 20), 12, NAME_SIZE, clearance, hillside);

    for (let at = 0; at < draped.positions.length; at += 3) {
      const x = draped.positions[at];
      const y = draped.positions[at + 1];
      const z = draped.positions[at + 2];
      const length = Math.hypot(x, y, z);
      const ground = hillside(x / length, y / length, z / length);

      expect(length - ground).toBeCloseTo(clearance, 3);
    }
  });

  it("is laid on a smooth ball where the ground is not known yet", () => {
    const draped = drapedOnGlobe(towards(-30, 140), 6, NAME_SIZE, 0.125);

    for (let at = 0; at < draped.positions.length; at += 3) {
      expect(Math.hypot(
        draped.positions[at], draped.positions[at + 1], draped.positions[at + 2],
      )).toBeCloseTo(MOON_SPHERE_RADIUS + 0.125, 3);
    }
  });

  it("reads north up, as the map does", () => {
    const draped = drapedOnGlobe(towards(0, 0), 4, NAME_SIZE, 0.1);

    // The first row of corners is the top of the picture, and it is the
    // northern edge of the name.
    const northOf = (row: number) => {
      const at = row * draped.columns * 3;
      return draped.positions[at + 1];
    };

    expect(northOf(0)).toBeGreaterThan(northOf(draped.rows - 1));
    expect(draped.uvs[1]).toBeCloseTo(1, 9);
    expect(draped.uvs[(draped.rows - 1) * draped.columns * 2 + 1]).toBeCloseTo(0, 9);
  });

  it("runs west to east across the picture", () => {
    const draped = drapedOnGlobe(towards(0, 0), 8, NAME_SIZE, 0.1);
    const middle = Math.floor(draped.rows / 2) * draped.columns;
    const xOf = (column: number) => draped.positions[(middle + column) * 3];

    // East is +x at longitude zero, and u runs 0 to 1 the same way.
    expect(xOf(draped.columns - 1)).toBeGreaterThan(xOf(0));
    expect(draped.uvs[middle * 2]).toBeCloseTo(0, 9);
    expect(draped.uvs[(middle + draped.columns - 1) * 2]).toBeCloseTo(1, 9);
  });

  it("is cut as finely as the ground, so it cannot chord through a crater rim", () => {
    const draped = drapedOnGlobe(towards(0, 0), 5, NAME_SIZE, 0.1);

    expect(draped.columns).toBe(Math.ceil(5 / 0.25) + 1);
    expect(draped.indices.length).toBe((draped.columns - 1) * (draped.rows - 1) * 6);
  });

  it("faces away from the centre, so a name is not printed face down", () => {
    const draped = drapedOnGlobe(towards(42, -117), 6, NAME_SIZE, 0.1, hillside);

    for (let triangle = 0; triangle < draped.indices.length / 3; triangle++) {
      expect(facesOut(draped, triangle), `triangle ${triangle}`).toBeGreaterThan(0);
    }
  });

  it("works at a pole, where there is no east to lay it along", () => {
    const draped = drapedOnGlobe(towards(90, 0), 6, NAME_SIZE, 0.1, hillside);

    for (let at = 0; at < draped.positions.length; at++) {
      expect(Number.isFinite(draped.positions[at])).toBe(true);
    }
  });
});

describe("the coarse shell against the fine ground", () => {
  it("is sunk deeper than the ground can swing across one of its cells", () => {
    // The bug this is here for: at a sink of a hundredth of a unit the shell
    // came up through the fine ground and buried the jelly standing on it.
    // A shell cell is 5.7 units across and it crosses each one in a straight
    // line, so the most it can sit above the true surface is the range the
    // relief is drawn in - about 5.7 units deepest to highest.
    const SEGMENTS = 192;
    const cell = (2 * Math.PI * MOON_SPHERE_RADIUS) / SEGMENTS;
    // The band the Moon's relief is drawn in, lifted: see MOON_HEIGHT_BAND.
    const swing = ((4918 + 4843) / METRES_PER_UNIT) * HEIGHT_LIFT;

    expect(cell).toBeGreaterThan(5);
    expect(SHELL_SINK).toBeGreaterThanOrEqual(swing);
  });

  it("never rises above a fine patch of the same ground", () => {
    // Checked rather than argued. A hill that one shell cell steps straight
    // over is exactly the case that failed.
    const hill = Int16Array.from([4000, -4000, 4000, -4000, -4000, 4000, -4000, 4000]);
    const shell = globeShell(16, hill, GRID);
    const centre = towards(0, 0);
    const patch = groundPatch(centre, 20, 41, hill, GRID);

    const highestShell = Math.max(...cornersOf(shell).map(([x, y, z]) => Math.hypot(x, y, z)));
    const lowestPatch = Math.min(...cornersOf(patch).map(([x, y, z]) => Math.hypot(x, y, z)));

    expect(highestShell).toBeLessThan(lowestPatch);
  });
});
