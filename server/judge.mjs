import { createHmac, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { eventSeedOf, isRockId, kindOf } from "./rockGrade.mjs";

/**
 * What a rock turns out to be - worked out here, and nowhere a browser can see.
 *
 * Until 2026-12-14 the page could answer this itself: both sides rolled the
 * same FNV hash over the rock's id (`src/shared/rockCatalog.ts`), so "the lab
 * is analysing it" was a wait in front of an answer the browser already had.
 * Anybody who opened the console could read the whole Moon and mine only the
 * rocks worth mining.
 *
 * So the roll is a **keyed hash** now. The key is in a file beside the other
 * records and in no build, no bundle and no repository, which is the one
 * thing that makes the wait real: the page cannot work out a grade, and the
 * server will not say what one is until the analysis is over.
 *
 * **The key is the Moon.** Change it and every rock on the Moon becomes
 * something else - the catalog anybody has filled in stops matching the
 * ground, and a rare rock somebody is holding was never rare. Lose it and
 * the same thing happens, with nobody having chosen it. `data/judge.json` is
 * a backup item, and `server/SELF_HOSTING.md` says so.
 */

/** Rolls below this are rare, hero or legendary; above it, plain material. */
export const PRIZED_BELOW = 0.0551;
const LEGENDARY_BELOW = 0.0001;
const HERO_BELOW = 0.0051;

/** What one rock of each grade is worth on the ranking board. */
export const SCORE_VALUE = { common: 0, rare: 1, hero: 5, legendary: 100 };

/**
 * The judge, with its key.
 *
 * `file` is where the key lives. Without a file and without a secret the key
 * is this process's own and the Moon is a different Moon after every
 * restart, so that case says so out loud: it is for tests, and a server that
 * ends up there is a server wired wrong. `server/start.mjs` makes the one
 * every register shares.
 */
export function createJudge(options = {}) {
  const file = options.file ? resolve(options.file) : null;
  let secret = options.secret ?? process.env.JELLY_JUDGE_SECRET ?? "";

  if (!secret && file) {
    try {
      const read = JSON.parse(readFileSync(file, "utf8"));
      if (typeof read?.secret === "string" && read.secret.length >= 32) secret = read.secret;
    } catch {
      // Nothing written yet: the Moon is about to be decided for the first time.
    }
  }

  if (!secret) {
    secret = randomBytes(32).toString("hex");
    if (!file) console.warn("judge: 판정 키가 이 프로세스에만 있습니다 — 다시 켜면 모든 돌의 등급이 바뀝니다");
    if (file) {
      try {
        mkdirSync(dirname(file), { recursive: true });
        const temp = `${file}.${process.pid}.tmp`;
        writeFileSync(temp, JSON.stringify({ made: Date.now(), secret }), "utf8");
        renameSync(temp, file);
      } catch (trouble) {
        // Carrying on would hand out grades that vanish at the next restart.
        throw new Error(`judge: 판정 키를 저장하지 못했습니다 (${file})`, { cause: trouble });
      }
    }
  }

  /**
   * The roll a rock's id stands for, from 0 to 1.
   *
   * The first four bytes of the keyed hash. The same id always rolls the
   * same way, so a rock is the same rock for ever - and no number of rolls
   * says anything about the key.
   */
  function rollOf(id) {
    return createHmac("sha256", secret).update(`rarity\n${id}`).digest().readUInt32BE(0) / 4294967296;
  }

  /**
   * What grade a rock id stands for.
   *
   * An event pile is rare throughout, which is the one grade this does not
   * keep to itself: a pile is announced to everybody as it drops. Anything
   * that is not a rock id at all is common, which is also how a client
   * sending nonsense is answered - with a no, not an error.
   */
  function gradeOf(id) {
    if (!isRockId(id)) return "common";
    if (eventSeedOf(id) !== null) return "rare";
    const roll = rollOf(id);
    if (roll < LEGENDARY_BELOW) return "legendary";
    if (roll < HERO_BELOW) return "hero";
    return roll < PRIZED_BELOW ? "rare" : "common";
  }

  return {
    gradeOf,
    rollOf,
    /** Whether a rock is one the room shares: rare and above. */
    isPrized: id => gradeOf(id) !== "common",
    /** What these rocks are worth to a country. */
    worthOf(ids) {
      let worth = 0;
      for (const id of Array.isArray(ids) ? ids : []) worth += SCORE_VALUE[gradeOf(id)];
      return worth;
    },
    /** The catalog row a rock belongs to: `kind:grade`, or null for a bad id. */
    specimenOf(id) {
      const kind = kindOf(id);
      return kind ? `${kind}:${gradeOf(id)}` : null;
    },
  };
}
