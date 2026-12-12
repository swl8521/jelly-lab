import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { MoonMapScene } from "../engine/MoonMapScene";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { earnedRegions, regionProgress } from "../shared/moonProgress";
import { regionName, REGION_NAME_COST } from "../shared/miningPlaces";
import { MOST_FLAGS, TRAVEL_COST } from "../shared/mining";
import { spherePartition } from "../shared/partition";
import { eastWest, latLonOf, northSouth } from "../world/moon";
import { miningTexts } from "../shared/miningTexts";
import type { Lang } from "../shared/language";
import type { Heights } from "../world/moonHeight";
import "./inventory.css";
import "./moonMap.css";

/** How many regions the Moon is cut into, for "47 / 1,478". */
const REGIONS = 1478;

export function MoonMap({ regions, flags = [], rocks = 0, relief, facing, lang, onTravel, onPull, onClose }: {
  regions: Record<string, number>;
  flags?: string[];
  rocks?: number;
  relief: Heights | null;
  facing: THREE.Vector3;
  lang: Lang;
  onTravel?: (key: string) => void;
  onPull?: (key: string) => void;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const list = useDragScroll<HTMLUListElement>();
  const [failed, setFailed] = useState(false);
  const text = miningTexts(lang);
  const named = earnedRegions(regions);
  const worked = Object.keys(regions).length;
  // Where the view stands, so the flag underfoot is not offered as a trip.
  const here = spherePartition().keyOf({ x: facing.x, y: facing.y, z: facing.z });
  const afford = rocks >= TRAVEL_COST;
  const travel = (key: string) => {
    if (onTravel && rocks >= TRAVEL_COST && key !== here) onTravel(key);
  };
  // The ball is built once and kept. What a tap on a flag should do changes
  // with every render - the rocks in hand, the region underfoot - so the
  // scene is handed a door rather than the handler itself. Without this the
  // page's one-second tick rebuilt the globe and threw the view back to where
  // it started, every second.
  const tap = useRef(travel);
  useEffect(() => { tap.current = travel; });
  // A flag in a region whose name is not open yet is read by its coordinates.
  const flagLabel = (key: string) => {
    if ((regions[key] ?? 0) >= REGION_NAME_COST) return regionName(key);
    const point = spherePartition().centreOf(key);
    const where = latLonOf(point.x, point.y ?? 0, point.z);
    return `${northSouth(where.lat, 2)} · ${eastWest(where.lon, 2)}`;
  };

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
      try { scene = new MoonMapScene(host.current!, relief, regions, facing, flags, key => tap.current(key)); }
      catch { setFailed(true); }
    });
    return () => { cancelAnimationFrame(start); scene?.dispose(); };
  }, [regions, flags, relief, facing]);

  return <div className="inventory-backdrop" onPointerDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="mineral-inventory moon-map" role="dialog" aria-modal="true" aria-labelledby="map-title"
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
      {onTravel && <div className="moon-map-flags">
        <div className="moon-map-tally">
          <span>{text.mapFlags(flags.length, MOST_FLAGS)}</span>
          <span>{afford ? text.itemCost(TRAVEL_COST) : text.mapTravelShort(TRAVEL_COST - rocks)}</span>
        </div>
        <p className="moon-map-note">{flags.length ? text.mapFlagsNote(TRAVEL_COST) : text.mapNoFlags}</p>
        {flags.length > 0 && <ul className="moon-map-list">
          {flags.map(key => <li key={key}>
            <span>{flagLabel(key)}</span>
            <span className="moon-map-flag-acts">
              {key === here ? <small>{text.mapHere}</small>
                : <button disabled={!afford} onClick={() => travel(key)}>{text.mapTravel}</button>}
              {onPull && <button className="is-quiet" onClick={() => onPull(key)}>{text.mapPull}</button>}
            </span>
          </li>)}
        </ul>}
      </div>}
      {named.length === 0 && Object.entries(regions).length > 0 && <p className="moon-map-note">
        {text.mapNearest(Math.round(regionProgress(Math.max(...Object.values(regions))) * 100))}
      </p>}
    </section>
  </div>;
}
