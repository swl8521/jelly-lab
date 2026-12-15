import { useEffect, useMemo, useRef } from "react";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import {
  botTypeOf, BOT_TYPES, CORE_COLOURS,
  type BotType, type Creature, type CreatureEvent, type CreatureTotals,
} from "../shared/creatures";
import type { CreatureKinds } from "../shared/creatureRoom";
import { miningTexts } from "../shared/miningTexts";
import { stoneName } from "../shared/stones";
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
 * Three parts, and the differences between them are the point.
 *
 * **Above**: how many there are in all, which only the server can say now
 * that nothing ever leaves the Moon and the page is sent only what is near
 * (로드맵 A절 6-바). **The middle**: what is near enough to walk to, which is
 * the only range in which `관측` means anything. **Below**: what happened,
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
  /** What is alive by kind, which the near list cannot say. */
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
   * The tally, read once as the board opens.
   *
   * A still picture of a moment, as the map is: nothing here is redrawn while
   * it is open, so the counts and the list cannot disagree with each other.
   */
  const tally = useMemo(() => {
    const ever = new Map<string, CreatureTotals>();
    for (const row of past) ever.set(row.botType, row);
    const living = new Map<string, CreatureKinds>();
    for (const row of kinds) living.set(botTypeOf(row.botType), row);
    const rows = BOT_TYPES.map(kind => {
      const mine = creatures.filter(one => botTypeOf(one.botType) === kind);
      const live = living.get(kind) ?? { botType: kind, alive: 0, requests: 0 };
      const left = ever.get(kind) ?? { botType: kind, creatures: 0, requests: 0 };
      return {
        kind,
        now: live.alive,
        // Nobody leaves any more, so "ever" is the living plus whatever had
        // already gone before that was so.
        ever: live.alive + left.creatures,
        requests: live.requests + left.requests,
        // One of this kind **near enough to watch**, if any: the camera
        // rides it, and riding something on the far side of the Moon would
        // be a view of nothing.
        watch: mine[0]?.id ?? null,
      };
    }).filter(row => row.ever > 0);
    return {
      kinds: rows,
      near: creatures.length,
      requests: rows.reduce((sum, row) => sum + row.requests, 0),
    };
  }, [creatures, kinds, past]);

  /** What one line of the history says. */
  const happening = (one: CreatureEvent) => {
    const name = text.creature.names[botTypeOf(one.botType)];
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
        <div><span>{text.ecosystem.nearby}</span><strong>{tally.near.toLocaleString()}</strong></div>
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
      {/* One line a creature, not a kind: four unknown robots are four
          creatures, and each of them is somewhere of its own to watch
          (2026-12-15 사용자 지적). Only the near ones are here, because
          riding one on the far side of the Moon is a view of nothing. */}
      {creatures.length > 0 && <>
        <h3 className="ecosystem-heading">{text.ecosystem.near}</h3>
        <ul ref={nearby} className="ecosystem-kinds ecosystem-near drag-scroll">
          {creatures.map(one => <li key={one.id}>
            <span className="ecosystem-name">
              <span className="ecosystem-dot" style={{ background: colourOf(botTypeOf(one.botType)) }} />
              {text.creature.names[botTypeOf(one.botType)]}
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
              <span className="ecosystem-dot" style={{ background: colourOf(botTypeOf(one.botType)) }} />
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
