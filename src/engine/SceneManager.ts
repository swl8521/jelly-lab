import * as THREE from "three";
import { FrameProfile } from "./FrameProfile";
import { AwakeningTrial, type AwakeningView } from "../objects/AwakeningTrial";
import { Vector3 } from "../physics/math/Vector3";
import { SnapshotBuffer } from "../shared/SnapshotBuffer";
import type { SharedBodySnapshot, SharedSnapshot } from "../shared/SharedWorld";
import { Jelly } from "../objects/Jelly";
import { type JellyShape, readShapePreference } from "../objects/jellyShape";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { jellyAppearanceOf, type JellyAppearance } from "../objects/Jelly";
import { deriveAttenuation } from "../objects/colorPreview";
import { ParticleColorField } from "../objects/ParticleColorField";
import { PieceVisualizer } from "../objects/PieceVisualizer";
import { NoteLabels } from "../objects/NoteLabels";
import { JellyNames } from "../objects/JellyNames";
import type { EatenMorsel } from "../shared/eaten";
import { RoundGround, basisAt } from "./RoundGround";
import { HoldWalk } from "../interaction/HoldWalk";
import { AutoWalk } from "../interaction/AutoWalk";
import { groundHit, walkPush } from "./walkTo";
import { aimOrbitAxis } from "./orbitAxis";
import { MOON_SPHERE_RADIUS } from "../world/moon";
import { homePlace } from "../shared/partition";
import { JellySound } from "../audio/JellySound";
import { PianoVoices } from "../audio/PianoVoices";
import { DeformationMeter } from "../audio/DeformationMeter";
import { readNotePreference, readSoundPreference } from "../audio/soundPreference";
import { JellyGrowth } from "../physics/JellyGrowth";
import { JellyPieces } from "../physics/JellyPieces";
import { DEMO_BODY_COLLISION_RADIUS, DEMO_WALL_HALF_EXTENT } from "../physics/createDemoSimulation";
import { DEFAULT_WORLD_HALF_EXTENT, MAX_WORLD_HALF_EXTENT } from "../physics/WorldBounds";
import { TONE_MAPPING_EXPOSURE } from "../objects/colorPreview";
import { ParticleVisualizer } from "../objects/ParticleVisualizer";
import { SimulationSession } from "./SimulationSession";
import type { PlaybackSpeed, ExperimentKind } from "./SimulationSession";
import type { MaterialPreset, MaterialSettings } from "../physics/materialPresets";
import type { PhysicsRecord } from "../physics/diagnostics/PhysicsRecorder";
import type { RunMetadata } from "../physics/diagnostics/RunMetadata";
import { LiveDiagnostics } from "../physics/diagnostics/LiveDiagnostics";
import { RunSummaryAccumulator, type RunSummary } from "../physics/diagnostics/RunSummaryAccumulator";
import { PointerInteraction, type ExternalDrag } from "../interaction/PointerInteraction";

/**
 * Where a viewer's spare drawing slots are made, before the room moves them.
 * Out of the way rather than meaningful: nothing is simulated here.
 */
const SPARE_SLOT_HEIGHT = 3;

/**
 * The floor of the lab: a pale, warm surface for one person's table. It was
 * a slate grey, which made a bright toy look like it was sitting in a car
 * park.
 */
const TABLE_COLOUR = 0xf0ecdf;

/**
 * The sky over a shared room.
 *
 * Nearly black, because the Moon has no air to light. Not quite, so that a
 * jelly silhouetted against it still has an edge rather than falling off
 * the screen.
 */
const SPACE_COLOUR = 0x05060a;

/**
 * How far the camera may back away from the jelly in a room, in units.
 *
 * The horizon from three units up on this ball is 32 units off, so this is
 * about as far out as there is anything new to see. The arena's rule - three
 * times the world's half-width - would be 590 units here, which is a view of
 * the whole Moon from space with a jelly too small to find on it.
 */
const ROOM_VIEW_DISTANCE = 40;

/**
 * How far over and under the ground the view may be aimed, in units.
 *
 * The ceiling is the room's own (`ROUND_CEILING` in `SharedWorld`): past it
 * there is nothing a jelly can be. The floor is a little way under the
 * ground because the ground the drawing reads and the ground the server
 * reads are the same grid but not the same instant - the heights load after
 * the first frames - and a view snapped out of a basin would jump.
 */
const ROOM_CEILING = 16;

/**
 * How far past the nominal radius the view may be aimed, in units.
 *
 * Further than the Moon's own ground goes either way, on purpose. This used
 * to hold the view to the height of the ground the **page** draws, which is
 * a different number from the height the **room** stands its jellies on for
 * a moment at a time: the relief loads over the network, the two read the
 * grid at slightly different points, and a jelly on a slope presses half a
 * unit into it. Any of those is enough for the clamp to push the view up
 * while the camera pulls it back down - sixty times a second, which is a
 * screen that moves on its own.
 *
 * So the clamp stopped asking where the ground is. All it has to catch is a
 * view left in the middle of the Moon or out in orbit, and a fixed shell
 * round the nominal radius does that without ever arguing with a jelly.
 */
const ROOM_RELIEF = 12;

export class SceneManager {
  private awakening: AwakeningTrial | null = null;
  private trialRoom = "";
  private readonly autoWalk = new AutoWalk();
  private seedPress: { id: number; x: number; y: number; at: number; target: THREE.Vector3 } | null = null;
  private lastSharedAt = 0;

  cancelAutoWalk(): void {
    this.autoWalk.cancel();
    if (this.awakening) this.awakening.moving = false;
  }

  toggleSeedAdornment(): void { this.awakening?.toggleAdornment(); }
  shouldRestAtSeed(): boolean {
    return this.awakening?.shouldRest === true && !document.hidden
      && performance.now() - this.lastSharedAt < 1000;
  }

  private pickSeedAt(x: number, y: number): THREE.Vector3 | null {
    if (!this.awakening) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pickPointer.set((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1);
    this.pickRaycaster.setFromCamera(this.pickPointer, this.camera);
    return this.awakening.pick(this.pickRaycaster);
  }

  enableAwakeningTrial(report: (view: AwakeningView) => void): void {
    this.awakening = new AwakeningTrial(
      (x, y, z) => this.roundGround?.radiusAt(x, y, z) ?? MOON_SPHERE_RADIUS, (view) => {
        if (view.roomKey !== this.trialRoom) {
          this.trialRoom = view.roomKey;
          this.cancelAutoWalk();
        }
        report(view);
      },
    );
    this.scene.add(this.awakening.group);
    this.pieceVisualizer.mesh.visible = false;
  }

  resetAwakeningTrial(): void { this.cancelAutoWalk(); this.awakening?.reset(); }

  private soundWorld = "";
  private sharedBuffer: SnapshotBuffer | null = null;
  private sharedOwners = "";
  private sharedDrag: ExternalDrag | null = null;
  private sharedOwnerNumber = 0;
  private readonly sharedOwnerByBody = new Map<string, number>();
  enableSharedViewer(): void {
    this.resetSound();
    this.soundWorld = "";
    this.sharedBuffer = new SnapshotBuffer();
    this.physicsExcluded = true;
    // Reconnecting comes back through here, so a drag already set up must
    // keep working.
    this.pointerInteraction.setEnabled(this.pointerAllowed);
    this.sharedOwners = "";
    this.enterRoom();
    this.growth.clear();
    this.noteLabels.clear();
    this.jellyNames.clear();
    this.pieces.clear();
    this.pieceVisualizer.update(this.pieces.pieces);

    // The scene holds only what the room says it holds, so the lab's own
    // jelly goes before it can appear for a moment.
    while (this.jellies.length > 0) this.removeJelly(this.jellies.length - 1);
  }

  /**
   * Lets the viewer pull its own jelly, by sending where it is pulling.
   *
   * The jellies on screen are copies of what the server holds, so a drag
   * cannot be solved here: the server is asked, and the next snapshot shows
   * the result.
   */
  enableSharedDrag(owner: number, send: ExternalDrag): void {
    this.sharedOwnerNumber = owner;
    this.sharedDrag = {
      begin: (point, bodyId) => {
        // Someone else's jelly is theirs to pull.
        if (!bodyId || this.sharedOwnerByBody.get(bodyId) !== this.sharedOwnerNumber) {
          return false;
        }
        return send.begin(point, bodyId);
      },
      move: (point) => send.move(point),
      end: () => send.end(),
    };

    this.attachPointer();
  }
  receiveSharedSnapshot(snapshot: SharedSnapshot): void {
    this.lastSharedAt = performance.now();
    this.awakening?.receive(snapshot);
    if (this.awakening) this.pointerInteraction.setEnabled(this.pointerAllowed && !this.awakening.shouldRest);
    // A server from before the size was sent means the arena, which is what
    // this starts as.
    if (snapshot.halfExtent !== undefined) this.setWorldHalfExtent(snapshot.halfExtent);

    const world = `${snapshot.epoch}:${snapshot.bodies.map((body) => body.id).join(",")}`;
    if (world !== this.soundWorld) { this.resetSound(); this.soundWorld = world; }
    this.sharedBuffer?.push(snapshot, performance.now());
    // Morsels sit still until they are eaten, so they need no interpolation.
    this.pieceVisualizer.update(snapshot.pieces);
  }

  /**
   * Draws whatever the room currently holds.
   *
   * Local jellies are used as slots: the count is matched to the room, then
   * each one is painted by its owner number and moved to the shared
   * coordinates. Owner colour is how a person finds their own jelly, so it is
   * reapplied whenever the owners change rather than every frame.
   */
  private applySharedBodies(bodies: readonly SharedBodySnapshot[]): void {
    while (this.jellies.length > bodies.length) {
      this.removeJelly(this.jellies.length - 1);
    }
    while (this.jellies.length < bodies.length) {
      if (!this.addJelly()) break;
    }

    // Colour follows the owner unless that person picked one, so a change to
    // either has to repaint.
    const owners = bodies.map((body) => `${body.owner}:${body.color ?? "-"}`).join(",");

    if (owners !== this.sharedOwners) {
      this.sharedOwners = owners;

      bodies.forEach((body, index) => {
        this.paintJelly(index, sharedAppearance(body));
      });

      this.repaintJellies();
    }

    // Rebuilt every time: a slot can be reused by another owner without the
    // list of owners itself looking any different.
    this.sharedOwnerByBody.clear();
    this.sharedScaleByBody.clear();
    bodies.forEach((body, index) => {
      const local = this.bodies[index]?.bodyId;
      if (!local) return;
      this.sharedOwnerByBody.set(local, body.owner);
      this.sharedScaleByBody.set(local, body.scale);
    });

    /** Where each named jelly is, for the label that floats over it. */
    const named: {
      id: string;
      name?: string;
      scale: number;
      centre: { x: number; y: number; z: number };
    }[] = [];

    bodies.forEach((body, index) => {
      const particles = this.bodies[index]?.lattice.getParticles();
      if (!particles) return;

      particles.forEach((particle, i) => {
        particle.position.set(
          body.positions[i * 3],
          body.positions[i * 3 + 1],
          body.positions[i * 3 + 2],
        );
      });

      // From the positions that were just written rather than from the
      // mesh: the mesh is rebuilt once a physics step, and a name that
      // lags the jelly it names reads as a name stuck to the ground.
      if (body.name === undefined) return;

      let x = 0;
      let y = 0;
      let z = 0;
      for (let i = 0; i < body.positions.length; i += 3) {
        x += body.positions[i];
        y += body.positions[i + 1];
        z += body.positions[i + 2];
      }
      const counted = body.positions.length / 3;
      named.push({
        id: body.id,
        name: body.name,
        scale: body.scale,
        centre: { x: x / counted, y: y / counted, z: z / counted },
      });
    });

    this.jellyNames.place(named);

    this.physicsStep++;
  }
  private profiling = false;
  private physicsExcluded = false;
  private reducedQuality = false;
  private readonly frameProfile = new FrameProfile();

  setPerformanceOptions(enabled: boolean, physicsExcluded: boolean, reducedQuality: boolean): void {
    this.profiling = enabled;
    this.physicsExcluded = enabled && physicsExcluded;
    this.reducedQuality = enabled && reducedQuality;
    this.frameProfile.reset();
    this.previousTime = null;
    this.fixedTimestep.reset();
    this.pointerInteraction.setEnabled(this.pointerAllowed);
    this.renderer.setPixelRatio(this.reducedQuality ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.reducedQuality;
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material.needsUpdate = true;
      }
    });
    this.applyTransmissionBudget();
  }

  getPerformance() { return this.frameProfile.snapshot(); }
  /** Jellies that may stay transmissive before the look is dropped. */
  private static readonly TRANSMISSION_BUDGET = 2;

  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  /** One entry per jelly, in the same order as the simulation's bodies. */
  private jellies: Jelly[] = [];
  private colorField = new ParticleColorField();
  private colorMixingEnabled = true;
  /** The lab grows its own jellies; the room is grown on the server. */
  private readonly growth = new JellyGrowth();
  private readonly sound = new JellySound();
  /**
   * The piano the morsels are played on, built on the first note.
   *
   * Not built with the scene: an audio context opened before the person has
   * touched the page is a suspended one, and this shares the jelly sounds'
   * context so there is one of them and one gesture to unlock it.
   */
  private piano: PianoVoices | null = null;
  /** Whether the morsels' notes are wanted. Apart from the jelly's own sound. */
  private notesOn = true;
  /**
   * What the jellies are drawn as. A view setting: the bodies are the same
   * lattice either way, and nobody else's page is told.
   */
  private jellyShape: JellyShape = readShapePreference();
  private readonly deformation = new DeformationMeter();
  /** The note names printed where morsels were eaten. */
  private readonly noteLabels = new NoteLabels();
  /** The nicknames drawn over the jellies of whoever has claimed an id. */
  private readonly jellyNames = new JellyNames();
  /** Sizes the room reported, so a grown jelly answers lower when touched. */
  private readonly sharedScaleByBody = new Map<string, number>();
  /**
   * The furthest the camera may be zoomed out. Fitting the whole arena across
   * a 45 degree lens needs about twice its half-width, so three times leaves
   * room to look at it from a corner as well.
   */
  /**
   * How big the world being drawn is. The lab is always the arena; the shared
   * room tells the viewer its own size, which is why this is not a constant.
   */
  private worldHalfExtent = DEFAULT_WORLD_HALF_EXTENT;
  /** How far the camera may back away. */
  private get viewDistance(): number {
    return this.worldHalfExtent * 3;
  }
  /** Rebuilt when the world changes size. */
  private ground: THREE.Mesh | null = null;
  private walls: THREE.Mesh[] = [];
  /** Shared by the four rim pieces, so resizing does not leave one behind. */
  private wallMaterial: THREE.MeshStandardMaterial | null = null;
  private sun: THREE.DirectionalLight | null = null;
  private readonly pieces = new JellyPieces({ extent: DEMO_WALL_HALF_EXTENT - 2 });
  /**
   * The walls of the room this viewer is in, for the shared world only.
   *
   * The lab is one floor with no rooms on it, so there is nothing to divide
   * there - and the arena's own rim is a wall a jelly really cannot cross,
   * which is worth drawing.
   */
  /**
   * Whether this scene is a room of the shared world rather than the lab.
   *
   * The two differ in what their floor means. The lab's arena has a rim a
   * jelly really cannot cross, worth drawing. A world of rooms has no edge
   * to show: it grows a room at a time as somebody walks towards the one it
   * has, so that rim would only ever be seen retreating.
   */
  private inARoom = false;
  /**
   * The Moon itself, in a shared room: the ball the jellies stand on.
   *
   * The lab's floor is a table, which is a plane and stays one. A room's
   * floor is a world, and `this.ground` - a `PlaneGeometry` - is taken out
   * of the scene when one is entered.
   */
  private roundGround: RoundGround | null = null;
  /** Whether the camera is held on this client's own jelly. */
  private viewLocked = false;
  private pieceVisualizer!: PieceVisualizer;
  private readonly pickRaycaster = new THREE.Raycaster();
  private readonly pickPointer = new THREE.Vector2();
  /**
   * Press and hold the floor to walk that way. Only in a shared room: the
   * lab has no ground to cross and nothing that walks.
   */
  private readonly holdWalk = new HoldWalk();
  private walkAllowed = false;
  private readonly controls: OrbitControls;
  private readonly environmentTarget: THREE.WebGLRenderTarget;

  private readonly session = new SimulationSession();
  private previousTime: number | null = null;
  private lastMeshStep = -1;
  private particleVisualizers: ParticleVisualizer[] = [];

  private get physicsWorld() { return this.session.simulation.world; }
  private get fixedTimestep() { return this.session.simulation.timestep; }
  private get bodies() { return this.session.simulation.bodies; }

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
    // Fog must begin past the arena and end past the furthest the camera goes,
    // or a zoomed-out room fades into the background colour.
    this.scene.fog = new THREE.Fog(
      0xeef1f4,
      this.worldHalfExtent * 1.7,
      this.viewDistance * 2.5,
    );

    // Camera
    this.camera = new THREE.PerspectiveCamera(
      45,
      width / height,
      0.1,
      Math.max(100, this.viewDistance * 3),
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
    this.renderer.toneMappingExposure = TONE_MAPPING_EXPOSURE;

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

    // Panning is how the view is moved off centre. OrbitControls already
    // turns a left drag into a pan while control, meta or shift is held, so
    // allowing it is all that is needed: switching the button over as well
    // would be undone by that same rule and the drag would just rotate.
    this.controls.enablePan = true;

    this.controls.minDistance = 2;
    this.controls.maxDistance = this.viewDistance;

    // All the way under, so the jellies can be watched from below against the
    // sky. The ground plane only draws its top face, so it does not block the
    // view from underneath.
    this.controls.maxPolarAngle = Math.PI;

    this.controls.update();

    // Environment
    this.setupLights();
    this.setupGround();
    this.setupWalls();

    this.pieceVisualizer = new PieceVisualizer(this.pieces.radius);
    this.scene.add(this.pieceVisualizer.mesh);
    this.scene.add(this.noteLabels.group);
    this.scene.add(this.jellyNames.group);
    this.pieces.refill();
    this.pieceVisualizer.update(this.pieces.pieces);

    this.setupJellies();
    // Elastic to begin with, so nothing sticks or mixes until clay is chosen.
    this.setShapeRelaxationEnabled(this.session.shapeRelaxationEnabled);
    this.onVisibilityChange();
    document.addEventListener("visibilitychange", this.onVisibilityChange);
  }

  /**
   * Keeps the view near the arena. Panning has no limit of its own, and the
   * jellies are easy to lose track of once the centre has drifted away.
   */
  private clampView(): void {
    const target = this.controls.target;

    if (this.inARoom) {
      this.clampViewRadially(target);
      return;
    }

    const limit = this.worldHalfExtent;

    target.x = Math.min(limit, Math.max(-limit, target.x));
    target.z = Math.min(limit, Math.max(-limit, target.z));
    target.y = Math.min(limit, Math.max(0, target.y));
  }

  /**
   * The same limit on a ball: a height over the ground rather than a box.
   *
   * A box is the wrong shape here twice over. The Moon's own surface leaves
   * it at 173 units from the origin, so a box round the origin either holds
   * nothing or holds the whole world; and the direction is not something to
   * clamp at all - every direction is somewhere to stand. Only how far out
   * the camera is looking is worth holding, and the reason is the old one:
   * a view left inside the Moon or out in orbit has lost the jellies.
   */
  private clampViewRadially(target: THREE.Vector3): void {
    const far = Math.hypot(target.x, target.y, target.z);
    // The middle of the Moon is the one point with no direction, so there is
    // nothing to hold it to: leave it for the next frame, which will have a
    // jelly to follow.
    if (!Number.isFinite(far) || far < 1e-6) return;

    const held = Math.min(
      MOON_SPHERE_RADIUS + ROOM_CEILING + ROOM_RELIEF,
      Math.max(MOON_SPHERE_RADIUS - ROOM_RELIEF, far),
    );
    if (held === far) return;

    const scale = held / far;
    target.set(target.x * scale, target.y * scale, target.z * scale);
  }

  /**
   * Turns the camera's own up out from the middle of the Moon.
   *
   * This is the whole of what makes standing on a ball look like standing
   * on the ground. The orbit controls work in a frame built from the
   * camera's up, so moving it moves the horizon with the player: the view
   * tilts and turns about the ground underfoot rather than about the world's
   * y axis, and the limits that keep the camera above the floor go on
   * meaning that at every latitude.
   *
   * The sun follows for the same reason the shadow box does: both were aimed
   * at an arena a few units wide round the origin, and the origin here is
   * the centre of the Moon.
   */
  private aimTheRoomsCamera(): void {
    if (!this.inARoom) return;

    const target = this.controls.target;
    const far = Math.hypot(target.x, target.y, target.z);
    if (!Number.isFinite(far) || far < 1e-6) return;

    this.camera.up.set(target.x / far, target.y / far, target.z / far);
    // The controls build their frame from the camera's up once, when they
    // are made. See `aimOrbitAxis`: on a ball it has to be rebuilt.
    aimOrbitAxis(this.controls, this.camera.up);

    if (!this.sun) return;
    // Over the horizon rather than overhead, so the craters have shadows in
    // them and there is a terminator somewhere to see.
    this.sun.position.set(target.x + 400, target.y + 150, target.z + 400);
    this.sun.target.position.set(target.x, target.y, target.z);
    this.sun.target.updateMatrixWorld();
  }

  private readonly onVisibilityChange = (): void => {
    this.resetSound();
    if (document.hidden) this.onWalkOff();
    this.session.setSuspended(document.hidden);
    this.previousTime = null;
    this.pointerInteraction.setEnabled(this.pointerAllowed);
  };

  private setupJellies(): void {
    this.jellies = this.bodies.map((body, index) => {
      const jelly = new Jelly(body.lattice, jellyAppearanceOf(index), this.jellyShape);
      this.scene.add(jelly.mesh);
      return jelly;
    });

    // Every jelly starts its own colour; bonds are what spread them.
    this.growth.clear();
    this.bodies.forEach((body) => this.growth.add(body.bodyId, body));

    this.colorField = new ParticleColorField(
      this.jellies.map((jelly, index) => ({
        particles: this.bodies[index].lattice.getParticles(),
        color: jelly.appearanceColor,
      })),
    );

    this.applyTransmissionBudget();
    // The switch is remembered between visits, so the scene asks rather than
    // waiting to be told after it is already running.
    this.sound.setEnabled(readSoundPreference());
    this.notesOn = readNotePreference();
    // Browsers keep audio shut until the page has been touched, so the
    // first touch is where it opens, whatever that touch was for.
    this.renderer.domElement.addEventListener("pointerdown", this.onFirstGesture);
    window.addEventListener("keydown", this.onFirstGesture);
    this.attachPointer();

    this.particleVisualizers = this.bodies.map((body) => {
      const visualizer = new ParticleVisualizer(body.lattice.getParticles());
      visualizer.mesh.visible = this.diagnosticsEnabled && this.showParticles;
      this.scene.add(visualizer.mesh);
      return visualizer;
    });

    this.pointerInteraction.setEnabled(this.pointerAllowed);
  }

  /**
   * Keeps the glassy look only while few enough jellies are on screen to
   * afford it: each transmissive jelly costs another pass over the scene.
   */
  private applyTransmissionBudget(): void {
    const affordable = !this.reducedQuality && this.jellies.length <= SceneManager.TRANSMISSION_BUDGET;
    for (const jelly of this.jellies) jelly.setTransmissionEnabled(affordable);
  }

  /**
   * Gives one jelly a colour.
   *
   * The surface is drawn from the colour field, not from the appearance, so
   * both have to move together. Keeping that in one place is what stops a
   * jelly from showing the colour its slot happened to be created with.
   */
  private paintJelly(index: number, appearance: JellyAppearance): void {
    const jelly = this.jellies[index];
    const lattice = this.bodies[index]?.lattice;
    if (!jelly || !lattice) return;

    jelly.setAppearance(appearance);
    this.colorField.assign(lattice.getParticles(), jelly.appearanceColor);
  }

  /** Repaints only the jellies whose colours actually moved. */
  private repaintJellies(): void {
    this.jellies.forEach((jelly, index) => {
      jelly.updateColors(this.colorField, this.bodies[index].lattice.getParticles());
    });
  }

  setColorMixingEnabled(enabled: boolean): void {
    this.colorMixingEnabled = enabled;
  }

  /**
   * Whether dragging is live.
   *
   * Excluding physics for a measurement also takes dragging away, because
   * there would be nothing to drag. The shared room excludes physics by
   * design — the jellies belong to the server — but its drags are sent there,
   * so they stay live. Every place that switches the pointer asks here, or
   * one of them turns it back off: rebuilding the pointer happens whenever a
   * jelly is added, which is exactly when a shared drag is being set up.
   */
  private get pointerAllowed(): boolean {
    if (this.sharedDrag) return true;
    return !this.physicsExcluded && !this.session.paused && !this.session.suspended;
  }

  /** Rebuilt whenever the set of jelly meshes changes. */
  private attachPointer(): void {
    this.pointerInteraction?.dispose();

    this.pointerInteraction = new PointerInteraction(
      this.camera,
      this.renderer.domElement,
      this.jellies.map((jelly) => jelly.mesh),
      // Each jelly rejects an intersection with another jelly's mesh, so the
      // first non-null binding is the one the pointer actually hit.
      (intersection) => {
        for (const jelly of this.jellies) {
          const binding = jelly.createSurfaceBinding(intersection);
          if (binding) return binding;
        }
        return null;
      },
      this.physicsWorld,
      (isGrabbing, bodyId) => {
        this.controls.enabled = !isGrabbing;
        if (isGrabbing) this.session.markManualInput();

        // Only the grabbed jelly stops being corrected. Correcting the others
        // is the whole point: they must not spin on the floor meanwhile.
        // The shared room decides this on its own side.
        if (bodyId && !this.sharedDrag) {
          this.physicsWorld.setBodyCorrectionEnabled(bodyId, !isGrabbing);
        }
      },
      this.sharedDrag,
    );

    this.pointerInteraction.setEnabled(this.pointerAllowed);
  }

  /** Drops another jelly in, leaving the ones already there alone. */
  addJelly(): boolean {
    const index = this.bodies.length;
    // The lab offers eight starting places and this is one of them. A shared
    // room can hold more than eight, and a viewer's bodies are only slots to
    // draw in - every position is overwritten from the room - so past the
    // lab's places one is put anywhere and moved.
    const placed = this.session.addJelly()
      || this.session.addJellyAt(new Vector3(0, SPARE_SLOT_HEIGHT, 0)) !== null;
    if (!placed) return false;

    const body = this.bodies[index];
    const jelly = new Jelly(body.lattice, jellyAppearanceOf(index), this.jellyShape);
    this.scene.add(jelly.mesh);
    this.jellies.push(jelly);
    this.growth.add(body.bodyId, body);
    this.colorField.assign(body.lattice.getParticles(), jelly.appearanceColor);

    const visualizer = new ParticleVisualizer(body.lattice.getParticles());
    visualizer.mesh.visible = this.particlesVisible;
    this.scene.add(visualizer.mesh);
    this.particleVisualizers.push(visualizer);

    this.attachPointer();
    this.applyTransmissionBudget();
    jelly.update();
    this.repaintJellies();
    this.render();

    return true;
  }

  /** Takes one jelly out, leaving the rest as they are. */
  removeJelly(index: number): boolean {
    const body = this.bodies[index];
    if (!body) return false;

    const particles = body.lattice.getParticles();
    const removedId = body.bodyId;
    if (!this.session.removeJelly(index)) return false;

    this.growth.forget(removedId);
    this.deformation.forget(removedId);

    this.colorField.forget(particles);
    this.jellies.splice(index, 1).forEach((jelly) => jelly.dispose());
    this.particleVisualizers.splice(index, 1).forEach((one) => one.dispose());

    this.attachPointer();
    this.applyTransmissionBudget();
    this.render();

    return true;
  }

  private get particlesVisible(): boolean {
    return this.diagnosticsEnabled && this.showParticles;
  }

  private applyParticleVisibility(): void {
    for (const visualizer of this.particleVisualizers) {
      visualizer.mesh.visible = this.particlesVisible;
      if (visualizer.mesh.visible) visualizer.update();
    }
  }

  setPaused(paused: boolean): void {
    this.resetSound();
    this.frameProfile.reset();
    this.session.setPaused(paused);
    this.previousTime = null;
    this.pointerInteraction.setEnabled(this.pointerAllowed);
  }

  setPlaybackSpeed(speed: PlaybackSpeed): void {
    this.session.setPlaybackSpeed(speed);
    this.previousTime = null;
  }

  stepOnce(): void {
    if (this.physicsExcluded) return;
    if (this.session.stepOnce(this.onPhysicsStep)) this.diagnostics.requestUpdate();
  }

  private readonly onPhysicsStep = (dt: number): void => {
    this.physicsStep++;
    this.simulationTime += dt;
    // Mixing follows the physics step, not the frame rate, so it is the same
    // at any playback speed.
    if (!this.sharedBuffer) {
      this.growth.advance(this.physicsWorld, dt, DEMO_BODY_COLLISION_RADIUS);

      // A jelly that cannot grow any further does not eat: the morsel would
      // vanish for nothing and is worth more left for another jelly.
      const fed = this.pieces.collect(
        this.physicsWorld,
        this.bodies
          .map((body) => body.bodyId)
          .filter((bodyId) => !this.growth.isFull(bodyId)),
      );

      for (const { bodyId, tier } of fed) {
        this.growth.addVolume(bodyId, this.pieces.volumeFraction * tier);
      }
      if (fed.length > 0) {
        this.pieces.refill();
        this.pieceVisualizer.update(this.pieces.pieces);
      }
    }

    if (this.colorMixingEnabled) {
      this.colorField.diffuse(this.physicsWorld.getBonds(), dt);
      // Through each jelly as well, or colour that crossed a seam would stay
      // in the outer layer and the pair could never become one colour.
      for (const body of this.bodies) {
        this.colorField.diffuseWithin(body.constraints.structural, dt);
      }
    }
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

  /** Changes how many jellies are in the scene and restarts. */
  setJellyCount(count: number): void {
    if (count === this.session.jellyCount) return;
    this.rebuild(() => this.session.setJellyCount(count));
  }

  getJellyCount(): number {
    return this.session.jellyCount;
  }

  getMaterial(): MaterialSettings {
    return { ...this.session.material };
  }

  isCustomMaterial(): boolean {
    return this.session.isCustomMaterial;
  }

  /** Turns the touch sound on or off. */
  /**
   * Sounds the piano keys of the morsels just eaten, together.
   *
   * Together is the point: two jellies eating on the same frame, or one
   * jelly taking two morsels, is a chord. See `audio/PianoVoices`.
   */
  /**
   * Sounds these notes, and prints each one over the morsel it came from.
   *
   * The two together on purpose. A player who hears nothing cannot tell
   * whether the page failed to work out which morsel was eaten or failed to
   * play it, and those are different faults in different places. The label
   * appears when the morsel was found and says, by being struck through,
   * whether it was played. See `objects/NoteLabels.ts`.
   */
  soundEaten(eaten: readonly EatenMorsel[]): void {
    if (eaten.length === 0) return;

    const sounded = this.playNotes(eaten.map((one) => one.note));

    for (const one of eaten) this.noteLabels.show(one.note, one, sounded);
  }

  /** Whether the notes actually went out. */
  playNotes(keys: readonly number[]): boolean {
    if (keys.length === 0 || !this.notesOn) return false;

    // The jelly's sound engine owns the page's one audio context, and lends
    // it whether or not its own noise is wanted: the two switches are
    // separate, but there is still only one context and one gesture to
    // unlock it.
    const context = this.sound.audioContext();
    // Nothing before the page has been touched: a suspended context would
    // queue the notes and play them all at once when it woke.
    if (!context || context.state !== "running") return false;

    if (!this.piano) this.piano = new PianoVoices(context);

    this.piano.playAll(keys);
    return true;
  }

  /**
   * Draws the jellies as boxes or as balls, and says whether that changed.
   *
   * Only the skin: the lattice, the physics and what is sent to anybody
   * else are all untouched, so this is safe to flip at any moment.
   */
  setJellyShape(shape: JellyShape): boolean {
    if (shape === this.jellyShape) return false;

    this.jellyShape = shape;
    for (const jelly of this.jellies) jelly.setShape(shape);
    this.repaintJellies();
    this.render();

    return true;
  }

  /** What the jellies are drawn as now. */
  getJellyShape(): JellyShape {
    return this.jellyShape;
  }

  /** Turns the morsels' notes on or off, leaving the jelly's own sound alone. */
  setNotesEnabled(enabled: boolean): void {
    this.notesOn = enabled;
    if (this.piano) this.piano.muted = !enabled;
  }

  setSoundEnabled(enabled: boolean): void {
    this.resetSound();
    this.sound.setEnabled(enabled);
  }

  private readonly onFirstGesture = () => {
    this.sound.unlock();
    this.renderer.domElement.removeEventListener("pointerdown", this.onFirstGesture);
    window.removeEventListener("keydown", this.onFirstGesture);
  };

  /**
   * How big a jelly is, whichever side is simulating it. In the room the
   * size is the server's to know, so it comes from the snapshot.
   */
  private scaleOfBody(bodyId: string): number {
    return this.sharedBuffer
      ? this.sharedScaleByBody.get(bodyId) ?? 1
      : this.growth.scaleOf(bodyId);
  }

  private resetSound(): void {
    this.deformation.clear();
    this.sound.silence();
  }

  /** Local strain drives each body's onset/reversal notes, independently of rigid motion. */
  private listenToJellies(deltaTime: number): void {
    if (!this.sound.enabled || (!this.sharedBuffer && (this.session.paused || this.physicsExcluded))) {
      this.resetSound(); return;
    }
    const measured = [];
    for (const body of this.bodies) {
      const scale = this.scaleOfBody(body.bodyId);
      const shape = this.deformation.sample(body.bodyId, body.lattice.getParticles(), deltaTime, scale);
      measured.push({ id: body.bodyId, scale, shape });
    }
    const active = measured.filter(({shape}) => shape.rate>0.025).length;
    for (const { id, scale, shape } of measured) {
      this.sound.texture(id, shape.rate/0.8, shape.rate>0 ? shape.compression/shape.rate : 0, shape.rate>0 ? shape.release/shape.rate : 0, scale, active);
    }
  }

  private rebuild(change: () => void): void {
    this.pointerInteraction.dispose();
    for (const jelly of this.jellies) jelly.dispose();
    for (const visualizer of this.particleVisualizers) visualizer.dispose();
    change();
    this.setupJellies();
    this.resetRecording();
    for (const jelly of this.jellies) jelly.update();
    this.repaintJellies();
    for (const visualizer of this.particleVisualizers) visualizer.update();
    this.lastMeshStep = this.physicsStep;
    this.render();
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  private resetRecording(): void {
    this.resetSound();
    this.frameProfile.reset();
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

      const shared = this.sharedBuffer?.sample(performance.now());
      if (shared) this.applySharedBodies(shared);

      const begin = this.profiling ? performance.now() : 0;
      if (!this.physicsExcluded) this.session.advance(deltaTime, this.onPhysicsStep);
      const simulationEnd = this.profiling ? performance.now() : 0;

      this.diagnostics.update(
        this.physicsWorld, this.physicsStep, this.simulationTime, time, this.session.describeRun(),
      );
      if (this.lastMeshStep !== this.physicsStep) {
        for (const visualizer of this.particleVisualizers) {
          if (visualizer.mesh.visible) visualizer.update();
        }
        for (const jelly of this.jellies) jelly.update();
        this.repaintJellies();
        this.lastMeshStep = this.physicsStep;
      }

      this.listenToJellies(deltaTime);
      this.noteLabels.update(deltaTime);
      this.awakening?.animate(time / 1000);
      // Every frame, not every quarter second: "in the middle of the screen"
      // is a thing you see, and a jelly that catches up four times a second
      // reads as a stutter rather than as a camera.
      this.keepOwnJellyCentred();
      this.clampView();
      this.aimTheRoomsCamera();
      this.controls.update();
      // Walking far enough is what redraws the ground under the player;
      // standing still costs an arc length.
      this.roundGround?.draw(this.getViewCentre());
      const meshEnd = this.profiling ? performance.now() : 0;
      this.render();
      if (this.profiling) this.frameProfile.add({
        interval: deltaTime * 1000,
        simulation: simulationEnd - begin,
        mesh: meshEnd - simulationEnd,
        render: performance.now() - meshEnd,
      });
    });
  }

  stop(): void {
    this.renderer.setAnimationLoop(null);
  }

  dispose(): void {
    this.stop();
    this.awakening?.dispose();
    document.removeEventListener("visibilitychange", this.onVisibilityChange);

    this.setWalkEnabled(false);
    this.pointerInteraction.dispose();
    this.controls.dispose();

    for (const jelly of this.jellies) jelly.dispose();
    for (const visualizer of this.particleVisualizers) visualizer.dispose();
    this.pieceVisualizer.dispose();
    this.noteLabels.dispose();
    this.jellyNames.dispose();
    this.roundGround?.dispose();
    this.sound.dispose();
    this.piano?.dispose();
    this.piano = null;
    this.renderer.domElement.removeEventListener("pointerdown", this.onFirstGesture);
    window.removeEventListener("keydown", this.onFirstGesture);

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
    this.applyParticleVisibility();
  }

  setParticlesVisible(visible: boolean): void {
    this.showParticles = visible;
    this.applyParticleVisibility();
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

  setBodyCollisionEnabled(enabled: boolean): void {
    this.session.setBodyCollisionEnabled(enabled);
  }

  setBondingEnabled(enabled: boolean): void {
    this.session.setBondingEnabled(enabled);
  }

  /**
   * Switches the jelly between elastic and clay.
   *
   * Sticking and colour mixing belong to clay: elastic jelly springs back and
   * keeps its own colour, so the two settings follow the material rather than
   * being separate switches.
   */
  setShapeRelaxationEnabled(enabled: boolean): void {
    this.session.setShapeRelaxationEnabled(enabled);
    this.session.setBondingEnabled(enabled);
    this.colorMixingEnabled = enabled;
  }

  /** How much shape clay keeps, and how hard it has to be pushed to give. */
  setShapeMemory(memory: number): void {
    this.session.setShapeMemory(memory);
  }

  setShapeYield(strain: number): void {
    this.session.setShapeYield(strain);
  }

  setShapeStretchMost(most: number): void {
    this.session.setShapeStretchMost(most);
  }

  /**
   * Where the camera is facing along the floor.
   *
   * Keyboard pushes are given in these terms so that "forward" means away
   * from the viewer, whichever way the camera has been turned.
   */
  /**
   * Where this viewer is looking, on the floor.
   *
   * This is what decides which region of the world the room sends: a watcher
   * is where its camera is, not where its jelly is. Panning away from your
   * own jelly is how you go somewhere else, and leaves the jelly behind.
   */
  getViewCentre(): { x: number; y: number; z: number } {
    const target = this.controls.target;
    return { x: target.x, y: target.y, z: target.z };
  }

  /**
   * Where this client's own jellies are standing, or null while it has none.
   *
   * The camera is asked to keep up with the jelly, so it has to be able to
   * find it: the jelly is the thing that moves under its own force, and the
   * view is what follows. Averaged over all of them, so a jelly that has
   * divided does not make the camera pick one half.
   */
  getOwnCentre(): { x: number; y: number; z: number } | null {
    let x = 0;
    let y = 0;
    let z = 0;
    let counted = 0;

    for (const body of this.bodies) {
      if (this.sharedOwnerByBody.get(body.bodyId) !== this.sharedOwnerNumber) continue;

      for (const particle of body.lattice.getParticles()) {
        x += particle.position.x;
        y += particle.position.y;
        z += particle.position.z;
        counted++;
      }
    }

    return counted === 0 ? null : { x: x / counted, y: y / counted, z: z / counted };
  }

  /**
   * Moves the view onto this place, keeping the angle and the distance.
   *
   * The camera is shifted by the same step as what it looks at, so following
   * a jelly into the next room reads as the view travelling there rather
   * than as the whole scene being rebuilt around the camera.
   */
  moveViewTo(point: { x: number; y?: number; z: number }): void {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) return;

    // Height is the ball's business. On a plane the view sits where it was
    // put and a client that sends two numbers means the floor; in a room,
    // which way is up changes from place to place, so a move with no height
    // in it would drag the camera through the ground.
    const y = Number.isFinite(point.y) ? point.y as number : this.controls.target.y;

    const stepX = point.x - this.controls.target.x;
    const stepY = y - this.controls.target.y;
    const stepZ = point.z - this.controls.target.z;

    this.controls.target.x += stepX;
    this.controls.target.y += stepY;
    this.controls.target.z += stepZ;
    this.camera.position.x += stepX;
    this.camera.position.y += stepY;
    this.camera.position.z += stepZ;

    // A jelly being dragged must not be yanked along by the view catching up
    // with it: the drag holds the world point it had.
    this.pointerInteraction.shiftView(stepX, stepZ, stepY);

    this.clampView();
    this.controls.update();
  }

  /**
   * Keeps the camera on this client's own jelly, if it was asked to.
   *
   * The view is then a camera in the ordinary sense: the jelly is in the
   * middle of the screen and the world moves past it. Turning and zooming
   * are still the player's, because neither moves what is watched.
   */
  private keepOwnJellyCentred(): void {
    if (!this.viewLocked) return;

    const own = this.getOwnCentre();
    if (!own) return;

    const target = this.controls.target;
    const apart = Math.hypot(
      own.x - target.x, own.y - target.y, own.z - target.z,
    );
    if (apart < 1e-4) return;

    this.moveViewTo(own);
  }

  /**
   * Locks the view onto this client's own jelly, and hands the mouse the
   * controls that go with it.
   *
   * A locked camera cannot be panned - the next frame would undo it - so
   * panning goes, and the right button turns as well as the left so that
   * turning is a gesture that works anywhere, including over a jelly the
   * left button would grab. The camera also stays above the floor: a view
   * that can roll underneath is not the flat, tilted one this asks for.
   */
  setViewLockedToOwnJelly(locked: boolean): void {
    this.viewLocked = locked;
    this.controls.enablePan = !locked;

    if (locked) {
      this.controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.ROTATE,
      };
      // Tilted, and never under the floor.
      this.controls.minPolarAngle = Math.PI / 9;
      this.controls.maxPolarAngle = Math.PI / 2.4;
      this.controls.update();
      return;
    }

    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    };
    this.controls.minPolarAngle = 0;
    this.controls.maxPolarAngle = Math.PI;
  }

  getViewForward(): { x: number; z: number } {
    if (this.inARoom) return this.roomViewForward();

    const x = this.controls.target.x - this.camera.position.x;
    const z = this.controls.target.z - this.camera.position.z;
    const length = Math.hypot(x, z);

    // Looking straight down leaves no direction on the floor; north will do.
    if (length < 1e-6) return { x: 0, z: -1 };

    return { x: x / length, z: z / length };
  }

  /**
   * The same direction on a ball, in the terms the room reads.
   *
   * The room takes a push as a pair of ground directions - `x` east and `z`
   * south, which is what the flat map's rows and columns already were - and
   * works out what that means in the tangent plane where the jelly stands.
   * So the pair stays the wire format and this is where the camera's heading
   * is turned into it: the part of where it looks that lies along the ground,
   * measured against east and south there.
   */
  private roomViewForward(): { x: number; z: number } {
    const target = this.controls.target;
    const look = new THREE.Vector3(
      target.x - this.camera.position.x,
      target.y - this.camera.position.y,
      target.z - this.camera.position.z,
    );
    const frame = basisAt(target.x, target.y, target.z);
    const up = new THREE.Vector3(frame.up.x, frame.up.y, frame.up.z);

    // Only the part along the ground: looking down at your feet is not a
    // direction to walk in.
    look.addScaledVector(up, -look.dot(up));
    if (look.lengthSq() < 1e-12) return { x: 0, z: -1 };
    look.normalize();

    const east = look.x * frame.east.x + look.y * frame.east.y + look.z * frame.east.z;
    // South, because the map's rows run south and `z` has always meant a row.
    const south = -(look.x * frame.north.x + look.y * frame.north.y
      + look.z * frame.north.z);
    const length = Math.hypot(east, south);
    if (length < 1e-9) return { x: 0, z: -1 };

    return { x: east / length, z: south / length };
  }

  /** Whether the jelly at this index belongs to this client in the room. */
  isSharedJellyMine(index: number): boolean {
    const bodyId = this.bodies[index]?.bodyId;
    if (!bodyId) return false;
    return this.sharedOwnerByBody.get(bodyId) === this.sharedOwnerNumber;
  }

  /**
   * Turns press-and-hold-to-walk on, for a shared room.
   *
   * The handlers go on the canvas beside the ones that grab a jelly and the
   * ones that turn the view, and they get on by minding what is under the
   * pointer rather than by racing them: a press on a jelly is a grab and
   * never a walk, and a press that moves before the hold is earned is the
   * view being turned (`HoldWalk`).
   */
  setWalkEnabled(enabled: boolean): void {
    if (enabled === this.walkAllowed) return;
    this.walkAllowed = enabled;

    const canvas = this.renderer.domElement;
    if (enabled) {
      canvas.addEventListener("pointerdown", this.onWalkDown);
      canvas.addEventListener("pointermove", this.onWalkMove);
      window.addEventListener("pointerup", this.onWalkUp);
      canvas.addEventListener("pointercancel", this.onWalkUp);
      window.addEventListener("blur", this.onWalkOff);
      return;
    }

    canvas.removeEventListener("pointerdown", this.onWalkDown);
    canvas.removeEventListener("pointermove", this.onWalkMove);
    window.removeEventListener("pointerup", this.onWalkUp);
    canvas.removeEventListener("pointercancel", this.onWalkUp);
    window.removeEventListener("blur", this.onWalkOff);
    this.onWalkOff();
  }

  private readonly onWalkDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.cancelAutoWalk();
    const alreadyPressed = this.seedPress !== null;
    this.seedPress = null;
    const seed = !alreadyPressed && event.isPrimary !== false ? this.pickSeedAt(event.clientX, event.clientY) : null;
    if (seed) this.seedPress = { id: event.pointerId, x: event.clientX, y: event.clientY,
      at: performance.now(), target: seed };
    // A jelly under the pointer is something to take hold of, not a place to
    // walk to. Somebody else's counts: pulling theirs is refused by the room,
    // but it is still what the press was aimed at.
    if (this.pickJellyAt(event.clientX, event.clientY) !== null) {
      this.seedPress = null;
      this.holdWalk.release();
      return;
    }

    this.holdWalk.down(event.pointerId, event.clientX, event.clientY, performance.now());
  };

  private readonly onWalkMove = (event: PointerEvent): void => {
    if (this.seedPress && Math.hypot(event.clientX - this.seedPress.x, event.clientY - this.seedPress.y) > 12) {
      this.seedPress = null;
    }
    this.holdWalk.move(event.pointerId, event.clientX, event.clientY, performance.now());
  };

  private readonly onWalkUp = (event: PointerEvent): void => {
    const press = this.seedPress;
    if (press?.id === event.pointerId) {
      if (event.type === "pointerup" && performance.now() - press.at < 320
        && Math.hypot(event.clientX - press.x, event.clientY - press.y) <= 12) {
        this.autoWalk.start(press.target, performance.now());
        if (this.awakening) this.awakening.moving = true;
      }
      this.seedPress = null;
    }
    this.holdWalk.up(event.pointerId);
    this.controls.enableRotate = true;
  };

  private readonly onWalkOff = (): void => {
    this.seedPress = null;
    this.cancelAutoWalk();
    this.holdWalk.release();
    this.controls.enableRotate = true;
  };

  /**
   * Which way the held pointer is asking the jelly to walk, or null if
   * nothing is.
   *
   * Worked out when asked rather than every frame: the page sends pushes
   * twenty times a second, and the ground is solved for each one.
   *
   * It also takes the view's rotation away while a walk is on. The gesture
   * and a one-finger turn of the camera are the same drag, and the hold is
   * what tells them apart - so once it is a walk, the same finger moving
   * must steer and not spin the room.
   */
  getWalkPush(): { x: number; z: number } | null {
    if (!this.walkAllowed) return null;

    const aim = this.holdWalk.aimAt(performance.now());
    this.controls.enableRotate = aim === null;
    if (!aim) {
      const mine = this.getOwnCentre();
      if (!mine || performance.now() - this.lastSharedAt > 1000 || document.hidden) {
        this.cancelAutoWalk();
        return null;
      }
      const push = this.autoWalk.push(mine, performance.now());
      if (this.awakening) this.awakening.moving = this.autoWalk.active;
      return push;
    }
    this.cancelAutoWalk();

    const mine = this.getOwnCentre();
    const ground = this.roundGround;
    if (!mine || !ground) return null;

    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pickPointer.x = ((aim.x - rect.left) / rect.width) * 2 - 1;
    this.pickPointer.y = -((aim.y - rect.top) / rect.height) * 2 + 1;
    this.pickRaycaster.setFromCamera(this.pickPointer, this.camera);

    const spot = groundHit(
      this.pickRaycaster.ray.origin,
      this.pickRaycaster.ray.direction,
      (x, y, z) => ground.radiusAt(x, y, z),
    );
    if (!spot) return null;

    return walkPush(mine, spot);
  }

  /** Index of the jelly under these client coordinates, or null for none. */
  pickJellyAt(clientX: number, clientY: number): number | null {
    const rect = this.renderer.domElement.getBoundingClientRect();

    this.pickPointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pickPointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.pickRaycaster.setFromCamera(this.pickPointer, this.camera);

    const hit = this.pickRaycaster.intersectObjects(
      this.jellies.map((jelly) => jelly.mesh),
      false,
    )[0];

    if (!hit) return null;

    const index = this.jellies.findIndex((jelly) => jelly.mesh === hit.object);
    return index === -1 ? null : index;
  }

  /**
   * Repaints the jelly, discarding whatever colour it had mixed.
   *
   * Jellies bonded into one lump are repainted together: once they read as a
   * single body, colouring half of it would be surprising.
   */
  setJellyColor(index: number, appearance: JellyAppearance): void {
    const target = this.bodies[index];
    if (!target) return;

    const component = this.physicsWorld.componentIdOf(target.bodyId);

    this.bodies.forEach((body, i) => {
      if (this.physicsWorld.componentIdOf(body.bodyId) !== component) return;

      this.paintJelly(i, appearance);
    });

    this.repaintJellies();
    this.render();
  }

  releaseBonds(): void {
    this.session.releaseBonds();
  }

  /** Live bond count and mean maturity, for the UI. */
  getBondState(): { count: number; maturity: number } {
    return {
      count: this.physicsWorld.bondCount,
      maturity: this.physicsWorld.bondMaturity,
    };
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
    // Covers the whole arena: a box smaller than the floor leaves the jellies
    // near the rim with no shadow at all.
    directionalLight.shadow.camera.near = 0.5;
    directionalLight.shadow.normalBias = 0.02;
    this.sun = directionalLight;
    this.applyShadowReach();

    this.scene.add(directionalLight);

    const rimLight = new THREE.DirectionalLight(0xffe4ef, 1.5);
    rimLight.position.set(2, 4, -4);
    this.scene.add(rimLight);
  }

  /**
   * A low rim marking the arena the physics keeps the jellies inside. The
   * physics wall has no top, so the rim only has to show where the edge is;
   * a full-height box would sit between the camera and the jellies.
   */
  private setupWalls(): void {
    for (const wall of this.walls) {
      this.scene.remove(wall);
      wall.geometry.dispose();
    }
    this.walls = [];

    // See `inARoom`: a world of rooms has no edge worth drawing.
    if (this.inARoom) return;

    const limit = this.worldHalfExtent;
    const height = 1.2;
    const thickness = 0.12;

    const material = this.wallMaterial ?? new THREE.MeshStandardMaterial({
      color: 0x8d9bb0,
      roughness: 0.85,
      metalness: 0,
      transparent: true,
      opacity: 0.35,
      envMapIntensity: 0.2,
    });
    this.wallMaterial = material;

    const sides: [number, number, number, number, number][] = [
      [limit * 2 + thickness * 2, height, thickness, 0, -limit],
      [limit * 2 + thickness * 2, height, thickness, 0, limit],
      [thickness, height, limit * 2, -limit, 0],
      [thickness, height, limit * 2, limit, 0],
    ];

    for (const [width, tall, depth, x, z] of sides) {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(width, tall, depth),
        material,
      );
      wall.position.set(x, tall / 2, z);
      wall.receiveShadow = true;
      this.walls.push(wall);
      this.scene.add(wall);
    }
  }

  /**
   * Puts walls around the room this viewer is in.
   *
   * A player is sent one room and nothing past its boundary, so crossing one
   * makes the jellies they were watching vanish. The walls are what make
   * that a place they left rather than a glitch.
   *
   * They also replace the arena's rim here. The world grows a room at a time
   * as somebody walks towards its edge, so the rim is a wall that always
   * retreats before anybody reaches it: drawing it would promise an edge the
   * world does not have.
   */
  /**
   * Puts the country under the floor of the rooms in sight.
   *
   * Not the whole of it. The world is only as wide as the rooms people have
   * walked into, so a country drawn all at once hangs over floor that is not
   * there - and a player cannot reach any of it without walking anyway. The
   * nine rooms around them is what they can see.
   */
  /**
   * Turns this scene into a room of the shared world.
   *
   * There used to be a square painted on the floor here, breathing, round
   * the room the viewer was standing in. The reason was real - a room is
   * sent on its own, so the floor past its boundary is empty whatever is
   * out there, and somebody who crosses one watches the jellies around them
   * vanish - but on the Moon's ground it was a bright pink rectangle over a
   * crater field, and it said less about the place than the place did.
   * `git log` has it if the vanishing ever needs explaining again.
   */
  private enterRoom(): void {
    if (this.inARoom) return;
    this.inARoom = true;

    // The flat floor goes, rather than being recoloured and dropped out of
    // sight. It used to be the sheet of space under a map; the map is a ball
    // now, and a plane through the middle of a ball cuts it in half.
    if (this.ground) {
      this.scene.remove(this.ground);
      this.ground.geometry.dispose();
      (this.ground.material as THREE.Material).dispose();
      this.ground = null;
    }
    this.setupWalls();

    this.roundGround = new RoundGround();
    this.scene.add(this.roundGround.group);
    // The real heights come over the network, so the first frames are a
    // smooth ball and the ground arrives under the jellies a moment later.
    void this.roundGround.load();

    // Black sky and no fog. Fog was there to keep a zoomed-out arena from
    // fading into the background colour; here the background is the sky, and
    // the thing in the distance is the Moon, which has no haze over it.
    this.scene.background = new THREE.Color(SPACE_COLOUR);
    this.scene.fog = null;

    // Far enough to see the whole ball behind the horizon, near enough to
    // stand next to a jelly.
    this.camera.near = 0.05;
    this.camera.far = 4000;
    this.camera.updateProjectionMatrix();
    this.controls.maxDistance = ROOM_VIEW_DISTANCE;

    // Standing on the surface, 173 units out: all of this has to be put
    // somewhere the camera is before the first frame, or it begins inside the
    // Moon and looks at the dark.
    //
    // At the room's own home (`homePlace`), not at the crossing of the
    // equator and the prime meridian. The room puts a newcomer's jelly at
    // home, which is twelve units from that crossing - far enough that a
    // camera aimed there has the jelly off the side of the screen, and the
    // player sees an empty Moon while the page is told it has a jelly.
    const home = homePlace();
    const out = new THREE.Vector3(home.x, home.y ?? 0, home.z).normalize();
    const up = out.clone();
    // Somewhere behind and above, which the orbit controls then hold to.
    const behind = new THREE.Vector3(0, 1, 0).cross(out);
    if (behind.lengthSq() < 1e-6) behind.set(1, 0, 0);
    behind.normalize();

    this.controls.target.copy(out).multiplyScalar(MOON_SPHERE_RADIUS + 1);
    this.camera.up.copy(up);
    this.camera.position.copy(this.controls.target)
      .addScaledVector(up, 4).addScaledVector(behind, 6);
    aimOrbitAxis(this.controls, up);
    this.controls.update();
  }

  private setupGround(): void {
    // Reaches past the rim, so a zoomed-out view does not end in empty space.
    const side = this.worldHalfExtent * 2 + 6;
    const geometry = new THREE.PlaneGeometry(side, side);

    if (this.ground) {
      this.ground.geometry.dispose();
      this.ground.geometry = geometry;
      return;
    }

    const material = new THREE.MeshStandardMaterial({
      color: TABLE_COLOUR,
      roughness: 1,
      envMapIntensity: 0.15,
    });

    const ground = new THREE.Mesh(geometry, material);

    ground.rotation.x = -Math.PI / 2;
    ground.position.y = 0;
    ground.receiveShadow = true;

    this.ground = ground;
    this.scene.add(ground);
  }

  private applyShadowReach(): void {
    if (!this.sun) return;

    // Covers the whole arena: a box smaller than the floor leaves the jellies
    // near the rim with no shadow at all.
    const reach = this.worldHalfExtent + 2;
    const shadow = this.sun.shadow.camera;
    shadow.left = -reach;
    shadow.right = reach;
    shadow.top = reach;
    shadow.bottom = -reach;
    shadow.far = this.worldHalfExtent * 3 + 10;
    shadow.updateProjectionMatrix();
  }

  /**
   * Draws the world the server is running rather than the one this build was
   * compiled with. Everything that used to read the arena constant - fog, the
   * ground, the rim, the shadow box and how far the camera may go - follows
   * from here.
   */
  setWorldHalfExtent(value: number): void {
    // A room's own size is the Moon's, and everything that used to follow
    // from this number - the fog, the floor plane, the rim, how far the
    // camera may go - either does not exist there or is set once when the
    // room is entered.
    if (this.inARoom) return;

    if (
      !Number.isFinite(value) || value <= 0 || value > MAX_WORLD_HALF_EXTENT
      || value === this.worldHalfExtent
    ) {
      return;
    }

    this.worldHalfExtent = value;

    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.near = value * 1.7;
      this.scene.fog.far = this.viewDistance * 2.5;
    }

    this.camera.far = Math.max(100, this.viewDistance * 3);
    this.camera.updateProjectionMatrix();
    this.controls.maxDistance = this.viewDistance;

    this.setupGround();
    this.setupWalls();
    this.applyShadowReach();
    this.clampView();
  }
}

/** The colour a shared jelly is drawn in: the owner's, or the one they chose. */
function sharedAppearance(body: SharedBodySnapshot): JellyAppearance {
  const fallback = jellyAppearanceOf(Math.max(0, body.owner - 1));
  if (body.color === null) return fallback;

  return {
    label: fallback.label,
    color: body.color,
    attenuationColor: deriveAttenuation(body.color),
  };
}
