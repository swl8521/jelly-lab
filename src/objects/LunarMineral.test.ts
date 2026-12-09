import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { LUNAR_MINERALS, makeLunarMineral, mineralAt } from "./LunarMineral";

describe("mineral specimens", () => {
  it("gives a four-site room four stable, different mineral specimens", () => {
    const specimens = [0, 1, 2, 3].map((index) => mineralAt("17:34", index));
    expect(new Set(specimens.map((mineral) => mineral.id)).size).toBe(4);
    expect(mineralAt("17:34", 2)).toBe(specimens[2]);
  });

  it("keeps the specimens grounded and within the capture centre", () => {
    for (const mineral of LUNAR_MINERALS) {
      const group = makeLunarMineral(mineral);
      const box = new THREE.Box3().setFromObject(group);
      expect(box.min.y).toBeCloseTo(0, 6);
      expect(box.max.y).toBeGreaterThan(0.2);
      expect(Math.max(Math.abs(box.min.x), Math.abs(box.max.x), Math.abs(box.min.z), Math.abs(box.max.z)))
        .toBeLessThan(0.65);
      group.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      });
    }
  });
});
