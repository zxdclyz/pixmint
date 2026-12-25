/**
 * Cozy Town Retro Car Drive (game-town-drive) — Modular Seamless Ring Avenue Tiles
 *
 * Exact 4-way symmetric coordinate grid around origin (0, 0):
 *   - Inner plaza:    X ∈ [-40, +40], Y ∈ [-40, +40] (4× `plaza-tile`, 40×40×4, Z=0..4)
 *   - Straightaways:  X ∈ [-40, +40], Y ∈ [40, 96] (rotated 0°, 90°, 180°, 270°)
 *                     • Y ∈ [40, 52]: inner sidewalk curb strip (Z=0..4, curbStone rim at Y=50.5..52)
 *                     • Y ∈ [52, 92]: 40-wide asphalt avenue (Z=0..2) w/ cream crosswalk & lane dashes
 *                     • Y ∈ [92, 96]: outer curb strip (Z=0..4, curbStone rim at Y=92..94)
 *   - Corners:        X ∈ [40, 96], Y ∈ [40, 96] (rotated 0°, 90°, 180°, 270°)
 *                     • r <= 12 about (40, 40): inner rounded sidewalk corner (Z=0..4) + curb rim
 *                     • 12 < r < 52: 40-wide rounded asphalt turn (Z=0..2) w/ cream dashed arc at r=32
 *                     • r >= 52: outer sidewalk corner (Z=0..4) + curb rim
 *   - Outer Skirt:    8× `sidewalk-skirt-tile` (24×24×2 scaled 8× = 192×192, top exact Z=4.0)
 *                     covering [-288, +288] × [-288, +288] with ZERO gap and ZERO dark void!
 */

import { createSceneBuilder, sdf, type SdfNode } from '../../packages/core/src';
import type { AuthoredVolumeIR } from '../../packages/core/src';
import {
  ROAD_TOP_Z,
  SIDEWALK_TOP_Z,
  STREET_CORNER_PALETTE,
} from '../street-corner/palette';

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

export const RING_INNER_HALF = 52;
export const RING_OUTER_HALF = 92;
export const RING_TILE_INNER = 40;
export const RING_TILE_OUTER = 96;
export const RING_INNER_RADIUS = 12;
export const RING_OUTER_RADIUS = 52;
export const RING_HERO_LANE_OFFSET = 10; // inner lane centerline at ±62, R=22
export const RING_NPC_LANE_OFFSET = 30;  // outer lane centerline at ±82, R=42

/**
 * Straightaway modular tile spanning local X ∈ [-40, 40], Y ∈ [40, 96], Z ∈ [0, 4].
 * Rotated by 0°, 90°, 180°, 270° around (0, 0) to form all 4 straight sides seamlessly.
 */
export function buildRoadStraightTile(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);

  // Asphalt road bed Y ∈ [52, 92], Z ∈ [0, 2]
  const asphalt = slab(-40.0, 40.0, 52.0, 92.0, 0.0, ROAD_TOP_Z, { mat: 'asphalt' });

  // Bold cream crosswalk stripes at center (X ∈ [-8, +8], Y ∈ [55, 89]) + flanking lane dashes
  const stripes: SdfNode[] = [];
  for (let i = 0; i < 7; i++) {
    const y0 = 55.0 + i * 5.0;
    stripes.push(slab(-9.0, 9.0, y0, y0 + 2.5, ROAD_TOP_Z - 0.5, ROAD_TOP_Z + 0.5));
  }
  // Dashed lane divider along Y = 72
  stripes.push(
    slab(-37.0, -25.0, 71.0, 73.0, ROAD_TOP_Z - 0.5, ROAD_TOP_Z + 0.5),
    slab(-21.0, -13.0, 71.0, 73.0, ROAD_TOP_Z - 0.5, ROAD_TOP_Z + 0.5),
    slab(13.0, 21.0, 71.0, 73.0, ROAD_TOP_Z - 0.5, ROAD_TOP_Z + 0.5),
    slab(25.0, 37.0, 71.0, 73.0, ROAD_TOP_Z - 0.5, ROAD_TOP_Z + 0.5),
  );
  const roadPainted = sdf.paint(asphalt, {
    kind: 'inlay',
    mask: sdf.union(stripes, 'hard'),
    mat: 'cream',
    protected: true,
  });

  // Inner sidewalk strip Y ∈ [40, 52], Z ∈ [0, 4] w/ paving seams & curbStone rim at Y=50.5..52
  const innerSwRaw = slab(-40.0, 40.0, 40.0, 52.0, 0.0, SIDEWALK_TOP_Z, { mat: 'sidewalk' });
  const innerSeams: SdfNode[] = [];
  for (const sx of [-30.0, -20.0, -10.0, 0.0, 10.0, 20.0, 30.0]) {
    innerSeams.push(slab(sx - 0.5, sx + 0.5, 40.0, 52.0, SIDEWALK_TOP_Z - 0.5, SIDEWALK_TOP_Z + 0.5));
  }
  const innerSwSeamed = sdf.paint(innerSwRaw, {
    kind: 'inlay',
    mask: sdf.union(innerSeams, 'hard'),
    mat: 'curbStone',
  });
  const innerSw = sdf.paint(innerSwSeamed, {
    kind: 'inlay',
    mask: slab(-40.5, 40.5, 50.5, 52.5, ROAD_TOP_Z - 0.5, SIDEWALK_TOP_Z + 0.5),
    mat: 'curbStone',
    protected: true,
  });

  // Outer sidewalk curb strip Y ∈ [92, 96], Z ∈ [0, 4]
  const outerSw = sdf.paint(
    slab(-40.0, 40.0, 92.0, 96.0, 0.0, SIDEWALK_TOP_Z, { mat: 'sidewalk' }),
    {
      kind: 'inlay',
      mask: slab(-40.5, 40.5, 91.5, 93.5, ROAD_TOP_Z - 0.5, SIDEWALK_TOP_Z + 0.5),
      mat: 'curbStone',
      protected: true,
    },
  );

  b.place(b.definePart('roadStraightAsphalt', 'asphalt', roadPainted));
  b.place(b.definePart('roadStraightInnerSw', 'sidewalk', innerSw));
  b.place(b.definePart('roadStraightOuterSw', 'sidewalk', outerSw));
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

/**
 * Rounded corner modular tile spanning local X ∈ [40, 96], Y ∈ [40, 96], Z ∈ [0, 4].
 * Rotated by 0°, 90°, 180°, 270° around (0, 0) to form all 4 rounded ring turns seamlessly.
 */
export function buildRoadCornerTile(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);
  const cx = RING_TILE_INNER; // 40
  const cy = RING_TILE_INNER; // 40
  const boxClip = slab(40.0, 96.0, 40.0, 96.0, -0.5, 5.0);

  // Asphalt base across entire corner tile (covered by inner & outer sidewalk slabs where elevated)
  const asphaltBase = slab(40.0, 96.0, 40.0, 96.0, 0.0, ROAD_TOP_Z, { mat: 'asphalt' });

  // Dashed lane arc at r = 32 (4 crisp angular dash wedges spanning 0..90 deg)
  const dashArcs: SdfNode[] = [];
  for (let i = 0; i < 4; i++) {
    const aMid = ((i + 0.5) * Math.PI) / 8;
    const len = 8.0;
    const tx = cx + Math.cos(aMid) * 32.0;
    const ty = cy + Math.sin(aMid) * 32.0;
    dashArcs.push(
      sdf.transform(sdf.box([2.0, len, 1.0]), {
        pos: [tx, ty, ROAD_TOP_Z],
        rot: { yaw: aMid },
      }),
    );
  }
  const roadPainted = sdf.paint(asphaltBase, {
    kind: 'inlay',
    mask: sdf.intersect(sdf.union(dashArcs, 'hard'), slab(40.0, 96.0, 40.0, 96.0, 1.5, 2.5)),
    mat: 'cream',
    protected: true,
  });

  // Inner rounded sidewalk quarter-circle (r <= 12 about (40, 40)) w/ curbStone rim
  const innerSwRaw = sdf.intersect(
    cylZ(cx, cy, 0.0, SIDEWALK_TOP_Z, RING_INNER_RADIUS, 'sidewalk'),
    boxClip,
  );
  const innerCurbRing = sdf.subtract(
    cylZ(cx, cy, ROAD_TOP_Z - 0.5, SIDEWALK_TOP_Z + 0.5, RING_INNER_RADIUS + 0.5),
    cylZ(cx, cy, ROAD_TOP_Z - 1.0, SIDEWALK_TOP_Z + 1.0, RING_INNER_RADIUS - 1.5),
  );
  const innerSw = sdf.paint(innerSwRaw, {
    kind: 'inlay',
    mask: innerCurbRing,
    mat: 'curbStone',
    protected: true,
  });

  // Outer sidewalk corner (r >= 52 about (40, 40), clipped to [40, 96]×[40, 96]) w/ curbStone rim
  const outerSwRaw = sdf.subtract(
    slab(40.0, 96.0, 40.0, 96.0, 0.0, SIDEWALK_TOP_Z, { mat: 'sidewalk' }),
    cylZ(cx, cy, -0.5, SIDEWALK_TOP_Z + 0.5, RING_OUTER_RADIUS),
    { blend: 'hard' },
  );
  const outerCurbRing = sdf.subtract(
    cylZ(cx, cy, ROAD_TOP_Z - 0.5, SIDEWALK_TOP_Z + 0.5, RING_OUTER_RADIUS + 1.5),
    cylZ(cx, cy, ROAD_TOP_Z - 1.0, SIDEWALK_TOP_Z + 1.0, RING_OUTER_RADIUS - 0.5),
  );
  const outerSw = sdf.paint(outerSwRaw, {
    kind: 'inlay',
    mask: outerCurbRing,
    mat: 'curbStone',
    protected: true,
  });

  b.place(b.definePart('roadCornerAsphalt', 'asphalt', roadPainted));
  b.place(b.definePart('roadCornerInnerSw', 'sidewalk', innerSw));
  b.place(b.definePart('roadCornerOuterSw', 'sidewalk', outerSw));
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

/**
 * Central plaza tile spanning local X ∈ [-20, 20], Y ∈ [-20, 20], Z ∈ [0, 4].
 * Instanced 4× at (±20, ±20) to fill [-40, 40] × [-40, 40] with crisp limestone paving seams.
 */
export function buildPlazaTile(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);
  const base = slab(-20.0, 20.0, -20.0, 20.0, 0.0, SIDEWALK_TOP_Z, { mat: 'sidewalk' });
  const seams: SdfNode[] = [];
  for (const s of [-20.0, -10.0, 0.0, 10.0, 20.0]) {
    seams.push(slab(s - 0.5, s + 0.5, -20.5, 20.5, SIDEWALK_TOP_Z - 0.5, SIDEWALK_TOP_Z + 0.5));
    seams.push(slab(-20.5, 20.5, s - 0.5, s + 0.5, SIDEWALK_TOP_Z - 0.5, SIDEWALK_TOP_Z + 0.5));
  }
  const plaza = sdf.paint(base, {
    kind: 'inlay',
    mask: sdf.union(seams, 'hard'),
    mat: 'curbStone',
  });
  b.place(b.definePart('plazaSlab', 'sidewalk', plaza));
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}

/**
 * Flat outer sidewalk skirt tile spanning local X ∈ [-12, 12], Y ∈ [-12, 12], Z ∈ [0, 2].
 * Instanced at `scale = 8.0` (192×192 world units per tile) with pos.z shifted so top sits at
 * exact SIDEWALK_TOP_Z (4.0) — 8 surrounding instances cover [-288, +288]² seamlessly with zero void!
 */
export function buildSidewalkSkirtTile(): AuthoredVolumeIR {
  const b = createSceneBuilder(STREET_CORNER_PALETTE);
  const base = slab(-12.0, 12.0, -12.0, 12.0, 0.0, 2.0, { mat: 'sidewalk' });
  b.place(b.definePart('skirtSlab', 'sidewalk', base));
  b.setGameplayAnchor([0, 0, 0]);
  return b.compile();
}
