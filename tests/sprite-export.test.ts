import { describe, expect, it } from 'vitest';
import {
  auditTransparentSpriteSheet,
  compileSurfaceMeshFromVolume,
  decodePng,
  encodePng,
  exportTransparentSpriteStrip8,
} from '../packages/core/src';
import { BUILTIN_PROPS } from '../scenes/registry';

describe('same-source 8-direction transparent sprite export', () => {
  for (const prop of BUILTIN_PROPS) {
    it(`${prop.id}: 0 semi-alpha, 0 off-palette, 0 clipped frames (1x & 4x PNG round-trip)`, () => {
      const mesh = compileSurfaceMeshFromVolume(prop.build());
      const strip = exportTransparentSpriteStrip8(prop.id, mesh);

      const a1 = auditTransparentSpriteSheet(strip.rgba1x, strip.width1x, strip.height1x, strip.sceneColors, 8);
      expect(a1.opaquePixels).toBeGreaterThan(0);
      expect(a1.semiAlphaCount).toBe(0);
      expect(a1.offPaletteCount).toBe(0);
      expect(a1.clippedFrames).toBe(0);

      const pngBytes = encodePng(strip.width4x, strip.height4x, strip.rgba4x);
      const decoded = decodePng(pngBytes);
      const a4 = auditTransparentSpriteSheet(decoded.rgba, decoded.width, decoded.height, strip.sceneColors, 8);
      expect(a4.semiAlphaCount).toBe(0);
      expect(a4.offPaletteCount).toBe(0);
      expect(a4.clippedFrames).toBe(0);
    });
  }
});
