import { pick, type Lang } from "./language";
/**
 * The four kinds of rock and the four grades, in both languages.
 *
 * `name` and `description` are phrases rather than strings because the page
 * speaks Korean and English (`src/shared/language.ts`); `kindName`,
 * `rarityName` and `kindAbout` below are how the screen asks for one.
 */
export const ROCK_KINDS = [
  { id: "basalt", name: { ko: "현무암", en: "Basalt" }, color: "#626873", shape: [1.1, 0.7, 1],
    description: {
      ko: "달의 바다를 이루는 화산암을 모티브로 한 표본.",
      en: "A specimen after the volcanic rock the lunar maria are made of.",
    } },
  { id: "anorthosite", name: { ko: "사장암", en: "Anorthosite" }, color: "#d6d1be", shape: [0.7, 1.3, 0.8],
    description: {
      ko: "밝은 달 고지대 암석을 모티브로 한 표본.",
      en: "A specimen after the pale rock of the lunar highlands.",
    } },
  { id: "breccia", name: { ko: "충돌 각력암", en: "Impact breccia" }, color: "#a18a77", shape: [1.25, 1, 0.8],
    description: {
      ko: "여러 암석 조각이 모인 충돌 각력암을 모티브로 한 표본.",
      en: "A specimen after impact breccia, many broken rocks welded into one.",
    } },
  { id: "glass", name: { ko: "화산 유리", en: "Volcanic glass" }, color: "#bb7845", shape: [0.65, 1.5, 0.65],
    description: {
      ko: "달의 화산 유리 입자를 크게 표현한 표본.",
      en: "A specimen that writes a grain of lunar volcanic glass large.",
    } },
] as const;
export const ROCK_RARITIES = [
  { id: "common", name: { ko: "일반", en: "Common" }, color: "#777a82" },
  { id: "rare", name: { ko: "희귀", en: "Rare" }, color: "#ac80e6" },
  { id: "hero", name: { ko: "영웅", en: "Hero" }, color: "#e2603f" },
  { id: "legendary", name: { ko: "전설", en: "Legendary" }, color: "#edc56a" },
] as const;
export type RockKind = typeof ROCK_KINDS[number]["id"];
export type RockRarity = typeof ROCK_RARITIES[number]["id"];
export type SpecimenId = `${RockKind}:${RockRarity}`;
export type RockCollection = Partial<Record<SpecimenId, number>>;
export interface RockSpecimen { kind: RockKind; rarity: RockRarity; id: SpecimenId }
export const SPECIMENS = ROCK_KINDS.flatMap(kind => ROCK_RARITIES.map(rarity => ({
  id: `${kind.id}:${rarity.id}` as SpecimenId, kind, rarity,
})));
function hash(text: string): number {
  let value = 2166136261;
  for (const letter of text) value = Math.imul(value ^ letter.charCodeAt(0), 16777619) >>> 0;
  return value;
}
/**
 * Which of the four kinds a rock in the ground is.
 *
 * The kind and **only** the kind. What grade it is was worked out here too
 * until 2026-12-14, from the same hash, which meant the answer the analysis
 * lab makes a player wait for was in the bundle all along: a console and one
 * line of code read the whole Moon. The grade is the server's now, keyed
 * (`server/judge.mjs`), and nothing on this side can tell a legendary rock
 * from a lump of basalt until the lab says.
 *
 * A kind is not worth anything, so it can stay: it is a name for the shape
 * in the catalog, and the ground is one grey shape whatever it holds.
 */
export function kindAt(key: string, index: number): RockKind {
  return ROCK_KINDS[hash(`${key}/${index}:kind`) % ROCK_KINDS.length].id;
}
/**
 * The grades whose four kinds have all been found.
 *
 * A record, not a holding: a specimen turned into shards is still discovered,
 * so a finished row stays finished. That is what makes the reward a reason to
 * look for the fourth kind rather than a reason to hoard.
 */
export function wholeGrades(collection: RockCollection): RockRarity[] {
  return ROCK_RARITIES.filter(rarity =>
    ROCK_KINDS.every(kind => (collection[`${kind.id}:${rarity.id}`] ?? 0) > 0)).map(rarity => rarity.id);
}

export function readRockCollection(value: unknown): RockCollection {
  if (!value || typeof value !== "object") return {};
  const result: RockCollection = {};
  for (const specimen of SPECIMENS) {
    const count = (value as Record<string, unknown>)[specimen.id];
    if (typeof count === "number" && Number.isSafeInteger(count) && count > 0) result[specimen.id] = count;
  }
  return result;
}
/**
 * How a rock looks while it is still in the ground.
 *
 * Every one of them, the same: one shape, one dusty grey (2026-12-14 사용자
 * 기획). A rock used to wear its kind's colour and its grade's glow, so the
 * screen answered the question before the work did - a player read the
 * ground and pressed only the purple ones. Now what it is comes out of the
 * analysis and nowhere else, and the ground is a field of grey lumps that
 * all look worth the same.
 *
 * The size and the turn of each rock still vary, because those are rolled
 * from the place rather than from the grade: they say nothing.
 *
 * The grey is **paler than the ground** on purpose (2026-12-14 사용자 보고):
 * a rock the colour of the dust it stands in is a rock nobody can see.
 */
export const UNSEEN_SHAPE = [1, 0.85, 1.05] as const;
export const UNSEEN_COLOR = "#d9d3c9";

/**
 * How a specimen is drawn **in the catalog**, where it is already known.
 *
 * Not in the ground: a rock standing in the ground wears `UNSEEN_COLOR` and
 * nothing else, because its grade is not known to this browser at all.
 */
export function specimenAppearance(specimen: RockSpecimen) {
  const kind = ROCK_KINDS.find(kind => kind.id === specimen.kind)!;
  const rarity = ROCK_RARITIES.find(rarity => rarity.id === specimen.rarity)!;
  return { kind, rarity, color: specimen.rarity === "common" ? kind.color : rarity.color };
}

/** What to call a kind of rock on screen. */
export function kindName(kind: RockKind, lang: Lang): string {
  return pick(ROCK_KINDS.find(one => one.id === kind)!.name, lang);
}

/** What to call a grade on screen. */
export function rarityName(rarity: RockRarity, lang: Lang): string {
  return pick(ROCK_RARITIES.find(one => one.id === rarity)!.name, lang);
}

/** What a kind of rock says about itself in the collection. */
export function kindAbout(kind: RockKind, lang: Lang): string {
  return pick(ROCK_KINDS.find(one => one.id === kind)!.description, lang);
}

