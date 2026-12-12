import { useEffect, useRef } from "react";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { countryName } from "../shared/countries";
import { rankOf, type NationRow } from "../shared/nationRoom";
import { SHARD_VALUE } from "../shared/mining";
import { miningTexts } from "../shared/miningTexts";
import type { Lang } from "../shared/language";
import "./inventory.css";
import "./nations.css";

/**
 * How the countries stand.
 *
 * The score is what the room itself granted: 희귀 1, 영웅 5, 전설 20. Common
 * rocks are nobody's business but the browser that mined them, so they are
 * not here - there would be no way to vouch for the number.
 */
export function NationBoard({ mine, board, online, lang, onChange, onClose }: {
  mine: string | null;
  board: readonly NationRow[];
  online: boolean;
  lang: Lang;
  onChange: () => void;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const list = useDragScroll<HTMLOListElement>();
  const rank = rankOf(board, mine);
  const text = miningTexts(lang);

  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  return <div className="inventory-backdrop" onPointerDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section className="mineral-inventory nation-board" role="dialog" aria-modal="true" aria-labelledby="board-title">
      <header className="inventory-heading">
        <div><p className="inventory-eyebrow">{text.boardEyebrow}</p><h2 id="board-title">{text.boardTitle}</h2></div>
        <button ref={close} onClick={onClose} aria-label={text.boardClose}><CloseIcon /></button>
      </header>
      <div className="nation-mine">
        <span>{text.myCountry} <strong>{mine ? countryName(mine, lang) : text.noCountry}</strong></span>
        <span>{text.myRank} <strong>{text.rankOf(rank)}</strong></span>
      </div>
      {!online && <p className="country-note country-failed" role="status">{text.boardStalled}</p>}
      <ol ref={list} className="nation-list drag-scroll">
        {board.length === 0 && <li className="country-empty">{text.boardEmpty}</li>}
        {board.map((row, index) => <li key={row.code} className={row.code === mine ? "is-mine" : undefined}>
          <span className="nation-rank">{index + 1}</span>
          <span className="nation-name">{countryName(row.code, lang)}</span>
          <small>{text.miners(row.miners)}</small>
          <strong>{text.points(row.score)}</strong>
        </li>)}
      </ol>
      <p className="country-note">
        {text.boardNote(SHARD_VALUE.rare, SHARD_VALUE.hero, SHARD_VALUE.legendary)}
      </p>
      <button className="nation-change" onClick={onChange}>{text.changeCountry}</button>
    </section>
  </div>;
}
