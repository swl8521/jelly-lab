import { memo, useState } from "react";
import { CloseIcon } from "./CloseIcon";
import { TEST_LAYOUTS } from "../shared/tunes";

interface TestModeMenuProps {
  /** Which test is laid out now, or null for a room playing as usual. */
  laid: string | null;
  /** Whether what is laid was laid back to front. */
  back: boolean;
  disabled: boolean;
  onLay: (id: string, back: boolean) => void;
  onEnd: () => void;
  onClose: () => void;
}

/**
 * What the test button opens: the list of things the room will lay out.
 *
 * In the middle of the screen rather than over the button. The list is the
 * choice being made, and there will be more tunes in it than fit beside a
 * button in the corner.
 *
 * **Test mode puts the rooms' own food away** while it runs, which is said
 * here because it is the part a player would not guess: a floor scattered
 * with the room's own morsels sounds notes between the notes of the tune,
 * and then a tune that came out wrong says nothing about anything.
 */
export const TestModeMenu = memo(function TestModeMenu(
  { laid, back, disabled, onLay, onEnd, onClose }: TestModeMenuProps,
) {
  const [backwards, setBackwards] = useState(back);

  return (
    <>
      <div className="context-backdrop" onPointerDown={onClose} />
      <div className="test-menu" role="dialog" aria-modal="true" aria-label="테스트 모드">
        <div className="test-menu-head">
          <h2>테스트 모드</h2>
          <button
            type="button"
            className="visited-close"
            onClick={onClose}
            aria-label="테스트 모드 닫기"
          >
            <CloseIcon />
          </button>
        </div>
        <label className="test-back">
          <input
            type="checkbox"
            checked={backwards}
            onChange={(event) => setBackwards(event.target.checked)}
          />
          거꾸로 놓기
        </label>
        <ul className="test-menu-list">
          {TEST_LAYOUTS.map((layout) => (
            <li key={layout.id}>
              <button
                type="button"
                className={`test-choice${laid === layout.id ? " is-laid" : ""}`}
                disabled={disabled}
                onClick={() => onLay(layout.id, backwards)}
              >
                <span className="test-choice-name">{layout.name}</span>
                <span className="test-choice-size">
                  {layout.notes}개 · {Math.round(layout.span)}단위
                  {laid === layout.id ? (back ? " · 놓임(거꾸로)" : " · 놓임") : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <button
          type="button"
          className="test-end"
          disabled={disabled || laid === null}
          onClick={onEnd}
        >
          테스트 모드 끄기
        </button>
      </div>
    </>
  );
});
