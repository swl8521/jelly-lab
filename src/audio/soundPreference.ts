const KEY = "jelly-lab.sound";
const NOTE_KEY = "jelly-lab.sound.notes";

/**
 * Whether deformation sound is wanted, remembered between visits.
 * On by default, audible only after the browser unlocks audio. Storage can throw in private
 * windows, which is a reason to shrug rather than to break the page.
 */
export function readSoundPreference(storage?: Pick<Storage, "getItem">): boolean {
  const store = storage ?? safeStorage();

  try {
    return store?.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function writeSoundPreference(
  enabled: boolean,
  storage?: Pick<Storage, "setItem">,
): void {
  const store = storage ?? safeStorage();

  try {
    store?.setItem(KEY, enabled ? "on" : "off");
  } catch {
    // Nothing to remember it with. The page still works for this visit.
  }
}

function safeStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Whether the morsels' piano notes are wanted, remembered between visits.
 *
 * Kept apart from the deformation sound and stored under its own name. They
 * are two different noises for two different reasons - one is the jelly
 * itself wobbling, the other is a note sounded for something eaten - and
 * wanting one is no reason to want the other. On by default, like the first.
 *
 * Nothing is read across from the older setting on purpose: somebody who
 * turned the jelly quiet months ago did not thereby decide anything about a
 * sound that did not exist yet.
 */
export function readNotePreference(storage?: Pick<Storage, "getItem">): boolean {
  const store = storage ?? safeStorage();

  try {
    return store?.getItem(NOTE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function writeNotePreference(
  enabled: boolean,
  storage?: Pick<Storage, "setItem">,
): void {
  const store = storage ?? safeStorage();

  try {
    store?.setItem(NOTE_KEY, enabled ? "on" : "off");
  } catch {
    // Nothing to remember it with. The page still works for this visit.
  }
}
