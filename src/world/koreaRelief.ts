import * as THREE from "three";
import { KOREA_RELIEF_GRID, KOREA_RELIEF_URL } from "./koreaReliefGrid";

export interface ReliefGrid { minX:number;minZ:number;step:number;width:number;height:number }

/** Sample centres match the offline world grid; adjacent rooms use identical UV coordinates. */
export function reliefUVs(positions:Float32Array,grid:ReliefGrid=KOREA_RELIEF_GRID):Float32Array {
  const uv=new Float32Array(positions.length/3*2);
  for(let i=0,at=0;i<positions.length;i+=3) {
    uv[at++]=((positions[i]-grid.minX)/grid.step+.5)/grid.width;
    uv[at++]=((positions[i+2]-grid.minZ)/grid.step+.5)/grid.height;
  }
  return uv;
}

/** Equal linear RGB channels multiply brightness without replacing the chosen land colour. */
export function reliefTexture(pixels:Uint8Array,grid:ReliefGrid=KOREA_RELIEF_GRID):THREE.DataTexture {
  if(pixels.length!==grid.width*grid.height) throw new Error("Invalid relief texture size");
  const rgba=new Uint8Array(pixels.length*4);
  for(let i=0;i<pixels.length;i++) {
    rgba[i*4]=rgba[i*4+1]=rgba[i*4+2]=pixels[i];rgba[i*4+3]=255;
  }
  const texture=new THREE.DataTexture(rgba,grid.width,grid.height,THREE.RGBAFormat,THREE.UnsignedByteType);
  texture.colorSpace=THREE.NoColorSpace;
  texture.minFilter=texture.magFilter=THREE.LinearFilter;
  texture.wrapS=texture.wrapT=THREE.ClampToEdgeWrapping;
  texture.flipY=false;
  texture.generateMipmaps=false;
  texture.needsUpdate=true;
  return texture;
}

let pending:Promise<Uint8Array|null>|undefined;
/** One same-origin static request per page; a missing asset leaves the original plain land intact. */
export function loadKoreaRelief():Promise<Uint8Array|null> {
  pending ??= fetch(KOREA_RELIEF_URL,{cache:"no-store"}).then(async response=>{
    if(!response.ok) throw new Error("Missing relief asset");
    const pixels=new Uint8Array(await response.arrayBuffer());
    if(pixels.length!==KOREA_RELIEF_GRID.width*KOREA_RELIEF_GRID.height) throw new Error("Incomplete relief asset");
    return pixels;
  }).catch(()=>{pending=undefined;return null;});
  return pending;
}
