import * as THREE from "three";
import { Jelly } from "../objects/Jelly";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { ParticleVisualizer } from "../objects/ParticleVisualizer";
import { SimulationSession } from "./SimulationSession";
import type { PlaybackSpeed, ExperimentKind } from "./SimulationSession";
import type { MaterialPreset, MaterialSettings } from "../physics/materialPresets";
import type { PhysicsRecord } from "../physics/diagnostics/PhysicsRecorder";
import type { RunMetadata } from "../physics/diagnostics/RunMetadata";
import { LiveDiagnostics } from "../physics/diagnostics/LiveDiagnostics";
import { RunSummaryAccumulator, type RunSummary } from "../physics/diagnostics/RunSummaryAccumulator";
import { PointerInteraction } from "../interaction/PointerInteraction";

export class SceneManager {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  private jelly!: Jelly;
  private readonly controls: OrbitControls;
  private readonly environmentTarget: THREE.WebGLRenderTarget;

  private readonly session = new SimulationSession();
  private previousTime: number | null = null;
  private lastMeshStep = -1;
  private particleVisualizer!: ParticleVisualizer;

  private get physicsWorld() { return this.session.simulation.world; }
  private get fixedTimestep() { return this.session.simulation.timestep; }
  private get lattice() { return this.session.simulation.lattice; }

  private readonly diagnostics: LiveDiagnostics;
  // Aggregates every physics step, so it only runs while diagnostics are on.
  private readonly runSummary = new RunSummaryAccumulator();
  private diagnosticsEnabled = false;
  private showParticles = true;

  private physicsStep: number = 0;
  private simulationTime: number = 0;
  private pointerInteraction!: PointerInteraction;

  constructor(container: HTMLElement, onDiagnostics?: (record: PhysicsRecord | null) => void) {
    this.diagnostics = new LiveDiagnostics(onDiagnostics);
    const width = container.clientWidth;
    const height = container.clientHeight;

    // Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xeef1f4);
    this.scene.fog = new THREE.Fog(0xeef1f4, 12, 35);

    // Camera
    this.camera = new THREE.PerspectiveCamera(
      45,
      width / height,
      0.1,
      100
    );

    this.camera.position.set(4, 3, 5);
    this.camera.lookAt(0, 0, 0);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
    });

    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, 2)
    );
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    // Fill grazing-angle reflections without loading an external HDR asset.
    const environment = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    try {
      this.environmentTarget = pmrem.fromScene(environment, 0.04);
      this.scene.environment = this.environmentTarget.texture;
      this.scene.environmentIntensity = 0.65;
    } finally {
      environment.dispose();
      pmrem.dispose();
    }

    // Shadow
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    container.appendChild(this.renderer.domElement);

    // Controls
    this.controls = new OrbitControls(
      this.camera,
      this.renderer.domElement
    );

    this.controls.target.set(0, 0.5, 0);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.05;

    this.controls.enablePan = false;

    this.controls.minDistance = 2;
    this.controls.maxDistance = 15;

    this.controls.maxPolarAngle = Math.PI / 2;

    this.controls.update();

    // Environment
    this.setupLights();
    this.setupGround();

    this.setupJelly();
    this.onVisibilityChange();
    document.addEventListener("visibilitychange", this.onVisibilityChange);
  }

  private readonly onVisibilityChange = (): void => {
    this.session.setSuspended(document.hidden);
    this.previousTime = null;
    this.pointerInteraction.setEnabled(!this.session.paused && !this.session.suspended);
  };

  private setupJelly(): void {
    this.jelly = new Jelly(this.lattice);
    this.scene.add(this.jelly.mesh);

    this.pointerInteraction = new PointerInteraction(
      this.camera,
      this.renderer.domElement,
      this.jelly.mesh,
      (intersection) => this.jelly.createSurfaceBinding(intersection),
      this.physicsWorld,
      (isGrabbing) => {
        this.controls.enabled = !isGrabbing;
        if (isGrabbing) this.session.markManualInput();

        this.physicsWorld.angularMomentumCorrectionEnabled =
          !isGrabbing;
      },
    );

    this.particleVisualizer = new ParticleVisualizer(
      this.lattice.getParticles(),
    );

    this.particleVisualizer.mesh.visible = this.diagnosticsEnabled && this.showParticles;
    this.scene.add(this.particleVisualizer.mesh);
    this.pointerInteraction.setEnabled(!this.session.paused && !this.session.suspended);
  }

  setPaused(paused: boolean): void {
    this.session.setPaused(paused);
    this.previousTime = null;
    this.pointerInteraction.setEnabled(!paused && !this.session.suspended);
  }

  setPlaybackSpeed(speed: PlaybackSpeed): void {
    this.session.setPlaybackSpeed(speed);
    this.previousTime = null;
  }

  stepOnce(): void {
    if (this.session.stepOnce(this.onPhysicsStep)) this.diagnostics.requestUpdate();
  }

  private readonly onPhysicsStep = (dt: number): void => {
    this.physicsStep++;
    this.simulationTime += dt;
    if (this.diagnosticsEnabled) {
      this.runSummary.recordStep(
        this.physicsWorld, this.physicsStep, this.simulationTime, this.session.describeRun(),
      );
    }
  };

  startExperiment(kind: ExperimentKind): void {
    if (this.session.paused || this.session.suspended) return;
    this.reset(this.session.preset, kind);
  }

  reset(preset: MaterialPreset = this.session.preset, experiment?: ExperimentKind): void {
    this.rebuild(() => {
      if (experiment) this.session.startExperiment(experiment);
      else this.session.reset(preset);
    });
  }

  /** Applies the user's own compliance and restarts, like a preset change does. */
  setMaterial(values: MaterialSettings): void {
    this.rebuild(() => this.session.setMaterial(values));
  }

  /** Returns to the current preset's own values, leaving a custom material. */
  restorePreset(): void {
    this.rebuild(() => this.session.restorePreset());
  }

  getMaterial(): MaterialSettings {
    return { ...this.session.material };
  }

  isCustomMaterial(): boolean {
    return this.session.isCustomMaterial;
  }

  private rebuild(change: () => void): void {
    this.pointerInteraction.dispose();
    this.jelly.dispose();
    this.particleVisualizer.dispose();
    change();
    this.setupJelly();
    this.resetRecording();
    this.jelly.update();
    this.particleVisualizer.update();
    this.lastMeshStep = this.physicsStep;
    this.render();
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  private resetRecording(): void {
    this.previousTime = null;
    this.fixedTimestep.reset();
    this.diagnostics.clear();
    this.runSummary.reset();
    this.physicsStep = 0;
    this.simulationTime = 0;
    this.lastMeshStep = -1;
  }

  start(): void {
    this.resetRecording();

    this.renderer.setAnimationLoop((time) => {
      if (this.session.suspended) return;
      if (this.previousTime === null) {
        this.previousTime = time;
      }

      const deltaTime = (time - this.previousTime) / 1000;

      this.previousTime = time;

      this.session.advance(deltaTime, this.onPhysicsStep);

      this.diagnostics.update(
        this.physicsWorld, this.physicsStep, this.simulationTime, time, this.session.describeRun(),
      );
      if (this.lastMeshStep !== this.physicsStep) {
        if (this.particleVisualizer.mesh.visible) this.particleVisualizer.update();
        this.jelly.update();
        this.lastMeshStep = this.physicsStep;
      }

      this.controls.update();
      this.render();
    });
  }

  stop(): void {
    this.renderer.setAnimationLoop(null);
  }

  dispose(): void {
    this.stop();
    document.removeEventListener("visibilitychange", this.onVisibilityChange);

    this.pointerInteraction.dispose();
    this.controls.dispose();

    this.jelly.dispose();
    this.particleVisualizer.dispose();

    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();

        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];

        materials.forEach((material) => {
          material.dispose();
        });
      }

      if (object instanceof THREE.DirectionalLight) {
        object.shadow.dispose();
      }
    });

    this.scene.clear();
    this.scene.environment = null;
    this.environmentTarget.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();

    this.physicsWorld.clear();
    this.fixedTimestep.reset();

    this.diagnostics.clear();
    this.runSummary.reset();
  }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    this.renderer.setSize(width, height);
  }

  setDiagnosticsEnabled(enabled: boolean): void {
    this.diagnosticsEnabled = enabled;
    this.diagnostics.setEnabled(enabled);
    // Aggregation covers only what it saw, so a restart must not look like whole-run coverage.
    this.runSummary.reset();
    this.particleVisualizer.mesh.visible = enabled && this.showParticles;
    if (this.particleVisualizer.mesh.visible) this.particleVisualizer.update();
  }

  setParticlesVisible(visible: boolean): void {
    this.showParticles = visible;
    this.particleVisualizer.mesh.visible = this.diagnosticsEnabled && visible;
    if (this.particleVisualizer.mesh.visible) this.particleVisualizer.update();
  }

  exportDiagnostics(): string {
    return this.diagnostics.toCSV();
  }

  /** Current run's recording conditions, for labelling an exported file. */
  describeRun(): RunMetadata {
    return this.session.describeRun();
  }

  /** Exact per-step maxima of the aggregated range, or null if nothing was aggregated. */
  getRunSummary(): RunSummary | null {
    return this.runSummary.summarize();
  }

  setFrictionEnabled(enabled: boolean): void {
    this.session.setFrictionEnabled(enabled);
  }

  private setupLights(): void {
    const ambientLight = new THREE.AmbientLight(
      0xffffff,
      0.3
    );

    this.scene.add(ambientLight);
    const hemisphere = new THREE.HemisphereLight(0xf1f5ff, 0xc2a9b4, 1.8);
    this.scene.add(hemisphere);

    const directionalLight = new THREE.DirectionalLight(
      0xffffff,
      2.5
    );

    directionalLight.position.set(-3, 8, 5);
    directionalLight.castShadow = true;

    // Shadow resolution
    directionalLight.shadow.mapSize.set(2048, 2048);

    // Shadow camera
    directionalLight.shadow.camera.left = -5;
    directionalLight.shadow.camera.right = 5;
    directionalLight.shadow.camera.top = 5;
    directionalLight.shadow.camera.bottom = -5;
    directionalLight.shadow.camera.near = 0.5;
    directionalLight.shadow.camera.far = 30;

    directionalLight.shadow.normalBias = 0.02;

    this.scene.add(directionalLight);

    const rimLight = new THREE.DirectionalLight(0xffe4ef, 1.5);
    rimLight.position.set(2, 4, -4);
    this.scene.add(rimLight);
  }

  private setupGround(): void {
    const geometry = new THREE.PlaneGeometry(20, 20);

    const material = new THREE.MeshStandardMaterial({
      color: 0x68788c,
      roughness: 1,
      envMapIntensity: 0.15,
    });

    const ground = new THREE.Mesh(geometry, material);

    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0;
    ground.receiveShadow = true;

    this.scene.add(ground);
  }
}
