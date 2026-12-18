import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { describe, expect, it, vi } from "vitest";
import { MiningScene } from "./MiningScene";
import { marsGlobeDistance } from "./MarsSurface";

vi.mock("./MarsOrbit", () => ({
  MarsOrbit: class {
    dispose() {}
  },
}));

describe("returning to the Moon", () => {
  it("restores the departure orbit and drops pending drag inertia", () => {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(5, 17, 180);
    const controls = new OrbitControls(camera);
    controls.target.set(0, 0, 170);
    controls.enableDamping = true;
    vi.spyOn(controls, "disconnect").mockImplementation(() => {});
    vi.spyOn(controls, "connect").mockImplementation(() => {});
    controls.rotateLeft(0.35);
    const departure = {
      position: camera.position.clone(),
      orientation: camera.quaternion.clone(),
      target: controls.target.clone(),
    };
    const scene: MiningScene = Object.assign(Object.create(MiningScene.prototype), {
      camera, controls, renderer: { domElement: {} }, following: null, blocked: false, cancel: vi.fn(),
      sky: { marsCenter: () => new THREE.Vector3(0, 0, 1_000_000) },
    });

    scene.enterMarsOrbit(vi.fn());
    scene.standAt({ lat: -12, lon: 70 });
    scene.leaveMarsOrbit();
    controls.update();

    expect(camera.position.distanceTo(departure.position)).toBeLessThan(1e-9);
    expect(camera.quaternion.angleTo(departure.orientation)).toBeLessThan(1e-7);
    expect(controls.target.equals(departure.target)).toBe(true);
    expect(controls.connect).toHaveBeenCalledOnce();
    expect(controls.enabled).toBe(true);
  });
});

it("fits all of Mars in landscape and portrait at the steepest orbit angle", () => {
  const radius = 338.95;
  const fov = 48;
  for (const aspect of [16 / 9, 9 / 19]) {
    const distance = marsGlobeDistance(radius, fov, aspect);
    const reach = Math.sqrt(radius ** 2 + distance ** 2 + 2 * radius * distance * Math.cos(Math.PI * 0.44));
    const apparentRadius = Math.asin((radius + 7) / reach);
    const halfFrame = Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * Math.min(1, aspect));
    expect(apparentRadius).toBeLessThan(halfFrame);
  }
});
