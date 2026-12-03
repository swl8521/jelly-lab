import { describe, expect, it } from "vitest";
import { JellySound } from "./JellySound";

interface Squelch {
  filters: string[];
  cutoff: number[];
  gain: number[];
  played: { offset: number; duration: number }[];
  stopped: number[];
  type: string;
}

/** Enough of an audio context to see what each squelch asks for. */
function fakeAudio(state: AudioContextState = "running") {
  const squelches: Squelch[] = [];
  const counts = { created: 0, resumed: 0, closed: 0, buffers: 0 };
  const held = { state };
  let current: Squelch | null = null;
  let clock=0;
  const sources: { onended: (() => void) | null }[]=[];

  const param = (pick: () => number[]) => ({
    setValueAtTime: (value: number) => pick().push(value),
    linearRampToValueAtTime: (value: number) => pick().push(value),
    exponentialRampToValueAtTime: (value: number) => pick().push(value),
  });

  const context = {
    get state() { return held.state; },
    get currentTime() { return clock; },
    sampleRate: 48000,
    destination: { name: "out" },
    resume: () => { held.state = "running"; counts.resumed++; return Promise.resolve(); },
    close: () => { counts.closed++; return Promise.resolve(); },
    createBuffer: (_channels: number, length: number) => {
      counts.buffers++;
      const data = new Float32Array(length);
      return { length, getChannelData: () => data };
    },
    createBufferSource: () => {
      current = { cutoff: [], gain: [], played: [], stopped: [], type: "", filters: [] };
      const squelch = current;
      squelches.push(squelch);
      const source = {
        buffer: null,
        onended: null as (() => void) | null,
        disconnect: () => {},
        connect: () => {},
        start: (_at: number, offset: number, duration: number) =>
          squelch.played.push({ offset, duration }),
        stop: (at: number) => squelch.stopped.push(at),
      };
      sources.push(source);
      return source;
    },
    createBiquadFilter: () => ({
      set type(value: string) { if (current) { current.type = value; current.filters.push(value); } },
      Q: param(() => []),
      frequency: param(() => current?.cutoff ?? []),
      connect: () => {},
      disconnect: () => {},
    }),
    createGain: () => ({ gain: param(() => current?.gain ?? []), connect: () => {}, disconnect: () => {} }),
  };

  return {
    squelches, counts, held,
    last: () => squelches[squelches.length - 1],
    advance: (seconds: number) => { clock+=seconds; },
    finish: () => { for (const source of sources) source.onended?.(); },
    create: () => { counts.created++; return context as unknown as AudioContext; },
  };
}

describe("the squelch of a wobbling jelly", () => {
  it("is noise through a band-pass rather than a note", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(0.6);

    // The sound it was matched against is broadband; a tone cannot be.
    expect(audio.last().type).toBe("bandpass");
    expect(audio.last().played).toHaveLength(1);
  });

  it("fills one buffer of noise and reads from it after", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(0.5);
    sound.blub(0.5);

    expect(audio.counts.buffers).toBe(1);
    expect(audio.squelches).toHaveLength(2);
    // Each one ends by itself, or the nodes pile up per swing.
    expect(audio.last().stopped).toHaveLength(1);
  });

  it("takes a different slice of the noise each time", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    for (let i = 0; i < 8; i++) sound.blub(0.5);

    const offsets = new Set(audio.squelches.map((one) => one.played[0].offset));
    expect(offsets.size).toBeGreaterThan(1);
  });

  it("sweeps downward, which is what makes it wet", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(0.6);

    const [from, to] = audio.last().cutoff;
    expect(to).toBeLessThan(from);
  });

  it("is brighter, louder and longer for a harder swing", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(0.15);
    const soft = audio.last();
    sound.blub(1);
    const hard = audio.last();

    expect(hard.cutoff[0]).toBeGreaterThan(soft.cutoff[0]);
    expect(Math.max(...hard.gain)).toBeGreaterThan(Math.max(...soft.gain));
    expect(hard.played[0].duration).toBeGreaterThan(soft.played[0].duration);
  });

  it("keeps every squelch short", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(1);

    // The recording it matches is down 20 dB within 35 ms.
    expect(audio.last().played[0].duration).toBeLessThan(0.1);
  });

  it("squelches lower for a jelly that has grown", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.blub(0.5, 1);
    const small = audio.last().cutoff[0];
    sound.blub(0.5, 2);

    expect(audio.last().cutoff[0]).toBeCloseTo(small / 2, 9);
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
    const normal = audio.last().cutoff[0];
    sound.blub(0.5, 0);

    expect(audio.last().cutoff[0]).toBe(normal);
  });

  it("stays quiet while it is turned off", () => {
    const audio = fakeAudio();
    const sound = new JellySound({ create: audio.create });

    sound.setEnabled(false);
    sound.blub(0.8);

    expect(sound.enabled).toBe(false);
    expect(audio.squelches).toHaveLength(0);

    sound.setEnabled(true);
    sound.blub(0.8);

    expect(audio.squelches).toHaveLength(1);
  });

  it("says nothing until the page has been touched", () => {
    const audio = fakeAudio("suspended");
    const sound = new JellySound({ create: audio.create });

    sound.blub(0.8);

    expect(audio.squelches).toHaveLength(0);

    sound.unlock();
    sound.blub(0.8);

    expect(audio.counts.resumed).toBe(1);
    expect(audio.squelches).toHaveLength(1);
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

describe("pitched deformation notes",() => {
  it("plays a rendered note with a longer body for compression",() => {
    const audio=fakeAudio();
    const sound=new JellySound({create:audio.create});
    sound.texture("compressed",.7,1,0);
    const compressed=audio.last();
    sound.texture("stretched",.7,0,0);
    const stretched=audio.last();
    expect(compressed.filters).toEqual([]); // Pitch/filter envelopes are in the rendered PCM.
    expect(compressed.played[0].duration).toBeGreaterThan(.14);
    expect(compressed.played[0].duration).toBeGreaterThan(stretched.played[0].duration);
  });
  it("does not repeat for held motion, but rearms after rest and separates each body",() => {
    const audio=fakeAudio();
    const sound=new JellySound({create:audio.create});
    sound.texture("a",.5,0,0);
    sound.texture("a",.5,0,0);
    sound.texture("b",.5,1,0);
    expect(audio.squelches).toHaveLength(2);
    audio.advance(.07);
    sound.texture("a",.5,0,0);
    expect(audio.squelches).toHaveLength(2);
    sound.texture("a",0,0,0);
    audio.advance(.1);
    sound.texture("a",.5,0,0);
    expect(audio.squelches).toHaveLength(3);
  });
  it("limits voices, releases them, and stops current textures when muted",() => {
    const audio=fakeAudio();
    const sound=new JellySound({create:audio.create});
    for (let i = 0; i < 20; i++) sound.texture(String(i), 1, 1, 0);
    expect(audio.squelches).toHaveLength(8);
    audio.finish();
    sound.texture("new",1,0,1);
    expect(audio.squelches).toHaveLength(9);
    sound.setEnabled(false);
    expect(audio.last().stopped).toHaveLength(2);
    sound.texture("quiet",1,0,0);
    expect(audio.squelches).toHaveLength(9);
  });
  it("has no texture at rest or while audio is suspended",() => {
    const audio=fakeAudio("suspended");
    const sound=new JellySound({create:audio.create});
    sound.texture("a",0,0,0);
    expect(audio.counts.created).toBe(0);
    sound.texture("a",.5,0,0);
    expect(audio.squelches).toHaveLength(0);
  });
});
