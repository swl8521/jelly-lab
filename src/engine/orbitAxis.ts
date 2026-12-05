import * as THREE from "three";
import type { OrbitControls } from "three/addons/controls/OrbitControls.js";

/**
 * Turns an orbit control's axis to where up is now.
 *
 * `OrbitControls` orbits about `camera.up`, and works in a frame it builds
 * from it - but it builds that frame **once, in its constructor**. On a plane
 * up never changes, so nothing ever noticed. On a ball it changes with every
 * step: a camera whose own up points out from the middle of the Moon, orbited
 * about the world's y axis, has a horizon that tilts as the player walks and
 * limits that stop meaning "above the floor".
 *
 * So the frame is rebuilt here, from the two fields the control keeps it in.
 * They are private, which is why this is one small function with a test
 * behind it rather than a line in the middle of the render loop: if a later
 * `three` renames them the test says so, instead of the horizon quietly
 * leaning over.
 */

const UP = new THREE.Vector3(0, 1, 0);

interface OrbitAxis {
  _quat?: THREE.Quaternion;
  _quatInverse?: THREE.Quaternion;
}

/**
 * Points this control's orbit axis along `up`.
 *
 * Returns whether it could: false means `three` no longer keeps its frame
 * where this expects, and the view is orbiting about the world's y axis.
 */
export function aimOrbitAxis(controls: OrbitControls, up: THREE.Vector3): boolean {
  const axis = controls as unknown as OrbitAxis;
  const { _quat: quat, _quatInverse: inverse } = axis;

  if (!(quat instanceof THREE.Quaternion) || !(inverse instanceof THREE.Quaternion)) {
    return false;
  }
  if (up.lengthSq() === 0) return false;

  quat.setFromUnitVectors(up.clone().normalize(), UP);
  inverse.copy(quat).invert();
  return true;
}
