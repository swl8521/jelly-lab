export class Vector3 {
  public x: number;
  public y: number;
  public z: number;

  constructor(
    x: number = 0,
    y: number = 0,
    z: number = 0,
  ) {
    this.x = x;
    this.y = y;
    this.z = z;
  }

  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;

    return this;
  }

  copy(vector: Vector3): this {
    this.x = vector.x;
    this.y = vector.y;
    this.z = vector.z;

    return this;
  }

  clone(): Vector3 {
    return new Vector3(this.x, this.y, this.z);
  }

  add(vector: Vector3): this {
    this.x += vector.x;
    this.y += vector.y;
    this.z += vector.z;

    return this;
  }

  sub(vector: Vector3): this {
    this.x -= vector.x;
    this.y -= vector.y;
    this.z -= vector.z;

    return this;
  }

  multiplyScalar(scalar: number): this {
    this.x *= scalar;
    this.y *= scalar;
    this.z *= scalar;

    return this;
  }

  lengthSquared(): number {
    return (
      this.x * this.x +
      this.y * this.y +
      this.z * this.z
    );
  }

  length(): number {
    return Math.sqrt(this.lengthSquared());
  }

  normalize(): this {
    const length = this.length();

    if (length > 0) {
      this.multiplyScalar(1 / length);
    }

    return this;
  }
}