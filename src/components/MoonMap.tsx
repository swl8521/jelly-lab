import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { MoonMapScene } from "../engine/MoonMapScene";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { earnedRegions, regionProgress } from "../shared/moonProgress";
import { regionName, REGION_NAME_COST } from "../shared/miningPlaces";
import { miningTexts } from "../shared/miningTexts";
import type { Lang } from "../shared/language";
import type { Heights } from "../world/moonHeight";
import "./inventory.css";
import "./moonMap.css";

/** How many regions the Moon is cut into, for "47 / 1,478". */
const REGIONS = 1478;

/**
 * The map of the ground: which regions this browser has worked, and what
 * they are called.
 *
 * **The creatures are not here** (2026-12-14 사용자 지시). The map used to
 * put a dot on the globe for each one and list them underneath, which is
 * what the ecosystem board already does, in more detail and with the clock
 * running. One place for what is living, one for the ground.
 */
export function MoonMap({ regions, relief, facing, lang, onClose }: {
  regions: Record<string, number>;
  relief: Heights | null;
  facing: THREE.Vector3;
  lang: Lang;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const sheet = useDragScroll<HTMLElement>();
  const list = useDragScroll<HTMLUListElement>();
  const [failed, setFailed] = useState(false);
  const text = miningTexts(lang);
  const named = earnedRegions(regions);
  const worked = Object.keys(regions).length;

  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  useEffect(() => {
    if (!host.current) return;
    let scene: MoonMapScene | undefined;
    // Built on the next frame, once the panel has a size to fill.
    const start = requestAnimationFrame(() => {
      try { scene = new MoonMapScene(host.current!, relief, regions, facing); }
      catch { setFailed(true); }
    });
    return () => { cancelAnimationFrame(start); scene?.dispose(); };
  }, [regions, relief, facing]);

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
      <div className="moon-map-tally">
        <span>{text.mapWorked(worked, REGIONS)}</span>
        <span>{text.mapNamed(named.length)}</span>
      </div>
      <p className="moon-map-note">{text.mapNote(REGION_NAME_COST)}</p>
      <ul ref={list} className="moon-map-list drag-scroll">
        {named.length === 0 && <li className="moon-map-empty">{text.mapEmpty}</li>}
        {named.map(([key, count]) => <li key={key}>
          <span>{regionName(key)}</span><small>{text.regionCount(count)}</small>
        </li>)}
      </ul>
      {named.length === 0 && Object.entries(regions).length > 0 && <p className="moon-map-note">
        {text.mapNearest(Math.round(regionProgress(Math.max(...Object.values(regions))) * 100))}
      </p>}
    </section>
  </div>;
}
