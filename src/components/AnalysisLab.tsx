import { useEffect, useRef, useState } from "react";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { analysedBy, type LabResult, type LabState } from "../shared/labRoom";
import {
  labSlots, labSpeed, specimenOf, LAB_SLOT_TIERS, LAB_SPEED_TIERS, type MiningSave,
} from "../shared/mining";
import { kindName, rarityName } from "../shared/rockCatalog";
import { remainingText } from "../shared/miningEvents";
import { miningTexts } from "../shared/miningTexts";
import type { Lang } from "../shared/language";
import "./inventory.css";
import "./lab.css";

/**
 * The analysis lab, as a panel.
 *
 * What a rock is comes from here and nowhere else now: the ground gives an
 * unidentified sample, the sample waits its turn, and the grade arrives when
 * the server says the analysis is over. The bars are drawn against the
 * **server's** clock, handed over with every answer, so a browser running
 * fast does not show a sample finishing before it has.
 *
 * It keeps its own second-by-second tick rather than asking again: the end
 * time is already known, and a bar that moves once every fifteen seconds
 * looks broken.
 */
export function AnalysisLab({ lab, save, online, now, lang, onCollect, onSlots, onSpeed, onClose }: {
  lab: LabState;
  save: MiningSave;
  online: boolean;
  /** The server's time, as the room reckons it. Called every tick. */
  now: () => number;
  lang: Lang;
  onCollect: (what: { ids?: readonly string[]; all?: boolean }) => void;
  onSlots: () => void;
  onSpeed: () => void;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const sheet = useDragScroll<HTMLElement>();
  const results = useDragScroll<HTMLUListElement>();
  const text = miningTexts(lang);
  const [clock, setClock] = useState(() => now());

  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  useEffect(() => {
    const tick = setInterval(() => setClock(now()), 500);
    return () => clearInterval(tick);
  }, [now]);

  // What the lab says it runs, not what this browser's copy works out: the
  // record is the server's and so is the number of slots it buys.
  const slots = online ? lab.slots : labSlots(save);
  const nextSlots = LAB_SLOT_TIERS[save.labSlots];
  const nextSpeed = LAB_SPEED_TIERS[save.labSpeed];
  /** What one finished sample turned out to be, in the page's own words. */
  const nameOf = (result: LabResult) => {
    const kind = specimenOf(result.id)?.kind;
    return text.lab.found(kind ? kindName(kind, lang) : text.lab.sample, rarityName(result.grade, lang));
  };

  return <div className="inventory-backdrop" onPointerDown={event => {
    if (event.target === event.currentTarget) onClose();
  }}>
    <section ref={sheet} className="mineral-inventory analysis-lab drag-scroll" role="dialog" aria-modal="true"
      aria-labelledby="lab-title">
      <header className="inventory-heading">
        <div>
          <p className="inventory-eyebrow">{text.lab.eyebrow}</p>
          <h2 id="lab-title">{text.lab.title}</h2>
        </div>
        <button ref={close} onClick={onClose} aria-label={text.lab.close}><CloseIcon /></button>
      </header>

      {!online && <p className="lab-note" role="status">{text.lab.offline}</p>}

      {/* Three numbers, because two were read as one: the store counts the
          samples in the slots too, so "6 held, 6 running" is an empty queue
          and not a lab that has stopped taking work (2026-12-14 사용자 보고). */}
      <div className="lab-tally">
        <span>{text.lab.slotsOf(lab.running.length, slots)}</span>
        <span>{text.lab.waiting(lab.queued)}</span>
        <span>{text.lab.held(lab.held, lab.mostHeld)}</span>
      </div>
      {lab.held >= lab.mostHeld && <p className="lab-note is-full" role="status">{text.lab.full}</p>}

      <h3 className="lab-heading">{text.lab.slots}{lab.queued > 0 && <small>{text.lab.queued(lab.queued)}</small>}</h3>
      {lab.running.length === 0
        ? <p className="lab-note">{text.lab.empty}</p>
        : <ul className="lab-slots">
          {lab.running.map(sample => <li key={sample.id}>
            <span className="lab-slot-name">{text.lab.sample}</span>
            <span className="lab-bar"><i style={{ width: `${Math.round(analysedBy(sample, clock) * 100)}%` }} /></span>
            <small>{text.lab.left(remainingText(sample.endsAt, clock))}</small>
          </li>)}
        </ul>}

      <h3 className="lab-heading">{text.lab.results}
        {lab.done.length > 0 && <button className="is-quiet" onClick={() => onCollect({ all: true })}>
          {text.lab.collectAll(lab.done.length)}</button>}
      </h3>
      {lab.done.length === 0
        ? <p className="lab-note">{text.lab.noResults}</p>
        : <ul ref={results} className="lab-results drag-scroll">
          {lab.done.map(result => <li key={result.id} className={`is-${result.grade}`}>
            <span className="lab-slot-name">{nameOf(result)}</span>
            <button className="is-quiet" onClick={() => onCollect({ ids: [result.id] })}>{text.lab.collect}</button>
          </li>)}
        </ul>}

      <h3 className="lab-heading">{text.lab.upgrades}</h3>
      {/* Buying spends rocks the server holds, so it is not offered while the
          server cannot be reached: the wallet on screen is then a copy of
          whatever was last heard, and spending from a copy is guessing. */}
      <div className="lab-upgrades">
        <button disabled={!online || !nextSlots || save.rocks < nextSlots.cost} onClick={onSlots}>
          <span>{text.lab.slotsUpgrade}</span>
          <small>{nextSlots ? `${text.lab.slotsNow(slots)} · ${text.itemCost(nextSlots.cost)}`
            : `${text.lab.slotsNow(slots)} · ${text.lab.most}`}</small>
        </button>
        <button disabled={!online || !nextSpeed || save.rocks < nextSpeed.cost} onClick={onSpeed}>
          <span>{text.lab.speedUpgrade}</span>
          <small>{nextSpeed ? `${text.lab.speedNow(Math.round(labSpeed(save) * 100))} · ${text.itemCost(nextSpeed.cost)}`
            : `${text.lab.speedNow(Math.round(labSpeed(save) * 100))} · ${text.lab.most}`}</small>
        </button>
      </div>
      <p className="lab-note">{text.lab.note}</p>
    </section>
  </div>;
}
