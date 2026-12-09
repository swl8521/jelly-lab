import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { SceneManager } from "../engine/SceneManager";
import type { AwakeningView } from "../objects/AwakeningTrial";
import { SEED_REWARDS, SEED_CHAPTER_KEY, readConquestBook } from "../shared/awakening";
import { MineralInventory } from "./MineralInventory";
import { MINERAL_INVENTORY_EVENT, readMineralInventory } from "../shared/lunarMinerals";
import "./awakening.css";
import { IDLE_MS, type JellyForm, type SharedSnapshot } from "../shared/SharedWorld";
import { hasLeftRoom } from "../shared/partition";
import { viewToReport } from "../shared/cameraFollow";
import { connectShared, type ConnectionStatus } from "../shared/sharedTransport";
import { CloseIcon } from "./CloseIcon";
import { TestModeMenu } from "./TestModeMenu";
import { viewOfLaid } from "../shared/testView";
import type { TestView } from "../shared/testView";
import { JellyColorMenu } from "./JellyColorMenu";
import { readNotePreference, writeNotePreference } from "../audio/soundPreference";
import {
  type JellyShape, readShapePreference, writeShapePreference,
} from "../objects/jellyShape";
import "../App.css";
import { notesEaten } from "../shared/eaten";
import { MAP_CREDIT } from "../world/moon";
import { useButtonClicks } from "./useButtonClicks";
import { jellyAppearanceOf } from "../objects/Jelly";
import {
  ID_RULE, NAME_MOST, playerLines, readLikes, readPlayer, tidyId, tidyName,
  type PlayerRecord,
} from "../shared/player";

/**
 * Nothing played, nothing marked.
 *
 * Shared constants rather than `{}` and `[]` written in the markup: the
 * menu is memoised, and a fresh empty object every render would be a new
 * prop every render.
 */
const EMPTY_PLAYED: Record<string, number> = {};
const EMPTY_TUNES: readonly string[] = [];
const AWAKENING_TRIAL = new URLSearchParams(window.location.search).get("awaken") === "1";

/** Where the browser keeps this player's id between visits. */
const ID_KEPT = "jelly-player-id";

/**
 * Where it remembers that somebody chose to play without one.
 *
 * So the arrival question is asked once rather than at every visit. The
 * rail's card is still there for a guest who changes their mind.
 */
const GUEST_KEPT = "jelly-player-guest";

/** How many rooms one page of the visited list holds. */
/**
 * Sets speed or size, anywhere in the range the room allows.
 *
 * Both used to be bought with coins and dialled only as far as what had
 * been bought. Nothing is earned or spent now (the user's decision), so
 * this is the whole of it: a tune is played by walking it at the right
 * pace, and the pace is the player's to pick.
 */
async function dial(
  what: "size" | "speed" | "form",
  to: number | JellyForm,
  said: (message: string) => void,
): Promise<void> {
  said("");
  sentAt.when = Date.now();
  try {
    const response = await fetch("/api/shared/dial", {
      method: "POST",
      headers: { "x-jelly-action": "dial", "content-type": "application/json" },
      body: JSON.stringify({ what, to }),
    });
    if (!response.ok) said("지금은 조절할 수 없어요.");
  } catch { said("서버에 연결할 수 없습니다."); }
}

const VISITED_PAGE = 20;

/**
 * One page of the rooms this client has been in, or null if it did not read.
 *
 * Everything in it is checked: a code the panel draws has to be a code, and
 * a time it prints has to be a time.
 */
async function fetchVisited(from: number, count: number): Promise<{
  rooms: { code: string; at: number }[];
  total: number;
} | null> {
  try {
    const response = await fetch(`/api/shared/visited?from=${from}&count=${count}`);
    if (!response.ok) return null;

    const value: unknown = await response.json();
    if (typeof value !== "object" || value === null) return null;

    const page = value as { rooms?: unknown; total?: unknown };
    if (!Array.isArray(page.rooms) || typeof page.total !== "number") return null;

    const rooms: { code: string; at: number }[] = [];
    for (const room of page.rooms as { code?: unknown; at?: unknown }[]) {
      if (typeof room?.code !== "string" || !/^[A-Z0-9]{5}$/.test(room.code)) continue;
      if (typeof room.at !== "number" || !Number.isFinite(room.at)) continue;
      rooms.push({ code: room.code, at: room.at });
    }

    return { rooms, total: page.total };
  } catch { return null; }
}

/** When somebody was last in a room, as a person reads a clock. */
function whenOf(at: number): string {
  const when = new Date(at);
  const clock = `${`${when.getHours()}`.padStart(2, "0")}:${`${when.getMinutes()}`.padStart(2, "0")}`;
  const today = new Date();
  const sameDay = when.getFullYear() === today.getFullYear()
    && when.getMonth() === today.getMonth()
    && when.getDate() === today.getDate();

  // The date only when it was not today: most of the list is today.
  return sameDay ? clock : `${when.getMonth() + 1}/${when.getDate()} ${clock}`;
}

/**
 * The log of rooms this client has been in, a page at a time.
 *
 * Its own component because what it does with a room is its caller's
 * business: it draws rows and asks to be taken somewhere, and the panel
 * decides whether that costs coins.
 */
/**
 * 방 코드를 적어 그 방으로 가는 칸.
 *
 * A code is how one player tells another where they are, so typing one in
 * is how you go and see (the user asked for it). Five letters and digits,
 * upper case as the floor writes them, and the room has to exist - nobody
 * is sent to a part of the Moon no one has ever looked at.
 */
const GoByCode = memo(function GoByCode({ canGo, here, onGo }: {
  canGo: boolean;
  here: string | undefined;
  onGo: (code: string) => void;
}) {
  const [typed, setTyped] = useState("");
  const code = typed.trim().toUpperCase();
  const ready = /^[A-Z0-9]{5}$/.test(code) && code !== here;

  return (
    <form
      className="visited-find"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canGo || !ready) return;
        onGo(code);
        setTyped("");
      }}
    >
      <label className="visited-find-field">
        <span aria-hidden="true">#</span>
        <input
          type="text"
          value={typed}
          maxLength={5}
          autoComplete="off"
          spellCheck={false}
          placeholder="방 코드"
          aria-label="방 코드로 가기"
          onChange={(event) => setTyped(event.target.value)}
        />
      </label>
      <button type="submit" className="visited-find-go" disabled={!canGo || !ready}>
        이동
      </button>
    </form>
  );
});

const VisitedRooms = memo(function VisitedRooms(
  { rooms, total, page, here, canGo, open, onPage, onGo, onClose }: {
    rooms: { code: string; at: number }[];
    total: number;
    page: number;
    /** The room this client is in now, which is not somewhere to travel to. */
    here: string | undefined;
    canGo: boolean;
    /** Whether it is on screen, which on a narrow screen is a choice. */
    open: boolean;
    onPage: (page: number) => void;
    onGo: (code: string) => void;
    onClose: () => void;
  },
) {
  const pages = Math.max(1, Math.ceil(total / VISITED_PAGE));

  return <aside
    className={`visited-panel${open ? " is-open" : ""}`}
    aria-label="방문기록"
  >
    {/* One way out at a time: the icon that opens the log is put away
        while the log is up, and this takes its place. The two stood in the
        same corner - the icon is fixed at the top right and the panel
        starts two pixels under it - so with both there they overlapped. */}
    <div className="visited-heading">
      <h2>방문기록 {total}곳</h2>
      <button
        type="button"
        className="visited-close"
        onClick={onClose}
        aria-label="방문기록 닫기"
      >
        <CloseIcon />
      </button>
    </div>
    <GoByCode canGo={canGo} here={here} onGo={onGo} />
    {/* The column label, not a sentence about the buttons under it. It
        held the price until the trip became free; what is left is what the
        buttons do. */}
    <p className="visited-note">{total > 0 ? "바로이동" : "아직 다녀온 방이 없어요."}</p>
    <ol className="visited-list">
      {rooms.map((room) => (
        <li key={room.code}>
          <button
            type="button"
            className="visited-go"
            disabled={!canGo || room.code === here}
            onClick={() => onGo(room.code)}
          >
            <span className="visited-code">{room.code}</span>
            <time dateTime={new Date(room.at).toISOString()}>{whenOf(room.at)}</time>
          </button>
        </li>
      ))}
    </ol>
    {total > VISITED_PAGE && (
      <div className="visited-paging">
        <button type="button" disabled={page === 0} onClick={() => onPage(page - 1)}>
          이전
        </button>
        <span>{page + 1} / {pages}</span>
        <button type="button" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>
          다음
        </button>
      </div>
    )}
  </aside>;
});

/**
 * When this page last sent the room anything.
 *
 * The room lets go of a client that has been silent five minutes, and the
 * page counts the same five minutes so it can say so. Kept here rather than
 * in a ref because the handlers that stamp it have to be the same objects on
 * every render - a stick rebuilt with every snapshot is a stick that fights
 * the finger on it - and one page has one connection.
 */
const sentAt = { when: 0 };

/**
 * The handful of things the panel draws from a snapshot.
 *
 * Snapshots arrive tens of times a second and almost nothing in them
 * changes what is on the panel: the room's name, how many jellies are in
 * it, and what this client's own jelly is. Keeping the whole snapshot in
 * React state redrew the page with every message - the grip at the top of
 * the panel alone was rebuilt sixteen hundred times - so only this is kept,
 * and only when it is different from what was there.
 */
interface RoomView {
  code?: string;
  jellies: number;
  /** How many are in the whole world, this room included. */
  all: number;
  scaleLimit: number;
  /** How many jellies in this room are mine. */
  mine: number;
  /** My jelly's size, or zero while I have none. */
  myScale: number;
  /** The colour it was painted, if it was painted. */
  myPaint?: number;
}

/** Whether two of them would draw the same panel. */
function sameRoom(was: RoomView | null, now: RoomView): boolean {
  return was !== null
    && was.code === now.code
    && was.jellies === now.jellies
    && was.all === now.all
    && was.scaleLimit === now.scaleLimit
    && was.mine === now.mine
    && was.myScale === now.myScale
    && was.myPaint === now.myPaint;
}

/** What the panel draws of a snapshot, for the client with this number. */
function roomViewOf(snapshot: SharedSnapshot, owner: number | null): RoomView {
  let mine = 0;
  let myScale = 0;
  let myPaint: number | undefined;

  for (const body of snapshot.bodies) {
    if (owner === null || body.owner !== owner) continue;

    mine++;
    if (mine > 1) continue;
    myScale = body.scale;
    myPaint = body.color ?? undefined;
  }

  return {
    code: snapshot.code,
    jellies: snapshot.bodies.length,
    // A server from before the world count sends none, and then the world is
    // as much of it as this page can see.
    all: snapshot.all ?? snapshot.bodies.length,
    scaleLimit: snapshot.scaleLimit,
    mine,
    myScale,
    myPaint,
  };
}

/**
 * Jumps the jelly this client is moving.
 *
 * One request per press: the room refuses a jelly that is already in the
 * air, so holding it down would be asking to be told no every frame.
 *
 * Here rather than in the component because the space bar calls it and the
 * panel should not be rebuilt to hand it over.
 */
function jump(): void {
  sentAt.when = Date.now();
  void fetch("/api/shared/jump", {
    method: "POST",
    headers: { "x-jelly-action": "jump" },
  }).catch(() => { });
}

/**
 * The two dials: how fast, and how big.
 *
 * A slider rather than a button, because what it sets is a level and not an
 * event. There used to be a priced button over each one raising its top
 * end; now the whole range the room allows is open from the start, and
 * these are the only two controls in here.
 */
const Dials = memo(function Dials({
  speedSteps, speedUsing, size, sizeLimit, form, disabled, onSpeed, onSize, onForm,
}: {
  speedSteps: number;
  speedUsing: number;
  size: number;
  sizeLimit: number;
  form: JellyForm;
  disabled: boolean;
  onSpeed: (to: number) => void;
  onSize: (to: number) => void;
  onForm: (to: JellyForm) => void;
}) {
  const canSpeed = speedSteps > 0;
  const canSize = sizeLimit > 1.001;

  return (
    <div className="dials">
      {canSpeed && (
        <label className="dial">
          <span className="dial-what">속도</span>
          <input
            type="range"
            min={0}
            max={speedSteps}
            step={1}
            value={speedUsing}
            disabled={disabled}
            onChange={(event) => onSpeed(Number(event.target.value))}
          />
          <span className="dial-now">{speedUsing}/{speedSteps}</span>
        </label>
      )}
      {canSize && (
        <label className="dial">
          <span className="dial-what">크기</span>
          <input
            type="range"
            min={1}
            max={sizeLimit}
            step={0.05}
            value={Math.min(size, sizeLimit)}
            disabled={disabled}
            onChange={(event) => onSize(Number(event.target.value))}
          />
          <span className="dial-now">{size.toFixed(2)}배</span>
        </label>
      )}
      <div className="dial-forms">
        <span className="dial-what">몸</span>
        {([["젤리", "jelly"], ["물렁", "blob"]] as const).map(([label, option]) => (
          <button
            key={option}
            type="button"
            className={`dial-form${form === option ? " is-on" : ""}`}
            disabled={disabled}
            aria-pressed={form === option}
            onClick={() => onForm(option)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
});

/**
 * One button that is a picture rather than a word.
 *
 * Muting and finding your own jelly are both things every map and every
 * player on a phone already knows by its sign - a crossed-out speaker, a
 * crosshair - and a word for either one takes the width of a priced button
 * to say something the sign says at a glance. So these are square and
 * small, and they sit on the same floor as the tall ones: `align-items:
 * flex-end` on the bar lines their bottoms up rather than their middles,
 * which is what makes a row of unequal heights read as a row.
 *
 * The picture is not the whole label. `title` and `aria-label` carry the
 * words, for a pointer that hovers and for a reader that does not see.
 *
 * `on` tints the square for a switch that is holding something open or
 * turned on. A picture cannot say "켜짐" the way two lines of text could,
 * so the state is the colour - which is also what makes play mode fit in
 * the rail with the rest instead of standing alone as the one button made
 * of words.
 */
const IconButton = memo(function IconButton({ label, disabled, on, onPress, children }: {
  label: string;
  disabled: boolean;
  on?: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`icon-button${on ? " is-on" : ""}`}
      title={label}
      aria-label={label}
      aria-pressed={on}
      disabled={disabled}
      onClick={onPress}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">{children}</svg>
    </button>
  );
});

/** A speaker, with waves coming off it or a cross through it. */
const SoundIcon = memo(function SoundIcon({ on }: { on: boolean }) {
  return <>
    <path d="M4 9.5h3.2L11.5 6v12L7.2 14.5H4z" stroke="none" />
    {on
      ? <>
        <path d="M15 9.2a4 4 0 0 1 0 5.6" fill="none" strokeWidth="1.8" />
        <path d="M17.6 6.6a7.6 7.6 0 0 1 0 10.8" fill="none" strokeWidth="1.8" />
      </>
      : <path d="M15 9.5l5 5m0-5l-5 5" fill="none" strokeWidth="1.8" />}
  </>;
});

/** A box or a ball: what a jelly is drawn as. */
const ShapeIcon = memo(function ShapeIcon({ ball }: { ball: boolean }) {
  return ball
    ? <>
      <circle cx="12" cy="12" r="7.6" fill="none" strokeWidth="1.8" />
      <path d="M4.6 12a7.4 4 0 0 0 14.8 0a7.4 4 0 0 0-14.8 0" fill="none" strokeWidth="1.3" />
    </>
    : <>
      <path d="M5 8.2l7-3.4 7 3.4v7.6l-7 3.4-7-3.4z" fill="none" strokeWidth="1.8" />
      <path d="M5 8.2l7 3.4 7-3.4M12 11.6v7.6" fill="none" strokeWidth="1.3" />
    </>;
});

/** Two sliders: the size and speed dials. */
const DialsIcon = memo(function DialsIcon() {
  return <>
    <path d="M3.4 8.5h17M3.4 15.5h17" fill="none" strokeWidth="1.8" />
    <circle cx="9" cy="8.5" r="2.6" strokeWidth="1.8" />
    <circle cx="15" cy="15.5" r="2.6" strokeWidth="1.8" />
  </>;
});

/** A pair of quavers: the tune this lays. */
const PlayIcon = memo(function PlayIcon() {
  return <>
    <path d="M10 17.5V6l8-1.6v11" fill="none" strokeWidth="1.8" />
    <circle cx="7.4" cy="17.6" r="2.6" stroke="none" />
    <circle cx="15.4" cy="15.9" r="2.6" stroke="none" />
  </>;
});

/** A list with a clock hand: where this client has been. */
const HistoryIcon = memo(function HistoryIcon() {
  return <>
    <path d="M4 6.5h9M4 12h6M4 17.5h5" fill="none" strokeWidth="1.8" />
    <circle cx="17" cy="15" r="4.6" fill="none" strokeWidth="1.8" />
    <path d="M17 12.8V15l1.6 1.2" fill="none" strokeWidth="1.6" />
  </>;
});

/** A head and shoulders: whose records these are. */
const PersonIcon = memo(function PersonIcon() {
  return <>
    <circle cx="12" cy="8.2" r="3.6" fill="none" strokeWidth="1.8" />
    <path d="M4.8 20c0-3.8 3.2-6.2 7.2-6.2s7.2 2.4 7.2 6.2" fill="none" strokeWidth="1.8" />
  </>;
});

/**
 * 아이디를 정하고, 그 아이디의 기록을 보는 카드.
 *
 * An id and no password, which is what the user asked for: anybody who
 * types an id gets that id's records. The card says so rather than leaving
 * somebody to find it out, because the records are a tally of tunes and
 * minutes and the honest thing is to be plain about what it is worth.
 *
 * The browser keeps the id, so a player who comes back is themselves
 * without typing anything - the room's own cookie lasts a day, and a player
 * does not.
 */
const MeCard = memo(function MeCard({
  player, busy, onClaim, onRename, onDrop, onGuest,
}: {
  player: PlayerRecord | null;
  busy: boolean;
  onClaim: (id: string) => void;
  onRename: (name: string) => void;
  onDrop: () => void;
  /**
   * The way past the form without an id, where there is one.
   *
   * Only on arrival: the question is asked before a jelly is put down, so
   * there has to be an answer that means "not now". Inside the rail's card
   * there is nothing to skip - the room is already being played.
   */
  onGuest?: () => void;
}) {
  const [wanted, setWanted] = useState("");
  // The field starts at the name on record. It follows a change of player
  // by being remounted (the caller keys this on the id) rather than by an
  // effect that writes state: a box somebody is typing in must not be
  // rewritten under them every time the room reports the same name back.
  const [named, setNamed] = useState(player?.name ?? "");

  if (!player) {
    const ready = tidyId(wanted) !== null;

    return (
      <form
        className="me-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (ready && !busy) onClaim(wanted);
        }}
      >
        <label className="me-field">
          <span className="me-what">아이디</span>
          <input
            type="text"
            value={wanted}
            maxLength={24}
            autoComplete="off"
            spellCheck={false}
            placeholder="jelly01"
            onChange={(event) => setWanted(event.target.value)}
          />
        </label>
        <p className="me-rule">{ID_RULE}</p>
        <button type="submit" className="me-go" disabled={!ready || busy}>
          {onGuest ? "이 아이디로 시작" : "기록 시작"}
        </button>
        {onGuest && (
          <button type="button" className="me-drop" disabled={busy} onClick={onGuest}>
            아이디 없이 시작
          </button>
        )}
        <p className="me-note">
          비밀번호는 없어요. 같은 아이디를 적은 사람은 누구나 이 기록을 보게 되니,
          남이 맞히기 어려운 아이디를 쓰세요.
        </p>
      </form>
    );
  }

  const renamed = tidyName(named);
  const canRename = renamed !== null && renamed !== player.name;

  return (
    <div className="me-card">
      <p className="me-id">#{player.id}</p>
      <form
        className="me-field-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (canRename && !busy) onRename(named);
        }}
      >
        <label className="me-field">
          <span className="me-what">닉네임</span>
          <input
            type="text"
            value={named}
            maxLength={NAME_MOST}
            autoComplete="off"
            onChange={(event) => setNamed(event.target.value)}
          />
        </label>
        <button type="submit" className="me-go" disabled={!canRename || busy}>
          변경
        </button>
      </form>
      <dl className="me-lines">
        {playerLines(player).map((line) => (
          <div className="me-line" key={line.label}>
            <dt>{line.label}</dt>
            <dd>{line.value}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className="me-drop" onClick={onDrop} disabled={busy}>
        다른 아이디 쓰기
      </button>
    </div>
  );
});

/**
 * How the connection is doing comes from the transport, which also says which
 * one it is using.
 *
 * The badge takes its colour from the tone rather than from matching the
 * message, so rewording a message cannot quietly turn the light the wrong
 * colour. Waiting covers anything that recovers on its own; broken is for
 * what will not come back without help.
 */
export default function SharedViewer() {
  const [awakening, setAwakening] = useState<AwakeningView | null>(null);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const inventoryOpenRef = useRef(false);
  const [liveInventory, setLiveInventory] = useState(() => {
    try { return readConquestBook(localStorage.getItem(SEED_CHAPTER_KEY)).inventory; } catch { return {}; }
  });
  const container = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<ConnectionStatus>(
    { tone: "waiting", text: "연결 중", kind: "socket" },
  );
  const [room, setRoom] = useState<RoomView | null>(null);
  /**
   * Which owner number this client is, as the room counts them.
   *
   * Kept in state so the page redraws when it arrives. Nothing reads the
   * number itself any more - the jelly wears its own colour, and the panel
   * that printed a swatch of it is gone.
   */
  const [, setYou] = useState<number | null>(null);
  /** The same number, for the snapshot handler, which is set up once. */
  const owner = useRef<number | null>(null);
  /**
   * The last snapshot, to compare the next one against: that is how an eaten
   * morsel is told from one that went out of sight. See `shared/eaten`.
   */
  const heard = useRef<SharedSnapshot | null>(null);
  const [error, setError] = useState("");
  /**
   * The one thing the page says to somebody who has just arrived.
   *
   * There used to be a panel in the corner holding this, the buttons that
   * made and unmade a jelly, and a link out. The jelly is made on arrival
   * now and the buttons are gone with the panel, so what is left of it is
   * this: said once, when there is a jelly to say it about, and dismissed.
   */
  const [notice, setNotice] = useState<string | null>(null);
  /** Each of these is said once a visit, and `null` is "not yet said". */
  const said = useRef({ controls: false, crowd: false });
  const [notesOn, setNotesOn] = useState(readNotePreference);
  const [shape, setShape] = useState<JellyShape>(readShapePreference);
  /** Whether this room will lay out a test at all. Asked once. */
  const [notesTest, setNotesTest] = useState(false);
  /** Which test is laid out, or null for a room playing as usual. */
  const [testLaid, setTestLaid] = useState<string | null>(null);
  /** Whether what is laid was laid back to front. */
  const [testBack, setTestBack] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  /**
   * How the tune list was last being looked at: page, search, composer and
   * whether it was cut down to favourites. Null until it is first opened.
   *
   * Here rather than in the dialog because the dialog does not survive:
   * closing it takes it down, and so does anything more urgent taking the
   * middle of the screen (`popup`). Somebody who paged into the eighties,
   * closed the list to look at the floor, and opened it again was put back
   * at the top - except when a tune happened to be laid, which is why it
   * seemed to remember sometimes and not others.
   */
  const [testView, setTestView] = useState<TestView | null>(null);
  /**
   * Whether the camera keeps up with this player's own jelly.
   *
   * A ref beside the state because the loop that reports the view is set up
   * once and has to read the answer as it is now, not as it was when the page
   * loaded.
   */
  const scene = useRef<SceneManager | null>(null);
  const seedRoomReady = useRef(!AWAKENING_TRIAL);
  const seedRoomRequests = useRef<Promise<void>>(Promise.resolve());
  const [colorMenu, setColorMenu] = useState<{ x: number; y: number } | null>(null);
  /**
   * Whether the room has let go of this client for sending nothing.
   *
   * The server drops a client that has been idle five minutes, jellies and
   * all. Saying so is the difference between "your jelly is gone" and
   * somebody wondering where it went: the page counts the same five minutes
   * from its own last message and then stops, rather than quietly streaming
   * a room this client is no longer in.
   */
  const [idle, setIdle] = useState(false);
  /**
   * What this client has to spend, and the speed it has bought.
   *
   * Asked for rather than sent: a cell's payload is shared by everyone
   * standing in it, and a purse belongs to one person. Polling a few bytes
   * is cheaper than a payload per client, and the room does not count it as
   * activity - a page watching its own wallet is still a page nobody is at.
   */
  const [dials, setDials] = useState({
    speedSteps: 0, speedUsing: 0, size: 1, sizeLimit: 1, form: "jelly" as JellyForm,
  });
  /**
   * The rooms this client has been in, newest first, and how many there are.
   *
   * A page at a time, grown by scrolling: the room keeps up to five hundred,
   * which is more than a panel can hold and far more than belongs in a
   * payload that arrives twice a second.
   */
  const [visited, setVisited] = useState<{ code: string; at: number }[]>([]);
  const [visitedTotal, setVisitedTotal] = useState(0);
  /**
   * Which arrow or WASD keys are being held.
   *
   * A ref rather than state: the loop that sends shoves is set up once, and
   * a key that redrew the page would redraw it sixty times a second while
   * somebody walked across a room.
   */
  const steering = useRef<Set<string>>(new Set());
  /** Whether the jelly this page asks for on arrival has been asked for. */
  const asked = useRef(false);
  /** Which page of it is on screen, counted from zero. */
  const [visitedPage, setVisitedPage] = useState(0);
  /**
   * Whether the list is on screen. Put away to begin with, everywhere.
   *
   * It used to open itself on a desktop, where there was room beside the
   * room for it. Now that it is a switch in the rail like the dials, it
   * starts the way the dials do: what covers the room is something a
   * player asked for.
   */
  const [visitedOpen, setVisitedOpen] = useState(false);

  /**
   * Whether the purse is open, which is where buying lives now.
   *
   * Shut to begin with, everywhere. Buying is something a player goes
   * looking for once they have coins to spend, and the row it used to sit
   * in ran off the side of a phone (the user's report) - the coin badge is
   * already the thing they look at to see what they can afford, so it is
   * the thing they press.
   */
  const [walletOpen, setWalletOpen] = useState(false);
  /**
   * Who this page says it is, and what the room remembers of them.
   *
   * An id and no password (the user's call: "로그인 기능 대신 일단 그냥
   * 아이디 설정으로만"). The browser keeps the id and the page claims it
   * again on every visit, because the room's own cookie lasts a day and a
   * player does not. Null for somebody who has not picked one, which is
   * every first visit - the room is playable without a record.
   */
  const [player, setPlayer] = useState<PlayerRecord | null>(null);
  /** Whether this room keeps records at all. An older one does not. */
  const [keeps, setKeeps] = useState(false);
  /**
   * How many players like each tune, by its name.
   *
   * Everybody's, not just this page's: a heart beside a tune is the room
   * saying which tunes it likes, and that is the part worth showing to
   * somebody picking one out of three hundred.
   */
  const [likes, setLikes] = useState<Record<string, number>>({});
  const [meOpen, setMeOpen] = useState(false);
  const [meBusy, setMeBusy] = useState(false);
  /**
   * Whether the id has been settled, one way or the other.
   *
   * The first jelly waits for this. A returning player's jelly is put down
   * where they left it, and that can only happen before there is a jelly:
   * asking for one first would put them in the middle of the near side and
   * leave the record pointing somewhere they are not.
   */
  const [meReady, setMeReady] = useState(false);
  /**
   * Whether the arrival question is on the screen.
   *
   * The jelly waits for the answer (the user's call): a jelly put down
   * first would stand wherever a new one lands, and then an id typed a
   * moment later could not take its owner back to where they left off -
   * the room only places a returning player's jelly if they have none.
   */
  const [asking, setAsking] = useState(false);
  /**
   * Whether somebody else came in on this id and took it.
   *
   * One id is one jelly, and the last place to claim it has it (the user's
   * call), so this page is the one that lost. There is nothing to do about
   * it from here but say so: the jelly is gone, the record is theirs now,
   * and taking the id back is a reload away.
   */
  const [pushedOut, setPushedOut] = useState(false);
  /**
   * The colour this player's jelly should be, until it has one to paint.
   *
   * A colour on the record rather than one that follows the owner number:
   * a new connection is a new owner number, so an unpainted jelly came back
   * a different colour every visit (the user's report). The first visit
   * writes down whatever colour it was given, and from then on that is the
   * player's colour.
   */
  const wantColour = useRef<number | null>(null);

  useEffect(() => {
    if (!container.current) return;
    let manager: SceneManager;
    try { manager = new SceneManager(container.current); }
    catch {
      const timer = window.setTimeout(
        () => setStatus({ tone: "broken", text: "WebGL 초기화 실패", kind: "socket" }),
        0,
      );
      return () => window.clearTimeout(timer);
    }
    manager.enableSharedViewer();
    if (AWAKENING_TRIAL) manager.enableAwakeningTrial(setAwakening);
    // The jelly's own wobble is the lab's noise, not the room's: the room
    // has one switch and it is the morsel's note. The scene reads the
    // shared preference when it starts, so it is told here.
    manager.setSoundEnabled(false);
    // The room is played in a camera that holds the jelly in the middle of
    // the screen: turning and zooming are the player's, where the view
    // points is not.
    manager.setViewLockedToOwnJelly(true);
    manager.start();
    scene.current = manager;

    const observer = new ResizeObserver(() => {
      if (container.current) manager.resize(container.current.clientWidth, container.current.clientHeight);
    });
    observer.observe(container.current);

    // Right click paints, but only the jelly this client owns. The server
    // checks again; this just keeps the menu from opening on someone else's.
    let turnedFrom: { x: number; y: number } | null = null;
    const onMouseDown = (event: MouseEvent) => {
      if (event.button === 2) turnedFrom = { x: event.clientX, y: event.clientY };
    };

    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();

      // The right button turns the camera as well as opening this menu, so
      // a press that moved was a turn and not a click on a jelly.
      const moved = turnedFrom
        ? Math.hypot(event.clientX - turnedFrom.x, event.clientY - turnedFrom.y)
        : 0;
      turnedFrom = null;
      if (moved > 6) {
        setColorMenu(null);
        return;
      }

      const picked = manager.pickJellyAt(event.clientX, event.clientY);
      const own = picked !== null && manager.isSharedJellyMine(picked);
      setColorMenu(own ? { x: event.clientX, y: event.clientY } : null);
    };

    container.current.addEventListener("contextmenu", onContextMenu);
    container.current.addEventListener("mousedown", onMouseDown);
    const canvas = container.current;

    // Arrow keys and WASD shove the jelly along the floor, away from the
    // viewer rather than along a fixed axis.
    const held = steering.current;
    const axes: Record<string, [number, number]> = {
      ArrowUp: [0, 1], KeyW: [0, 1],
      ArrowDown: [0, -1], KeyS: [0, -1],
      ArrowLeft: [-1, 0], KeyA: [-1, 0],
      ArrowRight: [1, 0], KeyD: [1, 0],
    };

    /**
     * Space jumps the jelly this client is moving.
     *
     * Sent on the press rather than while held: the room refuses a jelly
     * that is already in the air, so a held key would be a request every
     * frame to be told no.
     */
    const onKeyDown = (event: KeyboardEvent) => {
      // Typing in the colour picker is not steering.
      if (event.target instanceof HTMLInputElement) return;
      if (inventoryOpenRef.current) return;
      if (manager.shouldRestAtSeed() && (event.code in axes || event.code === "Space")) {
        event.preventDefault();
        return;
      }

      if (event.code === "Escape") manager.cancelAutoWalk();
      if (event.code === "Space") {
        manager.cancelAutoWalk();
        event.preventDefault();
        if (event.repeat) return;
        jump();
        return;
      }

      if (!(event.code in axes)) return;
      event.preventDefault();
      manager.cancelAutoWalk();
      held.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => { held.delete(event.code); };
    const onBlur = () => held.clear();

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    // Press and hold the floor to walk that way. The room reads a push as
    // a direction, so this is the same message the keys send.
    manager.setWalkEnabled(true);

    const shoving = window.setInterval(() => {
      if (AWAKENING_TRIAL && !seedRoomReady.current) return;
      if (inventoryOpenRef.current) { held.clear(); manager.cancelAutoWalk(); }
      let sideways = 0;
      let forward = 0;
      for (const code of held) {
        const [side, ahead] = axes[code];
        sideways += side;
        forward += ahead;
      }

      // Asked whatever the keys are doing: this is also what takes the
      // view's rotation away while a finger is walking.
      if (manager.shouldRestAtSeed()) {
        manager.cancelAutoWalk();
        held.clear();
        sentAt.when = Date.now();
        void fetch("/api/shared/rest", {
          method: "POST", headers: { "x-jelly-action": "rest" },
        }).catch(() => { });
        return;
      }
      if (inventoryOpenRef.current) return;
      const walk = manager.getWalkPush();
      let way: { x: number; z: number } | null = null;

      if (sideways !== 0 || forward !== 0) {
        manager.cancelAutoWalk();
        // A key beats the finger: it is the plainer thing to have meant,
        // and holding both should not fight.
        const view = manager.getViewForward();
        const right = { x: -view.z, z: view.x };
        way = {
          x: view.x * forward + right.x * sideways,
          z: view.z * forward + right.z * sideways,
        };
      } else if (walk) {
        way = walk;
      }

      if (!way) return;

      sentAt.when = Date.now();
      void fetch("/api/shared/push", {
        method: "POST",
        headers: { "x-jelly-action": "push", "content-type": "application/json" },
        body: JSON.stringify(way),
      }).catch(() => { });
    }, 50);
    // Dragging is sent to the room rather than solved here.
    let lastSent = 0;
    // One name per pull. These messages can arrive out of order, and without
    // it a move sent just before the release would be read as a new pull and
    // leave the jelly hanging in the air.
    let drag = "";
    const post = (point: { x: number; y: number; z: number }) => {
      sentAt.when = Date.now();
      void fetch("/api/shared/grab", {
        method: "POST",
        headers: { "x-jelly-action": "grab", "content-type": "application/json" },
        body: JSON.stringify({ x: point.x, y: point.y, z: point.z, drag }),
      }).catch(() => { });
    };
    const sender = {
      begin: (point: { x: number; y: number; z: number }) => {
        drag = Math.random().toString(36).slice(2, 12);
        lastSent = performance.now();
        post(point);
        return true;
      },
      move: (point: { x: number; y: number; z: number }) => {
        // About twenty a second: the room sends snapshots at that rate, so
        // anything finer would not be seen.
        const now = performance.now();
        if (now - lastSent < 50) return;
        lastSent = now;
        post(point);
      },
      end: () => {
        void fetch(`/api/shared/grab?drag=${drag}`, {
          method: "DELETE",
          headers: { "x-jelly-action": "grab" },
          // Still sent when the page is going away.
          keepalive: true,
        }).catch(() => { });
      },
    };

    // Snapshots arrive as bytes over a socket where that works, and as text
    // on the event stream where it does not. Which one is in use is the
    // transport's business; what arrives here is a snapshot either way.
    const connection = connectShared({
      onSnapshot: (data) => {
        manager.receiveSharedSnapshot(data);
        if (!AWAKENING_TRIAL && data.you !== undefined) {
          void fetch("/api/shared/seed-room", {
            method: "POST", headers: { "x-jelly-action": "seed-room", "content-type": "application/json" },
            body: JSON.stringify({ key: null }),
          }).catch(() => {});
        }

        // Every morsel carries a key of a piano, and eating it sounds that
        // key. Several eaten on one frame sound together, which is the whole
        // point of giving them notes: see `audio/PianoVoices`.
        // Sounded and printed where it was eaten, so a morsel that goes
        // quiet says which half of that dropped it.
        if (!AWAKENING_TRIAL) manager.soundEaten(notesEaten(heard.current, data));
        heard.current = data;
        // Only the first message of a connection carries it. Dragging can
        // only be set up once this client knows which jelly is its own.
        if (data.you !== undefined) {
          owner.current = data.you;
          setYou(data.you);
          manager.enableSharedDrag(data.you, sender);
        }

        // Only what the panel draws, and only when it changed: the scene
        // has already had the whole snapshot, and redrawing the page tens
        // of times a second for a name that did not change is work nobody
        // asked for.
        const next = roomViewOf(data, owner.current);
        setRoom((was) => (sameRoom(was, next) ? was : next));
      },
      // The transport says "connected" with every snapshot it delivers, so
      // the same three strings arrive tens of times a second. Only a change
      // is worth redrawing for.
      onStatus: (told) => setStatus((was) => (
        was.tone === told.tone && was.text === told.text && was.kind === told.kind
          ? was
          : told
      )),
    });
    const stale = window.setInterval(() => connection.check(), 1000);
    sentAt.when = Date.now();

    /**
     * Stops watching once the room has let go of this client.
     *
     * The same five minutes the server counts, from the same messages: every
     * one of them stamps `sentAt`. Streaming on after that would be drawing a
     * room this client is no longer in, with its jelly missing and nothing
     * saying why.
     */
    const readWallet = () => {
      void fetch("/api/shared/wallet")
        .then((response) => (response.ok ? response.json() : null))
        .then((value) => {
          if (value && typeof value.speedSteps === "number") {
            // Twice a second, and almost always the same numbers: a new
            // object every time would redraw the page for nothing. Size is
            // rounded to the hundredth, or a jelly part way to where the
            // dial was set would redraw it on every reading.
            const next = {
              speedSteps: value.speedSteps,
              speedUsing: typeof value.speedUsing === "number"
                ? value.speedUsing
                : value.speedSteps,
              size: Math.round((value.size ?? 1) * 100) / 100,
              sizeLimit: Math.round((value.sizeLimit ?? 1) * 100) / 100,
              form: value.form === "blob" ? "blob" as JellyForm : "jelly" as JellyForm,
            };

            setDials((was) => (
              was.speedSteps === next.speedSteps
                && was.speedUsing === next.speedUsing
                && was.size === next.size && was.sizeLimit === next.sizeLimit
                && was.form === next.form
                ? was
                : next
            ));
          }
        })
        .catch(() => { });
    };
    readWallet();
    // Twice a second: eating is what changes it, and a purse that lags
    // behind what the floor has given you reads as food that did nothing.
    const purse = window.setInterval(readWallet, 500);

    const idling = window.setInterval(() => {
      if (Date.now() - sentAt.when < IDLE_MS) return;
      setIdle(true);
      connection.close();
    }, 5000);

    // Where this viewer is looking decides which region the room sends, so
    // panning the camera is how you go somewhere else. Only a crossing into
    // another region is worth a message: inside one, the room would do the
    // same thing with the news.
    let reported: { x: number; y: number; z: number } | null = null;
    /** Whether the page is already asking the room where its jelly went. */
    let asking = false;

    /**
     * Goes to where the room says this client's jelly is.
     *
     * The way out of being stuck: a thrown jelly can outrun the view report
     * and land in a room this page is not being sent. It is then not in the
     * payload, so the page cannot see where it went, cannot follow it, and
     * keeps reporting the room it left - which is why it only reappeared
     * when somebody panned the camera after it by hand.
     */
    const findMyJelly = () => {
      if (asking) return;
      asking = true;

      void fetch("/api/shared/mine")
        .then((response) => (response.ok ? response.json() : null))
        .then((place) => {
          if (!["x", "y", "z"].every((key) => typeof place?.[key] === "number")) return;
          if (![place.x, place.y, place.z].every(Number.isFinite)) return;

          manager.moveViewTo({ x: place.x, y: place.y, z: place.z });
          reported = { x: place.x, y: place.y, z: place.z };
          void fetch("/api/shared/view", {
            method: "POST",
            headers: { "x-jelly-action": "view", "content-type": "application/json" },
            body: JSON.stringify(reported),
          }).catch(() => { reported = null; });
        })
        .catch(() => { })
        .finally(() => { asking = false; });
    };

    const looking = window.setInterval(() => {
      // The camera is held on the jelly by the scene, every frame. What is
      // left here is telling the room where this client is - and asking it
      // where the jelly went when the jelly is not in the payload to be
      // found locally.
      const own = manager.getOwnCentre();
      if (!own) findMyJelly();

      // While following, the room this client is sent is the room its jelly
      // is in rather than the one the camera is aimed at. The camera catches
      // up on its own; the jelly must not be lost in the meantime.
      const centre = viewToReport(manager.getViewCentre(), own);
      if (!hasLeftRoom(reported, centre)) return;

      reported = centre;
      sentAt.when = Date.now();
      void fetch("/api/shared/view", {
        method: "POST",
        headers: { "x-jelly-action": "view", "content-type": "application/json" },
        body: JSON.stringify(centre),
      }).catch(() => {
        // Keep looking from the last place the room agreed to.
        reported = null;
      });
    }, 250);

    return () => {
      clearInterval(stale);
      clearInterval(idling);
      clearInterval(purse);
      clearInterval(looking);
      clearInterval(shoving);
      // Nothing is held once the page is gone. `held` is this ref's set,
      // taken when the effect ran, which is the one the loop was steering.
      held.clear();
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      canvas.removeEventListener("contextmenu", onContextMenu);
      canvas.removeEventListener("mousedown", onMouseDown);
      connection.close();
      observer.disconnect();
      heard.current = null;
      scene.current = null;
      manager.dispose();
    };
  }, []);



  const connected = status.tone === "live";
  const mine = (room?.mine ?? 0) > 0;

  /**
   * A jelly on arrival, rather than a button that asks for one.
   *
   * Somebody who opens the page came to play, and the first thing they used
   * to meet was a room they were not in and a button in the corner. Once a
   * visit: if their jelly goes - eaten into somebody else's, or let go for
   * sitting still - the page does not quietly put another one down.
   */
  const seedRoomKey = AWAKENING_TRIAL && awakening && !awakening.complete ? awakening.roomKey : null;
  const hasSeedRoom = awakening !== null;
  const seedRoomEpoch = awakening?.epoch;
  useEffect(() => {
    if (!AWAKENING_TRIAL || !hasSeedRoom) return;
    let left = false;
    let retry: number | undefined;
    seedRoomReady.current = false;
    const sync = () => {
      seedRoomRequests.current = seedRoomRequests.current.catch(() => {}).then(async () => {
        if (left) return;
        const response = await fetch("/api/shared/seed-room", {
          method: "POST", headers: { "x-jelly-action": "seed-room", "content-type": "application/json" },
          body: JSON.stringify({ key: seedRoomKey }),
        });
        if (!response.ok) throw new Error("seed room not ready");
        if (!left) seedRoomReady.current = true;
      }).catch(() => { if (!left) retry = window.setTimeout(sync, 500); });
    };
    sync();
    return () => { left = true; window.clearTimeout(retry); };
  }, [seedRoomKey, hasSeedRoom, seedRoomEpoch]);

  useEffect(() => {
    if (!connected || mine || asked.current) return;
    // Not before the room has been told who this is: a returning player's
    // jelly goes back where they left it, and that is decided by the claim.
    if (!meReady) return;
    // And not for a page whose id was taken: its jelly went with the id,
    // and asking for another would put a second one in the room for one
    // player (the user's report - the old jelly stayed behind).
    if (pushedOut) return;

    asked.current = true;
    sentAt.when = Date.now();
    // Quietly. The answer worth telling anybody about is a full room; the
    // usual other one is "you already have a jelly", which is true, and
    // which this page is about to be told by the next snapshot anyway.
    void fetch("/api/shared/jelly", {
      method: "POST",
      headers: { "x-jelly-action": "jelly" },
    }).then(async (response) => {
      if (response.status !== 409) return;

      // A reloaded page asks before its first snapshot has told it what it
      // already owns, so "you have one" is the usual no and is not an error
      // anybody needs to read. Only a room with nowhere left to stand is.
      const why = await response.json().catch(() => null);
      if (why?.why === "full") setError("방이 가득 차서 젤리를 놓을 자리가 없어요.");
      // Somebody else came in on this id while this page was not looking.
      // Heard here as well as from the record poll, because this is the
      // moment it matters: the page has just tried to put a jelly back.
      if (why?.why === "taken") setPushedOut(true);
    }).catch(() => { });
  }, [connected, meReady, mine, pushedOut]);

  /** What a player needs told, once each, when it first applies to them. */
  useEffect(() => {
    if (mine && !said.current.controls) {
      said.current.controls = true;
      // One line. It said four things in three sentences and sat over the
      // room while it did; what a player needs on arrival is which keys
      // move them (the user asked for it cut down to this).
      setNotice("이동 : 바닥을 꾹 누르기, 방향키, WASD\n점프 : 스페이스");
      return;
    }

    if ((room?.mine ?? 0) > 1 && !said.current.crowd) {
      said.current.crowd = true;
      setNotice(
        "젤리가 둘로 나뉘었어요. 한 번에 하나만 움직이니,"
        + " 움직일 젤리를 한 번 집으면 그 젤리가 방향키와 스페이스를 받아요.",
      );
    }
  }, [mine, room?.mine]);

  /**
   * Reads one page of the visited list, which is what is on screen.
   *
   * Asked for when the page changes, when the room changes, and when the
   * list is opened - and only then: polling it would be asking five
   * hundred rooms twice a second for an answer that rarely moves. Opening
   * it counts because the first room of a visit is written down a moment
   * after the page loads, which is after the reading taken on arrival.
   */
  useEffect(() => {
    let left = false;

    void fetchVisited(visitedPage * VISITED_PAGE, VISITED_PAGE).then((page) => {
      if (left || !page) return;

      setVisitedTotal(page.total);
      setVisited(page.rooms);
    });

    return () => { left = true; };
  }, [visitedPage, room?.code, visitedOpen]);

  // Walking into rooms shortens the list from the back, so the page somebody
  // was on can stop existing.
  const visitedPages = Math.max(1, Math.ceil(visitedTotal / VISITED_PAGE));
  const onPage = Math.min(visitedPage, visitedPages - 1);

  /** Colour is bought like everything else, so this can be refused. */
  const paint = useCallback(async (color: number) => {
    setError("");
    sentAt.when = Date.now();
    try {
      const response = await fetch("/api/shared/color", {
        method: "POST",
        headers: { "x-jelly-action": "color", "content-type": "application/json" },
        body: JSON.stringify({ color }),
      });
      if (!response.ok) setError("색을 바꾸지 못했어요.");
    } catch { setError("서버에 연결할 수 없습니다."); }
  }, []);

  /**
   * Puts the player's own colour on, once there is a jelly wearing it.
   *
   * The room paints what it can when an id is claimed, but a page that
   * asks for its own jelly a moment later has nothing to paint until it
   * arrives. Once only: after this the colour is on the record, and
   * repainting every snapshot would fight whoever is picking a new one.
   */
  useEffect(() => {
    if (!mine || wantColour.current === null) return;

    const colour = wantColour.current;
    wantColour.current = null;
    void paint(colour);
  }, [mine, paint]);

  /**
   * Takes this client's jelly to a room it has been in.
   *
   * Fixed identity, because the list of rooms is `memo`'d and a handler made
   * afresh every render would rebuild it with every snapshot the room sends.
   */
  const goTo = useCallback(async (code: string) => {
    if (AWAKENING_TRIAL && !awakening?.complete) {
      setError("이 방의 점령지를 모두 점령하면 다른 방으로 이동할 수 있어요.");
      return;
    }
    setError("");
    scene.current?.cancelAutoWalk();
    sentAt.when = Date.now();
    try {
      const response = await fetch("/api/shared/go", {
        method: "POST",
        headers: { "x-jelly-action": "go", "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!response.ok) {
        // Every refusal arrives as one status, because the page's answer
        // used to be the same either way. Now that a code can be typed,
        // the likeliest no is a code that is not a room at all.
        setError(`${code} 방으로 갈 수 없어요. 코드가 맞는지, 그 방에 설 자리가 있는지 확인해 주세요.`);
      }
    } catch { setError("서버에 연결할 수 없습니다."); }
  }, [awakening?.complete]);

  /** Fixed identities, so the menu is not rebuilt with every message. */
  const closeColors = useCallback(() => setColorMenu(null), []);
  const pickColor = useCallback((color: number) => { void paint(color); }, [paint]);

  /** The same, as the list wants it: nothing awaited, nothing rebuilt. */
  const goToRoom = useCallback((code: string) => { void goTo(code); }, [goTo]);
  /**
   * Opens the log, or puts it away: the same switch either way.
   *
   * It used to be a button that opened it and then took itself off the
   * screen, because the panel stood over the corner the button was in.
   * Nothing overlaps now - the panels stand clear of the rail - so this
   * behaves like the dials beside it (the user asked for the two to work
   * the same).
   */
  const toggleVisited = useCallback(() => {
    setVisitedOpen((was) => {
      // One panel at a time: they stand in the same place.
      if (!was) setWalletOpen(false);
      return !was;
    });
  }, []);
  const closeVisited = useCallback(() => setVisitedOpen(false), []);

  const toggleWallet = useCallback(() => {
    setWalletOpen((was) => {
      // One panel at a time, as above.
      if (!was) { setVisitedOpen(false); setMeOpen(false); }
      return !was;
    });
  }, []);
  const closeWallet = useCallback(() => setWalletOpen(false), []);

  const toggleMe = useCallback(() => {
    setMeOpen((was) => {
      // One panel at a time, as above.
      if (!was) { setVisitedOpen(false); setWalletOpen(false); }
      return !was;
    });
  }, []);
  const closeMe = useCallback(() => setMeOpen(false), []);

  const closeInventory = useCallback(() => {
    inventoryOpenRef.current = false;
    setInventoryOpen(false);
  }, []);
  const toggleInventory = useCallback(() => {
    const next = !inventoryOpenRef.current;
    inventoryOpenRef.current = next;
    setInventoryOpen(next);
    if (next) {
      scene.current?.cancelAutoWalk();
      setWalletOpen(false); setVisitedOpen(false); setMeOpen(false);
      setTestOpen(false); setColorMenu(null);
    }
  }, []);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [role='textbox']"))) return;
      if (event.repeat || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.code === "KeyI") { event.preventDefault(); toggleInventory(); }
      else if (event.code === "Escape" && inventoryOpenRef.current) { event.preventDefault(); closeInventory(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [toggleInventory, closeInventory]);

  useEffect(() => {
    const updated = (event: Event) => {
      if (event instanceof CustomEvent) setLiveInventory(readMineralInventory(event.detail));
    };
    const stored = (event: StorageEvent) => {
      if (event.key === SEED_CHAPTER_KEY || event.key === null) {
        setLiveInventory(readConquestBook(event.newValue).inventory);
      }
    };
    window.addEventListener(MINERAL_INVENTORY_EVENT, updated);
    window.addEventListener("storage", stored);
    return () => {
      window.removeEventListener(MINERAL_INVENTORY_EVENT, updated);
      window.removeEventListener("storage", stored);
    };
  }, []);


  /**
   * Takes an id as this player's own, and goes back where they left off.
   *
   * There is nothing to refuse here but an id that is not one: an id is a
   * claim rather than a login, and the card says as much. What comes back
   * says whether the room put their jelly down for them - it does when they
   * have a place on record and no jelly standing yet.
   */
  const claimId = useCallback(async (wanted: string): Promise<boolean> => {
    const id = tidyId(wanted);
    if (id === null) return false;

    setMeBusy(true);
    setError("");
    sentAt.when = Date.now();
    try {
      const response = await fetch("/api/shared/me", {
        method: "POST",
        headers: { "x-jelly-action": "me", "content-type": "application/json" },
        body: JSON.stringify({ id }),
      });

      if (!response.ok) {
        setError("아이디를 저장하지 못했어요. 잠시 뒤에 다시 시도해 주세요.");
        return false;
      }

      const said: unknown = await response.json().catch(() => null);
      setLikes(readLikes((said as { likes?: unknown } | null)?.likes));
      const got = readPlayer((said as { player?: unknown } | null)?.player);
      if (!got) return false;

      setPlayer(got);
      setKeeps(true);
      // Whatever happened under the last id is over: this page is somebody
      // again, so the notice that it had been thrown out goes (the user's
      // report - it stayed up, and only a reload got past it).
      setPushedOut(false);
      // A jelly, if the room did not already put one back at the place on
      // record. Asking again is how somebody who lost theirs - thrown out,
      // or let go for sitting still - gets another without reloading; the
      // effect that does it still checks whether one is standing.
      asked.current = Boolean((said as { back?: unknown } | null)?.back);

      // Their colour, kept across visits. One they have on record is put
      // back on; without one, the colour this visit happened to give them
      // is written down and becomes theirs.
      wantColour.current = got.color
        ?? jellyAppearanceOf(Math.max(0, (owner.current ?? 1) - 1)).color;
      try {
        window.localStorage.setItem(ID_KEPT, got.id);
        // Having an id is the answer to the arrival question, so a guest
        // choice made earlier is not what this browser wants any more.
        window.localStorage.removeItem(GUEST_KEPT);
      } catch { /* 저장 못 해도 이번 접속은 된다 */ }

      return true;
    } catch {
      setError("아이디를 저장하지 못했어요. 연결을 확인해 주세요.");
      return false;
    } finally {
      setMeBusy(false);
    }
  }, []);

  const renameMe = useCallback(async (wanted: string) => {
    const name = tidyName(wanted);
    if (name === null) return;

    setMeBusy(true);
    sentAt.when = Date.now();
    try {
      const response = await fetch("/api/shared/name", {
        method: "POST",
        headers: { "x-jelly-action": "name", "content-type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!response.ok) {
        setError("닉네임을 바꾸지 못했어요.");
        return;
      }

      const said: unknown = await response.json().catch(() => null);
      const got = readPlayer((said as { player?: unknown } | null)?.player);
      if (got) setPlayer(got);
    } catch {
      setError("닉네임을 바꾸지 못했어요. 연결을 확인해 주세요.");
    } finally {
      setMeBusy(false);
    }
  }, []);

  /**
   * Reads this player's record again.
   *
   * After anything the room counts rather than answers: laying a tune out
   * is a play, and the list shows how many times each tune has been out -
   * which it cannot do from an answer that only says what was laid.
   */
  const refreshMe = useCallback(async () => {
    try {
      const response = await fetch("/api/shared/me");
      if (!response.ok) return;

      const said: unknown = await response.json().catch(() => null);
      setLikes(readLikes((said as { likes?: unknown } | null)?.likes));
      const got = readPlayer((said as { player?: unknown } | null)?.player);

      if (got) {
        setPlayer(got);
        return;
      }

      // Told nobody, having been somebody: another place claimed this id
      // and the room let it. The room says so outright; the "had one and
      // now have none" reading is kept for a room that does not.
      const taken = (said as { taken?: unknown } | null)?.taken === true;

      if (taken || (said as { keeps?: unknown } | null)?.keeps === true) {
        setPlayer((was) => {
          if (taken || was !== null) setPushedOut(true);
          return null;
        });
      }
    } catch {
      // The next ask will say the same thing.
    }
  }, []);

  /**
   * 좋아요나 즐겨찾기를 켜고 끈다.
   *
   * What the mark should become rather than "toggle", so two tabs pressing
   * the same heart do not land on the opposite answer from the one drawn.
   * The room sends back both this player's lists and everybody's tally, so
   * the count beside the heart is right without asking again.
   */
  const markTune = useCallback(async (
    tune: string, what: "liked" | "starred", want: boolean,
  ) => {
    sentAt.when = Date.now();
    try {
      const response = await fetch("/api/shared/tune", {
        method: "POST",
        headers: { "x-jelly-action": "tune", "content-type": "application/json" },
        body: JSON.stringify({ tune, what, want }),
      });
      if (!response.ok) return;

      const said: unknown = await response.json().catch(() => null);
      setLikes(readLikes((said as { likes?: unknown } | null)?.likes));
      const got = readPlayer((said as { player?: unknown } | null)?.player);
      if (got) setPlayer(got);
    } catch {
      // A mark that did not land is a mark the next answer will correct.
    }
  }, []);

  /** Puts the id down. The records stay; they belong to the id. */
  const dropId = useCallback(() => {
    try { window.localStorage.removeItem(ID_KEPT); } catch { /* 이미 없으면 그걸로 됐다 */ }
    setPlayer(null);
    void fetch("/api/shared/me", { method: "DELETE" }).catch(() => { });
  }, []);

  /**
   * The id from the form, which on arrival is also what lets the jelly down.
   *
   * Only on a claim that worked: a room that could not be reached leaves
   * the question on the screen rather than dropping somebody into it as a
   * guest they did not choose to be.
   */
  const onClaim = useCallback((id: string) => {
    void claimId(id).then((worked) => {
      if (!worked) return;
      setAsking(false);
      setMeReady(true);
    });
  }, [claimId]);

  /** Starts without an id. Nothing is kept, and the room is playable. */
  const startAsGuest = useCallback(() => {
    try { window.localStorage.setItem(GUEST_KEPT, "1"); } catch { /* 이번 접속만 게스트다 */ }
    setAsking(false);
    setMeReady(true);
  }, []);
  const onRename = useCallback((name: string) => { void renameMe(name); }, [renameMe]);
  const onMark = useCallback(
    (tune: string, what: "liked" | "starred", want: boolean) => {
      void markTune(tune, what, want);
    },
    [markTune],
  );

  /**
   * Says who this page is, before it asks for a jelly.
   *
   * Once a visit. An id the browser is holding is claimed straight away,
   * because somebody who set one yesterday did not set it to be asked
   * again; without one the room is asked whether it keeps records at all,
   * so the rail does not offer a card a room cannot fill.
   */
  useEffect(() => {
    let gone = false;
    let kept: string | null = null;
    try { kept = window.localStorage.getItem(ID_KEPT); } catch { kept = null; }

    let guest = false;
    try { guest = window.localStorage.getItem(GUEST_KEPT) === "1"; } catch { guest = false; }

    const settle = async () => {
      // An id this browser is holding: claimed without being asked again.
      // Somebody who set one yesterday did not set it to be asked twice.
      if (kept !== null && tidyId(kept) !== null && await claimId(kept)) {
        if (!gone) setMeReady(true);
        return;
      }

      if (gone) return;

      // A kept id that could not be claimed - a room that could not be
      // reached, or one that keeps no records - falls through to the
      // question below, so this player can try again or start as a guest
      // rather than being dropped in namelessly.

      let keepsRecords = false;
      try {
        const response = await fetch("/api/shared/me");
        if (response.ok) {
          const said: unknown = await response.json().catch(() => null);
          if (gone) return;
          keepsRecords = Boolean((said as { keeps?: unknown } | null)?.keeps);
          setKeeps(keepsRecords);
          setLikes(readLikes((said as { likes?: unknown } | null)?.likes));
          const got = readPlayer((said as { player?: unknown } | null)?.player);
          if (got) setPlayer(got);
        }
      } catch {
        // A room that cannot be asked keeps nothing as far as this goes.
      }

      if (gone) return;

      // Ask before the jelly, where there is anything to ask: an id typed
      // after one is standing cannot take its owner back to where they
      // left off. A guest who has already said so is not asked again - the
      // rail's card is where they would go to change their mind.
      if (keepsRecords && !guest) setAsking(true);
      else setMeReady(true);
    };

    void settle();

    return () => { gone = true; };
  }, [claimId]);

  /**
   * Keeps the record up to date while this page has one.
   *
   * Two reasons, and neither is only about the open card: the room adds up
   * time, morsels and rooms every few seconds, and this is also how a page
   * finds out that another place has claimed its id and taken it. A few
   * bytes every five seconds, and the room does not count it as activity -
   * a page watching its own record is still a page nobody is at.
   */
  useEffect(() => {
    if (!player || pushedOut) return;

    const timer = window.setInterval(() => { void refreshMe(); }, 5000);

    return () => window.clearInterval(timer);
  }, [player, pushedOut, refreshMe]);

  /**
   * Puts the view back on your own jelly.
   *
   * Not disabled when the jelly is missing from the payload: that is
   * precisely when somebody needs it. Losing sight of your own jelly is the
   * most ordinary accident here - a fling has no speed cap, and it can land
   * in a room this page is not being sent. On screen, look there; not on
   * screen, ask the room where it went.
   */
  useEffect(() => {
    let gone = false;

    void fetch("/api/shared/notes")
      .then((response) => (response.ok ? response.json() : null))
      .then((answer) => {
        if (gone) return;
        setNotesTest(answer?.allowed === true);
        // A page opened while a test is already laid out says so, rather
        // than offering to turn off something it believes is off.
        setTestLaid(typeof answer?.laid === "string" ? answer.laid : null);
        setTestBack(answer?.back === true);
      })
      .catch(() => { });

    return () => { gone = true; };
    // Asked again whenever this page changes room: a tune is laid in a
    // place, so walking out of the rooms it lies across is walking into a
    // room playing as usual, and the button must say which.
  }, [room?.code]);

  // A tap and a dim for every button of the page, with the sound.
  useButtonClicks(notesOn);

  /**
   * The room's one sound switch.
   *
   * It was two - the jelly's own wobble and the note a morsel sounds when
   * it is eaten - and the wobble is gone from the room entirely (the user
   * asked for the sound and its button both off). What is left is the note,
   * and the click a button makes, under the one speaker.
   */
  const toggleNotes = useCallback(() => {
    const next = !notesOn;
    setNotesOn(next);
    writeNotePreference(next);
    scene.current?.setNotesEnabled(next);
  }, [notesOn]);

  /**
   * Lays one morsel of every key of the piano in the middle of this room.
   *
   * For hearing the whole keyboard in one go, which is the only way to find
   * out that a note is missing: a morsel's note comes from its id, so a
   * floor the room grew offers whatever notes it happened to offer. The room
   * says whether it will do this at all - development yes, a room other
   * people are playing in no - and the button is only offered where it will.
   */
  const layTest = useCallback((lay: string, back: boolean) => {
    void fetch("/api/shared/notes", {
      method: "POST",
      headers: { "x-jelly-action": "notes", "content-type": "application/json" },
      body: JSON.stringify({ lay, back }),
    }).then((response) => {
      if (!response.ok) {
        setError("테스트 놓기를 이 방은 받지 않아요.");
        return;
      }
      setTestLaid(lay);
      setTestBack(back);
      // The room has just counted a play. Ask for the record again so the
      // list says so without waiting for the panel to be opened.
      void refreshMe();
    }).catch(() => { });
  }, [refreshMe]);

  /** Takes the test away, which lets the rooms grow their floors again. */
  const endTest = useCallback(() => {
    void fetch("/api/shared/notes", {
      method: "POST",
      headers: { "x-jelly-action": "notes", "content-type": "application/json" },
      body: JSON.stringify({}),
    }).then((response) => {
      if (!response.ok) {
        setError("연주 모드를 끄지 못했어요.");
        return;
      }
      setTestLaid(null);
      setTestBack(false);
    }).catch(() => { });
  }, []);

  /** Draws your jellies as boxes or as balls. Nothing is sent anywhere. */
  const toggleShape = useCallback(() => {
    setShape((was) => {
      const next: JellyShape = was === "moon" ? "box" : was === "box" ? "ball" : "moon";

      writeShapePreference(next);
      scene.current?.setJellyShape(next);

      return next;
    });
  }, []);

  const openTest = useCallback(() => {
    // One popup at a time: whatever was in the middle of the screen gets
    // out of the way rather than being covered up by this.
    setNotice(null);
    setColorMenu(null);
    setWalletOpen(false);
    // The first look starts on the tune that is laid; after that the list
    // opens where it was left.
    setTestView((was) => was ?? viewOfLaid(testLaid));
    setTestOpen(true);
  }, [testLaid]);
  const closeTest = useCallback(() => setTestOpen(false), []);

  const dialSize = useCallback((to: number) => {
    // Shown at once rather than waiting for the next wallet reading: the
    // jelly takes a moment to get there, and a slider that springs back
    // under the finger is unusable.
    setDials((was) => ({ ...was, size: to }));
    void dial("size", to, setError);
  }, []);
  const dialSpeed = useCallback((to: number) => {
    setDials((was) => ({ ...was, speedUsing: to }));
    void dial("speed", to, setError);
  }, []);
  const dialForm = useCallback((to: JellyForm) => {
    setDials((was) => ({ ...was, form: to }));
    void dial("form", to, setError);
  }, []);

  /**
   * Which one thing is in the middle of the screen, if any.
   *
   * They stood on top of each other: the play-mode list over the notice
   * that says the room has let go of your jelly, which is a dialog asking
   * to be read and a dialog asking to be used in the same place. One at a
   * time, in this order - being out of the room beats everything, because
   * nothing else on this list does anything until you are back in it.
   */
  const popup = idle
    ? "idle"
    : pushedOut
      ? "pushed"
      : inventoryOpen ? "inventory" : testOpen ? "test" : colorMenu ? "colour" : notice ? "notice" : null;

  return <main className="app">
    {popup === "inventory" && !asking && <MineralInventory inventory={liveInventory} onClose={closeInventory} />}
    <div className="shared-hud-stack">
      <p className="hud-badge room-code-badge" aria-label={room?.code ? `방 코드 ${room.code}` : "방 연결 중"}>
        {room?.code ? `#${room.code}` : "방 연결 중"}
      </p>
      {AWAKENING_TRIAL && <aside className="awakening-card" aria-label="달 광물 탐사">
        <span className="awakening-eyebrow">달 탐험 · 방 점령</span>
        <h2>{awakening?.complete ? "이 방을 해금했어요" : "달 광물 탐사"}</h2>
        <p>{awakening?.complete
          ? "장식 하나를 받았어요. 이제 다른 방으로 탐험을 이어갈 수 있어요."
          : `이 방의 점령지는 ${awakening?.total ?? "…"}곳이에요. 광물을 눌러 다가간 뒤 중앙에서 3초 머물러 주세요.`}</p>
        <div className="awakening-seeds" aria-label={`${awakening?.awake ?? 0} / ${awakening?.total ?? 0} 점령`}>
          {Array.from({ length: awakening?.total ?? 0 }, (_, index) => index + 1).map((i) => <span key={i} className={awakening?.captured.includes(i) ? "is-awake" : ""}>{i}</span>)}
          <strong>{awakening?.awake ?? 0} / {awakening?.total ?? "…"}</strong>
        </div>
        {awakening && <p className="awakening-hint">{awakening.minerals.map((name, index) => `${index + 1} ${name}`).join(" · ")}</p>}
        {!awakening?.complete && <p className="awakening-hint">이 방을 모두 점령해야 다른 방으로 나갈 수 있어요. 순서에 상관없이 해금 시 장식 1개를 무작위로 받아요.</p>}
        {awakening && !awakening.complete && <>
          <progress max="100" value={awakening.charge} aria-label="광물 점령" />
          <p className="awakening-hint">{awakening.charge > 0 ? `조사하는 중 · ${awakening.charge}%` : `다음 광물까지 약 ${awakening.distance}걸음`}</p>
        </>}
        {awakening?.moving && <div className="awakening-travel" role="status">
          광물로 걸어가는 중
          <button type="button" onClick={() => scene.current?.cancelAutoWalk()}>이동 멈추기</button>
        </div>}
        {awakening?.complete && <div className="awakening-reward">
          <strong>{awakening.reward} 획득 · 방 이동 해금</strong>
          <div className="awakening-actions">
            <button type="button" onClick={() => scene.current?.toggleSeedAdornment()}>
              {awakening.wearing ? "장식 벗기" : "장식 쓰기"}
            </button>
            <button type="button" disabled={!awakening.returnCode || !connected || !mine}
              onClick={() => { if (awakening.returnCode) goToRoom(awakening.returnCode); }}>이 방으로 귀환</button>
          </div>
        </div>}
        <details className="awakening-items">
          <summary>무작위 장식 · 수집 {awakening?.collected ?? 0} / {SEED_REWARDS.length}</summary>
          <ul>{SEED_REWARDS.map((reward) => <li key={reward.id}>{reward.name}</li>)}</ul>
        </details>
        <button type="button" onClick={() => { seedRoomReady.current = false; scene.current?.resetAwakeningTrial(); setAwakening(null); }}>이 방 다시 점령</button>
      </aside>}
    </div>
    <div ref={container} className="jelly-canvas" aria-label="서버와 공유하는 젤리" />
    {popup === "test" && (
      <TestModeMenu
        laid={testLaid}
        back={testBack}
        disabled={!connected}
        played={player?.played ?? EMPTY_PLAYED}
        liked={player?.liked ?? EMPTY_TUNES}
        starred={player?.starred ?? EMPTY_TUNES}
        likes={likes}
        canMark={player !== null}
        view={testView ?? viewOfLaid(testLaid)}
        onView={setTestView}
        onLay={layTest}
        onMark={onMark}
        onEnd={endTest}
        onClose={closeTest}
      />
    )}
    {popup === "colour" && colorMenu && (
      <JellyColorMenu
        x={colorMenu.x}
        y={colorMenu.y}
        onClose={closeColors}
        onPick={pickColor}
      />
    )}
    {walletOpen && (
      <aside className="visited-panel wallet-panel is-open" aria-label="크기와 속도">
        <div className="visited-heading">
          <h2>크기와 속도</h2>
          <button
            type="button"
            className="visited-close"
            onClick={closeWallet}
            aria-label="닫기"
          >
            <CloseIcon />
          </button>
        </div>
        {room && mine ? (
          <Dials
            speedSteps={dials.speedSteps}
            speedUsing={dials.speedUsing}
            size={dials.size}
            sizeLimit={dials.sizeLimit}
            disabled={!connected}
            form={dials.form}
            onSpeed={dialSpeed}
            onSize={dialSize}
            onForm={dialForm}
          />
        ) : (
          <p className="visited-note">방에 젤리가 있어야 조절할 수 있어요.</p>
        )}
      </aside>
    )}
    {meOpen && (
      <aside className="visited-panel wallet-panel is-open" aria-label="내 기록">
        <div className="visited-heading">
          <h2>{player ? player.name : "내 기록"}</h2>
          <button
            type="button"
            className="visited-close"
            onClick={closeMe}
            aria-label="닫기"
          >
            <CloseIcon />
          </button>
        </div>
        <MeCard
          key={player?.id ?? "none"}
          player={player}
          busy={meBusy}
          onClaim={onClaim}
          onRename={onRename}
          onDrop={dropId}
        />
      </aside>
    )}
    {/* Every control on the screen, in one column down the right under the
        purse, as one card rather than seven loose buttons.
        
        They had ended up in six places and three shapes, which is what the
        user asked to have cleaned up ("버튼 배치가 너무 여기저기 통일성도
        없고"). The rule now: a pill is a readout, a square is a control,
        and the squares live here. Nothing is a word except inside a panel
        one of these opens. */}
    <div className="side-rail">
      <IconButton label="인벤토리 (I)" disabled={false} on={inventoryOpen} onPress={toggleInventory}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M5 6h14v15H5zM5 11h14M10 11v3h4v-3" />
        </svg>
      </IconButton>
      {/* How big and how fast. Both used to be bought, and the coins they
          were bought with were a pill up in the corner; nothing is earned
          now, so what is left is the two dials behind this. */}
      <IconButton
        label="크기와 속도"
        disabled={false}
        on={walletOpen}
        onPress={toggleWallet}
      >
        <DialsIcon />
      </IconButton>
      {/* Who this is, and what the room remembers of them. Only where the
          room keeps records: a build whose room keeps none would offer a
          card with nothing to put in it. */}
      {keeps && (
        <IconButton
          label={player ? `내 기록 (${player.name})` : "아이디 정하기"}
          disabled={false}
          on={meOpen}
          onPress={toggleMe}
        >
          <PersonIcon />
        </IconButton>
      )}
      {/* The log of rooms this page has been in. Always here, whether or
          not there is anything in it yet: a switch that comes and goes is
          one nobody can look for (the user's report - it had vanished). */}
      <IconButton
        label={visitedTotal > 0 ? `방문기록 ${visitedTotal}곳` : "방문기록"}
        disabled={false}
        on={visitedOpen}
        onPress={toggleVisited}
      >
        <HistoryIcon />
      </IconButton>
      {/* One switch for everything the room makes a noise with, which is
          now the note a morsel sounds when it is eaten and the click of a
          button. Muting is not about your jelly, so it is here before you
          have one. */}
      <IconButton
        label={notesOn ? "소리 끄기" : "소리 켜기"}
        disabled={false}
        onPress={toggleNotes}
      >
        <SoundIcon on={notesOn} />
      </IconButton>
      {/* What a jelly is drawn as. Yours alone: the body is the same
          lattice either way, and nobody else's page is told. */}
      <IconButton
        label={shape === "moon" ? "상자 모양으로" : shape === "box" ? "공 모양으로" : "달 구 모양으로"}
        disabled={false}
        onPress={toggleShape}
      >
        <ShapeIcon ball={shape === "ball"} />
      </IconButton>
      {/* In every room now: play mode is something a player turns on. The
          probe is still asked, so a build whose room cannot lay notes at all
          does not offer a button that only fails. */}
      {notesTest && (
        <IconButton
          label={testLaid ? "연주 모드 켜짐. 곡 고르기" : "연주 모드. 곡 고르기"}
          disabled={!connected}
          on={testLaid !== null}
          onPress={openTest}
        >
          <PlayIcon />
        </IconButton>
      )}
    </div>
    {/* Only when something is wrong. "연결됨" was a pill saying that the
        ordinary thing is happening, which is the one thing nobody needs
        told (the user asked for it off) - but a page whose WebGL would not
        start, or whose room has gone quiet, has to say so somewhere, and
        the buttons going grey is not saying it. */}
    {status.tone !== "live" && (
      <p className={`hud-badge connection-badge is-${status.tone}`} role="status">
        <span className="connection-dot" aria-hidden="true" />
        {status.text}
      </p>
    )}
    {error && <p className="hud-badge error-badge" role="alert">{error}</p>}
    {asking && (
      /* 들어오기 전에 한 번: 아이디를 적으면 지난번 자리에서, 아니면
         게스트로 시작한다(사용자 요청). 젤리는 이 답을 기다린다 - 먼저
         놓인 젤리는 나중에 적은 아이디로 지난 자리에 데려갈 수 없다. */
      <div className="hud-badge first-notice" role="alertdialog" aria-label="아이디">
        <p className="ask-id-what">아이디를 정하면 기록이 남아요</p>
        <p className="lab-help">
          연주한 곡과 수집한 음표가 쌓이고, 다음에 올 때 마지막 위치에서 시작해요.
          닉네임은 젤리 위에 뜹니다.
        </p>
        <MeCard
          player={null}
          busy={meBusy}
          onClaim={onClaim}
          onRename={onRename}
          onDrop={dropId}
          onGuest={startAsGuest}
        />
      </div>
    )}
    {popup === "notice" && (
      /* Said once, in the middle, with one way out of it. The panel that
         used to hold this said it for the whole visit, to everybody,
         whether or not they had read it. */
      <div className="hud-badge first-notice" role="alertdialog" aria-label="안내">
        <p>{notice}</p>
        <div className="lab-actions">
          <button type="button" onClick={() => setNotice(null)}>확인</button>
        </div>
      </div>
    )}
    {/* The floor is a map, and a map says where it came from. USGS and NASA
        ask for nothing; the map this replaced came under ODbL, where the
        same line was a licence condition. See `src/world/moon.ts`. */}
    <p className="map-credit">{MAP_CREDIT}</p>
    {popup === "pushed" && (
      /* 한 아이디는 한 곳만 쓴다. 뒤에 온 쪽이 가져가므로, 이 페이지가
         진 쪽이다(사용자 지정). 여기서 할 수 있는 말은 이것뿐이다. */
      <div className="hud-badge idle-notice" role="alertdialog" aria-label="아이디 사용 중">
        <p>다른 곳에서 같은 아이디로 들어왔어요.</p>
        <p className="lab-help">
          한 아이디는 한 곳에서만 쓸 수 있어요. 이 화면의 젤리는 방에서 나왔고,
          기록은 지금 접속한 쪽에 쌓여요. 이 아이디를 다시 쓰려면 새로 연결해 주세요.
        </p>
        <div className="lab-actions">
          <button type="button" onClick={() => window.location.reload()}>
            다시 연결
          </button>
        </div>
      </div>
    )}
    {popup === "idle" && (
      <div className="hud-badge idle-notice" role="alertdialog" aria-label="연결 종료">
        <p>조작이 없어 방에서 나왔어요.</p>
        <p className="lab-help">
          5분 동안 아무것도 하지 않으면 방이 젤리를 놓아줘요. 다시 들어가려면
          새로 연결해 주세요.
        </p>
        <div className="lab-actions">
          <button type="button" onClick={() => window.location.reload()}>
            다시 연결
          </button>
        </div>
      </div>
    )}
    {/* The panel that stood here is gone. It held a button that made a
        jelly, one that unmade it, a link out and a paragraph about the
        arrow keys - and it stood over the room while it did. The jelly is
        made on arrival, the keys are said once, and the room is the page. */}
    {/* Up whenever its switch is on, empty or not: a log that refuses to
        open until it has something in it is a log nobody believes. */}
    <VisitedRooms
      rooms={visited}
      total={visitedTotal}
      page={onPage}
      here={room?.code}
      canGo={connected && mine && (!AWAKENING_TRIAL || awakening?.complete === true)}
      open={visitedOpen}
      onPage={setVisitedPage}
      onGo={goToRoom}
      onClose={closeVisited}
    />
  </main>;
}
