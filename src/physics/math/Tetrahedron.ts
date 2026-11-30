import { Vector3 } from "./Vector3";

export interface VolumeGradients {
  a: Vector3;
  b: Vector3;
  c: Vector3;
  d: Vector3;
}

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
  ): VolumeGradients {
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

  static calculateVolumeAndGradients(
    a: Vector3,
    b: Vector3,
    c: Vector3,
    d: Vector3,
    gradients: VolumeGradients,
  ): number {
    const abX = b.x - a.x;
    const abY = b.y - a.y;
    const abZ = b.z - a.z;

    const acX = c.x - a.x;
    const acY = c.y - a.y;
    const acZ = c.z - a.z;

    const adX = d.x - a.x;
    const adY = d.y - a.y;
    const adZ = d.z - a.z;

    const scale = 1 / 6;

    // Gradient B = AC × AD / 6
    gradients.b.set(
      (acY * adZ - acZ * adY) * scale,
      (acZ * adX - acX * adZ) * scale,
      (acX * adY - acY * adX) * scale,
    );

    // Gradient C = AD × AB / 6
    gradients.c.set(
      (adY * abZ - adZ * abY) * scale,
      (adZ * abX - adX * abZ) * scale,
      (adX * abY - adY * abX) * scale,
    );

    // Gradient D = AB × AC / 6
    gradients.d.set(
      (abY * acZ - abZ * acY) * scale,
      (abZ * acX - abX * acZ) * scale,
      (abX * acY - abY * acX) * scale,
    );

    // Gradient A = -(B + C + D)
    gradients.a
      .copy(gradients.b)
      .add(gradients.c)
      .add(gradients.d)
      .multiplyScalar(-1);

    // Signed Volume = AB · Gradient B
    return (
      abX * gradients.b.x +
      abY * gradients.b.y +
      abZ * gradients.b.z
    );
  }
}