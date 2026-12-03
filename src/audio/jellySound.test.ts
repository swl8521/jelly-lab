import { describe, expect, it } from "vitest";
import { JellySound } from "./JellySound";

interface Blub {
  type: string;
  frequency: number[];
  cutoff: number[];
  gain: number[];
  stopped: number[];
}

/** Enough of an audio context to see what each blub asks for. */
function fakeAudio(state: AudioContextState = "running") {
  const blubs: Blub[] = [];
  const counts = { created: 0, resumed: 0, closed: 0 };
  const held = { state };
  let current: Blub | null = null;

  const param = (pick: () => number[]) => ({
    setValueAtTime: (value: number) => pick().push(value),
    exponentialRampToValueAtTime: (value: number) => pick().push(value),
  });

  const context = {
    get state() { return held.state; },
    currentTime: 0,
    destination: { name: "out" },
    resume: () => { held.state = "running"; counts.resumed++; return Promise.resolve(); },
    close: () => { counts.closed++; return Promise.resolve(); },
    createOscillator: () => {
      current = { type: "", frequency: [], cutoff: [], gain: [], stopped: [] };
      const blub = current;
      blubs.push(blub);
      return {
        set type(value: string) { blub.type = value; },
        frequency: param(() => blub.frequency),
        connect: () => {},
        start: () => {},
        stop: (at: number) => blub.stopped.push(at),
      };
    },
    createBiquadFilter: () => ({
      type: "", frequency: param(() => current?.cutoff ?? []), connect: () => {},
    }),
    createGain: () => ({ gain: param(() => current?.gain ?? []), connect: () => {} }),
  };

  return {
    blubs, counts, held,
    last: () => blubs[blubs.length - 1],
    create: () => { counts.created++; return context as unknown as AudioContext; },
  };
}

describe("the blub of a wobbling jelly", () => {
  it("makes one sound per swing, each ending on its own", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(0.5);
    sound.blub(0.3);

    expect(audio.blubs).toHaveLength(2);
    // One context for the page, not one per sound.
    expect(audio.counts.created).toBe(1);
    // Without stopping, the nodes pile up one per swing.
    expect(audio.last().stopped).toHaveLength(1);
  });

  it("slides the pitch down rather than holding a tone", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(0.6);

    const [from, to] = audio.last().frequency;
    expect(audio.last().type).toBe("sine");
    expect(to).toBeLessThan(from);
  });

  it("rings louder and higher for a harder swing", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(0.15);
    const soft = audio.last();
    sound.blub(1);
    const hard = audio.last();

    expect(Math.max(...hard.gain)).toBeGreaterThan(Math.max(...soft.gain));
    expect(hard.frequency[0]).toBeGreaterThan(soft.frequency[0]);
  });

  it("answers lower for a jelly that has grown", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(0.5, 1);
    const small = audio.last().frequency[0];
    sound.blub(0.5, 2);

    expect(audio.last().frequency[0]).toBeCloseTo(small / 2, 9);
  });

  it("says nothing for a swing of nothing", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(0);
    sound.blub(-1);
    sound.blub(NaN);

    expect(audio.counts.created).toBe(0);
  });

  it("will not be shouted at past its loudest", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(1);
    const loudest = Math.max(...audio.last().gain);
    sound.blub(50);

    expect(Math.max(...audio.last().gain)).toBe(loudest);
  });

  it("falls back to the built size for a size that makes no sense", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(0.5, 1);
    const normal = audio.last().frequency[0];
    sound.blub(0.5, 0);

    expect(audio.last().frequency[0]).toBe(normal);
  });

  it("stays quiet while it is turned off", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.setEnabled(false);
    sound.blub(0.8);

    expect(sound.enabled).toBe(false);
    expect(audio.blubs).toHaveLength(0);

    sound.setEnabled(true);
    sound.blub(0.8);

    expect(audio.blubs).toHaveLength(1);
  });

  it("says nothing until the page has been touched", () => {
    const audio = fakeAudio("suspended");
    const sound = new JellySound({ create: audio.create });

    sound.blub(0.8);

    expect(audio.blubs).toHaveLength(0);

    sound.unlock();
    sound.blub(0.8);

    expect(audio.counts.resumed).toBe(1);
    expect(audio.blubs).toHaveLength(1);
  });

  it("stays quiet instead of throwing when audio is refused", () => {
    const sound = new JellySound({ create: () => { throw new Error("no audio"); } });

    expect(() => sound.blub(0.5)).not.toThrow();
    expect(() => sound.unlock()).not.toThrow();
  });

  it("closes the context it opened", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(0.5);
    sound.dispose();

    expect(audio.counts.closed).toBe(1);
  });
});
