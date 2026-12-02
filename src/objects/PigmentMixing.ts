import { Color } from "spectral.js";
import type { Rgb } from "./ParticleColorField";

export const SPECTRAL_BANDS = 38;
// 38 absorption coefficients, one scattering weight, three reconstruction residuals.
export const PIGMENT_CHANNELS = SPECTRAL_BANDS + 4;
const SCATTERING = SPECTRAL_BANDS;

/** Linear spectral integration, obtained from Spectral.js instead of duplicating its data. */
const spectrumToRgb = new Float64Array(SPECTRAL_BANDS * 3);
for (let band = 0; band < SPECTRAL_BANDS; band++) {
  const basis = Array<number>(SPECTRAL_BANDS).fill(0);
  basis[band] = 1;
  const rgb = new Color(basis).lRGB;
  for (let channel = 0; channel < 3; channel++) spectrumToRgb[band * 3 + channel] = rgb[channel];
}

function toSrgb(value: number): number {
  return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
}

/** Called only on assignment, never per diffusion link or vertex. Input is intended linear RGB. */
export function encodePigment(rgb: Rgb): Float64Array {
  for (const value of [rgb.r, rgb.g, rgb.b]) {
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error("Pigment RGB must be finite and within [0, 1]");
  }
  const source = new Color([toSrgb(rgb.r) * 255, toSrgb(rgb.g) * 255, toSrgb(rgb.b) * 255]);
  const values = new Float64Array(PIGMENT_CHANNELS);
  // Keep K and S separately: averaging decoded RGB or re-encoding after each
  // pair would lose composition and make repeated mixing depend on its path.
  const scattering = source.luminance;
  for (let i = 0; i < SPECTRAL_BANDS; i++) values[i] = source.KS[i] * scattering;
  values[SCATTERING] = scattering;
  const reconstructed = rawRgb(values, { r: 0, g: 0, b: 0 });
  values[SCATTERING + 1] = rgb.r - reconstructed.r;
  values[SCATTERING + 2] = rgb.g - reconstructed.g;
  values[SCATTERING + 3] = rgb.b - reconstructed.b;
  return values;
}

function rawRgb(values: Float64Array, target: Rgb): Rgb {
  target.r = 0;
  target.g = 0;
  target.b = 0;
  const scattering = values[SCATTERING];
  if (scattering <= 0) return target;
  for (let i = 0; i < SPECTRAL_BANDS; i++) {
    const ks = Math.max(0, values[i] / scattering);
    // Rationalized Kubelka–Munk inversion avoids cancellation for black.
    const reflectance = 1 / (1 + ks + Math.sqrt(ks * ks + 2 * ks));
    target.r += spectrumToRgb[i * 3] * reflectance;
    target.g += spectrumToRgb[i * 3 + 1] * reflectance;
    target.b += spectrumToRgb[i * 3 + 2] * reflectance;
  }
  target.r += values[SCATTERING + 1];
  target.g += values[SCATTERING + 2];
  target.b += values[SCATTERING + 3];
  return target;
}

/** Allocation-free conversion for rendering. Diffusion never calls this. */
export function decodePigment(values: Float64Array, target: Rgb): Rgb {
  rawRgb(values, target);
  target.r = Math.min(1, Math.max(0, target.r));
  target.g = Math.min(1, Math.max(0, target.g));
  target.b = Math.min(1, Math.max(0, target.b));
  return target;
}
