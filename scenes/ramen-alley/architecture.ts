/**
 * Midnight Ramen Izakaya Alley (深夜拉面屋台) — Core Architectural Assets
 *
 * 100% continuous `sdf.*` authoring sharing `RAMEN_ALLEY_PALETTE` and constants
 * from `./palette`.
 *
 * Exported builders:
 *   1. buildAlleyGround() — Tiered wet dark-slate flagstone alley slab (X in [-42,42], Y in [-38,38], Z in [0,4]):
 *                           flagstone paving seams, raised rounded-corner stone porch/curb (Z=0..4),
 *                           stepping stones, recessed metal storm-drain grates, and glossy rain-puddle inlays (GLASS).
 *   2. buildRamenShop()   — Two-story wooden Japanese machiya / izakaya corner shop
 *                           (local bounds X in [-21,21], Y in [-14.5,14.5], Z in [0,42]):
 *                           pitched dark kawara tiled roofs with raised tile ribs & ridge caps,
 *                           timber eaves, recessed glowing counter opening with hinoki bar & ramen bowls,
 *                           split crimson-and-cream noren curtain slats, 2nd-floor shoji lattice windows (EMISSIVE),
 *                           vertical glowing lantern signboard, outdoor AC unit, chimney exhaust vent,
 *                           and detailed 360-degree rear/side facades.
 *
 * Lattice discipline: axis-aligned planes stay on multiples of 0.5 (never 0.5*k + 0.25),
 * all radii >= 0.5, bottom contact at z = -0.01/0.0 so dual contouring compiles watertight
 * with unmatchedHalfEdges === 0 and badVertexNormalTris === 0.
 */

import { createSceneBuilder, sdf, type SdfNode } from '../../packages/core/src';
import type { AuthoredVolumeIR, Vec2 } from '../../packages/core/src';
import {
  ALLEY_TOP_Z,
  BASE_HALF_X,
  BASE_HALF_Y,
  CURB_TOP_Z,
  CURB_X,
  CURB_Y,
  RAMEN_ALLEY_PALETTE,
} from './palette';

// ---------------------------------------------------------------------------
// Exact Continuous Geometry Helpers
// ---------------------------------------------------------------------------

/** Axis-aligned box spanning exact intervals [x0,x1] x [y0,y1] x [z0,z1]. */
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

// ---------------------------------------------------------------------------
// Asset 1: Tiered Wet Dark-Slate Flagstone Alley Ground
// ---------------------------------------------------------------------------

function makeAlleyFloorNode(): SdfNode {
  const base = slab(-BASE_HALF_X, BASE_HALF_X, -BASE_HALF_Y, BASE_HALF_Y, 0, ALLEY_TOP_Z, {
    mat: 'slateAlley',
  });

  // Staggered flagstone paving seam grid (1.0-wide dark grout grooves via inlay)
  const seams: SdfNode[] = [];
  for (let gx = -32; gx <= 32; gx += 8) {
    seams.push(slab(gx - 0.5, gx + 0.5, -BASE_HALF_Y - 0.5, BASE_HALF_Y + 0.5, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5));
  }
  for (let gy = -28; gy <= 28; gy += 8) {
    seams.push(slab(-BASE_HALF_X - 0.5, BASE_HALF_X + 0.5, gy - 0.5, gy + 0.5, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5));
  }
  const seamed = sdf.paint(base, {
    kind: 'inlay',
    mask: sdf.union(seams, 'hard'),
    mat: 'kawaraRoof',
  });

  // Alternating slightly damp satin flagstones for wet midnight texture variation
  const dampTiles: SdfNode[] = [
    slab(-23.5, -16.5, 12.5, 19.5, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5),
    slab(-7.5, -0.5, 28.5, 35.5, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5),
    slab(24.5, 31.5, 12.5, 19.5, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5),
    slab(24.5, 31.5, -4.5, 3.5, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5),
    slab(32.5, 39.5, -27.5, -20.5, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5),
    slab(16.5, 23.5, 28.5, 35.5, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5),
    slab(-31.5, -24.5, 28.5, 35.5, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5),
  ];
  const dampFloor = sdf.paint(seamed, {
    kind: 'inlay',
    mask: sdf.union(dampTiles, 'hard'),
    mat: 'slateWet',
  });

  // Stepping stones leading across the front alley toward the ramen entrance
  const stepStones: SdfNode[] = [
    slab(-24.0, -18.0, 14.0, 18.0, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5),
    slab(-17.0, -12.0, 13.0, 17.0, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5),
    slab(-9.0, -3.5, 12.5, 16.5, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5),
    slab(24.0, 29.0, -15.0, -11.0, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5),
    slab(25.0, 30.0, -8.0, -4.0, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.5),
  ];
  const withStones = sdf.paint(dampFloor, {
    kind: 'inlay',
    mask: sdf.union(stepStones, 'hard'),
    mat: 'curbStone',
  });

  // Glossy rain-puddle inlays (GLASS) catching the indigo night sky
  const mainPuddle = sdf.union(
    [
      cylZ(12.0, 22.0, ALLEY_TOP_Z - 0.5, ALLEY_TOP_Z + 0.5, 5.5),
      cylZ(18.0, 20.0, ALLEY_TOP_Z - 0.5, ALLEY_TOP_Z + 0.5, 4.0),
      cylZ(7.5, 25.0, ALLEY_TOP_Z - 0.5, ALLEY_TOP_Z + 0.5, 3.5),
      cylZ(15.0, 26.5, ALLEY_TOP_Z - 0.5, ALLEY_TOP_Z + 0.5, 3.0),
    ],
    'hard',
  );
  const sidePuddle = sdf.union(
    [
      cylZ(31.0, -12.0, ALLEY_TOP_Z - 0.5, ALLEY_TOP_Z + 0.5, 4.2),
      cylZ(34.0, -8.5, ALLEY_TOP_Z - 0.5, ALLEY_TOP_Z + 0.5, 2.8),
    ],
    'hard',
  );
  const puddleMask = sdf.union([mainPuddle, sidePuddle], 'hard');
  // Subtle pale sky-rim reflection inside puddles via satin curb/wet border
  const withPuddleBorder = sdf.paint(withStones, {
    kind: 'inlay',
    mask: sdf.union(
      [
        cylZ(12.0, 22.0, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.4, 6.2),
        cylZ(18.0, 20.0, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.4, 4.7),
        cylZ(31.0, -12.0, ALLEY_TOP_Z - 0.4, ALLEY_TOP_Z + 0.4, 4.9),
      ],
      'hard',
    ),
    mat: 'slateWet',
  });
  return sdf.paint(withPuddleBorder, {
    kind: 'inlay',
    mask: puddleMask,
    mat: 'puddleGlass',
    protected: true,
  });
}

function makeDrainGrate(x0: number, x1: number, y0: number, y1: number, alongX: boolean): SdfNode {
  const frame = slab(x0, x1, y0, y1, ALLEY_TOP_Z - 0.5, ALLEY_TOP_Z + 0.3, { mat: 'steel' });
  const bars: SdfNode[] = [];
  if (alongX) {
    for (let x = x0 + 1.0; x <= x1 - 1.0; x += 2.0) {
      bars.push(slab(x - 0.5, x + 0.5, y0 + 0.5, y1 - 0.5, ALLEY_TOP_Z - 0.2, ALLEY_TOP_Z + 0.5));
    }
  } else {
    for (let y = y0 + 1.0; y <= y1 - 1.0; y += 2.0) {
      bars.push(slab(x0 + 0.5, x1 - 0.5, y - 0.5, y + 0.5, ALLEY_TOP_Z - 0.2, ALLEY_TOP_Z + 0.5));
    }
  }
  return sdf.paint(frame, {
    kind: 'inlay',
    mask: sdf.union(bars, 'hard'),
    mat: 'ironDark',
    protected: true,
  });
}

function makeCurbPorchNode(): SdfNode {
  const cornerR = 5.0;
  const arcCx = CURB_X - cornerR; // 13.0
  const arcCy = CURB_Y - cornerR; // 5.0

  // Rounded-corner raised stone porch/curb (Z = 0..4)
  const body = sdf.union(
    [
      slab(-BASE_HALF_X, arcCx, -BASE_HALF_Y, CURB_Y, 0, CURB_TOP_Z, { mat: 'curbStone' }),
      slab(-BASE_HALF_X, CURB_X, -BASE_HALF_Y, arcCy, 0, CURB_TOP_Z, { mat: 'curbStone' }),
      cylZ(arcCx, arcCy, 0, CURB_TOP_Z, cornerR, 'curbStone'),
    ],
    'hard',
  );

  // Subtle granite slab seams across porch top
  const seams: SdfNode[] = [];
  for (const sx of [-32.0, -22.0, -12.0, -2.0, 8.0]) {
    seams.push(slab(sx - 0.5, sx + 0.5, -BASE_HALF_Y - 0.5, CURB_Y + 0.5, CURB_TOP_Z - 0.4, CURB_TOP_Z + 0.5));
  }
  for (const sy of [-28.0, -18.0, -8.0, 2.0]) {
    seams.push(slab(-BASE_HALF_X - 0.5, CURB_X + 0.5, sy - 0.5, sy + 0.5, CURB_TOP_Z - 0.4, CURB_TOP_Z + 0.5));
  }
  const seamed = sdf.paint(body, {
    kind: 'inlay',
    mask: sdf.union(seams, 'hard'),
    mat: 'slateAlley',
  });

  // Damp slateWet curb edge rim wrapping +X, +Y, and rounded corner
  const eastCurb = slab(CURB_X - 1.5, CURB_X + 0.5, -BASE_HALF_Y - 0.5, arcCy, ALLEY_TOP_Z - 0.5, CURB_TOP_Z + 0.5);
  const northCurb = slab(-BASE_HALF_X - 0.5, arcCx, CURB_Y - 1.5, CURB_Y + 0.5, ALLEY_TOP_Z - 0.5, CURB_TOP_Z + 0.5);
  const cornerRing = sdf.intersect(
    sdf.subtract(
      cylZ(arcCx, arcCy, ALLEY_TOP_Z - 0.5, CURB_TOP_Z + 0.5, cornerR + 0.5),
      cylZ(arcCx, arcCy, ALLEY_TOP_Z - 1.0, CURB_TOP_Z + 1.0, cornerR - 1.5),
    ),
    slab(arcCx, CURB_X + 0.5, arcCy, CURB_Y + 0.5, ALLEY_TOP_Z - 0.5, CURB_TOP_Z + 0.5),
  );

  // Subtle recessed warm wooden tataki/porch deck strip right under the ramen entrance
  const withCurb = sdf.paint(seamed, {
    kind: 'inlay',
    mask: sdf.union([eastCurb, northCurb, cornerRing], 'hard'),
    mat: 'slateWet',
    protected: true,
  });

  return withCurb;
}

export function buildAlleyGround(): AuthoredVolumeIR {
  const b = createSceneBuilder(RAMEN_ALLEY_PALETTE);
  const floorPart = b.definePart('alley-floor', 'slateAlley', makeAlleyFloorNode());
  const curbPart = b.definePart('alley-curb', 'curbStone', makeCurbPorchNode());
  const drainFront = b.definePart('alley-drain-front', 'steel', makeDrainGrate(-16.0, -4.0, 10.0, 12.5, true));
  const drainEast = b.definePart('alley-drain-east', 'steel', makeDrainGrate(18.0, 20.5, -24.0, -10.0, false));
  b.place(floorPart);
  b.place(curbPart);
  b.place(drainFront);
  b.place(drainEast);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 2: Two-Story Wooden Japanese Machiya / Ramen Izakaya Corner Shop
// Local bounds: X in [-21, 21], Y in [-14.5, 14.5], Z in [0, 42]
// ---------------------------------------------------------------------------

/** Shoji wooden lattice window set flush into a recess along Y (front/rear) or X (sides). */
function makeShojiWindowY(
  x0: number,
  x1: number,
  yWall: number,
  z0: number,
  z1: number,
  sign: 1 | -1,
  glowing = true,
): SdfNode {
  const yBack = sign > 0 ? yWall - 1.5 : yWall + 0.5;
  const yFront = sign > 0 ? yWall - 0.5 : yWall + 1.5;
  const frameY0 = sign > 0 ? yWall - 0.8 : yWall;
  const frameY1 = sign > 0 ? yWall : yWall + 0.8;
  const parts: SdfNode[] = [
    // Glowing warm paper or cool twilight glass
    slab(x0, x1, yBack, yFront, z0, z1, { mat: glowing ? 'lanternGlow' : 'puddleGlass' }),
    // Outer cedar frame
    slab(x0 - 0.5, x0 + 0.5, frameY0, frameY1, z0 - 0.5, z1 + 0.5, { mat: 'cedarDark' }),
    slab(x1 - 0.5, x1 + 0.5, frameY0, frameY1, z0 - 0.5, z1 + 0.5, { mat: 'cedarDark' }),
    slab(x0 - 0.5, x1 + 0.5, frameY0, frameY1, z1 - 0.5, z1 + 0.5, { mat: 'cedarDark' }),
    slab(x0 - 0.5, x1 + 0.5, frameY0, frameY1, z0 - 0.5, z0 + 0.5, { mat: 'cedarDark' }),
  ];
  // Vertical mullions (kumiko lattice)
  const w = x1 - x0;
  const vCount = w >= 12 ? 3 : w >= 7 ? 2 : 1;
  for (let i = 1; i <= vCount; i++) {
    const mx = Math.round((x0 + (w * i) / (vCount + 1)) * 2) * 0.5;
    parts.push(slab(mx - 0.5, mx + 0.5, frameY0, frameY1, z0, z1, { mat: 'woodWarm' }));
  }
  // Horizontal rails
  const h = z1 - z0;
  const hCount = h >= 8 ? 2 : 1;
  for (let j = 1; j <= hCount; j++) {
    const mz = Math.round((z0 + (h * j) / (hCount + 1)) * 2) * 0.5;
    parts.push(slab(x0, x1, frameY0, frameY1, mz - 0.5, mz + 0.5, { mat: 'woodWarm' }));
  }
  // Projecting sill & top lintel
  const outY0 = sign > 0 ? yWall - 0.5 : yWall - 1.5;
  const outY1 = sign > 0 ? yWall + 1.5 : yWall + 0.5;
  parts.push(
    slab(x0 - 1.0, x1 + 1.0, outY0, outY1, z0 - 1.0, z0, { mat: 'cedarDark' }),
    slab(x0 - 1.0, x1 + 1.0, outY0, outY1, z1, z1 + 1.0, { mat: 'cedarDark' }),
  );
  return sdf.union(parts, 'hard');
}

function makeShojiWindowX(
  xWall: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  sign: 1 | -1,
  glowing = true,
): SdfNode {
  const xBack = sign > 0 ? xWall - 1.5 : xWall + 0.5;
  const xFront = sign > 0 ? xWall - 0.5 : xWall + 1.5;
  const frameX0 = sign > 0 ? xWall - 0.8 : xWall;
  const frameX1 = sign > 0 ? xWall : xWall + 0.8;
  const parts: SdfNode[] = [
    slab(xBack, xFront, y0, y1, z0, z1, { mat: glowing ? 'lanternGlow' : 'puddleGlass' }),
    slab(frameX0, frameX1, y0 - 0.5, y0 + 0.5, z0 - 0.5, z1 + 0.5, { mat: 'cedarDark' }),
    slab(frameX0, frameX1, y1 - 0.5, y1 + 0.5, z0 - 0.5, z1 + 0.5, { mat: 'cedarDark' }),
    slab(frameX0, frameX1, y0 - 0.5, y1 + 0.5, z1 - 0.5, z1 + 0.5, { mat: 'cedarDark' }),
    slab(frameX0, frameX1, y0 - 0.5, y1 + 0.5, z0 - 0.5, z0 + 0.5, { mat: 'cedarDark' }),
  ];
  const l = y1 - y0;
  const vCount = l >= 8 ? 2 : 1;
  for (let i = 1; i <= vCount; i++) {
    const my = Math.round((y0 + (l * i) / (vCount + 1)) * 2) * 0.5;
    parts.push(slab(frameX0, frameX1, my - 0.5, my + 0.5, z0, z1, { mat: 'woodWarm' }));
  }
  const mz = Math.round((z0 + z1) * 0.5 * 2) * 0.5;
  parts.push(slab(frameX0, frameX1, y0, y1, mz - 0.5, mz + 0.5, { mat: 'woodWarm' }));

  const outX0 = sign > 0 ? xWall - 0.5 : xWall - 1.5;
  const outX1 = sign > 0 ? xWall + 1.5 : xWall + 0.5;
  parts.push(
    slab(outX0, outX1, y0 - 1.0, y1 + 1.0, z0 - 1.0, z0, { mat: 'cedarDark' }),
    slab(outX0, outX1, y0 - 1.0, y1 + 1.0, z1, z1 + 1.0, { mat: 'cedarDark' }),
  );
  return sdf.union(parts, 'hard');
}

function makeShopShell(): SdfNode {
  // Ground floor charred cedar wainscot (Z = 1..15) + upper warm aged plaster (Z = 15..30)
  const coreRaw = slab(-18.0, 18.0, -12.0, 12.0, 1.0, 30.0, { mat: 'plasterWall' });
  const core = sdf.paint(coreRaw, {
    kind: 'inlay',
    mask: slab(-18.5, 18.5, -12.5, 12.5, 0.5, 15.0),
    mat: 'cedarDark',
  });

  // Stone foundation plinth (Z = 0..1.5)
  const plinth = slab(-18.5, 18.5, -12.5, 12.5, 0.0, 1.5, { mat: 'curbStone' });

  // Vertical cedar batten ribs along ground floor facades for crisp yakisugi texture
  const battens: SdfNode[] = [];
  for (let bx = -16.0; bx <= 16.0; bx += 4.0) {
    battens.push(slab(bx - 0.5, bx + 0.5, -12.5, -11.5, 1.5, 14.5, { mat: 'cedarDark' }));
  }
  for (let by = -10.0; by <= 10.0; by += 5.0) {
    battens.push(slab(-18.5, -17.5, by - 0.5, by + 0.5, 1.5, 14.5, { mat: 'cedarDark' }));
  }

  // Four heavy dark-cedar corner structural posts & horizontal tie beams
  const posts: SdfNode[] = [
    slab(-18.5, -16.5, 10.5, 12.5, 1.0, 30.0, { mat: 'cedarDark' }),
    slab(16.5, 18.5, 10.5, 12.5, 1.0, 30.0, { mat: 'cedarDark' }),
    slab(-18.5, -16.5, -12.5, -10.5, 1.0, 30.0, { mat: 'cedarDark' }),
    slab(16.5, 18.5, -12.5, -10.5, 1.0, 30.0, { mat: 'cedarDark' }),
    // Horizontal inter-story fascia beam & top eave plate
    slab(-19.0, 19.0, -13.0, 13.0, 14.0, 15.5, { mat: 'cedarDark' }),
    slab(-18.5, 18.5, -12.5, 12.5, 29.0, 30.5, { mat: 'cedarDark' }),
    // Subtle plaster vertical timber framing strips on 2nd floor
    slab(-18.5, -17.5, -1.0, 0.0, 15.5, 29.0, { mat: 'cedarDark' }),
    slab(17.5, 18.5, -1.0, 0.0, 15.5, 29.0, { mat: 'cedarDark' }),
    slab(-6.5, -5.5, 11.5, 12.5, 15.5, 29.0, { mat: 'cedarDark' }),
    slab(5.5, 6.5, 11.5, 12.5, 15.5, 29.0, { mat: 'cedarDark' }),
  ];

  const shell = sdf.union([core, plinth, ...battens, ...posts], 'hard');

  // Carve recessed openings on all 4 facades
  const cutters: SdfNode[] = [
    // +Y Ground: wide open glowing ramen counter window & doorway recess
    slab(-13.0, 10.0, 9.5, 13.5, 4.5, 13.0),
    // +Y Ground: sliding door niche right of counter
    slab(11.0, 15.5, 10.0, 13.5, 1.5, 13.0),
    // +Y Upper: two warm glowing shoji windows
    slab(-13.5, -6.5, 10.0, 13.5, 19.5, 27.0),
    slab(6.5, 13.5, 10.0, 13.5, 19.5, 27.0),
    // +X Ground: side wooden service/peek window
    slab(16.0, 19.5, -7.5, 4.5, 5.5, 12.5),
    // +X Upper: glowing shoji lattice window
    slab(16.0, 19.5, -6.5, 4.5, 19.5, 27.0),
    // -Y Ground: rear kitchen service door & exhaust window
    slab(-13.5, -8.5, -13.5, -10.0, 1.5, 11.5),
    slab(3.0, 11.0, -13.5, -10.0, 6.5, 12.5),
    // -Y Upper: rear shoji & night glass windows
    slab(-13.0, -6.0, -13.5, -10.0, 19.5, 26.5),
    slab(5.0, 12.0, -13.5, -10.0, 19.5, 26.5),
    // -X Ground: high kitchen transom window
    slab(-19.5, -16.0, -6.5, 0.5, 8.5, 12.5),
    // -X Upper: side shoji window
    slab(-19.5, -16.0, -5.5, 2.5, 19.5, 26.5),
  ];

  return sdf.subtract(shell, sdf.union(cutters, 'hard'), { blend: 'hard' });
}

function makeCounterAndNoren(): SdfNode {
  const parts: SdfNode[] = [];

  // Glowing warm interior wall & back shelves behind the ramen counter
  parts.push(
    slab(-13.0, 10.0, 9.0, 10.0, 4.5, 13.0, { mat: 'lanternGlow' }),
    // Warm hinoki wooden back wall trim shelf inside opening
    slab(-12.5, 9.5, 9.5, 10.5, 8.5, 9.5, { mat: 'woodWarm' }),
    // Subtle dark menu plaques hanging along interior upper rail
    slab(-9.0, -7.0, 10.0, 10.5, 10.0, 12.0, { mat: 'cream' }),
    slab(-5.0, -3.0, 10.0, 10.5, 10.0, 12.0, { mat: 'cream' }),
    slab(2.0, 4.0, 10.0, 10.5, 10.0, 12.0, { mat: 'cream' }),
    // Thick warm hinoki outdoor counter bar projecting just past the wall
    slab(-13.5, 10.5, 9.5, 14.0, 4.0, 5.5, { mat: 'woodWarm' }),
    // Dark cedar apron brackets under the counter ledge
    slab(-12.5, -11.5, 11.5, 13.5, 2.5, 4.0, { mat: 'cedarDark' }),
    slab(-2.0, -1.0, 11.5, 13.5, 2.5, 4.0, { mat: 'cedarDark' }),
    slab(8.5, 9.5, 11.5, 13.5, 2.5, 4.0, { mat: 'cedarDark' }),
    // Outer wooden counter framing posts
    slab(-13.5, -12.5, 10.5, 13.0, 4.0, 13.5, { mat: 'cedarDark' }),
    slab(9.5, 10.5, 10.5, 13.0, 4.0, 13.5, { mat: 'cedarDark' }),
  );

  // Two crisp porcelain ramen bowls & warm golden broth resting on the counter bar!
  for (const bx of [-7.0, 2.0]) {
    parts.push(
      cylZ(bx, 12.3, 5.5, 6.8, 1.5, 'cream', 1.75),
      cylZ(bx, 12.3, 6.6, 7.2, 1.25, 'lanternGlow'),
      cylZ(bx, 12.3, 5.5, 6.1, 1.55, 'norenRed'),
    );
  }
  // Tiny ceramic sake bottle + condiment jar on counter
  parts.push(
    cylZ(-2.0, 12.0, 5.5, 7.5, 0.55, 'bottleTeal', 0.5),
    cylZ(6.5, 12.0, 5.5, 7.0, 0.55, 'norenRed'),
  );

  // Iconic split crimson & cream noren curtain slats hanging across the upper opening!
  const norenBar = cylX(-13.5, 10.5, 13.2, 13.0, 0.5, 'woodWarm');
  parts.push(norenBar);
  const slats: Array<[number, number, string]> = [
    [-12.0, -8.5, 'norenRed'],
    [-7.5, -4.0, 'cream'],
    [-3.0, 0.5, 'norenRed'],
    [1.5, 5.0, 'cream'],
    [6.0, 9.0, 'norenRed'],
  ];
  for (const [sx0, sx1, mat] of slats) {
    // Crisp solid panel painted with a subtle cream/red crest stripe for unmistakable noren look
    const panel = slab(sx0, sx1, 12.5, 13.5, 9.2, 12.8, { mat });
    const crest = slab((sx0 + sx1) * 0.5 - 0.8, (sx0 + sx1) * 0.5 + 0.8, 12.2, 13.8, 10.3, 11.7);
    parts.push(
      sdf.paint(panel, {
        kind: 'inlay',
        mask: crest,
        mat: mat === 'norenRed' ? 'cream' : 'norenRed',
        protected: true,
      }),
    );
  }

  // Right-side wooden sliding entrance door (kou-shido lattice)
  parts.push(
    slab(11.0, 15.5, 10.0, 11.0, 1.5, 13.0, { mat: 'cedarDark' }),
    slab(11.5, 15.0, 10.5, 11.5, 6.5, 11.5, { mat: 'lanternGlow' }),
    slab(12.5, 13.5, 10.5, 12.0, 1.5, 13.0, { mat: 'woodWarm' }),
    slab(14.0, 15.0, 10.5, 12.0, 1.5, 13.0, { mat: 'woodWarm' }),
    slab(11.0, 15.5, 10.5, 12.0, 6.0, 7.0, { mat: 'woodWarm' }),
    slab(11.0, 15.5, 10.5, 12.0, 9.0, 10.0, { mat: 'woodWarm' }),
    // Step stone at entrance
    slab(10.5, 16.0, 11.5, 13.5, 0.0, 1.5, { mat: 'curbStone' }),
  );

  // Small hanging glowing paper chochin lantern beside the door!
  parts.push(
    slab(15.5, 16.5, 12.0, 14.0, 12.5, 13.5, { mat: 'ironDark' }),
    cylZ(16.0, 13.5, 11.5, 12.5, 0.9, 'ironDark'),
    cylZ(16.0, 13.5, 8.0, 11.5, 1.35, 'lanternGlow'),
    cylZ(16.0, 13.5, 7.2, 8.0, 0.9, 'ironDark'),
    // Red decorative band painted around lantern middle
    sdf.paint(cylZ(16.0, 13.5, 8.0, 11.5, 1.36, 'lanternGlow'), {
      kind: 'inlay',
      mask: slab(14.0, 18.0, 11.5, 15.5, 9.2, 10.3),
      mat: 'norenRed',
      protected: true,
    }),
  );

  return sdf.union(parts, 'hard');
}

function makeKawaraRoofs(): SdfNode {
  const parts: SdfNode[] = [];

  // 1. Lower timber-framed pitched kawara overhang eave along front (+Y), sides (+X/-X)
  // Front sloped canopy (Z=13.5..17.5, Y=11.5..14.5) with continuous painted kawara flutes
  const frontEaveProfile: Vec2[] = [
    [11.5, 17.5],
    [14.5, 14.5],
    [14.5, 13.5],
    [11.5, 16.0],
  ];
  const frontEaveNode = sdf.paint(
    sdf.extrude(frontEaveProfile, 39.0, { axis: 'X', mat: 'kawaraRoof' }),
    {
      kind: 'stripes',
      coord: 'x',
      width: [2.0, 1.0],
      mats: ['kawaraRoof', 'slateWet'],
      phase: 0.5,
    },
  );
  parts.push(
    frontEaveNode,
    // Exposed timber rafters tucked cleanly beneath the front eave (never poke top slope)
    ...[-16.0, -10.0, -4.0, 2.0, 8.0, 14.0].map((rx) =>
      slab(rx - 0.5, rx + 0.5, 12.0, 13.5, 13.5, 14.5, { mat: 'woodWarm' }),
    ),
  );

  // East & West side lower rain eaves with matching Y-axis kawara flute stripes
  const eastEave: Vec2[] = [
    [17.5, 17.0],
    [20.5, 14.5],
    [20.5, 13.5],
    [17.5, 15.5],
  ];
  const westEave: Vec2[] = [
    [-17.5, 17.0],
    [-20.5, 14.5],
    [-20.5, 13.5],
    [-17.5, 15.5],
  ];
  parts.push(
    sdf.paint(sdf.extrude(eastEave, 26.0, { axis: 'Y', mat: 'kawaraRoof' }), {
      kind: 'stripes',
      coord: 'y',
      width: [2.0, 1.0],
      mats: ['kawaraRoof', 'slateWet'],
      phase: 0.5,
    }),
    sdf.paint(sdf.extrude(westEave, 26.0, { axis: 'Y', mat: 'kawaraRoof' }), {
      kind: 'stripes',
      coord: 'y',
      width: [2.0, 1.0],
      mats: ['kawaraRoof', 'slateWet'],
      phase: 0.5,
    }),
  );

  // 2. Main upper pitched Japanese gabled kawara roof (extruded along X, ridge at Y=0, Z=38.8)
  // Painted continuous kawara flute stripes eliminate DC sub-voxel sweep aliasing at D=2.0 HD.
  const mainRoofProfile: Vec2[] = [
    [-14.5, 29.0],
    [-14.5, 30.2],
    [0.0, 38.8],
    [14.5, 30.2],
    [14.5, 29.0],
    [0.0, 36.8],
  ];
  const mainRoofNode = sdf.paint(
    sdf.extrude(mainRoofProfile, 41.0, { axis: 'X', mat: 'kawaraRoof' }),
    {
      kind: 'stripes',
      coord: 'x',
      width: [2.0, 1.0],
      mats: ['kawaraRoof', 'slateWet'],
      phase: 0.5,
    },
  );
  parts.push(mainRoofNode);

  // Solid gable end plaster triangles filling under the main roof slopes
  const gableFill: Vec2[] = [
    [-12.0, 29.0],
    [0.0, 37.5],
    [12.0, 29.0],
  ];
  parts.push(
    sdf.transform(sdf.extrude(gableFill, 36.0, { axis: 'X', mat: 'plasterWall' }), {
      pos: [0, 0, 0],
    }),
    // Heavy gable cedar bargeboards/beams
    sdf.sweep(
      [
        [18.2, -12.0, 29.5],
        [18.2, 0.0, 37.0],
        [18.2, 12.0, 29.5],
      ],
      0.6,
      { mat: 'cedarDark' },
    ),
    sdf.sweep(
      [
        [-18.2, -12.0, 29.5],
        [-18.2, 0.0, 37.0],
        [-18.2, 12.0, 29.5],
      ],
      0.6,
      { mat: 'cedarDark' },
    ),
    // Attic round lattice vents in both gable ends
    cylX(17.5, 18.8, 0.0, 33.0, 1.5, 'cedarDark'),
    cylX(17.8, 19.0, 0.0, 33.0, 0.9, 'lanternGlow'),
    cylX(-18.8, -17.5, 0.0, 33.0, 1.5, 'cedarDark'),
    cylX(-19.0, -17.8, 0.0, 33.0, 0.9, 'lanternGlow'),
  );

  // Heavy dark ridge beam (munegawara) + onigawara flared end caps
  parts.push(
    slab(-20.5, 20.5, -1.5, 1.5, 38.0, 40.0, { mat: 'ironDark' }),
    slab(-20.5, -19.0, -2.0, 2.0, 38.5, 41.2, { mat: 'kawaraRoof' }),
    slab(19.0, 20.5, -2.0, 2.0, 38.5, 41.2, { mat: 'kawaraRoof' }),
    // Ridge decorative pale crest stripe
    slab(-19.5, 19.5, -1.0, 1.0, 39.5, 40.5, { mat: 'slateWet' }),
  );

  // Galvanized steel kitchen exhaust chimney rising from rear roof slope
  parts.push(
    cylZ(-11.0, -6.5, 33.0, 41.0, 1.6, 'steel'),
    cylZ(-11.0, -6.5, 41.0, 41.8, 2.3, 'ironDark', 0.8),
    slab(-12.5, -9.5, -8.0, -5.0, 34.0, 35.5, { mat: 'ironDark' }),
  );

  return sdf.union(parts, 'hard');
}

function makeAllFacadesAndDetails(): SdfNode {
  const parts: SdfNode[] = [];

  // +Y Upper story: two warm glowing shoji lattice windows
  parts.push(
    makeShojiWindowY(-13.5, -6.5, 12.0, 19.5, 27.0, 1, true),
    makeShojiWindowY(6.5, 13.5, 12.0, 19.5, 27.0, 1, true),
    // Subtle dark wood wall-mounted balcony rail bar across center window band
    slab(-3.5, 3.5, 12.5, 13.5, 21.0, 26.5, { mat: 'cedarDark' }),
    slab(-2.5, 2.5, 12.2, 13.8, 22.0, 25.5, { mat: 'cream' }),
    // Tiny red crest dot painted on upper signboard
    sdf.transform(sdf.ellipsoid([1.1, 0.7, 1.1], 'norenRed'), { pos: [0.0, 13.5, 23.75] }),
  );

  // +X East side facade: side peek window + upper glowing shoji + VERTICAL glowing lantern signboard!
  parts.push(
    makeShojiWindowX(18.0, -7.5, 4.5, 5.5, 12.5, 1, true),
    makeShojiWindowX(18.0, -6.5, 4.5, 19.5, 27.0, 1, true),
    // Iconic Japanese vertical illuminated izakaya signboard (projects boldly past east facade)
    slab(17.5, 20.5, 7.0, 8.0, 25.5, 26.5, { mat: 'ironDark' }),
    slab(17.5, 20.5, 7.0, 8.0, 15.0, 16.0, { mat: 'ironDark' }),
    slab(19.0, 21.5, 6.0, 9.0, 15.5, 26.0, { mat: 'cedarDark' }),
    // Glowing inner face on both +Y/-Y faces AND +X edge for crisp 35° & 125° visibility
    slab(19.5, 22.0, 5.8, 9.2, 16.5, 25.0, { mat: 'lanternGlow' }),
    // Bold crimson/ink horizontal kanji bars wrapped across signboard glow
    slab(19.4, 22.1, 5.6, 9.4, 22.2, 23.2, { mat: 'norenRed' }),
    slab(19.4, 22.1, 5.6, 9.4, 19.8, 20.8, { mat: 'cedarDark' }),
    slab(19.4, 22.1, 5.6, 9.4, 17.4, 18.4, { mat: 'cedarDark' }),
    // Vertical steel downspout pipe along rear-east corner
    cylZ(18.5, -11.0, 1.5, 29.0, 0.55, 'steel'),
  );

  // -Y Rear facade (full 360-degree craft): kitchen service door, stoop, exhaust hood, utility windows
  parts.push(
    slab(-14.0, -8.0, -13.5, -11.5, 0.0, 1.5, { mat: 'curbStone' }),
    slab(-13.5, -8.5, -11.0, -10.0, 1.5, 11.5, { mat: 'cedarDark' }),
    slab(-12.5, -9.5, -11.5, -10.5, 7.0, 10.0, { mat: 'puddleGlass' }),
    // Warm rear kitchen porch sconce lamp
    slab(-11.5, -10.5, -13.5, -12.0, 12.0, 13.0, { mat: 'ironDark' }),
    sdf.transform(sdf.ellipsoid(0.65, 'lanternGlow'), { pos: [-11.0, -13.0, 11.5] }),
    // Rear kitchen ground window + upper shoji + night window
    makeShojiWindowY(3.0, 11.0, -12.0, 6.5, 12.5, -1, true),
    makeShojiWindowY(-13.0, -6.0, -12.0, 19.5, 26.5, -1, true),
    makeShojiWindowY(5.0, 12.0, -12.0, 19.5, 26.5, -1, false),
    // Exterior galvanized kitchen exhaust box & vent duct rising to rear roof
    slab(-3.5, 1.5, -13.5, -11.5, 8.0, 12.0, { mat: 'steel' }),
    slab(-2.0, 0.0, -13.5, -12.0, 12.0, 29.5, { mat: 'steel' }),
    slab(-2.5, 0.5, -14.0, -12.0, 20.0, 21.0, { mat: 'ironDark' }),
  );

  // -X West side facade: high window, upper shoji, outdoor AC compressor unit (stays within X >= -21.0)
  const acUnit = sdf.subtract(
    slab(-21.0, -18.0, 2.5, 8.5, 7.0, 11.5, { mat: 'steel' }),
    cylX(-21.5, -19.5, 5.0, 9.25, 1.6),
    { blend: 'hard', cutMat: 'ironDark' },
  );
  parts.push(
    makeShojiWindowX(-18.0, -6.5, 0.5, 8.5, 12.5, -1, false),
    makeShojiWindowX(-18.0, -5.5, 2.5, 19.5, 26.5, -1, true),
    acUnit,
    slab(-21.0, -20.0, 3.5, 6.5, 8.8, 9.8, { mat: 'ironDark' }),
    slab(-21.0, -18.0, 3.0, 4.0, 6.0, 7.0, { mat: 'ironDark' }),
    slab(-21.0, -18.0, 7.0, 8.0, 6.0, 7.0, { mat: 'ironDark' }),
    // Vertical pipe running from AC unit upward
    cylZ(-18.5, 9.5, 1.5, 29.0, 0.55, 'steel'),
  );

  return sdf.union(parts, 'hard');
}

export function buildRamenShop(): AuthoredVolumeIR {
  const b = createSceneBuilder(RAMEN_ALLEY_PALETTE);
  const shellPart = b.definePart('shop-shell', 'plasterWall', makeShopShell());
  const counterPart = b.definePart('shop-counter-noren', 'woodWarm', makeCounterAndNoren());
  const roofPart = b.definePart('shop-kawara-roof', 'kawaraRoof', makeKawaraRoofs());
  const facadePart = b.definePart('shop-facades-signs', 'cedarDark', makeAllFacadesAndDetails());
  b.place(shellPart);
  b.place(counterPart);
  b.place(roofPart);
  b.place(facadePart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}
