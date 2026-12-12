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
  /** The beats of a celebration still to come, so disposing stops them. */
  private beats = new Set<ReturnType<typeof setTimeout>>();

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

  /**
   * A find worth stopping for: three beats instead of one.
   *
   * Only the legendary grade uses this - seventeen rocks on the whole Moon -
   * so it can afford to be louder than a click. Sound and vibration follow
   * the same switches as everything else: a silenced page stays silent.
   */
  celebrate(): void {
    this.play();
    for (const wait of [110, 220]) {
      const timer = setTimeout(() => {
        this.beats.delete(timer);
        try { this.clicks.play(); } catch { /* Collection must not depend on audio support. */ }
      }, wait);
      this.beats.add(timer);
    }
    if (this.vibration) { try { this.vibrate(90); } catch { /* Optional device feature. */ } }
  }

  dispose(): void {
    for (const timer of this.beats) clearTimeout(timer);
    this.beats.clear();
    this.setVibration(false);
    this.clicks.dispose();
  }
}
