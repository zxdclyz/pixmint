/**
 * Cozy Town Retro Car Drive (game-town-drive) — Scene Builder & Gameplay Loop
 *
 * Full-bleed sunlit multi-block town centered on a 4-way symmetric ring avenue:
 *   - Hero player car (`compact-city-car`, teal retro car w/ roof crate) cruises
 *     clockwise along the inner lane (±62, corner R=22), gliding through all 360°
 *     heading angles & cross-instance building/tree/lamp shadows.
 *   - 2 NPC `street-scooter`s cruise counter-clockwise along the outer lane (±82, corner R=42)
 *     180° apart with mathematically guaranteed clearance (>5 units even mid-turn).
 *   - Closed seamless 144f @ 20fps = 7.2s loop (exact periodic kinematics).
 */


import {
  DEFAULT_LIGHT_DIR,
  buildCameraBasis,
  buildInstanceMatrix,
  localToWorldPoint,
  normalizeVec3,
  orthoCamera,
} from '../../packages/core/src';
import type { AuthoredVolumeIR, CameraSpec, RigidTransform, Vec3 } from '../../packages/core/src';
import { compileSurfaceMeshFromVolume } from '../../packages/core/src';
import { prepareScene } from '../../packages/core/src';
import type { MeshRenderScene, PreparedMeshScene, SurfaceMeshIR } from '../../packages/core/src';
import {
  SHOWCASE_GROUND_Z,
  countPalette,
  estimateMeshBytes,
  meshLocalAabb,
  type MeshAabb,
  type ShowcaseAssetStat,
  type ShowcaseInstanceBase,
} from '../scene-kit';
import { buildCornerCafeBuilding } from '../street-corner/ground-and-building';
import {
  ROAD_TOP_Z,
  SIDEWALK_TOP_Z,
  STREET_CORNER_BG,
} from '../street-corner/palette';
import {
  buildBistroSet,
  buildCafeMenuSign,
  buildCompactCityCar,
  buildCornerStreetLamp,
  buildSidewalkBench,
  buildStreetPostbox,
  buildStreetScooter,
  buildStreetTree,
} from '../street-corner/vehicles-and-props';
import {
  buildBakeryBookshopBuilding,
  buildCornerTownhouseBuilding,
  buildGardenHedge,
  buildTownFountain,
} from './buildings';
import {
  RING_HERO_LANE_OFFSET,
  RING_INNER_HALF,
  RING_INNER_RADIUS,
  RING_NPC_LANE_OFFSET,
  buildPlazaTile,
  buildRoadCornerTile,
  buildRoadStraightTile,
  buildSidewalkSkirtTile,
} from './roads';

export const TOWN_DRIVE_BG = STREET_CORNER_BG;
export const TOWN_DRIVE_YAW_DEG = 30;
export const TOWN_DRIVE_CAMERA: CameraSpec = orthoCamera(44);
export const TOWN_DRIVE_LIGHT_DIR: Vec3 = normalizeVec3([-0.50, 0.18, 0.847]);

/** Full-bleed 16:9 logical viewport (render with +1px overscan on each side for sub-pixel crop). */
export const TOWN_DRIVE_LOGICAL_W = 320;
export const TOWN_DRIVE_LOGICAL_H = 180;
export const TOWN_DRIVE_DENSITY = 1.5;
export const TOWN_DRIVE_FRAMES = 144;
export const TOWN_DRIVE_FPS = 20;
/** Mid-turn hero shot showcasing sunlit front-3/4 car silhouette, cafe terrace, fountain & crosswalk shadows. */
export const TOWN_DRIVE_HERO_PHASE01 = 0.62;

export interface TownDriveInstance extends ShowcaseInstanceBase {
  role: 'ground' | 'static' | 'hero' | 'npc';
  npcPhaseOffset?: number;
}

export interface BuiltTownDriveScene {
  presetId: 'game-town-drive';
  label: string;
  prepared: PreparedMeshScene;
  bases: TownDriveInstance[];
  compileMs: number;
  assetBreakdown: ShowcaseAssetStat[];
  uniqueMeshes: { key: string; mesh: SurfaceMeshIR }[];
  totalTris: number;
  uniqueTris: number;
  totalEstBytes: number;
  paletteColorCount: number;
  paletteRampCount: number;
  worldRoadZ: number;
  worldSidewalkZ: number;
}

interface CachedMesh {
  mesh: SurfaceMeshIR;
  compileMs: number;
}

const meshCache = new Map<string, CachedMesh>();

function compileCached(key: string, build: () => AuthoredVolumeIR): CachedMesh {
  const hit = meshCache.get(key);
  if (hit) return hit;
  const t0 = performance.now();
  const mesh = compileSurfaceMeshFromVolume(build());
  const compiled = { mesh, compileMs: performance.now() - t0 };
  meshCache.set(key, compiled);
  return compiled;
}

function statOf(name: string, compiled: CachedMesh, shared = false): ShowcaseAssetStat {
  return {
    name,
    kind: 'sdf',
    compileMs: shared ? 0 : compiled.compileMs,
    triCount: compiled.mesh.triCount,
    estBytes: shared ? 0 : estimateMeshBytes(compiled.mesh),
    shared: shared || undefined,
  };
}

function placeAuthoredScaled(
  id: number,
  name: string,
  role: TownDriveInstance['role'],
  mesh: SurfaceMeshIR,
  ax: number,
  ay: number,
  z: number,
  yawOffset: number,
  scale = 1,
  npcPhaseOffset?: number,
): TownDriveInstance {
  const dx = (mesh.packOffset[0] - mesh.rotationCenter[0]) * scale;
  const dy = (mesh.packOffset[1] - mesh.rotationCenter[1]) * scale;
  const c = Math.cos(yawOffset);
  const s = Math.sin(yawOffset);
  const x = ax - (c * dx - s * dy);
  const y = ay - (s * dx + c * dy);
  return {
    id,
    name,
    role,
    kind: 'sdf',
    mesh,
    pos: [x, y, z],
    yawOffset,
    ...(scale !== 1 ? { scale } : {}),
    ...(npcPhaseOffset !== undefined ? { npcPhaseOffset } : {}),
  };
}

function sit(mesh: SurfaceMeshIR, surfaceZ: number): number {
  return surfaceZ - meshLocalAabb(mesh).minZ;
}

// ---------------------------------------------------------------------------
// Exact Rounded-Rectangle Ring Avenue Kinematics (seamless periodic loop)
// ---------------------------------------------------------------------------

export interface RingPose {
  /** World XY position of vehicle center (before camera yaw rotation). */
  x: number;
  y: number;
  /** Unit tangent heading vector (vx, vy). */
  tx: number;
  ty: number;
  /** Heading angle in radians where atan2(ty, tx) gives angle from +X. */
  headingRad: number;
  /** Smooth signed curvature in [−1, +1] (+1 = left turn, −1 = right turn) for steering roll. */
  turnCurvature: number;
}

/**
 * Sample a rounded-square ring centerline with half-width `half` and corner radius `radius`.
 * Clockwise (`ccw = false`) runs inner lane alongside the sunlit central block:
 *   South (+Y) going -X -> West (-X) going -Y -> North (-Y) going +X -> East (+X) going +Y.
 * Counter-clockwise (`ccw = true`) runs opposite direction on outer lane.
 */
export function sampleRingPath(
  phase01: number,
  laneOffset: number,
  ccw = false,
): RingPose {
  const half = RING_INNER_HALF + laneOffset;      // 62 (hero) or 82 (npc)
  const r = RING_INNER_RADIUS + laneOffset;       // 22 (hero) or 42 (npc)
  const straightHalf = half - r;                  // 40 (exact constant!)
  const straightLen = straightHalf * 2;           // 80
  const arcLen = 0.5 * Math.PI * r;
  const segLen = straightLen + arcLen;
  const totalLen = segLen * 4;

  const pWrap = ((phase01 % 1) + 1) % 1;
  // Walk CCW starting at East straight center (half, 0) going +Y; mirror time for CW
  let s = (ccw ? pWrap : (1 - pWrap) % 1) * totalLen;

  let x = 0;
  let y = 0;
  let dx = 0;
  let dy = 0;
  let curv = 0;

  if (s < straightHalf) {
    // East straight upper half (+X, y: 0 -> +40)
    x = half; y = s; dx = 0; dy = 1; curv = 0;
  } else if (s < straightHalf + arcLen) {
    // NE arc around (+40, +40), angle 0 -> pi/2
    const u = (s - straightHalf) / r;
    x = straightHalf + r * Math.cos(u);
    y = straightHalf + r * Math.sin(u);
    dx = -Math.sin(u); dy = Math.cos(u); curv = 1;
  } else if (s < straightHalf + arcLen + straightLen) {
    // South (+Y) straight going -X (x: +40 -> -40)
    const u = s - (straightHalf + arcLen);
    x = straightHalf - u; y = half; dx = -1; dy = 0; curv = 0;
  } else if (s < straightHalf + 2 * arcLen + straightLen) {
    // NW arc around (-40, +40), angle pi/2 -> pi
    const u = (s - (straightHalf + arcLen + straightLen)) / r;
    const a = 0.5 * Math.PI + u;
    x = -straightHalf + r * Math.cos(a);
    y = straightHalf + r * Math.sin(a);
    dx = -Math.sin(a); dy = Math.cos(a); curv = 1;
  } else if (s < straightHalf + 2 * arcLen + 2 * straightLen) {
    // West (-X) straight going -Y (y: +40 -> -40)
    const u = s - (straightHalf + 2 * arcLen + straightLen);
    x = -half; y = straightHalf - u; dx = 0; dy = -1; curv = 0;
  } else if (s < straightHalf + 3 * arcLen + 2 * straightLen) {
    // SW arc around (-40, -40), angle pi -> 3pi/2
    const u = (s - (straightHalf + 2 * arcLen + 2 * straightLen)) / r;
    const a = Math.PI + u;
    x = -straightHalf + r * Math.cos(a);
    y = -straightHalf + r * Math.sin(a);
    dx = -Math.sin(a); dy = Math.cos(a); curv = 1;
  } else if (s < straightHalf + 3 * arcLen + 3 * straightLen) {
    // North (-Y) straight going +X (x: -40 -> +40)
    const u = s - (straightHalf + 3 * arcLen + 2 * straightLen);
    x = -straightHalf + u; y = -half; dx = 1; dy = 0; curv = 0;
  } else if (s < straightHalf + 4 * arcLen + 3 * straightLen) {
    // SE arc around (+40, -40), angle 3pi/2 -> 2pi
    const u = (s - (straightHalf + 3 * arcLen + 3 * straightLen)) / r;
    const a = 1.5 * Math.PI + u;
    x = straightHalf + r * Math.cos(a);
    y = -straightHalf + r * Math.sin(a);
    dx = -Math.sin(a); dy = Math.cos(a); curv = 1;
  } else {
    // East straight lower half (+X, y: -40 -> 0)
    const u = s - (straightHalf + 4 * arcLen + 3 * straightLen);
    x = half; y = -straightHalf + u; dx = 0; dy = 1; curv = 0;
  }

  // Smooth corner roll envelope (sin taper so steering leans softly into & out of curves)
  const tx = ccw ? dx : -dx;
  const ty = ccw ? dy : -dy;
  const turnCurvature = ccw ? curv : -curv;

  // Also soften roll near arc entry/exit over 0.04 of corner angle so roll is C1-smooth
  let smoothRoll = turnCurvature;
  if (turnCurvature !== 0) {
    const modSeg = ((s - straightHalf) % segLen + segLen) % segLen;
    if (modSeg < arcLen) {
      const f = modSeg / arcLen;
      smoothRoll *= Math.sin(Math.PI * f);
    }
  }

  return {
    x,
    y,
    tx,
    ty,
    headingRad: Math.atan2(ty, tx),
    turnCurvature: smoothRoll,
  };
}

/** Rotate world XY by camera yaw (degrees) around origin. */
function rotateZ(x: number, y: number, yawRad: number): [number, number] {
  const c = Math.cos(yawRad);
  const s = Math.sin(yawRad);
  return [c * x - s * y, s * x + c * y];
}

// ---------------------------------------------------------------------------
// Scene Builder
// ---------------------------------------------------------------------------

export function buildTownDriveScene(backgroundHex = TOWN_DRIVE_BG): BuiltTownDriveScene {
  // Modular ground & road meshes (4 unique)
  const roadStraight = compileCached('road-straight', buildRoadStraightTile);
  const roadCorner = compileCached('road-corner', buildRoadCornerTile);
  const plazaTile = compileCached('plaza-tile', buildPlazaTile);
  const skirtTile = compileCached('sidewalk-skirt', buildSidewalkSkirtTile);

  // Reused street-corner hero assets (8 unique)
  const cafe = compileCached('cafe-building', buildCornerCafeBuilding);
  const car = compileCached('compact-city-car', buildCompactCityCar);
  const scooter = compileCached('street-scooter', buildStreetScooter);
  const tree = compileCached('street-tree', buildStreetTree);
  const lamp = compileCached('corner-street-lamp', buildCornerStreetLamp);
  const postbox = compileCached('street-postbox', buildStreetPostbox);
  const bistro = compileCached('bistro-set', buildBistroSet);
  const bench = compileCached('sidewalk-bench', buildSidewalkBench);
  const menu = compileCached('cafe-menu-sign', buildCafeMenuSign);

  // Complementary town-block meshes (4 unique)
  const bakery = compileCached('bakery-bookshop', buildBakeryBookshopBuilding);
  const townhouse = compileCached('corner-townhouse', buildCornerTownhouseBuilding);
  const fountain = compileCached('town-fountain', buildTownFountain);
  const hedge = compileCached('garden-hedge', buildGardenHedge);

  const uniqueEntries: { key: string; c: CachedMesh }[] = [
    { key: 'road-straight', c: roadStraight },
    { key: 'road-corner', c: roadCorner },
    { key: 'plaza-tile', c: plazaTile },
    { key: 'sidewalk-skirt', c: skirtTile },
    { key: 'cafe-building', c: cafe },
    { key: 'bakery-bookshop', c: bakery },
    { key: 'corner-townhouse', c: townhouse },
    { key: 'town-fountain', c: fountain },
    { key: 'garden-hedge', c: hedge },
    { key: 'compact-city-car', c: car },
    { key: 'street-scooter', c: scooter },
    { key: 'street-tree', c: tree },
    { key: 'corner-street-lamp', c: lamp },
    { key: 'street-postbox', c: postbox },
    { key: 'bistro-set', c: bistro },
    { key: 'sidewalk-bench', c: bench },
    { key: 'cafe-menu-sign', c: menu },
  ];

  const baseZ = SHOWCASE_GROUND_Z;
  const worldRoadZ = baseZ + ROAD_TOP_Z;
  const worldSidewalkZ = baseZ + SIDEWALK_TOP_Z;
  const skirtScale = 8.0;
  // Skirt authored Z ∈ [0, 2]; shift pos.z so top matches worldSidewalkZ = -0.5 + 4.0 = 3.5 exactly.
  const skirtMaxLocalZ = meshLocalAabb(skirtTile.mesh).maxZ;
  const skirtPosZ = worldSidewalkZ - skirtScale * skirtMaxLocalZ;

  const bases: TownDriveInstance[] = [];
  let nextId = 1;
  const push = (
    name: string,
    role: TownDriveInstance['role'],
    mesh: SurfaceMeshIR,
    ax: number,
    ay: number,
    z: number,
    yawOffset = 0,
    scale = 1,
    npcPhaseOffset?: number,
  ) => {
    bases.push(placeAuthoredScaled(nextId++, name, role, mesh, ax, ay, z, yawOffset, scale, npcPhaseOffset));
  };

  // --- 1. Continuous Ground, Ring Avenue & Wide Outer Skirt ([-288, +288]²) ---
  for (const px of [-20, 20]) {
    for (const py of [-20, 20]) {
      push('plaza-tile', 'ground', plazaTile.mesh, px, py, sit(plazaTile.mesh, baseZ), 0);
    }
  }
  for (let i = 0; i < 4; i++) {
    const yaw = (i * Math.PI) / 2;
    push('road-straight', 'ground', roadStraight.mesh, 0, 0, sit(roadStraight.mesh, baseZ), yaw);
    push('road-corner', 'ground', roadCorner.mesh, 0, 0, sit(roadCorner.mesh, baseZ), yaw);
  }
  for (const sx of [-192, 0, 192]) {
    for (const sy of [-192, 0, 192]) {
      if (sx === 0 && sy === 0) continue;
      push('sidewalk-skirt', 'ground', skirtTile.mesh, sx, sy, skirtPosZ, 0, skirtScale);
    }
  }

  // --- 2. Central Sunlit Block ([-52, +52]², rounded R=12 corners at (±40, ±40)) ---
  const swZ = (m: SurfaceMeshIR) => sit(m, worldSidewalkZ);
  push('cafe-building', 'static', cafe.mesh, -20, -21, swZ(cafe.mesh), 0);
  push('bakery-bookshop', 'static', bakery.mesh, 28, -22, swZ(bakery.mesh), 0);
  push('town-fountain', 'static', fountain.mesh, 15, 19, swZ(fountain.mesh), 0);
  push('bistro-set', 'static', bistro.mesh, -22, 12, swZ(bistro.mesh), 0.15);
  push('bistro-set-2', 'static', bistro.mesh, -6, 12, swZ(bistro.mesh), -0.18);
  push('cafe-menu-sign', 'static', menu.mesh, -36, 9, swZ(menu.mesh), 0.2);
  push('street-tree', 'static', tree.mesh, -38, 28, swZ(tree.mesh), 0.2);
  push('street-tree-2', 'static', tree.mesh, 36, 12, swZ(tree.mesh), -0.5);
  push('sidewalk-bench', 'static', bench.mesh, 15, 4, swZ(bench.mesh), 0);
  push('sidewalk-bench-2', 'static', bench.mesh, 34, 29, swZ(bench.mesh), Math.PI * 0.5);
  push('sidewalk-bench-3', 'static', bench.mesh, -14, 37, swZ(bench.mesh), 0);
  push('street-postbox', 'static', postbox.mesh, 43, 35, swZ(postbox.mesh), 0);
  push('garden-hedge', 'static', hedge.mesh, -20, -45, swZ(hedge.mesh), 0);
  push('garden-hedge-2', 'static', hedge.mesh, 28, -45, swZ(hedge.mesh), 0);
  // 4 sidewalk streetlamps flanking the crosswalks (clear of corner car sweeps, cast shadows onto avenue!)
  push('corner-street-lamp', 'static', lamp.mesh, 46, 26, swZ(lamp.mesh), 0);
  push('corner-street-lamp-2', 'static', lamp.mesh, -46, 8, swZ(lamp.mesh), Math.PI);
  push('corner-street-lamp-3', 'static', lamp.mesh, 8, -46, swZ(lamp.mesh), Math.PI * 1.5);
  push('corner-street-lamp-4', 'static', lamp.mesh, 2, 46, swZ(lamp.mesh), Math.PI * 0.5);

  // --- 3. Outer Perimeter Blocks (all 4 sides beyond ±96 curb, clean tree/building spacing) ---
  // North row (Y < -96, facing +Y toward avenue)
  push('cafe-building-n', 'static', cafe.mesh, -76, -140, swZ(cafe.mesh), 0);
  push('bakery-bookshop-n', 'static', bakery.mesh, -20, -138, swZ(bakery.mesh), 0);
  push('corner-townhouse-n', 'static', townhouse.mesh, 26, -136, swZ(townhouse.mesh), 0);
  push('bakery-bookshop-n2', 'static', bakery.mesh, 76, -138, swZ(bakery.mesh), 0);
  push('corner-townhouse-n2', 'static', townhouse.mesh, 132, -136, swZ(townhouse.mesh), 0);
  push('street-tree-n', 'static', tree.mesh, -114, -120, swZ(tree.mesh), 0.4);
  push('street-tree-n2', 'static', tree.mesh, -48, -104, swZ(tree.mesh), 1.1);
  push('street-tree-n3', 'static', tree.mesh, 4, -106, swZ(tree.mesh), -0.3);
  push('street-tree-n4', 'static', tree.mesh, 50, -106, swZ(tree.mesh), 0.9);
  push('street-tree-n5', 'static', tree.mesh, 106, -108, swZ(tree.mesh), -0.8);
  push('corner-street-lamp-n', 'static', lamp.mesh, -28, -98, swZ(lamp.mesh), Math.PI);
  push('corner-street-lamp-n2', 'static', lamp.mesh, 32, -98, swZ(lamp.mesh), Math.PI);

  // West row (X < -96, facing +X toward avenue)
  push('bakery-bookshop-w', 'static', bakery.mesh, -134, -68, swZ(bakery.mesh), -Math.PI * 0.5);
  push('corner-townhouse-w', 'static', townhouse.mesh, -130, -16, swZ(townhouse.mesh), -Math.PI * 0.5);
  push('cafe-building-w', 'static', cafe.mesh, -138, 42, swZ(cafe.mesh), -Math.PI * 0.5);
  push('corner-townhouse-w2', 'static', townhouse.mesh, -130, 98, swZ(townhouse.mesh), -Math.PI * 0.5);
  push('street-tree-w', 'static', tree.mesh, -106, -42, swZ(tree.mesh), 0.7);
  push('street-tree-w2', 'static', tree.mesh, -106, 12, swZ(tree.mesh), -0.6);
  push('street-tree-w3', 'static', tree.mesh, -106, 74, swZ(tree.mesh), 1.3);
  push('corner-street-lamp-w', 'static', lamp.mesh, -98, -26, swZ(lamp.mesh), -Math.PI * 0.5);
  push('corner-street-lamp-w2', 'static', lamp.mesh, -98, 32, swZ(lamp.mesh), -Math.PI * 0.5);

  // East row (X > +96, facing -X toward avenue)
  push('corner-townhouse-e', 'static', townhouse.mesh, 130, -70, swZ(townhouse.mesh), Math.PI * 0.5);
  push('bakery-bookshop-e', 'static', bakery.mesh, 134, -18, swZ(bakery.mesh), Math.PI * 0.5);
  push('corner-townhouse-e2', 'static', townhouse.mesh, 130, 34, swZ(townhouse.mesh), Math.PI * 0.5);
  push('cafe-building-e', 'static', cafe.mesh, 138, 88, swZ(cafe.mesh), Math.PI * 0.5);
  push('street-tree-e', 'static', tree.mesh, 106, -44, swZ(tree.mesh), -0.4);
  push('street-tree-e2', 'static', tree.mesh, 106, 8, swZ(tree.mesh), 0.8);
  push('street-tree-e3', 'static', tree.mesh, 106, 58, swZ(tree.mesh), -1.0);
  push('corner-street-lamp-e', 'static', lamp.mesh, 98, -26, swZ(lamp.mesh), Math.PI * 0.5);
  push('corner-street-lamp-e2', 'static', lamp.mesh, 98, 32, swZ(lamp.mesh), Math.PI * 0.5);

  // South row (Y > +96, kept compact & pushed back to Y=138 so hero car on South lane Y=62 is 100% clear!)
  push('corner-townhouse-s', 'static', townhouse.mesh, -66, 136, swZ(townhouse.mesh), Math.PI);
  push('corner-townhouse-s2', 'static', townhouse.mesh, -16, 138, swZ(townhouse.mesh), Math.PI);
  push('corner-townhouse-s3', 'static', townhouse.mesh, 36, 138, swZ(townhouse.mesh), Math.PI);
  push('corner-townhouse-s4', 'static', townhouse.mesh, 86, 136, swZ(townhouse.mesh), Math.PI);
  push('garden-hedge-s', 'static', hedge.mesh, -42, 106, swZ(hedge.mesh), 0);
  push('garden-hedge-s2', 'static', hedge.mesh, 10, 106, swZ(hedge.mesh), 0);
  push('garden-hedge-s3', 'static', hedge.mesh, 60, 106, swZ(hedge.mesh), 0);
  push('sidewalk-bench-s', 'static', bench.mesh, -16, 106, swZ(bench.mesh), Math.PI);
  push('sidewalk-bench-s2', 'static', bench.mesh, 36, 106, swZ(bench.mesh), Math.PI);
  push('street-postbox-s', 'static', postbox.mesh, -62, 106, swZ(postbox.mesh), Math.PI);
  push('street-tree-s', 'static', tree.mesh, -94, 128, swZ(tree.mesh), 0.3);
  push('street-tree-s2', 'static', tree.mesh, 114, 132, swZ(tree.mesh), -0.7);
  push('corner-street-lamp-s', 'static', lamp.mesh, -28, 98, swZ(lamp.mesh), 0);
  push('corner-street-lamp-s2', 'static', lamp.mesh, 32, 98, swZ(lamp.mesh), 0);

  // Far backdrop perimeter ring (keeps rich sunlit town visible near screen edges on every turn)
  push('corner-townhouse-far-n', 'static', townhouse.mesh, -44, -172, swZ(townhouse.mesh), 0);
  push('corner-townhouse-far-n2', 'static', townhouse.mesh, 46, -172, swZ(townhouse.mesh), 0);
  push('street-tree-far-n', 'static', tree.mesh, 0, -168, swZ(tree.mesh), 0.5);
  push('street-tree-far-nw', 'static', tree.mesh, -118, -166, swZ(tree.mesh), -0.4);
  push('street-tree-far-ne', 'static', tree.mesh, 122, -166, swZ(tree.mesh), 0.8);
  push('corner-townhouse-far-w', 'static', townhouse.mesh, -176, -40, swZ(townhouse.mesh), -Math.PI * 0.5);
  push('corner-townhouse-far-w2', 'static', townhouse.mesh, -176, 48, swZ(townhouse.mesh), -Math.PI * 0.5);
  push('corner-townhouse-far-e', 'static', townhouse.mesh, 176, -40, swZ(townhouse.mesh), Math.PI * 0.5);
  push('corner-townhouse-far-e2', 'static', townhouse.mesh, 176, 48, swZ(townhouse.mesh), Math.PI * 0.5);
  push('street-tree-far-s', 'static', tree.mesh, -42, 180, swZ(tree.mesh), 0.6);
  push('street-tree-far-s2', 'static', tree.mesh, 12, 180, swZ(tree.mesh), -0.5);
  push('street-tree-far-s3', 'static', tree.mesh, 64, 180, swZ(tree.mesh), 1.1);
  push('street-tree-far-sw', 'static', tree.mesh, -162, 122, swZ(tree.mesh), 0.2);
  push('street-tree-far-se', 'static', tree.mesh, 174, 134, swZ(tree.mesh), -0.9);
  // 4 outer rounded-corner sidewalk hedges facing the avenue (r=68 from arc center, clears outer curb r=52)
  push('garden-hedge-nw', 'static', hedge.mesh, -88, -88, swZ(hedge.mesh), -Math.PI * 0.25);
  push('garden-hedge-ne', 'static', hedge.mesh, 88, -88, swZ(hedge.mesh), Math.PI * 0.25);
  push('garden-hedge-sw', 'static', hedge.mesh, -88, 88, swZ(hedge.mesh), Math.PI * 0.25);
  push('garden-hedge-se', 'static', hedge.mesh, 88, 88, swZ(hedge.mesh), -Math.PI * 0.25);

  // --- 4. Animated Gameplay Vehicles (on ROAD_TOP_Z = 2.0!) ---
  const heroCarZ = sit(car.mesh, worldRoadZ);
  const npcScooterZ = sit(scooter.mesh, worldRoadZ);
  push('compact-city-car', 'hero', car.mesh, 62, 0, heroCarZ, 0);
  push('street-scooter-1', 'npc', scooter.mesh, 82, 0, npcScooterZ, 0, 1, 0.16);
  push('street-scooter-2', 'npc', scooter.mesh, -82, 0, npcScooterZ, 0, 1, 0.66);

  const uniqueMeshes = uniqueEntries.map((e) => ({ key: e.key, mesh: e.c.mesh }));
  const palette = countPalette(
    uniqueMeshes.map((u) => u.mesh),
    backgroundHex,
  );
  if (palette.paletteColorCount > 255 || palette.paletteRampCount > 255) {
    throw new Error(
      `game-town-drive palette overflow: colors=${palette.paletteColorCount} ramps=${palette.paletteRampCount}`,
    );
  }

  const scene: MeshRenderScene = {
    instances: bases.map((b) => ({
      id: b.id,
      mesh: b.mesh,
      transform: { pos: [...b.pos] as [number, number, number], yaw: b.yawOffset, pitch: 0, roll: 0, ...(b.scale ? { scale: b.scale } : {}) },
      castsShadow: b.role !== 'ground',
      receivesShadow: true,
    })),
    lightDir: TOWN_DRIVE_LIGHT_DIR,
    backgroundHex,
  };
  const prepared = prepareScene(scene);

  const compileMs = uniqueEntries.reduce((acc, e) => acc + e.c.compileMs, 0);
  let totalTris = 0;
  for (const base of bases) totalTris += base.mesh.triCount;
  let uniqueTris = 0;
  let totalEstBytes = 0;
  for (const u of uniqueMeshes) {
    uniqueTris += u.mesh.triCount;
    totalEstBytes += estimateMeshBytes(u.mesh);
  }

  const assetBreakdown: ShowcaseAssetStat[] = [];
  const seenKeys = new Set<SurfaceMeshIR>();
  for (const b of bases) {
    const entry = uniqueEntries.find((u) => u.c.mesh === b.mesh)!;
    const shared = seenKeys.has(b.mesh);
    seenKeys.add(b.mesh);
    assetBreakdown.push(statOf(entry.key, entry.c, shared));
  }

  const built: BuiltTownDriveScene = {
    presetId: 'game-town-drive',
    label: '复古小车穿城巡游',
    prepared,
    bases,
    compileMs,
    assetBreakdown,
    uniqueMeshes,
    totalTris,
    uniqueTris,
    totalEstBytes,
    paletteColorCount: palette.paletteColorCount,
    paletteRampCount: palette.paletteRampCount,
    worldRoadZ,
    worldSidewalkZ,
  };

  // Initialize exact rest pose at phase 0
  applyTownDrivePose(prepared, bases, TOWN_DRIVE_YAW_DEG, 0);
  return built;
}

/**
 * Update all instance transforms for fixed camera `yawDeg` and closed-loop `phase01 ∈ [0, 1)`.
 * Returns the hero car's rotated world-space position & velocity tangent (for follow-cam).
 */
export function applyTownDrivePose(
  prepared: PreparedMeshScene,
  bases: readonly TownDriveInstance[],
  yawDeg: number,
  phase01: number,
): { heroWorldPos: [number, number, number]; heroWorldDir: [number, number] } {
  const yawRad = (yawDeg * Math.PI) / 180;
  const heroPose = sampleRingPath(phase01, RING_HERO_LANE_OFFSET, false);

  let heroWorldPos: [number, number, number] = [0, 0, 0];
  let heroWorldDir: [number, number] = [1, 0];

  for (let i = 0; i < bases.length; i++) {
    const b = bases[i]!;
    const inst = prepared.scene.instances[i] as { transform: RigidTransform };

    if (b.role === 'hero') {
      const [wx, wy] = rotateZ(heroPose.x, heroPose.y, yawRad);
      const [wtx, wty] = rotateZ(heroPose.tx, heroPose.ty, yawRad);
      // Car authored nose faces +Y -> yaw = headingRad - pi/2 aligns +Y to tangent.
      const carYaw = heroPose.headingRad - Math.PI * 0.5 + yawRad;
      // Subtle steering body-roll ±2.5° inside curves (outward lean)
      const bodyRoll = (-heroPose.turnCurvature * 2.5 * Math.PI) / 180;
      inst.transform = {
        pos: [wx, wy, b.pos[2]],
        yaw: carYaw,
        pitch: 0,
        roll: bodyRoll,
      };
      heroWorldPos = [wx, wy, b.pos[2] + 6];
      heroWorldDir = [wtx, wty];
    } else if (b.role === 'npc') {
      const off = b.npcPhaseOffset ?? 0;
      const npcPose = sampleRingPath(phase01 + off, RING_NPC_LANE_OFFSET, true);
      const [wx, wy] = rotateZ(npcPose.x, npcPose.y, yawRad);
      // Scooter authored nose faces +X -> yaw = headingRad directly aligns +X to tangent!
      const scooterYaw = npcPose.headingRad + yawRad;
      const leanRoll = (npcPose.turnCurvature * 4.0 * Math.PI) / 180;
      inst.transform = {
        pos: [wx, wy, b.pos[2]],
        yaw: scooterYaw,
        pitch: 0,
        roll: leanRoll,
      };
    } else {
      const [wx, wy] = rotateZ(b.pos[0], b.pos[1], yawRad);
      inst.transform = {
        pos: [wx, wy, b.pos[2]],
        yaw: b.yawOffset + yawRad,
        pitch: 0,
        roll: 0,
        ...(b.scale !== undefined && b.scale !== 1 ? { scale: b.scale } : {}),
      };
    }
  }

  return { heroWorldPos, heroWorldDir };
}

/**
 * Compute float follow-cam `(camOX, camOY)` and integer-snapped `(intOX, intOY)` for
 * rendering the overscanned `(logicalW + 2) × (logicalH + 2)` frame at `density`.
 *
 * Adds a gentle velocity lead-ahead (6 world units) so the road ahead opens comfortably
 * in the direction of travel, while keeping zero shimmer via integer render snap +
 * sub-pixel nearest-neighbor crop at display upscale `scale`.
 */
export function computeFollowCam(
  heroWorldPos: readonly [number, number, number],
  heroWorldDir: readonly [number, number],
  camera: CameraSpec,
  density: number,
  logicalW = TOWN_DRIVE_LOGICAL_W,
  logicalH = TOWN_DRIVE_LOGICAL_H,
): {
  camOX: number;
  camOY: number;
  intOX: number;
  intOY: number;
  renderW: number;
  renderH: number;
  renderOX: number;
  renderOY: number;
  subFracX: number;
  subFracY: number;
} {
  const basis = buildCameraBasis(camera);
  const lead = 6.0;
  const focusWX = (heroWorldPos[0] + heroWorldDir[0] * lead) * density;
  const focusWY = (heroWorldPos[1] + heroWorldDir[1] * lead) * density;
  const focusWZ = SHOWCASE_GROUND_Z + (heroWorldPos[2] - SHOWCASE_GROUND_Z) * density;

  const focusSX = focusWX;
  const focusSY = basis.squash * focusWY - basis.lift * focusWZ;

  // Origin placing focus at exact center of logical (logicalW × logicalH) viewport
  const camOX = logicalW * 0.5 - focusSX;
  const camOY = logicalH * 0.5 - focusSY;
  const intOX = Math.round(camOX);
  const intOY = Math.round(camOY);

  return {
    camOX,
    camOY,
    intOX,
    intOY,
    renderW: logicalW + 2,
    renderH: logicalH + 2,
    // +1px overscan border around logical viewport
    renderOX: intOX + 1,
    renderOY: intOY + 1,
    // Sub-pixel residual inside [-0.5, +0.5]: shift crop window opposite to residual
    // so world point moves smoothly across the upscaled pixel grid!
    subFracX: camOX - intOX,
    subFracY: camOY - intOY,
  };
}

/**
 * Nearest-neighbor upscale `(logicalW+2)×(logicalH+2)` by integer `scale`,
 * then crop exact `(logicalW*scale)×(logicalH*scale)` offset by the sub-pixel residual.
 */
export function upscaleAndSubpixelCrop(
  srcRgba: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  logicalW: number,
  logicalH: number,
  scale: number,
  subFracX: number,
  subFracY: number,
): { width: number; height: number; rgba: Uint8ClampedArray } {
  const outW = logicalW * scale;
  const outH = logicalH * scale;
  const maxOX = srcW * scale - outW;
  const maxOY = srcH * scale - outH;
  const cropX = Math.max(0, Math.min(maxOX, Math.round(scale - subFracX * scale)));
  const cropY = Math.max(0, Math.min(maxOY, Math.round(scale - subFracY * scale)));

  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < outH; y++) {
    const sy = Math.floor((y + cropY) / scale);
    const srcRow = sy * srcW;
    const dstRow = y * outW;
    for (let x = 0; x < outW; x++) {
      const sx = Math.floor((x + cropX) / scale);
      const so = (srcRow + sx) * 4;
      const dO = (dstRow + x) * 4;
      out[dO] = srcRgba[so]!;
      out[dO + 1] = srcRgba[so + 1]!;
      out[dO + 2] = srcRgba[so + 2]!;
      out[dO + 3] = srcRgba[so + 3]!;
    }
  }
  return { width: outW, height: outH, rgba: out };
}

// ---------------------------------------------------------------------------
// 3D Overlap Inspector (for automated tests & scene validation)
// ---------------------------------------------------------------------------

function worldAabbOfInstance(mesh: SurfaceMeshIR, t: RigidTransform): MeshAabb {
  const local = meshLocalAabb(mesh);
  const mat = buildInstanceMatrix(t);
  const cx = mesh.rotationCenter[0];
  const cy = mesh.rotationCenter[1];
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let c = 0; c < 8; c++) {
    const lx = (c & 1) !== 0 ? local.maxX : local.minX;
    const ly = (c & 2) !== 0 ? local.maxY : local.minY;
    const lz = (c & 4) !== 0 ? local.maxZ : local.minZ;
    const w = localToWorldPoint(mat, cx, cy, lx, ly, lz);
    if (w[0] < minX) minX = w[0];
    if (w[1] < minY) minY = w[1];
    if (w[2] < minZ) minZ = w[2];
    if (w[0] > maxX) maxX = w[0];
    if (w[1] > maxY) maxY = w[1];
    if (w[2] > maxZ) maxZ = w[2];
  }
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

function overlaps3d(a: MeshAabb, b: MeshAabb, gap = 0.05): boolean {
  return !(
    a.maxX + gap <= b.minX ||
    b.maxX + gap <= a.minX ||
    a.maxY + gap <= b.minY ||
    b.maxY + gap <= a.minY ||
    a.maxZ + gap <= b.minZ ||
    b.maxZ + gap <= a.minZ
  );
}

export interface TownOverlapReport {
  heroOverlaps: { a: string; b: string; phase01: number }[];
  staticOverlaps: { a: string; b: string }[];
  npcOverlaps: { a: string; b: string; phase01: number }[];
}

export function inspectTownDriveOverlaps(
  scene: BuiltTownDriveScene,
  phaseSamples = 24,
): TownOverlapReport {
  const heroOverlaps: TownOverlapReport['heroOverlaps'] = [];
  const staticOverlaps: TownOverlapReport['staticOverlaps'] = [];
  const npcOverlaps: TownOverlapReport['npcOverlaps'] = [];

  // Check static-vs-static at yaw=0 (exact axis-aligned footprint)
  applyTownDrivePose(scene.prepared, scene.bases, 0, 0);
  const staticIdx = scene.bases
    .map((b, i) => ({ b, i }))
    .filter((x) => x.b.role === 'static');
  const staticBoxes = staticIdx.map((x) =>
    worldAabbOfInstance(x.b.mesh, scene.prepared.scene.instances[x.i]!.transform!),
  );
  for (let i = 0; i < staticIdx.length; i++) {
    for (let j = i + 1; j < staticIdx.length; j++) {
      if (overlaps3d(staticBoxes[i]!, staticBoxes[j]!, 0.02)) {
        staticOverlaps.push({ a: staticIdx[i]!.b.name, b: staticIdx[j]!.b.name });
      }
    }
  }

  // Check dynamic hero & NPCs vs static & each other around full loop (at yaw=0 for tightest AABB)
  for (let pi = 0; pi < phaseSamples; pi++) {
    const phase01 = pi / phaseSamples;
    applyTownDrivePose(scene.prepared, scene.bases, 0, phase01);
    const dynIdx = scene.bases
      .map((b, i) => ({ b, i }))
      .filter((x) => x.b.role === 'hero' || x.b.role === 'npc');
    const dynBoxes = dynIdx.map((x) =>
      worldAabbOfInstance(x.b.mesh, scene.prepared.scene.instances[x.i]!.transform!),
    );
    for (let d = 0; d < dynIdx.length; d++) {
      const db = dynIdx[d]!.b;
      const box = dynBoxes[d]!;
      for (let s = 0; s < staticIdx.length; s++) {
        if (overlaps3d(box, staticBoxes[s]!, 0.02)) {
          const entry = { a: db.name, b: staticIdx[s]!.b.name, phase01 };
          if (db.role === 'hero') heroOverlaps.push(entry);
          else npcOverlaps.push(entry);
        }
      }
      for (let e = d + 1; e < dynIdx.length; e++) {
        if (overlaps3d(box, dynBoxes[e]!, 0.02)) {
          const entry = { a: db.name, b: dynIdx[e]!.b.name, phase01 };
          if (db.role === 'hero' || dynIdx[e]!.b.role === 'hero') heroOverlaps.push(entry);
          else npcOverlaps.push(entry);
        }
      }
    }
  }

  // Restore default camera yaw pose
  applyTownDrivePose(scene.prepared, scene.bases, TOWN_DRIVE_YAW_DEG, 0);
  return { heroOverlaps, staticOverlaps, npcOverlaps };
}

export { DEFAULT_LIGHT_DIR };
