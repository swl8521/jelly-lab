import { describe, it, expect } from "vitest";
import { Vector3 } from "./Vector3";

describe("Vector3", () => {
  it("should initialize with zero values", () => {
    const vector = new Vector3();

    expect(vector.x).toBe(0);
    expect(vector.y).toBe(0);
    expect(vector.z).toBe(0);
  });

  it("should set vector components", () => {
    const vector = new Vector3();

    vector.set(1, 2, 3);

    expect(vector).toEqual(new Vector3(1, 2, 3));
  });

  it("should copy vector values", () => {
    const source = new Vector3(1, 2, 3);
    const target = new Vector3();

    target.copy(source);

    expect(target).toEqual(source);
    expect(target).not.toBe(source);
  });

  it("should create an independent clone", () => {
    const original = new Vector3(1, 2, 3);
    const cloned = original.clone();

    cloned.x = 10;

    expect(original.x).toBe(1);
    expect(cloned.x).toBe(10);
  });

  it("should add two vectors", () => {
    const vector = new Vector3(1, 2, 3);

    vector.add(new Vector3(4, 5, 6));

    expect(vector).toEqual(new Vector3(5, 7, 9));
  });

  it("should subtract two vectors", () => {
    const vector = new Vector3(4, 5, 6);

    vector.sub(new Vector3(1, 2, 3));

    expect(vector).toEqual(new Vector3(3, 3, 3));
  });

  it("should multiply by a scalar", () => {
    const vector = new Vector3(1, 2, 3);

    vector.multiplyScalar(2);

    expect(vector).toEqual(new Vector3(2, 4, 6));
  });

  it("should calculate squared length", () => {
    const vector = new Vector3(3, 4, 0);

    expect(vector.lengthSquared()).toBe(25);
  });

  it("should calculate vector length", () => {
    const vector = new Vector3(3, 4, 0);

    expect(vector.length()).toBe(5);
  });

  it("should normalize a vector", () => {
    const vector = new Vector3(3, 4, 0);

    vector.normalize();

    expect(vector.x).toBeCloseTo(0.6);
    expect(vector.y).toBeCloseTo(0.8);
    expect(vector.z).toBe(0);
    expect(vector.length()).toBeCloseTo(1);
  });

  it("should handle zero vector normalization", () => {
    const vector = new Vector3();

    vector.normalize();

    expect(vector).toEqual(new Vector3());
  });

  it("should support method chaining", () => {
    const vector = new Vector3(1, 2, 3);

    const result = vector
      .add(new Vector3(1, 0, 0))
      .multiplyScalar(2);

    expect(result).toBe(vector);
    expect(vector).toEqual(new Vector3(4, 4, 6));
  });

  describe("dot", () => {
    it("should calculate the dot product", () => {
      const a = new Vector3(1, 2, 3);
      const b = new Vector3(4, 5, 6);

      expect(a.dot(b)).toBe(32);
    });

    it("should return zero for perpendicular vectors", () => {
      const a = new Vector3(1, 0, 0);
      const b = new Vector3(0, 1, 0);

      expect(a.dot(b)).toBe(0);
    });

    it("should return a negative value for opposite vectors", () => {
      const a = new Vector3(1, 0, 0);
      const b = new Vector3(-1, 0, 0);

      expect(a.dot(b)).toBe(-1);
    });

    it("should return zero for a zero vector", () => {
      const a = new Vector3(1, 2, 3);
      const b = new Vector3();

      expect(a.dot(b)).toBe(0);
    });

    it("should equal length squared when dotted with itself", () => {
      const a = new Vector3(1, 2, 3);

      expect(a.dot(a)).toBe(a.lengthSquared());
    });

    it("should not modify either vector", () => {
      const a = new Vector3(1, 2, 3);
      const b = new Vector3(4, 5, 6);

      a.dot(b);

      expect(a).toEqual(new Vector3(1, 2, 3));
      expect(b).toEqual(new Vector3(4, 5, 6));
    });
  });

  describe("cross", () => {
    it("should calculate the cross product", () => {
      const a = new Vector3(1, 2, 3);
      const b = new Vector3(4, 5, 6);

      expect(a.cross(b)).toEqual(
        new Vector3(-3, 6, -3),
      );
    });

    it("should follow the right-hand rule", () => {
      const a = new Vector3(1, 0, 0);
      const b = new Vector3(0, 1, 0);

      expect(a.cross(b)).toEqual(
        new Vector3(0, 0, 1),
      );
    });

    it("should reverse direction when operands are swapped", () => {
      const a = new Vector3(1, 2, 3);
      const b = new Vector3(4, 5, 6);

      const ab = a.clone().cross(b);
      const ba = b.clone().cross(a);

      expect(ab).toEqual(ba.multiplyScalar(-1));
    });

    it("should return zero for parallel vectors", () => {
      const a = new Vector3(1, 2, 3);
      const b = new Vector3(2, 4, 6);

      expect(a.cross(b).lengthSquared()).toBe(0);
    });

    it("should return zero when crossing with a zero vector", () => {
      const a = new Vector3(1, 2, 3);

      expect(a.cross(new Vector3()).lengthSquared())
        .toBe(0);
    });

    it("should return zero when crossing with itself", () => {
      const a = new Vector3(1, 2, 3);

      expect(a.cross(a).lengthSquared()).toBe(0);
    });

    it("should produce a vector perpendicular to both operands", () => {
      const a = new Vector3(1, 2, 3);
      const b = new Vector3(4, 5, 6);

      const result = a.clone().cross(b);

      expect(result.dot(a)).toBeCloseTo(0, 10);
      expect(result.dot(b)).toBeCloseTo(0, 10);
    });

    it("should modify and return the original vector", () => {
      const a = new Vector3(1, 2, 3);
      const b = new Vector3(4, 5, 6);

      const result = a.cross(b);

      expect(result).toBe(a);
      expect(a).toEqual(new Vector3(-3, 6, -3));
    });

    it("should not modify the input vector", () => {
      const a = new Vector3(1, 2, 3);
      const b = new Vector3(4, 5, 6);

      a.cross(b);

      expect(b).toEqual(new Vector3(4, 5, 6));
    });
  });
});