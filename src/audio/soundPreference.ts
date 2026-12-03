const KEY = "jelly-lab.sound";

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
