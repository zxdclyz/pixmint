/**
 * Cliffside Lighthouse Cove (lighthouse-cove) — 10-instance modular daylight coastal diorama.
 * Includes animated pose export (`applyLighthouseCovePose`) for seamless water bob & sway loops.
 */


import {
  DEFAULT_LIGHT_DIR,
  buildInstanceMatrix,
  localToWorldPoint,
} from '../../packages/core/src';
import type { AuthoredVolumeIR, RigidTransform } from '../../packages/core/src';
import { compileSurfaceMeshFromVolume } from '../../packages/core/src';
import { prepareScene } from '../../packages/core/src';
import type { MeshRenderScene, PreparedMeshScene, SurfaceMeshIR } from '../../packages/core/src';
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
import {
  buildBeachedSkiff,
  buildCoastalPine,
  buildFishingBoat,
  buildHarborBuoy,
  buildPierCrates,
  buildWoodenPier,
} from './maritime-props';
import {
  BEACH_TOP_Z,
  CLIFF_TOP_Z,
  LIGHTHOUSE_COVE_BG,
  PIER_TOP_Z,
  WATER_TOP_Z,
} from './palette';
import {
  buildCoveTerrain,
  buildKeeperCottage,
  buildLighthouseTower,
} from './terrain-and-buildings';

export { LIGHTHOUSE_COVE_BG };

export const LIGHTHOUSE_COVE_DEFAULT_WIDTH = 240;
export const LIGHTHOUSE_COVE_DEFAULT_HEIGHT = 160;

export const LIGHTHOUSE_COVE_INSTANCE_NAMES = [
  'cove-terrain',
  'lighthouse-tower',
  'keeper-cottage',
  'coastal-pine',
  'coastal-pine-2',
  'wooden-pier',
  'pier-crates',
  'beached-skiff',
  'fishing-boat',
  'harbor-buoy',
] as const;

const CLIFF_NAMES = new Set<string>([
  'lighthouse-tower',
  'keeper-cottage',
  'coastal-pine',
  'coastal-pine-2',
]);
const BEACH_NAMES = new Set<string>(['pier-crates', 'beached-skiff']);
const WATER_NAMES = new Set<string>(['wooden-pier', 'fishing-boat', 'harbor-buoy']);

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

export interface LighthouseCoveOverlapPair {
  a: string;
  b: string;
  overlap2d: boolean;
  overlap3d: boolean;
}

export interface LighthouseCoveOverlapReport {
  terrainPairsIgnored: number;
  checkedPairs: number;
  overlaps2d: LighthouseCoveOverlapPair[];
  overlaps3d: LighthouseCoveOverlapPair[];
}

export function inspectLighthouseCoveOverlaps(
  bases: readonly ShowcaseInstanceBase[],
): LighthouseCoveOverlapReport {
  const boxes = bases.map((base) => worldAabbOf(base));
  const overlaps2d: LighthouseCoveOverlapPair[] = [];
  const overlaps3d: LighthouseCoveOverlapPair[] = [];
  let terrainPairsIgnored = 0;
  let checkedPairs = 0;
  for (let i = 0; i < bases.length; i++) {
    for (let j = i + 1; j < bases.length; j++) {
      const a = bases[i]!;
      const b = bases[j]!;
      if (a.name === 'cove-terrain' || b.name === 'cove-terrain') {
        terrainPairsIgnored++;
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
  return { terrainPairsIgnored, checkedPairs, overlaps2d, overlaps3d };
}

function assertLighthouseCoveLayout(bases: readonly ShowcaseInstanceBase[]): void {
  const report = inspectLighthouseCoveOverlaps(bases);
  if (report.overlaps3d.length > 0) {
    const p = report.overlaps3d[0]!;
    throw new Error(`lighthouse-cove 3D overlap ${p.a} vs ${p.b}`);
  }
  if (report.overlaps2d.length > 0) {
    const p = report.overlaps2d[0]!;
    throw new Error(`lighthouse-cove 2D overlap ${p.a} vs ${p.b}`);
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
  scale?: number,
): ShowcaseInstanceBase {
  return {
    id,
    name,
    kind: 'sdf',
    mesh,
    pos: [x, y, z],
    yawOffset,
    ...(scale !== undefined ? { scale } : {}),
  };
}

/** Place so the mesh authored origin (asset packOffset) lands on (ax, ay) after yawOffset & scale. */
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
  return place(id, name, mesh, x, y, z, yawOffset, scale !== 1 ? scale : undefined);
}

// ---------------------------------------------------------------------------
// Animated Pose Helpers (Composed BEFORE scene yaw orbit R_cam)
// ---------------------------------------------------------------------------

type Mat3 = [number, number, number, number, number, number, number, number, number];

function mulMat3(a: Mat3, b: Mat3): Mat3 {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

function rotX(pitch: number): Mat3 {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}

function rotY(roll: number): Mat3 {
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
}

function rotZ(yaw: number): Mat3 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

function applyMat3(m: Mat3, p: readonly [number, number, number]): [number, number, number] {
  return [
    m[0] * p[0] + m[1] * p[1] + m[2] * p[2],
    m[3] * p[0] + m[4] * p[1] + m[5] * p[2],
    m[6] * p[0] + m[7] * p[1] + m[8] * p[2],
  ];
}

function eulerZxyFromMatrix(m: Mat3): { yaw: number; pitch: number; roll: number } {
  const sp = Math.max(-1, Math.min(1, m[7]));
  const pitch = Math.asin(sp);
  const cp = Math.cos(pitch);
  if (Math.abs(cp) > 1e-8) {
    return {
      yaw: Math.atan2(-m[1], m[4]),
      pitch,
      roll: Math.atan2(-m[6], m[8]),
    };
  }
  return { yaw: Math.atan2(m[3], m[0]), pitch, roll: 0 };
}

function animatedOrbitTransform(
  base: ShowcaseInstanceBase,
  yawDeg: number,
  dz: number,
  localPitchRad: number,
  localRollRad: number,
): RigidTransform {
  const rCam = rotZ((yawDeg * Math.PI) / 180);
  // Compose local boat/buoy bob + pitch/roll BEFORE scene yaw orbit R_cam.
  const rLocal = mulMat3(rotZ(base.yawOffset), mulMat3(rotX(localPitchRad), rotY(localRollRad)));
  const rInst = mulMat3(rCam, rLocal);
  const euler = eulerZxyFromMatrix(rInst);
  const localPos: [number, number, number] = [base.pos[0], base.pos[1], base.pos[2] + dz];
  const transform: RigidTransform = {
    pos: applyMat3(rCam, localPos),
    yaw: euler.yaw,
    pitch: euler.pitch,
    roll: euler.roll,
  };
  if (base.scale !== undefined && base.scale !== 1) transform.scale = base.scale;
  return transform;
}

/**
 * Seamless looping water pose for the lighthouse cove.
 * `phase01` in [0, 1): fishing-boat & harbor-buoy bob and gently sway BEFORE scene yaw orbit.
 * Static instances always match `applyShowcaseOrbit(prepared, bases, yawDeg, 0, 0)`.
 */
export function applyLighthouseCovePose(
  prepared: PreparedMeshScene,
  bases: readonly ShowcaseInstanceBase[],
  yawDeg: number,
  phase01: number,
): void {
  const tau = Math.PI * 2;
  const deg = Math.PI / 180;
  const instances = prepared.scene.instances as Array<{ id: number; mesh: SurfaceMeshIR; transform: RigidTransform }>;
  if (instances.length !== bases.length) {
    throw new Error(`prepared instance count ${instances.length} != showcase bases ${bases.length}`);
  }
  for (let i = 0; i < bases.length; i++) {
    const inst = instances[i]!;
    const base = bases[i]!;
    if (inst.id !== base.id || inst.mesh !== base.mesh) {
      throw new Error(`prepared instance ${i} drifted from showcase base`);
    }
    let transform: RigidTransform;
    if (base.name === 'fishing-boat') {
      const dz = 0.55 * Math.sin(phase01 * tau);
      const pitch = 1.6 * deg * Math.sin((phase01 + 0.15) * tau);
      const roll = 1.8 * deg * Math.cos(phase01 * tau);
      transform = animatedOrbitTransform(base, yawDeg, dz, pitch, roll);
    } else if (base.name === 'harbor-buoy') {
      const dz = 0.45 * Math.sin((phase01 + 0.3) * tau);
      const pitch = 2.0 * deg * Math.cos((phase01 + 0.3) * tau);
      const roll = 1.8 * deg * Math.sin((phase01 + 0.55) * tau);
      transform = animatedOrbitTransform(base, yawDeg, dz, pitch, roll);
    } else {
      transform = showcaseOrbitTransform(base, yawDeg, 0, 0);
    }
    inst.transform = transform;
  }
}

// ---------------------------------------------------------------------------
// Scene Builder & Contact Elevation Helpers
// ---------------------------------------------------------------------------

export function buildLighthouseCoveScene(
  backgroundHex = LIGHTHOUSE_COVE_BG,
): BuiltShowcaseScene {
  const terrain = compileCached('cove-terrain', buildCoveTerrain);
  const lighthouse = compileCached('lighthouse-tower', buildLighthouseTower);
  const cottage = compileCached('keeper-cottage', buildKeeperCottage);
  const pine = compileCached('coastal-pine', buildCoastalPine);
  const pier = compileCached('wooden-pier', buildWoodenPier);
  const crates = compileCached('pier-crates', buildPierCrates);
  const skiff = compileCached('beached-skiff', buildBeachedSkiff);
  const boat = compileCached('fishing-boat', buildFishingBoat);
  const buoy = compileCached('harbor-buoy', buildHarborBuoy);

  const compileMs =
    terrain.compileMs +
    lighthouse.compileMs +
    cottage.compileMs +
    pine.compileMs +
    pier.compileMs +
    crates.compileMs +
    skiff.compileMs +
    boat.compileMs +
    buoy.compileMs;

  const terrainAabb = meshLocalAabb(terrain.mesh);
  const baseZ = SHOWCASE_GROUND_Z - terrainAabb.minZ;
  const worldWaterZ = baseZ + terrainAabb.minZ + WATER_TOP_Z;
  const worldBeachZ = baseZ + terrainAabb.minZ + BEACH_TOP_Z;
  const worldCliffZ = baseZ + terrainAabb.minZ + CLIFF_TOP_Z;
  const sit = (mesh: SurfaceMeshIR, surfaceZ: number, scale = 1): number =>
    surfaceZ - scale * meshLocalAabb(mesh).minZ;

  const bases: ShowcaseInstanceBase[] = [
    placeAuthored(1, 'cove-terrain', terrain.mesh, 0, 0, baseZ, 0),
    placeAuthored(2, 'lighthouse-tower', lighthouse.mesh, -31.0, -13.0, sit(lighthouse.mesh, worldCliffZ), 0),
    placeAuthored(3, 'keeper-cottage', cottage.mesh, -11.0, -30.0, sit(cottage.mesh, worldCliffZ), 0),
    placeAuthored(4, 'coastal-pine', pine.mesh, -10.0, -9.0, sit(pine.mesh, worldCliffZ), 0.2),
    placeAuthored(5, 'coastal-pine-2', pine.mesh, -34.0, -32.0, sit(pine.mesh, worldCliffZ, 0.85), 2.3, 0.85),
    placeAuthored(6, 'wooden-pier', pier.mesh, 22.0, -8.0, sit(pier.mesh, worldWaterZ), 0),
    placeAuthored(7, 'pier-crates', crates.mesh, 13.0, -27.0, sit(crates.mesh, worldBeachZ), 0.12),
    placeAuthored(8, 'beached-skiff', skiff.mesh, -16.0, 16.0, sit(skiff.mesh, worldBeachZ), -0.3),
    placeAuthored(9, 'fishing-boat', boat.mesh, 22.0, 9.0, sit(boat.mesh, worldWaterZ), 0.08),
    placeAuthored(10, 'harbor-buoy', buoy.mesh, 32.0, 27.0, sit(buoy.mesh, worldWaterZ), 0.4),
  ];

  assertLighthouseCoveLayout(bases);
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
      `lighthouse-cove palette overflow: colors=${palette.paletteColorCount} ramps=${palette.paletteRampCount} (limit 255)`,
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
    presetId: 'lighthouse-cove' as ShowcasePresetId,
    label: '悬崖灯塔海湾',
    prepared,
    bases,
    compileMs,
    assetBreakdown: [
      statOf('cove-terrain', terrain),
      statOf('lighthouse-tower', lighthouse),
      statOf('keeper-cottage', cottage),
      statOf('coastal-pine', pine),
      statOf('coastal-pine', pine, true),
      statOf('wooden-pier', pier),
      statOf('pier-crates', crates),
      statOf('beached-skiff', skiff),
      statOf('fishing-boat', boat),
      statOf('harbor-buoy', buoy),
    ],
    totalTris,
    uniqueTris,
    totalEstBytes,
    paletteColorCount: palette.paletteColorCount,
    paletteRampCount: palette.paletteRampCount,
    defaultWidth: LIGHTHOUSE_COVE_DEFAULT_WIDTH,
    defaultHeight: LIGHTHOUSE_COVE_DEFAULT_HEIGHT,
  };
}

export function lighthouseCoveContactZs(bases: readonly ShowcaseInstanceBase[]): {
  groundMinZ: number;
  worldWaterZ: number;
  worldBeachZ: number;
  worldPierZ: number;
  worldCliffZ: number;
} {
  const terrain = bases.find((base) => base.name === 'cove-terrain');
  if (!terrain) throw new Error('lighthouse-cove missing cove-terrain');
  const terrainAabb = meshLocalAabb(terrain.mesh);
  const groundMinZ = terrain.pos[2] + terrainAabb.minZ;
  return {
    groundMinZ,
    worldWaterZ: groundMinZ + WATER_TOP_Z,
    worldBeachZ: groundMinZ + BEACH_TOP_Z,
    worldPierZ: groundMinZ + PIER_TOP_Z,
    worldCliffZ: groundMinZ + CLIFF_TOP_Z,
  };
}

export function lighthouseCoveSurfaceOf(name: string): 'terrain' | 'cliff' | 'beach' | 'water' {
  if (name === 'cove-terrain') return 'terrain';
  if (CLIFF_NAMES.has(name)) return 'cliff';
  if (BEACH_NAMES.has(name)) return 'beach';
  if (WATER_NAMES.has(name)) return 'water';
  throw new Error(`unknown lighthouse-cove instance ${name}`);
}
