import { useEffect, useId, useState } from "react";
import type { MiningTexts } from "../shared/miningTexts";

const HOURS_PER_DAY = 24;
const LIMIT_HOURS = 30 * HOURS_PER_DAY;
const HOUR_MS = 3_600_000;

export type ObservationSelection = { anchor: number; hours: number } | null;

export function ObservationTime({ text, selection, active = true, onTimeChange }: {
  text: MiningTexts["observationTime"];
  selection: ObservationSelection;
  active?: boolean;
  onTimeChange: (selection: ObservationSelection, time: number | null) => void;
}) {
  const sliderId = useId();
  const [now, setNow] = useState(Date.now);
  const isLive = selection === null;
  const hours = selection?.hours ?? 0;
  const time = selection ? selection.anchor + hours * HOUR_MS : now;
  const isoTime = new Date(time).toISOString();
  const displayTime = `${isoTime.slice(0, 16).replace("T", " ")} UTC`;

  useEffect(() => {
    if (!isLive || !active) return;
    const clock = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(clock);
  }, [isLive, active]);

  const selectHours = (offset: number) => {
    const anchor = selection?.anchor ?? Date.now();
    const nextHours = Math.min(LIMIT_HOURS, Math.max(-LIMIT_HOURS, offset));
    onTimeChange({ anchor, hours: nextHours }, anchor + nextHours * HOUR_MS);
  };

  const returnToNow = () => {
    setNow(Date.now());
    onTimeChange(null, null);
  };

  return <div className="mining-observation-time">
    <div className="mining-observation-heading">
      <label htmlFor={sliderId}>{text.label}</label>
      {isLive && <span>{text.live}</span>}
    </div>
    <time dateTime={isoTime}>{displayTime}</time>
    <input id={sliderId} type="range" min={-LIMIT_HOURS} max={LIMIT_HOURS} step={1} value={hours}
      aria-valuetext={displayTime} onChange={event => selectHours(event.currentTarget.valueAsNumber)} />
    <div className="mining-observation-actions">
      <button type="button" aria-label={text.previousDayLabel} disabled={hours === -LIMIT_HOURS}
        onClick={() => selectHours(hours - HOURS_PER_DAY)}>{text.previousDay}</button>
      <button type="button" aria-label={text.nowLabel}
        onClick={returnToNow}>{text.now}</button>
      <button type="button" aria-label={text.nextDayLabel} disabled={hours === LIMIT_HOURS}
        onClick={() => selectHours(hours + HOURS_PER_DAY)}>{text.nextDay}</button>
    </div>
  </div>;
}
