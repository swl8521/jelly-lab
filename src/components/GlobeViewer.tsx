import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import "../App.css";
import { PhysicsWorld } from "../physics/PhysicsWorld";
import { FixedTimestep } from "../physics/FixedTimestep";
import { addJellyBody } from "../physics/createDemoSimulation";
import { materialOf } from "../physics/materialPresets";
import { Vector3 } from "../physics/math/Vector3";
import { Jelly } from "../objects/Jelly";
import { basisAt, globeLabel, globeShell, groundPatch } from "../objects/MoonGlobe";
import { namesThatFit } from "../objects/MoonMap";
import { type FloorLabel, disposeLabel } from "../objects/floorNames";
import { boxAround } from "../world/mapClip";
import {
  MAP_CREDIT, MOON_SPHERE_RADIUS, degreesOf, eastWest, latLonOf, namesIn,
  northSouth, placeOf, towards,
} from "../world/moon";
import { type Heights, loadHeights, radiusAt } from "../world/moonHeight";

/**
 * The round Moon on its own, to look at.
 *
 * The shared room is still flat, and will be until the rooms are cut out of a
 * sphere rather than a grid. This is how the round world gets looked at before
 * then: one jelly, no network, no rooms. `?globe=1`.
 *
 * It does not reuse `SceneManager`. That class is tuned for a flat world - its
 * camera, its sky and its floor all assume +y is up - and both the lab and the
 * shared room run on it. Teaching it two shapes of world is the job the shared
 * room needs doing properly, not something to do halfway here.
 */

/**
 * How far the ground patch reaches, in units.
 *
 * Past the horizon, which from a camera three units up on a ball of 173.74 is
 * 32 units away. That is what lets the coarse shell be sunk out of the way:
 * if the patch stopped short of the horizon the shell would have to meet it
 * where the player can see, and a shell cannot be both coarse and flush.
 *
 * Fifty-six rather than thirty-two because the camera stands six units behind
 * the jelly and the patch is only rebuilt once the jelly is `PATCH_SLACK`
 * from where it was centred.
 */
const PATCH_HALF = 56;
/** How many samples across. See `PATCH_NEARNESS`: they bunch in the middle. */
const PATCH_ACROSS = 151;
/** How far the player may walk before the patch is rebuilt around them. */
const PATCH_SLACK = 6;
/** How many steps of longitude the coarse ball is drawn with. */
const SHELL_SEGMENTS = 192;
/** How far over the ground a name floats, in units. */
const NAME_CLEARANCE = 0.125;
const NAME_COLOUR = "#1a1d22";
/** How many texture samples a name lying flat is given. */
const NAME_SHARPNESS = 4;

/** How hard a key press pushes, per second. */
const PUSH = 7;
/** And how fast a jelly may be pushed. */
const TOP_SPEED = 4;
const JUMP = 4;

const KEYS: Record<string, "north" | "south" | "east" | "west" | "jump"> = {
  ArrowUp: "north", KeyW: "north",
  ArrowDown: "south", KeyS: "south",
  ArrowRight: "east", KeyD: "east",
  ArrowLeft: "west", KeyA: "west",
  Space: "jump",
};

function meshOf(lattice: ReturnType<typeof globeShell>): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(lattice.indices, 1));
  geometry.setAttribute("position", new THREE.BufferAttribute(lattice.positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(lattice.colours, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

export default function GlobeViewer() {
  const container = useRef<HTMLDivElement>(null);
  const [where, setWhere] = useState("");

  useEffect(() => {
    const host = container.current;
    if (!host) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05060a);

    const camera = new THREE.PerspectiveCamera(
      55, host.clientWidth / host.clientHeight, 0.05, 4000,
    );

    scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x20201c, 0.55));
    const sun = new THREE.DirectionalLight(0xfff6e8, 2.1);
    scene.add(sun);

    // Everything is drawn around the centre of the Moon, which is 173.74 units
    // away: a group the surface is pulled back to the origin by keeps the
    // numbers the renderer works in small.
    const world = new THREE.Group();
    scene.add(world);

    const ground = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true }),
    );
    const shell = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true }),
    );
    world.add(ground, shell);

    // --- physics
    const physics = new PhysicsWorld();
    physics.floorCollisionEnabled = true;
    physics.floorFriction = 0.55;
    physics.solverIterations = 5;
    physics.angularMomentumCorrectionEnabled = true;
    // No walls: a ball has no edges to fall off.
    physics.wallCollisionEnabled = false;
    physics.roundWorld = {
      centre: new Vector3(0, 0, 0),
      radiusAt: () => MOON_SPHERE_RADIUS,
    };

    // Dropped from above the ground, never inside it: a particle that starts
    // below the surface is thrown out of it over one step, which launches the
    // jelly instead of landing it.
    const start = towards(0, 0);
    const body = addJellyBody(
      physics,
      "globe",
      new Vector3(
        start.x * (MOON_SPHERE_RADIUS + 3),
        start.y * (MOON_SPHERE_RADIUS + 3),
        start.z * (MOON_SPHERE_RADIUS + 3),
      ),
      materialOf("standard"),
    );
    const jelly = new Jelly(body.lattice);
    world.add(jelly.mesh);

    let heights: Heights | null = null;
    let drawnAt: { x: number; y: number; z: number } | null = null;

    const rebuildGround = (at: { x: number; y: number; z: number }) => {
      ground.geometry.dispose();
      ground.geometry = meshOf(groundPatch(at, PATCH_HALF, PATCH_ACROSS, heights));
      drawnAt = at;
    };
    const rebuildShell = () => {
      shell.geometry.dispose();
      shell.geometry = meshOf(globeShell(SHELL_SEGMENTS, heights));
    };

    // --- names on the ground
    const names = new THREE.Group();
    world.add(names);
    const drawn = new Map<string, FloorLabel>();

    const rebuildNames = (at: { x: number; y: number; z: number }) => {
      const place = latLonOf(at.x, at.y, at.z);
      // The gazetteer is held as flat floor coordinates, so the names near a
      // point are still found on the flat map and then put back on the ball.
      // `namesThatFit` measures in units too, and a unit of ground is a unit
      // of ground whichever shape the world is.
      const wanted = namesThatFit(namesIn(boxAround(placeOf(place.lat, place.lon))));
      const keep = new Set(wanted.map((one) => one.name));

      for (const [name, label] of drawn) {
        if (keep.has(name)) continue;
        names.remove(label);
        disposeLabel(label);
        drawn.delete(name);
      }

      for (const one of wanted) {
        if (drawn.has(one.name)) continue;

        const degrees = degreesOf(one.x, one.z);
        const direction = towards(degrees.lat, degrees.lon);
        const label = globeLabel(
          one.name, direction, NAME_CLEARANCE, NAME_SHARPNESS, NAME_COLOUR,
          heights ? (x, y, z) => radiusAt(heights!, x, y, z) : undefined,
        );
        if (!label) continue;

        names.add(label);
        drawn.set(one.name, label);
      }
    };

    const clearNames = () => {
      for (const [, label] of drawn) {
        names.remove(label);
        disposeLabel(label);
      }
      drawn.clear();
    };

    rebuildShell();
    rebuildGround(start);
    rebuildNames(start);

    void loadHeights().then((loaded) => {
      if (!loaded) return;
      heights = loaded;
      physics.roundWorld = {
        centre: new Vector3(0, 0, 0),
        radiusAt: (x, y, z) => radiusAt(loaded, x, y, z),
      };
      rebuildShell();
      if (drawnAt) {
        rebuildGround(drawnAt);
        // The names were printed on a smooth ball, so they go and come back
        // on the ground they belong to.
        clearNames();
        rebuildNames(drawnAt);
      }
    });

    // --- keys
    const held = new Set<string>();
    const down = (event: KeyboardEvent) => {
      const action = KEYS[event.code];
      if (!action) return;
      event.preventDefault();
      held.add(action);
    };
    const up = (event: KeyboardEvent) => {
      const action = KEYS[event.code];
      if (action) held.delete(action);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);

    const centreOf = () => {
      const particles = body.lattice.getParticles();
      const sum = new Vector3(0, 0, 0);
      for (const particle of particles) sum.add(particle.position);
      return sum.multiplyScalar(1 / particles.length);
    };

    const steer = (deltaTime: number) => {
      if (held.size === 0) return;

      const middle = centreOf();
      const { up: outward, east, north } = basisAt(middle.x, middle.y, middle.z);
      const push = new Vector3(0, 0, 0);

      if (held.has("north")) push.add(new Vector3(north.x, north.y, north.z));
      if (held.has("south")) push.sub(new Vector3(north.x, north.y, north.z));
      if (held.has("east")) push.add(new Vector3(east.x, east.y, east.z));
      if (held.has("west")) push.sub(new Vector3(east.x, east.y, east.z));

      const particles = body.lattice.getParticles();

      if (push.lengthSquared() > 0) {
        push.normalize().multiplyScalar(PUSH * deltaTime);

        // Only up to the top speed, measured across the ground rather than
        // through it: falling is not walking.
        for (const particle of particles) {
          const along = particle.velocity.dot(
            new Vector3(outward.x, outward.y, outward.z),
          );
          const tangentSpeed = Math.sqrt(
            Math.max(0, particle.velocity.lengthSquared() - along * along),
          );
          if (tangentSpeed < TOP_SPEED) particle.velocity.add(push);
        }
      }

      if (held.has("jump")) {
        held.delete("jump");
        for (const particle of particles) {
          particle.velocity.add(
            new Vector3(outward.x, outward.y, outward.z).multiplyScalar(JUMP),
          );
        }
      }
    };

    // --- loop
    const timestep = new FixedTimestep();
    let running = true;
    let last = performance.now();

    const frame = () => {
      if (!running) return;

      const now = performance.now();
      const deltaTime = Math.min(0.05, (now - last) / 1000);
      last = now;

      steer(deltaTime);
      timestep.update(deltaTime, (step: number) => physics.step(step));
      jelly.update();

      const middle = centreOf();
      const { up: outward, north } = basisAt(middle.x, middle.y, middle.z);

      // The ground is only rebuilt once the player has walked away from the
      // middle of the patch they are on.
      if (drawnAt) {
        const drawn = new Vector3(drawnAt.x, drawnAt.y, drawnAt.z).normalize();
        const apart = Math.acos(
          Math.min(1, Math.max(-1,
            drawn.dot(middle.clone().normalize()),
          )),
        ) * MOON_SPHERE_RADIUS;

        if (apart > PATCH_SLACK) {
          const to = middle.clone().normalize();
          rebuildGround(to);
          rebuildNames(to);
        }
      }

      // Over the shoulder: up is out from the centre, so the horizon stays
      // level wherever on the ball the jelly is.
      camera.up.set(outward.x, outward.y, outward.z);
      camera.position.set(
        middle.x + outward.x * 3 - north.x * 6,
        middle.y + outward.y * 3 - north.y * 6,
        middle.z + outward.z * 3 - north.z * 6,
      );
      camera.lookAt(middle.x, middle.y, middle.z);

      // The sun comes from over the equator, so there is a terminator to see.
      sun.position.set(middle.x + 400, middle.y + 150, middle.z + 400);
      sun.target.position.set(middle.x, middle.y, middle.z);
      sun.target.updateMatrixWorld();

      const place = latLonOf(middle.x, middle.y, middle.z);
      // East and west rather than a signed number: walking east over the
      // antimeridian reads as east turning into west, instead of as 180
      // jumping to -180 and looking like a fault.
      setWhere(
        `${northSouth(place.lat)} ${eastWest(place.lon)}`
        + ` · 고도 ${((middle.length() - MOON_SPHERE_RADIUS) * 10).toFixed(2)}km`,
      );

      renderer.render(scene, camera);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);

    const resize = () => {
      if (!host.clientWidth || !host.clientHeight) return;
      renderer.setSize(host.clientWidth, host.clientHeight);
      camera.aspect = host.clientWidth / host.clientHeight;
      camera.updateProjectionMatrix();
    };
    window.addEventListener("resize", resize);

    return () => {
      running = false;
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("resize", resize);
      clearNames();
      jelly.dispose();
      ground.geometry.dispose();
      ground.material.dispose();
      shell.geometry.dispose();
      shell.material.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return (
    <div style={{ position: "fixed", inset: 0, background: "#05060a" }}>
      <div ref={container} style={{ position: "absolute", inset: 0 }} />
      <div className="globe-readout">{where}</div>
      <div className="globe-help">
        방향키 또는 WASD로 이동 · 스페이스로 점프 · 한 방향으로 계속 가면 제자리로 돌아옵니다
      </div>
      <div className="globe-credit">{MAP_CREDIT}</div>
    </div>
  );
}
