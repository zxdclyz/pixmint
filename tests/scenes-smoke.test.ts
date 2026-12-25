import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_CAMERA,
  DEFAULT_LIGHT_DIR,
  computeDefaultOrigin,
  renderPreparedSceneCPU,
} from '../packages/core/src';
import { BUILTIN_SCENES } from '../scenes/registry';

describe('flagship scenes smoke test', () => {
  afterEach(() => new Promise((resolve) => setTimeout(resolve, 10)));

  for (const entry of BUILTIN_SCENES) {
    it(`${entry.id}: watertight topology, branch-true normals, 0 off-palette & 0 semi-alpha`, () => {
      const built = entry.build();
      expect(built.bases.length).toBeGreaterThan(0);
      expect(built.totalTris).toBeGreaterThan(0);

      const seen = new Set<unknown>();
      for (const base of built.bases) {
        if (seen.has(base.mesh)) continue;
        seen.add(base.mesh);
        expect(base.mesh.diagnostics.unmatchedHalfEdges).toBe(0);
        expect(base.mesh.diagnostics.badVertexNormalTris).toBe(0);
      }

      const w = 160;
      const h = 110;
      const origin = computeDefaultOrigin(built.prepared.framingVol, w, h, DEFAULT_CAMERA, {
        includeShadow: true,
        lightDir: DEFAULT_LIGHT_DIR,
      });
      const frame = renderPreparedSceneCPU(built.prepared, {
        width: w,
        height: h,
        originX: origin.originX,
        originY: origin.originY,
        camera: DEFAULT_CAMERA,
        lightDir: DEFAULT_LIGHT_DIR,
        style: { opaqueBackground: true, virtualGroundShadow: true, outlines: true, sun: 'bvh', ao: true },
      });

      const allowed = new Set<number>();
      for (let i = 0; i < frame.sceneColors.length; i++) {
        const c = frame.sceneColors[i]!;
        if (c !== 0) allowed.add(c >>> 0);
      }
      let semi = 0;
      let off = 0;
      for (let i = 0; i < frame.rgba.length; i += 4) {
        const a = frame.rgba[i + 3]!;
        if (a !== 0 && a !== 255) semi++;
        if (a === 255) {
          const packed = (((frame.rgba[i]! << 24) | (frame.rgba[i + 1]! << 16) | (frame.rgba[i + 2]! << 8) | 255) >>> 0);
          if (!allowed.has(packed)) off++;
        }
      }
      expect(semi).toBe(0);
      expect(off).toBe(0);
    }, 60_000);
  }
});
