import { describe, it, expect, vi } from "vitest";
import { FixedTimestep } from "./FixedTimestep";

describe("FixedTimestep", () => {
  describe("initialization", () => {
    it("should initialize default settings", () => {
      const timestep = new FixedTimestep();

      expect(timestep.fixedDeltaTime).toBe(1 / 60);
      expect(timestep.maxFrameTime).toBe(0.1);
      expect(timestep.alpha).toBe(0);
    });

    it("should support custom settings", () => {
      const timestep = new FixedTimestep(1 / 120, 0.2);

      expect(timestep.fixedDeltaTime).toBe(1 / 120);
      expect(timestep.maxFrameTime).toBe(0.2);
    });
  });

  describe("accumulation", () => {
    it("should not step before enough time accumulates", () => {
      const timestep = new FixedTimestep();
      const step = vi.fn();

      timestep.update(0.005, step);

      expect(step).not.toHaveBeenCalled();
    });

    it("should execute one fixed step", () => {
      const timestep = new FixedTimestep();
      const step = vi.fn();

      timestep.update(1 / 60, step);

      expect(step).toHaveBeenCalledTimes(1);
      expect(step).toHaveBeenCalledWith(1 / 60);
    });

    it("should accumulate time across updates", () => {
      const timestep = new FixedTimestep();
      const step = vi.fn();

      timestep.update(1 / 120, step);

      expect(step).not.toHaveBeenCalled();

      timestep.update(1 / 120, step);

      expect(step).toHaveBeenCalledTimes(1);
    });

    it("should execute multiple steps in one update", () => {
      const timestep = new FixedTimestep();
      const step = vi.fn();

      timestep.update(0.04, step);

      expect(step).toHaveBeenCalledTimes(2);
    });

    it("should preserve remaining time", () => {
      const timestep = new FixedTimestep();
      const step = vi.fn();

      timestep.update(0.04, step);

      expect(timestep.alpha).toBeCloseTo(0.4);
    });
  });

  describe("frame rate independence", () => {
    it.each([30, 60, 120])(
      "should execute 60 steps per second at %i FPS",
      (fps) => {
        const timestep = new FixedTimestep();
        const step = vi.fn();

        for (let i = 0; i < fps; i++) {
          timestep.update(1 / fps, step);
        }

        expect(step).toHaveBeenCalledTimes(60);
        expect(timestep.alpha).toBeCloseTo(0);
      },
    );
  });

  describe("stability", () => {
    it("should limit excessive frame time", () => {
      const timestep = new FixedTimestep();
      const step = vi.fn();

      timestep.update(10, step);

      expect(step).toHaveBeenCalledTimes(6);
    });

    it("should reset accumulated time", () => {
      const timestep = new FixedTimestep();
      const step = vi.fn();

      timestep.update(1 / 120, step);
      timestep.reset();

      expect(timestep.alpha).toBe(0);

      timestep.update(1 / 120, step);

      expect(step).not.toHaveBeenCalled();
    });

    it("should accept zero delta time", () => {
      const timestep = new FixedTimestep();
      const step = vi.fn();

      timestep.update(0, step);

      expect(step).not.toHaveBeenCalled();
      expect(timestep.alpha).toBe(0);
    });
  });

  describe("validation", () => {
    it.each([-1, NaN, Infinity, -Infinity])(
      "should reject invalid delta time: %s",
      (deltaTime) => {
        const timestep = new FixedTimestep();

        expect(() => {
          timestep.update(deltaTime, vi.fn());
        }).toThrow(
          "Delta time must be a finite non-negative number",
        );
      },
    );

    it.each([0, -1, NaN, Infinity, -Infinity])(
      "should reject invalid fixed delta time: %s",
      (fixedDeltaTime) => {
        expect(() => {
          new FixedTimestep(fixedDeltaTime);
        }).toThrow(
          "Fixed delta time must be a finite positive number",
        );
      },
    );

    it.each([0, -1, NaN, Infinity, -Infinity])(
      "should reject invalid max frame time: %s",
      (maxFrameTime) => {
        expect(() => {
          new FixedTimestep(1 / 60, maxFrameTime);
        }).toThrow(
          "Max frame time must be a finite positive number",
        );
      },
    );
  });
});