/**
 * The voice of a wobbling jelly.
 *
 * Not a sound effect fired when something is clicked: one note that is
 * always there and whose loudness and pitch follow how hard the jellies are
 * shaking, so what is heard is the movement itself. A jelly at rest is
 * silent because a jelly at rest has no wobble, not because nothing
 * triggered a sample.
 *
 * Synthesised rather than played from a file. A note that has to follow a
 * number every frame cannot be a recording, and nothing here is a sound
 * anyone would want to download.
 */
export interface JellySoundOptions {
  /** Injected in tests; the real one is the browser's. */
  create?: () => AudioContext;
}

/** Pitch of a jelly at its built size, in hertz. Bigger ones answer lower. */
const BASE_FREQUENCY = 150;
/** How far the pitch rises at a full wobble. */
const PITCH_RANGE = 0.35;
const LOUDEST = 0.2;
/** Seconds the loudness takes to follow a change: a jelly has some give. */
const SMOOTHING = 0.05;

export class JellySound {
  private readonly create: () => AudioContext;
  private context: AudioContext | null = null;
  private voice: {
    oscillator: OscillatorNode;
    filter: BiquadFilterNode;
    gain: GainNode;
  } | null = null;
  private on = true;

  constructor(options: JellySoundOptions = {}) {
    this.create = options.create ?? (() => new AudioContext());
  }

  get enabled(): boolean {
    return this.on;
  }

  setEnabled(enabled: boolean): void {
    this.on = enabled;
    if (!enabled) this.silence();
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
   * Follows the wobble. `level` is 0 for a still jelly and 1 for one shaking
   * as hard as is worth hearing; `scale` is its edge relative to its built
   * size, so a jelly that has grown answers lower.
   */
  setWobble(level: number, scale = 1): void {
    if (!this.on) return;

    const strength = Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
    // Nothing to say yet, and no reason to open an audio context for
    // silence: a page that never moves never asks the browser for one.
    if (!this.voice && strength <= 0) return;

    const context = this.open();
    if (!context || context.state !== "running") return;

    const size = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const voice = this.voice ?? this.start(context);
    const now = context.currentTime;

    // Pitch rides the wobble as well as loudness: a jelly that is really
    // shaking rings higher, which is what makes it read as springy rather
    // than as a volume knob being turned.
    const frequency = (BASE_FREQUENCY / size) * (1 + PITCH_RANGE * strength);
    voice.oscillator.frequency.setTargetAtTime(frequency, now, SMOOTHING);
    voice.filter.frequency.setTargetAtTime(300 + 2200 * strength, now, SMOOTHING);
    // A little steeper than linear, so the last of a jelly settling fades
    // out rather than leaving a hum under the page.
    voice.gain.gain.setTargetAtTime(LOUDEST * strength ** 1.2, now, SMOOTHING);
  }

  dispose(): void {
    this.voice?.oscillator.stop();
    this.voice = null;
    void this.context?.close();
    this.context = null;
  }

  private silence(): void {
    if (!this.voice || !this.context) return;
    this.voice.gain.gain.setTargetAtTime(0, this.context.currentTime, SMOOTHING);
  }

  private start(context: AudioContext) {
    const oscillator = context.createOscillator();
    oscillator.type = "triangle";

    const filter = context.createBiquadFilter();
    filter.type = "lowpass";

    const gain = context.createGain();
    gain.gain.setValueAtTime(0, context.currentTime);

    oscillator.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);
    // One note for the whole page, started once and left running. Its gain
    // is the silence; stopping and starting would click.
    oscillator.start();

    this.voice = { oscillator, filter, gain };
    return this.voice;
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
