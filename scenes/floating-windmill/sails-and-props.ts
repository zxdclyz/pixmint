/**
 * Skybound Windmill Isle (天空风车浮岛) — Spinning Sails, Sky-Skiff & Diorama Props
 *
 * 7 independent continuous `sdf.*` assets sharing `FLOATING_WINDMILL_PALETTE`:
 *   1. buildWindmillSails()    — Separate rigid 4-blade cross-spar & cream canvas rotor
 *                                authored symmetrically around (0, 0, SAILS_HUB_Z_LOCAL)
 *                                with Y thickness strictly within [-1.5, 1.5].
 *   2. buildSkyPier()          — Cantilevered wooden cliff mooring pier w/ knee braces,
 *                                bollards, railings, and hanging EMISSIVE sky-lantern.
 *   3. buildSkySkiff()         — Hovering vermilion-and-cream striped dirigible balloon,
 *                                tail fins, dark-wood/brass gondola, glowing portholes &
 *                                rear mini propeller.
 *   4. buildStoneBridge()      — Cute arched stone footbridge spanning the meadow brook.
 *   5. buildMeadowTree()       — Storybook rounded-canopy meadow tree w/ blossom clusters
 *                                (shared mesh instanced twice at varied scale/yaw).
 *   6. buildGrainSacksBarrel() — Coopered wooden flour barrel + plump cream linen sacks.
 *   7. buildPathLantern()      — Rustic stone & brass EMISSIVE meadow trail lantern.
 */

import { createSceneBuilder, sdf, type SdfNode } from '../../packages/core/src';
import type { AuthoredVolumeIR, Axis, Vec2 } from '../../packages/core/src';
import {
  FLOATING_WINDMILL_PALETTE,
  SAILS_HUB_HALF_THICK_Y,
  SAILS_HUB_Z_LOCAL,
} from './palette';

// ---------------------------------------------------------------------------
// Lattice-Safe Geometry Helpers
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
  const cw = (w0 + w1) * 0.5;
  const pos: [number, number, number] =
    axis === 'Z' ? [cu, cv, cw] : axis === 'Y' ? [cu, cw, cv] : [cw, cu, cv];
  return sdf.transform(sdf.cylinder(w1 - w0, rBot, rTop, { axis, mat }), { pos });
}

// ---------------------------------------------------------------------------
// 1. Separate Rigid Spinning Windmill Sails
//    Authored hub center: (0, 0, SAILS_HUB_Z_LOCAL = 13.0)
//    Bounds: X in [-12.5, 12.5], Y in [-1.5, 1.5], Z in [0.5, 25.5]
// ---------------------------------------------------------------------------

export function buildWindmillSails(): AuthoredVolumeIR {
  const b = createSceneBuilder(FLOATING_WINDMILL_PALETTE);
  const hz = SAILS_HUB_Z_LOCAL;

  // Central oak hub boss (y in [-1.5, 1.0]) + gleaming brass nose cap (y in [0.8, 1.5])
  const hubWood = spanCyl('Y', -SAILS_HUB_HALF_THICK_Y, 1.0, 0, hz, 2.1, 1.9, 'woodDark');
  const hubRing = spanCyl('Y', -1.0, 0.5, 0, hz, 2.35, 2.35, 'brass');
  const hubNose = spanCyl('Y', 0.8, SAILS_HUB_HALF_THICK_Y, 0, hz, 1.5, 0.9, 'brass');
  const hubNode = sdf.union([hubWood, hubRing, hubNose], 'hard');

  // Single bold, crisp blade authored along +X in the X-Z plane (rotated 4x around Y axle)
  const mainSpar = slab(1.0, 12.2, -0.85, 0.85, hz - 0.75, hz + 0.75, { mat: 'woodDark' });
  const outerRail = slab(3.5, 11.8, -0.65, 0.65, hz + 3.1, hz + 3.8, { mat: 'woodWarm' });
  const crossRungs = sdf.union(
    [
      slab(3.5, 4.3, -0.7, 0.7, hz + 0.6, hz + 3.8, { mat: 'woodWarm' }),
      slab(7.2, 8.0, -0.7, 0.7, hz + 0.6, hz + 3.8, { mat: 'woodWarm' }),
      slab(11.0, 11.8, -0.7, 0.7, hz + 0.6, hz + 3.8, { mat: 'woodWarm' }),
    ],
    'hard',
  );
  const bladeFrame = sdf.union([mainSpar, outerRail, crossRungs], 'hard');

  // Broad warm cream linen canvas sail panel stretched cleanly inside frame (reads crisply at 1x!)
  const sailClothRaw = slab(4.0, 11.2, -0.55, 0.55, hz + 0.65, hz + 3.2, { mat: 'sailCanvas' });
  // Bold terracotta stitched stripe near sail tip for Ghibli charm!
  const sailCloth = sdf.paint(sailClothRaw, {
    kind: 'inlay',
    mask: slab(9.4, 10.6, -0.85, 0.85, hz + 0.4, hz + 3.5),
    mat: 'roofTerra',
  });

  const frameRadial = sdf.radial(bladeFrame, 4, 'Y', [0, 0, hz]);
  const clothRadial = sdf.radial(sailCloth, 4, 'Y', [0, 0, hz]);

  const hubPart = b.definePart('sails-hub', 'woodDark', hubNode);
  const framePart = b.definePart('sails-frame', 'woodDark', frameRadial);
  const clothPart = b.definePart('sails-canvas', 'sailCanvas', clothRadial);
  b.place(hubPart);
  b.place(framePart);
  b.place(clothPart);
  b.setGameplayAnchor([0, 0, hz]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 2. Cantilevered Wooden Sky-Pier (extends along +X from cliff edge)
//    Deck surface top sits at local z = 1.0 (deck bottom z = 0.0)
//    Knee braces tuck under deck down to z = -4.5 bracing the rocky cliff
// ---------------------------------------------------------------------------

export function buildSkyPier(): AuthoredVolumeIR {
  const b = createSceneBuilder(FLOATING_WINDMILL_PALETTE);

  // Main deck slab spanning x in [-6.5, 10.5], y in [-4.5, 4.5], z in [0.0, 1.0]
  const deckRaw = slab(-6.5, 10.5, -4.5, 4.5, 0.0, 1.0, { mat: 'woodWarm' });
  // Crisp individual plank seam inlays along Y
  const plankSeams: SdfNode[] = [];
  for (let px = -5.0; px <= 9.5; px += 2.0) {
    plankSeams.push(slab(px - 0.5, px, -5.0, 5.0, 0.5, 1.5));
  }
  const deck = sdf.paint(deckRaw, {
    kind: 'inlay',
    mask: sdf.union(plankSeams, 'hard'),
    mat: 'woodDark',
  });

  // Twin thick dark-oak longitudinal undercarriage beams
  const beams = sdf.union(
    [
      slab(-6.0, 10.0, -3.5, -2.5, -1.0, 0.0, { mat: 'woodDark' }),
      slab(-6.0, 10.0, 2.5, 3.5, -1.0, 0.0, { mat: 'woodDark' }),
      slab(-6.0, 10.0, -0.5, 0.5, -1.0, 0.0, { mat: 'woodDark' }),
      // Cross cleats at tip
      slab(8.5, 9.5, -4.5, 4.5, -1.0, 0.0, { mat: 'woodDark' }),
    ],
    'hard',
  );

  // Diagonal cliffside knee braces supporting the cantilevered pier
  const braceL = sdf.sweep(
    [
      [-3.5, -3.0, -4.0],
      [2.5, -3.0, -0.5],
    ],
    0.65,
    { mat: 'woodDark' },
  );
  const braceR = sdf.sweep(
    [
      [-3.5, 3.0, -4.0],
      [2.5, 3.0, -0.5],
    ],
    0.65,
    { mat: 'woodDark' },
  );
  const bracePostL = spanCyl('Z', -4.5, 0.0, -3.5, -3.0, 0.75, 0.75, 'woodDark');
  const bracePostR = spanCyl('Z', -4.5, 0.0, -3.5, 3.0, 0.75, 0.75, 'woodDark');

  // Side railing posts + top rail on inner cliff-side section (leaving tip open for skiff boarding)
  const railPosts: SdfNode[] = [];
  for (const px of [-5.5, -1.0, 3.5]) {
    railPosts.push(
      spanCyl('Z', 1.0, 3.5, px, -3.8, 0.55, 0.55, 'woodDark'),
      spanCyl('Z', 1.0, 3.5, px, 3.8, 0.55, 0.55, 'woodDark'),
    );
  }
  const railBars = sdf.union(
    [
      slab(-5.5, 3.5, -4.2, -3.4, 2.8, 3.4, { mat: 'woodWarm' }),
      slab(-5.5, 3.5, 3.4, 4.2, 2.8, 3.4, { mat: 'woodWarm' }),
    ],
    'hard',
  );

  // Two stout mooring bollards at pier tip with brass bands
  const bollards = sdf.union(
    [
      spanCyl('Z', 1.0, 3.2, 8.5, -3.3, 0.75, 0.7, 'woodDark'),
      spanCyl('Z', 2.0, 2.6, 8.5, -3.3, 0.88, 0.88, 'brass'),
      spanCyl('Z', 1.0, 3.2, 8.5, 3.3, 0.75, 0.7, 'woodDark'),
      spanCyl('Z', 2.0, 2.6, 8.5, 3.3, 0.88, 0.88, 'brass'),
    ],
    'hard',
  );

  // Tall curved lantern post on the front-right tip (+Y = +3.5? Put on -Y or +Y so it frames skiff!)
  // Putting it on y = +3.5 (+Y is front-facing in yaw=35 hero shot!) makes the lantern glow pop!
  const lampPost = sdf.sweep(
    [
      [9.5, 3.5, 1.0],
      [9.5, 3.5, 6.5],
      [10.0, 3.5, 8.2],
      [11.2, 3.5, 8.0],
      [11.5, 3.5, 6.8],
    ],
    [0.65, 0.55, 0.52, 0.5, 0.5],
    { smooth: 0.35, mat: 'woodDark' },
  );
  const lampCap = spanCyl('Z', 6.2, 7.0, 11.5, 3.5, 1.25, 0.55, 'brass');
  const lampBottom = spanCyl('Z', 4.0, 4.6, 11.5, 3.5, 0.65, 1.0, 'brass');
  const lampGlow = spanCyl('Z', 4.6, 6.2, 11.5, 3.5, 1.0, 0.9, 'warmGlow');

  const deckPart = b.definePart(
    'pier-deck',
    'woodWarm',
    sdf.union([deck, beams, braceL, braceR, bracePostL, bracePostR, ...railPosts, railBars, bollards, lampPost, lampCap, lampBottom], 'hard'),
  );
  const glowPart = b.definePart('pier-lantern-glow', 'warmGlow', lampGlow);
  b.place(deckPart);
  b.place(glowPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 3. Hovering Mini Airship / Sky-Skiff (separate animated rigid instance!)
//    Nose points +Y. Bounds: X in [-5.5, 5.5], Y in [-9.0, 9.0], Z in [0, 15.0]
// ---------------------------------------------------------------------------

export function buildSkySkiff(): AuthoredVolumeIR {
  const b = createSceneBuilder(FLOATING_WINDMILL_PALETTE);

  // Plump dirigible gasbag balloon centered at (0, 0, 10.5)
  const balloonRaw = sdf.transform(sdf.ellipsoid([4.2, 8.2, 4.2], 'sailCanvas'), {
    pos: [0, 0, 10.5],
  });
  // Vermilion & cream circumferential stripes + brass equator trim
  const balloonStriped = sdf.paint(balloonRaw, {
    kind: 'stripes',
    coord: 'y',
    width: 3.0,
    mats: ['sailCanvas', 'roofTerra'],
    phase: 0.5,
  });

  // Brass nose cap (+Y) & tail cone finial (-Y)
  const noseCap = sdf.transform(sdf.ellipsoid([1.3, 1.1, 1.3], 'brass'), {
    pos: [0, 8.0, 10.5],
  });
  const tailCap = sdf.transform(sdf.ellipsoid([1.0, 1.1, 1.0], 'brass'), {
    pos: [0, -8.1, 10.5],
  });

  // 4 cute stabilizer tail fins at rear (y in [-8.0, -5.0])
  const finTop = slab(-0.5, 0.5, -8.0, -5.0, 12.8, 15.0, { chamfer: 0.5, mat: 'roofTerra' });
  const finBot = slab(-0.5, 0.5, -8.0, -5.0, 6.2, 8.2, { chamfer: 0.5, mat: 'roofTerra' });
  const finL = slab(-5.2, -2.5, -8.0, -5.0, 10.0, 11.0, { chamfer: 0.5, mat: 'roofTerra' });
  const finR = slab(2.5, 5.2, -8.0, -5.0, 10.0, 11.0, { chamfer: 0.5, mat: 'roofTerra' });
  const balloonNode = sdf.union([balloonStriped, noseCap, tailCap, finTop, finBot, finL, finR], 'hard');

  // Cozy suspended dark-wood boat gondola (keel rests cleanly at z = -0.01)
  const gondolaProfile: Vec2[] = [
    [-2.1, 3.2],
    [2.1, 3.2],
    [1.6, 0.6],
    [-1.6, 0.6],
  ];
  const gondolaHull = sdf.extrude(gondolaProfile, 7.2, { axis: 'Y', bevel: 0.6, mat: 'woodDark' });
  const gondolaKeel = slab(-1.0, 1.0, -3.2, 3.2, -0.01, 1.0, { mat: 'brass' });
  const gondolaRim = slab(-2.3, 2.3, -3.8, 3.8, 2.8, 3.6, { radius: 0.5, mat: 'woodWarm' });

  // Warm glowing porthole windows on both sides of the gondola
  const portholes = sdf.union(
    [
      spanCyl('X', -2.5, 2.5, -1.5, 2.0, 0.75, 0.75, 'warmGlow'),
      spanCyl('X', -2.5, 2.5, 1.5, 2.0, 0.75, 0.75, 'warmGlow'),
    ],
    'hard',
  );

  // Twin side suspension rig struts connecting gondola up to balloon belly
  const struts = sdf.union(
    [
      sdf.sweep(
        [
          [-1.8, -2.0, 3.2],
          [-2.3, -2.0, 7.2],
        ],
        0.5,
        { mat: 'woodDark' },
      ),
      sdf.sweep(
        [
          [1.8, -2.0, 3.2],
          [2.3, -2.0, 7.2],
        ],
        0.5,
        { mat: 'woodDark' },
      ),
      sdf.sweep(
        [
          [-1.8, 2.0, 3.2],
          [-2.3, 2.0, 7.2],
        ],
        0.5,
        { mat: 'woodDark' },
      ),
      sdf.sweep(
        [
          [1.8, 2.0, 3.2],
          [2.3, 2.0, 7.2],
        ],
        0.5,
        { mat: 'woodDark' },
      ),
    ],
    'hard',
  );

  // Mini brass rear propeller behind the gondola (-Y)
  const propHub = spanCyl('Y', -5.2, -3.8, 0, 2.0, 0.65, 0.65, 'brass');
  const propBladeV = slab(-0.5, 0.5, -5.2, -4.5, 0.3, 3.7, { mat: 'brass' });
  const propBladeH = slab(-1.7, 1.7, -5.2, -4.5, 1.5, 2.5, { mat: 'brass' });
  const gondolaNode = sdf.union(
    [gondolaHull, gondolaKeel, gondolaRim, portholes, struts, propHub, propBladeV, propBladeH],
    'hard',
  );

  const balloonPart = b.definePart('skiff-balloon', 'sailCanvas', balloonNode);
  const gondolaPart = b.definePart('skiff-gondola', 'woodDark', gondolaNode);
  b.place(balloonPart);
  b.place(gondolaPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 4. Cute Arched Stone Footbridge (spans East-West along X over the brook)
//    Bounds: X in [-5.5, 5.5], Y in [-3.5, 3.5], Z in [0, 4.5]
// ---------------------------------------------------------------------------

export function buildStoneBridge(): AuthoredVolumeIR {
  const b = createSceneBuilder(FLOATING_WINDMILL_PALETTE);

  // Arch profile extruded along Y: X in [-5.5, 5.5]
  const outerArch: Vec2[] = [
    [-5.5, -0.01],
    [-3.0, 1.5],
    [0.0, 2.5],
    [3.0, 1.5],
    [5.5, -0.01],
    [5.5, 1.0],
    [3.0, 2.5],
    [0.0, 3.2],
    [-3.0, 2.5],
    [-5.5, 1.0],
  ];
  const deckSolid = sdf.extrude(outerArch, 6.0, { axis: 'Y', mat: 'stone' });

  // Solid stone side abutments dipping down cleanly to z = -0.01
  const abutL = slab(-5.5, -3.5, -3.5, 3.5, -0.01, 1.5, { mat: 'stone' });
  const abutR = slab(3.5, 5.5, -3.5, 3.5, -0.01, 1.5, { mat: 'stone' });

  // Paint sunlit cobblestone deck strip inlay down the middle
  const bridgeBody = sdf.paint(sdf.union([deckSolid, abutL, abutR], 'hard'), {
    kind: 'inlay',
    mask: slab(-5.0, 5.0, -2.0, 2.0, 1.0, 4.0),
    mat: 'dirtPath',
  });

  // Low stone parapet walls & warm timber handrails along Y = ±3.0
  const railProfile: Vec2[] = [
    [-5.0, 0.8],
    [-2.5, 2.4],
    [0.0, 3.0],
    [2.5, 2.4],
    [5.0, 0.8],
    [5.0, 2.0],
    [2.5, 3.6],
    [0.0, 4.2],
    [-2.5, 3.6],
    [-5.0, 2.0],
  ];
  const parapetFront = sdf.transform(sdf.extrude(railProfile, 1.0, { axis: 'Y', mat: 'limestone' }), {
    pos: [0, 3.0, 0],
  });
  const parapetBack = sdf.transform(sdf.extrude(railProfile, 1.0, { axis: 'Y', mat: 'limestone' }), {
    pos: [0, -3.0, 0],
  });
  // Corner stone post caps
  const posts = sdf.union(
    [
      slab(-5.5, -4.5, -3.5, -2.5, 0.0, 2.8, { mat: 'stone' }),
      slab(4.5, 5.5, -3.5, -2.5, 0.0, 2.8, { mat: 'stone' }),
      slab(-5.5, -4.5, 2.5, 3.5, 0.0, 2.8, { mat: 'stone' }),
      slab(4.5, 5.5, 2.5, 3.5, 0.0, 2.8, { mat: 'stone' }),
    ],
    'hard',
  );

  const bridgePart = b.definePart(
    'stone-bridge-body',
    'stone',
    sdf.union([bridgeBody, parapetFront, parapetBack, posts], 'hard'),
  );
  b.place(bridgePart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 5. Storybook Rounded-Canopy Meadow Tree (shared mesh instanced twice!)
//    Bounds: X in [-6.5, 6.5], Y in [-6.5, 6.5], Z in [0, 18.5]
// ---------------------------------------------------------------------------

export function buildMeadowTree(): AuthoredVolumeIR {
  const b = createSceneBuilder(FLOATING_WINDMILL_PALETTE);

  // Root flare resting firmly at z = -0.01 + organically curved gnarled oak trunk
  const roots = sdf.union(
    [
      spanCyl('Z', -0.01, 2.0, 0, 0, 2.1, 1.4, 'woodDark'),
      sdf.sweep(
        [
          [0, 0, 0.8],
          [1.6, 0.8, 0.4],
        ],
        0.7,
        { mat: 'woodDark' },
      ),
      sdf.sweep(
        [
          [0, 0, 0.8],
          [-1.5, -0.9, 0.4],
        ],
        0.7,
        { mat: 'woodDark' },
      ),
    ],
    { smooth: 0.4 },
  );
  const trunk = sdf.sweep(
    [
      [0.0, 0.0, 0.5],
      [-0.4, 0.3, 4.5],
      [0.3, -0.2, 8.0],
      [0.1, 0.1, 11.0],
    ],
    [1.35, 1.15, 0.95, 0.8],
    { smooth: 0.45, mat: 'woodDark' },
  );
  const branchA = sdf.sweep(
    [
      [0.2, -0.1, 7.5],
      [-2.0, 1.3, 10.5],
    ],
    [0.8, 0.58],
    { smooth: 0.3, mat: 'woodDark' },
  );
  const branchB = sdf.sweep(
    [
      [0.2, -0.1, 7.8],
      [2.2, -1.1, 10.8],
    ],
    [0.8, 0.58],
    { smooth: 0.3, mat: 'woodDark' },
  );
  const trunkNode = sdf.intersect(
    sdf.union([roots, trunk, branchA, branchB], { smooth: 0.35 }),
    sdf.plane([0, 0, -1], 0.01, 'woodDark'),
    'hard',
  );

  // Lush asymmetric 5-lobe Ghibli meadow canopy w/ warm sakura blossom scatter
  const canopyMass = sdf.union(
    [
      sdf.transform(sdf.ellipsoid([4.5, 4.4, 3.8], 'meadowGrass'), { pos: [0.0, 0.0, 13.0] }),
      sdf.transform(sdf.ellipsoid([3.2, 3.1, 2.8], 'meadowGrass'), { pos: [-2.8, 1.4, 11.8] }),
      sdf.transform(sdf.ellipsoid([3.2, 3.0, 2.9], 'meadowGrass'), { pos: [2.8, -1.2, 12.0] }),
      sdf.transform(sdf.ellipsoid([3.0, 3.2, 2.7], 'meadowGrass'), { pos: [-0.8, -2.5, 12.2] }),
      sdf.transform(sdf.ellipsoid([3.4, 3.3, 3.0], 'meadowGrass'), { pos: [0.2, 0.4, 15.2] }),
    ],
    { smooth: 1.0 },
  );
  const envelope = sdf.transform(sdf.ellipsoid([6.0, 6.0, 5.2]), { pos: [0.0, 0.0, 13.0] });
  const canopySmooth = sdf.normalTransfer(canopyMass, envelope, 0.65);
  const canopyNode = sdf.scatter(canopySmooth, 'blossom', {
    seed: 2048,
    count: 14,
    clusterSize: 2,
    minSpacing: 2.5,
  });

  const trunkPart = b.definePart('meadow-tree-trunk', 'woodDark', trunkNode);
  const canopyPart = b.definePart('meadow-tree-canopy', 'meadowGrass', canopyNode);
  b.place(trunkPart);
  b.place(canopyPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 6. Grain Sacks & Coopered Wooden Barrel
//    Bounds: X in [-3.5, 3.5], Y in [-3.0, 3.0], Z in [0, 5.2]
// ---------------------------------------------------------------------------

export function buildGrainSacksBarrel(): AuthoredVolumeIR {
  const b = createSceneBuilder(FLOATING_WINDMILL_PALETTE);

  // Coopered wooden barrel centered at (-1.3, -0.3)
  const barrelProfile: Vec2[] = [
    [0.0, -0.01],
    [1.6, -0.01],
    [2.0, 1.5],
    [2.1, 2.6],
    [2.0, 3.8],
    [1.6, 5.0],
    [0.0, 5.0],
  ];
  const barrelRaw = sdf.transform(sdf.revolve(barrelProfile, { mat: 'woodWarm' }), {
    pos: [-1.2, -0.2, 0],
  });
  const hoops = sdf.union(
    [
      spanCyl('Z', 0.8, 1.4, -1.2, -0.2, 2.02, 2.02, 'brass'),
      spanCyl('Z', 3.6, 4.2, -1.2, -0.2, 2.02, 2.02, 'brass'),
    ],
    'hard',
  );
  // Subtle recessed dark lid
  const barrelLid = spanCyl('Z', 4.6, 5.1, -1.2, -0.2, 1.35, 1.35, 'woodDark');
  const barrel = sdf.union([barrelRaw, hoops, barrelLid], 'hard');

  // Plump flour sack #1 standing upright at (1.7, 0.3)
  const sack1Body = sdf.transform(sdf.ellipsoid([1.5, 1.4, 1.9], 'sailCanvas'), {
    pos: [1.7, 0.4, 1.6],
  });
  const sack1Tie = spanCyl('Z', 3.0, 3.5, 1.7, 0.4, 0.75, 0.75, 'woodDark');
  const sack1Top = spanCyl('Z', 3.4, 4.1, 1.7, 0.4, 0.65, 1.0, 'sailCanvas');

  // Smaller flour sack #2 leaning snugly beside barrel at (0.8, -1.4)
  const sack2 = sdf.transform(sdf.ellipsoid([1.3, 1.1, 1.35], 'sailCanvas'), {
    pos: [1.0, -1.3, 1.0],
    rot: { pitch: 0.25, roll: -0.2 },
  });

  const sacks = sdf.intersect(
    sdf.union([sack1Body, sack1Tie, sack1Top, sack2], 'hard'),
    sdf.plane([0, 0, -1], 0.01, 'sailCanvas'),
    'hard',
  );

  const barrelPart = b.definePart('prop-barrel', 'woodWarm', barrel);
  const sacksPart = b.definePart('prop-grain-sacks', 'sailCanvas', sacks);
  b.place(barrelPart);
  b.place(sacksPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 7. Rustic Stone & Brass Meadow Path Lantern
//    Bounds: X in [-2.0, 2.0], Y in [-2.0, 2.0], Z in [0, 9.5]
// ---------------------------------------------------------------------------

export function buildPathLantern(): AuthoredVolumeIR {
  const b = createSceneBuilder(FLOATING_WINDMILL_PALETTE);

  const basePlinth = slab(-1.8, 1.8, -1.8, 1.8, -0.01, 1.0, { chamfer: 0.5, mat: 'stone' });
  const baseStep = slab(-1.3, 1.3, -1.3, 1.3, 1.0, 2.0, { mat: 'limestone' });
  const pillar = spanCyl('Z', 1.8, 5.2, 0, 0, 0.85, 0.72, 'stone');
  const tray = slab(-1.5, 1.5, -1.5, 1.5, 5.0, 5.6, { mat: 'brass' });

  // Glowing golden EMISSIVE lantern core
  const glowCore = spanCyl('Z', 5.6, 7.6, 0, 0, 1.0, 0.95, 'warmGlow');

  // 4 slender brass corner frame bars
  const posts = sdf.union(
    [
      spanCyl('Z', 5.5, 7.8, -1.1, -1.1, 0.5, 0.5, 'brass'),
      spanCyl('Z', 5.5, 7.8, 1.1, -1.1, 0.5, 0.5, 'brass'),
      spanCyl('Z', 5.5, 7.8, -1.1, 1.1, 0.5, 0.5, 'brass'),
      spanCyl('Z', 5.5, 7.8, 1.1, 1.1, 0.5, 0.5, 'brass'),
    ],
    'hard',
  );

  // Cute flared verdigris copper roof cap + brass finial
  const cap = spanCyl('Z', 7.5, 8.8, 0, 0, 2.0, 0.65, 'roofCopper');
  const finial = sdf.transform(sdf.ellipsoid(0.55, 'brass'), { pos: [0, 0, 9.0] });

  const structurePart = b.definePart(
    'path-lantern-body',
    'stone',
    sdf.union([basePlinth, baseStep, pillar, tray, posts, cap, finial], 'hard'),
  );
  const glowPart = b.definePart('path-lantern-glow', 'warmGlow', glowCore);
  b.place(structurePart);
  b.place(glowPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}
