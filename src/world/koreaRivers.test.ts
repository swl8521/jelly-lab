import { describe,expect,it } from "vitest";
import { riversIn,boxAround } from "./koreaClip";
import { KOREA_RIVERS } from "./koreaRivers";

describe("OSM river network",()=>{
  it("clips an open waterway without adding a closing edge",()=>{
    const segments=riversIn({minX:-8,maxX:8,minZ:-8,maxZ:8},[[-20,2,20,2]]);
    expect(segments).toEqual([-8,2,8,2]);
  });
  it("has the wider river network, including the Han near Seoul",()=>{
    expect(KOREA_RIVERS.length).toBeGreaterThan(3);
    expect(riversIn(boxAround({x:0,z:0})).length).toBeGreaterThan(0);
    expect(KOREA_RIVERS.every(path=>path.length>=4 && path.length%2===0 && path.every(Number.isFinite))).toBe(true);
  });
  it("indexes the same segments as direct clipping, without duplicated room crossings",()=>{
    const box=boxAround({x:0,z:0});
    const normalize=(values:number[])=>Array.from({length:values.length/4},(_,i)=>values.slice(i*4,i*4+4).map(v=>v.toFixed(6)).join(",")).sort();
    expect(normalize(riversIn(box))).toEqual(normalize(riversIn(box,KOREA_RIVERS.slice())));
  });
});
