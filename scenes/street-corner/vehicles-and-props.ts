/**
 * Sunlit Corner Café (阳光街角咖啡馆) — Reusable Street Vehicles, Tree & Outdoor Props
 *
 * 8 independent continuous `sdf.*` assets sharing `STREET_CORNER_PALETTE`.
 * Authoring conventions:
 * - Every asset is XY-centered around (0, 0) with its bottom resting at local Z = 0
 *   (lowest ground-contact faces sit at z = -0.01 so strict voxel occupancy keeps z = 0,
 *   yielding `packOffset[2] = 0` and `meshLocalAabb.minZ ≈ 0`).
 * - Axis-aligned spans stay on multiples of 0.5 (never `0.5*k + 0.25`) to prevent
 *   degenerate Dual Contouring lattice triangles.
 * - All SDF radii are >= 0.5 (minimum rod diameter >= 1.0).
 */

import { createSceneBuilder, sdf } from '../../packages/core/src';
import type { AuthoredVolumeIR, Axis, Vec2 } from '../../packages/core/src';
import { STREET_CORNER_PALETTE } from './palette';

// ---------------------------------------------------------------------------
// Lattice-Safe Geometry Helpers
// ---------------------------------------------------------------------------

/** Axis-aligned box spanning exact intervals [x0,x1] × [y0,y1] × [z0,z1]. */
function spanBox(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  opts?: { radius?: number; chamfer?: number; mat?: string },
) {
  return sdf.transform(sdf.box([x1 - x0, y1 - y0, z1 - z0], opts), {
    pos: [(x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5],
  });
}

/** Cylinder aligned to `axis` spanning [w0, w1] along that axis at perpendicular center (cu, cv). */
function spanCyl(
  axis: Axis,
  w0: number,
  w1: number,
  cu: number,
  cv: number,
  rBot: number,
  rTop = rBot,
  opts?: { radius?: number; mat?: string },
) {
  const h = w1 - w0;
  const cw = (w0 + w1) * 0.5;
  const pos: [number, number, number] =
    axis === 'Z' ? [cu, cv, cw] : axis === 'Y' ? [cu, cw, cv] : [cw, cu, cv];
  return sdf.transform(sdf.cylinder(h, rBot, rTop, { axis, radius: opts?.radius, mat: opts?.mat }), {
    pos,
  });
}

// ---------------------------------------------------------------------------
// 1. Compact Retro City Car / Café Delivery Micro-Van (nose +Y)
//    Bounds: X ∈ [-8, 8], Y ∈ [-15, 15], Z ∈ [0, 15]
// ---------------------------------------------------------------------------

export function buildCompactCityCar(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);

  // Four wheels (wroughtIron rubber tires + chrome hubcaps), bottom at z = -0.01
  const rightWheel = sdf.union(
    [
      spanCyl('X', 4.5, 7.0, 0, 0, 2.5, 2.5, { mat: 'wroughtIron' }),
      spanCyl('X', 6.5, 7.5, 0, 0, 1.25, 1.25, { mat: 'chrome' }),
    ],
    'hard',
  );
  const wheelsNode = sdf.union(
    [
      sdf.mirror(sdf.transform(rightWheel, { pos: [0, 8.0, 2.49] }), 'X', 0),
      sdf.mirror(sdf.transform(rightWheel, { pos: [0, -8.0, 2.49] }), 'X', 0),
    ],
    'hard',
  );

  // Undertray chassis + chrome bumpers + side mirrors
  const undertray = spanBox(-4.5, 4.5, -11.5, 11.5, 1.5, 2.5, { mat: 'wroughtIron' });
  const frontBumper = spanBox(-7.0, 7.0, 12.5, 14.5, 2.5, 4.0, { mat: 'chrome' });
  const rearBumper = spanBox(-7.0, 7.0, -14.5, -12.5, 2.5, 4.0, { mat: 'chrome' });
  const mirrors = sdf.mirror(
    spanBox(6.0, 7.8, 3.8, 5.0, 7.5, 9.0, { mat: 'chrome' }),
    'X',
    0,
  );
  const chassisNode = sdf.union([undertray, frontBumper, rearBumper, mirrors], 'hard');

  // Lower carTeal body (flat side planes merge cleanly; arched wells + raised hood add profile)
  const mainTub = spanBox(-7.0, 7.0, -13.0, 13.0, 2.5, 7.5, { mat: 'carTeal' });
  const hoodDeck = spanBox(-6.0, 6.0, 5.0, 12.5, 7.0, 8.0, { mat: 'carTeal' });
  const wellCutter = sdf.mirror(
    sdf.union(
      [
        spanCyl('X', 4.0, 8.5, 8.0, 2.5, 3.0),
        spanCyl('X', 4.0, 8.5, -8.0, 2.5, 3.0),
      ],
      'hard',
    ),
    'X',
    0,
  );
  const lowerBody = sdf.subtract(sdf.union([mainTub, hoodDeck], 'hard'), wellCutter, {
    blend: 'hard',
    cutMat: 'wroughtIron',
  });

  // Two-tone cream greenhouse cabin extruded along X (profile in (Y, Z))
  const cabinProfile: Vec2[] = [
    [-11.5, 7.0],
    [7.5, 7.0],
    [4.5, 11.5],
    [-9.5, 11.5],
  ];
  const cabinCore = sdf.extrude(cabinProfile, 12.0, { axis: 'X', mat: 'cream' });
  const roofCap = spanBox(-5.5, 5.5, -9.0, 4.0, 11.5, 12.0, { mat: 'cream' });
  const cabinRaw = sdf.union([cabinCore, roofCap], 'hard');

  // Glass inlays (windshield, rear pane, front & rear side windows leaving bold cream pillars)
  const withWindshield = sdf.paint(cabinRaw, {
    kind: 'inlay',
    mask: spanBox(-5.0, 5.0, 4.0, 8.5, 7.5, 11.0),
    mat: 'glass',
    requireHit: true,
    protected: true,
  });
  const withRearGlass = sdf.paint(withWindshield, {
    kind: 'inlay',
    mask: spanBox(-4.5, 4.5, -12.5, -9.0, 8.0, 11.0),
    mat: 'glass',
    requireHit: true,
    protected: true,
  });
  const sideWindowMask = sdf.mirror(
    sdf.union(
      [
        spanBox(5.0, 7.5, -0.5, 5.0, 8.0, 10.5),
        spanBox(5.0, 7.5, -8.5, -2.5, 8.0, 10.5),
      ],
      'hard',
    ),
    'X',
    0,
  );
  const cabinWithGlass = sdf.paint(withRearGlass, {
    kind: 'inlay',
    mask: sideWindowMask,
    mat: 'glass',
    requireHit: true,
    protected: true,
  });

  // Grille, warm glowing headlights, red taillights
  const grilleRecess = spanBox(-3.0, 3.0, 12.0, 13.5, 4.5, 6.0);
  const bodyWithGrille = sdf.subtract(lowerBody, grilleRecess, {
    blend: 'hard',
    cutMat: 'wroughtIron',
  });
  const grilleSlat = spanBox(-2.5, 2.5, 12.5, 13.2, 5.0, 5.5, { mat: 'chrome' });
  const headlights = sdf.mirror(
    sdf.union(
      [
        spanCyl('Y', 12.5, 13.5, 4.5, 6.0, 1.25, 1.25, { mat: 'chrome' }),
        spanCyl('Y', 13.0, 14.0, 4.5, 6.0, 0.9, 0.9, { mat: 'warmGlow' }),
      ],
      'hard',
    ),
    'X',
    0,
  );
  const taillights = sdf.mirror(
    spanBox(4.0, 5.5, -13.5, -12.5, 4.5, 6.5, { mat: 'awningRed' }),
    'X',
    0,
  );

  // Small roof luggage rack & warm wooden café delivery crate (maxZ = 14.5 <= 15)
  const rackFrame = sdf.subtract(
    spanBox(-4.5, 4.5, -7.0, 1.0, 12.0, 13.0, { mat: 'wroughtIron' }),
    spanBox(-3.5, 3.5, -6.0, 0.0, 11.5, 13.5),
    { blend: 'hard' },
  );
  const crateRaw = spanBox(-3.5, 3.5, -6.0, 0.0, 12.0, 14.5, { mat: 'woodWarm' });
  const crate = sdf.paint(crateRaw, {
    kind: 'inlay',
    mask: sdf.union(
      [
        spanBox(-4.0, 4.0, -4.5, -3.5, 11.8, 14.8),
        spanBox(-4.0, 4.0, -2.5, -1.5, 11.8, 14.8),
      ],
      'hard',
    ),
    mat: 'woodDark',
    requireHit: true,
    protected: true,
  });

  const wheelsPart = b.definePart('carWheels', 'wroughtIron', wheelsNode);
  const chassisPart = b.definePart('carChassis', 'chrome', chassisNode);
  const bodyPart = b.definePart('carBody', 'carTeal', bodyWithGrille);
  const trimPart = b.definePart('carTrim', 'warmGlow', sdf.union([grilleSlat, headlights, taillights], 'hard'));
  const cabinPart = b.definePart('carCabin', 'cream', cabinWithGlass);
  const cargoPart = b.definePart('carRoofCargo', 'woodWarm', sdf.union([rackFrame, crate], 'hard'));

  b.place(wheelsPart);
  b.place(chassisPart);
  b.place(bodyPart);
  b.place(trimPart);
  b.place(cabinPart);
  b.place(cargoPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 2. Retro Vespa-Style Delivery Scooter (front +X)
//    Bounds: X ∈ [-7, 7], Y ∈ [-3.5, 3.5], Z ∈ [0, 10]
// ---------------------------------------------------------------------------

export function buildStreetScooter(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);

  // Front & rear wheels along Y axis, bottom at z = -0.01
  const makeWheel = (cx: number) =>
    sdf.union(
      [
        spanCyl('Y', -1.0, 1.0, cx, 1.99, 2.0, 2.0, { radius: 0.5, mat: 'wroughtIron' }),
        spanCyl('Y', -1.25, 1.25, cx, 1.99, 0.9, 0.9, { mat: 'chrome' }),
      ],
      'hard',
    );
  const wheelsNode = sdf.union([makeWheel(-4.0), makeWheel(4.0)], 'hard');

  // Red curved front mudguard over front wheel
  const frontFender = sdf.intersect(
    spanCyl('Y', -1.0, 1.0, 4.0, 2.0, 2.5, 2.5, { mat: 'awningRed' }),
    sdf.plane([0, 0, -1], -2.0, 'awningRed'),
    'hard',
  );

  // Step-through floorboards, bulbous rear engine cowl & curved front legshield
  const floorboard = spanBox(-2.5, 2.5, -2.0, 2.0, 1.5, 2.5, { radius: 0.5, mat: 'cream' });
  const rearCowlRaw = sdf.transform(sdf.ellipsoid([3.0, 2.5, 2.0], 'cream'), {
    pos: [-3.0, 0, 3.8],
  });
  const rearCowl = sdf.paint(rearCowlRaw, {
    kind: 'inlay',
    mask: spanBox(-6.5, -0.5, -3.0, 3.0, 3.2, 4.0),
    mat: 'awningRed',
    requireHit: true,
    protected: true,
  });

  const apronProfile: Vec2[] = [
    [1.8, 1.5],
    [3.0, 1.5],
    [3.8, 4.5],
    [3.0, 7.5],
    [2.0, 7.5],
    [2.6, 4.5],
  ];
  const legshieldRaw = sdf.extrude(apronProfile, 3.5, { axis: 'Y', bevel: 0.5, mat: 'cream' });
  const legshield = sdf.paint(legshieldRaw, {
    kind: 'inlay',
    mask: spanBox(2.5, 4.5, -0.5, 0.5, 3.5, 6.5),
    mat: 'awningRed',
    requireHit: true,
    protected: true,
  });

  // Steering stem, handlebars, grips & round glowing headlight
  const stem = sdf.sweep(
    [
      [3.0, 0, 2.5],
      [2.6, 0, 5.2],
      [2.0, 0, 8.0],
    ],
    [0.65, 0.6, 0.6],
    { smooth: 0.35, mat: 'cream' },
  );
  const headCowl = spanBox(1.5, 3.0, -2.0, 2.0, 7.5, 8.5, { radius: 0.5, mat: 'cream' });
  const handlebars = spanCyl('Y', -3.0, 3.0, 2.0, 8.0, 0.55, 0.55, { mat: 'wroughtIron' });
  const headlightBezel = spanCyl('X', 2.5, 3.5, 0, 8.0, 1.1, 1.1, { mat: 'chrome' });
  const headlightGlow = spanCyl('X', 3.0, 4.0, 0, 8.0, 0.85, 0.85, { mat: 'warmGlow' });
  const taillight = spanBox(-6.5, -5.5, -0.5, 0.5, 3.5, 4.5, { mat: 'awningRed' });

  // Dark brown saddle seat & rear open warm wooden delivery basket
  const seat = spanBox(-3.5, 0.5, -1.5, 1.5, 5.5, 6.5, { radius: 0.5, mat: 'woodDark' });
  const basketOuter = spanBox(-6.5, -3.5, -2.0, 2.0, 5.5, 8.5, { chamfer: 0.5, mat: 'woodWarm' });
  const basketHollow = spanBox(-6.0, -4.0, -1.5, 1.5, 7.5, 9.5);
  const deliveryBasket = sdf.subtract(basketOuter, basketHollow, {
    blend: 'hard',
    cutMat: 'woodDark',
  });
  const basketBracket = spanBox(-4.5, -2.5, -1.0, 1.0, 4.5, 6.0, { mat: 'chrome' });

  const bodyPart = b.definePart(
    'scooterBody',
    'cream',
    sdf.union([wheelsNode, frontFender, floorboard, rearCowl, legshield, stem, headCowl, handlebars, taillight], 'hard'),
  );
  const trimPart = b.definePart(
    'scooterTrim',
    'woodWarm',
    sdf.union([headlightBezel, headlightGlow, seat, basketBracket, deliveryBasket], 'hard'),
  );

  b.place(bodyPart);
  b.place(trimPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 3. Urban Street Tree in Stone Planter
//    Bounds: X ∈ [-8.5, 8.5], Y ∈ [-8.5, 8.5], Z ∈ [0, 32]
// ---------------------------------------------------------------------------

export function buildStreetTree(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);

  // 8×8×2.5 stone planter curb box with dark soil basin inside
  const curbOuter = spanBox(-4.0, 4.0, -4.0, 4.0, -0.01, 2.5, { chamfer: 0.5, mat: 'curbStone' });
  const curbBasin = spanBox(-3.0, 3.0, -3.0, 3.0, 1.5, 3.5);
  const planter = sdf.subtract(curbOuter, curbBasin, {
    blend: 'hard',
    cutMat: 'woodDark',
  });
  const soil = spanBox(-3.0, 3.0, -3.0, 3.0, 0.5, 2.0, { mat: 'woodDark' });

  // Naturally curved forked trunk (woodDark)
  const mainTrunk = sdf.sweep(
    [
      [0.0, 0.0, 2.0],
      [-0.5, 0.4, 7.0],
      [0.4, -0.3, 13.0],
      [0.2, 0.1, 18.0],
    ],
    [1.6, 1.35, 1.15, 0.95],
    { smooth: 0.5, mat: 'woodDark' },
  );
  const branchA = sdf.sweep(
    [
      [0.3, -0.2, 13.0],
      [-2.5, 1.8, 17.5],
      [-3.5, 2.5, 20.5],
    ],
    [0.95, 0.75, 0.6],
    { smooth: 0.4, mat: 'woodDark' },
  );
  const branchB = sdf.sweep(
    [
      [0.3, -0.2, 13.5],
      [2.8, -1.6, 17.5],
      [3.6, -2.4, 20.5],
    ],
    [0.9, 0.72, 0.58],
    { smooth: 0.4, mat: 'woodDark' },
  );
  const branchC = sdf.sweep(
    [
      [0.2, 0.0, 14.5],
      [0.4, 2.5, 18.5],
      [0.8, 3.4, 21.0],
    ],
    [0.85, 0.7, 0.55],
    { smooth: 0.4, mat: 'woodDark' },
  );
  const trunkNode = sdf.union([mainTrunk, branchA, branchB, branchC], { smooth: 0.45 });

  // Lush asymmetric 6-lobe canopy kept strictly inside radius <= 8.5, maxZ <= 32
  const canopyMass = sdf.union(
    [
      sdf.transform(sdf.ellipsoid([5.2, 5.2, 4.4], 'foliage'), { pos: [0.0, 0.0, 23.5] }),
      sdf.transform(sdf.ellipsoid([3.9, 3.8, 3.5], 'foliage'), { pos: [-3.8, 1.8, 21.8] }),
      sdf.transform(sdf.ellipsoid([3.9, 3.8, 3.5], 'foliage'), { pos: [3.8, -1.5, 22.2] }),
      sdf.transform(sdf.ellipsoid([3.8, 3.9, 3.4], 'foliage'), { pos: [-1.4, -3.7, 22.0] }),
      sdf.transform(sdf.ellipsoid([3.8, 3.9, 3.6], 'foliage'), { pos: [1.6, 3.6, 22.6] }),
      sdf.transform(sdf.ellipsoid([4.0, 3.9, 3.8], 'foliage'), { pos: [0.3, -0.2, 26.6] }),
    ],
    { smooth: 1.2 },
  );
  const canopyEnvelope = sdf.transform(sdf.ellipsoid([7.5, 7.5, 6.4]), { pos: [0.0, 0.0, 23.5] });
  const canopySmooth = sdf.normalTransfer(canopyMass, canopyEnvelope, 0.65);
  const canopyNode = sdf.scatter(canopySmooth, 'cream', {
    seed: 1087,
    count: 14,
    clusterSize: 2,
    minSpacing: 3,
  });

  const planterPart = b.definePart('treePlanter', 'curbStone', sdf.union([planter, soil], 'hard'));
  const trunkPart = b.definePart('treeTrunk', 'woodDark', trunkNode);
  const canopyPart = b.definePart('treeCanopy', 'foliage', canopyNode);

  b.place(planterPart);
  b.place(trunkPart);
  b.place(canopyPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 4. Outdoor Bistro Table, Two Chairs, Coffee Cup & Striped Parasol
//    Bounds: X ∈ [-5.5, 5.5], Y ∈ [-5.5, 5.5], Z ∈ [0, 18]
// ---------------------------------------------------------------------------

export function buildBistroSet(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);

  // Table base + central pedestal + round warm wood tabletop (r = 3.0, z = 5.5..6.5)
  const tableBase = spanCyl('Z', -0.01, 1.0, 0, 0, 2.0, 1.5, { mat: 'wroughtIron' });
  const tableStem = spanCyl('Z', 0.5, 5.5, 0, 0, 0.6, 0.6, { mat: 'wroughtIron' });
  const tabletop = spanCyl('Z', 5.5, 6.5, 0, 0, 3.0, 3.0, { mat: 'woodWarm' });

  // Cream coffee cup on saucer resting on tabletop (z = 6.5..8.1)
  const saucer = spanCyl('Z', 6.5, 7.0, 1.9, 0.4, 0.9, 0.9, { mat: 'cream' });
  const cupRaw = spanCyl('Z', 6.5, 8.1, 1.9, 0.4, 0.6, 0.75, { mat: 'cream' });
  const cup = sdf.paint(cupRaw, {
    kind: 'inlay',
    mask: spanCyl('Z', 7.4, 8.5, 1.9, 0.4, 0.6, 0.6),
    mat: 'woodDark',
    requireHit: true,
    protected: true,
  });

  // One wrought-iron curved-back café chair at x = +3.8 (mirrored to -3.8)
  const chairSeat = spanCyl('Z', 3.0, 4.0, 3.8, 0, 1.4, 1.4, { mat: 'woodWarm' });
  const chairLegs = sdf.union(
    [
      spanCyl('Z', -0.01, 3.5, 2.9, -0.9, 0.5, 0.5, { mat: 'wroughtIron' }),
      spanCyl('Z', -0.01, 3.5, 2.9, 0.9, 0.5, 0.5, { mat: 'wroughtIron' }),
      spanCyl('Z', -0.01, 3.5, 4.6, -0.9, 0.5, 0.5, { mat: 'wroughtIron' }),
      spanCyl('Z', -0.01, 3.5, 4.6, 0.9, 0.5, 0.5, { mat: 'wroughtIron' }),
    ],
    'hard',
  );
  const chairBack = sdf.union(
    [
      sdf.sweep(
        [
          [4.6, -0.9, 3.5],
          [4.8, -0.9, 6.2],
          [4.8, 0.0, 7.2],
          [4.8, 0.9, 6.2],
          [4.6, 0.9, 3.5],
        ],
        0.5,
        { smooth: 0.3, mat: 'wroughtIron' },
      ),
      spanBox(4.3, 5.1, -0.9, 0.9, 5.0, 5.5, { mat: 'wroughtIron' }),
    ],
    'hard',
  );
  const chairsNode = sdf.mirror(sdf.union([chairSeat, chairLegs, chairBack], 'hard'), 'X', 0);

  // Chrome umbrella pole + slightly tilted red/cream radial-striped parasol (r ≈ 5.0)
  const pole = spanCyl('Z', 6.5, 15.0, 0, 0, 0.5, 0.5, { mat: 'chrome' });
  const canopyProfile: Vec2[] = [
    [0, 1.5],
    [2.4, 0.9],
    [4.9, -0.5],
    [4.4, -0.8],
    [2.2, 0.1],
    [0, 0.6],
  ];
  const canopyRaw = sdf.revolve(canopyProfile, { mat: 'awningRed' });
  const canopyStriped = sdf.paint(canopyRaw, {
    kind: 'stripes',
    coord: 'theta',
    width: Math.PI / 4,
    mats: ['awningRed', 'cream'],
    phase: 0,
  });
  const canopyFinial = sdf.transform(sdf.ellipsoid([0.65, 0.65, 0.65], 'chrome'), {
    pos: [0, 0, 1.6],
  });
  const parasol = sdf.transform(sdf.union([canopyStriped, canopyFinial], 'hard'), {
    pos: [0, 0, 14.5],
    rot: { pitch: -0.06, roll: 0.12 },
  });

  const furniturePart = b.definePart(
    'bistroFurniture',
    'woodWarm',
    sdf.union([tableBase, tableStem, tabletop, saucer, cup, chairsNode], 'hard'),
  );
  const parasolPart = b.definePart('bistroParasol', 'awningRed', sdf.union([pole, parasol], 'hard'));

  b.place(furniturePart);
  b.place(parasolPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 5. Classic Corner Gooseneck Street Lamp
//    Bounds: X ∈ [-3.5, 3.5], Y ∈ [-3.5, 3.5], Z ∈ [0, 30]
// ---------------------------------------------------------------------------

export function buildCornerStreetLamp(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);

  // Stepped cast-iron molded plinth (z = -0.01..4.5)
  const baseProfile: Vec2[] = [
    [0, -0.01],
    [2.5, -0.01],
    [2.5, 1.0],
    [2.0, 1.5],
    [2.0, 2.5],
    [1.5, 3.5],
    [1.25, 4.5],
    [0, 4.5],
  ];
  const plinth = sdf.revolve(baseProfile, { mat: 'wroughtIron' });

  // Tall slender column (r = 0.75, z = 4..24) + decorative collars
  const post = spanCyl('Z', 4.0, 24.0, 0, 0, 0.85, 0.75, { mat: 'wroughtIron' });
  const lowerCollar = spanCyl('Z', 6.0, 7.0, 0, 0, 1.15, 1.15, { mat: 'wroughtIron' });
  const upperCollar = spanCyl('Z', 21.5, 22.5, 0, 0, 1.1, 1.1, { mat: 'wroughtIron' });

  // Curved gooseneck arm sweeping toward +X/+Y (tip at (2.0, 2.0))
  const arm = sdf.sweep(
    [
      [0.0, 0.0, 23.0],
      [0.3, 0.3, 25.8],
      [1.1, 1.1, 27.6],
      [1.9, 1.9, 27.4],
      [2.0, 2.0, 25.5],
    ],
    [0.75, 0.65, 0.6, 0.55, 0.52],
    { smooth: 0.4, mat: 'wroughtIron' },
  );

  // Hanging vintage lantern cage + warm glowing core at (2.0, 2.0)
  const lanternCap = spanCyl('Z', 24.5, 25.5, 2.0, 2.0, 1.4, 0.6, { mat: 'wroughtIron' });
  const lanternBottom = spanCyl('Z', 20.5, 21.5, 2.0, 2.0, 0.6, 1.15, { mat: 'wroughtIron' });
  const lanternGlow = spanCyl('Z', 21.5, 24.5, 2.0, 2.0, 1.15, 1.0, { mat: 'warmGlow' });

  const ironPart = b.definePart(
    'lampIron',
    'wroughtIron',
    sdf.union([plinth, post, lowerCollar, upperCollar, arm, lanternCap, lanternBottom], 'hard'),
  );
  const glowPart = b.definePart('lampGlow', 'warmGlow', lanternGlow);

  b.place(ironPart);
  b.place(glowPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 6. Classic Red Domed Street Postbox (slot facing +Y)
//    Bounds: X ∈ [-3, 3], Y ∈ [-3, 3], Z ∈ [0, 12]
// ---------------------------------------------------------------------------

export function buildStreetPostbox(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);

  const ironBase = spanCyl('Z', -0.01, 2.0, 0, 0, 2.5, 2.5, { radius: 0.5, mat: 'wroughtIron' });
  const bodyCyl = spanCyl('Z', 2.0, 9.5, 0, 0, 2.3, 2.3, { mat: 'awningRed' });
  const brim = spanCyl('Z', 9.0, 10.0, 0, 0, 2.7, 2.5, { mat: 'awningRed' });
  const dome = sdf.intersect(
    sdf.transform(sdf.ellipsoid([2.4, 2.4, 1.9], 'awningRed'), { pos: [0, 0, 9.8] }),
    sdf.plane([0, 0, -1], -9.5, 'awningRed'),
    'hard',
  );
  const bodyRaw = sdf.union([bodyCyl, brim, dome], 'hard');

  // Recessed mail slot on +Y face + overhanging drip lip + cream collection nameplate
  const mailSlot = spanBox(-1.5, 1.5, 1.5, 3.0, 7.0, 8.0);
  const bodySlotted = sdf.subtract(bodyRaw, mailSlot, {
    blend: 'hard',
    cutMat: 'wroughtIron',
  });
  const slotHood = spanBox(-1.5, 1.5, 2.0, 2.7, 8.0, 8.5, { mat: 'awningRed' });
  const nameplate = spanBox(-1.5, 1.5, 1.9, 2.6, 4.5, 6.0, { mat: 'cream' });

  const postboxPart = b.definePart(
    'postbox',
    'awningRed',
    sdf.union([ironBase, bodySlotted, slotHood, nameplate], 'hard'),
  );

  b.place(postboxPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 7. Sidewalk Park Bench (facing +Y)
//    Bounds: X ∈ [-6, 6], Y ∈ [-3, 3], Z ∈ [0, 9]
// ---------------------------------------------------------------------------

export function buildSidewalkBench(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);

  // Curved cast-iron leg frame & armrest centered on integer x = ±4.0, mirrored across X
  const rightFrame = sdf.union(
    [
      spanBox(3.5, 4.5, 1.5, 2.5, -0.01, 0.5, { mat: 'wroughtIron' }),
      spanBox(3.5, 4.5, -2.5, -1.0, -0.01, 0.5, { mat: 'wroughtIron' }),
      sdf.sweep(
        [
          [4.0, 2.0, 0.5],
          [4.0, 1.8, 3.5],
          [4.0, 1.8, 5.5],
        ],
        0.55,
        { smooth: 0.25, mat: 'wroughtIron' },
      ),
      sdf.sweep(
        [
          [4.0, -1.8, 0.5],
          [4.0, -1.5, 3.5],
          [4.0, -2.1, 8.0],
        ],
        0.55,
        { smooth: 0.25, mat: 'wroughtIron' },
      ),
      sdf.sweep(
        [
          [4.0, 1.8, 5.5],
          [4.0, 0.2, 5.9],
          [4.0, -1.7, 5.5],
        ],
        0.55,
        { smooth: 0.25, mat: 'wroughtIron' },
      ),
      spanBox(3.5, 4.5, -1.5, 1.8, 3.0, 3.6, { mat: 'wroughtIron' }),
      spanBox(3.5, 4.5, -1.5, 1.5, 1.0, 2.0, { mat: 'wroughtIron' }),
    ],
    'hard',
  );
  const framesNode = sdf.mirror(rightFrame, 'X', 0);

  // 3 cleanly separated warm wooden seat slats (z = 3.5..4.5, clear gaps)
  const seatSlats = sdf.union(
    [
      spanBox(-5.5, 5.5, -2.5, -1.3, 3.5, 4.5, { mat: 'woodWarm' }),
      spanBox(-5.5, 5.5, -0.6, 0.6, 3.5, 4.5, { mat: 'woodWarm' }),
      spanBox(-5.5, 5.5, 1.3, 2.5, 3.5, 4.5, { mat: 'woodWarm' }),
    ],
    'hard',
  );

  // 2 tilted backrest slats (positive pitch leans top +Z toward -Y)
  const backLower = sdf.transform(sdf.box([11.0, 1.0, 1.5], { mat: 'woodDark' }), {
    pos: [0, -1.6, 6.0],
    rot: { pitch: 0.18 },
  });
  const backUpper = sdf.transform(sdf.box([11.0, 1.0, 1.5], { mat: 'woodWarm' }), {
    pos: [0, -2.0, 7.8],
    rot: { pitch: 0.18 },
  });

  const ironPart = b.definePart('benchIron', 'wroughtIron', framesNode);
  const woodPart = b.definePart(
    'benchWood',
    'woodWarm',
    sdf.union([seatSlats, backLower, backUpper], 'hard'),
  );

  b.place(ironPart);
  b.place(woodPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 8. A-Frame Wooden Chalkboard Café Menu Sign (front +Y)
//    Bounds: X ∈ [-2.5, 2.5], Y ∈ [-2.5, 2.5], Z ∈ [0, 8]
// ---------------------------------------------------------------------------

export function buildCafeMenuSign(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);

  const makePanel = (withChalk: boolean) => {
    const frameLeft = spanBox(-2.1, -1.5, -0.6, 0.6, -3.8, 3.5, { mat: 'woodWarm' });
    const frameRight = spanBox(1.5, 2.1, -0.6, 0.6, -3.8, 3.5, { mat: 'woodWarm' });
    const frameTop = spanBox(-2.1, 2.1, -0.6, 0.6, 2.5, 3.5, { mat: 'woodWarm' });
    const frameBot = spanBox(-2.1, 2.1, -0.6, 0.6, -2.5, -1.5, { mat: 'woodWarm' });
    const frame = sdf.union([frameLeft, frameRight, frameTop, frameBot], 'hard');

    const boardBase = spanBox(-1.5, 1.5, -0.45, 0.45, -1.5, 2.5, { mat: 'wroughtIron' });
    const board = withChalk
      ? sdf.paint(boardBase, {
          kind: 'inlay',
          mask: sdf.union(
            [
              // Coffee cup silhouette + saucer at top of chalkboard
              spanBox(-0.6, 0.6, -0.1, 0.8, 1.1, 1.9),
              spanBox(-0.85, 0.85, -0.1, 0.8, 0.8, 1.1),
              // Clean horizontal chalk menu bars
              spanBox(-1.1, 1.1, -0.1, 0.8, -0.1, 0.45),
              spanBox(-1.1, 0.7, -0.1, 0.8, -0.8, -0.3),
              spanBox(-1.1, 1.0, -0.1, 0.8, -1.4, -0.9),
            ],
            'hard',
          ),
          mat: 'cream',
          requireHit: true,
          protected: true,
        })
      : boardBase;

    return sdf.union([frame, board], 'hard');
  };

  // Front panel leans backward (+pitch); back panel leans forward (-pitch)
  const frontPanel = sdf.transform(makePanel(true), {
    pos: [0, 0.9, 3.5],
    rot: { pitch: 0.22 },
  });
  const backPanel = sdf.transform(makePanel(false), {
    pos: [0, -0.9, 3.5],
    rot: { pitch: -0.22 },
  });
  const apexHinge = spanBox(-2.0, 2.0, -0.5, 0.5, 6.5, 7.5, { radius: 0.5, mat: 'woodDark' });
  const crossbar = spanBox(-1.5, 1.5, -1.0, 1.0, 1.5, 2.0, { mat: 'woodDark' });

  const signSolid = sdf.intersect(
    sdf.union([frontPanel, backPanel, apexHinge, crossbar], 'hard'),
    sdf.plane([0, 0, -1], 0.01, 'woodWarm'),
    'hard',
  );

  const signPart = b.definePart('cafeMenuSign', 'woodWarm', signSolid);
  b.place(signPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}
