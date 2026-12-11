import { APOLLO_DIRECTION, APOLLO_PLACE, REGION_NAME_COST, regionCounts, regionName, miningStartPose } from "../shared/miningPlaces";
import { latLonOf } from "../world/moon";
import { specimenAppearance } from "../shared/rockCatalog";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundGround } from "./RoundGround";
import { groundHit } from "./walkTo";
import { aimOrbitAxis } from "./orbitAxis";
import { spherePartition } from "../shared/partition";
import { rockSites, harvestTargets, HOLD_INTERVAL, type MiningSave } from "../shared/mining";
import { makeLunarMineral, mineralAt } from "../objects/LunarMineral";

export class MiningScene {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(48, 1, 0.1, 1200);
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private ground = new RoundGround([APOLLO_PLACE]);
  private nameSignature: string | null = null;
  private controls: OrbitControls;
  private mesh: THREE.InstancedMesh;
  private shineTime = { value: 0 };
  private shine = new THREE.InstancedBufferAttribute(new Float32Array(8000 * 4), 4);
  private sites: ReturnType<typeof rockSites> = [];
  private ray = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private frame = 0;
  private observer: ResizeObserver;
  private anchor = new THREE.Vector3();
  private lastLoaded = false;
  private lastCoords = "";
  private press: { id: number; x: number; y: number; mining: boolean } | null = null;
  private lastHarvest = -Infinity;
  private blocked = false;
  private disposed = false;
  private pops: { mesh: THREE.Mesh; started: number; origin: THREE.Vector3; up: THREE.Vector3 }[] = [];

  private getSave: () => MiningSave;
  private collect: (ids: string[]) => void;
  private report: (key: string, count: number, coords: { lat: number; lon: number }) => void;

  constructor(host: HTMLElement, getSave: () => MiningSave,
    collect: (ids: string[]) => void, report: (key: string, count: number, coords: { lat: number; lon: number }) => void,
    failed: () => void) {
    this.getSave = getSave; this.collect = collect; this.report = report;
    this.down = this.down.bind(this); this.move = this.move.bind(this);
    this.up = this.up.bind(this); this.cancel = this.cancel.bind(this);
    this.scene.background = new THREE.Color(0x080a10);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    host.append(this.renderer.domElement);
    this.scene.add(this.ground.group, new THREE.AmbientLight(0xffffff, 2));
    const sun = new THREE.DirectionalLight(0xfff4df, 3);
    sun.position.set(60, 150, 100); this.scene.add(sun);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 4; this.controls.maxDistance = 32;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.mouseButtons = { LEFT: undefined, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.touches = { ONE: undefined, TWO: THREE.TOUCH.DOLLY_ROTATE };
    const pose = miningStartPose(this.ground.radiusAt(APOLLO_DIRECTION.x, APOLLO_DIRECTION.y, APOLLO_DIRECTION.z));
    this.controls.target.copy(pose.target);
    this.camera.up.copy(pose.up); this.camera.position.copy(pose.camera);
    aimOrbitAxis(this.controls, pose.up); this.controls.update();
    const sample = makeLunarMineral(mineralAt("", 0));
    const rock = sample.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    rock.geometry.translate(0, rock.position.y, 0);
    this.mesh = new THREE.InstancedMesh(rock.geometry, rock.material, 8000);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    (this.mesh.material as THREE.MeshStandardMaterial).color.setHex(0xffffff);
    rock.geometry.setAttribute("miningShine", this.shine);
    rock.material.onBeforeCompile = shader => {
      shader.uniforms.miningTime = this.shineTime;
      shader.vertexShader = shader.vertexShader.replace("#include <common>",
        "#include <common>\nattribute vec4 miningShine;\nvarying vec4 vMiningShine;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvMiningShine = miningShine;");
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>",
        "#include <common>\nuniform float miningTime;\nvarying vec4 vMiningShine;")
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          float miningPulse = 0.35 + 0.65 * (0.5 + 0.5 * sin(miningTime * 4.0));
          totalEmissiveRadiance += vMiningShine.rgb * vMiningShine.a * miningPulse;`);
    };
    rock.material.customProgramCacheKey = () => "mining-body-shine-v1";
    this.scene.add(this.mesh);
    const canvas = this.renderer.domElement;
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", this.down);
    canvas.addEventListener("pointermove", this.move);
    canvas.addEventListener("pointerup", this.up);
    canvas.addEventListener("pointercancel", this.cancel);
    window.addEventListener("blur", this.cancel);
    document.addEventListener("visibilitychange", this.cancel);
    this.observer = new ResizeObserver(() => {
      const { width, height } = host.getBoundingClientRect();
      this.renderer.setSize(width, height); this.camera.aspect = width / Math.max(1, height); this.camera.updateProjectionMatrix();
    });
    this.observer.observe(host);
    void this.ground.load().then(() => { if (!this.disposed && !this.ground.loaded) failed(); }).catch(() => { if (!this.disposed) failed(); });
    this.rebuild(); this.animate();
  }

  setBlocked(blocked: boolean) { this.blocked = blocked; this.controls.enabled = !blocked; this.cancel(); }

  private rebuild() {
    const partition = spherePartition();
    const focus = this.controls.target.clone().normalize();
    this.anchor.copy(focus);
    const key = partition.keyOf(focus);
    const harvested = new Set(this.getSave().harvested);
    this.sites = partition.within(key, 28).flatMap(rockSites).filter(site =>
      !harvested.has(site.id) && new THREE.Vector3(site.direction.x, site.direction.y, site.direction.z).distanceTo(focus) * 174 < 28).slice(0, 8000);
    const dummy = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);
    this.sites.forEach((site, index) => {
      const d = new THREE.Vector3(site.direction.x, site.direction.y, site.direction.z);
      dummy.position.copy(d).multiplyScalar(this.ground.radiusAt(d.x, d.y, d.z) - 0.035);
      dummy.quaternion.setFromUnitVectors(up, d);
      const appearance = specimenAppearance(site.specimen);
      dummy.rotateY(site.turn); dummy.scale.set(appearance.kind.shape[0], appearance.kind.shape[1], appearance.kind.shape[2]).multiplyScalar(site.size);
      this.mesh.setColorAt(index, new THREE.Color(appearance.color));
      const glow = new THREE.Color(appearance.rarity.color);
      const strength = site.specimen.rarity === "legendary" ? 1.4 : site.specimen.rarity === "rare" ? 0.8 : 0;
      this.shine.setXYZW(index, glow.r, glow.g, glow.b, strength);
      dummy.updateMatrix(); this.mesh.setMatrixAt(index, dummy.matrix);
    });
    this.shine.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.count = this.sites.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.computeBoundingSphere();
    const unlocked = [...regionCounts(this.getSave().harvested)].filter(([, count]) => count >= REGION_NAME_COST)
      .map(([key]) => regionName(key)).sort();
    const currentName = regionName(key);
    const signature = `${currentName}|${unlocked.join("|")}`;
    if (signature !== this.nameSignature) {
      this.nameSignature = signature;
      const visible = new Set(unlocked);
      this.ground.setNameFilter(place => visible.has(place.name), visible.has(currentName) ? currentName : null);
    }
    this.report(key, this.sites.length, latLonOf(focus.x, focus.y, focus.z));
  }

  private hit(x: number, y: number) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1);
    this.ray.setFromCamera(this.pointer, this.camera);
    const hit = this.ray.intersectObject(this.mesh)[0];
    if (hit?.instanceId === undefined) return null;
    const surface = groundHit(this.ray.ray.origin, this.ray.ray.direction,
      (x, y, z) => this.ground.radiusAt(x, y, z));
    if (surface && this.ray.ray.origin.distanceTo(new THREE.Vector3(surface.x, surface.y, surface.z)) + 0.7 < hit.distance) return null;
    const site = this.sites[hit.instanceId];
    const direction = new THREE.Vector3(site.direction.x, site.direction.y, site.direction.z);
    // Only the near side of the Moon can be mined.
    return this.camera.position.clone().sub(hit.point).dot(direction) > 0 ? site : null;
  }

  private mine(x: number, y: number) {
    const site = this.hit(x, y);
    if (!site) return false;
    const targets = harvestTargets(this.getSave().area, site, this.sites);
    for (const target of targets) {
      const appearance = specimenAppearance(target.specimen);
      const material = (this.mesh.material as THREE.MeshStandardMaterial).clone();
      material.color.set(appearance.color);
      const pop = new THREE.Mesh(this.mesh.geometry, material);
      const up = new THREE.Vector3(target.direction.x, target.direction.y, target.direction.z);
      pop.position.copy(up).multiplyScalar(this.ground.radiusAt(up.x, up.y, up.z));
      pop.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
      pop.scale.set(appearance.kind.shape[0], appearance.kind.shape[1], appearance.kind.shape[2]).multiplyScalar(target.size); this.scene.add(pop);
      this.pops.push({ mesh: pop, started: performance.now(), origin: pop.position.clone(), up });
    }
    this.collect(targets.map(target => target.id));
    this.lastHarvest = performance.now(); this.rebuild();
    return true;
  }

  private down(event: PointerEvent) {
    if (this.blocked) return;
    if (event.button !== 0) { this.cancel(); return; }
    if (!event.isPrimary) { this.cancel(); return; }
    const mining = this.mine(event.clientX, event.clientY);
    this.press = { id: event.pointerId, x: event.clientX, y: event.clientY, mining };
    this.renderer.domElement.setPointerCapture(event.pointerId);
  }
  private move(event: PointerEvent) {
    const press = this.press;
    if (this.blocked) return;
    if (!press) {
      this.renderer.domElement.style.cursor = this.hit(event.clientX, event.clientY) ? "pointer" : "grab";
      return;
    }
    if (press.id !== event.pointerId) return;
    const dx = event.clientX - press.x, dy = event.clientY - press.y;
    if (!press.mining) {
      const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
      const screenUp = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
      const old = this.controls.target.clone().normalize();
      const motion = right.multiplyScalar(-dx).addScaledVector(screenUp, dy);
      motion.addScaledVector(old, -motion.dot(old));
      const scale = this.camera.position.distanceTo(this.controls.target) * 0.002;
      const next = this.controls.target.clone().addScaledVector(motion, scale).normalize();
      const rotation = new THREE.Quaternion().setFromUnitVectors(old, next);
      this.camera.position.applyQuaternion(rotation);
      this.controls.target.copy(next).multiplyScalar(this.ground.radiusAt(next.x, next.y, next.z));
      this.camera.up.copy(next); aimOrbitAxis(this.controls, next); this.controls.update();
    }
    press.x = event.clientX; press.y = event.clientY;
  }
  private up(event: PointerEvent) { if (this.press?.id === event.pointerId) this.cancel(); }
  private cancel() { this.press = null; }

  private tickHarvest(now: number) {
    if (!this.blocked && this.press?.mining && this.getSave().hold && now - this.lastHarvest >= HOLD_INTERVAL) {
      this.mine(this.press.x, this.press.y);
    }
  }

  private animate = () => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.animate);
    if (!document.hidden) {
      this.controls.update();
      const focus = this.controls.target.clone().normalize();
      const radius = this.ground.radiusAt(focus.x, focus.y, focus.z);
      const shift = focus.clone().multiplyScalar(radius).sub(this.controls.target);
      this.controls.target.add(shift); this.camera.position.add(shift);
      const cameraRadius = this.ground.radiusAt(this.camera.position.x, this.camera.position.y, this.camera.position.z) + 0.8;
      if (this.camera.position.length() < cameraRadius) this.camera.position.setLength(cameraRadius);
      this.ground.draw(this.controls.target);
      if (this.anchor.distanceTo(focus) * 174 > 3 || this.lastLoaded !== this.ground.loaded) {
        this.lastLoaded = this.ground.loaded; this.rebuild();
      }
      const coords = latLonOf(focus.x, focus.y, focus.z);
      const coordsKey = `${coords.lat.toFixed(3)}:${coords.lon.toFixed(3)}`;
      if (coordsKey !== this.lastCoords) {
        this.lastCoords = coordsKey;
        this.report(spherePartition().keyOf(focus), this.sites.length, coords);
      }
      this.tickHarvest(performance.now());
      this.pops = this.pops.filter(pop => {
        const age = (performance.now() - pop.started) / 450;
        if (age >= 1) { this.scene.remove(pop.mesh); (pop.mesh.material as THREE.Material).dispose(); return false; }
        pop.mesh.position.copy(pop.origin).addScaledVector(pop.up, age * 1.4);
        pop.mesh.scale.setScalar((1 - age) * 1.1);
        return true;
      });
      this.shineTime.value = performance.now() / 1000;
      this.renderer.render(this.scene, this.camera);
    }
  };

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.frame); this.observer.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.down); canvas.removeEventListener("pointermove", this.move);
    canvas.removeEventListener("pointerup", this.up); canvas.removeEventListener("pointercancel", this.cancel);
    window.removeEventListener("blur", this.cancel); document.removeEventListener("visibilitychange", this.cancel);
    this.pops.forEach(pop => (pop.mesh.material as THREE.Material).dispose());
    this.controls.dispose(); this.ground.dispose(); this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose();
    this.renderer.dispose(); canvas.remove();
  }
}
