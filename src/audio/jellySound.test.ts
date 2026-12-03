import { describe, expect, it } from "vitest";
import { JellySound } from "./JellySound";

/** Enough of an audio context to see what the voice asks for. */
function fakeAudio(state: AudioContextState = "running") {
  const frequency: number[] = [];
  const cutoff: number[] = [];
  const gain: number[] = [];
  const counts = { created: 0, resumed: 0, closed: 0, started: 0, stopped: 0 };
  const held = { state };

  const param = (into: number[]) => ({
    setValueAtTime: (value: number) => into.push(value),
    setTargetAtTime: (value: number) => into.push(value),
  });

  const context = {
    get state() { return held.state; },
    currentTime: 0,
    destination: { name: "out" },
    resume: () => { held.state = "running"; counts.resumed++; return Promise.resolve(); },
    close: () => { counts.closed++; return Promise.resolve(); },
    createOscillator: () => ({
      type: "",
      frequency: param(frequency),
      connect: () => {},
      start: () => { counts.started++; },
      stop: () => { counts.stopped++; },
    }),
    createBiquadFilter: () => ({ type: "", frequency: param(cutoff), connect: () => {} }),
    createGain: () => ({ gain: param(gain), connect: () => {} }),
  };

  return {
    frequency, cutoff, gain, counts, held,
    create: () => { counts.created++; return context as unknown as AudioContext; },
  };
}

describe("the voice of a wobbling jelly", () => {
  it("asks for no audio at all while nothing is moving", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.setWobble(0);

    expect(audio.counts.created).toBe(0);
    expect(audio.counts.started).toBe(0);
  });

  it("starts one note and keeps it running", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.setWobble(0.5);
    sound.setWobble(0.7);
    sound.setWobble(0.2);

    // Stopping and starting a note per frame would click.
    expect(audio.counts.started).toBe(1);
    expect(audio.counts.created).toBe(1);
    expect(audio.gain.length).toBeGreaterThan(2);
  });

  it("gets louder and brighter the harder the jelly shakes", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.setWobble(0.2);
    const quiet = audio.gain[audio.gain.length - 1];
    const dull = audio.cutoff[audio.cutoff.length - 1];

    sound.setWobble(0.9);

    expect(audio.gain[audio.gain.length - 1]).toBeGreaterThan(quiet);
    expect(audio.cutoff[audio.cutoff.length - 1]).toBeGreaterThan(dull);
  });

  it("rides the wobble with its pitch, not only its loudness", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.setWobble(0.1);
    const low = audio.frequency[audio.frequency.length - 1];

    sound.setWobble(1);

    expect(audio.frequency[audio.frequency.length - 1]).toBeGreaterThan(low);
  });

  it("answers lower for a jelly that has grown", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.setWobble(0.5, 1);
    const small = audio.frequency[audio.frequency.length - 1];

    sound.setWobble(0.5, 2);

    expect(audio.frequency[audio.frequency.length - 1]).toBeCloseTo(small / 2, 9);
  });

  it("falls silent rather than wandering when given nonsense", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.setWobble(0.5);
    sound.setWobble(NaN);

    expect(audio.gain[audio.gain.length - 1]).toBe(0);

    sound.setWobble(5);
    const loudest = audio.gain[audio.gain.length - 1];
    sound.setWobble(1);

    // Past one is still one; it cannot be shouted at.
    expect(audio.gain[audio.gain.length - 1]).toBe(loudest);
  });

  it("stays quiet while it is turned off, and hushes what is playing", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.setWobble(0.8);
    sound.setEnabled(false);

    expect(sound.enabled).toBe(false);
    expect(audio.gain[audio.gain.length - 1]).toBe(0);

    sound.setWobble(0.8);

    expect(audio.gain[audio.gain.length - 1]).toBe(0);

    sound.setEnabled(true);
    sound.setWobble(0.8);

    expect(audio.gain[audio.gain.length - 1]).toBeGreaterThan(0);
  });

  it("says nothing until the page has been touched", () => {
    const audio = fakeAudio("suspended");
    const sound = new JellySound({ create: audio.create });

    sound.setWobble(0.8);

    // Browsers refuse to sound before a gesture; asking anyway is noise.
    expect(audio.counts.started).toBe(0);

    sound.unlock();
    sound.setWobble(0.8);

    expect(audio.counts.resumed).toBe(1);
    expect(audio.counts.started).toBe(1);
  });

  it("stays quiet instead of throwing when audio is refused", () => {
    const sound = new JellySound({ create: () => { throw new Error("no audio"); } });

    expect(() => sound.setWobble(0.5)).not.toThrow();
    expect(() => sound.unlock()).not.toThrow();
  });

  it("stops the note and closes the context when it is done", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.setWobble(0.5);
    sound.dispose();

    expect(audio.counts.stopped).toBe(1);
    expect(audio.counts.closed).toBe(1);
  });
});
