import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { aimOrbitAxis } from "./orbitAxis";
import { MOON_SPHERE_RADIUS } from "../world/moon";

/** A camera watching a point on the equator, from somewhere above it. */
function standing(): { camera: THREE.PerspectiveCamera; controls: OrbitControls } {
  const camera = new THREE.PerspectiveCamera();
  const controls = new OrbitControls(camera, null);

  controls.target.set(0, 0, MOON_SPHERE_RADIUS);
  camera.position.set(0, 4, MOON_SPHERE_RADIUS + 6);
  camera.up.set(0, 0, 1);
  controls.enableDamping = false;

  return { camera, controls };
}

/** The angle between where the camera is and the ground's own up, in radians. */
function tilt(camera: THREE.PerspectiveCamera, controls: OrbitControls): number {
  const out = camera.position.clone().sub(controls.target).normalize();
  return out.angleTo(controls.target.clone().normalize());
}

describe("which way an orbit control thinks is up", () => {
  it("is still kept where this expects it in this three", () => {
    // The two fields are private. If a later three renames them, the horizon
    // leans over as the player walks and nothing else says why - so the
    // rename is caught here instead.
    const { camera, controls } = standing();

    expect(aimOrbitAxis(controls, camera.up)).toBe(true);
  });

  it("refuses an up that is no direction at all", () => {
    // The middle of the Moon: every direction is up there, so there is
    // nothing to point at.
    const { controls } = standing();

    expect(aimOrbitAxis(controls, new THREE.Vector3(0, 0, 0))).toBe(false);
  });

  it("measures the camera's angle from the ground, not from the world's y", () => {
    const { camera, controls } = standing();
    const wanted = Math.PI / 3;

    // A camera held at one angle: whatever it was doing, one update puts it
    // there. The question is what the angle is measured against.
    controls.minPolarAngle = wanted;
    controls.maxPolarAngle = wanted;

    aimOrbitAxis(controls, camera.up);
    controls.update();

    expect(tilt(camera, controls)).toBeCloseTo(wanted, 5);
  });

  it("goes on meaning that after the player has walked round the ball", () => {
    const { camera, controls } = standing();
    const wanted = Math.PI / 3;
    controls.minPolarAngle = wanted;
    controls.maxPolarAngle = wanted;

    // Over the north pole, where the ground's up and the world's y are the
    // same direction, and on to the far side, where they are opposite.
    for (const at of [
      new THREE.Vector3(0, MOON_SPHERE_RADIUS, 0),
      new THREE.Vector3(0, 0, -MOON_SPHERE_RADIUS),
      new THREE.Vector3(MOON_SPHERE_RADIUS, 0, 0),
    ]) {
      controls.target.copy(at);
      camera.position.copy(at).multiplyScalar(1.05).add(new THREE.Vector3(3, 3, 3));
      camera.up.copy(at).normalize();

      expect(aimOrbitAxis(controls, camera.up)).toBe(true);
      controls.update();

      expect(tilt(camera, controls), `${at.x},${at.y},${at.z}`)
        .toBeCloseTo(wanted, 5);
    }
  });
});
