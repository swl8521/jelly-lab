import { expect, it } from "vitest";
import * as THREE from "three";
import { APOLLO_DIRECTION, APOLLO_PLACE, miningStartPose, regionName } from "./miningPlaces";
import { latLonOf, towards } from "../world/moon";
import { spherePartition } from "./partition";
import { basisAt } from "../objects/MoonGlobe";

it("starts at the supplied coordinates and projects east-west text horizontally on screen", () => {
  const pose = miningStartPose(174, towards(-36, 112));
  const coords = latLonOf(pose.target.x, pose.target.y, pose.target.z);
  expect(coords.lat).toBeCloseTo(-36, 5);
  expect(coords.lon).toBeCloseTo(112, 5);
  const camera = new THREE.PerspectiveCamera(48, 1, .1, 1000);
  camera.up.copy(pose.up); camera.position.copy(pose.camera); camera.lookAt(pose.target);
  camera.updateMatrixWorld();
  const east = basisAt(pose.up.x, pose.up.y, pose.up.z).east;
  const left = pose.target.clone().addScaledVector(new THREE.Vector3(east.x, east.y, east.z), -1).project(camera);
  const right = pose.target.clone().addScaledVector(new THREE.Vector3(east.x, east.y, east.z), 1).project(camera);
  expect(right.x).toBeGreaterThan(left.x);
  expect(Math.abs(right.y - left.y)).toBeLessThan(.00001);
});

it("still knows what each region is called, with nothing left to earn", () => {
  // The names used to be unlocked - fifty rocks, then five seconds of
  // standing. Nothing is unlocked any more (2026-12-15), so every place on
  // the ground says its name as soon as you are near it.
  expect(regionName(spherePartition().keyOf(APOLLO_DIRECTION))).toBe(APOLLO_PLACE.name);
});
