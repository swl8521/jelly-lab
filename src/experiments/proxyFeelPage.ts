import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Jelly, jellyAppearanceOf } from "../objects/Jelly";
import { TONE_MAPPING_EXPOSURE } from "../objects/colorPreview";
import { FixedTimestep } from "../physics/FixedTimestep";
import { Vector3 } from "../physics/math/Vector3";
import { materialOf, type MaterialPreset } from "../physics/materialPresets";
import { PointerInteraction } from "../interaction/PointerInteraction";
import type { VertexBinding } from "../physics/deformation/LatticeDeformer";
import {
  FEEL_MODES,
  FeelColumn,
  PROXY_STIFFNESS,
  feelModeLabel,
  feelModeNote,
  type FeelMode,
} from "./proxyFeel";

/**
 * The stage 0 comparison, on its own page at /proxy.html. The lab and the
 * shared room are untouched: if the feel does not hold up, this page is all
 * there is to remove.
 */

const COLUMN_SPACING = 2;
const DROP_HEIGHT = 3;

interface Column {
  readonly mode: FeelMode;
  readonly column: FeelColumn;
  readonly jelly: Jelly;
  /** The same jelly as another person's screen would draw it. */
  readonly observer: Jelly | null;
  /** Eight dots showing where the coarse body's particles are. */
  readonly proxyDots: THREE.InstancedMesh | null;
  readonly pointer: PointerInteraction;
}

export function startProxyFeel(container: HTMLElement, readout: HTMLElement): () => void {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeef1f4);
  scene.fog = new THREE.Fog(0xeef1f4, 20, 60);

  const camera = new THREE.PerspectiveCamera(
    45,
    container.clientWidth / container.clientHeight,
    0.1,
    200,
  );
  camera.position.set(0, 2.6, 11);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = TONE_MAPPING_EXPOSURE;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);

  const environment = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environmentTarget = pmrem.fromScene(environment, 0.04);
  scene.environment = environmentTarget.texture;
  scene.environmentIntensity = 0.65;
  environment.dispose();
  pmrem.dispose();

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 0.5, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.enablePan = true;
  controls.minDistance = 2;
  controls.maxDistance = 30;
  controls.maxPolarAngle = Math.PI;
  controls.update();

  // The same lighting as the lab, so a difference on this page is the jelly's
  // and not the room's.
  scene.add(new THREE.AmbientLight(0xffffff, 0.3));
  scene.add(new THREE.HemisphereLight(0xf1f5ff, 0xc2a9b4, 1.8));

  const sun = new THREE.DirectionalLight(0xffffff, 2.5);
  sun.position.set(-3, 8, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const shadowReach = 9;
  sun.shadow.camera.left = -shadowReach;
  sun.shadow.camera.right = shadowReach;
  sun.shadow.camera.top = shadowReach;
  sun.shadow.camera.bottom = -shadowReach;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 30;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);

  const rim = new THREE.DirectionalLight(0xffe4ef, 1.5);
  rim.position.set(2, 4, -4);
  scene.add(rim);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshStandardMaterial({ color: 0x68788c, roughness: 1, envMapIntensity: 0.15 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const dotGeometry = new THREE.SphereGeometry(0.045, 10, 8);
  const dotMaterial = new THREE.MeshBasicMaterial({ color: 0x1d2433 });

  let preset: MaterialPreset = "standard";
  let stiffness = PROXY_STIFFNESS;
  let dotsVisible = false;
  let prediction = true;
  let observers = false;
  let paused = false;
  let columns: Column[] = [];

  function columnCenter(index: number): Vector3 {
    return new Vector3((index - (FEEL_MODES.length - 1) / 2) * COLUMN_SPACING, DROP_HEIGHT, 0);
  }

  function build(): void {
    dispose();
    const material = materialOf(preset);

    columns = FEEL_MODES.map((mode, index) => {
      const column = new FeelColumn({
        mode,
        center: columnCenter(index),
        material,
        proxyStiffness: stiffness,
        prediction,
        observer: observers,
      });

      const appearance = jellyAppearanceOf(index);
      const jelly = new Jelly(column.renderLattice, appearance);
      jelly.mesh.castShadow = true;
      jelly.mesh.receiveShadow = true;
      scene.add(jelly.mesh);

      let observer: Jelly | null = null;
      if (column.observerLattice) {
        observer = new Jelly(column.observerLattice, appearance);
        observer.mesh.castShadow = true;
        observer.mesh.receiveShadow = true;
        scene.add(observer.mesh);
      }

      let proxyDots: THREE.InstancedMesh | null = null;
      if (column.proxyLattice) {
        proxyDots = new THREE.InstancedMesh(
          dotGeometry,
          dotMaterial,
          column.proxyLattice.particleCount,
        );
        proxyDots.visible = dotsVisible;
        scene.add(proxyDots);
      }

      // The drag is handed to the column rather than solved here: it has to
      // reach the authority and, when predicting, the drawn body too. Only
      // the front jelly can be grabbed; an observer's copy is not theirs to
      // pull.
      let clicked: VertexBinding | null = null;
      const pointer = new PointerInteraction(
        camera,
        renderer.domElement,
        [jelly.mesh],
        (intersection) => {
          clicked = jelly.createSurfaceBinding(intersection);
          return clicked;
        },
        column.renderWorld,
        () => {},
        {
          begin: (point) => column.beginGrab(clicked, point),
          move: (point) => column.moveGrab(point),
          end: () => column.endGrab(),
        },
      );

      return { mode, column, jelly, observer, proxyDots, pointer };
    });
  }

  function dispose(): void {
    for (const entry of columns) {
      entry.pointer.dispose();
      scene.remove(entry.jelly.mesh);
      entry.jelly.dispose();
      if (entry.observer) {
        scene.remove(entry.observer.mesh);
        entry.observer.dispose();
      }
      if (entry.proxyDots) {
        scene.remove(entry.proxyDots);
        entry.proxyDots.dispose();
      }
    }
    columns = [];
  }

  const timestep = new FixedTimestep();
  const dotMatrix = new THREE.Matrix4();
  let previous: number | null = null;
  let frame = 0;
  const cost = new Map<FeelMode, number>();

  function tick(now: number): void {
    frame = requestAnimationFrame(tick);
    const seconds = previous === null ? 0 : (now - previous) / 1000;
    previous = now;

    if (!paused) {
      timestep.update(seconds, (deltaTime) => {
        for (const entry of columns) entry.column.step(deltaTime);
      });
    }

    for (const entry of columns) {
      entry.jelly.update();
      entry.observer?.update();

      if (entry.proxyDots && entry.column.proxyLattice) {
        entry.proxyDots.visible = dotsVisible;
        const particles = entry.column.proxyLattice.getParticles();
        for (let i = 0; i < particles.length; i++) {
          const { x, y, z } = particles[i].position;
          entry.proxyDots.setMatrixAt(i, dotMatrix.makeTranslation(x, y, z));
        }
        entry.proxyDots.instanceMatrix.needsUpdate = true;
      }

      // A rolling mean: a single step is too noisy to read off the screen.
      const previousCost = cost.get(entry.mode) ?? entry.column.lastStepMs;
      cost.set(entry.mode, previousCost * 0.95 + entry.column.lastStepMs * 0.05);
    }

    controls.update();
    renderer.render(scene, camera);
    writeReadout();
  }

  let lastWritten = 0;
  function writeReadout(): void {
    const now = performance.now();
    if (now - lastWritten < 250) return;
    lastWritten = now;

    const reference = cost.get("full") ?? 0;
    readout.innerHTML = FEEL_MODES.map((mode, index) => {
      const ms = cost.get(mode) ?? 0;
      const ratio = reference > 0 ? ` · 기준의 ${(ms / reference).toFixed(2)}배` : "";
      return `<div><strong>${jellyAppearanceOf(index).label}</strong><span>${ms.toFixed(3)} ms/스텝${ratio}</span></div>`;
    }).join("");
  }

  function resize(): void {
    const width = container.clientWidth;
    const height = container.clientHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  }

  window.addEventListener("resize", resize);

  build();
  frame = requestAnimationFrame(tick);

  const controlsApi = {
    reset(): void {
      for (const entry of columns) entry.column.reset();
    },
    pushAll(x: number, z: number): void {
      for (const entry of columns) entry.column.push(x, z);
    },
    setPaused(value: boolean): void {
      paused = value;
    },
    setDotsVisible(value: boolean): void {
      dotsVisible = value;
    },
    setPreset(value: MaterialPreset): void {
      preset = value;
      build();
    },
    setStiffness(value: number): void {
      stiffness = value;
      build();
    },
    setPrediction(value: boolean): void {
      prediction = value;
      // Live, so a drag in progress can be compared either way.
      for (const entry of columns) entry.column.prediction = value;
    },
    setObservers(value: boolean): void {
      observers = value;
      build();
    },
  };

  bindPanel(controlsApi);

  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("resize", resize);
    dispose();
    dotGeometry.dispose();
    dotMaterial.dispose();
    environmentTarget.dispose();
    renderer.dispose();
    container.removeChild(renderer.domElement);
  };
}

type ControlsApi = {
  reset(): void;
  pushAll(x: number, z: number): void;
  setPaused(value: boolean): void;
  setDotsVisible(value: boolean): void;
  setPreset(value: MaterialPreset): void;
  setStiffness(value: number): void;
  setPrediction(value: boolean): void;
  setObservers(value: boolean): void;
};

/** The page's own controls. Written here so proxy.html stays a plain shell. */
function bindPanel(api: ControlsApi): void {
  const byId = <T extends HTMLElement>(id: string): T => {
    const element = document.getElementById(id);
    if (!element) throw new Error(`Missing element: ${id}`);
    return element as T;
  };

  byId<HTMLButtonElement>("reset").addEventListener("click", () => api.reset());
  byId<HTMLButtonElement>("push-x").addEventListener("click", () => api.pushAll(1, 0));
  byId<HTMLButtonElement>("push-z").addEventListener("click", () => api.pushAll(0, 1));

  const pause = byId<HTMLButtonElement>("pause");
  let paused = false;
  pause.addEventListener("click", () => {
    paused = !paused;
    api.setPaused(paused);
    pause.textContent = paused ? "계속하기" : "일시정지";
  });

  byId<HTMLInputElement>("dots").addEventListener("change", (event) => {
    api.setDotsVisible((event.target as HTMLInputElement).checked);
  });

  byId<HTMLInputElement>("prediction").addEventListener("change", (event) => {
    api.setPrediction((event.target as HTMLInputElement).checked);
  });

  byId<HTMLInputElement>("observers").addEventListener("change", (event) => {
    api.setObservers((event.target as HTMLInputElement).checked);
  });

  byId<HTMLSelectElement>("preset").addEventListener("change", (event) => {
    api.setPreset((event.target as HTMLSelectElement).value as MaterialPreset);
  });

  const stiffness = byId<HTMLInputElement>("stiffness");
  const stiffnessValue = byId<HTMLElement>("stiffness-value");
  const applyStiffness = (): void => {
    // The slider moves in powers of ten, because the useful range is wide and
    // the interesting part is near the low end.
    const value = 10 ** Number(stiffness.value);
    stiffnessValue.textContent = `${value.toFixed(2)}배`;
    api.setStiffness(value);
  };
  stiffness.addEventListener("input", () => {
    stiffnessValue.textContent = `${(10 ** Number(stiffness.value)).toFixed(2)}배`;
  });
  stiffness.addEventListener("change", applyStiffness);
  stiffnessValue.textContent = `${(10 ** Number(stiffness.value)).toFixed(2)}배`;

  const notes = byId<HTMLElement>("mode-notes");
  // Named by colour as well: on screen that is how one column is told from
  // the next.
  notes.innerHTML = FEEL_MODES.map(
    (mode, index) =>
      `<li><strong>${jellyAppearanceOf(index).label} · ${feelModeLabel[mode]}</strong><br />${feelModeNote[mode]}</li>`,
  ).join("");
}
