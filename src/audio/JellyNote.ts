export interface JellyNoteSettings {
  strength: number;
  compression: number;
  release: number;
  scale: number;
}

/** Short, pitched elastic note. Rendered PCM is also usable for an exact offline preview. */
export function renderJellyNote(sampleRate: number, settings: JellyNoteSettings, random = Math.random): Float32Array {
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) throw new Error("Invalid sample rate");
  const clamp = (v: number) => Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  const strength = clamp(settings.strength);
  const compression = clamp(settings.compression);
  const recovery = clamp(settings.release);
  const size = Number.isFinite(settings.scale) ? Math.min(4, Math.max(0.5, settings.scale)) : 1;
  const duration = 0.168 + 0.06 * strength + 0.028 * compression;
  const samples = new Float32Array(Math.ceil(duration * sampleRate));
  if (strength === 0) return samples;
  const base = (145 + 45 * (1 - compression) + 20 * recovery) / Math.sqrt(size);
  const jump = 2 ** ((14 + 6 * strength) / 12);
  let phase = 0, x1 = 0, x2 = 0, y1 = 0, y2 = 0, noiseBefore = 0, peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / sampleRate;
    const drop = Math.exp(-t / (0.027 + 0.003 * compression));
    const wobble = 1 + 0.009 * Math.sin(2 * Math.PI * 11 * t) * Math.min(1, t / 0.06);
    // A small late pitch dip suggests a sticky neck releasing, without adding another note.
    const neck = (t - 0.085) / 0.032;
    const tug = 1 - 0.04 * (1 - 0.5 * recovery) * Math.exp(-neck * neck);
    const frequency = base * (1 + (jump - 1) * drop) * wobble * tug;
    phase += 2 * Math.PI * frequency / sampleRate;
    const sine = Math.sin(phase);
    const wave = 0.88 * sine + 0.12 * (2 / Math.PI) * Math.asin(sine);
    // Resonant low-pass opens with the pitch attack and closes with the body.
    const cutoff = Math.min(sampleRate * 0.4, base * (2.8 + 6 * drop));
    const omega = 2 * Math.PI * cutoff / sampleRate;
    const cos = Math.cos(omega), alpha = Math.sin(omega) / (2 * (1.2 + 0.9 * strength));
    const a0 = 1 + alpha, b0 = (1 - cos) / 2 / a0;
    const filtered = b0 * wave + 2 * b0 * x1 + b0 * x2 + 2 * cos / a0 * y1 - (1 - alpha) / a0 * y2;
    x2 = x1; x1 = wave; y2 = y1; y1 = filtered;
    const attack = Math.min(1, t / 0.004);
    const tail = Math.min(1, (duration - t) / 0.035);
    const envelope = attack * Math.exp(-t / (0.055 + 0.025 * strength + 0.004 * compression)) * tail;
    const noise = random() * 2 - 1;
    // A quiet high-frequency texture lasts only at the beginning; the pitched body dominates.
    const wet = (noise - noiseBefore) * 0.039 * attack * Math.exp(-t / 0.024);
    noiseBefore = noise;
    const value = filtered * envelope + wet;
    samples[i] = value;
    peak = Math.max(peak, Math.abs(value));
  }
  const gain = peak > 0 ? 0.85 / peak : 0;
  for (let i = 0; i < samples.length; i++) samples[i] *= gain;
  return samples;
}

/** Per-body onset/reversal gate: a held deformation level never produces a repeating buzz. */
export class JellyNoteGate {
  private states = new Map<string, { armed: boolean; phase: string; peak: number; at: number }>();
  feed(id: string, strength: number, compression: number, release: number, now: number): boolean {
    if (![strength, compression, release, now].every(Number.isFinite)) return false;
    const state = this.states.get(id) ?? { armed: true, phase: "", peak: 0, at: -Infinity };
    this.states.set(id, state);
    if (strength < 0.035) { state.armed = true; state.peak = 0; return false; }
    if (strength < 0.08 || now - state.at < 0.14) return false;
    const phase = release > 0.55 ? "recover" : compression > 0.62 ? "compress" : compression < 0.38 ? "extend" : "shear";
    const reversal = state.phase !== phase && phase !== "shear" && strength > 0.12;
    const accent = strength > Math.max(0.18, state.peak * 1.7);
    if (!state.armed && !reversal && !accent) return false;
    state.armed = false; state.phase = phase; state.peak = strength; state.at = now;
    return true;
  }
  clear(): void { this.states.clear(); }
}
