import { useEffect, useRef, useState } from "react";
import { SceneManager } from "../engine/SceneManager";
import { isSharedSnapshot, type SharedSnapshot } from "../shared/SharedWorld";
import "../App.css";

export default function SharedViewer() {
  const container = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("연결 중");
  const [snapshot, setSnapshot] = useState<SharedSnapshot | null>(null);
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
  async function reset() {
    setError("");
    try {
      const response = await fetch("/api/shared/reset", { method: "POST", headers: { "x-jelly-action": "reset" } });
      if (!response.ok) setError(response.status === 429 ? "잠시 후 다시 눌러주세요." : "다시 떨어뜨리기에 실패했습니다.");
    } catch { setError("서버에 연결할 수 없습니다."); }
  }
  return <main className="app">
    <div ref={container} className="jelly-canvas" aria-label="서버와 공유하는 젤리" />
    <section className="lab-panel">
      <h1>공유 젤리 · 1번 방</h1>
      <p role="status">{status}</p>
      <p className="lab-help">같은 주소를 두 브라우저에서 여세요. 카메라는 각자 움직이고 젤리 상태는 서버에서 공유합니다.</p>
      <button type="button" onClick={reset} disabled={status !== "연결됨"}>함께 다시 떨어뜨리기</button>
      {error && <p role="alert">{error}</p>}
      {snapshot && <dl className="diagnostic-values">
        <div><dt>월드 / 스텝</dt><dd>{snapshot.epoch} / {snapshot.step}</dd></div>
        <div><dt>서버 시간</dt><dd>{snapshot.simulationTime.toFixed(2)} s</dd></div>
        <div><dt>서버 최근 1스텝 CPU</dt><dd>{snapshot.stepMs.toFixed(2)} ms</dd></div>
      </dl>}
      <p className="lab-help">최소 공유 실험: 젤리 1개, 관찰과 공용 재시작. 추가·잡기는 다음 단계입니다. 연결이 끊기면 마지막 모양을 유지합니다.</p>
      <a href="/">로컬 실험실로 돌아가기</a>
    </section>
  </main>;
}
