import * as THREE from "three";
import type { VertexBinding } from "../physics/deformation/LatticeDeformer";
import type { PhysicsWorld } from "../physics/PhysicsWorld";
import { GrabConstraint } from "../physics/constraints/GrabConstraint";
import { Vector3 } from "../physics/math/Vector3";

/**
 * Where a drag goes instead of a local constraint.
 *
 * The shared room draws jellies that live on the server, so pulling one has
 * to be sent there rather than solved here. Raycasting, the drag plane and
 * pointer capture are the same either way, so only this part is swapped.
 */
export interface ExternalDrag {
  /** False refuses the drag, which is how someone else's jelly is left alone. */
  begin(point: Vector3, bodyId: string | null): boolean;
  move(point: Vector3): void;
  end(): void;
}

export class PointerInteraction {
  private enabled = true;
  private readonly camera: THREE.Camera;
  private readonly domElement: HTMLElement;
  /** A copy, because the raycaster takes a mutable list. */
  private readonly meshes: THREE.Mesh[];

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();

  private activePointerId: number | null = null;
  private readonly dragPlane = new THREE.Plane();
  private readonly planeNormal = new THREE.Vector3();
  private readonly dragPoint = new THREE.Vector3();
  private readonly grabOffset = new THREE.Vector3();
  private readonly dragTarget = new THREE.Vector3();
  /**
   * How far the view has been moved since this grab began.
   *
   * The drag plane is a plane in the world and the ray comes from the
   * camera, so moving the camera moves the point under a still pointer. The
   * camera does move on its own - it follows this client's jelly into the
   * next room - and without taking that back out, the jelly being held would
   * be yanked a room's width the moment the view caught up with it.
   */
  private readonly viewShift = new THREE.Vector3();

  private readonly physicsWorld: PhysicsWorld;
  private readonly getBinding: (intersection: THREE.Intersection) => VertexBinding | null;
  private grabConstraint: GrabConstraint | null = null;
  /** True while an external drag is in progress, which holds no constraint. */
  private dragging = false;
  private readonly physicsTarget = new Vector3();

  /** The body the current grab belongs to, so only that body is affected. */
  private grabbedBodyId: string | null = null;

  private readonly onGrabStateChange: (
    isGrabbing: boolean,
    bodyId: string | null,
  ) => void;

  private readonly external: ExternalDrag | null;

  constructor(
    camera: THREE.Camera,
    domElement: HTMLElement,
    meshes: readonly THREE.Mesh[],
    privateBinding: (intersection: THREE.Intersection) => VertexBinding | null,
    physicsWorld: PhysicsWorld,
    onGrabStateChange: (isGrabbing: boolean, bodyId: string | null) => void,
    external: ExternalDrag | null = null,
  ) {
    this.external = external;
    this.camera = camera;
    this.domElement = domElement;
    this.meshes = [...meshes];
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
    // Control belongs to moving the view, so it must not grab a jelly.
    if (event.ctrlKey) return;
    if (this.activePointerId !== null) return;

    this.updatePointer(event);

    this.raycaster.setFromCamera(
      this.pointer,
      this.camera,
    );

    // Sorted by distance, so the nearest jelly under the pointer wins.
    const intersections = this.raycaster.intersectObjects(
      this.meshes,
      false,
    );

    if (intersections.length === 0) return;

    const intersection = intersections[0];

    const binding = this.getBinding(intersection);
    if (!binding || !binding.particles.some((particle, i) => !particle.isFixed && binding.weights[i] > 0)) return;

    this.activePointerId = event.pointerId;
    this.grabbedBodyId = this.physicsWorld.bodyIdOf(binding.particles[0]);
    this.viewShift.set(0, 0, 0);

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
    if (this.external) {
      if (!this.external.begin(this.physicsTarget, this.grabbedBodyId)) {
        this.activePointerId = null;
        this.grabbedBodyId = null;
        return;
      }
      this.dragging = true;
    } else {
      this.grabConstraint = new GrabConstraint(binding, this.physicsTarget);
      this.physicsWorld.addConstraint(this.grabConstraint);
    }

    this.onGrabStateChange(true, this.grabbedBodyId);
    event.stopImmediatePropagation();

    this.domElement.setPointerCapture(event.pointerId);
  };

  private readonly onPointerMove = (
    event: PointerEvent,
  ): void => {
    if (!this.enabled) return;
    if (!this.grabConstraint && !this.dragging) return;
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
      .add(this.grabOffset)
      .sub(this.viewShift);

    this.physicsTarget.set(
      this.dragTarget.x,
      this.dragTarget.y,
      this.dragTarget.z,
    );

    if (this.external) this.external.move(this.physicsTarget);
    else this.grabConstraint?.setTarget(this.physicsTarget);
  };

  /**
   * Tells this drag that the view itself has moved.
   *
   * The pointer has not moved, so what is held should not move either: the
   * step is taken back out of the point the ray lands on. The jelly then
   * sits a little off the cursor until the player moves it, which is a far
   * smaller surprise than the jelly leaping across the new room.
   */
  shiftView(x: number, z: number, y: number = 0): void {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(y)) return;

    this.viewShift.x += x;
    this.viewShift.y += y;
    this.viewShift.z += z;
  }

  private releaseGrab(): void {
    const wasGrabbing = this.grabConstraint !== null || this.dragging;
    const bodyId = this.grabbedBodyId;

    if (this.dragging) {
      this.dragging = false;
      this.external?.end();
    }

    if (this.grabConstraint) {
      this.physicsWorld.removeConstraint(
        this.grabConstraint,
      );

      this.grabConstraint = null;
    }

    this.activePointerId = null;
    this.grabbedBodyId = null;

    if (wasGrabbing) {
      this.onGrabStateChange(false, bodyId);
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
