import * as THREE from "three";
import type { VertexBinding } from "../physics/deformation/LatticeDeformer";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import { GrabConstraint } from "../physics/constraints/GrabConstraint";
import { Vector3 } from "../physics/math/Vector3";

export class PointerInteraction {
  private enabled = true;
  private readonly camera: THREE.Camera;
  private readonly domElement: HTMLElement;
  private readonly mesh: THREE.Mesh;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();

  private activePointerId: number | null = null;
  private readonly dragPlane = new THREE.Plane();
  private readonly planeNormal = new THREE.Vector3();
  private readonly dragPoint = new THREE.Vector3();
  private readonly grabOffset = new THREE.Vector3();
  private readonly dragTarget = new THREE.Vector3();

  private readonly physicsWorld: PhysicsWorld;
  private readonly getBinding: (intersection: THREE.Intersection) => VertexBinding | null;
  private grabConstraint: GrabConstraint | null = null;
  private readonly physicsTarget = new Vector3();

  private readonly onGrabStateChange: (
    isGrabbing: boolean,
  ) => void;

  constructor(
    camera: THREE.Camera,
    domElement: HTMLElement,
    mesh: THREE.Mesh,
    privateBinding: (intersection: THREE.Intersection) => VertexBinding | null,
    physicsWorld: PhysicsWorld,
    onGrabStateChange: (isGrabbing: boolean) => void,
  ) {
    this.camera = camera;
    this.domElement = domElement;
    this.mesh = mesh;
    this.getBinding = privateBinding;
    this.physicsWorld = physicsWorld;
    this.onGrabStateChange = onGrabStateChange;

    this.domElement.addEventListener(
      "pointerdown",
      this.onPointerDown,
      { capture: true },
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
    if (!this.enabled) return;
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

    const binding = this.getBinding(intersection);
    if (!binding || !binding.particles.some((particle, i) => !particle.isFixed && binding.weights[i] > 0)) return;

    this.activePointerId = event.pointerId;

    // 카메라 방향을 평면의 법선으로 사용
    this.camera.getWorldDirection(this.planeNormal);

    // 클릭 위치를 통과하는 평면 생성
    this.dragPlane.setFromNormalAndCoplanarPoint(
      this.planeNormal,
      intersection.point,
    );

    this.physicsTarget.set(0, 0, 0);
    binding.particles.forEach((particle, i) => {
      this.physicsTarget.x += binding.weights[i] * particle.position.x;
      this.physicsTarget.y += binding.weights[i] * particle.position.y;
      this.physicsTarget.z += binding.weights[i] * particle.position.z;
    });
    this.grabOffset.set(
      this.physicsTarget.x - intersection.point.x,
      this.physicsTarget.y - intersection.point.y,
      this.physicsTarget.z - intersection.point.z,
    );
    this.grabConstraint = new GrabConstraint(binding, this.physicsTarget);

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
    if (!this.enabled) return;
    if (!this.grabConstraint) return;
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

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.cancelGrab();
  }

  private cancelGrab(): void {
    const pointerId = this.activePointerId;
    this.releaseGrab();
    if (pointerId !== null && this.domElement.hasPointerCapture(pointerId)) {
      this.domElement.releasePointerCapture(pointerId);
    }
  }

  dispose(): void {
    this.domElement.removeEventListener(
      "pointerdown",
      this.onPointerDown,
      { capture: true },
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

    this.cancelGrab();
  }
}
