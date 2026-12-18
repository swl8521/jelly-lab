import { APOLLO_PLACE, miningStartPose } from "../shared/miningPlaces";
import { MOON_SPHERE_RADIUS, latLonOf, towards } from "../world/moon";
import { MoonSky, type SkyBody } from "./MoonSky";
import { MarsOrbit, type MarsOrbitStatus } from "./MarsOrbit";
import { MarsFlight } from "./MarsFlight";
import { SkyLabels } from "./SkyLabels";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundGround } from "./RoundGround";
import { aimOrbitAxis } from "./orbitAxis";
import { headingAt } from "./compass";
import { CreatureLayer } from "./CreatureLayer";
import { StoneField } from "./StoneField";
import { type Creature } from "../shared/creatures";
import { type MoonStone } from "../shared/stones";

/**
 * The Moon, and whatever is living on it.
 *
 * There is nothing to mine here any more (2026-12-15 사용자 기획): no rocks in
 * the ground, no health, no chips, no bars. What is left is a ball a person
 * can walk around and look at - the camera, the drag, the compass, the place
 * names, and the creatures that came out of the site's own crawler traffic.
 */
/**
 * How far the camera may rise above the ground, in units.
 *
 * Far enough to hold the whole ball **from the side as well**. With a 48°
 * lens the Moon's 173.74 units fit from 428 off its middle; straight overhead
 * that is 254 above the ground, but the camera may lean to 79°, and from
 * there the same height is only 357 off the middle - the ball runs off the
 * bottom of the screen (2026-12-15 사용자 확인). Leaning that far and still
 * holding it takes 380 (√(174² + 380² + 2·174·380·cos79°) = 437).
 *
 * That is the floor. A tall narrow window is narrower still across, so
 * `heightForBall` works the real one out from the window as it is and this
 * only says how low it may go.
 */
const MOST_HEIGHT = 380;
/**
 * Above this height the fine patch is put away and only the shell is drawn.
 *
 * The patch joins the shell at its rim. From high up its extra detail is
 * below a screen pixel, so only the full shell is worth drawing.
 */
const GLOBE_FROM = 120;
/** The height a creature is drawn its own size at; above it, it grows. */
const CLOSE_ENOUGH = 24;
/** How far the camera may lean off the local up, as the controls allow. */
const MOST_LEAN = Math.PI * 0.44;
/** A margin of sky round the ball at the top of the climb. */
const SKY = 1.06;

/**
 * How high the camera has to stand for the whole ball to be on the screen.
 *
 * Measured from the ground, at the worst lean, with the narrow side of the
 * window: a phone held upright is 48° tall but half that across, and a ball
 * that fits top to bottom there still runs off both sides.
 */
function heightForBall(fov: number, aspect: number): number {
  const half = Math.atan(Math.tan((fov / 2) * Math.PI / 180) * Math.min(1, aspect));
  const reach = MOON_SPHERE_RADIUS / Math.sin(half) * SKY;
  const lean = Math.cos(MOST_LEAN) * MOON_SPHERE_RADIUS;
  // The far root of h² + 2·R·cos(lean)·h + R² = reach².
  const height = -lean + Math.sqrt(lean * lean + reach * reach - MOON_SPHERE_RADIUS ** 2);
  return Math.max(MOST_HEIGHT, Math.min(900, height));
}

export class MiningScene {
  private scene = new THREE.Scene();
  // Far enough for the whole ball from the top of the climb: a phone held
  // upright climbs to 869, which puts the Moon's far side 1,217 away. The
  // near plane goes out with it rather than down, because nothing is ever
  // closer than `minDistance` and depth precision is the ratio of the two.
  private camera = new THREE.PerspectiveCamera(48, 1, 0.3, 3600);
  private sky = new MoonSky();
  private readonly skyLabels: SkyLabels;
  private marsOrbit: MarsOrbit | null = null;
  private skyNames: Readonly<Record<SkyBody, string>> | null = null;
  private marsFlight: MarsFlight | null = null;
  private marsTap: (() => void) | null = null;
  private sun = new THREE.DirectionalLight(0xfff4df, 3);
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private ground = new RoundGround([APOLLO_PLACE]);
  /**
   * The Moon's creatures, and where to get the time they live by.
   *
   * The clock is the server's, handed in rather than read here: every
   * creature's position comes out of it, so a browser whose own clock is two
   * minutes out would draw them all somewhere nobody else sees them.
   */
  private creatures = new CreatureLayer();
  /** The stones standing on the ground, as the room last said. */
  private stones = new StoneField();
  private creatureClock: (() => number) | null = null;
  private creatureTap: ((id: string) => void) | null = null;
  /**
   * The creature the camera is following, and who to tell when it lets go.
   *
   * A creature crosses 1,200km in ten minutes, so walking to a coordinate
   * does not work any more (로드맵 A절 3-사). This is what replaced it: the
   * view rides along until the person touches the ground.
   */
  private following: string | null = null;
  private followChanged: ((id: string | null) => void) | null = null;
  /** The page's compass dial, and the bearing last written to it. */
  private compass: HTMLElement | null = null;
  private compassAt = NaN;
  private controls: OrbitControls;
  private ray = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private frame = 0;
  private observer: ResizeObserver;
  private lastCoords = "";
  /** How high the camera may climb, for the window as it is now. */
  private topHeight = MOST_HEIGHT;
  /** The drag in hand: where it last was, so the ground follows the finger. */
  private press: { id: number; x: number; y: number } | null = null;
  private blocked = false;
  private disposed = false;

  private report: (coords: { lat: number; lon: number }) => void;
  private readonly observationClock: () => number;

  constructor(host: HTMLElement,
    start: { lat: number; lon: number },
    report: (coords: { lat: number; lon: number }) => void,
    failed: () => void,
    observationClock: () => number = Date.now) {
    this.report = report;
    this.observationClock = observationClock;
    this.down = this.down.bind(this); this.move = this.move.bind(this);
    this.up = this.up.bind(this); this.cancel = this.cancel.bind(this);
    this.scene.background = new THREE.Color(0x080a10);
    this.scene.add(this.sky);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    host.append(this.renderer.domElement);
    this.skyLabels = new SkyLabels(host, this.sky.labelTargets, () => {
      if (!this.blocked && !this.marsOrbit) this.marsTap?.();
    });
    this.scene.add(this.ground.group, this.creatures.group, this.stones.group,
      new THREE.AmbientLight(0xffffff, 0.2), this.sun);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 4; this.controls.maxDistance = MOST_HEIGHT;
    this.controls.maxPolarAngle = MOST_LEAN;
    // 4 to 280 is a wheel's turn either way, and the dolly is multiplicative,
    // so a notch of the old speed would have made the climb eighty of them.
    this.controls.zoomSpeed = 1.8;
    this.controls.mouseButtons = { LEFT: undefined, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.touches = { ONE: undefined, TWO: THREE.TOUCH.DOLLY_ROTATE };
    this.standAt(start);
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
      this.skyLabels.resize(width, height);
      this.renderer.setSize(width, height); this.camera.aspect = width / Math.max(1, height); this.camera.updateProjectionMatrix();
      this.topHeight = heightForBall(this.camera.fov, this.camera.aspect);
      this.controls.maxDistance = this.topHeight;
    });
    this.observer.observe(host);
    void this.ground.load().then(() => { if (!this.disposed && !this.ground.loaded) failed(); }).catch(() => { if (!this.disposed) failed(); });
    this.tell(); this.animate();
  }

  setSkyNames(names: Readonly<Record<SkyBody, string>>, marsAction?: string) {
    this.skyNames = names;
    this.skyLabels.setNames(names, marsAction);
    this.marsOrbit?.setSkyNames(names);
  }

  watchMars(tap: () => void) { this.marsTap = tap; }

  enterMarsOrbit(changed: (status: MarsOrbitStatus) => void) {
    if (this.marsOrbit) return;
    const canvas = this.renderer.domElement;
    const rotation = this.camera.quaternion.clone();
    // Discard remaining drag inertia without changing the saved Moon view.
    this.controls.saveState();
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.reset();
    this.controls.enableDamping = true;
    this.camera.quaternion.copy(rotation);
    this.controls.disconnect();
    this.cancel();
    this.follow(null);
    try {
      this.marsFlight = new MarsFlight(this.camera, this.sky.marsCenter());
      this.marsOrbit = new MarsOrbit(canvas, changed);
      if (this.skyNames) this.marsOrbit.setSkyNames(this.skyNames);
    } catch {
      this.marsFlight?.dispose();
      this.marsFlight = null;
      this.controls.connect(canvas);
      changed("error");
    }
  }

  leaveMarsOrbit() {
    if (!this.marsOrbit) return;
    this.marsFlight?.dispose();
    this.marsFlight = null;
    this.marsOrbit.dispose();
    this.marsOrbit = null;
    this.controls.connect(this.renderer.domElement);
    this.controls.enabled = !this.blocked;
  }

  handleMarsKey(event: KeyboardEvent) {
    this.marsOrbit?.handleKey(event);
  }

  /**
   * Stands the view on a place, looking north.
   *
   * The caller supplies the visit's starting point.
   */
  standAt(where: { lat: number; lon: number }) {
    if (this.marsOrbit) return;
    const spot = towards(where.lat, where.lon);
    const start = new THREE.Vector3(spot.x, spot.y, spot.z);
    const pose = miningStartPose(this.ground.radiusAt(start.x, start.y, start.z), start);
    this.controls.target.copy(pose.target);
    this.camera.up.copy(pose.up); this.camera.position.copy(pose.camera);
    aimOrbitAxis(this.controls, pose.up); this.controls.update();
    this.press = null;
    this.tell();
  }

  /**
   * Stands the view somewhere else on the ball, keeping the lean and height.
   *
   * The camera is swung around the Moon's middle rather than moved, so the
   * ground arrives under it at the same distance and tilt as before.
   */
  goTo(where: { x: number; y: number; z: number }) {
    if (!this.swingTo(where)) return;
    this.press = null;
    this.tell();
  }

  /**
   * Swings the camera around the Moon's middle until it looks at this point.
   *
   * The lean and the height are kept, so the ground arrives under the camera
   * at the same distance and tilt as before. Says whether it moved.
   */
  private swingTo(where: { x: number; y: number; z: number }): boolean {
    const next = new THREE.Vector3(where.x, where.y, where.z).normalize();
    if (!next.lengthSq()) return false;
    const old = this.controls.target.clone().normalize();
    this.camera.position.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(old, next));
    this.controls.target.copy(next).multiplyScalar(this.ground.radiusAt(next.x, next.y, next.z));
    this.camera.up.copy(next); aimOrbitAxis(this.controls, next); this.controls.update();
    return true;
  }

  /**
   * Follows one creature with the camera, or nothing at all.
   *
   * The only way to keep watching something that is crossing the Moon. A tap
   * on a creature takes it up (2026-12-18); dragging the ground lets go,
   * because a view that would not stay put would be worse than no view.
   * Turning the view is not letting go - the right button only rotates
   * around what the camera is already looking at, so it keeps the ride.
   */
  follow(id: string | null) {
    if (this.following === id) return;
    this.following = id;
    this.followChanged?.(id);
  }

  /** What to call when the camera takes up or lets go of a creature. */
  watchFollow(changed: (id: string | null) => void) {
    this.followChanged = changed;
  }

  /**
   * Which way the view faces along the ground: degrees clockwise from north.
   *
   * Taken from the camera's own rotation rather than its world matrix. The
   * matrix is only rebuilt when the frame is drawn, so during a drag it is a
   * frame behind, and a dial that lags the ground under it is worse than no
   * dial at all.
   */
  heading(): number {
    const up = this.controls.target.clone().normalize();
    const screenUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    return headingAt(up, screenUp);
  }

  /**
   * The dial the page turns as the view turns. Null takes it off again.
   *
   * The scene writes to it rather than telling the page, because a bearing
   * changes every frame of a drag and a frame is no time to be re-rendering
   * a page. One custom property, read by the dial's own transform.
   */
  setCompass(dial: HTMLElement | null) {
    this.compass = dial;
    this.compassAt = NaN;
  }

  /**
   * What the room says is living on the Moon, and the server's clock.
   *
   * Told again on every reply. Nothing is drawn before the first one, which
   * is also what a build with no register looks like.
   */
  setCreatures(rows: readonly Creature[], clock: () => number) {
    this.creatures.set(rows);
    this.creatureClock = clock;
  }

  /**
   * What the room says is standing on the ground.
   *
   * Told again on every reply. A stone does not move, so the field redraws
   * only when this changes or the view does.
   */
  setStones(rows: readonly MoonStone[]) {
    this.stones.set(rows);
  }

  /** What to call when a creature is tapped: the page opens its reading. */
  watchCreatures(tap: (id: string) => void) {
    this.creatureTap = tap;
  }

  /** The relief the map draws, once it is in. Null until then. */
  relief() { return this.ground.relief; }

  /** Which way the view is pointing, as a unit direction: where the map says "you". */
  facing() { return this.controls.target.clone().normalize(); }

  setBlocked(blocked: boolean) { this.blocked = blocked; this.controls.enabled = !blocked; this.cancel(); }

  /** Says where the view is standing now, in latitude and longitude. */
  private tell() {
    const focus = this.controls.target.clone().normalize();
    const coords = latLonOf(focus.x, focus.y, focus.z);
    this.lastCoords = `${coords.lat.toFixed(3)}:${coords.lon.toFixed(3)}`;
    this.report(coords);
  }

  /** Which creature is under this point on the screen, if any. */
  private hitCreature(x: number, y: number): string | null {
    // Falsy rather than null: the input tests build a scene without running
    // the field initialisers, and a scene that was never told the clock has
    // no creatures to hit either way.
    if (!this.creatureClock) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1);
    this.ray.setFromCamera(this.pointer, this.camera);
    const hit = this.creatures.hit(this.ray);
    return hit && hit.distance < this.ground.hitDistance(this.ray) ? hit.id : null;
  }

  private down(event: PointerEvent) {
    if (this.blocked || this.marsOrbit) return;
    // The right button is the orbit control's rotate, and rotating is not
    // going anywhere: the camera keeps the creature it is riding.
    if (event.button !== 0) { this.cancel(); return; }
    if (!event.isPrimary) { this.cancel(); return; }
    // A creature first: it floats above the ground, so a tap on one must not
    // start a drag under it. The tap takes the creature up as well as
    // opening its reading - it is somewhere else every minute, so a reading
    // without the camera on it is a reading of something out of sight.
    const met = this.hitCreature(event.clientX, event.clientY);
    if (met !== null) {
      this.follow(met);
      this.creatureTap?.(met);
      this.press = null;
      return;
    }
    // Walking off lets go of whatever the camera was riding.
    this.follow(null);
    this.press = { id: event.pointerId, x: event.clientX, y: event.clientY };
    this.renderer.domElement.setPointerCapture(event.pointerId);
  }
  private move(event: PointerEvent) {
    const press = this.press;
    if (this.blocked || this.marsOrbit) return;
    if (!press) {
      const over = this.hitCreature(event.clientX, event.clientY) !== null;
      this.renderer.domElement.style.cursor = over ? "pointer" : "grab";
      return;
    }
    if (press.id !== event.pointerId) return;
    const dx = event.clientX - press.x, dy = event.clientY - press.y;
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
    press.x = event.clientX; press.y = event.clientY;
  }
  private up(event: PointerEvent) {
    if (this.press?.id !== event.pointerId) return;
    this.cancel();
  }
  private cancel() { this.press = null; }

  /** Turns the dial to where north is now, when it has moved enough to see. */
  private turnCompass() {
    const dial = this.compass;
    if (!dial) return;
    const heading = this.heading();
    // A quarter of a degree is under a pixel at the dial's size, and writing
    // a property is a style the browser has to work out again.
    if (Math.abs(heading - this.compassAt) < 0.25) return;
    this.compassAt = heading;
    dial.style.setProperty("--mining-heading", `${heading.toFixed(1)}deg`);
  }

  private animate = () => {
    if (this.disposed) return;
    this.frame = requestAnimationFrame(this.animate);
    if (!document.hidden) {
      if (this.marsOrbit) {
        if (!this.marsFlight) {
          this.marsOrbit.draw(this.renderer, this.camera.aspect, this.observationClock());
        } else if (this.marsFlight.draw(this.renderer, this.scene, this.sky, this.marsOrbit,
          this.camera.aspect, this.observationClock())) {
          this.marsFlight.dispose();
          this.marsFlight = null;
          this.marsOrbit.completeArrival();
        }
        return;
      }
      this.controls.update();
      // Riding a creature: where it is now is where the view looks, every
      // frame, because it is somewhere else every frame.
      if (this.following !== null && this.creatureClock) {
        const spot = this.creatures.placeOf(this.following, this.creatureClock());
        if (spot) this.swingTo(spot);
        // It left the Moon while the camera was on it.
        else this.follow(null);
      }
      const focus = this.controls.target.clone().normalize();
      const radius = this.ground.radiusAt(focus.x, focus.y, focus.z);
      const shift = focus.clone().multiplyScalar(radius).sub(this.controls.target);
      this.controls.target.add(shift); this.camera.position.add(shift);
      const cameraRadius = this.ground.radiusAt(this.camera.position.x, this.camera.position.y, this.camera.position.z) + 0.8;
      if (this.camera.position.length() < cameraRadius) this.camera.position.setLength(cameraRadius);
      // How high the camera stands: what is worth drawing follows from it.
      const height = this.camera.position.distanceTo(this.controls.target);
      const close = height < GLOBE_FROM;
      this.ground.setDetail(close);
      this.stones.group.visible = close;
      this.ground.draw(this.controls.target);
      const coords = latLonOf(focus.x, focus.y, focus.z);
      const coordsKey = `${coords.lat.toFixed(3)}:${coords.lon.toFixed(3)}`;
      if (coordsKey !== this.lastCoords) {
        this.lastCoords = coordsKey;
        this.report(coords);
      }
      this.turnCompass();
      // High up the view stops looking at the ground under it and looks at
      // the middle of the ball, which is what puts the whole Moon on the
      // screen rather than half of it (2026-12-15 사용자 확인). Eased in, so
      // that the ground does not swing away the moment the climb begins.
      const far = Math.min(1, Math.max(0, (height - GLOBE_FROM) / (this.topHeight - GLOBE_FROM)));
      if (far > 0) {
        const eased = far * far * (3 - 2 * far);
        this.camera.lookAt(this.controls.target.clone().multiplyScalar(1 - eased));
      }
      if (this.creatureClock) {
        // Grown with the height: a creature is about a unit across, which
        // from 280 units up is nothing at all. Drawn this way it stays the
        // size it is at walking height, as the map's dots do.
        this.creatures.setLift(Math.max(1, height / CLOSE_ENOUGH));
        this.creatures.draw(focus, this.creatureClock(), performance.now(),
          (x, y, z) => this.ground.radiusAt(x, y, z));
      }
      // Not from up there: a stone is a tenth of a unit, and rebuilding the
      // field for a drag that crosses continents is work nobody sees.
      if (close) {
        // Grown with the height, but by its root: a stone that held its
        // size on the screen became a mountain among the craters.
        this.stones.setLift(Math.sqrt(height / 8));
        this.stones.draw(focus, (x, y, z) => this.ground.radiusAt(x, y, z));
      }
      this.sun.position.copy(this.sky.update(this.camera.position, this.observationClock())).normalize();
      this.ground.setSunDirection(this.sun.position);
      this.renderer.render(this.scene, this.camera);
      this.skyLabels.draw(this.camera, this.ground);
    }
  };

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.frame); this.observer.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.down); canvas.removeEventListener("pointermove", this.move);
    canvas.removeEventListener("pointerup", this.up); canvas.removeEventListener("pointercancel", this.cancel);
    window.removeEventListener("blur", this.cancel); document.removeEventListener("visibilitychange", this.cancel);
    this.creatures.dispose(); this.stones.dispose();
    this.sky.dispose();
    this.skyLabels.dispose();
    this.marsFlight?.dispose();
    this.marsOrbit?.dispose();
    this.controls.dispose(); this.ground.dispose();
    this.renderer.dispose(); canvas.remove();
  }
}
