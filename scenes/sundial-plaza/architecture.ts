/**
 * Sun-Dial Belltower Plaza (地中海日晷钟楼广场) — Core Architectural Assets
 *
 * 100% continuous `sdf.*` authoring using `SUNDIAL_PLAZA_PALETTE`.
 *
 * Exported builders:
 *   1. buildPlazaTerraces()   — Two-level stepped ochre limestone plaza (X in [-44,44], Y in [-40,40]),
 *                               central grand staircase connecting lower (Z=2) and upper (Z=10) terraces,
 *                               recessed retaining-wall blind arches, carved stone balustrades,
 *                               flagstone paving inlays, and giant inlaid mosaic sunburst sundial medallion.
 *   2. buildBelltower()       — Tall cream stucco belltower (local X in [-8,8], Y in [-8,8], Z in [0,36]):
 *                               stepped limestone base w/ Aegean-blue arched door, corner quoins,
 *                               shuttered arched windows, clock/sundial plaque face, open 4-arch belfry
 *                               chamber with suspended bronze bell (METAL) on dark timber yoke,
 *                               pyramidal terracotta roof (sdf.paint stripes), wrought-iron weathervane.
 *   3. buildArchedColonnade() — 4-bay semicircular stone arcade loggia (local X in [-14,14], Y in [-6.5,6.5],
 *                               Z in [0,15.5]) with shaded walkway, shuttered rear niches, and smooth
 *                               sloped terracotta roof (sdf.paint stripes).
 *
 * Strict SDF rule: NO thin half-buried sweep ribs on sloped roofs; continuous sdf.paint stripes only.
 * All axis-aligned planes on 0.5 multiples; radii >= 0.5; bottom contact Z = 0.0.
 */

import { createSceneBuilder, sdf, type SdfNode } from '../../packages/core/src';
import type { AuthoredVolumeIR, Vec2 } from '../../packages/core/src';
import {
  BASE_HALF_X,
  BASE_HALF_Y,
  LOWER_TOP_Z,
  SUNDIAL_CENTER_X,
  SUNDIAL_CENTER_Y,
  SUNDIAL_PLAZA_PALETTE,
  TERRACE_EDGE_Y,
  UPPER_TOP_Z,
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
  r: number,
  mat?: string,
  rTop = r,
): SdfNode {
  return sdf.transform(sdf.cylinder(z1 - z0, r, rTop, { axis: 'Z', mat }), {
    pos: [cx, cy, (z0 + z1) * 0.5],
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

/** Crisp vertical semicircular arch cutter extruded along Y (depth span [y0, y1]). */
function archCutterY(
  cx: number,
  y0: number,
  y1: number,
  zFloor: number,
  zSpring: number,
  halfW: number,
): SdfNode {
  return sdf.union(
    [
      slab(cx - halfW, cx + halfW, y0, y1, zFloor, zSpring),
      cylY(cx, y0, y1, zSpring, halfW),
    ],
    'hard',
  );
}

/** Crisp vertical semicircular arch cutter extruded along X (depth span [x0, x1]). */
function archCutterX(
  x0: number,
  x1: number,
  cy: number,
  zFloor: number,
  zSpring: number,
  halfW: number,
): SdfNode {
  return sdf.union(
    [
      slab(x0, x1, cy - halfW, cy + halfW, zFloor, zSpring),
      cylX(x0, x1, cy, zSpring, halfW),
    ],
    'hard',
  );
}

// ---------------------------------------------------------------------------
// Asset 1: Two-Level Plaza Terraces, Grand Staircase & Sunburst Sundial Mosaic
// ---------------------------------------------------------------------------

function makeLowerCourtyard(): SdfNode {
  const base = slab(-BASE_HALF_X, BASE_HALF_X, -BASE_HALF_Y, BASE_HALF_Y, 0.0, LOWER_TOP_Z, {
    mat: 'limestone',
  });

  // Subtle flagstone grid seams (1.0 wide) on lower courtyard
  const seams: SdfNode[] = [];
  for (let gx = -36; gx <= 36; gx += 12) {
    seams.push(slab(gx - 0.5, gx + 0.5, TERRACE_EDGE_Y, BASE_HALF_Y + 0.5, LOWER_TOP_Z - 0.4, LOWER_TOP_Z + 0.5));
  }
  for (let gy = -4; gy <= 36; gy += 10) {
    seams.push(slab(-BASE_HALF_X - 0.5, BASE_HALF_X + 0.5, gy - 0.5, gy + 0.5, LOWER_TOP_Z - 0.4, LOWER_TOP_Z + 0.5));
  }
  const seamed = sdf.paint(base, {
    kind: 'inlay',
    mask: sdf.union(seams, 'hard'),
    mat: 'limestoneDark',
  });

  // Outer stone curb frame border along exposed front/side edges
  const borderMask = sdf.union(
    [
      slab(-BASE_HALF_X - 0.5, BASE_HALF_X + 0.5, BASE_HALF_Y - 2.0, BASE_HALF_Y + 0.5, LOWER_TOP_Z - 0.4, LOWER_TOP_Z + 0.5),
      slab(-BASE_HALF_X - 0.5, -BASE_HALF_X + 2.0, TERRACE_EDGE_Y, BASE_HALF_Y + 0.5, LOWER_TOP_Z - 0.4, LOWER_TOP_Z + 0.5),
      slab(BASE_HALF_X - 2.0, BASE_HALF_X + 0.5, TERRACE_EDGE_Y, BASE_HALF_Y + 0.5, LOWER_TOP_Z - 0.4, LOWER_TOP_Z + 0.5),
    ],
    'hard',
  );
  const bordered = sdf.paint(seamed, {
    kind: 'inlay',
    mask: borderMask,
    mat: 'limestoneDark',
    protected: true,
  });

  // Giant Sunburst Sundial Mosaic inlaid around (SUNDIAL_CENTER_X, SUNDIAL_CENTER_Y)
  const cx = SUNDIAL_CENTER_X;
  const cy = SUNDIAL_CENTER_Y;
  const z0 = LOWER_TOP_Z - 0.4;
  const z1 = LOWER_TOP_Z + 0.5;

  const outerDisk = cylZ(cx, cy, z0, z1, 16.5);
  const creamRingMask = sdf.subtract(cylZ(cx, cy, z0, z1, 15.0), cylZ(cx, cy, z0 - 0.5, z1 + 0.5, 13.5));
  const blueRingMask = sdf.subtract(cylZ(cx, cy, z0, z1, 13.5), cylZ(cx, cy, z0 - 0.5, z1 + 0.5, 12.0));
  const innerTerracotta = sdf.subtract(cylZ(cx, cy, z0, z1, 12.0), cylZ(cx, cy, z0 - 0.5, z1 + 0.5, 7.0));

  // 12 crisp radiating sundial hour rays (alternating long cream rays + short blue hour ticks)
  const longRays: SdfNode[] = [];
  const shortTicks: SdfNode[] = [];
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6;
    const isCardinal = i % 3 === 0;
    const ray = sdf.transform(
      sdf.box([isCardinal ? 2.0 : 1.5, 13.0, z1 - z0]),
      {
        pos: [
          cx + Math.cos(angle) * 10.5,
          cy + Math.sin(angle) * 10.5,
          (z0 + z1) * 0.5,
        ],
        rot: { yaw: angle - Math.PI * 0.5 },
      },
    );
    longRays.push(sdf.intersect(ray, outerDisk));
    const tick = sdf.transform(
      sdf.box([1.5, 2.5, z1 - z0]),
      {
        pos: [
          cx + Math.cos(angle) * 14.5,
          cy + Math.sin(angle) * 14.5,
          (z0 + z1) * 0.5,
        ],
        rot: { yaw: angle - Math.PI * 0.5 },
      },
    );
    shortTicks.push(tick);
  }

  let mosaic = sdf.paint(bordered, {
    kind: 'inlay',
    mask: outerDisk,
    mat: 'limestoneDark',
    protected: true,
  });
  mosaic = sdf.paint(mosaic, {
    kind: 'inlay',
    mask: innerTerracotta,
    mat: 'terracotta',
    protected: true,
  });
  mosaic = sdf.paint(mosaic, {
    kind: 'inlay',
    mask: blueRingMask,
    mat: 'aegeanBlue',
    protected: true,
  });
  mosaic = sdf.paint(mosaic, {
    kind: 'inlay',
    mask: creamRingMask,
    mat: 'creamFabric',
    protected: true,
  });
  mosaic = sdf.paint(mosaic, {
    kind: 'inlay',
    mask: sdf.union(longRays, 'hard'),
    mat: 'creamFabric',
    protected: true,
  });
  mosaic = sdf.paint(mosaic, {
    kind: 'inlay',
    mask: sdf.union(shortTicks, 'hard'),
    mat: 'terracotta',
    protected: true,
  });

  // Warm cream walkway runner leading from bottom of stairs (Y=0) to fountain medallion
  const runner = slab(-4.0, 8.0, 0.0, 5.0, z0, z1);
  mosaic = sdf.paint(mosaic, {
    kind: 'inlay',
    mask: sdf.subtract(runner, cylZ(cx, cy, z0 - 0.5, z1 + 0.5, 16.5)),
    mat: 'creamFabric',
  });

  return mosaic;
}

function makeUpperTerraceAndStairs(): SdfNode {
  const parts: SdfNode[] = [];

  // Solid upper promenade slab (Y in [-40, -10], Z = 2..10)
  const terraceRaw = slab(-BASE_HALF_X, BASE_HALF_X, -BASE_HALF_Y, TERRACE_EDGE_Y, LOWER_TOP_Z, UPPER_TOP_Z, {
    mat: 'limestone',
  });

  // Recessed blind arches along the front retaining wall (Y = -10) flanking the grand stairs
  const wallCutters: SdfNode[] = [
    archCutterY(-34.0, TERRACE_EDGE_Y - 1.5, TERRACE_EDGE_Y + 0.5, 3.0, 6.0, 2.5),
    archCutterY(-22.0, TERRACE_EDGE_Y - 1.5, TERRACE_EDGE_Y + 0.5, 3.0, 6.0, 2.5),
    archCutterY(22.0, TERRACE_EDGE_Y - 1.5, TERRACE_EDGE_Y + 0.5, 3.0, 6.0, 2.5),
    archCutterY(34.0, TERRACE_EDGE_Y - 1.5, TERRACE_EDGE_Y + 0.5, 3.0, 6.0, 2.5),
  ];
  const carvedTerrace = sdf.subtract(terraceRaw, sdf.union(wallCutters, 'hard'), {
    blend: 'hard',
    cutMat: 'limestoneDark',
  });

  // Upper terrace flagstone seams + dark outer edge trim
  const upperSeams: SdfNode[] = [];
  for (let gx = -32; gx <= 32; gx += 16) {
    upperSeams.push(slab(gx - 0.5, gx + 0.5, -BASE_HALF_Y - 0.5, TERRACE_EDGE_Y + 0.5, UPPER_TOP_Z - 0.4, UPPER_TOP_Z + 0.5));
  }
  for (let gy = -34; gy <= -14; gy += 10) {
    upperSeams.push(slab(-BASE_HALF_X - 0.5, BASE_HALF_X + 0.5, gy - 0.5, gy + 0.5, UPPER_TOP_Z - 0.4, UPPER_TOP_Z + 0.5));
  }
  // Aegean blue decorative runner band across front promenade walkway
  let terrace = sdf.paint(carvedTerrace, {
    kind: 'inlay',
    mask: sdf.union(upperSeams, 'hard'),
    mat: 'limestoneDark',
  });
  terrace = sdf.paint(terrace, {
    kind: 'inlay',
    mask: slab(-BASE_HALF_X, BASE_HALF_X, -16.5, -15.5, UPPER_TOP_Z - 0.4, UPPER_TOP_Z + 0.5),
    mat: 'aegeanBlue',
  });
  parts.push(terrace);

  // Projecting stone coping lip along retaining wall edge (interrupted at staircase X in [-10, 10])
  parts.push(
    slab(-BASE_HALF_X, -10.0, TERRACE_EDGE_Y - 1.5, TERRACE_EDGE_Y + 0.5, UPPER_TOP_Z - 1.0, UPPER_TOP_Z, {
      mat: 'limestoneDark',
    }),
    slab(10.0, BASE_HALF_X, TERRACE_EDGE_Y - 1.5, TERRACE_EDGE_Y + 0.5, UPPER_TOP_Z - 1.0, UPPER_TOP_Z, {
      mat: 'limestoneDark',
    }),
  );

  // Carved stone balustrades along upper edge (Z = 10..14)
  for (const [x0, x1] of [[-42.0, -10.0], [10.0, 42.0]] as const) {
    // Base curb rail & top handrail
    parts.push(
      slab(x0, x1, -12.0, -10.5, UPPER_TOP_Z, UPPER_TOP_Z + 1.0, { mat: 'limestoneDark' }),
      slab(x0, x1, -12.0, -10.5, UPPER_TOP_Z + 3.0, UPPER_TOP_Z + 4.0, { mat: 'limestone' }),
    );
    // Chunky square balusters (1.0 wide >= voxel safe)
    for (let bx = x0 + 1.0; bx <= x1 - 1.5; bx += 3.5) {
      const sx = Math.round(bx * 2) * 0.5;
      parts.push(slab(sx - 0.5, sx + 0.5, -11.5, -10.5, UPPER_TOP_Z + 1.0, UPPER_TOP_Z + 3.0, { mat: 'limestone' }));
    }
    // End piers capped with warm stone blocks
    parts.push(
      slab(x0, x0 + 2.0, -12.0, -10.0, UPPER_TOP_Z, UPPER_TOP_Z + 4.5, { mat: 'limestoneDark' }),
      slab(x1 - 2.0, x1, -12.0, -10.0, UPPER_TOP_Z, UPPER_TOP_Z + 4.5, { mat: 'limestoneDark' }),
    );
  }

  // Grand Central Staircase: 4 broad crisp limestone steps (X in [-8, 8], Y in [-10, 0], Z = 2..10)
  for (let i = 0; i < 4; i++) {
    const stepTop = UPPER_TOP_Z - i * 2.0; // 10, 8, 6, 4
    const yFront = TERRACE_EDGE_Y + (i + 1) * 2.5; // -7.5, -5.0, -2.5, 0.0
    const stepSlab = slab(-8.0, 8.0, TERRACE_EDGE_Y, yFront, LOWER_TOP_Z, stepTop, {
      mat: 'limestone',
    });
    // Crisp darker tread nosing band at front edge of each step
    parts.push(
      sdf.paint(stepSlab, {
        kind: 'inlay',
        mask: slab(-8.5, 8.5, yFront - 1.0, yFront + 0.5, stepTop - 0.5, stepTop + 0.5),
        mat: 'limestoneDark',
      }),
    );
  }

  // Stepped stone stair cheek walls (X in [-10, -8] and [8, 10]) + lower pier finials
  for (const sign of [-1, 1] as const) {
    const cx0 = sign < 0 ? -10.0 : 8.0;
    const cx1 = sign < 0 ? -8.0 : 10.0;
    parts.push(
      slab(cx0, cx1, TERRACE_EDGE_Y, -5.0, LOWER_TOP_Z, UPPER_TOP_Z + 1.0, { mat: 'limestoneDark' }),
      slab(cx0, cx1, -5.0, 0.5, LOWER_TOP_Z, 6.5, { mat: 'limestoneDark' }),
      // Front pier block + small stone cap orb
      slab(cx0 - 0.5, cx1 + 0.5, -1.0, 1.5, LOWER_TOP_Z, 7.0, { mat: 'limestone' }),
      sdf.transform(sdf.ellipsoid(1.0, 'limestoneDark'), {
        pos: [(cx0 + cx1) * 0.5, 0.25, 7.5],
      }),
    );
  }

  return sdf.union(parts, 'hard');
}

export function buildPlazaTerraces(): AuthoredVolumeIR {
  const b = createSceneBuilder(SUNDIAL_PLAZA_PALETTE);
  const lower = b.definePart('plaza-lower', 'limestone', makeLowerCourtyard());
  const upper = b.definePart('plaza-upper', 'limestone', makeUpperTerraceAndStairs());
  b.place(lower);
  b.place(upper);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 2: Iconic Mediterranean Belltower (Local Z in [0, 35.5])
// ---------------------------------------------------------------------------

export function buildBelltower(): AuthoredVolumeIR {
  const b = createSceneBuilder(SUNDIAL_PLAZA_PALETTE);

  // 1. Stepped limestone base plinth (Z = 0..4.5) + arched Aegean-blue doorway (+Y)
  const baseBody = sdf.union(
    [
      slab(-7.5, 7.5, -7.5, 7.5, 0.0, 1.5, { mat: 'limestoneDark' }),
      slab(-7.0, 7.0, -7.0, 7.0, 1.5, 4.5, { mat: 'limestone' }),
      slab(-7.2, 7.2, -7.2, 7.2, 4.0, 4.8, { mat: 'limestoneDark' }),
    ],
    'hard',
  );
  const doorCutter = archCutterY(0.0, 4.5, 8.0, 1.0, 3.0, 2.0);
  const base = sdf.union(
    [
      sdf.subtract(baseBody, doorCutter, { blend: 'hard', cutMat: 'limestoneDark' }),
      // Aegean-blue arched double door recessed cleanly
      slab(-2.0, 2.0, 4.5, 5.5, 1.0, 3.5, { mat: 'aegeanBlue' }),
      cylY(0.0, 4.5, 5.5, 3.0, 2.0, 'aegeanBlue'),
      slab(-0.5, 0.5, 5.0, 6.0, 1.0, 4.5, { mat: 'woodDark' }),
      // Stone threshold step
      slab(-3.0, 3.0, 6.5, 8.0, 0.0, 1.0, { mat: 'limestoneDark' }),
    ],
    'hard',
  );

  // 2. Main cream stucco shaft (12x12, Z = 4.8..19.5) with stone quoins & subtle belt band
  const shaftCore = slab(-6.0, 6.0, -6.0, 6.0, 4.8, 19.5, { mat: 'stucco' });
  const shaftBands = sdf.union(
    [
      slab(-6.4, 6.4, -6.4, 6.4, 10.5, 11.4, { mat: 'limestone' }),
      // Corner stone quoins (proud 0.5 on each corner)
      slab(-6.5, -4.5, 4.5, 6.5, 4.8, 19.5, { mat: 'limestone' }),
      slab(4.5, 6.5, 4.5, 6.5, 4.8, 19.5, { mat: 'limestone' }),
      slab(-6.5, -4.5, -6.5, -4.5, 4.8, 19.5, { mat: 'limestone' }),
      slab(4.5, 6.5, -6.5, -4.5, 4.8, 19.5, { mat: 'limestone' }),
    ],
    'hard',
  );

  // Carve recessed windows on lower & mid shaft across all 4 facades
  const shaftCutters: SdfNode[] = [
    // Front (+Y) & Back (-Y) lower arched windows
    archCutterY(0.0, 4.0, 7.0, 6.0, 8.5, 1.5),
    archCutterY(0.0, -7.0, -4.0, 6.0, 8.5, 1.5),
    // Sides (+X / -X) lower & upper windows
    archCutterX(4.0, 7.0, 0.0, 6.0, 8.5, 1.5),
    archCutterX(-7.0, -4.0, 0.0, 6.0, 8.5, 1.5),
    archCutterY(0.0, -7.0, -4.0, 12.8, 16.0, 1.5),
    archCutterX(4.0, 7.0, 0.0, 12.8, 16.0, 1.5),
    archCutterX(-7.0, -4.0, 0.0, 12.8, 16.0, 1.5),
  ];

  const shaftShell = sdf.subtract(
    sdf.union([shaftCore, shaftBands], 'hard'),
    sdf.union(shaftCutters, 'hard'),
    { blend: 'hard', cutMat: 'limestoneDark' },
  );

  // Shuttered window inserts & Aegean-blue / cream clock dial face on front (+Y)
  const windowsAndClock: SdfNode[] = [
    // Front lower window + Aegean shutters
    slab(-1.5, 1.5, 4.0, 5.0, 6.0, 9.5, { mat: 'fountainWater' }),
    slab(-3.0, -1.5, 5.5, 6.5, 6.0, 9.2, { mat: 'aegeanBlue' }),
    slab(1.5, 3.0, 5.5, 6.5, 6.0, 9.2, { mat: 'aegeanBlue' }),
    // Rear & side window glass + shutters
    slab(-1.5, 1.5, -5.0, -4.0, 6.0, 9.5, { mat: 'fountainWater' }),
    slab(-1.5, 1.5, -5.0, -4.0, 12.8, 16.5, { mat: 'fountainWater' }),
    slab(4.0, 5.0, -1.5, 1.5, 6.0, 9.5, { mat: 'fountainWater' }),
    slab(4.0, 5.0, -1.5, 1.5, 12.8, 16.5, { mat: 'fountainWater' }),
    slab(-5.0, -4.0, -1.5, 1.5, 6.0, 9.5, { mat: 'fountainWater' }),
    slab(-5.0, -4.0, -1.5, 1.5, 12.8, 16.5, { mat: 'fountainWater' }),
    // Side shutters proud
    slab(5.5, 6.5, -3.0, -1.5, 12.8, 16.0, { mat: 'aegeanBlue' }),
    slab(5.5, 6.5, 1.5, 3.0, 12.8, 16.0, { mat: 'aegeanBlue' }),
    slab(-6.5, -5.5, -3.0, -1.5, 12.8, 16.0, { mat: 'aegeanBlue' }),
    slab(-6.5, -5.5, 1.5, 3.0, 12.8, 16.0, { mat: 'aegeanBlue' }),

    // Front Clock / Sundial Plaque (Z = 15.2, proud on +Y wall)
    cylY(0.0, 5.5, 7.0, 15.2, 3.2, 'bronze'),
    cylY(0.0, 6.0, 7.2, 15.2, 2.5, 'creamFabric'),
    // Dark iron clock hands (pointing ~10:10) + center pin
    sdf.transform(sdf.box([0.9, 1.0, 2.0], { mat: 'wroughtIron' }), {
      pos: [0.55, 7.1, 15.8],
      rot: { roll: -0.55 },
    }),
    sdf.transform(sdf.box([0.9, 1.0, 1.5], { mat: 'wroughtIron' }), {
      pos: [-0.55, 7.1, 15.6],
      rot: { roll: 0.75 },
    }),
    cylY(0.0, 6.8, 7.6, 15.2, 0.55, 'bronze'),
  ];

  // 3. Flush stone belfry sill cornice (Z = 19.5..20.5) — keeps open arch unobstructed from 44°!
  const corniceParts: SdfNode[] = [
    slab(-6.6, 6.6, -6.6, 6.6, 19.5, 20.5, { mat: 'limestoneDark' }),
  ];

  // 4. Tall Wide-Open 4-Arch Stone Belfry Chamber (Z = 20.5..30.0) — gleaming bell visible inside!
  const belfryWall = slab(-6.0, 6.0, -6.0, 6.0, 20.5, 30.0, { mat: 'stucco' });
  const belfryCutY = archCutterY(0.0, -7.0, 7.0, 20.0, 26.2, 3.5);
  const belfryCutX = archCutterX(-7.0, 7.0, 0.0, 20.0, 26.2, 3.5);
  const belfryChamber = sdf.subtract(
    belfryWall,
    sdf.union([belfryCutY, belfryCutX], 'hard'),
    { blend: 'hard', cutMat: 'limestoneDark' },
  );
  // Crisp belfry corner cap ledge (kept tight so roof doesn't hide upper arch)
  const belfryCap = slab(-6.5, 6.5, -6.5, 6.5, 29.5, 30.5, { mat: 'limestoneDark' });

  // 5. Large Gleaming Cast-Bronze Bell (METAL) + dark walnut crossbeam yoke inside open belfry!
  const bellProfile: Vec2[] = [
    [0.0, 3.0],
    [1.1, 2.8],
    [1.5, 1.8],
    [1.8, 0.6],
    [2.6, -0.8],
    [2.9, -1.4],
    [0.0, -1.4],
  ];
  const bronzeBell = sdf.transform(sdf.revolve(bellProfile, { mat: 'bronze' }), {
    pos: [0, 0, 23.1],
  });
  const bellClapper = sdf.transform(sdf.ellipsoid(0.75, 'bronze'), { pos: [0, 0, 21.4] });
  const bellYoke = slab(-5.0, 5.0, -0.75, 0.75, 25.9, 27.1, { mat: 'woodDark' });

  // 6. Crisp Pyramidal Terracotta Roof (Z = 30.5..35.5) with continuous sdf.paint horizontal tile bands
  // ZERO thin sweep ribs -> ZERO Dual Contouring aliasing!
  const roofRaw = sdf.loft(
    [
      { pos: 30.5, shape: { kind: 'rect', w: 13.6, h: 13.6 } },
      { pos: 35.5, shape: { kind: 'rect', w: 1.0, h: 1.0 } },
    ],
    { axis: 'Z', mat: 'terracotta' },
  );
  const roof = sdf.paint(roofRaw, {
    kind: 'stripes',
    coord: 'z',
    width: [1.5, 0.75],
    mats: ['terracotta', 'terracottaDark'],
    phase: 0.25,
  });

  // 7. Bronze Orb & Wrought-Iron Weathervane Finial (Z = 35.5..38.0, radii >= 0.5)
  const finialOrb = sdf.transform(sdf.ellipsoid(0.95, 'bronze'), { pos: [0, 0, 35.8] });
  const finialMast = cylZ(0, 0, 35.5, 38.0, 0.5, 'wroughtIron');
  const vaneArmX = slab(-2.0, 2.0, -0.5, 0.5, 36.7, 37.3, { mat: 'wroughtIron' });
  const vaneArmY = slab(-0.5, 0.5, -2.0, 2.0, 36.7, 37.3, { mat: 'wroughtIron' });

  const basePart = b.definePart('belltower-base', 'limestone', base);
  const shaftPart = b.definePart('belltower-shaft', 'stucco', sdf.union([shaftShell, ...windowsAndClock, ...corniceParts], 'hard'));
  const belfryPart = b.definePart('belltower-belfry', 'stucco', sdf.union([belfryChamber, belfryCap, bellYoke, bronzeBell, bellClapper], 'hard'));
  const roofPart = b.definePart('belltower-roof', 'terracotta', sdf.union([roof, finialOrb, finialMast, vaneArmX, vaneArmY], 'hard'));
  b.place(basePart);
  b.place(shaftPart);
  b.place(belfryPart);
  b.place(roofPart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

// ---------------------------------------------------------------------------
// Asset 3: 4-Bay Arched Colonnade Loggia (Local X in [-14,14], Y in [-6.5,6.5], Z in [0,15.5])
// ---------------------------------------------------------------------------

export function buildArchedColonnade(): AuthoredVolumeIR {
  const b = createSceneBuilder(SUNDIAL_PLAZA_PALETTE);
  const parts: SdfNode[] = [];

  // Raised stone loggia floor plinth (Z = 0..1.0)
  parts.push(slab(-14.0, 14.0, -6.5, 6.5, 0.0, 1.0, { mat: 'limestoneDark' }));

  // Shaded stucco back wall (Y in [-6.5, -4.5], Z = 1.0..12.0) w/ 2 Aegean-blue shuttered doors
  const backWall = slab(-14.0, 14.0, -6.5, -4.5, 1.0, 12.0, { mat: 'stucco' });
  const backCutters: SdfNode[] = [
    archCutterY(-7.0, -5.5, -4.0, 1.0, 6.5, 2.0),
    archCutterY(7.0, -5.5, -4.0, 1.0, 6.5, 2.0),
  ];
  parts.push(
    sdf.subtract(backWall, sdf.union(backCutters, 'hard'), { blend: 'hard', cutMat: 'limestoneDark' }),
    // Aegean blue paneled doors tucked into back alcoves
    slab(-9.0, -5.0, -5.5, -4.5, 1.0, 7.0, { mat: 'aegeanBlue' }),
    cylY(-7.0, -5.5, -4.5, 6.5, 2.0, 'aegeanBlue'),
    slab(5.0, 9.0, -5.5, -4.5, 1.0, 7.0, { mat: 'aegeanBlue' }),
    cylY(7.0, -5.5, -4.5, 6.5, 2.0, 'aegeanBlue'),
  );

  // Side end walls with open arched ends (X = -14..-12 and X = 12..14)
  for (const sign of [-1, 1] as const) {
    const x0 = sign < 0 ? -14.0 : 12.0;
    const x1 = sign < 0 ? -12.0 : 14.0;
    const endWall = slab(x0, x1, -4.5, 5.5, 1.0, 11.5, { mat: 'limestone' });
    parts.push(
      sdf.subtract(endWall, archCutterX(x0 - 1.0, x1 + 1.0, 0.5, 1.0, 6.5, 2.5), {
        blend: 'hard',
        cutMat: 'limestoneDark',
      }),
    );
  }

  // Front 4-bay arcade spandrel wall (Y in [3.5, 5.5], Z = 1.0..11.0) with 4 crisp semicircular arches!
  const frontWall = slab(-14.0, 14.0, 3.5, 5.5, 1.0, 11.0, { mat: 'stucco' });
  const bayCenters = [-9.75, -3.25, 3.25, 9.75];
  const archCuts = bayCenters.map((cx) =>
    archCutterY(cx, 2.5, 6.5, 0.5, 6.0, 2.25),
  );
  parts.push(
    sdf.subtract(frontWall, sdf.union(archCuts, 'hard'), { blend: 'hard', cutMat: 'limestone' }),
  );

  // Stone column pedestals & horizontal cornice band along front arcade
  const colXs = [-13.0, -6.5, 0.0, 6.5, 13.0];
  for (const cx of colXs) {
    parts.push(
      slab(cx - 1.5, cx + 1.5, 3.0, 6.0, 1.0, 2.0, { mat: 'limestoneDark' }),
      slab(cx - 1.5, cx + 1.5, 3.0, 6.0, 5.5, 6.5, { mat: 'limestoneDark' }),
    );
  }
  parts.push(
    slab(-14.5, 14.5, 3.0, 6.0, 10.5, 11.5, { mat: 'limestoneDark' }),
  );

  // Sloped Terracotta Roof overhanging forward (Z = 14.5 at back Y=-7.0 down to Z = 11.5 at front Y=7.0)
  // Painted continuous tile stripes -> ZERO Dual Contouring aliasing!
  const roofProfile: Vec2[] = [
    [-7.0, 15.0],
    [7.0, 12.0],
    [7.0, 11.0],
    [-7.0, 13.5],
  ];
  const roofNode = sdf.paint(
    sdf.extrude(roofProfile, 30.0, { axis: 'X', mat: 'terracotta' }),
    {
      kind: 'stripes',
      coord: 'x',
      width: [2.0, 1.0],
      mats: ['terracotta', 'terracottaDark'],
      phase: 0.5,
    },
  );
  parts.push(roofNode);

  const colonnadePart = b.definePart('colonnade-main', 'stucco', sdf.union(parts, 'hard'));
  b.place(colonnadePart);
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}
