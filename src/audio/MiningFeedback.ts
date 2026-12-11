import { ButtonClicks } from "./ButtonClick";

const VIBRATION_KEY = "jelly-lab.mining.vibration";

export function readMiningVibration(): boolean {
  try { return localStorage.getItem(VIBRATION_KEY) !== "off"; }
  catch { return true; }
}

export function writeMiningVibration(enabled: boolean): void {
  try { localStorage.setItem(VIBRATION_KEY, enabled ? "on" : "off"); }
  catch { /* Feedback still works without persistent settings. */ }
}

/** Only successful collections trigger feedback, including continuous collection. */
export class MiningFeedback {
  private clicks: Pick<ButtonClicks, "play" | "setEnabled" | "dispose">;
  private vibrate: (duration: number) => void;
  private vibration = true;

  constructor(
    clicks: Pick<ButtonClicks, "play" | "setEnabled" | "dispose"> = new ButtonClicks(),
    vibrate: (duration: number) => void = duration => {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(duration);
    },
  ) {
    this.clicks = clicks;
    this.vibrate = vibrate;
  }

  setSound(enabled: boolean): void { this.clicks.setEnabled(enabled); }
  setVibration(enabled: boolean): void {
    this.vibration = enabled;
    if (!enabled) { try { this.vibrate(0); } catch { /* Optional device feature. */ } }
  }

  play(): void {
    try { this.clicks.play(); } catch { /* Collection must not depend on audio support. */ }
    if (this.vibration) { try { this.vibrate(15); } catch { /* Optional device feature. */ } }
  }

  dispose(): void {
    this.setVibration(false);
    this.clicks.dispose();
  }
}
