import { memo, useMemo, useState } from "react";
import { CloseIcon } from "./CloseIcon";
import { COMPOSERS, TEST_LAYOUTS } from "../shared/tunes";
import { pageCount, pageOf, pageShown, tunesSeen } from "../shared/testView";
import type { TestView } from "../shared/testView";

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
  /**
   * How the list is being looked at, and how to say it has changed.
   *
   * Held by the page: this dialog is taken down and built again, and local
   * state would put somebody who paged to the eighties back at the As every
   * time they closed it. See `TestView`.
   */
  view: TestView;
  onView: (view: TestView) => void;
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
export const TestModeMenu = memo(function TestModeMenu(
  {
    laid, back, disabled, played, liked, starred, likes, canMark,
    view, onView, onLay, onMark, onEnd, onClose,
  }: TestModeMenuProps,
) {
  const [backwards, setBackwards] = useState(back);
  const { find, who, onlyStarred } = view;

  const kept = useMemo(() => new Set(starred), [starred]);
  const hearted = useMemo(() => new Set(liked), [liked]);

  const found = useMemo(() => tunesSeen(view, kept), [view, kept]);
  const pages = pageCount(found);
  const at = pageShown(view, found);
  const showing = useMemo(() => pageOf(found, at), [found, at]);

  /** Typing or picking starts again from the top of what is left. */
  const narrow = (part: Partial<TestView>) => onView({ ...view, ...part, page: 0 });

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
                onChange={(event) => narrow({ onlyStarred: event.target.checked })}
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
            onChange={(event) => narrow({ find: event.target.value })}
          />
          <select
            value={who}
            aria-label="작곡가"
            onChange={(event) => narrow({ who: event.target.value })}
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
            <button type="button" disabled={at === 0} onClick={() => onView({ ...view, page: at - 1 })}>
              이전
            </button>
            <span>{at + 1} / {pages}</span>
            <button
              type="button"
              disabled={at + 1 >= pages}
              onClick={() => onView({ ...view, page: at + 1 })}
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
