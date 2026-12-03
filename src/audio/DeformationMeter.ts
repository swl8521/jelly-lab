interface Point { position: { x: number; y: number; z: number } }
export interface Deformation {
  rate: number;
  compression: number;
  extension: number;
  release: number;
}
const quiet = (): Deformation => ({ rate: 0, compression: 0, extension: 0, release: 0 });

/** Rotation-invariant local edge/diagonal strain, measured on the displayed lattice. */
export class DeformationMeter {
  private history = new Map<string, { lengths: Float64Array; strain: number; scale: number; motion: Deformation }>();
  private topologies = new Map<number, [number, number, number][]>();

  sample(id: string, particles: readonly Point[], dt: number, scale = 1): Deformation {
    if (!Number.isFinite(dt) || dt <= 0 || dt > 0.15 || !Number.isFinite(scale) || scale <= 0) {
      this.forget(id); return quiet();
    }
    const n = Math.round(Math.cbrt(particles.length));
    if (n < 2 || n ** 3 !== particles.length) return quiet();
    let links = this.topologies.get(n);
    if (!links) {
      links = [];
      // Axes and both diagonals on each face: shear cannot hide in unchanged edges.
      const offsets = [[1,0,0], [0,1,0], [0,0,1], [1,1,0], [1,-1,0], [1,0,1], [1,0,-1], [0,1,1], [0,1,-1]];
      for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        for (const [dx, dy, dz] of offsets) {
          const X = x+dx, Y = y+dy, Z = z+dz;
          if (X<0 || Y<0 || Z<0 || X >= n || Y >= n || Z >= n) continue;
          links.push([x+n*y+n*n*z, X+n*Y+n*n*Z, Math.hypot(dx, dy, dz)/(n-1)]);
        }
      }
      this.topologies.set(n, links);
    }
    const lengths = new Float64Array(links.length);
    let strain = 0;
    for (let i = 0; i<links.length; i++) {
      const [a, b, rest] = links[i];
      const p = particles[a].position, q = particles[b].position;
      lengths[i] = Math.hypot(p.x-q.x, p.y-q.y, p.z-q.z)/(scale*rest);
      if (!Number.isFinite(lengths[i])) { this.forget(id); return quiet(); }
      strain += Math.abs(lengths[i]-1)/links.length;
    }
    const before = this.history.get(id);
    const current = { lengths, strain, scale, motion: quiet() };
    this.history.set(id, current);
    // Growth/reset is a new reference, never a squeeze. Large discontinuities are also silent.
    if (!before || before.lengths.length !== lengths.length || Math.abs(scale-before.scale)>1e-6) return quiet();
    let compression = 0, extension = 0;
    for (let i = 0; i<lengths.length; i++) {
      const delta = lengths[i]-before.lengths[i];
      if (Math.abs(delta)>0.4) return quiet();
      compression += Math.max(0,-delta)/links.length/dt;
      extension += Math.max(0, delta)/links.length/dt;
    }
    const rate = compression+extension;
    const release = Math.min(rate, Math.max(0,(before.strain-strain)/dt));
    // Smooth fixed-step position changes so 144 Hz rendering does not turn 60 Hz physics into clicks.
    const alpha = 1-Math.exp(-dt/0.035);
    current.motion = {
      compression: before.motion.compression+(compression-before.motion.compression)*alpha,
      extension: before.motion.extension+(extension-before.motion.extension)*alpha,
      release: before.motion.release+(release-before.motion.release)*alpha,
      rate: before.motion.rate+(rate-before.motion.rate)*alpha,
    };
    return current.motion;
  }
  forget(id: string): void { this.history.delete(id); }
  clear(): void { this.history.clear(); }
}
