import { Particle } from "../Particle";
import { Tetrahedron } from "../math/Tetrahedron";
import { XPBDConstraint } from "./XPBDConstraint";

export class VolumeConstraint extends XPBDConstraint {
  public readonly particleA: Particle;
  public readonly particleB: Particle;
  public readonly particleC: Particle;
  public readonly particleD: Particle;

  private _restVolume: number;
  private lambda = 0;

  private static readonly EPSILON = 1e-12;

  constructor(
    particleA: Particle,
    particleB: Particle,
    particleC: Particle,
    particleD: Particle,
    compliance: number = 0,
  ) {
    super(compliance);
    const particles = [
      particleA,
      particleB,
      particleC,
      particleD,
    ];

    if (new Set(particles).size !== 4) {
      throw new Error(
        "Volume constraint requires four different particles",
      );
    }

    this.particleA = particleA;
    this.particleB = particleB;
    this.particleC = particleC;
    this.particleD = particleD;

    this._restVolume = Tetrahedron.calculateSignedVolume(
      particleA.position,
      particleB.position,
      particleC.position,
      particleD.position,
    );

    if (
      !Number.isFinite(this._restVolume) ||
      this._restVolume === 0
    ) {
      throw new Error(
        "Rest volume must be finite and non-zero",
      );
    }
  }

  /**
   * Settable because a jelly that absorbs something grows: the shape it is
   * trying to hold gets bigger. Zero has no sign, so the solver would not
   * know which way to push the tetrahedron.
   */
  get restVolume(): number {
    return this._restVolume;
  }

  set restVolume(value: number) {
    if (!Number.isFinite(value) || value === 0) {
      throw new Error("Rest volume must be finite and non-zero");
    }
    this._restVolume = value;
  }

  containsParticle(particle: Particle): boolean {
    return (
      this.particleA === particle ||
      this.particleB === particle ||
      this.particleC === particle ||
      this.particleD === particle
    );
  }

  beginStep(): void {
    this.lambda = 0;
  }

  solve(deltaTime: number): void {
    const alpha = this.scaledCompliance(deltaTime);

    const wA = this.particleA.inverseMass;
    const wB = this.particleB.inverseMass;
    const wC = this.particleC.inverseMass;
    const wD = this.particleD.inverseMass;

    if (wA + wB + wC + wD === 0) return;

    const a = this.particleA.predictedPosition;
    const b = this.particleB.predictedPosition;
    const c = this.particleC.predictedPosition;
    const d = this.particleD.predictedPosition;

    // The same arithmetic as `Tetrahedron.calculateVolumeAndGradients`, in the
    // same order, but kept in locals: this is the hottest loop in a step, and
    // writing four gradient vectors only to read them back cost measurably.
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

    // Gradient B = AC x AD / 6
    const gradientBX = (acY * adZ - acZ * adY) * scale;
    const gradientBY = (acZ * adX - acX * adZ) * scale;
    const gradientBZ = (acX * adY - acY * adX) * scale;

    // Gradient C = AD x AB / 6
    const gradientCX = (adY * abZ - adZ * abY) * scale;
    const gradientCY = (adZ * abX - adX * abZ) * scale;
    const gradientCZ = (adX * abY - adY * abX) * scale;

    // Gradient D = AB x AC / 6
    const gradientDX = (abY * acZ - abZ * acY) * scale;
    const gradientDY = (abZ * acX - abX * acZ) * scale;
    const gradientDZ = (abX * acY - abY * acX) * scale;

    // Gradient A = -(B + C + D)
    const gradientAX = (gradientBX + gradientCX + gradientDX) * -1;
    const gradientAY = (gradientBY + gradientCY + gradientDY) * -1;
    const gradientAZ = (gradientBZ + gradientCZ + gradientDZ) * -1;

    const volume = abX * gradientBX + abY * gradientBY + abZ * gradientBZ;

    const error = volume - this._restVolume;

    const denominator =
      wA * (gradientAX * gradientAX + gradientAY * gradientAY + gradientAZ * gradientAZ) +
      wB * (gradientBX * gradientBX + gradientBY * gradientBY + gradientBZ * gradientBZ) +
      wC * (gradientCX * gradientCX + gradientCY * gradientCY + gradientCZ * gradientCZ) +
      wD * (gradientDX * gradientDX + gradientDY * gradientDY + gradientDZ * gradientDZ);

    if (
      !Number.isFinite(denominator) ||
      denominator <= VolumeConstraint.EPSILON
    ) {
      return;
    }

    const lambda = (-error - alpha * this.lambda) / (denominator + alpha);

    if (!Number.isFinite(lambda)) return;
    this.lambda += lambda;

    const scaleA = lambda * wA;
    a.x += gradientAX * scaleA;
    a.y += gradientAY * scaleA;
    a.z += gradientAZ * scaleA;

    const scaleB = lambda * wB;
    b.x += gradientBX * scaleB;
    b.y += gradientBY * scaleB;
    b.z += gradientBZ * scaleB;

    const scaleC = lambda * wC;
    c.x += gradientCX * scaleC;
    c.y += gradientCY * scaleC;
    c.z += gradientCZ * scaleC;

    const scaleD = lambda * wD;
    d.x += gradientDX * scaleD;
    d.y += gradientDY * scaleD;
    d.z += gradientDZ * scaleD;
  }
}
