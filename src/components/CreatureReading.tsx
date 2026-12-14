import { useEffect, useRef } from "react";
import { CloseIcon } from "./CloseIcon";
import { botTypeOf, creatureAt, energyOf, stageOf, type Creature } from "../shared/creatures";
import { miningTexts } from "../shared/miningTexts";
import { eastWest, latLonOf, northSouth } from "../world/moon";
import type { Lang } from "../shared/language";
import "./creature.css";

/**
 * What one creature is, read off the register.
 *
 * Two kinds of line, and the panel keeps them apart. The robot's own record -
 * when it first called, when it last called, how many times - is measured,
 * and so is whether its name could be confirmed. The energy, the stage of
 * life and the level are the game's: nothing out there is sleeping.
 *
 * It never says a crawler is here now. HTTP is a knock at the door, not a
 * visit, and the page has no way of knowing whether anybody is still outside.
 */
export function CreatureReading({ one, now, lang, onClose }: {
  one: Creature | null;
  /** The server's clock, so the place agrees with what is drawn. */
  now: number;
  lang: Lang;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const text = miningTexts(lang).creature;

  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      if (previous instanceof HTMLElement) previous.focus();
    };
  }, [onClose]);

  // The room has let it go while the panel was open: there is nothing to read.
  if (!one) return null;

  const kind = botTypeOf(one.botType);
  const where = creatureAt(one, now);
  const place = latLonOf(where.x, where.y, where.z);
  const stage = stageOf(one, now);
  const energy = Math.round(energyOf(one, now) * 100);
  const proof = one.verified ? text.verified : one.claimed ? text.claimed : text.unknown;

  return <div className="creature-backdrop"
    onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="creature-reading" role="dialog" aria-modal="true" aria-labelledby="creature-name">
      <header>
        <div>
          <p className="creature-eyebrow">{text.crawlers[kind]} · {proof}</p>
          <h2 id="creature-name">{text.names[kind]}</h2>
        </div>
        <button ref={close} onClick={onClose} aria-label={text.close}><CloseIcon /></button>
      </header>
      <p className="creature-intro">{text.intro(text.crawlers[kind])}</p>
      <p className="creature-about">{text.about[kind]}</p>
      <dl className="creature-facts">
        <div><dt>{text.stage}</dt><dd>{text.stages[stage]}</dd></div>
        <div><dt>{text.energy}</dt><dd>{energy}%</dd></div>
        <div><dt>{text.level}</dt><dd>Lv.{one.level}</dd></div>
        <div><dt>{text.requests}</dt><dd>{one.totalRequests.toLocaleString()}</dd></div>
        <div><dt>{text.signal}</dt><dd>{text.ago(Math.max(0, now - one.lastSeen))}</dd></div>
        <div><dt>{text.born}</dt><dd>{text.ago(Math.max(0, now - one.firstSeen))}</dd></div>
        <div className="creature-wide">
          <dt>{text.place}</dt>
          <dd>{northSouth(place.lat, 3)} · {eastWest(place.lon, 3)}</dd>
        </div>
      </dl>
      <div className="creature-meter" aria-hidden="true">
        <span style={{ width: `${energy}%` }} />
      </div>
      <p className="creature-note">{text.note}</p>
    </section>
  </div>;
}
