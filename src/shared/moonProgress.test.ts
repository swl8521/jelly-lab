import { expect, it } from "vitest";
import { earnedRegions, paintProgress, regionProgress } from "./moonProgress";
import { REGION_NAME_COST } from "./miningPlaces";
import { spherePartition } from "./partition";
import { towards } from "../world/moon";

it("reads a region's progress as a part of the name it is working towards", () => {
  expect(regionProgress(undefined)).toBe(0);
  expect(regionProgress(0)).toBe(0);
  expect(regionProgress(REGION_NAME_COST / 2)).toBe(0.5);
  expect(regionProgress(REGION_NAME_COST)).toBe(1);
  // A region cannot be more than finished.
  expect(regionProgress(REGION_NAME_COST * 3)).toBe(1);
});

it("warms worked ground and leaves the rest the grey of the relief", () => {
  const here = towards(0, 0), away = towards(0, 120);
  const positions = new Float32Array([here.x, here.y, here.z, away.x, away.y, away.z]);
  const colours = new Float32Array([0.4, 0.4, 0.4, 0.4, 0.4, 0.4]);
  const key = spherePartition().keyOf(here);
  const painted = paintProgress({ positions, colours }, { [key]: REGION_NAME_COST });
  // Worked: warmer, and still lit by the grey under it.
  expect(painted[0]).toBeGreaterThan(painted[1]);
  expect(painted[1]).toBeGreaterThan(painted[2]);
  expect(painted[0]).toBeCloseTo(0.4 * 2.1);
  // Untouched: the relief itself, to what a float can hold.
  for (const channel of painted.slice(3)) expect(channel).toBeCloseTo(0.4, 6);
  // Half way there is half the warmth.
  const half = paintProgress({ positions, colours }, { [key]: REGION_NAME_COST / 2 });
  expect(half[0]).toBeCloseTo(0.4 * 1.55);
});

it("lists the regions whose names are open, most worked first", () => {
  const regions = { "1:1": REGION_NAME_COST, "2:2": 3, "3:3": REGION_NAME_COST * 2 };
  expect(earnedRegions(["1:1", "3:3"], regions)).toEqual([["3:3", REGION_NAME_COST * 2], ["1:1", REGION_NAME_COST]]);
});
