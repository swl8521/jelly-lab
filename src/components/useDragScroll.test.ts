import { describe, expect, it } from "vitest";
import { dragTo } from "./useDragScroll";

const box = (scrollTop: number) => ({ scrollTop, scrollHeight: 1000, clientHeight: 400 });

describe("drag scrolling", () => {
  it("moves the panel against the drag, so content follows the hand", () => {
    expect(dragTo(box(300), -50)).toBe(350);
    expect(dragTo(box(300), 50)).toBe(250);
  });

  it("stops at both ends instead of over-shooting on a long drag", () => {
    expect(dragTo(box(10), 400)).toBe(0);
    expect(dragTo(box(500), -400)).toBe(600);
  });

  it("stays at zero when the content fits, with nothing to scroll", () => {
    const short = { scrollTop: 0, scrollHeight: 300, clientHeight: 400 };
    expect(dragTo(short, -100)).toBe(0);
    expect(dragTo(short, 100)).toBe(0);
  });
});
