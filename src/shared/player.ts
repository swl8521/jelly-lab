/**
 * 아이디 하나로 본인을 밝히는 개인 기록의, 화면에 쓰이는 부분.
 *
 * The checks here are the same ones the server makes (`server/players.mjs`),
 * kept apart so a page can tell somebody their id is too short before it
 * asks the room. The server is the one that decides; this is only so the
 * answer is quick and the message is a sentence rather than a 400.
 *
 * It is plain functions in `src/shared` rather than part of the viewer
 * because the tests run in node, with no DOM to render a panel into.
 */

/** What the room remembers about one player. */
export interface PlayerRecord {
  id: string;
  name: string;
  firstSeen: number;
  lastSeen: number;
  visits: number;
  seconds: number;
  tunes: number;
  morsels: number;
  rooms: number;
  at: { x: number; y: number; z: number } | null;
  code: string | null;
  /** The colour their jelly is painted, so it is the same tomorrow. */
  color: number | null;
  /** Jelly, or the flowing blob. */
  form: "jelly" | "blob";
  /** How many times this player has played each tune, by its name. */
  played: Record<string, number>;
  /** Tunes they said they like. Counted across everybody. */
  liked: string[];
  /** Tunes they keep to hand. Theirs alone; nobody is counting. */
  starred: string[];
}

/** 아이디 규칙을 사람이 읽는 말로. */
export const ID_RULE = "영문·숫자 2~24자, - 와 _ 도 쓸 수 있어요";

const ID_SHAPE = /^[a-z0-9][a-z0-9_-]{1,23}$/;

/** How long a nickname may be, counted the way a person counts letters. */
export const NAME_MOST = 16;

/** The id as the room will store it, or null if it is not one. */
export function tidyId(value: string): string | null {
  const id = value.trim().toLowerCase();

  return ID_SHAPE.test(id) ? id : null;
}

/** The nickname as the room will store it, or null if it is not one. */
export function tidyName(value: string): string | null {
  const name = value.trim();
  if (name.length === 0) return null;

  const letters = [...name];

  return letters.length > NAME_MOST ? letters.slice(0, NAME_MOST).join("") : name;
}

/** Whatever came back from `/api/shared/me`, as a record or nothing. */
export function readPlayer(value: unknown): PlayerRecord | null {
  if (typeof value !== "object" || value === null) return null;

  const row = value as Record<string, unknown>;
  const id = typeof row.id === "string" ? tidyId(row.id) : null;
  if (id === null) return null;

  const count = (one: unknown) => (typeof one === "number" && Number.isFinite(one)
    ? Math.max(0, Math.round(one))
    : 0);

  const tunes = (one: unknown): string[] => (Array.isArray(one)
    ? one.filter((name): name is string => typeof name === "string" && name.length > 0)
    : []);

  const played: Record<string, number> = {};
  if (row.played && typeof row.played === "object") {
    for (const [name, times] of Object.entries(row.played as Record<string, unknown>)) {
      const count = typeof times === "number" && Number.isFinite(times) ? Math.round(times) : 0;
      if (count > 0) played[name] = count;
    }
  }

  const place = row.at as { x?: unknown; y?: unknown; z?: unknown } | null | undefined;
  const at = place
    && typeof place.x === "number" && typeof place.y === "number" && typeof place.z === "number"
    ? { x: place.x, y: place.y, z: place.z }
    : null;

  return {
    id,
    name: typeof row.name === "string" && row.name.trim().length > 0 ? row.name : id,
    firstSeen: count(row.firstSeen),
    lastSeen: count(row.lastSeen),
    visits: count(row.visits),
    seconds: count(row.seconds),
    tunes: count(row.tunes),
    morsels: count(row.morsels),
    rooms: count(row.rooms),
    at,
    code: typeof row.code === "string" && /^[A-Z0-9]{5}$/.test(row.code) ? row.code : null,
    color: typeof row.color === "number" && Number.isInteger(row.color)
      && row.color >= 0 && row.color <= 0xffffff
      ? row.color
      : null,
    form: row.form === "blob" ? "blob" : "jelly",
    played,
    liked: tunes(row.liked),
    starred: tunes(row.starred),
  };
}

/** How many players like each tune, as it arrives beside the record. */
export function readLikes(value: unknown): Record<string, number> {
  if (typeof value !== "object" || value === null) return {};

  const likes: Record<string, number> = {};
  for (const [name, count] of Object.entries(value as Record<string, unknown>)) {
    if (typeof count !== "number" || !Number.isFinite(count) || count <= 0) continue;
    likes[name] = Math.round(count);
  }

  return likes;
}

/**
 * 접속 시간을 사람이 읽는 말로.
 *
 * Minutes until there is an hour of it, and then hours and minutes: a
 * player who has been here twenty minutes is told twenty minutes, not
 * `0:20:00`.
 */
export function spellSpan(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  if (whole < 60) return `${whole}초`;

  const minutes = Math.floor(whole / 60);
  if (minutes < 60) return `${minutes}분`;

  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  return rest === 0 ? `${hours}시간` : `${hours}시간 ${rest}분`;
}

/** 날짜를 사람이 읽는 말로. 0은 아직 기록이 없다는 뜻이다. */
export function spellDay(at: number): string {
  if (at <= 0) return "-";

  const when = new Date(at);

  return `${when.getFullYear()}. ${when.getMonth() + 1}. ${when.getDate()}.`;
}

/**
 * 기록 패널에 들어가는 줄들.
 *
 * In the order somebody reads them: what they did, then how long they have
 * been doing it. The last place is left out - it is where their jelly is
 * standing, which they can see - but the room code is in, because that is
 * what the visited list and the travel field speak in.
 */
export function playerLines(player: PlayerRecord): { label: string; value: string }[] {
  return [
    { label: "연주한 곡", value: `${player.tunes}곡` },
    // 먹이가 아니라 음표를 모은다 - 먹이는 울리는 음 하나이고,
    // 모인 것은 그 음들이다(사용자 요청).
    { label: "수집한 음표", value: `${player.morsels}개` },
    { label: "다녀온 방", value: `${player.rooms}곳` },
    { label: "접속 시간", value: spellSpan(player.seconds) },
    { label: "접속 횟수", value: `${player.visits}번` },
    { label: "좋아한 곡", value: `${player.liked.length}곡` },
    { label: "즐겨찾기", value: `${player.starred.length}곡` },
    { label: "처음 온 날", value: spellDay(player.firstSeen) },
    { label: "마지막 위치", value: player.code ? `#${player.code}` : "-" },
  ];
}
