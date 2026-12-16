import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { MoonMapScene } from "../engine/MoonMapScene";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { coreColourOf, creatureAt, type Creature, type CreatureEvent } from "../shared/creatures";
import type { MoonStone } from "../shared/stones";
import { StoneRoom } from "../shared/stoneRoom";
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
  creatures = [], events = [], creatureNow = 0, onClose }: {
  relief: Heights | null;
  facing: THREE.Vector3;
  lang: Lang;
  /** What is living on the Moon, as the room last said. */
  creatures?: readonly Creature[];
  events?: readonly CreatureEvent[];
  /** The server's clock when the map opened: every dot is worked out from it. */
  creatureNow?: number;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const sheet = useDragScroll<HTMLElement>();
  const [failed, setFailed] = useState(false);
  const [stones, setStones] = useState<readonly MoonStone[]>([]);
  const stoneRoom = useRef<StoneRoom | null>(null);
  useEffect(() => {
    const room = new StoneRoom(state => setStones(state.stones), Date.now, true);
    stoneRoom.current = room;
    room.start();
    return () => { room.stop(); stoneRoom.current = null; };
  }, []);
  useEffect(() => {
    stoneRoom.current?.removeCollected(events
      .filter(one => one.what === "took" && one.stone !== undefined).map(one => one.stone!));
  }, [events]);
  const text = miningTexts(lang);

  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  /**
   * The globe itself, and the newest dots to put on it.
   *
   * **The dots change; the globe does not.** The room answers every few
   * seconds with fresh arrays, and those arrays used to be the building
   * effect's own dependencies: the globe was thrown away and built again at
   * every poll, which took the rotation back to where it started and blinked
   * while it did (2026-12-15 사용자 발견). Now a poll only moves the dots, so
   * a creature born while the map is open still shows up and the ball stays
   * where it was turned to.
   *
   * `opened` is when the map was opened, by this browser's own clock: the
   * server said where everything was at `creatureNow`, and the creatures have
   * been walking since.
   */
  const globe = useRef<MoonMapScene | null>(null);
  const shown = useRef({ creatures, stones });
  const opened = useRef(0);

  /** Puts what the room last said on the ball, if there is a ball yet. */
  const paint = () => {
    const scene = globe.current;
    if (!scene) return;
    const at = creatureNow + (performance.now() - opened.current);
    scene.setCreatures(shown.current.creatures.map(one => ({
      at: creatureAt(one, at), colour: coreColourOf(one.botType, one.id),
    })));
    scene.setStones(shown.current.stones);
  };

  useEffect(() => {
    if (!host.current) return;
    opened.current = performance.now();
    // Built on the next frame, once the panel has a size to fill.
    const start = requestAnimationFrame(() => {
      try {
        globe.current = new MoonMapScene(host.current!, relief, facing);
        paint();
      }
      catch { setFailed(true); }
    });
    return () => {
      cancelAnimationFrame(start);
      globe.current?.dispose();
      globe.current = null;
    };
    // `paint` is this render's, and it only reads refs and the frozen clock.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relief, facing]);

  useEffect(() => {
    shown.current = { creatures, stones };
    paint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creatures, stones, creatureNow]);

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
