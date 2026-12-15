import { useEffect, useMemo, useRef } from "react";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import {
  coreColourOf,
  type Creature, type CreatureEvent, type CreatureTotals,
} from "../shared/creatures";
import type { CreatureKinds } from "../shared/creatureRoom";
import { creatureName, miningTexts } from "../shared/miningTexts";
import { stoneName } from "../shared/stones";
import type { Lang } from "../shared/language";
import "./inventory.css";
import "./ecosystem.css";

/** One creature's core colour, as CSS. */
function colourOf(botType: string, id: string): string {
  return `#${coreColourOf(botType, id).toString(16).padStart(6, "0")}`;
}

/**
 * The Moon's ecosystem, as a board.
 *
 * Three parts, and the differences between them are the point.
 *
 * **Above**: how many there are in all and how much traffic they were made
 * of, which only the server can say now that nothing ever leaves the Moon and
 * the page is sent only what is near (로드맵 A절 6-바). **The middle**: the
 * creatures themselves, one line each, which is where `관측` lives - only
 * what is near is listed, because riding one on the far side of the Moon
 * would be a view of nothing. **Below**: what happened,
 * which cannot be worked out afterwards - a creature's timestamps say when it
 * was last reached, not that a visit took it up a level or that it picked up
 * a stone, so the server writes those down as they happen.
 *
 * Which is also why the board is honest about the join: the counts and the
 * requests are measured traffic, and the creatures are the game's.
 */
export function EcosystemBoard({
  creatures, events, past, alive, kinds, now, lang, onCreature, onClose,
}: {
  /** The ones near enough to be drawn - not all of them. */
  creatures: readonly Creature[];
  events: readonly CreatureEvent[];
  past: readonly CreatureTotals[];
  /** How many are alive in all, as the server counts them. */
  alive: number;
  /** What is alive by kind: read for the request count, not listed. */
  kinds: readonly CreatureKinds[];
  /** The server's clock when the board opened: every count is read from it. */
  now: number;
  lang: Lang;
  onCreature?: (id: string) => void;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const sheet = useDragScroll<HTMLElement>();
  const history = useDragScroll<HTMLUListElement>();
  const nearby = useDragScroll<HTMLUListElement>();
  const text = miningTexts(lang);

  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  /**
   * How many requests the Moon has answered, read once as the board opens.
   *
   * The living kinds and the kinds that had already gone before nothing ever
   * left again, added up. The board shows no other number worked out here:
   * the list below is the creatures themselves.
   */
  const requests = useMemo(() => {
    let sum = 0;
    for (const row of kinds) sum += row.requests;
    for (const row of past) sum += row.requests;
    return sum;
  }, [kinds, past]);

  /** What one line of the history says. */
  const happening = (one: CreatureEvent) => {
    const name = creatureName(text, one.botType, one.id);
    if (one.what === "born") return text.ecosystem.born(name);
    if (one.what === "grew") return text.ecosystem.grew(name, one.level);
    // A `took` from a server that did not say which stone is still a `took`.
    if (one.what === "took") return text.ecosystem.took(name, stoneName(one.stone ?? 0));
    return text.ecosystem.woke(name);
  };

  return <div className="inventory-backdrop" onPointerDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section ref={sheet} className="mineral-inventory ecosystem-board drag-scroll" role="dialog" aria-modal="true"
      aria-labelledby="ecosystem-title">
      <header className="inventory-heading">
        <div>
          <p className="inventory-eyebrow">{text.ecosystem.eyebrow}</p>
          <h2 id="ecosystem-title">{text.ecosystem.title}</h2>
        </div>
        <button ref={close} onClick={onClose} aria-label={text.ecosystem.close}><CloseIcon /></button>
      </header>
      <div className="ecosystem-tiles">
        <div><span>{text.ecosystem.alive}</span><strong>{alive.toLocaleString()}</strong></div>
        <div><span>{text.ecosystem.requests}</span><strong>{requests.toLocaleString()}</strong></div>
      </div>
      {/* One line a creature, not a kind: four unknown robots are four
          creatures, and each of them is somewhere of its own to watch
          (2026-12-15 사용자 지적). A kinds list above this said the same
          things twice, so it is gone and this is the only list (같은 날).
          Only the near ones are here, because riding one on the far side of
          the Moon would be a view of nothing - and how far is not worth a
          column, so the board does not say. */}
      {creatures.length === 0
        ? <p className="ecosystem-note">{text.creature.none}</p>
        : <>
          <h3 className="ecosystem-heading">{text.ecosystem.near}</h3>
          <ul ref={nearby} className="ecosystem-kinds ecosystem-near drag-scroll">
            {creatures.map(one => <li key={one.id}>
              <span className="ecosystem-name">
                <span className="ecosystem-dot" style={{ background: colourOf(one.botType, one.id) }} />
                {creatureName(text, one.botType, one.id)}
              </span>
              <span className="ecosystem-when">
                <small>{text.ecosystem.nearLine(one.level, one.stones ?? 0)}</small>
                {onCreature
                  && <button className="is-quiet" onClick={() => onCreature(one.id)}>{text.creature.watch}</button>}
              </span>
            </li>)}
          </ul>
        </>}
      <h3 className="ecosystem-heading">{text.ecosystem.history}</h3>
      {events.length === 0
        ? <p className="ecosystem-note">{text.ecosystem.historyNone}</p>
        : <ul ref={history} className="ecosystem-history drag-scroll">
          {events.map(one => <li key={one.clock}>
            <span className="ecosystem-name">
              <span className="ecosystem-dot" style={{ background: colourOf(one.botType, one.id) }} />
              {happening(one)}
            </span>
            <span className="ecosystem-when">
              <small>{text.creature.ago(now - one.at)}</small>
              {onCreature && creatures.some(near => near.id === one.id)
                && <button className="is-quiet" onClick={() => onCreature(one.id)}>{text.creature.watch}</button>}
            </span>
          </li>)}
        </ul>}
      <p className="ecosystem-note">{text.ecosystem.note}</p>
    </section>
  </div>;
}
