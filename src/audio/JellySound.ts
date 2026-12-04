/**
 * Short sine/triangle pitch-envelope notes with a small synthetic wet layer.
 * Deformation onsets and reversals trigger notes; a held level never loops a note.
 */
import { JellyNoteGate, renderJellyNote } from "./JellyNote";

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
  private readonly voices = new Set<AudioBufferSourceNode>();
  private readonly noteGate = new JellyNoteGate();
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
    if (!enabled) this.silence();
  }

  /**
   * The context the jelly sounds play through, opened if it is not open yet.
   *
   * Shared rather than handed out freely: the morsels' piano plays through
   * this one too, so the page keeps a single audio context and a single
   * unlocking gesture instead of one of each per thing that makes a noise.
   * Null where the browser will not give one.
   */
  audioContext(): AudioContext | null {
    return this.open();
  }

  /** Kept as the scene-facing API; sound is now a short pitched note, not continuous noise. */
  texture(id: string, strength: number, compression: number, release: number, scale = 1, bodies = 1): void {
    if (!this.on || !Number.isFinite(strength)) return;
    // Quiet input must re-arm the onset detector without opening an audio context.
    if (strength < 0.035) { this.noteGate.feed(id, strength, compression, release,0); return; }
    const context = this.open();
    if (!context || context.state !== "running") return;
    const now = context.currentTime;
    if (this.voices.size >= 8 || !this.noteGate.feed(id, strength, compression, release, now)) return;
    const amount = Math.min(1, strength);
    const samples = renderJellyNote(context.sampleRate, {strength: amount, compression, release, scale});
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.getChannelData(0).set(samples);
    const seconds = samples.length/context.sampleRate;
    const source = context.createBufferSource();
    source.buffer = buffer;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.14*Math.sqrt(amount)/Math.sqrt(Math.max(1, bodies)), now);
    source.connect(gain); gain.connect(context.destination);
    this.voices.add(source);
    source.onended = () => {
      this.voices.delete(source);
      source.disconnect(); gain.disconnect();
    };
    source.start(now,0, seconds);
    source.stop(now+seconds);
  }

  silence(): void {
    for (const source of this.voices) { try { source.stop(); } catch { /* Already ended. */ } }
    this.voices.clear();
    this.noteGate.clear();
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
   * Legacy short-burst API, retained for comparison tests; scene playback uses texture().
   * `strength` is how big it was, 0 to 1, and `scale` is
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
    this.silence();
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
    // Irregular amplitude and correlated noise add a soft, uneven body instead of a spray click.
    let smooth = 0, envelope = 0.5;
    for (let i = 0; i < length; i++) {
      if (i % 600 === 0) envelope = 0.25+Math.random()*0.75;
      const white = Math.random()*2-1;
      smooth = 0.82*smooth+0.18*white;
      samples[i] = (0.6*white+0.4*smooth)*envelope;
    }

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
