import { useEffect, useMemo, useRef, useState } from "react";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { countryLabel, countryName, searchCountries } from "../shared/countries";
import { miningTexts } from "../shared/miningTexts";
import { LANGS, LANG_NAMES, type Lang } from "../shared/language";
import "./inventory.css";
import "./nations.css";

/**
 * Where this browser is from, asked once.
 *
 * There are 249 countries on the list, so the search box is the way through
 * it: a name in Korean, a name in English, or the two letters of the code -
 * whichever language the page is speaking. The first visit cannot close this
 * - the board has nowhere to put a score until it is answered - but a player
 * changing country can.
 */
export function CountryPicker({ current, lang, onPick, onLang, onClose, failed }: {
  current: string | null;
  lang: Lang;
  onPick: (code: string) => void;
  /**
   * The first visit meets this window before anything else, and cannot close
   * it. A reader who does not read the page's language has to be able to
   * change it here, or there is nowhere else to go.
   */
  onLang?: (lang: Lang) => void;
  /** Left out on the first visit, which has to be answered. */
  onClose?: () => void;
  failed?: boolean;
}) {
  const field = useRef<HTMLInputElement>(null);
  const sheet = useDragScroll<HTMLElement>();
  const list = useDragScroll<HTMLUListElement>();
  const [query, setQuery] = useState("");
  const text = miningTexts(lang);
  const found = useMemo(() => searchCountries(query, lang), [query, lang]);

  useEffect(() => {
    const previous = document.activeElement;
    field.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  return <div className="inventory-backdrop" onPointerDown={event => {
    if (onClose && event.target === event.currentTarget) onClose();
  }}>
    <section ref={sheet} className="mineral-inventory country-picker drag-scroll" role="dialog" aria-modal="true" aria-labelledby="country-title">
      <header className="inventory-heading">
        <div>
          <p className="inventory-eyebrow">{text.countryEyebrow}</p>
          <h2 id="country-title">{current ? text.countryChange : text.countryAsk}</h2>
        </div>
        {onClose && <button onClick={onClose} aria-label={text.countryClose}><CloseIcon /></button>}
      </header>
      {onLang && <div className="country-language" aria-label={text.language}>
        {LANGS.map(one => <button key={one} aria-pressed={one === lang} lang={one}
          onClick={() => onLang(one)}>{LANG_NAMES[one]}</button>)}
      </div>}
      <p className="country-note">
        {current ? text.countryChangeNote(countryName(current, lang)) : text.countryAskNote}
      </p>
      <input ref={field} className="country-search" type="search" value={query}
        placeholder={text.countrySearch} aria-label={text.countrySearch}
        onChange={event => setQuery(event.target.value)} />
      {failed && <p className="country-note country-failed" role="alert">{text.countryFailed}</p>}
      <ul ref={list} className="country-list drag-scroll" aria-label={text.countryList}>
        {found.length === 0 && <li className="country-empty">{text.countryEmpty}</li>}
        {found.map(country => <li key={country.code}>
          <button aria-pressed={country.code === current} onClick={() => onPick(country.code)}>
            <span>{countryLabel(country, lang)}</span><small>{country.code}</small>
          </button>
        </li>)}
      </ul>
    </section>
  </div>;
}
