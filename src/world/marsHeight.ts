import type { GlobeTerrain } from "../objects/MoonGlobe";
import { METRES_PER_UNIT } from "./moon";

export const MARS_RADIUS = 3_389_500 / METRES_PER_UNIT;
const HEIGHT_LIFT = 3;
const HEIGHT_WIDTH = 5760;
const HEIGHT_HEIGHT = 2880;

/** MOLA MEGDR topography in metres, north to south, east from 0°, cell-centred. */
export function marsTerrain(
  bytes: ArrayBuffer, width = HEIGHT_WIDTH, height = HEIGHT_HEIGHT, deltaEncoded = false,
): GlobeTerrain {
  if (bytes.byteLength !== width * height * 2 || width < 2 || height < 2) {
    throw new Error("Invalid Mars topography grid dimensions");
  }
  const data = new DataView(bytes);
  if (deltaEncoded) {
    for (let row = 0; row < height; row++) {
      let metres = 0;
      for (let column = 0; column < width; column++) {
        const offset = (row * width + column) * 2;
        metres += data.getInt16(offset);
        data.setInt16(offset, metres);
      }
    }
  }

  const value = (column: number, row: number) => data.getInt16((row * width + column) * 2);
  const rowMean = (row: number) => {
    let sum = 0;
    for (let column = 0; column < width; column++) sum += value(column, row);
    return sum / width;
  };

  const northPole = rowMean(0);
  const southPole = rowMean(height - 1);

  return {
    baseRadius: MARS_RADIUS,
    sampleRadius(x, y, z) {
      const col = Math.atan2(x, z) * width / (2 * Math.PI) - 0.5;
      const row = (0.5 - Math.atan2(y, Math.hypot(x, z)) / Math.PI) * height - 0.5;
      const wholeCol = Math.floor(col);
      const west = (wholeCol + width) % width;
      const east = (west + 1) % width;
      const eastFraction = col - wholeCol;
      const rowValue = (index: number) => {
        const first = value(west, index);
        return first + (value(east, index) - first) * eastFraction;
      };
      let metres;
      if (row < 0) {
        metres = northPole + (rowValue(0) - northPole) * (2 * row + 1);
      } else if (row >= height - 1) {
        metres = southPole + (rowValue(height - 1) - southPole) * (2 * (height - 0.5 - row));
      } else {
        const north = Math.floor(row);
        const first = rowValue(north);
        metres = first + (rowValue(north + 1) - first) * (row - north);
      }
      return MARS_RADIUS + metres * HEIGHT_LIFT / METRES_PER_UNIT;
    },
  };
}

export async function loadMarsTerrain(signal: AbortSignal): Promise<GlobeTerrain> {
  // Serve gzip as a binary asset so the browser does not decompress it before this loader.
  const response = await fetch("/maps/mars-mola-16ppd.delta.bin", { signal });
  if (!response.ok || !response.body) throw new Error(`Mars topography response: ${response.status}`);
  const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
  return marsTerrain(await new Response(stream).arrayBuffer(), HEIGHT_WIDTH, HEIGHT_HEIGHT, true);
}
