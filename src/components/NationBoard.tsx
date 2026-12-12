import { useEffect, useRef } from "react";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { countryName } from "../shared/countries";
import { rankOf, type NationRow } from "../shared/nationRoom";
import { SHARD_VALUE } from "../shared/mining";
import "./inventory.css";
import "./nations.css";

/**
 * How the countries stand.
 *
 * The score is what the room itself granted: 희귀 1, 영웅 5, 전설 20. Common
 * rocks are nobody's business but the browser that mined them, so they are
 * not here - there would be no way to vouch for the number.
 */
export function NationBoard({ mine, board, online, onChange, onClose }: {
  mine: string | null;
  board: readonly NationRow[];
  online: boolean;
  onChange: () => void;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const list = useDragScroll<HTMLOListElement>();
  const rank = rankOf(board, mine);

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
        <div><p className="inventory-eyebrow">희귀 이상 표본으로 겨룹니다</p><h2 id="board-title">국가 랭킹</h2></div>
        <button ref={close} onClick={onClose} aria-label="국가 랭킹 닫기"><CloseIcon /></button>
      </header>
      <div className="nation-mine">
        <span>내 국가 <strong>{mine ? countryName(mine) : "미정"}</strong></span>
        <span>순위 <strong>{rank > 0 ? `${rank}위` : "-"}</strong></span>
      </div>
      {!online && <p className="country-note country-failed" role="status">
        서버와 연결이 끊겨 순위가 멈춰 있어요.
      </p>}
      <ol ref={list} className="nation-list drag-scroll">
        {board.length === 0 && <li className="country-empty">아직 아무도 점수를 올리지 않았어요.</li>}
        {board.map((row, index) => <li key={row.code} className={row.code === mine ? "is-mine" : undefined}>
          <span className="nation-rank">{index + 1}</span>
          <span className="nation-name">{countryName(row.code)}</span>
          <small>채굴자 {row.miners.toLocaleString()}명</small>
          <strong>{row.score.toLocaleString()}점</strong>
        </li>)}
      </ol>
      <p className="country-note">
        희귀 {SHARD_VALUE.rare}점 · 영웅 {SHARD_VALUE.hero}점 · 전설 {SHARD_VALUE.legendary}점.
        먼저 캔 사람의 국가에만 들어갑니다.
      </p>
      <button className="nation-change" onClick={onChange}>국가 변경</button>
    </section>
  </div>;
}
