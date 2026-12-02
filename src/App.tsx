import { useEffect, useRef, useState } from "react";
import JellyCanvas, { type JellyCanvasHandle } from "./components/JellyCanvas";
import {
  adjustableCompliances, complianceLabels, complianceLimits, materialOf, materialPresets,
  type AdjustableCompliance, type MaterialPreset, type MaterialSettings,
} from "./physics/materialPresets";
import { MAX_DEMO_JELLY_COUNT } from "./physics/createDemoSimulation";
import type { PhysicsRecord } from "./physics/diagnostics/PhysicsRecorder";
import type { PlaybackSpeed } from "./engine/SimulationSession";
import type { RunSummary } from "./physics/diagnostics/RunSummaryAccumulator";
import { runKindLabels } from "./physics/diagnostics/RunMetadata";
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
  const [jellyCount, setJellyCount] = useState(1);
  const [bodyCollisionEnabled, setBodyCollisionEnabled] = useState(true);
  const [bondingEnabled, setBondingEnabled] = useState(true);
  const [colorMixingEnabled, setColorMixingEnabled] = useState(true);
  const [clayMode, setClayMode] = useState(false);
  const [polledBonds, setBondState] = useState({ count: 0, maturity: 0 });
  // Nothing can be bonded unless bonding is on with more than one jelly, and
  // the poll below stops in that case, so the last value must not linger.
  const bondState = jellyCount > 1 && bondingEnabled ? polledBonds : { count: 0, maturity: 0 };
  const [material, setMaterialState] = useState<MaterialSettings>(() => materialOf("standard"));
  const [custom, setCustom] = useState(false);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [slots, setSlots] = useState<{ A: RunSummary | null; B: RunSummary | null }>({ A: null, B: null });

  // The diagnostic record arrives at most 4 Hz, so this refresh costs nothing extra.
  useEffect(() => {
    setSummary(canvasRef.current?.getRunSummary() ?? null);
  }, [diagnostic]);

  // Bonds form and mature on their own, so the panel polls while that can happen.
  // Only then: a single jelly or bonding off cannot change this state by itself.
  useEffect(() => {
    if (jellyCount < 2 || !bondingEnabled) return;
    const timer = window.setInterval(() => {
      setBondState(canvasRef.current?.getBondState() ?? { count: 0, maturity: 0 });
    }, 500);
    return () => window.clearInterval(timer);
  }, [jellyCount, bondingEnabled]);

  function saveSlot(slot: "A" | "B") {
    if (!summary) return;
    // Summaries are detached copies, so a later reset cannot change a saved slot.
    setSlots((current) => ({ ...current, [slot]: summary }));
  }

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
      ? `jelly-${run.preset}-${run.experiment}${run.jellyCount > 1 ? `-x${run.jellyCount}` : ""}${run.manualInput ? "-manual" : ""}-diagnostics.csv`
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
    if (next === preset && !custom) return;
    canvasRef.current?.reset(next);
    syncMaterial();
    setPreset(next);
  }

  // The session owns the values, so read them back after every change.
  function syncMaterial() {
    const current = canvasRef.current?.getMaterial();
    if (current) setMaterialState(current);
    setCustom(canvasRef.current?.isCustomMaterial() ?? false);
  }

  function changeCompliance(key: AdjustableCompliance, value: number) {
    canvasRef.current?.setMaterial({ ...material, [key]: value });
    syncMaterial();
  }

  function restorePreset() {
    canvasRef.current?.restorePreset();
    syncMaterial();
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
              <label className={`preset-option${preset === id && !custom ? " is-selected" : ""}`} key={id}>
                <input
                  type="radio"
                  name="material"
                  value={id}
                  checked={preset === id && !custom}
                  onChange={() => selectPreset(id)}
                />
                <span>{materialPresets[id].label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="material-description">
          {custom ? "직접 정한 값으로 움직여요." : materialPresets[preset].description}
        </p>
        <p className="preset-note">탄성을 바꾸면 처음 위치에서 다시 시작해요.</p>
        <details className="advanced-material">
          <summary>직접 조절{custom ? " (사용 중)" : ""}</summary>
          <p className="lab-help">
            값이 클수록 부드러워요. 바꾸면 처음 위치에서 다시 시작해요.
            범위는 안정성을 확인한 구간으로 제한돼요.
          </p>
          {adjustableCompliances.map((key) => {
            const { min, max } = complianceLimits[key];
            // Log scale: one slider step is a constant ratio, not a constant amount.
            const position = Math.log10(material[key] / min) / Math.log10(max / min);
            return (
              <label className="compliance-slider" key={key}>
                <span>{complianceLabels[key]}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={position}
                  aria-label={`${complianceLabels[key]} compliance`}
                  onChange={(event) => changeCompliance(
                    key, min * (max / min) ** Number(event.target.value),
                  )}
                />
                <output>{material[key].toExponential(1)}</output>
              </label>
            );
          })}
          <button type="button" disabled={!custom} onClick={restorePreset}>
            {materialPresets[preset].label} 값으로 되돌리기
          </button>
          <p className="lab-help">
            체적 compliance는 거리 제약과 단위가 달라 같은 슬라이더로 다루지 않아요. 0으로 둡니다.
          </p>
        </details>
        <div className="playback-controls">
          <label htmlFor="jelly-count">젤리 수</label>
          <select id="jelly-count" value={jellyCount} onChange={(event) => {
            const count = Number(event.target.value);
            canvasRef.current?.setJellyCount(count);
            setJellyCount(count);
            syncMaterial();
          }}>
            {Array.from({ length: MAX_DEMO_JELLY_COUNT }, (_, i) => i + 1).map((count) => (
              <option key={count} value={count}>{count}개</option>
            ))}
          </select>
        </div>
        <p className="lab-help">
          {jellyCount > 1
            ? "서로 떨어진 자리에서 시작해요. 하나를 끌어다 붙여 보세요."
            : "젤리를 늘리면 서로 떨어진 자리에서 같이 떨어져요."}
        </p>
        <label className="view-toggle">
          <input type="checkbox" checked={clayMode} onChange={(event) => {
            setClayMode(event.target.checked);
            canvasRef.current?.setShapeRelaxationEnabled(event.target.checked);
          }} />
          찰흙처럼 (모양을 기억하지 않아요)
        </label>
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
        {jellyCount > 1 && (
          <fieldset className="experiment-controls">
            <legend>젤리끼리</legend>
            <label className="view-toggle">
              <input type="checkbox" checked={bodyCollisionEnabled} onChange={(event) => {
                setBodyCollisionEnabled(event.target.checked);
                canvasRef.current?.setBodyCollisionEnabled(event.target.checked);
              }} />
              부딪히기
            </label>
            <label className="view-toggle">
              <input type="checkbox" checked={bondingEnabled} disabled={!bodyCollisionEnabled} onChange={(event) => {
                setBondingEnabled(event.target.checked);
                canvasRef.current?.setBondingEnabled(event.target.checked);
              }} />
              붙기
            </label>
            <label className="view-toggle">
              <input type="checkbox" checked={colorMixingEnabled} disabled={!bondingEnabled} onChange={(event) => {
                setColorMixingEnabled(event.target.checked);
                canvasRef.current?.setColorMixingEnabled(event.target.checked);
              }} />
              색 섞이기
            </label>
            <div className="lab-actions">
              <button type="button" disabled={bondState.count === 0} onClick={() => {
                canvasRef.current?.releaseBonds();
                setBondState({ count: 0, maturity: 0 });
              }}>
                떼어내기
              </button>
            </div>
            <p className="lab-help">
              {bondState.count === 0
                ? "닿으면 약하게 붙고, 붙어 있는 동안 점점 단단해져요."
                : `${bondState.count}곳이 붙었어요. 굳기 ${Math.round(bondState.maturity * 100)}%${
                  bondState.maturity >= 1
                    ? " — 완전히 하나예요. 당겨서는 떨어지지 않아요."
                    : " — 아직 당기면 떨어져요."
                }`}
            </p>
          </fieldset>
        )}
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
          <section className="summary-panel" aria-labelledby="summary-title">
            <h3 id="summary-title">실행 요약</h3>
            <p className="lab-help">
              아래 최댓값은 <strong>모든 물리 스텝</strong>을 집계한 값이에요.
              위 수치와 CSV는 초당 최대 4회 표본이라 충돌 순간의 최댓값을 놓칠 수 있어요.
            </p>
            {summary ? (
              <>
                <p className="summary-range">
                  집계 구간 {summary.fromTime.toFixed(2)}–{summary.toTime.toFixed(2)} s
                  ({summary.stepCount.toLocaleString()} 스텝) · 진단을 켠 뒤부터 집계해요.
                </p>
                <dl className="diagnostic-values">
                  <div><dt>최대 체적 오차</dt><dd>{(summary.maxRelativeVolumeError * 100).toFixed(2)}%</dd></div>
                  <div><dt>최대 평균 체적 오차</dt><dd>{(summary.maxAverageRelativeVolumeError * 100).toFixed(2)}%</dd></div>
                  <div><dt>최대 뒤집힘</dt><dd>{summary.maxInvertedTetrahedronCount}</dd></div>
                  <div><dt>최대 운동에너지</dt><dd>{summary.maxKineticEnergy.toExponential(2)}</dd></div>
                  <div><dt>최근 5초 최대 운동에너지</dt><dd>{summary.recentMaxKineticEnergy.toExponential(2)}</dd></div>
                  <div><dt>정지 시작</dt><dd>{summary.settledFromTime === null ? "아직 움직여요" : `${summary.settledFromTime.toFixed(2)} s`}</dd></div>
                </dl>
                <div className="lab-actions">
                  <button type="button" onClick={() => saveSlot("A")}>A에 저장</button>
                  <button type="button" onClick={() => saveSlot("B")}>B에 저장</button>
                  <button type="button" disabled={!slots.A && !slots.B} onClick={() => setSlots({ A: null, B: null })}>비교 비우기</button>
                </div>
              </>
            ) : <p className="lab-help">집계를 시작하고 있어요.</p>}
            {(slots.A || slots.B) && (
              <table className="comparison-table">
                <caption>비교 슬롯</caption>
                <thead>
                  <tr><th scope="col">항목</th><th scope="col">A</th><th scope="col">B</th></tr>
                </thead>
                <tbody>
                  {([
                    ["실험", (run: RunSummary) => runKindLabels[run.metadata.experiment]],
                    ["탄성", (run: RunSummary) => (run.metadata.preset === "custom"
                      ? "직접 조절" : materialPresets[run.metadata.preset].label)],
                    ["구조 compliance", (run: RunSummary) => run.metadata.complianceStructural.toExponential(1)],
                    ["마찰", (run: RunSummary) => `${run.floorFriction > 0 ? run.floorFriction : "없음"}${run.frictionChanged ? " (변경됨)" : ""}`],
                    ["젤리 수", (run: RunSummary) => `${run.metadata.jellyCount}개`],
                    ["재생 속도", (run: RunSummary) => `${run.metadata.playbackSpeed}배`],
                    ["직접 조작", (run: RunSummary) => (run.grabbed ? "있음" : "없음")],
                    ["집계 구간", (run: RunSummary) => `${run.fromTime.toFixed(1)}–${run.toTime.toFixed(1)} s`],
                    ["최대 체적 오차", (run: RunSummary) => `${(run.maxRelativeVolumeError * 100).toFixed(2)}%`],
                    ["최대 뒤집힘", (run: RunSummary) => `${run.maxInvertedTetrahedronCount}`],
                    ["최근 5초 운동에너지", (run: RunSummary) => run.recentMaxKineticEnergy.toExponential(2)],
                    ["정지 시작", (run: RunSummary) => (run.settledFromTime === null ? "미정지" : `${run.settledFromTime.toFixed(2)} s`)],
                  ] as const).map(([label, read]) => (
                    <tr key={label}>
                      <th scope="row">{label}</th>
                      <td>{slots.A ? read(slots.A) : "—"}</td>
                      <td>{slots.B ? read(slots.B) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </section>
      )}
    </main>
  );
}

export default App;
