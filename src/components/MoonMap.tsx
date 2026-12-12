import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { MoonMapScene } from "../engine/MoonMapScene";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { earnedRegions, regionProgress } from "../shared/moonProgress";
import { regionName, REGION_NAME_COST } from "../shared/miningPlaces";
import type { Heights } from "../world/moonHeight";
import "./inventory.css";
import "./moonMap.css";

/** How many regions the Moon is cut into, for "47 / 1,478". */
const REGIONS = 1478;

export function MoonMap({ regions, relief, facing, onClose }: {
  regions: Record<string, number>;
  relief: Heights | null;
  facing: THREE.Vector3;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const list = useDragScroll<HTMLUListElement>();
  const [failed, setFailed] = useState(false);
  const named = earnedRegions(regions);
  const worked = Object.keys(regions).length;

  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  useEffect(() => {
    if (!host.current) return;
    let scene: MoonMapScene | undefined;
    // Built on the next frame, once the panel has a size to fill.
    const start = requestAnimationFrame(() => {
      try { scene = new MoonMapScene(host.current!, relief, regions, facing); }
      catch { setFailed(true); }
    });
    return () => { cancelAnimationFrame(start); scene?.dispose(); };
  }, [regions, relief, facing]);

  return <div className="inventory-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="mineral-inventory moon-map" role="dialog" aria-modal="true" aria-labelledby="map-title"
      onKeyDown={event => { if (event.key === "Tab") { event.preventDefault(); close.current?.focus(); } }}>
      <header className="inventory-heading">
        <div><p className="inventory-eyebrow">내가 지나온 자리</p><h2 id="map-title">달 지도</h2></div>
        <button ref={close} onClick={onClose} aria-label="달 지도 닫기"><CloseIcon /></button>
      </header>
      <div ref={host} className="moon-map-globe" aria-label="채집한 구역이 밝게 칠해진 달" />
      {failed && <p className="moon-map-note" role="alert">지도를 그리지 못했어요. 브라우저의 하드웨어 가속 설정을 확인해 주세요.</p>}
      {!relief && !failed && <p className="moon-map-note">지형을 불러오는 중이라 매끈한 공으로 보여요.</p>}
      <div className="moon-map-tally">
        <span>밟아 본 구역 <strong>{worked.toLocaleString()}</strong> / {REGIONS.toLocaleString()}</span>
        <span>이름 연 구역 <strong>{named.length.toLocaleString()}</strong></span>
      </div>
      <p className="moon-map-note">구역마다 돌 {REGION_NAME_COST}개를 캐면 이름이 열려요. 많이 캔 자리일수록 밝게 빛납니다.</p>
      <ul ref={list} className="moon-map-list drag-scroll">
        {named.length === 0 && <li className="moon-map-empty">아직 이름을 연 구역이 없어요.</li>}
        {named.map(([key, count]) => <li key={key}>
          <span>{regionName(key)}</span><small>{count.toLocaleString()}개</small>
        </li>)}
      </ul>
      {named.length === 0 && Object.entries(regions).length > 0 && <p className="moon-map-note">
        가장 가까운 구역이 {Math.round(regionProgress(Math.max(...Object.values(regions))) * 100)}% 왔어요.
      </p>}
    </section>
  </div>;
}
