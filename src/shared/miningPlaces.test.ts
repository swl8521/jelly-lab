import { expect, it } from "vitest";
import * as THREE from "three";
import { APOLLO_11, APOLLO_DIRECTION, APOLLO_PLACE, REGION_NAME_COST, miningStartPose, regionName } from "./miningPlaces";
import { latLonOf } from "../world/moon";
import { spherePartition } from "./partition";
import { harvest, readMiningSave } from "./mining";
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

it("unlocks the named location only once a region has given fifty rocks", () => {
  const key = spherePartition().keyOf(APOLLO_DIRECTION);
  expect(regionName(key)).toBe(APOLLO_PLACE.name);
  // The tally a save keeps: what a region has ever given, which rocks growing
  // back does not take away. See mining.test.ts for how it is counted.
  let save = readMiningSave(null);
  for (let rock = 0; rock < REGION_NAME_COST - 1; rock++) save = harvest(save, `${key}/${rock}`);
  expect(save.regions[key]).toBe(REGION_NAME_COST - 1);
  save = harvest(save, `${key}/${REGION_NAME_COST - 1}`);
  expect(save.regions[key]).toBe(REGION_NAME_COST);
  // An event pile earns no region its name.
  expect(harvest(save, "e:7/0").regions[key]).toBe(REGION_NAME_COST);
});
