import { describe, expect, it } from "vitest";
import {
  ATTACK, MAX_VOICES, PianoVoices, decaySeconds, voiceGain,
} from "./PianoVoices";
import { PIANO_KEYS, noteOf } from "../shared/piano";

/**
 * Enough of Web Audio to count what was made and at what pitch.
 *
 * There is no audio in a test runner, and what wants checking is not the
 * sound anyway: it is that several notes at once make several voices, that
 * the pitches are the keys asked for, and that the voices are let go of.
 */
function fakeContext() {
  const started: { hertz: number; at: number }[] = [];
  const live = new Set<object>();
  let now = 0;

  const param = (value = 0) => ({
    value,
    setValueAtTime() { return this; },
    linearRampToValueAtTime() { return this; },
    exponentialRampToValueAtTime() { return this; },
  });

  const context = {
    state: "suspended" as AudioContextState,
    resumed: 0,
    get currentTime() { return now; },
    advance(seconds: number) { now += seconds; },
    destination: {},
    resume() { context.resumed++; context.state = "running"; return Promise.resolve(); },
    createGain: () => ({ gain: param(1), connect() {}, disconnect() {} }),
    createDynamicsCompressor: () => ({
      threshold: param(), ratio: param(), attack: param(), release: param(),
      connect() {},
    }),
    createOscillator() {
      const tone = {
        frequency: param(),
        connect() {},
        start(at: number) { live.add(tone); started.push({ hertz: tone.frequency.value, at }); },
        stop() { live.delete(tone); },
      };
      return tone;
    },
    started,
    live,
  };

  return context;
}

type Fake = ReturnType<typeof fakeContext>;
const voicesOn = (context: Fake) => new PianoVoices(context as unknown as AudioContext);

describe("how a struck note is shaped", () => {
  it("rings longer in the bass than at the top", () => {
    expect(decaySeconds(0)).toBeGreaterThan(decaySeconds(PIANO_KEYS - 1));
    expect(decaySeconds(0)).toBeCloseTo(4, 1);
    expect(decaySeconds(PIANO_KEYS - 1)).toBeCloseTo(0.75, 2);
  });

  it("falls off down the keyboard rather than all at once", () => {
    for (let key = 1; key < PIANO_KEYS; key++) {
      expect(decaySeconds(key), String(key)).toBeLessThan(decaySeconds(key - 1));
    }
  });

  it("is struck rather than swelled", () => {
    expect(ATTACK).toBeLessThan(0.02);
  });

  it("is a little quieter at the top, where the ear is sharpest", () => {
    expect(voiceGain(PIANO_KEYS - 1)).toBeLessThan(voiceGain(0));
    for (const key of [0, 40, 87]) {
      expect(voiceGain(key), String(key)).toBeGreaterThan(0);
      expect(voiceGain(key), String(key)).toBeLessThan(0.3);
    }
  });
});

describe("sounding the notes", () => {
  it("plays the pitch of the key it was given", () => {
    const context = fakeContext();
    const piano = voicesOn(context);

    piano.play(48);

    // The first partial is the note itself; the rest are above it.
    expect(context.started[0].hertz).toBeCloseTo(noteOf(48).hertz, 6);
    expect(context.started.length).toBeGreaterThan(1);
  });

  it("sounds several at once as a chord, not one after another", () => {
    // What the plan asks: two jellies eating on the same frame, or one jelly
    // taking two morsels, should be heard together.
    const context = fakeContext();
    const piano = voicesOn(context);

    piano.playAll([39, 43, 46]);

    expect(piano.sounding).toBe(3);

    // All struck at the same instant, so it is a chord and not a roll.
    const instants = new Set(context.started.map((one) => one.at));
    expect(instants.size).toBe(1);

    // And all three pitches are really there.
    for (const key of [39, 43, 46]) {
      expect(
        context.started.some((one) => Math.abs(one.hertz - noteOf(key).hertz) < 1e-6),
        String(key),
      ).toBe(true);
    }
  });

  it("sounds every key of the keyboard, the top ones included", () => {
    // Asked for because one key came back from play as silent. A high key's
    // upper partials run past hearing and are left out, so the check is
    // that the key itself is still struck - every one of the eighty-eight.
    const context = fakeContext();
    context.state = "running";
    const piano = voicesOn(context);

    for (let key = 0; key < PIANO_KEYS; key++) {
      context.started.length = 0;
      piano.play(key);
      // One note at a time, so nothing is lost to the voice limit.
      context.advance(decaySeconds(key) + 1);

      const pitches = context.started.map((one) => one.hertz);
      expect(pitches.length, noteOf(key).name).toBeGreaterThan(0);
      expect(pitches[0], noteOf(key).name).toBeCloseTo(noteOf(key).hertz, 2);
      expect(voiceGain(key), noteOf(key).name).toBeGreaterThan(0);
    }
  });

  it("holds the number of voices down and takes the oldest for the newest", () => {
    const context = fakeContext();
    const piano = voicesOn(context);

    for (let i = 0; i < MAX_VOICES + 6; i++) piano.play(30 + (i % 20));

    expect(piano.sounding).toBe(MAX_VOICES);
    // The ones that were taken really were stopped, not just forgotten.
    expect(context.live.size).toBeLessThanOrEqual(MAX_VOICES * 4);
  });

  it("lets a note go once it has died away", () => {
    const context = fakeContext();
    const piano = voicesOn(context);

    piano.play(80);
    expect(piano.sounding).toBe(1);

    context.advance(decaySeconds(80) + 1);
    expect(piano.sounding).toBe(0);
  });

  it("says nothing while it is muted", () => {
    const context = fakeContext();
    const piano = voicesOn(context);

    piano.muted = true;
    piano.playAll([40, 44]);

    expect(piano.sounding).toBe(0);
    expect(context.started).toHaveLength(0);

    piano.muted = false;
    piano.play(40);
    expect(piano.sounding).toBe(1);
  });

  it("waits for the person before it starts, as a browser insists", () => {
    const context = fakeContext();
    const piano = voicesOn(context);

    expect(context.resumed).toBe(0);

    piano.wake();
    expect(context.resumed).toBe(1);
    expect(context.state).toBe("running");

    // Already awake: no need to ask again.
    piano.wake();
    expect(context.resumed).toBe(1);
  });

  it("stops everything when it is put away", () => {
    const context = fakeContext();
    const piano = voicesOn(context);

    piano.playAll([30, 40, 50]);
    piano.dispose();

    expect(context.live.size).toBe(0);
    expect(piano.sounding).toBe(0);

    // And stays quiet afterwards.
    piano.play(60);
    expect(piano.sounding).toBe(0);
  });

  it("stays on the keyboard for a key that is not on it", () => {
    const context = fakeContext();
    const piano = voicesOn(context);

    piano.play(-50);
    piano.play(9999);

    expect(context.started[0].hertz).toBeCloseTo(noteOf(0).hertz, 6);
    expect(piano.sounding).toBe(2);
  });
});
