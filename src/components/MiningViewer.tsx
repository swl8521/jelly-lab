import { MoonMap } from "./MoonMap";
import { ObservationTime, type ObservationSelection } from "./ObservationTime";
import { useCallback, useEffect, useRef, useState } from "react";
import { MiningScene } from "../engine/MiningScene";
import type { MarsOrbitStatus } from "../engine/MarsOrbit";
import { CreatureRoom, NO_CREATURES, type CreatureState } from "../shared/creatureRoom";
import { StoneRoom, NO_STONES, MOST_PLACED, type StoneState } from "../shared/stoneRoom";
import { justBorn } from "../shared/creatures";
import { stoneName } from "../shared/stones";
import { CreatureReading } from "./CreatureReading";
import { EcosystemBoard } from "./EcosystemBoard";
import { creatureName, miningTexts } from "../shared/miningTexts";
import { LANG_NAMES, startLang, writeLang, type Lang } from "../shared/language";
import * as THREE from "three";
import { MAP_CREDIT, eastWest, northSouth } from "../world/moon";
import { SKY_CREDIT } from "../engine/MoonSky";
import { MiningMusic, readMiningMusic, writeMiningMusic } from "../audio/MiningMusic";
import { useDragScroll } from "./useDragScroll";
import "./mining.css";

/**
 * A place the way a map writes it: 12.345°N · 45.678°E. The equator, the prime
 * meridian and the antimeridian get no letter, because they are neither side.
 *
 * Only ever used for **where the person is standing**, which does not move
 * unless they move it. No creature's place is written down anywhere
 * (로드맵 A절 3-사): it would be wrong by the time anybody got there.
 */
function coordsText(lat: number, lon: number) {
  return `${northSouth(lat, 3)} · ${eastWest(lon, 3)}`;
}

/**
 * The Moon, and what is living on it.
 *
 * There is nothing to collect here (2026-12-15 사용자 기획). The page keeps no
 * record of its own any more - no wallet, no catalog, no analysis, no
 * explorer code - and `jelly-lab.mining.v1` is neither read nor written.
 * What is left is a ball to turn, the creatures that came out of the site's
 * own crawler traffic, and the stone this visit leaves behind.
 *
 * **Where a visit begins is the server's to say**: it answers with a place
 * and with the stone at its feet. If the server is unavailable, the page
 * chooses a random point without moving the camera when a late reply arrives.
 */
export default function MiningViewer() {
  const host = useRef<HTMLDivElement>(null);
  const panel = useDragScroll<HTMLElement>();
  /** The compass dial. The scene turns it itself, every frame of a drag. */
  const compass = useRef<HTMLDivElement>(null);
  const scene = useRef<MiningScene | null>(null);
  const observationTime = useRef<number | null>(null);
  const [observationSelection, setObservationSelection] = useState<ObservationSelection>(null);
  const changeObservation = (selection: ObservationSelection, time: number | null) => {
    observationTime.current = time;
    setObservationSelection(selection);
  };
  const music = useRef<MiningMusic | null>(null);
  const [lang, setLang] = useState<Lang>(startLang);
  const text = miningTexts(lang);
  const skyText = useRef(text);
  const [tune, setTune] = useState(readMiningMusic);
  // What the map is drawn from, taken when it opens: a ref is not for rendering.
  const [map, setMap] = useState<{
    relief: ReturnType<MiningScene["relief"]>; facing: THREE.Vector3;
    /** The server's clock as the map opened: the creature dots are that moment. */
    now: number;
  } | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [marsStatus, setMarsStatus] = useState<MarsOrbitStatus | null>(null);
  const marsOpen = marsStatus !== null;
  const marsSurface = marsStatus === "surface";
  const moonButton = useRef<HTMLButtonElement>(null);
  const marsReturnFocus = useRef<HTMLElement | null>(null);
  const leaveMars = useCallback(() => {
    scene.current?.leaveMarsOrbit();
    setMarsStatus(null);
    requestAnimationFrame(() => (marsReturnFocus.current ?? host.current)?.focus());
  }, []);
  useEffect(() => {
    if (marsOpen) moonButton.current?.focus();
  }, [marsOpen]);
  const [place, setPlace] = useState({ lat: 0, lon: 0 });
  /** The stones, and where this visit begins. */
  const [stones, setStones] = useState<StoneState>(NO_STONES);
  const stoneRoom = useRef<StoneRoom | null>(null);
  // Which trouble, not its wording: the message is read in whatever language
  // the page is speaking when it is drawn.
  const [error, setError] = useState<"" | "relief" | "scene">("");
  const [ready, setReady] = useState(false);
  const [helpVisible, setHelpVisible] = useState(true);
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => setHelpVisible(false), 5_000);
    return () => clearTimeout(timer);
  }, [ready]);
  // What is living on the Moon, and which one is being read. The room is kept
  // in a ref as well as in state: the scene asks it for the server's clock on
  // every frame, and a frame is no place for a re-render.
  const [creatures, setCreatures] = useState<CreatureState>(NO_CREATURES);
  /** Which creature is being read, and the server's clock when it opened. */
  const [met, setMet] = useState<{ id: string; now: number } | null>(null);
  /**
   * The creature that has just been born, for the notice.
   *
   * A birth lands anywhere on a Moon a thousand units round, so almost every
   * one happens out of sight. The notice is what makes it an event rather
   * than a creature that was quietly always there.
   */
  // Which one was born, not what it is called: the name is the language's,
  // and the language can change while the notice is up.
  const [hatched, setHatched] = useState<{ botType: string; id: string; at: number } | null>(null);
  /**
   * The creature the camera is riding, if any.
   *
   * Set by the scene, which lets go the moment the ground is touched. No
   * coordinates are shown anywhere any more (로드맵 A절 3-사) - this is what
   * took their place.
   */
  const [followed, setFollowed] = useState<string | null>(null);
  /** The ecosystem board, and the server's clock when it opened. */
  const [life, setLife] = useState<{ now: number } | null>(null);
  /**
   * What to say about the stone just put down, and when it was said.
   *
   * The number, not the sentence: the language can change while a notice is
   * up, and the same mistake was made once with the birth notice. `kind`
   * picks the wording, so a refusal and a stone share the one notice.
   */
  const [left, setLeft] = useState<
    { kind: "placed"; stone: number; at: number }
    | { kind: "spent" | "nobody" | "failed"; at: number }
    | null>(null);
  /** True while the server is being asked, so a held key asks once. */
  const putting = useRef(false);
  const creatureRoom = useRef<CreatureRoom | null>(null);

  // The document says which language it is in, so a reader follows along.
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => {
    skyText.current = text;
    scene.current?.setSkyNames(text.skyNames, text.marsOrbit.open);
  }, [text]);

  const openMars = useCallback(() => {
    const manager = scene.current;
    if (!manager) return;
    marsReturnFocus.current = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    setMap(null); setMet(null); setLife(null);
    setMarsStatus("loading");
    manager.enterMarsOrbit(setMarsStatus);
  }, []);

  useEffect(() => {
    if (!host.current) return;
    // The loop under everything. A browser will not play it before the page
    // has been touched, so the first touch of the Moon is what starts it.
    const loop = new MiningMusic();
    music.current = loop;
    const wake = () => loop.start();
    const doze = () => loop.setAwake(document.visibilityState === "visible");
    const board = host.current;
    board.addEventListener("pointerdown", wake);
    document.addEventListener("visibilitychange", doze);
    let manager: MiningScene | undefined;
    // The creatures are the site's own crawler traffic, read as a world. The
    // page works out every position itself, so this only asks what is new.
    // Which creatures this page has been told of, so a birth is announced
    // once. The room sends the whole Moon now and then, not only what changed.
    const known = new Set<string>();
    const living = new CreatureRoom(state => {
      setCreatures(state);
      stoneRoom.current?.removeCollected(state.events
        .filter(one => one.what === "took" && one.stone !== undefined).map(one => one.stone!));
      manager?.setCreatures(state.creatures, () => living.now());
      // The same rule the rising uses: new to this page, and young enough
      // that its birth is still news. An old creature heard of for the
      // first time is not an event.
      const at = living.now();
      for (const one of state.creatures) {
        if (known.has(one.id)) continue;
        known.add(one.id);
        if (!justBorn(one, at)) continue;
        setHatched({ botType: one.botType, id: one.id, at: Date.now() });
      }
    });
    creatureRoom.current = living;
    // The stones, and this visit's own place. The room asks with where the
    // page is looking, so a first answer carries what is near rather than
    // every stone ever placed.
    let startFrame: number | null = null;
    let askedAgain = false;
    const field = new StoneRoom(state => {
      setStones(state);
      manager?.setStones(state.stones);
      if (state.here) startScene(state.here);
      else if (!askedAgain && field.online) {
        // The first response can issue the visit cookie without a place.
        askedAgain = true;
        field.refresh();
      }
    });
    stoneRoom.current = field;
    const startScene = (place: { lat: number; lon: number }) => {
      if (startFrame !== null) return;
      clearTimeout(startFallback);
      startFrame = requestAnimationFrame(() => {
        try {
          manager = new MiningScene(board, place, coords => {
            setPlace(coords); setReady(true);
            // Both rooms ask with this, so answers only include what is near.
            field.look(coords);
            living.look(coords);
          }, () => setError("relief"), () => observationTime.current ?? Date.now());
          scene.current = manager;
          manager.setSkyNames(skyText.current.skyNames, skyText.current.marsOrbit.open);
          manager.watchMars(openMars);
          manager.setCompass(compass.current);
          manager.setCreatures(living.known.creatures, () => living.now());
          manager.setStones(field.known.stones);
          manager.watchCreatures(id => { setMet({ id, now: living.now() }); setMap(null); });
          manager.watchFollow(setFollowed);
          living.start();
        } catch {
          setError("scene");
        }
      });
    };
    const startFallback = setTimeout(() => {
      startScene({
        lat: Math.asin(2 * Math.random() - 1) * 180 / Math.PI,
        lon: Math.random() * 360 - 180,
      });
    }, 8_000);
    field.start();
    return () => {
      clearTimeout(startFallback);
      if (startFrame !== null) cancelAnimationFrame(startFrame);
      living.stop(); creatureRoom.current = null;
      field.stop(); stoneRoom.current = null;
      manager?.dispose(); scene.current = null;
      board.removeEventListener("pointerdown", wake);
      document.removeEventListener("visibilitychange", doze);
      loop.dispose(); music.current = null;
    };
  }, [openMars]);

  useEffect(() => {
    scene.current?.setBlocked(map !== null || met !== null);
  }, [map, met]);
  const toggleMap = () => {
    if (!scene.current) return;
    // Read here rather than while drawing: the map is a picture of the ground
    // and of where the creatures were when it opened.
    const now = creatureRoom.current?.now() ?? Date.now();
    setMap(open => open ? null : {
      relief: scene.current?.relief() ?? null,
      facing: scene.current?.facing() ?? new THREE.Vector3(0, 0, 1),
      now,
    });
  };
  const toggleLife = () => {
    // As the map does: the board is a tally of the moment it was opened, so
    // the clock is read here and nothing in it moves afterwards.
    const now = creatureRoom.current?.now() ?? Date.now();
    setLife(open => open ? null : { now });
  };
  // The notice clears itself, so it never outstays its welcome on a still screen.
  useEffect(() => {
    if (!hatched) return;
    const timer = setTimeout(() => setHatched(null), 6000);
    return () => clearTimeout(timer);
  }, [hatched]);
  useEffect(() => {
    if (!left) return;
    const timer = setTimeout(() => setLeft(null), 6000);
    return () => clearTimeout(timer);
  }, [left]);
  /**
   * Puts a stone down where the camera is standing.
   *
   * `place` is that spot - the same value the corner reads out - so what the
   * page asks for is what the person can see. The room folds the answer in
   * at once, so the stone appears under the feet rather than at the next
   * poll half a minute later.
   */
  const putStone = useCallback(async () => {
    const room = stoneRoom.current;
    if (!room || !ready || putting.current) return;
    putting.current = true;
    try {
      const put = await room.place(place);
      const at = Date.now();
      if (put.stone) setLeft({ kind: "placed", stone: put.stone.n, at });
      else if (put.why === "spent") setLeft({ kind: "spent", at });
      else if (put.why === "nobody") setLeft({ kind: "nobody", at });
      else setLeft({ kind: "failed", at });
    } finally {
      putting.current = false;
    }
  }, [place, ready]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable=true]")) return;
      if (marsOpen) {
        if (event.key === "Escape" && !event.repeat) {
          leaveMars();
        } else {
          scene.current?.handleMarsKey(event);
        }
        return;
      }
      if (event.code === "KeyM" && !event.repeat) { event.preventDefault(); toggleMap(); }
      if (event.code === "KeyL" && !event.repeat) { event.preventDefault(); toggleLife(); }
      // One stone a press, never a stream: `event.repeat` is a held key.
      if (event.code === "KeyP" && !event.repeat) { event.preventDefault(); void putStone(); }
      if (event.code === "Escape") { setMap(null); setLife(null); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [marsOpen, leaveMars, putStone]);

  return <main className="mining-app">
    <div ref={host} tabIndex={-1} className={`mining-canvas${marsOpen ? " is-mars" : ""}`}
      aria-label={marsSurface ? text.marsOrbit.surface : marsOpen ? text.marsOrbit.title : text.canvas} />
    <div className="mining-lunar-interface" hidden={marsOpen}>
    <button className="mining-panel-toggle" aria-expanded={panelOpen} aria-controls="mining-panel"
      onClick={() => setPanelOpen(open => !open)}>
      <span>{panelOpen ? text.closePanel : text.openPanel}</span>
      <span>{text.creature.count(creatures.alive)}</span>
    </button>
    <section id="mining-panel" ref={panel} className={`mining-panel drag-scroll${panelOpen ? " is-open" : ""}`} aria-label={text.title}>
      <div className="mining-bags">
        <button className="mining-bag" disabled={!ready} onClick={toggleMap}>{text.mapButton}</button>
        <button className="mining-bag" onClick={toggleLife}>{text.ecosystem.open}
          <span>{text.creature.count(creatures.alive)}</span></button>
      </div>
      <ObservationTime text={text.observationTime} selection={observationSelection} active={!marsOpen}
        onTimeChange={changeObservation} />
      <p className="mining-intro">{text.intro[0]}<br />{text.intro[1]}</p>
      {/* What the numbers on the stones mean, without saying "visitors": the
          count is the newest stone's number (2026-12-15 권고). */}
      {stones.placed > 0 && <p className="mining-placed">{text.stonesPlaced(stones.placed)}</p>}
      {/* The one thing a person may do, and the only place it is offered.
          What it does and how many are left, and no more than that: a grey
          `(0 / 3)` says the rule without a sentence (2026-12-18 사용자 지시). */}
      <button className="mining-put" disabled={!ready || stones.left <= 0}
        onClick={() => void putStone()}>
        <span>{text.stone.put}</span>
        <span>{text.stone.left(stones.left, MOST_PLACED)}</span>
      </button>
    </section>
    <div className="mining-settings">
      <button type="button" aria-label={text.music(tune)} title={text.music(tune)}
        aria-pressed={tune} onClick={() => {
          const next = !tune; setTune(next); writeMiningMusic(next); music.current?.setEnabled(next);
        }}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M9 18V5l11-2v13M9 9l11-2" />
          <ellipse cx="6" cy="18" rx="3" ry="2" />
          <ellipse cx="17" cy="16" rx="3" ry="2" />
          {!tune && <path d="m3 3 18 18" />}
        </svg>
      </button>
      <button type="button" aria-label={`${text.language}: ${LANG_NAMES[lang === "ko" ? "en" : "ko"]}`}
        title={`${text.language}: ${LANG_NAMES[lang === "ko" ? "en" : "ko"]}`}
        onClick={() => { const next = lang === "ko" ? "en" : "ko"; setLang(next); writeLang(next); }}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <circle cx="12" cy="12" r="9" />
          <ellipse cx="12" cy="12" rx="4" ry="9" />
          <path d="M3 12h18M5 6h14M5 18h14" />
        </svg>
      </button>
    </div>
    <div className="mining-corner">
      {/* The place, and nothing beside it (2026-12-15 사용자 지시): what is
          at this visit's feet was written here too, and two readings in one
          corner read as one sentence that is not one. */}
      <div className="mining-location">
        <span>{ready ? coordsText(place.lat, place.lon) : text.locating}</span>
      </div>
    </div>
    {/* The compass stands in the bottom-right corner on its own (2026-12-15
        사용자 지시). A fixed circle, so the boxes in `.mining-corner` can
        grow a line without pushing it about. */}
    <div className="mining-compass-corner">
      <div className="mining-compass" role="img" aria-label={text.compass}>
        <div className="mining-compass-dial" ref={compass}>
          {/* The needle turns with the dial, so the red half points at true
              north. Two triangles meeting at the middle: the shape a compass
              needle has, rather than an arrow, because both ends mean
              something. */}
          <svg className="mining-compass-needle" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path className="is-north" d="M12 3 L16.2 12 L7.8 12 Z" />
            <path className="is-south" d="M12 21 L16.2 12 L7.8 12 Z" />
          </svg>
          <span className="mining-compass-north">{text.compassPoints.north}</span>
          <span className="mining-compass-east">{text.compassPoints.east}</span>
          <span className="mining-compass-south">{text.compassPoints.south}</span>
          <span className="mining-compass-west">{text.compassPoints.west}</span>
        </div>
        <span className="mining-compass-mark" />
      </div>
    </div>
    <div className="mining-help mining-help-desktop">{text.helpDesktop.map(one => <span key={one}>{one}</span>)}</div>
    {/* Each page load gets five seconds of touch hints once the scene is ready. */}
    {ready && helpVisible && <div className="mining-help mining-help-mobile">{text.helpMobile.map(one => <span key={one}>{one}</span>)}</div>}
    {!ready && !error && <p className="mining-message">{text.preparing}</p>}
    {error && <p className="mining-message" role="alert">{
      error === "relief" ? text.reliefError : text.sceneError
    }</p>}
    {hatched && <div key={`born-${hatched.at}`} className="mining-event is-creature" role="status">
      <span>{text.creature.hatched(creatureName(text, hatched.botType, hatched.id))}</span>
    </div>}
    {left && <div key={`stone-${left.at}`} className="mining-event is-stone" role="status">
      <span>{left.kind === "placed" ? text.stone.placed(stoneName(left.stone))
        : left.kind === "spent" ? text.stone.spent
          : left.kind === "nobody" ? text.stone.nobody : text.stone.failed}</span>
    </div>}
    {followed !== null && <p className="mining-following" role="status">
      {text.following(creatureName(text,
        creatures.creatures.find(one => one.id === followed)?.botType ?? "other", followed,
      ))}
    </p>}
    {met !== null && <CreatureReading
      one={creatures.creatures.find(one => one.id === met.id) ?? null}
      now={met.now} lang={lang} onClose={() => setMet(null)} />}
    {life && <EcosystemBoard creatures={creatures.creatures} events={creatures.events} past={creatures.past}
      alive={creatures.alive} kinds={creatures.kinds} now={life.now} lang={lang}
      onCreature={id => { scene.current?.follow(id); setLife(null); }}
      onClose={() => setLife(null)} />}
    {map && <MoonMap creatures={creatures.creatures} events={creatures.events} creatureNow={map.now}
      relief={map.relief} facing={map.facing} lang={lang}
      onClose={() => setMap(null)} />}
    <p className="mining-credit">{MAP_CREDIT}<br />{SKY_CREDIT}</p>
    </div>
    {marsOpen && <section className="mining-mars-hud" aria-labelledby="mining-mars-title">
      <header className="mining-mars-header">
        <h1 id="mining-mars-title">{marsSurface ? text.marsOrbit.surface : text.marsOrbit.title}</h1>
        <div className="mining-mars-actions">
          <button ref={moonButton} type="button" onClick={leaveMars}>{text.marsOrbit.back}</button>
        </div>
      </header>
      {(marsSurface || marsStatus === "ready" || marsStatus === "terrain-error") && <div className="mining-mars-time">
        <ObservationTime text={text.observationTime} selection={observationSelection} onTimeChange={changeObservation} />
      </div>}
      {marsStatus === "loading" && <p className="mining-message" role="status">{text.marsOrbit.loading}</p>}
      {marsStatus === "flight" && <p className="mining-mars-controls" role="status">{text.marsOrbit.flight}</p>}
      {marsStatus === "error" && <p className="mining-message" role="alert">{text.marsOrbit.error}</p>}
      {marsStatus === "landing" && <p className="mining-message" role="status">{text.marsOrbit.landing}</p>}
      {marsStatus === "terrain-error" && <p className="mining-message" role="alert">{text.marsOrbit.terrainError}</p>}
      {(marsStatus === "ready" || marsSurface) &&
        <p className="mining-mars-controls">{marsSurface ? text.marsOrbit.surfaceControls : text.marsOrbit.controls}</p>}
      {marsStatus !== "loading" && marsStatus !== "error" &&
        <p className="mining-credit">Viking · NASA/JPL/USGS{marsSurface && <> | MOLA · NASA PDS</>}<br />{SKY_CREDIT}</p>}
    </section>}
  </main>;
}
