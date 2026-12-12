import { useEffect, useRef } from "react";
import { ROCK_KINDS, ROCK_RARITIES, SPECIMENS, kindAbout, kindName, rarityName, wholeGrades,
  type RockCollection } from "../shared/rockCatalog";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { miningTexts } from "../shared/miningTexts";
import type { Lang } from "../shared/language";
import "./inventory.css";
import "./rockCatalog.css";

export function RockCatalog({ collection, materials, shards, lifetime, lang, onClose }: {
  collection: RockCollection; materials: number; shards: number; lifetime: number; lang: Lang; onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const scroll = useDragScroll<HTMLElement>();
  const text = miningTexts(lang);
  const found = SPECIMENS.filter(specimen => collection[specimen.id]).length;
  // What each grade row pays, and how far off it is.
  const whole = wholeGrades(collection);
  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);
  return <div className="inventory-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={scroll} className="mineral-inventory rock-catalog drag-scroll" role="dialog" aria-modal="true" aria-labelledby="catalog-title"
      onKeyDown={event => { if (event.key === "Tab") { event.preventDefault(); close.current?.focus(); } }}>
      <header className="inventory-heading">
        <div><p className="inventory-eyebrow">{text.catalogEyebrow}</p><h2 id="catalog-title">{text.catalogTitle}</h2></div>
        <button ref={close} onClick={onClose} aria-label={text.catalogClose}><CloseIcon /></button>
      </header>
      <div className="collection-balance">
        <span>{text.catalogMaterials(materials)}</span>
        <span>{text.catalogShards(shards)}</span>
        <span>{text.catalogLifetime(lifetime)}</span>
      </div>
      <p className="catalog-progress" aria-live="polite">{text.catalogFound(found, SPECIMENS.length)}</p>
      <progress max={SPECIMENS.length} value={found} aria-label={text.catalogProgressLabel} />
      <p className="catalog-note">{text.catalogNote}</p>
      <div className="catalog-legend">{ROCK_RARITIES.map(rarity =>
        <span key={rarity.id} style={{ color: rarity.color }}>{rarityName(rarity.id, lang)}</span>)}</div>
      <ul className="catalog-grid">
        {SPECIMENS.map(specimen => {
          const count = collection[specimen.id] ?? 0;
          const color = !count ? "#c4bfc2" : specimen.rarity.id === "common" ? specimen.kind.color : specimen.rarity.color;
          return <li key={specimen.id} className={`catalog-card${count ? " is-found" : ""}`}>
            <span className="catalog-rarity" style={{ color: specimen.rarity.color }}>{rarityName(specimen.rarity.id, lang)}</span>
            <svg viewBox="0 0 100 75" aria-hidden="true"><g transform={`translate(50 40) scale(${specimen.kind.shape[0]} ${specimen.kind.shape[1]})`}>
              <path d="M-26 9 -24 -12 -8 -22 14 -18 27 0 22 17 -7 21Z" fill={color} />
              <path d="M-24 -12 -8 -22 14 -18 4 -2 -26 9Z" fill="white" opacity=".24" />
              <path d="M4 -2 27 0 22 17 -7 21Z" fill="black" opacity=".18" />
            </g></svg>
            <strong>{count ? kindName(specimen.kind.id, lang) : text.undiscovered}</strong>
            <small>{count ? text.heldCount(count) : text.notFoundYet}</small>
            {count > 0 && <p>{kindAbout(specimen.kind.id, lang)}</p>}
          </li>;
        })}
      </ul>
      <div className="catalog-sets">
        <h3>{text.setsTitle}</h3>
        <p className="catalog-note">{text.setsNote}</p>
        <ul>
          {ROCK_RARITIES.map(rarity => {
            const left = ROCK_KINDS.filter(kind => !collection[`${kind.id}:${rarity.id}`]).length;
            const name = rarityName(rarity.id, lang);
            return <li key={rarity.id} className={left ? "" : "is-whole"}>
              <span style={{ color: rarity.color }}>{name}</span>
              <small>{text.setReward(name)}</small>
              <strong>{whole.includes(rarity.id) ? text.setWhole : text.setLeft(left)}</strong>
            </li>;
          })}
        </ul>
      </div>
      <p className="catalog-note">{text.catalogFooter}</p>
    </section>
  </div>;
}
