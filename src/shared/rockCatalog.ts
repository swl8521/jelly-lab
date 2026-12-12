export const ROCK_KINDS = [
  { id: "basalt", name: "현무암", color: "#626873", shape: [1.1, 0.7, 1], description: "달의 바다를 이루는 화산암을 모티브로 한 표본." },
  { id: "anorthosite", name: "사장암", color: "#d6d1be", shape: [0.7, 1.3, 0.8], description: "밝은 달 고지대 암석을 모티브로 한 표본." },
  { id: "breccia", name: "충돌 각력암", color: "#a18a77", shape: [1.25, 1, 0.8], description: "여러 암석 조각이 모인 충돌 각력암을 모티브로 한 표본." },
  { id: "glass", name: "화산 유리", color: "#bb7845", shape: [0.65, 1.5, 0.65], description: "달의 화산 유리 입자를 크게 표현한 표본." },
] as const;
export const ROCK_RARITIES = [
  { id: "common", name: "일반", color: "#777a82" },
  { id: "rare", name: "희귀", color: "#ac80e6" },
  { id: "hero", name: "영웅", color: "#e2603f" },
  { id: "legendary", name: "전설", color: "#edc56a" },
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
/** Stable per-rock roll: 0.01% legendary, 0.5% hero, 5% rare, 94.49% common. */
export function specimenAt(key: string, index: number, count: number): RockSpecimen {
  const kind = ROCK_KINDS[hash(`${key}/${index}:kind`) % ROCK_KINDS.length].id;
  void count;
  const roll = hash(`${key}/${index}:rarity:v2`) / 4294967296;
  const rarity = rarityAt(roll);
  return { kind, rarity, id: `${kind}:${rarity}` };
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
export function specimenAppearance(specimen: RockSpecimen) {
  const kind = ROCK_KINDS.find(kind => kind.id === specimen.kind)!;
  const rarity = ROCK_RARITIES.find(rarity => rarity.id === specimen.rarity)!;
  return { kind, rarity, color: specimen.rarity === "common" ? kind.color : rarity.color };
}

export function rarityAt(roll: number): RockRarity {
  return roll < 0.0001 ? "legendary" : roll < 0.0051 ? "hero" : roll < 0.0551 ? "rare" : "common";
}
