import { Raycaster, Sphere, Vector3, type PerspectiveCamera } from "three";
import { METRES_PER_UNIT, MOON_SPHERE_RADIUS } from "../world/moon";
import { HEIGHT_LIFT } from "../world/moonHeight";
import type { SkyBody, SkyLabelTarget } from "./MoonSky";
import type { RoundGround } from "./RoundGround";

// The signed 16-bit height grid bounds the terrain. Leave room for chords
// between mesh vertices so only rays grazing the Moon need a mesh test.
const reliefBound = 32768 * HEIGHT_LIFT / METRES_PER_UNIT + 0.1;

export class SkyLabels {
  private readonly layer = document.createElement("div");
  private readonly entries: { target: SkyLabelTarget; element: HTMLElement; interactive: boolean }[];
  private readonly projected = new Vector3();
  private readonly rayDirection = new Vector3();
  private readonly ray = new Raycaster();
  private readonly innerGlobe: Sphere;
  private readonly outerGlobe: Sphere;
  private readonly worldScale: number;
  private readonly worldPosition = new Vector3();
  private width = 0;
  private height = 0;

  constructor(host: HTMLElement, targets: readonly SkyLabelTarget[], openMars?: () => void,
    radius = MOON_SPHERE_RADIUS, worldScale = 1) {
    this.layer.className = "mining-sky-labels";
    if (radius !== MOON_SPHERE_RADIUS) this.layer.classList.add("is-mars-sky");
    this.worldScale = worldScale;
    this.innerGlobe = new Sphere(new Vector3(), radius - reliefBound * worldScale);
    this.outerGlobe = new Sphere(new Vector3(), radius + reliefBound * worldScale);
    this.entries = targets.map(target => {
      const interactive = target.body === "Mars" && !!openMars;
      const element = interactive ? document.createElement("button") : document.createElement("span");
      if (interactive) {
        element.setAttribute("type", "button");
        element.addEventListener("click", openMars);
      } else {
        element.setAttribute("aria-hidden", "true");
      }
      element.hidden = true;
      this.layer.append(element);
      return { target, element, interactive };
    });
    host.append(this.layer);
  }

  setNames(names: Readonly<Record<SkyBody, string>>, marsAction?: string) {
    for (const { target, element, interactive } of this.entries) {
      element.textContent = names[target.body];
      if (interactive && marsAction) {
        element.setAttribute("aria-label", marsAction);
        element.title = marsAction;
      }
    }
  }

  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
  }

  setVisible(visible: boolean) {
    this.layer.hidden = !visible;
  }

  draw(camera: PerspectiveCamera, ground: Pick<RoundGround, "hitDistance">) {
    for (const { target, element, interactive } of this.entries) {
      const position = this.worldPosition.copy(target.position).multiplyScalar(this.worldScale);
      const radius = target.radius * this.worldScale;
      const screen = this.projected.copy(position).project(camera);
      if (!target.visible || !this.width || !this.height ||
          Math.abs(screen.x) > 1 || Math.abs(screen.y) > 1 || Math.abs(screen.z) > 1 ||
          this.isOccluded(position, radius, camera.position, ground)) {
        element.hidden = true;
        continue;
      }

      const x = (screen.x + 1) * this.width / 2;
      const y = (1 - screen.y) * this.height / 2;
      const depth = -this.projected.copy(position).applyMatrix4(camera.matrixWorldInverse).z;
      const bodyRadius = radius * camera.projectionMatrix.elements[5] * this.height / (2 * depth);
      const toLeft = x > this.width * 0.75;
      const offset = Math.max(2, bodyRadius) + 6;
      const labelX = Math.round(x + (toLeft ? -offset : offset));
      if (interactive) element.classList.toggle("is-left", toLeft);
      element.style.transform = `translate(${labelX}px, ${Math.round(y)}px) translate(${toLeft ? "-100%" : "0"}, -50%)`;
      element.hidden = false;
    }
  }

  private isOccluded(position: Vector3, radius: number, cameraPosition: Vector3, ground: Pick<RoundGround, "hitDistance">) {
    const direction = this.rayDirection.copy(position).sub(cameraPosition);
    const distance = direction.length();
    this.ray.set(cameraPosition, direction.normalize());
    const { ray } = this.ray;
    if (ray.intersectsSphere(this.innerGlobe)) return true;
    return ray.intersectsSphere(this.outerGlobe) && ground.hitDistance(this.ray) < distance - radius;
  }

  dispose() {
    this.layer.remove();
  }
}
