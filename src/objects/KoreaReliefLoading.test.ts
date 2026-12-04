import { afterEach,expect,it,vi } from "vitest";
import type * as THREE from "three";

afterEach(()=>{vi.unstubAllGlobals();vi.resetModules();});

it("actually attaches the fetched relief to the land material in a browser environment",async()=>{
  vi.resetModules();vi.stubGlobal("window",{});
  const pixels=new Uint8Array(25245).fill(200);
  const fetcher=vi.fn().mockResolvedValue({ok:true,arrayBuffer:async()=>pixels.buffer});
  vi.stubGlobal("fetch",fetcher);
  const {KoreaMap,LAND_COLOUR}=await import("./KoreaMap");
  const map=new KoreaMap();
  const material=(map.group.children[0] as THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>).material;
  try {
    await vi.waitFor(()=>expect(material.map).not.toBeNull());
    expect((material.map as THREE.DataTexture).image.data![0]).toBe(200);
    expect(material.color.getHex()).toBe(LAND_COLOUR);
    expect(fetcher).toHaveBeenCalledWith(expect.stringContaining("?v="),{cache:"no-store"});
  } finally {map.dispose();}
});

it("can retry a previously missing asset instead of permanently caching unshaded land",async()=>{
  vi.resetModules();
  const pixels=new Uint8Array(25245).fill(255);
  const fetcher=vi.fn().mockResolvedValueOnce({ok:false}).mockResolvedValueOnce({ok:true,arrayBuffer:async()=>pixels.buffer});
  vi.stubGlobal("fetch",fetcher);
  const {loadKoreaRelief}=await import("../world/koreaRelief");
  expect(await loadKoreaRelief()).toBeNull();
  expect(await loadKoreaRelief()).toEqual(pixels);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
