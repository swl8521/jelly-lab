import { useRef, useState } from "react";
import JellyCanvas, { type JellyCanvasHandle } from "./components/JellyCanvas";
import { materialPresets, type MaterialPreset } from "./physics/materialPresets";
import type { PhysicsRecord } from "./physics/diagnostics/PhysicsRecorder";
import type { PlaybackSpeed } from "./engine/SimulationSession";
import "./App.css";

function App() {
  const canvasRef = useRef<JellyCanvasHandle>(null);
  const [paused, setPaused] = useState(false);
  const [preset, setPreset] = useState<MaterialPreset>("standard");
  const [diagnosticsEnabled, setDiagnosticsEnabled] = useState(false);
  const [showParticles, setShowParticles] = useState(true);
  const [diagnostic, setDiagnostic] = useState<PhysicsRecord | null>(null);
  const [frictionEnabled, setFrictionEnabled] = useState(true);
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);

  function toggleDiagnostics(enabled: boolean) {
    canvasRef.current?.setDiagnosticsEnabled(enabled);
    setDiagnosticsEnabled(enabled);
  }

  function downloadDiagnostics() {
    const csv = canvasRef.current?.exportDiagnostics();
    if (!csv) return;
    // The run describes itself, so the file name matches the conditions in the rows.
    const run = canvasRef.current?.describeRun();
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = run
      ? `jelly-${run.preset}-${run.experiment}${run.manualInput ? "-manual" : ""}-diagnostics.csv`
      : `jelly-${preset}-diagnostics.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function togglePaused() {
    const next = !paused;
    canvasRef.current?.setPaused(next);
    setPaused(next);
  }

  function selectPreset(next: MaterialPreset) {
    if (next === preset) return;
    canvasRef.current?.reset(next);
    setPreset(next);
  }

  return (
    <main className="app">
      <JellyCanvas ref={canvasRef} onDiagnostics={setDiagnostic} />
      <section className="lab-panel" aria-labelledby="lab-title">
        <div className="lab-heading">
          <div>
            <p className="lab-eyebrow">JELLY LAB</p>
            <h1 id="lab-title">젤리 실험실</h1>
          </div>
          <span className={`simulation-status${paused ? " is-paused" : ""}`} role="status">
            {paused ? "일시정지" : "실행 중"}
          </span>
        </div>
        <p className="lab-intro">잡고, 당기고, 놓아보세요.</p>
        <fieldset className="material-picker">
          <legend>젤리의 탄성</legend>
          <div className="preset-options">
            {(Object.keys(materialPresets) as MaterialPreset[]).map((id) => (
              <label className={`preset-option${preset === id ? " is-selected" : ""}`} key={id}>
                <input
                  type="radio"
                  name="material"
                  value={id}
                  checked={preset === id}
                  onChange={() => selectPreset(id)}
                />
                <span>{materialPresets[id].label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="material-description">{materialPresets[preset].description}</p>
        <p className="preset-note">탄성을 바꾸면 처음 위치에서 다시 시작해요.</p>
        <div className="lab-actions">
          <button className="primary-action" type="button" onClick={togglePaused}>
            {paused ? "계속하기" : "일시정지"}
          </button>
          <button type="button" onClick={() => canvasRef.current?.reset(preset)}>
            처음으로
          </button>
        </div>
        <div className="playback-controls">
          <label htmlFor="playback-speed">재생 속도</label>
          <select id="playback-speed" value={playbackSpeed} onChange={(event) => {
            const speed = Number(event.target.value) as PlaybackSpeed;
            canvasRef.current?.setPlaybackSpeed(speed);
            setPlaybackSpeed(speed);
          }}>
            <option value={0.25}>0.25배</option>
            <option value={0.5}>0.5배</option>
            <option value={1}>1배</option>
          </select>
          <button type="button" disabled={!paused} onClick={() => canvasRef.current?.stepOnce()}>한 스텝</button>
        </div>
        <p className="lab-help">
          {paused ? "한 스텝은 1/60초씩 진행해요. 카메라도 돌려 살펴보세요." : "젤리는 드래그로, 카메라는 빈 공간을 드래그해 움직여요."}
        </p>
        <fieldset className="experiment-controls">
          <legend>반복 실험</legend>
          <div className="lab-actions">
            <button type="button" disabled={paused} onClick={() => canvasRef.current?.startExperiment("push")}>밀기 낙하</button>
            <button type="button" disabled={paused} onClick={() => canvasRef.current?.startExperiment("spin")}>회전 낙하</button>
          </div>
          <p className="lab-help">처음 위치에서 같은 자극으로 다시 시작해요.</p>
        </fieldset>
        <label className="view-toggle">
          <input type="checkbox" checked={frictionEnabled} onChange={(event) => {
            setFrictionEnabled(event.target.checked);
            canvasRef.current?.setFrictionEnabled(event.target.checked);
          }} />
          바닥 마찰
        </label>
        <label className="view-toggle">
          <input type="checkbox" checked={diagnosticsEnabled} onChange={(event) => toggleDiagnostics(event.target.checked)} />
          진단 보기
        </label>
      </section>
      {diagnosticsEnabled && (
        <section className="diagnostics-panel" aria-labelledby="diagnostics-title">
          <h2 id="diagnostics-title">물리 진단</h2>
          <label className="view-toggle">
            <input type="checkbox" checked={showParticles} onChange={(event) => {
              setShowParticles(event.target.checked);
              canvasRef.current?.setParticlesVisible(event.target.checked);
            }} />
            입자 표시
          </label>
          {diagnostic ? (
            <dl className="diagnostic-values">
              <div><dt>물리 스텝</dt><dd>{diagnostic.step}</dd></div>
              <div><dt>시뮬레이션 시간</dt><dd>{diagnostic.time.toFixed(2)} s</dd></div>
              <div><dt>평균 체적 오차</dt><dd>{(diagnostic.snapshot.averageRelativeVolumeError * 100).toFixed(2)}%</dd></div>
              <div><dt>최대 체적 오차</dt><dd>{(diagnostic.snapshot.maxRelativeVolumeError * 100).toFixed(2)}%</dd></div>
              <div><dt>뒤집힌 사면체</dt><dd>{diagnostic.snapshot.invertedTetrahedronCount}</dd></div>
              <div><dt>운동에너지</dt><dd>{diagnostic.snapshot.kineticEnergy.toExponential(2)}</dd></div>
              <div><dt>Y축 각운동량</dt><dd>{diagnostic.snapshot.angularMomentum.y.toExponential(2)}</dd></div>
            </dl>
          ) : <p className="lab-help">측정을 준비하고 있어요.</p>}
          <p className="lab-help">초당 최대 4회 갱신 · 최근 1,200개 기록<br />체적 오차는 사면체별 오차예요.<br />CSV에는 실험 종류·물성·마찰·재생 속도가 행마다 기록돼요.</p>
          <button type="button" className="export-button" disabled={!diagnostic} onClick={downloadDiagnostics}>기록 CSV 저장</button>
        </section>
      )}
    </main>
  );
}

export default App;
