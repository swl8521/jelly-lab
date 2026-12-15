import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { MoonMapScene } from "../engine/MoonMapScene";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { botTypeOf, CORE_COLOURS, creatureAt, stageOf, type Creature } from "../shared/creatures";
import type { MoonStone } from "../shared/stones";
import { miningTexts } from "../shared/miningTexts";
import type { Lang } from "../shared/language";
import type { Heights } from "../world/moonHeight";
import "./inventory.css";
import "./moonMap.css";

/**
 * The map of the ground, and where the creatures are standing.
 *
 * **Where, and no more** (2026-12-14 사용자 지시): the globe keeps a dot for
 * each creature, because that is what a map is for, and the list of what
 * they are and what they have done went back to the ecosystem board, which
 * said it all already. The tally of worked regions and the list of names
 * they earned went with the mining (2026-12-15).
 */
export function MoonMap({ relief, facing, lang,
  stones = [], creatures = [], creatureNow = 0, onClose }: {
  relief: Heights | null;
  /** The stones the page knows of: the ones near it, as pale dots. */
  stones?: readonly MoonStone[];
  facing: THREE.Vector3;
  lang: Lang;
  /** What is living on the Moon, as the room last said. */
  creatures?: readonly Creature[];
  /** The server's clock when the map opened: every dot is worked out from it. */
  creatureNow?: number;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const sheet = useDragScroll<HTMLElement>();
  const [failed, setFailed] = useState(false);
  const text = miningTexts(lang);

  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  /**
   * Where each creature stands, worked out once as the map opens.
   *
   * A still picture of a moment, which is what a map is: the dots are not
   * redrawn while it is open.
   */
  const standing = useMemo(() => creatures
    .filter(one => stageOf(one, creatureNow) !== "gone")
    .map(one => ({ at: creatureAt(one, creatureNow), colour: CORE_COLOURS[botTypeOf(one.botType)] })),
  [creatures, creatureNow]);

  useEffect(() => {
    if (!host.current) return;
    let scene: MoonMapScene | undefined;
    // Built on the next frame, once the panel has a size to fill.
    const start = requestAnimationFrame(() => {
      try {
        scene = new MoonMapScene(host.current!, relief, facing);
        scene.setCreatures(standing);
        scene.setStones(stones);
      }
      catch { setFailed(true); }
    });
    return () => { cancelAnimationFrame(start); scene?.dispose(); };
  }, [relief, facing, standing, stones]);

  return <div className="inventory-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section ref={sheet} className="mineral-inventory moon-map drag-scroll" role="dialog" aria-modal="true" aria-labelledby="map-title"
      onKeyDown={event => { if (event.key === "Tab") { event.preventDefault(); close.current?.focus(); } }}>
      <header className="inventory-heading">
        <div><p className="inventory-eyebrow">{text.mapEyebrow}</p><h2 id="map-title">{text.mapTitle}</h2></div>
        <button ref={close} onClick={onClose} aria-label={text.mapClose}><CloseIcon /></button>
      </header>
      <div ref={host} className="moon-map-globe" aria-label={text.mapGlobe} />
      {failed && <p className="moon-map-note" role="alert">{text.mapFailed}</p>}
      {!relief && !failed && <p className="moon-map-note">{text.mapRelief}</p>}
    </section>
  </div>;
}
