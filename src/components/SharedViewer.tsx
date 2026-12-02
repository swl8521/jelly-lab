import { useEffect, useRef, useState } from "react";
import { SceneManager } from "../engine/SceneManager";
import { isSharedSnapshot, type SharedSnapshot } from "../shared/SharedWorld";
import { jellyAppearanceOf } from "../objects/Jelly";
import "../App.css";

export default function SharedViewer() {
  const container = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("연결 중");
  const [snapshot, setSnapshot] = useState<SharedSnapshot | null>(null);
  const [you, setYou] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!container.current) return;
    let manager: SceneManager;
    try { manager = new SceneManager(container.current); }
    catch {
      const timer = window.setTimeout(() => setStatus("WebGL 초기화 실패"), 0);
      return () => window.clearTimeout(timer);
    }
    manager.enableSharedViewer();
    manager.start();
    const observer = new ResizeObserver(() => {
      if (container.current) manager.resize(container.current.clientWidth, container.current.clientHeight);
    });
    observer.observe(container.current);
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
          if (!isSharedSnapshot(data)) { setStatus("서버 데이터 형식 오류"); return; }
          manager.receiveSharedSnapshot(data);
          lastMessage = performance.now();
          setSnapshot(data);
          // Only the first message of a connection carries it.
          if (data.you !== undefined) setYou(data.you);
          setStatus("연결됨");
        } catch { setStatus("서버 데이터 해석 오류"); }
      };
      events.onerror = () => setStatus("연결 끊김 · 자동 재연결 중");
    };
    connect();
    const stale = window.setInterval(() => {
      if (events.readyState === EventSource.CLOSED || performance.now() - lastMessage > 5000) {
        setStatus("서버 연결 재시도 중");
        connect();
      } else if (performance.now() - lastMessage > 3000) setStatus("서버 응답 대기 중");
    }, 1000);
    return () => { clearInterval(stale); events.close(); observer.disconnect(); manager.dispose(); };
  }, []);

  const connected = status === "연결됨";
  const mine = you !== null && snapshot?.bodies.some((body) => body.owner === you);
  const myColor = you === null ? null : jellyAppearanceOf(you - 1);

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
    <section className="lab-panel">
      <h1>공유 젤리 · 1번 방</h1>
      <p role="status">{status}</p>
      <p className="lab-help">
        같은 주소를 여러 브라우저에서 여세요. 카메라는 각자 움직이고 젤리 상태는 서버에서 공유합니다.
      </p>
      <div className="lab-actions">
        <button type="button" onClick={() => changeJelly("POST")} disabled={!connected || mine}>
          내 젤리 넣기
        </button>
        <button type="button" onClick={() => changeJelly("DELETE")} disabled={!connected || !mine}>
          내 젤리 빼기
        </button>
      </div>
      {myColor && (
        <p className="lab-help">
          <span className="color-dot" style={{ background: `#${myColor.color.toString(16).padStart(6, "0")}` }} />
          내 젤리는 <strong>{myColor.label}</strong>이에요. {mine ? "방에 들어가 있어요." : "아직 넣지 않았어요."}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {snapshot && <dl className="diagnostic-values">
        <div><dt>방 안의 젤리</dt><dd>{snapshot.bodies.length}개</dd></div>
        <div><dt>월드 / 스텝</dt><dd>{snapshot.epoch} / {snapshot.step}</dd></div>
        <div><dt>서버 시간</dt><dd>{snapshot.simulationTime.toFixed(2)} s</dd></div>
        <div><dt>서버 최근 1스텝 CPU</dt><dd>{snapshot.stepMs.toFixed(2)} ms</dd></div>
      </dl>}
      <p className="lab-help">
        잡아서 움직이기는 다음 단계입니다. 자리를 비우면 2분 뒤 내 젤리가 빠져 다른 사람에게 자리를 내줍니다.
      </p>
      <a href="/">로컬 실험실로 돌아가기</a>
    </section>
  </main>;
}
