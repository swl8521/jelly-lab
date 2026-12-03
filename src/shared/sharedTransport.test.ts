import { beforeEach, describe, expect, it } from "vitest";
import { SharedWorld } from "./SharedWorld";
import { encodeSnapshot } from "./snapshotCodec";
import {
  SILENCE_BEFORE_RECONNECT_MS, connectShared,
  type ConnectionStatus, type SharedSocket, type SharedStream, type TransportKind,
} from "./sharedTransport";

/** A socket the test drives: nothing arrives until the test says so. */
class FakeSocket implements SharedSocket {
  static opened: FakeSocket[] = [];
  binaryType = "";
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  readonly url: string;

  constructor(url: string) {
    this.url = url;
    FakeSocket.opened.push(this);
  }

  send(bytes: Uint8Array): void {
    // A socket hands over an ArrayBuffer once binaryType asks for one.
    this.onmessage?.({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
  }
  garbage(data: unknown): void { this.onmessage?.({ data }); }
  drop(): void { this.closed = true; this.onclose?.(); }
  close(): void { this.closed = true; }
}

class FakeStream implements SharedStream {
  static opened: FakeStream[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  readonly url: string;

  constructor(url: string) {
    this.url = url;
    FakeStream.opened.push(this);
  }

  send(text: string): void { this.onmessage?.({ data: text }); }
  close(): void { this.closed = true; }
}

function room(): SharedWorld {
  const world = new SharedWorld();
  world.addJelly("mine");
  world.advance(0.2);
  return world;
}

let clock = 0;
let statuses: ConnectionStatus[];
let arrivals: { sequence: number; kind: TransportKind }[];

beforeEach(() => {
  clock = 1000;
  statuses = [];
  arrivals = [];
  FakeSocket.opened = [];
  FakeStream.opened = [];
});

function open(options: { socket?: boolean } = {}) {
  return connectShared(
    {
      onSnapshot: (snapshot, kind) => arrivals.push({ sequence: snapshot.sequence, kind }),
      onStatus: (status) => statuses.push(status),
    },
    {
      origin: "https://jelly.example/",
      openSocket: options.socket === false ? null : (url) => new FakeSocket(url),
      openStream: (url) => new FakeStream(url),
      now: () => clock,
    },
  );
}

const latest = () => statuses[statuses.length - 1];

describe("how the viewer reaches the room", () => {
  it("opens a socket first, on the same host as the page", () => {
    open();

    expect(FakeStream.opened).toHaveLength(0);
    expect(FakeSocket.opened).toHaveLength(1);
    expect(FakeSocket.opened[0].url).toBe("wss://jelly.example/api/shared/socket");
  });

  it("reads a snapshot out of the bytes it is sent", () => {
    const connection = open();
    const snapshot = room().snapshot(1);

    FakeSocket.opened[0].send(encodeSnapshot(snapshot));

    expect(arrivals).toEqual([{ sequence: snapshot.sequence, kind: "socket" }]);
    expect(latest()).toEqual({ tone: "live", text: "연결됨", kind: "socket" });
    expect(connection.kind).toBe("socket");
  });

  it("asks for the bytes rather than a blob", () => {
    open();

    expect(FakeSocket.opened[0].binaryType).toBe("arraybuffer");
  });
});

describe("when a socket does not get through", () => {
  it("falls back to the event stream", () => {
    const connection = open();

    FakeSocket.opened[0].drop();

    expect(FakeStream.opened).toHaveLength(1);
    expect(FakeStream.opened[0].url).toBe("https://jelly.example/api/shared/events");
    expect(connection.kind).toBe("stream");
  });

  it("stays on the stream for the rest of the page", () => {
    const connection = open();
    FakeSocket.opened[0].drop();

    // Even a reconnect much later does not try the socket again: a network
    // that refuses the upgrade would refuse it every time, and the room would
    // stop between each attempt.
    clock += SILENCE_BEFORE_RECONNECT_MS + 1;
    connection.check();

    expect(FakeSocket.opened).toHaveLength(1);
    expect(FakeStream.opened).toHaveLength(2);
  });

  it("reads the stream's text as a snapshot", () => {
    open();
    FakeSocket.opened[0].drop();
    const snapshot = room().snapshot(2);

    FakeStream.opened[0].send(JSON.stringify(snapshot));

    expect(arrivals).toEqual([{ sequence: snapshot.sequence, kind: "stream" }]);
    expect(latest().kind).toBe("stream");
  });

  it("goes straight to the stream where there is no socket at all", () => {
    const connection = open({ socket: false });

    expect(FakeSocket.opened).toHaveLength(0);
    expect(FakeStream.opened).toHaveLength(1);
    expect(connection.kind).toBe("stream");
  });
});

describe("when a socket that worked drops", () => {
  it("is tried again, since that is an ordinary disconnection", () => {
    const connection = open();
    FakeSocket.opened[0].send(encodeSnapshot(room().snapshot()));

    FakeSocket.opened[0].drop();
    expect(latest()).toEqual({ tone: "waiting", text: "연결 끊김 · 자동 재연결 중", kind: "socket" });

    clock += SILENCE_BEFORE_RECONNECT_MS + 1;
    connection.check();

    expect(FakeSocket.opened).toHaveLength(2);
    expect(FakeStream.opened).toHaveLength(0);
  });

  it("says it is waiting before it gives up on a quiet connection", () => {
    const connection = open();
    FakeSocket.opened[0].send(encodeSnapshot(room().snapshot()));

    clock += 3500;
    connection.check();

    expect(latest()).toEqual({ tone: "waiting", text: "서버 응답 대기 중", kind: "socket" });
    expect(FakeSocket.opened).toHaveLength(1);
  });
});

describe("bytes that are not a snapshot", () => {
  it("are refused rather than drawn", () => {
    open();

    FakeSocket.opened[0].send(new Uint8Array([9, 9, 9]));

    expect(arrivals).toEqual([]);
    expect(latest()).toEqual({ tone: "broken", text: "서버 데이터 형식 오류", kind: "socket" });
  });

  it("are refused when the socket hands over text instead", () => {
    open();

    FakeSocket.opened[0].garbage("{}");

    expect(arrivals).toEqual([]);
    expect(latest().tone).toBe("broken");
  });

  it("do not count as the socket working", () => {
    const connection = open();
    FakeSocket.opened[0].send(new Uint8Array([9, 9, 9]));

    FakeSocket.opened[0].drop();

    expect(connection.kind).toBe("stream");
  });
});

describe("closing the viewer", () => {
  it("closes whatever is open and stops reconnecting", () => {
    const connection = open();

    connection.close();
    clock += SILENCE_BEFORE_RECONNECT_MS + 1;
    connection.check();

    expect(FakeSocket.opened[0].closed).toBe(true);
    expect(FakeSocket.opened).toHaveLength(1);
  });
});
