import { describe, expect, it } from "vitest";
import { Vector3 } from "./Vector3";
import { Tetrahedron } from "./Tetrahedron";

describe("Tetrahedron", () => {
  describe("calculateSignedVolume", () => {
    it("should calculate the volume of a unit tetrahedron", () => {
      const a = new Vector3(0, 0, 0);
      const b = new Vector3(1, 0, 0);
      const c = new Vector3(0, 1, 0);
      const d = new Vector3(0, 0, 1);

      const volume = Tetrahedron.calculateSignedVolume(
        a, b, c, d,
      );

      expect(volume).toBeCloseTo(1 / 6, 10);
    });

    it("should return a negative volume for reversed orientation", () => {
      const a = new Vector3(0, 0, 0);
      const b = new Vector3(1, 0, 0);
      const c = new Vector3(0, 1, 0);
      const d = new Vector3(0, 0, 1);

      const volume = Tetrahedron.calculateSignedVolume(
        a, c, b, d,
      );

      expect(volume).toBeCloseTo(-1 / 6, 10);
    });

    it("should return zero for coplanar vertices", () => {
      const a = new Vector3(0, 0, 0);
      const b = new Vector3(1, 0, 0);
      const c = new Vector3(0, 1, 0);
      const d = new Vector3(1, 1, 0);

      expect(
        Tetrahedron.calculateSignedVolume(a, b, c, d),
      ).toBe(0);
    });

    it("should return zero for coincident vertices", () => {
      const a = new Vector3(0, 0, 0);
      const b = new Vector3(1, 0, 0);
      const c = new Vector3(0, 1, 0);

      expect(
        Tetrahedron.calculateSignedVolume(a, b, c, a),
      ).toBe(0);
    });

    it("should scale volume cubically", () => {
      const a = new Vector3(0, 0, 0);
      const b = new Vector3(2, 0, 0);
      const c = new Vector3(0, 2, 0);
      const d = new Vector3(0, 0, 2);

      expect(
        Tetrahedron.calculateSignedVolume(a, b, c, d),
      ).toBeCloseTo(8 / 6, 10);
    });

    it("should preserve volume under translation", () => {
      const a = new Vector3(10, 20, 30);
      const b = new Vector3(11, 20, 30);
      const c = new Vector3(10, 21, 30);
      const d = new Vector3(10, 20, 31);

      expect(
        Tetrahedron.calculateSignedVolume(a, b, c, d),
      ).toBeCloseTo(1 / 6, 10);
    });

    it("should not modify the input vertices", () => {
      const a = new Vector3(1, 2, 3);
      const b = new Vector3(2, 2, 3);
      const c = new Vector3(1, 3, 3);
      const d = new Vector3(1, 2, 4);

      Tetrahedron.calculateSignedVolume(a, b, c, d);

      expect(a).toEqual(new Vector3(1, 2, 3));
      expect(b).toEqual(new Vector3(2, 2, 3));
      expect(c).toEqual(new Vector3(1, 3, 3));
      expect(d).toEqual(new Vector3(1, 2, 4));
    });
  });

  describe("calculateVolumeGradients", () => {
    function createVertices() {
      return {
        a: new Vector3(0, 0, 0),
        b: new Vector3(1, 0, 0),
        c: new Vector3(0, 1, 0),
        d: new Vector3(0, 0, 1),
      };
    }

    it("should calculate gradients for a unit tetrahedron", () => {
      const { a, b, c, d } = createVertices();

      const gradients =
        Tetrahedron.calculateVolumeGradients(a, b, c, d);

      expect(gradients.a.x).toBeCloseTo(-1 / 6, 10);
      expect(gradients.a.y).toBeCloseTo(-1 / 6, 10);
      expect(gradients.a.z).toBeCloseTo(-1 / 6, 10);

      expect(gradients.b).toEqual(
        new Vector3(1 / 6, 0, 0),
      );

      expect(gradients.c).toEqual(
        new Vector3(0, 1 / 6, 0),
      );

      expect(gradients.d).toEqual(
        new Vector3(0, 0, 1 / 6),
      );
    });

    it("should have a zero gradient sum", () => {
      const { a, b, c, d } = createVertices();

      const gradients =
        Tetrahedron.calculateVolumeGradients(a, b, c, d);

      const sum = gradients.a.clone()
        .add(gradients.b)
        .add(gradients.c)
        .add(gradients.d);

      expect(sum.length()).toBeLessThan(1e-10);
    });

    it("should preserve gradients under translation", () => {
      const { a, b, c, d } = createVertices();

      const before =
        Tetrahedron.calculateVolumeGradients(a, b, c, d);

      const offset = new Vector3(10, 20, 30);

      a.add(offset);
      b.add(offset);
      c.add(offset);
      d.add(offset);

      const after =
        Tetrahedron.calculateVolumeGradients(a, b, c, d);

      expect(after).toEqual(before);
    });

    it("should scale gradients quadratically", () => {
      const { a, b, c, d } = createVertices();

      const before =
        Tetrahedron.calculateVolumeGradients(a, b, c, d);

      a.multiplyScalar(2);
      b.multiplyScalar(2);
      c.multiplyScalar(2);
      d.multiplyScalar(2);

      const after =
        Tetrahedron.calculateVolumeGradients(a, b, c, d);

      expect(after.a).toEqual(before.a.multiplyScalar(4));
      expect(after.b).toEqual(before.b.multiplyScalar(4));
      expect(after.c).toEqual(before.c.multiplyScalar(4));
      expect(after.d).toEqual(before.d.multiplyScalar(4));
    });

    it("should not modify input vertices", () => {
      const { a, b, c, d } = createVertices();

      Tetrahedron.calculateVolumeGradients(a, b, c, d);

      expect(a).toEqual(new Vector3(0, 0, 0));
      expect(b).toEqual(new Vector3(1, 0, 0));
      expect(c).toEqual(new Vector3(0, 1, 0));
      expect(d).toEqual(new Vector3(0, 0, 1));
    });
  });

  it("should match numerical gradients for an irregular tetrahedron", () => {
    const a = new Vector3(0.2, -0.3, 0.5);
    const b = new Vector3(1.4, 0.1, -0.2);
    const c = new Vector3(-0.4, 1.2, 0.3);
    const d = new Vector3(0.3, 0.4, 1.7);

    const gradients =
      Tetrahedron.calculateVolumeGradients(a, b, c, d);

    const vertices = [a, b, c, d];

    const analyticalGradients = [
      gradients.a,
      gradients.b,
      gradients.c,
      gradients.d,
    ];

    const axes = ["x", "y", "z"] as const;

    const h = 1e-5;

    for (let i = 0; i < vertices.length; i++) {
      const vertex = vertices[i];
      const gradient = analyticalGradients[i];

      for (const axis of axes) {
        const original = vertex[axis];

        vertex[axis] = original + h;

        const volumePlus =
          Tetrahedron.calculateSignedVolume(a, b, c, d);

        vertex[axis] = original - h;

        const volumeMinus =
          Tetrahedron.calculateSignedVolume(a, b, c, d);

        vertex[axis] = original;

        const numericalGradient =
          (volumePlus - volumeMinus) / (2 * h);

        expect(gradient[axis]).toBeCloseTo(
          numericalGradient,
          8,
        );
      }
    }
  });

  describe("calculateVolumeAndGradients", () => {
    it("should match existing volume and gradient calculations", () => {
      const a = new Vector3(0.2, -0.3, 0.5);
      const b = new Vector3(1.4, 0.1, -0.2);
      const c = new Vector3(-0.4, 1.2, 0.3);
      const d = new Vector3(0.3, 0.4, 1.7);

      const expectedVolume =
        Tetrahedron.calculateSignedVolume(a, b, c, d);

      const expectedGradients =
        Tetrahedron.calculateVolumeGradients(a, b, c, d);

      const gradients = {
        a: new Vector3(),
        b: new Vector3(),
        c: new Vector3(),
        d: new Vector3(),
      };

      const volume =
        Tetrahedron.calculateVolumeAndGradients(
          a, b, c, d, gradients,
        );

      expect(volume).toBeCloseTo(expectedVolume, 10);

      const keys = ["a", "b", "c", "d"] as const;
      const axes = ["x", "y", "z"] as const;

      for (const key of keys) {
        for (const axis of axes) {
          expect(gradients[key][axis]).toBeCloseTo(
            expectedGradients[key][axis],
            10,
          );
        }
      }
    });

    it("should reuse provided gradient objects", () => {
      const gradients = {
        a: new Vector3(),
        b: new Vector3(),
        c: new Vector3(),
        d: new Vector3(),
      };

      const references = { ...gradients };

      Tetrahedron.calculateVolumeAndGradients(
        new Vector3(0, 0, 0),
        new Vector3(1, 0, 0),
        new Vector3(0, 1, 0),
        new Vector3(0, 0, 1),
        gradients,
      );

      expect(gradients.a).toBe(references.a);
      expect(gradients.b).toBe(references.b);
      expect(gradients.c).toBe(references.c);
      expect(gradients.d).toBe(references.d);
    });
  });
});