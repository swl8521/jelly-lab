export interface FrameSample {
  interval: number;
  simulation: number;
  mesh: number;
  render: number;
}

/** Bounded rolling window; milliseconds per displayed frame, including zero-step frames. */
export class FrameProfile {
  private samples: FrameSample[] = [];
  add(sample: FrameSample): void {
    if (sample.interval <= 0 || !Object.values(sample).every(Number.isFinite)) return;
    this.samples.push(sample);
    if (this.samples.length > 120) this.samples.shift();
  }
  reset(): void { this.samples = []; }
  snapshot() {
    if (!this.samples.length) return null;
    const mean = (key: keyof FrameSample) => this.samples.reduce((sum, row) => sum + row[key], 0) / this.samples.length;
    const sorted = this.samples.map((row) => row.interval).sort((a, b) => a - b);
    return {
      fps: 1000 / mean("interval"),
      frame: mean("interval"),
      p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
      simulation: mean("simulation"), mesh: mean("mesh"), render: mean("render"),
      samples: this.samples.length,
    };
  }
}
