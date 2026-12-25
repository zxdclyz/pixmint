/**
 * Midnight Ramen Izakaya Alley (ramen-alley) — 11-instance modular 2.5D diorama.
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
  type ShowcasePresetId,
} from '../scene-kit';
import { buildAlleyGround, buildRamenShop } from './architecture';
import { ALLEY_TOP_Z, CURB_TOP_Z, RAMEN_ALLEY_BG } from './palette';
import {
  buildAlleyMaple,
  buildDeliveryBike,
  buildLanternPole,
  buildRamenMenuStand,
  buildSakeCrates,
  buildStoolSet,
  buildVendingMachine,
} from './props';

export { RAMEN_ALLEY_BG } from './palette';

export const RAMEN_ALLEY_DEFAULT_WIDTH = 240;
export const RAMEN_ALLEY_DEFAULT_HEIGHT = 160;

export const RAMEN_ALLEY_INSTANCE_NAMES = [
  'alley-ground',
  'ramen-shop',
  'alley-maple',
  'stool-set',
  'stool-set-2',
  'ramen-menu-stand',
  'vending-machine',
  'sake-crates',
  'lantern-pole',
  'lantern-pole-2',
  'delivery-bike',
] as const;

const CURB_NAMES = new Set<string>([
  'ramen-shop',
  'alley-maple',
  'stool-set',
  'stool-set-2',
  'ramen-menu-stand',
  'vending-machine',
  'sake-crates',
  'lantern-pole',
]);

const ALLEY_NAMES = new Set<string>(['lantern-pole-2', 'delivery-bike']);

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

export interface RamenAlleyOverlapPair {
  a: string;
  b: string;
  overlap2d: boolean;
  overlap3d: boolean;
}

export interface RamenAlleyOverlapReport {
  groundPairsIgnored: number;
  checkedPairs: number;
  overlaps2d: RamenAlleyOverlapPair[];
  overlaps3d: RamenAlleyOverlapPair[];
}

export function inspectRamenAlleyOverlaps(
  bases: readonly ShowcaseInstanceBase[],
): RamenAlleyOverlapReport {
  const boxes = bases.map((base) => worldAabbOf(base));
  const overlaps2d: RamenAlleyOverlapPair[] = [];
  const overlaps3d: RamenAlleyOverlapPair[] = [];
  let groundPairsIgnored = 0;
  let checkedPairs = 0;
  for (let i = 0; i < bases.length; i++) {
    for (let j = i + 1; j < bases.length; j++) {
      const a = bases[i]!;
      const b = bases[j]!;
      if (a.name === 'alley-ground' || b.name === 'alley-ground') {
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

function assertRamenAlleyLayout(bases: readonly ShowcaseInstanceBase[]): void {
  const report = inspectRamenAlleyOverlaps(bases);
  if (report.overlaps2d.length > 0) {
    const pair = report.overlaps2d[0]!;
    throw new Error(
      `ramen-alley overlap ${pair.a} vs ${pair.b}` +
        (pair.overlap3d ? ' (3D)' : ' (2D projection)'),
    );
  }
  if (report.overlaps3d.length > 0) {
    const pair = report.overlaps3d[0]!;
    throw new Error(`ramen-alley 3D overlap ${pair.a} vs ${pair.b}`);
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

export function buildRamenAlleyScene(
  backgroundHex = RAMEN_ALLEY_BG,
): BuiltShowcaseScene {
  const ground = compileCached('alley-ground', buildAlleyGround);
  const shop = compileCached('ramen-shop', buildRamenShop);
  const maple = compileCached('alley-maple', buildAlleyMaple);
  const stools = compileCached('stool-set', buildStoolSet);
  const menu = compileCached('ramen-menu-stand', buildRamenMenuStand);
  const vending = compileCached('vending-machine', buildVendingMachine);
  const crates = compileCached('sake-crates', buildSakeCrates);
  const lantern = compileCached('lantern-pole', buildLanternPole);
  const bike = compileCached('delivery-bike', buildDeliveryBike);

  const compileMs =
    ground.compileMs +
    shop.compileMs +
    maple.compileMs +
    stools.compileMs +
    menu.compileMs +
    vending.compileMs +
    crates.compileMs +
    lantern.compileMs +
    bike.compileMs;

  const groundAabb = meshLocalAabb(ground.mesh);
  const baseZ = SHOWCASE_GROUND_Z - groundAabb.minZ;
  const worldAlleyZ = baseZ + groundAabb.minZ + ALLEY_TOP_Z;
  const worldCurbZ = baseZ + groundAabb.minZ + CURB_TOP_Z;
  const sit = (mesh: SurfaceMeshIR, surfaceZ: number): number =>
    surfaceZ - meshLocalAabb(mesh).minZ;

  // Authored ground frame: X[-42,42] Y[-38,38], raised stone curb X[-42,18] Y[-38,10].
  // All 10 props sit cleanly with zero 2D and zero 3D AABB overlaps.
  const bases: ShowcaseInstanceBase[] = [
    placeAuthored(1, 'alley-ground', ground.mesh, 0, 0, baseZ, 0),
    placeAuthored(2, 'ramen-shop', shop.mesh, -20.5, -22.5, sit(shop.mesh, worldCurbZ), 0),
    placeAuthored(3, 'alley-maple', maple.mesh, -34.0, 2.5, sit(maple.mesh, worldCurbZ), 0.15),
    placeAuthored(4, 'stool-set', stools.mesh, -22.5, -5.5, sit(stools.mesh, worldCurbZ), 0),
    placeAuthored(5, 'stool-set-2', stools.mesh, -12.5, -5.5, sit(stools.mesh, worldCurbZ), 0),
    placeAuthored(6, 'ramen-menu-stand', menu.mesh, -21.0, 4.5, sit(menu.mesh, worldCurbZ), 0.12),
    placeAuthored(7, 'vending-machine', vending.mesh, 10.5, -14.0, sit(vending.mesh, worldCurbZ), 0),
    placeAuthored(8, 'sake-crates', crates.mesh, 9.0, -26.5, sit(crates.mesh, worldCurbZ), 0.08),
    placeAuthored(9, 'lantern-pole', lantern.mesh, 14.0, 4.0, sit(lantern.mesh, worldCurbZ), 0),
    placeAuthored(10, 'lantern-pole-2', lantern.mesh, -33.0, 26.0, sit(lantern.mesh, worldAlleyZ), Math.PI * 0.5),
    placeAuthored(11, 'delivery-bike', bike.mesh, -6.0, 23.0, sit(bike.mesh, worldAlleyZ), 0.22),
  ];

  assertRamenAlleyLayout(bases);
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
      `ramen-alley palette overflow: colors=${palette.paletteColorCount} ramps=${palette.paletteRampCount} (limit 255)`,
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
    presetId: 'ramen-alley' as ShowcasePresetId,
    label: '深夜拉面屋台',
    prepared,
    bases,
    compileMs,
    assetBreakdown: [
      statOf('alley-ground', ground),
      statOf('ramen-shop', shop),
      statOf('alley-maple', maple),
      statOf('stool-set', stools),
      statOf('stool-set', stools, true),
      statOf('ramen-menu-stand', menu),
      statOf('vending-machine', vending),
      statOf('sake-crates', crates),
      statOf('lantern-pole', lantern),
      statOf('lantern-pole', lantern, true),
      statOf('delivery-bike', bike),
    ],
    totalTris,
    uniqueTris,
    totalEstBytes,
    paletteColorCount: palette.paletteColorCount,
    paletteRampCount: palette.paletteRampCount,
    defaultWidth: RAMEN_ALLEY_DEFAULT_WIDTH,
    defaultHeight: RAMEN_ALLEY_DEFAULT_HEIGHT,
  };
}

export function ramenAlleyContactZs(bases: readonly ShowcaseInstanceBase[]): {
  groundMinZ: number;
  worldAlleyZ: number;
  worldCurbZ: number;
} {
  const ground = bases.find((base) => base.name === 'alley-ground');
  if (!ground) throw new Error('ramen-alley missing alley-ground');
  const groundAabb = meshLocalAabb(ground.mesh);
  const groundMinZ = ground.pos[2] + groundAabb.minZ;
  return {
    groundMinZ,
    worldAlleyZ: groundMinZ + ALLEY_TOP_Z,
    worldCurbZ: groundMinZ + CURB_TOP_Z,
  };
}

export function ramenAlleySurfaceOf(name: string): 'ground' | 'curb' | 'alley' {
  if (name === 'alley-ground') return 'ground';
  if (CURB_NAMES.has(name)) return 'curb';
  if (ALLEY_NAMES.has(name)) return 'alley';
  throw new Error(`unknown ramen-alley instance ${name}`);
}
