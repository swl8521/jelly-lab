import { expect, it } from "vitest";
import * as THREE from "three";
import { APOLLO_11, APOLLO_DIRECTION, APOLLO_PLACE, REGION_NAME_COST, REGION_NAME_MS, miningStartPose, regionName } from "./miningPlaces";
import { latLonOf } from "../world/moon";
import { spherePartition } from "./partition";
import { applyRecord, harvest, nameRegion, readMiningSave, regionNamed } from "./mining";
import { NO_RECORD } from "./labRoom";
import { basisAt } from "../objects/MoonGlobe";

it("starts at Apollo 11 and projects east-west text horizontally on screen", () => {
  const pose = miningStartPose(174);
  const coords = latLonOf(pose.target.x, pose.target.y, pose.target.z);
  expect(coords.lat).toBeCloseTo(APOLLO_11.lat, 5);
  expect(coords.lon).toBeCloseTo(APOLLO_11.lon, 5);
  const camera = new THREE.PerspectiveCamera(48, 1, .1, 1000);
  camera.up.copy(pose.up); camera.position.copy(pose.camera); camera.lookAt(pose.target);
  camera.updateMatrixWorld();
  const east = basisAt(pose.up.x, pose.up.y, pose.up.z).east;
  const left = pose.target.clone().addScaledVector(new THREE.Vector3(east.x, east.y, east.z), -1).project(camera);
  const right = pose.target.clone().addScaledVector(new THREE.Vector3(east.x, east.y, east.z), 1).project(camera);
  expect(right.x).toBeGreaterThan(left.x);
  expect(Math.abs(right.y - left.y)).toBeLessThan(.00001);
});

it("keeps a region's tally whatever the ground gives back", () => {
  const key = spherePartition().keyOf(APOLLO_DIRECTION);
  expect(regionName(key)).toBe(APOLLO_PLACE.name);
  // The tally itself is the lab's: it counts a sample as it takes it, and
  // `server/lab.test.mjs` tests the counting. What a page keeps is the copy
  // the lab last sent it, and growing back never takes from it.
  const save = applyRecord(readMiningSave(null), {
    ...NO_RECORD, regions: { [key]: REGION_NAME_COST - 1 },
  });
  expect(save.regions[key]).toBe(REGION_NAME_COST - 1);
  expect(harvest(save, `${key}/0`).regions[key]).toBe(REGION_NAME_COST - 1);
  expect(applyRecord(save, { ...NO_RECORD, regions: { [key]: REGION_NAME_COST } }).regions[key])
    .toBe(REGION_NAME_COST);
});

it("opens a region's name by standing in it, and keeps the names a save had dug for", () => {
  const key = spherePartition().keyOf(APOLLO_DIRECTION);
  // Five seconds, not fifty rocks (2026-12-15 사용자 지시).
  expect(REGION_NAME_MS).toBe(5_000);
  const fresh = readMiningSave(null);
  expect(regionNamed(fresh, key)).toBe(false);
  const opened = nameRegion(fresh, key);
  expect(regionNamed(opened, key)).toBe(true);
  expect(regionName(key)).toBe(APOLLO_PLACE.name);
  // Standing again changes nothing, and neither does an empty key.
  expect(nameRegion(opened, key)).toBe(opened);
  expect(nameRegion(opened, "")).toBe(opened);
  // A name the server's tally never knew about is this browser's to keep.
  expect(regionNamed(applyRecord(opened, { ...NO_RECORD, regions: {} }), key)).toBe(true);
  // An older save earned its names by digging; those names stay open.
  const dug = readMiningSave(JSON.stringify({ rocks: 0, lifetime: 0, harvested: [],
    regions: { [key]: REGION_NAME_COST, "1:1": REGION_NAME_COST - 1 } }));
  expect(dug.named).toEqual([key]);
});
