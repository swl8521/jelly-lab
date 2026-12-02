const KEY = "jelly-lab.sound";

/**
 * Whether the touch sound is wanted, remembered between visits.
 *
 * On by default: the sound only ever answers a touch, so it cannot surprise
 * anyone who has not reached for a jelly. Storage can throw in private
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
