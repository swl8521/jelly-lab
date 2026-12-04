import { describe,expect,it } from "vitest";
import * as THREE from "three";
import { reliefTexture,reliefUVs } from "./koreaRelief";

const grid={minX:0,minZ:0,step:4,width:3,height:3};
describe("relief on the flat map",()=>{
  it("maps world sample centres without flipping north and south",()=>{
    const uv=reliefUVs(new Float32Array([0,.01,0,8,.01,8,4,.01,4]),grid);
    expect(uv[0]).toBeCloseTo(1/6);
    expect(uv[1]).toBeCloseTo(1/6);
    expect(uv[2]).toBeCloseTo(5/6);
    expect(uv[3]).toBeCloseTo(5/6);
    expect(uv[4]).toBeCloseTo(.5);
    expect(uv[5]).toBeCloseTo(.5);
  });
  it("multiplies equal linear RGB brightness, with no red tint or gamma change",()=>{
    const texture=reliefTexture(new Uint8Array([255,200,220,230,240,250,255,200,230]),grid);
    expect([...texture.image.data!.slice(0,8)]).toEqual([255,255,255,255,200,200,200,255]);
    expect(texture.colorSpace).toBe(THREE.NoColorSpace);
    expect(texture.flipY).toBe(false);
    expect(texture.wrapS).toBe(THREE.ClampToEdgeWrapping);
    texture.dispose();
  });
  it("rejects an incomplete downloaded texture",()=>{
    expect(()=>reliefTexture(new Uint8Array(8),grid)).toThrow("Invalid relief texture size");
  });
});
