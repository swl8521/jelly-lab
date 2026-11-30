export class FixedTimestep {
  public readonly fixedDeltaTime: number;
  public readonly maxFrameTime: number;

  private accumulator: number = 0;

  constructor(
    fixedDeltaTime: number = 1 / 60,
    maxFrameTime: number = 0.1,
  ) {
    if (
      !Number.isFinite(fixedDeltaTime) ||
      fixedDeltaTime <= 0
    ) {
      throw new Error(
        "Fixed delta time must be a finite positive number",
      );
    }

    if (
      !Number.isFinite(maxFrameTime) ||
      maxFrameTime <= 0
    ) {
      throw new Error(
        "Max frame time must be a finite positive number",
      );
    }

    this.fixedDeltaTime = fixedDeltaTime;
    this.maxFrameTime = maxFrameTime;
  }

  update(
    deltaTime: number,
    step: (deltaTime: number) => void,
  ): void {
    if (!Number.isFinite(deltaTime) || deltaTime < 0) {
      throw new Error(
        "Delta time must be a finite non-negative number",
      );
    }

    this.accumulator += Math.min(
      deltaTime,
      this.maxFrameTime,
    );

    while (this.accumulator >= this.fixedDeltaTime) {
      step(this.fixedDeltaTime);

      this.accumulator -= this.fixedDeltaTime;
    }
  }

  get alpha(): number {
    return this.accumulator / this.fixedDeltaTime;
  }

  reset(): void {
    this.accumulator = 0;
  }
}