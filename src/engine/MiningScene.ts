import { APOLLO_DIRECTION, APOLLO_PLACE, REGION_NAME_COST, regionName, miningStartPose } from "../shared/miningPlaces";
import { MOON_SPHERE_RADIUS, latLonOf, towards } from "../world/moon";
import { MiningHealth, CLICKS_PER_ROCK } from "../shared/MiningHealth";
import { specimenAppearance } from "../shared/rockCatalog";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundGround } from "./RoundGround";
import { groundHit } from "./walkTo";
import { aimOrbitAxis } from "./orbitAxis";
import { headingAt } from "./compass";
import { CreatureLayer } from "./CreatureLayer";
import { type Creature } from "../shared/creatures";
import { spherePartition } from "../shared/partition";
import { flagUrl } from "../shared/countries";
import { rockSites, harvestTargets, pressDuration, areaRadius, goneRocks, isShared, siteGap, setReach,
  AREA_LIMIT_MAX, type MiningSave } from "../shared/mining";
import { makeLunarMineral, mineralAt } from "../objects/LunarMineral";
import { type RockEvent } from "../shared/miningEvents";

/** A rock does not vanish: it bursts into this many chips. */
const CHIPS_PER_ROCK = 7;
/** How many fly off a rock that is only being chipped at, and how hard. */
const CHIPS_PER_HIT = 2;
const HIT_FORCE = 0.55;
/**
 * The least time between two sprays off one rock.
 *
 * A held press damages a rock every frame, and a spray a frame would be a
 * fountain. This is slow enough to read as blows and fast enough that a hold
 * never looks still.
 */
const CHIP_GAP = 110;
/** How many chips can be in the air at once, over every rock breaking. */
const CHIP_POOL = 420;
/** How long one chip lives, in milliseconds. */
const CHIP_LIFE = 620;
/** How hard a chip falls back, in units a second squared. */
const CHIP_FALL = 9;

/** A rounded strip: a rectangle with half-circle ends, drawn flat. */
function pill(width: number, height: number) {
  const round = height / 2;
  const reach = Math.max(0.0001, width / 2 - round);
  const shape = new THREE.Shape();
  shape.absarc(reach, 0, round, -Math.PI / 2, Math.PI / 2, false);
  shape.absarc(-reach, 0, round, Math.PI / 2, Math.PI * 1.5, false);
  shape.closePath();
  return new THREE.ShapeGeometry(shape, 10);
}
/**
 * The country's flag on a small canvas, for the cloth of a pole.
 *
 * The real drawing is an SVG the page fetches, so the two letters of the code
 * are painted first and the drawing replaces them once it has arrived. A code
 * the flag set does not carry keeps the letters.
 */
function flagTexture(code: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256; canvas.height = 192;
  const paint = canvas.getContext("2d")!;
  paint.fillStyle = "#f4f7fb";
  paint.fillRect(0, 0, canvas.width, canvas.height);
  paint.textAlign = "center";
  paint.textBaseline = "middle";
  paint.font = "bold 96px system-ui, sans-serif";
  paint.fillStyle = "#2b2f3a";
  paint.fillText(code.toUpperCase(), canvas.width / 2, canvas.height / 2 + 2);
  const face = new THREE.CanvasTexture(canvas);
  face.colorSpace = THREE.SRGBColorSpace;
  const source = flagUrl(code);
  if (source && typeof Image !== "undefined") {
    const drawing = new Image();
    drawing.onload = () => {
      paint.clearRect(0, 0, canvas.width, canvas.height);
      paint.drawImage(drawing, 0, 0, canvas.width, canvas.height);
      face.needsUpdate = true;
    };
    drawing.src = source;
  }
  return face;
}
/** The bar's colour while the rock is whole, and as it gives way. */
const HP_FULL = new THREE.Color(0xf2dcc0);
const HP_LOW = new THREE.Color(0xef8f72);

export class MiningScene {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(48, 1, 0.1, 1200);
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private ground = new RoundGround([APOLLO_PLACE]);
  private nameSignature: string | null = null;
  /**
   * The Moon's creatures, and where to get the time they live by.
   *
   * The clock is the server's, handed in rather than read here: every
   * creature's position comes out of it, so a browser whose own clock is two
   * minutes out would draw them all somewhere nobody else sees them.
   */
  private creatures = new CreatureLayer();
  private creatureClock: (() => number) | null = null;
  private creatureTap: ((id: string) => void) | null = null;
  /** The page's compass dial, and the bearing last written to it. */
  private compass: HTMLElement | null = null;
  private compassAt = NaN;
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
  /** anchor: where a held press started, so it keeps to that patch of ground. */
  private press: { id: number; x: number; y: number; mining: boolean; at: number; tickAt: number; held: boolean;
    target: string | null; anchor: { x: number; y: number; z: number } | null } | null = null;
  /**
   * Whether a click goes on pressing after the finger leaves.
   *
   * The auto item: a click on a rock stays pressed until the next click. It
   * carries the hold rather than replacing it, so a press still takes what
   * the hold ladder says, and a save with no hold bought gets nothing from
   * it - which is why the panel locks the button until the ladder is open.
   */
  private autoHold = false;
  /**
   * The rock the auto item is working on, kept apart from any press.
   *
   * It has to be its own thing: turning the view is a press on bare ground,
   * and if the mining lived in `press` that drag would stop it.
   */
  private auto: { site: ReturnType<typeof rockSites>[number]; tickAt: number } | null = null;
  private health = new MiningHealth();
  /** When each rock last threw chips, so a held press sprays at a steady rate. */
  private chipAt = new Map<string, number>();
  /**
   * The bar over a rock being mined: two rounded strips, the lower one a
   * shadow of the upper. Slim and translucent, because it sits on top of the
   * ground and there can be nine of them at once - a solid black box with a
   * beige block in it read as a toolbar, not as a rock giving way.
   */
  private hpShape = { back: pill(1.05, 0.1), fill: pill(0.93, 0.054) };
  private hpPaint = { back: new THREE.MeshBasicMaterial({ color: 0x120f16, transparent: true, opacity: .42, depthTest: false }) };
  private hpBars: { group: THREE.Group; back: THREE.Mesh; fill: THREE.Mesh;
    paint: { back: THREE.MeshBasicMaterial; fill: THREE.MeshBasicMaterial } }[] = [];
  /** One entry per rock damaged recently, so range mining shows every bar it drains. */
  private hpShown = new Map<string, { site: ReturnType<typeof rockSites>[number]; hp: number; shown: number; until: number }>();
  private lastFrame = 0;
  private blocked = false;
  private disposed = false;
  /**
   * The chips a broken rock throws.
   *
   * A rock used to rise whole and shrink, which read as a balloon rather than
   * stone giving way. Now it bursts: a handful of pieces fly out, fall back
   * under the ground's own normal, and shrink away. All of them live in one
   * instanced mesh, because range mining can break twenty rocks at once.
   */
  private pops: { born: number; origin: THREE.Vector3; fly: THREE.Vector3; up: THREE.Vector3;
    size: number; turn: THREE.Vector3; colour: THREE.Color }[] = [];
  private chipShape = new THREE.IcosahedronGeometry(0.1, 0);
  private chipMesh: THREE.InstancedMesh;

  /** What the room says: the piles standing, and the rare rocks already taken. */
  private events: RockEvent[] = [];
  private taken: ReadonlySet<string> = new Set();
  /**
   * Rocks taken out of the ground while the room is being asked for them.
   *
   * A common rock is ours the moment it is picked up, so the save already
   * holds it by the time the Moon is rebuilt. A rare one waits on an answer,
   * and a rock still standing is a rock that can be mined again - the user
   * saw the same rare rock take a second beating. It goes now and comes back
   * only if the answer is no.
   */
  private pending = new Set<string>();
  /** Whether the rare rocks are shouting, which a whole legendary row pays for. */
  private glow = false;
  /**
   * The flags this browser has planted, as poles on the ground.
   *
   * The map has them too, but a flag is meant to be seen from where you are
   * standing: it marks the region you came back for. Only the ones near the
   * view are built - a pole on the far side of the Moon is not a landmark.
   */
  private flagGroup = new THREE.Group();
  private flagShape = {
    pole: new THREE.CylinderGeometry(0.05, 0.05, 3, 6),
    cloth: new THREE.BoxGeometry(0.9, 0.5, 0.04),
  };
  private flagPaint = {
    pole: new THREE.MeshStandardMaterial({ color: 0xd8dde6, roughness: .7 }),
    cloth: new THREE.MeshBasicMaterial({ color: 0x55c8ff }),
  };
  /** The country's flag, drawn once onto a canvas and worn by every pole. */
  private flagFace: THREE.CanvasTexture | null = null;
  private flagCountry: string | null = null;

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
    this.scene.add(this.ground.group, this.flagGroup, this.creatures.group, new THREE.AmbientLight(0xffffff, 2));
    const sun = new THREE.DirectionalLight(0xfff4df, 3);
    sun.position.set(60, 150, 100); this.scene.add(sun);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 4; this.controls.maxDistance = 32;
    this.controls.maxPolarAngle = Math.PI * 0.44;
    this.controls.mouseButtons = { LEFT: undefined, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.touches = { ONE: undefined, TWO: THREE.TOUCH.DOLLY_ROTATE };
    // Where this browser was standing when it last closed the page, or the
    // landing site for a save that has never said.
    const stood = getSave().stood;
    const start = stood ? towards(stood.lat, stood.lon) : APOLLO_DIRECTION;
    const pose = miningStartPose(this.ground.radiusAt(start.x, start.y, start.z), start);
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
    this.chipMesh = new THREE.InstancedMesh(this.chipShape,
      new THREE.MeshStandardMaterial({ roughness: 1 }), CHIP_POOL);
    this.chipMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.chipMesh.frustumCulled = false;
    this.chipMesh.count = 0;
    this.scene.add(this.chipMesh);
    for (let bar = 0; bar < AREA_LIMIT_MAX; bar++) {
      const group = new THREE.Group();
      // A material each, so one bar can fade out while the others stay.
      const paint = {
        back: this.hpPaint.back.clone(),
        fill: new THREE.MeshBasicMaterial({ color: 0xf0cfa8, transparent: true, depthTest: false }),
      };
      const back = new THREE.Mesh(this.hpShape.back, paint.back);
      const fill = new THREE.Mesh(this.hpShape.fill, paint.fill);
      back.renderOrder = 10; fill.renderOrder = 11; fill.position.z = 0.001;
      group.add(back, fill); group.visible = false;
      this.hpBars.push({ group, back, fill, paint }); this.scene.add(group);
    }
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

  /**
   * What the room has to say. A rock somebody else took is not drawn, and a
   * pile stands where the room says it stands.
   */
  setRoom(events: RockEvent[], taken: ReadonlySet<string>) {
    this.events = events; this.taken = taken;
    this.rebuild();
  }

  /** Draws the Moon again: the ground fills in as rocks grow back. */
  refresh() { this.rebuild(); }

  /** Turns the auto press on or off; turning it off drops the rock it holds. */
  setAutoHold(on: boolean) {
    if (on === this.autoHold) return;
    this.autoHold = on;
    if (!on) this.auto = null;
  }

  /**
   * While this is on, the rare rocks and above glow hard.
   *
   * It changes nothing but how they look - the same rocks, in the same places,
   * at the same price. Finding them is the work it does away with.
   */
  setGlow(on: boolean) {
    if (on === this.glow) return;
    this.glow = on;
    this.rebuild();
  }

  /**
   * Stands the view somewhere else on the ball: the jump a flag pays for.
   *
   * The same turn the drag does, done in one step - the camera is swung
   * around the Moon's middle so the height above the ground and the way the
   * view is leaning are kept. Any press in hand is dropped: the rock that
   * was under the finger is not here any more.
   */
  goTo(where: { x: number; y: number; z: number }) {
    const next = new THREE.Vector3(where.x, where.y, where.z).normalize();
    if (!next.lengthSq()) return;
    const old = this.controls.target.clone().normalize();
    this.camera.position.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(old, next));
    this.controls.target.copy(next).multiplyScalar(this.ground.radiusAt(next.x, next.y, next.z));
    this.camera.up.copy(next); aimOrbitAxis(this.controls, next); this.controls.update();
    this.press = null;
    this.rebuild();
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

  /** What to call when a creature is tapped: the page opens its reading. */
  watchCreatures(tap: (id: string) => void) {
    this.creatureTap = tap;
  }

  /** The relief the map draws, once it is in. Null until then. */
  relief() { return this.ground.relief; }

  /** Which way the view is pointing, as a unit direction: where the map says "you". */
  facing() { return this.controls.target.clone().normalize(); }

  /** The room has answered for these: whatever it said, they stop waiting. */
  settle(ids: readonly string[]) {
    let moved = false;
    for (const id of ids) moved = this.pending.delete(id) || moved;
    if (moved) this.rebuild();
  }

  setBlocked(blocked: boolean) { this.blocked = blocked; this.controls.enabled = !blocked; this.cancel(); }

  private rebuild() {
    const partition = spherePartition();
    const focus = this.controls.target.clone().normalize();
    this.anchor.copy(focus);
    const key = partition.keyOf(focus);
    const harvested = goneRocks(this.getSave(), Date.now());
    const standing = [...partition.within(key, 28).flatMap(rockSites), ...this.events.flatMap(event => event.sites)];
    this.sites = standing.filter(site =>
      !harvested.has(site.id) && !this.taken.has(site.id) && !this.pending.has(site.id) && new THREE.Vector3(site.direction.x, site.direction.y, site.direction.z).distanceTo(focus) * 174 < 28).slice(0, 8000);
    this.standFlags(focus, partition);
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
      const strength = site.specimen.rarity === "legendary" ? 1.4
        : site.specimen.rarity === "hero" ? 1.1 : site.specimen.rarity === "rare" ? 0.8 : 0;
      // Glowing, a rare rock is unmistakable from across the view.
      const lit = this.glow && site.specimen.rarity !== "common" ? Math.max(strength, 2.8) : strength;
      this.shine.setXYZW(index, glow.r, glow.g, glow.b, lit);
      dummy.updateMatrix(); this.mesh.setMatrixAt(index, dummy.matrix);
    });
    this.shine.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.count = this.sites.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.computeBoundingSphere();
    const unlocked = Object.entries(this.getSave().regions).filter(([, count]) => count >= REGION_NAME_COST)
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

  /**
   * Whose flag the poles fly.
   *
   * The country is the player's own choice, and a pole with their flag on it
   * says "mine" at a glance. The drawing arrives a moment after the pole does
   * - the cloth wears the code's two letters until then, and keeps them for a
   * country the flag set has no picture for.
   */
  setCountry(code: string | null) {
    if (code === this.flagCountry) return;
    this.flagCountry = code;
    this.flagFace?.dispose();
    this.flagFace = code ? flagTexture(code) : null;
    this.flagPaint.cloth.map = this.flagFace;
    this.flagPaint.cloth.color.set(this.flagFace ? 0xffffff : 0x55c8ff);
    this.flagPaint.cloth.needsUpdate = true;
  }

  /** Stands a pole on every flagged region near the view, and clears the rest. */
  private standFlags(focus: THREE.Vector3, partition: ReturnType<typeof spherePartition>) {
    this.flagGroup.clear();
    const up = new THREE.Vector3(0, 1, 0);
    for (const key of this.getSave().flags) {
      let centre;
      try { centre = partition.centreOf(key); } catch { continue; }
      const out = new THREE.Vector3(centre.x, centre.y ?? 0, centre.z).normalize();
      // Far enough away to be out of sight: 60 units is 600 km of ground.
      if (out.distanceTo(focus) * MOON_SPHERE_RADIUS > 60) continue;
      const pole = new THREE.Mesh(this.flagShape.pole, this.flagPaint.pole);
      pole.position.y = 1.5;
      const cloth = new THREE.Mesh(this.flagShape.cloth, this.flagPaint.cloth);
      cloth.position.set(0.47, 2.7, 0);
      const stand = new THREE.Group();
      stand.add(pole, cloth);
      stand.position.copy(out).multiplyScalar(this.ground.radiusAt(out.x, out.y, out.z));
      stand.quaternion.setFromUnitVectors(up, out);
      this.flagGroup.add(stand);
    }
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

  /** Which creature is under this point on the screen, if any. */
  private hitCreature(x: number, y: number): string | null {
    // Falsy rather than null: the input tests build a scene without running
    // the field initialisers, and a scene that was never told the clock has
    // no creatures to hit either way.
    if (!this.creatureClock) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1);
    this.ray.setFromCamera(this.pointer, this.camera);
    return this.creatures.hit(this.ray);
  }

  private damageAt(x: number, y: number, amount: number) {
    const site = this.hit(x, y);
    return site ? this.damageSite(site, amount) : false;
  }

  /**
   * Drains a rock, and its neighbours when range mining reaches them.
   *
   * Taking the rock rather than a place on the screen is what lets the auto
   * press hold on to it while the view turns under it.
   */
  private damageSite(site: ReturnType<typeof rockSites>[number], amount: number, auto = false) {
    const save = this.getSave();
    const press = this.press;
    // A held press keeps to the patch it started on. Once those rocks are gone the ray
    // falls through to whatever stands behind them, which can be a cluster far away.
    if (press?.held && !auto) {
      if (press.anchor && siteGap(press.anchor, site.direction) > areaRadius(save.area)) return false;
      press.anchor ??= site.direction;
    }
    const targets = harvestTargets(save.area, site, this.sites, setReach(save));
    const now = performance.now();
    const depleted: typeof targets = [];
    for (const target of targets) {
      const before = this.health.hp(target.id);
      const hp = this.health.damage(target.id, amount);
      if (hp === 0) depleted.push(target);
      // Stone gives way with every blow, not only on the last one: a rock
      // that survives throws a couple of pieces off (2026-12-13 사용자 요청).
      else if (amount > 0) this.chipHit(target, now);
      // Hold the empty bar only briefly; a partly mined rock keeps its bar up between clicks.
      const shown = this.hpShown.get(target.id)?.shown ?? before;
      this.hpShown.delete(target.id);
      this.hpShown.set(target.id, { site: target, hp, shown, until: now + (hp === 0 ? 300 : 1800) });
    }
    if (!depleted.length) return true;
    for (const target of depleted) this.popRock(target);
    const ids = depleted.map(target => target.id);
    for (const id of ids) this.chipAt.delete(id);
    this.health.forget(ids);
    this.hold(ids);
    this.collect(ids);
    this.rebuild();
    return true;
  }

  /** Keeps a rare rock out of the ground until the room says whose it is. */
  private hold(ids: readonly string[]) {
    for (const id of ids) if (isShared(id)) this.pending.add(id);
  }

  /** A small spray off a rock still standing, held back to a few a second. */
  private chipHit(target: ReturnType<typeof rockSites>[number], now: number) {
    if (now - (this.chipAt.get(target.id) ?? 0) < CHIP_GAP) return;
    this.chipAt.set(target.id, now);
    this.spray(target, CHIPS_PER_HIT, HIT_FORCE, true);
  }

  private popRock(target: ReturnType<typeof rockSites>[number]) {
    this.spray(target, CHIPS_PER_ROCK, 1);
  }

  /**
   * Throws pieces of a rock out, by count and by force.
   *
   * `face` puts them on the side of the rock the camera is on. A rock that
   * breaks is gone, so its burst may come from the ground it stood on; one
   * that is only being chipped is still standing there, and chips born at
   * its foot came out behind it, hidden (2026-12-13 사용자 보고).
   */
  private spray(target: ReturnType<typeof rockSites>[number], count: number, force: number, face = false) {
    const appearance = specimenAppearance(target.specimen);
    const colour = new THREE.Color(appearance.color);
    const up = new THREE.Vector3(target.direction.x, target.direction.y, target.direction.z).normalize();
    const origin = up.clone().multiplyScalar(this.ground.radiusAt(up.x, up.y, up.z) + 0.1);
    // Two directions along the ground to throw the pieces across.
    const east = new THREE.Vector3(0, 1, 0).cross(up);
    if (east.lengthSq() < 1e-6) east.set(1, 0, 0);
    east.normalize();
    const north = up.clone().cross(east).normalize();
    // Along the ground, towards the camera: where the rock's near face is.
    const near = this.camera.position.clone().sub(origin);
    near.addScaledVector(up, -near.dot(up));
    if (near.lengthSq() < 1e-6) near.copy(east); else near.normalize();
    if (face) origin.addScaledVector(up, target.size * 0.5).addScaledVector(near, target.size * 0.55);
    const born = performance.now();
    if (this.pops.length + count > CHIP_POOL) this.pops.splice(0, count);
    for (let chip = 0; chip < count; chip++) {
      const round = (chip / count) * Math.PI * 2 + Math.random();
      const out = (0.9 + Math.random() * 1.5) * force;
      this.pops.push({
        born, origin,
        fly: up.clone().multiplyScalar((1.5 + Math.random() * 1.8) * force)
          .addScaledVector(east, Math.cos(round) * out).addScaledVector(north, Math.sin(round) * out)
          // Chips off the face come at the viewer, so they read as struck off.
          .addScaledVector(near, face ? 1.1 * force : 0),
        up,
        size: target.size * (0.5 + Math.random() * 0.8) * (force < 1 ? 0.7 : 1),
        turn: new THREE.Vector3(Math.random() - .5, Math.random() - .5, Math.random() - .5).multiplyScalar(14),
        // Pieces of the same rock, a shade apart so the burst is not one blob.
        colour: colour.clone().multiplyScalar(0.8 + Math.random() * 0.4),
      });
    }
  }

  /** Flies every chip on, and drops the ones whose moment is over. */
  private updateChips(now: number) {
    this.pops = this.pops.filter(chip => now - chip.born < CHIP_LIFE);
    const spot = new THREE.Object3D();
    this.pops.forEach((chip, index) => {
      const age = (now - chip.born) / 1000;
      const life = (now - chip.born) / CHIP_LIFE;
      spot.position.copy(chip.origin)
        .addScaledVector(chip.fly, age)
        .addScaledVector(chip.up, -0.5 * CHIP_FALL * age * age);
      spot.rotation.set(chip.turn.x * age, chip.turn.y * age, chip.turn.z * age);
      // Whole for most of its life, then gone in the last third.
      spot.scale.setScalar(chip.size * Math.min(1, (1 - life) * 3));
      spot.updateMatrix();
      this.chipMesh.setMatrixAt(index, spot.matrix);
      this.chipMesh.setColorAt(index, chip.colour);
    });
    this.chipMesh.count = this.pops.length;
    this.chipMesh.instanceMatrix.needsUpdate = true;
    if (this.chipMesh.instanceColor) this.chipMesh.instanceColor.needsUpdate = true;
  }

  private down(event: PointerEvent) {
    if (this.blocked) return;
    if (event.button !== 0) { this.cancel(); return; }
    if (!event.isPrimary) { this.cancel(); return; }
    // A creature first: it floats above the ground, so a tap on one would
    // otherwise go through it to whatever rock is behind.
    const met = this.hitCreature(event.clientX, event.clientY);
    if (met !== null) {
      this.creatureTap?.(met);
      this.press = null;
      return;
    }
    const target = this.hit(event.clientX, event.clientY);
    const now = performance.now();
    // With the auto item lit a press on a rock is a hold from the first
    // moment: no quarter second of waiting to tell a click from a hold, so
    // moving to another rock does not stop the mining for a breath.
    const auto = this.autoHold && target !== null && !!pressDuration(this.getSave(), Date.now());
    if (auto && target) this.auto = { site: target, tickAt: now };
    this.press = { id: event.pointerId, x: event.clientX, y: event.clientY, mining: target !== null,
      at: now, tickAt: now, held: auto, target: target?.id ?? null, anchor: target?.direction ?? null };
    this.renderer.domElement.setPointerCapture(event.pointerId);
  }
  private move(event: PointerEvent) {
    const press = this.press;
    if (this.blocked) return;
    if (!press) {
      const over = this.hitCreature(event.clientX, event.clientY) !== null
        || this.hit(event.clientX, event.clientY) !== null;
      this.renderer.domElement.style.cursor = over ? "pointer" : "grab";
      return;
    }
    if (press.id !== event.pointerId) return;
    const dx = event.clientX - press.x, dy = event.clientY - press.y;
    // Aiming somewhere else takes the hold with it: the next rock hit becomes the anchor.
    if (press.mining && Math.hypot(dx, dy) > 4) press.anchor = null;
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
  private up(event: PointerEvent) {
    const press = this.press;
    if (press?.id !== event.pointerId) return;
    if (!this.blocked && press.mining && !press.held && this.hit(event.clientX, event.clientY)?.id === press.target) {
      this.damageAt(event.clientX, event.clientY, 1 / CLICKS_PER_ROCK);
    }
    // Letting go ends the press, never the auto item's own mining: that one
    // goes on until its clock runs out, the switch turns it off, or the rock
    // it was set on breaks.
    this.cancel();
  }
  private cancel() { this.press = null; }

  private tickHarvest(now: number) {
    const duration = pressDuration(this.getSave(), Date.now());
    if (this.blocked || !duration) return;
    const auto = this.auto;
    if (auto) {
      // The item works the rock itself, not a point on the screen, so the
      // cursor may move and the view may turn without taking it off the rock.
      // It does not wander to another one: when this rock breaks, it stops.
      const standing = this.sites.find(site => site.id === auto.site.id);
      if (!standing) { this.auto = null; return; }
      const elapsed = Math.min(100, Math.max(0, now - auto.tickAt));
      auto.site = standing; auto.tickAt = now;
      this.damageSite(standing, elapsed / duration, true);
      return;
    }
    const press = this.press;
    if (!press?.mining) return;
    // A press waits long enough to know it is not a click.
    if (now - press.at < 250) return;
    const elapsed = press.held ? Math.min(100, Math.max(0, now - press.tickAt)) : Math.min(300, now - press.at);
    press.held = true; press.tickAt = now;
    this.damageAt(press.x, press.y, elapsed / duration);
  }

  private updateHP(now: number) {
    const elapsed = Math.min(100, Math.max(0, now - this.lastFrame)); this.lastFrame = now;
    for (const [id, shown] of this.hpShown) if (now >= shown.until) this.hpShown.delete(id);
    // One bar per rock, newest first when more rocks were hit than the pool holds.
    const live = [...this.hpShown.values()].slice(-this.hpBars.length);
    live.forEach((shown, index) => {
      shown.shown += (shown.hp - shown.shown) * (1 - Math.exp(-elapsed / 65));
      const bar = this.hpBars[index];
      bar.group.visible = true;
      const left = Math.max(0.001, shown.shown);
      bar.fill.scale.x = left;
      bar.fill.position.x = -0.465 + 0.465 * left;
      // Warm sand while the rock is whole, going to a hot rose as it gives way.
      bar.paint.fill.color.copy(HP_FULL).lerp(HP_LOW, 1 - Math.min(1, left));
      // The last third of a second is a fade, not a disappearance.
      const going = Math.min(1, Math.max(0, (shown.until - now) / 320));
      bar.paint.fill.opacity = going;
      bar.paint.back.opacity = .42 * going;
      const d = shown.site.direction;
      bar.group.position.set(d.x, d.y, d.z).multiplyScalar(this.ground.radiusAt(d.x, d.y, d.z) + 1.1);
      bar.group.quaternion.copy(this.camera.quaternion);
    });
    for (let rest = live.length; rest < this.hpBars.length; rest++) this.hpBars[rest].group.visible = false;
  }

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
      this.turnCompass();
      if (this.creatureClock) {
        this.creatures.draw(focus, this.creatureClock(), performance.now(),
          (x, y, z) => this.ground.radiusAt(x, y, z));
      }
      this.tickHarvest(performance.now());
      this.updateChips(performance.now());
      this.updateHP(performance.now());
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
    this.flagGroup.clear();
    this.creatures.dispose();
    this.flagShape.pole.dispose(); this.flagShape.cloth.dispose();
    this.flagPaint.pole.dispose(); this.flagPaint.cloth.dispose();
    this.flagFace?.dispose();
    this.hpShape.back.dispose(); this.hpShape.fill.dispose();
    this.hpPaint.back.dispose();
    this.hpBars.forEach(bar => { bar.paint.back.dispose(); bar.paint.fill.dispose(); });
    this.chipShape.dispose(); (this.chipMesh.material as THREE.Material).dispose(); this.chipMesh.dispose();
    this.controls.dispose(); this.ground.dispose(); this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose();
    this.renderer.dispose(); canvas.remove();
  }
}
