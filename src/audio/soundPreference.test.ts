import { describe, expect, it } from "vitest";
import { readSoundPreference, writeSoundPreference } from "./soundPreference";

function fakeStorage(initial: Record<string, string> = {}) {
  const held = new Map(Object.entries(initial));
  return {
    held,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => { held.set(key, value); },
  };
}

describe("remembering whether sound is wanted", () => {
  it("is on until it is turned off", () => {
    const storage = fakeStorage();

    expect(readSoundPreference(storage)).toBe(true);

    writeSoundPreference(false, storage);

    expect(readSoundPreference(storage)).toBe(false);

    writeSoundPreference(true, storage);

    expect(readSoundPreference(storage)).toBe(true);
  });

  it("ignores a value it did not write", () => {
    expect(readSoundPreference(fakeStorage({ "jelly-lab.sound": "maybe" }))).toBe(true);
  });

  it("says yes rather than throwing when storage is refused", () => {
    const refusing = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    };

    expect(readSoundPreference(refusing)).toBe(true);
    expect(() => writeSoundPreference(false, refusing)).not.toThrow();
  });
});
