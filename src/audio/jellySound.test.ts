import { describe, expect, it } from "vitest";
import { JellySound } from "./JellySound";

interface Recorded {
  type: string;
  frequency: number[];
  stopped: number[];
  connected: number;
}

/** Enough of an audio context to see what the sound asks for. */
function fakeAudio() {
  const made: Recorded[] = [];
  const gains: number[] = [];
  let created = 0;
  let resumed = 0;
  let closed = 0;
  const state = { value: "running" as AudioContextState };

  const param = (into: number[]) => ({
    setValueAtTime: (value: number) => into.push(value),
    exponentialRampToValueAtTime: (value: number) => into.push(value),
  });

  const context = {
    get state() { return state.value; },
    currentTime: 0,
    destination: { name: "out" },
    resume: () => { resumed++; return Promise.resolve(); },
    close: () => { closed++; return Promise.resolve(); },
    createOscillator: () => {
      const node: Recorded = { type: "", frequency: [], stopped: [], connected: 0 };
      made.push(node);
      return {
        set type(value: string) { node.type = value; },
        frequency: param(node.frequency),
        connect: () => { node.connected++; },
        start: () => {},
        stop: (at: number) => node.stopped.push(at),
      };
    },
    createBiquadFilter: () => ({
      type: "", frequency: param([]), connect: () => {},
    }),
    createGain: () => ({ gain: param(gains), connect: () => {} }),
  };

  return {
    made, gains, state,
    counts: () => ({ created, resumed, closed }),
    create: () => { created++; return context as unknown as AudioContext; },
  };
}

describe("the squish of a touched jelly", () => {
  it("builds no audio context until something is touched", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create, random: () => 0.5 });

    expect(audio.counts().created).toBe(0);

    sound.touch();

    expect(audio.counts().created).toBe(1);

    sound.touch();

    // One context for the page, not one per touch.
    expect(audio.counts().created).toBe(1);
    expect(audio.made).toHaveLength(2);
  });

  it("says nothing while it is turned off", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create, random: () => 0.5 });

    sound.setEnabled(false);
    expect(sound.enabled).toBe(false);
    sound.touch();

    expect(audio.counts().created).toBe(0);

    sound.setEnabled(true);
    sound.touch();

    expect(audio.made).toHaveLength(1);
  });

  it("drops the pitch over the sound rather than holding a beep", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create, random: () => 0.5 });

    sound.touch();

    const [first, second] = audio.made[0].frequency;
    expect(audio.made[0].type).toBe("triangle");
    expect(second).toBeLessThan(first);
    // It has to end, or the nodes pile up one per touch.
    expect(audio.made[0].stopped).toHaveLength(1);
    expect(audio.made[0].stopped[0]).toBeGreaterThan(0);
  });

  it("answers lower for a jelly that has grown", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create, random: () => 0.5 });

    sound.touch(1);
    sound.touch(2);

    expect(audio.made[1].frequency[0]).toBeCloseTo(audio.made[0].frequency[0] / 2, 9);
  });

  it("falls back to the built size for a size that makes no sense", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create, random: () => 0.5 });

    sound.touch(1);
    sound.touch(0);
    sound.touch(NaN);

    expect(audio.made[1].frequency[0]).toBe(audio.made[0].frequency[0]);
    expect(audio.made[2].frequency[0]).toBe(audio.made[0].frequency[0]);
  });

  it("varies a little so repeats do not grate", () => {
    const audio = fakeAudio();
    let next = 0;
    const sound = new JellySound({ create: audio.create, random: () => (next += 0.5) % 1 });

    sound.touch();
    sound.touch();

    expect(audio.made[1].frequency[0]).not.toBe(audio.made[0].frequency[0]);
  });

  it("wakes a context the browser suspended", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create, random: () => 0.5 });

    sound.touch();
    expect(audio.counts().resumed).toBe(0);

    audio.state.value = "suspended";
    sound.touch();

    expect(audio.counts().resumed).toBe(1);
  });

  it("stays quiet instead of throwing when audio is refused", () => {
    const sound = new JellySound({
      create: () => { throw new Error("no audio here"); },
      random: () => 0.5,
    });

    expect(() => sound.touch()).not.toThrow();
  });

  it("closes the context it opened", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create, random: () => 0.5 });

    sound.touch();
    sound.dispose();

    expect(audio.counts().closed).toBe(1);

    // A touch after that opens a new one rather than using a closed context.
    sound.touch();
    expect(audio.counts().created).toBe(2);
  });
});
