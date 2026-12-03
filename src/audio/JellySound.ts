/**
 * The blub a jelly makes as it wobbles.
 *
 * One short sound per swing of the wobble, not a note held while something
 * moves: a tone that stays on reads as a machine however its loudness is
 * steered, and a jelly is all transients. The pitch slides down through
 * each blub, which is what makes it sound soft rather than struck.
 *
 * Synthesised rather than played from a file. It is a few nodes, and a file
 * would be a download and a licence for something nobody would hum.
 */
export interface JellySoundOptions {
  /** Injected in tests; the real one is the browser's. */
  create?: () => AudioContext;
}

/** Pitch of a swing in a jelly at its built size. Bigger ones answer lower. */
const BASE_FREQUENCY = 230;
const SECONDS = 0.19;
const LOUDEST = 0.22;

export class JellySound {
  private readonly create: () => AudioContext;
  private context: AudioContext | null = null;
  private on = true;

  constructor(options: JellySoundOptions = {}) {
    this.create = options.create ?? (() => new AudioContext());
  }

  get enabled(): boolean {
    return this.on;
  }

  setEnabled(enabled: boolean): void {
    this.on = enabled;
  }

  /**
   * Lets audio start. Browsers refuse to make a sound before the page has
   * been touched, so this belongs on the first gesture rather than on load.
   */
  unlock(): void {
    const context = this.open();
    if (context && context.state === "suspended") void context.resume();
  }

  /**
   * Plays one swing. `strength` is how big it was, 0 to 1, and `scale` is
   * the jelly's edge relative to its built size.
   */
  blub(strength: number, scale = 1): void {
    if (!this.on) return;
    if (!Number.isFinite(strength) || strength <= 0) return;

    const context = this.open();
    if (!context || context.state !== "running") return;

    const size = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const loudness = Math.min(1, strength);
    const start = context.currentTime;
    // A harder swing rings higher as well as louder, the way a jelly
    // slapped rather than nudged does.
    const top = (BASE_FREQUENCY / size) * (0.85 + 0.4 * loudness);

    const oscillator = context.createOscillator();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(top, start);
    // The slide down is the whole character: without it this is a beep.
    oscillator.frequency.exponentialRampToValueAtTime(top * 0.5, start + SECONDS);

    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(top * 3.5, start);

    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(LOUDEST * loudness, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + SECONDS);

    oscillator.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);

    oscillator.start(start);
    // Stopping is what frees the nodes; without it they pile up per swing.
    oscillator.stop(start + SECONDS);
  }

  dispose(): void {
    void this.context?.close();
    this.context = null;
  }

  private open(): AudioContext | null {
    if (this.context) return this.context;

    try {
      this.context = this.create();
    } catch {
      // No audio is a poorer page, not a broken one.
      this.context = null;
    }

    return this.context;
  }
}
