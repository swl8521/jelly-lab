import { describe,expect,it } from "vitest";
import { readFile } from "node:fs/promises";
import { hillshade,RELIEF_GRID } from "./terrain-shade.mjs";

describe("offline brightness-only relief",()=>{
  it("leaves flat and unavailable ground neutral",()=>{
    expect([...hillshade(Array(9).fill(100),3,3)]).toEqual(Array(9).fill(255));
    expect([...hillshade(Array(9).fill(null),3,3)]).toEqual(Array(9).fill(255));
    expect(hillshade([null,100,null,100,100,100,null,100,null],3,3)[4]).toBe(255);
  });
  it("darkens slopes facing away from the northwestern light and never brightens the palette",()=>{
    const west=hillshade([1000,2000,3000,1000,2000,3000,1000,2000,3000],3,3);
    const east=hillshade([3000,2000,1000,3000,2000,1000,3000,2000,1000],3,3);
    expect(east[4]).toBeLessThan(west[4]);
    expect([...east,...west].every(value=>value>=128 && value<=255)).toBe(true);
  });
  it("ships the complete 4km asset with real non-flat samples",async()=>{
    const bytes=await readFile(new URL("../public/maps/korea-relief.bin",import.meta.url));
    expect(bytes.length).toBe(RELIEF_GRID.width*RELIEF_GRID.height);
    expect(bytes.length).toBe(25245);
    expect(bytes.some(value=>value<245)).toBe(true);
  });
});
