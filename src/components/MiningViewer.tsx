import { RockCatalog } from "./RockCatalog";
import { MoonMap } from "./MoonMap";
import { CountryPicker } from "./CountryPicker";
import { NationBoard } from "./NationBoard";
import { regionName, REGION_NAME_COST } from "../shared/miningPlaces";
import { SPECIMENS, kindName, rarityName, type SpecimenId } from "../shared/rockCatalog";
import { useEffect, useMemo, useRef, useState } from "react";
import { MiningScene, type Payment } from "../engine/MiningScene";
import {
  buyHold, buyArea, harvestMany, sweep, isShared, pruneHarvest, rockCycle, areaLimit, holdDuration, AREA_TIERS, HOLD_TIERS,
  MINING_KEY, SCORE_VALUE, SWEEP_COST, SWEEP_RADIUS, readMiningSave, specimenOf,
  ITEMS, MOST_FLAGS, boosting, buyTimed, detecting, overtaken, plantFlag, pullFlag, refillRegion, stand, travelTo,
  setReach, wholeGrade,
  type MiningSave
} from "../shared/mining";
import { MiningRoom } from "../shared/miningRoom";
import { NationRoom, NATION_KEY, NO_NATIONS, rankOf, type NationState } from "../shared/nationRoom";
import { countryName } from "../shared/countries";
import { miningTexts } from "../shared/miningTexts";
import { LANGS, LANG_NAMES, startLang, writeLang, type Lang } from "../shared/language";
import * as THREE from "three";
import { SEED_CHAPTER_KEY } from "../shared/awakening";
import { remainingText, type RockEvent } from "../shared/miningEvents";
import { MAP_CREDIT, eastWest, northSouth } from "../world/moon";
import { spherePartition } from "../shared/partition";
import { MiningFeedback, readMiningVibration, writeMiningVibration } from "../audio/MiningFeedback";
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
  const scene = useRef<MiningScene | null>(null);
  const feedback = useRef<MiningFeedback | null>(null);
  const [lang, setLang] = useState<Lang>(startLang);
  const text = miningTexts(lang);
  const [sound, setSound] = useState(readSoundPreference);
  const [vibration, setVibration] = useState(readMiningVibration);
  const [save, setSave] = useState(load);
  const current = useRef(save);
  const regionalCounts = useMemo(() => new Map(Object.entries(save.regions)), [save.regions]);
  // The tier a level buys next, or undefined at the top of the ladder.
  const holdNext = HOLD_TIERS[save.hold];
  const areaNext = AREA_TIERS[save.area];
  const [catalog, setCatalog] = useState(false);
  // What the map is drawn from, taken when it opens: a ref is not for rendering.
  const [map, setMap] = useState<{ relief: ReturnType<MiningScene["relief"]>; facing: THREE.Vector3 } | null>(null);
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
  // When a refill found nothing to stand up, so the hint can say so.
  const [refused, setRefused] = useState(0);
  // Where the items are, so the line at the top can take you to them.
  const itemsBox = useRef<HTMLDivElement>(null);
  // What the detector reads off the view, while it is lit.
  const [prized, setPrized] = useState({ rare: 0, hero: 0, legendary: 0 });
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
    let manager: MiningScene | undefined;
    // Which country this browser mines for, and how the countries stand.
    let remembered: string | null;
    try { remembered = localStorage.getItem(NATION_KEY); } catch { remembered = null; }
    const countries = new NationRoom((state, reachable) => {
      setNations(state); setNationsOnline(reachable);
      if (reachable) setNationsHeard(true);
    }, remembered);
    nationRoom.current = countries;
    // What is already mine stays mine: the room is told on the first answer.
    let claimedOwn = false;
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
      if (claimedOwn) return;
      claimedOwn = true;
      const already = current.current.harvested.map(taken => taken.id).filter(isShared);
      if (already.length) void room.claim(already);
    });
    /** Adds what is now ours, whether it came from a press or from the room. */
    const award = (ids: string[], pay: Payment) => {
      const next = pay ? sweep(current.current, ids, pay) : harvestMany(current.current, ids);
      if (next === current.current) return;
      setGainAmount(next.lifetime - current.current.lifetime);
      const discovered = SPECIMENS.filter(specimen => !current.current.collection[specimen.id] && next.collection[specimen.id]);
      // The names are read now, in the language the page is speaking.
      setDiscovery(discovered.map(specimen => specimen.id));
      persist(next); setGained(value => value + 1);
      // Seventeen of these exist on the whole Moon, so finding one is not an
      // ordinary click: it gets its own notice and its own sound.
      const prize = ids.map(specimenOf).find(specimen => specimen?.rarity === "legendary");
      if (prize) { setLegendary({ id: prize.id, at: Date.now() }); effects.celebrate(); }
      else effects.play();
    };
    const start = requestAnimationFrame(() => {
      try {
        manager = new MiningScene(host.current!, () => current.current, (ids, pay) => {
          // Plain material is ours as we pick it up; rare and above is the room's to give.
          const plain = ids.filter(id => !isShared(id));
          const prized = ids.filter(isShared);
          let charged = false;
          if (plain.length) { award(plain, pay ?? false); charged = !!pay; }
          if (!prized.length) return;
          void room.claim(prized).then(granted => {
            // A sweep is paid once, whichever half of it the room answers for.
            if (granted.length) award(granted, charged ? false : pay ?? false);
            // The country's score has just moved: ask the board now rather
            // than leaving a stale rank up until the next round.
            if (granted.length) void countries.refresh();
            // Answered either way: what was ours stays gone, the rest stands again.
            manager?.settle(prized);
            if (granted.length < prized.length) setMissed(Date.now());
          });
        }, (key, count, coords) => {
          setPlace({ key, count, ...coords }); setReady(true);
          // So a reload stands where the page was left, not at the landing site.
          const moved = stand(current.current, coords.lat, coords.lon);
          if (moved !== current.current) persist(moved);
        },
          () => setError("relief"));
        scene.current = manager;
        manager.setRoom(room.known.events, room.known.taken);
        room.start();
        countries.start();
      } catch {
        setError("scene");
      }
    });
    return () => {
      cancelAnimationFrame(start); room.stop(); countries.stop(); nationRoom.current = null;
      manager?.dispose(); scene.current = null;
      effects.dispose(); feedback.current = null;
    };
  }, []);

  const askingCountry = picking || (nationsHeard && nationsOnline && nations.mine === null);
  useEffect(() => {
    scene.current?.setBlocked(catalog || map !== null || board || askingCountry);
  }, [catalog, map, board, askingCountry]);
  /** Says where this browser is from, and remembers it for the next cookie. */
  const pickCountry = (code: string) => {
    setPickFailed(false);
    void nationRoom.current?.join(code).then(chosen => {
      if (!chosen) { setPickFailed(true); return; }
      try { localStorage.setItem(NATION_KEY, chosen); } catch { /* 저장이 안 되면 다음 접속에 다시 묻는다 */ }
      setPicking(false);
    });
  };
  // How many items the rocks in hand would buy, leaving out the ones that
  // would do nothing here: a detector a whole legendary row already lights,
  // and a flag where one stands or the fiftieth is spent.
  const affordable = (Object.keys(ITEMS) as (keyof typeof ITEMS)[]).filter(name => {
    if (save.rocks < ITEMS[name].cost) return false;
    if (name === "detector" && wholeGrade(save, "legendary")) return false;
    if (name === "flag" && (save.flags.includes(place.key) || save.flags.length >= MOST_FLAGS)) return false;
    return true;
  }).length;
  const toggleMap = () => setMap(open => open ? null : {
    relief: scene.current?.relief() ?? null,
    facing: scene.current?.facing() ?? new THREE.Vector3(0, 0, 1),
  });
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
  // The poles fly the country this browser mines for.
  useEffect(() => { scene.current?.setCountry(nations.mine); }, [nations.mine]);
  // The scene only needs to know whether the detector is lit.
  useEffect(() => {
    const lit = detecting(save, clock);
    scene.current?.setDetector(lit);
    if (lit) setPrized(scene.current?.prizedLeft() ?? { rare: 0, hero: 0, legendary: 0 });
  }, [save, clock, place.key]);
  // One tick a second, for the countdowns: a pile that is standing, an item
  // that is running, and the week the ranking runs in while the board is open.
  useEffect(() => {
    const lit = detecting(save, clock) || save.boostUntil > clock;
    if (!piles.length && !board && !lit) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [piles.length, board, save, clock]);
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
    if (!missed) return;
    const timer = setTimeout(() => setMissed(0), 4000);
    return () => clearTimeout(timer);
  }, [missed]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest("input, textarea, select, [contenteditable=true]")) return;
      if ((event.code === "KeyI" || event.code === "KeyB") && !event.repeat) { event.preventDefault(); setCatalog(open => !open); }
      if (event.code === "KeyM" && !event.repeat) { event.preventDefault(); toggleMap(); }
      if (event.code === "Escape") { setCatalog(false); setMap(null); }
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
      <p className="mining-eyebrow">MOON / EXPEDITION</p>
      <h1 id="mining-title">{text.title}</h1>
      <div className="mining-tabs" role="tablist" aria-label={text.title}>
        <button role="tab" aria-selected={tab === "mine"} onClick={() => setTab("mine")}>{text.tabMine}</button>
        <button role="tab" aria-selected={tab === "more"} onClick={() => setTab("more")}>{text.tabMore}</button>
      </div>
      {tab === "mine" && <>
        <div className="mining-balance"><span>{text.plainRocks}</span>
          <strong>{save.rocks.toLocaleString()}{text.pieces && <small>{text.pieces}</small>}</strong></div>
        <div className="mining-balance mining-shards"><span>{text.shards}</span>
          <strong>{save.shards.toLocaleString()}{text.pieces && <small>{text.pieces}</small>}</strong></div>
        <p className="mining-total">{text.gatheredSoFar(save.lifetime)}</p>
        {affordable > 0 && <button className="mining-items-hint"
          onClick={() => itemsBox.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>
          {text.itemsReady(affordable)}
        </button>}
        <div className="mining-upgrade">
          <span className="mining-tag">{save.hold
            ? text.holdLevel(save.hold, HOLD_TIERS.length, holdDuration(save.hold) / 1000)
            : text.holdFirst}</span>
          <h2>{text.holdTitle}</h2>
          <button disabled={!holdNext || save.rocks < holdNext.cost} onClick={() => persist(buyHold(current.current))}>
            {!holdNext ? text.holdTop(holdDuration(save.hold) / 1000)
              : save.hold ? text.holdShorten(holdNext.cost, holdNext.duration / 1000)
                : text.holdBuy(holdNext.cost)}
          </button>
          {holdNext && <small>{save.rocks < holdNext.cost ? text.shortfall(holdNext.cost - save.rocks)
            : save.hold ? text.holdReady : text.holdFirstHint}</small>}
        </div>
        <div className="mining-upgrade mining-area-upgrade">
          <span className="mining-tag">{save.area
            ? text.areaLevel(save.area, AREA_TIERS.length, areaLimit(save.area) + setReach(save))
            : text.areaFirst}</span>
          <h2>{text.areaTitle}</h2>
          <button disabled={!areaNext || save.rocks < areaNext.cost} onClick={() => persist(buyArea(current.current))}>
            {!areaNext ? text.areaTop(areaLimit(save.area) + setReach(save))
              : save.area ? text.areaRaise(areaNext.cost, areaNext.limit)
                : text.areaBuy(areaNext.cost)}
          </button>
          {areaNext && <small>{save.rocks < areaNext.cost ? text.shortfall(areaNext.cost - save.rocks)
            : save.area ? text.areaReady : text.areaFirstHint}</small>}
        </div>
        <div className="mining-upgrade mining-sweep">
          <span className="mining-tag">{text.sweepTag(SWEEP_COST, SWEEP_RADIUS)}</span>
          <h2>{text.sweepTitle}</h2>
          <button disabled={save.shards < SWEEP_COST} onClick={() => scene.current?.useSweep()}>
            {save.shards < SWEEP_COST ? text.shardShortfall(SWEEP_COST - save.shards) : text.sweepGo}
          </button>
        </div>
        <div ref={itemsBox} className="mining-upgrade mining-items">
          <span className="mining-tag">{text.itemsTitle}</span>
          <button disabled={save.rocks < ITEMS.detector.cost || wholeGrade(save, "legendary")}
            onClick={() => persist(buyTimed(current.current, "detector"))}>
            {text.detector} · {text.itemCost(ITEMS.detector.cost)}
          </button>
          <small>{!detecting(save, clock) ? text.detectorAbout
            : prized.rare + prized.hero + prized.legendary === 0 ? text.detectorNone
              : text.detectorCount(prized.rare, prized.hero, prized.legendary)}</small>
          {detecting(save, clock) && <small>{wholeGrade(save, "legendary") ? text.detectorAlways
            : text.itemLeft(remainingText(save.detectorUntil, clock))}</small>}
          <button disabled={save.rocks < ITEMS.ticket.cost} onClick={() => scene.current?.useSweep("rocks")}>
            {text.ticket} · {text.itemCost(ITEMS.ticket.cost)}
          </button>
          <small>{text.ticketAbout}</small>
          <button disabled={save.rocks < ITEMS.boost.cost} onClick={() => persist(buyTimed(current.current, "boost"))}>
            {text.boost} · {text.itemCost(ITEMS.boost.cost)}
          </button>
          <small>{boosting(save, clock)
            ? text.itemLeft(remainingText(save.boostUntil, clock)) : text.boostAbout}</small>
          <button disabled={save.rocks < ITEMS.refill.cost} onClick={() => {
            const next = refillRegion(current.current, place.key);
            if (next === current.current) setRefused(Date.now());
            persist(next); scene.current?.refresh();
          }}>{text.refill} · {text.itemCost(ITEMS.refill.cost)}</button>
          <small>{clock - refused < 6_000 ? text.nothingToRefill : text.refillAbout}</small>
          <button disabled={save.rocks < ITEMS.flag.cost || save.flags.includes(place.key)}
            onClick={() => { persist(plantFlag(current.current, place.key)); scene.current?.refresh(); }}>
            {text.flag} · {text.itemCost(ITEMS.flag.cost)}
          </button>
          <small>{save.flags.includes(place.key) ? text.flagHere
            : save.flags.length ? text.flagCount(save.flags.length, MOST_FLAGS) : text.flagAbout}</small>
        </div>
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
          <button className="mining-bag" onClick={() => setCatalog(true)}>{text.collectionButton}
            <span>{SPECIMENS.filter(specimen => save.collection[specimen.id]).length} / {SPECIMENS.length}</span></button>
        </div>
        <div className="mining-feedback" aria-label={text.effects}>
          <button aria-pressed={sound} onClick={() => {
            const next = !sound; setSound(next); writeSoundPreference(next); feedback.current?.setSound(next);
          }}>{text.sound(sound)}</button>
          <button aria-pressed={vibration} onClick={() => {
            const next = !vibration; setVibration(next); writeMiningVibration(next); feedback.current?.setVibration(next);
          }}>{text.vibration(vibration)}</button>
        </div>
      </>}
    </section>
    <div className="mining-corner">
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
    {board && <NationBoard nations={nations} online={nationsOnline} lang={lang} now={clock}
      onChange={() => { setBoard(false); setPicking(true); }} onClose={() => setBoard(false)} />}
    {askingCountry && <CountryPicker current={nations.mine} lang={lang} failed={pickFailed} onPick={pickCountry}
      onLang={one => { setLang(one); writeLang(one); }}
      onClose={nations.mine ? () => { setPicking(false); setPickFailed(false); } : undefined} />}
    {map && <MoonMap regions={save.regions} flags={save.flags} rocks={save.rocks} country={nations.mine}
      relief={map.relief} facing={map.facing} lang={lang}
      onTravel={key => {
        const next = travelTo(current.current, key);
        if (next === current.current) return;
        persist(next);
        const point = spherePartition().centreOf(key);
        scene.current?.goTo({ x: point.x, y: point.y ?? 0, z: point.z });
        setMap(null);
      }}
      onPull={key => { persist(pullFlag(current.current, key)); scene.current?.refresh(); }}
      onClose={() => setMap(null)} />}
    {catalog && <RockCatalog materials={save.rocks} shards={save.shards} lifetime={save.lifetime} collection={save.collection} lang={lang} onClose={() => setCatalog(false)} />}
    <p className="mining-credit">{MAP_CREDIT}</p>
  </main>;
}
