import { useEffect, useRef } from "react";
import { LUNAR_MINERALS, type MineralInventory as Inventory } from "../shared/lunarMinerals";
import { MineralIcon } from "./MineralIcon";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import "./inventory.css";

export function MineralInventory({ inventory, onClose }: { inventory: Inventory; onClose: () => void }) {
  const sheet = useDragScroll<HTMLElement>();
  const close = useRef<HTMLButtonElement>(null);
  const items = LUNAR_MINERALS.filter((mineral) => (inventory[mineral.id] ?? 0) > 0);
  const total = items.reduce((sum, mineral) => sum + (inventory[mineral.id] ?? 0), 0);

  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  return <div className="inventory-backdrop" onPointerDown={(event) => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section ref={sheet} className="mineral-inventory drag-scroll" role="dialog" aria-modal="true" aria-labelledby="inventory-title"
      onKeyDown={(event) => {
        if (event.key === "Tab") { event.preventDefault(); close.current?.focus(); }
      }}>
      <header className="inventory-heading">
        <div><p className="inventory-eyebrow">달에서 모은 표본</p><h2 id="inventory-title">인벤토리</h2></div>
        <button ref={close} type="button" onClick={onClose} aria-label="인벤토리 닫기"><CloseIcon /></button>
      </header>
      <p className="inventory-summary" aria-live="polite" aria-atomic="true">돌멩이 {total}개 <span>· {items.length} / {LUNAR_MINERALS.length}종</span></p>
      <ul className="inventory-grid" aria-label="수집한 돌멩이">
        {Array.from({ length: Math.max(12, Math.ceil(items.length / 4) * 4) }, (_, index) => {
          const mineral = items[index];
          return mineral ? <li className="inventory-slot" key={mineral.id}
            aria-label={`${mineral.name} ${inventory[mineral.id]}개`}>
            <MineralIcon kind={mineral.id} />
            <span className="inventory-quantity">{inventory[mineral.id]}</span>
            <span className="inventory-name">{mineral.name}</span>
          </li> : <li className="inventory-slot is-empty" key={`empty-${index}`} aria-hidden="true" />;
        })}
      </ul>
      {total === 0 && <p className="inventory-empty">아직 수집한 돌멩이가 없어요.<br />돌멩이를 채집하면 이곳에 표본이 쌓여요.</p>}
      <footer className="inventory-footer"><span>같은 돌멩이는 한 칸에 모아 담아요</span><span><kbd>I</kbd> 열기 / 닫기</span></footer>
    </section>
  </div>;
}
