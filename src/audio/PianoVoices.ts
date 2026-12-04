import { noteOf, PIANO_KEYS } from "../shared/piano";

/**
 * The notes the morsels carry, as sound.
 *
 * Synthesised rather than sampled. A set of piano samples good enough to be
 * worth having is megabytes, and what is wanted here is a short struck note
 * that says which key was eaten - not a concert instrument. Four partials
 * with a fast attack and a decay that runs longer in the bass is near enough
 * to read as a piano, and costs nothing to download.
 *
 * **Several at once sound at once.** Each note is its own chain of nodes into
 * a shared bus, and the bus sums them, so two jellies eating on the same
 * frame - or one jelly taking two morsels - comes out as a chord rather than
 * as one note winning. That is the whole appeal of giving morsels notes, so
 * nothing here serialises them. What it does instead is hold the number of
 * voices down and put a compressor on the bus, because sixteen struck notes
 * summed without either would clip.
 */

/** How many notes may sound at once before the oldest is taken for the newest. */
export const MAX_VOICES = 16;

/** The partials of the struck note, and how loud each is against the first. */
export const PARTIALS: readonly { readonly times: number; readonly gain: number }[] = [
  { times: 1, gain: 1 },
  { times: 2, gain: 0.45 },
  { times: 3, gain: 0.2 },
  { times: 4, gain: 0.09 },
];

/** How long the note takes to reach its loudest. A struck string is quick. */
export const ATTACK = 0.004;

/**
 * How long a note takes to die away, in seconds.
 *
 * Longer in the bass, as a piano is: a struck bass string carries far more
 * energy and sheds it more slowly. Squared rather than straight so the long
 * decays stay in the bottom octave or two instead of spreading up the
 * keyboard, where sixteen of them at once would be a wash.
 */
export function decaySeconds(key: number): number {
  const along = Math.min(1, Math.max(0, key / (PIANO_KEYS - 1)));

  return 0.75 + 3.25 * (1 - along) ** 2;
}

/**
 * How loud one note is, before the bus.
 *
 * A little quieter at the top, where the ear is most sensitive and the
 * partials are already crowding the upper range.
 */
export function voiceGain(key: number): number {
  const along = Math.min(1, Math.max(0, key / (PIANO_KEYS - 1)));

  return 0.16 * (1 - 0.35 * along);
}

interface Voice {
  readonly started: number;
  readonly stops: number;
  readonly oscillators: OscillatorNode[];
  readonly out: GainNode;
}

export class PianoVoices {
  private readonly context: AudioContext;
  private readonly bus: GainNode;
  private voices: Voice[] = [];
  private _muted = false;
  private closed = false;

  constructor(context: AudioContext) {
    this.context = context;
    this.bus = context.createGain();
    this.bus.gain.value = 1;

    // Holds a chord of struck notes inside the rails without ducking a
    // single note to nothing.
    const squeeze = context.createDynamicsCompressor();
    squeeze.threshold.value = -16;
    squeeze.ratio.value = 6;
    squeeze.attack.value = 0.003;
    squeeze.release.value = 0.25;

    this.bus.connect(squeeze);
    squeeze.connect(context.destination);
  }

  get muted(): boolean {
    return this._muted;
  }

  set muted(quiet: boolean) {
    this._muted = quiet;
    this.bus.gain.value = quiet ? 0 : 1;
  }

  /** How many notes are sounding. */
  get sounding(): number {
    this.retire();

    return this.voices.length;
  }

  /**
   * Lets the sound start.
   *
   * A browser will not play anything until the person has done something, so
   * this is called from a key press or a tap rather than on load.
   */
  wake(): void {
    if (this.closed) return;
    if (this.context.state === "suspended") void this.context.resume();
  }

  /** Sounds one key of the piano. */
  play(key: number, when: number = this.context.currentTime): void {
    if (this.closed || this._muted) return;

    this.retire();

    if (this.voices.length >= MAX_VOICES) this.stopOldest();

    const note = noteOf(key);
    const decay = decaySeconds(note.key);
    const out = this.context.createGain();
    const peak = voiceGain(note.key);
    const at = Math.max(when, this.context.currentTime);

    out.gain.setValueAtTime(0, at);
    out.gain.linearRampToValueAtTime(peak, at + ATTACK);
    // Toward silence rather than to it: an exponential ramp cannot reach
    // zero, and a note that stopped at a non-zero level would click.
    out.gain.exponentialRampToValueAtTime(peak * 0.0008, at + ATTACK + decay);
    out.connect(this.bus);

    const oscillators: OscillatorNode[] = [];

    for (const partial of PARTIALS) {
      const hertz = note.hertz * partial.times;
      // Nothing above what can be heard: a high key's fourth partial is past
      // it, and all it would do is alias.
      if (hertz > 18000) continue;

      const tone = this.context.createOscillator();
      tone.frequency.value = hertz;

      const level = this.context.createGain();
      level.gain.value = partial.gain;

      tone.connect(level);
      level.connect(out);
      tone.start(at);
      tone.stop(at + ATTACK + decay + 0.02);
      oscillators.push(tone);
    }

    this.voices.push({
      started: at,
      stops: at + ATTACK + decay + 0.02,
      oscillators,
      out,
    });
  }

  /** Sounds several keys together, which is what they are for. */
  playAll(keys: readonly number[]): void {
    // One instant for all of them, so a chord is struck rather than rolled.
    const at = this.context.currentTime;

    for (const key of keys) this.play(key, at);
  }

  dispose(): void {
    this.closed = true;

    for (const voice of this.voices) this.silence(voice);

    this.voices = [];
  }

  /** Drops the voices that have finished sounding. */
  private retire(): void {
    const now = this.context.currentTime;

    this.voices = this.voices.filter((voice) => voice.stops > now);
  }

  private stopOldest(): void {
    let oldest = 0;

    for (let i = 1; i < this.voices.length; i++) {
      if (this.voices[i].started < this.voices[oldest].started) oldest = i;
    }

    this.silence(this.voices[oldest]);
    this.voices.splice(oldest, 1);
  }

  private silence(voice: Voice): void {
    for (const tone of voice.oscillators) {
      try {
        tone.stop();
      } catch {
        // Already stopped, which is the state wanted anyway.
      }
    }

    voice.out.disconnect();
  }
}
