/**
 * Shared multi-instance scene kit for Pixmint dioramas.
 * Provides rigid-body orbit transforms, bounding boxes, grounding, palette counts, and framing.
 */

import {
  buildInstanceMatrix,
  localToWorldPoint,
  type MeshSceneInstance,
  type PreparedMeshScene,
  type RigidTransform,
  type SurfaceMeshIR,
} from '../packages/core/src';

export type ShowcasePresetId =
  | 'street-corner'
  | 'ramen-alley'
  | 'lighthouse-cove'
  | 'floating-windmill'
  | 'sundial-plaza'
  | 'mecha-hangar'
  | 'game-town-drive';

export interface ShowcaseInstanceBase {
  id: number;
  name: string;
  kind: 'sdf' | 'legacy';
  mesh: SurfaceMeshIR;
  pos: [number, number, number];
  yawOffset: number;
  scale?: number;
}

export interface ShowcaseAssetStat {
  name: string;
  kind: 'sdf' | 'legacy';
  compileMs: number;
  triCount: number;
  estBytes: number;
  shared?: boolean;
}

export interface BuiltShowcaseScene {
  presetId: ShowcasePresetId;
  label: string;
  prepared: PreparedMeshScene;
  bases: ShowcaseInstanceBase[];
  compileMs: number;
  assetBreakdown: ShowcaseAssetStat[];
  totalTris: number;
  uniqueTris: number;
  totalEstBytes: number;
  paletteColorCount: number;
  paletteRampCount: number;
  defaultWidth: number;
  defaultHeight: number;
}

export const SHOWCASE_DARK_BG = '#1f2436';
/** Virtual-ground contact plane used by the rasterizer. */
export const SHOWCASE_GROUND_Z = -0.5;

export interface MeshAabb {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export function meshLocalAabb(mesh: SurfaceMeshIR): MeshAabb {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  const pos = mesh.positions;
  for (let i = 0; i < mesh.vertexCount; i++) {
    const o = i * 3;
    const x = pos[o]!;
    const y = pos[o + 1]!;
    const z = pos[o + 2]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  }
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

export function estimateMeshBytes(mesh: SurfaceMeshIR): number {
  const bvh = mesh.bvh;
  return (
    mesh.positions.byteLength +
    mesh.indices.byteLength +
    mesh.geoN.byteLength +
    mesh.shadeN.byteLength +
    mesh.bentN.byteLength +
    mesh.triGeoN.byteLength +
    mesh.skyVis.byteLength +
    mesh.crevVis.byteLength +
    bvh.bounds.byteLength +
    bvh.leftOrTriStart.byteLength +
    bvh.rightOrTriCount.byteLength +
    bvh.triIndices.byteLength
  );
}

function rad(deg: number): number {
  return (deg * Math.PI) / 180;
}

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

function sceneOrbitMatrix(yawDeg: number, pitchDeg: number, rollDeg: number): Mat3 {
  return mulMat3(mulMat3(rotX(rad(pitchDeg)), rotY(rad(rollDeg))), rotZ(rad(yawDeg)));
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

export function showcaseOrbitTransform(
  base: ShowcaseInstanceBase,
  yawDeg: number,
  pitchDeg: number,
  rollDeg: number,
): RigidTransform {
  const rCam = sceneOrbitMatrix(yawDeg, pitchDeg, rollDeg);
  const rInst = mulMat3(rCam, rotZ(base.yawOffset));
  const euler = eulerZxyFromMatrix(rInst);
  const transform: RigidTransform = {
    pos: applyMat3(rCam, base.pos),
    yaw: euler.yaw,
    pitch: euler.pitch,
    roll: euler.roll,
  };
  if (base.scale !== undefined && base.scale !== 1) transform.scale = base.scale;
  return transform;
}

export function applyShowcaseOrbit(
  prepared: PreparedMeshScene,
  bases: readonly ShowcaseInstanceBase[],
  yawDeg: number,
  pitchDeg: number,
  rollDeg = 0,
): void {
  const instances = prepared.scene.instances as MeshSceneInstance[];
  if (instances.length !== bases.length) {
    throw new Error(`prepared instance count ${instances.length} != showcase bases ${bases.length}`);
  }
  for (let i = 0; i < bases.length; i++) {
    const inst = instances[i]!;
    const base = bases[i]!;
    if (inst.id !== base.id || inst.mesh !== base.mesh) {
      throw new Error(`prepared instance ${i} drifted from showcase base`);
    }
    (inst as { transform: RigidTransform }).transform = showcaseOrbitTransform(
      base,
      yawDeg,
      pitchDeg,
      rollDeg,
    );
  }
}

function worldAabbOf(base: ShowcaseInstanceBase, yawDeg: number, pitchDeg: number, rollDeg: number): MeshAabb {
  const local = meshLocalAabb(base.mesh);
  const mat = buildInstanceMatrix(showcaseOrbitTransform(base, yawDeg, pitchDeg, rollDeg));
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

function parseHex(hex: string): number {
  const clean = hex.replace(/^#/, '');
  if (clean.length !== 6) throw new Error(`expected #RRGGBB, got ${hex}`);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | 255) >>> 0;
}

export function countPalette(meshes: readonly SurfaceMeshIR[], backgroundHex: string): {
  paletteColorCount: number;
  paletteRampCount: number;
} {
  const colors = new Set<number>();
  const intern = (packed: number): void => {
    const u = packed >>> 0;
    if (u !== 0) colors.add(u);
  };
  const seenPalettes = new Set<SurfaceMeshIR['palette']>();
  for (const mesh of meshes) {
    if (seenPalettes.has(mesh.palette)) continue;
    seenPalettes.add(mesh.palette);
    for (let i = 1; i < mesh.palette.colors.length; i++) intern(mesh.palette.colors[i] ?? 0);
  }
  intern(parseHex(backgroundHex));
  const first = meshes[0]!.palette;
  intern(first.colors[first.groundShadowIndex] ?? 0x131724ff);

  const rampKeys = new Set<string>();
  for (const mesh of meshes) {
    const pal = mesh.palette;
    for (let id = 1; id < pal.rampsById.length; id++) {
      const ramp = pal.rampsById[id];
      if (!ramp) continue;
      const t0 = pal.colors[ramp.tiers[0]] ?? 0;
      const t1 = pal.colors[ramp.tiers[1]] ?? 0;
      const t2 = pal.colors[ramp.tiers[2]] ?? 0;
      const t3 = pal.colors[ramp.tiers[3]] ?? 0;
      const ol = pal.colors[ramp.outline.lit] ?? 0;
      const os = pal.colors[ramp.outline.shadow] ?? 0;
      rampKeys.add(`${ramp.finish}:${t0},${t1},${t2},${t3}:${ol},${os}`);
    }
  }
  return { paletteColorCount: colors.size, paletteRampCount: rampKeys.size };
}

export function patchFramingVol(prepared: PreparedMeshScene, bases: readonly ShowcaseInstanceBase[]): void {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = 1;
  for (const base of bases) {
    const box = worldAabbOf(base, 0, 0, 0);
    if (box.minX < minX) minX = box.minX;
    if (box.minY < minY) minY = box.minY;
    if (box.maxX > maxX) maxX = box.maxX;
    if (box.maxY > maxY) maxY = box.maxY;
    const top = box.maxZ - SHOWCASE_GROUND_Z;
    if (top > maxZ) maxZ = top;
  }
  const w = Math.max(8, Math.ceil(maxX - minX + 8));
  const l = Math.max(8, Math.ceil(maxY - minY + 8));
  const h = Math.max(8, Math.ceil(maxZ + 4));
  (prepared as { framingVol: PreparedMeshScene['framingVol'] }).framingVol = {
    w,
    l,
    h,
    rotationCenter: [(w - 1) / 2, (l - 1) / 2],
  };
}
