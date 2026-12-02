import { useEffect, useState, type RefObject } from "react";
import type { JellyCanvasHandle } from "./JellyCanvas";

export function PerformancePanel({ canvasRef }: { canvasRef: RefObject<JellyCanvasHandle | null> }) {
  const [enabled, setEnabled] = useState(false);
  const [excluded, setExcluded] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [sample, setSample] = useState<ReturnType<JellyCanvasHandle["getPerformance"]>>(null);
  useEffect(() => {
    canvasRef.current?.setPerformanceOptions(enabled, excluded, reduced);
    if (!enabled) return;
    const timer = window.setInterval(() => setSample(canvasRef.current?.getPerformance() ?? null), 500);
    return () => window.clearInterval(timer);
  }, [canvasRef, enabled, excluded, reduced]);
  return <details onToggle={(event) => setEnabled(event.currentTarget.open)}>
    <summary>성능 비교</summary>
    <label className="view-toggle"><input type="checkbox" checked={excluded} onChange={(event) => setExcluded(event.target.checked)} />물리 제외 (현재 모양 고정)</label>
    <label className="view-toggle"><input type="checkbox" checked={reduced} onChange={(event) => setReduced(event.target.checked)} />렌더 품질 낮추기</label>
    <p className="lab-help">물리 제외 중에도 카메라와 렌더링은 계속됩니다. 품질 비교는 해상도 1배·그림자/투과 OFF. 닫으면 원래 설정으로 돌아갑니다.</p>
    {enabled && sample && <dl className="diagnostic-values">
      <div><dt>FPS / 표본</dt><dd>{sample.fps.toFixed(1)} / {sample.samples}</dd></div>
      <div><dt>프레임 평균 / p95</dt><dd>{sample.frame.toFixed(1)} / {sample.p95.toFixed(1)} ms</dd></div>
      <div><dt>시뮬레이션 CPU</dt><dd>{sample.simulation.toFixed(2)} ms</dd></div>
      <div><dt>메시·진단·카메라 CPU</dt><dd>{sample.mesh.toFixed(2)} ms</dd></div>
      <div><dt>렌더 제출 CPU</dt><dd>{sample.render.toFixed(2)} ms</dd></div>
    </dl>}
    <p className="lab-help">최근 최대 120프레임·0.5초 갱신. 시뮬레이션에는 안료 확산 포함. 렌더 제출은 GPU 전체 시간이 아닙니다. 조건 변경 후 5초 기다려 비교하세요.</p>
  </details>;
}
