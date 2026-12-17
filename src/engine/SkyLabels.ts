import { Raycaster, Sphere, Vector3, type PerspectiveCamera } from "three";
import { METRES_PER_UNIT, MOON_SPHERE_RADIUS } from "../world/moon";
import { HEIGHT_LIFT } from "../world/moonHeight";
import type { SkyBody, SkyLabelTarget } from "./MoonSky";
import type { RoundGround } from "./RoundGround";

// The signed 16-bit height grid bounds the terrain. Leave room for chords
// between mesh vertices so only rays grazing the Moon need a mesh test.
const reliefBound = 32768 * HEIGHT_LIFT / METRES_PER_UNIT + 0.1;
const insideMoon = new Sphere(new Vector3(), MOON_SPHERE_RADIUS - reliefBound);
const outsideMoon = new Sphere(new Vector3(), MOON_SPHERE_RADIUS + reliefBound);

export class SkyLabels {
  private readonly layer = document.createElement("div");
  private readonly entries: { target: SkyLabelTarget; element: HTMLSpanElement }[];
  private readonly projected = new Vector3();
  private readonly rayDirection = new Vector3();
  private readonly ray = new Raycaster();
  private width = 0;
  private height = 0;

  constructor(host: HTMLElement, targets: readonly SkyLabelTarget[]) {
    this.layer.className = "mining-sky-labels";
    this.layer.setAttribute("aria-hidden", "true");
    this.entries = targets.map(target => {
      const element = document.createElement("span");
      element.hidden = true;
      this.layer.append(element);
      return { target, element };
    });
    host.append(this.layer);
  }

  setNames(names: Readonly<Record<SkyBody, string>>) {
    for (const { target, element } of this.entries) element.textContent = names[target.body];
  }

  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
  }

  draw(camera: PerspectiveCamera, ground: RoundGround) {
    for (const { target, element } of this.entries) {
      const screen = this.projected.copy(target.position).project(camera);
      if (!target.visible || !this.width || !this.height ||
          Math.abs(screen.x) > 1 || Math.abs(screen.y) > 1 || Math.abs(screen.z) > 1 ||
          this.isOccluded(target, camera.position, ground)) {
        element.hidden = true;
        continue;
      }

      const x = (screen.x + 1) * this.width / 2;
      const y = (1 - screen.y) * this.height / 2;
      const depth = -this.projected.copy(target.position).applyMatrix4(camera.matrixWorldInverse).z;
      const bodyRadius = target.radius * camera.projectionMatrix.elements[5] * this.height / (2 * depth);
      const toLeft = x > this.width * 0.75;
      const offset = Math.max(2, bodyRadius) + 6;
      const labelX = Math.round(x + (toLeft ? -offset : offset));
      element.style.transform = `translate(${labelX}px, ${Math.round(y)}px) translate(${toLeft ? "-100%" : "0"}, -50%)`;
      element.hidden = false;
    }
  }

  private isOccluded(target: SkyLabelTarget, cameraPosition: Vector3, ground: RoundGround) {
    const direction = this.rayDirection.copy(target.position).sub(cameraPosition);
    const distance = direction.length();
    this.ray.set(cameraPosition, direction.normalize());
    const { ray } = this.ray;
    if (ray.intersectsSphere(insideMoon)) return true;
    return ray.intersectsSphere(outsideMoon) && ground.hitDistance(this.ray) < distance - target.radius;
  }

  dispose() {
    this.layer.remove();
  }
}
