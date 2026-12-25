/**
 * Midnight Ramen Izakaya Alley (深夜拉面屋台) — Modular Props & Foliage
 *
 * 7 independent continuous `sdf.*` assets sharing `RAMEN_ALLEY_PALETTE`.
 * Authoring conventions:
 * - Every asset is XY-centered around (0, 0) with bottom contact at z = -0.01 (local minZ ≈ 0).
 * - Axis-aligned planes on multiples of 0.5 (never 0.5*k + 0.25).
 * - All SDF radii >= 0.5.
 */

import { createSceneBuilder, sdf } from '../../packages/core/src';
import type { AuthoredVolumeIR, Axis, Vec2 } from '../../packages/core/src';
import { RAMEN_ALLEY_PALETTE } from './palette';

// ---------------------------------------------------------------------------
// Lattice-Safe Geometry Helpers
// ---------------------------------------------------------------------------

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
// 1. Alley Lantern Pole (utility post w/ crossbeam & crimson/amber chochin lanterns)
//    Bounds: X ∈ [-3.5, 3.5], Y ∈ [-3.5, 3.5], Z ∈ [0, 31]
// ---------------------------------------------------------------------------

export function buildLanternPole(): AuthoredVolumeIR {
  const b = createSceneBuilder(RAMEN_ALLEY_PALETTE);

  // Heavy cast-iron stepped base collar
  const baseProfile: Vec2[] = [
    [0, -0.01],
    [2.0, -0.01],
    [2.0, 1.0],
    [1.5, 1.8],
    [1.5, 3.0],
    [1.0, 3.5],
    [0, 3.5],
  ];
  const base = sdf.revolve(baseProfile, { mat: 'ironDark' });

  // Tall dark cedar utility pole + iron reinforcement bands
  const pole = spanCyl('Z', 3.0, 29.0, 0, 0, 0.85, 0.7, { mat: 'cedarDark' });
  const band1 = spanCyl('Z', 8.0, 9.0, 0, 0, 1.05, 1.05, { mat: 'ironDark' });
  const band2 = spanCyl('Z', 18.0, 19.0, 0, 0, 1.0, 1.0, { mat: 'ironDark' });
  const poleCap = spanCyl('Z', 29.0, 30.2, 0, 0, 1.25, 0.65, { mat: 'ironDark' });

  // Horizontal crossbeam reaching along X at Z=25..26 + diagonal iron strut braces
  const beam = spanBox(-3.5, 3.5, -0.5, 0.5, 25.0, 26.0, { mat: 'cedarDark' });
  const braceL = sdf.sweep(
    [
      [0.0, 0.0, 22.0],
      [-2.5, 0.0, 25.5],
    ],
    0.5,
    { mat: 'ironDark' },
  );
  const braceR = sdf.sweep(
    [
      [0.0, 0.0, 22.0],
      [2.5, 0.0, 25.5],
    ],
    0.5,
    { mat: 'ironDark' },
  );

  // Two glowing Japanese chochin paper lanterns hanging cleanly under crossbeam ends
  const makeChochin = (cx: number, zTop: number, bandMat: string) => {
    const cord = spanCyl('Z', zTop - 1.5, zTop + 0.5, cx, 0, 0.5, 0.5, { mat: 'ironDark' });
    const topCap = spanCyl('Z', zTop - 2.2, zTop - 1.2, cx, 0, 1.0, 0.7, { mat: 'ironDark' });
    const botCap = spanCyl('Z', zTop - 6.8, zTop - 5.8, cx, 0, 0.7, 1.0, { mat: 'ironDark' });
    const body = sdf.paint(
      sdf.transform(sdf.ellipsoid([1.55, 1.55, 2.3], 'lanternGlow'), { pos: [cx, 0, zTop - 4.0] }),
      {
        kind: 'inlay',
        mask: spanBox(cx - 2.0, cx + 2.0, -2.0, 2.0, zTop - 4.5, zTop - 3.5),
        mat: bandMat,
        protected: true,
      },
    );
    return sdf.union([cord, topCap, botCap, body], 'hard');
  };

  // Left lantern slightly lower with crimson band; right lantern amber with cream band
  const lanternL = makeChochin(-2.2, 25.0, 'norenRed');
  const lanternR = makeChochin(2.2, 25.0, 'norenRed');
  // Small glowing top street-lamp cowl box mounted forward (+Y) near Z=27
  const lampArm = spanBox(-0.5, 0.5, 0.0, 2.5, 27.0, 28.0, { mat: 'ironDark' });
  const lampHood = spanCyl('Z', 26.5, 27.5, 0, 2.2, 1.25, 0.6, { mat: 'ironDark' });
  const lampBulb = spanCyl('Z', 25.5, 26.5, 0, 2.2, 0.85, 0.85, { mat: 'lanternGlow' });

  const framePart = b.definePart(
    'lanternPoleFrame',
    'cedarDark',
    sdf.union([base, pole, band1, band2, poleCap, beam, braceL, braceR, lampArm, lampHood], 'hard'),
  );
  const glowPart = b.definePart(
    'lanternPoleGlow',
    'lanternGlow',
    sdf.union([lanternL, lanternR, lampBulb], 'hard'),
  );

  b.place(framePart);
  b.place(glowPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 2. Retro Japanese Drink Vending Machine (front +Y)
//    Bounds: X ∈ [-4, 4], Y ∈ [-2.5, 2.5], Z ∈ [0, 15]
// ---------------------------------------------------------------------------

export function buildVendingMachine(): AuthoredVolumeIR {
  const b = createSceneBuilder(RAMEN_ALLEY_PALETTE);

  // Dark metal base plinth / leveling feet
  const feet = spanBox(-3.5, 3.5, -2.0, 2.0, -0.01, 1.0, { mat: 'ironDark' });

  // Iconic crimson upper body + crisp cream lower panel
  const cabinetRaw = spanBox(-4.0, 4.0, -2.5, 2.5, 1.0, 14.5, { chamfer: 0.5, mat: 'norenRed' });
  const cabinet = sdf.paint(cabinetRaw, {
    kind: 'inlay',
    mask: spanBox(-4.5, 4.5, -2.0, 3.0, 1.0, 6.5),
    mat: 'cream',
    requireHit: true,
    protected: true,
  });

  // Recessed bright glowing drink display window on +Y front (Z=7.5..13.2)
  const displayCut = spanBox(-3.0, 3.0, 1.5, 3.0, 7.5, 13.2);
  const pickupCut = spanBox(-3.0, 2.5, 1.0, 3.0, 2.0, 4.5);
  const shelled = sdf.subtract(cabinet, sdf.union([displayCut, pickupCut], 'hard'), {
    blend: 'hard',
    cutMat: 'ironDark',
  });

  // Glowing lit display backplate + steel shelves + colorful miniature drink cans inside
  const glowBack = spanBox(-3.0, 3.0, 1.3, 2.2, 7.5, 13.2, { mat: 'lanternGlow' });
  const shelf1 = spanBox(-3.0, 3.0, 1.8, 2.5, 10.0, 10.5, { mat: 'ironDark' });
  const shelf2 = spanBox(-3.0, 3.0, 1.8, 2.5, 7.5, 8.0, { mat: 'ironDark' });
  const canColors = ['bottleTeal', 'norenRed', 'cream', 'bottleTeal', 'norenRed'];
  const cans = [];
  for (let i = 0; i < 5; i++) {
    const cx = -2.0 + i * 1.0;
    cans.push(spanCyl('Z', 10.5, 12.1, cx, 2.1, 0.5, 0.5, { mat: canColors[i]! }));
    cans.push(spanCyl('Z', 8.0, 9.6, cx, 2.1, 0.5, 0.5, { mat: canColors[(i + 2) % 5]! }));
  }

  // Coin slot / bill acceptor dark panel + small steel pickup flap
  const coinPanel = spanBox(2.5, 3.5, 2.0, 2.8, 5.0, 7.0, { mat: 'ironDark' });
  const coinLight = spanBox(2.5, 3.2, 2.3, 3.0, 6.0, 6.5, { mat: 'lanternGlow' });
  const flap = spanBox(-2.8, 2.3, 1.8, 2.5, 3.0, 4.3, { mat: 'ironDark' });

  // Subtle side cooling louver slots (+X/-X) so 125° view reads cleanly as a real machine
  const sideLouvers = sdf.union(
    [
      spanBox(3.5, 4.15, -1.5, 1.5, 2.5, 3.1, { mat: 'ironDark' }),
      spanBox(3.5, 4.15, -1.5, 1.5, 3.7, 4.3, { mat: 'ironDark' }),
      spanBox(3.5, 4.15, -1.5, 1.5, 4.9, 5.5, { mat: 'ironDark' }),
      spanBox(-4.15, -3.5, -1.5, 1.5, 2.5, 3.1, { mat: 'ironDark' }),
      spanBox(-4.15, -3.5, -1.5, 1.5, 3.7, 4.3, { mat: 'ironDark' }),
      // Side accent illuminated stripe near upper front corner
      spanBox(3.6, 4.15, 0.5, 2.2, 8.0, 12.6, { mat: 'lanternGlow' }),
    ],
    'hard',
  );

  // Dark kawara/iron weather visor cap (avoids washed-out silver top!)
  const topCap = spanBox(-4.0, 4.0, -2.5, 2.8, 14.2, 15.0, { mat: 'kawaraRoof' });

  const bodyPart = b.definePart(
    'vendingBody',
    'norenRed',
    sdf.union([feet, shelled, coinPanel, flap, sideLouvers, topCap], 'hard'),
  );
  const displayPart = b.definePart(
    'vendingDisplay',
    'lanternGlow',
    sdf.union([glowBack, shelf1, shelf2, coinLight, ...cans], 'hard'),
  );

  b.place(bodyPart);
  b.place(displayPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 3. Pair of Wooden Izakaya Bar Stools (shared mesh, bounds X ∈ [-4,4], Y ∈ [-1.5,1.5], Z ∈ [0,5])
// ---------------------------------------------------------------------------

export function buildStoolSet(): AuthoredVolumeIR {
  const b = createSceneBuilder(RAMEN_ALLEY_PALETTE);

  const makeStool = (cx: number) => {
    const seat = spanCyl('Z', 4.0, 5.0, cx, 0, 1.5, 1.5, { mat: 'woodWarm' });
    const legRing = spanCyl('Z', 1.5, 2.0, cx, 0, 1.25, 1.25, { mat: 'ironDark' });
    const legs = sdf.union(
      [
        spanCyl('Z', -0.01, 4.2, cx - 0.85, -0.85, 0.5, 0.5, { mat: 'cedarDark' }),
        spanCyl('Z', -0.01, 4.2, cx + 0.85, -0.85, 0.5, 0.5, { mat: 'cedarDark' }),
        spanCyl('Z', -0.01, 4.2, cx - 0.85, 0.85, 0.5, 0.5, { mat: 'cedarDark' }),
        spanCyl('Z', -0.01, 4.2, cx + 0.85, 0.85, 0.5, 0.5, { mat: 'cedarDark' }),
      ],
      'hard',
    );
    return sdf.union([seat, legRing, legs], 'hard');
  };

  const stoolPart = b.definePart(
    'stoolPair',
    'woodWarm',
    sdf.union([makeStool(-2.3), makeStool(2.3)], 'hard'),
  );
  b.place(stoolPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 4. Stacked Sake & Beer Bottle Crates (bounds X ∈ [-3,3], Y ∈ [-2.5,2.5], Z ∈ [0,8])
// ---------------------------------------------------------------------------

export function buildSakeCrates(): AuthoredVolumeIR {
  const b = createSceneBuilder(RAMEN_ALLEY_PALETTE);

  // Bottom sturdy teal plastic bottle crate with hollow top + bottles inside
  const tealBase = spanBox(-2.8, 2.8, -2.2, 2.2, -0.01, 3.5, { mat: 'bottleTeal' });
  const tealHollow = spanBox(-2.2, 2.2, -1.6, 1.6, 2.0, 4.2);
  const crate1 = sdf.subtract(tealBase, tealHollow, { blend: 'hard', cutMat: 'ironDark' });
  // Cream label inlay strip on front
  const crate1Labeled = sdf.paint(crate1, {
    kind: 'inlay',
    mask: spanBox(-1.5, 1.5, -2.6, 2.6, 1.0, 2.2),
    mat: 'cream',
    requireHit: true,
    protected: true,
  });

  // Bottles peeking out of bottom right slot
  const bottles = sdf.union(
    [
      spanCyl('Z', 1.8, 4.6, 1.0, -0.5, 0.5, 0.5, { mat: 'norenRed' }),
      spanCyl('Z', 1.8, 4.6, 1.0, 0.8, 0.5, 0.5, { mat: 'cream' }),
      spanCyl('Z', 1.8, 4.4, 2.0, 0.2, 0.5, 0.5, { mat: 'lanternGlow' }),
    ],
    'hard',
  );

  // Top slightly offset warm wooden sake box (sakadaru crate)
  const woodCrateRaw = spanBox(-2.5, 1.5, -1.8, 1.8, 3.5, 7.2, { mat: 'woodWarm' });
  const woodCrate = sdf.paint(woodCrateRaw, {
    kind: 'inlay',
    mask: sdf.union(
      [
        spanBox(-2.8, 1.8, -2.0, 2.0, 4.0, 4.6),
        spanBox(-2.8, 1.8, -2.0, 2.0, 6.0, 6.6),
      ],
      'hard',
    ),
    mat: 'cedarDark',
    requireHit: true,
    protected: true,
  });
  // Small white label plaque on front of wooden crate
  const label = spanBox(-1.5, 0.5, 1.5, 2.0, 4.8, 6.0, { mat: 'cream' });
  // Small sake bottle sitting atop wood crate
  const topBottle = spanCyl('Z', 7.2, 8.2, -1.0, 0.0, 0.55, 0.5, { mat: 'bottleTeal' });

  const cratesPart = b.definePart(
    'sakeCrates',
    'bottleTeal',
    sdf.union([crate1Labeled, bottles, woodCrate, label, topBottle], 'hard'),
  );
  b.place(cratesPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 5. Classic Japanese Ramen Delivery Scooter (front +X)
//    Bounds: X ∈ [-7, 7.5], Y ∈ [-3.5, 3.5], Z ∈ [0, 10.5]
// ---------------------------------------------------------------------------

export function buildDeliveryBike(): AuthoredVolumeIR {
  const b = createSceneBuilder(RAMEN_ALLEY_PALETTE);

  const makeWheel = (cx: number) =>
    sdf.union(
      [
        spanCyl('Y', -1.0, 1.0, cx, 1.99, 2.0, 2.0, { radius: 0.5, mat: 'ironDark' }),
        spanCyl('Y', -1.25, 1.25, cx, 1.99, 0.9, 0.9, { mat: 'steel' }),
      ],
      'hard',
    );
  const wheels = sdf.union([makeWheel(-4.0), makeWheel(4.0)], 'hard');

  // Crimson front fender + cream retro legshield apron
  const frontFender = sdf.intersect(
    spanCyl('Y', -1.0, 1.0, 4.0, 2.0, 2.5, 2.5, { mat: 'norenRed' }),
    sdf.plane([0, 0, -1], -2.0, 'norenRed'),
    'hard',
  );
  const floorboard = spanBox(-2.5, 2.5, -1.8, 1.8, 1.5, 2.5, { radius: 0.5, mat: 'ironDark' });
  const rearCowlRaw = sdf.transform(sdf.ellipsoid([3.0, 2.4, 2.0], 'norenRed'), {
    pos: [-3.0, 0, 3.8],
  });
  const rearCowl = sdf.paint(rearCowlRaw, {
    kind: 'inlay',
    mask: spanBox(-6.5, -0.5, -3.0, 3.0, 3.2, 4.0),
    mat: 'cream',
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
    mat: 'norenRed',
    requireHit: true,
    protected: true,
  });

  // Steering stem, handlebars, glowing round headlamp & front wire cargo basket!
  const stem = sdf.sweep(
    [
      [3.0, 0, 2.5],
      [2.6, 0, 5.2],
      [2.0, 0, 8.0],
    ],
    [0.65, 0.6, 0.6],
    { smooth: 0.35, mat: 'cream' },
  );
  const headCowl = spanBox(1.5, 3.0, -2.0, 2.0, 7.5, 8.5, { radius: 0.5, mat: 'norenRed' });
  const handlebars = spanCyl('Y', -3.0, 3.0, 2.0, 8.0, 0.55, 0.55, { mat: 'ironDark' });
  const headlightBezel = spanCyl('X', 2.5, 3.5, 0, 8.0, 1.1, 1.1, { mat: 'steel' });
  const headlightGlow = spanCyl('X', 3.0, 4.0, 0, 8.0, 0.85, 0.85, { mat: 'lanternGlow' });
  // Front wire basket mounted ahead of apron (dark iron rim so it pops cleanly against flagstones)
  const basketOuter = spanBox(3.5, 6.3, -1.7, 1.7, 5.0, 7.0, { mat: 'ironDark' });
  const basketCut = spanBox(4.0, 5.8, -1.2, 1.2, 5.8, 7.5);
  const frontBasket = sdf.subtract(basketOuter, basketCut, { blend: 'hard', cutMat: 'steel' });
  const basketBracket = spanBox(2.5, 4.0, -0.8, 0.8, 5.0, 5.8, { mat: 'ironDark' });
  const taillight = spanBox(-6.5, -5.5, -0.5, 0.5, 3.5, 4.5, { mat: 'norenRed' });

  // Dark saddle seat & iconic Japanese insulated ramen delivery cargo box on rear rack
  const seat = spanBox(-3.5, 0.5, -1.5, 1.5, 5.5, 6.5, { radius: 0.5, mat: 'cedarDark' });
  const boxRack = spanBox(-5.0, -2.5, -1.0, 1.0, 4.5, 5.8, { mat: 'ironDark' });
  const cargoBoxRaw = spanBox(-6.8, -3.0, -2.1, 2.1, 5.8, 9.8, { chamfer: 0.5, mat: 'cream' });
  const cargoBoxMid = sdf.paint(cargoBoxRaw, {
    kind: 'inlay',
    mask: spanBox(-7.1, -2.7, -2.4, 2.4, 7.2, 8.2),
    mat: 'norenRed',
    requireHit: true,
    protected: true,
  });
  const cargoBox = sdf.paint(cargoBoxMid, {
    kind: 'inlay',
    mask: spanBox(-7.1, -2.7, -2.4, 2.4, 9.0, 10.2),
    mat: 'norenRed',
    requireHit: true,
    protected: true,
  });

  const bodyPart = b.definePart(
    'bikeBody',
    'norenRed',
    sdf.union(
      [wheels, frontFender, floorboard, rearCowl, legshield, stem, headCowl, handlebars, taillight, frontBasket, basketBracket],
      'hard',
    ),
  );
  const trimPart = b.definePart(
    'bikeTrim',
    'cream',
    sdf.union([headlightBezel, headlightGlow, seat, boxRack, cargoBox], 'hard'),
  );

  b.place(bodyPart);
  b.place(trimPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 6. Japanese Red-Leaf Autumn Maple in Stone Planter Bed
//    Bounds: X ∈ [-6.5, 6.5], Y ∈ [-6.5, 6.5], Z ∈ [0, 27]
// ---------------------------------------------------------------------------

export function buildAlleyMaple(): AuthoredVolumeIR {
  const b = createSceneBuilder(RAMEN_ALLEY_PALETTE);

  // Dark granite low stone planter bed (6×6×2.5)
  const curbOuter = spanBox(-3.0, 3.0, -3.0, 3.0, -0.01, 2.5, { chamfer: 0.5, mat: 'curbStone' });
  const curbBasin = spanBox(-2.2, 2.2, -2.2, 2.2, 1.5, 3.5);
  const planter = sdf.subtract(curbOuter, curbBasin, { blend: 'hard', cutMat: 'cedarDark' });
  const soil = spanBox(-2.2, 2.2, -2.2, 2.2, 0.5, 2.0, { mat: 'cedarDark' });

  // Graceful leaning Japanese maple trunk & forked branches (organic curved SDF sweep)
  const mainTrunk = sdf.sweep(
    [
      [0.0, 0.0, 2.0],
      [-0.6, 0.5, 6.5],
      [0.7, 0.2, 11.5],
      [0.4, -0.3, 15.5],
    ],
    [1.35, 1.15, 0.95, 0.78],
    { smooth: 0.45, mat: 'cedarDark' },
  );
  const branchA = sdf.sweep(
    [
      [0.5, 0.2, 11.0],
      [-2.2, 1.4, 15.0],
      [-3.0, 2.0, 17.5],
    ],
    [0.8, 0.65, 0.55],
    { smooth: 0.35, mat: 'cedarDark' },
  );
  const branchB = sdf.sweep(
    [
      [0.5, 0.1, 11.5],
      [2.4, -1.2, 15.0],
      [3.2, -1.8, 17.2],
    ],
    [0.78, 0.62, 0.52],
    { smooth: 0.35, mat: 'cedarDark' },
  );
  const trunkNode = sdf.union([mainTrunk, branchA, branchB], { smooth: 0.4 });

  // Layered airy horizontal Japanese momiji foliage pads (two distinct branch tiers, organic silhouette)
  const lowerTier = sdf.union(
    [
      sdf.transform(sdf.ellipsoid([3.8, 3.2, 1.5], 'mapleCrimson'), { pos: [-2.6, 1.7, 16.5] }),
      sdf.transform(sdf.ellipsoid([3.6, 3.0, 1.4], 'mapleCrimson'), { pos: [2.8, -1.7, 17.2] }),
      sdf.transform(sdf.ellipsoid([3.1, 2.8, 1.4], 'mapleCrimson'), { pos: [-1.0, -2.8, 17.8] }),
    ],
    { smooth: 0.65 },
  );
  const upperTier = sdf.union(
    [
      sdf.transform(sdf.ellipsoid([4.2, 3.8, 1.7], 'mapleCrimson'), { pos: [0.4, 0.8, 20.6] }),
      sdf.transform(sdf.ellipsoid([2.8, 2.6, 1.5], 'mapleCrimson'), { pos: [1.6, 2.2, 22.0] }),
      sdf.transform(sdf.ellipsoid([2.6, 2.5, 1.5], 'mapleCrimson'), { pos: [-1.4, -0.4, 22.8] }),
    ],
    { smooth: 0.6 },
  );
  const canopyMass = sdf.union([lowerTier, upperTier], { smooth: 0.45 });
  const canopyEnvelope = sdf.transform(sdf.ellipsoid([6.2, 6.2, 5.2]), { pos: [0.0, 0.0, 19.8] });
  const canopySmooth = sdf.normalTransfer(canopyMass, canopyEnvelope, 0.35);
  // Subtle deeper crimson accents inside foliage for crisp leaf-cluster depth
  const canopyNode = sdf.scatter(canopySmooth, 'norenRed', {
    seed: 2049,
    count: 14,
    clusterSize: 2,
    minSpacing: 3,
  });

  const planterPart = b.definePart('maplePlanter', 'curbStone', sdf.union([planter, soil], 'hard'));
  const trunkPart = b.definePart('mapleTrunk', 'cedarDark', trunkNode);
  const canopyPart = b.definePart('mapleCanopy', 'mapleCrimson', canopyNode);

  b.place(planterPart);
  b.place(trunkPart);
  b.place(canopyPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 7. Illuminated Wooden Standing Menu Board (Andon Lantern Sign)
//    Bounds: X ∈ [-2.5, 2.5], Y ∈ [-2.0, 2.0], Z ∈ [0, 10]
// ---------------------------------------------------------------------------

export function buildRamenMenuStand(): AuthoredVolumeIR {
  const b = createSceneBuilder(RAMEN_ALLEY_PALETTE);

  // Heavy dark cedar plinth feet
  const footL = spanBox(-2.4, -1.4, -1.8, 1.8, -0.01, 1.0, { mat: 'cedarDark' });
  const footR = spanBox(1.4, 2.4, -1.8, 1.8, -0.01, 1.0, { mat: 'cedarDark' });
  const crossFoot = spanBox(-2.0, 2.0, -0.8, 0.8, 0.5, 1.5, { mat: 'woodWarm' });

  // Vertical corner posts
  const posts = sdf.union(
    [
      spanBox(-2.2, -1.4, -1.2, -0.4, 0.8, 9.0, { mat: 'cedarDark' }),
      spanBox(1.4, 2.2, -1.2, -0.4, 0.8, 9.0, { mat: 'cedarDark' }),
      spanBox(-2.2, -1.4, 0.4, 1.2, 0.8, 9.0, { mat: 'cedarDark' }),
      spanBox(1.4, 2.2, 0.4, 1.2, 0.8, 9.0, { mat: 'cedarDark' }),
    ],
    'hard',
  );

  // Warm glowing paper lantern box inside the wooden frame + painted red/dark menu bars
  const paperCoreRaw = spanBox(-1.6, 1.6, -0.8, 0.8, 2.0, 8.2, { mat: 'lanternGlow' });
  const paperCore = sdf.paint(paperCoreRaw, {
    kind: 'inlay',
    mask: sdf.union(
      [
        // Top red circular crest mark
        spanCyl('Y', -1.2, 1.2, 0.0, 6.9, 0.75, 0.75),
        // Vertical calligraphy-like strokes
        spanBox(-1.0, -0.5, -1.2, 1.2, 2.8, 5.8),
        spanBox(0.3, 0.9, -1.2, 1.2, 3.3, 5.8),
      ],
      'hard',
    ),
    mat: 'norenRed',
    requireHit: true,
    protected: true,
  });

  // Mini sloped dark kawara rain-cap roof over the andon stand
  const cap = spanBox(-2.5, 2.5, -1.8, 1.8, 8.6, 9.4, { chamfer: 0.5, mat: 'kawaraRoof' });
  const ridge = spanBox(-2.2, 2.2, -0.6, 0.6, 9.2, 10.0, { mat: 'ironDark' });

  const framePart = b.definePart(
    'menuStandFrame',
    'cedarDark',
    sdf.union([footL, footR, crossFoot, posts, cap, ridge], 'hard'),
  );
  const paperPart = b.definePart('menuStandPaper', 'lanternGlow', paperCore);

  b.place(framePart);
  b.place(paperPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}
