import { describe, expect, it, vi } from "vitest";
import { MiningMusic, readMiningMusic, writeMiningMusic } from "./MiningMusic";

// There is no Audio in the test environment, which is the point: a page that
// cannot play music still has to run.
describe("the background loop", () => {
  it("does nothing at all where there is no audio", () => {
    const music = new MiningMusic(true);
    expect(() => { music.start(); music.setAwake(false); music.setAwake(true); }).not.toThrow();
    expect(() => music.setEnabled(false)).not.toThrow();
    expect(() => music.dispose()).not.toThrow();
  });

  it("stays quiet once disposed, even if something asks it to play", () => {
    const music = new MiningMusic(true);
    music.dispose();
    expect(() => music.start()).not.toThrow();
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
