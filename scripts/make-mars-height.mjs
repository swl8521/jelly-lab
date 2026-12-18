import { readFile, writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";

// MOLA MEGDR megt90n000eb.img: 5760 × 2880 big-endian signed metres.
const width = 5760;
const height = 2880;
const source = process.argv[2];
if (!source) throw new Error("Usage: node scripts/make-mars-height.mjs <megt90n000eb.img>");
const bytes = await readFile(source);
if (bytes.length !== width * height * 2) throw new Error("Invalid MOLA MEGDR file size");

for (let row = 0; row < height; row++) {
  let previous = 0;
  for (let column = 0; column < width; column++) {
    const offset = (row * width + column) * 2;
    const metres = bytes.readInt16BE(offset);
    bytes.writeUInt16BE((metres - previous) & 0xffff, offset);
    previous = metres;
  }
}
await writeFile("public/maps/mars-mola-16ppd.delta.bin", gzipSync(bytes, { level: 9 }));
