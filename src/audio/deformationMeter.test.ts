import { describe, expect, it } from "vitest";
import { DeformationMeter } from "./DeformationMeter";

function grid(transform = (x: number, y: number, z: number) => [x, y, z]) {
  const points = [];
  for (let z = 0; z<2; z++) for (let y = 0; y<2; y++) for (let x = 0; x<2; x++) {
    const [X, Y, Z] = transform(x-0.5, y-0.5, z-0.5);
    points.push({ position: { x: X, y: Y, z: Z } });
  }
  return points;
}
const dt = 1/60;
describe("deformation-driven sound",() => {
  it("ignores translation and rigid rotation together",() => {
    const meter = new DeformationMeter();
    meter.sample("a", grid(), dt);
    const angle = 0.8;
    const result = meter.sample("a", grid((x, y, z) => [x*Math.cos(angle)-y*Math.sin(angle)+5, x*Math.sin(angle)+y*Math.cos(angle)-2, z+1]), dt);
    expect(result.rate).toBeLessThan(1e-12);
  });
  it("distinguishes squeezing, extending and recovery, and stays quiet while held",() => {
    const meter = new DeformationMeter();
    meter.sample("a", grid(), dt);
    const compressed = grid((x, y, z) => [x, y*0.95, z]);
    const squeeze = meter.sample("a", compressed, dt);
    expect(squeeze.compression).toBeGreaterThan(0);
    expect(squeeze.extension).toBe(0);
    expect(squeeze.release).toBe(0);
    for (let i = 0; i < 40; i++) meter.sample("a", compressed, dt);
    expect(meter.sample("a", compressed, dt).rate).toBeLessThan(1e-7);
    const recovery = meter.sample("a", grid(), dt);
    expect(recovery.extension).toBeGreaterThan(0);
    expect(recovery.release).toBeGreaterThan(0);
    const stretch = meter.sample("a", grid((x, y, z) => [x, y*1.04, z]), dt);
    expect(stretch.extension).toBeGreaterThan(0);
    expect(stretch.release).toBeLessThan(recovery.release);
  });
  it("detects changing angles even if all axial edge lengths remain constant",() => {
    const meter = new DeformationMeter();
    meter.sample("a", grid(), dt);
    const shear = meter.sample("a", grid((x, y, z) => [x+Math.sin(.1)*y, Math.cos(.1)*y, z]), dt);
    expect(shear.rate).toBeGreaterThan(0.01);
  });
  it("ignores growth and long frame gaps, with separate body histories",() => {
    const meter = new DeformationMeter();
    meter.sample("a", grid(), dt);
    expect(meter.sample("a", grid((x, y, z) => [x*1.2, y*1.2, z*1.2]), dt,1.2).rate).toBe(0);
    expect(meter.sample("b", grid((x, y, z) => [x, y*.9, z]), dt).rate).toBe(0);
    expect(meter.sample("a", grid(),1).rate).toBe(0);
    expect(meter.sample("a", grid(), dt).rate).toBe(0);
    meter.clear();
    expect(meter.sample("b", grid(), dt).rate).toBe(0);
  });
  it("discards discontinuities rather than playing reset jumps",() => {
    const meter = new DeformationMeter();
    meter.sample("a", grid(), dt);
    expect(meter.sample("a", grid((x, y, z) => [x*3, y*3, z*3]), dt).rate).toBe(0);
  });
});
