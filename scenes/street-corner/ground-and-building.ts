/**
 * Sunlit Corner Café (阳光街角咖啡馆) — Core Architectural Assets
 *
 * 100% continuous `sdf.*` authoring using the shared `STREET_CORNER_PALETTE`
 * and coordinate constants from `./palette`.
 *
 * Exported builders:
 *   1. buildStreetGround()       — Double-level corner diorama base (X in [-44,44], Y in [-40,40], Z in [0,4]):
 *                                  asphalt road (Z=0..2) w/ 5 crosswalk stripes, 3 lane dashes & manhole,
 *                                  plus raised rounded-corner sidewalk (Z=0..4) w/ curbStone border & paving seams.
 *   2. buildCornerCafeBuilding() — Two-story corner café (main mass X in [-21,21], Y in [-15,15], Z in [0,42]):
 *                                  360-degree detailed facades (+Y front, +X corner street, -Y rear, -X side),
 *                                  brick wainscot, stucco walls, pilasters, belt course, recessed L-shopfront,
 *                                  striped awnings w/ iron brackets, hanging lit sign, flower boxes, balcony,
 *                                  teal shutters, downspouts, wall AC, rooftop AC, brick chimney & skylight.
 *
 * Lattice discipline: axis-aligned planes stay on integer (.0) or half-integer (.5)
 * coordinates (never 0.5*k + 0.25) and every radius/bevel is >= 0.5 so dual contouring
 * compiles watertight with unmatchedHalfEdges === 0 and badVertexNormalTris === 0.
 */

import { createSceneBuilder, sdf, type SdfNode } from '../../packages/core/src';
import type { AuthoredVolumeIR, Vec2 } from '../../packages/core/src';
import {
  BASE_HALF_X,
  BASE_HALF_Y,
  CURB_X,
  CURB_Y,
  ROAD_TOP_Z,
  SIDEWALK_TOP_Z,
  STREET_CORNER_PALETTE,
} from './palette';

// ---------------------------------------------------------------------------
// Exact Continuous Geometry Helpers
// ---------------------------------------------------------------------------

/** Exact continuous axis-aligned box spanning [minX, maxX] x [minY, maxY] x [minZ, maxZ]. */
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

/** Exact Z-aligned cylinder spanning [z0, z1] centered at (cx, cy). */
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

/** Exact X-aligned cylinder spanning [x0, x1] centered at (cy, cz). */
function cylX(
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  r: number,
  mat?: string,
): SdfNode {
  return sdf.transform(sdf.cylinder(x1 - x0, r, r, { axis: 'X', mat }), {
    pos: [(x0 + x1) * 0.5, cy, cz],
  });
}

/** Exact Y-aligned cylinder spanning [y0, y1] centered at (cx, cz). */
function cylY(
  cx: number,
  y0: number,
  y1: number,
  cz: number,
  r: number,
  mat?: string,
): SdfNode {
  return sdf.transform(sdf.cylinder(y1 - y0, r, r, { axis: 'Y', mat }), {
    pos: [cx, (y0 + y1) * 0.5, cz],
  });
}

/** Small lush flower box with foliage clusters & crimson blossoms along +Y or +X. */
function makeFlowerBox(
  cx: number,
  cy: number,
  zBottom: number,
  halfSpan: number,
  dir: '+Y' | '+X',
): SdfNode {
  const boxTop = zBottom + 1.5;
  if (dir === '+Y') {
    const planter = slab(cx - halfSpan, cx + halfSpan, cy - 1.0, cy + 1.0, zBottom, boxTop, {
      mat: 'woodWarm',
    });
    const soil = slab(cx - halfSpan + 0.5, cx + halfSpan - 0.5, cy - 0.5, cy + 0.5, boxTop - 0.5, boxTop + 0.5, {
      mat: 'woodDark',
    });
    const leafL = sdf.transform(sdf.ellipsoid([1.4, 1.0, 1.1], 'foliage'), {
      pos: [cx - halfSpan * 0.55, cy + 0.1, boxTop + 0.5],
    });
    const leafC = sdf.transform(sdf.ellipsoid([1.6, 1.1, 1.25], 'foliage'), {
      pos: [cx, cy + 0.2, boxTop + 0.7],
    });
    const leafR = sdf.transform(sdf.ellipsoid([1.4, 1.0, 1.05], 'foliage'), {
      pos: [cx + halfSpan * 0.55, cy + 0.1, boxTop + 0.45],
    });
    const fl1 = sdf.transform(sdf.ellipsoid(0.58, 'awningRed'), {
      pos: [cx - halfSpan * 0.52, cy + 0.85, boxTop + 1.05],
    });
    const fl2 = sdf.transform(sdf.ellipsoid(0.62, 'awningRed'), {
      pos: [cx + 0.15, cy + 0.95, boxTop + 1.35],
    });
    const fl3 = sdf.transform(sdf.ellipsoid(0.56, 'awningRed'), {
      pos: [cx + halfSpan * 0.52, cy + 0.8, boxTop + 0.95],
    });
    return sdf.union([planter, soil, leafL, leafC, leafR, fl1, fl2, fl3], 'hard');
  }

  const planter = slab(cx - 1.0, cx + 1.0, cy - halfSpan, cy + halfSpan, zBottom, boxTop, {
    mat: 'woodWarm',
  });
  const soil = slab(cx - 0.5, cx + 0.5, cy - halfSpan + 0.5, cy + halfSpan - 0.5, boxTop - 0.5, boxTop + 0.5, {
    mat: 'woodDark',
  });
  const leafL = sdf.transform(sdf.ellipsoid([1.0, 1.4, 1.1], 'foliage'), {
    pos: [cx + 0.1, cy - halfSpan * 0.55, boxTop + 0.5],
  });
  const leafC = sdf.transform(sdf.ellipsoid([1.1, 1.6, 1.25], 'foliage'), {
    pos: [cx + 0.2, cy, boxTop + 0.7],
  });
  const leafR = sdf.transform(sdf.ellipsoid([1.0, 1.4, 1.05], 'foliage'), {
    pos: [cx + 0.1, cy + halfSpan * 0.55, boxTop + 0.45],
  });
  const fl1 = sdf.transform(sdf.ellipsoid(0.58, 'awningRed'), {
    pos: [cx + 0.85, cy - halfSpan * 0.52, boxTop + 1.05],
  });
  const fl2 = sdf.transform(sdf.ellipsoid(0.62, 'awningRed'), {
    pos: [cx + 0.95, cy + 0.15, boxTop + 1.35],
  });
  const fl3 = sdf.transform(sdf.ellipsoid(0.56, 'awningRed'), {
    pos: [cx + 0.8, cy + halfSpan * 0.52, boxTop + 0.95],
  });
  return sdf.union([planter, soil, leafL, leafC, leafR, fl1, fl2, fl3], 'hard');
}

// ---------------------------------------------------------------------------
// Asset 1: Street Corner Ground (Road + Crosswalk + Lane Dashes + Manhole + Sidewalk)
// ---------------------------------------------------------------------------

function makeRoadNode(): SdfNode {
  const asphaltBase = slab(-BASE_HALF_X, BASE_HALF_X, -BASE_HALF_Y, BASE_HALF_Y, 0, ROAD_TOP_Z, {
    mat: 'asphalt',
  });

  // 5 crisp cream crosswalk stripes across front road (X in [-6, 12], Y in [17, 35], w=2, gap=2, len=18)
  const crosswalkStripes: SdfNode[] = [];
  for (let i = 0; i < 5; i++) {
    const x0 = -6.0 + i * 4.0;
    crosswalkStripes.push(slab(x0, x0 + 2.0, 17.0, 35.0, ROAD_TOP_Z - 0.5, ROAD_TOP_Z + 0.5));
  }

  // 3 clear cream dashed lane markings along right road (X = 36, Y in [-34, 6])
  const laneDashes: SdfNode[] = [
    slab(35.0, 37.0, -34.0, -24.0, ROAD_TOP_Z - 0.5, ROAD_TOP_Z + 0.5),
    slab(35.0, 37.0, -19.0, -9.0, ROAD_TOP_Z - 0.5, ROAD_TOP_Z + 0.5),
    slab(35.0, 37.0, -4.0, 6.0, ROAD_TOP_Z - 0.5, ROAD_TOP_Z + 0.5),
  ];

  const markingsMask = sdf.union([...crosswalkStripes, ...laneDashes], 'hard');
  return sdf.paint(asphaltBase, {
    kind: 'inlay',
    mask: markingsMask,
    mat: 'cream',
    protected: true,
  });
}

function makeManholeNode(): SdfNode {
  const mx = 28.0;
  const my = 24.0;
  const disk = cylZ(mx, my, 1.5, 2.3, 2.8, 'wroughtIron');

  // Subtle dark ring + cross recess pattern (inlay avoids thin-shell geometry)
  const outerRing = sdf.subtract(
    cylZ(mx, my, 2.0, 2.5, 2.2),
    cylZ(mx, my, 1.9, 2.6, 1.6),
  );
  const crossBars = sdf.union(
    [
      slab(mx - 0.5, mx + 0.5, my - 1.7, my + 1.7, 2.0, 2.5),
      slab(mx - 1.7, mx + 1.7, my - 0.5, my + 0.5, 2.0, 2.5),
    ],
    'hard',
  );
  const patternMask = sdf.subtract(outerRing, crossBars);
  const innerCrossMask = sdf.subtract(
    sdf.intersect(crossBars, cylZ(mx, my, 2.0, 2.5, 1.5)),
    cylZ(mx, my, 1.9, 2.6, 0.7),
  );

  return sdf.paint(
    sdf.paint(disk, { kind: 'inlay', mask: patternMask, mat: 'asphalt', protected: true }),
    { kind: 'inlay', mask: innerCrossMask, mat: 'curbStone' },
  );
}

function makeSidewalkNode(): SdfNode {
  const cornerR = 6.0;
  const arcCx = CURB_X - cornerR; // 10.0
  const arcCy = CURB_Y - cornerR; // 6.0

  // Exact rounded-corner sidewalk slab: two overlapping boxes + true circular quarter-arc cylinder
  const body = sdf.union(
    [
      slab(-BASE_HALF_X, arcCx, -BASE_HALF_Y, CURB_Y, 0, SIDEWALK_TOP_Z, { mat: 'sidewalk' }),
      slab(-BASE_HALF_X, CURB_X, -BASE_HALF_Y, arcCy, 0, SIDEWALK_TOP_Z, { mat: 'sidewalk' }),
      cylZ(arcCx, arcCy, 0, SIDEWALK_TOP_Z, cornerR, 'sidewalk'),
    ],
    'hard',
  );

  // Subtle architectural paving slab seams across the flat top surface (10-unit grid, 1.0-wide)
  const seamNodes: SdfNode[] = [];
  for (const sx of [-34.0, -24.0, -14.0, -4.0, 6.0]) {
    seamNodes.push(slab(sx - 0.5, sx + 0.5, -BASE_HALF_Y - 0.5, CURB_Y + 0.5, SIDEWALK_TOP_Z - 0.4, SIDEWALK_TOP_Z + 0.5));
  }
  for (const sy of [-30.0, -20.0, -10.0, 0.0]) {
    seamNodes.push(slab(-BASE_HALF_X - 0.5, CURB_X + 0.5, sy - 0.5, sy + 0.5, SIDEWALK_TOP_Z - 0.4, SIDEWALK_TOP_Z + 0.5));
  }
  const seamedSidewalk = sdf.paint(body, {
    kind: 'inlay',
    mask: sdf.union(seamNodes, 'hard'),
    mat: 'curbStone',
  });

  // 1.5-wide curbStone border wrapping the road-facing outer edge (+X, +Y, and rounded corner)
  const eastCurb = slab(CURB_X - 1.5, CURB_X + 0.5, -BASE_HALF_Y - 0.5, arcCy, ROAD_TOP_Z - 0.5, SIDEWALK_TOP_Z + 0.5);
  const northCurb = slab(-BASE_HALF_X - 0.5, arcCx, CURB_Y - 1.5, CURB_Y + 0.5, ROAD_TOP_Z - 0.5, SIDEWALK_TOP_Z + 0.5);
  const cornerRing = sdf.intersect(
    sdf.subtract(
      cylZ(arcCx, arcCy, ROAD_TOP_Z - 0.5, SIDEWALK_TOP_Z + 0.5, cornerR + 0.5),
      cylZ(arcCx, arcCy, ROAD_TOP_Z - 1.0, SIDEWALK_TOP_Z + 1.0, cornerR - 1.5),
    ),
    slab(arcCx, CURB_X + 0.5, arcCy, CURB_Y + 0.5, ROAD_TOP_Z - 0.5, SIDEWALK_TOP_Z + 0.5),
  );
  const curbMask = sdf.union([eastCurb, northCurb, cornerRing], 'hard');

  return sdf.paint(seamedSidewalk, {
    kind: 'inlay',
    mask: curbMask,
    mat: 'curbStone',
    protected: true,
  });
}

export function buildStreetGround(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);
  const roadPart = b.definePart('street-road', 'asphalt', makeRoadNode());
  const sidewalkPart = b.definePart('street-sidewalk', 'sidewalk', makeSidewalkNode());
  const manholePart = b.definePart('street-manhole', 'wroughtIron', makeManholeNode());
  b.place(roadPart);
  b.place(sidewalkPart);
  b.place(manholePart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 2: Two-Story Sunlit Corner Café Building
// Local bounds: main mass X in [-21, 21], Y in [-15, 15], Z in [0, 42] (base exact Z = 0)
// ---------------------------------------------------------------------------

function makeBuildingShell(): SdfNode {
  // Single clean main massing painted with brick wainscot (no coplanar internal seams on CSG subtract)
  const coreWall = sdf.paint(
    slab(-21.0, 21.0, -15.0, 15.0, 1.0, 36.0, { mat: 'stucco' }),
    {
      kind: 'inlay',
      mask: slab(-21.5, 21.5, -15.5, 15.5, 0.5, 5.0),
      mat: 'brick',
    },
  );

  // Projecting stone base plinth (Z = 0..1.0), wainscot cap band (Z = 4.5..5.5),
  // inter-story belt course (Z = 17.5..19.5), and roof cornice (Z = 35.0..36.5)
  const plinth = slab(-21.5, 21.5, -15.5, 15.5, 0.0, 1.0, { mat: 'curbStone' });
  const wainscotCap = slab(-21.5, 21.5, -15.5, 15.5, 4.5, 5.5, { mat: 'curbStone' });
  const beltCourse = slab(-22.0, 22.0, -16.0, 16.0, 17.5, 19.5, { mat: 'curbStone' });
  const cornice = slab(-22.0, 22.0, -16.0, 16.0, 35.0, 36.5, { mat: 'curbStone' });

  // 4 corner stone pilasters (slightly proud by 0.5 on each facade)
  const pilasters: SdfNode[] = [
    slab(-21.5, -18.5, 12.5, 15.5, 1.0, 35.0, { mat: 'curbStone' }),
    slab(18.5, 21.5, 12.5, 15.5, 1.0, 35.0, { mat: 'curbStone' }),
    slab(-21.5, -18.5, -15.5, -12.5, 1.0, 35.0, { mat: 'curbStone' }),
    slab(18.5, 21.5, -15.5, -12.5, 1.0, 35.0, { mat: 'curbStone' }),
  ];

  // Recessed flat roof parapet (stucco Z=36..38, overhanging terracotta brick cap Z=38..39)
  const parapetStucco = sdf.subtract(
    slab(-21.0, 21.0, -15.0, 15.0, 36.0, 38.0, { mat: 'stucco' }),
    slab(-19.0, 19.0, -13.0, 13.0, 35.5, 39.0),
  );
  const parapetCap = sdf.subtract(
    slab(-21.5, 21.5, -15.5, 15.5, 38.0, 39.0, { mat: 'brick' }),
    slab(-18.5, 18.5, -12.5, 12.5, 37.5, 39.5),
  );
  // Paint recessed flat roof floor asphalt cleanly inside parapet
  const shellWithRoofDeck = sdf.paint(
    sdf.union([coreWall, plinth, wainscotCap, beltCourse, cornice, ...pilasters, parapetStucco, parapetCap], 'hard'),
    {
      kind: 'inlay',
      mask: slab(-19.0, 19.0, -13.0, 13.0, 35.5, 36.5),
      mat: 'asphalt',
      protected: true,
    },
  );

  // All 360-degree door and window cavity cutters
  const cutters: SdfNode[] = [
    // +Y Ground: front entrance double door (depth 2.5)
    slab(-15.0, -7.0, 12.5, 16.5, 1.0, 13.0),
    // +Y Ground: large shopfront window cavity (depth 3.0)
    slab(-3.0, 17.0, 12.0, 16.5, 4.5, 14.0),
    // +X Ground: corner side shopfront window cavity (depth 3.0)
    slab(18.0, 22.5, -9.0, 9.0, 4.5, 14.0),
    // +Y Upper: left window (depth 2.5)
    slab(-14.0, -7.0, 12.5, 16.5, 23.0, 31.0),
    // +Y Upper: right French balcony window (depth 2.5)
    slab(5.5, 13.5, 12.5, 16.5, 20.5, 31.0),
    // +X Upper: teal-shuttered window (depth 2.5)
    slab(18.5, 22.5, -3.5, 3.5, 23.0, 31.0),
    // -Y Ground: rear service door (depth 2.5)
    slab(-13.5, -8.5, -16.5, -12.5, 1.0, 11.5),
    // -Y Ground: rear utility window (depth 2.5)
    slab(6.0, 12.0, -16.5, -12.5, 7.0, 13.0),
    // -Y Upper: two rear windows (depth 2.5)
    slab(-14.0, -8.0, -16.5, -12.5, 23.0, 30.0),
    slab(6.0, 12.0, -16.5, -12.5, 23.0, 30.0),
    // -X Ground: high transom utility window (depth 2.5)
    slab(-22.5, -18.5, -3.0, 3.0, 9.5, 13.5),
    // -X Upper: side window (depth 2.5)
    slab(-22.5, -18.5, -4.0, 2.0, 23.0, 30.0),
  ];

  return sdf.subtract(shellWithRoofDeck, sdf.union(cutters, 'hard'), { blend: 'hard' });
}

function makeFrontAndCornerStorefront(): SdfNode {
  const parts: SdfNode[] = [];

  // 1. +Y Double entrance door (x in [-15, -7], z in [0, 13])
  parts.push(
    // Stone threshold stoop (projects 2.0 forward)
    slab(-15.5, -6.5, 12.5, 17.0, 0.0, 1.0, { mat: 'curbStone' }),
    // Outer dark oak casing + header lintel
    slab(-15.5, -14.5, 13.0, 15.5, 1.0, 13.5, { mat: 'woodDark' }),
    slab(-7.5, -6.5, 13.0, 15.5, 1.0, 13.5, { mat: 'woodDark' }),
    slab(-15.5, -6.5, 13.0, 15.5, 12.5, 13.5, { mat: 'woodDark' }),
    // Double door oak lower panels + stiles + center mullion
    slab(-14.5, -7.5, 13.0, 14.0, 1.0, 6.0, { mat: 'woodDark' }),
    slab(-14.5, -7.5, 13.0, 14.0, 11.0, 12.5, { mat: 'woodDark' }),
    slab(-11.5, -10.5, 13.0, 14.5, 1.0, 12.5, { mat: 'woodDark' }),
    // Door upper glazing: cool glass left/right panes + warm interior transom strip
    slab(-14.5, -11.5, 12.5, 13.5, 6.0, 10.5, { mat: 'glass' }),
    slab(-10.5, -7.5, 12.5, 13.5, 6.0, 10.5, { mat: 'glass' }),
    slab(-14.5, -7.5, 12.5, 13.5, 10.5, 11.5, { mat: 'warmGlow' }),
    // Subtle warm brass/chrome handles
    cylZ(-12.0, 14.5, 5.0, 6.5, 0.5, 'warmGlow'),
    cylZ(-10.0, 14.5, 5.0, 6.5, 0.5, 'warmGlow'),
  );

  // 2. +Y Large Corner Shopfront Window (x in [-3, 17], z in [4.5, 14.0])
  parts.push(
    // Stone window sill
    slab(-3.5, 17.5, 12.0, 16.0, 3.5, 4.5, { mat: 'curbStone' }),
    // Warm honey-wood interior bar counter inside recess
    slab(-2.5, 16.5, 12.5, 14.0, 4.5, 6.0, { mat: 'woodWarm' }),
    // Outer oak surround & transom rail + vertical mullions (3 bays: [-2,3.5], [4.5,10], [11,16.5])
    slab(-3.0, -2.0, 12.5, 15.0, 4.5, 14.0, { mat: 'woodDark' }),
    slab(3.5, 4.5, 12.5, 15.0, 4.5, 14.0, { mat: 'woodDark' }),
    slab(10.0, 11.0, 12.5, 15.0, 4.5, 14.0, { mat: 'woodDark' }),
    slab(16.0, 17.0, 12.5, 15.0, 4.5, 14.0, { mat: 'woodDark' }),
    slab(-3.0, 17.0, 12.5, 15.0, 10.5, 11.5, { mat: 'woodDark' }),
    slab(-3.0, 17.0, 12.5, 15.0, 13.5, 14.5, { mat: 'woodDark' }),
    // Transoms (reflective glass) + warm glowing interior cafe back wall & lower glow strip
    slab(-2.0, 16.0, 12.0, 13.0, 11.5, 13.5, { mat: 'glass' }),
    // Bay 1: glass upper + warm interior glow lower
    slab(-2.0, 3.5, 12.0, 13.0, 8.0, 10.5, { mat: 'glass' }),
    slab(-2.0, 3.5, 12.0, 13.0, 6.0, 8.0, { mat: 'warmGlow' }),
    // Bay 2 (center focal bay): glowing amber interior core
    slab(4.5, 10.0, 12.0, 13.0, 6.0, 10.5, { mat: 'warmGlow' }),
    // Bay 3: glass upper + warm interior glow lower
    slab(11.0, 16.0, 12.0, 13.0, 8.0, 10.5, { mat: 'glass' }),
    slab(11.0, 16.0, 12.0, 13.0, 6.0, 8.0, { mat: 'warmGlow' }),
  );

  // 3. +X Side Corner Shopfront Window (y in [-9, 9], z in [4.5, 14.0])
  parts.push(
    slab(18.0, 22.0, -9.5, 9.5, 3.5, 4.5, { mat: 'curbStone' }),
    slab(18.5, 20.0, -8.5, 8.5, 4.5, 6.0, { mat: 'woodWarm' }),
    slab(18.5, 21.0, -9.0, -8.0, 4.5, 14.0, { mat: 'woodDark' }),
    slab(18.5, 21.0, -3.0, -2.0, 4.5, 14.0, { mat: 'woodDark' }),
    slab(18.5, 21.0, 2.0, 3.0, 4.5, 14.0, { mat: 'woodDark' }),
    slab(18.5, 21.0, 8.0, 9.0, 4.5, 14.0, { mat: 'woodDark' }),
    slab(18.5, 21.0, -9.0, 9.0, 10.5, 11.5, { mat: 'woodDark' }),
    slab(18.5, 21.0, -9.0, 9.0, 13.5, 14.5, { mat: 'woodDark' }),
    // Transoms + warm interior glow + glass panes
    slab(18.0, 19.0, -8.0, 8.0, 11.5, 13.5, { mat: 'glass' }),
    slab(18.0, 19.0, -8.0, -3.0, 8.0, 10.5, { mat: 'glass' }),
    slab(18.0, 19.0, -8.0, -3.0, 6.0, 8.0, { mat: 'warmGlow' }),
    slab(18.0, 19.0, -2.0, 2.0, 6.0, 10.5, { mat: 'warmGlow' }),
    slab(18.0, 19.0, 3.0, 8.0, 8.0, 10.5, { mat: 'glass' }),
    slab(18.0, 19.0, 3.0, 8.0, 6.0, 8.0, { mat: 'warmGlow' }),
  );

  return sdf.union(parts, 'hard');
}

function makeAwningsAndSign(): SdfNode {
  // +Y front sloped striped awning: x in [-16, 18], y in [15, 19.5], z in [13.5, 17.5]
  // axis 'X' maps (u, v, w) = (y, z, x)
  const frontWedge: Vec2[] = [
    [14.5, 17.5],
    [19.5, 14.5],
    [19.5, 13.5],
    [19.0, 13.5],
    [14.5, 16.0],
  ];
  const frontAwning = sdf.transform(
    sdf.paint(sdf.extrude(frontWedge, 34.0, { axis: 'X', mat: 'awningRed' }), {
      kind: 'stripes',
      coord: 'x',
      width: 3.0,
      mats: ['awningRed', 'cream'],
    }),
    { pos: [1.0, 0, 0] },
  );

  // 3 wrought-iron diagonal support brackets under +Y awning
  const frontBrackets: SdfNode[] = [];
  for (const bx of [-13.0, 1.0, 15.0]) {
    frontBrackets.push(
      slab(bx - 0.5, bx + 0.5, 14.5, 15.5, 11.5, 13.5, { mat: 'wroughtIron' }),
      sdf.sweep(
        [
          [bx, 15.0, 12.0],
          [bx, 18.5, 14.0],
        ],
        0.5,
        { mat: 'wroughtIron' },
      ),
    );
  }

  // Matching shorter striped side awning on +X over shopfront (stops at y=7.5 to clear hanging sign at y=11)
  // axis 'Y' maps (u, v, w) = (x, z, y)
  const sideWedge: Vec2[] = [
    [20.5, 17.5],
    [24.5, 14.5],
    [24.5, 13.5],
    [24.0, 13.5],
    [20.5, 16.0],
  ];
  const sideAwning = sdf.transform(
    sdf.paint(sdf.extrude(sideWedge, 17.0, { axis: 'Y', mat: 'awningRed' }), {
      kind: 'stripes',
      coord: 'y',
      width: 3.0,
      mats: ['awningRed', 'cream'],
    }),
    { pos: [0, -1.0, 0] },
  );

  const sideBrackets: SdfNode[] = [];
  for (const by of [-7.0, 5.0]) {
    sideBrackets.push(
      slab(20.5, 21.5, by - 0.5, by + 0.5, 11.5, 13.5, { mat: 'wroughtIron' }),
      sdf.sweep(
        [
          [21.0, by, 12.0],
          [23.5, by, 14.0],
        ],
        0.5,
        { mat: 'wroughtIron' },
      ),
    );
  }

  // Corner hanging double-sided circular café sign on +X wall near front corner (y=11, z=16)
  const signMount = slab(20.5, 21.5, 10.0, 12.0, 16.5, 19.5, { mat: 'wroughtIron' });
  const signArm = cylX(21.0, 26.0, 11.0, 18.5, 0.5, 'wroughtIron');
  const signBrace = sdf.sweep(
    [
      [21.0, 11.0, 16.5],
      [24.0, 11.0, 18.5],
    ],
    0.5,
    { mat: 'wroughtIron' },
  );
  const signDropL = cylZ(22.5, 11.0, 16.5, 18.5, 0.5, 'wroughtIron');
  const signDropR = cylZ(25.0, 11.0, 16.5, 18.5, 0.5, 'wroughtIron');
  const signDisk = sdf.paint(
    cylY(24.0, 10.5, 11.5, 15.5, 2.5, 'cream'),
    {
      kind: 'inlay',
      mask: cylY(24.0, 10.0, 12.0, 15.5, 1.8),
      mat: 'warmGlow',
      protected: true,
    },
  );

  return sdf.union(
    [
      frontAwning,
      ...frontBrackets,
      sideAwning,
      ...sideBrackets,
      signMount,
      signArm,
      signBrace,
      signDropL,
      signDropR,
      signDisk,
    ],
    'hard',
  );
}

function makeUpperAndSideFacades(): SdfNode {
  const parts: SdfNode[] = [];

  // 1. +Y Upper left recessed window (x in [-14, -7], z in [23, 31]) + sill + lintel + flower box
  parts.push(
    slab(-14.5, -6.5, 14.5, 16.0, 31.0, 32.0, { mat: 'curbStone' }),
    slab(-14.5, -6.5, 14.5, 16.5, 22.0, 23.0, { mat: 'curbStone' }),
    slab(-14.0, -7.0, 12.5, 13.5, 26.5, 31.0, { mat: 'glass' }),
    slab(-14.0, -7.0, 12.5, 13.5, 23.0, 26.5, { mat: 'warmGlow' }),
    slab(-11.0, -10.0, 13.0, 14.0, 23.0, 31.0, { mat: 'woodDark' }),
    slab(-14.0, -7.0, 13.0, 14.0, 26.5, 27.5, { mat: 'woodDark' }),
    makeFlowerBox(-10.5, 16.0, 23.0, 3.0, '+Y'),
  );

  // 2. +Y Upper right French window (x in [5.5, 13.5], z in [20.5, 31]) + wrought-iron balcony
  parts.push(
    slab(5.0, 14.0, 14.5, 16.0, 31.0, 32.0, { mat: 'curbStone' }),
    slab(5.5, 13.5, 12.5, 13.5, 25.5, 31.0, { mat: 'glass' }),
    slab(5.5, 13.5, 12.5, 13.5, 20.5, 25.5, { mat: 'warmGlow' }),
    slab(9.0, 10.0, 13.0, 14.0, 20.5, 31.0, { mat: 'woodDark' }),
    slab(5.5, 13.5, 13.0, 14.0, 25.5, 26.5, { mat: 'woodDark' }),
    // Protruding balcony stone slab
    slab(4.0, 15.0, 15.0, 19.0, 19.0, 20.5, { mat: 'curbStone' }),
    // Balcony wrought-iron top & bottom rails
    slab(4.0, 15.0, 18.0, 19.0, 24.0, 25.0, { mat: 'wroughtIron' }),
    slab(4.0, 5.0, 15.0, 19.0, 24.0, 25.0, { mat: 'wroughtIron' }),
    slab(14.0, 15.0, 15.0, 19.0, 24.0, 25.0, { mat: 'wroughtIron' }),
    slab(4.0, 15.0, 18.0, 19.0, 20.5, 21.5, { mat: 'wroughtIron' }),
    slab(4.0, 5.0, 15.0, 19.0, 20.5, 21.5, { mat: 'wroughtIron' }),
    slab(14.0, 15.0, 15.0, 19.0, 20.5, 21.5, { mat: 'wroughtIron' }),
  );
  // Vertical balcony pickets
  for (const px of [4.5, 6.5, 8.5, 10.5, 12.5, 14.5]) {
    parts.push(cylZ(px, 18.5, 20.5, 24.5, 0.5, 'wroughtIron'));
  }
  parts.push(
    cylZ(4.5, 16.5, 20.5, 24.5, 0.5, 'wroughtIron'),
    cylZ(14.5, 16.5, 20.5, 24.5, 0.5, 'wroughtIron'),
  );

  // 3. +X Upper window (y in [-3.5, 3.5], z in [23, 31]) + teal shutters + flower box
  const shutterSlats = sdf.union(
    [
      slab(20.5, 22.0, -7.0, 7.0, 24.0, 24.5),
      slab(20.5, 22.0, -7.0, 7.0, 26.0, 26.5),
      slab(20.5, 22.0, -7.0, 7.0, 28.0, 28.5),
      slab(20.5, 22.0, -7.0, 7.0, 30.0, 30.5),
    ],
    'hard',
  );
  parts.push(
    slab(20.5, 22.0, -4.0, 4.0, 31.0, 32.0, { mat: 'curbStone' }),
    slab(20.5, 22.5, -4.0, 4.0, 22.0, 23.0, { mat: 'curbStone' }),
    slab(18.5, 19.5, -3.5, 3.5, 26.5, 31.0, { mat: 'glass' }),
    slab(18.5, 19.5, -3.5, 3.5, 23.0, 26.5, { mat: 'warmGlow' }),
    slab(19.0, 20.0, -0.5, 0.5, 23.0, 31.0, { mat: 'woodDark' }),
    slab(19.0, 20.0, -3.5, 3.5, 26.5, 27.5, { mat: 'woodDark' }),
    sdf.paint(slab(20.5, 21.5, -6.5, -3.5, 23.0, 31.0, { mat: 'carTeal' }), {
      kind: 'inlay',
      mask: shutterSlats,
      mat: 'wroughtIron',
    }),
    sdf.paint(slab(20.5, 21.5, 3.5, 6.5, 23.0, 31.0, { mat: 'carTeal' }), {
      kind: 'inlay',
      mask: shutterSlats,
      mat: 'wroughtIron',
    }),
    makeFlowerBox(22.0, 0.0, 23.0, 3.0, '+X'),
  );

  // 4. -Y Rear facade (full 360-degree craft): service door, service light, utility window, 2 upper windows, downspout
  parts.push(
    // Rear service door + stone stoop + wall light
    slab(-14.0, -8.0, -17.0, -14.5, 0.0, 1.0, { mat: 'curbStone' }),
    slab(-14.0, -8.0, -15.5, -14.5, 11.5, 12.5, { mat: 'curbStone' }),
    slab(-13.5, -8.5, -14.0, -13.0, 1.0, 11.5, { mat: 'woodDark' }),
    slab(-12.5, -9.5, -14.0, -13.0, 7.0, 9.5, { mat: 'glass' }),
    slab(-11.5, -10.5, -16.0, -14.5, 12.5, 13.5, { mat: 'wroughtIron' }),
    sdf.transform(sdf.ellipsoid(0.65, 'warmGlow'), { pos: [-11.0, -15.5, 12.0] }),
    // Rear ground utility window
    slab(5.5, 12.5, -16.0, -14.5, 13.0, 14.0, { mat: 'curbStone' }),
    slab(5.5, 12.5, -16.0, -14.5, 6.0, 7.0, { mat: 'curbStone' }),
    slab(6.0, 12.0, -13.5, -12.5, 7.0, 13.0, { mat: 'glass' }),
    slab(8.5, 9.5, -14.0, -13.0, 7.0, 13.0, { mat: 'woodDark' }),
    slab(6.0, 12.0, -14.0, -13.0, 9.5, 10.5, { mat: 'woodDark' }),
    // Rear upper left window + teal shutters
    slab(-14.5, -7.5, -16.0, -14.5, 30.0, 31.0, { mat: 'curbStone' }),
    slab(-14.5, -7.5, -16.0, -14.5, 22.0, 23.0, { mat: 'curbStone' }),
    slab(-14.0, -8.0, -13.5, -12.5, 23.0, 30.0, { mat: 'glass' }),
    slab(-11.5, -10.5, -14.0, -13.0, 23.0, 30.0, { mat: 'woodDark' }),
    slab(-14.0, -8.0, -14.0, -13.0, 26.0, 27.0, { mat: 'woodDark' }),
    slab(-16.5, -14.0, -15.5, -14.5, 23.0, 30.0, { mat: 'carTeal' }),
    slab(-8.0, -5.5, -15.5, -14.5, 23.0, 30.0, { mat: 'carTeal' }),
    // Rear upper right window
    slab(5.5, 12.5, -16.0, -14.5, 30.0, 31.0, { mat: 'curbStone' }),
    slab(5.5, 12.5, -16.0, -14.5, 22.0, 23.0, { mat: 'curbStone' }),
    slab(6.0, 12.0, -13.5, -12.5, 23.0, 30.0, { mat: 'glass' }),
    slab(8.5, 9.5, -14.0, -13.0, 23.0, 30.0, { mat: 'woodDark' }),
    slab(6.0, 12.0, -14.0, -13.0, 26.0, 27.0, { mat: 'woodDark' }),
    // Vertical galvanized downspout along rear-left wall (clears pilaster at x=-18.5)
    cylZ(-17.5, -15.5, 2.0, 36.0, 0.6, 'chrome'),
    sdf.sweep(
      [
        [-17.5, -15.5, 2.5],
        [-17.5, -16.5, 1.0],
      ],
      0.6,
      { mat: 'chrome' },
    ),
    slab(-18.5, -16.5, -16.5, -14.5, 10.0, 11.0, { mat: 'wroughtIron' }),
    slab(-18.5, -16.5, -16.5, -14.5, 22.0, 23.0, { mat: 'wroughtIron' }),
    slab(-18.5, -16.5, -16.5, -14.5, 32.0, 33.0, { mat: 'wroughtIron' }),
  );

  // 5. -X Left facade: high transom window, upper window, vintage wall AC unit, downspout
  const wallAcHousing = sdf.subtract(
    slab(-24.0, -21.0, 3.0, 9.0, 11.0, 15.0, { mat: 'chrome' }),
    cylX(-24.5, -22.5, 5.5, 13.0, 1.5),
    { blend: 'hard', cutMat: 'wroughtIron' },
  );
  parts.push(
    // Ground high utility window
    slab(-22.0, -20.5, -3.5, 3.5, 8.5, 9.5, { mat: 'curbStone' }),
    slab(-22.0, -20.5, -3.5, 3.5, 13.5, 14.5, { mat: 'curbStone' }),
    slab(-19.5, -18.5, -3.0, 3.0, 9.5, 13.5, { mat: 'glass' }),
    slab(-20.0, -19.0, -0.5, 0.5, 9.5, 13.5, { mat: 'woodDark' }),
    // Upper side window
    slab(-22.0, -20.5, -4.5, 2.5, 30.0, 31.0, { mat: 'curbStone' }),
    slab(-22.0, -20.5, -4.5, 2.5, 22.0, 23.0, { mat: 'curbStone' }),
    slab(-19.5, -18.5, -4.0, 2.0, 23.0, 30.0, { mat: 'glass' }),
    slab(-20.0, -19.0, -1.5, -0.5, 23.0, 30.0, { mat: 'woodDark' }),
    slab(-20.0, -19.0, -4.0, 2.0, 26.0, 27.0, { mat: 'woodDark' }),
    // Vintage wall-mounted AC unit + grille bar + iron mounting brackets
    wallAcHousing,
    slab(-24.0, -23.0, 4.0, 7.0, 12.5, 13.5, { mat: 'wroughtIron' }),
    slab(-24.0, -21.0, 3.5, 4.5, 10.0, 11.0, { mat: 'wroughtIron' }),
    slab(-24.0, -21.0, 7.5, 8.5, 10.0, 11.0, { mat: 'wroughtIron' }),
    // Side vertical vent/drain pipe
    cylZ(-21.5, -10.0, 2.0, 36.0, 0.6, 'chrome'),
    sdf.sweep(
      [
        [-21.5, -10.0, 2.5],
        [-22.5, -10.0, 1.0],
      ],
      0.6,
      { mat: 'chrome' },
    ),
    slab(-22.5, -20.5, -11.0, -9.0, 14.0, 15.0, { mat: 'wroughtIron' }),
    slab(-22.5, -20.5, -11.0, -9.0, 28.0, 29.0, { mat: 'wroughtIron' }),
  );

  return sdf.union(parts, 'hard');
}

function makeRoofDetails(): SdfNode {
  // 1. Galvanized metal rooftop AC unit (right-rear corner) w/ circular fan recess, grille & curved conduit
  const acPad = slab(6.5, 15.5, -10.5, -3.5, 36.0, 36.5, { mat: 'curbStone' });
  const acBody = sdf.subtract(
    slab(7.0, 15.0, -10.0, -4.0, 36.5, 41.0, { mat: 'chrome' }),
    cylZ(11.0, -7.0, 40.0, 42.0, 2.0),
    { blend: 'hard', cutMat: 'wroughtIron' },
  );
  const acGrille = sdf.union(
    [
      slab(9.0, 13.0, -7.5, -6.5, 40.5, 41.0, { mat: 'wroughtIron' }),
      slab(10.5, 11.5, -9.0, -5.0, 40.5, 41.0, { mat: 'wroughtIron' }),
    ],
    'hard',
  );
  const acPipe = sdf.sweep(
    [
      [15.0, -7.0, 38.0],
      [17.5, -7.0, 38.0],
      [18.5, -10.5, 38.0],
      [18.5, -12.5, 36.5],
    ],
    0.55,
    { smooth: 0.5, mat: 'chrome' },
  );

  // 2. Short terracotta brick chimney (left-rear corner) w/ stone cap & dark flue
  const chimneyShaft = slab(-14.5, -9.5, -10.0, -6.0, 36.0, 40.5, { mat: 'brick' });
  const chimneyCap = sdf.subtract(
    slab(-15.0, -9.0, -10.5, -5.5, 40.5, 41.5, { mat: 'curbStone' }),
    slab(-13.5, -10.5, -9.0, -7.0, 39.5, 42.5),
    { blend: 'hard', cutMat: 'wroughtIron' },
  );

  // 3. Rooftop access skylight box (stone curb + framed glass top)
  const skylightCurb = slab(-5.0, 4.0, -4.0, 4.0, 36.0, 38.0, { mat: 'curbStone' });
  const skylightGlass = slab(-4.5, 3.5, -3.5, 3.5, 38.0, 39.0, { mat: 'glass' });
  const skylightFrame = sdf.union(
    [
      sdf.subtract(
        slab(-5.0, 4.0, -4.0, 4.0, 38.0, 39.0, { mat: 'wroughtIron' }),
        slab(-4.0, 3.0, -3.0, 3.0, 37.5, 39.5),
      ),
      slab(-1.0, 0.0, -4.0, 4.0, 38.5, 39.5, { mat: 'wroughtIron' }),
    ],
    'hard',
  );

  return sdf.union([acPad, acBody, acGrille, acPipe, chimneyShaft, chimneyCap, skylightCurb, skylightGlass, skylightFrame], 'hard');
}

export function buildCornerCafeBuilding(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);
  const shellPart = b.definePart('cafe-shell', 'stucco', makeBuildingShell());
  const storefrontPart = b.definePart('cafe-storefront', 'woodDark', makeFrontAndCornerStorefront());
  const awningsPart = b.definePart('cafe-awnings-sign', 'awningRed', makeAwningsAndSign());
  const facadesPart = b.definePart('cafe-upper-side-facades', 'curbStone', makeUpperAndSideFacades());
  const roofPart = b.definePart('cafe-roof-details', 'chrome', makeRoofDetails());
  b.place(shellPart);
  b.place(storefrontPart);
  b.place(awningsPart);
  b.place(facadesPart);
  b.place(roofPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}
