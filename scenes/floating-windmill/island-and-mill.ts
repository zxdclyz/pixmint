/**
 * Skybound Windmill Isle (天空风车浮岛) — Core Island & Windmill Tower Assets
 *
 * 100% continuous `sdf.*` authoring using `FLOATING_WINDMILL_PALETTE` and shared
 * layout constants from `./palette`.
 *
 * Exported builders:
 *   1. buildSkyIslandBase() — Organic Ghibli floating sky island (Z in [0, 16.0]):
 *                             tapering bedrock pedestal tip at z = 0, layered
 *                             terracotta rock strata & hanging crags, overhanging
 *                             limestone cliff rim, flat emerald meadow plateau,
 *                             winding dirt footpath, wildflowers, recessed sparkling
 *                             turquoise brook (GLASS) & front-cliff waterfall cascade.
 *   2. buildWindmillTower() — Tapered stone-and-stucco windmill tower (Z in [0, 36.5]):
 *                             masonry plinth, half-timbered oak framing, arched door
 *                             with stone steps & porch lantern, 360-deg round EMISSIVE
 *                             windows, rear stone chimney, bell-flared terracotta
 *                             shingled roof w/ verdigris copper finial, and protruding
 *                             horizontal axle shaft ending at y = TOWER_AXLE_END_Y (9.5),
 *                             z = TOWER_HUB_Z_LOCAL (21.0).
 */

import { createSceneBuilder, sdf, type SdfNode } from '../../packages/core/src';
import type { AuthoredVolumeIR, Vec2 } from '../../packages/core/src';
import {
  BROOK_CENTER_X,
  FLOATING_WINDMILL_PALETTE,
  MEADOW_TOP_Z,
  TOWER_AXLE_END_Y,
  TOWER_HUB_Z_LOCAL,
} from './palette';

// ---------------------------------------------------------------------------
// Lattice-Safe Continuous SDF Helpers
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

function cylY(
  cx: number,
  y0: number,
  y1: number,
  cz: number,
  rBot: number,
  rTop = rBot,
  mat?: string,
): SdfNode {
  return sdf.transform(sdf.cylinder(y1 - y0, rBot, rTop, { axis: 'Y', mat }), {
    pos: [cx, (y0 + y1) * 0.5, cz],
  });
}

/** Organic rounded meadow lobe cylinder spanning [z0, z1]. */
function meadowLobe(
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  rx: number,
  ry: number,
  mat: string,
): SdfNode {
  const h = z1 - z0;
  // Build as an ellipsoid cropped cleanly to [z0, z1] using slightly expanded Z radius
  // so sides bulge organically like Ghibli turf overhangs.
  const base = sdf.transform(sdf.ellipsoid([rx, ry, h * 0.9], mat), {
    pos: [cx, cy, (z0 + z1) * 0.5],
  });
  return sdf.intersect(
    sdf.intersect(base, sdf.plane([0, 0, 1], z1, mat), 'hard'),
    sdf.plane([0, 0, -1], -z0, mat),
    'hard',
  );
}

// ---------------------------------------------------------------------------
// Asset 1: Skybound Floating Island Base
// Bounds: X approx [-30, 26], Y approx [-22, 24], Z in [0, 16.0]
// ---------------------------------------------------------------------------

function makeIslandBedrock(): SdfNode {
  // Grounded flat pedestal tip resting cleanly on z = -0.01 (compiles to minZ ≈ 0)
  const pedestal = cylZ(-1.0, 0.0, -0.01, 2.5, 3.8, 6.2, 'bedrock');

  // Dramatic tall Ghibli tapering rock spire (z = 0..16.5) with terraced crags
  const lowerSpire = cylZ(-1.0, 0.0, 2.0, 7.5, 5.8, 12.0, 'bedrock');
  const midCore = cylZ(-1.0, 0.0, 6.5, 12.5, 11.2, 18.5, 'bedrock');
  const upperCore = cylZ(0.0, 0.0, 11.5, 17.5, 17.0, 23.0, 'bedrock');

  // Sculpted secondary hanging rock crags giving dynamic organic underside silhouette (all z >= 3.5)
  const cragWest = cylZ(-18.0, -7.5, 7.0, 17.5, 3.0, 10.5, 'bedrock');
  const cragEast = cylZ(14.5, 1.0, 7.5, 17.5, 3.5, 10.5, 'bedrock');
  const cragSouth = cylZ(-2.0, 10.5, 5.5, 17.5, 4.0, 11.5, 'bedrock');
  const cragNorth = cylZ(7.0, -11.0, 7.5, 17.5, 3.0, 9.5, 'bedrock');
  const cragSw = cylZ(-14.0, 8.0, 8.5, 17.5, 2.5, 8.5, 'bedrock');
  const cragSe = cylZ(12.5, 11.5, 8.0, 17.5, 2.5, 8.5, 'bedrock');

  const coreRock = sdf.union(
    [pedestal, lowerSpire, midCore, upperCore, cragWest, cragEast, cragSouth, cragNorth, cragSw, cragSe],
    { smooth: 1.0 },
  );

  // Paint crisp horizontal warm terracotta/limestone stratification bands along Z
  const stratified = sdf.paint(coreRock, {
    kind: 'inlay',
    mask: sdf.union(
      [
        slab(-35.0, 35.0, -30.0, 30.0, 5.5, 6.8),
        slab(-35.0, 35.0, -30.0, 30.0, 11.5, 13.0),
      ],
      'hard',
    ),
    mat: 'limestone',
  });

  // Ensure underside base never drops below z = -0.01
  return sdf.intersect(stratified, sdf.plane([0, 0, -1], 0.01, 'bedrock'), 'hard');
}

function makeIslandLimestoneRim(): SdfNode {
  // Slightly wider weathered limestone ledge sitting beneath the overhanging turf cap
  const main = meadowLobe(-2.0, -1.0, 15.5, 19.0, 25.5, 19.5, 'limestone');
  const east = meadowLobe(14.0, 1.0, 16.0, 19.0, 11.0, 11.5, 'limestone');
  const west = meadowLobe(-20.0, -8.5, 15.5, 19.0, 12.0, 10.5, 'limestone');
  const south = meadowLobe(-2.0, 10.5, 16.0, 19.0, 17.0, 10.0, 'limestone');
  const northEast = meadowLobe(12.0, -11.0, 16.0, 19.0, 12.0, 9.5, 'limestone');
  return sdf.union([main, east, west, south, northEast], { smooth: 1.2 });
}

function makeIslandMeadowTop(): SdfNode {
  // Overhanging lush emerald meadow plateau, strictly flat top at MEADOW_TOP_Z = 21.0
  const main = meadowLobe(-2.0, -1.0, 18.5, MEADOW_TOP_Z, 26.5, 20.5, 'meadowGrass');
  const east = meadowLobe(14.5, 1.0, 18.5, MEADOW_TOP_Z, 11.5, 12.0, 'meadowGrass');
  const west = meadowLobe(-20.5, -8.5, 18.5, MEADOW_TOP_Z, 13.0, 11.5, 'meadowGrass');
  const south = meadowLobe(-2.0, 11.0, 18.5, MEADOW_TOP_Z, 18.0, 10.5, 'meadowGrass');
  const northEast = meadowLobe(12.5, -11.0, 18.5, MEADOW_TOP_Z, 12.5, 10.0, 'meadowGrass');
  const plateau = sdf.intersect(
    sdf.union([main, east, west, south, northEast], { smooth: 1.2 }),
    sdf.plane([0, 0, 1], MEADOW_TOP_Z, 'meadowGrass'),
    'hard',
  );

  // Winding sunlit dirt footpath (inlay strictly on the flat meadow top):
  // Windmill door (-8, 2.0) -> plaza (-5, 6.0) -> east to stone bridge (4..16, 4.0) -> sky-pier (22, 0.5)
  // Plus short southern branch toward grain sacks (-13, 11) and path lantern (1.5, 13.5)
  const mainPath = sdf.sweep(
    [
      [-8.0, 1.5, MEADOW_TOP_Z],
      [-7.0, 6.0, MEADOW_TOP_Z],
      [-1.0, 9.5, MEADOW_TOP_Z],
      [4.5, 9.5, MEADOW_TOP_Z],
      [15.5, 9.5, MEADOW_TOP_Z],
      [18.5, 5.0, MEADOW_TOP_Z],
      [21.5, 0.5, MEADOW_TOP_Z],
    ],
    2.4,
    { smooth: 0.8 },
  );
  const sideBranchWest = sdf.sweep(
    [
      [-7.0, 5.5, MEADOW_TOP_Z],
      [-11.5, 8.5, MEADOW_TOP_Z],
      [-13.0, 11.0, MEADOW_TOP_Z],
    ],
    1.8,
    { smooth: 0.6 },
  );
  const sideBranchSouth = sdf.sweep(
    [
      [-1.0, 9.5, MEADOW_TOP_Z],
      [0.5, 11.5, MEADOW_TOP_Z],
      [1.5, 13.5, MEADOW_TOP_Z],
    ],
    1.6,
    { smooth: 0.6 },
  );
  const millApron = cylZ(-8.0, -7.0, MEADOW_TOP_Z - 1.0, MEADOW_TOP_Z + 0.5, 10.5, 10.5);
  const pathMask = sdf.union([mainPath, sideBranchWest, sideBranchSouth, millApron], 'hard');

  const withPath = sdf.paint(plateau, {
    kind: 'inlay',
    mask: pathMask,
    mat: 'dirtPath',
  });

  // Subtle decorative wildflower & blossom dots scattered on the emerald grass margin
  const flowerDots = sdf.union(
    [
      cylZ(-20.0, 4.0, MEADOW_TOP_Z - 0.5, MEADOW_TOP_Z + 0.5, 0.9),
      cylZ(-19.0, 6.0, MEADOW_TOP_Z - 0.5, MEADOW_TOP_Z + 0.5, 0.7),
      cylZ(-6.0, 15.0, MEADOW_TOP_Z - 0.5, MEADOW_TOP_Z + 0.5, 0.8),
      cylZ(-4.5, 16.0, MEADOW_TOP_Z - 0.5, MEADOW_TOP_Z + 0.5, 0.7),
      cylZ(18.0, -6.5, MEADOW_TOP_Z - 0.5, MEADOW_TOP_Z + 0.5, 0.8),
      cylZ(16.0, 10.0, MEADOW_TOP_Z - 0.5, MEADOW_TOP_Z + 0.5, 0.8),
      cylZ(-24.0, -2.5, MEADOW_TOP_Z - 0.5, MEADOW_TOP_Z + 0.5, 0.7),
    ],
    'hard',
  );

  // Carve deeper crisp brook channel straight through meadow top & cliff rim
  const brookChannel = sdf.sweep(
    [
      [BROOK_CENTER_X - 1.5, -13.0, MEADOW_TOP_Z],
      [BROOK_CENTER_X - 0.5, -4.0, MEADOW_TOP_Z],
      [BROOK_CENTER_X, 4.0, MEADOW_TOP_Z],
      [BROOK_CENTER_X + 0.5, 12.0, MEADOW_TOP_Z],
      [BROOK_CENTER_X, 22.0, MEADOW_TOP_Z],
    ],
    2.8,
    { smooth: 0.6 },
  );
  const springPool = cylZ(BROOK_CENTER_X - 1.5, -12.0, MEADOW_TOP_Z - 2.0, MEADOW_TOP_Z + 1.0, 3.8);
  const channelCut = sdf.union([brookChannel, springPool], { smooth: 0.4 });

  // Trim vertical depth of channel so it forms a clean 1.5-deep basin (no rock poking through water)
  const shallowCut = sdf.intersect(
    channelCut,
    slab(-40.0, 40.0, -40.0, 40.0, MEADOW_TOP_Z - 1.5, MEADOW_TOP_Z + 2.0),
    'hard',
  );

  const meadowPainted = sdf.paint(withPath, {
    kind: 'inlay',
    mask: flowerDots,
    mat: 'blossom',
  });

  // Paint stone rim border pebbles flanking the brook
  const bankPebbles = sdf.union(
    [
      cylZ(BROOK_CENTER_X - 4.0, -8.5, MEADOW_TOP_Z - 0.5, MEADOW_TOP_Z + 0.5, 1.0),
      cylZ(BROOK_CENTER_X + 2.5, -6.5, MEADOW_TOP_Z - 0.5, MEADOW_TOP_Z + 0.5, 0.9),
      cylZ(BROOK_CENTER_X + 3.0, 12.5, MEADOW_TOP_Z - 0.5, MEADOW_TOP_Z + 0.5, 1.1),
      cylZ(BROOK_CENTER_X - 3.0, 15.5, MEADOW_TOP_Z - 0.5, MEADOW_TOP_Z + 0.5, 0.9),
    ],
    'hard',
  );
  const withBanks = sdf.paint(meadowPainted, {
    kind: 'inlay',
    mask: bankPebbles,
    mat: 'stone',
  });

  return sdf.subtract(withBanks, shallowCut, { blend: 'hard', cutMat: 'limestone' });
}

function makeBrookAndWaterfall(): SdfNode {
  // Sparkling turquoise brook with flat continuous top strictly at MEADOW_TOP_Z - 0.5
  const brookPath = sdf.sweep(
    [
      [BROOK_CENTER_X - 1.5, -13.0, MEADOW_TOP_Z - 1.0],
      [BROOK_CENTER_X - 0.5, -4.0, MEADOW_TOP_Z - 1.0],
      [BROOK_CENTER_X, 4.0, MEADOW_TOP_Z - 1.0],
      [BROOK_CENTER_X + 0.5, 12.0, MEADOW_TOP_Z - 1.0],
      [BROOK_CENTER_X, 20.0, MEADOW_TOP_Z - 1.0],
    ],
    2.5,
    { smooth: 0.5, mat: 'water' },
  );
  const springWater = cylZ(
    BROOK_CENTER_X - 1.5,
    -12.0,
    MEADOW_TOP_Z - 1.8,
    MEADOW_TOP_Z - 0.5,
    3.5,
    3.5,
    'water',
  );
  // Crisp flat water surface cap so zero bumps or dark spots appear along the brook
  const brookFlat = sdf.intersect(
    sdf.union([brookPath, springWater], { smooth: 0.35 }),
    slab(-40.0, 40.0, -40.0, 40.0, MEADOW_TOP_Z - 1.8, MEADOW_TOP_Z - 0.5),
    'hard',
  );

  // Crisp overhanging waterfall ribbon curving off the front cliff edge (x ≈ 10, y ≈ 19..22.5, z = 2.5..20.5)
  const fallRibbon = sdf.sweep(
    [
      [BROOK_CENTER_X, 18.0, MEADOW_TOP_Z - 1.0],
      [BROOK_CENTER_X, 20.8, MEADOW_TOP_Z - 1.5],
      [BROOK_CENTER_X, 22.2, 16.0],
      [BROOK_CENTER_X, 22.5, 9.5],
      [BROOK_CENTER_X, 22.5, 3.0],
    ],
    [2.1, 2.1, 2.0, 1.8, 1.5],
    { smooth: 0.5, mat: 'water' },
  );
  // Wide flat front-facing curtain lip so waterfall reads boldly at 1x pixel art
  const fallCurtain = slab(
    BROOK_CENTER_X - 2.0,
    BROOK_CENTER_X + 2.0,
    20.5,
    22.5,
    3.5,
    MEADOW_TOP_Z - 1.0,
    { radius: 0.6, mat: 'water' },
  );

  const waterMass = sdf.union([brookFlat, fallRibbon, fallCurtain], { smooth: 0.3 });
  // Keep water strictly <= MEADOW_TOP_Z - 0.5 so bridge/props never clip upward into water
  const waterCropped = sdf.intersect(
    waterMass,
    sdf.plane([0, 0, 1], MEADOW_TOP_Z - 0.5, 'water'),
    'hard',
  );

  // Foamy cream crest & falling mist puffs (sailCanvas)
  const foamCrest = sdf.union(
    [
      sdf.transform(sdf.ellipsoid([2.5, 1.1, 0.7], 'sailCanvas'), {
        pos: [BROOK_CENTER_X, 20.6, MEADOW_TOP_Z - 0.9],
      }),
      sdf.transform(sdf.ellipsoid([1.9, 1.5, 1.3], 'sailCanvas'), {
        pos: [BROOK_CENTER_X - 0.8, 22.5, 3.0],
      }),
      sdf.transform(sdf.ellipsoid([1.7, 1.3, 1.0], 'sailCanvas'), {
        pos: [BROOK_CENTER_X + 1.0, 22.5, 2.6],
      }),
      sdf.transform(sdf.ellipsoid([1.2, 1.2, 0.9], 'sailCanvas'), {
        pos: [BROOK_CENTER_X, 23.0, 4.5],
      }),
    ],
    { smooth: 0.35 },
  );

  // Vertical crisp white foam streaks painted down the waterfall curtain
  const withStreaks = sdf.paint(waterCropped, {
    kind: 'inlay',
    mask: sdf.union(
      [
        slab(BROOK_CENTER_X - 1.5, BROOK_CENTER_X - 1.0, 21.0, 24.0, 5.0, MEADOW_TOP_Z - 1.5),
        slab(BROOK_CENTER_X + 0.5, BROOK_CENTER_X + 1.0, 21.0, 24.0, 7.0, MEADOW_TOP_Z - 1.0),
      ],
      'hard',
    ),
    mat: 'sailCanvas',
  });

  return sdf.union([withStreaks, foamCrest], 'hard');
}

export function buildSkyIslandBase(): AuthoredVolumeIR {
  const b = createSceneBuilder(FLOATING_WINDMILL_PALETTE);
  const bedrock = b.definePart('island-bedrock', 'bedrock', makeIslandBedrock());
  const rim = b.definePart('island-limestone-rim', 'limestone', makeIslandLimestoneRim());
  const meadow = b.definePart('island-meadow', 'meadowGrass', makeIslandMeadowTop());
  const water = b.definePart('island-water', 'water', makeBrookAndWaterfall());
  b.place(bedrock);
  b.place(rim);
  b.place(meadow);
  b.place(water);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 2: Rustic Tapered Windmill Tower
// Local bounds: X in [-8.5, 8.5], Y in [-8.5, 9.5], Z in [0, 36.5]
// Axle protrudes forward along +Y ending cleanly at y = 9.5, z = 21.0
// ---------------------------------------------------------------------------

/** Helper: round porthole window with oak frame & glowing EMISSIVE interior facing along an axis. */
function makeRoundWindow(
  cx: number,
  cy: number,
  cz: number,
  dir: '+X' | '-X' | '+Y' | '-Y',
): SdfNode {
  if (dir === '+Y' || dir === '-Y') {
    const s = dir === '+Y' ? 1 : -1;
    const yA = cy + s * 0.8;
    const yB = cy + s * 1.5;
    const yMin = Math.min(yA, yB);
    const yMax = Math.max(yA, yB);
    const frame = sdf.transform(sdf.cylinder(1.5, 2.0, 2.0, { axis: 'Y', mat: 'woodDark' }), {
      pos: [cx, cy + s * 0.5, cz],
    });
    const trim = sdf.transform(sdf.cylinder(1.0, 2.3, 2.3, { axis: 'Y', mat: 'stone' }), {
      pos: [cx, cy, cz],
    });
    const glass = sdf.transform(sdf.cylinder(1.0, 1.35, 1.35, { axis: 'Y', mat: 'warmGlow' }), {
      pos: [cx, cy + s * 0.9, cz],
    });
    const crossH = slab(cx - 1.5, cx + 1.5, yMin, yMax, cz - 0.5, cz + 0.5, {
      mat: 'woodDark',
    });
    const crossV = slab(cx - 0.5, cx + 0.5, yMin, yMax, cz - 1.5, cz + 1.5, {
      mat: 'woodDark',
    });
    return sdf.union([trim, frame, glass, crossH, crossV], 'hard');
  }
  const s = dir === '+X' ? 1 : -1;
  const xA = cx + s * 0.8;
  const xB = cx + s * 1.5;
  const xMin = Math.min(xA, xB);
  const xMax = Math.max(xA, xB);
  const frame = sdf.transform(sdf.cylinder(1.5, 2.0, 2.0, { axis: 'X', mat: 'woodDark' }), {
    pos: [cx + s * 0.5, cy, cz],
  });
  const trim = sdf.transform(sdf.cylinder(1.0, 2.3, 2.3, { axis: 'X', mat: 'stone' }), {
    pos: [cx, cy, cz],
  });
  const glass = sdf.transform(sdf.cylinder(1.0, 1.35, 1.35, { axis: 'X', mat: 'warmGlow' }), {
    pos: [cx + s * 0.9, cy, cz],
  });
  const crossH = slab(xMin, xMax, cy - 1.5, cy + 1.5, cz - 0.5, cz + 0.5, {
    mat: 'woodDark',
  });
  const crossV = slab(xMin, xMax, cy - 0.5, cy + 0.5, cz - 1.5, cz + 1.5, {
    mat: 'woodDark',
  });
  return sdf.union([trim, frame, glass, crossH, crossV], 'hard');
}

function makeTowerBody(): SdfNode {
  // Lower weathered stone masonry base plinth (z = -0.01..5.5, r = 8.5 -> 7.5)
  const plinthBase = cylZ(0, 0, -0.01, 1.5, 8.5, 8.0, 'stone');
  const plinthWall = cylZ(0, 0, 1.0, 5.5, 8.0, 7.5, 'stone');
  // Subtle dark band / ledge on top of masonry plinth
  const plinthCap = cylZ(0, 0, 5.0, 6.0, 7.8, 7.6, 'limestone');

  // Tapered cream stucco tower body (z = 5.5..23.5, r = 7.3 -> 5.5)
  const stuccoShaft = cylZ(0, 0, 5.5, 23.5, 7.3, 5.5, 'stucco');

  // Mid horizontal dark oak belt beam & upper gallery collar
  const midBelt = cylZ(0, 0, 13.0, 14.0, 7.0, 6.8, 'woodDark');
  const eaveCollar = cylZ(0, 0, 22.5, 24.0, 6.0, 6.3, 'woodDark');

  // 4 diagonal-positioned vertical oak timber framing ribs (45/135/225/315 deg)
  const ribs: SdfNode[] = [];
  for (let i = 0; i < 4; i++) {
    const a = ((i * 90 + 45) * Math.PI) / 180;
    const x0 = Math.cos(a) * 6.9;
    const y0 = Math.sin(a) * 6.9;
    const x1 = Math.cos(a) * 5.4;
    const y1 = Math.sin(a) * 5.4;
    ribs.push(
      sdf.sweep(
        [
          [x0, y0, 5.5],
          [x1, y1, 23.0],
        ],
        0.55,
        { mat: 'woodDark' },
      ),
    );
  }

  // Cute rear-left stone chimney buttress for rich 360-degree silhouette
  const chimneyBase = slab(-7.5, -5.0, -5.5, -3.0, 0.5, 19.0, { mat: 'stone' });
  const chimneyCap = sdf.subtract(
    slab(-8.0, -4.5, -6.0, -2.5, 19.0, 20.0, { mat: 'limestone' }),
    slab(-7.0, -5.5, -5.0, -3.5, 18.5, 20.5),
    { blend: 'hard', cutMat: 'woodDark' },
  );

  return sdf.union(
    [plinthBase, plinthWall, plinthCap, stuccoShaft, midBelt, eaveCollar, ...ribs, chimneyBase, chimneyCap],
    'hard',
  );
}

function makeDoorAndWindows(): SdfNode {
  // Arched wooden front entrance door on +Y face (kept within y <= 9.0 to stay behind axle tip 9.5)
  const stoop = slab(-3.0, 3.0, 6.5, 9.0, -0.01, 1.0, { mat: 'stone' });
  const stoneFrame = sdf.union(
    [
      slab(-2.5, 2.5, 6.0, 8.0, 1.0, 5.5, { mat: 'stone' }),
      cylY(0, 6.0, 8.0, 5.5, 2.5, 2.5, 'stone'),
    ],
    'hard',
  );
  const doorSlab = sdf.union(
    [
      slab(-1.8, 1.8, 6.5, 8.3, 1.0, 5.2, { mat: 'woodDark' }),
      cylY(0, 6.5, 8.3, 5.2, 1.8, 1.8, 'woodDark'),
    ],
    'hard',
  );
  // Warm vertical planks hint + brass round doorknob + tiny upper glowing door peep-light
  const doorHandle = sdf.transform(sdf.ellipsoid(0.5, 'brass'), { pos: [1.1, 8.5, 3.2] });
  const doorWindow = cylY(0, 7.6, 8.5, 5.1, 0.75, 0.75, 'warmGlow');

  // Tiny iron porch lantern hanging above entrance arch
  const porchArm = slab(-0.5, 0.5, 6.5, 8.8, 8.5, 9.5, { mat: 'woodDark' });
  const porchGlow = sdf.transform(sdf.ellipsoid([0.7, 0.7, 0.85], 'warmGlow'), {
    pos: [0.0, 8.4, 7.7],
  });
  const porchCap = cylZ(0.0, 8.4, 8.2, 9.0, 0.9, 0.5, 'brass');

  // 360-degree warm EMISSIVE round windows around the tower circumference
  const winEastUpper = makeRoundWindow(5.8, 0.0, 17.5, '+X');
  const winEastLower = makeRoundWindow(6.6, 0.0, 9.5, '+X');
  const winWestUpper = makeRoundWindow(-5.8, 0.0, 17.5, '-X');
  const winWestLower = makeRoundWindow(-6.6, 0.0, 9.5, '-X');
  const winRearUpper = makeRoundWindow(0.0, -5.8, 17.5, '-Y');
  const winRearLower = makeRoundWindow(0.0, -6.6, 9.5, '-Y');
  // Front smaller upper window tucked cleanly beside/below hub line (off-center left/right pair)
  const winFrontL = makeRoundWindow(-3.5, 5.2, 11.0, '+Y');
  const winFrontR = makeRoundWindow(3.5, 5.2, 11.0, '+Y');

  return sdf.union(
    [
      stoop,
      stoneFrame,
      doorSlab,
      doorHandle,
      doorWindow,
      porchArm,
      porchGlow,
      porchCap,
      winEastUpper,
      winEastLower,
      winWestUpper,
      winWestLower,
      winRearUpper,
      winRearLower,
      winFrontL,
      winFrontR,
    ],
    'hard',
  );
}

function makeTowerRoof(): SdfNode {
  // Iconic Ghibli bell-flared conical terracotta shingled roof (z = 23.5..33.5)
  const roofProfile: Vec2[] = [
    [0.0, 33.5],
    [1.1, 32.0],
    [2.1, 30.0],
    [3.2, 28.0],
    [4.6, 26.0],
    [6.6, 24.5],
    [7.5, 23.8],
    [7.0, 23.2],
    [0.0, 23.2],
  ];
  const roofBase = sdf.revolve(roofProfile, { mat: 'roofTerra' });

  // Horizontal subtle shingle relief ridges / verdigris copper trim bands
  const roofStriped = sdf.paint(roofBase, {
    kind: 'stripes',
    coord: 'z',
    width: 1.5,
    mats: ['roofTerra', 'roofTerra'],
  });
  const copperTrim = sdf.union(
    [
      cylZ(0, 0, 23.2, 24.0, 7.2, 7.0, 'roofCopper'),
      cylZ(0, 0, 31.8, 33.5, 1.35, 0.7, 'roofCopper'),
    ],
    'hard',
  );
  // Verdigris spire & brass weathervane finial orb
  const spire = cylZ(0, 0, 33.0, 36.0, 0.65, 0.5, 'roofCopper');
  const finialOrb = sdf.transform(sdf.ellipsoid(0.85, 'brass'), { pos: [0, 0, 36.0] });

  return sdf.union([roofStriped, copperTrim, spire, finialOrb], 'hard');
}

function makeRotorAxleHousing(): SdfNode {
  // Timber dormer housing protruding forward along +Y right beneath roof eaves
  const housing = slab(-2.5, 2.5, 4.5, 7.5, 18.5, 23.5, { chamfer: 0.5, mat: 'woodDark' });
  const housingCap = slab(-3.0, 3.0, 4.5, 7.8, 22.8, 24.0, { mat: 'roofCopper' });

  // Sturdy horizontal oak rotor axle shaft protruding straight forward to exact y = TOWER_AXLE_END_Y (9.5)
  const axleShaft = cylY(0, 5.5, TOWER_AXLE_END_Y, TOWER_HUB_Z_LOCAL, 1.15, 1.05, 'woodDark');
  const axleBearing = cylY(0, 7.2, 8.2, TOWER_HUB_Z_LOCAL, 1.55, 1.55, 'brass');

  return sdf.union([housing, housingCap, axleShaft, axleBearing], 'hard');
}

export function buildWindmillTower(): AuthoredVolumeIR {
  const b = createSceneBuilder(FLOATING_WINDMILL_PALETTE);
  const body = b.definePart('mill-body', 'stucco', makeTowerBody());
  const trim = b.definePart('mill-door-windows', 'woodDark', makeDoorAndWindows());
  const roof = b.definePart('mill-roof', 'roofTerra', makeTowerRoof());
  const axle = b.definePart('mill-axle', 'woodDark', makeRotorAxleHousing());
  b.place(body);
  b.place(trim);
  b.place(roof);
  b.place(axle);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}
