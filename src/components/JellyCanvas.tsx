import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { SceneManager } from "../engine/SceneManager";
import type { PhysicsRecord } from "../physics/diagnostics/PhysicsRecorder";
import type { MaterialPreset } from "../physics/materialPresets";
import type { PlaybackSpeed, ExperimentKind } from "../engine/SimulationSession";
import type { RunMetadata } from "../physics/diagnostics/RunMetadata";
import type { RunSummary } from "../physics/diagnostics/RunSummaryAccumulator";

export interface JellyCanvasHandle {
  setPaused(paused: boolean): void;
  reset(preset: MaterialPreset): void;
  setDiagnosticsEnabled(enabled: boolean): void;
  setParticlesVisible(visible: boolean): void;
  exportDiagnostics(): string;
  describeRun(): RunMetadata | null;
  getRunSummary(): RunSummary | null;
  setFrictionEnabled(enabled: boolean): void;
  setPlaybackSpeed(speed: PlaybackSpeed): void;
  stepOnce(): void;
  startExperiment(kind: ExperimentKind): void;
}

interface JellyCanvasProps {
  onDiagnostics: (record: PhysicsRecord | null) => void;
}

const JellyCanvas = forwardRef<JellyCanvasHandle, JellyCanvasProps>(function JellyCanvas({ onDiagnostics }, ref) {
  const containerRef = useRef<HTMLDivElement>(null);
  const managerRef = useRef<SceneManager | null>(null);

  useImperativeHandle(ref, () => ({
    setPaused: (paused) => managerRef.current?.setPaused(paused),
    reset: (preset) => managerRef.current?.reset(preset),
    setDiagnosticsEnabled: (enabled) => managerRef.current?.setDiagnosticsEnabled(enabled),
    setParticlesVisible: (visible) => managerRef.current?.setParticlesVisible(visible),
    exportDiagnostics: () => managerRef.current?.exportDiagnostics() ?? "",
    describeRun: () => managerRef.current?.describeRun() ?? null,
    getRunSummary: () => managerRef.current?.getRunSummary() ?? null,
    setFrictionEnabled: (enabled) => managerRef.current?.setFrictionEnabled(enabled),
    setPlaybackSpeed: (speed) => managerRef.current?.setPlaybackSpeed(speed),
    stepOnce: () => managerRef.current?.stepOnce(),
    startExperiment: (kind) => managerRef.current?.startExperiment(kind),
  }), []);

  useEffect(() => {
    const container = containerRef.current;

    if (!container) return;

    const sceneManager = new SceneManager(container, onDiagnostics);
    managerRef.current = sceneManager;

    sceneManager.start();

    const resizeObserver = new ResizeObserver(() => {
      sceneManager.resize(
        container.clientWidth,
        container.clientHeight
      );
    });

    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      sceneManager.dispose();
      managerRef.current = null;
    };
  }, [onDiagnostics]);

  return (
    <div
      ref={containerRef}
      className="jelly-canvas"
      aria-label="마우스로 잡고 움직이는 젤리 시뮬레이션"
    />
  );
});

export default JellyCanvas;
