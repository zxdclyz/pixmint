import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CAMERA,
  DEFAULT_LIGHT_DIR,
  compileSurfaceMeshFromVolume,
  computeDefaultOrigin,
  createMaterialPalette,
  createSceneBuilder,
  decodePmeshGzip,
  deserializeMesh,
  encodePmeshGzip,
  recommendFrameSize,
  renderMeshSceneCPU,
  sdf,
  serializeMesh,
} from '../packages/core/src';
import { buildLantern } from '../scenes/starter/lantern';
import { buildCompactCityCar } from '../scenes/street-corner/vehicles-and-props';
import { buildSdfBarrelFixture, buildSdfGnarledTreeFixture } from './fixtures/sdf-showcase';

function sha256(bytes: Uint8Array | Uint8ClampedArray): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function renderHash(mesh: ReturnType<typeof compileSurfaceMeshFromVolume>, yawDeg: number): string {
  const size = recommendFrameSize(mesh, DEFAULT_CAMERA, { includeShadow: true, lightDir: DEFAULT_LIGHT_DIR });
  const origin = computeDefaultOrigin(mesh, size, size, DEFAULT_CAMERA, {
    includeShadow: true,
    lightDir: DEFAULT_LIGHT_DIR,
  });
  const frame = renderMeshSceneCPU(
    { instances: [{ id: 1, mesh, transform: { yaw: (yawDeg * Math.PI) / 180 } }], lightDir: DEFAULT_LIGHT_DIR },
    {
      width: size,
      height: size,
      originX: origin.originX,
      originY: origin.originY,
      camera: DEFAULT_CAMERA,
      style: { opaqueBackground: true, outlines: true, sun: 'bvh', ao: true },
    },
  );
  return sha256(frame.rgba);
}

function buildStampedCrate() {
  const pal = createMaterialPalette(
    'stamped-crate-test',
    [
      { name: 'wood', finish: 'MATTE', tiers: ['#4a3525', '#6e4e34', '#9c724d', '#c49b72'], outline: { lit: '#362519', shadow: '#1f140d' } },
      { name: 'accent', finish: 'EMISSIVE', tiers: ['#d97b29', '#f5a638', '#ffd26b', '#fff1b3'], outline: { lit: '#8f4712', shadow: '#542608' } },
    ],
    { backgroundHex: '#1f2436', groundShadowHex: '#131724' },
  );
  const b = createSceneBuilder(pal);
  const crate = b.definePart(
    'crate',
    'wood',
    sdf.stamp(
      sdf.box([12, 12, 12], { chamfer: 0.5 }),
      '+Y',
      [-2, -2],
      [
        '#####',
        '#...#',
        '#.###',
        '#...#',
        '#####',
      ],
      { '#': 'accent' },
      { protected: true },
    ),
  );
  b.place(crate, { name: 'crate' });
  return b.compile();
}

describe('binary .pmesh.gz codec', () => {
  const cases = [
    ['lantern', buildLantern, false],
    ['compact-city-car', buildCompactCityCar, false],
    ['sdf-barrel (varying stripes)', buildSdfBarrelFixture, false],
    ['sdf-gnarled-tree (scatter patches)', buildSdfGnarledTreeFixture, false],
    ['stamped-crate (exact stamps)', buildStampedCrate, true],
  ] as const;

  for (const [name, build, requireStamps] of cases) {
    it(`${name}: round-trips through .pmesh and .pmesh.gz with bit-exact SHA-256 render parity`, async () => {
      const original = compileSurfaceMeshFromVolume(build());
      if (requireStamps) {
        expect(original.stamps.length).toBeGreaterThan(0);
      }
      const raw = serializeMesh(original);
      const fromRaw = deserializeMesh(raw);
      const gz = await encodePmeshGzip(original);
      const fromGz = await decodePmeshGzip(gz);

      expect(fromRaw.vertexCount).toBe(original.vertexCount);
      expect(fromRaw.triCount).toBe(original.triCount);
      expect(fromGz.vertexCount).toBe(original.vertexCount);
      expect(fromGz.triCount).toBe(original.triCount);
      expect(fromGz.scatterPatches.length).toBe(original.scatterPatches.length);
      expect(fromGz.stamps.length).toBe(original.stamps.length);
      expect(gz.byteLength).toBeLessThan(raw.byteLength);

      for (const yaw of [0, 38, 145]) {
        const h0 = renderHash(original, yaw);
        expect(renderHash(fromRaw, yaw)).toBe(h0);
        expect(renderHash(fromGz, yaw)).toBe(h0);
      }
    });
  }
});
