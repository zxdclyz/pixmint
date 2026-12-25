/**
 * Sun-Dial Belltower Plaza (地中海日晷钟楼广场) — Props, Pergola, Fountain & Foliage
 *
 * Exported builders (all continuous sdf.*, watertight, radii >= 0.5, bottom Z = 0.0):
 *   1. buildTimberPergola()     — Open wooden-beam trellis pergola on 4 limestone pillars,
 *                                 draped with vibrant bougainvillea clusters, framing a café table
 *                                 & 2 chairs (casts razor-sharp sliding zebra-stripe sun shadows!).
 *   2. buildPlazaFountain()     — Octagonal tiled limestone fountain with shimmering turquoise water
 *                                 (GLASS), sculpted pedestal + upper bowl, and 4 curved water arcs.
 *   3. buildCypressTree()       — Sculpted Tuscan cypress tree in circular stone/terracotta planter
 *                                 (reused x3 at varied heights/yaws).
 *   4. buildMarketStall()       — Aegean-blue-and-cream striped market awning with wooden counter,
 *                                 tilted citrus/olive display crates & side terracotta amphora.
 *   5. buildTerracottaPlanter() — Fluted revolved terracotta urn planter w/ bougainvillea blossoms
 *                                 (reused x4 flanking the grand staircase).
 *   6. buildPlazaBench()        — Carved limestone scroll-leg courtyard bench (reused x2).
 */

import { createSceneBuilder, sdf, type SdfNode } from '../../packages/core/src';
import type { AuthoredVolumeIR, Vec2 } from '../../packages/core/src';
import { SUNDIAL_PLAZA_PALETTE } from './palette';

function slab(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  opts?: { radius?: number; chamfer?: number; mat?: string },
): SdfNode {
  return sdf.transform(
    sdf.box([maxX - minX, maxY - minY, maxZ - minZ], opts),
    { pos: [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5] },
  );
}

function cylZ(
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  r: number,
  mat?: string,
  rTop = r,
): SdfNode {
  return sdf.transform(sdf.cylinder(z1 - z0, r, rTop, { axis: 'Z', mat }), {
    pos: [cx, cy, (z0 + z1) * 0.5],
  });
}

function regularPoly(sides: number, radius: number, rotOffset = Math.PI / sides): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < sides; i++) {
    const a = rotOffset + (i * Math.PI * 2) / sides;
    pts.push([Math.cos(a) * radius, Math.sin(a) * radius]);
  }
  return pts;
}

// ---------------------------------------------------------------------------
// 1. Timber Pergola + Draped Bougainvillea + Bistro Table (Local X in [-10.5,10.5], Y in [-8.5,8.5])
// ---------------------------------------------------------------------------

export function buildTimberPergola(): AuthoredVolumeIR {
  const b = createSceneBuilder(SUNDIAL_PLAZA_PALETTE);
  const parts: SdfNode[] = [];

  // 4 cream limestone corner pillars (Z = 0..10.0) with plinth bases & capitals
  const pillarXs = [-9.0, 9.0];
  const pillarYs = [-7.0, 7.0];
  for (const px of pillarXs) {
    for (const py of pillarYs) {
      parts.push(
        slab(px - 1.5, px + 1.5, py - 1.5, py + 1.5, 0.0, 1.5, { mat: 'limestoneDark' }),
        slab(px - 1.0, px + 1.0, py - 1.0, py + 1.0, 1.5, 9.0, { mat: 'stucco' }),
        slab(px - 1.5, px + 1.5, py - 1.5, py + 1.5, 9.0, 10.0, { mat: 'limestoneDark' }),
      );
    }
  }

  // 2 heavy longitudinal dark walnut carrier beams (X direction)
  parts.push(
    slab(-10.5, 10.5, -7.75, -6.25, 10.0, 11.2, { mat: 'woodDark' }),
    slab(-10.5, 10.5, 6.25, 7.75, 10.0, 11.2, { mat: 'woodDark' }),
  );

  // 7 crisp open spaced wooden rafters (Y direction) -> RAZOR-SHARP zebra-stripe sun shadows!
  for (let i = 0; i < 7; i++) {
    const rx = -9.0 + i * 3.0;
    parts.push(
      slab(rx - 0.55, rx + 0.55, -8.5, 8.5, 11.0, 12.2, { mat: 'woodWarm' }),
    );
  }

  // Cascading lush bougainvillea vines & magenta blossoms along front-right corner & side beams
  const vineClusters: Array<[number, number, number, number, number, number, string]> = [
    // Front edge draping right
    [8.0, 7.2, 12.4, 2.2, 1.5, 1.4, 'cypress'],
    [5.2, 7.3, 12.5, 2.0, 1.4, 1.2, 'cypress'],
    [9.2, 4.5, 12.3, 1.5, 2.2, 1.3, 'cypress'],
    [9.3, 1.0, 12.2, 1.4, 1.8, 1.2, 'cypress'],
    [9.0, 7.5, 10.2, 1.6, 1.4, 1.8, 'cypress'],
    // Back-left cluster for diagonal color balance
    [-8.2, -7.0, 12.4, 2.4, 1.6, 1.3, 'cypress'],
    [-9.2, -4.0, 12.3, 1.6, 2.0, 1.2, 'cypress'],
    [-5.0, -7.2, 12.4, 1.8, 1.4, 1.1, 'cypress'],
    // Vibrant bougainvillea magenta blossom clusters
    [8.4, 7.8, 12.8, 1.3, 1.1, 1.1, 'bougainvillea'],
    [6.6, 7.8, 12.7, 1.1, 1.0, 1.0, 'bougainvillea'],
    [4.4, 7.5, 12.9, 0.95, 0.9, 0.9, 'bougainvillea'],
    [9.6, 5.4, 12.8, 1.1, 1.2, 1.0, 'bougainvillea'],
    [9.6, 2.4, 12.6, 1.0, 1.1, 0.95, 'bougainvillea'],
    [9.2, 7.8, 9.6, 1.1, 1.0, 1.2, 'bougainvillea'],
    [-8.4, -7.5, 12.8, 1.3, 1.1, 1.0, 'bougainvillea'],
    [-6.6, -7.6, 12.7, 1.0, 0.95, 0.95, 'bougainvillea'],
    [-9.6, -5.0, 12.7, 1.0, 1.1, 1.0, 'bougainvillea'],
  ];
  for (const [vx, vy, vz, rx, ry, rz, mat] of vineClusters) {
    parts.push(sdf.transform(sdf.ellipsoid([rx, ry, rz], mat), { pos: [vx, vy, vz] }));
  }

  // Cozy café table + 2 chairs centered underneath so zebra-stripe shadows sweep across them!
  const tablePedestal = cylZ(0, 0, 0.0, 3.0, 0.65, 'wroughtIron');
  const tableFoot = cylZ(0, 0, 0.0, 0.5, 1.6, 'wroughtIron');
  const tableTop = cylZ(0, 0, 2.8, 3.4, 2.6, 'woodWarm');
  const tablePot = cylZ(0.4, 0.2, 3.4, 4.3, 0.55, 'terracotta');
  const tableFlower = sdf.transform(sdf.ellipsoid(0.55, 'bougainvillea'), { pos: [0.4, 0.2, 4.5] });
  parts.push(tableFoot, tablePedestal, tableTop, tablePot, tableFlower);

  // Two simple café chairs flanking the table
  for (const sx of [-4.2, 4.2]) {
    const dir = sx < 0 ? -1 : 1;
    parts.push(
      slab(sx - 1.0, sx + 1.0, -1.0, 1.0, 1.6, 2.2, { mat: 'woodWarm' }),
      slab(sx - 1.0, sx - 0.5, -1.0, -0.5, 0.0, 1.6, { mat: 'wroughtIron' }),
      slab(sx + 0.5, sx + 1.0, -1.0, -0.5, 0.0, 1.6, { mat: 'wroughtIron' }),
      slab(sx - 1.0, sx - 0.5, 0.5, 1.0, 0.0, 1.6, { mat: 'wroughtIron' }),
      slab(sx + 0.5, sx + 1.0, 0.5, 1.0, 0.0, 1.6, { mat: 'wroughtIron' }),
      slab(dir < 0 ? sx - 1.0 : sx + 0.5, dir < 0 ? sx - 0.5 : sx + 1.0, -1.0, 1.0, 2.2, 4.4, {
        mat: 'wroughtIron',
      }),
    );
  }

  const pergolaPart = b.definePart('timber-pergola', 'woodWarm', sdf.union(parts, 'hard'));
  b.place(pergolaPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 2. Octagonal Mediterranean Plaza Fountain (Local radius ~6.8, Z in [0, 7.2])
// ---------------------------------------------------------------------------

export function buildPlazaFountain(): AuthoredVolumeIR {
  const b = createSceneBuilder(SUNDIAL_PLAZA_PALETTE);
  const octOuter = regularPoly(8, 6.8);
  const octInner = regularPoly(8, 5.2);
  const octLip = regularPoly(8, 7.2);

  // Outer basin walls with Aegean blue mosaic band inlay around the rim side
  const basinSolid = sdf.union(
    [
      sdf.transform(sdf.extrude(octOuter, 2.5, { axis: 'Z', mat: 'limestone' }), { pos: [0, 0, 1.25] }),
      sdf.transform(sdf.extrude(octLip, 0.8, { axis: 'Z', mat: 'limestoneDark' }), { pos: [0, 0, 2.6] }),
    ],
    'hard',
  );
  const basinHollow = sdf.transform(sdf.extrude(octInner, 2.5, { axis: 'Z' }), { pos: [0, 0, 2.5] });
  const basinCarved = sdf.subtract(basinSolid, basinHollow, { blend: 'hard', cutMat: 'aegeanBlue' });
  const basin = sdf.paint(basinCarved, {
    kind: 'inlay',
    mask: sdf.subtract(cylZ(0, 0, 0.8, 1.8, 7.5), cylZ(0, 0, 0.5, 2.0, 5.0)),
    mat: 'aegeanBlue',
    protected: true,
  });

  // Shimmering turquoise basin water (GLASS)
  const lowerWater = sdf.transform(sdf.extrude(octInner, 1.0, { axis: 'Z', mat: 'fountainWater' }), {
    pos: [0, 0, 1.8],
  });

  // Central sculpted stone pedestal + upper fluted catch-bowl (revolve)
  const pedestalProfile: Vec2[] = [
    [0.0, 0.0],
    [1.8, 0.0],
    [1.4, 1.2],
    [0.9, 2.4],
    [1.1, 3.6],
    [2.8, 4.4],
    [2.9, 5.0],
    [2.2, 5.0],
    [1.9, 4.4],
    [0.0, 4.2],
  ];
  const pedestal = sdf.revolve(pedestalProfile, { mat: 'limestone' });
  const upperWater = cylZ(0, 0, 4.4, 4.9, 2.1, 'fountainWater');
  const spoutBase = cylZ(0, 0, 4.4, 6.2, 0.7, 'bronze');
  const spoutTip = sdf.transform(sdf.ellipsoid(0.55, 'bronze'), { pos: [0, 0, 6.4] });

  // 4 delicate curved water arcs splashing out into the turquoise basin (radius 0.5 >= voxel safe)
  const arcs: SdfNode[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    arcs.push(
      sdf.sweep(
        [
          [ca * 0.7, sa * 0.7, 5.7],
          [ca * 2.2, sa * 2.2, 5.5],
          [ca * 3.5, sa * 3.5, 4.2],
          [ca * 4.1, sa * 4.1, 2.2],
        ],
        0.5,
        { smooth: 0.25, mat: 'fountainWater' },
      ),
      sdf.transform(sdf.ellipsoid(0.5, 'waterFoam'), { pos: [ca * 4.1, sa * 4.1, 2.4] }),
    );
  }

  const fountainPart = b.definePart(
    'plaza-fountain',
    'limestone',
    sdf.union([basin, lowerWater, pedestal, upperWater, spoutBase, spoutTip, ...arcs], 'hard'),
  );
  b.place(fountainPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 3. Sculpted Tuscan Cypress Tree (Shared x3, Local Z in [0, 19.5])
// ---------------------------------------------------------------------------

export function buildCypressTree(): AuthoredVolumeIR {
  const b = createSceneBuilder(SUNDIAL_PLAZA_PALETTE);

  // Circular limestone/terracotta curb planter pot (Z = 0..2.2)
  const potProfile: Vec2[] = [
    [0.0, 0.0],
    [2.1, 0.0],
    [2.6, 1.8],
    [2.8, 2.2],
    [2.1, 2.2],
    [1.9, 1.8],
    [0.0, 1.8],
  ];
  const planter = sdf.revolve(potProfile, { mat: 'terracotta' });
  const soil = cylZ(0, 0, 1.6, 2.1, 2.0, 'woodDark');
  const trunk = cylZ(0, 0, 1.8, 5.0, 0.75, 'woodDark');

  // Sculptural flame-shaped cypress spire (smoothed overlapping ellipsoids)
  const foliage = sdf.union(
    [
      sdf.transform(sdf.ellipsoid([2.4, 2.4, 3.6], 'cypress'), { pos: [0.0, 0.0, 6.2] }),
      sdf.transform(sdf.ellipsoid([2.6, 2.6, 4.2], 'cypress'), { pos: [0.1, -0.1, 9.2] }),
      sdf.transform(sdf.ellipsoid([2.2, 2.2, 4.0], 'cypress'), { pos: [-0.1, 0.1, 12.6] }),
      sdf.transform(sdf.ellipsoid([1.65, 1.65, 3.2], 'cypress'), { pos: [0.0, 0.0, 15.6] }),
      sdf.transform(sdf.ellipsoid([1.0, 1.0, 2.2], 'cypress'), { pos: [0.0, 0.0, 17.8] }),
    ],
    { smooth: 1.0 },
  );

  const treePart = b.definePart(
    'cypress-tree',
    'cypress',
    sdf.union([planter, soil, trunk, foliage], 'hard'),
  );
  b.place(treePart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 4. Mediterranean Citrus & Olive Market Stall (Local X in [-7,7], Y in [-5.5,5.5], Z in [0,11])
// ---------------------------------------------------------------------------

export function buildMarketStall(): AuthoredVolumeIR {
  const b = createSceneBuilder(SUNDIAL_PLAZA_PALETTE);
  const parts: SdfNode[] = [];

  // 4 honey-wood corner posts
  for (const px of [-5.5, 5.5]) {
    for (const py of [-3.5, 3.5]) {
      const topZ = py > 0 ? 8.5 : 10.5;
      parts.push(slab(px - 0.5, px + 0.5, py - 0.5, py + 0.5, 0.0, topZ, { mat: 'woodDark' }));
    }
  }

  // Front wooden counter + apron base facing +Y toward fountain
  parts.push(
    slab(-5.5, 5.5, -2.5, 3.0, 0.0, 3.2, { mat: 'woodWarm' }),
    slab(-6.0, 6.0, -2.5, 3.5, 3.2, 4.0, { mat: 'limestone' }),
  );

  // Tilted citrus display crates brimming with Sicilian oranges/lemons
  for (const cx of [-3.0, 0.0, 3.0]) {
    parts.push(
      slab(cx - 1.3, cx + 1.3, -1.0, 2.5, 4.0, 4.9, { mat: 'woodDark' }),
      sdf.transform(sdf.ellipsoid([0.65, 0.65, 0.6], 'citrus'), { pos: [cx - 0.6, 0.4, 5.1] }),
      sdf.transform(sdf.ellipsoid([0.65, 0.65, 0.6], 'citrus'), { pos: [cx + 0.5, 0.5, 5.1] }),
      sdf.transform(sdf.ellipsoid([0.65, 0.65, 0.6], 'citrus'), { pos: [cx, 1.3, 5.15] }),
      sdf.transform(sdf.ellipsoid([0.6, 0.6, 0.55], 'citrus'), { pos: [cx - 0.1, 0.6, 5.6] }),
    );
  }

  // Side terracotta olive amphora
  const amphoraProfile: Vec2[] = [
    [0.0, 0.0],
    [0.9, 0.0],
    [1.4, 1.6],
    [1.2, 2.8],
    [0.7, 3.5],
    [0.95, 3.9],
    [0.0, 3.9],
  ];
  parts.push(sdf.transform(sdf.revolve(amphoraProfile, { mat: 'terracotta' }), { pos: [7.2, 1.0, 0.0] }));

  // Sloped Aegean-blue-and-cream striped canvas awning (continuous sdf.paint stripes!)
  const awningProfile: Vec2[] = [
    [-4.5, 11.2],
    [5.0, 8.8],
    [5.0, 8.0],
    [-4.5, 10.2],
  ];
  const awning = sdf.paint(
    sdf.extrude(awningProfile, 14.0, { axis: 'X', mat: 'aegeanBlue' }),
    {
      kind: 'stripes',
      coord: 'x',
      width: 2.0,
      mats: ['aegeanBlue', 'creamFabric'],
    },
  );
  parts.push(awning);

  const stallPart = b.definePart('market-stall', 'woodWarm', sdf.union(parts, 'hard'));
  b.place(stallPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 5. Terracotta Urn Planter with Bougainvillea (Shared x4, Local Z in [0, 5.4])
// ---------------------------------------------------------------------------

export function buildTerracottaPlanter(): AuthoredVolumeIR {
  const b = createSceneBuilder(SUNDIAL_PLAZA_PALETTE);
  const urnProfile: Vec2[] = [
    [0.0, 0.0],
    [1.25, 0.0],
    [1.0, 0.6],
    [1.8, 1.8],
    [1.7, 2.8],
    [2.0, 3.2],
    [1.5, 3.2],
    [1.4, 2.8],
    [0.0, 2.8],
  ];
  const urn = sdf.revolve(urnProfile, { mat: 'terracotta' });
  const soil = cylZ(0, 0, 2.5, 3.1, 1.4, 'woodDark');
  const crown = sdf.union(
    [
      sdf.transform(sdf.ellipsoid([1.7, 1.6, 1.3], 'cypress'), { pos: [0, 0, 3.8] }),
      sdf.transform(sdf.ellipsoid([0.85, 0.85, 0.8], 'bougainvillea'), { pos: [0.65, 0.7, 4.4] }),
      sdf.transform(sdf.ellipsoid([0.8, 0.8, 0.75], 'bougainvillea'), { pos: [-0.75, 0.5, 4.2] }),
      sdf.transform(sdf.ellipsoid([0.85, 0.85, 0.8], 'bougainvillea'), { pos: [0.1, -0.7, 4.6] }),
      sdf.transform(sdf.ellipsoid([0.75, 0.75, 0.7], 'bougainvillea'), { pos: [-0.2, 0.2, 4.9] }),
    ],
    'hard',
  );
  const part = b.definePart('terracotta-planter', 'terracotta', sdf.union([urn, soil, crown], 'hard'));
  b.place(part);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 6. Carved Limestone Plaza Bench (Shared x2, Local X in [-4.5,4.5], Y in [-1.5,1.5], Z in [0,2.8])
// ---------------------------------------------------------------------------

export function buildPlazaBench(): AuthoredVolumeIR {
  const b = createSceneBuilder(SUNDIAL_PLAZA_PALETTE);
  const seat = slab(-4.5, 4.5, -1.6, 1.6, 1.8, 2.9, { mat: 'woodWarm' });
  const backBar = slab(-4.5, 4.5, 1.0, 1.6, 2.9, 4.1, { mat: 'woodWarm' });
  const armL = slab(-4.5, -3.9, -1.6, 1.6, 2.9, 3.8, { mat: 'wroughtIron' });
  const armR = slab(3.9, 4.5, -1.6, 1.6, 2.9, 3.8, { mat: 'wroughtIron' });
  const legL = slab(-3.9, -2.1, -1.3, 1.3, 0.0, 1.8, { mat: 'limestoneDark' });
  const legR = slab(2.1, 3.9, -1.3, 1.3, 0.0, 1.8, { mat: 'limestoneDark' });
  const plinthL = slab(-4.3, -1.7, -1.6, 1.6, 0.0, 0.7, { mat: 'limestoneDark' });
  const plinthR = slab(1.7, 4.3, -1.6, 1.6, 0.0, 0.7, { mat: 'limestoneDark' });

  const benchPart = b.definePart(
    'plaza-bench',
    'woodWarm',
    sdf.union([seat, backBar, armL, armR, legL, legR, plinthL, plinthR], 'hard'),
  );
  b.place(benchPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}
