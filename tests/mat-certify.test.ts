import { describe, expect, it } from 'vitest';
import {
  createSceneEvaluator,
  lastCompiledSceneByVolume,
  type MatEvalOut,
  type SceneEvaluator,
} from '../packages/core/src/sdf/compiler';
import { createSceneBuilder, sdf, type SceneIR } from '../packages/core/src';
import { TORTURE_PALETTE, buildBeamWallFixture, buildCanopyTreeFixture, buildTortureQuadScene } from './fixtures/sdf-torture';
import { buildSdfGnarledTreeFixture, buildSdfTruckFixture } from './fixtures/sdf-showcase';

const PAL = TORTURE_PALETTE;
const MAT_STONE = PAL.ramps['stone']!.id;
const MAT_PLASTER = PAL.ramps['plaster']!.id;
const MAT_TIMBER = PAL.ramps['timber']!.id;
const MAT_METAL = PAL.ramps['awningRed']!.id;
const MAT_GLASS = PAL.ramps['glass']!.id;
const MAT_LEAF = PAL.ramps['foliageLeaf']!.id;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Exact reference protocol for residual fragment-time material evaluation. */
function refEvalMaterialAtWorld(
  ev: SceneEvaluator,
  partId: number,
  wx: number,
  wy: number,
  wz: number,
  epsClamp: number,
): { matId: number; protectedFlag: boolean; normalTransferred: boolean; evals: number } {
  let r = ev.evalPartAtWorld(partId, wx, wy, wz);
  let evals = 1;
  if (Math.abs(r.d) > 1e-4 && r.gradLen > 1e-8) {
    const step = Math.max(-epsClamp, Math.min(epsClamp, r.d / Math.max(r.gradLen, 0.25)));
    r = ev.evalPartAtWorld(
      partId,
      wx - r.geoN[0] * step,
      wy - r.geoN[1] * step,
      wz - r.geoN[2] * step,
    );
    evals = 2;
  }
  return {
    matId: r.matId,
    protectedFlag: r.protectedFlag,
    normalTransferred: r.normalTransferred,
    evals,
  };
}

/** Build 64 deterministic points covering box Q: 8 corners + 6 face centers + 1 center + 49 random interior. */
function sample64PointsInBox(
  minX: number, minY: number, minZ: number,
  maxX: number, maxY: number, maxZ: number,
  rng: () => number,
): Array<[number, number, number]> {
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const pts: Array<[number, number, number]> = [
    [minX, minY, minZ], [maxX, minY, minZ],
    [minX, maxY, minZ], [maxX, maxY, minZ],
    [minX, minY, maxZ], [maxX, minY, maxZ],
    [minX, maxY, maxZ], [maxX, maxY, maxZ],
    [minX, cy, cz], [maxX, cy, cz],
    [cx, minY, cz], [cx, maxY, cz],
    [cx, cy, minZ], [cx, cy, maxZ],
    [cx, cy, cz],
  ];
  while (pts.length < 64) {
    pts.push([
      minX + rng() * (maxX - minX),
      minY + rng() * (maxY - minY),
      minZ + rng() * (maxZ - minZ),
    ]);
  }
  return pts;
}

function buildSinglePartScene(
  name: string,
  node: ReturnType<typeof sdf.box> | any,
  defaultMat = 'stone',
  opts?: { pos?: [number, number, number]; rot?: [number, number, number]; scale?: number; carveAll?: any },
): { scene: SceneIR; partId: number; ev: SceneEvaluator } {
  const b = createSceneBuilder(PAL);
  const tpl = b.definePart(name, defaultMat, node);
  const part = b.place(tpl, {
    transform: {
      pos: opts?.pos,
      rot: opts?.rot,
      scale: opts?.scale,
    },
  });
  if (opts?.carveAll) {
    b.carveAll(opts.carveAll);
  }
  const scene = b.toSceneIR();
  return { scene, partId: part.id, ev: createSceneEvaluator(scene) };
}

function verifyBoxFuzz(
  label: string,
  ev: SceneEvaluator,
  partId: number,
  minX: number, minY: number, minZ: number,
  maxX: number, maxY: number, maxZ: number,
  rng: () => number,
  epsClamp: number,
  outScratch: MatEvalOut,
): { certified: boolean; points: number } {
  const cert = ev.certifyMaterialInWorldBox(partId, minX, minY, minZ, maxX, maxY, maxZ);
  if (cert !== null) {
    expect(cert.matId, `${label}: certified matId must be > 0`).toBeGreaterThan(0);
    const pts = sample64PointsInBox(minX, minY, minZ, maxX, maxY, maxZ, rng);
    for (let i = 0; i < pts.length; i++) {
      const [x, y, z] = pts[i]!;
      const ref = ev.evalPartAtWorld(partId, x, y, z);
      expect(
        { matId: ref.matId, prot: ref.protectedFlag, nt: ref.normalTransferred },
        `${label} certified mismatch @ (${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)})`,
      ).toEqual({ matId: cert.matId, prot: cert.protectedFlag, nt: cert.normalTransferred });
    }
    return { certified: true, points: pts.length };
  }

  // Residual evaluator: shrink sampling sub-box by epsClamp so Newton step stays inside Q.
  const resEv = ev.createResidualMatEvaluator(partId, minX, minY, minZ, maxX, maxY, maxZ);
  const hx = (maxX - minX) * 0.5;
  const hy = (maxY - minY) * 0.5;
  const hz = (maxZ - minZ) * 0.5;
  const padX = Math.min(epsClamp, hx);
  const padY = Math.min(epsClamp, hy);
  const padZ = Math.min(epsClamp, hz);
  const sMinX = minX + padX;
  const sMaxX = maxX - padX;
  const sMinY = minY + padY;
  const sMaxY = maxY - padY;
  const sMinZ = minZ + padZ;
  const sMaxZ = maxZ - padZ;
  const effClamp = Math.min(epsClamp, padX, padY, padZ);
  const pts = sample64PointsInBox(sMinX, sMinY, sMinZ, sMaxX, sMaxY, sMaxZ, rng);
  for (let i = 0; i < pts.length; i++) {
    const [x, y, z] = pts[i]!;
    const evals = resEv.evalMaterialAtWorld(x, y, z, effClamp, outScratch);
    const ref = refEvalMaterialAtWorld(ev, partId, x, y, z, effClamp);
    expect(
      { matId: outScratch.matId, prot: outScratch.protectedFlag, nt: outScratch.normalTransferred, evals },
      `${label} residual mismatch @ (${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)})`,
    ).toEqual({ matId: ref.matId, prot: ref.protectedFlag, nt: ref.normalTransferred, evals: ref.evals });
  }
  return { certified: false, points: pts.length };
}

describe('conservative interval material prover & residual evaluator', () => {
  it('certifies primitive & convex CSG cases accurately and rejects ambiguous boxes', () => {
    // 1. Box (rounded & chamfered) + transform (scale + arbitrary rot)
    {
      const node = sdf.box([6, 4, 4], { chamfer: 0.75, mat: 'plaster' });
      const { ev, partId } = buildSinglePartScene('chamfer-box', node, 'stone', {
        pos: [2, -1, 3],
        rot: [0.3, -0.2, 0.7],
        scale: 1.5,
      });
      expect(ev.certifyMaterialInWorldBox(partId, 1, -2, 2, 3, 0, 4)).toEqual({
        matId: MAT_PLASTER,
        protectedFlag: false,
        normalTransferred: false,
      });
    }

    // 2. Hard union eliminates distant branch and certifies winner; keeps tie/overlap conservatively
    {
      const node = sdf.union(
        [
          sdf.transform(sdf.box([4, 4, 4], { mat: 'plaster' }), { pos: [0, 0, 0] }),
          sdf.transform(sdf.box([4, 4, 4], { mat: 'awningRed' }), { pos: [20, 0, 0] }),
        ],
        'hard',
      );
      const { ev, partId } = buildSinglePartScene('hard-union', node, 'stone');
      expect(ev.certifyMaterialInWorldBox(partId, -1, -1, -1, 1, 1, 1)).toEqual({
        matId: MAT_PLASTER,
        protectedFlag: false,
        normalTransferred: false,
      });
      expect(ev.certifyMaterialInWorldBox(partId, 19, -1, -1, 21, 1, 1)).toEqual({
        matId: MAT_METAL,
        protectedFlag: false,
        normalTransferred: false,
      });
      // Straddling midpoint x=10 where both branches tie -> null
      expect(ev.certifyMaterialInWorldBox(partId, 9.5, -1, -1, 10.5, 1, 1)).toBeNull();
    }

    // 3. Smooth & chamfer union: pure color certifies; multi-color returns null
    {
      const sameColor = sdf.union(
        [
          sdf.transform(sdf.ellipsoid(3, 'foliageLeaf'), { pos: [-1, 0, 0] }),
          sdf.transform(sdf.ellipsoid(3, 'foliageLeaf'), { pos: [1, 0, 0] }),
        ],
        { smooth: 1.0 },
      );
      const { ev, partId } = buildSinglePartScene('smooth-same', sameColor, 'stone');
      expect(ev.certifyMaterialInWorldBox(partId, -2, -2, -2, 2, 2, 2)).toEqual({
        matId: MAT_LEAF,
        protectedFlag: false,
        normalTransferred: false,
      });

      const diffColor = sdf.union(
        [
          sdf.transform(sdf.ellipsoid(3, 'foliageLeaf'), { pos: [-1, 0, 0] }),
          sdf.transform(sdf.ellipsoid(3, 'timber'), { pos: [1, 0, 0] }),
        ],
        { smooth: 1.0 },
      );
      const d = buildSinglePartScene('smooth-diff', diffColor, 'stone');
      expect(d.ev.certifyMaterialInWorldBox(d.partId, -2, -2, -2, 2, 2, 2)).toBeNull();
    }

    // 4. Hard subtract with cutMat: base-wins, cutter-wins, straddling
    {
      const node = sdf.subtract(
        sdf.box([10, 10, 10], { mat: 'stone' }),
        sdf.transform(sdf.box([4, 4, 4]), { pos: [0, 0, 0] }),
        { blend: 'hard', cutMat: 'awningRed' },
      );
      const { ev, partId } = buildSinglePartScene('sub-cutmat', node, 'stone');
      // Deep inside cutter: -dB > dA -> metal
      expect(ev.certifyMaterialInWorldBox(partId, -0.5, -0.5, -0.5, 0.5, 0.5, 0.5)).toEqual({
        matId: MAT_METAL,
        protectedFlag: false,
        normalTransferred: false,
      });
      // Near outer face x=4.8: base dA=-0.2, cutter dB=2.8 -> dA + dB = 2.6 > 0 -> stone
      expect(ev.certifyMaterialInWorldBox(partId, 4.7, -0.5, -0.5, 4.9, 0.5, 0.5)).toEqual({
        matId: MAT_STONE,
        protectedFlag: false,
        normalTransferred: false,
      });
      // Straddling boundary where dA + dB crosses 0 -> null
      expect(ev.certifyMaterialInWorldBox(partId, 2.5, -0.5, -0.5, 4.0, 0.5, 0.5)).toBeNull();
    }

    // 5. Hard intersect material borrowing (winner mat === 0 borrows other branch's mat) & winner flags
    {
      const node = sdf.intersect(
        sdf.box([6, 6, 6]), // mat = 0 (inherit)
        sdf.transform(sdf.box([10, 10, 10], { mat: 'glass' }), { pos: [0, 0, 0] }),
        'hard',
      );
      const { ev, partId } = buildSinglePartScene('intersect-borrow', node, 'stone');
      expect(ev.certifyMaterialInWorldBox(partId, -2, -2, -2, 2, 2, 2)).toEqual({
        matId: MAT_GLASS,
        protectedFlag: false,
        normalTransferred: false,
      });

      // Branch b always wins (-dA < dB) and carries protectedFlag: true while branch a does not
      const protB = sdf.paint(sdf.box([4, 4, 4], { mat: 'plaster' }), {
        kind: 'inlay',
        mask: sdf.box([20, 20, 20]),
        mat: 'glass',
        protected: true,
      });
      const bWins = sdf.intersect(sdf.box([12, 12, 12], { mat: 'stone' }), protB, 'hard');
      const bw = buildSinglePartScene('intersect-b-wins-flags', bWins, 'stone');
      expect(bw.ev.certifyMaterialInWorldBox(bw.partId, -1, -1, -1, 1, 1, 1)).toEqual({
        matId: MAT_GLASS,
        protectedFlag: true,
        normalTransferred: false,
      });
    }

    // 6. Nested protected inlay + outer paint(solid) MUST NOT drop protectedFlag
    {
      const inner = sdf.paint(sdf.box([10, 10, 10], { mat: 'plaster' }), {
        kind: 'inlay',
        mask: sdf.box([2, 12, 12]),
        mat: 'awningRed',
        protected: true,
      });
      const wrapped = sdf.paint(inner, { kind: 'solid', mat: 'timber' });
      const { ev, partId } = buildSinglePartScene('solid-over-prot', wrapped, 'stone');
      // Inside inlay mask: timber + protected:true
      expect(ev.certifyMaterialInWorldBox(partId, -0.5, -1, -1, 0.5, 1, 1)).toEqual({
        matId: MAT_TIMBER,
        protectedFlag: true,
        normalTransferred: false,
      });
      // Outside inlay mask: timber + protected:false
      expect(ev.certifyMaterialInWorldBox(partId, 2.0, -1, -1, 3.0, 1, 1)).toEqual({
        matId: MAT_TIMBER,
        protectedFlag: false,
        normalTransferred: false,
      });
      // Straddling mask edge x=1.0: material is timber everywhere, but protectedFlag varies -> MUST be null!
      expect(ev.certifyMaterialInWorldBox(partId, 0.8, -1, -1, 1.2, 1, 1)).toBeNull();
    }

    // 7. True 0.125-wide sdf.box strip & offset 0.125 inlay
    {
      const slab = sdf.box([12, 12, 4], { mat: 'plaster' });
      const stripNode = sdf.union(
        [slab, sdf.box([0.125, 12, 4.02], { mat: 'awningRed' })],
        'hard',
      );
      const s = buildSinglePartScene('true-0125-strip', stripNode, 'stone');
      // Box spanning [-0.5, 0.5] completely hides the 0.125 strip from integer/corner checks -> MUST be null!
      expect(s.ev.certifyMaterialInWorldBox(s.partId, -0.5, -1, 1.9, 0.5, 1, 2.1)).toBeNull();
      // Box strictly left of strip (x in [-4, -1]) -> plaster
      expect(s.ev.certifyMaterialInWorldBox(s.partId, -4, -1, 1.9, -1, 1, 2.1)).toEqual({
        matId: MAT_PLASTER,
        protectedFlag: false,
        normalTransferred: false,
      });

      // Offset 0.125 inlay inside a hard-union + transform mask
      const offsetMask = sdf.union(
        [
          sdf.transform(sdf.box([0.125, 12, 6]), { pos: [0.375, 0, 0] }),
          sdf.transform(sdf.box([0.125, 12, 6]), { pos: [4.375, 0, 0] }),
        ],
        'hard',
      );
      const inlayNode = sdf.paint(slab, {
        kind: 'inlay',
        mask: offsetMask,
        mat: 'awningRed',
        protected: true,
      });
      const o = buildSinglePartScene('offset-0125-inlay', inlayNode, 'stone');
      // Between the two 0.125 bars (x in [0.5, 4.2]): provably plaster!
      expect(o.ev.certifyMaterialInWorldBox(o.partId, 0.5, -2, 1.9, 4.2, 2, 2.1)).toEqual({
        matId: MAT_PLASTER,
        protectedFlag: false,
        normalTransferred: false,
      });
      // Straddling bar at 0.375 (width 0.125 -> [0.3125, 0.4375]): MUST be null!
      expect(o.ev.certifyMaterialInWorldBox(o.partId, 0.0, -2, 1.9, 0.6, 2, 2.1)).toBeNull();
      // Strictly inside bar at 0.375: metal + protected
      expect(o.ev.certifyMaterialInWorldBox(o.partId, 0.33, -2, 1.9, 0.42, 2, 2.1)).toEqual({
        matId: MAT_METAL,
        protectedFlag: true,
        normalTransferred: false,
      });
    }

    // 8. Concave L-shape extrude inlay mask: intersecting box MUST be null, disjoint certifies miss
    {
      const lPoly: ReadonlyArray<readonly [number, number]> = [
        [-4, -4], [4, -4], [4, -2], [-2, -2], [-2, 4], [-4, 4],
      ];
      const concaveMask = sdf.extrude(lPoly, 6);
      const node = sdf.paint(sdf.box([16, 16, 4], { mat: 'plaster' }), {
        kind: 'inlay',
        mask: concaveMask,
        mat: 'awningRed',
      });
      const { ev, partId } = buildSinglePartScene('concave-inlay', node, 'stone');
      // Box in empty pocket [0, 3] x [0, 3] still intersects L's AABB [-4,4]x[-4,4] -> MUST be null (never 8-corner)!
      expect(ev.certifyMaterialInWorldBox(partId, 0, 0, 1.5, 3, 3, 2.5)).toBeNull();
      // Box strictly disjoint from L's AABB [5, 7] x [5, 7] -> plaster!
      expect(ev.certifyMaterialInWorldBox(partId, 5, 5, 1.5, 7, 7, 2.5)).toEqual({
        matId: MAT_PLASTER,
        protectedFlag: false,
        normalTransferred: false,
      });
    }

    // 9. Negative-coordinate periodic stripes (x/y/z) & u/v/theta fallback
    {
      const striped = sdf.paint(sdf.box([20, 10, 10], { mat: 'stone' }), {
        kind: 'stripes',
        coord: 'x',
        width: [1.5, 2.5],
        mats: ['plaster', 'timber'],
        phase: 0.3,
      });
      const { ev, partId } = buildSinglePartScene('neg-stripes', striped, 'stone');
      // Period = 4.0, phase = 0.3: at x in [-3.9, -3.1], x+phase in [-3.6, -2.8] -> mod 4 in [0.4, 1.2) -> plaster
      expect(ev.certifyMaterialInWorldBox(partId, -3.9, -1, -1, -3.1, 1, 1)).toEqual({
        matId: MAT_PLASTER,
        protectedFlag: false,
        normalTransferred: false,
      });
      // At x in [-2.5, -1.0], x+phase in [-2.2, -0.7] -> mod 4 in [1.8, 3.3) -> timber
      expect(ev.certifyMaterialInWorldBox(partId, -2.5, -1, -1, -1.0, 1, 1)).toEqual({
        matId: MAT_TIMBER,
        protectedFlag: false,
        normalTransferred: false,
      });
      // Straddling seam x = -0.3 (x+phase = 0) -> MUST be null!
      expect(ev.certifyMaterialInWorldBox(partId, -0.5, -1, -1, -0.1, 1, 1)).toBeNull();
      // Exact seam touch at x = -2.8 (x+phase = -2.5, mod 4 = 1.5) -> expanded ±1e-5 crosses seam -> MUST be null!
      expect(ev.certifyMaterialInWorldBox(partId, -3.5, -1, -1, -2.8, 1, 1)).toBeNull();

      // u/v/theta stripes -> conservative null
      const uStriped = sdf.paint(sdf.box([10, 10, 10], { mat: 'stone' }), {
        kind: 'stripes',
        coord: 'u',
        width: 2,
        mats: ['plaster', 'timber'],
      });
      const u = buildSinglePartScene('u-stripes', uStriped, 'stone');
      expect(u.ev.certifyMaterialInWorldBox(u.partId, -1, -1, -1, 1, 1, 1)).toBeNull();
    }

    // 10. normalTransfer & carveAll interactions
    {
      const ntBox = sdf.normalTransfer(
        sdf.box([8, 8, 8], { mat: 'plaster' }),
        sdf.ellipsoid(6),
        0.5,
      );
      const nt = buildSinglePartScene('nt-box', ntBox, 'stone');
      expect(nt.ev.certifyMaterialInWorldBox(nt.partId, -1, -1, 3.8, 1, 1, 4.2)).toEqual({
        matId: MAT_PLASTER,
        protectedFlag: false,
        normalTransferred: true,
      });

      // weight === 0 is a no-op -> normalTransferred: false
      const ntZero = sdf.normalTransfer(sdf.box([8, 8, 8], { mat: 'plaster' }), sdf.ellipsoid(6), 0);
      const nz = buildSinglePartScene('nt-zero', ntZero, 'stone');
      expect(nz.ev.certifyMaterialInWorldBox(nz.partId, -1, -1, 3.8, 1, 1, 4.2)).toEqual({
        matId: MAT_PLASTER,
        protectedFlag: false,
        normalTransferred: false,
      });

      // cylinder detail has degenerate centerline gradient -> conservative null for normalTransfer
      const ntCyl = sdf.normalTransfer(sdf.cylinder(8, 2, 2), sdf.ellipsoid(6), 0.5);
      const nc = buildSinglePartScene('nt-cyl', ntCyl, 'stone');
      expect(nc.ev.certifyMaterialInWorldBox(nc.partId, -0.5, -0.5, -0.5, 0.5, 0.5, 0.5)).toBeNull();

      // carveAll competing -> MUST return null; far carveAll -> still certifies
      const carved = buildSinglePartScene('carved-nt', ntBox, 'stone', {
        carveAll: sdf.transform(sdf.box([4, 4, 4]), { pos: [0, 0, 4] }),
      });
      expect(carved.ev.certifyMaterialInWorldBox(carved.partId, -1, -1, 3.8, 1, 1, 4.2)).toBeNull();
      expect(carved.ev.certifyMaterialInWorldBox(carved.partId, -1, -1, -4.1, 1, 1, -3.9)).toEqual({
        matId: MAT_PLASTER,
        protectedFlag: false,
        normalTransferred: true,
      });
    }

    // 11. TilePartEvaluator.isExact and evalGeoNormalAtWorld
    {
      const ntBox = sdf.normalTransfer(
        sdf.box([8, 8, 8], { mat: 'plaster' }),
        sdf.transform(sdf.ellipsoid(6), { pos: [4, 2, 0] }),
        0.7,
      );
      const { ev, partId } = buildSinglePartScene('tile-geo-n', ntBox, 'stone', {
        carveAll: sdf.transform(sdf.box([4, 4, 4]), { pos: [10, 0, 0] }),
      });
      const tile = ev.createTileEvaluator(partId, -5, -5, -5, 5, 5, 5);
      expect(tile.isExact).toBe(true);
      const outN = new Float64Array(3);
      tile.evalGeoNormalAtWorld(0.5, 0.5, 4.0, outN);
      const ref = ev.evalPartAtWorld(partId, 0.5, 0.5, 4.0);
      expect(Math.hypot(outN[0]! - ref.geoN[0], outN[1]! - ref.geoN[1], outN[2]! - ref.geoN[2])).toBeLessThan(1e-6);

      // Non-exact stretched ellipsoid tile reports isExact === false
      const stretched = buildSinglePartScene('tile-nonexact', sdf.ellipsoid([5, 3, 2], 'foliageLeaf'), 'stone');
      expect(stretched.ev.createTileEvaluator(stretched.partId, -5, -5, -5, 5, 5, 5).isExact).toBe(false);
    }
  });

  it('fuzzes 10,000+ random points across all primitives, composites, carves, and real fixtures with 0 mismatches', () => {
    const rng = mulberry32(0x24c001c1);
    const outScratch: MatEvalOut = { matId: 0, protectedFlag: false, normalTransferred: false };
    const lPoly: ReadonlyArray<readonly [number, number]> = [
      [-3, -3], [3, -3], [3, -1], [-1, -1], [-1, 3], [-3, 3],
    ];

    const scenarios: Array<{ label: string; scene: SceneIR }> = [
      {
        label: 'all-primitives-union',
        scene: buildSinglePartScene(
          'all-prim',
          sdf.union(
            [
              sdf.transform(sdf.box([4, 4, 4], { radius: 0.6, mat: 'stone' }), { pos: [-8, 0, 0] }),
              sdf.transform(sdf.box([4, 4, 4], { chamfer: 0.6, mat: 'plaster' }), { pos: [-2, 0, 0] }),
              sdf.transform(sdf.ellipsoid(2.2, 'foliageLeaf'), { pos: [4, 0, 0] }),
              sdf.transform(sdf.ellipsoid([3.2, 1.8, 1.4], 'timber'), { pos: [10, 0, 0] }),
              sdf.transform(sdf.cylinder(5, 2.0, 1.2, { axis: 'Y', radius: 0.5, mat: 'awningRed' }), { pos: [-6, 7, 0] }),
              sdf.transform(sdf.extrude(lPoly, 4, { bevel: 0.5, taper: 0.15, mat: 'glass' }), { pos: [2, 7, 0] }),
              sdf.transform(sdf.revolve([[0, -2], [2, -2], [1.2, 0], [1.8, 2], [0, 2]], { mat: 'plaster' }), { pos: [9, 7, 0] }),
              sdf.transform(sdf.sweep([[-2, 0, -1], [0, 1, 0.5], [2, -0.5, 1]], [1.0, 0.8, 0.6], { smooth: 0.4, mat: 'timber' }), { pos: [-4, -7, 0] }),
              sdf.transform(
                sdf.loft(
                  [
                    { pos: -2, shape: { kind: 'rect', w: 3, h: 2, radius: 0.5 } },
                    { pos: 2, shape: { kind: 'ellipse', rx: 2, ry: 1.5 } },
                  ],
                  { mat: 'stone' },
                ),
                { pos: [5, -7, 0] },
              ),
              sdf.intersect(sdf.plane([0, 0, 1], 1.5, 'stone'), sdf.transform(sdf.box([4, 4, 4], { mat: 'awningRed' }), { pos: [12, -7, 0] }), 'hard'),
            ],
            'hard',
          ),
          'stone',
          { pos: [1.2, -0.7, 0.4], rot: [0.18, -0.25, 0.42], scale: 1.15 },
        ).scene,
      },
      {
        label: 'composites-paint-nt-carve',
        scene: (() => {
          const base = sdf.mirror(
            sdf.subtract(
              sdf.offset(sdf.box([6, 8, 6], { mat: 'plaster' }), 0.25),
              sdf.transform(sdf.cylinder(8, 1.5, 1.5), { pos: [2, 0, 0] }),
              { blend: { chamfer: 0.4 }, cutMat: 'awningRed' },
            ),
            'X',
            0.5,
          );
          const painted = sdf.paint(
            sdf.paint(base, {
              kind: 'inlay',
              mask: sdf.union(
                [
                  sdf.transform(sdf.box([0.125, 12, 10]), { pos: [0.375, 0, 0] }),
                  sdf.transform(sdf.box([0.25, 12, 10]), { pos: [-2.5, 0, 0] }),
                  sdf.extrude(lPoly, 8),
                ],
                'hard',
              ),
              mat: 'awningRed',
              protected: true,
            }),
            { kind: 'solid', mat: 'timber' },
          );
          const striped = sdf.paint(painted, {
            kind: 'stripes',
            coord: 'y',
            width: [1.1, 1.9],
            mats: ['plaster', 'glass'],
            phase: -0.7,
          });
          const faced = sdf.paint(striped, {
            kind: 'face',
            dir: [0, 0, 1],
            minDot: 0.65,
            mat: 'foliageLeaf',
            protected: true,
          });
          const shelled = sdf.shell(sdf.normalTransfer(faced, sdf.ellipsoid(8), 0.6), 1.2);
          const rad = sdf.radial(sdf.transform(sdf.box([3, 1.5, 3], { mat: 'stone' }), { pos: [4, 0, 0] }), 4, 'Z');
          return buildSinglePartScene(
            'comp-root',
            sdf.union([shelled, sdf.transform(rad, { pos: [0, 0, 8] })], 'hard'),
            'stone',
            { carveAll: sdf.transform(sdf.box([4, 4, 4]), { pos: [1.5, 1.0, 2.0] }) },
          ).scene;
        })(),
      },
      {
        label: 'intersect-smooth-chamfer-sub-smooth',
        scene: buildSinglePartScene(
          'csg-mix',
          sdf.union(
            [
              sdf.intersect(
                sdf.box([6, 6, 6]),
                sdf.transform(sdf.ellipsoid(4, 'glass'), { pos: [1, 0, 0] }),
                'hard',
              ),
              sdf.transform(
                sdf.subtract(
                  sdf.box([6, 6, 6], { mat: 'stone' }),
                  sdf.transform(sdf.ellipsoid(2.5), { pos: [1, 1, 1] }),
                  { blend: { smooth: 0.8 }, cutMat: 'awningRed' },
                ),
                { pos: [9, 0, 0] },
              ),
              sdf.transform(
                sdf.intersect(
                  sdf.box([5, 5, 5], { mat: 'plaster' }),
                  sdf.transform(sdf.ellipsoid(3.5, 'timber'), { pos: [0.5, 0, 0] }),
                  { chamfer: 0.5 },
                ),
                { pos: [-9, 0, 0] },
              ),
              sdf.transform(
                sdf.union(
                  [
                    sdf.transform(sdf.box([4, 4, 4], { mat: 'foliageLeaf' }), { pos: [-1, 0, 0] }),
                    sdf.transform(sdf.box([4, 4, 4], { mat: 'awningRed' }), { pos: [1, 0, 0] }),
                  ],
                  { chamfer: 0.6 },
                ),
                { pos: [0, 9, 0] },
              ),
            ],
            'hard',
          ),
          'stone',
        ).scene,
      },
      {
        label: 'sdf-truck',
        scene: lastCompiledSceneByVolume.get(buildSdfTruckFixture())!,
      },
      {
        label: 'sdf-gnarled-tree',
        scene: lastCompiledSceneByVolume.get(buildSdfGnarledTreeFixture())!,
      },
      {
        label: 'canopy-tree',
        scene: lastCompiledSceneByVolume.get(buildCanopyTreeFixture(true))!,
      },
      {
        label: 'torture-quad',
        scene: lastCompiledSceneByVolume.get(buildTortureQuadScene())!,
      },
      {
        label: 'beam-wall',
        scene: lastCompiledSceneByVolume.get(buildBeamWallFixture())!,
      },
    ];

    let totalPoints = 0;
    let certifiedBoxes = 0;
    let residualBoxes = 0;
    const epsClamp = 0.08;

    for (const sc of scenarios) {
      expect(sc.scene, `missing SceneIR for ${sc.label}`).toBeTruthy();
      const ev = createSceneEvaluator(sc.scene);
      const boxesPerPart = Math.max(4, Math.floor(40 / sc.scene.parts.length));

      for (const p of sc.scene.parts) {
        const wb = p.worldBounds;
        const spanX = Math.max(1, wb.maxX - wb.minX);
        const spanY = Math.max(1, wb.maxY - wb.minY);
        const spanZ = Math.max(1, wb.maxZ - wb.minZ);
        for (let bi = 0; bi < boxesPerPart; bi++) {
          const cx = wb.minX + rng() * spanX;
          const cy = wb.minY + rng() * spanY;
          const cz = wb.minZ + rng() * spanZ;
          const half = bi % 3 === 0 ? 0.25 : bi % 3 === 1 ? 0.8 : 2.2;
          const res = verifyBoxFuzz(
            `${sc.label}#p${p.id}#b${bi}`,
            ev,
            p.id,
            cx - half, cy - half, cz - half,
            cx + half, cy + half, cz + half,
            rng,
            epsClamp,
            outScratch,
          );
          totalPoints += res.points;
          if (res.certified) certifiedBoxes++;
          else residualBoxes++;
        }
      }
    }

    expect(totalPoints).toBeGreaterThanOrEqual(10_000);
    expect(certifiedBoxes).toBeGreaterThan(0);
    expect(residualBoxes).toBeGreaterThan(0);
    // Log summary for verification output visibility
    console.info(
      `[mat-certify fuzz] totalPoints=${totalPoints} certifiedBoxes=${certifiedBoxes} residualBoxes=${residualBoxes}`,
    );
  });

  it('audit regression #1: tapered extrude + offset(1.25) never overestimates dLo in certify/tileCertifier/residual', () => {
    const poly: Array<readonly [number, number]> = [[-3, -2], [3, -2], [3, 2], [-3, 2]];
    const tapered = sdf.offset(sdf.extrude(poly, 8, { taper: 0.4, mat: 'stone' }), 1.25);
    const inlayMask = sdf.transform(sdf.box([3.5, 3.5, 3.5]), { pos: [0, 0, 2.5] });
    const inlaid = sdf.paint(tapered, { kind: 'inlay', mask: inlayMask, mat: 'glass' });
    const subtracted = sdf.subtract(
      tapered,
      sdf.transform(sdf.box([4, 4, 4]), { pos: [0, 0, 3.5] }),
      { cutMat: 'awningRed' },
    );
    const rng = mulberry32(0x1bad101);
    const outScratch: MatEvalOut = { matId: 0, protectedFlag: false, normalTransferred: false };
    const epsClamp = 0.08;

    for (const [label, node] of [
      ['tapered-extrude-inlay', inlaid],
      ['tapered-extrude-sub-cutMat', subtracted],
    ] as const) {
      const { partId, ev } = buildSinglePartScene(label, node, 'stone');
      const tileCert = ev.createTileMaterialCertifier(partId, -6, -6, -6, 6, 6, 6);
      const residual = ev.createResidualMatEvaluator(partId, -6, -6, -6, 6, 6, 6);
      // Sample boxes across the offset shell around z in [-6, 6] including the tapered upper lip.
      for (let bx = -5; bx <= 4; bx += 2.5) {
        for (let by = -4; by <= 3; by += 2.5) {
          for (let bz = -5; bz <= 5; bz += 2) {
            const x0 = bx, x1 = bx + 2.5;
            const y0 = by, y1 = by + 2.5;
            const z0 = bz, z1 = bz + 2;
            const direct = ev.certifyMaterialInWorldBox(partId, x0, y0, z0, x1, y1, z1);
            const tiled = tileCert.certifyWorldBox(x0, y0, z0, x1, y1, z1);
            const pts = sample64PointsInBox(x0, y0, z0, x1, y1, z1, rng);
            for (const [wx, wy, wz] of pts) {
              const ref = refEvalMaterialAtWorld(ev, partId, wx, wy, wz, epsClamp);
              if (direct) {
                expect(direct.matId, `${label} direct matId mismatch`).toBe(ref.matId);
                expect(direct.protectedFlag, `${label} direct prot mismatch`).toBe(ref.protectedFlag);
                expect(direct.normalTransferred, `${label} direct nt mismatch`).toBe(ref.normalTransferred);
              }
              if (tiled) {
                expect(tiled.matId, `${label} tiled matId mismatch`).toBe(ref.matId);
                expect(tiled.protectedFlag, `${label} tiled prot mismatch`).toBe(ref.protectedFlag);
                expect(tiled.normalTransferred, `${label} tiled nt mismatch`).toBe(ref.normalTransferred);
              }
              if (!direct) {
                residual.evalMaterialAtWorld(wx, wy, wz, epsClamp, outScratch);
                expect(outScratch.matId, `${label} residual matId mismatch`).toBe(ref.matId);
                expect(outScratch.protectedFlag, `${label} residual prot mismatch`).toBe(ref.protectedFlag);
                expect(outScratch.normalTransferred, `${label} residual nt mismatch`).toBe(ref.normalTransferred);
              }
            }
          }
        }
      }
    }
  });

  it('audit regression #2: negative offset around subtract matches full evalPartAtWorld().d exactly', () => {
    const node = sdf.offset(
      sdf.subtract(
        sdf.box([32, 32, 32], { mat: 'stone' }),
        sdf.box([4, 4, 4]),
        { blend: 'hard' },
      ),
      -5,
    );
    const { partId, ev } = buildSinglePartScene('neg-offset-sub', node, 'stone');
    // Tile containing (6,0,0) lies outside the 4^3 cutter box, yet offset(-5) shifts cutter d=+5 onto d=0.
    const tileEv = ev.createTileEvaluator(partId, 4, -4, -4, 12, 4, 4);
    expect(tileEv.evalScalarAtWorld(6, 0, 0)).toBeCloseTo(ev.evalPartAtWorld(partId, 6, 0, 0).d, 12);
    expect(Math.abs(tileEv.evalScalarAtWorld(6, 0, 0) - ev.evalPartAtWorld(partId, 6, 0, 0).d)).toBeLessThan(1e-12);

    for (let x = 4; x <= 12; x += 2) {
      for (let y = -4; y <= 4; y += 2) {
        for (let z = -4; z <= 4; z += 2) {
          const fullD = ev.evalPartAtWorld(partId, x, y, z).d;
          const tileD = tileEv.evalScalarAtWorld(x, y, z);
          expect(Math.abs(tileD - fullD), `(${x},${y},${z}) tileD=${tileD} fullD=${fullD}`).toBeLessThan(1e-12);
        }
      }
    }
  });

  it('audit regression #3: box minus offset(tapered extrude) tile scalar matches full evalPartAtWorld().d', () => {
    const poly: Array<readonly [number, number]> = [[-3, -2], [3, -2], [3, 2], [-3, 2]];
    const cutter = sdf.offset(sdf.extrude(poly, 8, { taper: 0.4 }), 1.25);
    const node = sdf.subtract(sdf.box([32, 32, 32], { mat: 'stone' }), cutter, { blend: 'hard' });
    const { partId, ev } = buildSinglePartScene('taper-offset-sub', node, 'stone');
    const lip = cutter.bounds!.maxX;
    // Lip tile overlaps the offset AABB; exterior tile sits just past AABB+hard-subtract pad (1.5),
    // where a non-exact cutter must still be kept because tapered d is not a Euclidean gap.
    const tiles: Array<readonly [number, number, number, number, number, number]> = [
      [lip - 1, -1, -1, lip + 1, 1, 1],
      [lip + 1.6, -1, -1, lip + 3.2, 1, 1],
    ];
    const pts: Array<readonly [number, number, number]> = [
      [lip - 0.05, 0, 0],
      [lip, 0, 0],
      [lip + 0.05, 0, 0],
      [lip + 1.7, 0, 0],
      [lip + 2.4, 0.4, -0.3],
    ];
    for (const tile of tiles) {
      const tileEv = ev.createTileEvaluator(partId, tile[0], tile[1], tile[2], tile[3], tile[4], tile[5]);
      for (const [x, y, z] of pts) {
        if (x < tile[0] || x > tile[3] || y < tile[1] || y > tile[4] || z < tile[2] || z > tile[5]) continue;
        const fullD = ev.evalPartAtWorld(partId, x, y, z).d;
        const tileD = tileEv.evalScalarAtWorld(x, y, z);
        expect(Math.abs(tileD - fullD), `tile=[${tile.join(',')}] (${x},${y},${z}) tileD=${tileD} fullD=${fullD}`).toBeLessThan(1e-12);
      }
    }
  });
});
