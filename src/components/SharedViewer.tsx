import { useEffect, useRef, useState } from "react";
import { SceneManager } from "../engine/SceneManager";
import {
  COLOR_PRICE, IDLE_MS, SIZE_PRICE, SPEED_PRICE, SPEED_STEPS, TRAVEL_PRICE,
  type SharedSnapshot,
} from "../shared/SharedWorld";
import { hasLeftCell } from "../shared/aoi";
import { viewFollowing, viewToReport } from "../shared/cameraFollow";
import { connectShared, type ConnectionStatus } from "../shared/sharedTransport";
import { jellyAppearanceOf } from "../objects/Jelly";
import { JellyColorMenu } from "./JellyColorMenu";
import { PanelGrip } from "./PanelGrip";
import { readSoundPreference, writeSoundPreference } from "../audio/soundPreference";
import { hexOf } from "../objects/colorPreview";
import { PAN_STEP, TURN_STEP, ZOOM_STEP } from "../engine/cameraMoves";
import "../App.css";

/** How many rooms one page of the visited list holds. */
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
function VisitedRooms({ rooms, total, page, here, canGo, open, onPage, onGo, onClose }: {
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
}) {
  const pages = Math.max(1, Math.ceil(total / VISITED_PAGE));

  return <aside
    className={`visited-panel${open ? " is-open" : ""}`}
    aria-label="다녀온 방"
  >
    <div className="visited-heading">
      <h2>다녀온 방 {total}곳</h2>
      {/* Only a narrow screen shows this: there the list is a sheet over the
          room rather than a card beside it. */}
      <button type="button" className="visited-close" onClick={onClose}>닫기</button>
    </div>
    <p className="visited-note">방을 누르면 {TRAVEL_PRICE}코인으로 그 방에 갑니다.</p>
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
}

/**
 * Buttons that move the jelly: four ways along the floor, and a jump.
 *
 * A finger has no arrow keys. Dragging the jelly works, but dragging is a
 * hand on the body rather than steering - it is hard to aim and it fights
 * the camera - so a touch screen needs the same four directions a keyboard
 * has. Held down rather than tapped: the steering loop sends a shove every
 * fiftieth of a second while a direction is down, exactly as for a key.
 */
function MovePad({ onPress, onRelease, onJump }: {
  onPress: (code: string) => void;
  onRelease: (code: string) => void;
  onJump: () => void;
}) {
  /** A button that counts as held for as long as a finger is on it. */
  const held = (code: string, label: string, mark: string, where: string) => (
    <button
      type="button"
      className={`move-${where}`}
      aria-label={label}
      // Capture, so a finger that slides off the button still lets go of it
      // when it lifts: otherwise the jelly keeps being shoved.
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        onPress(code);
      }}
      onPointerUp={() => onRelease(code)}
      onPointerCancel={() => onRelease(code)}
      onLostPointerCapture={() => onRelease(code)}
    >
      {mark}
    </button>
  );

  return <div className="move-pad" role="group" aria-label="젤리 조작">
    {held("PadUp", "앞으로", "↑", "up")}
    {held("PadLeft", "왼쪽으로", "←", "left")}
    <button type="button" className="move-jump" aria-label="점프" onClick={onJump}>
      점프
    </button>
    {held("PadRight", "오른쪽으로", "→", "right")}
    {held("PadDown", "뒤로", "↓", "down")}
  </div>;
}

/**
 * Buttons that move the camera: turn, zoom, slide, and back to my jelly.
 *
 * A mouse has a wheel, a middle button and a modifier key. A finger has
 * none of them, so on a touch screen the only way to look around is a
 * button. Shown where there is no hover, which is what "touch screen"
 * amounts to in CSS.
 */
function CameraPad({ onTurn, onZoom, onPan, onHome }: {
  onTurn: (radians: number) => void;
  onZoom: (factor: number) => void;
  onPan: (right: number, ahead: number) => void;
  onHome: () => void;
}) {
  return <div className="camera-pad" role="group" aria-label="화면 조절">
    <button type="button" aria-label="왼쪽으로 돌리기" onClick={() => onTurn(-TURN_STEP)}>↺</button>
    <button type="button" aria-label="위로" onClick={() => onPan(0, PAN_STEP)}>↑</button>
    <button type="button" aria-label="오른쪽으로 돌리기" onClick={() => onTurn(TURN_STEP)}>↻</button>
    <button type="button" aria-label="왼쪽으로" onClick={() => onPan(-PAN_STEP, 0)}>←</button>
    <button type="button" aria-label="내 젤리 보기" onClick={onHome}>◎</button>
    <button type="button" aria-label="오른쪽으로" onClick={() => onPan(PAN_STEP, 0)}>→</button>
    <button type="button" aria-label="확대" onClick={() => onZoom(1 / ZOOM_STEP)}>＋</button>
    <button type="button" aria-label="아래로" onClick={() => onPan(0, -PAN_STEP)}>↓</button>
    <button type="button" aria-label="축소" onClick={() => onZoom(ZOOM_STEP)}>－</button>
  </div>;
}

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
  const [snapshot, setSnapshot] = useState<SharedSnapshot | null>(null);
  const [you, setYou] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [panelOpen, setPanelOpen] = useState(true);
  const [soundOn, setSoundOn] = useState(readSoundPreference);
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
  const [wallet, setWallet] = useState({ coins: 0, speed: 0 });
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
   * Asks the room where this client's jelly is and goes there.
   *
   * Set up by the effect that owns the view reports, because that is what
   * has to agree about where this page is looking. The button calls it when
   * the jelly is not in the payload to be found locally.
   */
  const findJelly = useRef<(() => void) | null>(null);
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
   * When this client last sent the room anything.
   *
   * Zero until the page is up: the clock is started where the watch on it
   * is, because reading one during a render is reading something that can
   * change between renders.
   */
  const acted = useRef(0);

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
    manager.start();
    scene.current = manager;
    const observer = new ResizeObserver(() => {
      if (container.current) manager.resize(container.current.clientWidth, container.current.clientHeight);
    });
    observer.observe(container.current);

    // Right click paints, but only the jelly this client owns. The server
    // checks again; this just keeps the menu from opening on someone else's.
    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      const picked = manager.pickJellyAt(event.clientX, event.clientY);
      const own = picked !== null && manager.isSharedJellyMine(picked);
      setColorMenu(own ? { x: event.clientX, y: event.clientY } : null);
    };

    container.current.addEventListener("contextmenu", onContextMenu);
    const canvas = container.current;

    // Arrow keys and WASD shove the jelly along the floor, away from the
    // viewer rather than along a fixed axis.
    const held = steering.current;
    const axes: Record<string, [number, number]> = {
      ArrowUp: [0, 1], KeyW: [0, 1], PadUp: [0, 1],
      ArrowDown: [0, -1], KeyS: [0, -1], PadDown: [0, -1],
      ArrowLeft: [-1, 0], KeyA: [-1, 0], PadLeft: [-1, 0],
      ArrowRight: [1, 0], KeyD: [1, 0], PadRight: [1, 0],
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
        jumpNow();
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
      if (held.size === 0) return;

      let sideways = 0;
      let forward = 0;
      for (const code of held) {
        const [side, ahead] = axes[code];
        sideways += side;
        forward += ahead;
      }
      if (sideways === 0 && forward === 0) return;

      const view = manager.getViewForward();
      const right = { x: -view.z, z: view.x };

      acted.current = Date.now();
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
      acted.current = Date.now();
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
        setSnapshot(data);
        // Only the first message of a connection carries it. Dragging can
        // only be set up once this client knows which jelly is its own.
        if (data.you !== undefined) {
          setYou(data.you);
          manager.enableSharedDrag(data.you, sender);
        }
      },
      onStatus: setStatus,
    });
    const stale = window.setInterval(() => connection.check(), 1000);
    acted.current = Date.now();

    /**
     * Stops watching once the room has let go of this client.
     *
     * The same five minutes the server counts, from the same messages: every
     * one of them stamps `acted`. Streaming on after that would be drawing a
     * room this client is no longer in, with its jelly missing and nothing
     * saying why.
     */
    const readWallet = () => {
      void fetch("/api/shared/wallet")
        .then((response) => (response.ok ? response.json() : null))
        .then((value) => {
          if (value && typeof value.coins === "number" && typeof value.speed === "number") {
            setWallet({ coins: value.coins, speed: value.speed });
          }
        })
        .catch(() => {});
    };
    readWallet();
    // Twice a second: eating is what changes it, and a purse that lags
    // behind what the floor has given you reads as food that did nothing.
    const purse = window.setInterval(readWallet, 500);

    const idling = window.setInterval(() => {
      if (Date.now() - acted.current < IDLE_MS) return;
      setIdle(true);
      connection.close();
    }, 5000);

    // Where this viewer is looking decides which region the room sends, so
    // panning the camera is how you go somewhere else. Only a crossing into
    // another region is worth a message: inside one, the room would do the
    // same thing with the news.
    let reported: { x: number; z: number } | null = null;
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
          if (typeof place?.x !== "number" || typeof place?.z !== "number") return;
          if (!Number.isFinite(place.x) || !Number.isFinite(place.z)) return;

          manager.moveViewTo({ x: place.x, z: place.z });
          reported = { x: place.x, z: place.z };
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
      // The jelly moves under its own force and the camera keeps up with it:
      // when it has walked into another room, and when it has got further
      // than `FOLLOW_SLACK` from the middle of the view. Nearer than that the
      // camera is the player's to aim, and dragging the view back onto the
      // jelly every quarter second would fight them for it.
      const own = manager.getOwnCentre();
      if (!own) findMyJelly();

      const chase = viewFollowing(manager.getViewCentre(), own);
      if (chase) manager.moveViewTo(chase);

      // While following, the room this client is sent is the room its jelly
      // is in rather than the one the camera is aimed at. The camera catches
      // up on its own; the jelly must not be lost in the meantime.
      const centre = viewToReport(manager.getViewCentre(), own);
      if (!hasLeftCell(reported, centre)) return;

      reported = centre;
      acted.current = Date.now();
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
      connection.close();
      observer.disconnect();
      scene.current = null;
      manager.dispose();
    };
  }, []);


  const connected = status.tone === "live";
  const mine = you !== null && snapshot?.bodies.some((body) => body.owner === you);
  const myBody = you === null ? undefined : snapshot?.bodies.find((body) => body.owner === you);
  const myBodies = you === null ? [] : snapshot?.bodies.filter((body) => body.owner === you) ?? [];
  const myColor = you === null ? null : jellyAppearanceOf(you - 1);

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
  }, [visitedPage, snapshot?.code]);

  // Walking into rooms shortens the list from the back, so the page somebody
  // was on can stop existing.
  const visitedPages = Math.max(1, Math.ceil(visitedTotal / VISITED_PAGE));
  const onPage = Math.min(visitedPage, visitedPages - 1);

  /** Colour is bought like everything else, so this can be refused. */
  async function paint(color: number) {
    setError("");
    acted.current = Date.now();
    try {
      const response = await fetch("/api/shared/color", {
        method: "POST",
        headers: { "x-jelly-action": "color", "content-type": "application/json" },
        body: JSON.stringify({ color }),
      });
      if (!response.ok) setError(`색을 바꾸려면 ${COLOR_PRICE}코인이 필요해요.`);
    } catch { setError("서버에 연결할 수 없습니다."); }
  }

  /**
   * Jumps the jelly this client is moving.
   *
   * One request per press: the room refuses a jelly that is already in the
   * air, so holding it down would be asking to be told no every frame.
   */
  function jumpNow() {
    acted.current = Date.now();
    void fetch("/api/shared/jump", {
      method: "POST",
      headers: { "x-jelly-action": "jump" },
    }).catch(() => {});
  }

  /** Takes this client's jelly to a room it has been in, for coins. */
  async function goTo(code: string) {
    setError("");
    acted.current = Date.now();
    try {
      const response = await fetch("/api/shared/go", {
        method: "POST",
        headers: { "x-jelly-action": "go", "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (!response.ok) {
        setError(`${code} 방으로 가려면 ${TRAVEL_PRICE}코인이 필요하고, 그 방에 설 자리도 있어야 해요.`);
      }
    } catch { setError("서버에 연결할 수 없습니다."); }
  }

  /** Spends coins on a bigger or a faster jelly. */
  async function buy(what: "size" | "speed") {
    setError("");
    acted.current = Date.now();
    try {
      const response = await fetch("/api/shared/buy", {
        method: "POST",
        headers: { "x-jelly-action": "buy", "content-type": "application/json" },
        body: JSON.stringify({ what }),
      });
      if (!response.ok) {
        setError(what === "size"
          ? "코인이 모자라거나, 젤리가 더 커질 수 없어요."
          : "코인이 모자라거나, 속도를 더 올릴 수 없어요.");
      }
    } catch { setError("서버에 연결할 수 없습니다."); }
  }

  async function changeJelly(method: "POST" | "DELETE") {
    setError("");
    acted.current = Date.now();
    try {
      const response = await fetch("/api/shared/jelly", {
        method,
        headers: { "x-jelly-action": "jelly" },
      });
      if (response.ok) return;
      if (response.status === 409) setError("방이 가득 찼거나 이미 젤리를 가지고 있어요.");
      else if (response.status === 404) setError("빼낼 젤리가 없어요.");
      else setError("요청이 받아들여지지 않았어요.");
    } catch { setError("서버에 연결할 수 없습니다."); }
  }

  return <main className="app">
    <div ref={container} className="jelly-canvas" aria-label="서버와 공유하는 젤리" />
    {colorMenu && (
      <JellyColorMenu
        x={colorMenu.x}
        y={colorMenu.y}
        onClose={() => setColorMenu(null)}
        onPick={(color) => { void paint(color); }}
      />
    )}
    <p className={`hud-badge connection-badge is-${status.tone}`} role="status">
      <span className="connection-dot" aria-hidden="true" />
      {status.text}
      {/* The socket is the ordinary way in, so only the fallback is named. */}
      {status.tone === "live" && status.kind === "stream" && " · 텍스트 전송"}
    </p>
    {snapshot && (
      <p className="hud-badge count-badge">
        현재 젤리 {snapshot.bodies.length}
      </p>
    )}
    {idle && (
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
    <section id="shared-panel" className={`lab-panel${panelOpen ? "" : " is-collapsed"}`}>
      <PanelGrip open={panelOpen} controls="shared-panel" onChange={setPanelOpen} />
      {/* A room's code is its name: walk into the next one and this changes. */}
      <h1>{snapshot?.code ? `${snapshot.code} 방` : "공유 방"}</h1>
      <div className="lab-actions">
        <button type="button" onClick={() => changeJelly("POST")} disabled={!connected || mine}>
          젤리 추가
        </button>
        <button type="button" onClick={() => changeJelly("DELETE")} disabled={!connected || !mine}>
          {myBodies.length > 1 ? "내 젤리 모두 빼기" : "젤리 빼기"}
        </button>
      </div>
      {myColor && (
        <p className="lab-help">
          <span
            className="color-dot"
            style={{ background: hexOf(myBody?.color ?? myColor.color) }}
          />
          내 젤리 색상
        </p>
      )}
      {myBody && snapshot && (
        <div className="growth">
          {/* Food is money: eating does not make a jelly bigger any more, it
              pays for whatever its owner wanted. */}
          <p className="lab-help">
            코인 {wallet.coins}개 · 이 젤리가 모은 코인 {myBody.fed}개
          </p>
          {wallet.speed > 0 && (
            <p className="lab-help">속도 {wallet.speed}/{SPEED_STEPS}단계</p>
          )}
          <div className="lab-actions">
            <button
              type="button"
              disabled={!connected || wallet.coins < SIZE_PRICE || myBody.scale >= snapshot.scaleLimit}
              onClick={() => { void buy("size"); }}
            >
              몸집 키우기 {SIZE_PRICE}코인
            </button>
            <button
              type="button"
              disabled={!connected || wallet.coins < SPEED_PRICE || wallet.speed >= SPEED_STEPS}
              onClick={() => { void buy("speed"); }}
            >
              속도 올리기 {SPEED_PRICE}코인
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <p className="lab-help">
        이동 : 방향키 또는 WASD 또는 마우스, 점프 : 스페이스
      </p>
      <p className="lab-help">
        화면 : 끌어서 돌리기, 휠로 확대·축소, Ctrl+끌기로 옮기기.
        터치 화면에서는 왼쪽 버튼으로 젤리를 움직이고, 오른쪽 버튼으로 화면을 돌리고 옮기고 확대합니다.
      </p>
      {myBodies.length > 1 && (
        <p className="lab-help">
          젤리는 한 번에 하나만 움직여요. 움직일 젤리를 한 번 집으면 그 젤리가
          방향키와 스페이스를 받아요.
        </p>
      )}
      <div className="lab-actions">
        <button
          type="button"
          // Not disabled when the jelly is missing from the payload: that
          // is precisely when somebody needs it. Losing sight of your own
          // jelly is the most ordinary accident here - a fling has no speed
          // cap, and it can land in a room this page is not being sent.
          disabled={!connected}
          onClick={() => {
            const own = scene.current?.getOwnCentre();
            // Not on screen to be found: ask the room where it went.
            if (own) scene.current?.moveViewTo(own);
            else findJelly.current?.();
          }}
        >
          내 젤리로
        </button>
        {visitedTotal > 0 && (
          /* The way in on a narrow screen, where the list is a sheet rather
             than a card beside the room. */
          <button type="button" onClick={() => setVisitedOpen((open) => !open)}>
            {visitedOpen ? "방 목록 닫기" : `다녀온 방 ${visitedTotal}곳`}
          </button>
        )}
        <button type="button" onClick={() => {
          const next = !soundOn;
          setSoundOn(next);
          writeSoundPreference(next);
          scene.current?.setSoundEnabled(next);
        }}>
          {soundOn ? "소리 끄기" : "소리 켜기"}
        </button>
        <a className="action-link" href="/?lab=1">실험실로 가기</a>
      </div>
    </section>
    {visitedTotal > 0 && (
      /* On the other side of the screen from the panel: it is a log of where
         somebody has been, not a control. */
      <VisitedRooms
        rooms={visited}
        total={visitedTotal}
        page={onPage}
        here={snapshot?.code}
        canGo={connected && Boolean(myBody) && wallet.coins >= TRAVEL_PRICE}
        open={visitedOpen}
        onPage={setVisitedPage}
        onGo={(code) => { void goTo(code); }}
        onClose={() => setVisitedOpen(false)}
      />
    )}
    <MovePad
      onPress={(code) => steering.current.add(code)}
      onRelease={(code) => steering.current.delete(code)}
      onJump={jumpNow}
    />
    <CameraPad
      onTurn={(radians) => scene.current?.turnBy(radians)}
      onZoom={(factor) => scene.current?.zoomBy(factor)}
      onPan={(right, ahead) => scene.current?.panBy(right, ahead)}
      onHome={() => {
        const own = scene.current?.getOwnCentre();
        if (own) scene.current?.moveViewTo(own);
        else findJelly.current?.();
      }}
    />
  </main>;
}
