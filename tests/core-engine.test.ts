import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CAMERA,
  DEFAULT_LIGHT_DIR,
  LIGHTING_ENV_V1,
  compileSurfaceMeshFromVolume,
  computeDefaultOrigin,
  createFrameWorkspace,
  createMaterialPalette,
  createSceneBuilder,
  recommendFrameSize,
  renderMeshSceneCPU,
  renderPreparedSceneCPU,
  prepareScene,
  sdf,
  shadeSurfacePixel,
} from '../packages/core/src';
import {
  buildCalBasinHoopNozzle,
  buildCalCornellAlcove,
  buildCalExposureCube,
  buildCalGalleryBeams,
  buildCalShaderSphere,
  buildCalStairsAndRamps,
} from './fixtures/calibration-fixtures';
import { buildPlasterArchBlock, buildPlasterArchCylinders, buildPlasterLayeredScaffold } from './fixtures/bench-plaster-studies';
import { buildSdfBarrelFixture, buildSdfGnarledTreeFixture, buildSdfTruckFixture } from './fixtures/sdf-showcase';

function checkFramePurity(rgba: Uint8ClampedArray, allowedColors: Uint32Array): {
  semiAlpha: number;
  offPalette: number;
} {
  const allowed = new Set<number>();
  for (let i = 0; i < allowedColors.length; i++) {
    const c = allowedColors[i]!;
    if (c !== 0) allowed.add(c >>> 0);
  }
  let semiAlpha = 0;
  let offPalette = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3]!;
    if (a !== 0 && a !== 255) semiAlpha++;
    if (a === 255) {
      const packed = (((rgba[i]! << 24) | (rgba[i + 1]! << 16) | (rgba[i + 2]! << 8) | 255) >>> 0);
      if (!allowed.has(packed)) offPalette++;
    }
  }
  return { semiAlpha, offPalette };
}

describe('SH1 + Oklab physical lighting invariants', () => {
  it('assigns exact 3/2/1 tiers to orthogonal cube faces rotated at hero yaw 38 deg', () => {
    const yaw = (38 * Math.PI) / 180;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const z = shadeSurfacePixel({
      finish: 'MATTE',
      worldShadeN: [0, 0, 1],
      worldBentN: [0, 0, 1],
      lightDir: DEFAULT_LIGHT_DIR,
      inCastShadow: false,
      skyVis: 1,
      crevVis: 1,
    });
    const y = shadeSurfacePixel({
      finish: 'MATTE',
      worldShadeN: [-s, c, 0],
      worldBentN: [-s, c, 0],
      lightDir: DEFAULT_LIGHT_DIR,
      inCastShadow: false,
      skyVis: 1,
      crevVis: 1,
    });
    const x = shadeSurfacePixel({
      finish: 'MATTE',
      worldShadeN: [c, s, 0],
      worldBentN: [c, s, 0],
      lightDir: DEFAULT_LIGHT_DIR,
      inCastShadow: false,
      skyVis: 1,
      crevVis: 1,
    });
    expect(z.tier).toBe(3);
    expect(y.tier).toBe(2);
    expect(x.tier).toBe(1);
    expect(LIGHTING_ENV_V1.sun + LIGHTING_ENV_V1.sky + LIGHTING_ENV_V1.scatter).toBeCloseTo(1, 6);
  });

  it('never lets a shadowed pixel reach highlight tier 2 or 3', () => {
    const shadowedTop = shadeSurfacePixel({
      finish: 'MATTE',
      worldShadeN: [0, 0, 1],
      worldBentN: [0, 0, 1],
      lightDir: DEFAULT_LIGHT_DIR,
      inCastShadow: true,
      skyVis: 1,
      crevVis: 1,
    });
    expect(shadowedTop.tier).toBeLessThanOrEqual(1);
  });
});

describe('SurfaceMeshIR v3 topology, normal purity & pixel purity', () => {
  const cases = [
    ['cal-exposure-cube', buildCalExposureCube],
    ['cal-shader-sphere', buildCalShaderSphere],
    ['cal-cornell-alcove', buildCalCornellAlcove],
    ['cal-stairs-ramps', buildCalStairsAndRamps],
    ['cal-gallery-beams', buildCalGalleryBeams],
    ['cal-basin-hoop-nozzle', buildCalBasinHoopNozzle],
    ['plaster-arch-block', buildPlasterArchBlock],
    ['plaster-arch-cylinders', buildPlasterArchCylinders],
    ['plaster-layered-scaffold', buildPlasterLayeredScaffold],
    ['sdf-truck', buildSdfTruckFixture],
    ['sdf-barrel', buildSdfBarrelFixture],
    ['sdf-gnarled-tree', buildSdfGnarledTreeFixture],
  ] as const;

  for (const [name, build] of cases) {
    it(`${name}: watertight (unmatchedHalfEdges=0), branch-true normals, 100% palette & binary alpha`, () => {
      const mesh = compileSurfaceMeshFromVolume(build());
      expect(mesh.triCount).toBeGreaterThan(0);
      expect(mesh.diagnostics.unmatchedHalfEdges).toBe(0);
      expect(mesh.diagnostics.badVertexNormalTris).toBe(0);

      const frameSize = recommendFrameSize(mesh, DEFAULT_CAMERA, {
        includeShadow: true,
        lightDir: DEFAULT_LIGHT_DIR,
      });
      const origin = computeDefaultOrigin(mesh, frameSize, frameSize, DEFAULT_CAMERA, {
        includeShadow: true,
        lightDir: DEFAULT_LIGHT_DIR,
      });
      const frame = renderMeshSceneCPU(
        { instances: [{ id: 1, mesh, transform: { yaw: (38 * Math.PI) / 180 } }], lightDir: DEFAULT_LIGHT_DIR },
        {
          width: frameSize,
          height: frameSize,
          originX: origin.originX,
          originY: origin.originY,
          camera: DEFAULT_CAMERA,
          style: { opaqueBackground: true, outlines: true, sun: 'bvh', ao: true },
        },
      );
      const purity = checkFramePurity(frame.rgba, frame.sceneColors);
      expect(purity.semiAlpha).toBe(0);
      expect(purity.offPalette).toBe(0);
    });
  }

  it('produces identical output with reused FrameWorkspace and prepared scenes', () => {
    const pal = createMaterialPalette(
      'ws-test',
      [{ name: 'body', finish: 'MATTE', tiers: ['#333344', '#555566', '#888899', '#bbbbcc'], outline: { lit: '#222233', shadow: '#111122' } }],
      { groundShadowHex: '#101018', backgroundHex: '#1f2436' },
    );
    const b = createSceneBuilder(pal);
    const p = b.definePart('box', 'body', sdf.box([10, 10, 10], { chamfer: 1 }));
    b.place(p);
    const mesh = compileSurfaceMeshFromVolume(b.compile());
    const prepared = prepareScene({ instances: [{ id: 1, mesh }], lightDir: DEFAULT_LIGHT_DIR });

    const a = renderPreparedSceneCPU(prepared, { width: 48, height: 48, originX: 24, originY: 28 });
    const ws = createFrameWorkspace(48, 48);
    const bFrame = renderPreparedSceneCPU(prepared, { width: 48, height: 48, originX: 24, originY: 28 }, ws);
    expect(Array.from(bFrame.rgba)).toEqual(Array.from(a.rgba));
  });
});
