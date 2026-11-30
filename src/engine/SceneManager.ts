import * as THREE from "three";
import { Jelly } from "../objects/Jelly";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { PhysicsWorld } from "../physics/PhysicsWorld";
import { FixedTimestep } from "../physics/FixedTimestep";
import { Vector3 } from "../physics/math/Vector3";
import { ParticleLattice } from "../physics/ParticleLattice";
import { ParticleVisualizer } from "../objects/ParticleVisualizer";
import { LatticeConstraintBuilder } from "../physics/constraints/LatticeConstraintBuilder";
import { PhysicsRecorder } from "../physics/diagnostics/PhysicsRecorder";
import { PointerInteraction } from "../interaction/PointerInteraction";

export class SceneManager {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  private readonly jelly: Jelly;
  private readonly controls: OrbitControls;

  private readonly physicsWorld = new PhysicsWorld();
  private readonly fixedTimestep = new FixedTimestep();

  private readonly lattice: ParticleLattice;
  private readonly particleVisualizer: ParticleVisualizer;

  private readonly physicsRecorder =
    new PhysicsRecorder(1801);

  private physicsStep: number = 0;
  private simulationTime: number = 0;
  private readonly pointerInteraction: PointerInteraction;

  constructor(container: HTMLElement) {
    const width = container.clientWidth;
    const height = container.clientHeight;

    // Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf0f0f0);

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

    this.physicsWorld.floorCollisionEnabled = true;
    this.physicsWorld.floorHeight = 0;
    this.physicsWorld.solverIterations = 5;

    this.controls.enabled = true;
    this.physicsWorld.angularMomentumCorrectionEnabled = true;

    this.lattice = new ParticleLattice(
      4,
      1,
      new Vector3(2, 3, 0),
    );

    // Jelly
    this.jelly = new Jelly(this.lattice);
    this.scene.add(this.jelly.mesh);

    for (const particle of this.lattice.getParticles()) {
      this.physicsWorld.addParticle(particle);
    }

    const structuralConstraints =
      LatticeConstraintBuilder.createStructuralConstraints(
        this.lattice,
        0.1,
      );

    for (const constraint of structuralConstraints) {
      this.physicsWorld.addConstraint(constraint);
    }

    const shearConstraints =
      LatticeConstraintBuilder.createShearConstraints(
        this.lattice,
        0.05
      );

    for (const constraint of shearConstraints) {
      this.physicsWorld.addConstraint(constraint);
    }

    const bendingConstraints =
      LatticeConstraintBuilder.createBendingConstraints(
        this.lattice,
        0.01,
      );

    for (const constraint of bendingConstraints) {
      this.physicsWorld.addConstraint(constraint);
    }

    const volumeConstraints =
      LatticeConstraintBuilder.createVolumeConstraints(
        this.lattice,
        1.0,
      );

    for (const constraint of volumeConstraints) {
      this.physicsWorld.addConstraint(constraint);
    }

    console.log(
      "Particle count:",
      this.physicsWorld.particleCount,
    );

    console.log(
      "Structural constraints:",
      structuralConstraints.length,
    );

    console.log(
      "Shear constraints:",
      shearConstraints.length,
    );

    console.log("Bending Constraints:", bendingConstraints.length);

    console.log(
      "Total constraints:",
      this.physicsWorld.constraintCount,
    );

    this.pointerInteraction = new PointerInteraction(
      this.camera,
      this.renderer.domElement,
      this.jelly.mesh,
      this.lattice.getParticles(),
      this.physicsWorld,
      (isGrabbing) => {
        this.controls.enabled = !isGrabbing;

        this.physicsWorld.angularMomentumCorrectionEnabled =
          !isGrabbing;
      },
    );

    this.particleVisualizer = new ParticleVisualizer(
      this.lattice.getParticles(),
    );

    this.scene.add(this.particleVisualizer.mesh);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  start(): void {
    let previousTime: number | null = null;

    this.fixedTimestep.reset();

    this.physicsRecorder.clear();
    this.physicsStep = 0;
    this.simulationTime = 0;

    // 시뮬레이션 시작 전 초기 상태
    this.physicsRecorder.capture(
      this.physicsWorld,
      this.physicsStep,
      this.simulationTime,
    );

    this.renderer.setAnimationLoop((time) => {
      if (previousTime === null) {
        previousTime = time;
      }

      const deltaTime = (time - previousTime) / 1000;

      previousTime = time;

      this.fixedTimestep.update(deltaTime, (dt) => {
        this.physicsWorld.step(dt);

        this.physicsStep++;
        this.simulationTime += dt;

        if (!this.physicsRecorder.isFull) {
          this.physicsRecorder.capture(
            this.physicsWorld,
            this.physicsStep,
            this.simulationTime,
          );

          if (this.physicsRecorder.isFull) {
            this.printPhysicsDiagnostics();
          }
        }
      });

      this.particleVisualizer.update();
      this.jelly.update();

      this.controls.update();
      this.render();
    });
  }

  stop(): void {
    this.renderer.setAnimationLoop(null);
  }

  dispose(): void {
    this.stop();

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
    this.renderer.dispose();
    this.renderer.domElement.remove();

    this.physicsWorld.clear();
    this.fixedTimestep.reset();

    this.physicsRecorder.clear();
  }

  resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();

    this.renderer.setSize(width, height);
  }

  private printPhysicsDiagnostics(): void {
    const records = this.physicsRecorder.getRecords();

    const rows = records.map((record) => {
      const snapshot = record.snapshot;

      return {
        step: record.step,
        time: record.time,

        centerX: snapshot.centerOfMass.x,
        centerY: snapshot.centerOfMass.y,
        centerZ: snapshot.centerOfMass.z,

        momentumX: snapshot.linearMomentum.x,
        momentumY: snapshot.linearMomentum.y,
        momentumZ: snapshot.linearMomentum.z,

        angularX: snapshot.angularMomentum.x,
        angularY: snapshot.angularMomentum.y,
        angularZ: snapshot.angularMomentum.z,

        kineticEnergy: snapshot.kineticEnergy,

        averageError: snapshot.averageConstraintError,
        maxError: snapshot.maxConstraintError,
        volumeConstraintCount: snapshot.volumeConstraintCount,
        totalRestVolume: snapshot.totalRestVolume,
        totalCurrentSignedVolume: snapshot.totalCurrentSignedVolume,
        averageRelativeVolumeError: snapshot.averageRelativeVolumeError,
        maxRelativeVolumeError: snapshot.maxRelativeVolumeError,
        invertedTetrahedronCount: snapshot.invertedTetrahedronCount,
      };
    });

    console.log(
      "Physics recording completed:",
      rows.length,
    );

    console.table(
      rows.filter((row) => row.step % 60 === 0),
    );

    const csv = [
      Object.keys(rows[0]).join(","),
      ...rows.map((row) =>
        Object.values(row).join(","),
      ),
    ].join("\n");

    console.log("Physics Diagnostics CSV:\n" + csv);
  }

  private setupLights(): void {
    const ambientLight = new THREE.AmbientLight(
      0xffffff,
      0.4
    );

    this.scene.add(ambientLight);

    const directionalLight = new THREE.DirectionalLight(
      0xffffff,
      2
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
  }

  private setupGround(): void {
    const geometry = new THREE.PlaneGeometry(20, 20);

    const material = new THREE.MeshStandardMaterial({
      color: 0xe0e0e0,
      roughness: 0.8,
    });

    const ground = new THREE.Mesh(geometry, material);

    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0;
    ground.receiveShadow = true;

    this.scene.add(ground);
  }
}