import { describe, expect, it, vi } from "vitest";
import { MiningScene } from "./MiningScene";
import { HOLD_INTERVAL, readMiningSave } from "../shared/mining";

// Exercise input handlers without creating a WebGL renderer or a browser window.
function input() {
  const save = readMiningSave(null);
  const scene = Object.create(MiningScene.prototype) as {
    blocked: boolean; lastHarvest: number; press: unknown;
    renderer: { domElement: { setPointerCapture: ReturnType<typeof vi.fn> } };
    getSave: () => typeof save; mine: ReturnType<typeof vi.fn>;
    down: (event: Partial<PointerEvent>) => void;
    up: (event: Partial<PointerEvent>) => void;
    cancel: () => void; tickHarvest: (now: number) => void;
  };
  Object.assign(scene, { blocked: false, lastHarvest: 0, press: null,
    renderer: { domElement: { setPointerCapture: vi.fn() } },
    getSave: () => save, mine: vi.fn(() => true) });
  return { scene, save };
}
const click = { button: 0, isPrimary: true, pointerId: 1, clientX: 50, clientY: 60 };

describe("mining input", () => {
  it("collects once per click before upgrading, even when held", () => {
    const { scene } = input();
    scene.down(click);
    scene.tickHarvest(HOLD_INTERVAL * 10);
    expect(scene.mine).toHaveBeenCalledTimes(1);
    scene.up(click); scene.down(click);
    expect(scene.mine).toHaveBeenCalledTimes(2);
  });

  it("enables timed hold collection after upgrading and stops on release", () => {
    const { scene, save } = input();
    save.hold = true;
    scene.down(click);
    scene.tickHarvest(HOLD_INTERVAL - 1);
    expect(scene.mine).toHaveBeenCalledTimes(1);
    scene.tickHarvest(HOLD_INTERVAL);
    expect(scene.mine).toHaveBeenCalledTimes(2);
    scene.up(click); scene.tickHarvest(HOLD_INTERVAL * 2);
    expect(scene.mine).toHaveBeenCalledTimes(2);
  });

  it("blocks collection under the inventory and cancels for rotation or a second finger", () => {
    const { scene, save } = input();
    save.hold = true;
    scene.blocked = true; scene.down(click);
    expect(scene.mine).not.toHaveBeenCalled();
    scene.blocked = false; scene.down(click);
    scene.down({ ...click, button: 2 }); scene.tickHarvest(HOLD_INTERVAL);
    expect(scene.mine).toHaveBeenCalledTimes(1);
    scene.down(click); scene.down({ ...click, isPrimary: false, pointerId: 2 });
    scene.tickHarvest(HOLD_INTERVAL);
    expect(scene.mine).toHaveBeenCalledTimes(2);
  });

  it("never turns an empty-ground camera drag into continuous collection", () => {
    const { scene, save } = input();
    save.hold = true; scene.mine.mockReturnValue(false);
    scene.down(click); scene.tickHarvest(HOLD_INTERVAL);
    expect(scene.mine).toHaveBeenCalledTimes(1);
  });
});
