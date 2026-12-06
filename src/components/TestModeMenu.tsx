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
  /** How many times this player has played each tune, by its name. */
  played: Record<string, number>;
  /** Which tunes they said they like, and which they keep to hand. */
  liked: readonly string[];
  starred: readonly string[];
  /** How many players like each tune. Everybody's, not just this one's. */
  likes: Record<string, number>;
  /**
   * Whether marks can be made at all, which is whether this player has
   * claimed an id. Without one there is nobody to remember them for.
   */
  canMark: boolean;
  onLay: (id: string, back: boolean) => void;
  onMark: (id: string, what: "liked" | "starred", want: boolean) => void;
  onEnd: () => void;
  onClose: () => void;
}

/** A heart, filled where this player has pressed it. */
const HeartIcon = memo(function HeartIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 20s-7.2-4.4-7.2-9.4A4.3 4.3 0 0 1 12 8.1a4.3 4.3 0 0 1 7.2 2.5c0 5-7.2 9.4-7.2 9.4z"
        fill={on ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
});

/** A star, filled where this player keeps the tune to hand. */
const StarIcon = memo(function StarIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 4.2l2.4 5 5.4.7-3.9 3.7 1 5.4-4.9-2.7-4.9 2.7 1-5.4L4.2 9.9l5.4-.7z"
        fill={on ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
});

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
  {
    laid, back, disabled, played, liked, starred, likes, canMark,
    onLay, onMark, onEnd, onClose,
  }: TestModeMenuProps,
) {
  const [backwards, setBackwards] = useState(back);
  /** What was typed to narrow the list, and whose music to show. */
  const [find, setFind] = useState("");
  const [who, setWho] = useState("");
  /** Whether the list is cut down to the tunes this player keeps to hand. */
  const [onlyStarred, setOnlyStarred] = useState(false);
  /** Which page is up, counted from zero. The one holding what is laid. */
  const [page, setPage] = useState(() => {
    const at = TEST_LAYOUTS.findIndex((layout) => layout.id === laid);

    return at < 0 ? 0 : Math.floor(at / TEST_PAGE);
  });

  const kept = useMemo(() => new Set(starred), [starred]);
  const hearted = useMemo(() => new Set(liked), [liked]);

  const found = useMemo(() => TEST_LAYOUTS.filter((layout) => (
    (who === "" || composerOf(layout.name) === who) && layoutMatches(layout, find)
      && (!onlyStarred || kept.has(layout.id))
  )), [find, kept, onlyStarred, who]);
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
        <div className="test-switches">
          <label className="test-back">
            <input
              type="checkbox"
              checked={backwards}
              onChange={(event) => setBackwards(event.target.checked)}
            />
            거꾸로 놓기
          </label>
          {/* Only where there is a shelf to look at: without an id nothing
              is kept, and a filter that always empties the list is a trap. */}
          {canMark && (
            <label className="test-back">
              <input
                type="checkbox"
                checked={onlyStarred}
                onChange={(event) => narrow(() => setOnlyStarred(event.target.checked))}
              />
              즐겨찾기 {kept.size > 0 ? kept.size : ""}
            </label>
          )}
        </div>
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
          <p className="test-none">
            {onlyStarred && kept.size === 0 ? "즐겨찾기한 곡이 없어요." : "찾는 곡이 없어요."}
          </p>
        )}
        <ul className="test-menu-list">
          {showing.map((layout) => {
            const times = played[layout.id] ?? 0;
            const hearts = likes[layout.id] ?? 0;

            return (
              <li key={layout.id}>
                <button
                  type="button"
                  className={`test-choice${laid === layout.id ? " is-laid" : ""}`
                    + (times > 0 ? " is-played" : "")}
                  disabled={disabled}
                  onClick={() => onLay(layout.id, backwards)}
                >
                  <span className="test-choice-name">{layout.name}</span>
                  <span className="test-choice-size">
                    {layout.notes}개 · {Math.round(layout.span)}단위
                    {/* What this player has done with it before. The mark
                        was asked for so a list of three hundred tunes says
                        which ones have been out. */}
                    {times > 0 && (
                      <span className="test-choice-played"> · {times}번 연주</span>
                    )}
                    {hearts > 0 && <span className="test-choice-hearts"> · ♥ {hearts}</span>}
                    {laid === layout.id ? (back ? " · 놓임(거꾸로)" : " · 놓임") : ""}
                  </span>
                </button>
                {canMark && (
                  <span className="test-marks">
                    <button
                      type="button"
                      className={`test-mark${hearted.has(layout.id) ? " is-on" : ""}`}
                      title={hearted.has(layout.id) ? "좋아요 취소" : "좋아요"}
                      aria-label={hearted.has(layout.id) ? "좋아요 취소" : "좋아요"}
                      aria-pressed={hearted.has(layout.id)}
                      onClick={() => onMark(layout.id, "liked", !hearted.has(layout.id))}
                    >
                      <HeartIcon on={hearted.has(layout.id)} />
                    </button>
                    <button
                      type="button"
                      className={`test-mark${kept.has(layout.id) ? " is-on" : ""}`}
                      title={kept.has(layout.id) ? "즐겨찾기 해제" : "즐겨찾기"}
                      aria-label={kept.has(layout.id) ? "즐겨찾기 해제" : "즐겨찾기"}
                      aria-pressed={kept.has(layout.id)}
                      onClick={() => onMark(layout.id, "starred", !kept.has(layout.id))}
                    >
                      <StarIcon on={kept.has(layout.id)} />
                    </button>
                  </span>
                )}
              </li>
            );
          })}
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
