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
