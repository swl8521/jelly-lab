import { describe, expect, it,vi } from "vitest";
import * as THREE from "three";
import {
  COAST_ON_SCREEN, FLOOR_LIGHT, KoreaMap, LAND_COLOUR, ROAD_ON_SCREEN,
  coastLines, landTriangles, roadLines,
} from "./KoreaMap";
import { boxAround, landIn } from "../world/koreaClip";
import { litPreview } from "./colorPreview";
import { placeOf } from "../world/korea";

/** A square of land, closed, to check the shape of what comes out. */
const SQUARE = [[-1, -1, 1, -1, 1, 1, -1, 1, -1, -1]];

function points(drawn: THREE.Object3D): number {
  const geometry = (drawn as THREE.Mesh).geometry;

  return geometry.getAttribute("position")?.count ?? 0;
}

describe("the land", () => {
  it("covers a square with two triangles", () => {
    expect(landTriangles(SQUARE).length).toBe(2 * 3 * 3);
  });

  it("counts a closed ring's repeated point once", () => {
    const open = landTriangles([SQUARE[0].slice(0, -2)]);

    expect(open.length).toBe(landTriangles(SQUARE).length);
  });

  it("lies flat, just above the floor", () => {
    for (const height of landTriangles(SQUARE).filter((_, i) => i % 3 === 1)) {
      expect(height).toBeGreaterThan(0);
      expect(height).toBeLessThan(0.05);
    }
  });

  it("stays inside the rooms it was asked for", () => {
    const box = boxAround(placeOf(34.807, 126.392));
    const triangles = landTriangles(landIn(box));

    expect(triangles.length).toBeGreaterThan(0);
    for (let i = 0; i < triangles.length; i += 3) {
      expect(triangles[i]).toBeGreaterThanOrEqual(box.minX - 1e-6);
      expect(triangles[i]).toBeLessThanOrEqual(box.maxX + 1e-6);
      expect(triangles[i + 2]).toBeGreaterThanOrEqual(box.minZ - 1e-6);
      expect(triangles[i + 2]).toBeLessThanOrEqual(box.maxZ + 1e-6);
    }
  });
});

describe("the coast", () => {
  it("lifts pairs of points onto the floor", () => {
    const lines = coastLines([0, 0, 1, 1]);

    expect(lines.length).toBe(6);
    expect([...lines].map((n) => Math.round(n * 1000) / 1000))
      .toEqual([0, 0.02, 0, 1, 0.02, 1]);
  });
});

describe("the roads", () => {
  it("are drawn above the coast they cross", () => {
    const road = roadLines([0, 0, 1, 1]);
    const coast = coastLines([0, 0, 1, 1]);

    expect(road[1]).toBeGreaterThan(coast[1]);
  });
});

describe("the map", () => {
  it("draws land where there is a country", () => {
    const map = new KoreaMap();

    map.draw({ x: 0, z: 0 });

    const [land, coast, roads] = map.group.children;
    expect(points(land)).toBeGreaterThan(0);
    expect(points(coast)).toBeGreaterThan(0);
    expect(points(roads)).toBeGreaterThan(0);

    map.dispose();
  });

  it("still draws the floor where there is nothing to write names on", () => {
    // No canvas here, which is what a test runner and an unlucky browser
    // have in common. The names go; the country stays.
    const map = new KoreaMap();

    map.draw({ x: 0, z: 0 });

    expect(points(map.group.children[0])).toBeGreaterThan(0);
    expect(map.group.children[3].children.length).toBe(0);

    map.dispose();
  });

  it("draws nothing out at sea", () => {
    const map = new KoreaMap();

    map.draw(placeOf(36.5, 124.5));

    const [land, coast, roads, names] = map.group.children;
    expect(points(land)).toBe(0);
    expect(points(coast)).toBe(0);
    expect(points(roads)).toBe(0);
    expect(names.children.length).toBe(0);

    map.dispose();
  });

  it("does not rebuild while the viewer stays in one room", () => {
    const map = new KoreaMap();

    map.draw({ x: 0, z: 0 });
    const was = (map.group.children[0] as THREE.Mesh).geometry.getAttribute("position");
    map.draw({ x: 1, z: 1 });

    expect((map.group.children[0] as THREE.Mesh).geometry.getAttribute("position")).toBe(was);

    map.dispose();
  });

  it("takes itself out of the scene when it goes", () => {
    const scene = new THREE.Scene();
    const map = new KoreaMap();

    scene.add(map.group);
    map.draw({ x: 0, z: 0 });
    map.dispose();

    expect(scene.children).not.toContain(map.group);
    expect(map.group.children[3].children.length).toBe(0);
  });
});

describe("the colour of the land", () => {
  const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

  /** Relative luminance, for the contrast of one colour against another. */
  function brightness(colour: string): number {
    const [r, g, b] = [1, 3, 5]
      .map((at) => parseInt(colour.slice(at, at + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));

    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  const contrast = (a: string, b: string) => {
    const [lighter, darker] = [brightness(a), brightness(b)].sort((x, y) => y - x);

    return (lighter + 0.05) / (darker + 0.05);
  };

  /** What the floor actually looks like, which is not what is written down. */
  const land = hex(litPreview(LAND_COLOUR, 0x000000, FLOOR_LIGHT));

  it("still turns the colour that was measured into the pixel that was seen", () => {
    // A screenshot of the floor painted 0xd7ecc4 came out at #c9cdbd. If
    // this stops holding, the lighting has changed and FLOOR_LIGHT has to
    // be measured again.
    expect(litPreview(0xd7ecc4, 0x000000, FLOOR_LIGHT)).toBe(0xc9cdbd);
  });

  it("is written further over than it looks, because the light eats green", () => {
    expect(hex(LAND_COLOUR)).not.toBe(land);
    const seen = litPreview(LAND_COLOUR, 0x000000, FLOOR_LIGHT);
    expect(((seen >> 8) & 255) - ((seen >> 16) & 255)).toBeGreaterThan(20);
  });

  it("is as green as reflecting alone can make this floor", () => {
    // Painted fully white the floor comes out grey: the green channel runs
    // out first. A brighter pastel green than this is not reachable without
    // the land emitting some of its own, which it no longer does.
    const brightest = litPreview(0xffffff, 0x000000, FLOOR_LIGHT);

    expect((brightest >> 8) & 255).toBeLessThan(220);
    expect(((brightest >> 8) & 255) - ((brightest >> 16) & 255)).toBeLessThan(0);
  });

  it("shows the coast and the roads against it", () => {
    // The cream roads and soft green coast that suited a grey-green floor
    // came out at 1.06 and 1.27 against a paler one - the roads had not
    // gone anywhere, they were as bright as the field they lay in. A line
    // one pixel wide needs more contrast than a block of colour, not less.
    for (const on of [ROAD_ON_SCREEN, COAST_ON_SCREEN]) {
      expect(contrast(hex(on), land)).toBeGreaterThan(2.8);
    }
  });

  it("keeps the names readable on it", () => {
    expect(contrast("#1e2a22", land)).toBeGreaterThan(6);
  });
});

describe("rivers and relief integration",()=>{
  it("draws rivers while keeping land flat, reflective and the same base colour",()=>{
    const map=new KoreaMap();map.draw({x:0,z:0});
    const land=map.group.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
    expect(points(map.group.children[4])).toBeGreaterThan(0);
    expect(land.material.color.getHex()).toBe(LAND_COLOUR);
    expect(land.material.emissive.getHex()).toBe(0);
    expect(land.receiveShadow).toBe(true);
    const position=land.geometry.getAttribute("position"),uv=land.geometry.getAttribute("uv");
    expect(uv.count).toBe(position.count);
    for(let i=0;i<position.count;i++) expect(position.getY(i)).toBeCloseTo(.01);
    map.dispose();
  });
  it("disposes the land texture and the river geometry",()=>{
    const map=new KoreaMap();
    const land=map.group.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>;
    land.material.map=new THREE.DataTexture(new Uint8Array([255,255,255,255]),1,1);
    const disposeTexture=vi.spyOn(land.material.map,"dispose");
    const disposeRiver=vi.spyOn((map.group.children[4] as THREE.LineSegments).geometry,"dispose");
    map.dispose();
    expect(disposeTexture).toHaveBeenCalledOnce();expect(disposeRiver).toHaveBeenCalledOnce();
  });
});
