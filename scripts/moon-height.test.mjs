import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { groundFrom, MOON_HEIGHT_GRID } from "../src/world/moonHeight";

// 셰이프 자산이 아니라 바닥 그 자체이므로, 배포본이 격자와 맞는지는 여기서 지킨다.
describe("the height asset the room stands on", () => {
  it("ships complete, as the grid says it is", async () => {
    const bytes = await readFile(new URL("../public/maps/moon-height.bin", import.meta.url));

    expect(bytes.length).toBe(MOON_HEIGHT_GRID.width * MOON_HEIGHT_GRID.height * 2);
  });

  it("is the near side and not a flat field", async () => {
    const bytes = await readFile(new URL("../public/maps/moon-height.bin", import.meta.url));
    const ground = groundFrom(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // Walked rather than spread: a million samples through Math.min costs a
    // stack. A few units either way is what the near side comes to at this
    // lift - a wall or a plain would both mean the asset is wrong.
    let low = Infinity;
    let high = -Infinity;
    for (let x = -260; x <= 260; x += 7) for (let z = -260; z <= 260; z += 7) {
      const here = ground(x, z);
      if (here < low) low = here;
      if (here > high) high = here;
    }

    expect(low).toBeLessThan(-1);
    expect(high).toBeGreaterThan(1);
    expect(high).toBeLessThan(6);
  });
});
