/**
 * Cozy Town Retro Car Drive (game-town-drive) — Complementary Town Assets
 *
 * 4 watertight continuous `sdf.*` assets sharing `STREET_CORNER_PALETTE`
 * (zero palette growth, <= 255 colors guaranteed):
 *   1. buildBakeryBookshopBuilding() — Warm ochre/cream 2-story bakery & bookshop (34×26, Z=0..35)
 *      with striped teal/cream awning, glowing bay window, gabled roof w/ smooth `sdf.paint` tile bands.
 *   2. buildCornerTownhouseBuilding() — Compact brick/stucco rowhouse (28×22, Z=0..30)
 *      ideal for outer perimeter framing (including South side without blocking hero car).
 *   3. buildTownFountain() — Low stepped stone plaza fountain w/ shimmering glass water basin (18×18, Z=0..10.5).
 *   4. buildGardenHedge() — Trimmed stone-curbed lush green hedge planter (18×5, Z=0..7.5).
 *
 * Lattice discipline: all axis-aligned faces on multiples of 0.5, radii >= 0.5,
 * bottom contact z = -0.01, NO thin half-buried sweep ribs on slopes (smooth `sdf.paint` stripes).
 */

import { createSceneBuilder, sdf, type SdfNode } from '../../packages/core/src';
import type { AuthoredVolumeIR, Vec2 } from '../../packages/core/src';
import { STREET_CORNER_PALETTE } from '../street-corner/palette';

function slab(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  opts?: { radius?: number; chamfer?: number; mat?: string },
): SdfNode {
  return sdf.transform(sdf.box([maxX - minX, maxY - minY, maxZ - minZ], opts), {
    pos: [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5],
  });
}

function cylZ(
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  r: number,
  mat?: string,
): SdfNode {
  return sdf.transform(sdf.cylinder(z1 - z0, r, r, { axis: 'Z', mat }), {
    pos: [cx, cy, (z0 + z1) * 0.5],
  });
}

function makeWindowBox(cx: number, cy: number, zBottom: number, halfSpan: number, dir: '+Y' | '-Y' | '+X' | '-X'): SdfNode {
  const zTop = zBottom + 1.5;
  const off = halfSpan >= 2.5 ? 1.5 : halfSpan * 0.5;
  if (dir === '+Y' || dir === '-Y') {
    const sy = dir === '+Y' ? 1 : -1;
    const planter = slab(cx - halfSpan, cx + halfSpan, cy - 1.0, cy + 1.0, zBottom, zTop, { mat: 'woodWarm' });
    const leaves = sdf.union(
      [
        sdf.transform(sdf.ellipsoid([1.5, 1.2, 1.2], 'foliage'), { pos: [cx - off, cy + sy * 0.1, zTop + 0.4] }),
        sdf.transform(sdf.ellipsoid([1.6, 1.2, 1.3], 'foliage'), { pos: [cx, cy + sy * 0.2, zTop + 0.6] }),
        sdf.transform(sdf.ellipsoid([1.5, 1.2, 1.2], 'foliage'), { pos: [cx + off, cy + sy * 0.1, zTop + 0.4] }),
        sdf.transform(sdf.ellipsoid(0.65, 'awningRed'), { pos: [cx - off + 0.2, cy + sy * 0.75, zTop + 1.0] }),
        sdf.transform(sdf.ellipsoid(0.65, 'warmGlow'), { pos: [cx + off - 0.2, cy + sy * 0.75, zTop + 1.0] }),
      ],
      'hard',
    );
    return sdf.union([planter, leaves], 'hard');
  }
  const sx = dir === '+X' ? 1 : -1;
  const planter = slab(cx - 1.0, cx + 1.0, cy - halfSpan, cy + halfSpan, zBottom, zTop, { mat: 'woodWarm' });
  const leaves = sdf.union(
    [
      sdf.transform(sdf.ellipsoid([1.2, 1.5, 1.2], 'foliage'), { pos: [cx + sx * 0.1, cy - off, zTop + 0.4] }),
      sdf.transform(sdf.ellipsoid([1.2, 1.6, 1.3], 'foliage'), { pos: [cx + sx * 0.2, cy, zTop + 0.6] }),
      sdf.transform(sdf.ellipsoid([1.2, 1.5, 1.2], 'foliage'), { pos: [cx + sx * 0.1, cy + off, zTop + 0.4] }),
      sdf.transform(sdf.ellipsoid(0.65, 'awningRed'), { pos: [cx + sx * 0.75, cy - off + 0.2, zTop + 1.0] }),
    ],
    'hard',
  );
  return sdf.union([planter, leaves], 'hard');
}

// ---------------------------------------------------------------------------
// 1. Companion Bakery & Bookshop (X ∈ [-17, 17], Y ∈ [-13, 13], Z ∈ [0, 35.5])
//    Front entrance & striped teal/cream awning face +Y; full 360° facades.
// ---------------------------------------------------------------------------

export function buildBakeryBookshopBuilding(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);

  // Main warm cream stucco core painted with stone wainscot & honey wood shopfront band
  const coreWall = sdf.paint(
    slab(-16.0, 16.0, -12.0, 12.0, 1.0, 26.0, { mat: 'cream' }),
    {
      kind: 'inlay',
      mask: slab(-16.5, 16.5, -12.5, 12.5, 0.5, 5.0),
      mat: 'curbStone',
    },
  );
  const plinth = slab(-16.5, 16.5, -12.5, 12.5, -0.01, 1.0, { mat: 'curbStone' });
  const belt = slab(-16.5, 16.5, -12.5, 12.5, 14.0, 15.5, { mat: 'woodWarm' });
  const eavesTrim = slab(-17.0, 17.0, -13.0, 13.0, 25.0, 26.5, { mat: 'cream' });

  // Corner pilasters for crisp urban silhouette
  const pilasters = sdf.union(
    [
      slab(-16.5, -14.0, 10.0, 12.5, 1.0, 25.0, { mat: 'stucco' }),
      slab(14.0, 16.5, 10.0, 12.5, 1.0, 25.0, { mat: 'stucco' }),
      slab(-16.5, -14.0, -12.5, -10.0, 1.0, 25.0, { mat: 'stucco' }),
      slab(14.0, 16.5, -12.5, -10.0, 1.0, 25.0, { mat: 'stucco' }),
    ],
    'hard',
  );

  // Sloped terracotta gabled roof extruded along X with smooth `sdf.paint` roof bands (ZERO sweep ribs!)
  const roofProfile: Vec2[] = [
    [-13.5, 25.5],
    [13.5, 25.5],
    [0.0, 34.0],
  ];
  const roofRaw = sdf.extrude(roofProfile, 35.0, { axis: 'X', mat: 'brick' });
  const roofPainted = sdf.paint(roofRaw, {
    kind: 'stripes',
    coord: 'y',
    width: 3.0,
    mats: ['brick', 'woodWarm'],
  });
  // Stone ridge cap beam along X crest
  const ridgeCap = slab(-17.5, 17.5, -1.0, 1.0, 33.0, 34.5, { mat: 'curbStone' });
  // Compact brick chimney on right rear roof slope
  const chimney = sdf.union(
    [
      slab(8.0, 12.0, -8.0, -4.0, 28.0, 35.0, { mat: 'brick' }),
      sdf.subtract(
        slab(7.5, 12.5, -8.5, -3.5, 34.5, 35.5, { mat: 'curbStone' }),
        slab(9.0, 11.0, -7.0, -5.0, 34.0, 36.0),
        { blend: 'hard', cutMat: 'wroughtIron' },
      ),
    ],
    'hard',
  );

  // Front gable dormer window (+Y roof slope)
  const dormer = sdf.union(
    [
      slab(-4.0, 4.0, 5.0, 10.5, 26.5, 31.0, { mat: 'cream' }),
      slab(-4.5, 4.5, 5.0, 11.0, 30.5, 31.5, { mat: 'carTeal' }),
      slab(-2.5, 2.5, 9.5, 11.0, 27.5, 30.0, { mat: 'warmGlow' }),
      slab(-0.5, 0.5, 10.0, 11.0, 27.5, 30.0, { mat: 'woodDark' }),
    ],
    'hard',
  );

  // Cavity cutters across all 4 facades
  const cutters = sdf.union(
    [
      // +Y door & big bakery bay window
      slab(-11.5, -5.5, 10.0, 13.5, 1.0, 11.5),
      slab(-1.5, 12.5, 10.0, 13.5, 4.5, 12.0),
      // +Y upper windows
      slab(-11.5, -5.5, 10.0, 13.5, 17.5, 23.0),
      slab(5.5, 11.5, 10.0, 13.5, 17.5, 23.0),
      // -Y rear service door & 2 upper windows
      slab(5.5, 10.5, -13.5, -10.0, 1.0, 10.5),
      slab(-10.5, -4.5, -13.5, -10.0, 6.0, 11.5),
      slab(-10.5, -4.5, -13.5, -10.0, 17.5, 23.0),
      slab(5.0, 11.0, -13.5, -10.0, 17.5, 23.0),
      // +X / -X side windows
      slab(14.0, 17.5, -3.5, 3.5, 17.5, 23.0),
      slab(14.0, 17.5, -3.5, 3.5, 6.0, 11.5),
      slab(-17.5, -14.0, -3.5, 3.5, 17.5, 23.0),
      slab(-17.5, -14.0, -3.5, 3.5, 6.0, 11.5),
    ],
    'hard',
  );
  const shell = sdf.subtract(
    sdf.union([coreWall, plinth, belt, eavesTrim, pilasters], 'hard'),
    cutters,
    { blend: 'hard' },
  );

  // Storefront (+Y): teal-and-cream striped awning, door, warm glowing display window
  const awningWedge: Vec2[] = [
    [11.5, 15.0],
    [16.0, 12.0],
    [16.0, 11.0],
    [15.5, 11.0],
    [11.5, 13.5],
  ];
  const awning = sdf.paint(
    sdf.extrude(awningWedge, 27.0, { axis: 'X', mat: 'carTeal' }),
    {
      kind: 'stripes',
      coord: 'x',
      width: 3.0,
      mats: ['carTeal', 'cream'],
    },
  );
  const details = sdf.union(
    [
      // Front stoop & oak door
      slab(-12.0, -5.0, 11.0, 14.5, -0.01, 1.0, { mat: 'curbStone' }),
      slab(-11.5, -5.5, 10.0, 11.5, 1.0, 11.5, { mat: 'woodDark' }),
      slab(-10.5, -6.5, 10.0, 11.6, 6.0, 10.5, { mat: 'glass' }),
      // Bakery display window sill, warm wood counter, mullions, warm glow interior
      slab(-2.0, 13.0, 10.5, 14.0, 3.5, 4.5, { mat: 'curbStone' }),
      slab(-1.5, 12.5, 10.0, 11.5, 4.5, 6.0, { mat: 'woodWarm' }),
      slab(-1.5, 12.5, 10.0, 11.5, 5.5, 12.0, { mat: 'warmGlow' }),
      slab(3.0, 4.0, 10.5, 12.0, 4.5, 12.0, { mat: 'woodDark' }),
      slab(7.5, 8.5, 10.5, 12.0, 4.5, 12.0, { mat: 'woodDark' }),
      slab(-1.5, 12.5, 10.5, 12.0, 9.5, 10.5, { mat: 'woodDark' }),
      // +Y Upper windows w/ teal shutters & flower boxes
      slab(-12.0, -5.0, 10.5, 13.0, 23.0, 24.0, { mat: 'curbStone' }),
      slab(-12.0, -5.0, 10.5, 13.5, 16.5, 17.5, { mat: 'curbStone' }),
      slab(-11.5, -5.5, 10.0, 11.5, 17.5, 23.0, { mat: 'glass' }),
      slab(-9.0, -8.0, 10.5, 12.0, 17.5, 23.0, { mat: 'woodDark' }),
      slab(-13.5, -11.5, 11.0, 12.5, 17.5, 23.0, { mat: 'carTeal' }),
      slab(-5.5, -3.5, 11.0, 12.5, 17.5, 23.0, { mat: 'carTeal' }),
      makeWindowBox(-8.5, 13.0, 17.5, 2.5, '+Y'),

      slab(5.0, 12.0, 10.5, 13.0, 23.0, 24.0, { mat: 'curbStone' }),
      slab(5.0, 12.0, 10.5, 13.5, 16.5, 17.5, { mat: 'curbStone' }),
      slab(5.5, 11.5, 10.0, 11.5, 17.5, 20.5, { mat: 'warmGlow' }),
      slab(5.5, 11.5, 10.0, 11.5, 20.0, 23.0, { mat: 'glass' }),
      slab(8.0, 9.0, 10.5, 12.0, 17.5, 23.0, { mat: 'woodDark' }),
      slab(3.5, 5.5, 11.0, 12.5, 17.5, 23.0, { mat: 'carTeal' }),
      slab(11.5, 13.5, 11.0, 12.5, 17.5, 23.0, { mat: 'carTeal' }),
      makeWindowBox(8.5, 13.0, 17.5, 2.5, '+Y'),

      // -Y Rear facade details
      slab(5.0, 11.0, -14.0, -11.0, -0.01, 1.0, { mat: 'curbStone' }),
      slab(5.5, 10.5, -11.5, -10.0, 1.0, 10.5, { mat: 'woodDark' }),
      slab(-10.5, -4.5, -11.5, -10.0, 6.0, 11.5, { mat: 'glass' }),
      slab(-10.5, -4.5, -11.5, -10.0, 17.5, 23.0, { mat: 'glass' }),
      slab(5.0, 11.0, -11.5, -10.0, 17.5, 23.0, { mat: 'glass' }),
      slab(-12.5, -10.5, -12.5, -11.0, 17.5, 23.0, { mat: 'carTeal' }),
      slab(-4.5, -2.5, -12.5, -11.0, 17.5, 23.0, { mat: 'carTeal' }),

      // +X / -X Side windows & sills
      slab(14.5, 17.0, -4.0, 4.0, 16.5, 17.5, { mat: 'curbStone' }),
      slab(14.0, 15.5, -3.5, 3.5, 17.5, 23.0, { mat: 'glass' }),
      slab(14.0, 15.5, -3.5, 3.5, 6.0, 11.5, { mat: 'warmGlow' }),
      slab(14.5, 17.0, -4.0, 4.0, 5.0, 6.0, { mat: 'curbStone' }),
      makeWindowBox(16.5, 0.0, 17.5, 2.5, '+X'),

      slab(-17.0, -14.5, -4.0, 4.0, 16.5, 17.5, { mat: 'curbStone' }),
      slab(-15.5, -14.0, -3.5, 3.5, 17.5, 23.0, { mat: 'glass' }),
      slab(-15.5, -14.0, -3.5, 3.5, 6.0, 11.5, { mat: 'glass' }),
      slab(-17.0, -14.5, -4.0, 4.0, 5.0, 6.0, { mat: 'curbStone' }),
    ],
    'hard',
  );

  // Roof gable end triangles filled cleanly via extrude
  const gableFill = sdf.extrude(
    [
      [-12.0, 25.5],
      [12.0, 25.5],
      [0.0, 33.5],
    ],
    32.0,
    { axis: 'X', mat: 'stucco' },
  );

  b.place(b.definePart('bakeryShell', 'cream', shell));
  b.place(b.definePart('bakeryRoof', 'brick', sdf.union([gableFill, roofPainted, ridgeCap, chimney, dormer], 'hard')));
  b.place(b.definePart('bakeryAwning', 'carTeal', awning));
  b.place(b.definePart('bakeryDetails', 'woodDark', details));
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 2. Compact Corner Townhouse (X ∈ [-14, 14], Y ∈ [-11, 11], Z ∈ [0, 30])
//    Brick & stucco facade w/ smooth slate hip/gabled roof (ideal perimeter filler).
// ---------------------------------------------------------------------------

export function buildCornerTownhouseBuilding(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);

  const coreWall = sdf.paint(
    slab(-13.0, 13.0, -10.0, 10.0, 1.0, 22.0, { mat: 'brick' }),
    {
      kind: 'inlay',
      mask: slab(-13.5, 13.5, -10.5, 10.5, 11.5, 22.5),
      mat: 'stucco',
    },
  );
  const plinth = slab(-13.5, 13.5, -10.5, 10.5, -0.01, 1.0, { mat: 'curbStone' });
  const belt = slab(-13.5, 13.5, -10.5, 10.5, 11.0, 12.0, { mat: 'curbStone' });
  const cornice = slab(-14.0, 14.0, -11.0, 11.0, 21.0, 22.5, { mat: 'curbStone' });

  // Gabled slate/asphalt roof with smooth `sdf.paint` stripes (ZERO sweep ribs!)
  const roofProfile: Vec2[] = [
    [-11.5, 22.0],
    [11.5, 22.0],
    [0.0, 29.0],
  ];
  const roofPainted = sdf.paint(
    sdf.extrude(roofProfile, 29.0, { axis: 'X', mat: 'asphalt' }),
    {
      kind: 'stripes',
      coord: 'y',
      width: 2.5,
      mats: ['asphalt', 'curbStone'],
    },
  );
  const gableFill = sdf.extrude(
    [
      [-10.0, 22.0],
      [10.0, 22.0],
      [0.0, 28.5],
    ],
    26.0,
    { axis: 'X', mat: 'stucco' },
  );
  const ridgeCap = slab(-14.5, 14.5, -1.0, 1.0, 28.0, 29.5, { mat: 'curbStone' });
  const chimney = slab(-10.0, -7.0, -6.0, -3.0, 24.5, 30.0, { mat: 'brick' });

  const cutters = sdf.union(
    [
      slab(-8.5, -3.5, 8.0, 11.5, 1.0, 9.5),
      slab(2.5, 8.5, 8.0, 11.5, 4.0, 9.5),
      slab(-9.0, -3.0, 8.0, 11.5, 14.0, 19.5),
      slab(3.0, 9.0, 8.0, 11.5, 14.0, 19.5),
      // Rear (-Y)
      slab(3.5, 8.5, -11.5, -8.0, 1.0, 9.5),
      slab(-9.0, -3.0, -11.5, -8.0, 14.0, 19.5),
      slab(3.0, 9.0, -11.5, -8.0, 14.0, 19.5),
      // Sides (+X / -X)
      slab(11.0, 14.5, -3.0, 3.0, 14.0, 19.5),
      slab(-14.5, -11.0, -3.0, 3.0, 14.0, 19.5),
    ],
    'hard',
  );
  const shell = sdf.subtract(
    sdf.union([coreWall, plinth, belt, cornice], 'hard'),
    cutters,
    { blend: 'hard' },
  );

  const details = sdf.union(
    [
      // Front stoop & door + red canopy hood
      slab(-9.0, -3.0, 9.5, 12.5, -0.01, 1.0, { mat: 'curbStone' }),
      slab(-8.5, -3.5, 8.5, 9.5, 1.0, 9.5, { mat: 'woodDark' }),
      slab(-9.5, -2.5, 9.5, 12.0, 9.5, 10.5, { mat: 'awningRed' }),
      // Ground window
      slab(2.0, 9.0, 9.5, 11.5, 3.0, 4.0, { mat: 'curbStone' }),
      slab(2.5, 8.5, 8.5, 9.5, 4.0, 9.5, { mat: 'warmGlow' }),
      slab(5.0, 6.0, 9.0, 10.0, 4.0, 9.5, { mat: 'woodDark' }),
      // Upper windows + awningRed shutters + flower box
      slab(-9.5, -2.5, 9.5, 11.5, 13.0, 14.0, { mat: 'curbStone' }),
      slab(-9.0, -3.0, 8.5, 9.5, 14.0, 19.5, { mat: 'glass' }),
      slab(-11.0, -9.0, 9.5, 10.5, 14.0, 19.5, { mat: 'awningRed' }),
      slab(-3.0, -1.0, 9.5, 10.5, 14.0, 19.5, { mat: 'awningRed' }),
      slab(2.5, 9.5, 9.5, 11.5, 13.0, 14.0, { mat: 'curbStone' }),
      slab(3.0, 9.0, 8.5, 9.5, 14.0, 17.0, { mat: 'warmGlow' }),
      slab(3.0, 9.0, 8.5, 9.5, 17.0, 19.5, { mat: 'glass' }),
      slab(1.0, 3.0, 9.5, 10.5, 14.0, 19.5, { mat: 'awningRed' }),
      slab(9.0, 11.0, 9.5, 10.5, 14.0, 19.5, { mat: 'awningRed' }),
      makeWindowBox(6.0, 11.0, 14.0, 2.5, '+Y'),
      // Rear details
      slab(3.5, 8.5, -9.5, -8.5, 1.0, 9.5, { mat: 'woodDark' }),
      slab(-9.0, -3.0, -9.5, -8.5, 14.0, 19.5, { mat: 'glass' }),
      slab(3.0, 9.0, -9.5, -8.5, 14.0, 19.5, { mat: 'glass' }),
      // Side details
      slab(11.5, 12.5, -3.0, 3.0, 14.0, 19.5, { mat: 'glass' }),
      slab(-12.5, -11.5, -3.0, 3.0, 14.0, 19.5, { mat: 'glass' }),
    ],
    'hard',
  );

  b.place(b.definePart('townhouseShell', 'stucco', shell));
  b.place(b.definePart('townhouseRoof', 'asphalt', sdf.union([gableFill, roofPainted, ridgeCap, chimney], 'hard')));
  b.place(b.definePart('townhouseDetails', 'woodDark', details));
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 3. Low Sunlit Plaza Fountain (radius ≈ 9.0, Z ∈ [0, 10.5])
// ---------------------------------------------------------------------------

export function buildTownFountain(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);

  const outerRim = sdf.subtract(
    cylZ(0, 0, -0.01, 3.0, 9.0, 'curbStone'),
    cylZ(0, 0, 1.5, 3.5, 7.2),
    { blend: 'hard', cutMat: 'sidewalk' },
  );
  const rimLip = sdf.subtract(
    cylZ(0, 0, 2.5, 3.5, 9.5, 'cream'),
    cylZ(0, 0, 2.0, 4.0, 7.0),
    { blend: 'hard' },
  );
  const waterDisc = cylZ(0, 0, 1.5, 2.5, 7.3, 'glass');

  const pedestal = sdf.revolve(
    [
      [0, 1.5],
      [2.6, 1.5],
      [2.2, 3.0],
      [1.4, 4.5],
      [1.4, 6.0],
      [3.8, 6.5],
      [4.2, 7.5],
      [3.4, 7.5],
      [2.2, 6.8],
      [0.8, 7.2],
      [0.8, 9.2],
      [0, 9.6],
    ],
    { mat: 'curbStone' },
  );
  const upperWater = cylZ(0, 0, 7.0, 7.6, 3.4, 'glass');
  const spoutGlow = sdf.transform(sdf.ellipsoid([1.1, 1.1, 1.1], 'chrome'), { pos: [0, 0, 9.5] });

  b.place(b.definePart('fountainStone', 'curbStone', sdf.union([outerRim, rimLip, pedestal], 'hard')));
  b.place(b.definePart('fountainWater', 'glass', sdf.union([waterDisc, upperWater, spoutGlow], 'hard')));
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 4. Low Stone-Curbed Garden Hedge Planter (X ∈ [-9, 9], Y ∈ [-3, 3], Z ∈ [0, 7.5])
// ---------------------------------------------------------------------------

export function buildGardenHedge(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);

  const curb = slab(-9.0, 9.0, -3.0, 3.0, -0.01, 2.0, { chamfer: 0.5, mat: 'curbStone' });
  const soil = slab(-8.0, 8.0, -2.0, 2.0, 1.5, 2.5, { mat: 'woodDark' });
  const bushMass = sdf.union(
    [
      sdf.transform(sdf.ellipsoid([4.0, 2.5, 3.0], 'foliage'), { pos: [-5.0, 0.0, 4.5] }),
      sdf.transform(sdf.ellipsoid([4.2, 2.6, 3.2], 'foliage'), { pos: [0.0, 0.0, 4.8] }),
      sdf.transform(sdf.ellipsoid([4.0, 2.5, 3.0], 'foliage'), { pos: [5.0, 0.0, 4.5] }),
      sdf.transform(sdf.ellipsoid(0.65, 'awningRed'), { pos: [-4.5, 2.0, 5.2] }),
      sdf.transform(sdf.ellipsoid(0.65, 'warmGlow'), { pos: [-0.8, 2.1, 5.5] }),
      sdf.transform(sdf.ellipsoid(0.65, 'awningRed'), { pos: [4.2, 2.0, 5.1] }),
    ],
    { smooth: 0.45 },
  );

  b.place(b.definePart('hedgeCurb', 'curbStone', sdf.union([curb, soil], 'hard')));
  b.place(b.definePart('hedgeFoliage', 'foliage', bushMass));
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}
