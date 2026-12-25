/**
 * Benchmark v2 — Layer 2: Complex Foundational Structural "Plaster Studies"
 * (`docs/research/19-benchmark-v2-engine-eval.md`).
 *
 * Bridges the gap between bare geometric primitives (cube/sphere) and busy decorated props:
 * four pure, minimal-palette (14 opaque colors <= 14) sculptural architectural studies built
 * 100% in continuous `sdf.*` (`+X right, +Y front, +Z up, z = 0 ground`).
 *
 * Exported studies:
 *   1. buildPlasterArchBlock()      — 45° octagonal/diamond stepped plinth, FACE_SNAP block,
 *                                     deep recessed arched doorway, flank window recesses with
 *                                     protruding lintel/sill & cornice molding, cantilevered
 *                                     dual-slope (1:2 & 1:4) pitched roof.
 *   2. buildPlasterArchCylinders()  — Semicircular daylight archway portal, intersecting thick
 *                                     vertical drum + horizontal side cylinder, protruding collar
 *                                     rings, deeply recessed circular top basin mouth.
 *   3. buildPlasterLayeredScaffold()— 3 staggered cantilevered decks (z=2, 14, 26), staggered
 *                                     >= 3x3 columns separated by >= 9 voxels of air, 2 diagonal
 *                                     metal cross-bracing struts, open mid-bay cavity.
 *   4. buildPlasterCurvedCompound() — Smooth smin-merged triple-dome sculpture, razor-sharp
 *                                     planar bevel cut (accentDark), oblique 30° saddle canopy
 *                                     with 4.0-voxel intrinsic refCurve stripes.
 */

import { createMaterialPalette } from '../../packages/core/src';
import { createSceneBuilder, sdf } from '../../packages/core/src';
import type { AuthoredVolumeIR, Vec2 } from '../../packages/core/src';
import type { BenchmarkAssetSpec } from './types';

/**
 * Minimal sculptural plaster-study palette (exactly 14 opaque colors <= 14).
 *
 * Pole-sharing strategy preserves full 4-tier cold-to-warm hue shifting on every material:
 *   - `#1f2436`: background (Y = 36.6)
 *   - `#131724`: shared groundShadow & outline.shadow pole (Y = 22.1)
 *   - `plaster`     (MATTE): ['#423747', '#735e69', '#ab8f84', '#e0c6ad'] (Y: 60.1 / 101.5 / 150.1 / 202.9)
 *   - `accentLight` (MATTE): ['#735e69', '#ab8f84', '#e0c6ad', '#faf0dc'] (Y: 101.5 / 150.1 / 202.9 / 240.9)
 *   - `accentDark`  (MATTE): ['#282c3d', '#783c44', '#ad554b', '#dc8666'] (Y: 45.4 / 78.9 / 110.9 / 156.1)
 *   - `metal`       (METAL): ['#282c3d', '#495269', '#7c889e', '#c6d4e3'] (Y: 45.4 / 81.9 / 134.9 / 209.6)
 */
export const PLASTER_STUDY_PALETTE = createMaterialPalette(
  'pixmint-bench-plaster-studies-v1',
  [
    {
      name: 'plaster',
      finish: 'MATTE',
      tiers: ['#423747', '#735e69', '#ab8f84', '#e0c6ad'],
      outline: { lit: '#423747', shadow: '#131724' },
    },
    {
      name: 'accentDark',
      finish: 'MATTE',
      tiers: ['#282c3d', '#783c44', '#ad554b', '#dc8666'],
      outline: { lit: '#282c3d', shadow: '#131724' },
    },
    {
      name: 'accentLight',
      finish: 'MATTE',
      tiers: ['#735e69', '#ab8f84', '#e0c6ad', '#faf0dc'],
      outline: { lit: '#735e69', shadow: '#131724' },
    },
    {
      name: 'metal',
      finish: 'METAL',
      tiers: ['#282c3d', '#495269', '#7c889e', '#c6d4e3'],
      outline: { lit: '#282c3d', shadow: '#131724' },
    },
  ],
  {
    backgroundHex: '#1f2436',
    groundShadowHex: '#131724',
  },
);

// ---------------------------------------------------------------------------
// Internal Geometry Helpers
// ---------------------------------------------------------------------------

function makeBarrelArch(
  innerR: number,
  outerR: number,
  segments: number,
  halfSpanAngle = Math.PI * 0.42,
): { poly: Vec2[]; refCurve: Vec2[] } {
  const outer: Vec2[] = [];
  const inner: Vec2[] = [];
  const refCurve: Vec2[] = [];
  const midR = (innerR + outerR) * 0.5;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const a = Math.PI * 0.5 + halfSpanAngle - t * (halfSpanAngle * 2);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    outer.push([ca * outerR, sa * outerR]);
    inner.push([ca * innerR, sa * innerR]);
    refCurve.push([ca * midR, sa * midR]);
  }
  inner.reverse();
  return { poly: [...outer, ...inner], refCurve };
}

function makeOctagonalTier(
  squareSpan: number,
  diagSpan: number,
  zCenter: number,
  height: number,
  mat: string,
) {
  return sdf.intersect(
    sdf.transform(sdf.box([squareSpan, squareSpan, height], { mat }), { pos: [0, 0, zCenter] }),
    sdf.transform(sdf.box([diagSpan, diagSpan, height + 0.4], { mat }), {
      pos: [0, 0, zCenter],
      rot: { yaw: Math.PI / 4 },
    }),
    'hard',
  );
}

// ---------------------------------------------------------------------------
// 1. Plaster Arch Block (~37×37×39)
// ---------------------------------------------------------------------------

export function buildPlasterArchBlock(): AuthoredVolumeIR {
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);

  // 3 stepped 45° octagonal/diamond plinth tiers (z = 0..5, uniform plaster tests step AO snow)
  const plinthTier0 = makeOctagonalTier(35.8, 34.4, 0.5, 2.0, 'plaster');
  const plinthTier1 = makeOctagonalTier(31.0, 31.0, 2.5, 2.0, 'plaster');
  const plinthTier2 = makeOctagonalTier(26.2, 27.6, 4.5, 2.0, 'plaster');
  const plinth = sdf.union([plinthTier0, plinthTier1, plinthTier2], 'hard');

  // Main sharp FACE_SNAP building block (19x19 footprint, z = 6..25)
  const mainBlock = sdf.boxBounds([-9, -9, 6], [9, 9, 25], { mat: 'plaster' });

  // Ground water-table collar + upper cornice molding under roof eave (accentDark)
  const waterTable = sdf.boxBounds([-10, -10, 6], [10, 10, 7], { mat: 'accentDark' });
  const cornice = sdf.transform(sdf.box([21.6, 21.6, 2.0], { mat: 'accentDark' }), {
    pos: [0, 0, 25.2],
  });

  // Front (+Y) protruding arch doorway surround (accentDark) — subtracted by cavity below
  const doorJambs = sdf.mirror(
    sdf.transform(sdf.box([2.2, 2.2, 8.6], { mat: 'accentDark' }), { pos: [5.4, 9.6, 10.2] }),
    'X',
    0,
  );
  const doorArchRing = sdf.intersect(
    sdf.transform(sdf.cylinder(2.2, 6.5, 6.5, { axis: 'Y', mat: 'accentDark' }), {
      pos: [0, 9.6, 14.0],
    }),
    sdf.plane([0, 0, -1], -13.9, 'accentDark'),
    'hard',
  );

  // Flank (-X/+X) protruding horizontal window lintels & sills (accentDark, 2px tall, ~1.8px proud)
  const flankLintel = sdf.mirror(
    sdf.transform(sdf.box([3.0, 9.6, 2.0], { mat: 'accentDark' }), { pos: [9.5, 0, 20.4] }),
    'X',
    0,
  );
  const flankSill = sdf.mirror(
    sdf.transform(sdf.box([3.0, 9.6, 2.0], { mat: 'accentDark' }), { pos: [9.5, 0, 12.6] }),
    'X',
    0,
  );

  // Rear (-Y) matching horizontal window lintel & sill so 145°/225° views read cleanly
  const rearLintel = sdf.transform(sdf.box([9.6, 3.0, 2.0], { mat: 'accentDark' }), {
    pos: [0, -9.5, 20.4],
  });
  const rearSill = sdf.transform(sdf.box([9.6, 3.0, 2.0], { mat: 'accentDark' }), {
    pos: [0, -9.5, 12.6],
  });

  // Cantilevered dual-slope pitched roof via exact sdf.plane intersections:
  //   Ridge at x = -2.0, z = 36.5
  //   -X steep slope = 1:2 (dz/dx = +0.5 -> normal [-1, 0, 2])
  //   +X gentle slope = 1:4 (dz/dx = -0.25 -> normal [1, 0, 4])
  const invSteep = 1 / Math.hypot(1, 0, 2);
  const invGentle = 1 / Math.hypot(1, 0, 4);
  const topSteep = sdf.plane([-1, 0, 2], 75.0 * invSteep, 'plaster');
  const topGentle = sdf.plane([1, 0, 4], 144.0 * invGentle, 'plaster');
  const soffitSteep = sdf.plane([-1, 0, 2], 68.6 * invSteep, 'plaster');
  const soffitGentle = sdf.plane([1, 0, 4], 131.2 * invGentle, 'plaster');

  const gableAttic = sdf.intersect(
    sdf.intersect(sdf.boxBounds([-9, -9, 25], [9, 9, 37], { mat: 'plaster' }), topSteep, 'hard'),
    topGentle,
    'hard',
  );
  const roofEnvelope = sdf.intersect(
    sdf.intersect(sdf.boxBounds([-14, -13, 26], [14, 13, 38], { mat: 'plaster' }), topSteep, 'hard'),
    topGentle,
    'hard',
  );
  const roofSlab = sdf.subtract(
    roofEnvelope,
    sdf.intersect(soffitSteep, soffitGentle, 'hard'),
    { blend: 'hard' },
  );
  const ridgeCap = sdf.transform(sdf.box([2.2, 27.6, 2.0], { mat: 'metal' }), {
    pos: [-2.0, 0, 36.6],
  });

  const plinthPart = b.definePart('plasterPlinth', 'plaster', plinth);

  const wallStructure = sdf.union(
    [
      mainBlock,
      waterTable,
      cornice,
      doorJambs,
      doorArchRing,
      flankLintel,
      flankSill,
      rearLintel,
      rearSill,
    ],
    'hard',
  );

  // Carve deeply recessed front arched doorway (6 voxels deep: y = 4..9), flank & rear window bays
  const doorRectCut = sdf.boxBounds([-4, 4, 6], [4, 12, 14]);
  const doorArchCut = sdf.transform(sdf.cylinder(8.4, 4.5, 4.5, { axis: 'Y' }), {
    pos: [0, 8.0, 14.0],
  });
  const flankWindowCuts = sdf.mirror(
    sdf.transform(sdf.box([3.8, 6.6, 5.8]), { pos: [8.4, 0, 16.5] }),
    'X',
    0,
  );
  const rearWindowCut = sdf.transform(sdf.box([6.6, 3.8, 5.8]), { pos: [0, -8.4, 16.5] });

  const carvedWalls = sdf.subtract(
    wallStructure,
    sdf.union([doorRectCut, doorArchCut, flankWindowCuts, rearWindowCut], 'hard'),
    { blend: 'hard' },
  );
  const wallsPart = b.definePart('plasterWalls', 'plaster', carvedWalls);

  const roofPart = b.definePart(
    'plasterRoof',
    'plaster',
    sdf.union([gableAttic, roofSlab, ridgeCap], 'hard'),
  );

  b.place(plinthPart);
  b.place(wallsPart);
  b.place(roofPart);
  b.declareCavity({
    name: 'doorwayRecess',
    region: { minX: -4, maxX: 4, minY: 5, maxY: 9, minZ: 7, maxZ: 17 },
    openingFace: '+Y',
    minOpenFraction: 0.45,
  });
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 2. Plaster Arch & Intersecting Cylinders (~35×23×36)
// ---------------------------------------------------------------------------

export function buildPlasterArchCylinders(): AuthoredVolumeIR {
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);

  // Semicircular arched bridge piers + stepped feet (inner opening width = 12 voxels)
  const pierBodies = sdf.mirror(
    sdf.union(
      [
        sdf.boxBounds([6, -7, 0], [12, 7, 9], { mat: 'plaster' }),
        sdf.boxBounds([5.5, -8, 0], [13.2, 8, 2], { mat: 'plaster' }),
      ],
      'hard',
    ),
    'X',
    0,
  );
  const archSpan = sdf.intersect(
    sdf.transform(sdf.cylinder(15.0, 11.8, 11.8, { axis: 'Y', mat: 'plaster' }), {
      pos: [0, 0, 6.0],
    }),
    sdf.plane([0, 0, -1], -5.9, 'plaster'),
    'hard',
  );
  const archBridge = sdf.union([pierBodies, archSpan], 'hard');

  // Thick vertical drum cylinder rising cleanly above arch crown (r = 8.6, z = 13.5..34.8)
  const verticalDrum = sdf.transform(
    sdf.cylinder(21.4, 8.6, 8.6, { axis: 'Z', mat: 'plaster' }),
    { pos: [0, 0, 24.2] },
  );

  // Intersecting horizontal side cylinder conduit (r = 4.4, extends asymmetrically x = -14..16.5)
  // Seated at z = 24.8 so the upper metal collar ring reads cleanly all the way around.
  const sideCylinder = sdf.transform(
    sdf.cylinder(30.5, 4.2, 4.2, { axis: 'X', mat: 'plaster' }),
    { pos: [1.25, 0, 24.8] },
  );

  // Protruding circular collar rings wrapping the drum (accentDark lower, metal upper) + side nozzle rings
  const drumCollarLow = sdf.revolve(
    [
      [7.4, 17.6],
      [10.2, 17.6],
      [10.2, 19.8],
      [7.4, 19.8],
    ],
    { mat: 'accentDark' },
  );
  const drumCollarHigh = sdf.revolve(
    [
      [7.4, 30.8],
      [10.2, 30.8],
      [10.2, 32.9],
      [7.4, 32.9],
    ],
    { mat: 'metal' },
  );
  const nozzleRingEast = sdf.transform(
    sdf.cylinder(2.2, 5.5, 5.5, { axis: 'X', mat: 'accentDark' }),
    { pos: [14.5, 0, 24.8] },
  );
  const nozzleRingWest = sdf.transform(
    sdf.cylinder(2.2, 5.5, 5.5, { axis: 'X', mat: 'metal' }),
    { pos: [-12.2, 0, 24.8] },
  );

  const combined = sdf.union(
    [archBridge, verticalDrum, sideCylinder, drumCollarLow, drumCollarHigh, nozzleRingEast, nozzleRingWest],
    'hard',
  );

  // Subtract open daylight semicircular arch portal (r = 6.0, springing z = 6.0, crown z = 12.0)
  // AND deeply recessed circular top basin mouth (r = 5.9, z = 29.0..36.0)
  const archPortalCut = sdf.union(
    [
      sdf.boxBounds([-6, -9, -1], [6, 9, 6]),
      sdf.transform(sdf.cylinder(18.0, 6.0, 6.0, { axis: 'Y' }), { pos: [0, 0, 6.0] }),
    ],
    'hard',
  );
  const topBasinCut = sdf.transform(sdf.cylinder(8.2, 5.9, 5.9, { axis: 'Z' }), {
    pos: [0, 0, 33.4],
  });
  // Slight circular recess bore into the +X horizontal nozzle end (leaves thick curved lip)
  const nozzleBoreEast = sdf.transform(sdf.cylinder(3.4, 2.5, 2.5, { axis: 'X' }), {
    pos: [15.4, 0, 24.8],
  });

  const sculpted = sdf.subtract(
    combined,
    sdf.union([archPortalCut, topBasinCut, nozzleBoreEast], 'hard'),
    { blend: 'hard' },
  );

  const part = b.definePart('archCylinders', 'plaster', sculpted);
  b.place(part);
  b.declareCavity({
    name: 'archPortal',
    region: { minX: -5, maxX: 5, minY: -6, maxY: 6, minZ: 1, maxZ: 11 },
    openingFace: '+Y',
    minOpenFraction: 0.55,
  });
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 3. Plaster Layered Scaffold (~31×31×35)
// ---------------------------------------------------------------------------

function makeDeckWithEdgeBeam(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  zBot: number,
  height: number,
) {
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const w = maxX - minX;
  const l = maxY - minY;
  const deck = sdf.boxBounds([minX, minY, zBot], [maxX, maxY, zBot + height], { mat: 'plaster' });
  // Full 1.0-voxel proud terracotta fascia beam wrapping each deck edge for unmistakable layering
  const rimOuter = sdf.transform(sdf.box([w + 2.0, l + 2.0, height - 0.2], { mat: 'accentDark' }), {
    pos: [cx, cy, zBot + (height - 0.2) * 0.5],
  });
  const rimHollow = sdf.transform(sdf.box([w - 1.2, l - 1.2, height + 1.2]), {
    pos: [cx, cy, zBot + height * 0.5],
  });
  const edgeBeam = sdf.subtract(rimOuter, rimHollow, { blend: 'hard' });
  return sdf.union([deck, edgeBeam], 'hard');
}

export function buildPlasterLayeredScaffold(): AuthoredVolumeIR {
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);

  // 5 staggered vertical pillars (>= 3x3 cross-section, >= 9 voxels open air between every pair)
  const makePillar = (px: number, py: number, topZ: number, withCap: boolean) => {
    const shaft = sdf.transform(sdf.box([3.2, 3.2, topZ + 0.5], { mat: 'plaster' }), {
      pos: [px, py, (topZ - 0.5) * 0.5],
    });
    const footing = sdf.transform(sdf.box([5.2, 5.2, 2.0], { mat: 'plaster' }), {
      pos: [px, py, 0.5],
    });
    if (!withCap) return sdf.union([footing, shaft], 'hard');
    const cap = sdf.transform(sdf.box([4.8, 4.8, 2.0], { mat: 'accentDark' }), {
      pos: [px, py, topZ],
    });
    return sdf.union([footing, shaft, cap], 'hard');
  };

  const pillarSW = makePillar(-11, -11, 33.5, true);
  const pillarSE = makePillar(10, -9, 29.1, false);
  const pillarNW = makePillar(-9, 10, 22.5, true);
  const pillarNE = makePillar(11, 11, 31.5, true);
  const pillarMid = makePillar(-2, -2, 28.5, false);

  // 3 staggered cantilevered platforms at z = 2, 14, 26 (plaster deck + accentDark perimeter beam)
  const lowDeck = makeDeckWithEdgeBeam(-13.2, 13.2, -13.2, 13.2, 2.0, 2.4);
  const midDeck = makeDeckWithEdgeBeam(-14.6, 2.6, -5.0, 14.0, 14.0, 2.6);
  const highDeck = makeDeckWithEdgeBeam(-5.0, 14.6, -13.6, 3.4, 26.0, 2.6);
  // High cantilevered spur beam tying NE foreground pillar into the high platform
  const highSpurTie = sdf.transform(sdf.box([3.4, 11.4, 2.4], { mat: 'accentDark' }), {
    pos: [11.0, 6.2, 27.2],
  });
  // Secondary tie beam linking SW tall mast solidly to the high platform corner
  const swTieBeam = sdf.transform(sdf.box([9.0, 3.2, 2.4], { mat: 'accentDark' }), {
    pos: [-7.0, -11.0, 27.2],
  });

  // 2 chunky diagonal cross-bracing struts (sdf.sweep, radius 1.65 >= 1.6, metal)
  // StrutBack spans back (-Y) bay; StrutEast rises toward foreground NE so it cuts cleanly across
  // the open east bay at yaw = 20° / 38° while leaving the +Y front mid-bay wide open!
  const strutBack = sdf.sweep(
    [
      [-11.0, -11.0, 4.5],
      [-0.5, -10.0, 15.2],
      [10.0, -9.0, 26.0],
    ],
    [1.65, 1.65, 1.65],
    { smooth: 0.35, mat: 'metal' },
  );
  const strutEast = sdf.sweep(
    [
      [10.0, -9.0, 4.5],
      [10.5, 1.0, 15.5],
      [11.0, 11.0, 26.5],
    ],
    [1.65, 1.65, 1.65],
    { smooth: 0.35, mat: 'metal' },
  );

  const scaffold = sdf.union(
    [
      pillarSW,
      pillarSE,
      pillarNW,
      pillarNE,
      pillarMid,
      lowDeck,
      midDeck,
      highDeck,
      highSpurTie,
      swTieBeam,
      strutBack,
      strutEast,
    ],
    'hard',
  );

  const part = b.definePart('layeredScaffold', 'plaster', scaffold);
  b.place(part);
  b.declareCavity({
    name: 'scaffoldMidBay',
    region: { minX: -5, maxX: 8, minY: 0, maxY: 11, minZ: 5, maxZ: 13 },
    openingFace: '+Y',
    minOpenFraction: 0.55,
  });
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 4. Plaster Curved Compound (~36×36×33)
// ---------------------------------------------------------------------------

export function buildPlasterCurvedCompound(): AuthoredVolumeIR {
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);

  // Grounded circular pedestal with forged-metal rim collar
  const baseDisc = sdf.transform(
    sdf.cylinder(3.0, 13.8, 12.8, { radius: 0.6, mat: 'plaster' }),
    { pos: [0, 0, 1.0] },
  );
  const baseMetalRing = sdf.revolve(
    [
      [12.2, 0.2],
      [14.2, 0.2],
      [14.2, 2.2],
      [12.2, 2.2],
    ],
    { mat: 'metal' },
  );

  // Smooth organic smin-merged triple-dome sculpture (plaster)
  const mainDome = sdf.transform(sdf.ellipsoid([10.8, 10.6, 11.2], 'plaster'), {
    pos: [-1.8, -1.0, 12.2],
  });
  const upperDome = sdf.transform(sdf.ellipsoid([7.8, 7.6, 7.6], 'plaster'), {
    pos: [5.4, -4.4, 21.2],
  });
  const frontLobe = sdf.transform(sdf.ellipsoid([6.0, 5.8, 5.8], 'plaster'), {
    pos: [-8.2, 4.8, 7.4],
  });
  const organicMass = sdf.union([mainDome, upperDome, frontLobe], { smooth: 2.8 });

  // Clean sunlit planar bevel slice off the +X/+Y/+Z shoulder (accentDark cutMat).
  // Normal n ≈ (0.58, 0.58, 0.57) faces upper-front-right (n·L > 0) so the crisp flat
  // terracotta bevel plane sweeps across both smin-merged domes with zero scoop rim.
  const bevelCutter = sdf.transform(sdf.box([20.0, 34.0, 34.0]), {
    pos: [11.0, 5.0, 24.9],
    rot: { yaw: Math.PI / 4, roll: -0.61 },
  });
  const cutOrganic = sdf.subtract(organicMass, bevelCutter, {
    blend: 'hard',
    cutMat: 'accentDark',
  });

  // Oblique 30° arched saddle canopy draped gracefully over the left/front shoulder with
  // 4.0-voxel intrinsic refCurve stripes (accentDark & accentLight)
  const { poly, refCurve } = makeBarrelArch(8.6, 11.8, 28, Math.PI * 0.45);
  const archShell = sdf.extrude(poly, 14.5, {
    axis: 'Y',
    refCurve,
    mat: 'accentDark',
  });
  const stripedArch = sdf.paint(archShell, {
    kind: 'stripes',
    coord: 'u',
    width: 4.0,
    mats: ['accentDark', 'accentLight'],
    phase: 0.25,
  });
  const saddleCanopy = sdf.transform(stripedArch, {
    pos: [-3.8, 1.4, 15.8],
    rot: { yaw: Math.PI / 6, pitch: -0.08 },
  });

  const compound = sdf.union([baseDisc, baseMetalRing, cutOrganic, saddleCanopy], 'hard');
  const part = b.definePart('curvedCompound', 'plaster', compound);
  b.place(part);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Clean Plaster Study Registry (for `src/bench/cases.ts`)
// ---------------------------------------------------------------------------

export const PLASTER_STUDY_SPECS: readonly BenchmarkAssetSpec[] = [
  {
    id: 'plaster-arch-block',
    family: 'plaster-architecture',
    split: 'dev-core',
    build: buildPlasterArchBlock,
    expectedCavities: ['doorwayRecess'],
    maxAxis: 44,
  },
  {
    id: 'plaster-arch-cylinders',
    family: 'plaster-curved-arches',
    split: 'dev-core',
    build: buildPlasterArchCylinders,
    expectedCavities: ['archPortal'],
    maxAxis: 42,
  },
  {
    id: 'plaster-layered-scaffold',
    family: 'plaster-depth-layers',
    split: 'dev-core',
    build: buildPlasterLayeredScaffold,
    expectedCavities: ['scaffoldMidBay'],
    maxAxis: 42,
  },
  {
    id: 'plaster-curved-compound',
    family: 'plaster-soft-hard-stripes',
    split: 'dev-core',
    build: buildPlasterCurvedCompound,
    maxAxis: 40,
  },
];
