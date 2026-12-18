import { describe, expect, it, vi } from "vitest";
import { MiningScene } from "./MiningScene";
import { RoundGround } from "./RoundGround";
import * as THREE from "three";

/**
 * Exercises the input handlers without a WebGL renderer or a browser window.
 *
 * There is nothing to mine any more (2026-12-15), so what is left to get
 * right is small: a tap on a creature takes it up and starts no drag, a tap
 * on the ground starts one and lets go of the ride, and the right button
 * does neither - it only turns the view (2026-12-18).
 */
function input() {
  const scene = Object.create(MiningScene.prototype) as {
    blocked: boolean; press: { id: number; x: number; y: number } | null;
    renderer: { domElement: { setPointerCapture: ReturnType<typeof vi.fn>; style: { cursor: string } } };
    hitCreature: ReturnType<typeof vi.fn>;
    creatureTap: ReturnType<typeof vi.fn>;
    following: string | null;
    follow: (id: string | null) => void;
    down: (event: Partial<PointerEvent>) => void;
    up: (event: Partial<PointerEvent>) => void;
    cancel: () => void;
    move: (event: Partial<PointerEvent>) => void;
  };
  Object.assign(scene, {
    blocked: false, press: null, following: null, followChanged: null,
    renderer: { domElement: { setPointerCapture: vi.fn(), style: { cursor: "" } } },
    hitCreature: vi.fn(() => null),
    creatureTap: vi.fn(),
  });
  return scene;
}
const click = { button: 0, isPrimary: true, pointerId: 1, clientX: 50, clientY: 60 };

it("updates the same solar horizon for the detailed patch and globe shell", () => {
  const ground = new RoundGround();
  try {
    const [patch, shell] = ground.group.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
    const compile = (material: THREE.MeshStandardMaterial) => {
      const shader = {
        vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
        uniforms: { sunDirection: { value: new THREE.Vector3() } },
      };
      material.onBeforeCompile(shader as unknown as Parameters<typeof material.onBeforeCompile>[0],
        null as unknown as THREE.WebGLRenderer);
      expect(shader.vertexShader).toContain("terrainPosition = position;");
      expect(shader.fragmentShader).toContain("reflectedLight.directDiffuse *= sunlight;");
      return shader;
    };
    const patchShader = compile(patch.material);
    const shellShader = compile(shell.material);
    expect(shellShader.fragmentShader).toContain("patchForward");
    expect(patchShader.uniforms.sunDirection).toBe(shellShader.uniforms.sunDirection);

    const nextDirection = new THREE.Vector3(-1, 0, 0);
    ground.setSunDirection(nextDirection);
    expect(patchShader.uniforms.sunDirection.value.equals(nextDirection)).toBe(true);
  } finally {
    ground.dispose();
  }
});

describe("moon input", () => {
  it("selects a creature in front of the globe and starts dragging when it is behind", () => {
    const scene = input();
    const camera = new THREE.PerspectiveCamera(45, 1, 1, 100);
    camera.position.z = 10;
    camera.updateMatrixWorld();
    const shell = new THREE.Mesh(new THREE.SphereGeometry(5), new THREE.MeshBasicMaterial());
    const ground = Object.assign(Object.create(RoundGround.prototype), {
      shell, ground: { visible: false }, patchVisible: { value: 0 },
    });
    const hit = vi.fn(() => ({ id: "c1", distance: 16 }));
    Object.assign(scene, {
      hitCreature: Object.getPrototypeOf(scene).hitCreature,
      creatureClock: () => 0, camera, ground,
      ray: new THREE.Raycaster(), pointer: new THREE.Vector2(), creatures: { hit },
    });
    Object.assign(scene.renderer.domElement, {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 120 }),
    });
    scene.down(click);
    expect(scene.creatureTap).not.toHaveBeenCalled();
    expect(scene.press?.id).toBe(1);
    scene.up(click);
    hit.mockReturnValue({ id: "c1", distance: 4 });
    scene.down(click);
    expect(scene.creatureTap).toHaveBeenCalledWith("c1");
    shell.geometry.dispose();
    shell.material.dispose();
  });

  it("starts a drag on the ground and lets go of it on release", () => {
    const scene = input();
    scene.down(click);
    expect(scene.press).toEqual({ id: 1, x: 50, y: 60 });
    expect(scene.renderer.domElement.setPointerCapture).toHaveBeenCalledWith(1);
    scene.up(click);
    expect(scene.press).toBe(null);
  });

  it("opens a creature instead of dragging the ground under it, and rides it", () => {
    const scene = input();
    scene.hitCreature.mockReturnValue("c1");
    scene.down(click);
    expect(scene.creatureTap).toHaveBeenCalledWith("c1");
    expect(scene.following).toBe("c1");
    expect(scene.press).toBe(null);
    expect(scene.renderer.domElement.setPointerCapture).not.toHaveBeenCalled();
  });

  it("lets go of the ride when the ground is dragged, and not when the view turns", () => {
    const scene = input();
    // Turning the view is the right button, which the orbit control handles:
    // it rotates around what the camera looks at, so the ride survives it.
    scene.follow("c1");
    scene.down({ ...click, button: 2 });
    expect(scene.following).toBe("c1");
    scene.down({ ...click, pointerId: 2, isPrimary: false });
    expect(scene.following).toBe("c1");
    // Walking off is what lets go.
    scene.down(click);
    expect(scene.following).toBe(null);
    expect(scene.press?.id).toBe(1);
  });

  it("does nothing at all while a panel is open", () => {
    const scene = input();
    scene.blocked = true;
    scene.down(click);
    expect(scene.press).toBe(null);
    expect(scene.creatureTap).not.toHaveBeenCalled();
    expect(scene.hitCreature).not.toHaveBeenCalled();
  });

  it("ignores a second finger and a right button", () => {
    const scene = input();
    scene.down(click);
    scene.down({ ...click, pointerId: 2, isPrimary: false });
    expect(scene.press).toBe(null);
    scene.down({ ...click, button: 2 });
    expect(scene.press).toBe(null);
  });

  it("points the cursor at a creature it is hovering, and grabs otherwise", () => {
    const scene = input();
    scene.move(click);
    expect(scene.renderer.domElement.style.cursor).toBe("grab");
    scene.hitCreature.mockReturnValue("c1");
    scene.move(click);
    expect(scene.renderer.domElement.style.cursor).toBe("pointer");
  });
});
