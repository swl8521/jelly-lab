import { RockCatalog } from "./RockCatalog";
import { MoonMap } from "./MoonMap";
import { CountryPicker } from "./CountryPicker";
import { NationBoard } from "./NationBoard";
import { regionName, REGION_NAME_COST } from "../shared/miningPlaces";
import { SPECIMENS, kindName, rarityName, type SpecimenId } from "../shared/rockCatalog";
import { useEffect, useMemo, useRef, useState } from "react";
import { MiningScene } from "../engine/MiningScene";
import {
  harvestMany, pruneHarvest, rockCycle, MINING_KEY, SCORE_VALUE, readMiningSave, kindOf,
  applyRecord, overtaken, stand,
  type MiningSave
} from "../shared/mining";

import { MiningRoom } from "../shared/miningRoom";
import { LabRoom, NO_LAB, type LabResult, type LabState } from "../shared/labRoom";
import { AnalysisLab } from "./AnalysisLab";
import { ExplorerCode } from "./ExplorerCode";
import { CreatureRoom, NO_CREATURES, type CreatureState } from "../shared/creatureRoom";
import { botTypeOf, creatureAt, justBorn, type BotType } from "../shared/creatures";
import { CreatureReading } from "./CreatureReading";
import { EcosystemBoard } from "./EcosystemBoard";
import { NationRoom, NATION_KEY, NO_NATIONS, rankOf, type NationState } from "../shared/nationRoom";
import { countryName } from "../shared/countries";
import { miningTexts } from "../shared/miningTexts";
import { LANGS, LANG_NAMES, startLang, writeLang, type Lang } from "../shared/language";
import * as THREE from "three";
import { SEED_CHAPTER_KEY } from "../shared/awakening";
import { remainingText, type RockEvent } from "../shared/miningEvents";
import { MAP_CREDIT, eastWest, latLonOf, northSouth } from "../world/moon";
import { MiningFeedback, readMiningVibration, writeMiningVibration } from "../audio/MiningFeedback";
import { MiningMusic, readMiningMusic, writeMiningMusic } from "../audio/MiningMusic";
import { useDragScroll } from "./useDragScroll";
import { readSoundPreference, writeSoundPreference } from "../audio/soundPreference";
import "./mining.css";

/**
 * A place the way a map writes it: 12.345°N · 45.678°E. The equator, the prime
 * meridian and the antimeridian get no letter, because they are neither side.
 */
function coordsText(lat: number, lon: number) {
  return `${northSouth(lat, 3)} · ${eastWest(lon, 3)}`;
}

function load() {
  try { return readMiningSave(localStorage.getItem(MINING_KEY), localStorage.getItem(SEED_CHAPTER_KEY)); }
  catch { return readMiningSave(null); }
}

export default function MiningViewer() {
  const host = useRef<HTMLDivElement>(null);
  const panel = useDragScroll<HTMLElement>();
  /** The compass dial. The scene turns it itself, every frame of a drag. */
  const compass = useRef<HTMLDivElement>(null);
  const scene = useRef<MiningScene | null>(null);
  const feedback = useRef<MiningFeedback | null>(null);
  const music = useRef<MiningMusic | null>(null);
  const [lang, setLang] = useState<Lang>(startLang);
  const text = miningTexts(lang);
  const [sound, setSound] = useState(readSoundPreference);
  const [tune, setTune] = useState(readMiningMusic);
  const [vibration, setVibration] = useState(readMiningVibration);
  const [save, setSave] = useState(load);
  const current = useRef(save);
  const regionalCounts = useMemo(() => new Map(Object.entries(save.regions)), [save.regions]);
  const [catalog, setCatalog] = useState(false);
  // What the map is drawn from, taken when it opens: a ref is not for rendering.
  const [map, setMap] = useState<{
    relief: ReturnType<MiningScene["relief"]>; facing: THREE.Vector3;
    /** The server's clock as the map opened: the dots are that moment. */
    now: number;
  } | null>(null);
  // What was found first, as specimen ids: the names are read at drawing time
  // so a switch of language renames what is already on screen.
  const [discovery, setDiscovery] = useState<SpecimenId[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  // The panel is two pages: what the rocks are spent on, and the rest.
  const [tab, setTab] = useState<"mine" | "more">("mine");
  const [place, setPlace] = useState({ key: "", count: 0, lat: 0, lon: 0 });
  // Which trouble, not its wording: the message is read in whatever language
  // the page is speaking when it is drawn.
  const [error, setError] = useState<"" | "storage" | "relief" | "scene">("");
  const [gained, setGained] = useState(0);
  const [gainAmount, setGainAmount] = useState(1);
  const [ready, setReady] = useState(false);
  const [event, setEvent] = useState<{ lat: number; lon: number; at: number } | null>(null);
  const [piles, setPiles] = useState<RockEvent[]>([]);
  const [clock, setClock] = useState(() => Date.now());
  const [online, setOnline] = useState(true);
  // Out of reach for long enough to be worth saying. Rare rocks are held back
  // from the first miss either way - this is only about the notice, which a
  // server restart or a moment without signal should not raise.
  const [lost, setLost] = useState(false);
  // When the last claim came back short, so the same notice can play twice.
  const [missed, setMissed] = useState(0);
  // A legendary rock is one in twelve thousand: its own notice, its own sound.
  const [legendary, setLegendary] = useState<{ id: SpecimenId; at: number } | null>(null);
  // The country board. `mine` is null until this browser says where it is from.
  const [nations, setNations] = useState<NationState>(NO_NATIONS);
  const [nationsOnline, setNationsOnline] = useState(true);
  // Until the board has answered once, this browser is not asked anything:
  // a build with no register would otherwise show a picker that leads nowhere.
  const [nationsHeard, setNationsHeard] = useState(false);
  const [board, setBoard] = useState(false);
  // The picker: asked once by itself, and opened again by `국가 변경`.
  const [picking, setPicking] = useState(false);
  const [pickFailed, setPickFailed] = useState(false);
  const nationRoom = useRef<NationRoom | null>(null);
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
  const [hatched, setHatched] = useState<
    { kind: BotType; lat: number; lon: number; at: number } | null
  >(null);
  /** The ecosystem board, and the server's clock when it opened. */
  const [life, setLife] = useState<{ now: number } | null>(null);
  /** The analysis lab, as the server last described it, and whether it answers. */
  const [lab, setLab] = useState<LabState>(NO_LAB);
  const [labOnline, setLabOnline] = useState(false);
  const [labOpen, setLabOpen] = useState(false);
  /** The explorer code panel: issuing a code, and typing one in. */
  const [codeOpen, setCodeOpen] = useState(false);
  const labRoom = useRef<LabRoom | null>(null);
  /**
   * Collecting results, as the scene's own effect left it.
   *
   * The panel is drawn outside the effect that built the room, so what it
   * calls is kept here rather than rebuilt on every render.
   */
  const collect = useRef<(what: { ids?: readonly string[]; all?: boolean }) => void>(() => {});
  /** When the lab last refused a rock for want of room. */
  const [labFull, setLabFull] = useState(0);
  const creatureRoom = useRef<CreatureRoom | null>(null);

  /**
   * Another tab of the same page has its own copy of the save, and writes it
   * back on anything it does. A tab left open while the work happens in a
   * second one would otherwise overwrite the newer save with its own stale
   * one - rocks, upgrades and all - the next time it saved anything.
   *
   * So a tab reads the stored save back whenever it comes to the front, and
   * follows the `storage` event while it is open.
   */
  useEffect(() => {
    const reread = () => {
      if (document.visibilityState !== "visible") return;
      const latest = load();
      if (JSON.stringify(latest) === JSON.stringify(current.current)) return;
      current.current = latest; setSave(latest);
      scene.current?.refresh();
    };
    const stored = (event: StorageEvent) => { if (event.key === MINING_KEY) reread(); };
    document.addEventListener("visibilitychange", reread);
    window.addEventListener("focus", reread);
    window.addEventListener("storage", stored);
    return () => {
      document.removeEventListener("visibilitychange", reread);
      window.removeEventListener("focus", reread);
      window.removeEventListener("storage", stored);
    };
  }, []);

  // The document says which language it is in, so a reader follows along.
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  function persist(next: MiningSave) {
    if (next === current.current) return;
    // Another tab may have mined while this one sat: its save is further on,
    // and writing this one over it would undo that work. Take theirs instead.
    try {
      const stored = localStorage.getItem(MINING_KEY);
      if (overtaken(stored, next)) {
        const latest = readMiningSave(stored);
        current.current = latest; setSave(latest); scene.current?.refresh();
        return;
      }
    } catch { /* 저장을 읽을 수 없으면 평소대로 쓴다 */ }
    current.current = next; setSave(next);
    try { localStorage.setItem(MINING_KEY, JSON.stringify(next)); }
    catch { setError("storage"); }
  }

  useEffect(() => {
    if (!host.current) return;
    const effects = new MiningFeedback();
    effects.setSound(readSoundPreference());
    effects.setVibration(readMiningVibration());
    feedback.current = effects;
    // The loop under everything. A browser will not play it before the page
    // has been touched, so the first press on the Moon is what starts it.
    const loop = new MiningMusic();
    music.current = loop;
    const wake = () => loop.start();
    const doze = () => loop.setAwake(document.visibilityState === "visible");
    const board = host.current;
    board.addEventListener("pointerdown", wake);
    document.addEventListener("visibilitychange", doze);
    let manager: MiningScene | undefined;
    // Which country this browser mines for, and how the countries stand.
    let remembered: string | null;
    try { remembered = localStorage.getItem(NATION_KEY); } catch { remembered = null; }
    const countries = new NationRoom((state, reachable) => {
      setNations(state); setNationsOnline(reachable);
      if (reachable) setNationsHeard(true);
    }, remembered);
    nationRoom.current = countries;
    // The creatures are the site's own crawler traffic, read as a world. The
    // page works out every position itself, so this only asks what is new.
    // Which creatures this page has been told of, so a birth is announced
    // once. The room sends the whole Moon now and then, not only what changed.
    const known = new Set<string>();
    const living = new CreatureRoom(state => {
      setCreatures(state);
      manager?.setCreatures(state.creatures, () => living.now());
      // The same rule the rising uses: new to this page, and young enough
      // that its birth is still news. An old creature heard of for the
      // first time is not an event.
      const at = living.now();
      for (const one of state.creatures) {
        if (known.has(one.id)) continue;
        known.add(one.id);
        if (!justBorn(one, at)) continue;
        const spot = creatureAt(one, at);
        const where = latLonOf(spot.x, spot.y, spot.z);
        setHatched({
          kind: botTypeOf(one.botType),
          lat: where.lat,
          lon: where.lon,
          at: Date.now(),
        });
      }
    });
    creatureRoom.current = living;
    // A mined rock is no longer claimed as it is picked up: it is a sample,
    // and the room is asked only once the analysis says it is worth asking
    // about (`award` below).
    const seen = new Set<number>();
    const room = new MiningRoom((state, reachable) => {
      setOnline(reachable);
      // Back in reach: the notice goes at once, however long it had been up.
      if (reachable) setLost(false);
      if (!reachable) return;
      setPiles(state.events);
      manager?.setRoom(state.events, state.taken);
      for (const pile of state.events) {
        if (seen.has(pile.seed)) continue;
        seen.add(pile.seed);
        setEvent({ lat: pile.lat, lon: pile.lon, at: Date.now() });
      }
    });
    /**
     * The lab answers with the record, and the record is the original.
     *
     * So this is where the wallet, the catalog and the region tallies change:
     * the page is told, it is never the one deciding - what is in
     * `localStorage` is a copy, and an answer overwrites it.
     *
     * There was a path for handing this browser's copy *up* to a record that
     * had nothing in it, for the browsers that mined before the record moved
     * to the server. It is gone (2026-12-14, 3단계): the grades all changed
     * with the judge's key and every record started again, so a copy from
     * before is a copy of a Moon that is not there - and a page that could
     * hand its numbers up could hand back the record that was just cleared.
     */
    const lab = new LabRoom(state => {
      setLab(state); setLabOnline(true);
      const was = current.current;
      const next = applyRecord(was, state.record);
      if (next === was) return;
      // `lifetime` only ever grows, and only collecting grows it: what it
      // grew by is what the analysis has just paid.
      const gain = next.lifetime - was.lifetime;
      const discovered = SPECIMENS.filter(specimen => !was.collection[specimen.id] && next.collection[specimen.id]);
      persist(next);
      if (gain > 0) { setGainAmount(gain); setGained(value => value + 1); }
      // The names are read now, in the language the page is speaking.
      if (discovered.length > 0) setDiscovery(discovered.map(specimen => specimen.id));
    });
    labRoom.current = lab;
    /**
     * Says what the lab found. The paying happened on the server.
     *
     * A prized rock is still the room's to give, and the collecting route is
     * where it is asked for now - at the moment the analysis says it is
     * prized, which is the first moment anybody could have asked. So what
     * arrives here is already settled: what was found, and what somebody
     * else had taken first.
     */
    const award = async ({ collected, denied }: { collected: readonly LabResult[]; denied: readonly string[] }) => {
      if (collected.length === 0 && denied.length === 0) return;
      if (denied.length > 0) setMissed(Date.now());
      if (collected.some(result => result.grade !== "common")) void countries.refresh();
      // Seventeen of these exist on the whole Moon, so finding one is not an
      // ordinary result: it gets its own notice and its own sound.
      const prize = collected.find(result => result.grade === "legendary");
      if (prize) {
        const kind = kindOf(prize.id);
        if (kind) setLegendary({ id: `${kind}:legendary` as SpecimenId, at: Date.now() });
        effects.celebrate();
      }
      else if (collected.length > 0) effects.play();
    };
    collect.current = what => {
      void lab.collect(what).then(answer => {
        void award(answer);
        /**
         * The first hero sample is when a record is worth keeping.
         *
         * A hero is one rock in two hundred (2026-12-14 사용자 결정): rare
         * comes up in the first few minutes and would read as a sign-up
         * box, and legendary already has a notice of its own. By the time
         * one of these comes out of the lab there is something to lose.
         */
        if (!lab.known.named && answer.collected.some(result => result.grade === "hero")) {
          setCodeOpen(true);
        }
      });
    };
    const start = requestAnimationFrame(() => {
      try {
        manager = new MiningScene(host.current!, () => current.current, ids => {
          // A mined rock is an unidentified sample: the hole is the page's,
          // and what was in it is the lab's to say (2026-12-14 기획).
          const dug = harvestMany(current.current, ids);
          if (dug !== current.current) persist(dug);
          effects.play();
          void lab.deposit(ids).then(taken => {
            // A full lab takes nothing, and a rock it would not take is a
            // rock that should still be standing there.
            const refused = ids.filter(id => !taken.includes(id));
            if (refused.length === 0) return;
            persist({
              ...current.current,
              harvested: current.current.harvested.filter(rock => !refused.includes(rock.id)),
            });
            manager?.settle(refused);
            setLabFull(Date.now());
          });
        }, (key, count, coords) => {
          setPlace({ key, count, ...coords }); setReady(true);
          // So a reload stands where the page was left, not at the landing site.
          const moved = stand(current.current, coords.lat, coords.lon);
          if (moved !== current.current) persist(moved);
        },
          () => setError("relief"));
        scene.current = manager;
        manager.setCompass(compass.current);
        manager.setRoom(room.known.events, room.known.taken);
        manager.setCreatures(living.known.creatures, () => living.now());
        manager.watchCreatures(id => { setMet({ id, now: living.now() }); setMap(null); });
        room.start();
        countries.start();
        lab.start();
        living.start();
      } catch {
        setError("scene");
      }
    });
    return () => {
      cancelAnimationFrame(start); room.stop(); countries.stop(); nationRoom.current = null;
      living.stop(); creatureRoom.current = null;
      lab.stop(); labRoom.current = null; collect.current = () => {};
      manager?.dispose(); scene.current = null;
      effects.dispose(); feedback.current = null;
      board.removeEventListener("pointerdown", wake);
      document.removeEventListener("visibilitychange", doze);
      loop.dispose(); music.current = null;
    };
  }, []);

  const askingCountry = picking || (nationsHeard && nationsOnline && nations.mine === null);
  useEffect(() => {
    scene.current?.setBlocked(catalog || map !== null || board || askingCountry || met !== null);
  }, [catalog, map, board, askingCountry, met]);
  /** Says where this browser is from, and remembers it for the next cookie. */
  const pickCountry = (code: string) => {
    setPickFailed(false);
    void nationRoom.current?.join(code).then(chosen => {
      if (!chosen) { setPickFailed(true); return; }
      try { localStorage.setItem(NATION_KEY, chosen); } catch { /* 저장이 안 되면 다음 접속에 다시 묻는다 */ }
      setPicking(false);
    });
  };
  const toggleMap = () => {
    // Read here rather than while drawing: the map is a picture of the moment
    // it was opened, and the creature dots are worked out from this.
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
  // Rocks grow back on their own, so the page lets go of what has filled in -
  // and when a grade's clock comes round its rocks stand somewhere new, which
  // is a rebuild even on a page that has mined nothing.
  useEffect(() => {
    let cycle = rockCycle(Date.now());
    const timer = setInterval(() => {
      const now = Date.now();
      const turned = rockCycle(now);
      const next = pruneHarvest(current.current, now);
      if (next !== current.current) persist(next);
      if (next === current.current && turned === cycle) return;
      cycle = turned;
      scene.current?.refresh();
    }, 60_000);
    return () => clearInterval(timer);
  }, []);
  // One tick a second, for the countdowns: a pile that is standing, an item
  // that is running, and the week the ranking runs in while the board is open.
  //
  // The dependency is the plain yes-or-no, not the save it is read from. With
  // the save in it the timer was thrown away and started again on every rock
  // picked up, so a player who kept mining never saw the second change.
  const counting = piles.length > 0 || board;
  useEffect(() => {
    if (!counting) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [counting]);
  // The same for the two that a press raises: the gain and a first find.
  useEffect(() => {
    if (!gained) return;
    const timer = setTimeout(() => setGained(0), 1000);
    return () => clearTimeout(timer);
  }, [gained]);
  useEffect(() => {
    if (!discovery.length) return;
    const timer = setTimeout(() => setDiscovery([]), 3000);
    return () => clearTimeout(timer);
  }, [discovery]);
  useEffect(() => {
    if (online) return;
    const timer = setTimeout(() => setLost(true), 12_000);
    return () => clearTimeout(timer);
  }, [online]);
  // The notice clears itself, so it never outstays its welcome on a still screen.
  useEffect(() => {
    if (!event) return;
    const timer = setTimeout(() => setEvent(null), 6000);
    return () => clearTimeout(timer);
  }, [event]);
  useEffect(() => {
    if (!hatched) return;
    const timer = setTimeout(() => setHatched(null), 6000);
    return () => clearTimeout(timer);
  }, [hatched]);
  useEffect(() => {
    if (!missed) return;
    const timer = setTimeout(() => setMissed(0), 4000);
    return () => clearTimeout(timer);
  }, [missed]);
  useEffect(() => {
    if (!labFull) return;
    const timer = setTimeout(() => setLabFull(0), 4000);
    return () => clearTimeout(timer);
  }, [labFull]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable=true]")) return;
      if ((event.code === "KeyI" || event.code === "KeyB") && !event.repeat) { event.preventDefault(); setCatalog(open => !open); }
      if (event.code === "KeyM" && !event.repeat) { event.preventDefault(); toggleMap(); }
      if (event.code === "KeyL" && !event.repeat) { event.preventDefault(); toggleLife(); }
      if (event.code === "KeyR" && !event.repeat) { event.preventDefault(); setLabOpen(open => !open); }
      if (event.code === "Escape") {
        setCatalog(false); setMap(null); setLife(null); setLabOpen(false); setCodeOpen(false);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return <main className="mining-app">
    <div ref={host} className="mining-canvas" aria-label={text.canvas} />
    <button className="mining-panel-toggle" aria-expanded={panelOpen} aria-controls="mining-panel"
      onClick={() => setPanelOpen(open => !open)}>
      <span>{panelOpen ? text.closePanel : text.openPanel}</span><span>{text.rocksBadge(save.rocks)}</span>
    </button>
    <section id="mining-panel" ref={panel} className={`mining-panel drag-scroll${panelOpen ? " is-open" : ""}`} aria-labelledby="mining-title">
      <div className="mining-feedback mining-language" aria-label={text.language}>
        {LANGS.map(one => <button key={one} aria-pressed={one === lang} lang={one}
          onClick={() => { setLang(one); writeLang(one); }}>{LANG_NAMES[one]}</button>)}
      </div>
      <div className="mining-tabs" role="tablist" aria-label={text.title}>
        <button role="tab" aria-selected={tab === "mine"} onClick={() => setTab("mine")}>{text.tabMine}</button>
        <button role="tab" aria-selected={tab === "more"} onClick={() => setTab("more")}>{text.tabMore}</button>
      </div>
      {tab === "mine" && <>
        <div className="mining-balance"><span>{text.plainRocks}</span>
          <strong>{save.rocks.toLocaleString()}{text.pieces && <small>{text.pieces}</small>}</strong></div>
        <p className="mining-total">{text.gatheredSoFar(save.lifetime)}</p>
        {/* The lab is the loop now: a rock is worth nothing until it is read. */}
        <button className="mining-bag is-lab" onClick={() => setLabOpen(true)}>{text.lab.button}
          <span>{text.lab.badge(lab.held, lab.done.length)}</span></button>
      </>}
      {tab === "more" && <>
        <p className="mining-intro">{text.intro[0]}<br />{text.intro[1]}</p>
        <div className="mining-bags">
          <button className="mining-bag" onClick={toggleMap}>{text.mapButton}
            <span>{text.regionsBadge(Object.keys(save.regions).length)}</span></button>
          <button className="mining-bag" onClick={() => { setClock(Date.now()); setBoard(true); }}>{text.rankingButton}
            <span>{nations.mine
              ? text.rankBadge(countryName(nations.mine, lang), rankOf(nations.board, nations.mine))
              : text.noCountry}</span></button>
          <button className="mining-bag" onClick={toggleLife}>{text.ecosystem.open}
            <span>{text.creature.count(creatures.creatures.length)}</span></button>
          <button className="mining-bag" onClick={() => setCatalog(true)}>{text.collectionButton}
            <span>{SPECIMENS.filter(specimen => save.collection[specimen.id]).length} / {SPECIMENS.length}</span></button>
          {/* The way back to this record from another browser. Reachable
              before there is a code, because that is where a restore starts. */}
          <button className="mining-bag" onClick={() => setCodeOpen(true)}>{text.explorer.open}
            <span>{text.explorer.badge(lab.named)}</span></button>
        </div>
        <div className="mining-feedback" aria-label={text.effects}>
          <button aria-pressed={sound} onClick={() => {
            const next = !sound; setSound(next); writeSoundPreference(next); feedback.current?.setSound(next);
          }}>{text.sound(sound)}</button>
          <button aria-pressed={vibration} onClick={() => {
            const next = !vibration; setVibration(next); writeMiningVibration(next); feedback.current?.setVibration(next);
          }}>{text.vibration(vibration)}</button>
          <button aria-pressed={tune} onClick={() => {
            const next = !tune; setTune(next); writeMiningMusic(next); music.current?.setEnabled(next);
          }}>{text.music(tune)}</button>
        </div>
      </>}
    </section>
    <div className="mining-corner">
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
      {lost && <p className="mining-offline" role="status">{text.offline}</p>}
      <div className="mining-location">
        <span>{ready ? coordsText(place.lat, place.lon) : text.locating}</span>
        <span>{(regionalCounts.get(place.key) ?? 0) >= REGION_NAME_COST ? regionName(place.key)
          : text.regionUnlock(Math.min(regionalCounts.get(place.key) ?? 0, REGION_NAME_COST), REGION_NAME_COST)}</span>
      </div>
      {piles.length > 0 && <ul className="mining-piles" aria-label={text.pilesLabel}>
        {piles.map(pile => <li key={pile.endsAt}>
          <span>{text.pile}</span><strong>{coordsText(pile.lat, pile.lon)}</strong>
          <span>{text.remaining(remainingText(pile.endsAt, clock))}</span>
        </li>)}
      </ul>}
    </div>
    {legendary && <div key={`legendary-${legendary.at}`} className="mining-legendary" role="status">
      <strong>{text.legendaryFound(`${rarityName("legendary", lang)} ${kindName(SPECIMENS.find(one => one.id === legendary.id)!.kind.id, lang)}`)}</strong>
      <span>{text.legendaryScore(SCORE_VALUE.legendary)}</span>
    </div>}
    {missed > 0 && <div key={`missed-${missed}`} className="mining-missed" role="status">
      {text.claimFailed}
    </div>}
    <div className="mining-help mining-help-desktop">{text.helpDesktop.map(one => <span key={one}>{one}</span>)}</div>
    {save.lifetime < 20 && <div className="mining-help mining-help-mobile">
      {text.helpMobile.map(one => <span key={one}>{one}</span>)}</div>}
    {!ready && !error && <p className="mining-message">{text.preparing}</p>}
    {error && <p className="mining-message" role="alert">{
      error === "storage" ? text.storageError : error === "relief" ? text.reliefError : text.sceneError
    }</p>}
    {gained > 0 && <span key={`gain-${gained}`} className="mining-gain" aria-hidden="true">{text.gain(gainAmount)}</span>}
    {discovery.length > 0 && <div key={`find-${gained}`} className="mining-discovery" role="status">{
      text.firstFind(discovery.map(id => {
        const specimen = SPECIMENS.find(one => one.id === id);
        return specimen ? `${rarityName(specimen.rarity.id, lang)} ${kindName(specimen.kind.id, lang)}` : id;
      }).join(" · "))
    }</div>}
    {event && <div key={event.at} className="mining-event" role="status">
      <span>{text.pileAppeared}</span><strong>{coordsText(event.lat, event.lon)}</strong>
    </div>}
    {hatched && <div key={`born-${hatched.at}`} className="mining-event is-creature" role="status">
      <span>{text.creature.hatched(text.creature.names[hatched.kind])}</span>
      <strong>{coordsText(hatched.lat, hatched.lon)}</strong>
    </div>}
    {board && <NationBoard nations={nations} online={nationsOnline} lang={lang} now={clock}
      onChange={() => { setBoard(false); setPicking(true); }} onClose={() => setBoard(false)} />}
    {askingCountry && <CountryPicker current={nations.mine} lang={lang} failed={pickFailed} onPick={pickCountry}
      onLang={one => { setLang(one); writeLang(one); }}
      onClose={nations.mine ? () => { setPicking(false); setPickFailed(false); } : undefined} />}
    {met !== null && <CreatureReading
      one={creatures.creatures.find(one => one.id === met.id) ?? null}
      now={met.now} lang={lang} onClose={() => setMet(null)} />}
    {labFull > 0 && <div key={`labfull-${labFull}`} className="mining-missed" role="status">
      {text.lab.full}
    </div>}
    {labOpen && <AnalysisLab lab={lab} save={save} online={labOnline} lang={lang}
      now={() => labRoom.current?.now() ?? Date.now()}
      onCollect={what => collect.current(what)}
      onSlots={() => { void labRoom.current?.upgrade("slots"); }}
      onSpeed={() => { void labRoom.current?.upgrade("speed"); }}
      onClose={() => setLabOpen(false)} />}
    {codeOpen && <ExplorerCode named={lab.named} lang={lang}
      holds={{
        rocks: save.rocks,
        kinds: SPECIMENS.filter(specimen => save.collection[specimen.id]).length,
        samples: lab.held,
      }}
      onIssue={async rotate => await labRoom.current?.issueCode(rotate) ?? null}
      onRestore={async code => await labRoom.current?.restore(code) ?? false}
      onClose={() => setCodeOpen(false)} />}
    {life && <EcosystemBoard creatures={creatures.creatures} events={creatures.events} past={creatures.past}
      now={life.now} lang={lang}
      onCreature={id => { setMet({ id, now: life.now }); setLife(null); }}
      onClose={() => setLife(null)} />}
    {map && <MoonMap regions={save.regions}
      creatures={creatures.creatures} creatureNow={map.now}
      onCreature={id => { setMet({ id, now: map.now }); setMap(null); }}
      relief={map.relief} facing={map.facing} lang={lang}
      onClose={() => setMap(null)} />}
    {catalog && <RockCatalog materials={save.rocks} lifetime={save.lifetime} collection={save.collection} lang={lang} onClose={() => setCatalog(false)} />}
    <p className="mining-credit">{MAP_CREDIT}</p>
  </main>;
}
