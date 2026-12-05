import { PIANO_KEYS } from "./piano";

/**
 * What a test lays on the floor: the whole keyboard, or a tune to walk.
 *
 * A morsel's note comes from its id, so a floor a room grew on its own
 * offers whatever notes it happened to offer. That is fine for playing and
 * useless for testing: a note that never sounds cannot be told from a note
 * that never came up. These are laid by hand instead, every one of them
 * chosen.
 *
 * **A tune is laid out as a rhythm, not as a row.** The gap to the next
 * morsel is how far a jelly walks while that note is held, so a player
 * walking at a steady pace eats the tune in time. Twice the note, twice the
 * distance. That is the only way the rhythm can be heard at all: the
 * morsels have no clock of their own, and the sound is struck when one is
 * eaten.
 */

/** A note of a tune: which key, and how many beats it is held for. */
export interface TuneNote {
  /** 0 for the lowest key of the piano, 87 for the highest. */
  readonly key: number;
  readonly beats: number;
  /**
   * Keys sounding with it - the left hand.
   *
   * Laid beside the melody's morsel rather than after it, a `HAND_SPREAD`
   * to each side. A jelly is about a unit across and eats from any of its
   * particles, so it takes the whole handful in one pass and the notes are
   * struck together. Distance along the line is time; distance across it
   * is not, which is what leaves room for a chord at all.
   */
  readonly with?: readonly number[];
}

export interface Tune {
  readonly id: string;
  readonly name: string;
  /**
   * What one beat of this tune is, in beats a minute.
   *
   * Its own beat, which is not always a quarter note: a piece in 3/8 counts
   * in eighths and says so here. The layout does not use this - the gap to
   * the next morsel is in beats either way - but it is what says how fast
   * to walk the line, which is the only thing that sets the tempo.
   */
  readonly tempo: number;
  readonly notes: readonly TuneNote[];
}

/**
 * How fast to walk a tune for the tempo it is written at, in units a second.
 *
 * A beat is `BEAT_UNITS` of ground, so the pace is the beat's length over
 * the beat's time. `BARE_WALK` is a ceiling and not a fixed pace - a slow
 * piece is strolled rather than held down - so what matters is only that no
 * tune asks for more than `TOP_WALK`, which is what every step of speed in
 * the shop comes to. Past that the tempo is out of reach however much is
 * spent.
 */
export function paceOf(tune: Tune): number {
  return (BEAT_UNITS * tune.tempo) / 60;
}

/**
 * How far a jelly walks in one beat, in units.
 *
 * `MAX_PUSH_SPEED` is four units a second with nothing bought, so this is a
 * beat of seven tenths of a second at a full-tilt walk - about eighty-six
 * to the minute, which is a walking pace in both senses. It is chosen from
 * the bottom up: the shortest note of a tune is half a beat, and half of
 * this is still wider than a jelly can reach (its own width plus the
 * morsel's, under a unit), so the quick notes go down one at a time rather
 * than two at once as a chord.
 */
export const BEAT_UNITS = 2.8;

/**
 * How fast a jelly walks, in units a second: with nothing bought, and with
 * every step of speed in the shop bought. Four steps of a quarter each, so
 * the top is exactly twice the bare walk.
 */
export const BARE_WALK = 4;
export const TOP_WALK = 8;

/** The least a tune's morsels may be apart, however short the note is. */
export const LEAST_GAP = 1.3;

/**
 * How far to the side of the melody a chord's other notes are laid.
 *
 * Inside the width of a jelly, so they go down in the same pass as the
 * melody note they belong to. Wider and the chord is rolled or missed;
 * much narrower and the morsels are hard to tell apart on screen.
 */
export const HAND_SPREAD = 0.45;

/**
 * Where each note of a chord sits across the line, in units.
 *
 * The melody keeps the line itself - a player walking the tune walks over
 * the melody, and the rhythm is the distance along it - and the hand under
 * it takes turns either side.
 */
export function handOffsets(count: number): number[] {
  return Array.from({ length: count }, (_, at) => (
    at === 0 ? 0 : (at % 2 === 1 ? 1 : -1) * HAND_SPREAD * Math.ceil(at / 2)
  ));
}

/** Every key a note sounds: the melody's, then the hand under it. */
export function keysOf(note: TuneNote): number[] {
  return [note.key, ...(note.with ?? [])];
}

/** How many morsels a tune puts on the floor, chords counted. */
export function morselsOf(tune: Tune): number {
  return tune.notes.reduce((all, note) => all + keysOf(note).length, 0);
}

/** How far the morsel after a note is laid, in units. */
export function gapAfter(beats: number): number {
  if (!Number.isFinite(beats) || beats <= 0) return LEAST_GAP;

  return Math.max(LEAST_GAP, beats * BEAT_UNITS);
}

/** A quarter note. */
const q = (key: number): TuneNote => ({ key, beats: 1 });
/** A dotted quarter, and the eighth that follows it. */
const dotted = (key: number): TuneNote => ({ key, beats: 1.5 });
const eighth = (key: number): TuneNote => ({ key, beats: 0.5 });
const half = (key: number): TuneNote => ({ key, beats: 2 });

/** Middle C is MIDI 60, and the lowest key of the piano is MIDI 21. */
const C4 = 39;
const G2 = 22;
const C3 = 27;
const D4 = 41;
const E4 = 43;
const F4 = 44;
const G4 = 46;

/** Middle C is MIDI 60, and the lowest key of the piano is MIDI 21. */
const G3 = 34;

/**
 * A phrase: its melody, and whatever sounds with it.
 *
 * Kept phrase by phrase rather than as one long list because a tune repeats
 * itself. Writing the repeats out again is how a wrong note gets into one
 * copy and not the other.
 */
interface Phrase {
  readonly melody: readonly TuneNote[];
  /**
   * The notes under the melody: which note of this phrase each sounds with.
   *
   * Several may name the same note, which is how a chord is written - they
   * all go into that note's `with`. **Two under the melody is the limit, so
   * three morsels abreast.** `handOffsets` puts them at a `HAND_SPREAD`
   * either side, which is 0.9 of a unit across and just inside the width of
   * a jelly: everything there goes down in one pass and sounds together.
   * Wider than a jelly and the outside of the chord is rolled or missed, so
   * a fuller chord than this needs a jelly that has grown.
   */
  readonly beside: readonly (readonly [number, number])[];
}

/** Lays the phrases end to end, each with its own left hand under it. */
function joined(phrases: readonly Phrase[]): TuneNote[] {
  const notes: TuneNote[] = [];

  for (const phrase of phrases) {
    phrase.melody.forEach((note, at) => {
      const under = phrase.beside.filter(([where]) => where === at).map(([, key]) => key);

      notes.push(under.length === 0 ? note : { ...note, with: under });
    });
  }

  return notes;
}

/**
 * The tune of the Ode to Joy, from the last movement of Beethoven's ninth.
 *
 * The theme as it is sung: the same three bars four times over, each time
 * ending its own way, and the third of them wandering off before the last
 * brings it home. Then bars nine to sixteen again, which is how it is
 * usually played and what brings it up to about a minute's walk.
 *
 * Chosen as a first tune because it is nearly all one length of note - so
 * the row of morsels is nearly even, and a gap in it is a mistake rather
 * than the music - and because almost anybody hearing it will know at once
 * whether what they heard was right.
 *
 * It is out of copyright everywhere: Beethoven died in 1827.
 */
const ODE_OPENING: Phrase = {
  melody: [
    q(E4), q(E4), q(F4), q(G4),
    q(G4), q(F4), q(E4), q(D4),
    q(C4), q(C4), q(D4), q(E4),
    dotted(E4), eighth(D4), half(D4),
  ],
  beside: [
    [0, C3], [2, C3], [4, C3], [6, G2], [8, C3], [10, G2], [12, C3], [14, G2],
  ],
};

/** The same three bars, ending on the tonic instead of hanging on the second. */
const ODE_ANSWER: Phrase = {
  melody: [
    q(E4), q(E4), q(F4), q(G4),
    q(G4), q(F4), q(E4), q(D4),
    q(C4), q(C4), q(D4), q(E4),
    dotted(D4), eighth(C4), half(C4),
  ],
  beside: [
    [0, C3], [2, C3], [4, C3], [6, G2], [8, C3], [10, G2], [12, G2], [14, C3],
  ],
};

/**
 * Bars nine to twelve, which leave the tune for a moment.
 *
 * The only eighths in the piece, a pair to the bar, and the only time the
 * melody drops below middle C - it sinks to the G underneath before the
 * answer picks it up again.
 */
const ODE_MIDDLE: Phrase = {
  melody: [
    q(D4), q(D4), q(E4), q(C4),
    q(D4), eighth(E4), eighth(F4), q(E4), q(C4),
    q(D4), eighth(E4), eighth(F4), q(E4), q(D4),
    q(C4), q(D4), half(G3),
  ],
  beside: [
    [0, G2], [2, C3], [4, G2], [7, C3], [9, G2], [12, G2], [14, C3], [16, G2],
  ],
};

/** Fur Elise, in A minor: a beat is an eighth note, the piece being in 3/8. */
const E2 = 19;
const A2 = 24;
const G_SHARP4 = 47;
const A4 = 48;
const B4 = 50;
const C5 = 51;
const D5 = 53;
const D_SHARP5 = 54;
const E5 = 55;

/** A sixteenth note, which is half a beat where the beat is an eighth. */
const sixteenth = (key: number): TuneNote => ({ key, beats: 0.5 });
/** A note held over the rest that follows it, which is how it is heard. */
const held = (key: number, beats: number): TuneNote => ({ key, beats });

/**
 * The turn the melody is built from, which opens every phrase.
 *
 * Eight sixteenths: the rock between E and D sharp, then down through B and
 * D to C. A rest is not a morsel - nothing is struck where there is nothing
 * to eat - so the rests in the score are folded into the note before them,
 * which is what a listener hears anyway.
 */
const ELISE_TURN: readonly TuneNote[] = [
  sixteenth(E5), sixteenth(D_SHARP5), sixteenth(E5), sixteenth(D_SHARP5),
  sixteenth(E5), sixteenth(B4), sixteenth(D5), sixteenth(C5),
];

/** The first phrase, which leaves the melody hanging to start again. */
const ELISE_OPENING: Phrase = {
  melody: [
    ...ELISE_TURN,
    held(A4, 2),
    sixteenth(C4), sixteenth(E4), sixteenth(A4),
    held(B4, 2),
    sixteenth(E4), sixteenth(G_SHARP4), sixteenth(B4),
    held(C5, 2),
    held(E4, 1.5),
  ],
  beside: [[8, A2], [12, E2], [16, A2]],
};

/** The second, which brings it home to A. */
const ELISE_ANSWER: Phrase = {
  melody: [
    ...ELISE_TURN,
    held(A4, 2),
    sixteenth(C4), sixteenth(E4), sixteenth(A4),
    held(B4, 2),
    sixteenth(E4), sixteenth(C5), sixteenth(B4),
    held(A4, 3),
  ],
  beside: [[8, A2], [12, E2], [16, A2]],
};

/**
 * Fur Elise, WoO 59: the rondo's theme, played twice as the score does.
 *
 * Counted in eighths, the beat of its 3/8 - so the sixteenths the melody is
 * nearly all made of are half a beat, and a half beat is 1.4 units of
 * ground, which is wide enough that two of them do not go down as one
 * chord. That is why it can be laid at all.
 *
 * At a jelly's bare walk it comes out at about half the written tempo. The
 * speed in the shop is what buys the rest: all four steps double the walk,
 * and `paceOf` is seven units a second, so a jelly three steps up plays it
 * about right.
 *
 * Beethoven died in 1827, so it is out of copyright everywhere.
 */
const FUR_ELISE: Tune = {
  id: "elise",
  name: "엘리제를 위하여 (베토벤)",
  // Poco moto: the dotted quarter of the bar at about fifty, which is an
  // eighth at a hundred and fifty.
  tempo: 150,
  notes: joined([ELISE_OPENING, ELISE_ANSWER, ELISE_OPENING, ELISE_ANSWER]),
};

const ODE_TO_JOY: Tune = {
  id: "ode",
  name: "환희의 송가 (베토벤)",
  // The pace BEAT_UNITS was chosen for: a beat is one stride at the walk
  // a jelly has before it buys any speed.
  tempo: 86,
  notes: joined([
    ODE_OPENING, ODE_ANSWER, ODE_MIDDLE, ODE_ANSWER,
    ODE_MIDDLE, ODE_ANSWER,
  ]),
};

/**
 * The Moonlight Sonata and the Fantaisie-Impromptu, as melody lines.
 *
 * **Both are reductions, and the inner notes are a reading rather than a
 * transcription.** They are here because the user asked for them knowing
 * that ("약간 다르더라도 하나만 반영해서"): one version, chosen and written
 * down, beats four tutorials that disagree. What is anchored is the part the
 * sources do agree on - the Moonlight's melody entering on a repeated G
 * sharp above middle C with a long-short figure, and the Fantaisie's middle
 * section opening on the trilled B flat of its bar 43. The descents between
 * those are set by ear. A wrong note is one line to change, and the names
 * are written out in `tunes.test.ts` so it can be changed from there.
 *
 * Neither can be laid as it is written. The Moonlight's accompaniment is
 * triplet eighths - a third of a beat, 0.93 of a unit, under `LEAST_GAP` -
 * and the Fantaisie's outer sections are a torrent of sixteenths at a tempo
 * no walk reaches. The melody alone is what the floor can carry, which is
 * also the part anybody recognises.
 *
 * Beethoven died in 1827 and Chopin in 1849, so both are out of copyright.
 */
const C_SHARP2 = 16;
const E3 = 31;
const G_SHARP3 = 35;
const B3 = 38;
const C_SHARP5 = 52;
const G_SHARP5 = 59;
const C_SHARP6 = 64;
const A_FLAT3 = 35;
const F_SHARP5 = 57;
const A5 = 60;
const B5 = 62;
const E2_LOW = 19;
const F_SHARP2 = 21;
const A_FLAT2 = 23;
/** D flat and C sharp are the same key; each piece gets its own name. */
const D_FLAT3 = 28;
const C_SHARP3 = 28;
const C_SHARP4 = 40;
const E_FLAT3 = 30;
const F_SHARP4 = 45;
/** The same key as G sharp, under the name its own piece gives it. */
const A_FLAT4 = G_SHARP4;
const D_FLAT4 = 40;
const E_FLAT4 = 42;
const G_FLAT4 = 45;
const B_FLAT4 = 49;

/**
 * The Moonlight's opening period, bars five to eight.
 *
 * The melody sits over the triplets as a dotted quarter and an eighth, the
 * long-short that gives the movement its tread, and holds through the bar
 * after. Four bars, and then the same again - which is what the music does.
 */
const MOONLIGHT_PERIOD: Phrase = {
  melody: [
    dotted(G_SHARP4), eighth(G_SHARP4), half(G_SHARP4),
    dotted(G_SHARP4), eighth(G_SHARP4), half(G_SHARP4),
    dotted(A4), eighth(G_SHARP4), half(G_SHARP4),
    dotted(F_SHARP4), eighth(E4), half(E4),
  ],
  // One octave to the bar, as the left hand does: c sharp minor twice, then
  // A, then the E that the phrase settles on.
  beside: [[0, C_SHARP2], [3, C_SHARP2], [6, A2], [9, E2_LOW]],
};

const MOONLIGHT: Tune = {
  id: "moonlight",
  name: "월광 1악장 (베토벤)",
  // Adagio sostenuto: a quarter at about fifty-four, which is slower than a
  // jelly's bare walk - so it is strolled rather than held down.
  tempo: 54,
  notes: joined([
    MOONLIGHT_PERIOD, MOONLIGHT_PERIOD, MOONLIGHT_PERIOD, MOONLIGHT_PERIOD,
  ]),
};

/**
 * The Fantaisie-Impromptu's middle section, bars forty-three to fifty.
 *
 * The song everybody knows as "I'm Always Chasing Rainbows", in D flat. Eight
 * bars: a held note, an answer that falls away from it, and the same again a
 * step down before it comes home to the tonic. It returns four times in the
 * section, so laying it twice is the piece rather than a repeat invented for
 * the length.
 *
 * **Half notes are as long as it goes.** A whole note is 11.2 units of gap,
 * and a player sees three units ahead (`ROOM_OVERLAP`) - so a line of them
 * is three morsels and then bare ground, which reads as a tune that was
 * never finished laying. The melody moves that much anyway; holding it for
 * whole bars was the reduction being lazy, not the music.
 */
const FANTAISIE_PERIOD: Phrase = {
  melody: [
    half(B_FLAT4), q(B_FLAT4), q(A_FLAT4),
    half(G_FLAT4), q(A_FLAT4), q(B_FLAT4),
    half(A_FLAT4), q(G_FLAT4), q(F4),
    half(G_FLAT4), q(F4), q(E_FLAT4),
    half(B_FLAT4), q(B_FLAT4), q(A_FLAT4),
    half(G_FLAT4), q(A_FLAT4), q(B_FLAT4),
    half(A_FLAT4), q(G_FLAT4), q(F4),
    half(E_FLAT4), half(D_FLAT4),
  ],
  // Root and fifth rather than the root alone: three morsels abreast is
  // what a jelly takes in one pass, so a chord is what the hand can be.
  // One to a bar, on the note the bar opens with.
  beside: [
    [0, D_FLAT3], [0, A_FLAT3],
    [3, F_SHARP2], [3, D_FLAT3],
    [6, A_FLAT2], [6, E_FLAT3],
    [9, D_FLAT3], [9, A_FLAT3],
    [12, D_FLAT3], [12, A_FLAT3],
    [15, F_SHARP2], [15, D_FLAT3],
    [18, A_FLAT2], [18, E_FLAT3],
    [21, D_FLAT3], [21, A_FLAT3],
  ],
};

const FANTAISIE_IMPROMPTU: Tune = {
  id: "fantaisie",
  name: "즉흥 환상곡 중간부 (쇼팽)",
  // Moderato cantabile, a quarter at about seventy-six.
  tempo: 76,
  notes: joined([FANTAISIE_PERIOD, FANTAISIE_PERIOD]),
};

/**
 * The Moonlight's third movement, Presto agitato - the opening figure.
 *
 * A reduction again, and a frank one: what is laid is the arpeggio that
 * sweeps up two octaves and the two struck chords that answer it, alternating
 * between the tonic and the chord above it, three times over. **A beat here
 * is a sixteenth**, which is the note the movement is made of.
 *
 * **It cannot be played at its own tempo and is not meant to be.** Presto
 * agitato is sixteenths at better than six hundred to the minute - thirty-odd
 * units of ground a second against a top walk of eight - so what a player
 * hears is the shape at about a quarter speed. That is the price of laying a
 * presto on a floor, and it is why the first movement is still on the list.
 *
 * The chords are what answers "why is it one note at a time?": three morsels
 * abreast, struck together because they go down in one pass.
 */
const MOON3_TONIC: Phrase = {
  melody: [
    q(C_SHARP3), q(E3), q(G_SHARP3), q(C_SHARP4), q(E4),
    q(G_SHARP4), q(C_SHARP5), q(E5), q(G_SHARP5),
    half(C_SHARP6), half(C_SHARP6),
  ],
  beside: [
    [9, G_SHARP5], [9, E5],
    [10, G_SHARP5], [10, E5],
  ],
};

/** The same sweep on the chord above it, which is where the figure goes. */
const MOON3_UPPER: Phrase = {
  melody: [
    q(E3), q(G_SHARP3), q(B3), q(E4), q(G_SHARP4), q(B4), q(E5),
    half(G_SHARP5), half(G_SHARP5),
  ],
  beside: [
    [7, E5], [7, B4],
    [8, E5], [8, B4],
  ],
};

const MOONLIGHT_PRESTO: Tune = {
  id: "moonlight3",
  name: "월광 3악장 (베토벤)",
  // Presto agitato: a quarter at about a hundred and seventy, so a
  // sixteenth at six hundred and eighty. No walk reaches it.
  tempo: 680,
  notes: joined([
    MOON3_TONIC, MOON3_UPPER, MOON3_TONIC, MOON3_UPPER,
    MOON3_TONIC, MOON3_UPPER,
  ]),
};

/**
 * The Fantaisie-Impromptu's opening, Allegro agitato - the famous one.
 *
 * The right hand's sixteenths over the left hand's triplets, which is the
 * part the O2Jam remix builds its whole melody on. One bar is one phrase
 * here: a turn around G sharp, the sweep up through the chord, then the
 * fall back down, three times over. **A beat is a sixteenth.**
 *
 * **A reduction, and off a transcription rather than a score.** The pitches
 * come from a hobbyist letter-note transcription read against what the
 * sources agree on - the piece opens on a G sharp octave, the dominant, and
 * the figure turns chromatically around its own notes (the G natural is
 * F double sharp, the C natural is B sharp). It is the shape, not the text.
 *
 * At its own tempo this is sixteenths at better than three hundred to the
 * minute, so about sixteen units of ground a second against a top walk of
 * eight: a jelly with the speed bought plays it at **half tempo**, which is
 * fast enough to be the tune rather than a crawl.
 */
const FANTAISIE_RISE: Phrase = {
  melody: [
    q(G_SHARP4), q(A4), q(G_SHARP4), q(G4),
    q(C_SHARP5), q(E5), q(D_SHARP5), q(C_SHARP5),
    q(D_SHARP5), q(C_SHARP5), q(C5), q(C_SHARP5),
    q(E5), q(G_SHARP5), q(C_SHARP6), q(G_SHARP5),
  ],
  // The left hand's arpeggio, as its root and fifth twice to the bar.
  beside: [[0, C_SHARP3], [0, G_SHARP3], [8, C_SHARP3], [8, G_SHARP3]],
};

/** And the fall back down, which is where the run spends the other half. */
const FANTAISIE_FALL: Phrase = {
  melody: [
    q(B5), q(A5), q(G_SHARP5), q(F_SHARP5),
    q(E5), q(D_SHARP5), q(F_SHARP5), q(C_SHARP5),
    q(C5), q(D_SHARP5), q(C_SHARP5), q(B4),
    q(G_SHARP4), q(A4), q(G_SHARP4), q(G4),
  ],
  beside: [[0, C_SHARP3], [0, G_SHARP3], [8, C_SHARP3], [8, G_SHARP3]],
};

const FANTAISIE_OPENING: Tune = {
  id: "fantaisie-opening",
  name: "즉흥 환상곡 도입부 (쇼팽)",
  // Allegro agitato: a quarter at about eighty-four, so a sixteenth at
  // three hundred and thirty-six.
  tempo: 336,
  notes: joined([
    FANTAISIE_RISE, FANTAISIE_FALL, FANTAISIE_RISE, FANTAISIE_FALL,
    FANTAISIE_RISE, FANTAISIE_FALL,
  ]),
};

export const TUNES: readonly Tune[] = [
  ODE_TO_JOY, FUR_ELISE, MOONLIGHT, MOONLIGHT_PRESTO,
  FANTAISIE_OPENING, FANTAISIE_IMPROMPTU,
];

/** The whole keyboard, which is a layout but not a tune. */
export const KEYBOARD_LAYOUT = "keys";

export interface TestLayout {
  readonly id: string;
  readonly name: string;
  /** How many morsels it puts on the floor. */
  readonly notes: number;
  /** How far the last morsel is from the first, in units. */
  readonly span: number;
}

/** How long a tune's line is, end to end, in units. */
export function tuneSpan(tune: Tune): number {
  return tune.notes
    .slice(0, -1)
    .reduce((along, note) => along + gapAfter(note.beats), 0);
}

/**
 * Everything the test button can lay, for the page to offer and the room to
 * look up. One list, so the two cannot drift apart.
 */
export const TEST_LAYOUTS: readonly TestLayout[] = [
  {
    id: KEYBOARD_LAYOUT,
    name: "음 88개",
    notes: PIANO_KEYS,
    span: (PIANO_KEYS - 1) * LEAST_GAP,
  },
  ...TUNES.map((tune) => ({
    id: tune.id,
    name: tune.name,
    notes: morselsOf(tune),
    span: tuneSpan(tune),
  })),
];

export function tuneById(id: string): Tune | null {
  return TUNES.find((tune) => tune.id === id) ?? null;
}

export function layoutById(id: string): TestLayout | null {
  return TEST_LAYOUTS.find((layout) => layout.id === id) ?? null;
}
