/**
 * The wet squelch a jelly makes as it wobbles.
 *
 * Noise rather than a note. The sound this was matched against — a jelly
 * being squeezed, measured from a recording the user gave — is broadband
 * (spectral flatness 0.45 to 0.70, where a sine is near zero), bright
 * (energy centred between 3.8 and 8.9 kHz, with under a tenth of it below
 * 500 Hz) and very short (down 20 dB within 5 to 35 ms). A low sine, held
 * or plucked, cannot be any of those things: it comes out as a machine.
 *
 * So each swing of a wobble fires a short burst of noise through a
 * band-pass that sweeps downward, which is the squelch. Harder swings are
 * brighter and longer, and a jelly that has grown squelches lower.
 */
export interface JellySoundOptions {
  /** Injected in tests; the real one is the browser's. */
  create?: () => AudioContext;
}

/** Middle of the squelch for a jelly at its built size, in hertz. */
const BASE_FREQUENCY = 2600;
/** Noise held for reuse. Long enough that no two bursts start alike. */
const NOISE_SECONDS = 0.5;
const LOUDEST = 0.3;

export class JellySound {
  private readonly create: () => AudioContext;
  private context: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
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

    const noise = this.noiseBuffer(context);
    const size = Number.isFinite(scale) && scale > 0 ? scale : 1;
    const loudness = Math.min(1, strength);
    const start = context.currentTime;
    const seconds = 0.025 + 0.035 * loudness;
    const top = (BASE_FREQUENCY / size) * (0.7 + 0.8 * loudness);

    const source = context.createBufferSource();
    source.buffer = noise;
    // A different slice of the noise each time: the same slice twice in a
    // row is heard as a repeat rather than as another squelch.
    const offset = Math.random() * Math.max(0, NOISE_SECONDS - seconds);

    const filter = context.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.setValueAtTime(1.1, start);
    filter.frequency.setValueAtTime(top, start);
    // Sweeping down is what makes it wet rather than a hiss.
    filter.frequency.exponentialRampToValueAtTime(top * 0.55, start + seconds);

    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(LOUDEST * loudness, start + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(context.destination);

    source.start(start, offset, seconds);
    // Stopping is what frees the nodes; without it they pile up per swing.
    source.stop(start + seconds);
  }

  dispose(): void {
    void this.context?.close();
    this.context = null;
    this.noise = null;
  }

  /** One buffer of noise for the page, filled once and read from after. */
  private noiseBuffer(context: AudioContext): AudioBuffer {
    if (this.noise) return this.noise;

    const length = Math.floor(context.sampleRate * NOISE_SECONDS);
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) samples[i] = Math.random() * 2 - 1;

    this.noise = buffer;
    return buffer;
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
