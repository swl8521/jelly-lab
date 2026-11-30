import * as THREE from "three";
import type { Particle } from "../physics/Particle";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import { GrabConstraint } from "../physics/constraints/GrabConstraint";
import { Vector3 } from "../physics/math/Vector3";

export class PointerInteraction {
  private readonly camera: THREE.Camera;
  private readonly domElement: HTMLElement;
  private readonly mesh: THREE.Mesh;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly particles: readonly Particle[];

  private selectedParticle: Particle | null = null;
  private activePointerId: number | null = null;
  private readonly dragPlane = new THREE.Plane();
  private readonly planeNormal = new THREE.Vector3();
  private readonly dragPoint = new THREE.Vector3();
  private readonly grabOffset = new THREE.Vector3();
  private readonly dragTarget = new THREE.Vector3();

  private readonly physicsWorld: PhysicsWorld;
  private grabConstraint: GrabConstraint | null = null;
  private readonly physicsTarget = new Vector3();

  private readonly onGrabStateChange: (
    isGrabbing: boolean,
  ) => void;

  constructor(
    camera: THREE.Camera,
    domElement: HTMLElement,
    mesh: THREE.Mesh,
    particles: readonly Particle[],
    physicsWorld: PhysicsWorld,
    onGrabStateChange: (isGrabbing: boolean) => void,
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.mesh = mesh;
    this.particles = particles;
    this.physicsWorld = physicsWorld;
    this.onGrabStateChange = onGrabStateChange;

    this.domElement.addEventListener(
      "pointerdown",
      this.onPointerDown,
      true,
    );

    this.domElement.addEventListener(
      "pointermove",
      this.onPointerMove,
    );

    this.domElement.addEventListener(
      "pointerup",
      this.onPointerUp,
    );

    this.domElement.addEventListener(
      "pointercancel",
      this.onPointerUp,
    );

    this.domElement.addEventListener(
      "lostpointercapture",
      this.onPointerUp,
    );
  }

  private findNearestParticle(
    point: THREE.Vector3,
  ): Particle | null {
    let nearestParticle: Particle | null = null;
    let minDistanceSquared = Infinity;

    for (const particle of this.particles) {
      if (particle.isFixed) continue;

      const dx = particle.position.x - point.x;
      const dy = particle.position.y - point.y;
      const dz = particle.position.z - point.z;

      const distanceSquared =
        dx * dx + dy * dy + dz * dz;

      if (distanceSquared < minDistanceSquared) {
        minDistanceSquared = distanceSquared;
        nearestParticle = particle;
      }
    }

    return nearestParticle;
  }

  private updatePointer(event: PointerEvent): void {
    const rect = this.domElement.getBoundingClientRect();

    this.pointer.x =
      ((event.clientX - rect.left) / rect.width) * 2 - 1;

    this.pointer.y =
      -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private readonly onPointerDown = (
    event: PointerEvent,
  ): void => {
    if (event.button !== 0) return;
    if (this.activePointerId !== null) return;

    this.updatePointer(event);

    this.raycaster.setFromCamera(
      this.pointer,
      this.camera,
    );

    const intersections = this.raycaster.intersectObject(
      this.mesh,
      false,
    );

    if (intersections.length === 0) return;

    const intersection = intersections[0];

    const particle = this.findNearestParticle(
      intersection.point,
    );

    if (!particle) return;

    this.selectedParticle = particle;
    this.activePointerId = event.pointerId;

    // 카메라 방향을 평면의 법선으로 사용
    this.camera.getWorldDirection(this.planeNormal);

    // 클릭 위치를 통과하는 평면 생성
    this.dragPlane.setFromNormalAndCoplanarPoint(
      this.planeNormal,
      intersection.point,
    );

    // 클릭 위치와 Particle 위치 사이의 차이 저장
    this.grabOffset.set(
      particle.position.x - intersection.point.x,
      particle.position.y - intersection.point.y,
      particle.position.z - intersection.point.z,
    );

    this.dragTarget.set(
      particle.position.x,
      particle.position.y,
      particle.position.z,
    );

    this.physicsTarget.set(
      this.dragTarget.x,
      this.dragTarget.y,
      this.dragTarget.z,
    );

    this.grabConstraint = new GrabConstraint(
      particle,
      this.physicsTarget,
      0.5,
    );

    this.physicsWorld.addConstraint(
      this.grabConstraint,
    );

    this.onGrabStateChange(true);
    event.stopImmediatePropagation();

    this.domElement.setPointerCapture(event.pointerId);
  };

  private readonly onPointerMove = (
    event: PointerEvent,
  ): void => {
    if (!this.selectedParticle) return;
    if (event.pointerId !== this.activePointerId) return;

    this.updatePointer(event);

    this.raycaster.setFromCamera(
      this.pointer,
      this.camera,
    );

    const intersection = this.raycaster.ray.intersectPlane(
      this.dragPlane,
      this.dragPoint,
    );

    if (!intersection) return;

    this.dragTarget
      .copy(this.dragPoint)
      .add(this.grabOffset);

    this.physicsTarget.set(
      this.dragTarget.x,
      this.dragTarget.y,
      this.dragTarget.z,
    );

    this.grabConstraint?.setTarget(
      this.physicsTarget,
    );
  };

  private releaseGrab(): void {
    const wasGrabbing = this.grabConstraint !== null;

    if (this.grabConstraint) {
      this.physicsWorld.removeConstraint(
        this.grabConstraint,
      );

      this.grabConstraint = null;
    }

    this.selectedParticle = null;
    this.activePointerId = null;

    if (wasGrabbing) {
      this.onGrabStateChange(false);
    }
  }

  private readonly onPointerUp = (
    event: PointerEvent,
  ): void => {
    if (event.pointerId !== this.activePointerId) {
      return;
    }

    this.releaseGrab();

    if (
      this.domElement.hasPointerCapture(event.pointerId)
    ) {
      this.domElement.releasePointerCapture(
        event.pointerId,
      );
    }
  };

  dispose(): void {
    this.domElement.removeEventListener(
      "pointerdown",
      this.onPointerDown,
      true,
    );

    this.domElement.removeEventListener(
      "pointermove",
      this.onPointerMove,
    );

    this.domElement.removeEventListener(
      "pointerup",
      this.onPointerUp,
    );

    this.domElement.removeEventListener(
      "pointercancel",
      this.onPointerUp,
    );

    this.domElement.removeEventListener(
      "lostpointercapture",
      this.onPointerUp,
    );

    const pointerId = this.activePointerId;

    this.releaseGrab();

    if (
      pointerId !== null &&
      this.domElement.hasPointerCapture(pointerId)
    ) {
      this.domElement.releasePointerCapture(pointerId);
    }
  }
}