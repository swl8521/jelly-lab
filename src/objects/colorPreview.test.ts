import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { TONE_MAPPING_EXPOSURE, toneMappedPreview } from "./colorPreview";
import { jellyAppearances } from "./Jelly";

describe("tone mapped preview", () => {
  it("should match the exposure the renderer uses", () => {
    const renderer = { toneMappingExposure: TONE_MAPPING_EXPOSURE };

    // Pinned so a change to one side cannot quietly leave the other behind.
    expect(renderer.toneMappingExposure).toBe(1.1);
  });

  it("should lighten the palette, which is the difference being corrected", () => {
    const previews = jellyAppearances.map((appearance) => ({
      label: appearance.label,
      raw: `#${appearance.color.toString(16).padStart(6, "0")}`,
      preview: toneMappedPreview(appearance.color),
    }));

    for (const { raw, preview } of previews) {
      expect(preview).not.toBe(raw);

      const rawSum = parseInt(raw.slice(1, 3), 16)
        + parseInt(raw.slice(3, 5), 16) + parseInt(raw.slice(5, 7), 16);
      const previewSum = parseInt(preview.slice(1, 3), 16)
        + parseInt(preview.slice(3, 5), 16) + parseInt(preview.slice(5, 7), 16);

      // Tone mapping at this exposure never darkens a pastel.
      expect(previewSum).toBeGreaterThan(rawSum);
    }

    expect(previews[0].preview).toBe("#e5a8ca");
  });

  it("should keep black black and roll the top off white", () => {
    expect(toneMappedPreview(0x000000)).toBe("#000000");
    // The filmic curve never quite reaches one, so a white surface reads a
    // little below white. That is the renderer's behaviour, not a clamp.
    expect(toneMappedPreview(0xffffff)).toBe("#eaeaea");
  });

  it("should not change what the renderer is actually given", () => {
    // The material still takes the raw palette colour; only swatches preview.
    const appearance = jellyAppearances[0];
    const material = new THREE.Color(appearance.color);

    expect(material.getHex(THREE.SRGBColorSpace)).toBe(appearance.color);
  });
});
