/**
 * Sunlit Corner Café (street-corner) — 11-instance modular 2.5D diorama.
 * Reuses showcase rigid-body orbit, ground plane, palette counting, and framing.
 */


import {
  DEFAULT_LIGHT_DIR,
  buildInstanceMatrix,
  localToWorldPoint,
} from '../../packages/core/src';
import type { AuthoredVolumeIR } from '../../packages/core/src';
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
import { buildCornerCafeBuilding, buildStreetGround } from './ground-and-building';
import { ROAD_TOP_Z, SIDEWALK_TOP_Z, STREET_CORNER_BG } from './palette';
import {
  buildBistroSet,
  buildCafeMenuSign,
  buildCompactCityCar,
  buildCornerStreetLamp,
  buildSidewalkBench,
  buildStreetPostbox,
  buildStreetScooter,
  buildStreetTree,
} from './vehicles-and-props';

export const STREET_CORNER_DEFAULT_WIDTH = 240;
export const STREET_CORNER_DEFAULT_HEIGHT = 160;

export const STREET_CORNER_INSTANCE_NAMES = [
  'street-ground',
  'cafe-building',
  'street-tree',
  'street-postbox',
  'corner-street-lamp',
  'bistro-set',
  'bistro-set-2',
  'cafe-menu-sign',
  'sidewalk-bench',
  'compact-city-car',
  'street-scooter',
] as const;

const SIDEWALK_NAMES = new Set<string>([
  'cafe-building',
  'street-tree',
  'street-postbox',
  'corner-street-lamp',
  'bistro-set',
  'bistro-set-2',
  'cafe-menu-sign',
  'sidewalk-bench',
]);

const ROAD_NAMES = new Set<string>(['compact-city-car', 'street-scooter']);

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
  return (
    separated2d(a, b, gap) ||
    a.maxZ + gap <= b.minZ ||
    b.maxZ + gap <= a.minZ
  );
}

function isCafeBistroPair(a: string, b: string): boolean {
  const cafe = a === 'cafe-building' || b === 'cafe-building';
  const bistro = a === 'bistro-set' || a === 'bistro-set-2' || b === 'bistro-set' || b === 'bistro-set-2';
  return cafe && bistro;
}

export interface StreetCornerOverlapPair {
  a: string;
  b: string;
  overlap2d: boolean;
  overlap3d: boolean;
}

export interface StreetCornerOverlapReport {
  groundPairsIgnored: number;
  checkedPairs: number;
  overlaps2d: StreetCornerOverlapPair[];
  overlaps3d: StreetCornerOverlapPair[];
  cafeBistroAwningClear: boolean;
}

export function inspectStreetCornerOverlaps(
  bases: readonly ShowcaseInstanceBase[],
): StreetCornerOverlapReport {
  const boxes = bases.map((base) => worldAabbOf(base));
  const overlaps2d: StreetCornerOverlapPair[] = [];
  const overlaps3d: StreetCornerOverlapPair[] = [];
  let groundPairsIgnored = 0;
  let checkedPairs = 0;
  let cafeBistroAwningClear = true;
  for (let i = 0; i < bases.length; i++) {
    for (let j = i + 1; j < bases.length; j++) {
      const a = bases[i]!;
      const b = bases[j]!;
      if (a.name === 'street-ground' || b.name === 'street-ground') {
        groundPairsIgnored++;
        continue;
      }
      checkedPairs++;
      const overlap2d = !separated2d(boxes[i]!, boxes[j]!, 0.05);
      const overlap3d = !separated3d(boxes[i]!, boxes[j]!, 0.05);
      const pair = { a: a.name, b: b.name, overlap2d, overlap3d };
      if (overlap2d) overlaps2d.push(pair);
      if (overlap3d) overlaps3d.push(pair);
      if (isCafeBistroPair(a.name, b.name) && overlap3d) cafeBistroAwningClear = false;
    }
  }
  return { groundPairsIgnored, checkedPairs, overlaps2d, overlaps3d, cafeBistroAwningClear };
}

function assertStreetCornerLayout(bases: readonly ShowcaseInstanceBase[]): void {
  const report = inspectStreetCornerOverlaps(bases);
  for (const pair of report.overlaps2d) {
    if (isCafeBistroPair(pair.a, pair.b) && !pair.overlap3d) continue;
    throw new Error(
      `street-corner overlap ${pair.a} vs ${pair.b}` +
        (pair.overlap3d ? ' (3D)' : ' (2D projection)'),
    );
  }
  if (report.overlaps3d.length > 0) {
    const pair = report.overlaps3d[0]!;
    throw new Error(`street-corner 3D overlap ${pair.a} vs ${pair.b}`);
  }
}

function shiftToSceneCenter(bases: ShowcaseInstanceBase[]): void {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const base of bases) {
    const box = worldAabbOf(base);
    if (box.minX < minX) minX = box.minX;
    if (box.minY < minY) minY = box.minY;
    if (box.maxX > maxX) maxX = box.maxX;
    if (box.maxY > maxY) maxY = box.maxY;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  for (const base of bases) {
    base.pos = [base.pos[0] - cx, base.pos[1] - cy, base.pos[2]];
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
): ShowcaseInstanceBase {
  return { id, name, kind: 'sdf', mesh, pos: [x, y, z], yawOffset };
}

/** Place so the mesh authored origin (asset packOffset) lands on (ax, ay) after yawOffset. */
function placeAuthored(
  id: number,
  name: string,
  mesh: SurfaceMeshIR,
  ax: number,
  ay: number,
  z: number,
  yawOffset: number,
): ShowcaseInstanceBase {
  const dx = mesh.packOffset[0] - mesh.rotationCenter[0];
  const dy = mesh.packOffset[1] - mesh.rotationCenter[1];
  const c = Math.cos(yawOffset);
  const s = Math.sin(yawOffset);
  const x = ax - (c * dx - s * dy);
  const y = ay - (s * dx + c * dy);
  return place(id, name, mesh, x, y, z, yawOffset);
}

export function buildStreetCornerScene(
  backgroundHex = STREET_CORNER_BG,
): BuiltShowcaseScene {
  const ground = compileCached('street-ground', buildStreetGround);
  const cafe = compileCached('cafe-building', buildCornerCafeBuilding);
  const tree = compileCached('street-tree', buildStreetTree);
  const postbox = compileCached('street-postbox', buildStreetPostbox);
  const lamp = compileCached('corner-street-lamp', buildCornerStreetLamp);
  const bistro = compileCached('bistro-set', buildBistroSet);
  const menu = compileCached('cafe-menu-sign', buildCafeMenuSign);
  const bench = compileCached('sidewalk-bench', buildSidewalkBench);
  const car = compileCached('compact-city-car', buildCompactCityCar);
  const scooter = compileCached('street-scooter', buildStreetScooter);

  const compileMs =
    ground.compileMs +
    cafe.compileMs +
    tree.compileMs +
    postbox.compileMs +
    lamp.compileMs +
    bistro.compileMs +
    menu.compileMs +
    bench.compileMs +
    car.compileMs +
    scooter.compileMs;

  const groundAabb = meshLocalAabb(ground.mesh);
  const baseZ = SHOWCASE_GROUND_Z - groundAabb.minZ;
  // Mesh positions are asset-space: road/sidewalk tops are minZ + authored surface Z.
  const worldRoadZ = baseZ + groundAabb.minZ + ROAD_TOP_Z;
  const worldSidewalkZ = baseZ + groundAabb.minZ + SIDEWALK_TOP_Z;
  const sit = (mesh: SurfaceMeshIR, surfaceZ: number): number =>
    surfaceZ - meshLocalAabb(mesh).minZ;

  // Authored ground frame: sidewalk X[-44,16] Y[-40,12], roads outside the curb.
  // Cafe AABB is pushed to the back edge so the front strip can hold seating + tree
  // without 3D AABB overlap; lamp/postbox sit on the east strip beside the sign.
  const bases: ShowcaseInstanceBase[] = [
    placeAuthored(1, 'street-ground', ground.mesh, 0, 0, baseZ, 0),
    placeAuthored(2, 'cafe-building', cafe.mesh, -20, -22.7, sit(cafe.mesh, worldSidewalkZ), 0),
    placeAuthored(3, 'street-tree', tree.mesh, 2.0, 4.48, sit(tree.mesh, worldSidewalkZ), 0),
    placeAuthored(4, 'street-postbox', postbox.mesh, 11.7, -20, sit(postbox.mesh, worldSidewalkZ), 0),
    placeAuthored(5, 'corner-street-lamp', lamp.mesh, 12.4, 4.2, sit(lamp.mesh, worldSidewalkZ), 0),
    placeAuthored(6, 'bistro-set', bistro.mesh, -22.2, 4.4, sit(bistro.mesh, worldSidewalkZ), 0),
    placeAuthored(7, 'bistro-set-2', bistro.mesh, -11.2, 4.4, sit(bistro.mesh, worldSidewalkZ), 0),
    placeAuthored(8, 'cafe-menu-sign', menu.mesh, -29.86, 5.2, sit(menu.mesh, worldSidewalkZ), 0),
    placeAuthored(9, 'sidewalk-bench', bench.mesh, -37.6, 4.5, sit(bench.mesh, worldSidewalkZ), 0),
    placeAuthored(10, 'compact-city-car', car.mesh, 30, -6, sit(car.mesh, worldRoadZ), 0),
    placeAuthored(11, 'street-scooter', scooter.mesh, -26, 24, sit(scooter.mesh, worldRoadZ), 0.08),
  ];

  assertStreetCornerLayout(bases);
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
      `street-corner palette overflow: colors=${palette.paletteColorCount} ramps=${palette.paletteRampCount} (limit 255)`,
    );
  }

  const scene: MeshRenderScene = {
    instances: bases.map((base) => ({
      id: base.id,
      mesh: base.mesh,
      transform: showcaseOrbitTransform(base, 0, 0, 0),
    })),
    lightDir: DEFAULT_LIGHT_DIR,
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
    presetId: 'street-corner',
    label: '阳光街角咖啡馆',
    prepared,
    bases,
    compileMs,
    assetBreakdown: [
      statOf('street-ground', ground),
      statOf('cafe-building', cafe),
      statOf('street-tree', tree),
      statOf('street-postbox', postbox),
      statOf('corner-street-lamp', lamp),
      statOf('bistro-set', bistro),
      statOf('bistro-set', bistro, true),
      statOf('cafe-menu-sign', menu),
      statOf('sidewalk-bench', bench),
      statOf('compact-city-car', car),
      statOf('street-scooter', scooter),
    ],
    totalTris,
    uniqueTris,
    totalEstBytes,
    paletteColorCount: palette.paletteColorCount,
    paletteRampCount: palette.paletteRampCount,
    defaultWidth: STREET_CORNER_DEFAULT_WIDTH,
    defaultHeight: STREET_CORNER_DEFAULT_HEIGHT,
  };
}

export function streetCornerContactZs(bases: readonly ShowcaseInstanceBase[]): {
  groundMinZ: number;
  worldRoadZ: number;
  worldSidewalkZ: number;
} {
  const ground = bases.find((base) => base.name === 'street-ground');
  if (!ground) throw new Error('street-corner missing street-ground');
  const groundAabb = meshLocalAabb(ground.mesh);
  const groundMinZ = ground.pos[2] + groundAabb.minZ;
  return {
    groundMinZ,
    worldRoadZ: groundMinZ + ROAD_TOP_Z,
    worldSidewalkZ: groundMinZ + SIDEWALK_TOP_Z,
  };
}

export function streetCornerSurfaceOf(name: string): 'ground' | 'sidewalk' | 'road' {
  if (name === 'street-ground') return 'ground';
  if (SIDEWALK_NAMES.has(name)) return 'sidewalk';
  if (ROAD_NAMES.has(name)) return 'road';
  throw new Error(`unknown street-corner instance ${name}`);
}
