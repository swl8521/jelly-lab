import { Vector3 } from "./Vector3";

export class Tetrahedron {
  static calculateSignedVolume(
    a: Vector3,
    b: Vector3,
    c: Vector3,
    d: Vector3,
  ): number {
    const ab = b.clone().sub(a);
    const ac = c.clone().sub(a);
    const ad = d.clone().sub(a);

    return ab.dot(ac.cross(ad)) / 6;
  }

  static calculateVolumeGradients(
    a: Vector3,
    b: Vector3,
    c: Vector3,
    d: Vector3,
  ): {
    a: Vector3;
    b: Vector3;
    c: Vector3;
    d: Vector3;
  } {
    const ab = b.clone().sub(a);
    const ac = c.clone().sub(a);
    const ad = d.clone().sub(a);

    const gradientB = ac.clone()
      .cross(ad)
      .multiplyScalar(1 / 6);

    const gradientC = ad.clone()
      .cross(ab)
      .multiplyScalar(1 / 6);

    const gradientD = ab.clone()
      .cross(ac)
      .multiplyScalar(1 / 6);

    const gradientA = gradientB.clone()
      .add(gradientC)
      .add(gradientD)
      .multiplyScalar(-1);

    return {
      a: gradientA,
      b: gradientB,
      c: gradientC,
      d: gradientD,
    };
  }
}