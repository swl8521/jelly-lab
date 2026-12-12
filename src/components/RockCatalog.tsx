import { useEffect, useRef } from "react";
import { ROCK_RARITIES, SPECIMENS, type RockCollection } from "../shared/rockCatalog";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import "./inventory.css";
import "./rockCatalog.css";

export function RockCatalog({ collection, materials, shards, lifetime, onClose }: { collection: RockCollection; materials: number; shards: number; lifetime: number; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  const scroll = useDragScroll<HTMLElement>();
  const found = SPECIMENS.filter(specimen => collection[specimen.id]).length;
  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);
  return <div className="inventory-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={scroll} className="mineral-inventory rock-catalog drag-scroll" role="dialog" aria-modal="true" aria-labelledby="catalog-title"
      onKeyDown={event => { if (event.key === "Tab") { event.preventDefault(); close.current?.focus(); } }}>
      <header className="inventory-heading">
        <div><p className="inventory-eyebrow">달에서 발견한 작은 이야기</p><h2 id="catalog-title">수집품</h2></div>
        <button ref={close} onClick={onClose} aria-label="수집품 닫기"><CloseIcon /></button>
      </header>
      <div className="collection-balance"><span>사용 가능한 일반 돌멩이 <strong>{materials.toLocaleString()}개</strong></span><span>표본 조각 <strong>{shards.toLocaleString()}개</strong></span><span>총 채집 {lifetime.toLocaleString()}개</span></div>
      <p className="catalog-progress" aria-live="polite">발견한 표본 <strong>{found} / {SPECIMENS.length}</strong></p>
      <progress max={SPECIMENS.length} value={found} aria-label="도감 완성도" />
      <p className="catalog-note">재료와 표본을 한곳에서 확인해요. 아래 개수는 누적 발견 기록이며, 재료를 사용해도 유지돼요.</p>
      <div className="catalog-legend">{ROCK_RARITIES.map(rarity => <span key={rarity.id} style={{ color: rarity.color }}>{rarity.name}</span>)}</div>
      <ul className="catalog-grid">
        {SPECIMENS.map(specimen => {
          const count = collection[specimen.id] ?? 0;
          const color = !count ? "#c4bfc2" : specimen.rarity.id === "common" ? specimen.kind.color : specimen.rarity.color;
          return <li key={specimen.id} className={`catalog-card${count ? " is-found" : ""}`}>
            <span className="catalog-rarity" style={{ color: specimen.rarity.color }}>{specimen.rarity.name}</span>
            <svg viewBox="0 0 100 75" aria-hidden="true"><g transform={`translate(50 40) scale(${specimen.kind.shape[0]} ${specimen.kind.shape[1]})`}>
              <path d="M-26 9 -24 -12 -8 -22 14 -18 27 0 22 17 -7 21Z" fill={color} />
              <path d="M-24 -12 -8 -22 14 -18 4 -2 -26 9Z" fill="white" opacity=".24" />
              <path d="M4 -2 27 0 22 17 -7 21Z" fill="black" opacity=".18" />
            </g></svg>
            <strong>{count ? specimen.kind.name : "미발견 표본"}</strong>
            <small>{count ? `누적 ${count}개` : "아직 발견하지 못했어요"}</small>
            {count > 0 && <p>{specimen.kind.description}</p>}
          </li>;
        })}
      </ul>
      <p className="catalog-note">일반 표본은 업그레이드 재료가 되고, 희귀 이상 표본은 광역 수집에 쓰는 조각이 돼요. 외형과 배치는 실제 분포를 재현한 것이 아닌 게임 표현입니다.</p>
    </section>
  </div>;
}
