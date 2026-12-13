import { describe, expect, it, vi } from "vitest";
import { MiningMusic, readMiningMusic, writeMiningMusic } from "./MiningMusic";

/** An audio graph that records what was asked of it. */
function graph() {
  const source = { buffer: null as unknown, loop: false, start: vi.fn(), stop: vi.fn(),
    connect: vi.fn(), disconnect: vi.fn() };
  const gain = { gain: { value: 0 }, connect: vi.fn() };
  const decoded = { duration: 62 };
  const context = {
    state: "running", destination: {},
    createGain: () => gain,
    createBufferSource: () => source,
    decodeAudioData: vi.fn(async () => decoded),
    resume: vi.fn(async () => { }),
    suspend: vi.fn(async () => { }),
    close: vi.fn(async () => { }),
  };
  const load = vi.fn(async () => new ArrayBuffer(8));
  return { source, gain, context, load, decoded };
}

const music = (on: boolean, parts: ReturnType<typeof graph>) =>
  new MiningMusic(on, { create: () => parts.context as unknown as AudioContext, load: parts.load });

describe("the background loop", () => {
  it("decodes the track once and loops it in the graph, not in an element", async () => {
    const parts = graph();
    const loop = music(true, parts);
    loop.start();
    await vi.waitFor(() => expect(parts.source.start).toHaveBeenCalled());
    // Looped by the source itself: that is what joins the end to the start
    // without the gap an <audio> element leaves.
    expect(parts.source.loop).toBe(true);
    expect(parts.source.buffer).toBe(parts.decoded);
    expect(parts.gain.gain.value).toBeCloseTo(0.32);
    // Asked for again, it does not fetch or stack a second voice.
    loop.start();
    expect(parts.load).toHaveBeenCalledTimes(1);
    expect(parts.source.start).toHaveBeenCalledTimes(1);
  });

  it("falls back to the next encoding when one will not decode", async () => {
    const parts = graph();
    parts.load.mockRejectedValueOnce(new Error("no opus here"));
    const loop = music(true, parts);
    loop.start();
    await vi.waitFor(() => expect(parts.source.start).toHaveBeenCalled());
    expect(parts.load).toHaveBeenCalledTimes(2);
  });

  it("stops on the switch and suspends with the tab", async () => {
    const parts = graph();
    const loop = music(true, parts);
    loop.start();
    await vi.waitFor(() => expect(parts.source.start).toHaveBeenCalled());
    loop.setEnabled(false);
    expect(parts.source.stop).toHaveBeenCalled();
    loop.setAwake(false);
    expect(parts.context.suspend).toHaveBeenCalled();
    loop.dispose();
    expect(parts.context.close).toHaveBeenCalled();
  });

  it("plays nothing while the music is switched off, and nothing once disposed", () => {
    const off = graph();
    music(false, off).start();
    expect(off.load).not.toHaveBeenCalled();
    const gone = graph();
    const loop = music(true, gone);
    loop.dispose();
    loop.start();
    expect(gone.load).not.toHaveBeenCalled();
  });

  it("does nothing at all where there is no audio", () => {
    const loop = new MiningMusic(true);
    expect(() => { loop.start(); loop.setAwake(false); loop.setAwake(true); }).not.toThrow();
    expect(() => loop.setEnabled(false)).not.toThrow();
    expect(() => loop.dispose()).not.toThrow();
  });

  it("remembers the setting, and defaults to on where nothing is stored", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value) });
    expect(readMiningMusic()).toBe(true);
    writeMiningMusic(false); expect(readMiningMusic()).toBe(false);
    writeMiningMusic(true); expect(readMiningMusic()).toBe(true);
    // Storage a browser has blocked leaves the music on and throws nothing.
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); } });
    expect(readMiningMusic()).toBe(true);
    expect(() => writeMiningMusic(false)).not.toThrow();
  });
});
