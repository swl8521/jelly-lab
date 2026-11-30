import { describe, expect, it } from "vitest";
import { PhysicsRecorder } from "./PhysicsRecorder";
import { PhysicsWorld } from "../PhysicsWorld";
import { Particle } from "../Particle";
import { Vector3 } from "../math/Vector3";

describe("PhysicsRecorder", () => {
  it("should initialize with default capacity", () => {
    const recorder = new PhysicsRecorder();

    expect(recorder.maxRecords).toBe(1801);
    expect(recorder.recordCount).toBe(0);
    expect(recorder.isFull).toBe(false);
  });

  it("should support custom capacity", () => {
    const recorder = new PhysicsRecorder(10);

    expect(recorder.maxRecords).toBe(10);
  });

  it("should capture physics state", () => {
    const recorder = new PhysicsRecorder();
    const world = new PhysicsWorld();

    world.addParticle(
      new Particle(new Vector3(1, 2, 3)),
    );

    recorder.capture(world, 0, 0);

    const record = recorder.getRecords()[0];

    expect(recorder.recordCount).toBe(1);
    expect(record.step).toBe(0);
    expect(record.time).toBe(0);

    expect(record.snapshot.particleCount).toBe(1);
    expect(record.snapshot.centerOfMass)
      .toEqual(new Vector3(1, 2, 3));
  });

  it("should preserve previous snapshots", () => {
    const recorder = new PhysicsRecorder();
    const world = new PhysicsWorld();

    const particle = new Particle(
      new Vector3(0, 3, 0),
    );

    world.addParticle(particle);

    recorder.capture(world, 0, 0);

    world.step(1 / 60);

    recorder.capture(world, 1, 1 / 60);

    const records = recorder.getRecords();

    expect(records).toHaveLength(2);

    expect(records[0].snapshot.centerOfMass.y)
      .toBe(3);

    expect(records[1].snapshot.centerOfMass.y)
      .toBeLessThan(3);

    expect(records[1].step).toBe(1);
    expect(records[1].time).toBeCloseTo(1 / 60);
  });

  it("should stop recording when capacity is reached", () => {
    const recorder = new PhysicsRecorder(2);
    const world = new PhysicsWorld();

    recorder.capture(world, 0, 0);
    recorder.capture(world, 1, 1 / 60);
    recorder.capture(world, 2, 2 / 60);

    expect(recorder.recordCount).toBe(2);
    expect(recorder.isFull).toBe(true);

    expect(recorder.getRecords()[1].step).toBe(1);
  });

  it("should clear records and allow recording again", () => {
    const recorder = new PhysicsRecorder(1);
    const world = new PhysicsWorld();

    recorder.capture(world, 0, 0);

    expect(recorder.isFull).toBe(true);

    recorder.clear();

    expect(recorder.recordCount).toBe(0);
    expect(recorder.isFull).toBe(false);

    recorder.capture(world, 1, 1 / 60);

    expect(recorder.recordCount).toBe(1);
    expect(recorder.getRecords()[0].step).toBe(1);
  });

  it.each([
    0,
    -1,
    1.5,
    NaN,
    Infinity,
    -Infinity,
  ])(
    "should reject invalid capacity: %s",
    (capacity) => {
      expect(
        () => new PhysicsRecorder(capacity),
      ).toThrow(
        "Max records must be a positive integer",
      );
    },
  );
});