import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { basisAt, type GlobeTerrain } from "../objects/MoonGlobe";
import { aimOrbitAxis } from "./orbitAxis";
import { RoundGround } from "./RoundGround";
import { MoonSky, type SkyBody } from "./MoonSky";
import { MarsAtmosphere } from "./MarsAtmosphere";
import { SkyLabels } from "./SkyLabels";

const MAX_LEAN = Math.PI * 0.44;
const DETAIL_DISTANCE = 90;
const SPACE_SKY = new THREE.Color(0x080a10);
const DESCENT_MS = 1_050;

export function marsGlobeDistance(radius: number, fov: number, aspect: number): number {
  const halfFrame = Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * Math.min(1, aspect));
  const reach = radius * 1.08 / Math.sin(halfFrame);
  const lean = radius * Math.cos(MAX_LEAN);
  return -lean + Math.sqrt(reach ** 2 - radius ** 2 + lean ** 2);
}

export class MarsSurface {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(48, 1, 0.15, 1_500);
  private readonly sun = new THREE.DirectionalLight(0xffe0bd, 2.4);
  private readonly fill = new THREE.AmbientLight(0xffeee4, 0.75);
  private readonly sky = new MoonSky(true);
  private readonly atmosphere = new MarsAtmosphere();
  private readonly skyLabels: SkyLabels;
  private readonly viewport = new THREE.Vector2();
  private readonly ground: RoundGround;
  private readonly controls: OrbitControls;
  private readonly canvas: HTMLCanvasElement;
  private readonly radius: number;
  private readonly fog = new THREE.FogExp2(SPACE_SKY, 0.012);
  private readonly aim = new THREE.Vector3();
  private descent: { startedAt: number; altitude: number; north: THREE.Vector3 } | null = null;
  private drag: { id: number; x: number; y: number } | null = null;

  constructor(
    canvas: HTMLCanvasElement, terrain: GlobeTerrain, texture: THREE.Texture, landingSite: THREE.Vector3,
    arrivalAltitude: number, reducedMotion: boolean,
  ) {
    this.canvas = canvas;
    this.radius = terrain.baseRadius;
    this.scene.background = SPACE_SKY;
    this.scene.fog = this.fog;
    this.ground = new RoundGround([], { terrain, texture, start: landingSite });
    this.skyLabels = new SkyLabels(canvas.parentElement!, this.sky.labelTargets, undefined, this.radius);
    this.scene.add(this.ground.group, this.sun, this.fill, this.sky, this.atmosphere);

    const { north } = basisAt(landingSite.x, landingSite.y, landingSite.z);
    const northDirection = new THREE.Vector3(north.x, north.y, north.z);
    this.camera.up.copy(landingSite);
    const radius = this.ground.radiusAt(landingSite.x, landingSite.y, landingSite.z);
    const target = landingSite.clone().multiplyScalar(radius);
    this.camera.position.copy(target).addScaledVector(landingSite, 5).addScaledVector(northDirection, -6);
    if (!reducedMotion) {
      this.descent = { startedAt: performance.now(), altitude: arrivalAltitude, north: northDirection };
      this.camera.position.copy(target).addScaledVector(landingSite, arrivalAltitude).addScaledVector(northDirection, -0.02);
      this.camera.fov = 42;
    }
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.copy(target);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 1.5;
    this.controls.maxPolarAngle = MAX_LEAN;
    this.controls.zoomSpeed = 1.8;
    this.resize(1);
    this.controls.mouseButtons = { LEFT: undefined, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.touches = { ONE: undefined, TWO: THREE.TOUCH.DOLLY_ROTATE };
    this.controls.addEventListener("start", this.stopDescent);
    this.controls.update();
    canvas.addEventListener("pointerdown", this.down);
    canvas.addEventListener("pointermove", this.move);
    canvas.addEventListener("pointerup", this.endDrag);
    canvas.addEventListener("pointercancel", this.endDrag);
    canvas.addEventListener("lostpointercapture", this.endDrag);
  }

  facing() {
    return this.controls.target.clone().normalize();
  }

  setSkyNames(names: Readonly<Record<SkyBody, string>>) {
    this.skyLabels.setNames(names);
  }

  draw(renderer: THREE.WebGLRenderer, aspect: number, now: number) {
    let progress = 1;
    const wasDescending = this.descent !== null;
    if (this.descent) {
      const { startedAt, altitude, north } = this.descent;
      progress = THREE.MathUtils.smoothstep(performance.now() - startedAt, 0, DESCENT_MS);
      this.camera.position.copy(this.controls.target)
        .addScaledVector(this.camera.up, THREE.MathUtils.lerp(altitude, 5, progress))
        .addScaledVector(north, THREE.MathUtils.lerp(-0.02, -6, progress));
      this.camera.fov = THREE.MathUtils.lerp(42, 48, progress);
      if (progress === 1) this.descent = null;
    }
    if (aspect > 0 && (this.camera.aspect !== aspect || wasDescending)) {
      this.resize(aspect);
    }
    this.controls.update();
    const position = this.camera.position;
    const minimumRadius = this.ground.radiusAt(position.x, position.y, position.z) + 0.45;
    if (position.length() < minimumRadius) position.setLength(minimumRadius);
    const target = this.controls.target;
    const distance = position.distanceTo(target);
    this.ground.setDetail(distance < DETAIL_DISTANCE);
    this.ground.draw(target);
    const globeView = THREE.MathUtils.smoothstep(distance, DETAIL_DISTANCE, this.controls.maxDistance);
    this.camera.lookAt(this.aim.copy(target).multiplyScalar(1 - globeView));
    const atmosphere = progress * (1 - THREE.MathUtils.smoothstep(distance, 40, 160));
    const sunCenter = this.sky.update(position, now);
    const day = this.atmosphere.update(position, sunCenter, atmosphere);
    this.sun.position.copy(sunCenter).normalize();
    this.ground.setSunDirection(this.sun.position);
    this.fill.intensity = 0.12 + 0.63 * day;
    this.sky.setStarOpacity(1 - 0.98 * day * atmosphere);
    this.fog.density = 0.012 * atmosphere;
    this.fog.color.copy(this.atmosphere.hazeColor);
    renderer.render(this.scene, this.camera);
    renderer.getSize(this.viewport);
    this.skyLabels.resize(this.viewport.x, this.viewport.y);
    this.skyLabels.draw(this.camera, this.ground);
  }

  private stopDescent = () => {
    if (!this.descent) return;
    this.descent = null;
    this.camera.fov = 48;
    this.resize(this.camera.aspect);
  };

  private resize(aspect: number) {
    this.controls.maxDistance = marsGlobeDistance(this.radius, this.camera.fov, aspect);
    this.camera.aspect = aspect;
    this.camera.far = Math.max(1800, this.controls.maxDistance + 3 * this.radius);
    this.camera.updateProjectionMatrix();
  }

  private walk(dx: number, dy: number) {
    const previous = this.facing();
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const screenUp = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const motion = right.multiplyScalar(-dx).addScaledVector(screenUp, dy);
    motion.addScaledVector(previous, -motion.dot(previous));
    const target = this.controls.target;
    const distance = this.camera.position.distanceTo(target);
    const next = target.clone().addScaledVector(motion, distance * 0.002).normalize();
    const radius = this.ground.radiusAt(next.x, next.y, next.z);
    const rotation = new THREE.Quaternion().setFromUnitVectors(previous, next);
    this.camera.position.sub(target).applyQuaternion(rotation);
    target.copy(next).multiplyScalar(radius);
    this.camera.position.add(target);
    this.camera.up.copy(next);
    aimOrbitAxis(this.controls, next);
    this.controls.update();
  }

  private down = (event: PointerEvent) => {
    this.stopDescent();
    if (event.button !== 0 || !event.isPrimary) {
      this.drag = null;
      return;
    }
    this.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    this.canvas.setPointerCapture(event.pointerId);
  };

  private move = (event: PointerEvent) => {
    const drag = this.drag;
    if (drag?.id !== event.pointerId) return;
    this.walk(event.clientX - drag.x, event.clientY - drag.y);
    drag.x = event.clientX;
    drag.y = event.clientY;
  };

  private endDrag = (event: PointerEvent) => {
    if (this.drag?.id === event.pointerId) this.drag = null;
  };

  handleKey(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    switch (event.key) {
      case "ArrowLeft": this.walk(45, 0); break;
      case "ArrowRight": this.walk(-45, 0); break;
      case "ArrowUp": this.walk(0, 45); break;
      case "ArrowDown": this.walk(0, -45); break;
      case "+":
      case "=": this.controls.dollyIn(0.82); break;
      case "-": this.controls.dollyOut(0.82); break;
      default: return;
    }
    this.stopDescent();
    event.preventDefault();
  }

  dispose() {
    this.canvas.removeEventListener("pointerdown", this.down);
    this.canvas.removeEventListener("pointermove", this.move);
    this.canvas.removeEventListener("pointerup", this.endDrag);
    this.canvas.removeEventListener("pointercancel", this.endDrag);
    this.canvas.removeEventListener("lostpointercapture", this.endDrag);
    this.controls.dispose();
    this.skyLabels.dispose();
    this.sky.dispose();
    this.atmosphere.dispose();
    this.ground.dispose();
  }
}
