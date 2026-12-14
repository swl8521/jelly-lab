import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { MoonMapScene } from "../engine/MoonMapScene";
import { CloseIcon } from "./CloseIcon";
import { useDragScroll } from "./useDragScroll";
import { earnedRegions, regionProgress } from "../shared/moonProgress";
import { regionName, REGION_NAME_COST } from "../shared/miningPlaces";
import { MOST_FLAGS, TRAVEL_COST } from "../shared/mining";
import { spherePartition } from "../shared/partition";
import { eastWest, latLonOf, northSouth } from "../world/moon";
import { botTypeOf, CORE_COLOURS, creatureAt, stageOf, type Creature } from "../shared/creatures";
import { miningTexts } from "../shared/miningTexts";
import { flagUrl } from "../shared/countries";
import type { Lang } from "../shared/language";
import type { Heights } from "../world/moonHeight";
import "./inventory.css";
import "./moonMap.css";

/** How many regions the Moon is cut into, for "47 / 1,478". */
const REGIONS = 1478;

/** A place the way the map writes it, to two decimals. */
function coords(lat: number, lon: number) {
  return `${northSouth(lat, 2)} · ${eastWest(lon, 2)}`;
}

export function MoonMap({ regions, flags = [], rocks = 0, country = null, relief, facing, lang,
  creatures = [], creatureNow = 0, onCreature, onTravel, onPull, onClose }: {
  regions: Record<string, number>;
  flags?: string[];
  rocks?: number;
  country?: string | null;
  relief: Heights | null;
  facing: THREE.Vector3;
  lang: Lang;
  /** What is living on the Moon, as the room last said. */
  creatures?: readonly Creature[];
  /** The server's clock when the map opened: every dot is worked out from it. */
  creatureNow?: number;
  onCreature?: (id: string) => void;
  onTravel?: (key: string) => void;
  onPull?: (key: string) => void;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const sheet = useDragScroll<HTMLElement>();
  const list = useDragScroll<HTMLUListElement>();
  const flagList = useDragScroll<HTMLUListElement>();
  const creatureList = useDragScroll<HTMLUListElement>();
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
  // A flag in a region whose name is not open yet is read by its coordinates.
  const flagLabel = (key: string) => {
    if ((regions[key] ?? 0) >= REGION_NAME_COST) return regionName(key);
    const point = spherePartition().centreOf(key);
    const where = latLonOf(point.x, point.y ?? 0, point.z);
    return coords(where.lat, where.lon);
  };

  useEffect(() => {
    const previous = document.activeElement;
    close.current?.focus();
    return () => { if (previous instanceof HTMLElement) previous.focus(); };
  }, []);

  /**
   * Where each creature stands, worked out once as the map opens.
   *
   * A still picture of a moment, which is what a map is: the dots are not
   * redrawn while it is open, and the list reads the same places as the
   * globe because both come from here.
   */
  const standing = useMemo(() => creatures
    .filter(one => stageOf(one, creatureNow) !== "gone")
    .map(one => {
      const at = creatureAt(one, creatureNow);
      return { one, at, where: latLonOf(at.x, at.y, at.z), kind: botTypeOf(one.botType) };
    }), [creatures, creatureNow]);

  useEffect(() => {
    if (!host.current) return;
    let scene: MoonMapScene | undefined;
    // Built on the next frame, once the panel has a size to fill.
    const start = requestAnimationFrame(() => {
      try {
        scene = new MoonMapScene(host.current!, relief, regions, facing);
        scene.setCreatures(standing.map(dot => ({ at: dot.at, colour: CORE_COLOURS[dot.kind] })));
      }
      catch { setFailed(true); }
    });
    return () => { cancelAnimationFrame(start); scene?.dispose(); };
  }, [regions, relief, facing, standing]);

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
      <div className="moon-map-flags">
        <div className="moon-map-tally">
          <span>{text.creature.title}</span>
          <span>{text.creature.count(standing.length)}</span>
        </div>
        {standing.length === 0 ? <p className="moon-map-note">{text.creature.none}</p>
          : <ul ref={creatureList} className="moon-map-list drag-scroll">
            {standing.map(dot => <li key={dot.one.id}>
              <span className="moon-map-flag-name">
                <span className="moon-map-dot" style={{ background: `#${CORE_COLOURS[dot.kind].toString(16).padStart(6, "0")}` }} />
                {text.creature.names[dot.kind]}</span>
              <span className="moon-map-flag-acts">
                <small>{coords(dot.where.lat, dot.where.lon)}</small>
                {onCreature && <button className="is-quiet" onClick={() => onCreature(dot.one.id)}>{text.creature.watch}</button>}
              </span>
            </li>)}
          </ul>}
      </div>
      {onTravel && <div className="moon-map-flags">
        <div className="moon-map-tally">
          <span>{text.mapFlags(flags.length, MOST_FLAGS)}</span>
          <span>{afford ? text.itemCost(TRAVEL_COST) : text.mapTravelShort(TRAVEL_COST - rocks)}</span>
        </div>
        <p className="moon-map-note">{flags.length ? text.mapFlagsNote(TRAVEL_COST) : text.mapNoFlags}</p>
        {flags.length > 0 && <ul ref={flagList} className="moon-map-list drag-scroll">
          {flags.map(key => <li key={key}>
            <span className="moon-map-flag-name">
              {country && <img className="moon-map-flag-face" src={flagUrl(country)} alt="" />}
              {flagLabel(key)}</span>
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
