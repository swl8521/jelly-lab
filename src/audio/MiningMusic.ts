/**
 * The background music: one loop, quietly, under everything else.
 *
 * It is an `<audio>` element rather than a buffer in the audio graph, because
 * a minute of music is three quarters of a megabyte and the browser can
 * stream it and loop it without the page holding it all. Two sources are
 * offered - Opus for what plays it, AAC for what does not.
 *
 * A browser will not play anything before the page has been touched, so the
 * first press starts it. Nothing here throws: a page with no audio at all
 * still mines rocks.
 */
const MUSIC_KEY = "jelly-lab.mining.music";
/** Under the rock sounds, not over them. */
const VOLUME = 0.32;

export function readMiningMusic(): boolean {
  try { return localStorage.getItem(MUSIC_KEY) !== "off"; }
  catch { return true; }
}

export function writeMiningMusic(enabled: boolean): void {
  try { localStorage.setItem(MUSIC_KEY, enabled ? "on" : "off"); }
  catch { /* The music still plays this visit without a stored setting. */ }
}

export class MiningMusic {
  private audio: HTMLAudioElement | null = null;
  private on: boolean;
  private stopped = false;

  constructor(on = readMiningMusic()) { this.on = on; }

  /** Builds the element on first use, so a page that never plays never loads it. */
  private element(): HTMLAudioElement | null {
    if (this.audio || this.stopped || typeof Audio === "undefined") return this.audio;
    const audio = new Audio();
    audio.loop = true;
    audio.preload = "none";
    audio.volume = VOLUME;
    // The browser takes the first source it can play.
    for (const [src, type] of [["/audio/bgm-loop.opus", "audio/ogg; codecs=opus"],
      ["/audio/bgm-loop.m4a", "audio/mp4"]] as const) {
      const source = document.createElement("source");
      source.src = src; source.type = type;
      audio.append(source);
    }
    this.audio = audio;
    return audio;
  }

  /** Starts the loop if it is wanted: called from a press, where it is allowed. */
  start(): void {
    if (!this.on || this.stopped) return;
    const audio = this.element();
    if (!audio || !audio.paused) return;
    audio.preload = "auto";
    void audio.play().catch(() => { /* Blocked or unsupported: the game is silent. */ });
  }

  setEnabled(enabled: boolean): void {
    this.on = enabled;
    if (enabled) this.start();
    else this.audio?.pause();
  }

  /** Quiet while the tab is in the background, and playing again when it is back. */
  setAwake(awake: boolean): void {
    if (!this.audio) return;
    if (awake) this.start();
    else this.audio.pause();
  }

  dispose(): void {
    this.stopped = true;
    this.audio?.pause();
    this.audio = null;
  }
}
