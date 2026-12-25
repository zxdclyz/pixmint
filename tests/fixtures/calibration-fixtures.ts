/**
 * Canonical 6-Piece Pure-Plaster Lighting & Shading Calibration Card
 * (`docs/research/21-council-physical-lighting-calibration-card.md` §5).
 *
 * Six independently rendered `PLASTER_STUDY_PALETTE` geometric fixtures built 100% in
 * continuous `sdf.*` (`+X right, +Y front, +Z up, z = 0 ground`). Decorative clutter is
 * stripped so lighting, shadows, and visibility stay unobstructed; semantic part names
 * let region-masked assertions query each surface cleanly.
 *
 * Exported pieces:
 *   1. buildCalExposureCube()       — sharp 14³ FACE_SNAP cube (+ optional material)
 *   2. buildCalShaderSphere()       — isolated smooth r=9.5 plaster sphere
 *   3. buildCalCornellAlcove()      — 24×24×22 Mini Cornell L-alcove + r=6 sphere
 *   4. buildCalStairsAndRamps()     — 45° diamond pyramid + 1:2 / 1:4 plaster ramps
 *   5. buildCalGalleryBeams()       — 1px beam ladder + 6-voxel overhang gallery
 *   6. buildCalBasinHoopNozzle()    — banded drum, deep top basin, hollow +X nozzle
 *
 * Isolated oracle helpers (not in the 6-spec registry):
 *   buildCalMaterialSwatches(), buildCalDiamondPyramid(), buildCalSlopeRamp(2|4|8),
 *   buildCalOverhangCell(1|3|6).
 */

import { createSceneBuilder, sdf } from '../../packages/core/src';
import type { SdfNode } from '../../packages/core/src';
import type { AuthoredVolumeIR } from '../../packages/core/src';
import type { BenchmarkAssetSpec } from './types';
import { PLASTER_STUDY_PALETTE } from './bench-plaster-studies';

export type CalCubeMat = 'plaster' | 'accentDark' | 'accentLight' | 'metal';

const CUBE_MATS: readonly CalCubeMat[] = ['plaster', 'accentDark', 'accentLight', 'metal'];

function assertCubeMat(mat: string): asserts mat is CalCubeMat {
  if (!CUBE_MATS.includes(mat as CalCubeMat)) {
    throw new Error(`buildCalExposureCube: mat must be plaster|accentDark|accentLight|metal, got "${mat}"`);
  }
}

// ---------------------------------------------------------------------------
// Internal Geometry Helpers
// ---------------------------------------------------------------------------

/**
 * Exact 7-tier 45° diamond stepped pyramid: voxel (x, y, z) occupied iff
 * `|x| + |y| <= 9 - z` for `z = 0..6`. Built from axis-aligned row boxes so every
 * exposed tread / riser stays FACE_SNAP. Non-top tread count = 156.
 */
function makeDiamondPyramidNode(mat: CalCubeMat = 'plaster'): SdfNode {
  const rows: SdfNode[] = [];
  for (let z = 0; z <= 6; z++) {
    const radius = 9 - z;
    for (let y = -radius; y <= radius; y++) {
      const xSpan = radius - Math.abs(y);
      rows.push(sdf.boxBounds([-xSpan, y, z], [xSpan, y, z], { mat }));
    }
  }
  return sdf.union(rows, 'hard');
}

/** Smooth plaster 1:N ramp matching the analytical slope-oracle plane constants. */
function makeSlopeRampNode(ratio: 2 | 4 | 8, mat: CalCubeMat = 'plaster'): SdfNode {
  const topZ = ratio === 8 ? 24 : 16;
  const planeConst = ratio === 2 ? 27.5 : ratio === 4 ? 43.5 : 91.5;
  const invLen = 1 / Math.hypot(ratio, 0, 1);
  const slopedPlane = sdf.plane([ratio, 0, 1], planeConst * invLen, mat);
  const boxVol = sdf.boxBounds([0, 0, 0], [14, 12, topZ], { mat });
  return sdf.intersect(boxVol, slopedPlane, 'hard');
}

/**
 * Isolated 17-wide plaster wall `[-8,0,0]..[8,1,12]` plus roof slab
 * `[-8,2,12]..[8,1+depth,13]`. Roof meets the wall top along y=1|2 so the cell
 * stays a single 6-connected volume for depth = 1, 3, 6.
 */
function makeOverhangCellNode(depth: 1 | 3 | 6, mat: CalCubeMat = 'plaster'): SdfNode {
  const wall = sdf.boxBounds([-8, 0, 0], [8, 1, 12], { mat });
  const roof = sdf.boxBounds([-8, 2, 12], [8, 1 + depth, 13], { mat });
  return sdf.union([wall, roof], 'hard');
}

/** Pure-plaster beam-wall: 4-voxel wall + three 1-voxel horizontal beams. */
function makeBeamLadderNode(mat: CalCubeMat = 'plaster'): SdfNode {
  const wall = sdf.boxBounds([0, 0, 0], [3, 19, 17], { mat });
  const beamLow = sdf.boxBounds([4, 0, 4], [4, 19, 5], { mat });
  const beamMid = sdf.boxBounds([4, 0, 10], [4, 19, 11], { mat });
  const beamTop = sdf.boxBounds([4, 0, 16], [4, 19, 17], { mat });
  return sdf.union([wall, beamLow, beamMid, beamTop], 'hard');
}

// ---------------------------------------------------------------------------
// 1. Exposure Cube (14³ FACE_SNAP) + 4-ramp material swatches
// ---------------------------------------------------------------------------

export function buildCalExposureCube(mat: CalCubeMat = 'plaster'): AuthoredVolumeIR {
  assertCubeMat(mat);
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);
  const cube = b.definePart(
    'exposureCube',
    mat,
    sdf.boxBounds([0, 0, 0], [13, 13, 13], { mat }),
  );
  b.place(cube);
  b.setGameplayAnchor([6.5, 6.5, 0]);
  return b.compile();
}

/**
 * Four identical sharp 8³ cubes (`plaster`, `accentDark`, `accentLight`, `metal`)
 * seated on a thin plaster plinth for cross-material tier-coherence checks.
 */
export function buildCalMaterialSwatches(): AuthoredVolumeIR {
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);
  const plinth = b.definePart(
    'swatchPlinth',
    'plaster',
    sdf.boxBounds([0, 0, 0], [37, 7, 0], { mat: 'plaster' }),
  );
  const plaster = b.definePart(
    'swatchPlaster',
    'plaster',
    sdf.boxBounds([0, 0, 1], [7, 7, 8], { mat: 'plaster' }),
  );
  const accentDark = b.definePart(
    'swatchAccentDark',
    'accentDark',
    sdf.boxBounds([10, 0, 1], [17, 7, 8], { mat: 'accentDark' }),
  );
  const accentLight = b.definePart(
    'swatchAccentLight',
    'accentLight',
    sdf.boxBounds([20, 0, 1], [27, 7, 8], { mat: 'accentLight' }),
  );
  const metal = b.definePart(
    'swatchMetal',
    'metal',
    sdf.boxBounds([30, 0, 1], [37, 7, 8], { mat: 'metal' }),
  );
  b.place(plinth);
  b.place(plaster);
  b.place(accentDark);
  b.place(accentLight);
  b.place(metal);
  b.setGameplayAnchor([18.5, 3.5, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 2. Shader Sphere (smooth r = 9.5)
// ---------------------------------------------------------------------------

export function buildCalShaderSphere(): AuthoredVolumeIR {
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);
  const sphere = b.definePart(
    'shaderSphere',
    'plaster',
    sdf.transform(sdf.ellipsoid(9.5, 'plaster'), { pos: [0, 0, 9.5] }),
  );
  b.place(sphere);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 3. Mini Cornell L-Alcove (24×24×22)
// ---------------------------------------------------------------------------

export function buildCalCornellAlcove(): AuthoredVolumeIR {
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);

  const floor = b.definePart(
    'alcoveFloor',
    'plaster',
    sdf.boxBounds([-12, -12, 0], [11, 11, 2], { mat: 'plaster' }),
  );
  const backWall = b.definePart(
    'alcoveBackWall',
    'plaster',
    sdf.boxBounds([-12, -12, 3], [11, -10, 21], { mat: 'plaster' }),
  );
  const sideWall = b.definePart(
    'alcoveSideWall',
    'plaster',
    sdf.boxBounds([-12, -9, 3], [-10, 11, 21], { mat: 'plaster' }),
  );
  const ceilingLip = b.definePart(
    'alcoveCeilingLip',
    'plaster',
    sdf.boxBounds([-12, -9, 19], [11, -6, 21], { mat: 'plaster' }),
  );
  // r = 6.0 sunk 0.5 into the floor slab (floor top face z = 2.5; sphere bottom z = 2.5).
  // Strict-interior occupancy drops the old d===0 graze at (2,2,3); z=8.5 restores a
  // 0.5-voxel contact so the alcove stays one 6-connected component with 0 dust.
  const sphere = b.definePart(
    'alcoveSphere',
    'plaster',
    sdf.transform(sdf.ellipsoid(6.0, 'plaster'), { pos: [2, 2, 8.5] }),
  );

  b.place(floor);
  b.place(backWall);
  b.place(sideWall);
  b.place(ceilingLip);
  b.place(sphere);
  b.declareCavity({
    name: 'alcoveInterior',
    region: { minX: -9, maxX: 10, minY: -9, maxY: 10, minZ: 3, maxZ: 18 },
    openingFace: '+Y',
    minOpenFraction: 0.65,
  });
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 4. Diamond Pyramid + Slope Ramps
// ---------------------------------------------------------------------------

export function buildCalDiamondPyramid(): AuthoredVolumeIR {
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);
  const pyramid = b.definePart('diamondPyramid', 'plaster', makeDiamondPyramidNode('plaster'));
  b.place(pyramid);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

export function buildCalSlopeRamp(ratio: 2 | 4 | 8): AuthoredVolumeIR {
  if (ratio !== 2 && ratio !== 4 && ratio !== 8) {
    throw new Error(`buildCalSlopeRamp: ratio must be 2 | 4 | 8, got ${String(ratio)}`);
  }
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);
  const ramp = b.definePart(
    `slopeRamp1to${ratio}`,
    'plaster',
    makeSlopeRampNode(ratio, 'plaster'),
  );
  b.place(ramp);
  b.setGameplayAnchor([5, 6, 0]);
  return b.compile();
}

/**
 * Combined display: 1:2 ramp (light / -X side), diamond pyramid, 1:4 ramp (+X),
 * separated by >= 2 voxels on a 1-voxel plaster base so yaw=38° test slopes stay
 * mutually unshadowed. Standalone builders remain available for isolated oracles.
 */
export function buildCalStairsAndRamps(): AuthoredVolumeIR {
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);

  // Layout (authored X):
  //   ramp 1:2  x = -40..-26   (width 15)
  //   gap       14 voxels
  //   pyramid   x = -9..9
  //   gap       14 voxels
  //   ramp 1:4  x = 24..38
  const ramp12 = sdf.transform(makeSlopeRampNode(2, 'plaster'), { pos: [-40, -6, 0] });
  const pyramid = makeDiamondPyramidNode('plaster');
  const ramp14 = sdf.transform(makeSlopeRampNode(4, 'plaster'), { pos: [24, -6, 0] });
  const base = sdf.boxBounds([-40, -9, 0], [38, 9, 0], { mat: 'plaster' });

  const basePart = b.definePart('stairsBase', 'plaster', base);
  const ramp12Part = b.definePart('slopeRamp1to2', 'plaster', ramp12);
  const pyramidPart = b.definePart('diamondPyramid', 'plaster', pyramid);
  const ramp14Part = b.definePart('slopeRamp1to4', 'plaster', ramp14);

  b.place(basePart);
  b.place(ramp12Part);
  b.place(pyramidPart);
  b.place(ramp14Part);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 5. Gallery Beams + Overhang Cells
// ---------------------------------------------------------------------------

export function buildCalOverhangCell(depth: 1 | 3 | 6): AuthoredVolumeIR {
  if (depth !== 1 && depth !== 3 && depth !== 6) {
    throw new Error(`buildCalOverhangCell: depth must be 1 | 3 | 6, got ${String(depth)}`);
  }
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);
  const cell = b.definePart(
    'overhangGallery',
    'plaster',
    makeOverhangCellNode(depth, 'plaster'),
  );
  b.place(cell);
  b.setGameplayAnchor([0, 1, 0]);
  return b.compile();
}

export function buildCalGalleryBeams(): AuthoredVolumeIR {
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);

  // Beam ladder on the -X side; 6-voxel overhang gallery on the +X side.
  // Thin base ties them into one 6-connected volume with a >= 2 voxel air gap.
  const base = sdf.boxBounds([-2, 0, 0], [28, 19, 0], { mat: 'plaster' });
  const beams = sdf.transform(makeBeamLadderNode('plaster'), { pos: [-2, 0, 1] });
  const gallery = sdf.transform(makeOverhangCellNode(6, 'plaster'), { pos: [20, 8, 1] });

  const basePart = b.definePart('galleryBase', 'plaster', base);
  const beamPart = b.definePart('beamLadder', 'plaster', beams);
  const galleryPart = b.definePart('overhangGallery', 'plaster', gallery);

  b.place(basePart);
  b.place(beamPart);
  b.place(galleryPart);
  b.setGameplayAnchor([13, 9.5, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 6. Basin + Hoop Collars + Hollow Nozzle
// ---------------------------------------------------------------------------

export function buildCalBasinHoopNozzle(): AuthoredVolumeIR {
  const b = createSceneBuilder(PLASTER_STUDY_PALETTE);

  // Vertical drum r = 8.5, z = 0..24.
  const drum = sdf.transform(
    sdf.cylinder(25.0, 8.5, 8.5, { axis: 'Z', mat: 'plaster' }),
    { pos: [0, 0, 12.0] },
  );

  // Protruding rounded collar rings (r = 9.7) at z = 6..7 (accentDark) and z = 15..16 (metal).
  const collarLow = sdf.transform(
    sdf.cylinder(2.0, 9.7, 9.7, { axis: 'Z', radius: 0.5, mat: 'accentDark' }),
    { pos: [0, 0, 6.5] },
  );
  const collarHigh = sdf.transform(
    sdf.cylinder(2.0, 9.7, 9.7, { axis: 'Z', radius: 0.5, mat: 'metal' }),
    { pos: [0, 0, 15.5] },
  );

  // Transverse +X nozzle: outer r = 4.0, x = 7..15, centered at (y=0, z=12).
  const nozzle = sdf.transform(
    sdf.cylinder(8.0, 4.0, 4.0, { axis: 'X', mat: 'plaster' }),
    { pos: [11.0, 0, 12.0] },
  );

  const solid = sdf.union([drum, collarLow, collarHigh, nozzle], 'hard');

  // Deep circular top basin: coaxial subtract r = 5.5, z = 17..25 (depth 7 into the drum).
  const basinCut = sdf.transform(
    sdf.cylinder(9.0, 5.5, 5.5, { axis: 'Z' }),
    { pos: [0, 0, 21.0] },
  );
  // Hollow nozzle bore r = 2.2, opening on +X; starts outside the drum wall.
  const nozzleBore = sdf.transform(
    sdf.cylinder(8.0, 2.2, 2.2, { axis: 'X' }),
    { pos: [13.0, 0, 12.0] },
  );

  const sculpted = sdf.subtract(solid, sdf.union([basinCut, nozzleBore], 'hard'), {
    blend: 'hard',
  });

  const part = b.definePart('bandedDrum', 'plaster', sculpted);
  b.place(part);
  b.declareCavity({
    name: 'topBasin',
    region: { minX: -4, maxX: 4, minY: -4, maxY: 4, minZ: 18, maxZ: 24 },
    openingFace: '+Z',
    minOpenFraction: 0.7,
  });
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Canonical 6-Piece Registry
// ---------------------------------------------------------------------------

export const CALIBRATION_CARD_SPECS: readonly BenchmarkAssetSpec[] = [
  {
    id: 'cal-exposure-cube',
    family: 'cal-exposure',
    split: 'dev-micro',
    build: () => buildCalExposureCube('plaster'),
    maxAxis: 16,
  },
  {
    id: 'cal-shader-sphere',
    family: 'cal-shader',
    split: 'dev-micro',
    build: buildCalShaderSphere,
    maxAxis: 22,
  },
  {
    id: 'cal-cornell-alcove',
    family: 'cal-cornell',
    split: 'dev-micro',
    build: buildCalCornellAlcove,
    expectedCavities: ['alcoveInterior'],
    maxAxis: 28,
  },
  {
    id: 'cal-stairs-ramps',
    family: 'cal-stairs',
    split: 'dev-micro',
    build: buildCalStairsAndRamps,
    maxAxis: 84,
  },
  {
    id: 'cal-gallery-beams',
    family: 'cal-gallery',
    split: 'dev-micro',
    build: buildCalGalleryBeams,
    maxAxis: 44,
  },
  {
    id: 'cal-basin-hoop-nozzle',
    family: 'cal-basin',
    split: 'dev-micro',
    build: buildCalBasinHoopNozzle,
    expectedCavities: ['topBasin'],
    maxAxis: 32,
  },
];
