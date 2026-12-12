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

it("beats three times for a legendary find, and stops if the page goes", () => {
  vi.useFakeTimers();
  const clicks = { play: vi.fn(), setEnabled: vi.fn(), dispose: vi.fn() };
  const vibrate = vi.fn();
  const feedback = new MiningFeedback(clicks, vibrate);
  feedback.celebrate();
  expect(clicks.play).toHaveBeenCalledTimes(1);
  expect(vibrate.mock.calls).toEqual([[15], [90]]);
  vi.advanceTimersByTime(250);
  expect(clicks.play).toHaveBeenCalledTimes(3);

  // Disposing mid-celebration leaves no beat to arrive on a dead page.
  feedback.celebrate();
  feedback.dispose();
  clicks.play.mockClear();
  vi.advanceTimersByTime(250);
  expect(clicks.play).not.toHaveBeenCalled();
  vi.useRealTimers();
});

it("celebrates silently when the page is muted", () => {
  vi.useFakeTimers();
  const clicks = { play: vi.fn(), setEnabled: vi.fn(), dispose: vi.fn() };
  const vibrate = vi.fn();
  const feedback = new MiningFeedback(clicks, vibrate);
  feedback.setVibration(false); vibrate.mockClear();
  feedback.celebrate();
  vi.advanceTimersByTime(250);
  expect(vibrate).not.toHaveBeenCalled();
  expect(clicks.play).toHaveBeenCalledTimes(3);
  feedback.dispose();
  vi.useRealTimers();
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
