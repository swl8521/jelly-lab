import { describe, expect, it } from "vitest";
import { ClickWalk } from "./ClickWalk";

describe("ClickWalk", () => {
  it("accepts a short release at its position", () => {
    const click = new ClickWalk();
    click.down(1, 10, 20, 0);
    expect(click.up(1, 12, 22, 100)).toEqual({ x: 12, y: 22 });
    expect(click.up(1, 12, 22, 110)).toBeNull();
  });

  it("rejects a hold and a drag even when dragged back", () => {
    const click = new ClickWalk();
    click.down(1, 0, 0, 0);
    expect(click.up(1, 0, 0, 500)).toBeNull();
    click.down(1, 0, 0, 600);
    click.move(1, 20, 0);
    expect(click.up(1, 0, 0, 700)).toBeNull();
  });

  it("rejects multiple fingers and cancelled gestures", () => {
    const click = new ClickWalk();
    click.down(1, 0, 0, 0);
    click.down(2, 0, 0, 10);
    expect(click.up(2, 0, 0, 20)).toBeNull();
    expect(click.up(1, 0, 0, 30)).toBeNull();
    click.down(1, 0, 0, 100);
    click.cancel();
    expect(click.up(1, 0, 0, 110)).toBeNull();
  });
});
