/**
 * Sun-Dial Belltower Plaza (sundial-plaza) — 14-instance modular 2.5D diorama.
 *
 * Designed for a FIXED 44° bird's-eye camera (orthoCamera(44)) with a smooth
 * 24h dynamic sun sweep (dawn 07:00 -> noon 12:00 -> sunset 18:00 -> noon -> dawn)
 * showcasing exact 1-ray BVH shadows, 4-tier Oklab shading, and 1px zero-flicker discipline.
 */


import {
  buildInstanceMatrix,
  localToWorldPoint,
  normalizeVec3,
} from '../../packages/core/src';
import type { AuthoredVolumeIR, Vec3 } from '../../packages/core/src';
import { compileSurfaceMeshFromVolume } from '../../packages/core/src';
import { prepareScene } from '../../packages/core/src';
import type { MeshRenderScene, SurfaceMeshIR } from '../../packages/core/src';
import {
  SHOWCASE_GROUND_Z,
  countPalette,
  estimateMeshBytes,
  meshLocalAabb,
  patchFramingVol,
  showcaseOrbitTransform,
  type BuiltShowcaseScene,
  type MeshAabb,
  type ShowcaseAssetStat,
  type ShowcaseInstanceBase,
} from '../scene-kit';
import { buildArchedColonnade, buildBelltower, buildPlazaTerraces } from './architecture';
import {
  LOWER_TOP_Z,
  SUNDIAL_CENTER_X,
  SUNDIAL_CENTER_Y,
  SUNDIAL_PLAZA_BG,
  UPPER_TOP_Z,
} from './palette';
import {
  buildCypressTree,
  buildMarketStall,
  buildPlazaBench,
  buildPlazaFountain,
  buildTerracottaPlanter,
  buildTimberPergola,
} from './props';

export { SUNDIAL_PLAZA_BG } from './palette';

export const SUNDIAL_PLAZA_DEFAULT_WIDTH = 260;
export const SUNDIAL_PLAZA_DEFAULT_HEIGHT = 200;

export const SUNDIAL_PLAZA_INSTANCE_NAMES = [
  'plaza-terraces',
  'belltower',
  'arched-colonnade',
  'timber-pergola',
  'plaza-fountain',
  'cypress-tree-1',
  'cypress-tree-2',
  'cypress-tree-3',
  'market-stall',
  'terracotta-planter-1',
  'terracotta-planter-2',
  'terracotta-planter-3',
  'terracotta-planter-4',
  'plaza-bench-1',
  'plaza-bench-2',
] as const;

const UPPER_NAMES = new Set<string>([
  'belltower',
  'arched-colonnade',
  'cypress-tree-1',
  'cypress-tree-2',
  'terracotta-planter-1',
  'terracotta-planter-2',
]);

const LOWER_NAMES = new Set<string>([
  'timber-pergola',
  'plaza-fountain',
  'cypress-tree-3',
  'market-stall',
  'terracotta-planter-3',
  'terracotta-planter-4',
  'plaza-bench-1',
  'plaza-bench-2',
]);

// ---------------------------------------------------------------------------
// Sun-Sweep Choreography Helpers (Seamless Ping-Pong Loop)
// ---------------------------------------------------------------------------

export interface SunState {
  /** Progress along dawn (0) -> noon (0.5) -> sunset (1). */
  u: number;
  /** Time of day in decimal hours (7.0 = 07:00 .. 18.0 = 18:00). */
  hour: number;
  /** Formatted HH:MM label for pixel HUD. */
  timeLabel: string;
  /** Sun elevation in degrees. */
  elevDeg: number;
  /** Sun azimuth in degrees (-115° east -> -15° noon -> +85° west). */
  azDeg: number;
  /** Normalized world vector pointing TOWARD the sun. */
  lightDir: Vec3;
}

/**
 * Convert spherical sun angles (elevation above horizon, azimuth in X/Y plane)
 * into a normalized lightDir pointing TOWARD the sun.
 *   az = -115° -> back-left (dawn, casts long shadow +X/+Y across plaza)
 *   az = -15°  -> slightly front-left (noon, overhead lighting)
 *   az = +85°  -> right (sunset, casts long shadow -X across terrace & colonnade)
 */
export function sunDirectionFromAngles(elevDeg: number, azDeg: number): Vec3 {
  const el = (elevDeg * Math.PI) / 180;
  const az = (azDeg * Math.PI) / 180;
  const cosEl = Math.cos(el);
  return normalizeVec3([cosEl * Math.sin(az), cosEl * Math.cos(az), Math.sin(el)]);
}

/**
 * Evaluate the smooth ping-pong sun state at loop phase01 in [0, 1).
 * Uses u = 0.5 - 0.5 * cos(2π * phase01) so shadows ease smoothly at dawn & sunset
 * and loop seamlessly with zero jerk or pop.
 *
 * Elevations sweep 28° (low golden dawn/sunset) -> 68° (high Mediterranean noon) -> 28°:
 * keeping the entire belltower shadow sweeping crisply onto the virtual ground within
 * a tight ~1260–1320px (5x) PR frame at D=1.5!
 */
export function evaluateSunState(phase01: number): SunState {
  const u = 0.5 - 0.5 * Math.cos(Math.PI * 2 * phase01);
  // Smooth arch elevation: 28° at dawn/sunset (u=0,1), 68° at noon (u=0.5)
  const elevDeg = 28.0 + 40.0 * Math.sin(Math.PI * u);
  // Monotonic azimuth arc: -115° (east dawn) -> -15° (noon) -> +85° (west sunset)
  const azDeg = -115.0 + 200.0 * u;
  // Piecewise-linear clock hitting exact 07:00 (u=0), 12:00 (u=0.5), 18:00 (u=1)
  const hour = u <= 0.5 ? 7.0 + 10.0 * u : 12.0 + 12.0 * (u - 0.5);
  const hh = Math.floor(hour);
  const mm = Math.min(59, Math.round((hour - hh) * 60));
  const timeLabel = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  return {
    u,
    hour,
    timeLabel,
    elevDeg,
    azDeg,
    lightDir: sunDirectionFromAngles(elevDeg, azDeg),
  };
}

/** Dramatic golden-afternoon hero light (~15:30, long sculpted diagonal shadows across arches & sundial). */
export const SUNDIAL_HERO_PHASE = 0.36; // u ≈ 0.82 -> ~16:00 golden afternoon
export const SUNDIAL_HERO_LIGHT_DIR: Vec3 = sunDirectionFromAngles(36.0, 52.0);

// ---------------------------------------------------------------------------
// Mesh Caching, Overlap Checks & Scene Builder
// ---------------------------------------------------------------------------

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

function worldAabbOf(base: ShowcaseInstanceBase): MeshAabb {
  const local = meshLocalAabb(base.mesh);
  const mat = buildInstanceMatrix(showcaseOrbitTransform(base, 0, 0, 0));
  const cx = base.mesh.rotationCenter[0];
  const cy = base.mesh.rotationCenter[1];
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

function separated2d(a: MeshAabb, b: MeshAabb, gap: number): boolean {
  return (
    a.maxX + gap <= b.minX ||
    b.maxX + gap <= a.minX ||
    a.maxY + gap <= b.minY ||
    b.maxY + gap <= a.minY
  );
}

function separated3d(a: MeshAabb, b: MeshAabb, gap: number): boolean {
  return separated2d(a, b, gap) || a.maxZ + gap <= b.minZ || b.maxZ + gap <= a.minZ;
}

export interface SundialOverlapPair {
  a: string;
  b: string;
  overlap2d: boolean;
  overlap3d: boolean;
}

export interface SundialOverlapReport {
  groundPairsIgnored: number;
  checkedPairs: number;
  overlaps2d: SundialOverlapPair[];
  overlaps3d: SundialOverlapPair[];
}

export function inspectSundialPlazaOverlaps(
  bases: readonly ShowcaseInstanceBase[],
): SundialOverlapReport {
  const boxes = bases.map((base) => worldAabbOf(base));
  const overlaps2d: SundialOverlapPair[] = [];
  const overlaps3d: SundialOverlapPair[] = [];
  let groundPairsIgnored = 0;
  let checkedPairs = 0;
  for (let i = 0; i < bases.length; i++) {
    for (let j = i + 1; j < bases.length; j++) {
      const a = bases[i]!;
      const b = bases[j]!;
      if (a.name === 'plaza-terraces' || b.name === 'plaza-terraces') {
        groundPairsIgnored++;
        continue;
      }
      checkedPairs++;
      const overlap2d = !separated2d(boxes[i]!, boxes[j]!, 0.05);
      const overlap3d = !separated3d(boxes[i]!, boxes[j]!, 0.05);
      const pair = { a: a.name, b: b.name, overlap2d, overlap3d };
      if (overlap2d) overlaps2d.push(pair);
      if (overlap3d) overlaps3d.push(pair);
    }
  }
  return { groundPairsIgnored, checkedPairs, overlaps2d, overlaps3d };
}

function assertSundialLayout(bases: readonly ShowcaseInstanceBase[]): void {
  const report = inspectSundialPlazaOverlaps(bases);
  if (report.overlaps3d.length > 0) {
    const p = report.overlaps3d[0]!;
    throw new Error(`sundial-plaza 3D overlap: ${p.a} vs ${p.b}`);
  }
  if (report.overlaps2d.length > 0) {
    const p = report.overlaps2d[0]!;
    throw new Error(`sundial-plaza 2D overlap: ${p.a} vs ${p.b}`);
  }
}

function place(
  id: number,
  name: string,
  mesh: SurfaceMeshIR,
  x: number,
  y: number,
  z: number,
  yawOffset: number,
  scale?: number,
): ShowcaseInstanceBase {
  return scale !== undefined && scale !== 1
    ? { id, name, kind: 'sdf', mesh, pos: [x, y, z], yawOffset, scale }
    : { id, name, kind: 'sdf', mesh, pos: [x, y, z], yawOffset };
}

function placeAuthored(
  id: number,
  name: string,
  mesh: SurfaceMeshIR,
  ax: number,
  ay: number,
  z: number,
  yawOffset: number,
  scale = 1,
): ShowcaseInstanceBase {
  const dx = (mesh.packOffset[0] - mesh.rotationCenter[0]) * scale;
  const dy = (mesh.packOffset[1] - mesh.rotationCenter[1]) * scale;
  const c = Math.cos(yawOffset);
  const s = Math.sin(yawOffset);
  const x = ax - (c * dx - s * dy);
  const y = ay - (s * dx + c * dy);
  return place(id, name, mesh, x, y, z, yawOffset, scale);
}

function shiftToSceneCenter(bases: ShowcaseInstanceBase[]): void {
  const ground = bases.find((b) => b.name === 'plaza-terraces');
  if (!ground) return;
  const box = worldAabbOf(ground);
  const cx = (box.minX + box.maxX) * 0.5;
  const cy = (box.minY + box.maxY) * 0.5;
  for (const base of bases) {
    base.pos = [base.pos[0] - cx, base.pos[1] - cy, base.pos[2]];
  }
}

export function buildSundialPlazaScene(
  backgroundHex = SUNDIAL_PLAZA_BG,
): BuiltShowcaseScene {
  const terraces = compileCached('plaza-terraces', buildPlazaTerraces);
  const belltower = compileCached('belltower', buildBelltower);
  const colonnade = compileCached('arched-colonnade', buildArchedColonnade);
  const pergola = compileCached('timber-pergola', buildTimberPergola);
  const fountain = compileCached('plaza-fountain', buildPlazaFountain);
  const cypress = compileCached('cypress-tree', buildCypressTree);
  const stall = compileCached('market-stall', buildMarketStall);
  const planter = compileCached('terracotta-planter', buildTerracottaPlanter);
  const bench = compileCached('plaza-bench', buildPlazaBench);

  const compileMs =
    terraces.compileMs +
    belltower.compileMs +
    colonnade.compileMs +
    pergola.compileMs +
    fountain.compileMs +
    cypress.compileMs +
    stall.compileMs +
    planter.compileMs +
    bench.compileMs;

  const groundAabb = meshLocalAabb(terraces.mesh);
  const baseZ = SHOWCASE_GROUND_Z - groundAabb.minZ;
  const worldLowerZ = baseZ + groundAabb.minZ + LOWER_TOP_Z;
  const worldUpperZ = baseZ + groundAabb.minZ + UPPER_TOP_Z;
  const sit = (mesh: SurfaceMeshIR, surfaceZ: number, scale = 1): number =>
    surfaceZ - scale * meshLocalAabb(mesh).minZ;

  // Carefully balanced Mediterranean piazza layout (ZERO 2D/3D overlaps):
  // - Upper terrace (Y in [-40, -10], Z=10): belltower centered-left, 4-bay colonnade right, 2 cypresses left, 2 urns flanking stairs
  // - Lower courtyard (Y in [-10, 40], Z=2): central octagonal fountain inside sunburst mosaic,
  //   open zebra-shadow pergola left, blue/cream market stall right, 1 cypress far right, 2 urns flanking stairs, 2 front benches
  const bases: ShowcaseInstanceBase[] = [
    placeAuthored(1, 'plaza-terraces', terraces.mesh, 0, 0, baseZ, 0),
    placeAuthored(2, 'belltower', belltower.mesh, 1.0, -25.0, sit(belltower.mesh, worldUpperZ), 0),
    placeAuthored(3, 'arched-colonnade', colonnade.mesh, 26.0, -25.0, sit(colonnade.mesh, worldUpperZ), 0),
    placeAuthored(4, 'timber-pergola', pergola.mesh, -27.5, 13.0, sit(pergola.mesh, worldLowerZ), 0),
    placeAuthored(5, 'plaza-fountain', fountain.mesh, SUNDIAL_CENTER_X, SUNDIAL_CENTER_Y, sit(fountain.mesh, worldLowerZ), 0),
    placeAuthored(6, 'cypress-tree-1', cypress.mesh, -21.0, -25.0, sit(cypress.mesh, worldUpperZ, 1.05), 0.0, 1.05),
    placeAuthored(7, 'cypress-tree-2', cypress.mesh, -34.0, -22.0, sit(cypress.mesh, worldUpperZ, 0.85), 1.1, 0.85),
    placeAuthored(8, 'cypress-tree-3', cypress.mesh, 36.0, -2.5, sit(cypress.mesh, worldLowerZ, 0.95), 2.2, 0.95),
    placeAuthored(9, 'market-stall', stall.mesh, 29.0, 16.0, sit(stall.mesh, worldLowerZ), -0.45),
    placeAuthored(10, 'terracotta-planter-1', planter.mesh, -13.0, -14.8, sit(planter.mesh, worldUpperZ), 0.2),
    placeAuthored(11, 'terracotta-planter-2', planter.mesh, 13.0, -14.8, sit(planter.mesh, worldUpperZ), 1.5),
    placeAuthored(12, 'terracotta-planter-3', planter.mesh, -12.5, 3.5, sit(planter.mesh, worldLowerZ), 2.4),
    placeAuthored(13, 'terracotta-planter-4', planter.mesh, 12.5, 3.5, sit(planter.mesh, worldLowerZ), 0.8),
    placeAuthored(14, 'plaza-bench-1', bench.mesh, -14.0, 32.5, sit(bench.mesh, worldLowerZ), 0.25),
    placeAuthored(15, 'plaza-bench-2', bench.mesh, 18.0, 32.5, sit(bench.mesh, worldLowerZ), -0.25),
  ];

  assertSundialLayout(bases);
  shiftToSceneCenter(bases);

  const uniqueMeshes: SurfaceMeshIR[] = [];
  const seen = new Set<SurfaceMeshIR>();
  for (const base of bases) {
    if (!seen.has(base.mesh)) {
      seen.add(base.mesh);
      uniqueMeshes.push(base.mesh);
    }
  }
  const palette = countPalette(uniqueMeshes, backgroundHex);
  if (palette.paletteColorCount > 255 || palette.paletteRampCount > 255) {
    throw new Error(
      `sundial-plaza palette overflow: colors=${palette.paletteColorCount} ramps=${palette.paletteRampCount} (limit 255)`,
    );
  }

  const scene: MeshRenderScene = {
    instances: bases.map((base) => ({
      id: base.id,
      mesh: base.mesh,
      transform: showcaseOrbitTransform(base, 0, 0, 0),
    })),
    lightDir: SUNDIAL_HERO_LIGHT_DIR,
    backgroundHex,
  };
  const prepared = prepareScene(scene);
  patchFramingVol(prepared, bases);

  let totalTris = 0;
  for (const base of bases) totalTris += base.mesh.triCount;
  let uniqueTris = 0;
  let totalEstBytes = 0;
  for (const mesh of uniqueMeshes) {
    uniqueTris += mesh.triCount;
    totalEstBytes += estimateMeshBytes(mesh);
  }

  return {
    presetId: 'sundial-plaza' as never,
    label: '地中海日晷钟楼广场',
    prepared,
    bases,
    compileMs,
    assetBreakdown: [
      statOf('plaza-terraces', terraces),
      statOf('belltower', belltower),
      statOf('arched-colonnade', colonnade),
      statOf('timber-pergola', pergola),
      statOf('plaza-fountain', fountain),
      statOf('cypress-tree', cypress),
      statOf('cypress-tree', cypress, true),
      statOf('cypress-tree', cypress, true),
      statOf('market-stall', stall),
      statOf('terracotta-planter', planter),
      statOf('terracotta-planter', planter, true),
      statOf('terracotta-planter', planter, true),
      statOf('terracotta-planter', planter, true),
      statOf('plaza-bench', bench),
      statOf('plaza-bench', bench, true),
    ],
    totalTris,
    uniqueTris,
    totalEstBytes,
    paletteColorCount: palette.paletteColorCount,
    paletteRampCount: palette.paletteRampCount,
    defaultWidth: SUNDIAL_PLAZA_DEFAULT_WIDTH,
    defaultHeight: SUNDIAL_PLAZA_DEFAULT_HEIGHT,
  };
}

export function sundialPlazaContactZs(bases: readonly ShowcaseInstanceBase[]): {
  groundMinZ: number;
  worldLowerZ: number;
  worldUpperZ: number;
} {
  const ground = bases.find((base) => base.name === 'plaza-terraces');
  if (!ground) throw new Error('sundial-plaza missing plaza-terraces');
  const groundAabb = meshLocalAabb(ground.mesh);
  const groundMinZ = ground.pos[2] + groundAabb.minZ;
  return {
    groundMinZ,
    worldLowerZ: groundMinZ + LOWER_TOP_Z,
    worldUpperZ: groundMinZ + UPPER_TOP_Z,
  };
}

export function sundialPlazaSurfaceOf(name: string): 'ground' | 'lower' | 'upper' {
  if (name === 'plaza-terraces') return 'ground';
  if (UPPER_NAMES.has(name)) return 'upper';
  if (LOWER_NAMES.has(name)) return 'lower';
  throw new Error(`unknown sundial-plaza instance ${name}`);
}
