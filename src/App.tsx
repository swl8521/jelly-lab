import { useRef, useState } from "react";
import JellyCanvas, { type JellyCanvasHandle } from "./components/JellyCanvas";
import { materialPresets, type MaterialPreset } from "./physics/materialPresets";
import { FLOW_MEMORY, FLOW_SPREAD, FLOW_YIELD } from "./physics/flowRecipe";
import { deriveAttenuation } from "./objects/colorPreview";
import { PanelGrip } from "./components/PanelGrip";
import { readSoundPreference, writeSoundPreference } from "./audio/soundPreference";
import {
  type JellyShape, readShapePreference, writeShapePreference,
} from "./objects/jellyShape";
import { JellyColorMenu } from "./components/JellyColorMenu";
import { useButtonClicks } from "./components/useButtonClicks";
import { MAX_DEMO_JELLY_COUNT } from "./physics/createDemoSimulation";
import type { PlaybackSpeed } from "./engine/SimulationSession";
import "./App.css";

/**
 * Where the lab's clay dials start: the shared room's own blob recipe, so
 * that picking 찰흙 feels like the thing in the room rather than like a
 * different material that happens to share a name.
 */
const CLAY_MEMORY = FLOW_MEMORY;
const CLAY_YIELD = FLOW_YIELD;
const CLAY_SPREAD = FLOW_SPREAD;

function App() {
  const canvasRef = useRef<JellyCanvasHandle>(null);
  const [paused, setPaused] = useState(false);
  const [preset, setPreset] = useState<MaterialPreset>("standard");
  const [playbackSpeed, setPlaybackSpeed] = useState<PlaybackSpeed>(1);
  const [jellyCount, setJellyCount] = useState(1);
  const [clayMode, setClayMode] = useState(false);
  /**
   * The dials between clay and jelly. They start where the shared room's
   * blob stands - a wide, watery body, which is what clay was asked to feel
   * like - and `기억 0 · 버팀 0 · 퍼짐 3` is clay as it was before them.
   */
  const [shapeMemory, setShapeMemory] = useState(CLAY_MEMORY);
  const [shapeYield, setShapeYield] = useState(CLAY_YIELD);
  const [shapeSpread, setShapeSpread] = useState(CLAY_SPREAD);
  const [shape, setShape] = useState<JellyShape>(readShapePreference);
  const [colorMenu, setColorMenu] = useState<{ jelly: number; x: number; y: number } | null>(null);
  // Small screens have little room left once the panel is open.
  const [panelOpen, setPanelOpen] = useState(true);
  const [soundOn, setSoundOn] = useState(readSoundPreference);

  // A tap and a dim for every button of the page, with the sound.
  useButtonClicks(soundOn);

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

  function selectShape(next: JellyShape) {
    if (next === shape) return;

    setShape(next);
    writeShapePreference(next);
    canvasRef.current?.setJellyShape(next);
  }

  function selectClay(next: boolean) {
    if (next === clayMode) return;
    setClayMode(next);
    canvasRef.current?.setShapeRelaxationEnabled(next);
    // Where the sliders are showing. The world starts at the old clay values,
    // so without this the first flow would not be the one on screen.
    canvasRef.current?.setShapeMemory(shapeMemory);
    canvasRef.current?.setShapeYield(shapeYield);
    canvasRef.current?.setShapeStretchMost(shapeSpread);
  }

  return (
    <main className="app">
      <JellyCanvas
        ref={canvasRef}
        onJellyContextMenu={(jelly, x, y) => {
          setColorMenu(jelly === null ? null : { jelly, x, y });
        }}
      />
      {colorMenu && (
        <JellyColorMenu
          x={colorMenu.x}
          y={colorMenu.y}
          onClose={() => setColorMenu(null)}
          onPick={(color) => canvasRef.current?.setJellyColor(colorMenu.jelly, {
            label: "직접",
            color,
            attenuationColor: deriveAttenuation(color),
          })}
        >
          {jellyCount > 0 && (
            <div className="lab-actions">
              <button
                type="button"
                onClick={() => {
                  if (canvasRef.current?.removeJelly(colorMenu.jelly)) {
                    setJellyCount(canvasRef.current.getJellyCount());
                  }
                  setColorMenu(null);
                }}
              >
                이 젤리 지우기
              </button>
            </div>
          )}
        </JellyColorMenu>
      )}
      <section
        id="lab-panel"
        className={`lab-panel${panelOpen ? "" : " is-collapsed"}`}
        aria-labelledby="lab-title"
      >
        <PanelGrip open={panelOpen} controls="lab-panel" onChange={setPanelOpen} />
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
        <p className="material-description">
          {materialPresets[preset].description}
        </p>
        <p className="preset-note">탄성을 바꾸면 처음 위치에서 다시 시작해요.</p>
        <fieldset className="material-picker">
          <legend>젤리의 재질</legend>
          <div className="preset-options">
            {([
              ["기본", false],
              ["찰흙", true],
            ] as const).map(([label, clay]) => (
              <label className={`preset-option${clayMode === clay ? " is-selected" : ""}`} key={label}>
                <input
                  type="radio"
                  name="jelly-matter"
                  checked={clayMode === clay}
                  onChange={() => selectClay(clay)}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="material-description">
          {clayMode
            ? "눌린 모양을 기억해요. 젤리끼리 붙어 하나로 뭉치고 색도 섞여요."
            : "눌러도 원래 모양으로 돌아와요. 서로 부딪히지만 붙지는 않아요."}
        </p>
        {clayMode && (
          <div className="clay-dials">
            <label className="compliance-slider">
              <span>기억</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={shapeMemory}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setShapeMemory(next);
                  canvasRef.current?.setShapeMemory(next);
                }}
              />
              <output>{shapeMemory.toFixed(2)}</output>
            </label>
            <label className="compliance-slider">
              <span>버팀</span>
              <input
                type="range"
                min={0}
                max={0.5}
                step={0.02}
                value={shapeYield}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setShapeYield(next);
                  canvasRef.current?.setShapeYield(next);
                }}
              />
              <output>{shapeYield.toFixed(2)}</output>
            </label>
            <label className="compliance-slider">
              <span>퍼짐</span>
              <input
                type="range"
                min={1.2}
                max={3}
                step={0.1}
                value={shapeSpread}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  setShapeSpread(next);
                  canvasRef.current?.setShapeStretchMost(next);
                }}
              />
              <output>{shapeSpread.toFixed(1)}</output>
            </label>
            <p className="lab-help">
              <strong>부드러움</strong>과 함께 쓰면 가장 물처럼 흘러요.
              기억을 올리면 흘렀다가 원래 모양으로 돌아와요. 버팀을 올리면 세게 누를 때만
              흐르고, 가만히 두면 모양이 그대로 멈춰요. 퍼짐을 내리면 납작하게 퍼지다 멈춰요.
              기억과 버팀이 0이고 퍼짐이 3이면 원래 찰흙이에요.
            </p>
          </div>
        )}
        <fieldset className="material-picker">
          <legend>젤리의 모양</legend>
          <div className="preset-options">
            {([
              ["상자", "box"],
              ["공", "ball"],
            ] as const).map(([label, option]) => (
              <label
                className={`preset-option${shape === option ? " is-selected" : ""}`}
                key={option}
              >
                <input
                  type="radio"
                  name="jelly-shape"
                  checked={shape === option}
                  onChange={() => selectShape(option)}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {/* Said because it is the thing somebody would otherwise test for:
            the body is the same either way, so nothing about how it falls
            or squashes changes with this. */}
        <p className="material-description">보이는 껍질만 바뀌어요. 물리는 그대로예요.</p>
        <div className="lab-actions">
          <button type="button" onClick={() => {
            const next = !soundOn;
            setSoundOn(next);
            writeSoundPreference(next);
            canvasRef.current?.setSoundEnabled(next);
          }}>
            {soundOn ? "소리 끄기" : "소리 켜기"}
          </button>
          <button
            type="button"
            disabled={jellyCount >= MAX_DEMO_JELLY_COUNT}
            onClick={() => {
              if (canvasRef.current?.addJelly()) {
                setJellyCount(canvasRef.current.getJellyCount());
              }
            }}
          >
            젤리 추가 ({jellyCount}/{MAX_DEMO_JELLY_COUNT})
          </button>
        </div>
        <p className="lab-help">
          {jellyCount < 2
            ? "추가하면 새 젤리가 빈 자리에 떨어져요. 우클릭하면 색을 바꾸거나 지울 수 있어요."
            : clayMode
              ? "하나를 끌어다 붙이면 뭉치고 색도 섞여요. 우클릭하면 색을 바꾸거나 지울 수 있어요."
              : "서로 부딪히지만 붙지는 않아요. 찰흙으로 바꾸면 붙어요."}
        </p>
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
          {paused
            ? "한 스텝은 1/60초씩 진행해요. 카메라도 돌려 살펴보세요."
            : "젤리는 드래그로, 화면은 빈 공간을 드래그해 돌려요. Ctrl을 누른 채 끌면 보는 위치를 옮겨요."}
        </p>
        <div className="lab-actions">
          <a className="action-link" href="/">공유방 입장</a>
        </div>
      </section>
    </main>
  );
}

export default App;
