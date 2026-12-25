/**
 * Cliffside Lighthouse Cove (悬崖灯塔海湾) — Maritime Props, Pier, Vessels & Foliage
 *
 * 100% continuous `sdf.*` authoring using `LIGHTHOUSE_COVE_PALETTE`.
 *
 * Exported builders:
 *   1. buildWoodenPier()   — Weathered timber dock on pilings extending east over cove water
 *                            (deck top at local Z = PIER_DECK_HEIGHT = 3.0), plank seams,
 *                            iron mooring bollards, coiled rope, and dockside EMISSIVE lantern post.
 *   2. buildFishingBoat()  — Sculpted curved-hull coastal wooden trawler (whitewash + navy hull,
 *                            red waterline trim, wheelhouse with GLASS windows, timber mast +
 *                            lifebuoy ring, wooden fish crate on deck).
 *   3. buildCoastalPine()  — Wind-swept coastal pine with curved trunk & layered stylized SDF
 *                            foliage pads (shared mesh instanced twice with varied yaw/scale).
 *   4. buildHarborBuoy()   — Red-and-white floating navigation bell buoy with iron frame & EMISSIVE tip.
 *   5. buildPierCrates()   — Weathered wooden harbor crates & iron-banded fish barrel.
 *   6. buildBeachedSkiff() — Rustic wooden coastal dinghy pulled onto the sandy cove beach w/ oars.
 */

import { createSceneBuilder, sdf, type SdfNode } from '../../packages/core/src';
import type { AuthoredVolumeIR, Axis, Vec2 } from '../../packages/core/src';
import { LIGHTHOUSE_COVE_PALETTE, PIER_DECK_HEIGHT } from './palette';

// ---------------------------------------------------------------------------
// Lattice-Safe Continuous Geometry Helpers
// ---------------------------------------------------------------------------

function spanBox(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  opts?: { radius?: number; chamfer?: number; mat?: string },
): SdfNode {
  return sdf.transform(sdf.box([x1 - x0, y1 - y0, z1 - z0], opts), {
    pos: [(x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5],
  });
}

function spanCyl(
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
// 1. Weathered Wooden Pier
//    Local bounds: X in [-14, 14], Y in [-6, 6], Z in [0, 12]
//    Deck top sits at local Z = PIER_DECK_HEIGHT (3.0)
// ---------------------------------------------------------------------------

export function buildWoodenPier(): AuthoredVolumeIR {
  const b = createSceneBuilder(LIGHTHOUSE_COVE_PALETTE);

  // Dark weathered timber pilings along both sides extending from z = -0.01 to 4.5
  const pilings: SdfNode[] = [];
  for (const px of [-12.0, -4.0, 4.0, 12.0]) {
    for (const py of [-4.5, 4.5]) {
      // Corner bollard pilings rise taller above deck as mooring posts
      const topZ = px === 12.0 || px === -12.0 ? 5.0 : 4.0;
      pilings.push(spanCyl('Z', -0.01, topZ, px, py, 1.0, 0.9, 'timberDark'));
      // Rope wrapping collar on outer pilings
      if (px === 12.0 && py === 4.5) {
        pilings.push(spanCyl('Z', 3.5, 4.2, px, py, 1.15, 1.15, 'timberWarm'));
      }
    }
  }

  // Horizontal stringer beams under deck
  const stringers = sdf.union(
    [
      spanBox(-13.5, 13.5, -4.5, -3.5, 1.0, 2.0, { mat: 'timberDark' }),
      spanBox(-13.5, 13.5, 3.5, 4.5, 1.0, 2.0, { mat: 'timberDark' }),
    ],
    'hard',
  );

  // Planked deck slab (z = 2.0..3.0) with crisp transverse plank seam inlays
  const deckRaw = spanBox(-14.0, 14.0, -5.5, 5.5, 2.0, PIER_DECK_HEIGHT, { mat: 'timberWarm' });
  const seamBars: SdfNode[] = [];
  for (let x = -12.0; x <= 12.0; x += 3.0) {
    seamBars.push(spanBox(x - 0.5, x + 0.5, -6.0, 6.0, 2.5, 3.5));
  }
  const deck = sdf.paint(deckRaw, {
    kind: 'inlay',
    mask: sdf.union(seamBars, 'hard'),
    mat: 'timberDark',
    protected: true,
  });

  // Two dark iron T-bollards along the +Y mooring edge (for the fishing boat!)
  const bollards = sdf.union(
    [
      spanCyl('Z', 2.5, 4.5, -1.0, 4.0, 0.65, 0.55, 'iron'),
      spanCyl('Z', 4.0, 4.5, -1.0, 4.0, 1.0, 1.0, 'iron'),
      spanCyl('Z', 2.5, 4.5, 8.0, 4.0, 0.65, 0.55, 'iron'),
      spanCyl('Z', 4.0, 4.5, 8.0, 4.0, 1.0, 1.0, 'iron'),
    ],
    'hard',
  );

  // Coiled mooring rope resting neatly on the pier deck
  const ropeCoil = sdf.subtract(
    spanCyl('Z', 2.8, 4.0, 4.0, -2.0, 1.8, 1.8, 'timberWarm'),
    spanCyl('Z', 2.5, 4.5, 4.0, -2.0, 0.8, 0.8),
    { blend: 'hard' },
  );

  // Dockside wooden/iron lantern post at outer SE corner (12.0, -4.5) rising to z = 12.5
  const lampPost = spanCyl('Z', 4.5, 10.5, 12.0, -4.5, 0.55, 0.5, 'timberDark');
  const lampCap = spanCyl('Z', 10.5, 12.0, 12.0, -4.5, 1.5, 0.6, 'iron');
  const lampGlow = spanCyl('Z', 8.5, 10.5, 12.0, -4.5, 1.05, 1.05, 'beaconGlow');
  const lampBase = spanCyl('Z', 8.0, 8.5, 12.0, -4.5, 1.25, 1.05, 'iron');

  const woodPart = b.definePart(
    'pier-wood',
    'timberWarm',
    sdf.union([...pilings, stringers, deck, ropeCoil, lampPost], 'hard'),
  );
  const ironPart = b.definePart(
    'pier-iron',
    'iron',
    sdf.union([bollards, lampCap, lampBase, lampGlow], 'hard'),
  );

  b.place(woodPart);
  b.place(ironPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 2. Sculpted Coastal Wooden Fishing Boat / Trawler (bow facing +X)
//    Local bounds: X in [-11, 11], Y in [-5, 5], Z in [0, 15]
// ---------------------------------------------------------------------------

export function buildFishingBoat(): AuthoredVolumeIR {
  const b = createSceneBuilder(LIGHTHOUSE_COVE_PALETTE);

  // Curved hull profile extruded along Z then sculpted with bow taper
  const hullPlan: Vec2[] = [
    [-9.5, -3.5],
    [4.0, -4.0],
    [9.5, -1.5],
    [10.5, 0.0],
    [9.5, 1.5],
    [4.0, 4.0],
    [-9.5, 3.5],
  ];
  const lowerHullRaw = sdf.extrude(hullPlan, 4.5, { axis: 'Z', mat: 'navyHull' });
  const lowerHull = sdf.transform(lowerHullRaw, { pos: [0, 0, 2.24] });

  // Crisp red waterline stripe & whitewash upper gunwale band
  const hullWithStripe = sdf.paint(
    sdf.paint(lowerHull, {
      kind: 'inlay',
      mask: spanBox(-11.5, 11.5, -5.0, 5.0, 1.5, 2.5),
      mat: 'lighthouseRed',
      protected: true,
    }),
    {
      kind: 'inlay',
      mask: spanBox(-11.5, 11.5, -5.0, 5.0, 3.5, 5.0),
      mat: 'whitewash',
      protected: true,
    },
  );

  // Recessed wooden deck carved cleanly inside gunwales
  const deckCut = sdf.transform(
    sdf.extrude(
      [
        [-8.5, -2.5],
        [3.5, -3.0],
        [8.5, 0.0],
        [3.5, 3.0],
        [-8.5, 2.5],
      ],
      2.5,
      { axis: 'Z' },
    ),
    { pos: [0, 0, 4.75] },
  );
  const hullHollow = sdf.subtract(hullWithStripe, deckCut, {
    blend: 'hard',
    cutMat: 'timberWarm',
  });

  // Compact whitewash wheelhouse cabin (aft-center) with glass wrap-around windows & slate roof
  const cabinBox = spanBox(-6.5, -0.5, -2.5, 2.5, 3.5, 9.0, { mat: 'whitewash' });
  const cabinWithGlass = sdf.paint(cabinBox, {
    kind: 'inlay',
    mask: sdf.union(
      [
        // Forward windshield (+X)
        spanBox(-1.5, 0.0, -2.0, 2.0, 6.0, 8.0),
        // Side windows (±Y)
        spanBox(-5.5, -1.5, -3.0, 3.0, 6.0, 8.0),
      ],
      'hard',
    ),
    mat: 'glass',
    requireHit: true,
    protected: true,
  });
  const cabinRoof = spanBox(-7.0, 0.0, -3.0, 3.0, 9.0, 10.0, { mat: 'slateRoof' });
  const cabinLight = spanCyl('Z', 10.0, 11.0, -3.5, 0.0, 0.65, 0.65, 'beaconGlow');

  // Timber mast + horizontal yardarm boom + small glowing masthead lamp
  const mast = spanCyl('Z', 3.5, 14.5, 2.0, 0.0, 0.55, 0.5, 'timberDark');
  const boom = spanCyl('X', -3.5, 6.5, 0.0, 11.5, 0.5, 0.5, 'timberDark');
  const mastLamp = spanCyl('Z', 14.0, 15.0, 2.0, 0.0, 0.6, 0.6, 'beaconGlow');

  // Iconic red-and-white lifebuoy ring hung on the wheelhouse side (+Y)
  const lifebuoy = sdf.paint(
    sdf.subtract(
      spanCyl('Y', 2.4, 3.2, -3.5, 5.5, 1.35, 1.35, 'lighthouseRed'),
      spanCyl('Y', 2.0, 3.5, -3.5, 5.5, 0.6, 0.6),
      { blend: 'hard' },
    ),
    {
      kind: 'stripes',
      coord: 'theta',
      width: Math.PI / 2,
      mats: ['lighthouseRed', 'whitewash'],
    },
  );

  // Wooden fish crate sitting on the forward deck
  const deckCrate = spanBox(4.0, 6.5, -1.5, 1.5, 3.5, 5.5, { mat: 'timberWarm' });

  const hullPart = b.definePart('boat-hull', 'navyHull', hullHollow);
  const cabinPart = b.definePart(
    'boat-cabin',
    'whitewash',
    sdf.union([cabinWithGlass, cabinRoof, cabinLight, lifebuoy, deckCrate], 'hard'),
  );
  const rigPart = b.definePart(
    'boat-rig',
    'timberDark',
    sdf.union([mast, boom, mastLamp], 'hard'),
  );

  b.place(hullPart);
  b.place(cabinPart);
  b.place(rigPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 3. Wind-Swept Coastal Pine (shared mesh instanced twice on cliff meadow)
//    Local bounds: X in [-5.5, 5.5], Y in [-5.5, 5.5], Z in [0, 21]
// ---------------------------------------------------------------------------

export function buildCoastalPine(): AuthoredVolumeIR {
  const b = createSceneBuilder(LIGHTHOUSE_COVE_PALETTE);

  // Gently wind-swept curved trunk (leaning slightly toward +X away from ocean gale)
  const trunk = sdf.sweep(
    [
      [0.0, 0.0, -0.01],
      [-0.5, 0.2, 3.5],
      [0.4, -0.2, 7.5],
      [1.0, 0.3, 12.0],
      [1.2, 0.0, 15.5],
    ],
    [1.3, 1.05, 0.85, 0.65, 0.52],
    { smooth: 0.4, mat: 'timberDark' },
  );
  const rootFlare = spanCyl('Z', -0.01, 1.5, 0.0, 0.0, 1.9, 1.2, 'timberDark');

  // Layered stylized coastal pine foliage pads (MATTE, smooth union + normal transfer)
  const padLow = sdf.transform(sdf.ellipsoid([4.6, 4.2, 2.2], 'pineFoliage'), {
    pos: [0.3, -0.4, 9.0],
  });
  const padMidA = sdf.transform(sdf.ellipsoid([4.2, 3.8, 2.2], 'pineFoliage'), {
    pos: [1.4, 0.8, 12.5],
  });
  const padMidB = sdf.transform(sdf.ellipsoid([3.2, 3.4, 1.9], 'pineFoliage'), {
    pos: [-1.2, 1.0, 13.0],
  });
  const padTop = sdf.transform(sdf.ellipsoid([3.6, 3.2, 2.3], 'pineFoliage'), {
    pos: [1.4, -0.1, 16.5],
  });
  const padCrown = sdf.transform(sdf.ellipsoid([2.2, 2.2, 1.8], 'pineFoliage'), {
    pos: [1.5, 0.0, 19.0],
  });

  const foliageRaw = sdf.union([padLow, padMidA, padMidB, padTop, padCrown], { smooth: 0.9 });
  const envelope = sdf.transform(sdf.ellipsoid([5.2, 4.8, 6.8]), { pos: [0.8, 0.1, 14.0] });
  const foliage = sdf.normalTransfer(foliageRaw, envelope, 0.55);

  const trunkPart = b.definePart('pine-trunk', 'timberDark', sdf.union([rootFlare, trunk], 'hard'));
  const foliagePart = b.definePart('pine-foliage', 'pineFoliage', foliage);
  b.place(trunkPart);
  b.place(foliagePart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 4. Floating Navigation Bell Buoy (open water corner)
//    Local bounds: X in [-3.5, 3.5], Y in [-3.5, 3.5], Z in [0, 11]
// ---------------------------------------------------------------------------

export function buildHarborBuoy(): AuthoredVolumeIR {
  const b = createSceneBuilder(LIGHTHOUSE_COVE_PALETTE);

  // Tapered red-and-white banded float skirt (z = -0.01..4.0)
  const floatBody = sdf.paint(
    sdf.union(
      [
        spanCyl('Z', -0.01, 2.0, 0, 0, 3.2, 2.8, 'lighthouseRed'),
        spanCyl('Z', 2.0, 4.0, 0, 0, 2.8, 1.9, 'whitewash'),
      ],
      'hard',
    ),
    {
      kind: 'stripes',
      coord: 'z',
      width: 2.0,
      mats: ['lighthouseRed', 'whitewash'],
    },
  );

  // Open iron lattice tripod/quad tower rising to bell collar & lantern ring
  const legs = sdf.union(
    [
      sdf.sweep([[1.5, 0.0, 3.5], [0.6, 0.0, 8.5]], 0.5, { mat: 'iron' }),
      sdf.sweep([[-1.5, 0.0, 3.5], [-0.6, 0.0, 8.5]], 0.5, { mat: 'iron' }),
      sdf.sweep([[0.0, 1.5, 3.5], [0.0, 0.6, 8.5]], 0.5, { mat: 'iron' }),
      sdf.sweep([[0.0, -1.5, 3.5], [0.0, -0.6, 8.5]], 0.5, { mat: 'iron' }),
    ],
    'hard',
  );
  const topRing = spanCyl('Z', 8.0, 9.0, 0, 0, 1.3, 1.3, 'iron');
  const bell = spanCyl('Z', 5.5, 7.0, 0, 0, 0.9, 0.6, 'copper');
  const glowTip = spanCyl('Z', 9.0, 10.5, 0, 0, 0.85, 0.7, 'beaconGlow');
  const tipCap = spanCyl('Z', 10.5, 11.0, 0, 0, 0.95, 0.5, 'iron');

  const bodyPart = b.definePart('buoy-float', 'lighthouseRed', floatBody);
  const framePart = b.definePart(
    'buoy-frame',
    'iron',
    sdf.union([legs, topRing, bell, glowTip, tipCap], 'hard'),
  );
  b.place(bodyPart);
  b.place(framePart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 5. Harbor Wooden Crates & Iron-Banded Fish Barrel
//    Local bounds: X in [-4.5, 4.5], Y in [-4.5, 4.5], Z in [0, 7.5]
// ---------------------------------------------------------------------------

export function buildPierCrates(): AuthoredVolumeIR {
  const b = createSceneBuilder(LIGHTHOUSE_COVE_PALETTE);

  // Large lower wooden cargo crate with dark timber edge battens
  const crateA = sdf.paint(spanBox(-4.0, 0.5, -2.5, 2.0, -0.01, 4.0, { mat: 'timberWarm' }), {
    kind: 'inlay',
    mask: sdf.union(
      [
        spanBox(-4.5, 1.0, -3.0, 2.5, 0.0, 0.6),
        spanBox(-4.5, 1.0, -3.0, 2.5, 3.4, 4.2),
        spanBox(-4.5, -3.4, -3.0, 2.5, -0.1, 4.2),
        spanBox(-0.1, 1.0, -3.0, 2.5, -0.1, 4.2),
      ],
      'hard',
    ),
    mat: 'timberDark',
    protected: true,
  });

  // Smaller crate stacked slightly askew on top
  const crateB = sdf.transform(
    spanBox(-1.5, 1.5, -1.5, 1.5, 0.0, 3.0, { mat: 'timberWarm' }),
    { pos: [-1.8, -0.2, 4.0], rot: { yaw: 0.25 } },
  );

  // Iconic bulged wooden fish barrel with two crisp iron bands
  const barrelRaw = sdf.union(
    [
      spanCyl('Z', -0.01, 2.2, 2.5, 1.0, 1.5, 1.85, 'timberWarm'),
      spanCyl('Z', 2.2, 4.5, 2.5, 1.0, 1.85, 1.5, 'timberWarm'),
    ],
    'hard',
  );
  const barrel = sdf.paint(barrelRaw, {
    kind: 'inlay',
    mask: sdf.union(
      [
        spanCyl('Z', 0.8, 1.4, 2.5, 1.0, 2.2, 2.2),
        spanCyl('Z', 3.2, 3.8, 2.5, 1.0, 2.2, 2.2),
      ],
      'hard',
    ),
    mat: 'iron',
    protected: true,
  });

  // Coiled rope on the sand beside barrel
  const rope = sdf.subtract(
    spanCyl('Z', -0.01, 1.0, 1.5, -2.5, 1.4, 1.4, 'timberWarm'),
    spanCyl('Z', -0.5, 1.5, 1.5, -2.5, 0.55, 0.55),
    { blend: 'hard' },
  );

  const cratesPart = b.definePart(
    'pier-crates',
    'timberWarm',
    sdf.union([crateA, crateB, barrel, rope], 'hard'),
  );
  b.place(cratesPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 6. Rustic Beached Wooden Skiff / Dinghy (pulled onto cove sand)
//    Local bounds: X in [-7, 7], Y in [-3.5, 3.5], Z in [0, 3.5]
// ---------------------------------------------------------------------------

export function buildBeachedSkiff(): AuthoredVolumeIR {
  const b = createSceneBuilder(LIGHTHOUSE_COVE_PALETTE);

  const outerPlan: Vec2[] = [
    [-6.0, -2.2],
    [2.5, -2.6],
    [6.5, 0.0],
    [2.5, 2.6],
    [-6.0, 2.2],
  ];
  const innerPlan: Vec2[] = [
    [-5.0, -1.5],
    [2.0, -1.8],
    [4.8, 0.0],
    [2.0, 1.8],
    [-5.0, 1.5],
  ];

  const outerHull = sdf.transform(
    sdf.extrude(outerPlan, 2.5, { axis: 'Z', mat: 'whitewash' }),
    { pos: [0, 0, 1.24] },
  );
  const paintedHull = sdf.paint(outerHull, {
    kind: 'inlay',
    mask: spanBox(-7.0, 7.0, -3.5, 3.5, -0.1, 1.0),
    mat: 'lighthouseRed',
    protected: true,
  });
  const hollow = sdf.transform(sdf.extrude(innerPlan, 2.0, { axis: 'Z' }), { pos: [0, 0, 2.0] });
  const hull = sdf.subtract(paintedHull, hollow, { blend: 'hard', cutMat: 'timberWarm' });

  // Two wooden bench thwarts & angled resting oars
  const thwarts = sdf.union(
    [
      spanBox(-3.5, -2.0, -2.0, 2.0, 1.5, 2.2, { mat: 'timberDark' }),
      spanBox(1.0, 2.5, -2.0, 2.0, 1.5, 2.2, { mat: 'timberDark' }),
    ],
    'hard',
  );
  const oar = sdf.sweep(
    [
      [-4.0, 1.0, 2.6],
      [3.0, -0.5, 2.6],
    ],
    0.5,
    { mat: 'timberWarm' },
  );

  const skiffPart = b.definePart(
    'beached-skiff',
    'whitewash',
    sdf.union([hull, thwarts, oar], 'hard'),
  );
  b.place(skiffPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}
