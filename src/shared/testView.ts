import { TEST_LAYOUTS, composerOf, layoutMatches } from "./tunes";
import type { TestLayout } from "./tunes";

/**
 * How many tunes are offered at a time.
 *
 * The list outgrew the popup: a dialog in the middle of the screen that is
 * taller than a phone is a dialog whose way out is off the bottom. Six was
 * what fit beside the checkbox and the button under it - and then the list
 * grew past a hundred and eighty, where six to a page is thirty pages of
 * pressing Next.
 *
 * So the **list** scrolls on its own (`.test-menu-list`), and the pager and
 * the button that turns the mode off sit under it where they can always be
 * reached. A page is as long as the list box will scroll rather than as long
 * as the screen, which is what lets it be this many.
 *
 * Paging is the last way to find something here, not the first: above the
 * list there is a box to type into and a composer to pick, and either of
 * them usually leaves one page. The pager only shows itself when more than
 * one page is left.
 */
export const TEST_PAGE = 20;

/**
 * How the play-mode list is being looked at.
 *
 * Held by the page rather than by the dialog, because the dialog is taken
 * down and built again - closed and reopened, and also whenever something
 * more urgent takes the middle of the screen. Local state would start over
 * every time, which is somebody who paged to the eighties, closed the list
 * to look at the floor, and came back to the As.
 *
 * All four together, not just the page: a list that comes back at page five
 * with the search box emptied is not the list that was left.
 */
export interface TestView {
  /** Which page is up, counted from zero. */
  readonly page: number;
  /** What was typed to narrow the list, and whose music to show. */
  readonly find: string;
  readonly who: string;
  /** Whether the list is cut down to the tunes this player keeps to hand. */
  readonly onlyStarred: boolean;
}

/**
 * Where the list opens for somebody who has not looked at it yet: on the
 * tune that is laid, so the one thing the room is already doing is in front
 * of them. Nothing is narrowed, so the page is counted off the whole list.
 */
export function viewOfLaid(laid: string | null): TestView {
  const at = laid === null
    ? -1
    : TEST_LAYOUTS.findIndex((layout) => layout.id === laid);

  return {
    page: at < 0 ? 0 : Math.floor(at / TEST_PAGE),
    find: "",
    who: "",
    onlyStarred: false,
  };
}

/** The tunes this view leaves, in list order. */
export function tunesSeen(
  view: TestView,
  kept: ReadonlySet<string>,
): readonly TestLayout[] {
  return TEST_LAYOUTS.filter((layout) => (
    (view.who === "" || composerOf(layout.name) === view.who)
      && layoutMatches(layout, view.find)
      && (!view.onlyStarred || kept.has(layout.id))
  ));
}

/** How many pages those tunes make. Always one, even when empty. */
export function pageCount(found: readonly TestLayout[]): number {
  return Math.max(1, Math.ceil(found.length / TEST_PAGE));
}

/**
 * Which page is actually shown.
 *
 * Narrowing the list can leave the page it was on past the end, so the page
 * is clamped where it is read rather than reset from an effect: one place to
 * be right, and nothing renders an empty list on the way. Clamping also
 * means paging away and then typing gets the top of what is left without
 * the view having to be rewritten behind the player's back.
 */
export function pageShown(view: TestView, found: readonly TestLayout[]): number {
  return Math.min(Math.max(0, view.page), pageCount(found) - 1);
}

/** The one page of tunes to put on screen. */
export function pageOf(
  found: readonly TestLayout[],
  at: number,
): readonly TestLayout[] {
  return found.slice(at * TEST_PAGE, at * TEST_PAGE + TEST_PAGE);
}
