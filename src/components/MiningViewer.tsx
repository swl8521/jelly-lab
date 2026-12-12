import { RockCatalog } from "./RockCatalog";
import { regionCounts, regionName, REGION_NAME_COST } from "../shared/miningPlaces";
import { SPECIMENS } from "../shared/rockCatalog";
import { useEffect, useMemo, useRef, useState } from "react";
import { MiningScene } from "../engine/MiningScene";
import {
  buyHold, buyArea, harvestMany, sweep, isShared, areaLimit, holdDuration, AREA_TIERS, HOLD_TIERS, MINING_KEY,
  SWEEP_COST, SWEEP_RADIUS, readMiningSave, type MiningSave
} from "../shared/mining";
import { MiningRoom } from "../shared/miningRoom";
import { SEED_CHAPTER_KEY } from "../shared/awakening";
import { remainingText, type RockEvent } from "../shared/miningEvents";
import { MAP_CREDIT, eastWest, northSouth } from "../world/moon";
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
  const [sound, setSound] = useState(readSoundPreference);
  const [vibration, setVibration] = useState(readMiningVibration);
  const [save, setSave] = useState(load);
  const current = useRef(save);
  const regionalCounts = useMemo(() => regionCounts(save.harvested), [save.harvested]);
  // The tier a level buys next, or undefined at the top of the ladder.
  const holdNext = HOLD_TIERS[save.hold];
  const areaNext = AREA_TIERS[save.area];
  const [catalog, setCatalog] = useState(false);
  const [discovery, setDiscovery] = useState("");
  const [panelOpen, setPanelOpen] = useState(false);
  const [place, setPlace] = useState({ key: "", count: 0, lat: 0, lon: 0 });
  const [error, setError] = useState("");
  const [gained, setGained] = useState(0);
  const [gainAmount, setGainAmount] = useState(1);
  const [ready, setReady] = useState(false);
  const [event, setEvent] = useState<{ lat: number; lon: number; at: number } | null>(null);
  const [piles, setPiles] = useState<RockEvent[]>([]);
  const [clock, setClock] = useState(() => Date.now());
  const [online, setOnline] = useState(true);
  // When the last claim came back short, so the same notice can play twice.
  const [missed, setMissed] = useState(0);

  function persist(next: MiningSave) {
    if (next === current.current) return;
    current.current = next; setSave(next);
    try { localStorage.setItem(MINING_KEY, JSON.stringify(next)); }
    catch { setError("저장 공간을 사용할 수 없어 이번 수집은 새로고침 후 유지되지 않을 수 있어요."); }
  }

  useEffect(() => {
    if (!host.current) return;
    const effects = new MiningFeedback();
    effects.setSound(readSoundPreference());
    effects.setVibration(readMiningVibration());
    feedback.current = effects;
    let manager: MiningScene | undefined;
    // What is already mine stays mine: the room is told on the first answer.
    let claimedOwn = false;
    const seen = new Set<number>();
    const room = new MiningRoom((state, reachable) => {
      setOnline(reachable);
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
      const already = current.current.harvested.filter(isShared);
      if (already.length) void room.claim(already);
    });
    /** Adds what is now ours, whether it came from a press or from the room. */
    const award = (ids: string[], item: boolean) => {
      const next = item ? sweep(current.current, ids) : harvestMany(current.current, ids);
      if (next === current.current) return;
      setGainAmount(next.lifetime - current.current.lifetime);
      const discovered = SPECIMENS.filter(specimen => !current.current.collection[specimen.id] && next.collection[specimen.id]);
      setDiscovery(discovered.map(specimen => `${specimen.rarity.name} ${specimen.kind.name}`).join(" · "));
      persist(next); setGained(value => value + 1);
      effects.play();
    };
    const start = requestAnimationFrame(() => {
      try {
        manager = new MiningScene(host.current!, () => current.current, (ids, item) => {
          // Plain material is ours as we pick it up; rare and above is the room's to give.
          const plain = ids.filter(id => !isShared(id));
          const prized = ids.filter(isShared);
          let charged = false;
          if (plain.length) { award(plain, item === true); charged = item === true; }
          if (!prized.length) return;
          void room.claim(prized).then(granted => {
            if (granted.length) award(granted, item === true && !charged);
            // Answered either way: what was ours stays gone, the rest stands again.
            manager?.settle(prized);
            if (granted.length < prized.length) setMissed(Date.now());
          });
        }, (key, count, coords) => { setPlace({ key, count, ...coords }); setReady(true); },
          () => setError("지형 높이를 불러오지 못했어요. 새로고침해 다시 시도해 주세요."));
        scene.current = manager;
        manager.setRoom(room.known.events, room.known.taken);
        room.start();
      } catch {
        setError("3D 화면을 시작하지 못했어요. 브라우저의 하드웨어 가속 설정을 확인해 주세요.");
      }
    });
    return () => {
      cancelAnimationFrame(start); room.stop(); manager?.dispose(); scene.current = null;
      effects.dispose(); feedback.current = null;
    };
  }, []);

  useEffect(() => { scene.current?.setBlocked(catalog); }, [catalog]);
  // One tick a second, and only while a pile is standing, for the countdown.
  useEffect(() => {
    if (!piles.length) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [piles.length]);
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
      if (event.code === "Escape") setCatalog(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  return <main className="mining-app">
    <div ref={host} className="mining-canvas" aria-label="마우스로 탐색하는 달 채집 화면" />
    <button className="mining-panel-toggle" aria-expanded={panelOpen} aria-controls="mining-panel"
      onClick={() => setPanelOpen(open => !open)}>
      <span>{panelOpen ? "패널 접기" : "채집 패널 열기"}</span><span>돌멩이 {save.rocks.toLocaleString()}개</span>
    </button>
    <section id="mining-panel" ref={panel} className={`mining-panel drag-scroll${panelOpen ? " is-open" : ""}`} aria-labelledby="mining-title">
      <p className="mining-eyebrow">MOON / EXPEDITION</p>
      <h1 id="mining-title">달의 작은 수집가</h1>
      <p className="mining-intro">마음 가는 곳을 둘러보고,<br />발견한 돌멩이를 모아 보세요.</p>
      <div className="mining-balance"><span>일반 돌멩이</span><strong>{save.rocks.toLocaleString()}<small>개</small></strong></div>
      <div className="mining-balance mining-shards"><span>표본 조각</span><strong>{save.shards.toLocaleString()}<small>개</small></strong></div>
      <p className="mining-total">지금까지 {save.lifetime.toLocaleString()}개 수집</p>
      <div className="mining-upgrade">
        <span className="mining-tag">{save.hold
          ? `Lv.${save.hold} / ${HOLD_TIERS.length} · ${holdDuration(save.hold) / 1000}초`
          : "첫 번째 도구"}</span>
        <h2>연속 채집</h2>
        <button disabled={!holdNext || save.rocks < holdNext.cost} onClick={() => persist(buyHold(current.current))}>
          {!holdNext ? `최고 단계 · ${holdDuration(save.hold) / 1000}초`
            : save.hold ? `돌멩이 ${holdNext.cost.toLocaleString()}개로 ${holdNext.duration / 1000}초로 단축`
              : `돌멩이 ${holdNext.cost.toLocaleString()}개로 업그레이드`}
        </button>
        {holdNext && <small>{save.rocks < holdNext.cost ? `${(holdNext.cost - save.rocks).toLocaleString()}개 더 모으면 열려요`
          : save.hold ? "바로 올릴 수 있어요." : "준비됐어요. 연속 채집을 시작해 보세요."}</small>}
      </div>
      <div className="mining-upgrade mining-area-upgrade">
        <span className="mining-tag">{save.area
          ? `Lv.${save.area} / ${AREA_TIERS.length} · 최대 ${areaLimit(save.area)}개`
          : "한 번에 더 넓게"}</span>
        <h2>범위 채집</h2>
        <button disabled={!areaNext || save.rocks < areaNext.cost} onClick={() => persist(buyArea(current.current))}>
          {!areaNext ? `최고 단계 · 최대 ${areaLimit(save.area)}개`
            : save.area ? `돌멩이 ${areaNext.cost.toLocaleString()}개로 최대 ${areaNext.limit}개`
              : `돌멩이 ${areaNext.cost.toLocaleString()}개로 업그레이드`}
        </button>
        {areaNext && <small>{save.rocks < areaNext.cost ? `${(areaNext.cost - save.rocks).toLocaleString()}개 더 모으면 열려요`
          : save.area ? "바로 올릴 수 있어요." : "범위 채집을 해금할 수 있어요."}</small>}
      </div>
      <div className="mining-upgrade mining-sweep">
        <span className="mining-tag">조각 {SWEEP_COST}개 · 반경 {SWEEP_RADIUS}단위</span>
        <h2>광역 수집</h2>
        <button disabled={save.shards < SWEEP_COST} onClick={() => scene.current?.useSweep()}>
          {save.shards < SWEEP_COST ? `조각 ${(SWEEP_COST - save.shards).toLocaleString()}개 더 모으면 열려요`
            : "화면 가운데를 한 번에 수집"}
        </button>
      </div>
      <button className="mining-bag" onClick={() => setCatalog(true)}>수집품 <span>{SPECIMENS.filter(specimen => save.collection[specimen.id]).length} / {SPECIMENS.length}</span></button>
      <div className="mining-feedback" aria-label="채집 효과 설정">
        <button aria-pressed={sound} onClick={() => {
          const next = !sound; setSound(next); writeSoundPreference(next); feedback.current?.setSound(next);
        }}>소리 {sound ? "켜짐" : "꺼짐"}</button>
        <button aria-pressed={vibration} onClick={() => {
          const next = !vibration; setVibration(next); writeMiningVibration(next); feedback.current?.setVibration(next);
        }}>진동 {vibration ? "켜짐" : "꺼짐"}</button>
      </div>
    </section>
    <div className="mining-location">
      <span>{ready ? coordsText(place.lat, place.lon) : "위치 확인 중"}</span>
      <span>{(regionalCounts.get(place.key) ?? 0) >= REGION_NAME_COST ? regionName(place.key)
        : `지역 이름 해금 ${Math.min(regionalCounts.get(place.key) ?? 0, REGION_NAME_COST)}/${REGION_NAME_COST}`}</span>
      <span>주변 돌멩이 {place.count}개</span>
    </div>
    {missed > 0 && <div key={`missed-${missed}`} className="mining-missed" role="status">
      희귀 획득에 실패하였습니다
    </div>}
    {!online && <p className="mining-offline" role="status">서버와 연결이 끊겼어요. 다시 이어질 때까지 희귀 이상 표본은 획득되지 않아요.</p>}
    {piles.length > 0 && <ul className="mining-piles" aria-label="출현한 희귀 무더기">
      {piles.map(pile => <li key={pile.endsAt}>
        <span>희귀 무더기</span><strong>{coordsText(pile.lat, pile.lon)}</strong>
        <span>{remainingText(pile.endsAt, clock)} 남음</span>
      </li>)}
    </ul>}
    <div className="mining-help mining-help-desktop"><span>돌멩이 5번 클릭 · 채집</span><span>빈 땅 드래그 · 이동</span><span>우클릭 드래그 · 회전</span><span>휠 · 확대 / 축소</span></div>
    <div className="mining-help mining-help-mobile"><span>돌멩이 5번 터치 · 채집</span><span>한 손가락 드래그 · 이동</span><span>두 손가락 드래그 · 회전</span><span>핀치 · 확대 / 축소</span></div>
    {!ready && !error && <p className="mining-message">달 표면을 준비하고 있어요…</p>}
    {error && <p className="mining-message" role="alert">{error}</p>}
    {gained > 0 && <span key={gained} className="mining-gain" aria-hidden="true">표본 +{gainAmount}</span>}
    {discovery && <div key={gained} className="mining-discovery" role="status">첫 발견 · {discovery}</div>}
    {event && <div key={event.at} className="mining-event" role="status">
      <span>희귀 돌멩이 무더기 출현</span><strong>{coordsText(event.lat, event.lon)}</strong>
    </div>}
    {catalog && <RockCatalog materials={save.rocks} shards={save.shards} lifetime={save.lifetime} collection={save.collection} onClose={() => setCatalog(false)} />}
    <p className="mining-credit">{MAP_CREDIT}</p>
  </main>;
}
