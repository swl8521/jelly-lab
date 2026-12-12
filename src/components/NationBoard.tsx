import { useEffect, useRef } from "react";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { countryName } from "../shared/countries";
import { rankOf, type NationState } from "../shared/nationRoom";
import { seasonDate, seasonLeft } from "../shared/season";
import { SCORE_VALUE } from "../shared/mining";
import { miningTexts } from "../shared/miningTexts";
import type { Lang } from "../shared/language";
import "./inventory.css";
import "./nations.css";

/**
 * How the countries stand, this week.
 *
 * The score is what the room itself granted: 희귀 1, 영웅 5, 전설 20. Common
 * rocks are nobody's business but the browser that mined them, so they are
 * not here - there would be no way to vouch for the number.
 *
 * The week is the point of the board: points go at the turn of it, and the
 * trophies beside the names are what stays. The week before is kept below,
 * so a country that has just been reset can still see what it did.
 */
export function NationBoard({ nations, online, lang, now, onChange, onClose }: {
  nations: NationState;
  online: boolean;
  lang: Lang;
  /** The clock the countdown is drawn against. */
  now: number;
  onChange: () => void;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const sheet = useDragScroll<HTMLElement>();
  const list = useDragScroll<HTMLOListElement>();
  const { mine, board, last, finds } = nations;
  const rank = rankOf(board, mine);
  const text = miningTexts(lang);
  const left = seasonLeft(nations.endsAt, now);

  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  return <div className="inventory-backdrop" onPointerDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section ref={sheet} className="mineral-inventory nation-board drag-scroll" role="dialog" aria-modal="true" aria-labelledby="board-title">
      <header className="inventory-heading">
        <div><p className="inventory-eyebrow">{text.boardEyebrow}</p><h2 id="board-title">{text.boardTitle}</h2></div>
        <button ref={close} onClick={onClose} aria-label={text.boardClose}><CloseIcon /></button>
      </header>
      <div className="nation-mine">
        <span>{text.myCountry} <strong>{mine ? countryName(mine, lang) : text.noCountry}</strong></span>
        <span>{text.myRank} <strong>{text.rankOf(rank)}</strong></span>
      </div>
      <div className="nation-season">
        <span>{text.season(seasonDate(nations.season))}</span>
        <span>{text.seasonLeft(left.days, left.hours, left.minutes)}</span>
      </div>
      {!online && <p className="country-note country-failed" role="status">{text.boardStalled}</p>}
      <ol ref={list} className="nation-list drag-scroll">
        {board.length === 0 && <li className="country-empty">{text.boardEmpty}</li>}
        {board.map((row, index) => <li key={row.code} className={row.code === mine ? "is-mine" : undefined}>
          <span className="nation-rank">{index + 1}</span>
          <span className="nation-name">{countryName(row.code, lang)}
            {row.wins > 0 && <em className="nation-wins" title={text.wins(row.wins)}>★{row.wins}</em>}</span>
          <small>{row.miners > 0 ? text.miners(row.miners) : text.players(row.players)}</small>
          <strong>{text.points(row.score)}</strong>
        </li>)}
      </ol>
      <div className="nation-finds">
        <span>{text.recentFinds}</span>
        {finds.length === 0 && <small>{text.noFinds}</small>}
        {finds.slice(0, 5).map(find => <small key={`${find.code}-${find.at}`}>
          ★ {countryName(find.code, lang)} · {text.ago(Math.max(0, Math.floor((now - find.at) / 60_000)))}
        </small>)}
      </div>
      <div className="nation-last">
        <span>{last.rows.length ? text.lastSeason(seasonDate(last.season)) : text.lastSeasonEmpty}</span>
        {last.rows.slice(0, 3).map((row, index) => <small key={row.code}>
          {index + 1}. {text.seasonWinner(countryName(row.code, lang), row.score)}
        </small>)}
      </div>
      <p className="country-note">
        {text.boardNote(SCORE_VALUE.rare, SCORE_VALUE.hero, SCORE_VALUE.legendary)}
      </p>
      <p className="country-note">{text.seasonNote}</p>
      <button className="nation-change" onClick={onChange}>{text.changeCountry}</button>
    </section>
  </div>;
}
