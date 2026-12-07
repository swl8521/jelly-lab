import { describe, expect, it } from "vitest";
import { TEST_LAYOUTS, composerOf } from "./tunes";
import {
  TEST_PAGE, pageCount, pageOf, pageShown, tunesSeen, viewOfLaid,
} from "./testView";

const NOTHING = new Set<string>();

describe("how the tune list is being looked at", () => {
  it("should open at the top when nothing is laid", () => {
    expect(viewOfLaid(null)).toEqual({
      page: 0, find: "", who: "", onlyStarred: false,
    });
    expect(viewOfLaid("no-such-tune").page).toBe(0);
  });

  it("should open on the page holding the tune that is laid", () => {
    // Far enough down the list to be on a later page: the whole point is
    // that the list does not open at the As while something else is out.
    const at = TEST_PAGE * 2 + 3;
    const laid = TEST_LAYOUTS[at];
    expect(laid).toBeDefined();

    const view = viewOfLaid(laid.id);
    expect(view.page).toBe(2);
    expect(pageOf(tunesSeen(view, NOTHING), view.page).map((one) => one.id))
      .toContain(laid.id);
  });

  it("should leave only what the search and the composer allow", () => {
    const whole = tunesSeen(viewOfLaid(null), NOTHING);
    expect(whole.length).toBe(TEST_LAYOUTS.length);

    const who = composerOf(TEST_LAYOUTS[0].name);
    const theirs = tunesSeen({ ...viewOfLaid(null), who }, NOTHING);
    expect(theirs.length).toBeGreaterThan(0);
    expect(theirs.length).toBeLessThan(whole.length);
    expect(theirs.every((one) => composerOf(one.name) === who)).toBe(true);

    const named = tunesSeen({ ...viewOfLaid(null), find: TEST_LAYOUTS[0].name }, NOTHING);
    expect(named.map((one) => one.id)).toContain(TEST_LAYOUTS[0].id);
  });

  it("should keep only the tunes held when favourites are asked for", () => {
    const kept = new Set([TEST_LAYOUTS[1].id, TEST_LAYOUTS[4].id]);
    const shelf = tunesSeen({ ...viewOfLaid(null), onlyStarred: true }, kept);

    expect(shelf.map((one) => one.id)).toEqual([
      TEST_LAYOUTS[1].id, TEST_LAYOUTS[4].id,
    ]);
    expect(tunesSeen({ ...viewOfLaid(null), onlyStarred: true }, NOTHING)).toEqual([]);
  });

  it("should count one page even where there is nothing to show", () => {
    expect(pageCount([])).toBe(1);
    expect(pageCount(TEST_LAYOUTS.slice(0, TEST_PAGE))).toBe(1);
    expect(pageCount(TEST_LAYOUTS.slice(0, TEST_PAGE + 1))).toBe(2);
  });

  it("should pull a page past the end back onto the list", () => {
    const narrowed = { ...viewOfLaid(null), page: 40, find: TEST_LAYOUTS[0].name };
    const found = tunesSeen(narrowed, NOTHING);

    // Typing with a late page up must not render an empty list.
    expect(pageShown(narrowed, found)).toBe(pageCount(found) - 1);
    expect(pageOf(found, pageShown(narrowed, found)).length).toBeGreaterThan(0);
    expect(pageShown({ ...narrowed, page: -3 }, found)).toBe(0);
  });

  it("should cut the list into pages of its own size", () => {
    const found = tunesSeen(viewOfLaid(null), NOTHING);

    expect(pageOf(found, 0).length).toBe(TEST_PAGE);
    expect(pageOf(found, 0)[0].id).toBe(found[0].id);
    expect(pageOf(found, 1)[0].id).toBe(found[TEST_PAGE].id);
    expect(pageOf(found, pageCount(found) - 1).length).toBeLessThanOrEqual(TEST_PAGE);
  });
});
