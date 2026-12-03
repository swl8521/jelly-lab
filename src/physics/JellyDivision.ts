import type { JellyBody } from "./createDemoSimulation";
import { Vector3 } from "./math/Vector3";

export const DIVISION_FACTOR = Math.cbrt(0.5);

/** Two scaled copies preserve actual signed volume; translations separate them without an impulse. */
export function planJellyDivision(body: JellyBody, radius: number, roomLimit: number): [Vector3[], Vector3[]] | null {
  const particles = body.lattice.getParticles();
  const center = new Vector3();
  for (const p of particles) center.add(p.position);
  center.multiplyScalar(1 / particles.length);
  const relative = particles.map(p => p.position.clone().sub(center).multiplyScalar(DIVISION_FACTOR));
  const min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const p of relative) {
    min.x = Math.min(min.x, p.x); min.y = Math.min(min.y, p.y); min.z = Math.min(min.z, p.z);
    max.x = Math.max(max.x, p.x); max.y = Math.max(max.y, p.y); max.z = Math.max(max.z, p.z);
  }
  const axes: ("x" | "z")[] = max.x-min.x <= max.z-min.z ? ["x", "z"] : ["z", "x"];
  for (const axis of axes) {
    const distance = (max[axis]-min[axis]+2*radius+0.025)/2;
    const low = min.clone(), high = max.clone();
    low[axis] -= distance; high[axis] += distance;
    if (high.x-low.x>2*roomLimit || high.z-low.z>2*roomLimit) continue;
    const origin = center.clone();
    origin.x = Math.max(-roomLimit-low.x, Math.min(roomLimit-high.x, origin.x));
    origin.z = Math.max(-roomLimit-low.z, Math.min(roomLimit-high.z, origin.z));
    origin.y = Math.max(origin.y,-low.y+0.002);
    return [-1,1].map(sign => relative.map(p => {
      const placed = p.clone().add(origin);
      placed[axis] += sign*distance;
      return placed;
    })) as [Vector3[], Vector3[]];
  }
  return null;
}
