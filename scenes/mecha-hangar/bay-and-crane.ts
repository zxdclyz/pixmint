/**
 * Tactical Mecha Hangar Bay — Architecture & Heavy Industrial Machinery
 *
 * 100% continuous `sdf.*` authoring using the shared `MECHA_HANGAR_PALETTE`
 * and coordinate constants from `./palette`.
 *
 * Exported builders:
 *   1. buildHangarDeck()    — Open-top bay deck (X[-44,44], Y[-38,38], Z[0,49]):
 *                             central circular pad w/ hazard ring & cyan alignment strips,
 *                             floor grating seams, front logistics lane markings,
 *                             heavy L-shaped rear armored bulkheads (-X & -Y ONLY!),
 *                             structural buttresses, elevated steel catwalk w/ handrail,
 *                             glowing cyan diagnostics screen wall, and elevated gantry rails.
 *   2. buildControlTower()  — Elevated glass-walled corner control booth on -X bulkhead
 *                             with glowing cyan console desks inside & roof radar mount.
 *   3. buildRadarDish()     — ANIMATED #1: Compact comms/radar dish spinning 360° around Z.
 *   4. buildGantryCrane()   — ANIMATED #3: Yellow-and-black overhead bridge crane girder
 *                             with suspended hoist trolley & hazard beacons.
 *
 * Lattice discipline: axis-aligned planes stay on integer (.0) or half-integer (.5)
 * coordinates and every chamfer/radius/cylinder is >= 0.5 for watertight compilation.
 */

import { createSceneBuilder, sdf, type SdfNode } from '../../packages/core/src';
import type { AuthoredVolumeIR, Vec2 } from '../../packages/core/src';
import {
  CARGO_LANE_Y,
  CRANE_GIRDER_BOT_Z,
  CRANE_GIRDER_TOP_Z,
  CRANE_HOOK_MIN_Z,
  CRANE_MAX_Y,
  CRANE_MIN_Y,
  DECK_HALF_X,
  DECK_HALF_Y,
  DECK_TOP_Z,
  MECHA_HANGAR_PALETTE,
  PAD_X,
  PAD_Y,
  TOWER_BOT_Z,
  TOWER_MAX_X,
  TOWER_MAX_Y,
  TOWER_MIN_X,
  TOWER_MIN_Y,
  TOWER_TOP_Z,
  WALL_NORTH_INNER_Y,
  WALL_NORTH_TOP_Z,
  WALL_WEST_INNER_X,
  WALL_WEST_TOP_Z,
} from './palette';

// ---------------------------------------------------------------------------
// Exact Continuous Geometry Helpers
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
  rBot: number,
  rTop = rBot,
  mat?: string,
): SdfNode {
  return sdf.transform(sdf.cylinder(z1 - z0, rBot, rTop, { axis: 'Z', mat }), {
    pos: [cx, cy, (z0 + z1) * 0.5],
  });
}

function cylX(
  x0: number,
  x1: number,
  cy: number,
  cz: number,
  rBot: number,
  rTop = rBot,
  mat?: string,
): SdfNode {
  return sdf.transform(sdf.cylinder(x1 - x0, rBot, rTop, { axis: 'X', mat }), {
    pos: [(x0 + x1) * 0.5, cy, cz],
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

// ---------------------------------------------------------------------------
// Asset 1: Hangar Deck + L-Shaped Rear Bulkhead + Catwalk + HUD Wall + Rails
// ---------------------------------------------------------------------------

function makeDeckFloorNode(): SdfNode {
  // Solid chamfered steel-slate base slab (Z = 0..2.0)
  let deck: SdfNode = slab(-DECK_HALF_X, DECK_HALF_X, -DECK_HALF_Y, DECK_HALF_Y, 0, DECK_TOP_Z, {
    mat: 'deckSlate',
  });

  // 1. Subtle floor grating panel seams (12-unit grid in dark gunmetal)
  const seamNodes: SdfNode[] = [];
  for (const sx of [-32.0, -20.0, -8.0, 4.0, 16.0, 28.0]) {
    seamNodes.push(slab(sx - 0.5, sx + 0.5, -DECK_HALF_Y + 2.0, DECK_HALF_Y - 1.0, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5));
  }
  for (const sy of [-26.0, -14.0, -2.0, 10.0, 22.0, 34.0]) {
    seamNodes.push(slab(-DECK_HALF_X + 2.0, DECK_HALF_X - 1.0, sy - 0.5, sy + 0.5, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5));
  }
  deck = sdf.paint(deck, {
    kind: 'inlay',
    mask: sdf.union(seamNodes, 'hard'),
    mat: 'hazardBlack',
  });

  // 2. Front logistics vehicle lane bordering stripes + dashed center line (CARGO_LANE_Y = 23.0)
  const laneBorderY1 = CARGO_LANE_Y - 6.0; // 17.0
  const laneBorderY2 = CARGO_LANE_Y + 6.0; // 29.0
  const laneYellowMask = sdf.union(
    [
      slab(-DECK_HALF_X + 6.5, DECK_HALF_X - 1.0, laneBorderY1 - 0.5, laneBorderY1 + 0.5, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5),
      slab(-DECK_HALF_X + 6.5, DECK_HALF_X - 1.0, laneBorderY2 - 0.5, laneBorderY2 + 0.5, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5),
      // Front-right & front-left edge hazard curbs
      slab(-DECK_HALF_X + 1.0, DECK_HALF_X - 1.0, DECK_HALF_Y - 2.0, DECK_HALF_Y + 0.5, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5),
      slab(DECK_HALF_X - 2.0, DECK_HALF_X + 0.5, -DECK_HALF_Y + 6.0, DECK_HALF_Y + 0.5, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5),
    ],
    'hard',
  );
  deck = sdf.paint(deck, {
    kind: 'inlay',
    mask: laneYellowMask,
    mat: 'hazardYellow',
    protected: true,
  });

  // Alternating black blocks on the outer deck curb + lane dashes
  const curbHazardBlack: SdfNode[] = [];
  for (let x = -40.0; x <= 40.0; x += 8.0) {
    curbHazardBlack.push(slab(x, x + 4.0, DECK_HALF_Y - 2.0, DECK_HALF_Y + 0.5, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5));
  }
  for (let y = -28.0; y <= 36.0; y += 8.0) {
    curbHazardBlack.push(slab(DECK_HALF_X - 2.0, DECK_HALF_X + 0.5, y, y + 4.0, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5));
  }
  deck = sdf.paint(deck, {
    kind: 'inlay',
    mask: sdf.union(curbHazardBlack, 'hard'),
    mat: 'hazardBlack',
    protected: true,
  });

  // Glowing cyan docking alignment dashes down the center of the logistics lane
  const laneCyanDashes: SdfNode[] = [];
  for (let x = -32.0; x <= 32.0; x += 12.0) {
    laneCyanDashes.push(slab(x, x + 6.0, CARGO_LANE_Y - 0.5, CARGO_LANE_Y + 0.5, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5));
  }
  // Central mech pad cyan cross-axis docking alignment strips
  const padAlignStrips = sdf.union(
    [
      ...laneCyanDashes,
      slab(PAD_X - 21.0, PAD_X - 15.0, PAD_Y - 0.5, PAD_Y + 0.5, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5),
      slab(PAD_X + 15.0, PAD_X + 21.0, PAD_Y - 0.5, PAD_Y + 0.5, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5),
      slab(PAD_X - 0.5, PAD_X + 0.5, PAD_Y - 21.0, PAD_Y - 15.0, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5),
      slab(PAD_X - 0.5, PAD_X + 0.5, PAD_Y + 15.0, PAD_Y + 19.0, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5),
    ],
    'hard',
  );
  deck = sdf.paint(deck, {
    kind: 'inlay',
    mask: padAlignStrips,
    mat: 'cyanGlow',
    protected: true,
  });

  // 3. Central circular mech maintenance pad (PAD_X = 2.0, PAD_Y = -4.0)
  // Painted crisp yellow-and-black hazard outer ring (r in [14.0, 17.0])
  const hazardRing = sdf.subtract(
    cylZ(PAD_X, PAD_Y, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5, 17.0),
    cylZ(PAD_X, PAD_Y, DECK_TOP_Z - 0.8, DECK_TOP_Z + 0.8, 14.0),
  );
  const stripedHazardRing = sdf.paint(hazardRing, {
    kind: 'stripes',
    coord: 'x',
    width: 3.0,
    mats: ['hazardYellow', 'hazardBlack'],
  });
  void stripedHazardRing;

  // Apply yellow outer ring, then overlay diagonal/axis hazardBlack stripes inside it
  deck = sdf.paint(deck, {
    kind: 'inlay',
    mask: hazardRing,
    mat: 'hazardYellow',
    protected: true,
  });
  const hazardCutStripes: SdfNode[] = [];
  for (let i = -30.0; i <= 30.0; i += 6.0) {
    hazardCutStripes.push(
      sdf.transform(
        sdf.box([3.0, 40.0, 1.5]),
        { pos: [PAD_X + i, PAD_Y, DECK_TOP_Z], rot: { yaw: Math.PI / 4 } },
      ),
    );
  }
  deck = sdf.paint(deck, {
    kind: 'inlay',
    mask: sdf.intersect(hazardRing, sdf.union(hazardCutStripes, 'hard')),
    mat: 'hazardBlack',
    protected: true,
  });

  // Inner brushed steel turntable ring (r in [11.5, 14.0]) + dark recessed center plate (r <= 11.5)
  const steelRing = sdf.subtract(
    cylZ(PAD_X, PAD_Y, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5, 14.0),
    cylZ(PAD_X, PAD_Y, DECK_TOP_Z - 0.8, DECK_TOP_Z + 0.8, 11.5),
  );
  deck = sdf.paint(deck, {
    kind: 'inlay',
    mask: steelRing,
    mat: 'steelMid',
    protected: true,
  });

  // Subtle glowing cyan inner alignment arc segments inside the turntable ring
  const cyanArc = sdf.subtract(
    cylZ(PAD_X, PAD_Y, DECK_TOP_Z - 0.4, DECK_TOP_Z + 0.5, 11.5),
    cylZ(PAD_X, PAD_Y, DECK_TOP_Z - 0.8, DECK_TOP_Z + 0.8, 10.5),
  );
  const arcGapMask = sdf.union(
    [
      slab(PAD_X - 2.0, PAD_X + 2.0, PAD_Y - 14.0, PAD_Y + 14.0, DECK_TOP_Z - 0.6, DECK_TOP_Z + 0.8),
      slab(PAD_X - 14.0, PAD_X + 14.0, PAD_Y - 2.0, PAD_Y + 2.0, DECK_TOP_Z - 0.6, DECK_TOP_Z + 0.8),
    ],
    'hard',
  );
  deck = sdf.paint(deck, {
    kind: 'inlay',
    mask: sdf.subtract(cyanArc, arcGapMask),
    mat: 'cyanGlow',
    protected: true,
  });

  // Exposed chamfered lower foundation skirt bands along +X and +Y cutaway edges
  const baseTrim = sdf.paint(
    sdf.union(
      [
        slab(-DECK_HALF_X, DECK_HALF_X, -DECK_HALF_Y, DECK_HALF_Y, 0, 1.0, { mat: 'steelDark' }),
      ],
      'hard',
    ),
    {
      kind: 'inlay',
      mask: slab(-DECK_HALF_X - 0.5, DECK_HALF_X + 0.5, -DECK_HALF_Y - 0.5, DECK_HALF_Y + 0.5, 0.5, 1.0),
      mat: 'steelDark',
    },
  );

  // Subtle recessed turntable anchor seam ring (purely visual at DECK_TOP_Z)
  return sdf.union([baseTrim, deck], 'hard');
}

function makeBulkheadWallsNode(): SdfNode {
  const parts: SdfNode[] = [];

  // Rear -Y armored bulkhead wall (X in [-44, 44], Y in [-38, -32], Z in [2, 49])
  parts.push(
    slab(-DECK_HALF_X, DECK_HALF_X, -DECK_HALF_Y, WALL_NORTH_INNER_Y, DECK_TOP_Z, WALL_NORTH_TOP_Z, {
      mat: 'wallArmor',
    }),
    // Dark lower armored dado band + top overhanging parapet cap
    slab(-DECK_HALF_X, DECK_HALF_X, -DECK_HALF_Y, WALL_NORTH_INNER_Y + 0.5, DECK_TOP_Z, 8.0, {
      mat: 'steelDark',
    }),
    slab(-DECK_HALF_X, DECK_HALF_X, -DECK_HALF_Y - 0.5, WALL_NORTH_INNER_Y + 1.0, WALL_NORTH_TOP_Z - 1.5, WALL_NORTH_TOP_Z + 0.5, {
      mat: 'steelDark',
    }),
  );

  // Heavy structural vertical steel buttresses along -Y bulkhead wall
  for (const bx of [-34.0, -18.0, -2.0, 14.0, 30.0, 41.0]) {
    parts.push(
      slab(bx - 1.5, bx + 1.5, WALL_NORTH_INNER_Y, WALL_NORTH_INNER_Y + 1.5, DECK_TOP_Z, 45.0, {
        chamfer: 0.5,
        mat: 'steelMid',
      }),
      // Dark anchor base foot with yellow caution stripe
      sdf.paint(
        slab(bx - 2.0, bx + 2.0, WALL_NORTH_INNER_Y, WALL_NORTH_INNER_Y + 2.0, DECK_TOP_Z, 5.0, {
          mat: 'steelDark',
        }),
        {
          kind: 'inlay',
          mask: slab(bx - 2.5, bx + 2.5, WALL_NORTH_INNER_Y - 0.5, WALL_NORTH_INNER_Y + 2.5, 3.0, 4.0),
          mat: 'hazardYellow',
        },
      ),
    );
  }

  // Left -X armored bulkhead wall with stepped sci-fi cutaway silhouette (+Y stays completely open!)
  const westProfile: Vec2[] = [
    [-38.0, DECK_TOP_Z],
    [-38.0, WALL_WEST_TOP_Z],
    [10.0, WALL_WEST_TOP_Z],
    [18.0, 33.0],
    [28.0, 33.0],
    [34.0, 18.0],
    [DECK_HALF_Y, 18.0],
    [DECK_HALF_Y, DECK_TOP_Z],
  ];
  // extrude along X maps (u, v, w) = (y, z, x)
  const westWall = sdf.transform(
    sdf.extrude(westProfile, 6.0, { axis: 'X', mat: 'wallArmor' }),
    { pos: [-41.0, 0, 0] },
  );
  parts.push(westWall);

  // Dark dado band + angled structural ribs along -X wall
  parts.push(
    slab(-DECK_HALF_X, WALL_WEST_INNER_X + 0.5, -DECK_HALF_Y, DECK_HALF_Y, DECK_TOP_Z, 7.5, {
      mat: 'steelDark',
    }),
    // Steel buttress ribs along -X wall (kept below stepped profile)
    slab(WALL_WEST_INNER_X, WALL_WEST_INNER_X + 1.5, -24.0, -21.0, DECK_TOP_Z, 43.0, {
      chamfer: 0.5,
      mat: 'steelMid',
    }),
    slab(WALL_WEST_INNER_X, WALL_WEST_INNER_X + 1.5, -10.0, -7.0, DECK_TOP_Z, 43.0, {
      chamfer: 0.5,
      mat: 'steelMid',
    }),
    slab(WALL_WEST_INNER_X, WALL_WEST_INNER_X + 1.5, 16.0, 19.0, DECK_TOP_Z, 31.0, {
      chamfer: 0.5,
      mat: 'steelMid',
    }),
    slab(WALL_WEST_INNER_X, WALL_WEST_INNER_X + 1.5, 29.0, 32.0, DECK_TOP_Z, 17.5, {
      chamfer: 0.5,
      mat: 'steelMid',
    }),
    // Left wall top armor trim rail
    slab(-DECK_HALF_X - 0.5, WALL_WEST_INNER_X + 0.5, -DECK_HALF_Y, 10.0, WALL_WEST_TOP_Z - 1.5, WALL_WEST_TOP_Z + 0.5, {
      mat: 'steelDark',
    }),
  );

  // Heavy corner vertical ventilation ducts in back-left junction
  parts.push(
    cylZ(-35.5, -29.5, DECK_TOP_Z, 43.0, 1.5, 1.5, 'steelDark'),
    cylZ(-31.5, -29.5, DECK_TOP_Z, 43.0, 1.2, 1.2, 'steelMid'),
    // Horizontal pipe bands
    cylZ(-35.5, -29.5, 12.0, 13.0, 2.0, 2.0, 'hazardYellow'),
    cylZ(-35.5, -29.5, 28.0, 29.0, 2.0, 2.0, 'steelMid'),
  );

  return sdf.union(parts, 'hard');
}

function makeCatwalkAndHudWallNode(): SdfNode {
  const parts: SdfNode[] = [];

  // 1. Elevated steel catwalk along rear -Y bulkhead (X in [-36, 43], Y in [-32, -25.5], Z in [16, 17.5])
  const catDeck = sdf.paint(
    slab(-36.0, 43.0, WALL_NORTH_INNER_Y, -25.5, 16.0, 17.5, { mat: 'steelMid' }),
    {
      kind: 'inlay',
      mask: slab(-36.5, 43.5, -26.5, -25.0, 16.0, 18.0),
      mat: 'hazardYellow',
      protected: true,
    },
  );
  parts.push(catDeck);

  // Steel support knee blocks under catwalk
  for (const sx of [-26.0, -10.0, 6.0, 22.0, 38.0]) {
    parts.push(
      slab(sx - 1.0, sx + 1.0, WALL_NORTH_INNER_Y, -26.5, 13.5, 16.0, {
        chamfer: 0.5,
        mat: 'steelDark',
      }),
    );
  }

  // Catwalk top safety rail & vertical posts
  parts.push(
    slab(-36.0, 43.0, -26.5, -25.5, 20.5, 21.5, { mat: 'steelBright' }),
    slab(-36.0, 43.0, -26.5, -25.5, 18.5, 19.2, { mat: 'steelMid' }),
  );
  for (let px = -34.0; px <= 42.0; px += 8.0) {
    parts.push(slab(px - 0.5, px + 0.5, -26.5, -25.5, 17.5, 21.5, { mat: 'steelDark' }));
  }

  // Far-right vertical steel access ladder up to catwalk (X in [35.5, 39.5], Z in [2, 17.5])
  parts.push(
    slab(35.0, 36.0, -26.0, -25.0, DECK_TOP_Z, 18.5, { mat: 'hazardYellow' }),
    slab(39.0, 40.0, -26.0, -25.0, DECK_TOP_Z, 18.5, { mat: 'hazardYellow' }),
  );
  for (let rz = 4.0; rz <= 16.0; rz += 3.0) {
    parts.push(slab(35.5, 39.5, -26.0, -25.0, rz, rz + 0.7, { mat: 'steelBright' }));
  }

  // 2. Glowing cyan diagnostics screen wall recessed on -Y bulkhead (X in [-12, +22], Z in [23, 33])
  parts.push(
    // Heavy chamfered armored screen bezel
    slab(-13.0, 23.0, WALL_NORTH_INNER_Y - 0.5, WALL_NORTH_INNER_Y + 1.0, 22.0, 33.5, {
      chamfer: 0.5,
      mat: 'steelDark',
    }),
    // Dark glass screen backing
    slab(-11.5, 21.5, WALL_NORTH_INNER_Y, WALL_NORTH_INNER_Y + 1.2, 23.0, 32.0, {
      mat: 'glass',
    }),
    // Crisp glowing cyan HUD readout bars & diagnostic waveform modules
    slab(-10.0, -1.0, WALL_NORTH_INNER_Y + 0.5, WALL_NORTH_INNER_Y + 1.5, 28.0, 30.5, { mat: 'cyanGlow' }),
    slab(-10.0, -4.0, WALL_NORTH_INNER_Y + 0.5, WALL_NORTH_INNER_Y + 1.5, 24.5, 27.0, { mat: 'cyanGlow' }),
    slab(-3.0, -1.0, WALL_NORTH_INNER_Y + 0.5, WALL_NORTH_INNER_Y + 1.5, 24.5, 27.0, { mat: 'amberGlow' }),
    // Center wide tactical status screen (mech schematic bar columns)
    slab(1.0, 12.0, WALL_NORTH_INNER_Y + 0.5, WALL_NORTH_INNER_Y + 1.5, 29.0, 30.5, { mat: 'cyanGlow' }),
    slab(1.0, 4.0, WALL_NORTH_INNER_Y + 0.5, WALL_NORTH_INNER_Y + 1.5, 24.5, 28.0, { mat: 'cyanGlow' }),
    slab(5.0, 8.0, WALL_NORTH_INNER_Y + 0.5, WALL_NORTH_INNER_Y + 1.5, 24.5, 27.0, { mat: 'cyanGlow' }),
    slab(9.0, 12.0, WALL_NORTH_INNER_Y + 0.5, WALL_NORTH_INNER_Y + 1.5, 24.5, 28.5, { mat: 'cyanGlow' }),
    // Right diagnostics screen panel + alert LED
    slab(14.0, 20.0, WALL_NORTH_INNER_Y + 0.5, WALL_NORTH_INNER_Y + 1.5, 26.5, 30.5, { mat: 'cyanGlow' }),
    slab(14.0, 17.5, WALL_NORTH_INNER_Y + 0.5, WALL_NORTH_INNER_Y + 1.5, 24.5, 25.5, { mat: 'amberGlow' }),
    slab(18.5, 20.0, WALL_NORTH_INNER_Y + 0.5, WALL_NORTH_INNER_Y + 1.5, 24.5, 25.5, { mat: 'crimsonGlow' }),
    // Upper armored bay designation light strips (bay numbering accents)
    slab(-28.0, -20.0, WALL_NORTH_INNER_Y + 0.5, WALL_NORTH_INNER_Y + 1.5, 26.0, 29.0, { mat: 'amberGlow' }),
    slab(25.0, 34.0, WALL_NORTH_INNER_Y + 0.5, WALL_NORTH_INNER_Y + 1.5, 26.0, 28.0, { mat: 'steelDark' }),
    slab(26.0, 29.0, WALL_NORTH_INNER_Y + 0.5, WALL_NORTH_INNER_Y + 1.5, 26.5, 27.5, { mat: 'crimsonGlow' }),
  );

  // 3. Elevated steel gantry rail beams along -Y rear bulkhead (supports sliding cantilever crane carriage)
  // Front face ends at Y = -28.8 so crane rear face at Y = -28.5 keeps mathematically clean separation!
  parts.push(
    // Upper heavy rail beam
    slab(-38.0, 43.0, WALL_NORTH_INNER_Y, -29.0, 50.0, 53.0, {
      mat: 'steelMid',
    }),
    // Upper rail contact strip + yellow end bumpers
    slab(-38.0, 43.0, -29.5, -28.8, 50.5, 52.5, { mat: 'steelBright' }),
    slab(-38.0, -35.5, WALL_NORTH_INNER_Y, -28.8, 49.5, 53.5, { mat: 'hazardYellow' }),
    slab(40.5, 43.0, WALL_NORTH_INNER_Y, -28.8, 49.5, 53.5, { mat: 'hazardYellow' }),
    // Lower guide rail beam
    slab(-38.0, 43.0, WALL_NORTH_INNER_Y, -29.0, 42.5, 45.0, { mat: 'steelMid' }),
    slab(-38.0, 43.0, -29.5, -28.8, 43.0, 44.5, { mat: 'steelBright' }),
    // Bulkhead amber ceiling spot pods below lower rail
    slab(-22.0, -18.0, -30.5, -28.5, 39.5, 41.0, { mat: 'steelDark' }),
    slab(-21.5, -18.5, -30.0, -28.8, 39.0, 39.8, { mat: 'amberGlow' }),
    slab(16.0, 20.0, -30.5, -28.5, 39.5, 41.0, { mat: 'steelDark' }),
    slab(16.5, 19.5, -30.0, -28.8, 39.0, 39.8, { mat: 'amberGlow' }),
  );

  // Rear left bulkhead yellow warning stripe panel beside tower
  parts.push(
    sdf.paint(
      slab(WALL_WEST_INNER_X, WALL_WEST_INNER_X + 0.8, -20.0, -11.0, 20.0, 30.0, { mat: 'steelDark' }),
      {
        kind: 'stripes',
        coord: 'z',
        width: 4.0,
        mats: ['hazardYellow', 'hazardBlack'],
      },
    ),
  );

  return sdf.union(parts, 'hard');
}

export function buildHangarDeck(): AuthoredVolumeIR {
  const b = createSceneBuilder(MECHA_HANGAR_PALETTE);
  const floorPart = b.definePart('hangar-floor', 'deckSlate', makeDeckFloorNode());
  const wallsPart = b.definePart('hangar-bulkheads', 'wallArmor', makeBulkheadWallsNode());
  const catwalkPart = b.definePart('hangar-catwalk-hud-rails', 'steelMid', makeCatwalkAndHudWallNode());
  b.place(floorPart);
  b.place(wallsPart);
  b.place(catwalkPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 2: Corner Control Tower (GLASS + glowing cyan interior consoles!)
// Authored at exact world coordinates: X[-38, -25], Y[-4, 13], Z[18, 33]
// ---------------------------------------------------------------------------

function makeControlTowerNode(): SdfNode {
  const minX = TOWER_MIN_X;
  const maxX = TOWER_MAX_X;
  const minY = TOWER_MIN_Y;
  const maxY = TOWER_MAX_Y;
  const z0 = TOWER_BOT_Z;
  const z1 = TOWER_TOP_Z;

  // Heavy under-booth steel cantilever corbel brackets anchoring into -X bulkhead
  const corbelY1: Vec2[] = [
    [minX, z0 - 4.0],
    [minX, z0 + 1.0],
    [maxX - 1.0, z0 + 1.0],
    [minX + 3.0, z0 - 4.0],
  ];
  const corbel1 = sdf.transform(sdf.extrude(corbelY1, 2.0, { axis: 'Y', mat: 'steelDark' }), {
    pos: [0, minY + 3.0, 0],
  });
  const corbel2 = sdf.transform(sdf.extrude(corbelY1, 2.0, { axis: 'Y', mat: 'steelDark' }), {
    pos: [0, maxY - 3.0, 0],
  });

  // Lower armored booth hull with yellow hazard belt stripe
  const lowerHull = sdf.paint(
    slab(minX, maxX, minY, maxY, z0, z0 + 5.5, { chamfer: 0.5, mat: 'wallArmor' }),
    {
      kind: 'inlay',
      mask: slab(minX - 0.5, maxX + 0.5, minY - 0.5, maxY + 0.5, z0 + 1.5, z0 + 2.8),
      mat: 'hazardYellow',
    },
  );

  // Interior glowing cyan console screens behind the glass observation bay
  const consoles = sdf.union(
    [
      // Dark interior room core
      slab(minX + 0.5, maxX - 3.5, minY + 2.0, maxY - 2.0, z0 + 5.5, z1 - 2.0, { mat: 'steelDark' }),
      // Glowing cyan wrapped console wall strips clearly visible through front/right glass
      slab(maxX - 3.5, maxX - 2.2, minY + 2.5, maxY - 2.5, z0 + 6.5, z0 + 9.2, { mat: 'cyanGlow' }),
      slab(minX + 2.0, maxX - 2.2, maxY - 3.2, maxY - 2.0, z0 + 6.5, z0 + 9.2, { mat: 'cyanGlow' }),
      slab(minX + 2.0, maxX - 2.2, minY + 2.0, minY + 3.2, z0 + 6.5, z0 + 9.2, { mat: 'cyanGlow' }),
      // Warm amber overhead interior status strip
      slab(maxX - 4.0, maxX - 2.2, minY + 4.0, maxY - 4.0, z1 - 3.2, z1 - 2.2, { mat: 'amberGlow' }),
    ],
    'hard',
  );

  // Semi-inset dark reflective cockpit glass band wrapping +X, +Y, -Y faces
  const glassBay = slab(minX + 0.5, maxX - 0.5, minY + 0.5, maxY - 0.5, z0 + 5.5, z1 - 2.0, {
    mat: 'glass',
  });
  // Actually let's frame glowing cyan screens proud enough inside glass window panes so they pop crisply!
  const windowBand = sdf.union(
    [
      glassBay,
      // Front-right (+X) bright HUD window glow bands
      slab(maxX - 1.0, maxX - 0.2, minY + 2.5, minY + 6.5, z0 + 6.8, z0 + 9.0, { mat: 'cyanGlow' }),
      slab(maxX - 1.0, maxX - 0.2, minY + 8.0, maxY - 2.5, z0 + 6.8, z0 + 9.5, { mat: 'cyanGlow' }),
      // Front (+Y) bright HUD window glow band
      slab(minX + 3.5, maxX - 2.5, maxY - 1.0, maxY - 0.2, z0 + 6.8, z0 + 9.0, { mat: 'cyanGlow' }),
      // Side (-Y) HUD strip
      slab(minX + 3.5, maxX - 2.5, minY + 0.2, minY + 1.0, z0 + 6.8, z0 + 9.0, { mat: 'cyanGlow' }),
      // Corner heavy chamfered steel mullions
      slab(maxX - 1.5, maxX, minY, minY + 1.5, z0 + 5.0, z1 - 1.5, { mat: 'steelMid' }),
      slab(maxX - 1.5, maxX, maxY - 1.5, maxY, z0 + 5.0, z1 - 1.5, { mat: 'steelMid' }),
      slab(maxX - 1.5, maxX, (minY + maxY) * 0.5 - 0.7, (minY + maxY) * 0.5 + 0.7, z0 + 5.0, z1 - 1.5, { mat: 'steelMid' }),
      slab(minX, minX + 1.5, maxY - 1.5, maxY, z0 + 5.0, z1 - 1.5, { mat: 'steelMid' }),
      slab(minX, minX + 1.5, minY, minY + 1.5, z0 + 5.0, z1 - 1.5, { mat: 'steelMid' }),
    ],
    'hard',
  );

  // Heavy overhanging chamfered roof slab + parapet lip + radar turret mounting collar
  const roof = sdf.union(
    [
      slab(minX, maxX + 0.5, minY - 0.5, maxY + 0.5, z1 - 2.0, z1, { chamfer: 0.5, mat: 'steelMid' }),
      slab(minX + 0.5, maxX - 0.5, minY + 0.5, maxY - 0.5, z1 - 0.5, z1 + 0.5, { mat: 'steelDark' }),
      // Small crimson corner warning light flush on roof edge
      slab(maxX - 1.5, maxX, maxY - 1.5, maxY, z1 - 0.5, z1 + 0.5, { mat: 'crimsonGlow' }),
      // Central circular turret collar for spinning radar dish
      cylZ((minX + maxX) * 0.5, (minY + maxY) * 0.5, z1 - 0.5, z1 + 0.5, 2.8, 2.5, 'steelDark'),
    ],
    'hard',
  );

  return sdf.union([corbel1, corbel2, lowerHull, consoles, windowBand, roof], 'hard');
}

export function buildControlTower(): AuthoredVolumeIR {
  const b = createSceneBuilder(MECHA_HANGAR_PALETTE);
  const towerPart = b.definePart('control-tower', 'wallArmor', makeControlTowerNode());
  b.place(towerPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 3: Spinning Radar Dish (ANIMATED #1)
// Centered strictly on its exact Z mount pivot at local (0, 0, 0), Z in [0, 9.0]
// ---------------------------------------------------------------------------

function makeRadarDishNode(): SdfNode {
  // Pedestal base ring + turret mast
  const pedestal = sdf.union(
    [
      cylZ(0, 0, 0.0, 2.0, 2.0, 1.5, 'steelDark'),
      cylZ(0, 0, 2.0, 4.0, 1.1, 1.1, 'steelMid'),
      // Turret housing box w/ yellow accent band
      sdf.paint(slab(-1.8, 1.8, -1.5, 1.5, 3.0, 5.2, { chamfer: 0.5, mat: 'steelMid' }), {
        kind: 'inlay',
        mask: slab(-2.0, 2.0, -2.0, 2.0, 3.8, 4.5),
        mat: 'hazardYellow',
      }),
    ],
    'hard',
  );

  // Tilted faceted radar dish bowl (mounted off the mast facing +X / slightly upward)
  const dishBacking = sdf.transform(
    sdf.box([1.2, 7.6, 5.2], { chamfer: 0.8, mat: 'steelBright' }),
    { pos: [2.0, 0, 6.2], rot: { roll: -0.35 } },
  );
  // Dark recessed dish cavity on front face
  const dishFace = sdf.transform(
    sdf.box([0.8, 6.2, 3.8], { chamfer: 0.5, mat: 'steelDark' }),
    { pos: [2.4, 0, 6.35], rot: { roll: -0.35 } },
  );
  // Yellow horizontal hazard bar across back of dish
  const dishStripe = sdf.transform(
    sdf.box([1.4, 7.0, 1.2], { mat: 'hazardYellow' }),
    { pos: [1.8, 0, 6.1], rot: { roll: -0.35 } },
  );
  // Feed horn boom + glowing cyan receiver tip
  const boom = sdf.transform(
    sdf.cylinder(3.2, 0.55, 0.5, { axis: 'X', mat: 'steelMid' }),
    { pos: [3.6, 0, 6.8], rot: { roll: -0.35 } },
  );
  const feedTip = sdf.transform(
    sdf.ellipsoid(0.75, 'cyanGlow'),
    { pos: [5.1, 0, 7.3] },
  );
  // Counterweight mast + crimson aviation strobe on back
  const counterArm = slab(-2.5, 1.5, -0.7, 0.7, 4.8, 6.0, { mat: 'steelDark' });
  const strobe = sdf.transform(sdf.ellipsoid(0.65, 'crimsonGlow'), { pos: [-2.4, 0, 6.3] });

  return sdf.union([pedestal, dishBacking, dishFace, dishStripe, boom, feedTip, counterArm, strobe], 'hard');
}

export function buildRadarDish(): AuthoredVolumeIR {
  const b = createSceneBuilder(MECHA_HANGAR_PALETTE);
  const radarPart = b.definePart('radar-dish', 'steelBright', makeRadarDishNode());
  b.place(radarPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 4: Overhead Yellow-and-Black Gantry Crane (ANIMATED #3)
// Authored centered at local X = 0, Y in [CRANE_MIN_Y, CRANE_MAX_Y], Z in [44.5, 54.0]
// ---------------------------------------------------------------------------

function makeGantryCraneNode(): SdfNode {
  const y0 = CRANE_MIN_Y; // -28.5
  const y1 = CRANE_MAX_Y; // +12.0 (extends right over mech pad!)
  const gz0 = CRANE_GIRDER_BOT_Z; // 48.0
  const gz1 = CRANE_GIRDER_TOP_Z; // 52.0

  // 1. Heavy rear bulkhead carriage clamping the upper & lower steel gantry rails
  const carriage = sdf.union(
    [
      // Upper rail bogie housing
      slab(-4.5, 4.5, y0, y0 + 4.0, 49.5, 54.0, { chamfer: 0.5, mat: 'steelDark' }),
      // Vertical structural carriage spine
      slab(-3.5, 3.5, y0, y0 + 3.5, 44.5, 50.0, { mat: 'steelMid' }),
      // Lower guide bogie clamp
      slab(-4.0, 4.0, y0, y0 + 3.5, 44.5, 47.0, { mat: 'steelDark' }),
      // Diagonal steel cantilever knee struts supporting extended forward bridge
      sdf.transform(
        sdf.extrude(
          [
            [y0 + 2.5, 45.0],
            [y0 + 2.5, 48.5],
            [y0 + 18.0, 48.5],
          ],
          1.5,
          { axis: 'X', mat: 'steelDark' },
        ),
        { pos: [-2.75, 0, 0] },
      ),
      sdf.transform(
        sdf.extrude(
          [
            [y0 + 2.5, 45.0],
            [y0 + 2.5, 48.5],
            [y0 + 18.0, 48.5],
          ],
          1.5,
          { axis: 'X', mat: 'steelDark' },
        ),
        { pos: [2.75, 0, 0] },
      ),
      // Exposed steel rail wheels on side cheeks
      cylY(-4.5, y0 + 0.5, y0 + 3.0, 51.5, 1.2, 1.2, 'steelBright'),
      cylY(4.5, y0 + 0.5, y0 + 3.0, 51.5, 1.2, 1.2, 'steelBright'),
    ],
    'hard',
  );

  // 2. Twin heavy cantilevered yellow-and-black hazard box girders extending forward over mech pad!
  // Sharp 90° flat-top beams (exact 2.0u = 3.0px at D=1.5, no sub-pixel chamfer) + 4.0u stripe bands
  // eliminate oblique-ray bevel depth shifts across stripe seams during horizontal crane travel.
  const leftGirder = sdf.paint(
    slab(-4.0, -2.0, y0 + 2.5, y1, gz0, gz1, { mat: 'hazardYellow' }),
    {
      kind: 'stripes',
      coord: 'y',
      width: 4.0,
      mats: ['hazardYellow', 'hazardBlack'],
    },
  );
  const rightGirder = sdf.paint(
    slab(2.0, 4.0, y0 + 2.5, y1, gz0, gz1, { mat: 'hazardYellow' }),
    {
      kind: 'stripes',
      coord: 'y',
      width: 4.0,
      mats: ['hazardYellow', 'hazardBlack'],
    },
  );

  // Cross-bracing beams spanning entire forward reach + front nose cap plate
  const crossBraces: SdfNode[] = [];
  for (const cy of [-22.0, -14.0, -6.0, 2.0, 9.0]) {
    crossBraces.push(slab(-2.5, 2.5, cy - 0.8, cy + 0.8, gz0 + 1.0, gz1 - 0.5, { mat: 'steelDark' }));
  }
  const frontCap = sdf.paint(
    slab(-5.0, 5.0, y1 - 1.5, y1 + 0.5, gz0 - 0.5, gz1 + 0.5, { mat: 'steelDark' }),
    {
      kind: 'inlay',
      mask: slab(-5.5, 5.5, y1 - 0.5, y1 + 1.0, gz0 + 0.5, gz1 - 0.5),
      mat: 'hazardYellow',
    },
  );

  // Glowing amber hazard strobe beacons perched on front girder cap corners & carriage top
  const beacons = sdf.union(
    [
      slab(-4.5, -3.0, y1 - 1.0, y1, gz1 + 0.5, gz1 + 1.8, { mat: 'amberGlow' }),
      slab(3.0, 4.5, y1 - 1.0, y1, gz1 + 0.5, gz1 + 1.8, { mat: 'amberGlow' }),
      slab(-4.0, -2.5, y0 + 1.0, y0 + 2.5, 54.0, 55.2, { mat: 'crimsonGlow' }),
      slab(2.5, 4.0, y0 + 1.0, y0 + 2.5, 54.0, 55.2, { mat: 'crimsonGlow' }),
    ],
    'hard',
  );

  // 3. Underslung hoist trolley & retracted yellow hook block (strictly >= CRANE_HOOK_MIN_Z = 44.5!)
  const trolleyY = 2.0;
  const trolley = sdf.union(
    [
      // Steel trolley saddle straddling the twin girders right over the mech zone
      slab(-4.2, 4.2, trolleyY - 3.0, trolleyY + 3.0, gz0 - 1.5, gz0 + 0.5, {
        chamfer: 0.5,
        mat: 'steelDark',
      }),
      // Cable winch drum
      cylX(-2.5, 2.5, trolleyY, gz0 - 1.0, 1.1, 1.1, 'steelBright'),
      // Heavy twin hoist straps dropping to the yellow pulley block
      slab(-1.2, -0.5, trolleyY - 0.5, trolleyY + 0.5, CRANE_HOOK_MIN_Z + 1.5, gz0 - 1.0, { mat: 'steelMid' }),
      slab(0.5, 1.2, trolleyY - 0.5, trolleyY + 0.5, CRANE_HOOK_MIN_Z + 1.5, gz0 - 1.0, { mat: 'steelMid' }),
      // Compact yellow-and-black hoist pulley block (bottom strictly = CRANE_HOOK_MIN_Z = 44.5)
      sdf.paint(
        slab(-2.0, 2.0, trolleyY - 1.5, trolleyY + 1.5, CRANE_HOOK_MIN_Z, CRANE_HOOK_MIN_Z + 2.2, {
          mat: 'hazardYellow',
        }),
        {
          kind: 'inlay',
          mask: slab(-2.5, 2.5, trolleyY - 2.0, trolleyY + 2.0, CRANE_HOOK_MIN_Z + 0.5, CRANE_HOOK_MIN_Z + 1.5),
          mat: 'hazardBlack',
        },
      ),
    ],
    'hard',
  );

  return sdf.union([carriage, leftGirder, rightGirder, ...crossBraces, frontCap, beacons, trolley], 'hard');
}

export function buildGantryCrane(): AuthoredVolumeIR {
  const b = createSceneBuilder(MECHA_HANGAR_PALETTE);
  const cranePart = b.definePart('gantry-crane', 'hazardYellow', makeGantryCraneNode());
  b.place(cranePart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}
