import * as THREE from "three";
import { expect, it, vi } from "vitest";
import { MarsFlight } from "./MarsFlight";
import { MarsOrbit } from "./MarsOrbit";
import type { MoonSky } from "./MoonSky";

it("flies a copy of the Moon camera and matches the final approach frame to orbit", () => {
  const moon = new THREE.Scene();
  const departure = new THREE.PerspectiveCamera(48, 1.5, 0.3, 3_600);
  departure.position.set(0, 0, 200);
  departure.lookAt(0, 0, 0);
  const parkedAt = departure.position.clone();
  const centre = new THREE.Vector3(30_000, 2_000, 40_000);
  const flight = new MarsFlight(departure, centre);
  const latestPosition = new THREE.Vector3();
  const latestDirection = new THREE.Vector3();
  const renderer = {
    autoClear: true,
    render: (scene: THREE.Scene, camera: THREE.Camera) => {
      if (scene !== moon) return;
      latestPosition.copy(camera.position);
      camera.getWorldDirection(latestDirection);
    },
    clearDepth: vi.fn(),
  } as unknown as THREE.WebGLRenderer;
  const sky = { update: vi.fn() } as unknown as MoonSky;
  const approach = vi.fn();
  const orbit = { flightReady: true, skipFlight: false, drawApproach: approach } as unknown as MarsOrbit;
  const time = vi.spyOn(performance, "now").mockReturnValue(0);
  try {
    expect(flight.draw(renderer, moon, sky, orbit, 1.5, 0)).toBe(false);
    time.mockReturnValue(1_000);
    expect(flight.draw(renderer, moon, sky, orbit, 1.5, 0)).toBe(false);
    expect(latestPosition.distanceTo(centre)).toBeLessThan(parkedAt.distanceTo(centre));
    expect(latestDirection.angleTo(centre.clone().sub(latestPosition))).toBeLessThan(1e-6);
    time.mockReturnValue(2_000);
    expect(flight.draw(renderer, moon, sky, orbit, 1.5, 0)).toBe(true);
    expect(approach).toHaveBeenLastCalledWith(renderer, 1.5, 1, true, 0);
    expect(departure.position.equals(parkedAt)).toBe(true);
    expect(renderer.autoClear).toBe(true);
  } finally {
    time.mockRestore();
    flight.dispose();
  }
});

it("starts landing only once orbit zoom reaches the surface threshold", () => {
  const camera = new THREE.PerspectiveCamera();
  const land = vi.fn();
  const orbit: MarsOrbit = Object.assign(Object.create(MarsOrbit.prototype), {
    camera, land, status: "ready", controls: { update: vi.fn() }, resize: vi.fn(), drawSky: vi.fn(),
  });
  const renderer = { render: vi.fn() } as unknown as THREE.WebGLRenderer;
  camera.position.set(0, 0, 1.25);
  orbit.draw(renderer, 1);
  expect(land).not.toHaveBeenCalled();
  camera.position.setLength(1.16);
  orbit.draw(renderer, 1);
  expect(land).toHaveBeenCalledOnce();
});
