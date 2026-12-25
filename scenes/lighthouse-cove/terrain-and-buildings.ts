/**
 * Cliffside Lighthouse Cove (悬崖灯塔海湾) — Terrain & Architectural Assets
 *
 * 100% continuous `sdf.*` authoring using `LIGHTHOUSE_COVE_PALETTE`.
 *
 * Exported builders:
 *   1. buildCoveTerrain()     — Tiered coastal island diorama base (X in [-44,44], Y in [-40,40], Z in [0,14]):
 *                               deep ocean slab with wave inlays & seafoam shoreline rim,
 *                               warm sandy cove beach crescent, basalt sea-stacks,
 *                               stepped limestone/basalt cliff terraces, grass crown with stone footpath,
 *                               and carved stone staircase climbing from beach to cliff plateau.
 *   2. buildLighthouseTower() — Iconic tapered cylindrical red-and-white banded lighthouse (Z in [0,52]):
 *                               stone plinth base, recessed dark timber door & portholes,
 *                               cantilevered dark-iron gallery deck & railing posts,
 *                               glass lantern room with glowing amber beacon core,
 *                               copper dome cap & lightning finial.
 *   3. buildKeeperCottage()   — Cozy stone-and-whitewash keeper's cottage (X in [-9.5,9.5], Y in [-7,7], Z in [0,21]):
 *                               stone foundation, whitewash walls, pitched coastal slate-blue roof,
 *                               stone chimney, recessed timber door, shuttered warm-glow windows,
 *                               front stone stoop, and stacked firewood shelter.
 *
 * Lattice discipline: all axis-aligned planes lie on multiples of 0.5, radii >= 0.5,
 * lowest contact at z = -0.01 so local minZ ≈ 0, compiling watertight with
 * unmatchedHalfEdges === 0 and badVertexNormalTris === 0.
 */

import { createSceneBuilder, sdf, type SdfNode } from '../../packages/core/src';
import type { AuthoredVolumeIR, Axis, Vec2 } from '../../packages/core/src';
import {
  BASE_HALF_X,
  BASE_HALF_Y,
  BEACH_TOP_Z,
  CLIFF_MID_Z,
  CLIFF_TOP_Z,
  LIGHTHOUSE_COVE_PALETTE,
  WATER_TOP_Z,
} from './palette';

// ---------------------------------------------------------------------------
// Lattice-Safe Continuous Geometry Helpers
// ---------------------------------------------------------------------------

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
  rBot: number,
  rTop = rBot,
  mat?: string,
): SdfNode {
  return sdf.transform(sdf.cylinder(z1 - z0, rBot, rTop, { axis: 'Z', mat }), {
    pos: [cx, cy, (z0 + z1) * 0.5],
  });
}

function cylAxis(
  axis: Axis,
  w0: number,
  w1: number,
  cu: number,
  cv: number,
  rBot: number,
  rTop = rBot,
  mat?: string,
): SdfNode {
  const h = w1 - w0;
  const cw = (w0 + w1) * 0.5;
  const pos: [number, number, number] =
    axis === 'Z' ? [cu, cv, cw] : axis === 'Y' ? [cu, cw, cv] : [cw, cu, cv];
  return sdf.transform(sdf.cylinder(h, rBot, rTop, { axis, mat }), { pos });
}

// ---------------------------------------------------------------------------
// Asset 1: Cove Terrain (Ocean + Seafoam + Beach + Sea Stacks + Cliff + Stairs)
// ---------------------------------------------------------------------------

function makeBeachShape(pad: number, z0: number, z1: number, mat?: string): SdfNode {
  // Crescent cove beach wrapping the cliff base:
  // - East beach along Y in [-40, -16] up to X = 18 (holds pier-crates at (13,-27))
  // - Pier-root spit along Y in [-18, -2] up to X = 12 (anchors wooden-pier X=8..36)
  // - Front-left cove crescent along Y in [-2, 26] (holds beached-skiff at (-16, 16))
  // Keeps X >= 10, Y >= 0 and X >= 18, Y <= -16 as open deep ocean water.
  return sdf.union(
    [
      slab(-BASE_HALF_X - pad, 18.0 + pad, -BASE_HALF_Y - pad, -16.0 + pad, z0, z1, { mat }),
      cylZ(14.0, -16.0, z0, z1, 6.0 + pad, 6.0 + pad, mat),
      slab(-BASE_HALF_X - pad, 11.5 + pad, -18.0 - pad, -2.0 + pad, z0, z1, { mat }),
      slab(-BASE_HALF_X - pad, 3.0 + pad, -4.0 - pad, 14.0 + pad, z0, z1, { mat }),
      slab(-32.0 - pad, -4.0 + pad, 10.0 - pad, 26.0 + pad, z0, z1, { mat }),
      cylZ(-14.0, 10.0, z0, z1, 16.0 + pad, 16.0 + pad, mat),
      cylZ(-30.0, 16.0, z0, z1, 10.0 + pad, 10.0 + pad, mat),
    ],
    'hard',
  );
}

function makeSeaStacks(): SdfNode {
  // Basalt sea-stack pair in SE corner (35, -31) — clear of pier (Y>=-14) & crates (X<=17.5)
  const stackE1 = cylZ(34.5, -30.5, 0.0, 5.5, 3.5, 2.0, 'cliffRock');
  const stackE2 = cylZ(37.5, -28.0, 0.0, 3.5, 2.0, 1.5, 'cliffRock');
  // Basalt sea-stack in NW corner (-35, 30) — clear of skiff (Y<=22)
  const stackW1 = cylZ(-35.5, 30.0, 0.0, 6.5, 4.0, 2.5, 'cliffRock');
  const stackW2 = cylZ(-31.5, 32.0, 0.0, 4.0, 2.5, 1.5, 'cliffRock');
  return sdf.union([stackE1, stackE2, stackW1, stackW2], 'hard');
}

function makeOceanNode(): SdfNode {
  // Carve out the cliff and beach footprints so outer cutaway walls (-X, -Y)
  // belong strictly to ONE solid each (zero coplanar z-fighting speckles in 215/305 views).
  const rawOcean = slab(-BASE_HALF_X, BASE_HALF_X, -BASE_HALF_Y, BASE_HALF_Y, -0.01, WATER_TOP_Z, {
    mat: 'oceanDeep',
  });
  const beachCut = makeBeachShape(-0.5, -0.5, WATER_TOP_Z + 1.0);
  const cliffFootprintCut = slab(-BASE_HALF_X - 0.5, 1.5, -BASE_HALF_Y - 0.5, 1.5, -0.5, WATER_TOP_Z + 1.0);
  const westBeachWallCut = slab(-BASE_HALF_X - 0.5, -42.5, 1.0, 13.5, -0.5, WATER_TOP_Z + 1.0);
  const southBeachWallCut = slab(1.0, 17.5, -BASE_HALF_Y - 0.5, -38.5, -0.5, WATER_TOP_Z + 1.0);
  const oceanSlab = sdf.subtract(
    rawOcean,
    sdf.union([beachCut, cliffFootprintCut, westBeachWallCut, southBeachWallCut], 'hard'),
    { blend: 'hard' },
  );

  // Crisp seafoam shoreline rim wrapping the beach + sea stacks
  const beachFoam = makeBeachShape(2.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5);
  const stackFoam = sdf.union(
    [
      cylZ(34.5, -30.5, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5, 5.0),
      cylZ(37.5, -28.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5, 3.0),
      cylZ(-35.5, 30.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5, 5.5),
      cylZ(-31.5, 32.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5, 3.5),
    ],
    'hard',
  );
  // Staggered organic coastal ripple crests (short gentle swells instead of long dashes)
  const waveCrests = sdf.union(
    [
      slab(18.0, 22.0, 22.0, 23.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5),
      slab(21.0, 24.0, 21.0, 22.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5),
      slab(27.0, 31.0, 14.0, 15.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5),
      slab(4.0, 8.0, 28.0, 29.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5),
      slab(6.0, 9.0, 29.0, 30.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5),
      slab(23.0, 27.0, -21.0, -20.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5),
      slab(26.0, 29.0, -22.0, -21.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5),
      slab(-11.0, -7.0, 33.0, 34.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5),
      slab(13.0, 16.0, 34.0, 35.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5),
      slab(35.0, 39.0, 4.0, 5.0, WATER_TOP_Z - 0.5, WATER_TOP_Z + 0.5),
    ],
    'hard',
  );

  return sdf.paint(oceanSlab, {
    kind: 'inlay',
    mask: sdf.union([beachFoam, stackFoam, waveCrests], 'hard'),
    mat: 'seafoam',
    protected: true,
  });
}

function makeBeachNode(): SdfNode {
  // Carve out the cliff plateau rectangle from beach so outer cutaway walls (-X, -Y)
  // are owned strictly by cliffRock with zero z-fighting stripes.
  const cliffFootprintCut = slab(-BASE_HALF_X - 0.5, 1.5, -BASE_HALF_Y - 0.5, 1.5, -0.5, BEACH_TOP_Z + 1.0);
  const beachBody = sdf.subtract(makeBeachShape(0, -0.01, BEACH_TOP_Z, 'sand'), cliffFootprintCut, {
    blend: 'hard',
  });
  // Subtle stone stepping path leading from stair bottom (9, -19) toward pier root (11, -8)
  const beachPath = sdf.union(
    [
      slab(8.5, 11.5, -16.5, -14.0, BEACH_TOP_Z - 0.5, BEACH_TOP_Z + 0.5),
      slab(8.0, 11.0, -13.0, -10.5, BEACH_TOP_Z - 0.5, BEACH_TOP_Z + 0.5),
      // Beach rock accent tucked near the NW bluff edge
      cylZ(-26.0, 7.0, BEACH_TOP_Z - 0.5, BEACH_TOP_Z + 1.5, 2.0, 1.5, 'cliffRock'),
    ],
    'hard',
  );
  return sdf.paint(beachBody, {
    kind: 'inlay',
    mask: beachPath,
    mat: 'cliffRock',
  });
}

function makeCliffNode(): SdfNode {
  // Lower rocky cliff terrace (Z = -0.01..CLIFF_MID_Z = 10)
  const midTerrace = sdf.union(
    [
      slab(-BASE_HALF_X, 2.0, -BASE_HALF_Y, 2.0, -0.01, CLIFF_MID_Z, { mat: 'cliffRock' }),
      cylZ(-2.0, -2.0, -0.01, CLIFF_MID_Z, 6.0, 6.0, 'cliffRock'),
      cylZ(-22.0, 0.0, -0.01, CLIFF_MID_Z, 7.5, 7.0, 'cliffRock'),
      // Small basalt rock shelf on lower east face
      cylZ(2.5, -31.0, -0.01, 7.0, 4.0, 3.0, 'cliffRock'),
      // Rocky shoulder ledge along front-west face
      cylZ(-39.0, 1.0, -0.01, 7.5, 5.0, 4.0, 'cliffRock'),
    ],
    'hard',
  );

  // Upper lighthouse plateau (Z = 0..CLIFF_TOP_Z = 14) with stone walls & crisp grass crown
  const upperRock = sdf.union(
    [
      slab(-BASE_HALF_X, -1.0, -BASE_HALF_Y, -1.0, -0.01, CLIFF_TOP_Z - 1.0, { mat: 'cliffRock' }),
      cylZ(-6.0, -6.0, -0.01, CLIFF_TOP_Z - 1.0, 6.0, 6.0, 'cliffRock'),
      cylZ(-31.0, -13.0, -0.01, CLIFF_TOP_Z - 1.0, 11.0, 11.0, 'cliffRock'),
    ],
    'hard',
  );
  const grassCap = sdf.union(
    [
      slab(-BASE_HALF_X, -1.0, -BASE_HALF_Y, -1.0, CLIFF_TOP_Z - 1.0, CLIFF_TOP_Z, { mat: 'grass' }),
      cylZ(-6.0, -6.0, CLIFF_TOP_Z - 1.0, CLIFF_TOP_Z, 6.0, 6.0, 'grass'),
      cylZ(-31.0, -13.0, CLIFF_TOP_Z - 1.0, CLIFF_TOP_Z, 11.0, 11.0, 'grass'),
    ],
    'hard',
  );

  // Subtle carved geological limestone/basalt strata bands along cliff walls (visible 360°)
  const cliffBase = sdf.union([midTerrace, upperRock, grassCap], 'hard');
  const strataBand = sdf.paint(cliffBase, {
    kind: 'inlay',
    mask: slab(-BASE_HALF_X - 0.5, 5.0, -BASE_HALF_Y - 0.5, 9.0, -0.5, 3.5),
    mat: 'slateRoof',
    protected: true,
  });
  const cliffWithStrata = sdf.paint(strataBand, {
    kind: 'inlay',
    mask: slab(-BASE_HALF_X - 0.5, 5.0, -BASE_HALF_Y - 0.5, 9.0, 6.5, 8.0),
    mat: 'sand',
  });

  // Stone footpath inlay on plateau linking top of stairs (-1, -19) -> cottage -> lighthouse
  const pathMask = sdf.union(
    [
      slab(-11.0, -0.5, -20.5, -17.5, CLIFF_TOP_Z - 0.5, CLIFF_TOP_Z + 0.5),
      slab(-12.5, -9.5, -24.0, -17.5, CLIFF_TOP_Z - 0.5, CLIFF_TOP_Z + 0.5),
      slab(-23.0, -10.5, -18.5, -15.5, CLIFF_TOP_Z - 0.5, CLIFF_TOP_Z + 0.5),
    ],
    'hard',
  );
  const cliffWithPath = sdf.paint(cliffWithStrata, {
    kind: 'inlay',
    mask: pathMask,
    mat: 'cliffRock',
    protected: true,
  });

  // Carved stone staircase climbing from beach (X=9, Z=4) up to plateau (X=-1, Z=14)
  // along Y in [-22, -16] (clears cottage Y<=-23, pine Y>=-15.5, and pier-crates Y<=-22.5)
  const stairSteps: SdfNode[] = [
    slab(-1.0, 1.0, -22.0, -16.0, 0.0, 12.0, { mat: 'cliffRock' }),
    slab(1.0, 3.0, -22.0, -16.0, 0.0, 10.0, { mat: 'cliffRock' }),
    slab(3.0, 5.0, -22.0, -16.0, 0.0, 8.0, { mat: 'cliffRock' }),
    slab(5.0, 7.0, -22.0, -16.0, 0.0, 6.0, { mat: 'cliffRock' }),
    slab(7.0, 9.0, -22.0, -16.0, 0.0, 4.0, { mat: 'cliffRock' }),
    // Low stone side parapet curbs flanking staircase
    slab(-1.0, 5.0, -22.5, -21.5, 4.0, 11.0, { mat: 'cliffRock' }),
    slab(-1.0, 5.0, -16.5, -15.5, 4.0, 11.0, { mat: 'cliffRock' }),
  ];

  // Subtle decorative cliff edge boulders & coastal pine-green shrub tuft near cottage corner
  const edgeRocks = sdf.union(
    [
      cylZ(-2.5, -3.5, CLIFF_TOP_Z - 0.5, CLIFF_TOP_Z + 1.5, 1.5, 1.0, 'cliffRock'),
      cylZ(-39.5, -4.0, CLIFF_TOP_Z - 0.5, CLIFF_TOP_Z + 2.0, 2.0, 1.5, 'cliffRock'),
      cylZ(-2.5, -36.5, CLIFF_TOP_Z - 0.5, CLIFF_TOP_Z + 1.5, 1.5, 1.0, 'cliffRock'),
      // Tiny lush coastal shrubs softening cliff-corner edges
      sdf.transform(sdf.ellipsoid([2.2, 1.8, 1.5], 'pineFoliage'), { pos: [-22.5, -36.0, CLIFF_TOP_Z + 0.5] }),
      sdf.transform(sdf.ellipsoid([1.8, 1.6, 1.3], 'pineFoliage'), { pos: [-21.0, -34.5, CLIFF_TOP_Z + 0.4] }),
      // Tiny grass tuft patch on lower terrace ledge
      cylZ(-21.5, 2.5, CLIFF_MID_Z - 0.5, CLIFF_MID_Z + 0.5, 3.5, 3.5, 'grass'),
    ],
    'hard',
  );

  return sdf.union([cliffWithPath, ...stairSteps, edgeRocks], 'hard');
}

export function buildCoveTerrain(): AuthoredVolumeIR {
  const b = createSceneBuilder(LIGHTHOUSE_COVE_PALETTE);
  const oceanPart = b.definePart('cove-ocean', 'oceanDeep', makeOceanNode());
  const beachPart = b.definePart('cove-beach', 'sand', makeBeachNode());
  const stacksPart = b.definePart('cove-sea-stacks', 'cliffRock', makeSeaStacks());
  const cliffPart = b.definePart('cove-cliff', 'cliffRock', makeCliffNode());
  b.place(oceanPart);
  b.place(beachPart);
  b.place(stacksPart);
  b.place(cliffPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 2: Iconic Red-and-White Banded Cliffside Lighthouse
// Local bounds: X in [-9, 9], Y in [-9, 9], Z in [0, 52] (base exact Z = 0)
// ---------------------------------------------------------------------------

export function buildLighthouseTower(): AuthoredVolumeIR {
  const b = createSceneBuilder(LIGHTHOUSE_COVE_PALETTE);

  // Heavy circular stepped limestone plinth base (z = -0.01..5.0)
  const plinthBot = cylZ(0, 0, -0.01, 2.5, 8.5, 8.0, 'cliffRock');
  const plinthTop = cylZ(0, 0, 2.5, 5.0, 7.5, 7.0, 'cliffRock');

  // Tapered cylindrical tower shaft (z = 5..35, r = 6.5 -> 4.5) painted with crisp horizontal stripes
  const shaftRaw = cylZ(0, 0, 5.0, 35.0, 6.5, 4.5, 'whitewash');
  const shaftStriped = sdf.paint(shaftRaw, {
    kind: 'stripes',
    coord: 'z',
    width: 6.0,
    mats: ['lighthouseRed', 'whitewash'],
    phase: 5.0,
  });

  // Recessed dark timber entrance door facing +X (toward keeper's cottage & path)
  const doorRecess = slab(4.5, 8.5, -2.0, 2.0, 2.5, 10.5);
  const shaftWithDoor = sdf.subtract(
    sdf.union([plinthBot, plinthTop, shaftStriped], 'hard'),
    doorRecess,
    { blend: 'hard', cutMat: 'timberDark' },
  );
  const doorFrame = sdf.union(
    [
      slab(5.0, 7.0, -2.5, -1.5, 2.5, 11.0, { mat: 'whitewash' }),
      slab(5.0, 7.0, 1.5, 2.5, 2.5, 11.0, { mat: 'whitewash' }),
      slab(5.0, 7.5, -2.5, 2.5, 10.5, 11.5, { mat: 'whitewash' }),
      // Stone entry step in front of door
      slab(5.5, 9.0, -2.5, 2.5, -0.01, 2.5, { mat: 'cliffRock' }),
      // Tiny brass door handle
      cylAxis('X', 5.5, 6.5, 1.0, 6.0, 0.5, 0.5, 'copper'),
    ],
    'hard',
  );

  // Two brass-rimmed glowing porthole windows rising along the tower front (+Y and +X)
  const portholeA = sdf.union(
    [
      cylAxis('Y', 4.5, 6.5, 0.0, 19.0, 1.5, 1.5, 'iron'),
      cylAxis('Y', 5.0, 6.7, 0.0, 19.0, 0.9, 0.9, 'beaconGlow'),
    ],
    'hard',
  );
  const portholeB = sdf.union(
    [
      cylAxis('X', 4.0, 6.0, 0.0, 27.0, 1.5, 1.5, 'iron'),
      cylAxis('X', 4.5, 6.2, 0.0, 27.0, 0.9, 0.9, 'beaconGlow'),
    ],
    'hard',
  );
  const portholeC = sdf.union(
    [
      cylAxis('Y', -6.5, -4.5, 0.0, 23.0, 1.5, 1.5, 'iron'),
      cylAxis('Y', -6.7, -5.0, 0.0, 23.0, 0.9, 0.9, 'beaconGlow'),
    ],
    'hard',
  );
  const portholeD = sdf.union(
    [
      cylAxis('X', -6.5, -4.5, 0.0, 25.0, 1.5, 1.5, 'iron'),
      cylAxis('X', -6.7, -5.0, 0.0, 25.0, 0.9, 0.9, 'beaconGlow'),
    ],
    'hard',
  );

  // Cantilevered dark-iron corbelled gallery deck (z = 34.5..37.0, r = 6.5) + railing posts & ring
  const corbel = cylZ(0, 0, 34.0, 35.5, 4.5, 6.5, 'iron');
  const deckSlab = cylZ(0, 0, 35.5, 37.0, 6.5, 6.5, 'iron');
  const railRing = sdf.subtract(
    cylZ(0, 0, 39.5, 40.5, 6.5, 6.5, 'iron'),
    cylZ(0, 0, 39.0, 41.0, 5.5, 5.5),
    { blend: 'hard' },
  );
  const railPosts: SdfNode[] = [];
  const numPosts = 8;
  for (let i = 0; i < numPosts; i++) {
    const a = (i * Math.PI * 2) / numPosts;
    const px = Math.round(Math.cos(a) * 6.0 * 2) * 0.5;
    const py = Math.round(Math.sin(a) * 6.0 * 2) * 0.5;
    railPosts.push(cylZ(px, py, 36.5, 40.5, 0.5, 0.5, 'iron'));
  }

  // Lantern room pedestal + GLASS rim strips + unmistakably glowing warm EMISSIVE beacon band
  const lanternBase = cylZ(0, 0, 37.0, 38.5, 4.5, 4.5, 'lighthouseRed');
  const glassRoom = sdf.paint(cylZ(0, 0, 38.5, 44.0, 4.0, 4.0, 'glass'), {
    kind: 'inlay',
    mask: cylZ(0, 0, 39.5, 43.0, 4.5, 4.5),
    mat: 'beaconGlow',
    protected: true,
  });
  const lanternMullions: SdfNode[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const mx = Math.round(Math.cos(a) * 3.8 * 2) * 0.5;
    const my = Math.round(Math.sin(a) * 3.8 * 2) * 0.5;
    lanternMullions.push(cylZ(mx, my, 38.5, 44.0, 0.55, 0.55, 'iron'));
  }

  // Warm copper eaves cap, rounded dome & lightning finial (z = 44..52)
  const domeEave = cylZ(0, 0, 43.5, 45.0, 5.0, 4.5, 'copper');
  const domeCap = sdf.intersect(
    sdf.transform(sdf.ellipsoid([4.5, 4.5, 4.0], 'copper'), { pos: [0, 0, 44.5] }),
    sdf.plane([0, 0, -1], -44.0, 'copper'),
    'hard',
  );
  const finialBall = sdf.transform(sdf.ellipsoid([1.0, 1.0, 1.0], 'copper'), {
    pos: [0, 0, 49.0],
  });
  const finialSpire = cylZ(0, 0, 48.0, 52.0, 0.6, 0.5, 'copper');

  const bodyPart = b.definePart(
    'lighthouse-body',
    'whitewash',
    sdf.union([shaftWithDoor, doorFrame, portholeA, portholeB, portholeC, portholeD], 'hard'),
  );
  const galleryPart = b.definePart(
    'lighthouse-gallery',
    'iron',
    sdf.union([corbel, deckSlab, railRing, ...railPosts, lanternBase, ...lanternMullions], 'hard'),
  );
  const lanternPart = b.definePart('lighthouse-lantern', 'glass', glassRoom);
  const domePart = b.definePart(
    'lighthouse-dome',
    'copper',
    sdf.union([domeEave, domeCap, finialBall, finialSpire], 'hard'),
  );

  b.place(bodyPart);
  b.place(galleryPart);
  b.place(lanternPart);
  b.place(domePart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 3: Lighthouse Keeper's Cottage
// Local bounds: X in [-9.5, 9.5], Y in [-7, 7], Z in [0, 21] (front faces +Y)
// ---------------------------------------------------------------------------

export function buildKeeperCottage(): AuthoredVolumeIR {
  const b = createSceneBuilder(LIGHTHOUSE_COVE_PALETTE);

  // Heavy coastal stone foundation plinth (z = -0.01..2.0)
  const plinth = slab(-9.0, 9.0, -6.5, 6.5, -0.01, 2.0, { mat: 'cliffRock' });

  // Crisp whitewash walls (z = 2.0..11.0)
  const wallsRaw = slab(-8.5, 8.5, -6.0, 6.0, 2.0, 11.0, { mat: 'whitewash' });

  // Recessed cavities for front door (+Y), front windows (+Y), and rear/side windows
  const cutters = sdf.union(
    [
      // Front door (+Y, left-center)
      slab(-5.5, -1.5, 4.0, 7.0, 2.0, 8.5),
      // Front warm window (+Y, right)
      slab(1.5, 5.5, 4.0, 7.0, 4.5, 8.5),
      // Rear window (-Y)
      slab(-3.0, 3.0, -7.0, -4.0, 4.5, 8.5),
      // East side window (+X, faces stairs!)
      slab(6.5, 9.5, -2.0, 2.0, 4.5, 8.5),
    ],
    'hard',
  );
  const walls = sdf.subtract(wallsRaw, cutters, { blend: 'hard', cutMat: 'timberDark' });

  // Pitched coastal slate-blue gable roof (extruded along X, ridge along X axis)
  const roofProfile: Vec2[] = [
    [-7.0, 10.5],
    [0.0, 17.5],
    [7.0, 10.5],
    [5.5, 9.5],
    [0.0, 14.5],
    [-5.5, 9.5],
  ];
  const roofSlopes = sdf.extrude(roofProfile, 19.0, { axis: 'X', mat: 'slateRoof' });
  const ridgeCap = slab(-9.5, 9.5, -1.0, 1.0, 16.5, 18.0, { mat: 'iron' });

  // Whitewash gable triangles filling under the eaves cleanly
  const gableTri: Vec2[] = [
    [-6.0, 10.5],
    [0.0, 16.0],
    [6.0, 10.5],
  ];
  const gableWall = sdf.extrude(gableTri, 17.0, { axis: 'X', mat: 'whitewash' });

  // Stout coastal stone chimney on west end (-X) rising above roof ridge (z = 10..21)
  const chimneyShaft = slab(-7.5, -4.0, -3.0, 1.0, 10.5, 20.0, { mat: 'cliffRock' });
  const chimneyCap = sdf.subtract(
    slab(-8.0, -3.5, -3.5, 1.5, 20.0, 21.0, { mat: 'cliffRock' }),
    slab(-6.5, -5.0, -2.0, 0.0, 19.0, 22.0),
    { blend: 'hard', cutMat: 'iron' },
  );

  // Front door trim, red timber door slab, stone stoop & brass knob
  const doorDetails = sdf.union(
    [
      slab(-6.0, -1.0, 6.0, 7.0, -0.01, 2.0, { mat: 'cliffRock' }),
      slab(-5.5, -1.5, 4.5, 5.5, 2.0, 8.5, { mat: 'lighthouseRed' }),
      slab(-6.0, -1.0, 5.5, 6.5, 8.5, 9.5, { mat: 'slateRoof' }),
      cylAxis('Y', 5.0, 6.0, -2.5, 5.0, 0.5, 0.5, 'copper'),
    ],
    'hard',
  );

  // Warm emissive windows + slate-blue shutters + sills
  const windows = sdf.union(
    [
      // Front right window (+Y)
      slab(1.5, 5.5, 4.5, 5.5, 4.5, 8.5, { mat: 'beaconGlow' }),
      slab(3.0, 4.0, 5.0, 6.0, 4.5, 8.5, { mat: 'whitewash' }),
      slab(1.5, 5.5, 5.0, 6.0, 6.0, 7.0, { mat: 'whitewash' }),
      slab(1.0, 6.0, 5.5, 6.5, 3.5, 4.5, { mat: 'cliffRock' }),
      slab(0.0, 1.5, 5.5, 6.5, 4.5, 8.5, { mat: 'slateRoof' }),
      slab(5.5, 7.0, 5.5, 6.5, 4.5, 8.5, { mat: 'slateRoof' }),
      // Rear window (-Y)
      slab(-3.0, 3.0, -5.5, -4.5, 4.5, 8.5, { mat: 'beaconGlow' }),
      slab(-0.5, 0.5, -6.0, -5.0, 4.5, 8.5, { mat: 'whitewash' }),
      slab(-3.5, 3.5, -6.5, -5.5, 3.5, 4.5, { mat: 'cliffRock' }),
      slab(-4.5, -3.0, -6.5, -5.5, 4.5, 8.5, { mat: 'slateRoof' }),
      slab(3.0, 4.5, -6.5, -5.5, 4.5, 8.5, { mat: 'slateRoof' }),
      // East side window (+X) with matching slate-blue shutters
      slab(7.0, 8.0, -2.0, 2.0, 4.5, 8.5, { mat: 'beaconGlow' }),
      slab(7.5, 8.5, -0.5, 0.5, 4.5, 8.5, { mat: 'whitewash' }),
      slab(7.5, 8.5, -2.5, 2.5, 3.5, 4.5, { mat: 'cliffRock' }),
      slab(7.5, 8.5, -3.5, -2.0, 4.5, 8.5, { mat: 'slateRoof' }),
      slab(7.5, 8.5, 2.0, 3.5, 4.5, 8.5, { mat: 'slateRoof' }),
    ],
    'hard',
  );

  // Stacked firewood shelter neatly tucked against the west wall (-X, z = 0..4.5)
  const woodLogs: SdfNode[] = [];
  for (let row = 0; row < 3; row++) {
    const z = 1.0 + row * 1.1;
    const count = row % 2 === 0 ? 3 : 2;
    for (let i = 0; i < count; i++) {
      const y = -2.0 + i * 1.5 + (row % 2 === 0 ? 0 : 0.75);
      woodLogs.push(cylAxis('X', -9.5, -8.5, y, z, 0.55, 0.55, row % 2 === 0 ? 'timberDark' : 'timberWarm'));
    }
  }
  const woodRack = slab(-9.5, -8.5, -3.0, 2.0, 4.0, 4.5, { mat: 'timberDark' });

  const bodyPart = b.definePart(
    'cottage-body',
    'whitewash',
    sdf.union([plinth, walls, gableWall, doorDetails, windows, woodRack, ...woodLogs], 'hard'),
  );
  const roofPart = b.definePart(
    'cottage-roof',
    'slateRoof',
    sdf.union([roofSlopes, ridgeCap, chimneyShaft, chimneyCap], 'hard'),
  );

  b.place(bodyPart);
  b.place(roofPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}
