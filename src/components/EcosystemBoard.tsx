import { useEffect, useMemo, useRef } from "react";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import {
  awake, botTypeOf, BOT_TYPES, CORE_COLOURS, stageOf,
  type BotType, type Creature, type CreatureEvent, type CreatureTotals,
} from "../shared/creatures";
import { miningTexts } from "../shared/miningTexts";
import type { Lang } from "../shared/language";
import "./inventory.css";
import "./ecosystem.css";

/** A core colour as CSS. */
function colourOf(kind: BotType): string {
  return `#${CORE_COLOURS[kind].toString(16).padStart(6, "0")}`;
}

/**
 * The Moon's ecosystem, as a board.
 *
 * Two halves, and the difference between them is the point. Above: what is
 * standing on the Moon right now, which the page works out from the clock -
 * so it is the same number in every browser. Below: what happened, which
 * **cannot** be worked out afterwards. A creature's timestamps say when it
 * was last reached, not that a visit woke it or that one took it up a level;
 * the server writes those three down as they happen and a page reads them
 * with the same `since` it asks for creatures with.
 *
 * Which is also why the board is honest about the join: the counts and the
 * requests are measured traffic, and sleeping is the game's reading of a
 * timestamp.
 */
export function EcosystemBoard({ creatures, events, past, now, lang, onCreature, onClose }: {
  creatures: readonly Creature[];
  events: readonly CreatureEvent[];
  past: readonly CreatureTotals[];
  /** The server's clock when the board opened: every count is read from it. */
  now: number;
  lang: Lang;
  onCreature?: (id: string) => void;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const sheet = useDragScroll<HTMLElement>();
  const history = useDragScroll<HTMLUListElement>();
  const text = miningTexts(lang);

  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  /**
   * The tally, read once as the board opens.
   *
   * A still picture of a moment, as the map is: nothing here is redrawn while
   * it is open, so the counts and the list cannot disagree with each other.
   */
  const tally = useMemo(() => {
    const standing = creatures.filter(one => stageOf(one, now) !== "gone");
    const ever = new Map<string, CreatureTotals>();
    for (const row of past) ever.set(row.botType, row);
    const kinds = BOT_TYPES.map(kind => {
      const mine = standing.filter(one => botTypeOf(one.botType) === kind);
      const gone = ever.get(kind) ?? { botType: kind, creatures: 0, requests: 0 };
      return {
        kind,
        now: mine.length,
        ever: gone.creatures + mine.length,
        requests: gone.requests + mine.reduce((sum, one) => sum + one.totalRequests, 0),
        // One of this kind to watch, if any of them is still standing: the
        // row says "3 now", and the button goes to one of those three.
        watch: mine[0]?.id ?? null,
      };
    }).filter(row => row.ever > 0);
    return {
      standing,
      kinds,
      awake: standing.filter(one => awake(one, now)).length,
      ever: kinds.reduce((sum, row) => sum + row.ever, 0),
      requests: kinds.reduce((sum, row) => sum + row.requests, 0),
    };
  }, [creatures, past, now]);

  /** What one line of the history says. */
  const happening = (one: CreatureEvent) => {
    const name = text.creature.names[botTypeOf(one.botType)];
    if (one.what === "born") return text.ecosystem.born(name);
    if (one.what === "grew") return text.ecosystem.grew(name, one.level);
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
        <div><span>{text.ecosystem.alive}</span><strong>{tally.standing.length.toLocaleString()}</strong></div>
        <div><span>{text.ecosystem.awake}</span><strong>{tally.awake.toLocaleString()}</strong></div>
        <div><span>{text.ecosystem.asleep}</span><strong>{(tally.standing.length - tally.awake).toLocaleString()}</strong></div>
        <div><span>{text.ecosystem.visited}</span><strong>{tally.ever.toLocaleString()}</strong></div>
        <div><span>{text.ecosystem.requests}</span><strong>{tally.requests.toLocaleString()}</strong></div>
      </div>
      {tally.kinds.length === 0
        ? <p className="ecosystem-note">{text.creature.none}</p>
        : <>
          <h3 className="ecosystem-heading">{text.ecosystem.kinds}</h3>
          <ul className="ecosystem-kinds">
            {tally.kinds.map(row => <li key={row.kind}>
              <span className="ecosystem-name">
                <span className="ecosystem-dot" style={{ background: colourOf(row.kind) }} />
                {text.creature.names[row.kind]}
              </span>
              {/* The same way in as the history's rows (2026-12-15 사용자
                  지시): a kind with nothing standing has nothing to watch. */}
              <span className="ecosystem-when">
                <small>{text.ecosystem.kindLine(row.now, row.ever)}</small>
                {onCreature && row.watch
                  && <button className="is-quiet" onClick={() => onCreature(row.watch!)}>{text.creature.watch}</button>}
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
              <span className="ecosystem-dot" style={{ background: colourOf(botTypeOf(one.botType)) }} />
              {happening(one)}
            </span>
            <span className="ecosystem-when">
              <small>{text.creature.ago(now - one.at)}</small>
              {onCreature && tally.standing.some(alive => alive.id === one.id)
                && <button className="is-quiet" onClick={() => onCreature(one.id)}>{text.creature.watch}</button>}
            </span>
          </li>)}
        </ul>}
      <p className="ecosystem-note">{text.ecosystem.note}</p>
    </section>
  </div>;
}
