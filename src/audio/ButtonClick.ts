/**
 * The sound and the sight of a button being pressed.
 *
 * A control that answers nothing reads as a control that did nothing. Most
 * of what the buttons here do happens somewhere else - a morsel goes down
 * across the room, a jelly starts growing over the next second - so the
 * press itself is the only thing that can say "that landed", and until now
 * it said it only by drawing its own hover state away.
 *
 * The sight is CSS and lives in `App.css`: every enabled button dims for the
 * moment it is held. The sound is here.
 */

export interface ButtonClickOptions {
  create?: () => AudioContext;
}

/**
 * A click, rendered as samples.
 *
 * Deliberately not a note. It is struck on every button in the page, next to
 * a room that is already playing the piano, so anything with a pitch would
 * either be in the music's key by luck or out of it by luck. A filtered
 * burst a hundredth of a second long is heard as a tap and not as a note,
 * and nothing can be out of tune with it.
 */
export function renderButtonClick(sampleRate: number, random = Math.random): Float32Array {
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
    throw new Error("Invalid sample rate");
  }

  const duration = 0.011;
  const samples = new Float32Array(Math.ceil(duration * sampleRate));
  const decay = 0.0028;
  // What the decay still holds at the end, taken off it so that the sound
  // reaches silence rather than being cut off at a fiftieth of full. Cut off
  // there, the last sample is a step, and a step is the speaker click this
  // whole shape is for avoiding - audible or not, it is also the difference
  // between a test that passes and one that passes because the last bit of
  // noise happened to be small.
  const tail = Math.exp(-duration / decay);
  // One pole of low pass, so it is a tap on something soft rather than the
  // tick of a relay. Held across the loop, which is what makes it a filter.
  let low = 0;

  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate;
    // Rises over a third of a millisecond and falls away over three: fast
    // enough to be a transient, slow enough not to click the speaker.
    const attack = Math.min(1, t / 0.0004);
    const envelope = attack * Math.max(0, Math.exp(-t / decay) - tail) / (1 - tail);
    const noise = random() * 2 - 1;

    low += (noise - low) * 0.42;
    samples[i] = low * envelope;
  }

  return samples;
}

/**
 * Plays the click, once per press.
 *
 * Off with the page's sound: somebody who has turned the room quiet wants
 * the whole page quiet, not the jelly quiet and the buttons still tapping.
 */
export class ButtonClicks {
  private readonly create: () => AudioContext;
  private context: AudioContext | null = null;
  private click: AudioBuffer | null = null;
  private on = true;

  constructor(options: ButtonClickOptions = {}) {
    this.create = options.create ?? (() => new AudioContext());
  }

  get enabled(): boolean {
    return this.on;
  }

  setEnabled(on: boolean): void {
    this.on = on;
  }

  /**
   * One press.
   *
   * The context is made on the first press and not before: a press is a
   * gesture, which is the only moment a browser will start one.
   */
  play(): void {
    if (!this.on) return;

    const context = this.open();
    if (!context) return;
    if (context.state === "suspended") void context.resume().catch(() => {});

    const buffer = this.sound(context);
    if (!buffer) return;

    const source = context.createBufferSource();
    source.buffer = buffer;

    const gain = context.createGain();
    // Quiet. It is confirmation, not an event in its own right.
    gain.gain.setValueAtTime(0.09, context.currentTime);

    source.connect(gain);
    gain.connect(context.destination);
    source.start();
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
  }

  dispose(): void {
    const context = this.context;
    this.context = null;
    this.click = null;
    if (context) void context.close().catch(() => {});
  }

  private sound(context: AudioContext): AudioBuffer | null {
    if (this.click) return this.click;

    const samples = renderButtonClick(context.sampleRate);
    const buffer = context.createBuffer(1, samples.length, context.sampleRate);
    buffer.getChannelData(0).set(samples);
    this.click = buffer;

    return buffer;
  }

  private open(): AudioContext | null {
    if (this.context) return this.context;

    try {
      this.context = this.create();
    } catch {
      // No audio here. The page is not worth taking down over a tap.
      this.context = null;
    }

    return this.context;
  }
}

/**
 * Taps for every button of a page, however deep in it.
 *
 * One listener on the root rather than a handler on each button: there are
 * buttons in five components and more coming, and a rule nobody has to
 * remember to follow is the only kind that stays true. Capture, so a button
 * whose own handler stops the event still answers for being pressed.
 *
 * Returns the undo.
 */
export function listenForButtonPresses(
  root: { addEventListener: EventTarget["addEventListener"];
    removeEventListener: EventTarget["removeEventListener"]; },
  clicks: { play(): void },
): () => void {
  const pressed = (event: Event) => {
    // Asked for what it can do rather than what it is. `instanceof Element`
    // is false for an element from another document - and for the stand-in
    // this is tested with, there being no browser in the test runner.
    const at = event.target as {
      closest?: (selector: string) => { matches(selector: string): boolean } | null;
    } | null;
    if (!at || typeof at.closest !== "function") return;

    const button = at.closest("button, [role='button']");
    // A disabled button does nothing, so it says nothing.
    if (!button || button.matches(":disabled")) return;

    clicks.play();
  };

  root.addEventListener("pointerdown", pressed, true);

  return () => root.removeEventListener("pointerdown", pressed, true);
}
