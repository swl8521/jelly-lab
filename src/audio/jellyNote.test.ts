import { describe, expect, it } from "vitest";
import { JellyNoteGate, renderJellyNote } from "./JellyNote";

const settings = {strength: .7, compression: .5, release: 0, scale: 1};
function frequency(samples: Float32Array, from: number, to: number) {
  const sr = 48000;
  let crosses = 0;
  for (let i = Math.floor(from * sr) + 1; i < to * sr; i++) {
    if (samples[i - 1] <= 0 && samples[i] > 0) crosses++;
  }
  return crosses/(to-from);
}
describe("elastic pitch note PCM",() => {
  it("drops pitch quickly into a low-mid body rather than holding a hum",() => {
    const samples = renderJellyNote(48000, settings,() => .5);
    const attack = frequency(samples,.004,.025), tail = frequency(samples,.08,.14);
    expect(attack).toBeGreaterThan(tail*1.35);
    expect(tail).toBeGreaterThan(100);
    expect(tail).toBeLessThan(300);
  });
  it("keeps the note short, finite, within headroom, with a fading tail",() => {
    const samples = renderJellyNote(48000, settings);
    expect(samples.length/48000).toBeLessThan(.26);
    expect(samples.every(Number.isFinite)).toBe(true);
    expect(Math.max(...samples.map(Math.abs))).toBeLessThanOrEqual(.851);
    expect(Math.abs(samples.at(-1)!)).toBeLessThan(.001);
    expect(samples[0]).toBe(0);
  });
  it("lowers the note for larger jelly and stays silent for zero strength",() => {
    const normal = renderJellyNote(48000, settings,() => .5);
    const large = renderJellyNote(48000, {...settings, scale: 4},() => .5);
    expect(frequency(large,.08,.14)).toBeLessThan(frequency(normal,.08,.14)*.7);
    expect(renderJellyNote(48000, {...settings, strength: 0}).every(v => v === 0)).toBe(true);
  });
});
describe("deformation note onset and reversal",() => {
  it("does not loop at constant intensity and rearms after settling",() => {
    const gate = new JellyNoteGate();
    expect(gate.feed("a",.5,1,0,0)).toBe(true);
    for (let i = 1; i < 300; i++) expect(gate.feed("a", 0.5, 1, 0, i / 60)).toBe(false);
    expect(gate.feed("a",0,0,0,5)).toBe(false);
    expect(gate.feed("a",.5,1,0,5.1)).toBe(true);
  });
  it("reacts to compression changing to extension with a cooldown",() => {
    const gate = new JellyNoteGate();
    expect(gate.feed("a",.5,1,0,0)).toBe(true);
    expect(gate.feed("a",.5,0,0,.05)).toBe(false);
    expect(gate.feed("a",.5,0,0,.2)).toBe(true);
    expect(gate.feed("b",.5,1,0,.21)).toBe(true);
    gate.clear();
    expect(gate.feed("a",.5,0,0,.22)).toBe(true);
  });
  it("rejects invalid levels and noise below the onset threshold",() => {
    const gate = new JellyNoteGate();
    expect(gate.feed("a", NaN,0,0,0)).toBe(false);
    expect(gate.feed("a",.04,0,0,1)).toBe(false);
  });
});
