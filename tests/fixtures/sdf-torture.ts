/**
 * Probe 02 Component 1 — The 4 Council #1 Torture Fixtures + 96^3 Stress Fixture
 *
 * Shared test fixture palettes imported from @pixmint/core.
 * Fixtures:
 *   1. buildBeamWallFixture()           — Same-part flat vertical wall + 1px protruding horizontal beams (FACE_SNAP)
 *   2. buildSlopedRampFixture()         — 1:4 sloped glazed window (x + z/4 <= 10.875, exact oct16 normal, !FACE_SNAP)
 *   3. buildRotatedAwningFixture(deg)   — Barrel-vaulted striped awning w/ shared centerline refCurve (0 / 22.5 / 37 deg)
 *   4. buildCanopyTreeFixture(transfer) — Leaning Y-fork sweep trunk + carved smin canopy + normalTransfer + scatter + NO_OUTLINE grass
 *   5. buildTortureQuadScene()          — Combined diorama of all 4 fixtures on one plinth
 *   6. buildStress96Fixture()           — Multi-part ~96x96x72 stress asset (20+ parts, ~80 primitives)
 */

import {
  COTTAGE_PALETTE,
  POTION_CART_PALETTE,
  TRUCK_PALETTE,
  createMaterialPalette,
} from '../../packages/core/src';
import type { AuthoredVolumeIR, Vec2 } from '../../packages/core/src';
import { createSceneBuilder, sdf } from '../../packages/core/src';

export const TORTURE_PALETTE = createMaterialPalette(
  'pixmint-sdf-torture-v1',
  [
    {
      name: 'plaster',
      finish: 'MATTE',
      tiers: ['#6e5f6e', '#a69291', '#dcc8ac', '#f5e7c8'],
      outline: { lit: '#6e5f6e', shadow: '#1a1424' },
    },
    {
      name: 'timber',
      finish: 'MATTE',
      tiers: ['#301e26', '#4f2a2a', '#7a4534', '#ad6e44'],
      outline: { lit: '#301e26', shadow: '#1a1424' },
    },
    {
      name: 'stone',
      finish: 'MATTE',
      tiers: ['#2f3245', '#515466', '#7f7e85', '#b5ada1'],
      outline: { lit: '#2f3245', shadow: '#1a1424' },
    },
    {
      name: 'glass',
      finish: 'GLASS',
      tiers: ['#243354', '#395d82', '#64a3ba', '#b8f0eb'],
      outline: { lit: '#243354', shadow: '#1a1424' },
    },
    {
      name: 'awningRed',
      finish: 'MATTE',
      tiers: ['#531a17', '#7f2f37', '#ad434b', '#d9716b'],
      outline: { lit: '#531a17', shadow: '#1a1424' },
    },
    {
      name: 'awningCream',
      finish: 'MATTE',
      tiers: ['#a69291', '#d8bc9b', '#f5e7c8', '#fff4dc'],
      outline: { lit: '#6e5f6e', shadow: '#1a1424' },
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
      tiers: ['#642b44', '#a84d66', '#e6808e', '#ffccb8'],
      outline: { lit: '#642b44', shadow: '#1a1424' },
    },
    {
      name: 'grass',
      finish: 'MATTE',
      tiers: ['#1a2b30', '#2e5e44', '#56964e', '#829e59'],
      outline: { lit: '#1a2b30', shadow: '#1a1424' },
    },
  ],
  {
    backgroundHex: '#1f2436',
    groundShadowHex: '#131724',
  },
);

// Export read-only re-exports so consumers can reference canonical palettes if desired.
export { COTTAGE_PALETTE, POTION_CART_PALETTE, TRUCK_PALETTE };

// ---------------------------------------------------------------------------
// Shared Arch Geometry Builder (barrel-vault crescent + centerline refCurve)
// ---------------------------------------------------------------------------

function makeBarrelArch(
  innerR: number,
  outerR: number,
  segments: number,
  halfSpanAngle = Math.PI * 0.44,
): { poly: Vec2[]; refCurve: Vec2[] } {
  const outer: Vec2[] = [];
  const inner: Vec2[] = [];
  const refCurve: Vec2[] = [];
  const midR = (innerR + outerR) * 0.5;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const a = Math.PI * 0.5 + halfSpanAngle - t * (halfSpanAngle * 2);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    outer.push([ca * outerR, sa * outerR]);
    inner.push([ca * innerR, sa * innerR]);
    refCurve.push([ca * midR, sa * midR]);
  }
  inner.reverse();
  return { poly: [...outer, ...inner], refCurve };
}

function makeBeamWallNode() {
  // Same-part flat vertical plaster wall + 1px protruding horizontal timber beams.
  // All boxes are sharp (radius = 0, chamfer = 0) with exact 90-degree transforms -> FACE_SNAP.
  const wall = sdf.boxBounds([0, 0, 0], [3, 19, 17], { mat: 'plaster' });
  const beamLow = sdf.boxBounds([4, 0, 4], [4, 19, 5], { mat: 'timber' });
  const beamMid = sdf.boxBounds([4, 0, 10], [4, 19, 11], { mat: 'timber' });
  const beamTop = sdf.boxBounds([4, 0, 16], [4, 19, 17], { mat: 'timber' });
  return sdf.union([wall, beamLow, beamMid, beamTop], 'hard');
}

function makeSlopedRampWindowNode() {
  // Exact 1:4 sloped plane: x + z/4 <= 10.875  <=>  (4x + z - 43.5)/sqrt(17) <= 0
  const invLen = 1 / Math.hypot(4, 0, 1);
  const slopedPlane = sdf.plane([4, 0, 1], 43.5 * invLen, 'glass');
  const glassVolume = sdf.boxBounds([0, 0, 0], [14, 12, 16], { mat: 'glass' });
  return sdf.intersect(glassVolume, slopedPlane, 'hard');
}

function makeAwningNode(depth = 20, innerR = 7.5, outerR = 10.5) {
  const { poly, refCurve } = makeBarrelArch(innerR, outerR, 24);
  const arch = sdf.extrude(poly, depth, { axis: 'Y', refCurve, mat: 'awningRed' });
  return sdf.paint(arch, {
    kind: 'stripes',
    coord: 'u',
    width: 4.0,
    mats: ['awningRed', 'awningCream'],
    phase: 0.25,
  });
}

function makeCanopyAndTrunkNodes(enableTransfer: boolean) {
  // Leaning curved trunk with visible Y-fork built from exact sdRoundCone sweep chains
  const trunkMain = sdf.sweep(
    [
      [0, 0, 0],
      [1.2, 0.4, 5],
      [2.6, 0.2, 10],
      [2.0, -0.3, 14],
    ],
    [2.4, 1.9, 1.4, 1.0],
    { smooth: 0.9, mat: 'timber' },
  );
  const forkLeft = sdf.sweep(
    [
      [2.4, 0.1, 10],
      [-0.8, 1.8, 14],
      [-3.5, 2.2, 17.5],
    ],
    [1.3, 0.95, 0.7],
    { smooth: 0.6, mat: 'timber' },
  );
  const forkRight = sdf.sweep(
    [
      [2.3, 0.0, 11],
      [5.5, -1.6, 15],
      [7.4, -2.0, 18.0],
    ],
    [1.2, 0.9, 0.65],
    { smooth: 0.6, mat: 'timber' },
  );
  const trunkNode = sdf.union([trunkMain, forkLeft, forkRight], { smooth: 0.8 });

  // Multi-lobe smin canopy with carved underside hollows
  const lobeA = sdf.transform(sdf.ellipsoid([8.0, 7.2, 6.2], 'foliageLeaf'), { pos: [2.0, 0.0, 21.5] });
  const lobeB = sdf.transform(sdf.ellipsoid([6.2, 5.8, 5.0], 'foliageLeaf'), { pos: [-4.2, 2.4, 19.2] });
  const lobeC = sdf.transform(sdf.ellipsoid([6.0, 5.6, 5.2], 'foliageLeaf'), { pos: [7.6, -2.2, 19.6] });
  const lobeD = sdf.transform(sdf.ellipsoid([5.2, 5.4, 4.6], 'foliageLeaf'), { pos: [0.5, -4.4, 20.5] });
  const lobeE = sdf.transform(sdf.ellipsoid([5.0, 4.8, 4.4], 'foliageLeaf'), { pos: [4.0, 4.6, 20.2] });
  const lobes = sdf.union([lobeA, lobeB, lobeC, lobeD, lobeE], { smooth: 2.2 });

  const hollowA = sdf.transform(sdf.ellipsoid([3.4, 3.2, 2.8]), { pos: [-1.5, -2.0, 16.0] });
  const hollowB = sdf.transform(sdf.ellipsoid([3.2, 3.0, 2.6]), { pos: [5.5, 2.2, 15.8] });
  const carvedCanopy = sdf.subtract(lobes, sdf.union([hollowA, hollowB]), {
    blend: { smooth: 0.8 },
    cutMat: 'foliageDark',
  });

  // Smooth macro dome envelope for normalTransfer (soft painterly lighting)
  const envelope = sdf.transform(sdf.ellipsoid([11.5, 10.5, 7.8]), { pos: [1.8, 0.2, 20.2] });

  const shadedCanopy = enableTransfer
    ? sdf.normalTransfer(carvedCanopy, envelope, 0.7)
    : carvedCanopy;

  // Deterministic 2-3px blossom clusters (preserves host analytical/transferred normals!)
  const finalCanopy = sdf.scatter(shadedCanopy, 'blossom', {
    seed: 1337,
    count: 26,
    clusterSize: 3,
    minSpacing: 3,
  });

  // Low grass tuft cluster (NO_OUTLINE flag)
  const tuftA = sdf.transform(sdf.box([1.4, 1.4, 4.0], { mat: 'grass' }), { pos: [-4, -3, 2], rot: { pitch: 0.18 } });
  const tuftB = sdf.transform(sdf.box([1.4, 1.4, 3.2], { mat: 'grass' }), { pos: [-2.6, -2.4, 1.6], rot: { roll: -0.22 } });
  const tuftC = sdf.transform(sdf.box([1.2, 1.2, 3.6], { mat: 'grass' }), { pos: [4.2, 2.8, 1.8], rot: { pitch: -0.2, roll: 0.16 } });
  const grassNode = sdf.union([tuftA, tuftB, tuftC], 'hard');

  return { trunkNode, finalCanopy, grassNode };
}

// ---------------------------------------------------------------------------
// 1. Beam Wall Torture Fixture
// ---------------------------------------------------------------------------

export function buildBeamWallFixture(): AuthoredVolumeIR {
  const b = createSceneBuilder(TORTURE_PALETTE);
  const wallPart = b.definePart('beamWall', 'plaster', makeBeamWallNode());
  b.place(wallPart);
  b.setGameplayAnchor([2, 9.5, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 2. 1:4 Sloped Glazed Window Torture Fixture
// ---------------------------------------------------------------------------

export function buildSlopedRampFixture(): AuthoredVolumeIR {
  const b = createSceneBuilder(TORTURE_PALETTE);
  const glassPart = b.definePart('slopedGlass', 'glass', makeSlopedRampWindowNode());
  b.place(glassPart);
  b.setGameplayAnchor([5, 6, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 3. Rotated Striped Barrel-Vault Awning Torture Fixture (0 / 22.5 / 37 deg)
// ---------------------------------------------------------------------------

export function buildRotatedAwningFixture(rotDeg: 0 | 22.5 | 37): AuthoredVolumeIR {
  const b = createSceneBuilder(TORTURE_PALETTE);
  const awning = b.definePart('stripedAwning', 'awningRed', makeAwningNode(20, 7.5, 10.5));
  b.place(awning, {
    transform: {
      pos: [0, 0, 2],
      rot: { yaw: (rotDeg * Math.PI) / 180 },
    },
  });
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 4. Canopy Tree + normalTransfer Toggle + Scatter + NO_OUTLINE Grass Fixture
// ---------------------------------------------------------------------------

export function buildCanopyTreeFixture(enableTransfer: boolean): AuthoredVolumeIR {
  const b = createSceneBuilder(TORTURE_PALETTE);
  const { trunkNode, finalCanopy, grassNode } = makeCanopyAndTrunkNodes(enableTransfer);

  const ground = b.definePart('ground', 'grass', sdf.boxBounds([-9, -9, -1], [10, 9, 0], { mat: 'grass' }));
  const trunk = b.definePart('trunk', 'timber', trunkNode);
  const canopy = b.definePart('canopy', 'foliageLeaf', finalCanopy);
  const grassTufts = b.definePart('grassTufts', 'grass', grassNode, { noOutline: true });

  b.place(ground);
  b.place(trunk);
  b.place(canopy);
  b.place(grassTufts);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 5. Combined Diorama Putting All 4 Torture Fixtures on One Plinth
// ---------------------------------------------------------------------------

export function buildTortureQuadScene(): AuthoredVolumeIR {
  const b = createSceneBuilder(TORTURE_PALETTE);

  const plinth = b.definePart(
    'plinth',
    'stone',
    sdf.boxBounds([-26, -24, -2], [26, 24, 0], { chamfer: 1.0, mat: 'stone' }),
  );
  const wallPart = b.definePart('beamWall', 'plaster', makeBeamWallNode());
  const glassPart = b.definePart('slopedGlass', 'glass', makeSlopedRampWindowNode());
  const awningPart = b.definePart('stripedAwning', 'awningRed', makeAwningNode(16, 6.5, 9.5));
  const { trunkNode, finalCanopy, grassNode } = makeCanopyAndTrunkNodes(true);
  const trunkPart = b.definePart('trunk', 'timber', trunkNode);
  const canopyPart = b.definePart('canopy', 'foliageLeaf', finalCanopy);
  const grassPart = b.definePart('grassTufts', 'grass', grassNode, { noOutline: true });

  b.place(plinth);
  b.place(wallPart, { transform: { pos: [-21, -20, 1] } });
  b.place(glassPart, { transform: { pos: [4, -19, 1] } });
  b.place(awningPart, { transform: { pos: [-12, 12, 3], rot: { yaw: (22.5 * Math.PI) / 180 } } });
  b.place(trunkPart, { transform: { pos: [12, 11, 1] } });
  b.place(canopyPart, { transform: { pos: [12, 11, 1] } });
  b.place(grassPart, { transform: { pos: [12, 11, 1] } });

  b.setGameplayAnchor([0, 0, 1]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// 6. Realistic ~96x96x72 Multi-Part Stress Fixture (20+ parts, ~80 primitives)
// ---------------------------------------------------------------------------

export function buildStress96Fixture(): AuthoredVolumeIR {
  const b = createSceneBuilder(TORTURE_PALETTE);

  // Foundation plinth + stone border steps (4 parts)
  const basePlate = b.definePart('basePlate', 'stone', sdf.box([92, 92, 4], { chamfer: 1.0, mat: 'stone' }), {
    sockets: {
      topCenter: { pos: [0, 0, 2], normal: [0, 0, 1], up: [0, 1, 0] },
    },
  });
  const base = b.place(basePlate, { transform: { pos: [0, 0, 2] } });

  const stepDef = b.definePart('step', 'stone', sdf.box([20, 6, 3], { chamfer: 0.75, mat: 'stone' }));
  b.place(stepDef, { transform: { pos: [0, 44, 1.5] } });
  b.place(stepDef, { transform: { pos: [0, -44, 1.5] } });
  b.place(stepDef, { transform: { pos: [44, 0, 1.5], rot: { yaw: Math.PI * 0.5 } } });

  // Main plaster hall with arched doorway & recessed windows (1 part, ~10 primitives)
  const hallOuter = sdf.box([44, 34, 24], { radius: 0.6, mat: 'plaster' });
  const doorCut = sdf.transform(sdf.box([10, 8, 15], { radius: 1.2 }), { pos: [0, 17, -4.5] });
  const winCutL = sdf.transform(sdf.box([8, 6, 8]), { pos: [-13, 17, 3] });
  const winCutR = sdf.transform(sdf.box([8, 6, 8]), { pos: [13, 17, 3] });
  const hallBody = sdf.subtract(hallOuter, sdf.union([doorCut, winCutL, winCutR]), { blend: 'hard' });
  const hallDef = b.definePart('mainHall', 'plaster', hallBody, {
    sockets: {
      bottom: { pos: [0, 0, -12], normal: [0, 0, 1], up: [0, 1, 0] },
      roofMount: { pos: [0, 0, 12], normal: [0, 0, 1], up: [0, 1, 0] },
      wingL: { pos: [-22, 0, 0], normal: [-1, 0, 0], up: [0, 0, 1] },
      wingR: { pos: [22, 0, 0], normal: [1, 0, 0], up: [0, 0, 1] },
    },
  });
  const hall = b.place(hallDef, {
    name: 'mainHall',
    mate: { from: 'bottom', toPart: base, toSocket: 'topCenter' },
  });

  // Barrel-vault striped roof over main hall (1 part)
  const { poly: rPoly, refCurve: rCurve } = makeBarrelArch(14.5, 18.5, 20, Math.PI * 0.45);
  const roofNode = sdf.paint(
    sdf.extrude(rPoly, 48, { axis: 'X', refCurve: rCurve, mat: 'awningRed' }),
    { kind: 'stripes', coord: 'u', width: 3.0, mats: ['awningRed', 'awningCream'] },
  );
  const roofDef = b.definePart('stripedRoof', 'awningRed', roofNode, {
    sockets: { mount: { pos: [0, 0, 2], normal: [0, 0, 1], up: [0, 1, 0] } },
  });
  b.place(roofDef, {
    mate: { from: 'mount', toPart: hall, toSocket: 'roofMount', offset: [0, 0, -1] },
  });

  // Timber columns & corner pilasters (8 parts via socketed placement)
  const pillarNode = sdf.union(
    [
      sdf.cylinder(24, 2.2, 1.9, { mat: 'timber' }),
      sdf.transform(sdf.box([5.5, 5.5, 2.4], { mat: 'stone' }), { pos: [0, 0, -11] }),
      sdf.transform(sdf.box([5.2, 5.2, 2.0], { mat: 'timber' }), { pos: [0, 0, 11] }),
    ],
    'hard',
  );
  const pillarDef = b.definePart('pillar', 'timber', pillarNode);
  const pillarCoords: ReadonlyArray<[number, number]> = [
    [-26, -20], [26, -20], [-26, 20], [26, 20],
    [-38, -28], [38, -28], [-38, 28], [38, 28],
  ];
  for (let i = 0; i < pillarCoords.length; i++) {
    const [px, py] = pillarCoords[i]!;
    b.place(pillarDef, { name: `pillar_${i}`, transform: { pos: [px, py, 16] } });
  }

  // Two side wing pavilions with sloped glass windows (2 parts, ~12 primitives)
  const wingNode = sdf.union(
    [
      sdf.box([16, 22, 16], { mat: 'plaster' }),
      sdf.transform(
        sdf.intersect(
          sdf.box([14, 18, 10], { mat: 'glass' }),
          sdf.plane([1, 0, 0.5], 6.0, 'glass'),
        ),
        { pos: [0, 0, 12] },
      ),
      sdf.transform(sdf.box([17, 23, 2], { mat: 'timber' }), { pos: [0, 0, 7.5] }),
      sdf.transform(sdf.box([17, 23, 2], { mat: 'timber' }), { pos: [0, 0, -7.5] }),
    ],
    'hard',
  );
  const wingDef = b.definePart('wing', 'plaster', wingNode);
  b.place(wingDef, { name: 'wingL', transform: { pos: [-30, 0, 12], rot: { yaw: Math.PI } } });
  b.place(wingDef, { name: 'wingR', transform: { pos: [30, 0, 12] } });

  // Four courtyard trees with curved smin trunks & multi-lobe canopies (8 parts, ~32 primitives)
  const miniTrunkNode = sdf.sweep(
    [
      [0, 0, 0],
      [1.0, 0.5, 6],
      [0.4, -0.4, 12],
    ],
    [2.0, 1.4, 0.9],
    { smooth: 0.7, mat: 'timber' },
  );
  const miniCanopyNode = sdf.union(
    [
      sdf.transform(sdf.ellipsoid([7.0, 6.5, 5.5], 'foliageLeaf'), { pos: [0, 0, 15] }),
      sdf.transform(sdf.ellipsoid([5.0, 5.2, 4.4], 'foliageDark'), { pos: [4.2, 2.0, 13.5] }),
      sdf.transform(sdf.ellipsoid([4.8, 4.6, 4.0], 'foliageLeaf'), { pos: [-4.0, -1.8, 14.0] }),
    ],
    { smooth: 1.8 },
  );
  const miniTrunkDef = b.definePart('treeTrunk', 'timber', miniTrunkNode);
  const miniCanopyDef = b.definePart('treeCanopy', 'foliageLeaf', miniCanopyNode);
  const treeSpots: ReadonlyArray<[number, number]> = [
    [-33, -32], [33, -32], [-33, 32], [33, 32],
  ];
  for (let i = 0; i < treeSpots.length; i++) {
    const [tx, ty] = treeSpots[i]!;
    b.place(miniTrunkDef, { name: `treeTrunk_${i}`, transform: { pos: [tx, ty, 4] } });
    b.place(miniCanopyDef, { name: `treeCanopy_${i}`, transform: { pos: [tx, ty, 4] } });
  }

  // Central spire / clock tower rising to z ~ 68 (1 part, revolved spire + lofted shaft)
  const towerNode = sdf.union(
    [
      sdf.box([14, 14, 24], { chamfer: 0.8, mat: 'stone' }),
      sdf.transform(
        sdf.revolve(
          [
            [0, 0],
            [8.0, 0],
            [6.0, 6],
            [3.2, 14],
            [0, 22],
          ],
          { mat: 'awningRed' },
        ),
        { pos: [0, 0, 12] },
      ),
    ],
    'hard',
  );
  const towerDef = b.definePart('clockTower', 'stone', towerNode);
  b.place(towerDef, { transform: { pos: [0, -12, 34] } });

  b.setGameplayAnchor([0, 0, 4]);
  return b.compile();
}
