import { useEffect, useMemo, useRef, useState } from "react";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { searchCountries, countryName } from "../shared/countries";
import "./inventory.css";
import "./nations.css";

/**
 * Where this browser is from, asked once.
 *
 * There are 249 countries on the list, so the search box is the way through
 * it: a name in Korean, a name in English, or the two letters of the code.
 * The first visit cannot close this - the board has nowhere to put a score
 * until it is answered - but a player changing country can.
 */
export function CountryPicker({ current, onPick, onClose, failed }: {
  current: string | null;
  onPick: (code: string) => void;
  /** Left out on the first visit, which has to be answered. */
  onClose?: () => void;
  failed?: boolean;
}) {
  const field = useRef<HTMLInputElement>(null);
  const list = useDragScroll<HTMLUListElement>();
  const [query, setQuery] = useState("");
  const found = useMemo(() => searchCountries(query), [query]);

  useEffect(() => {
    const previous = document.activeElement;
    field.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  return <div className="inventory-backdrop" onPointerDown={event => {
    if (onClose && event.target === event.currentTarget) onClose();
  }}>
    <section className="mineral-inventory country-picker" role="dialog" aria-modal="true" aria-labelledby="country-title">
      <header className="inventory-heading">
        <div>
          <p className="inventory-eyebrow">달의 자원은 국가끼리 경쟁합니다</p>
          <h2 id="country-title">{current ? "국가 변경" : "어느 국가로 채굴할까요?"}</h2>
        </div>
        {onClose && <button onClick={onClose} aria-label="국가 선택 닫기"><CloseIcon /></button>}
      </header>
      <p className="country-note">
        {current
          ? `지금은 ${countryName(current)}입니다. 바꿔도 이미 올린 점수는 그 국가에 남습니다.`
          : "희귀 이상 표본을 캘 때마다 고른 국가의 점수가 올라갑니다. 나중에 바꿀 수 있어요."}
      </p>
      <input ref={field} className="country-search" type="search" value={query}
        placeholder="국가 검색 (한국어 · English · KR)" aria-label="국가 검색"
        onChange={event => setQuery(event.target.value)} />
      {failed && <p className="country-note country-failed" role="alert">
        서버에 전하지 못했어요. 잠시 뒤 다시 골라 주세요.
      </p>}
      <ul ref={list} className="country-list drag-scroll" aria-label="국가 목록">
        {found.length === 0 && <li className="country-empty">찾는 국가가 없어요.</li>}
        {found.map(country => <li key={country.code}>
          <button aria-pressed={country.code === current} onClick={() => onPick(country.code)}>
            <span>{country.name}</span><small>{country.code}</small>
          </button>
        </li>)}
      </ul>
    </section>
  </div>;
}
