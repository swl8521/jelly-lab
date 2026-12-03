import { isSharedSnapshot, type SharedSnapshot } from "./SharedWorld";
import { decodeSnapshot } from "./snapshotCodec";
import { mergeSnapshot } from "./snapshotMerge";

/**
 * How the viewer gets snapshots: a socket carrying bytes, or the event stream
 * carrying text.
 *
 * The socket is what the room prefers, because the same snapshot as bytes is
 * a fraction of its size as JSON. The stream stays because a socket does not
 * get through everywhere - some company networks and older proxies refuse the
 * upgrade - and a room nobody can watch is worse than a room that costs more
 * to watch. Whichever is in use, the viewer above this sees one kind of
 * snapshot and does not care which arrived.
 */
export type TransportKind = "socket" | "stream";

export type ConnectionTone = "live" | "waiting" | "broken";

export interface ConnectionStatus {
  tone: ConnectionTone;
  text: string;
  /** Which transport this status is about, for the panel to show. */
  kind: TransportKind;
}

/** A message that has not been read yet; the bytes or the text of a snapshot. */
export interface SharedSocket {
  binaryType: string;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  close(): void;
}

export interface SharedStream {
  onopen: (() => void) | null;
  onmessage: ((event: { data: string }) => void) | null;
  onerror: (() => void) | null;
  close(): void;
}

export interface TransportHandlers {
  onSnapshot(snapshot: SharedSnapshot, kind: TransportKind): void;
  onStatus(status: ConnectionStatus): void;
}

export interface TransportOptions {
  /** Where the room is, for tests that do not have a page to read it from. */
  origin?: string;
  openSocket?: ((url: string) => SharedSocket) | null;
  openStream?: (url: string) => SharedStream;
  now?: () => number;
}

/** Nothing heard for this long means the connection is remade. */
export const SILENCE_BEFORE_RECONNECT_MS = 5000;

/** Nothing heard for this long is worth saying, without giving up yet. */
export const SILENCE_BEFORE_WAITING_MS = 3000;

export const SOCKET_PATH = "/api/shared/socket";
export const STREAM_PATH = "/api/shared/events";

function socketUrl(origin: string): string {
  const url = new URL(SOCKET_PATH, origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return url.href;
}

function defaultSocket(url: string): SharedSocket {
  // The browser's own WebSocket, seen through the small part of it used here.
  return new WebSocket(url) as unknown as SharedSocket;
}

function defaultStream(url: string): SharedStream {
  return new EventSource(url) as unknown as SharedStream;
}

export interface SharedConnection {
  /** Called on a timer: remakes a connection that has gone quiet. */
  check(): void;
  close(): void;
  /** Which transport is carrying snapshots now. */
  readonly kind: TransportKind;
}

/**
 * Keeps one connection to the room, on whichever transport works.
 *
 * A socket that never delivers a snapshot is taken as blocked rather than
 * unlucky, and this client stays on the event stream for the rest of the page:
 * retrying a transport the network refuses would leave the room frozen on
 * every reconnect. A socket that worked once and then dropped is retried,
 * because that is an ordinary disconnection.
 */
export function connectShared(
  handlers: TransportHandlers,
  options: TransportOptions = {},
): SharedConnection {
  const origin = options.origin ?? window.location.href;
  const openSocket = options.openSocket === undefined ? defaultSocket : options.openSocket;
  const openStream = options.openStream ?? defaultStream;
  const now = options.now ?? (() => performance.now());

  let socket: SharedSocket | null = null;
  let stream: SharedStream | null = null;
  let kind: TransportKind = "stream";
  let socketAllowed = openSocket !== null;
  /** Whether a socket has ever delivered a snapshot on this page. */
  let socketProven = false;
  let deliveredHere = false;
  let lastMessage = now();
  let closed = false;
  /** The last whole snapshot, which a near-only message is filled in from. */
  let whole: SharedSnapshot | null = null;

  const status = (tone: ConnectionTone, text: string) => {
    handlers.onStatus({ tone, text, kind });
  };

  const deliver = (snapshot: SharedSnapshot) => {
    lastMessage = now();
    deliveredHere = true;
    if (kind === "socket") socketProven = true;
    // Above this, every snapshot is complete: that a far jelly was last
    // mentioned three messages ago is the transport's business.
    whole = mergeSnapshot(whole, snapshot);
    handlers.onSnapshot(whole, kind);
    status("live", "연결됨");
  };

  const drop = () => {
    socket?.close();
    stream?.close();
    socket = null;
    stream = null;
  };

  const connect = () => {
    if (closed) return;
    drop();
    deliveredHere = false;
    lastMessage = now();
    // A new connection is told the room again; nothing carries over.
    whole = null;

    if (socketAllowed && openSocket) {
      kind = "socket";
      const opened = openSocket(socketUrl(origin));
      socket = opened;
      opened.binaryType = "arraybuffer";
      opened.onopen = () => { lastMessage = now(); };
      opened.onmessage = (event) => {
        const data = event.data;
        if (!(data instanceof ArrayBuffer)) {
          status("broken", "서버 데이터 형식 오류");
          return;
        }

        const snapshot = decodeSnapshot(new Uint8Array(data));
        if (snapshot === null || !isSharedSnapshot(snapshot)) {
          status("broken", "서버 데이터 형식 오류");
          return;
        }
        deliver(snapshot);
      };
      opened.onerror = () => { status("waiting", "연결 끊김 · 자동 재연결 중"); };
      opened.onclose = () => {
        if (socket !== opened) return;
        socket = null;

        // Never once worked: this network does not pass a socket through, and
        // the text stream is the way in.
        if (!socketProven && !deliveredHere) {
          socketAllowed = false;
          connect();
          return;
        }
        status("waiting", "연결 끊김 · 자동 재연결 중");
      };
      return;
    }

    kind = "stream";
    const opened = openStream(new URL(STREAM_PATH, origin).href);
    stream = opened;
    opened.onopen = () => { lastMessage = now(); };
    opened.onmessage = (event) => {
      try {
        const data: unknown = JSON.parse(event.data);
        if (!isSharedSnapshot(data)) {
          status("broken", "서버 데이터 형식 오류");
          return;
        }
        deliver(data);
      } catch {
        status("broken", "서버 데이터 해석 오류");
      }
    };
    opened.onerror = () => { status("waiting", "연결 끊김 · 자동 재연결 중"); };
  };

  connect();

  return {
    get kind() { return kind; },
    check() {
      if (closed) return;
      const quiet = now() - lastMessage;
      if (quiet > SILENCE_BEFORE_RECONNECT_MS) {
        status("waiting", "서버 연결 재시도 중");
        connect();
      } else if (quiet > SILENCE_BEFORE_WAITING_MS) {
        status("waiting", "서버 응답 대기 중");
      }
    },
    close() {
      closed = true;
      drop();
    },
  };
}
