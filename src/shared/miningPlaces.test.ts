import { expect, it } from "vitest";
import * as THREE from "three";
import { APOLLO_11, APOLLO_DIRECTION, APOLLO_PLACE, REGION_NAME_COST, miningStartPose, regionCounts, regionName } from "./miningPlaces";
import { latLonOf } from "../world/moon";
import { spherePartition } from "./partition";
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

it("unlocks the named location only at fifty distinct local collections", () => {
  const key = spherePartition().keyOf(APOLLO_DIRECTION);
  expect(regionName(key)).toBe(APOLLO_PLACE.name);
  const ids = Array.from({ length: 49 }, (_, i) => `${key}/${i}`);
  expect(regionCounts([...ids, ids[0], "other/1"]).get(key)).toBe(REGION_NAME_COST - 1);
  expect(regionCounts([...ids, `${key}/49`, "0:0/1"]).get(key)).toBe(REGION_NAME_COST);
});
