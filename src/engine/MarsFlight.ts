import * as THREE from "three";
import type { MarsOrbit } from "./MarsOrbit";
import type { MoonSky } from "./MoonSky";

const FLIGHT_MS = 1_850;
const BLEND_START = 0.42;

export class MarsFlight {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly origin: THREE.Vector3;
  private readonly departure: THREE.Quaternion;
  private readonly forward: THREE.Vector3;
  private readonly up: THREE.Vector3;
  private readonly target: THREE.Vector3;
  private readonly aim = new THREE.Quaternion();
  private readonly view = new THREE.Matrix4();
  private readonly fadeScene = new THREE.Scene();
  private readonly fadeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2);
  private readonly fade = new THREE.Mesh(new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({ color: 0x080a10, transparent: true, depthTest: false, depthWrite: false }));
  private startedAt: number | null = null;

  constructor(departure: THREE.PerspectiveCamera, target: THREE.Vector3) {
    this.camera = departure.clone();
    this.origin = departure.position.clone();
    this.departure = departure.quaternion.clone();
    this.target = target.clone();
    this.forward = target.clone().sub(this.origin).normalize();
    this.up = this.origin.clone().normalize();
    this.fade.position.z = -1;
    this.fadeScene.add(this.fade);
  }

  draw(renderer: THREE.WebGLRenderer, moon: THREE.Scene, sky: MoonSky, orbit: MarsOrbit, aspect: number, time: number): boolean {
    if (this.camera.aspect !== aspect) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    if (!orbit.flightReady) {
      renderer.render(moon, this.camera);
      return false;
    }
    if (orbit.skipFlight) {
      orbit.drawApproach(renderer, aspect, 1, false, time);
      return true;
    }
    const now = performance.now();
    this.startedAt ??= now;
    const progress = Math.min(1, (now - this.startedAt) / FLIGHT_MS);
    this.camera.position.copy(this.origin)
      .addScaledVector(this.forward, 650 * progress ** 2)
      .addScaledVector(this.up, 150 * Math.sin(Math.PI * progress));
    const cameraUp = Math.abs(this.forward.dot(this.camera.up)) > 0.98
      ? new THREE.Vector3(0, 1, 0) : this.camera.up;
    if (Math.abs(this.forward.dot(cameraUp)) > 0.98) cameraUp.set(1, 0, 0);
    this.aim.setFromRotationMatrix(this.view.lookAt(this.camera.position, this.target, cameraUp));
    const turn = THREE.MathUtils.smoothstep(progress, 0, BLEND_START);
    this.camera.quaternion.copy(this.departure).slerp(this.aim, turn);
    sky.update(this.camera.position, time);
    renderer.render(moon, this.camera);

    if (progress >= BLEND_START) {
      const approach = (progress - BLEND_START) / (1 - BLEND_START);
      this.fade.material.opacity = THREE.MathUtils.smoothstep(approach, 0.05, 1);
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      try {
        renderer.render(this.fadeScene, this.fadeCamera);
        renderer.clearDepth();
        orbit.drawApproach(renderer, aspect, approach, true, time);
      } finally {
        renderer.autoClear = autoClear;
      }
    }
    return progress === 1;
  }

  dispose() {
    this.fade.geometry.dispose();
    this.fade.material.dispose();
  }
}
