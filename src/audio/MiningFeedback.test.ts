import { afterEach, expect, it, vi } from "vitest";
import { MiningFeedback, readMiningVibration, writeMiningVibration } from "./MiningFeedback";

afterEach(() => vi.unstubAllGlobals());

it("plays a quiet tap and a short vibration for each collection", () => {
  const clicks = { play: vi.fn(), setEnabled: vi.fn(), dispose: vi.fn() };
  const vibrate = vi.fn();
  const feedback = new MiningFeedback(clicks, vibrate);
  feedback.play(); feedback.play();
  expect(clicks.play).toHaveBeenCalledTimes(2);
  expect(vibrate.mock.calls).toEqual([[15], [15]]);
  feedback.setSound(false);
  expect(clicks.setEnabled).toHaveBeenLastCalledWith(false);
  feedback.setVibration(false); vibrate.mockClear();
  feedback.play();
  expect(vibrate).not.toHaveBeenCalled();
  feedback.dispose();
  expect(clicks.dispose).toHaveBeenCalledOnce();
});

it("keeps collection working when sound and vibration are unavailable", () => {
  const clicks = { play: () => { throw new Error("unsupported"); }, setEnabled: vi.fn(), dispose: vi.fn() };
  const feedback = new MiningFeedback(clicks, () => { throw new Error("unsupported"); });
  expect(() => feedback.play()).not.toThrow();
  expect(() => feedback.dispose()).not.toThrow();
});

it("remembers the vibration preference and tolerates blocked storage", () => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => values.get(key),
    setItem: (key: string, value: string) => values.set(key, value) });
  expect(readMiningVibration()).toBe(true);
  writeMiningVibration(false); expect(readMiningVibration()).toBe(false);
  writeMiningVibration(true); expect(readMiningVibration()).toBe(true);
  vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); },
    setItem: () => { throw new Error("blocked"); } });
  expect(readMiningVibration()).toBe(true);
  expect(() => writeMiningVibration(false)).not.toThrow();
});
