import { memo, useMemo, useState } from "react";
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
/**
 * How many are offered at a time.
 *
 * The list outgrew the popup: a dialog in the middle of the screen that is
 * taller than a phone is a dialog whose way out is off the bottom. Six was
 * what fit beside the checkbox and the button under it - and then the list
 * grew past a hundred and eighty, where six to a page is thirty pages of
 * pressing Next.
 *
 * So the **list** scrolls on its own now (`.test-menu-list`), and the pager
 * and the button that turns the mode off sit under it where they can always
 * be reached. A page is as long as the list box will scroll rather than as
 * long as the screen, which is what lets it be this many.
 */
export const TEST_PAGE = 20;

export const TestModeMenu = memo(function TestModeMenu(
  { laid, back, disabled, onLay, onEnd, onClose }: TestModeMenuProps,
) {
  const [backwards, setBackwards] = useState(back);
  /** Which page is up, counted from zero. The one holding what is laid. */
  const [page, setPage] = useState(() => {
    const at = TEST_LAYOUTS.findIndex((layout) => layout.id === laid);

    return at < 0 ? 0 : Math.floor(at / TEST_PAGE);
  });
  const pages = Math.max(1, Math.ceil(TEST_LAYOUTS.length / TEST_PAGE));
  const showing = useMemo(
    () => TEST_LAYOUTS.slice(page * TEST_PAGE, page * TEST_PAGE + TEST_PAGE),
    [page],
  );

  return (
    <>
      <div className="context-backdrop" onPointerDown={onClose} />
      <div className="test-menu" role="dialog" aria-modal="true" aria-label="연주 모드">
        <div className="test-menu-head">
          <h2>연주 모드</h2>
          <button
            type="button"
            className="visited-close"
            onClick={onClose}
            aria-label="연주 모드 닫기"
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
          {showing.map((layout) => (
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
        {pages > 1 && (
          <div className="test-paging">
            <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
              이전
            </button>
            <span>{page + 1} / {pages}</span>
            <button
              type="button"
              disabled={page + 1 >= pages}
              onClick={() => setPage(page + 1)}
            >
              다음
            </button>
          </div>
        )}
        <button
          type="button"
          className="test-end"
          disabled={disabled || laid === null}
          onClick={onEnd}
        >
          연주 모드 끄기
        </button>
      </div>
    </>
  );
});
