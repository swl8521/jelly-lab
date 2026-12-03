import { useEffect, useRef, useState } from "react";
import { SceneManager } from "../engine/SceneManager";
import { isSharedSnapshot, type SharedSnapshot } from "../shared/SharedWorld";
import { jellyAppearanceOf } from "../objects/Jelly";
import { JellyColorMenu } from "./JellyColorMenu";
import { PanelGrip } from "./PanelGrip";
import { readSoundPreference, writeSoundPreference } from "../audio/soundPreference";
import { hexOf } from "../objects/colorPreview";
import "../App.css";

/**
 * How the connection is doing, carried alongside the words.
 *
 * The badge takes its colour from this rather than from matching the message,
 * so rewording a message cannot quietly turn the light the wrong colour.
 * Waiting covers anything that recovers on its own; broken is for what will
 * not come back without help.
 */
type ConnectionTone = "live" | "waiting" | "broken";

interface Connection {
  tone: ConnectionTone;
  text: string;
}

export default function SharedViewer() {
  const container = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Connection>({ tone: "waiting", text: "연결 중" });
  const [snapshot, setSnapshot] = useState<SharedSnapshot | null>(null);
  const [you, setYou] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [panelOpen, setPanelOpen] = useState(true);
  const [soundOn, setSoundOn] = useState(readSoundPreference);
  const scene = useRef<SceneManager | null>(null);
  const [colorMenu, setColorMenu] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (!container.current) return;
    let manager: SceneManager;
    try { manager = new SceneManager(container.current); }
    catch {
      const timer = window.setTimeout(() => setStatus({ tone: "broken", text: "WebGL 초기화 실패" }), 0);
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
    const held = new Set<string>();
    const axes: Record<string, [number, number]> = {
      ArrowUp: [0, 1], KeyW: [0, 1],
      ArrowDown: [0, -1], KeyS: [0, -1],
      ArrowLeft: [-1, 0], KeyA: [-1, 0],
      ArrowRight: [1, 0], KeyD: [1, 0],
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.code in axes)) return;
      // Typing in the colour picker is not steering.
      if (event.target instanceof HTMLInputElement) return;
      event.preventDefault();
      held.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => { held.delete(event.code); };
    const onBlur = () => held.clear();

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);

    const steering = window.setInterval(() => {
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

    let events: EventSource;
    let lastMessage = performance.now();
    const connect = () => {
      events?.close();
      events = new EventSource("/api/shared/events");
      lastMessage = performance.now();
      events.onopen = () => { manager.enableSharedViewer(); lastMessage = performance.now(); };
      events.onmessage = (event) => {
        try {
          const data: unknown = JSON.parse(event.data);
          if (!isSharedSnapshot(data)) { setStatus({ tone: "broken", text: "서버 데이터 형식 오류" }); return; }
          manager.receiveSharedSnapshot(data);
          lastMessage = performance.now();
          setSnapshot(data);
          // Only the first message of a connection carries it. Dragging can
          // only be set up once this client knows which jelly is its own.
          if (data.you !== undefined) {
            setYou(data.you);
            manager.enableSharedDrag(data.you, sender);
          }
          setStatus({ tone: "live", text: "연결됨" });
        } catch { setStatus({ tone: "broken", text: "서버 데이터 해석 오류" }); }
      };
      events.onerror = () => setStatus({ tone: "waiting", text: "연결 끊김 · 자동 재연결 중" });
    };
    connect();
    const stale = window.setInterval(() => {
      if (events.readyState === EventSource.CLOSED || performance.now() - lastMessage > 5000) {
        setStatus({ tone: "waiting", text: "서버 연결 재시도 중" });
        connect();
      } else if (performance.now() - lastMessage > 3000) setStatus({ tone: "waiting", text: "서버 응답 대기 중" });
    }, 1000);
    return () => {
      clearInterval(stale);
      clearInterval(steering);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      canvas.removeEventListener("contextmenu", onContextMenu);
      events.close();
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

  async function paint(color: number) {
    try {
      await fetch("/api/shared/color", {
        method: "POST",
        headers: { "x-jelly-action": "color", "content-type": "application/json" },
        body: JSON.stringify({ color }),
      });
    } catch { setError("서버에 연결할 수 없습니다."); }
  }

  async function changeJelly(method: "POST" | "DELETE") {
    setError("");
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
    </p>
    {snapshot && (
      <p className="hud-badge count-badge">현재 젤리 {snapshot.bodies.length}</p>
    )}
    <section id="shared-panel" className={`lab-panel${panelOpen ? "" : " is-collapsed"}`}>
      <PanelGrip open={panelOpen} controls="shared-panel" onChange={setPanelOpen} />
      <h1>1번 방</h1>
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
          <p className="lab-help">
            내 젤리 크기 {myBody.scale.toFixed(2)}배 / 최대 {snapshot.scaleLimit}배
          </p>
          <div
            className="growth-bar"
            role="progressbar"
            aria-label="내 젤리가 자란 정도"
            aria-valuemin={0}
            aria-valuemax={snapshot.piecesToFull}
            aria-valuenow={Math.min(myBody.fed, snapshot.piecesToFull)}
          >
            <span
              style={{
                width: `${Math.min(100, (myBody.fed / snapshot.piecesToFull) * 100)}%`,
              }}
            />
          </div>
          <p className="lab-help">
            {myBody.fed >= snapshot.piecesToFull
              ? "다 자랐어요. 남은 조각은 다른 젤리 몫이에요."
              : `먹은 조각 ${myBody.fed} / ${snapshot.piecesToFull}`}
          </p>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <p className="lab-help">
        내 젤리는 드래그나 방향키(WASD)로 움직여요. 빈 공간을 끌면 화면이 돌고,
        Ctrl을 누른 채 끌면 보는 위치를 옮겨요.
      </p>
      <div className="lab-actions">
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
  </main>;
}
