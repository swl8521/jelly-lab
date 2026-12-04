/**
 * Every key of a piano, and what colour a morsel carrying it is.
 *
 * A morsel is given a note when it is put out, the same way its worth is
 * rolled then: both have to be settled before anybody walks over to it.
 *
 * **The note and the worth are rolled apart.** Two morsels sounding the same
 * note can be worth different amounts, and the colour says nothing about
 * what a morsel is worth. Worth is still carried by size - the cube root of
 * it, so a fourfold morsel is four times the volume - which is what it was
 * carried by before the colour was spent on this.
 */

/** Keys on a full piano: A0 up to C8. */
export const PIANO_KEYS = 88;

/** The MIDI number of the lowest key, A0. */
export const LOWEST_MIDI = 21;

/** Which of the twelve a pitch is, counting from C. */
const PITCH_NAMES = [
  "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
] as const;

/** Whether each of the twelve is a black key. */
const IS_BLACK = [
  false, true, false, true, false, false, true, false, true, false, true, false,
];

export interface PianoNote {
  /** 0 for the lowest key, 87 for the highest. */
  readonly key: number;
  readonly midi: number;
  /** 0 for C through 11 for B. Notes sharing this share a colour. */
  readonly pitch: number;
  /** The octave in the usual naming, so middle C is C4. */
  readonly octave: number;
  readonly name: string;
  /** Black keys are the sharps. Both kinds are given out. */
  readonly black: boolean;
  readonly hertz: number;
}

/** Brings any number into a key of the piano. */
function heldKey(key: number): number {
  if (!Number.isFinite(key)) return 0;

  return Math.min(PIANO_KEYS - 1, Math.max(0, Math.round(key)));
}

export function noteOf(key: number): PianoNote {
  const held = heldKey(key);
  const midi = LOWEST_MIDI + held;
  const pitch = midi % 12;
  // MIDI 60 is middle C, which is C4, so the octave starts at -1.
  const octave = Math.floor(midi / 12) - 1;

  return {
    key: held,
    midi,
    pitch,
    octave,
    name: `${PITCH_NAMES[pitch]}${octave}`,
    black: IS_BLACK[pitch],
    // Equal temperament from A4 at 440 Hz, which is MIDI 69.
    hertz: 440 * 2 ** ((midi - 69) / 12),
  };
}

/** Every key, low to high. Built once: there are 88 and they never change. */
export const PIANO: readonly PianoNote[] = Array.from(
  { length: PIANO_KEYS }, (_, key) => noteOf(key),
);

/** A key for a morsel, from a roll between zero and one. */
export function rollKey(random: () => number): number {
  const roll = random();
  if (!Number.isFinite(roll)) return 0;

  return heldKey(Math.floor(roll * PIANO_KEYS));
}

/**
 * A key for the morsel with this id, mixed rather than rolled.
 *
 * Not taken from the same stream of random numbers the worth and the
 * scattering come from, and that is the point: drawing one more number per
 * morsel would shift every number after it, so **every seeded world would
 * have different morsels in different places worth different amounts**. The
 * worth is to go on being rolled by the rule it always was, so the note is
 * worked out beside that rule instead of inside it.
 *
 * A morsel's id counts up one at a time, so it is mixed hard before it is
 * used: consecutive ids have to give notes all over the keyboard, not a
 * chromatic scale laid out across the floor.
 */
export function keyForId(id: number): number {
  if (!Number.isFinite(id)) return 0;

  // The finalising mix of splitmix32: cheap, and it scatters neighbours.
  let mixed = Math.round(id) | 0;
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x21f0aaad);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97);
  mixed = (mixed ^ (mixed >>> 15)) >>> 0;

  return mixed % PIANO_KEYS;
}

/**
 * How light a note's colour is, from the lowest key to the highest.
 *
 * Low notes are deeper. The range is held between these two rather than run
 * from black to white, for a measured reason: **the Moon's floor is grey**,
 * from `#939393` to `#c9cac9`, and a morsel that competes with it on
 * brightness alone loses - that is what made the old cream-to-amber morsels
 * vanish. What a grey floor cannot match is chroma, so the saturation stays
 * high across the whole keyboard and only the lightness moves. A bass note
 * is a deep saturated colour, not a dark grey one.
 */
export const DEEPEST = 0.3;
export const BRIGHTEST = 0.62;
/** How far from grey every note is, however high or low. */
export const NOTE_SATURATION = 0.82;

/** sRGB from hue, saturation and lightness, each from zero to one. */
function fromHsl(hue: number, saturation: number, lightness: number): number {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const sixth = (((hue % 1) + 1) % 1) * 6;
  const second = chroma * (1 - Math.abs((sixth % 2) - 1));
  const base = lightness - chroma / 2;

  const [r, g, b] = sixth < 1 ? [chroma, second, 0]
    : sixth < 2 ? [second, chroma, 0]
      : sixth < 3 ? [0, chroma, second]
        : sixth < 4 ? [0, second, chroma]
          : sixth < 5 ? [second, 0, chroma]
            : [chroma, 0, second];

  const level = (part: number) => Math.min(255, Math.max(0, Math.round((part + base) * 255)));

  return (level(r) << 16) | (level(g) << 8) | level(b);
}

/**
 * What colour a morsel sounding this note is.
 *
 * Hue is the pitch and nothing else, so every C is the same hue whichever
 * octave it is in - twelve hues, one for each of the twelve. Lightness is
 * the octave: the lower the key, the deeper the colour.
 */
export function noteColour(key: number): number {
  const held = heldKey(key);
  const note = noteOf(held);
  const along = held / (PIANO_KEYS - 1);

  return fromHsl(
    note.pitch / 12,
    NOTE_SATURATION,
    DEEPEST + (BRIGHTEST - DEEPEST) * along,
  );
}
