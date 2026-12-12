/**
 * Which language the page speaks.
 *
 * Korean is the home language and English is the one everybody else is most
 * likely to read, so those are the two. Nobody is asked: the browser already
 * says what it wants, and a player who disagrees changes it in the panel,
 * which is remembered from then on.
 */
export const LANGS = ["ko", "en"] as const;
export type Lang = typeof LANGS[number];

/** Where this browser remembers the language it was switched to. */
export const LANG_KEY = "jelly-lab.lang.v1";

/** What the switch calls each language - in that language, never translated. */
export const LANG_NAMES: Record<Lang, string> = { ko: "한국어", en: "English" };

/** A phrase in both languages: the shape every name and description takes. */
export interface Text { ko: string; en: string }

/** One language out of a phrase. */
export function pick(text: Text, lang: Lang): string {
  return text[lang];
}

/** Whether a value is one of the languages the page speaks. */
export function isLang(value: unknown): value is Lang {
  return typeof value === "string" && (LANGS as readonly string[]).includes(value);
}

/**
 * The language to start in: what this browser was switched to before, else
 * what the browser itself asks for, else Korean.
 *
 * Only the first tag is weighed, and only its language part: `ko-KR` and `ko`
 * are the same wish. Anything that is not Korean is served English, which is
 * the one of the two more likely to be readable.
 */
export function readLang(stored: string | null, wanted: readonly string[] = []): Lang {
  if (isLang(stored)) return stored;
  for (const tag of wanted) {
    const base = String(tag).toLowerCase().split("-")[0];
    if (base === "ko") return "ko";
    if (base) return "en";
  }
  return "ko";
}

/** The language this browser asks for, as the browser itself reports it. */
export function browserLangs(): readonly string[] {
  if (typeof navigator === "undefined") return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language].filter(Boolean);
}

/** The language to start in, read from this browser. */
export function startLang(): Lang {
  try { return readLang(localStorage.getItem(LANG_KEY), browserLangs()); }
  catch { return readLang(null, browserLangs()); }
}

/** Remembers a switch, and tells the document so screen readers follow. */
export function writeLang(lang: Lang) {
  try { localStorage.setItem(LANG_KEY, lang); } catch { /* 저장이 안 되면 이번 방문만 적용된다 */ }
  if (typeof document !== "undefined") document.documentElement.lang = lang;
}
