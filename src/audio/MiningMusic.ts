/**
 * The background music: one loop, quietly, under everything else.
 *
 * An `<audio>` element was the first try and it broke at the seam: the
 * element reloads the stream to loop, and the browser leaves a gap - plus the
 * AAC encoder's own padding at both ends. So the file is fetched once,
 * decoded into memory and looped by the audio graph, which joins the end to
 * the start sample for sample. A minute of stereo is about 23 MB decoded,
 * which is the price of a loop nobody hears turn over.
 *
 * Opus first, AAC for a browser that will not decode it. A browser will not
 * play anything before the page has been touched, so the first press starts
 * it. Nothing here throws: a page with no audio at all still mines rocks.
 */
const MUSIC_KEY = "jelly-lab.mining.music";
/** Under the rock sounds, not over them. */
const VOLUME = 0.32;
/** The same minute, twice over: whichever the browser can decode. */
const TRACKS = ["/audio/bgm-loop.opus", "/audio/bgm-loop.m4a"];

export function readMiningMusic(): boolean {
  try { return localStorage.getItem(MUSIC_KEY) !== "off"; }
  catch { return true; }
}

export function writeMiningMusic(enabled: boolean): void {
  try { localStorage.setItem(MUSIC_KEY, enabled ? "on" : "off"); }
  catch { /* The music still plays this visit without a stored setting. */ }
}

export interface MusicOptions {
  /** How the audio graph is made, so a test can hand over its own. */
  create?: () => AudioContext;
  /** Where the music comes from, as raw bytes. */
  load?: (track: string) => Promise<ArrayBuffer>;
}

export class MiningMusic {
  private readonly create: () => AudioContext;
  private readonly load: (track: string) => Promise<ArrayBuffer>;
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private music: AudioBuffer | null = null;
  private playing: AudioBufferSourceNode | null = null;
  private fetching = false;
  private on: boolean;
  private stopped = false;

  constructor(on = readMiningMusic(), options: MusicOptions = {}) {
    this.on = on;
    this.create = options.create ?? (() => new AudioContext());
    this.load = options.load ?? (async track => {
      const answer = await fetch(track);
      if (!answer.ok) throw new Error(`${track} said ${answer.status}`);
      return answer.arrayBuffer();
    });
  }

  /** Starts the loop if it is wanted: called from a press, where it is allowed. */
  start(): void {
    if (!this.on || this.stopped) return;
    const context = this.open();
    if (!context) return;
    if (context.state === "suspended") void context.resume().catch(() => { /* Nothing to do. */ });
    if (this.playing) return;
    if (this.music) this.sing(context, this.music);
    else void this.fetchMusic();
  }

  private open(): AudioContext | null {
    if (this.context || this.stopped) return this.context;
    try {
      const context = this.create();
      const gain = context.createGain();
      gain.gain.value = VOLUME;
      gain.connect(context.destination);
      this.context = context; this.gain = gain;
    } catch { /* No audio support: the game is silent. */ }
    return this.context;
  }

  /** Fetches and decodes the loop once, then plays it if it is still wanted. */
  private async fetchMusic(): Promise<void> {
    if (this.fetching || this.music) return;
    this.fetching = true;
    for (const track of TRACKS) {
      try {
        const bytes = await this.load(track);
        const context = this.context;
        if (!context || this.stopped) break;
        this.music = await context.decodeAudioData(bytes);
        break;
      } catch { /* Try the next encoding, and give up quietly after the last. */ }
    }
    this.fetching = false;
    if (this.music && this.on && !this.stopped && this.context) this.sing(this.context, this.music);
  }

  private sing(context: AudioContext, music: AudioBuffer): void {
    if (!this.gain || this.playing) return;
    try {
      const source = context.createBufferSource();
      source.buffer = music;
      source.loop = true;
      source.connect(this.gain);
      source.start(0);
      this.playing = source;
    } catch { /* A graph that will not take a source stays silent. */ }
  }

  private hush(): void {
    try { this.playing?.stop(); } catch { /* Already stopped. */ }
    this.playing?.disconnect();
    this.playing = null;
  }

  setEnabled(enabled: boolean): void {
    this.on = enabled;
    if (enabled) this.start();
    else this.hush();
  }

  /**
   * Quiet while the tab is in the background, and playing again when it is
   * back. The graph is suspended rather than torn down, so coming back is
   * instant and the loop picks up where it was.
   */
  setAwake(awake: boolean): void {
    const context = this.context;
    if (!context || this.stopped) return;
    if (!awake) { void context.suspend().catch(() => { /* Nothing to do. */ }); return; }
    if (this.on) this.start();
  }

  dispose(): void {
    this.stopped = true;
    this.hush();
    this.music = null;
    try { void this.context?.close(); } catch { /* Already closed. */ }
    this.context = null; this.gain = null;
  }
}
