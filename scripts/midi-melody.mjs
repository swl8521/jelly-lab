/**
 * Pulls one melody line out of a MIDI file, written as `tunes.ts` reads it.
 *
 * Twenty-one of the tunes in `src/shared/tunes.ts` came through here rather
 * than out of memory: the Mutopia Project publishes a MIDI beside each of
 * its engravings (https://www.mutopiaproject.org/, public domain editions),
 * and this keeps the **top voice** of one - whichever note sounds highest at
 * each point, with the gap to the next onset as its length. A floor has no
 * clock, so that gap *is* the rhythm: the interval between onsets is exactly
 * what `gapAfter` wants, which is why a transcription can be read straight
 * off a MIDI and laid down.
 *
 *   node scripts/midi-melody.mjs <file.mid> [grid] [unit] [skip] [take] [flats] [tracks] [floor]
 *
 * - `grid`  slots to a quarter note that onsets are rounded to (default 4).
 * - `unit`  beats to a quarter note, so the beat can be an eighth or a
 *           sixteenth (default 1). Keep `unit >= grid / 2` or the shortest
 *           note falls under half a beat, where two morsels land inside one
 *           jelly and sound as a chord instead of in time.
 * - `skip`/`take`  which stretch of the piece to take.
 * - `flats` spells black keys as flats rather than sharps.
 * - `tracks` a comma separated list, usually the one holding the melody.
 * - `floor` drops anything under this MIDI pitch, for a track that carries
 *           an accompaniment as well as the tune.
 *
 * Run it on nothing and it prints every track with its pitch range and name,
 * which is how you find out which one to ask for.
 */
import { readFileSync } from "node:fs";

/** A variable length quantity, which is how MIDI writes its delta times. */
function varlen(data, at) {
  let out = 0;

  for (;;) {
    const byte = data[at++];
    out = (out << 7) | (byte & 0x7f);
    if (!(byte & 0x80)) return [out, at];
  }
}

/** Every note on, with the tick it starts at and the track it came from. */
function read(path) {
  const data = readFileSync(path);
  if (data.toString("latin1", 0, 4) !== "MThd") throw new Error("not a midi file");

  const count = data.readUInt16BE(10);
  const division = data.readUInt16BE(12);
  const notes = [];
  const names = [];
  let at = 14;
  let tempo = 500000;

  for (let track = 0; track < count; track++) {
    if (data.toString("latin1", at, at + 4) !== "MTrk") throw new Error("bad track");

    const end = at + 8 + data.readUInt32BE(at + 4);
    at += 8;
    let now = 0;
    let running = null;
    names[track] = [];

    while (at < end) {
      const [delta, next] = varlen(data, at);
      now += delta;
      at = next;

      let status = data[at];
      if (status < 0x80) {
        status = running;
      } else {
        at++;
        running = status;
      }

      if (status === 0xff) {
        const meta = data[at++];
        const [size, after] = varlen(data, at);
        // A tempo is one of these, and so is the staff's name - which is how
        // a track says it is the violin rather than the cello.
        if (meta === 0x51) tempo = data.readUIntBE(after, 3);
        if (meta === 0x03 || meta === 0x04) {
          names[track].push(data.toString("latin1", after, after + size));
        }
        at = after + size;
      } else if (status === 0xf0 || status === 0xf7) {
        const [size, after] = varlen(data, at);
        at = after + size;
      } else if (status >= 0x80 && status < 0xc0) {
        const pitch = data[at];
        const loud = data[at + 1];
        at += 2;
        if ((status & 0xf0) === 0x90 && loud > 0) notes.push({ now, pitch, track });
      } else if (status >= 0xc0 && status < 0xe0) {
        at += 1;
      } else if (status >= 0xe0) {
        at += 2;
      } else {
        throw new Error(`unknown status ${status}`);
      }
    }

    at = end;
  }

  return { division, tempo, notes, names };
}

const SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLATS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/** `60` is middle C, which `keyOfName` calls C4. */
function nameOf(pitch, flats) {
  return `${(flats ? FLATS : SHARPS)[pitch % 12]}${Math.floor(pitch / 12) - 1}`;
}

const [path, grid = "4", unit = "1", skip = "0", take = "96", flats = "sharps",
  tracks = "-", floor = "0"] = process.argv.slice(2);

if (!path) {
  console.error("usage: node scripts/midi-melody.mjs <file.mid> [grid] [unit] ...");
  process.exit(2);
}

const { division, tempo, notes, names } = read(path);

if (tracks === "-") {
  console.log(`division=${division} quarter=${(6e7 / tempo).toFixed(1)}bpm`);
  const seen = new Map();
  for (const note of notes) {
    const was = seen.get(note.track) ?? { count: 0, low: 128, high: 0 };
    seen.set(note.track, {
      count: was.count + 1,
      low: Math.min(was.low, note.pitch),
      high: Math.max(was.high, note.pitch),
    });
  }
  for (const [track, what] of [...seen].sort((one, two) => one[0] - two[0])) {
    console.log(`  track ${track}: ${what.count} notes `
      + `${nameOf(what.low, false)}..${nameOf(what.high, false)} ${names[track].join(" ")}`);
  }
  process.exit(0);
}

const wanted = new Set(tracks.split(",").map(Number));
const step = division / Number(grid);
const top = new Map();

for (const note of notes) {
  if (!wanted.has(note.track) || note.pitch < Number(floor)) continue;

  // Half of a slot goes to the slot before it, not the one after: an onset
  // sitting exactly between two is heard on the earlier beat, and rounding
  // it forward would walk the whole line late.
  const slot = Math.ceil(note.now / step - 0.5);
  top.set(slot, Math.max(top.get(slot) ?? 0, note.pitch));
}

const line = [...top].sort((one, two) => one[0] - two[0]);
const written = line.map(([slot, pitch], at) => {
  // The gap to the next onset is this note's length. The last one has no
  // next, so it gets a beat - nothing is laid after it anyway.
  const gap = at + 1 < line.length ? line[at + 1][0] - slot : Number(grid);
  const beats = (gap / Number(grid)) * Number(unit);

  // Three beats is as far as a morsel may be laid before the one after it is
  // out of sight, so a longer note is held for three and no more.
  return { pitch, beats: Math.min(3, Math.round(beats * 4) / 4) };
});

const picked = written.slice(Number(skip), Number(skip) + Number(take));
const words = picked.map(({ pitch, beats }) => (
  beats === 1
    ? nameOf(pitch, flats === "flats")
    : `${nameOf(pitch, flats === "flats")}~${beats}`
));

console.log(`# quarter=${(6e7 / tempo).toFixed(1)}bpm notes=${picked.length} `
  + `shortest=${Math.min(...picked.map((note) => note.beats))} `
  + `beats=${picked.reduce((all, note) => all + note.beats, 0)}`);
for (let at = 0; at < words.length; at += 8) {
  console.log(`  ${words.slice(at, at + 8).join(" ")}`);
}
