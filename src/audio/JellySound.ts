/**
 * The squish a jelly makes when it is touched.
 *
 * Synthesised rather than played from a file: the sound is a short pitch
 * drop through a low-pass, which is a few lines of nodes, and a file would
 * be a download and a licence for something nobody would hum.
 *
 * The audio context is built on the first touch, not up front. Browsers
 * refuse to start one without a gesture, and a touch is the gesture.
 */
export interface JellySoundOptions {
  /** Injected in tests; the real one is the browser's. */
  create?: () => AudioContext;
  random?: () => number;
}

/** Pitch of a jelly at its built size. Bigger jellies sound deeper. */
const BASE_FREQUENCY = 330;
const SECONDS = 0.22;

export class JellySound {
  private readonly create: () => AudioContext;
  private readonly random: () => number;
  private context: AudioContext | null = null;
  private on = true;

  constructor(options: JellySoundOptions = {}) {
    this.create = options.create ?? (() => new AudioContext());
    this.random = options.random ?? Math.random;
  }

  get enabled(): boolean {
    return this.on;
  }

  setEnabled(enabled: boolean): void {
    this.on = enabled;
  }

  /**
   * Plays one squish. `scale` is the jelly's edge relative to its built
   * size, so a jelly that has grown answers lower.
   */
  touch(scale = 1): void {
    if (!this.on) return;

    const context = this.open();
    if (!context) return;

    // A tab that was left and come back to has a suspended context, and
    // every sound after that would be silent.
    if (context.state === "suspended") void context.resume();

    const size = Number.isFinite(scale) && scale > 0 ? scale : 1;
    // A touch is never quite the same twice; identical repeats grate.
    const wobble = 0.94 + this.random() * 0.12;
    const start = context.currentTime;
    const top = (BASE_FREQUENCY / size) * wobble;

    const oscillator = context.createOscillator();
    oscillator.type = "triangle";
    oscillator.frequency.setValueAtTime(top, start);
    // The drop is what makes it read as soft rather than as a beep.
    oscillator.frequency.exponentialRampToValueAtTime(top * 0.55, start + SECONDS);

    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(top * 4, start);

    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.16, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + SECONDS);

    oscillator.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);

    oscillator.start(start);
    // Stopping is what frees the nodes; without it they pile up per touch.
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
