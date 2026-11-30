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

  lerp(vector: Vector3, alpha: number): this {
    this.x += (vector.x - this.x) * alpha;
    this.y += (vector.y - this.y) * alpha;
    this.z += (vector.z - this.z) * alpha;

    return this;
  }

  dot(vector: Vector3): number {
    return (
      this.x * vector.x +
      this.y * vector.y +
      this.z * vector.z
    );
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

  cross(vector: Vector3): this {
    const x = this.y * vector.z - this.z * vector.y;
    const y = this.z * vector.x - this.x * vector.z;
    const z = this.x * vector.y - this.y * vector.x;

    return this.set(x, y, z);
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