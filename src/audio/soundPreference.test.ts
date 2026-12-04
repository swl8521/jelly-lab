import { describe, expect, it } from "vitest";
import {
  readNotePreference, readSoundPreference, writeNotePreference, writeSoundPreference,
} from "./soundPreference";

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

describe("remembering whether the morsels' notes are wanted", () => {
  it("is on until it is turned off", () => {
    const storage = fakeStorage();

    expect(readNotePreference(storage)).toBe(true);

    writeNotePreference(false, storage);
    expect(readNotePreference(storage)).toBe(false);

    writeNotePreference(true, storage);
    expect(readNotePreference(storage)).toBe(true);
  });

  it("is a different switch from the jelly's own sound", () => {
    // Two noises for two reasons: the jelly wobbling, and a note sounded for
    // something eaten. Turning one off must not touch the other.
    const storage = fakeStorage();

    writeSoundPreference(false, storage);

    expect(readSoundPreference(storage)).toBe(false);
    expect(readNotePreference(storage)).toBe(true);

    writeNotePreference(false, storage);
    writeSoundPreference(true, storage);

    expect(readSoundPreference(storage)).toBe(true);
    expect(readNotePreference(storage)).toBe(false);
  });

  it("does not read anything across from the older setting", () => {
    // Somebody who turned the jelly quiet months ago decided nothing about a
    // sound that did not exist then.
    const storage = fakeStorage({ "jelly-lab.sound": "off" });

    expect(readNotePreference(storage)).toBe(true);
  });

  it("shrugs when there is nowhere to remember it", () => {
    const broken = {
      getItem() { throw new Error("no storage"); },
      setItem() { throw new Error("no storage"); },
    };

    expect(readNotePreference(broken)).toBe(true);
    expect(() => writeNotePreference(false, broken)).not.toThrow();
  });
});
