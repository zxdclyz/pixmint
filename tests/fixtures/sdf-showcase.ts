/**
 * Probe 02 — High-Craft Continuous SDF Detail Showcase
 *
 * 100% continuous `sdf.*` authoring (zero legacy Prototype 01 discrete builders).
 * Read-only import of `createMaterialPalette` from Prototype 01's palette helper.
 *
 * Exported fixtures:
 *   1. buildSdfBarrelFixture()      — Revolved oak stave barrel, recessed circular lid w/ plank seams,
 *                                     3 protruding forged-iron hoops, and front iron spigot tap.
 *   2. buildSdfGnarledTreeFixture() — Twisting sweep trunk, 4 arching 3D buttress roots (real front/back
 *                                     depth separation), shaded bark crevices, carved smin canopy w/
 *                                     normalTransfer(0.68), scatter blossoms, and NO_OUTLINE grass tufts.
 *   3. buildSdfTruckFixture()       — Sculpted mini utility truck combining FACE_SNAP flat cab/bed walls,
 *                                     chamfered protruding wheel-arch fenders w/ semicircular wheel wells,
 *                                     sloped hood + smin power-bulge scoop, deeply recessed grille bay w/
 *                                     iron slats, protruding headlights, carved plank bed, 1:4 windshield,
 *                                     and socket-mounted wheels + side exhaust stack.
 *   4. buildSdfDetailShowcase()     — All 3 SDF assets arranged on a chamfered stone/meadow plinth
 *                                     with mathematically clear separation across hero yaws 38/145/225 deg.
 */

import { createMaterialPalette } from '../../packages/core/src';
import { createSceneBuilder, sdf } from '../../packages/core/src';
import type { AuthoredVolumeIR, Vec2 } from '../../packages/core/src';

/**
 * Curated hue-shifted showcase palette (37 opaque colors <= 38).
 * Cold plum/indigo/teal shadows -> warm amber/oak/cream highlights.
 */
export const SHOWCASE_PALETTE = createMaterialPalette(
  'pixmint-sdf-showcase-v1',
  [
    {
      name: 'stone',
      finish: 'MATTE',
      tiers: ['#2f3245', '#515466', '#7f7e85', '#b5ada1'],
      outline: { lit: '#2f3245', shadow: '#1a1424' },
    },
    {
      name: 'grass',
      finish: 'MATTE',
      tiers: ['#1a2b30', '#2e5e44', '#56964e', '#829e59'],
      outline: { lit: '#1a2b30', shadow: '#1a1424' },
    },
    {
      // Rich high-contrast 4-tier warm oak/walnut ramp for stave curvature & lit barrel rim
      name: 'timber',
      finish: 'MATTE',
      tiers: ['#301e26', '#5c312c', '#945238', '#cf864c'],
      outline: { lit: '#301e26', shadow: '#1a1424' },
    },
    {
      // Shaded toasted-walnut ramp (+1 unique hex #7a4534) for bark crevices, lid floor & recessed seams
      name: 'timberDark',
      finish: 'MATTE',
      tiers: ['#301e26', '#301e26', '#5c312c', '#7a4534'],
      outline: { lit: '#1a1424', shadow: '#1a1424' },
    },
    {
      // Cool forged iron / brushed steel hoops, wheel rims, grille slats, bumper & exhaust
      name: 'iron',
      finish: 'METAL',
      tiers: ['#2f3245', '#515466', '#8d96a6', '#d8e4ed'],
      outline: { lit: '#2f3245', shadow: '#1a1424' },
    },
    {
      name: 'foliageDark',
      finish: 'MATTE',
      tiers: ['#1a2b30', '#1d3b3c', '#2e5e44', '#354f3d'],
      outline: { lit: '#1a2b30', shadow: '#1a1424' },
    },
    {
      name: 'foliageLeaf',
      finish: 'MATTE',
      tiers: ['#1d3b3c', '#2e5e44', '#56964e', '#94c960'],
      outline: { lit: '#1d3b3c', shadow: '#1a1424' },
    },
    {
      name: 'blossom',
      finish: 'MATTE',
      tiers: ['#561d34', '#a84d66', '#e6808e', '#ffccb8'],
      outline: { lit: '#561d34', shadow: '#1a1424' },
    },
    {
      // Vivid coral-vermilion utility truck satin body
      name: 'bodyRed',
      finish: 'SATIN',
      tiers: ['#561d34', '#8d2b3b', '#cf473e', '#f28252'],
      outline: { lit: '#561d34', shadow: '#1a1424' },
    },
    {
      // Warm cream cab roof visor & racing stripe
      name: 'stripeCream',
      finish: 'MATTE',
      tiers: ['#7f7e85', '#b5ada1', '#e5d5b8', '#fff4d6'],
      outline: { lit: '#515466', shadow: '#1a1424' },
    },
    {
      name: 'glass',
      finish: 'GLASS',
      tiers: ['#243354', '#395d82', '#64a3ba', '#b8f0eb'],
      outline: { lit: '#243354', shadow: '#1a1424' },
    },
    {
      name: 'tire',
      finish: 'MATTE',
      tiers: ['#1a1424', '#2f3245', '#475066', '#677185'],
      outline: { lit: '#1a1424', shadow: '#1a1424' },
    },
    {
      name: 'headlight',
      finish: 'EMISSIVE',
      tiers: ['#945238', '#cf864c', '#ffd466', '#fff4d6'],
      outline: { lit: '#5c312c', shadow: '#1a1424' },
    },
  ],
  {
    backgroundHex: '#1f2436',
    groundShadowHex: '#131724',
  },
);

// ---------------------------------------------------------------------------
// 1. SDF Oak Barrel (convex stave bulge + recessed circular lid + iron hoops + spigot)
// ---------------------------------------------------------------------------

function makeBarrelNode() {
  // Smooth convex stave silhouette: base r=6.2 -> belly r=7.8 -> top rim r=6.4.
  // Integer layers z=0 and z=18 own [z-0.5, z+0.5], so the solid caps sit on the
  // half-integer faces z=-0.5 and z=18.5 (d=-0.5 at those voxel centers).
  const staveProfile: Vec2[] = [
    [0, -0.5],
    [6.2, -0.5],
    [6.2, 0.5],
    [6.9, 2.2],
    [7.4, 5.0],
    [7.7, 7.5],
    [7.8, 9.0],
    [7.7, 10.5],
    [7.4, 13.0],
    [6.9, 15.8],
    [6.4, 17.5],
    [6.4, 18.5],
    [0, 18.5],
  ];
  // Solid warm-oak staves so 4-tier lighting cleanly reads cylindrical curvature without striping noise
  const rawBody = sdf.revolve(staveProfile, { mat: 'timber' });

  // Protect the crisp unbroken circular oak rim on top (z = 18) so it catches lit highlights cleanly
  const rimLitBody = sdf.paint(rawBody, {
    kind: 'face',
    dir: [0, 0, 1],
    minDot: 0.9,
    mat: 'timber',
    protected: true,
  });

  // Recessed circular top basin (inner r=4.9). Height 4 at z=18.4 spans [16.4, 20.4],
  // so z=17,18 stay open and the timberDark lid at z=16 stays solid after the cap moved to 18.5.
  const topBasin = sdf.transform(sdf.cylinder(4.0, 4.9, 4.9), { pos: [0, 0, 18.4] });
  const hollowed = sdf.subtract(rimLitBody, topBasin, { blend: 'hard' });

  // Crisp toasted-walnut recessed lid floor strictly inside the circular basin at z=16 (rim stays bright oak!)
  const carvedBarrel = sdf.paint(hollowed, {
    kind: 'inlay',
    mask: sdf.transform(sdf.cylinder(1.4, 4.9, 4.9), { pos: [0, 0, 16.0] }),
    mat: 'timberDark',
    requireHit: true,
    protected: true,
  });

  // 3 solid forged-iron barrel hoops (~1.0 voxel proud of stave curve, exact 2.0 voxels tall)
  const hoopBot = sdf.revolve(
    [
      [5.8, 1.5],
      [7.75, 1.5],
      [8.15, 3.5],
      [5.8, 3.5],
    ],
    { mat: 'iron' },
  );
  const hoopMid = sdf.revolve(
    [
      [6.2, 7.5],
      [8.8, 7.5],
      [8.8, 9.5],
      [6.2, 9.5],
    ],
    { mat: 'iron' },
  );
  const hoopTop = sdf.revolve(
    [
      [5.8, 13.5],
      [8.35, 13.5],
      [7.95, 15.5],
      [5.8, 15.5],
    ],
    { mat: 'iron' },
  );

  // Side forged-iron tap collar, curved spout & T-handle on +Y front face
  const tapCollar = sdf.transform(sdf.cylinder(1.6, 1.65, 1.4, { axis: 'Y', mat: 'iron' }), {
    pos: [0, 7.6, 5.5],
  });
  const tapSpout = sdf.sweep(
    [
      [0, 7.8, 5.5],
      [0, 10.2, 5.3],
      [0, 10.8, 4.0],
    ],
    [0.85, 0.72, 0.65],
    { smooth: 0.5, mat: 'iron' },
  );
  const tapStem = sdf.transform(sdf.cylinder(1.8, 0.58, 0.58, { axis: 'Z', mat: 'iron' }), {
    pos: [0, 9.4, 6.4],
  });
  const tapBar = sdf.transform(sdf.cylinder(2.6, 0.56, 0.56, { axis: 'X', mat: 'iron' }), {
    pos: [0, 9.4, 7.2],
  });

  // Hard union preserves HARD_CREASE right along hoop-stave seams & recessed rim
  return sdf.union([carvedBarrel, hoopBot, hoopMid, hoopTop, tapCollar, tapSpout, tapStem, tapBar], 'hard');
}

export function buildSdfBarrelFixture(): AuthoredVolumeIR {
  const b = createSceneBuilder(SHOWCASE_PALETTE);
  const barrel = b.definePart('barrel', 'timber', makeBarrelNode());
  b.place(barrel);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 2. SDF Gnarled Tree (twisting trunk + 4 arching buttress roots + bark crevices + canopy)
// ---------------------------------------------------------------------------

function makeGnarledTreeNodes() {
  // Thick twisting organic trunk tapering from r=3.8 base to r=2.0 crown fork
  const trunkCore = sdf.sweep(
    [
      [0.0, 0.0, 0.0],
      [-0.8, 0.6, 5.5],
      [0.9, -0.4, 11.5],
      [1.7, -0.7, 17.2],
      [1.2, -0.2, 21.8],
    ],
    [3.8, 3.2, 2.65, 2.25, 1.95],
    { smooth: 0.85, mat: 'timber' },
  );

  // 4 dramatic sweeping buttress roots arching UP off trunk shoulder before plunging to turf.
  // Mid-arch sits 2.5-4 voxels proud of the trunk core to read cleanly in front/back from every yaw.
  const rootFrontRight = sdf.sweep(
    [
      [1.2, 1.3, 6.2],
      [4.9, 4.6, 5.8],
      [8.3, 7.7, 2.3],
      [10.8, 10.1, 0.1],
    ],
    [2.3, 1.85, 1.35, 0.85],
    { smooth: 0.65, mat: 'timber' },
  );
  const rootFrontLeft = sdf.sweep(
    [
      [-1.4, 1.5, 5.8],
      [-5.1, 4.2, 5.0],
      [-8.5, 7.0, 2.0],
      [-11.0, 9.0, 0.1],
    ],
    [2.15, 1.7, 1.25, 0.8],
    { smooth: 0.65, mat: 'timber' },
  );
  const rootBackRight = sdf.sweep(
    [
      [1.5, -1.4, 6.0],
      [5.0, -4.5, 5.2],
      [8.6, -7.2, 2.1],
      [10.9, -9.2, 0.1],
    ],
    [2.1, 1.65, 1.2, 0.8],
    { smooth: 0.65, mat: 'timber' },
  );
  const rootBackLeft = sdf.sweep(
    [
      [-1.5, -1.5, 5.6],
      [-4.9, -4.7, 4.9],
      [-8.1, -7.8, 2.0],
      [-10.3, -9.8, 0.1],
    ],
    [2.05, 1.6, 1.2, 0.78],
    { smooth: 0.65, mat: 'timber' },
  );

  // 3 stout upper boughs emerging beneath the carved canopy hollows
  const boughL = sdf.sweep(
    [
      [1.0, -0.4, 16.2],
      [-3.0, 2.5, 20.2],
      [-6.8, 4.4, 23.6],
    ],
    [1.85, 1.4, 1.0],
    { smooth: 0.65, mat: 'timber' },
  );
  const boughR = sdf.sweep(
    [
      [1.6, -0.6, 17.0],
      [5.6, -2.4, 20.8],
      [8.8, -3.7, 24.0],
    ],
    [1.8, 1.35, 0.95],
    { smooth: 0.65, mat: 'timber' },
  );
  const boughF = sdf.sweep(
    [
      [1.2, -0.3, 17.6],
      [0.4, 4.0, 21.6],
      [-0.8, 7.0, 24.4],
    ],
    [1.6, 1.25, 0.9],
    { smooth: 0.65, mat: 'timber' },
  );

  const rawTrunk = sdf.union(
    [trunkCore, rootFrontRight, rootFrontLeft, rootBackRight, rootBackLeft, boughL, boughR, boughF],
    { smooth: 0.65 },
  );

  // Smooth chunky underside root & trunk bark shading (no sub-2px vertical inlays that speckle)
  const barkWithCrevices = sdf.paint(rawTrunk, {
    kind: 'face',
    dir: [0, 0, -1],
    minDot: 0.3,
    mat: 'timberDark',
  });

  // Rich multi-lobe smin canopy with carved underside hollows (full silhouette across 38/145/225 deg)
  const lobeCenter = sdf.transform(sdf.ellipsoid([9.8, 9.8, 7.2], 'foliageLeaf'), { pos: [0.8, 0.2, 29.8] });
  const lobeWest = sdf.transform(sdf.ellipsoid([7.2, 6.8, 5.8], 'foliageLeaf'), { pos: [-6.6, 3.8, 26.8] });
  const lobeEast = sdf.transform(sdf.ellipsoid([7.0, 6.8, 5.8], 'foliageLeaf'), { pos: [8.0, -3.4, 26.6] });
  const lobeNorth = sdf.transform(sdf.ellipsoid([7.2, 7.2, 6.0], 'foliageLeaf'), { pos: [-3.8, -7.0, 27.2] });
  const lobeSouth = sdf.transform(sdf.ellipsoid([7.2, 7.2, 6.0], 'foliageLeaf'), { pos: [4.2, 7.2, 27.2] });
  const lobeCrown = sdf.transform(sdf.ellipsoid([8.2, 8.0, 5.0], 'foliageLeaf'), { pos: [0.6, 0.4, 33.4] });
  const canopyMass = sdf.union(
    [lobeCenter, lobeWest, lobeEast, lobeNorth, lobeSouth, lobeCrown],
    { smooth: 2.3 },
  );

  // Carve underside hollows so the boughs & shaded trunk bark read cleanly under the canopy
  const hollowA = sdf.transform(sdf.ellipsoid([4.2, 4.0, 3.4]), { pos: [-2.8, -2.2, 22.8] });
  const hollowB = sdf.transform(sdf.ellipsoid([4.0, 3.8, 3.2]), { pos: [5.4, 2.6, 22.6] });
  const carvedCanopy = sdf.subtract(canopyMass, sdf.union([hollowA, hollowB]), {
    blend: { smooth: 0.9 },
    cutMat: 'foliageDark',
  });

  // Smooth macro dome envelope for painterly lighting (normalTransfer weight 0.68)
  const envelope = sdf.transform(sdf.ellipsoid([14.0, 14.0, 9.5]), { pos: [0.8, 0.2, 28.6] });
  const transferredCanopy = sdf.normalTransfer(carvedCanopy, envelope, 0.68);

  // Deterministic 3px blossom clusters preserving transferred canopy normals
  const canopyNode = sdf.scatter(transferredCanopy, 'blossom', {
    seed: 2029,
    count: 24,
    clusterSize: 3,
    minSpacing: 4,
  });

  // NO_OUTLINE grass tufts clustered around the buttress roots
  const tufts: ReturnType<typeof sdf.transform>[] = [
    sdf.transform(sdf.box([1.4, 1.4, 3.8], { mat: 'grass' }), { pos: [6.8, 9.2, 1.8], rot: { pitch: 0.2 } }),
    sdf.transform(sdf.box([1.4, 1.4, 3.0], { mat: 'grass' }), { pos: [8.4, 8.2, 1.4], rot: { roll: -0.22 } }),
    sdf.transform(sdf.box([1.4, 1.4, 3.6], { mat: 'grass' }), { pos: [-7.6, 7.6, 1.7], rot: { pitch: -0.18 } }),
    sdf.transform(sdf.box([1.3, 1.3, 3.2], { mat: 'grass' }), { pos: [-9.0, 6.2, 1.5], rot: { roll: 0.22 } }),
    sdf.transform(sdf.box([1.3, 1.3, 3.4], { mat: 'grass' }), { pos: [7.2, -8.2, 1.6], rot: { pitch: -0.22 } }),
    sdf.transform(sdf.box([1.3, 1.3, 3.0], { mat: 'grass' }), { pos: [-6.8, -8.4, 1.4], rot: { roll: -0.2 } }),
  ];
  const grassNode = sdf.union(tufts, 'hard');

  return { trunkNode: barkWithCrevices, canopyNode, grassNode };
}

export function buildSdfGnarledTreeFixture(): AuthoredVolumeIR {
  const b = createSceneBuilder(SHOWCASE_PALETTE);
  const { trunkNode, canopyNode, grassNode } = makeGnarledTreeNodes();

  const mound = b.definePart(
    'turf',
    'grass',
    // Height 3 at z=-1 spans half-integer caps z=-2.5..0.5, so integer layers z=-2..0 stay solid.
    sdf.transform(sdf.cylinder(3.0, 14.5, 13.8, { radius: 0.6, mat: 'grass' }), { pos: [0, 0, -1.0] }),
  );
  const trunk = b.definePart('treeTrunk', 'timber', trunkNode);
  const canopy = b.definePart('treeCanopy', 'foliageLeaf', canopyNode);
  const grass = b.definePart('treeGrass', 'grass', grassNode, { noOutline: true });

  b.place(mound);
  b.place(trunk);
  b.place(canopy);
  b.place(grass);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 3. SDF Mini Utility Truck (FACE_SNAP + chamfer + smin + subtract + inlay + sockets)
// ---------------------------------------------------------------------------

function makeWheelNode() {
  // Axis along X; outer hub faces +X (left wheels rotate 180 deg yaw via socket mount)
  const tire = sdf.cylinder(4.2, 5.0, 5.0, { axis: 'X', radius: 0.6, mat: 'tire' });
  const rimPocket = sdf.transform(sdf.cylinder(1.6, 2.9, 2.9, { axis: 'X' }), { pos: [1.9, 0, 0] });
  const recessed = sdf.subtract(tire, rimPocket, { blend: 'hard', cutMat: 'iron' });
  const hubCap = sdf.transform(sdf.cylinder(1.6, 1.35, 1.35, { axis: 'X', mat: 'iron' }), { pos: [1.4, 0, 0] });
  return sdf.union([recessed, hubCap], 'hard');
}

function makeTruckChassisNode() {
  const frame = sdf.boxBounds([-8, -21, 4], [8, 21, 7], { mat: 'tire' });
  // Chunky stepped forged-iron front & rear bumpers
  const frontBumper = sdf.transform(sdf.box([23.0, 3.6, 3.0], { chamfer: 0.6, mat: 'iron' }), {
    pos: [0, 22.8, 6.2],
  });
  const rearBumper = sdf.transform(sdf.box([21.0, 2.8, 2.6], { chamfer: 0.5, mat: 'iron' }), {
    pos: [0, -22.2, 6.2],
  });
  // Side chrome exhaust stack rising beside the cab on +X
  const exhaust = sdf.sweep(
    [
      [8.2, -2.5, 6.5],
      [11.4, -2.5, 7.2],
      [11.4, -2.5, 25.0],
      [12.3, -3.5, 26.8],
    ],
    [0.9, 0.9, 0.85, 0.78],
    { smooth: 0.6, mat: 'iron' },
  );
  // Subtle lower door running boards on both sides
  const stepBoard = sdf.mirror(
    sdf.transform(sdf.box([2.2, 11.5, 1.4], { mat: 'iron' }), { pos: [10.6, 3.2, 6.2] }),
    'X',
    0,
  );
  return sdf.union([frame, frontBumper, rearBumper, exhaust, stepBoard], 'hard');
}

function makeTruckBodyNode() {
  // 1) Sharp flat lower body & cargo bed box -> FACE_SNAP on outer vertical flanks & tailgate
  const lowerBody = sdf.boxBounds([-10, -21, 7], [10, 9, 15], { mat: 'bodyRed' });

  // 2) Sculpted sloped engine hood (extrude along X -> (u=Y, v=Z)) with beveled shoulder
  const hoodProfile: Vec2[] = [
    [8.5, 7.0],
    [22.0, 7.0],
    [22.0, 14.0],
    [20.2, 15.6],
    [8.5, 16.5],
  ];
  const hoodDeck = sdf.extrude(hoodProfile, 19.2, { axis: 'X', bevel: 0.7, mat: 'bodyRed' });

  // 3) Raised power-bulge hood scoop smoothly blended via smin into hood deck (no dark slit intake!)
  const hoodScoop = sdf.transform(sdf.box([7.8, 10.2, 3.0], { chamfer: 0.85, mat: 'bodyRed' }), {
    pos: [0, 14.2, 16.9],
    rot: { pitch: -0.05 },
  });
  const sculptedHood = sdf.union([hoodDeck, hoodScoop], { smooth: 0.65 });

  // 4) Protruding chamfered wheel-arch fenders stepping OUT ~3 voxels from the body
  const fenderFront = sdf.transform(sdf.box([5.4, 13.8, 8.8], { chamfer: 1.0, mat: 'bodyRed' }), {
    pos: [10.2, 13.5, 10.6],
  });
  const fenderRear = sdf.transform(sdf.box([5.2, 13.8, 8.4], { chamfer: 1.0, mat: 'bodyRed' }), {
    pos: [10.1, -13.5, 10.4],
  });
  const wellFront = sdf.transform(sdf.cylinder(12.0, 6.1, 6.1, { axis: 'X' }), {
    pos: [11.0, 13.5, 5.0],
  });
  const wellRear = sdf.transform(sdf.cylinder(12.0, 6.1, 6.1, { axis: 'X' }), {
    pos: [11.0, -13.5, 5.0],
  });
  const rightFenders = sdf.subtract(
    sdf.union([fenderFront, fenderRear], 'hard'),
    sdf.union([wellFront, wellRear], 'hard'),
    { blend: 'hard', cutMat: 'tire' },
  );
  const allFenders = sdf.mirror(rightFenders, 'X', 0);

  // 5) Tapered cab greenhouse with exact 1:4 sloped windshield plane (4y + z <= 53.0)
  const invSlope = 1 / Math.hypot(0, 4, 1);
  const windshieldPlane = sdf.plane([0, 4, 1], 53.0 * invSlope, 'bodyRed');
  const cabCore = sdf.intersect(
    sdf.boxBounds([-9, -2.5, 15], [9, 9.5, 25], { mat: 'bodyRed' }),
    windshieldPlane,
    'hard',
  );
  // Subtle cream roof visor & cab cap (casts crisp 1px visor shadow without burying the windshield)
  const roofCap = sdf.transform(sdf.box([18.8, 11.0, 2.2], { chamfer: 0.75, mat: 'stripeCream' }), {
    pos: [0, 2.3, 25.3],
  });

  // Combine main chassis-mounted body shell with hard seams (triggers HARD_CREASE on fender steps!)
  const combinedBody = sdf.union([lowerBody, sculptedHood, allFenders, cabCore, roofCap], 'hard');

  // 6) Subtract deeply recessed open cargo bed cavity (exposes integer z=8 plank bed floor)
  const bedCavity = sdf.boxBounds([-7.5, -19.5, 9], [7.5, -4.0, 17]);
  // Subtract wide, deeply recessed front radiator grille bay on +Y nose
  const grilleBay = sdf.transform(sdf.box([13.0, 3.6, 5.4]), { pos: [0, 21.8, 11.1] });
  const carvedBody = sdf.subtract(
    combinedBody,
    sdf.union([bedCavity, grilleBay], 'hard'),
    { blend: 'hard', cutMat: 'tire' },
  );

  // 7) Inlay passes (all requireHit: true so zero silent misses):
  //    a) Warm oak cargo bed plank floor at z=8
  const withBedWood = sdf.paint(carvedBody, {
    kind: 'inlay',
    mask: sdf.transform(sdf.box([15.2, 15.8, 1.4]), { pos: [0, -11.8, 8.1] }),
    mat: 'timber',
    requireHit: true,
    protected: true,
  });
  //    b) Cream center racing stripe across sloped hood deck & power bulge
  const withRacingStripe = sdf.paint(withBedWood, {
    kind: 'inlay',
    mask: sdf.transform(sdf.box([4.0, 13.8, 6.8]), { pos: [0, 15.6, 17.2] }),
    mat: 'stripeCream',
    requireHit: true,
    protected: true,
  });
  //    c) Sloped cyan-sky front windshield glass inlay (leaves bold 1.6-voxel red A-pillars)
  const withWindshield = sdf.paint(withRacingStripe, {
    kind: 'inlay',
    mask: sdf.transform(sdf.box([14.8, 4.4, 6.6]), { pos: [0, 8.4, 20.3] }),
    mat: 'glass',
    requireHit: true,
    protected: true,
  });
  //    d) Left & right side cab windows
  const withSideGlass = sdf.paint(withWindshield, {
    kind: 'inlay',
    mask: sdf.mirror(
      sdf.transform(sdf.box([2.2, 7.0, 5.6]), { pos: [8.8, 2.7, 20.0] }),
      'X',
      0,
    ),
    mat: 'glass',
    requireHit: true,
    protected: true,
  });

  // 8) Chunky >= 1.5-voxel forged-iron vertical radiator grille bars anchored solidly into the bay
  const grilleSlats = sdf.union(
    [-2.5, 2.5].map((sx) =>
      sdf.transform(sdf.box([1.8, 2.4, 5.0], { mat: 'iron' }), { pos: [sx, 20.6, 11.1] }),
    ),
    'hard',
  );

  // 9) Protruding rounded headlights (iron bezel + amber emissive lens) & rear marker lamps
  const headlightBezel = sdf.mirror(
    sdf.transform(sdf.cylinder(2.2, 2.0, 2.0, { axis: 'Y', mat: 'iron' }), { pos: [7.9, 21.8, 11.4] }),
    'X',
    0,
  );
  const headlightLens = sdf.mirror(
    sdf.transform(sdf.cylinder(1.4, 1.35, 1.35, { axis: 'Y', mat: 'headlight' }), { pos: [7.9, 22.7, 11.4] }),
    'X',
    0,
  );
  const rearMarkers = sdf.mirror(
    sdf.transform(sdf.box([2.2, 1.0, 2.0], { mat: 'headlight' }), { pos: [7.6, -21.2, 11.6] }),
    'X',
    0,
  );

  // Clean dark-walnut plank seams inlaid flush across the flat oak cargo bed floor
  const bedWithGrooves = sdf.paint(withSideGlass, {
    kind: 'inlay',
    mask: sdf.union(
      [
        sdf.transform(sdf.box([0.9, 15.0, 1.4]), { pos: [-2.6, -11.8, 8.1] }),
        sdf.transform(sdf.box([0.9, 15.0, 1.4]), { pos: [2.6, -11.8, 8.1] }),
      ],
      'hard',
    ),
    mat: 'timberDark',
    requireHit: true,
    protected: true,
  });

  return sdf.union([bedWithGrooves, grilleSlats, headlightBezel, headlightLens, rearMarkers], 'hard');
}

function addTruckToBuilder(
  b: ReturnType<typeof createSceneBuilder>,
  prefix: string,
  offset: readonly [number, number, number] = [0, 0, 0],
  yaw = 0,
): void {
  const chassisDef = b.definePart(`${prefix}Chassis`, 'tire', makeTruckChassisNode(), {
    sockets: {
      wheelFL: { pos: [-10.5, 13.5, 5.0], normal: [-1, 0, 0], up: [0, 0, 1] },
      wheelFR: { pos: [10.5, 13.5, 5.0], normal: [1, 0, 0], up: [0, 0, 1] },
      wheelRL: { pos: [-10.5, -13.5, 5.0], normal: [-1, 0, 0], up: [0, 0, 1] },
      wheelRR: { pos: [10.5, -13.5, 5.0], normal: [1, 0, 0], up: [0, 0, 1] },
    },
  });
  const wheelDef = b.definePart(`${prefix}Wheel`, 'tire', makeWheelNode(), {
    sockets: {
      hubCenter: { pos: [0, 0, 0], normal: [1, 0, 0], up: [0, 0, 1] },
    },
  });
  const bodyDef = b.definePart(`${prefix}Body`, 'bodyRed', makeTruckBodyNode());

  const chassis = b.place(chassisDef, {
    name: `${prefix}Chassis`,
    transform: { pos: offset, rot: { yaw } },
  });
  b.place(bodyDef, {
    name: `${prefix}Body`,
    transform: { pos: offset, rot: { yaw } },
  });
  b.place(wheelDef, {
    name: `${prefix}Wheel_FL`,
    mate: { from: 'hubCenter', toPart: chassis, toSocket: 'wheelFL' },
  });
  b.place(wheelDef, {
    name: `${prefix}Wheel_FR`,
    mate: { from: 'hubCenter', toPart: chassis, toSocket: 'wheelFR' },
  });
  b.place(wheelDef, {
    name: `${prefix}Wheel_RL`,
    mate: { from: 'hubCenter', toPart: chassis, toSocket: 'wheelRL' },
  });
  b.place(wheelDef, {
    name: `${prefix}Wheel_RR`,
    mate: { from: 'hubCenter', toPart: chassis, toSocket: 'wheelRR' },
  });
}

export function buildSdfTruckFixture(): AuthoredVolumeIR {
  const b = createSceneBuilder(SHOWCASE_PALETTE);
  addTruckToBuilder(b, 'truck');
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 4. Combined SDF Detail Showcase Diorama (well-spaced across yaws 38 / 145 / 225 deg)
// ---------------------------------------------------------------------------

export function buildSdfDetailShowcase(): AuthoredVolumeIR {
  const b = createSceneBuilder(SHOWCASE_PALETTE);

  // Chamfered cool-stone diorama plinth topped with meadow turf inlay + stepping stones
  const plinthCore = sdf.boxBounds([-47, -45, -3], [47, 43, 0], { chamfer: 1.0, mat: 'stone' });
  const plinthTurf = sdf.paint(plinthCore, {
    kind: 'inlay',
    mask: sdf.boxBounds([-44, -42, 0], [44, 40, 0]),
    mat: 'grass',
    requireHit: true,
  });
  const plinthNode = sdf.paint(plinthTurf, {
    kind: 'inlay',
    mask: sdf.union(
      [
        sdf.transform(sdf.cylinder(1.4, 5.2, 5.2, { radius: 0.5 }), { pos: [-8, -14, 0] }),
        sdf.transform(sdf.cylinder(1.4, 4.4, 4.4, { radius: 0.5 }), { pos: [3, -8, 0] }),
        sdf.transform(sdf.cylinder(1.4, 4.0, 4.0, { radius: 0.5 }), { pos: [-16, 4, 0] }),
      ],
      'hard',
    ),
    mat: 'stone',
    requireHit: true,
  });
  const plinthDef = b.definePart('plinth', 'stone', plinthNode);
  b.place(plinthDef);

  // Oak Barrel at (-22, -30, 1) — clear foreground/sky separation across 38/145/225 deg
  const barrelDef = b.definePart('barrel', 'timber', makeBarrelNode());
  b.place(barrelDef, { transform: { pos: [-22, -30, 1], rot: { yaw: -0.25 } } });

  // Gnarled Tree at (-30, 24, 1)
  const { trunkNode, canopyNode, grassNode } = makeGnarledTreeNodes();
  const treeTrunkDef = b.definePart('treeTrunk', 'timber', trunkNode);
  const treeCanopyDef = b.definePart('treeCanopy', 'foliageLeaf', canopyNode);
  const treeGrassDef = b.definePart('treeGrass', 'grass', grassNode, { noOutline: true });
  b.place(treeTrunkDef, { transform: { pos: [-30, 24, 1] } });
  b.place(treeCanopyDef, { transform: { pos: [-30, 24, 1] } });
  b.place(treeGrassDef, { transform: { pos: [-30, 24, 1] } });

  // Sculpted Mini Utility Truck at (28, 4, 1)
  addTruckToBuilder(b, 'truck', [28, 4, 1], 0);

  b.setGameplayAnchor([0, 0, 1]);
  return b.compile();
}
