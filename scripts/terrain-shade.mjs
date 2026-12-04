/** Four-kilometre world grid, padded beyond the current Korean coastline. */
export const RELIEF_GRID = {minX:-232,minZ:-144,step:4,width:153,height:165};

/** Neutral white on flat/missing ground. Grayscale attenuation only, never a new land colour. */
export function hillshade(elevations,width,height,spacingMetres=4000) {
  if(elevations.length!==width*height || width<2 || height<2 || spacingMetres<=0) throw new Error("Invalid relief grid");
  const pixels=new Uint8Array(width*height);
  const available=value=>typeof value==="number" && Number.isFinite(value);
  const light={x:-0.5,y:Math.SQRT1_2,z:-0.5};
  for(let z=0;z<height;z++) for(let x=0;x<width;x++) {
    const at=z*width+x,center=elevations[at];
    if(!available(center)) {pixels[at]=255;continue;}
    const get=(X,Z)=>{
      const value=elevations[Math.max(0,Math.min(height-1,Z))*width+Math.max(0,Math.min(width-1,X))];
      return available(value) ? value:center;
    };
    const nx=-5*(get(x+1,z)-get(x-1,z))/(2*spacingMetres);
    const nz=-5*(get(x,z+1)-get(x,z-1))/(2*spacingMetres);
    const diffuse=(nx*light.x+light.y+nz*light.z)/Math.hypot(nx,1,nz)/light.y;
    // Keep a visible ridge on the lit side too; clipping all lit slopes to white erased most hills.
    const away=Math.max(0,Math.min(1,1-diffuse));
    const ridge=Math.min(1,Math.hypot(nx,nz));
    const brightness=Math.max(0.5,1-0.65*away-0.3*ridge);
    pixels[at]=Math.round(brightness*255);
  }
  return pixels;
}
