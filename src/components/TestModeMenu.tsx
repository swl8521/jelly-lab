import { memo, useMemo, useState } from "react";
import { CloseIcon } from "./CloseIcon";
import {
  COMPOSERS, TEST_LAYOUTS, composerOf, layoutMatches,
} from "../shared/tunes";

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
 *
 * Paging is the last way to find something here, not the first: above the
 * list there is a box to type into and a composer to pick, and either of
 * them usually leaves one page. The pager only shows itself when more than
 * one page is left.
 */
export const TEST_PAGE = 20;

export const TestModeMenu = memo(function TestModeMenu(
  { laid, back, disabled, onLay, onEnd, onClose }: TestModeMenuProps,
) {
  const [backwards, setBackwards] = useState(back);
  /** What was typed to narrow the list, and whose music to show. */
  const [find, setFind] = useState("");
  const [who, setWho] = useState("");
  /** Which page is up, counted from zero. The one holding what is laid. */
  const [page, setPage] = useState(() => {
    const at = TEST_LAYOUTS.findIndex((layout) => layout.id === laid);

    return at < 0 ? 0 : Math.floor(at / TEST_PAGE);
  });

  const found = useMemo(() => TEST_LAYOUTS.filter((layout) => (
    (who === "" || composerOf(layout.name) === who) && layoutMatches(layout, find)
  )), [find, who]);
  const pages = Math.max(1, Math.ceil(found.length / TEST_PAGE));
  // Narrowing the list can leave the page it was on past the end, so the
  // page is clamped where it is read rather than reset from an effect: one
  // place to be right, and nothing renders an empty list on the way.
  const at = Math.min(page, pages - 1);
  const showing = useMemo(
    () => found.slice(at * TEST_PAGE, at * TEST_PAGE + TEST_PAGE),
    [found, at],
  );

  /** Typing or picking starts again from the top of what is left. */
  const narrow = (next: () => void) => {
    next();
    setPage(0);
  };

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
        <div className="test-search">
          <input
            type="search"
            value={find}
            placeholder="곡 이름이나 작곡가"
            aria-label="곡 찾기"
            onChange={(event) => narrow(() => setFind(event.target.value))}
          />
          <select
            value={who}
            aria-label="작곡가"
            onChange={(event) => narrow(() => setWho(event.target.value))}
          >
            <option value="">전체 {TEST_LAYOUTS.length}</option>
            {COMPOSERS.map(({ who: name, count }) => (
              <option key={name} value={name}>{name} {count}</option>
            ))}
          </select>
        </div>
        {found.length === 0 && (
          <p className="test-none">찾는 곡이 없어요.</p>
        )}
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
            <button type="button" disabled={at === 0} onClick={() => setPage(at - 1)}>
              이전
            </button>
            <span>{at + 1} / {pages}</span>
            <button
              type="button"
              disabled={at + 1 >= pages}
              onClick={() => setPage(at + 1)}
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
