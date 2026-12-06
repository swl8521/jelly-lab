import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { SceneManager } from "../engine/SceneManager";
import {
  COLOR_PRICE, IDLE_MS, SIZE_PRICE, SPEED_PRICE, SPEED_STEPS,
  type SharedSnapshot,
} from "../shared/SharedWorld";
import { hasLeftRoom } from "../shared/partition";
import { viewToReport } from "../shared/cameraFollow";
import { connectShared, type ConnectionStatus } from "../shared/sharedTransport";
import { CloseIcon } from "./CloseIcon";
import { TestModeMenu } from "./TestModeMenu";
import { JellyColorMenu } from "./JellyColorMenu";
import {
  readNotePreference, readSoundPreference, writeNotePreference, writeSoundPreference,
} from "../audio/soundPreference";
import {
  type JellyShape, readShapePreference, writeShapePreference,
} from "../objects/jellyShape";
import "../App.css";
import { notesEaten } from "../shared/eaten";
import { MAP_CREDIT } from "../world/moon";
import { useButtonClicks } from "./useButtonClicks";

/** How many rooms one page of the visited list holds. */
/**
 * Spends coins. At module level, like `jump`, so the two buttons that call
 * it can hold on to one handler apiece and stop asking the panel to draw
 * itself again.
 */
async function buy(what: "size" | "speed", said: (message: string) => void): Promise<void> {
  said("");
  sentAt.when = Date.now();
  try {
    const response = await fetch("/api/shared/buy", {
      method: "POST",
      headers: { "x-jelly-action": "buy", "content-type": "application/json" },
      body: JSON.stringify({ what }),
    });
    if (!response.ok) {
      said(what === "size"
        ? "코인이 모자라거나, 젤리가 더 커질 수 없어요."
        : "코인이 모자라거나, 속도를 더 올릴 수 없어요.");
    }
  } catch { said("서버에 연결할 수 없습니다."); }
}

/**
 * Turns speed or size down, or back up to what has been bought.
 *
 * No coins either way: this is a dial over what is already paid for. It is
 * here because a tune is played by walking it at the right pace, and before
 * this the only pace on offer was "as fast as I have bought".
 */
async function dial(
  what: "size" | "speed",
  to: number,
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
    {/* The column label, not a sentence about the buttons under it. It
        held the price until the trip became free; what is left is what the
        buttons do. */}
    <p className="visited-note">바로이동</p>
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
  }).catch(() => {});
}

/** How far from the stick's middle counts as "not pushed anywhere". */
const STICK_DEAD_ZONE = 10;

/**
 * The thumbstick that moves the jelly.
 *
 * Not four arrow buttons: a thumb lands in a circle and pushes a direction,
 * and the eight ways a pair of arrows can manage is not how anybody steers
 * (the first try was arrows, and the user asked for "the kind pad games
 * use - you touch and drag the way you want to go"). Any direction, held
 * for as long as the finger is down.
 *
 * `memo`, and the handlers it is given never change: the room sends a
 * snapshot many times a second and this would otherwise be rebuilt with
 * every one of them while the jelly stands still.
 */
/**
 * One thing to buy: what it is, and what it costs under it.
 *
 * Two lines rather than one. "크기 -2코인" read as a sentence the eye has to
 * finish before it knows the price; stacked, the name and the number are two
 * glances, and the coin says which currency without a word for it.
 */
const BuyButton = memo(function BuyButton({ what, price, disabled, onBuy }: {
  what: string;
  price: number;
  disabled: boolean;
  onBuy: () => void;
}) {
  return (
    <button type="button" className="buy-button" disabled={disabled} onClick={onBuy}>
      <span className="buy-what">{what}</span>
      <span className="buy-price">
        <span className="coin-mark" aria-hidden="true" />
        {price}
      </span>
    </button>
  );
});

/**
 * The dials over what has been bought: how fast, and how big.
 *
 * A slider rather than another button, because what it sets is a level and
 * not an event, and because the point of it is to go back down. Nothing is
 * spent or refunded here - buying raises the top of the slider, and this
 * picks where on it to be.
 *
 * Shown only where there is something to pick: a client that has bought no
 * speed has one choice of speed, and a slider with one stop on it is a
 * control that lies about what it can do.
 */
const Dials = memo(function Dials({
  speedSteps, speedUsing, size, sizeGrown, disabled, onSpeed, onSize,
}: {
  speedSteps: number;
  speedUsing: number;
  size: number;
  sizeGrown: number;
  disabled: boolean;
  onSpeed: (to: number) => void;
  onSize: (to: number) => void;
}) {
  const canSpeed = speedSteps > 0;
  const canSize = sizeGrown > 1.001;

  if (!canSpeed && !canSize) return null;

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
            max={sizeGrown}
            step={0.05}
            value={Math.min(size, sizeGrown)}
            disabled={disabled}
            onChange={(event) => onSize(Number(event.target.value))}
          />
          <span className="dial-now">{size.toFixed(2)}배</span>
        </label>
      )}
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

/** A quaver, with a cross through it when the morsels are silent. */
const NoteIcon = memo(function NoteIcon({ on }: { on: boolean }) {
  return <>
    <path d="M10 17.5V6l8-1.6v11" fill="none" strokeWidth="1.8" />
    <circle cx="7.4" cy="17.6" r="2.6" stroke="none" />
    <circle cx="15.4" cy="15.9" r="2.6" stroke="none" />
    {!on && <path d="M3.5 20.5L20.5 3.5" fill="none" strokeWidth="1.8" />}
  </>;
});

/** The crosshair every map app uses for "where I am". */
const LocationIcon = memo(function LocationIcon() {
  return <>
    <circle cx="12" cy="12" r="4.2" fill="none" strokeWidth="1.8" />
    <circle cx="12" cy="12" r="1.6" stroke="none" />
    <path d="M12 2.4v3.4M12 18.2v3.4M2.4 12h3.4M18.2 12h3.4" fill="none" strokeWidth="1.8" />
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

/** A coin: the purse, and what it buys. */
const PurseIcon = memo(function PurseIcon() {
  return <>
    <circle cx="12" cy="12" r="7.6" fill="none" strokeWidth="1.8" />
    <circle cx="12" cy="12" r="4" fill="none" strokeWidth="1.3" />
  </>;
});

/** A note over a line: a tune laid along the ground. */
const PlayIcon = memo(function PlayIcon() {
  return <>
    <path d="M10 15V5.6l7-1.4V13" fill="none" strokeWidth="1.8" />
    <circle cx="7.6" cy="15.2" r="2.4" stroke="none" />
    <circle cx="14.6" cy="13.6" r="2.4" stroke="none" />
    <path d="M3.5 20.5h17" fill="none" strokeWidth="1.8" />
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

const MoveStick = memo(function MoveStick({ onSteer }: {
  /** A direction on the screen, right and ahead from -1 to 1, or null. */
  onSteer: (way: { right: number; ahead: number } | null) => void;
}) {
  const pad = useRef<HTMLDivElement>(null);
  /** Where the knob sits, so the finger has something that answers it. */
  const [knob, setKnob] = useState<{ x: number; y: number } | null>(null);

  const steerTo = (at: { clientX: number; clientY: number }) => {
    const box = pad.current?.getBoundingClientRect();
    if (!box) return;

    const dx = at.clientX - (box.left + box.width / 2);
    const dy = at.clientY - (box.top + box.height / 2);
    const away = Math.hypot(dx, dy);
    // How far the knob may travel: the pad's radius, less its own.
    const reach = Math.max(1, box.width / 2 - 23);

    if (away < STICK_DEAD_ZONE) {
      setKnob({ x: 0, y: 0 });
      onSteer(null);
      return;
    }

    // A direction and how far it is pushed, and the push is capped at the
    // edge: dragging past the pad is still only one stick's worth.
    const pushed = Math.min(1, away / reach);
    const x = dx / away;
    const y = dy / away;

    setKnob({ x: x * pushed * reach, y: y * pushed * reach });
    // Up the screen is away from the camera, which is forward.
    onSteer({ right: x * pushed, ahead: -y * pushed });
  };

  const letGo = () => {
    setKnob(null);
    onSteer(null);
  };

  return <div className="move-stick-area">
    <div
      className="move-stick"
      ref={pad}
      role="group"
      aria-label="젤리 조작"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        steerTo(event);
      }}
      onPointerMove={(event) => {
        // Only while held: a pointer that happens to pass over the pad is
        // not somebody steering.
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        steerTo(event);
      }}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onLostPointerCapture={letGo}
    >
      <span
        className={`move-knob${knob ? " is-held" : ""}`}
        style={knob ? { transform: `translate(${knob.x}px, ${knob.y}px)` } : undefined}
      />
    </div>
  </div>;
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
  const [soundOn, setSoundOn] = useState(readSoundPreference);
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
   * Whether the camera keeps up with this player's own jelly.
   *
   * A ref beside the state because the loop that reports the view is set up
   * once and has to read the answer as it is now, not as it was when the page
   * loaded.
   */
  const scene = useRef<SceneManager | null>(null);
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
  const [wallet, setWallet] = useState({
    coins: 0, speed: 0, speedUsing: 0, size: 1, sizeGrown: 1,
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
   * Which directions are being held, by keys or by the buttons on screen.
   *
   * A ref shared by both: the loop that sends shoves is set up once and the
   * buttons are not part of it, and the jelly must not care which of them a
   * direction came from.
   */
  const steering = useRef<Set<string>>(new Set());
  /**
   * Which way the thumbstick is pushed, or null while nothing is pushing it.
   *
   * Beside the held keys rather than inside them: a stick is a direction,
   * not a set of four, and the shoving loop adds the two together.
   */
  const stick = useRef<{ right: number; ahead: number } | null>(null);
  /**
   * Asks the room where this client's jelly is and goes there.
   *
   * Set up by the effect that owns the view reports, because that is what
   * has to agree about where this page is looking. The button calls it when
   * the jelly is not in the payload to be found locally.
   */
  const findJelly = useRef<(() => void) | null>(null);

  /** Which way the thumbstick is pushed, for the loop that shoves. */
  const steer = useCallback((way: { right: number; ahead: number } | null) => {
    stick.current = way;
  }, []);
  /** Whether the jelly this page asks for on arrival has been asked for. */
  const asked = useRef(false);
  /** Which page of it is on screen, counted from zero. */
  const [visitedPage, setVisitedPage] = useState(0);
  /**
   * Whether the list is on screen.
   *
   * Open to begin with where there is room beside the room - a desktop - and
   * closed on a narrow screen, where it is a sheet over everything and
   * opening it unasked would hide the room somebody came to see.
   */
  const [visitedOpen, setVisitedOpen] = useState(
    () => window.matchMedia?.("(min-width: 951px)").matches ?? true,
  );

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

      if (event.code === "Space") {
        event.preventDefault();
        if (event.repeat) return;
        jump();
        return;
      }

      if (!(event.code in axes)) return;
      event.preventDefault();
      held.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => { held.delete(event.code); };
    const onBlur = () => held.clear();

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    const shoving = window.setInterval(() => {
      const pushed = stick.current;
      if (held.size === 0 && !pushed) return;

      let sideways = pushed?.right ?? 0;
      let forward = pushed?.ahead ?? 0;
      for (const code of held) {
        const [side, ahead] = axes[code];
        sideways += side;
        forward += ahead;
      }
      if (sideways === 0 && forward === 0) return;

      const view = manager.getViewForward();
      const right = { x: -view.z, z: view.x };

      sentAt.when = Date.now();
      void fetch("/api/shared/push", {
        method: "POST",
        headers: { "x-jelly-action": "push", "content-type": "application/json" },
        body: JSON.stringify({
          x: view.x * forward + right.x * sideways,
          z: view.z * forward + right.z * sideways,
        }),
      }).catch(() => {});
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
      }).catch(() => {});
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
        }).catch(() => {});
      },
    };

    // Snapshots arrive as bytes over a socket where that works, and as text
    // on the event stream where it does not. Which one is in use is the
    // transport's business; what arrives here is a snapshot either way.
    const connection = connectShared({
      onSnapshot: (data) => {
        manager.receiveSharedSnapshot(data);

        // Every morsel carries a key of a piano, and eating it sounds that
        // key. Several eaten on one frame sound together, which is the whole
        // point of giving them notes: see `audio/PianoVoices`.
        // Sounded and printed where it was eaten, so a morsel that goes
        // quiet says which half of that dropped it.
        manager.soundEaten(notesEaten(heard.current, data));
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
          if (value && typeof value.coins === "number" && typeof value.speed === "number") {
            // Twice a second, and almost always the same numbers: a new
            // object every time would redraw the page for nothing. Size is
            // rounded to the hundredth, or a jelly part way through growing
            // would redraw it on every reading.
            const next = {
              coins: value.coins,
              speed: value.speed,
              speedUsing: typeof value.speedUsing === "number" ? value.speedUsing : value.speed,
              size: Math.round((value.size ?? 1) * 100) / 100,
              sizeGrown: Math.round((value.sizeGrown ?? 1) * 100) / 100,
            };

            setWallet((was) => (
              was.coins === next.coins && was.speed === next.speed
                && was.speedUsing === next.speedUsing
                && was.size === next.size && was.sizeGrown === next.sizeGrown
                ? was
                : next
            ));
          }
        })
        .catch(() => {});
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
        .catch(() => {})
        .finally(() => { asking = false; });
    };

    findJelly.current = findMyJelly;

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
      findJelly.current = null;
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
  useEffect(() => {
    if (!connected || mine || asked.current) return;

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
    }).catch(() => {});
  }, [connected, mine]);

  /** What a player needs told, once each, when it first applies to them. */
  useEffect(() => {
    if (mine && !said.current.controls) {
      said.current.controls = true;
      setNotice(
        "이동 : 방향키 또는 WASD 또는 마우스, 점프 : 스페이스."
        + " 터치 화면에서는 왼쪽 스틱을 끌어 그 방향으로 움직입니다."
        + " 젤리를 마우스로 집어 끌 수도 있어요.",
      );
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
   * Asked for when the page or the room changes, and only then: polling it
   * would be asking five hundred rooms twice a second for an answer that
   * rarely moves.
   */
  useEffect(() => {
    let left = false;

    void fetchVisited(visitedPage * VISITED_PAGE, VISITED_PAGE).then((page) => {
      if (left || !page) return;

      setVisitedTotal(page.total);
      setVisited(page.rooms);
    });

    return () => { left = true; };
  }, [visitedPage, room?.code]);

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
      if (!response.ok) setError(`색을 바꾸려면 ${COLOR_PRICE}코인이 필요해요.`);
    } catch { setError("서버에 연결할 수 없습니다."); }
  }, []);

  /**
   * Takes this client's jelly to a room it has been in, for coins.
   *
   * Fixed identity, because the list of rooms is `memo`'d and a handler made
   * afresh every render would rebuild it with every snapshot the room sends.
   */
  const goTo = useCallback(async (code: string) => {
    setError("");
    sentAt.when = Date.now();
    try {
      const response = await fetch("/api/shared/go", {
        method: "POST",
        headers: { "x-jelly-action": "go", "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!response.ok) {
        setError(`${code} 방에 설 자리가 없어요.`);
      }
    } catch { setError("서버에 연결할 수 없습니다."); }
  }, []);

  /** Fixed identities, so the menu is not rebuilt with every message. */
  const closeColors = useCallback(() => setColorMenu(null), []);
  const pickColor = useCallback((color: number) => { void paint(color); }, [paint]);

  /** The same, as the list wants it: nothing awaited, nothing rebuilt. */
  const goToRoom = useCallback((code: string) => { void goTo(code); }, [goTo]);
  const openVisited = useCallback(() => {
    // The two panels stand in the same corner, so one of them is up at a
    // time rather than one over the other.
    setWalletOpen(false);
    setVisitedOpen(true);
  }, []);
  const closeVisited = useCallback(() => setVisitedOpen(false), []);

  const toggleWallet = useCallback(() => {
    setWalletOpen((was) => {
      if (!was) setVisitedOpen(false);
      return !was;
    });
  }, []);
  const closeWallet = useCallback(() => setWalletOpen(false), []);

  /** Spends coins on a bigger or a faster jelly. */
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
      .catch(() => {});

    return () => { gone = true; };
  }, []);

  // A tap and a dim for every button of the page, with the sound.
  useButtonClicks(soundOn);

  const goToMine = useCallback(() => {
    const own = scene.current?.getOwnCentre();
    if (own) scene.current?.moveViewTo(own);
    else findJelly.current?.();
  }, []);

  const toggleSound = useCallback(() => {
    const next = !soundOn;
    setSoundOn(next);
    writeSoundPreference(next);
    scene.current?.setSoundEnabled(next);
  }, [soundOn]);

  // Apart from the jelly's own sound: one is the jelly wobbling and the
  // other is a note for something eaten, and wanting one is no reason to
  // want the other.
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
    }).catch(() => {});
  }, []);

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
    }).catch(() => {});
  }, []);

  /** Draws your jellies as boxes or as balls. Nothing is sent anywhere. */
  const toggleShape = useCallback(() => {
    setShape((was) => {
      const next: JellyShape = was === "ball" ? "box" : "ball";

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
    setTestOpen(true);
  }, []);
  const closeTest = useCallback(() => setTestOpen(false), []);

  const buySize = useCallback(() => { void buy("size", setError); }, []);
  const buySpeed = useCallback(() => { void buy("speed", setError); }, []);

  const dialSize = useCallback((to: number) => {
    // Shown at once rather than waiting for the next wallet reading: the
    // jelly takes a moment to get there, and a slider that springs back
    // under the finger is unusable.
    setWallet((was) => ({ ...was, size: to }));
    void dial("size", to, setError);
  }, []);
  const dialSpeed = useCallback((to: number) => {
    setWallet((was) => ({ ...was, speedUsing: to }));
    void dial("speed", to, setError);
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
  const popup = idle ? "idle" : testOpen ? "test" : colorMenu ? "colour" : notice ? "notice" : null;

  return <main className="app">
    <div ref={container} className="jelly-canvas" aria-label="서버와 공유하는 젤리" />
    {popup === "test" && (
      <TestModeMenu
        laid={testLaid}
        back={testBack}
        disabled={!connected}
        onLay={layTest}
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
    {/* A room's code is its name: walk into the next one and this changes.
        Down in the bottom left corner facing the connection light in the
        other one, because the middle of the top is where the eye goes for
        the room itself and a code is something to read when asked for it.
        The word for what it is came off: a hash and five letters is the
        shape of a room code and nothing else on this screen looks like
        one. */}
    <p className="hud-badge room-badge">{room?.code ? `#${room.code}` : "공유 방"}</p>
    {room && (
      <p
        className="hud-badge count-badge"
        aria-label={`현재 젤리 ${room.jellies}, 전체 젤리 ${room.all}`}
      >
        {/* Two numbers, because one of them was ambiguous: a page draws the
            room it is standing in, so the count a player saw was never the
            whole world's. The word they share is said once, in the label
            that is read aloud - on screen the pill has to fit. */}
        <span aria-hidden="true">현재 {room.jellies}</span>
        <span className="count-all" aria-hidden="true">전체 {room.all}</span>
      </p>
    )}
    {/* Money is what the room is played with, so the number stays on the
        screen - but what it buys is behind the purse in the rail rather
        than beside it. A pill is something to read and a square is
        something to press; this one only says how much there is. */}
    <p className="hud-badge coin-badge" aria-label={`코인 ${wallet.coins}`}>
      <span className="coin-mark" aria-hidden="true" />
      <span>{wallet.coins}</span>
    </p>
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
        {room && mine ? <>
          <div className="wallet-buys">
            <BuyButton
              what="크기"
              price={SIZE_PRICE}
              disabled={!connected || wallet.coins < SIZE_PRICE || room.myScale >= room.scaleLimit}
              onBuy={buySize}
            />
            <BuyButton
              what="속도"
              price={SPEED_PRICE}
              disabled={!connected || wallet.coins < SPEED_PRICE || wallet.speed >= SPEED_STEPS}
              onBuy={buySpeed}
            />
          </div>
          {/* The dials under what raised their top end, which is the one
              place the two belong together. */}
          <Dials
            speedSteps={wallet.speed}
            speedUsing={wallet.speedUsing}
            size={wallet.size}
            sizeGrown={wallet.sizeGrown}
            disabled={!connected}
            onSpeed={dialSpeed}
            onSize={dialSize}
          />
        </> : (
          <p className="visited-note">방에 젤리가 있어야 살 수 있어요.</p>
        )}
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
      {/* What the coins are for. The number is up in the corner where it is
          read; this is where it is spent. */}
      <IconButton
        label="크기와 속도"
        disabled={false}
        on={walletOpen}
        onPress={toggleWallet}
      >
        <PurseIcon />
      </IconButton>
      {visitedTotal > 0 && !visitedOpen && (
        /* The way in to the log. Gone while the log is open: it stands in
           the log's own top right corner, and the way out is there. */
        <IconButton
          label={`방문기록 ${visitedTotal}곳`}
          disabled={false}
          onPress={openVisited}
        >
          <HistoryIcon />
        </IconButton>
      )}
      {/* Muting is not about your jelly, so it is here before you have one.
          Two switches, not one: the jelly's own wobble and the note a morsel
          sounds when it is eaten are different noises for different reasons. */}
      <IconButton
        label={soundOn ? "젤리 소리 끄기" : "젤리 소리 켜기"}
        disabled={false}
        onPress={toggleSound}
      >
        <SoundIcon on={soundOn} />
      </IconButton>
      <IconButton
        label={notesOn ? "먹이 소리 끄기" : "먹이 소리 켜기"}
        disabled={false}
        onPress={toggleNotes}
      >
        <NoteIcon on={notesOn} />
      </IconButton>
      {/* What a jelly is drawn as. Yours alone: the body is the same
          lattice either way, and nobody else's page is told. */}
      <IconButton
        label={shape === "ball" ? "젤리를 상자로" : "젤리를 공으로"}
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
      {room && mine && (
        <IconButton label="내 위치로" disabled={!connected} onPress={goToMine}>
          <LocationIcon />
        </IconButton>
      )}
    </div>
    {/* Down here rather than over the room: a connection is something to
        glance at, and the middle of the top is the room's own name. */}
    <p className={`hud-badge connection-badge is-${status.tone}`} role="status">
      <span className="connection-dot" aria-hidden="true" />
      {status.text}
      {/* The socket is the ordinary way in, so only the fallback is named. */}
      {status.tone === "live" && status.kind === "stream" && " · 텍스트 전송"}
    </p>
    {error && <p className="hud-badge error-badge" role="alert">{error}</p>}
    {popup === "notice" && (
      /* Said once, in the middle, with one way out of it. The panel that
         used to hold this said it for the whole visit, to everybody,
         whether or not they had read it. */
      <div className="hud-badge first-notice" role="alertdialog" aria-label="안내">
        <p>{notice}</p>
        <div className="lab-actions">
          <button type="button" onClick={() => setNotice(null)}>알겠어요</button>
        </div>
      </div>
    )}
    {/* The floor is a map, and a map says where it came from. USGS and NASA
        ask for nothing; the map this replaced came under ODbL, where the
        same line was a licence condition. See `src/world/moon.ts`. */}
    <p className="map-credit">{MAP_CREDIT}</p>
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
    {visitedTotal > 0 && (
      /* On the other side of the screen from the panel: it is a log of where
         somebody has been, not a control. */
      <VisitedRooms
        rooms={visited}
        total={visitedTotal}
        page={onPage}
        here={room?.code}
        canGo={connected && mine}
        open={visitedOpen}
        onPage={setVisitedPage}
        onGo={goToRoom}
        onClose={closeVisited}
      />
    )}
    <MoveStick onSteer={steer} />
  </main>;
}
