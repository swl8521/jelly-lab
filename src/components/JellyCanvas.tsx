import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { SceneManager } from "../engine/SceneManager";
import type { PhysicsRecord } from "../physics/diagnostics/PhysicsRecorder";
import type { MaterialPreset, MaterialSettings } from "../physics/materialPresets";
import type { PlaybackSpeed, ExperimentKind } from "../engine/SimulationSession";
import type { RunMetadata } from "../physics/diagnostics/RunMetadata";
import type { RunSummary } from "../physics/diagnostics/RunSummaryAccumulator";
import type { JellyAppearance } from "../objects/Jelly";
import type { JellyShape } from "../objects/jellyShape";

export interface JellyCanvasHandle {
  setPerformanceOptions(enabled: boolean, physicsExcluded: boolean, reducedQuality: boolean): void;
  getPerformance(): ReturnType<SceneManager["getPerformance"]>;
  setPaused(paused: boolean): void;
  reset(preset: MaterialPreset): void;
  setDiagnosticsEnabled(enabled: boolean): void;
  setParticlesVisible(visible: boolean): void;
  setSoundEnabled(enabled: boolean): void;
  /** Draws the jellies as boxes or as balls. The skin only. */
  setJellyShape(shape: JellyShape): void;
  exportDiagnostics(): string;
  describeRun(): RunMetadata | null;
  getRunSummary(): RunSummary | null;
  setMaterial(values: MaterialSettings): void;
  restorePreset(): void;
  getMaterial(): MaterialSettings | null;
  isCustomMaterial(): boolean;
  setFrictionEnabled(enabled: boolean): void;
  setBodyCollisionEnabled(enabled: boolean): void;
  setBondingEnabled(enabled: boolean): void;
  setColorMixingEnabled(enabled: boolean): void;
  setShapeRelaxationEnabled(enabled: boolean): void;
  setShapeMemory(memory: number): void;
  setShapeYield(strain: number): void;
  setShapeStretchMost(most: number): void;
  setJellyColor(index: number, appearance: JellyAppearance): void;
  releaseBonds(): void;
  getBondState(): { count: number; maturity: number };
  setPlaybackSpeed(speed: PlaybackSpeed): void;
  setJellyCount(count: number): void;
  addJelly(): boolean;
  removeJelly(index: number): boolean;
  getJellyCount(): number;
  stepOnce(): void;
  startExperiment(kind: ExperimentKind): void;
}

interface JellyCanvasProps {
  /** The lab no longer shows diagnostics, but the shared viewer may. */
  onDiagnostics?: (record: PhysicsRecord | null) => void;
  /** Right click on a jelly: index and where to put the menu. */
  onJellyContextMenu?: (jelly: number | null, x: number, y: number) => void;
}

const JellyCanvas = forwardRef<JellyCanvasHandle, JellyCanvasProps>(function JellyCanvas(
  { onDiagnostics, onJellyContextMenu }, ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const managerRef = useRef<SceneManager | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  // Held in a ref so a new callback identity does not rebuild the whole scene.
  const contextMenuRef = useRef(onJellyContextMenu);

  useEffect(() => {
    contextMenuRef.current = onJellyContextMenu;
  }, [onJellyContextMenu]);

  useImperativeHandle(ref, () => ({
    setPerformanceOptions: (enabled, excluded, reduced) => managerRef.current?.setPerformanceOptions(enabled, excluded, reduced),
    getPerformance: () => managerRef.current?.getPerformance() ?? null,
    setPaused: (paused) => managerRef.current?.setPaused(paused),
    reset: (preset) => managerRef.current?.reset(preset),
    setDiagnosticsEnabled: (enabled) => managerRef.current?.setDiagnosticsEnabled(enabled),
    setParticlesVisible: (visible) => managerRef.current?.setParticlesVisible(visible),
    setSoundEnabled: (enabled) => managerRef.current?.setSoundEnabled(enabled),
    setJellyShape: (shape) => { managerRef.current?.setJellyShape(shape); },
    exportDiagnostics: () => managerRef.current?.exportDiagnostics() ?? "",
    describeRun: () => managerRef.current?.describeRun() ?? null,
    getRunSummary: () => managerRef.current?.getRunSummary() ?? null,
    setMaterial: (values) => managerRef.current?.setMaterial(values),
    restorePreset: () => managerRef.current?.restorePreset(),
    getMaterial: () => managerRef.current?.getMaterial() ?? null,
    isCustomMaterial: () => managerRef.current?.isCustomMaterial() ?? false,
    setFrictionEnabled: (enabled) => managerRef.current?.setFrictionEnabled(enabled),
    setBodyCollisionEnabled: (enabled) => managerRef.current?.setBodyCollisionEnabled(enabled),
    setBondingEnabled: (enabled) => managerRef.current?.setBondingEnabled(enabled),
    setColorMixingEnabled: (enabled) => managerRef.current?.setColorMixingEnabled(enabled),
    setShapeRelaxationEnabled: (enabled) => managerRef.current?.setShapeRelaxationEnabled(enabled),
    setShapeMemory: (memory) => managerRef.current?.setShapeMemory(memory),
    setShapeYield: (strain) => managerRef.current?.setShapeYield(strain),
    setShapeStretchMost: (most) => managerRef.current?.setShapeStretchMost(most),
    setJellyColor: (index, appearance) => managerRef.current?.setJellyColor(index, appearance),
    releaseBonds: () => managerRef.current?.releaseBonds(),
    getBondState: () => managerRef.current?.getBondState() ?? { count: 0, maturity: 0 },
    setPlaybackSpeed: (speed) => managerRef.current?.setPlaybackSpeed(speed),
    setJellyCount: (count) => managerRef.current?.setJellyCount(count),
    addJelly: () => managerRef.current?.addJelly() ?? false,
    removeJelly: (index) => managerRef.current?.removeJelly(index) ?? false,
    getJellyCount: () => managerRef.current?.getJellyCount() ?? 0,
    stepOnce: () => managerRef.current?.stepOnce(),
    startExperiment: (kind) => managerRef.current?.startExperiment(kind),
  }), []);

  useEffect(() => {
    const container = containerRef.current;

    if (!container) return;

    // WebGL을 만들 수 없는 환경에서도 빈 화면 대신 안내를 보여준다.
    let sceneManager: SceneManager;
    try {
      sceneManager = new SceneManager(container, onDiagnostics);
    } catch (error) {
      console.error("WebGL 초기화 실패", error);
      setUnavailable(true);
      return;
    }
    managerRef.current = sceneManager;
    setUnavailable(false);

    sceneManager.start();

    const resizeObserver = new ResizeObserver(() => {
      sceneManager.resize(
        container.clientWidth,
        container.clientHeight
      );
    });

    resizeObserver.observe(container);

    // Right click picks the jelly under the pointer. OrbitControls has panning
    // off, so the right button is free.
    const onContextMenu = (event: MouseEvent) => {
      event.preventDefault();
      contextMenuRef.current?.(
        sceneManager.pickJellyAt(event.clientX, event.clientY),
        event.clientX,
        event.clientY,
      );
    };

    container.addEventListener("contextmenu", onContextMenu);

    return () => {
      container.removeEventListener("contextmenu", onContextMenu);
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
    >
      {unavailable && (
        <div className="canvas-fallback" role="alert">
          <h2>젤리를 그릴 수 없어요</h2>
          <p>
            이 브라우저에서 WebGL을 시작하지 못했어요.
            최신 브라우저에서 열거나, 설정에서 하드웨어 가속을 켠 뒤 새로 고쳐 주세요.
          </p>
        </div>
      )}
    </div>
  );
});

export default JellyCanvas;
