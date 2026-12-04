import type { Rgb } from "./ParticleColorField";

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
 * Roughly what a colour looks like once the scene has drawn it.
 *
 * A swatch painted with the raw material colour does not match the jelly:
 * the renderer works in linear light and tone maps the result, which lightens
 * and desaturates everything. Pink `#ea86ad` reaches the screen near
 * `#e5a8ca`.
 *
 * This takes the material colour as fully lit, which is close for a surface
 * under this scene's lighting but is still an approximation: the real pixel
 * also carries reflections, clearcoat and transmission, and varies across the
 * surface. It is for previews only, never for what the renderer is given.
 */
export function toneMappedPreview(
  color: number,
  exposure: number = TONE_MAPPING_EXPOSURE,
): string {
  const channels = [(color >> 16) & 255, (color >> 8) & 255, color & 255];

  const mapped = channels.map((channel) => {
    const linear = srgbToLinear(channel / 255);
    const encoded = linearToSrgb(acesFilmic(linear * exposure));
    return Math.round(Math.min(1, Math.max(0, encoded)) * 255);
  });

  return `#${mapped.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Positive root of the ACES rational curve: the light that comes out of the
 * curve as `target`. Not clamped - light is not capped at one, only the
 * albedo of a surface is.
 */
function acesInput(target: number): number {
  if (target <= 0) return 0;
  const a = 2.51 - 2.43 * target;
  const b = 0.03 - 0.59 * target;

  return Math.max(0, (-b + Math.sqrt(b * b + 0.56 * a * target)) / (2 * a));
}

/** Positive root of the ACES rational curve, clamped to representable albedo. */
function inverseAces(target: number, exposure: number): number {
  return Math.min(1, acesInput(target) / exposure);
}

function compensatedChannel(value: number): number {
  const albedo = inverseAces(Math.min(1, Math.max(0, value)), TONE_MAPPING_EXPOSURE);
  return srgbToLinear(Math.round(Math.min(1, Math.max(0, linearToSrgb(albedo))) * 255) / 255);
}

/** Apply display compensation only after pigment mixing, matching the palette's 8-bit albedo. */
export function linearRgbToMaterial(color: Rgb, target: Rgb): Rgb {
  target.r = compensatedChannel(color.r);
  target.g = compensatedChannel(color.g);
  target.b = compensatedChannel(color.b);
  return target;
}

/**
 * How much of each channel of white light the floor actually gets.
 *
 * Measured, not reasoned: a screenshot of the floor painted `0xd7ecc4` came
 * out at `#c9cdbd`, and these are the numbers that turn one into the other.
 * The pink rim light and the mauve underside of the hemisphere light are
 * what take the green. They are left alone - the jellies are lit by them
 * too, and a floor is not worth relighting the room for.
 *
 * It is why a *bright* pastel floor is not reachable by reflecting at all:
 * painted fully white this floor renders `#dad5da`, so the most green it can
 * send back is 213 of 255. Re-measure if the lighting changes - `litPreview`
 * is the forward direction, and `MoonMap.test.ts` checks the ground colour
 * still comes out neutral through it.
 */
export const FLOOR_LIGHT = { r: 0.607, g: 0.532, b: 0.602 };

/**
 * The material colour that reaches the screen as `color`.
 *
 * The inverse of {@link toneMappedPreview}: the renderer lightens and
 * desaturates, so the material is given something deeper to start from and
 * the drawn jelly matches the colour that was chosen.
 *
 * Bright colours can run out of room. Tone mapping rolls the top off, so some
 * of them cannot be reached even with a fully white channel; those clamp and
 * land a few levels short. The same approximation as the preview applies:
 * reflections and transmission are not modelled.
 */
export function inverseToneMapped(
  color: number,
  exposure: number = TONE_MAPPING_EXPOSURE,
): number {
  const channels = [(color >> 16) & 255, (color >> 8) & 255, color & 255];

  const corrected = channels.map((channel) => {
    const wanted = srgbToLinear(channel / 255);
    const albedo = inverseAces(wanted, exposure);
    return Math.round(Math.min(1, Math.max(0, linearToSrgb(albedo))) * 255);
  });

  return (corrected[0] << 16) | (corrected[1] << 8) | corrected[2];
}

/**
 * How much of each channel of white light a surface actually gets, measured
 * from a screenshot of it. One means fully lit.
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

const lightOf = (light: SceneLight): number[] => [light.r, light.g, light.b];

/**
 * Roughly what a surface looks like once the scene has drawn it, given how
 * much light it gets and what it emits of its own.
 *
 * {@link toneMappedPreview} takes a surface as fully lit, which is near
 * enough for a jelly standing in the open. A floor is not: it lies flat
 * under lights that are not white and not overhead, and it came out at a
 * little over half the brightness they would give.
 */
export function litPreview(
  color: number,
  emissive: number,
  light: SceneLight,
  exposure: number = TONE_MAPPING_EXPOSURE,
): number {
  const albedo = channelsOf(color);
  const glow = channelsOf(emissive);
  const gain = lightOf(light);

  return packed(albedo.map((channel, i) => {
    const lit = srgbToLinear(channel / 255) * gain[i] + srgbToLinear(glow[i] / 255);

    return Math.round(linearToSrgb(acesFilmic(lit * exposure)) * 255);
  }));
}

/** A slightly deeper version of a colour, for the inner glow. */
export function deriveAttenuation(color: number): number {
  const channels = [(color >> 16) & 255, (color >> 8) & 255, color & 255];

  const deeper = channels.map((channel) => {
    const linear = srgbToLinear(channel / 255) * 0.82;
    return Math.round(linearToSrgb(linear) * 255);
  });

  return (deeper[0] << 16) | (deeper[1] << 8) | deeper[2];
}

/** `#rrggbb` for CSS, from the same integer the materials use. */
export function hexOf(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}
