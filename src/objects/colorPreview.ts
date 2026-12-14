/**
 * What the renderer does to a colour, modelled closely enough to check one.
 *
 * The scene works in linear light and tone maps the result, which lightens
 * and desaturates everything, so the number a material is given is not the
 * number that reaches the screen. The Moon's floor was picked through this:
 * {@link MoonMap.GROUND_COLOUR} is written greener than it looks because the
 * light it lies under is not white.
 *
 * It is for working a colour out and for checking one in a test, never for
 * what the renderer is given.
 */

/**
 * Exposure the renderer tone maps with. Shared so a swatch cannot drift away
 * from what the scene actually draws.
 */
export const TONE_MAPPING_EXPOSURE = 1.1;

function srgbToLinear(channel: number): number {
  return channel <= 0.04045
    ? channel / 12.92
    : Math.pow((channel + 0.055) / 1.055, 2.4);
}

function linearToSrgb(channel: number): number {
  return channel <= 0.0031308
    ? channel * 12.92
    : 1.055 * Math.pow(channel, 1 / 2.4) - 0.055;
}

/** The filmic curve three.js uses for ACESFilmicToneMapping. */
function acesFilmic(value: number): number {
  const a = 2.51;
  const b = 0.03;
  const c = 2.43;
  const d = 0.59;
  const e = 0.14;

  return Math.min(1, Math.max(0, (value * (a * value + b)) / (value * (c * value + d) + e)));
}

/**
 * How much of each channel of white light the Moon's floor actually gets,
 * measured from a screenshot of it. One means fully lit.
 *
 * A neutral grey floor arrives faintly magenta: this surface gets only five
 * tenths of the green of white light against six of the red and blue. The
 * pink rim light and the mauve underside of the hemisphere light are what
 * take the green. They are left alone - a floor is not worth relighting the
 * room for - so the floor colour is written greener instead.
 *
 * It is also why a *bright* pastel floor is not reachable at all: painted
 * fully white this floor renders `#dad5da`, so the most green it can send
 * back is 213 of 255. Re-measure if the lighting changes; `MoonMap.test.ts`
 * checks the ground colour still comes out neutral through `litPreview`.
 */
export const FLOOR_LIGHT = { r: 0.607, g: 0.532, b: 0.602 };

/**
 * How much light a surface gets, per channel of white.
 */
export interface SceneLight {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const channelsOf = (color: number): number[] =>
  [(color >> 16) & 255, (color >> 8) & 255, color & 255];

const packed = (channels: number[]): number =>
  (channels[0] << 16) | (channels[1] << 8) | channels[2];

/**
 * Roughly what a surface looks like once the scene has drawn it, given how
 * much light it gets and what it emits of its own.
 *
 * An approximation: the real pixel also carries reflections and varies across
 * the surface. Close enough to say whether a floor reads as neutral grey.
 */
export function litPreview(
  color: number,
  emissive: number,
  light: SceneLight,
  exposure: number = TONE_MAPPING_EXPOSURE,
): number {
  const albedo = channelsOf(color);
  const glow = channelsOf(emissive);
  const gain = [light.r, light.g, light.b];

  return packed(albedo.map((channel, i) => {
    const lit = srgbToLinear(channel / 255) * gain[i] + srgbToLinear(glow[i] / 255);

    return Math.round(linearToSrgb(acesFilmic(lit * exposure)) * 255);
  }));
}
