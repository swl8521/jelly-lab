import { RockCatalog } from "./RockCatalog";
import { regionCounts, regionName, REGION_NAME_COST } from "../shared/miningPlaces";
import { SPECIMENS } from "../shared/rockCatalog";
import { useEffect, useMemo, useRef, useState } from "react";
import { MiningScene } from "../engine/MiningScene";
import { buyHold, buyArea, harvestMany, AREA_COST, AREA_LIMIT, HOLD_COST, MINING_KEY, readMiningSave, type MiningSave } from "../shared/mining";
import { SEED_CHAPTER_KEY } from "../shared/awakening";
import { MAP_CREDIT } from "../world/moon";
import { MiningFeedback, readMiningVibration, writeMiningVibration } from "../audio/MiningFeedback";
import { readSoundPreference, writeSoundPreference } from "../audio/soundPreference";
import "./mining.css";

function load() {
  try { return readMiningSave(localStorage.getItem(MINING_KEY), localStorage.getItem(SEED_CHAPTER_KEY)); }
  catch { return readMiningSave(null); }
}

export default function MiningViewer() {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<MiningScene | null>(null);
  const feedback = useRef<MiningFeedback | null>(null);
  const [sound, setSound] = useState(readSoundPreference);
  const [vibration, setVibration] = useState(readMiningVibration);
  const [save, setSave] = useState(load);
  const current = useRef(save);
  const regionalCounts = useMemo(() => regionCounts(save.harvested), [save.harvested]);
  const [catalog, setCatalog] = useState(false);
  const [discovery, setDiscovery] = useState("");
  const [panelOpen, setPanelOpen] = useState(false);
  const [place, setPlace] = useState({ key: "", count: 0, lat: 0, lon: 0 });
  const [error, setError] = useState("");
  const [gained, setGained] = useState(0);
  const [gainAmount, setGainAmount] = useState(1);
  const [ready, setReady] = useState(false);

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
    const start = requestAnimationFrame(() => {
      try {
        manager = new MiningScene(host.current!, () => current.current, (ids) => {
          const next = harvestMany(current.current, ids);
          if (next === current.current) return;
          setGainAmount(next.lifetime - current.current.lifetime);
          const discovered = SPECIMENS.filter(specimen => !current.current.collection[specimen.id] && next.collection[specimen.id]);
          setDiscovery(discovered.map(specimen => `${specimen.rarity.name} ${specimen.kind.name}`).join(" · "));
          persist(next); setGained(value => value + 1);
          effects.play();
        }, (key, count, coords) => { setPlace({ key, count, ...coords }); setReady(true); },
          () => setError("지형 높이를 불러오지 못했어요. 새로고침해 다시 시도해 주세요."));
        scene.current = manager;
      } catch {
        setError("3D 화면을 시작하지 못했어요. 브라우저의 하드웨어 가속 설정을 확인해 주세요.");
      }
    });
    return () => {
      cancelAnimationFrame(start); manager?.dispose(); scene.current = null;
      effects.dispose(); feedback.current = null;
    };
  }, []);

  useEffect(() => { scene.current?.setBlocked(catalog); }, [catalog]);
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
    <section id="mining-panel" className={`mining-panel${panelOpen ? " is-open" : ""}`} aria-labelledby="mining-title">
      <p className="mining-eyebrow">MOON / EXPEDITION</p>
      <h1 id="mining-title">달의 작은 수집가</h1>
      <p className="mining-intro">마음 가는 곳을 둘러보고,<br />발견한 돌멩이를 모아 보세요.</p>
      <div className="mining-balance"><span>일반 돌멩이</span><strong>{save.rocks.toLocaleString()}<small>개</small></strong></div>
      <p className="mining-total">지금까지 {save.lifetime.toLocaleString()}개 수집</p>
      <div className="mining-upgrade">
        <span className="mining-tag">{save.hold ? "업그레이드 완료" : "첫 번째 도구"}</span>
        <h2>연속 채집</h2>
        <p>{save.hold ? "같은 돌을 1.5초간 누르면 채집해요. HP는 조금씩 줄어들어요." : "기본은 돌 하나에 5번 클릭. 해금하면 1.5초간 눌러 채집할 수 있어요."}</p>
        <button disabled={save.hold || save.rocks < HOLD_COST} onClick={() => persist(buyHold(current.current))}>
          {save.hold ? "사용 중 · 누른 채 채집" : `돌멩이 ${HOLD_COST}개로 업그레이드`}
        </button>
        {!save.hold && <small>{save.rocks < HOLD_COST ? `${HOLD_COST - save.rocks}개 더 모으면 열려요` : "준비됐어요. 연속 채집을 시작해 보세요."}</small>}
      </div>
      <div className="mining-upgrade mining-area-upgrade">
        <span className="mining-tag">{save.area ? "업그레이드 완료" : "한 번에 더 넓게"}</span>
        <h2>범위 채집</h2>
        <p>클릭한 돌 주변의 가까운 돌까지, 최대 {AREA_LIMIT}개의 HP를 한 번에 함께 깎아요. 깎이는 돌마다 HP바가 떠요. 연속 채집과 함께 사용할 수 있어요.</p>
        <button disabled={save.area || save.rocks < AREA_COST} onClick={() => persist(buyArea(current.current))}>
          {save.area ? "사용 중 · 한 번에 최대 5개" : `돌멩이 ${AREA_COST}개로 업그레이드`}
        </button>
        {!save.area && <small>{save.rocks < AREA_COST ? `${AREA_COST - save.rocks}개 더 모으면 열려요` : "범위 채집을 해금할 수 있어요."}</small>}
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
      <span>{ready ? `${Math.abs(place.lat).toFixed(3)}° ${place.lat >= 0 ? "N" : "S"} · ${Math.abs(place.lon).toFixed(3)}° ${place.lon >= 0 ? "E" : "W"}` : "위치 확인 중"}</span>
      <span>{(regionalCounts.get(place.key) ?? 0) >= REGION_NAME_COST ? regionName(place.key)
        : `지역 이름 해금 ${Math.min(regionalCounts.get(place.key) ?? 0, REGION_NAME_COST)}/${REGION_NAME_COST}`}</span>
      <span>주변 돌멩이 {place.count}개</span>
    </div>
    <div className="mining-help mining-help-desktop"><span>돌멩이 5번 클릭 · 채집</span><span>빈 땅 드래그 · 이동</span><span>우클릭 드래그 · 회전</span><span>휠 · 확대 / 축소</span></div>
    <div className="mining-help mining-help-mobile"><span>돌멩이 5번 터치 · 채집</span><span>한 손가락 드래그 · 이동</span><span>두 손가락 드래그 · 회전</span><span>핀치 · 확대 / 축소</span></div>
    {!ready && !error && <p className="mining-message">달 표면을 준비하고 있어요…</p>}
    {error && <p className="mining-message" role="alert">{error}</p>}
    {gained > 0 && <span key={gained} className="mining-gain" aria-hidden="true">표본 +{gainAmount}</span>}
    {discovery && <div key={gained} className="mining-discovery" role="status">첫 발견 · {discovery}</div>}
    {catalog && <RockCatalog materials={save.rocks} lifetime={save.lifetime} collection={save.collection} onClose={() => setCatalog(false)} />}
    <p className="mining-credit">{MAP_CREDIT}</p>
  </main>;
}
