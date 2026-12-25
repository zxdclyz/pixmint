/**
 * Stage C — Deterministic Fixed-Point Half-Space Top-Left 1× Orthographic Rasterizer
 * + Multi-Instance Scene Rendering (`renderMeshSceneCPU`) with Cross-Instance & Off-Camera Shadows
 * + `surfacemesh-v3` prepared-scene path, unique-vertex projection, O(1) `triMatId`,
 *   sparse zero-set SDF eval, two-scale visibility, and terminator-exact BVH shadows.
 * + Unmodified Council #6 `shadeSurfacePixel` + 3 Pixel-Art Craft Post-Passes.
 */

import {
  DEFAULT_CAMERA,
  DEFAULT_LIGHT_DIR,
  buildCameraBasis,
  buildInstanceMatrix,
  computeDefaultOrigin,
  localToWorldPoint,
  normalizeVec3,
  transformDirWorldToLocalUnit,
  type InstanceMatrix,
} from './camera';
import { shadeSurfacePixel } from './lighting';
import {
  createSceneEvaluator,
  type MatEvalOut,
  type ResidualMatEvaluator,
  type SceneEvaluator,
} from '../sdf/compiler';
import type { PlacedPartIR } from '../sdf/nodes';
import type { MaterialPalette, MaterialRamp, RigidTransform, Vec3 } from '../types';
import { intersectBVHAny } from '../mesh/compiler';
import { voxelSupportSlabDepth } from './legacy-shadow';
import {
  MESH_FLAG_NORMAL_TRANSFERRED,
  MESH_FLAG_NO_OUTLINE,
  MESH_FLAG_PROTECTED,
  MESH_FLAG_SHARP_FACE,
  MESH_FLAG_VARYING_MAT,
  MESH_FLAG_VOXEL_STAIR,
  computeMatEvalEpsClamp,
  type FlatTriangleBVH,
  type FrameWorkspace,
  type MeshFrameCraftStats,
  type MeshRenderOptions,
  type MeshRenderScene,
  type MeshRenderStyle,
  type MeshScatterPatch,
  type MeshStampRecord,
  type PixelInspectReport,
  type PreparedMeshScene,
  type SurfaceFrame,
  type SurfaceMeshIR,
} from '../types';

const SUBPIX = 256;
const MIN_GROUND_SHADOW_LZ = 1e-4;
const CONVEX_EDGE_DOT_MAX = 0.70;
const CONVEX_DEPTH_EPS = 0.04;
const CONVEX_MAX_DIST_SQ = 2.5 * 2.5;
const CONVEX_MIN_L_DELTA = 0.05;
const GROUND_Z = -0.5;
const SHADOW_MAX_T = 1e4;
const AABB_PAD = 1e-4;

/**
 * First-principles same-effective-surface check for discrete voxel-proxy faces:
 * compares the hit proxy face's unit effective normal (`shadeN`) against the source face's
 * unit effective normal (`shadeN`) using the exact L-infinity discretization step of the
 * 1/16 quantized merge key (`<= 1/16` per axis, no tuned angle constant). Adjacent staircase
 * voxels near slope edges/ridges differ by at most one quantization bin (~4°) whereas
 * perpendicular walls/overhangs/lips differ by >> 1/16.
 */
function isSameEffectiveSurfaceNormal(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): boolean {
  return (
    Math.abs(Math.round(ax * 16) - Math.round(bx * 16)) <= 1 &&
    Math.abs(Math.round(ay * 16) - Math.round(by * 16)) <= 1 &&
    Math.abs(Math.round(az * 16) - Math.round(bz * 16)) <= 1
  );
}

/**
 * Scalar-parameterized BVH any-hit wrapper avoiding per-ray `skipHit` closure allocation
 * for `legacy-pca` self-shadow rays while preserving bit-exact intersection math.
 */
const _bvhAnyStack = new Int32Array(256);

function intersectBVHAnyVoxelSlab(
  bvh: FlatTriangleBVH,
  positions: Float32Array,
  indices: Uint32Array,
  triPartId: Uint16Array,
  triFlags: Uint8Array,
  shadeN: Float32Array,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minT: number,
  maxT: number,
  excludeTriIdx: number,
  selfSlabMaxT: number,
  selfPartId: number,
  selfSnx: number,
  selfSny: number,
  selfSnz: number,
): boolean {
  if (bvh.nodeCount === 0) return false;
  const { bounds, leftOrTriStart, rightOrTriCount, triIndices } = bvh;
  const invDx = Math.abs(dx) > 1e-12 ? 1 / dx : dx >= 0 ? 1e30 : -1e30;
  const invDy = Math.abs(dy) > 1e-12 ? 1 / dy : dy >= 0 ? 1e30 : -1e30;
  const invDz = Math.abs(dz) > 1e-12 ? 1 / dz : dz >= 0 ? 1e30 : -1e30;

  let sp = 0;
  let rootHit = false;
  {
    const tx0 = (bounds[0]! - ox) * invDx;
    const tx1 = (bounds[3]! - ox) * invDx;
    let t0 = tx0 < tx1 ? tx0 : tx1;
    let t1 = tx0 < tx1 ? tx1 : tx0;
    if (t0 < minT) t0 = minT;
    if (t1 > maxT) t1 = maxT;
    if (t0 <= t1) {
      const ty0 = (bounds[1]! - oy) * invDy;
      const ty1 = (bounds[4]! - oy) * invDy;
      const tyMin = ty0 < ty1 ? ty0 : ty1;
      const tyMax = ty0 < ty1 ? ty1 : ty0;
      if (tyMin > t0) t0 = tyMin;
      if (tyMax < t1) t1 = tyMax;
      if (t0 <= t1) {
        const tz0 = (bounds[2]! - oz) * invDz;
        const tz1 = (bounds[5]! - oz) * invDz;
        const tzMin = tz0 < tz1 ? tz0 : tz1;
        const tzMax = tz0 < tz1 ? tz1 : tz0;
        if (tzMin > t0) t0 = tzMin;
        if (tzMax < t1) t1 = tzMax;
        rootHit = t0 <= t1;
      }
    }
  }
  if (!rootHit) return false;
  _bvhAnyStack[sp++] = 0;

  while (sp > 0) {
    const nodeIdx = _bvhAnyStack[--sp]!;
    const left = leftOrTriStart[nodeIdx]!;
    if (left < 0) {
      const start = -(left + 1);
      const count = rightOrTriCount[nodeIdx]!;
      for (let i = start; i < start + count; i++) {
        const ti = triIndices[i]!;
        if (ti === excludeTriIdx) continue;
        const io = ti * 3;
        const o0 = indices[io]! * 3;
        const o1 = indices[io + 1]! * 3;
        const o2 = indices[io + 2]! * 3;
        const v0x = positions[o0]!, v0y = positions[o0 + 1]!, v0z = positions[o0 + 2]!;
        const e1x = positions[o1]! - v0x;
        const e1y = positions[o1 + 1]! - v0y;
        const e1z = positions[o1 + 2]! - v0z;
        const e2x = positions[o2]! - v0x;
        const e2y = positions[o2 + 1]! - v0y;
        const e2z = positions[o2 + 2]! - v0z;
        const hx = dy * e2z - dz * e2y;
        const hy = dz * e2x - dx * e2z;
        const hz = dx * e2y - dy * e2x;
        const a = e1x * hx + e1y * hy + e1z * hz;
        if (a > -1e-7 && a < 1e-7) continue;
        const f = 1 / a;
        const sx = ox - v0x, sy = oy - v0y, sz = oz - v0z;
        const u = f * (sx * hx + sy * hy + sz * hz);
        if (u < -1e-6 || u > 1 + 1e-6) continue;
        const qx = sy * e1z - sz * e1y;
        const qy = sz * e1x - sx * e1z;
        const qz = sx * e1y - sy * e1x;
        const v = f * (dx * qx + dy * qy + dz * qz);
        if (v < -1e-6 || u + v > 1 + 1e-6) continue;
        const t = f * (e2x * qx + e2y * qy + e2z * qz);
        if (t >= minT && t <= maxT) {
          if (
            t <= selfSlabMaxT &&
            triPartId[ti] === selfPartId &&
            (triFlags[ti]! & MESH_FLAG_VOXEL_STAIR) !== 0 &&
            isSameEffectiveSurfaceNormal(
              shadeN[o0]!,
              shadeN[o0 + 1]!,
              shadeN[o0 + 2]!,
              selfSnx,
              selfSny,
              selfSnz,
            )
          ) {
            continue;
          }
          return true;
        }
      }
    } else {
      const right = rightOrTriCount[nodeIdx]!;

      let hitL = false;
      let tNearL = 0;
      {
        const bo = left * 6;
        const tx0 = (bounds[bo]! - ox) * invDx;
        const tx1 = (bounds[bo + 3]! - ox) * invDx;
        let t0 = tx0 < tx1 ? tx0 : tx1;
        let t1 = tx0 < tx1 ? tx1 : tx0;
        if (t0 < minT) t0 = minT;
        if (t1 > maxT) t1 = maxT;
        if (t0 <= t1) {
          const ty0 = (bounds[bo + 1]! - oy) * invDy;
          const ty1 = (bounds[bo + 4]! - oy) * invDy;
          const tyMin = ty0 < ty1 ? ty0 : ty1;
          const tyMax = ty0 < ty1 ? ty1 : ty0;
          if (tyMin > t0) t0 = tyMin;
          if (tyMax < t1) t1 = tyMax;
          if (t0 <= t1) {
            const tz0 = (bounds[bo + 2]! - oz) * invDz;
            const tz1 = (bounds[bo + 5]! - oz) * invDz;
            const tzMin = tz0 < tz1 ? tz0 : tz1;
            const tzMax = tz0 < tz1 ? tz1 : tz0;
            if (tzMin > t0) t0 = tzMin;
            if (tzMax < t1) t1 = tzMax;
            if (t0 <= t1) {
              hitL = true;
              tNearL = t0;
            }
          }
        }
      }

      let hitR = false;
      let tNearR = 0;
      {
        const bo = right * 6;
        const tx0 = (bounds[bo]! - ox) * invDx;
        const tx1 = (bounds[bo + 3]! - ox) * invDx;
        let t0 = tx0 < tx1 ? tx0 : tx1;
        let t1 = tx0 < tx1 ? tx1 : tx0;
        if (t0 < minT) t0 = minT;
        if (t1 > maxT) t1 = maxT;
        if (t0 <= t1) {
          const ty0 = (bounds[bo + 1]! - oy) * invDy;
          const ty1 = (bounds[bo + 4]! - oy) * invDy;
          const tyMin = ty0 < ty1 ? ty0 : ty1;
          const tyMax = ty0 < ty1 ? ty1 : ty0;
          if (tyMin > t0) t0 = tyMin;
          if (tyMax < t1) t1 = tyMax;
          if (t0 <= t1) {
            const tz0 = (bounds[bo + 2]! - oz) * invDz;
            const tz1 = (bounds[bo + 5]! - oz) * invDz;
            const tzMin = tz0 < tz1 ? tz0 : tz1;
            const tzMax = tz0 < tz1 ? tz1 : tz0;
            if (tzMin > t0) t0 = tzMin;
            if (tzMax < t1) t1 = tzMax;
            if (t0 <= t1) {
              hitR = true;
              tNearR = t0;
            }
          }
        }
      }

      if (hitL && hitR) {
        if (tNearL <= tNearR) {
          _bvhAnyStack[sp++] = right;
          _bvhAnyStack[sp++] = left;
        } else {
          _bvhAnyStack[sp++] = left;
          _bvhAnyStack[sp++] = right;
        }
      } else if (hitL) {
        _bvhAnyStack[sp++] = left;
      } else if (hitR) {
        _bvhAnyStack[sp++] = right;
      }
    }
  }
  return false;
}

function parseHexRgba(hex: string): number {
  const clean = hex.replace(/^#/, '');
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return (((r & 0xff) << 24) | ((g & 0xff) << 16) | ((b & 0xff) << 8) | 0xff) >>> 0;
  }
  if (clean.length === 8) {
    return parseInt(clean, 16) >>> 0;
  }
  throw new Error(`Invalid hex color: ${hex}`);
}

interface ScenePaletteTable {
  sceneColors: Uint32Array;
  backgroundIndex: number;
  groundShadowIndex: number;
  /** Per-scene global ramp table indexed by `sceneRampId` (`1..N`). */
  sceneRamps: Array<MaterialRamp | undefined>;
  /** Per-mesh local `matId` -> `sceneRampId`. */
  meshMatToSceneRamp: Map<SurfaceMeshIR, Uint8Array>;
}

interface WorldAabb {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

function buildScenePaletteTable(
  meshes: readonly SurfaceMeshIR[],
  backgroundHex?: string,
  groundShadowHex?: string,
): ScenePaletteTable {
  const colors: number[] = [0x00000000];
  const colorToIdx = new Map<number, number>();
  const internColor = (packed: number): number => {
    const u = packed >>> 0;
    if (u === 0) return 0;
    const hit = colorToIdx.get(u);
    if (hit !== undefined) return hit;
    const idx = colors.length;
    if (idx > 255) throw new Error('ScenePaletteTable exceeded 255 opaque colors');
    colors.push(u);
    colorToIdx.set(u, idx);
    return idx;
  };

  // Deduplicate identical palettes across instances sharing the same MaterialPalette
  const seenPalettes = new Set<MaterialPalette>();
  for (const m of meshes) {
    const pal = m.palette;
    if (seenPalettes.has(pal)) continue;
    seenPalettes.add(pal);
    for (let i = 1; i < pal.colors.length; i++) {
      const c = pal.colors[i] ?? 0;
      if (c !== 0) internColor(c);
    }
  }

  const firstPal = meshes[0]!.palette;
  const bgPacked = backgroundHex
    ? parseHexRgba(backgroundHex)
    : (firstPal.colors[firstPal.backgroundIndex] ?? 0x1f2436ff);
  const gsPacked = groundShadowHex
    ? parseHexRgba(groundShadowHex)
    : (firstPal.colors[firstPal.groundShadowIndex] ?? 0x131724ff);
  const backgroundIndex = internColor(bgPacked);
  const groundShadowIndex = internColor(gsPacked);

  const sceneRamps: Array<MaterialRamp | undefined> = [undefined];
  const rampKeyToId = new Map<string, number>();
  const meshMatToSceneRamp = new Map<SurfaceMeshIR, Uint8Array>();

  for (const m of meshes) {
    if (meshMatToSceneRamp.has(m)) continue;
    const pal = m.palette;
    const map = new Uint8Array(Math.max(1, pal.rampsById.length));
    for (let id = 1; id < pal.rampsById.length; id++) {
      const r = pal.rampsById[id];
      if (!r) continue;
      const t0 = internColor(pal.colors[r.tiers[0]] ?? 0xff00ffff);
      const t1 = internColor(pal.colors[r.tiers[1]] ?? 0xff00ffff);
      const t2 = internColor(pal.colors[r.tiers[2]] ?? 0xff00ffff);
      const t3 = internColor(pal.colors[r.tiers[3]] ?? 0xff00ffff);
      const ol = internColor(pal.colors[r.outline.lit] ?? 0xff00ffff);
      const os = internColor(pal.colors[r.outline.shadow] ?? 0xff00ffff);
      const rKey = `${r.finish}:${t0},${t1},${t2},${t3}:${ol},${os}`;
      let sId = rampKeyToId.get(rKey);
      if (sId === undefined) {
        sId = sceneRamps.length;
        if (sId > 255) throw new Error('ScenePaletteTable exceeded 255 unique material ramps');
        sceneRamps.push({
          id: sId,
          name: r.name,
          finish: r.finish,
          tiers: [t0, t1, t2, t3],
          outline: { lit: ol, shadow: os },
        });
        rampKeyToId.set(rKey, sId);
      }
      map[id] = sId;
    }
    meshMatToSceneRamp.set(m, map);
  }

  return {
    sceneColors: new Uint32Array(colors),
    backgroundIndex,
    groundShadowIndex,
    sceneRamps,
    meshMatToSceneRamp,
  };
}

function writePal(
  rgba: Uint8ClampedArray,
  paletteIdx: Uint8Array,
  pix: number,
  idx: number,
  sceneColors: Uint32Array,
): void {
  const packed = sceneColors[idx] ?? 0;
  const o = pix * 4;
  rgba[o] = (packed >>> 24) & 255;
  rgba[o + 1] = (packed >>> 16) & 255;
  rgba[o + 2] = (packed >>> 8) & 255;
  rgba[o + 3] = packed & 255;
  paletteIdx[pix] = idx & 255;
}

function compareEdgeOrder(
  lA: number,
  zA: number,
  pyA: number,
  pxA: number,
  lB: number,
  zB: number,
  pyB: number,
  pxB: number,
): number {
  if (lA !== lB) return lA > lB ? 1 : -1;
  if (zA !== zB) return zA > zB ? 1 : -1;
  if (pyA !== pyB) return pyA < pyB ? 1 : -1;
  if (pxA !== pxB) return pxA < pxB ? 1 : -1;
  return 0;
}

function isTopLeftEdge(dx: number, dy: number): boolean {
  return dy < 0 || (dy === 0 && dx > 0);
}

function dominantFace(nx: number, ny: number, nz: number): number {
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
  if (ax >= ay && ax >= az) return nx >= 0 ? 0 : 1;
  if (ay >= az) return ny >= 0 ? 2 : 3;
  return nz >= 0 ? 4 : 5;
}

/** Evaluate exact local UV stamp hit at asset-space point `(ax, ay, az)` with normal `(gnx, gny, gnz)`. */
function evalStampHit(
  stamps: readonly MeshStampRecord[],
  partId: number,
  ax: number,
  ay: number,
  az: number,
  gnx: number,
  gny: number,
  gnz: number,
): { matId: number; protectedFlag: boolean } | null {
  for (let i = 0; i < stamps.length; i++) {
    const st = stamps[i]!;
    if (st.partId !== partId) continue;

    const m = st.assetToLocal.m;
    const lx = m[0]! * ax + m[1]! * ay + m[2]! * az + m[3]!;
    const ly = m[4]! * ax + m[5]! * ay + m[6]! * az + m[7]!;
    const lz = m[8]! * ax + m[9]! * ay + m[10]! * az + m[11]!;

    // Project local normal onto stamp face direction so stamps only apply on their facing side
    const f = st.face;
    let faceDot = 0;
    let u = 0;
    let v = 0;
    if (f === '+Y') { faceDot = m[4]! * gnx + m[5]! * gny + m[6]! * gnz; u = lx; v = lz; }
    else if (f === '-Y') { faceDot = -(m[4]! * gnx + m[5]! * gny + m[6]! * gnz); u = lx; v = lz; }
    else if (f === '+X') { faceDot = m[0]! * gnx + m[1]! * gny + m[2]! * gnz; u = ly; v = lz; }
    else if (f === '-X') { faceDot = -(m[0]! * gnx + m[1]! * gny + m[2]! * gnz); u = ly; v = lz; }
    else if (f === '+Z') { faceDot = m[8]! * gnx + m[9]! * gny + m[10]! * gnz; u = lx; v = ly; }
    else { faceDot = -(m[8]! * gnx + m[9]! * gny + m[10]! * gnz); u = lx; v = ly; }
    if (faceDot < 0.35) continue;

    const c = Math.round(u - st.originUV[0]);
    const r = Math.round(v - st.originUV[1]);
    if (r < 0 || r >= st.rows.length) continue;
    const row = st.rows[r]!;
    if (c < 0 || c >= row.length) continue;
    const ch = row[c]!;
    const mId = st.legendIds[ch];
    if (!mId) continue;

    if (st.evalOwnerScalarAtLocal(lx, ly, lz) <= 0.5) {
      return { matId: mId, protectedFlag: st.protectedFlag };
    }
  }
  return null;
}

/** Evaluate deterministic surface scatter cluster patches (preserves host `normalTransfer` normals). */
function evalScatterPatchHit(
  patches: readonly MeshScatterPatch[],
  partId: number,
  ax: number,
  ay: number,
  az: number,
  gnx: number,
  gny: number,
  gnz: number,
): { matId: number; protectedFlag: boolean } | null {
  for (let i = 0; i < patches.length; i++) {
    const p = patches[i]!;
    if (p.partId !== partId) continue;
    // Hemisphere gate avoids bleeding blossoms onto rear side of thin canopy lobes
    if (p.normal[0] * gnx + p.normal[1] * gny + p.normal[2] * gnz < 0.15) continue;
    const dx = ax - p.center[0];
    const dy = ay - p.center[1];
    const dz = az - p.center[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 <= p.radius * p.radius) {
      return { matId: p.matId, protectedFlag: p.protectedFlag };
    }
  }
  return null;
}

export function meshNeedsEvaluator(mesh: SurfaceMeshIR): boolean {
  const flags = mesh.triFlags;
  const mats = mesh.triMatId;
  const certs = mesh.certifiedFragmentMat;
  for (let ti = 0; ti < mesh.triCount; ti++) {
    if ((flags[ti]! & MESH_FLAG_VARYING_MAT) === 0 && mats !== undefined && mats[ti]! > 0) continue;
    if (certs !== undefined && certs[ti]! !== 0) continue;
    return true;
  }
  return false;
}

function computeLocalAabb(mesh: SurfaceMeshIR): WorldAabb {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const pos = mesh.positions;
  const n = mesh.vertexCount;
  for (let i = 0; i < n; i++) {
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

function transformAabbToWorld(
  local: WorldAabb,
  mat: InstanceMatrix,
  cx: number,
  cy: number,
): WorldAabb {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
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
  return {
    minX: minX - AABB_PAD,
    minY: minY - AABB_PAD,
    minZ: minZ - AABB_PAD,
    maxX: maxX + AABB_PAD,
    maxY: maxY + AABB_PAD,
    maxZ: maxZ + AABB_PAD,
  };
}

function rayHitsWorldAabb(
  ox: number,
  oy: number,
  oz: number,
  invDx: number,
  invDy: number,
  invDz: number,
  box: WorldAabb,
  minT: number,
  maxT: number,
): boolean {
  let t0 = minT;
  let t1 = maxT;

  let tx0 = (box.minX - ox) * invDx;
  let tx1 = (box.maxX - ox) * invDx;
  if (tx0 > tx1) { const tmp = tx0; tx0 = tx1; tx1 = tmp; }
  if (tx0 > t0) t0 = tx0;
  if (tx1 < t1) t1 = tx1;
  if (t0 > t1) return false;

  let ty0 = (box.minY - oy) * invDy;
  let ty1 = (box.maxY - oy) * invDy;
  if (ty0 > ty1) { const tmp = ty0; ty0 = ty1; ty1 = tmp; }
  if (ty0 > t0) t0 = ty0;
  if (ty1 < t1) t1 = ty1;
  if (t0 > t1) return false;

  let tz0 = (box.minZ - oz) * invDz;
  let tz1 = (box.maxZ - oz) * invDz;
  if (tz0 > tz1) { const tmp = tz0; tz0 = tz1; tz1 = tmp; }
  if (tz0 > t0) t0 = tz0;
  if (tz1 < t1) t1 = tz1;
  return t0 <= t1;
}

interface PreparedInstance {
  readonly id: number;
  readonly mesh: SurfaceMeshIR;
  mat: InstanceMatrix;
  readonly cx: number;
  readonly cy: number;
  readonly castsShadow: boolean;
  readonly receivesShadow: boolean;
  sunLocalDir: Vec3;
  readonly ev: SceneEvaluator | null;
  readonly residualMatCache: Map<number, ResidualMatEvaluator>;
  readonly partById: Map<number, PlacedPartIR>;
  readonly matToSceneRamp: Uint8Array;
  readonly hasStamps: boolean;
  readonly hasScatters: boolean;
  readonly stampsByPart: Map<number, MeshStampRecord[]>;
  readonly scattersByPart: Map<number, MeshScatterPatch[]>;
  readonly localAabb: WorldAabb;
  worldAabb: WorldAabb;
  readonly casterIndex: number;
}

interface PreparedMeshSceneInternal extends PreparedMeshScene {
  readonly palTable: ScenePaletteTable;
  readonly prepared: PreparedInstance[];
  readonly shadowCasters: PreparedInstance[];
  preparedLight: Vec3;
}

function asInternal(prepared: PreparedMeshScene): PreparedMeshSceneInternal {
  return prepared as PreparedMeshSceneInternal;
}

function transformsEqual(
  a: InstanceMatrix,
  b: InstanceMatrix,
): boolean {
  if (a.scale !== b.scale) return false;
  if (a.pos[0] !== b.pos[0] || a.pos[1] !== b.pos[1] || a.pos[2] !== b.pos[2]) return false;
  for (let i = 0; i < 9; i++) {
    if (a.m[i] !== b.m[i]) return false;
  }
  return true;
}

/** Snapshot a fresh `InstanceMatrix` copy so in-place `transform.pos` mutation invalidates `worldAabb`. */
function snapshotInstanceMatrix(t?: RigidTransform): InstanceMatrix {
  const m = buildInstanceMatrix(t);
  return {
    pos: [m.pos[0], m.pos[1], m.pos[2]],
    scale: m.scale,
    invScale: m.invScale,
    m: m.m,
  };
}

/** Re-read scene instance transforms so orbiting a prepared scene stays live. */
function syncPreparedTransforms(internal: PreparedMeshSceneInternal, light: Vec3): void {
  const lightChanged =
    internal.preparedLight[0] !== light[0] ||
    internal.preparedLight[1] !== light[1] ||
    internal.preparedLight[2] !== light[2];
  const instances = internal.scene.instances;
  for (let i = 0; i < internal.prepared.length; i++) {
    const inst = internal.prepared[i]!;
    const src = instances[i]!;
    const mat = snapshotInstanceMatrix(src.transform);
    const matChanged = !transformsEqual(inst.mat, mat);
    if (matChanged) {
      inst.mat = mat;
      inst.worldAabb = transformAabbToWorld(inst.localAabb, mat, inst.cx, inst.cy);
    }
    if (matChanged || lightChanged) {
      const sunRaw = transformDirWorldToLocalUnit(inst.mat, light[0], light[1], light[2]);
      const sl = Math.hypot(sunRaw[0], sunRaw[1], sunRaw[2]) || 1;
      inst.sunLocalDir = [sunRaw[0] / sl, sunRaw[1] / sl, sunRaw[2] / sl];
    }
  }
  internal.preparedLight = light;
}

/**
 * Pre-build palette tables, evaluators, stamp/scatter lookups, and caster world AABBs
 * so per-frame setup is near-zero.
 */
export function prepareScene(scene: MeshRenderScene): PreparedMeshScene {
  if (scene.instances.length === 0) {
    throw new Error('prepareScene: scene must contain at least one instance');
  }

  const uniqueMeshes: SurfaceMeshIR[] = [];
  const seenMesh = new Set<SurfaceMeshIR>();
  for (const inst of scene.instances) {
    if (!seenMesh.has(inst.mesh)) {
      seenMesh.add(inst.mesh);
      uniqueMeshes.push(inst.mesh);
    }
  }
  const palTable = buildScenePaletteTable(
    uniqueMeshes,
    scene.backgroundHex,
    scene.groundShadowHex,
  );

  const evalByMesh = new Map<SurfaceMeshIR, SceneEvaluator>();
  const partByMesh = new Map<SurfaceMeshIR, Map<number, PlacedPartIR>>();
  const stampsByMesh = new Map<SurfaceMeshIR, Map<number, MeshStampRecord[]>>();
  const scattersByMesh = new Map<SurfaceMeshIR, Map<number, MeshScatterPatch[]>>();
  const localAabbByMesh = new Map<SurfaceMeshIR, WorldAabb>();

  for (const mesh of uniqueMeshes) {
    if (meshNeedsEvaluator(mesh) && mesh.scene) {
      evalByMesh.set(mesh, createSceneEvaluator(mesh.scene));
    }
    const partById = new Map<number, PlacedPartIR>();
    if (mesh.scene) {
      for (const p of mesh.scene.parts) partById.set(p.id, p);
    }
    partByMesh.set(mesh, partById);

    const stampsByPart = new Map<number, MeshStampRecord[]>();
    for (let i = 0; i < mesh.stamps.length; i++) {
      const s = mesh.stamps[i]!;
      let list = stampsByPart.get(s.partId);
      if (!list) { list = []; stampsByPart.set(s.partId, list); }
      list.push(s);
    }
    stampsByMesh.set(mesh, stampsByPart);

    const scattersByPart = new Map<number, MeshScatterPatch[]>();
    for (let i = 0; i < mesh.scatterPatches.length; i++) {
      const sc = mesh.scatterPatches[i]!;
      let list = scattersByPart.get(sc.partId);
      if (!list) { list = []; scattersByPart.set(sc.partId, list); }
      list.push(sc);
    }
    scattersByMesh.set(mesh, scattersByPart);
    localAabbByMesh.set(mesh, computeLocalAabb(mesh));
  }

  const light = normalizeVec3(scene.lightDir ?? DEFAULT_LIGHT_DIR);
  const prepared: PreparedInstance[] = [];
  const shadowCasters: PreparedInstance[] = [];

  for (const inst of scene.instances) {
    const mesh = inst.mesh;
    const mat = snapshotInstanceMatrix(inst.transform);
    const sunRaw = transformDirWorldToLocalUnit(mat, light[0], light[1], light[2]);
    const sl = Math.hypot(sunRaw[0], sunRaw[1], sunRaw[2]) || 1;
    const cx = mesh.rotationCenter[0];
    const cy = mesh.rotationCenter[1];
    const castsShadow = inst.castsShadow ?? true;
    const pi: PreparedInstance = {
      id: inst.id,
      mesh,
      mat,
      cx,
      cy,
      castsShadow,
      receivesShadow: inst.receivesShadow ?? true,
      sunLocalDir: [sunRaw[0] / sl, sunRaw[1] / sl, sunRaw[2] / sl],
      ev: evalByMesh.get(mesh) ?? null,
      residualMatCache: new Map<number, ResidualMatEvaluator>(),
      partById: partByMesh.get(mesh)!,
      matToSceneRamp: palTable.meshMatToSceneRamp.get(mesh)!,
      hasStamps: mesh.stamps.length > 0,
      hasScatters: mesh.scatterPatches.length > 0,
      stampsByPart: stampsByMesh.get(mesh)!,
      scattersByPart: scattersByMesh.get(mesh)!,
      localAabb: localAabbByMesh.get(mesh)!,
      worldAabb: transformAabbToWorld(localAabbByMesh.get(mesh)!, mat, cx, cy),
      casterIndex: castsShadow ? shadowCasters.length : -1,
    };
    prepared.push(pi);
    if (castsShadow) shadowCasters.push(pi);
  }

  const firstMesh = scene.instances[0]!.mesh;
  const framingVol = firstMesh.sourceVolume ?? {
    w: firstMesh.w,
    l: firstMesh.l,
    h: firstMesh.h,
    rotationCenter: firstMesh.rotationCenter,
  };

  const internal: PreparedMeshSceneInternal = {
    scene,
    instanceCount: prepared.length,
    shadowCasterCount: shadowCasters.length,
    sceneColors: palTable.sceneColors,
    framingVol: {
      w: framingVol.w,
      l: framingVol.l,
      h: framingVol.h,
      rotationCenter: framingVol.rotationCenter,
    },
    palTable,
    prepared,
    shadowCasters,
    preparedLight: light,
  };
  return internal;
}

/** Allocate a reusable frame + vertex-projection workspace for zero-allocation CPU rendering. */
export function createFrameWorkspace(width: number, height: number): FrameWorkspace {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error(`Invalid frame size ${width}×${height}`);
  }
  const nPix = width * height;
  const localPosBuf = new Float32Array(nPix * 3);
  localPosBuf.fill(Number.NaN);
  const worldPosBuf = new Float32Array(nPix * 3);
  worldPosBuf.fill(Number.NaN);
  const zBuf = new Float32Array(nPix);
  zBuf.fill(Number.NEGATIVE_INFINITY);
  const instSlotBuf = new Int16Array(nPix);
  instSlotBuf.fill(-1);
  return {
    width,
    height,
    rgba: new Uint8ClampedArray(nPix * 4),
    paletteIdx: new Uint8Array(nPix),
    zBuf,
    instanceBuf: new Uint16Array(nPix),
    partBuf: new Uint16Array(nPix),
    matBuf: new Uint8Array(nPix),
    sceneRampBuf: new Uint8Array(nPix),
    flagBuf: new Uint8Array(nPix),
    rawTierBuf: new Uint8Array(nPix),
    rawShadowBuf: new Uint8Array(nPix),
    perceptualLBuf: new Float32Array(nPix),
    tierBuf: new Uint8Array(nPix),
    shadowBuf: new Uint8Array(nPix),
    localPosBuf,
    worldPosBuf,
    worldGeoNBuf: new Float32Array(nPix * 3),
    worldShadeNBuf: new Float32Array(nPix * 3),
    aoSumBuf: new Uint8Array(nPix),
    localCellBuf: new Int16Array(nPix * 3),
    hitFaceBuf: new Uint8Array(nPix),
    sliceBuf: new Uint16Array(nPix),
    patchBuf: new Uint32Array(nPix),
    instSlotBuf,
    vAmbBuf: new Float32Array(nPix),
    skyVisBuf: new Float32Array(nPix),
    crevVisBuf: new Float32Array(nPix),
    bary0Buf: new Float32Array(nPix),
    bary1Buf: new Float32Array(nPix),
    edgeDelta: new Int8Array(nPix),
    vScreenZ: new Float32Array(0),
    vFixedX: new Int32Array(0),
    vFixedY: new Int32Array(0),
  };
}

function ensureVertexScratch(ws: FrameWorkspace, n: number): void {
  if (ws.vScreenZ.length >= n) return;
  const cap = Math.max(n, ws.vScreenZ.length * 2, 64);
  ws.vScreenZ = new Float32Array(cap);
  ws.vFixedX = new Int32Array(cap);
  ws.vFixedY = new Int32Array(cap);
}

function resetWorkspace(
  ws: FrameWorkspace,
  opaqueBackground: boolean,
  backgroundIndex: number,
  sceneColors: Uint32Array,
): void {
  const nPix = ws.width * ws.height;
  ws.zBuf.fill(Number.NEGATIVE_INFINITY);
  ws.instSlotBuf.fill(-1);
  ws.patchBuf.fill(0);
  ws.instanceBuf.fill(0);
  ws.partBuf.fill(0);
  ws.matBuf.fill(0);
  ws.sceneRampBuf.fill(0);
  ws.flagBuf.fill(0);
  ws.rawTierBuf.fill(0);
  ws.rawShadowBuf.fill(0);
  ws.perceptualLBuf.fill(0);
  ws.tierBuf.fill(0);
  ws.shadowBuf.fill(0);
  ws.aoSumBuf.fill(0);
  ws.hitFaceBuf.fill(0);
  ws.sliceBuf.fill(0);
  ws.vAmbBuf.fill(0);
  ws.skyVisBuf.fill(0);
  ws.crevVisBuf.fill(0);
  ws.bary0Buf.fill(0);
  ws.bary1Buf.fill(0);
  ws.edgeDelta.fill(0);
  ws.localPosBuf.fill(Number.NaN);
  ws.worldPosBuf.fill(Number.NaN);
  ws.worldGeoNBuf.fill(0);
  ws.worldShadeNBuf.fill(0);
  ws.localCellBuf.fill(0);
  if (opaqueBackground) {
    for (let i = 0; i < nPix; i++) {
      writePal(ws.rgba, ws.paletteIdx, i, backgroundIndex, sceneColors);
    }
  } else {
    ws.rgba.fill(0);
    ws.paletteIdx.fill(0);
  }
}

function projectInstanceVertices(
  inst: PreparedInstance,
  ws: FrameWorkspace,
  originX: number,
  originY: number,
  squash: number,
  lift: number,
  V: Vec3,
): void {
  const mesh = inst.mesh;
  const n = mesh.vertexCount;
  ensureVertexScratch(ws, n);
  const pos = mesh.positions;
  const mat = inst.mat;
  const m = mat.m;
  const s = mat.scale;
  const px0 = mat.pos[0];
  const py0 = mat.pos[1];
  const pz0 = mat.pos[2];
  const cx = inst.cx;
  const cy = inst.cy;
  const vScreenZ = ws.vScreenZ;
  const vFixedX = ws.vFixedX;
  const vFixedY = ws.vFixedY;
  const m0 = m[0], m1 = m[1], m2 = m[2];
  const m3 = m[3], m4 = m[4], m5 = m[5];
  const m6 = m[6], m7 = m[7], m8 = m[8];
  const v1 = V[1];
  const v2 = V[2];
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    const dx = pos[o]! - cx;
    const dy = pos[o + 1]! - cy;
    const dz = pos[o + 2]!;
    const wx = px0 + s * (m0 * dx + m1 * dy + m2 * dz);
    const wy = py0 + s * (m3 * dx + m4 * dy + m5 * dz);
    const wz = pz0 + s * (m6 * dx + m7 * dy + m8 * dz);
    const sx = originX + wx;
    const sy = originY + squash * wy - lift * wz;
    vScreenZ[i] = wy * v1 + wz * v2;
    vFixedX[i] = Math.round(sx * SUBPIX);
    vFixedY[i] = Math.round(sy * SUBPIX);
  }
}

function hexByte(n: number): string {
  return n.toString(16).padStart(2, '0');
}

function frameRgbaHex(frame: SurfaceFrame, pix: number): string {
  const o = pix * 4;
  return `#${hexByte(frame.rgba[o]!)}${hexByte(frame.rgba[o + 1]!)}${hexByte(frame.rgba[o + 2]!)}${hexByte(frame.rgba[o + 3]!)}`;
}

/** Gate-Zero inspector: exact patch/tri/part/material/normals/vis/tiers/shadow/rgba for `(px, py)`. */
export function inspectMeshPixel(frame: SurfaceFrame, px: number, py: number): PixelInspectReport {
  const inBounds =
    Number.isInteger(px) &&
    Number.isInteger(py) &&
    px >= 0 &&
    py >= 0 &&
    px < frame.width &&
    py < frame.height;
  if (!inBounds) {
    return {
      px,
      py,
      inBounds: false,
      occupied: false,
      instanceId: 0,
      partId: 0,
      triIdx: -1,
      matId: 0,
      sceneRampId: 0,
      flags: 0,
      rawTier: 0,
      tier: 0,
      rawShadow: 0,
      shadow: 0,
      perceptualL: 0,
      skyVis: 0,
      crevVis: 0,
      vAmb: 0,
      localPos: null,
      worldPos: null,
      worldGeoN: null,
      worldShadeN: null,
      rgbaHex: '#00000000',
    };
  }
  const pix = py * frame.width + px;
  const patch = frame.patchBuf[pix]!;
  const occupied = patch !== 0;
  const vOff = pix * 3;
  return {
    px,
    py,
    inBounds: true,
    occupied,
    instanceId: frame.instanceBuf[pix]!,
    partId: frame.partBuf[pix]!,
    triIdx: occupied ? patch - 1 : -1,
    matId: frame.matBuf[pix]!,
    sceneRampId: frame.sceneRampBuf[pix]!,
    flags: frame.flagBuf[pix]!,
    rawTier: frame.rawTierBuf[pix]!,
    tier: frame.tierBuf[pix]!,
    rawShadow: frame.rawShadowBuf[pix]!,
    shadow: frame.shadowBuf[pix]!,
    perceptualL: frame.perceptualLBuf[pix]!,
    skyVis: frame.skyVisBuf[pix]!,
    crevVis: frame.crevVisBuf[pix]!,
    vAmb: frame.vAmbBuf[pix]!,
    localPos: occupied
      ? [frame.localPosBuf[vOff]!, frame.localPosBuf[vOff + 1]!, frame.localPosBuf[vOff + 2]!]
      : null,
    worldPos: occupied
      ? [frame.worldPosBuf[vOff]!, frame.worldPosBuf[vOff + 1]!, frame.worldPosBuf[vOff + 2]!]
      : null,
    worldGeoN: occupied
      ? [frame.worldGeoNBuf[vOff]!, frame.worldGeoNBuf[vOff + 1]!, frame.worldGeoNBuf[vOff + 2]!]
      : null,
    worldShadeN: occupied
      ? [frame.worldShadeNBuf[vOff]!, frame.worldShadeNBuf[vOff + 1]!, frame.worldShadeNBuf[vOff + 2]!]
      : null,
    rgbaHex: frameRgbaHex(frame, pix),
  };
}

/**
 * Multi-asset 1× orthographic CPU rasterizer with cross-instance & off-camera BVH shadows.
 * Emits a `SurfaceFrame` compatible with `SceneGBuffer` for Benchmark v2 metrics.
 */
export function renderMeshSceneCPU(
  scene: MeshRenderScene,
  opts: MeshRenderOptions,
  workspace?: FrameWorkspace,
): SurfaceFrame {
  const bg = opts.style?.backgroundHex ?? scene.backgroundHex;
  const sceneForPrep =
    bg !== scene.backgroundHex ? { ...scene, backgroundHex: bg } : scene;
  return renderPreparedSceneCPU(prepareScene(sceneForPrep), opts, workspace);
}

/** Render a prepared scene into a `SurfaceFrame`, optionally reusing `workspace`. */
export function renderPreparedSceneCPU(
  preparedScene: PreparedMeshScene,
  opts: MeshRenderOptions,
  workspace?: FrameWorkspace,
): SurfaceFrame {
  const { width, height } = opts;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error(`Invalid frame size ${width}×${height}`);
  }
  const internal = asInternal(preparedScene);
  if (internal.prepared.length === 0) {
    throw new Error('renderPreparedSceneCPU: prepared scene must contain at least one instance');
  }

  const camera = opts.camera ?? DEFAULT_CAMERA;
  const basis = buildCameraBasis(camera);
  const light = normalizeVec3(opts.lightDir ?? internal.scene.lightDir ?? DEFAULT_LIGHT_DIR);
  syncPreparedTransforms(internal, light);
  const style: MeshRenderStyle = opts.style ?? {};
  const sunEnabled = (style.sun ?? 'bvh') !== 'off';
  const aoEnabled = style.ao ?? true;
  const filterOrphanGroundShadow = style.filterOrphanGroundShadow ?? true;
  const sunlitEdgeSeparation = style.sunlitEdgeSeparation ?? true;
  const outlines = style.outlines ?? true;
  const virtualGroundShadow = style.virtualGroundShadow ?? true;
  const opaqueBackground = style.opaqueBackground ?? true;
  const onlyPartId = style.onlyPartId;

  const framingVol = internal.framingVol;
  let originX = opts.originX;
  let originY = opts.originY;
  if (originX === undefined || originY === undefined) {
    const def = computeDefaultOrigin(framingVol as never, width, height, camera, {
      includeShadow: virtualGroundShadow,
      lightDir: light,
    });
    originX ??= def.originX;
    originY ??= def.originY;
  }

  const palTable = internal.palTable;
  const { sceneColors, backgroundIndex, groundShadowIndex, sceneRamps } = palTable;
  const prepared = internal.prepared;
  const shadowCasters = internal.shadowCasters;

  if (workspace && (workspace.width !== width || workspace.height !== height)) {
    throw new Error(
      `FrameWorkspace size ${workspace.width}×${workspace.height} does not match ${width}×${height}`,
    );
  }
  const ws = workspace ?? createFrameWorkspace(width, height);
  resetWorkspace(ws, opaqueBackground, backgroundIndex, sceneColors);

  const rgba = ws.rgba;
  const paletteIdx = ws.paletteIdx;
  const zBuf = ws.zBuf;
  const instanceBuf = ws.instanceBuf;
  const partBuf = ws.partBuf;
  const matBuf = ws.matBuf;
  const sceneRampBuf = ws.sceneRampBuf;
  const flagBuf = ws.flagBuf;
  const rawTierBuf = ws.rawTierBuf;
  const rawShadowBuf = ws.rawShadowBuf;
  const perceptualLBuf = ws.perceptualLBuf;
  const tierBuf = ws.tierBuf;
  const shadowBuf = ws.shadowBuf;
  const localPosBuf = ws.localPosBuf;
  const worldPosBuf = ws.worldPosBuf;
  const worldGeoNBuf = ws.worldGeoNBuf;
  const worldShadeNBuf = ws.worldShadeNBuf;
  const aoSumBuf = ws.aoSumBuf;
  const localCellBuf = ws.localCellBuf;
  const hitFaceBuf = ws.hitFaceBuf;
  const sliceBuf = ws.sliceBuf;
  const patchBuf = ws.patchBuf;
  const instSlotBuf = ws.instSlotBuf;
  const vAmbBuf = ws.vAmbBuf;
  const skyVisBuf = ws.skyVisBuf;
  const crevVisBuf = ws.crevVisBuf;
  const bary0Buf = ws.bary0Buf;
  const bary1Buf = ws.bary1Buf;
  const nPix = width * height;

  // Stage C1: unique-vertex projection, then fixed-point half-space top-left rasterization
  const { squash, lift, V, ex, ey, rayDir } = basis;
  let occMinX = width;
  let occMaxX = -1;
  let occMinY = height;
  let occMaxY = -1;

  for (let slot = 0; slot < prepared.length; slot++) {
    const inst = prepared[slot]!;
    const { mesh } = inst;
    const { indices, triPartId, triCount } = mesh;
    projectInstanceVertices(inst, ws, originX, originY, squash, lift, V);
    const vFixedX = ws.vFixedX;
    const vFixedY = ws.vFixedY;
    const vScreenZ = ws.vScreenZ;

    for (let ti = 0; ti < triCount; ti++) {
      if (onlyPartId !== undefined && triPartId[ti] !== onlyPartId) continue;

      const io = ti * 3;
      const i0 = indices[io]!;
      const i1 = indices[io + 1]!;
      const i2 = indices[io + 2]!;

      const x0 = vFixedX[i0]!;
      const y0 = vFixedY[i0]!;
      const z0 = vScreenZ[i0]!;
      const x1 = vFixedX[i1]!;
      const y1 = vFixedY[i1]!;
      const z1 = vScreenZ[i1]!;
      const x2 = vFixedX[i2]!;
      const y2 = vFixedY[i2]!;
      const z2 = vScreenZ[i2]!;

      const dx01 = x1 - x0, dy01 = y1 - y0;
      const dx12 = x2 - x1, dy12 = y2 - y1;
      const dx20 = x0 - x2, dy20 = y0 - y2;
      const area2 = dx01 * (y2 - y0) - dy01 * (x2 - x0);
      if (area2 <= 0) continue;

      const minPx = Math.max(0, Math.ceil(Math.min(x0, x1, x2) / SUBPIX));
      const maxPx = Math.min(width - 1, Math.floor(Math.max(x0, x1, x2) / SUBPIX));
      const minPy = Math.max(0, Math.ceil(Math.min(y0, y1, y2) / SUBPIX));
      const maxPy = Math.min(height - 1, Math.floor(Math.max(y0, y1, y2) / SUBPIX));
      if (minPx > maxPx || minPy > maxPy) continue;

      const b0 = isTopLeftEdge(dx12, dy12) ? 0 : -1;
      const b1 = isTopLeftEdge(dx20, dy20) ? 0 : -1;
      const b2 = isTopLeftEdge(dx01, dy01) ? 0 : -1;
      const invArea = 1 / area2;
      const patchId = ti + 1;

      const stepX0 = -dy12 * SUBPIX;
      const stepX1 = -dy20 * SUBPIX;
      const stepX2 = -dy01 * SUBPIX;
      const stepY0 = dx12 * SUBPIX;
      const stepY1 = dx20 * SUBPIX;
      const stepY2 = dx01 * SUBPIX;

      const startX = minPx * SUBPIX;
      const startY = minPy * SUBPIX;
      let rowE0 = dx12 * (startY - y1) - dy12 * (startX - x1);
      let rowE1 = dx20 * (startY - y2) - dy20 * (startX - x2);
      let rowE2 = dx01 * (startY - y0) - dy01 * (startX - x0);

      for (let py = minPy; py <= maxPy; py++) {
        let e0 = rowE0;
        let e1 = rowE1;
        let e2 = rowE2;
        const row = py * width;
        for (let px = minPx; px <= maxPx; px++) {
          if (e0 + b0 >= 0 && e1 + b1 >= 0 && e2 + b2 >= 0) {
            const l0 = e0 * invArea;
            const l1 = e1 * invArea;
            const l2 = 1 - l0 - l1;
            const depth = l0 * z0 + l1 * z1 + l2 * z2;
            const pix = row + px;
            const curZ = zBuf[pix]!;
            const curSlot = instSlotBuf[pix]!;
            if (
              depth > curZ ||
              (depth === curZ && (slot < curSlot || (slot === curSlot && patchId < patchBuf[pix]!)))
            ) {
              zBuf[pix] = depth;
              instSlotBuf[pix] = slot;
              patchBuf[pix] = patchId;
              bary0Buf[pix] = l0;
              bary1Buf[pix] = l1;
              if (px < occMinX) occMinX = px;
              if (px > occMaxX) occMaxX = px;
              if (py < occMinY) occMinY = py;
              if (py > occMaxY) occMaxY = py;
            }
          }
          e0 += stepX0;
          e1 += stepX1;
          e2 += stepX2;
        }
        rowE0 += stepY0;
        rowE1 += stepY1;
        rowE2 += stepY2;
      }
    }
  }

  // Stage C2: O(1) / sparse SDF material, two-scale vis, terminator-exact BVH shadows
  const canCastGroundShadow = virtualGroundShadow && light[2] > MIN_GROUND_SHADOW_LZ && shadowCasters.length > 0;
  const craftStats: MeshFrameCraftStats = {
    orphanGroundShadowRemoved: 0,
    edgeStepsUp: 0,
    edgeStepsDown: 0,
    outlinePixelsWritten: 0,
    shadowedSurfacePixels: 0,
    groundShadowPixels: 0,
    occupiedPixels: 0,
  };

  let sdfEvalCount = 0;

  const lxWorld = light[0];
  const lyWorld = light[1];
  const lzWorld = light[2];
  const invLx = Math.abs(lxWorld) > 1e-12 ? 1 / lxWorld : lxWorld >= 0 ? 1e30 : -1e30;
  const invLy = Math.abs(lyWorld) > 1e-12 ? 1 / lyWorld : lyWorld >= 0 ? 1e30 : -1e30;
  const invLzWorld = Math.abs(lzWorld) > 1e-12 ? 1 / lzWorld : lzWorld >= 0 ? 1e30 : -1e30;

  const casterCount = shadowCasters.length;
  const testSingleCaster = (
    caster: PreparedInstance,
    wx: number,
    wy: number,
    wz: number,
    excludeTriIdx: number,
    selfSlabMaxT: number,
    selfPartId: number,
    selfSnx: number,
    selfSny: number,
    selfSnz: number,
  ): boolean => {
    if (!rayHitsWorldAabb(wx, wy, wz, invLx, invLy, invLzWorld, caster.worldAabb, 0, SHADOW_MAX_T)) {
      return false;
    }
    const cMat = caster.mat;
    const cm_ = cMat.m;
    const is = cMat.invScale;
    const dxw = wx - cMat.pos[0];
    const dyw = wy - cMat.pos[1];
    const dzw = wz - cMat.pos[2];
    const locX = caster.cx + is * (cm_[0] * dxw + cm_[3] * dyw + cm_[6] * dzw);
    const locY = caster.cy + is * (cm_[1] * dxw + cm_[4] * dyw + cm_[7] * dzw);
    const locZ = is * (cm_[2] * dxw + cm_[5] * dyw + cm_[8] * dzw);
    const sd = caster.sunLocalDir;
    const cm = caster.mesh;
    if (selfSlabMaxT > 0) {
      return intersectBVHAnyVoxelSlab(
        cm.bvh,
        cm.positions,
        cm.indices,
        cm.triPartId,
        cm.triFlags,
        cm.shadeN,
        locX,
        locY,
        locZ,
        sd[0],
        sd[1],
        sd[2],
        0,
        SHADOW_MAX_T,
        excludeTriIdx,
        selfSlabMaxT,
        selfPartId,
        selfSnx,
        selfSny,
        selfSnz,
      );
    }
    return intersectBVHAny(
      cm.bvh,
      cm.positions,
      cm.indices,
      locX,
      locY,
      locZ,
      sd[0],
      sd[1],
      sd[2],
      0,
      SHADOW_MAX_T,
      excludeTriIdx,
    );
  };

  const traceSunShadowWorld = (
    wx: number,
    wy: number,
    wz: number,
    selfCasterIdx: number,
    selfTriIdx: number,
    selfSlabMaxT = 0,
    selfPartId = 0,
    selfSnx = 0,
    selfSny = 0,
    selfSnz = 0,
  ): boolean => {
    if (selfCasterIdx >= 0) {
      if (
        testSingleCaster(
          shadowCasters[selfCasterIdx]!,
          wx,
          wy,
          wz,
          selfTriIdx,
          selfSlabMaxT,
          selfPartId,
          selfSnx,
          selfSny,
          selfSnz,
        )
      ) {
        return true;
      }
    }
    for (let ci = 0; ci < casterCount; ci++) {
      if (ci === selfCasterIdx) continue;
      if (testSingleCaster(shadowCasters[ci]!, wx, wy, wz, -1, 0, 0, 0, 0, 0)) {
        return true;
      }
    }
    return false;
  };

  let gMinX = width;
  let gMaxX = -1;
  let gMinY = height;
  let gMaxY = -1;
  let casterGMinX: Int32Array | null = null;
  let casterGMaxX: Int32Array | null = null;
  let casterGMinY: Int32Array | null = null;
  let casterGMaxY: Int32Array | null = null;
  if (canCastGroundShadow && sunEnabled) {
    casterGMinX = new Int32Array(casterCount);
    casterGMaxX = new Int32Array(casterCount);
    casterGMinY = new Int32Array(casterCount);
    casterGMaxY = new Int32Array(casterCount);
    const invLzGround = 1 / lzWorld;
    for (let ci = 0; ci < casterCount; ci++) {
      const box = shadowCasters[ci]!.worldAabb;
      let cMinX = width;
      let cMaxX = -1;
      let cMinY = height;
      let cMaxY = -1;
      for (let c = 0; c < 8; c++) {
        const cxw = (c & 1) !== 0 ? box.maxX : box.minX;
        const cyw = (c & 2) !== 0 ? box.maxY : box.minY;
        const czw = (c & 4) !== 0 ? box.maxZ : box.minZ;
        const t = Math.max(0, (czw - GROUND_Z) * invLzGround);
        const gx = cxw - t * lxWorld;
        const gy = cyw - t * lyWorld;
        const sx = originX + gx;
        const sy = originY + squash * gy - lift * GROUND_Z;
        const pxf = Math.floor(sx);
        const pyf = Math.floor(sy);
        const pxc = Math.ceil(sx);
        const pyc = Math.ceil(sy);
        if (pxf < cMinX) cMinX = pxf;
        if (pyf < cMinY) cMinY = pyf;
        if (pxc > cMaxX) cMaxX = pxc;
        if (pyc > cMaxY) cMaxY = pyc;
      }
      cMinX = Math.max(0, cMinX - 1);
      cMinY = Math.max(0, cMinY - 1);
      cMaxX = Math.min(width - 1, cMaxX + 1);
      cMaxY = Math.min(height - 1, cMaxY + 1);
      casterGMinX[ci] = cMinX;
      casterGMaxX[ci] = cMaxX;
      casterGMinY[ci] = cMinY;
      casterGMaxY[ci] = cMaxY;
      if (cMinX <= cMaxX && cMinY <= cMaxY) {
        if (cMinX < gMinX) gMinX = cMinX;
        if (cMinY < gMinY) gMinY = cMinY;
        if (cMaxX > gMaxX) gMaxX = cMaxX;
        if (cMaxY > gMaxY) gMaxY = cMaxY;
      }
    }
  }

  let groundShadowPixels = 0;
  const hasOccupied = occMaxX >= occMinX && occMaxY >= occMinY;
  const hasGroundBand = canCastGroundShadow && sunEnabled && gMaxX >= gMinX && gMaxY >= gMinY;
  const c2MinY = Math.max(0, Math.min(hasOccupied ? occMinY : height, hasGroundBand ? gMinY : height));
  const c2MaxY = Math.min(height - 1, Math.max(hasOccupied ? occMaxY : -1, hasGroundBand ? gMaxY : -1));
  const c2MinX = Math.max(0, Math.min(hasOccupied ? occMinX : width, hasGroundBand ? gMinX : width));
  const c2MaxX = Math.min(width - 1, Math.max(hasOccupied ? occMaxX : -1, hasGroundBand ? gMaxX : -1));
  const wShadeNTmp: [number, number, number] = [0, 0, 0];
  const wBentNTmp: [number, number, number] = [0, 0, 0];
  const matEvalOut: MatEvalOut = { matId: 0, protectedFlag: false, normalTransferred: false };
  const RESIDUAL_TILE_SHIFT = 2048;
  const RESIDUAL_TILE_SPAN = 4096;

  for (let py = c2MinY; py <= c2MaxY; py++) {
    const dyS = py - originY;
    const row = py * width;
    const inGroundBand = hasGroundBand && py >= gMinY && py <= gMaxY;
    for (let px = c2MinX; px <= c2MaxX; px++) {
      const pix = row + px;
      const slot = instSlotBuf[pix]!;

      if (slot < 0) {
        if (inGroundBand && px >= gMinX && px <= gMaxX) {
          const dxS = px - originX;
          const p0x = dxS * ex[0] + dyS * ey[0];
          const p0y = dxS * ex[1] + dyS * ey[1];
          const p0z = dxS * ex[2] + dyS * ey[2];
          const tG = (GROUND_Z - p0z) / rayDir[2];
          const gx = p0x + tG * rayDir[0];
          const gy = p0y + tG * rayDir[1];
          const gz = GROUND_Z + 1e-3;
          let hitGroundShadow = false;
          for (let ci = 0; ci < casterCount; ci++) {
            if (
              px >= casterGMinX![ci]! &&
              px <= casterGMaxX![ci]! &&
              py >= casterGMinY![ci]! &&
              py <= casterGMaxY![ci]!
            ) {
              if (testSingleCaster(shadowCasters[ci]!, gx, gy, gz, -1, 0, 0, 0, 0, 0)) {
                hitGroundShadow = true;
                break;
              }
            }
          }
          if (hitGroundShadow) {
            rawShadowBuf[pix] = 1;
            shadowBuf[pix] = 1;
            groundShadowPixels++;
            writePal(rgba, paletteIdx, pix, groundShadowIndex, sceneColors);
          }
        }
        continue;
      }

      craftStats.occupiedPixels++;
      const inst = prepared[slot]!;
      const mesh = inst.mesh;
      const mat = inst.mat;
      const m = mat.m;
      const m0 = m[0], m1 = m[1], m2 = m[2];
      const m3 = m[3], m4 = m[4], m5 = m[5];
      const m6 = m[6], m7 = m[7], m8 = m[8];
      const s = mat.scale;
      const pack = mesh.packOffset;
      const ti = patchBuf[pix]! - 1;
      const io = ti * 3;
      const i0 = mesh.indices[io]!;
      const i1 = mesh.indices[io + 1]!;
      const i2 = mesh.indices[io + 2]!;
      const o0 = i0 * 3;
      const o1 = i1 * 3;
      const o2 = i2 * 3;

      const l0 = bary0Buf[pix]!;
      const l1 = bary1Buf[pix]!;
      const l2 = 1 - l0 - l1;

      const ax = l0 * mesh.positions[o0]! + l1 * mesh.positions[o1]! + l2 * mesh.positions[o2]!;
      const ay = l0 * mesh.positions[o0 + 1]! + l1 * mesh.positions[o1 + 1]! + l2 * mesh.positions[o2 + 1]!;
      const az = l0 * mesh.positions[o0 + 2]! + l1 * mesh.positions[o1 + 2]! + l2 * mesh.positions[o2 + 2]!;

      let gnx = l0 * mesh.geoN[o0]! + l1 * mesh.geoN[o1]! + l2 * mesh.geoN[o2]!;
      let gny = l0 * mesh.geoN[o0 + 1]! + l1 * mesh.geoN[o1 + 1]! + l2 * mesh.geoN[o2 + 1]!;
      let gnz = l0 * mesh.geoN[o0 + 2]! + l1 * mesh.geoN[o1 + 2]! + l2 * mesh.geoN[o2 + 2]!;
      const gLen = Math.hypot(gnx, gny, gnz) || 1;
      gnx /= gLen; gny /= gLen; gnz /= gLen;

      let snx = l0 * mesh.shadeN[o0]! + l1 * mesh.shadeN[o1]! + l2 * mesh.shadeN[o2]!;
      let sny = l0 * mesh.shadeN[o0 + 1]! + l1 * mesh.shadeN[o1 + 1]! + l2 * mesh.shadeN[o2 + 1]!;
      let snz = l0 * mesh.shadeN[o0 + 2]! + l1 * mesh.shadeN[o1 + 2]! + l2 * mesh.shadeN[o2 + 2]!;
      const sLen = Math.hypot(snx, sny, snz) || 1;
      snx /= sLen; sny /= sLen; snz /= sLen;

      let bnx = l0 * mesh.bentN[o0]! + l1 * mesh.bentN[o1]! + l2 * mesh.bentN[o2]!;
      let bny = l0 * mesh.bentN[o0 + 1]! + l1 * mesh.bentN[o1 + 1]! + l2 * mesh.bentN[o2 + 1]!;
      let bnz = l0 * mesh.bentN[o0 + 2]! + l1 * mesh.bentN[o1 + 2]! + l2 * mesh.bentN[o2 + 2]!;
      const bLen = Math.hypot(bnx, bny, bnz) || 1;
      bnx /= bLen; bny /= bLen; bnz /= bLen;

      const skyVisVal = l0 * mesh.skyVis[i0]! + l1 * mesh.skyVis[i1]! + l2 * mesh.skyVis[i2]!;
      const crevVisVal = l0 * mesh.crevVis[i0]! + l1 * mesh.crevVis[i1]! + l2 * mesh.crevVis[i2]!;
      const vAmbVal = Math.min(skyVisVal, crevVisVal);
      const partId = mesh.triPartId[ti]!;

      const pdx = ax - inst.cx;
      const pdy = ay - inst.cy;
      const hwx = mat.pos[0] + s * (m0 * pdx + m1 * pdy + m2 * az);
      const hwy = mat.pos[1] + s * (m3 * pdx + m4 * pdy + m5 * az);
      const hwz = mat.pos[2] + s * (m6 * pdx + m7 * pdy + m8 * az);

      const wgnx = m0 * gnx + m1 * gny + m2 * gnz;
      const wgny = m3 * gnx + m4 * gny + m5 * gnz;
      const wgnz = m6 * gnx + m7 * gny + m8 * gnz;

      const wsnx = m0 * snx + m1 * sny + m2 * snz;
      const wsny = m3 * snx + m4 * sny + m5 * snz;
      const wsnz = m6 * snx + m7 * sny + m8 * snz;

      const wbnx = m0 * bnx + m1 * bny + m2 * bnz;
      const wbny = m3 * bnx + m4 * bny + m5 * bnz;
      const wbnz = m6 * bnx + m7 * bny + m8 * bnz;

      const tgo = ti * 3;
      const tgnx = mesh.triGeoN[tgo]!;
      const tgny = mesh.triGeoN[tgo + 1]!;
      const tgnz = mesh.triGeoN[tgo + 2]!;
      const wtgnx = m0 * tgnx + m1 * tgny + m2 * tgnz;
      const wtgny = m3 * tgnx + m4 * tgny + m5 * tgnz;
      const wtgnz = m6 * tgnx + m7 * tgny + m8 * tgnz;

      let matId = 0;
      let flags = mesh.triFlags[ti]!;
      if ((flags & MESH_FLAG_VARYING_MAT) === 0 && mesh.triMatId[ti]! > 0) {
        matId = mesh.triMatId[ti]!;
      } else {
        // Layer 1: post-merge conservative per-triangle material certificate
        const cert = mesh.certifiedFragmentMat !== undefined ? mesh.certifiedFragmentMat[ti]! : 0;
        if (cert !== 0) {
          matId = cert & 0xff;
          flags |= (cert >>> 8) & 0xff;
        } else if ((flags & MESH_FLAG_VARYING_MAT) !== 0) {
          // Layer 2: lazy 8x8x8 tile-pruned residual evaluator with exact Newton protocol
          if (!inst.ev) {
            throw new Error(`renderPreparedSceneCPU: MESH_FLAG_VARYING_MAT on tri ${ti} but no SceneEvaluator`);
          }
          const wx0 = ax - pack[0];
          const wy0 = ay - pack[1];
          const wz0 = az - pack[2];
          const epsClamp = computeMatEvalEpsClamp(mesh.diagnostics.maxAbsSurfaceDist);
          const tx = Math.floor(wx0 * 0.125);
          const ty = Math.floor(wy0 * 0.125);
          const tz = Math.floor(wz0 * 0.125);
          const txB = tx + RESIDUAL_TILE_SHIFT;
          const tyB = ty + RESIDUAL_TILE_SHIFT;
          const tzB = tz + RESIDUAL_TILE_SHIFT;
          let resEv: ResidualMatEvaluator | undefined;
          const inCacheRange =
            txB >= 0 && txB < RESIDUAL_TILE_SPAN &&
            tyB >= 0 && tyB < RESIDUAL_TILE_SPAN &&
            tzB >= 0 && tzB < RESIDUAL_TILE_SPAN;
          if (inCacheRange) {
            const tileKey =
              ((partId * RESIDUAL_TILE_SPAN + txB) * RESIDUAL_TILE_SPAN + tyB) * RESIDUAL_TILE_SPAN + tzB;
            resEv = inst.residualMatCache.get(tileKey);
            if (resEv === undefined) {
              const tilePad = epsClamp + 0.05;
              const x0 = tx * 8 - tilePad;
              const y0 = ty * 8 - tilePad;
              const z0 = tz * 8 - tilePad;
              resEv = inst.ev.createResidualMatEvaluator(
                partId,
                x0, y0, z0,
                tx * 8 + 8 + tilePad,
                ty * 8 + 8 + tilePad,
                tz * 8 + 8 + tilePad,
              );
              inst.residualMatCache.set(tileKey, resEv);
            }
          } else {
            const tilePad = epsClamp + 0.05;
            resEv = inst.ev.createResidualMatEvaluator(
              partId,
              tx * 8 - tilePad, ty * 8 - tilePad, tz * 8 - tilePad,
              tx * 8 + 8 + tilePad, ty * 8 + 8 + tilePad, tz * 8 + 8 + tilePad,
            );
          }
          sdfEvalCount += resEv.evalMaterialAtWorld(wx0, wy0, wz0, epsClamp, matEvalOut);
          matId = matEvalOut.matId;
          if (matEvalOut.protectedFlag) flags |= MESH_FLAG_PROTECTED;
          if (matEvalOut.normalTransferred) flags |= MESH_FLAG_NORMAL_TRANSFERRED;
        } else if (inst.ev) {
          const evRes = inst.ev.evalPartAtWorld(partId, ax - pack[0], ay - pack[1], az - pack[2]);
          sdfEvalCount++;
          matId = evRes.matId;
          if (evRes.protectedFlag) flags |= MESH_FLAG_PROTECTED;
          if (evRes.normalTransferred) flags |= MESH_FLAG_NORMAL_TRANSFERRED;
        }
      }

      if (inst.hasScatters) {
        const pScatters = inst.scattersByPart.get(partId);
        if (pScatters) {
          const hit = evalScatterPatchHit(pScatters, partId, ax, ay, az, gnx, gny, gnz);
          if (hit) {
            matId = hit.matId;
            if (hit.protectedFlag) flags |= MESH_FLAG_PROTECTED;
          }
        }
      }

      if (inst.hasStamps) {
        const pStamps = inst.stampsByPart.get(partId);
        if (pStamps) {
          const hit = evalStampHit(pStamps, partId, ax, ay, az, gnx, gny, gnz);
          if (hit) {
            matId = hit.matId;
            if (hit.protectedFlag) flags |= MESH_FLAG_PROTECTED;
          }
        }
      }

      if (matId === 0) {
        const p = inst.partById.get(partId);
        const defRamp = p ? mesh.palette.ramps[p.defaultMat] : undefined;
        matId = defRamp?.id ?? 1;
      }
      const sRampId = inst.matToSceneRamp[matId] ?? 0;
      const ramp = sceneRamps[sRampId];
      if (!ramp) {
        throw new Error(`renderMeshSceneCPU: missing MaterialRamp for matId ${matId} (sceneRamp ${sRampId})`);
      }

      const vOff = pix * 3;
      localPosBuf[vOff] = ax;
      localPosBuf[vOff + 1] = ay;
      localPosBuf[vOff + 2] = az;
      worldPosBuf[vOff] = hwx;
      worldPosBuf[vOff + 1] = hwy;
      worldPosBuf[vOff + 2] = hwz;
      worldGeoNBuf[vOff] = wgnx;
      worldGeoNBuf[vOff + 1] = wgny;
      worldGeoNBuf[vOff + 2] = wgnz;
      worldShadeNBuf[vOff] = wsnx;
      worldShadeNBuf[vOff + 1] = wsny;
      worldShadeNBuf[vOff + 2] = wsnz;
      instanceBuf[pix] = inst.id;
      partBuf[pix] = partId;
      matBuf[pix] = matId;
      sceneRampBuf[pix] = sRampId;
      flagBuf[pix] = flags;
      skyVisBuf[pix] = skyVisVal;
      crevVisBuf[pix] = crevVisVal;
      vAmbBuf[pix] = vAmbVal;
      aoSumBuf[pix] = Math.max(0, Math.min(12, Math.round((1 - vAmbVal) * 12)));
      localCellBuf[vOff] = Math.round(ax);
      localCellBuf[vOff + 1] = Math.round(ay);
      localCellBuf[vOff + 2] = Math.round(az);
      hitFaceBuf[pix] = dominantFace(gnx, gny, gnz);
      sliceBuf[pix] = Math.max(0, Math.round(az));

      let inCastShadow = false;
      if (sunEnabled && inst.receivesShadow && ramp.finish !== 'EMISSIVE') {
        const isVoxelStair = (flags & MESH_FLAG_VOXEL_STAIR) !== 0;
        const shadeDotL = wsnx * lxWorld + wsny * lyWorld + wsnz * lzWorld;
        if (isVoxelStair) {
          // Discrete voxel staircase proxy: gate direct illumination by the effective
          // macro surface normal (`shadeN`) and skip ONLY near-field hits on the same
          // effective surface (`partId` + `MESH_FLAG_VOXEL_STAIR` + matching `shadeN`)
          // within `voxelSupportSlabDepth(n) / (n · L)`. Other parts and cross-instance
          // blockers are never skipped.
          if (shadeDotL <= 0) {
            inCastShadow = true;
          } else {
            const epsOrigin = Math.max(
              2e-3,
              Math.min(0.08, mesh.diagnostics.maxAbsSurfaceDist || 0.02),
            );
            const ox = hwx + wtgnx * epsOrigin;
            const oy = hwy + wtgny * epsOrigin;
            const oz = hwz + wtgnz * epsOrigin;
            const sd = inst.sunLocalDir;
            const ndlLocal = snx * sd[0] + sny * sd[1] + snz * sd[2];
            const selfSlabMaxT =
              ndlLocal > 1e-4 ? voxelSupportSlabDepth(snx, sny, snz) / ndlLocal : 0;
            inCastShadow = traceSunShadowWorld(
              ox,
              oy,
              oz,
              inst.casterIndex,
              ti,
              selfSlabMaxT,
              partId,
              snx,
              sny,
              snz,
            );
          }
        } else {
          const triDotL = wtgnx * lxWorld + wtgny * lyWorld + wtgnz * lzWorld;
          if (triDotL <= 0) {
            inCastShadow = true;
          } else if (shadeDotL > 0) {
            const epsOrigin = Math.max(
              2e-3,
              Math.min(0.08, mesh.diagnostics.maxAbsSurfaceDist || 0.02),
            );
            const ox = hwx + wtgnx * epsOrigin;
            const oy = hwy + wtgny * epsOrigin;
            const oz = hwz + wtgnz * epsOrigin;
            inCastShadow = traceSunShadowWorld(ox, oy, oz, inst.casterIndex, ti, 0);
          }
        }
      }
      if (inCastShadow) craftStats.shadowedSurfacePixels++;

      wShadeNTmp[0] = wsnx;
      wShadeNTmp[1] = wsny;
      wShadeNTmp[2] = wsnz;
      wBentNTmp[0] = wbnx;
      wBentNTmp[1] = wbny;
      wBentNTmp[2] = wbnz;
      const shaded = shadeSurfacePixel({
        finish: ramp.finish,
        worldShadeN: wShadeNTmp,
        worldBentN: wBentNTmp,
        lightDir: light,
        inCastShadow,
        skyVis: skyVisVal,
        crevVis: crevVisVal,
        aoEnabled,
      });

      rawTierBuf[pix] = shaded.tier;
      rawShadowBuf[pix] = inCastShadow ? 1 : 0;
      perceptualLBuf[pix] = shaded.perceptualL;
      tierBuf[pix] = shaded.tier;
      shadowBuf[pix] = inCastShadow ? 1 : 0;
      writePal(rgba, paletteIdx, pix, ramp.tiers[shaded.tier], sceneColors);
    }
  }

  // -------------------------------------------------------------------------
  // Craft Pass 1: Remove 8-disconnected isolated 1px virtual ground-shadow dots
  // -------------------------------------------------------------------------
  if (filterOrphanGroundShadow && hasGroundBand) {
    for (let py = gMinY; py <= gMaxY; py++) {
      const row = py * width;
      for (let px = gMinX; px <= gMaxX; px++) {
        const i = row + px;
        if (patchBuf[i] !== 0 || rawShadowBuf[i] === 0) continue;
        let hasNeighbor = false;
        for (let dy = -1; dy <= 1 && !hasNeighbor; dy++) {
          const ny = py + dy;
          if (ny < 0 || ny >= height) continue;
          const nRow = ny * width;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = px + dx;
            if (nx < 0 || nx >= width) continue;
            const j = nRow + nx;
            if (patchBuf[j] !== 0 || rawShadowBuf[j] !== 0) {
              hasNeighbor = true;
              break;
            }
          }
        }
        if (!hasNeighbor) {
          shadowBuf[i] = 0;
          groundShadowPixels--;
          craftStats.orphanGroundShadowRemoved++;
          if (opaqueBackground) {
            writePal(rgba, paletteIdx, i, backgroundIndex, sceneColors);
          } else {
            writePal(rgba, paletteIdx, i, 0, sceneColors);
          }
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Craft Pass 2: Ceiling-aware edge-local sunlit angular edge separation
  // -------------------------------------------------------------------------
  const craftMinX = hasOccupied ? Math.max(0, occMinX - 1) : 0;
  const craftMaxX = hasOccupied ? Math.min(width - 1, occMaxX + 1) : -1;
  const craftMinY = hasOccupied ? Math.max(0, occMinY - 1) : 0;
  const craftMaxY = hasOccupied ? Math.min(height - 1, occMaxY + 1) : -1;

  if (sunlitEdgeSeparation && hasOccupied) {
    const excludeMask = MESH_FLAG_NORMAL_TRANSFERRED;
    const edgeDelta = ws.edgeDelta;
    edgeDelta.fill(0);

    const testPair = (i: number, j: number, pxI: number, pyI: number, pxJ: number, pyJ: number) => {
      if (patchBuf[i] === 0 || patchBuf[j] === 0) return;
      if (rawShadowBuf[i] !== 0 || rawShadowBuf[j] !== 0) return;
      const fI = flagBuf[i]!;
      const fJ = flagBuf[j]!;
      if ((fI & excludeMask) !== 0 || (fJ & excludeMask) !== 0) return;
      if ((fI & MESH_FLAG_SHARP_FACE) === 0 || (fJ & MESH_FLAG_SHARP_FACE) === 0) return;

      const rI = sceneRamps[sceneRampBuf[i] ?? 0];
      const rJ = sceneRamps[sceneRampBuf[j] ?? 0];
      if (!rI || !rJ || rI.finish === 'EMISSIVE' || rJ.finish === 'EMISSIVE') return;

      const tI = rawTierBuf[i]!;
      const tJ = rawTierBuf[j]!;
      if (tI !== tJ) return;

      const oI = i * 3;
      const oJ = j * 3;
      const gIx = worldGeoNBuf[oI]!, gIy = worldGeoNBuf[oI + 1]!, gIz = worldGeoNBuf[oI + 2]!;
      const gJx = worldGeoNBuf[oJ]!, gJy = worldGeoNBuf[oJ + 1]!, gJz = worldGeoNBuf[oJ + 2]!;
      if (gIx * gJx + gIy * gJy + gIz * gJz >= CONVEX_EDGE_DOT_MAX) return;

      const dx = worldPosBuf[oJ]! - worldPosBuf[oI]!;
      const dy = worldPosBuf[oJ + 1]! - worldPosBuf[oI + 1]!;
      const dz = worldPosBuf[oJ + 2]! - worldPosBuf[oI + 2]!;
      if (dx * dx + dy * dy + dz * dz > CONVEX_MAX_DIST_SQ) return;

      if (gIx * dx + gIy * dy + gIz * dz >= -CONVEX_DEPTH_EPS) return;
      if (gJx * dx + gJy * dy + gJz * dz <= CONVEX_DEPTH_EPS) return;

      // Require genuine perceptual luminance difference so near-equal rotated faces
      // do not strobe back and forth at 1-degree turntable steps.
      const lDiff = Math.abs(perceptualLBuf[i]! - perceptualLBuf[j]!);
      if (lDiff < CONVEX_MIN_L_DELTA) return;
      const cmp = compareEdgeOrder(
        perceptualLBuf[i]!, zBuf[i]!, pyI, pxI,
        perceptualLBuf[j]!, zBuf[j]!, pyJ, pxJ,
      );
      if (cmp === 0) return;
      const brighter = cmp > 0 ? i : j;
      const dimmer = cmp > 0 ? j : i;

      if (tI === 3) edgeDelta[dimmer] = -1;
      else edgeDelta[brighter] = 1;
    };

    for (let py = craftMinY; py <= craftMaxY; py++) {
      const row = py * width;
      for (let px = craftMinX; px <= craftMaxX; px++) {
        const i = row + px;
        if (px + 1 < width) testPair(i, i + 1, px, py, px + 1, py);
        if (py + 1 < height) testPair(i, i + width, px, py, px, py + 1);
      }
    }

    for (let py = occMinY; py <= occMaxY; py++) {
      const row = py * width;
      for (let px = occMinX; px <= occMaxX; px++) {
        const i = row + px;
        const d = edgeDelta[i]!;
        if (d === 0) continue;
        const ramp = sceneRamps[sceneRampBuf[i] ?? 0];
        if (!ramp) continue;
        const next = Math.max(0, Math.min(3, rawTierBuf[i]! + d)) as 0 | 1 | 2 | 3;
        if (next !== rawTierBuf[i]!) {
          tierBuf[i] = next;
          writePal(rgba, paletteIdx, i, ramp.tiers[next], sceneColors);
          if (d > 0) craftStats.edgeStepsUp++;
          else craftStats.edgeStepsDown++;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Craft Pass 3: 4-neighbor 1px selective exterior outline (`NO_OUTLINE` respected)
  // -------------------------------------------------------------------------
  if (outlines && hasOccupied) {
    const maxPxIdx = width - 1;
    const maxPyIdx = height - 1;
    for (let py = craftMinY; py <= craftMaxY; py++) {
      const row = py * width;
      const hasUp = py > 0;
      const hasDown = py < maxPyIdx;
      for (let px = craftMinX; px <= craftMaxX; px++) {
        const i = row + px;
        if (patchBuf[i] !== 0) continue;

        const jl = px > 0 ? i - 1 : -1;
        const jr = px < maxPxIdx ? i + 1 : -1;
        const ju = hasUp ? i - width : -1;
        const jd = hasDown ? i + width : -1;

        const pl = jl >= 0 ? patchBuf[jl]! : 0;
        const pr = jr >= 0 ? patchBuf[jr]! : 0;
        const pu = ju >= 0 ? patchBuf[ju]! : 0;
        const pd = jd >= 0 ? patchBuf[jd]! : 0;
        if ((pl | pr | pu | pd) === 0) continue;

        let best = -1;
        let bestZ = Number.NEGATIVE_INFINITY;
        let bestPart = 0x10000;

        if (pl !== 0 && (flagBuf[jl]! & MESH_FLAG_NO_OUTLINE) === 0) {
          const zj = zBuf[jl]!;
          const pj = partBuf[jl]!;
          if (zj > bestZ || (zj === bestZ && (pj < bestPart || (pj === bestPart && jl < best)))) {
            bestZ = zj;
            bestPart = pj;
            best = jl;
          }
        }
        if (pr !== 0 && (flagBuf[jr]! & MESH_FLAG_NO_OUTLINE) === 0) {
          const zj = zBuf[jr]!;
          const pj = partBuf[jr]!;
          if (zj > bestZ || (zj === bestZ && (pj < bestPart || (pj === bestPart && jr < best)))) {
            bestZ = zj;
            bestPart = pj;
            best = jr;
          }
        }
        if (pu !== 0 && (flagBuf[ju]! & MESH_FLAG_NO_OUTLINE) === 0) {
          const zj = zBuf[ju]!;
          const pj = partBuf[ju]!;
          if (zj > bestZ || (zj === bestZ && (pj < bestPart || (pj === bestPart && ju < best)))) {
            bestZ = zj;
            bestPart = pj;
            best = ju;
          }
        }
        if (pd !== 0 && (flagBuf[jd]! & MESH_FLAG_NO_OUTLINE) === 0) {
          const zj = zBuf[jd]!;
          const pj = partBuf[jd]!;
          if (zj > bestZ || (zj === bestZ && (pj < bestPart || (pj === bestPart && jd < best)))) {
            bestZ = zj;
            bestPart = pj;
            best = jd;
          }
        }

        if (best < 0) continue;
        const ramp = sceneRamps[sceneRampBuf[best] ?? 0];
        if (!ramp) continue;
        const pal =
          tierBuf[best]! >= 2 && shadowBuf[best]! === 0
            ? ramp.outline.lit
            : ramp.outline.shadow;
        writePal(rgba, paletteIdx, i, pal, sceneColors);
        craftStats.outlinePixelsWritten++;
      }
    }
  }

  craftStats.groundShadowPixels = groundShadowPixels;

  return {
    width,
    height,
    rgba,
    paletteIdx,
    zBuf,
    instanceBuf,
    partBuf,
    matBuf,
    sceneRampBuf,
    flagBuf,
    rawTierBuf,
    rawShadowBuf,
    perceptualLBuf,
    tierBuf,
    shadowBuf,
    localPosBuf,
    worldPosBuf,
    worldGeoNBuf,
    worldShadeNBuf,
    worldNgBuf: worldGeoNBuf,
    worldNsBuf: worldShadeNBuf,
    aoSumBuf,
    localCellBuf,
    hitFaceBuf,
    sliceBuf,
    patchBuf,
    vAmbBuf,
    skyVisBuf,
    crevVisBuf,
    sdfEvalCount,
    sceneColors,
    craftStats,
  };
}

/** Single-mesh convenience wrapper around `renderMeshSceneCPU`. */
export function renderMeshCPU(
  mesh: SurfaceMeshIR,
  opts: MeshRenderOptions,
  workspace?: FrameWorkspace,
): SurfaceFrame {
  const yawRad = ((opts.yawDeg ?? 0) * Math.PI) / 180;
  return renderMeshSceneCPU(
    {
      instances: [{ id: 1, mesh, transform: { yaw: yawRad } }],
      lightDir: opts.lightDir,
      backgroundHex: opts.style?.backgroundHex,
    },
    opts,
    workspace,
  );
}

/** Back-compat alias used by existing CLI, tests, and viewer callers. */
export function rasterizeSurfaceMesh(
  mesh: SurfaceMeshIR,
  opts: MeshRenderOptions,
  workspace?: FrameWorkspace,
): SurfaceFrame {
  return renderMeshCPU(mesh, opts, workspace);
}
