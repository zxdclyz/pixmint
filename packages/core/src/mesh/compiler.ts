/**
 * Stage B — Fast Tile-Pruned Quarter-Phase (h = 0.5, p = 0.5*k + 0.25) Manifold QEF
 * Dual Contouring Compiler (`surfacemesh-v3`) + Watertight Conforming Boundary-Ring
 * Coplanar Merging + Branch-True Crease-Split Vertices + DAG-Certified `triMatId`
 * + Flat Median-Split BVH + Two-Scale Visibility (`crevVis` + macro `skyVis`/`bentN`)
 * + Stamps & Scatter Patches.
 */

// Uses globalThis.performance (universal in Node 20+ and modern browsers).
import {
  createSceneEvaluator,
  lastCompiledSceneByVolume,
  type PartWorldEval,
  type SceneEvaluator,
  type TileMaterialCertifier,
  type TilePartEvaluator,
} from '../sdf/compiler';
import {
  invRigidMat4,
  mulMat4,
  type Mat4,
  type PlacedPartIR,
  type SceneIR,
} from '../sdf/nodes';
import type { AuthoredVolumeIR, Vec3 } from '../types';
import { computeShortRangeHemisphereVisibility } from './visibility';
import {
  MESH_FLAG_NORMAL_TRANSFERRED,
  MESH_FLAG_NO_OUTLINE,
  MESH_FLAG_PLANAR,
  MESH_FLAG_PROTECTED,
  MESH_FLAG_SHARP_FACE,
  MESH_FLAG_VARYING_MAT,
  computeMatEvalEpsClamp,
  type FlatTriangleBVH,
  type MeshCompileDiagnostics,
  type MeshCompileOptions,
  type MeshScatterPatch,
  type MeshStampRecord,
  type SurfaceMeshIR,
} from '../types';

// Cube edge pairs (8 corners indexed by bit = dx | (dy << 1) | (dz << 2))
const CUBE_EDGES: readonly (readonly [number, number])[] = [
  // X edges
  [0, 1], [2, 3], [4, 5], [6, 7],
  // Y edges
  [0, 2], [1, 3], [4, 6], [5, 7],
  // Z edges
  [0, 4], [1, 5], [2, 6], [3, 7],
];

const CUBE_FACES: readonly {
  readonly corners: readonly [number, number, number, number];
  readonly edges: readonly [number, number, number, number];
}[] = [
  { corners: [0, 2, 6, 4], edges: [4, 10, 6, 8] }, // -X (x=0)
  { corners: [1, 3, 7, 5], edges: [5, 11, 7, 9] }, // +X (x=1)
  { corners: [0, 1, 5, 4], edges: [0, 9, 2, 8] },  // -Y (y=0)
  { corners: [2, 3, 7, 6], edges: [1, 11, 3, 10] }, // +Y (y=1)
  { corners: [0, 1, 3, 2], edges: [0, 5, 1, 4] },  // -Z (z=0)
  { corners: [4, 5, 7, 6], edges: [2, 7, 3, 6] },  // +Z (z=1)
];

/**
 * Compute connected components of the 12 cube edges (dual-vertex topology of a cell)
 * given per-face saddle pairing rules (`pairAroundOut[faceIdx]`).
 * Returns an Int8Array(12) mapping each sign-changing edge (0..11) to its component ID (>= 0).
 */
function buildCellEdgeComponents(
  insideMask: number,
  facePairAroundOut: readonly boolean[],
): Int8Array {
  const parent = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const find = (x: number): number => {
    let r = x;
    while (parent[r]! !== r) r = parent[r]!;
    while (parent[x]! !== r) {
      const next = parent[x]!;
      parent[x] = r;
      x = next;
    }
    return r;
  };
  const unite = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  for (let f = 0; f < 6; f++) {
    const fc = CUBE_FACES[f]!.corners;
    const fe = CUBE_FACES[f]!.edges;
    const s0 = (insideMask >> fc[0]) & 1;
    const s1 = (insideMask >> fc[1]) & 1;
    const s2 = (insideMask >> fc[2]) & 1;
    const s3 = (insideMask >> fc[3]) & 1;
    const sc: number[] = [];
    if (s0 !== s1) sc.push(0);
    if (s1 !== s2) sc.push(1);
    if (s2 !== s3) sc.push(2);
    if (s3 !== s0) sc.push(3);
    if (sc.length === 2) {
      unite(fe[sc[0]!]!, fe[sc[1]!]!);
    } else if (sc.length === 4) {
      const around02 = facePairAroundOut[f]! ? s0 === 0 : s0 === 1;
      if (around02) {
        unite(fe[0], fe[3]);
        unite(fe[1], fe[2]);
      } else {
        unite(fe[0], fe[1]);
        unite(fe[2], fe[3]);
      }
    }
  }

  const comp = new Int8Array(12);
  comp.fill(-1);
  const rootToId = new Int8Array(12);
  rootToId.fill(-1);
  let nextId = 0;
  for (let e = 0; e < 12; e++) {
    const [a, b] = CUBE_EDGES[e]!;
    if (((insideMask >> a) & 1) === ((insideMask >> b) & 1)) continue;
    const r = find(e);
    if (rootToId[r]! < 0) rootToId[r] = nextId++;
    comp[e] = rootToId[r]!;
  }
  return comp;
}

function isSaddleFaceMask(insideMask: number, faceIdx: number): boolean {
  const fc = CUBE_FACES[faceIdx]!.corners;
  const s0 = (insideMask >> fc[0]) & 1;
  const s1 = (insideMask >> fc[1]) & 1;
  const s2 = (insideMask >> fc[2]) & 1;
  const s3 = (insideMask >> fc[3]) & 1;
  return s0 === s2 && s1 === s3 && s0 !== s1;
}

const ALL_TRUE_FACE_RULES = [true, true, true, true, true, true];
const NON_SADDLE_EDGE_COMPS: Array<Int8Array | null> = new Array(256).fill(null);
for (let m = 0; m < 256; m++) {
  let hasSaddle = false;
  for (let f = 0; f < 6; f++) {
    if (isSaddleFaceMask(m, f)) {
      hasSaddle = true;
      break;
    }
  }
  if (!hasSaddle) {
    NON_SADDLE_EDGE_COMPS[m] = buildCellEdgeComponents(m, ALL_TRUE_FACE_RULES);
  }
}

const CORNER_DX = [0, 1, 0, 1, 0, 1, 0, 1] as const;
const CORNER_DY = [0, 0, 1, 1, 0, 0, 1, 1] as const;
const CORNER_DZ = [0, 0, 0, 0, 1, 1, 1, 1] as const;

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const DEFAULT_SHARP_COS = Math.cos((25 * Math.PI) / 180);
const TILE_SIZE = 8;

/** Scale 1 crevice visibility constants (Council #6 integral calibrated on step=0.5 quad centroids). */
export const CREV_R = 2.5;
const CREV_R2 = CREV_R * CREV_R;
const CREV_NORM = 3 / (Math.PI * CREV_R * CREV_R * CREV_R);
/** Measured directly on step=0.5 infinite 90° corner quad centroids (at x=0.75 peak H=0.218775 -> min V_crev = 0.500). */
export const H_90_MESH_REF = 0.218775;
/** Maximum allowed |ΔcrevVis| when merging coplanar flat quads so beam crevices never smear. */
export const CREV_MERGE_TOL = 0.04;
/** Scale 2 macro hemisphere sky visibility defaults (Council #6 near-field exclusion). */
export const SKY_TMIN_DEFAULT = 1.5;
export const SKY_R_DEFAULT = 6.0;

// Reusable translation mat4 builder for packOffset
function makeTranslationMat4(tx: number, ty: number, tz: number): Mat4 {
  return {
    m: [1, 0, 0, tx, 0, 1, 0, ty, 0, 0, 1, tz],
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// 3x3 Symmetric Jacobi Eigendecomposition + Truncated SVD QEF Solver
// ---------------------------------------------------------------------------

interface QefSolveResult {
  x: number;
  y: number;
  z: number;
  clamped: boolean;
  fallback: boolean;
}

function solveQef3x3(
  ata: Float64Array,
  atb: Float64Array,
  px: number,
  py: number,
  pz: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  svdTrunc: number,
): QefSolveResult {
  let a00 = ata[0]!;
  let a01 = ata[1]!;
  let a02 = ata[2]!;
  let a11 = ata[3]!;
  let a12 = ata[4]!;
  let a22 = ata[5]!;

  let v00 = 1, v01 = 0, v02 = 0;
  let v10 = 0, v11 = 1, v12 = 0;
  let v20 = 0, v21 = 0, v22 = 1;

  for (let sweep = 0; sweep < 18; sweep++) {
    const off01 = Math.abs(a01);
    const off02 = Math.abs(a02);
    const off12 = Math.abs(a12);
    if (off01 + off02 + off12 < 1e-12) break;

    if (off01 > 1e-14) {
      const diff = a11 - a00;
      let t: number;
      if (Math.abs(a01) < Math.abs(diff) * 1e-15) {
        t = a01 / diff;
      } else {
        const phi = diff / (2 * a01);
        t = (phi >= 0 ? 1 : -1) / (Math.abs(phi) + Math.sqrt(1 + phi * phi));
      }
      const c = 1 / Math.sqrt(1 + t * t);
      const s = t * c;
      const tau = s / (1 + c);
      const h = t * a01;
      a00 -= h; a11 += h; a01 = 0;
      const g0 = a02, g1 = a12;
      a02 = g0 - s * (g1 + tau * g0);
      a12 = g1 + s * (g0 - tau * g1);
      let u0 = v00, u1 = v01;
      v00 = u0 - s * (u1 + tau * u0); v01 = u1 + s * (u0 - tau * u1);
      u0 = v10; u1 = v11;
      v10 = u0 - s * (u1 + tau * u0); v11 = u1 + s * (u0 - tau * u1);
      u0 = v20; u1 = v21;
      v20 = u0 - s * (u1 + tau * u0); v21 = u1 + s * (u0 - tau * u1);
    }

    if (Math.abs(a02) > 1e-14) {
      const diff = a22 - a00;
      let t: number;
      if (Math.abs(a02) < Math.abs(diff) * 1e-15) {
        t = a02 / diff;
      } else {
        const phi = diff / (2 * a02);
        t = (phi >= 0 ? 1 : -1) / (Math.abs(phi) + Math.sqrt(1 + phi * phi));
      }
      const c = 1 / Math.sqrt(1 + t * t);
      const s = t * c;
      const tau = s / (1 + c);
      const h = t * a02;
      a00 -= h; a22 += h; a02 = 0;
      const g0 = a01, g1 = a12;
      a01 = g0 - s * (g1 + tau * g0);
      a12 = g1 + s * (g0 - tau * g1);
      let u0 = v00, u1 = v02;
      v00 = u0 - s * (u1 + tau * u0); v02 = u1 + s * (u0 - tau * u1);
      u0 = v10; u1 = v12;
      v10 = u0 - s * (u1 + tau * u0); v12 = u1 + s * (u0 - tau * u1);
      u0 = v20; u1 = v22;
      v20 = u0 - s * (u1 + tau * u0); v22 = u1 + s * (u0 - tau * u1);
    }

    if (Math.abs(a12) > 1e-14) {
      const diff = a22 - a11;
      let t: number;
      if (Math.abs(a12) < Math.abs(diff) * 1e-15) {
        t = a12 / diff;
      } else {
        const phi = diff / (2 * a12);
        t = (phi >= 0 ? 1 : -1) / (Math.abs(phi) + Math.sqrt(1 + phi * phi));
      }
      const c = 1 / Math.sqrt(1 + t * t);
      const s = t * c;
      const tau = s / (1 + c);
      const h = t * a12;
      a11 -= h; a22 += h; a12 = 0;
      const g0 = a01, g1 = a02;
      a01 = g0 - s * (g1 + tau * g0);
      a02 = g1 + s * (g0 - tau * g1);
      let u0 = v01, u1 = v02;
      v01 = u0 - s * (u1 + tau * u0); v02 = u1 + s * (u0 - tau * u1);
      u0 = v11; u1 = v12;
      v11 = u0 - s * (u1 + tau * u0); v12 = u1 + s * (u0 - tau * u1);
      u0 = v21; u1 = v22;
      v21 = u0 - s * (u1 + tau * u0); v22 = u1 + s * (u0 - tau * u1);
    }
  }

  const s0 = a00 > 0 ? Math.sqrt(a00) : 0;
  const s1 = a11 > 0 ? Math.sqrt(a11) : 0;
  const s2 = a22 > 0 ? Math.sqrt(a22) : 0;
  const maxS = Math.max(s0, s1, s2);
  if (!Number.isFinite(maxS) || maxS < 1e-6) {
    return { x: px, y: py, z: pz, clamped: false, fallback: true };
  }

  const thresh = maxS * svdTrunc;
  const bx = atb[0]!;
  const by = atb[1]!;
  const bz = atb[2]!;

  const c0 = s0 >= thresh ? (v00 * bx + v10 * by + v20 * bz) / a00 : 0;
  const c1 = s1 >= thresh ? (v01 * bx + v11 * by + v21 * bz) / a11 : 0;
  const c2 = s2 >= thresh ? (v02 * bx + v12 * by + v22 * bz) / a22 : 0;

  let x = px + (v00 * c0 + v01 * c1 + v02 * c2);
  let y = py + (v10 * c0 + v11 * c1 + v12 * c2);
  let z = pz + (v20 * c0 + v21 * c1 + v22 * c2);

  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    return { x: px, y: py, z: pz, clamped: false, fallback: true };
  }

  let clamped = false;
  if (x < minX) { x = minX; clamped = true; }
  else if (x > maxX) { x = maxX; clamped = true; }
  if (y < minY) { y = minY; clamped = true; }
  else if (y > maxY) { y = maxY; clamped = true; }
  if (z < minZ) { z = minZ; clamped = true; }
  else if (z > maxZ) { z = maxZ; clamped = true; }

  return { x, y, z, clamped, fallback: false };
}

// ---------------------------------------------------------------------------
// Root Refinement along Grid Sign-Change Edge (scalar-only tile eval!)
// ---------------------------------------------------------------------------

/** Strict-interior occupancy isosurface: occupied iff `d <= OCCUPANCY_EPS`. */
const OCCUPANCY_EPS = -1e-4;
const EDGE_T_EPS = 1e-4;
const EDGE_F_EPS = 1e-7;

function solveEdgeCrossingT(
  tileEv: TilePartEvaluator,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  dA: number,
  dB: number,
): number {
  // Extract `f(p) = d(p) - OCCUPANCY_EPS = 0`, matching occupancy `d <= OCCUPANCY_EPS`.
  // Lattice corners that sit exactly on an authored face have `d = 0` and are strictly
  // outside; solving raw `d = 0` (or snapping `|d| < 5e-4` to t=0/1) collapsed those
  // crossings onto grid corners and emitted zero-area triangles.
  const fA = dA - OCCUPANCY_EPS;
  const fB = dB - OCCUPANCY_EPS;
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  let t: number;
  if (Math.abs(fA) < EDGE_F_EPS) {
    t = 0;
  } else if (Math.abs(fB) < EDGE_F_EPS) {
    t = 1;
  } else {
    let lo = 0;
    let hi = 1;
    let fLo = fA;
    let fHi = fB;
    t = 0.5;
    for (let i = 0; i < 12; i++) {
      if (Math.abs(fHi - fLo) < 1e-12) break;
      const raw = lo - fLo * ((hi - lo) / (fHi - fLo));
      const frac = (raw - lo) / (hi - lo);
      t = frac > 0.1 && frac < 0.9 ? raw : 0.5 * (lo + hi);
      const f = tileEv.evalScalarAtWorld(ax + t * dx, ay + t * dy, az + t * dz) - OCCUPANCY_EPS;
      if (Math.abs(f) < EDGE_F_EPS || hi - lo < EDGE_F_EPS) {
        lo = t;
        hi = t;
        break;
      }
      if ((f <= 0) === (fLo <= 0)) {
        lo = t;
        fLo = f;
      } else {
        hi = t;
        fHi = f;
      }
    }
    t = 0.5 * (lo + hi);
  }
  // Opposite-sign occupancy crossings must stay off the lattice corners.
  if ((fA <= 0) !== (fB <= 0)) {
    if (t < EDGE_T_EPS) t = EDGE_T_EPS;
    else if (t > 1 - EDGE_T_EPS) t = 1 - EDGE_T_EPS;
  }
  return t;
}

// ---------------------------------------------------------------------------
// Flat Median-Split Triangle BVH (Indexed!)
// ---------------------------------------------------------------------------

export interface BVHHit {
  t: number;
  triIdx: number;
  u: number;
  v: number;
}

export function buildFlatBVH(
  positions: Float32Array,
  indices: Uint32Array,
  triCount: number,
): FlatTriangleBVH {
  const triIndices = new Uint32Array(triCount);
  if (triCount === 0) {
    return {
      nodeCount: 0,
      bounds: new Float32Array(0),
      leftOrTriStart: new Int32Array(0),
      rightOrTriCount: new Int32Array(0),
      triIndices,
    };
  }

  const triMinX = new Float32Array(triCount);
  const triMinY = new Float32Array(triCount);
  const triMinZ = new Float32Array(triCount);
  const triMaxX = new Float32Array(triCount);
  const triMaxY = new Float32Array(triCount);
  const triMaxZ = new Float32Array(triCount);
  const centX = new Float32Array(triCount);
  const centY = new Float32Array(triCount);
  const centZ = new Float32Array(triCount);

  for (let t = 0; t < triCount; t++) {
    triIndices[t] = t;
    const io = t * 3;
    const o0 = indices[io]! * 3;
    const o1 = indices[io + 1]! * 3;
    const o2 = indices[io + 2]! * 3;
    const x0 = positions[o0]!, y0 = positions[o0 + 1]!, z0 = positions[o0 + 2]!;
    const x1 = positions[o1]!, y1 = positions[o1 + 1]!, z1 = positions[o1 + 2]!;
    const x2 = positions[o2]!, y2 = positions[o2 + 1]!, z2 = positions[o2 + 2]!;
    triMinX[t] = x0 < x1 ? (x0 < x2 ? x0 : x2) : (x1 < x2 ? x1 : x2);
    triMinY[t] = y0 < y1 ? (y0 < y2 ? y0 : y2) : (y1 < y2 ? y1 : y2);
    triMinZ[t] = z0 < z1 ? (z0 < z2 ? z0 : z2) : (z1 < z2 ? z1 : z2);
    triMaxX[t] = x0 > x1 ? (x0 > x2 ? x0 : x2) : (x1 > x2 ? x1 : x2);
    triMaxY[t] = y0 > y1 ? (y0 > y2 ? y0 : y2) : (y1 > y2 ? y1 : y2);
    triMaxZ[t] = z0 > z1 ? (z0 > z2 ? z0 : z2) : (z1 > z2 ? z1 : z2);
    centX[t] = (x0 + x1 + x2) * (1 / 3);
    centY[t] = (y0 + y1 + y2) * (1 / 3);
    centZ[t] = (z0 + z1 + z2) * (1 / 3);
  }

  const maxNodes = Math.max(1, 2 * triCount);
  const bounds = new Float32Array(maxNodes * 6);
  const leftOrTriStart = new Int32Array(maxNodes);
  const rightOrTriCount = new Int32Array(maxNodes);
  let nodeCount = 1;

  // Iterative stack (typed arrays avoid dynamic array growth)
  const stackStart = new Int32Array(256);
  const stackEnd = new Int32Array(256);
  const stackNode = new Int32Array(256);
  let sp = 0;
  stackStart[sp] = 0;
  stackEnd[sp] = triCount;
  stackNode[sp] = 0;
  sp++;

  while (sp > 0) {
    sp--;
    const nodeIdx = stackNode[sp]!;
    const start = stackStart[sp]!;
    const end = stackEnd[sp]!;
    const count = end - start;

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let cMinX = Infinity, cMinY = Infinity, cMinZ = Infinity;
    let cMaxX = -Infinity, cMaxY = -Infinity, cMaxZ = -Infinity;

    for (let i = start; i < end; i++) {
      const ti = triIndices[i]!;
      const mnX = triMinX[ti]!, mnY = triMinY[ti]!, mnZ = triMinZ[ti]!;
      const mxX = triMaxX[ti]!, mxY = triMaxY[ti]!, mxZ = triMaxZ[ti]!;
      if (mnX < minX) minX = mnX;
      if (mnY < minY) minY = mnY;
      if (mnZ < minZ) minZ = mnZ;
      if (mxX > maxX) maxX = mxX;
      if (mxY > maxY) maxY = mxY;
      if (mxZ > maxZ) maxZ = mxZ;
      const cx = centX[ti]!, cy = centY[ti]!, cz = centZ[ti]!;
      if (cx < cMinX) cMinX = cx;
      if (cy < cMinY) cMinY = cy;
      if (cz < cMinZ) cMinZ = cz;
      if (cx > cMaxX) cMaxX = cx;
      if (cy > cMaxY) cMaxY = cy;
      if (cz > cMaxZ) cMaxZ = cz;
    }

    const bo = nodeIdx * 6;
    bounds[bo] = minX;
    bounds[bo + 1] = minY;
    bounds[bo + 2] = minZ;
    bounds[bo + 3] = maxX;
    bounds[bo + 4] = maxY;
    bounds[bo + 5] = maxZ;

    if (count <= 6) {
      leftOrTriStart[nodeIdx] = -(start + 1);
      rightOrTriCount[nodeIdx] = count;
      continue;
    }

    const ex = cMaxX - cMinX;
    const ey = cMaxY - cMinY;
    const ez = cMaxZ - cMinZ;
    const centArr = ex >= ey && ex >= ez ? centX : ey >= ez ? centY : centZ;
    const midVal = ex >= ey && ex >= ez ? 0.5 * (cMinX + cMaxX) : ey >= ez ? 0.5 * (cMinY + cMaxY) : 0.5 * (cMinZ + cMaxZ);

    let mid = start;
    for (let i = start; i < end; i++) {
      const ti = triIndices[i]!;
      if (centArr[ti]! < midVal) {
        const tmp = triIndices[mid]!;
        triIndices[mid] = ti;
        triIndices[i] = tmp;
        mid++;
      }
    }

    if (mid === start || mid === end) {
      mid = start + (count >> 1);
    }

    const leftIdx = nodeCount++;
    const rightIdx = nodeCount++;
    leftOrTriStart[nodeIdx] = leftIdx;
    rightOrTriCount[nodeIdx] = rightIdx;

    stackStart[sp] = mid;
    stackEnd[sp] = end;
    stackNode[sp] = rightIdx;
    sp++;
    stackStart[sp] = start;
    stackEnd[sp] = mid;
    stackNode[sp] = leftIdx;
    sp++;
  }

  return {
    nodeCount,
    bounds: bounds.slice(0, nodeCount * 6),
    leftOrTriStart: leftOrTriStart.slice(0, nodeCount),
    rightOrTriCount: rightOrTriCount.slice(0, nodeCount),
    triIndices,
  };
}

const _bvhStack = new Int32Array(256);

function rayAABBHit(
  bounds: Float32Array,
  bo: number,
  ox: number,
  oy: number,
  oz: number,
  invDx: number,
  invDy: number,
  invDz: number,
  minT: number,
  maxT: number,
): boolean {
  const tx0 = (bounds[bo]! - ox) * invDx;
  const tx1 = (bounds[bo + 3]! - ox) * invDx;
  let t0 = tx0 < tx1 ? tx0 : tx1;
  let t1 = tx0 < tx1 ? tx1 : tx0;
  if (t0 < minT) t0 = minT;
  if (t1 > maxT) t1 = maxT;
  if (t0 > t1) return false;

  const ty0 = (bounds[bo + 1]! - oy) * invDy;
  const ty1 = (bounds[bo + 4]! - oy) * invDy;
  const tyMin = ty0 < ty1 ? ty0 : ty1;
  const tyMax = ty0 < ty1 ? ty1 : ty0;
  if (tyMin > t0) t0 = tyMin;
  if (tyMax < t1) t1 = tyMax;
  if (t0 > t1) return false;

  const tz0 = (bounds[bo + 2]! - oz) * invDz;
  const tz1 = (bounds[bo + 5]! - oz) * invDz;
  const tzMin = tz0 < tz1 ? tz0 : tz1;
  const tzMax = tz0 < tz1 ? tz1 : tz0;
  if (tzMin > t0) t0 = tzMin;
  if (tzMax < t1) t1 = tzMax;
  return t0 <= t1;
}

/** Fast Möller–Trumbore indexed BVH any-hit query in asset/grid space. */
export function intersectBVHAny(
  bvh: FlatTriangleBVH,
  positions: Float32Array,
  indices: Uint32Array,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minT: number,
  maxT: number,
  excludeTriIdx = -1,
  skipHit?: (triIdx: number, t: number) => boolean,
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
  _bvhStack[sp++] = 0;

  while (sp > 0) {
    const nodeIdx = _bvhStack[--sp]!;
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
        if (t >= minT && t <= maxT && (!skipHit || !skipHit(ti, t))) return true;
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
          _bvhStack[sp++] = right;
          _bvhStack[sp++] = left;
        } else {
          _bvhStack[sp++] = left;
          _bvhStack[sp++] = right;
        }
      } else if (hitL) {
        _bvhStack[sp++] = left;
      } else if (hitR) {
        _bvhStack[sp++] = right;
      }
    }
  }
  return false;
}

/** Fast Möller–Trumbore indexed BVH closest-hit query in asset/grid space. */
export function intersectBVHClosest(
  bvh: FlatTriangleBVH,
  positions: Float32Array,
  indices: Uint32Array,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minT: number,
  maxT: number,
): BVHHit | null {
  if (bvh.nodeCount === 0) return null;
  const { bounds, leftOrTriStart, rightOrTriCount, triIndices } = bvh;
  const invDx = Math.abs(dx) > 1e-12 ? 1 / dx : dx >= 0 ? 1e30 : -1e30;
  const invDy = Math.abs(dy) > 1e-12 ? 1 / dy : dy >= 0 ? 1e30 : -1e30;
  const invDz = Math.abs(dz) > 1e-12 ? 1 / dz : dz >= 0 ? 1e30 : -1e30;

  let bestT = maxT;
  let bestTri = -1;
  let bestU = 0;
  let bestV = 0;

  let sp = 0;
  _bvhStack[sp++] = 0;

  while (sp > 0) {
    const nodeIdx = _bvhStack[--sp]!;
    if (!rayAABBHit(bounds, nodeIdx * 6, ox, oy, oz, invDx, invDy, invDz, minT, bestT)) continue;
    const left = leftOrTriStart[nodeIdx]!;
    if (left < 0) {
      const start = -(left + 1);
      const count = rightOrTriCount[nodeIdx]!;
      for (let i = start; i < start + count; i++) {
        const ti = triIndices[i]!;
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
        if (t >= minT && t < bestT) {
          bestT = t;
          bestTri = ti;
          bestU = u;
          bestV = v;
        }
      }
    } else {
      const right = rightOrTriCount[nodeIdx]!;
      _bvhStack[sp++] = right;
      _bvhStack[sp++] = left;
    }
  }

  return bestTri >= 0 ? { t: bestT, triIdx: bestTri, u: bestU, v: bestV } : null;
}

/**
 * Closest-hit query for Scale 2 macro hemisphere sky visibility:
 * - Excludes `selfTriIdx`.
 * - Ignores coplanar self-face hits (`t < 0.05 && dot(hitTriGeoN, gn) > 0.9`).
 * - Ignores back-face / grazing triangles (`dot(rd, hitTriGeoN) >= -0.05`).
 */
function intersectBVHClosestSky(
  bvh: FlatTriangleBVH,
  positions: Float32Array,
  indices: Uint32Array,
  triGeoN: Float32Array,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  gnx: number,
  gny: number,
  gnz: number,
  selfTriIdx: number,
  minT: number,
  maxT: number,
): number {
  if (bvh.nodeCount === 0) return -1;
  const { bounds, leftOrTriStart, rightOrTriCount, triIndices } = bvh;
  const invDx = Math.abs(dx) > 1e-12 ? 1 / dx : dx >= 0 ? 1e30 : -1e30;
  const invDy = Math.abs(dy) > 1e-12 ? 1 / dy : dy >= 0 ? 1e30 : -1e30;
  const invDz = Math.abs(dz) > 1e-12 ? 1 / dz : dz >= 0 ? 1e30 : -1e30;

  let bestT = maxT;
  let found = false;

  let sp = 0;
  _bvhStack[sp++] = 0;

  while (sp > 0) {
    const nodeIdx = _bvhStack[--sp]!;
    const left = leftOrTriStart[nodeIdx]!;
    if (left < 0) {
      if (!rayAABBHit(bounds, nodeIdx * 6, ox, oy, oz, invDx, invDy, invDz, minT, bestT)) continue;
      const start = -(left + 1);
      const count = rightOrTriCount[nodeIdx]!;
      for (let i = start; i < start + count; i++) {
        const ti = triIndices[i]!;
        if (ti === selfTriIdx) continue;
        const ho = ti * 3;
        const hnx = triGeoN[ho]!, hny = triGeoN[ho + 1]!, hnz = triGeoN[ho + 2]!;
        // Front-face occluders only (ignore back-faces / grazing edges)
        if (dx * hnx + dy * hny + dz * hnz >= -0.05) continue;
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
        if (t < minT || t >= bestT) continue;
        if (t < 0.05 && hnx * gnx + hny * gny + hnz * gnz > 0.9) continue;
        bestT = t;
        found = true;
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
        if (t1 > bestT) t1 = bestT;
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
        if (t1 > bestT) t1 = bestT;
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
          _bvhStack[sp++] = right;
          _bvhStack[sp++] = left;
        } else {
          _bvhStack[sp++] = left;
          _bvhStack[sp++] = right;
        }
      } else if (hitL) {
        _bvhStack[sp++] = left;
      } else if (hitR) {
        _bvhStack[sp++] = right;
      }
    }
  }

  return found ? bestT : -1;
}

// ---------------------------------------------------------------------------
// Scale 1: Zero-Allocation Flat CSR 3D Spatial Hash Crevice Visibility
// ---------------------------------------------------------------------------

/**
 * Compute Council #6 signed surface-convergence crevice visibility `V_crev ∈ (0, 1]`
 * for a set of surface elements (quad centroids or triangle centroids) using a flat CSR
 * 3D spatial hash with cell size `CREV_R = 2.5`.
 *
 * Skips self (`j === i`) and opposite thin-wall back-faces (`n_i · n_j <= -0.5`).
 */
export function computeCreviceVisibilityCSR(
  elemX: Float32Array,
  elemY: Float32Array,
  elemZ: Float32Array,
  elemNx: Float32Array,
  elemNy: Float32Array,
  elemNz: Float32Array,
  elemArea: Float32Array,
  elemCount: number,
): Float32Array {
  const out = new Float32Array(elemCount);
  if (elemCount === 0) return out;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < elemCount; i++) {
    const x = elemX[i]!, y = elemY[i]!, z = elemZ[i]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const invCell = 1 / CREV_R;
  const nx = Math.max(1, Math.floor((maxX - minX) * invCell) + 1);
  const ny = Math.max(1, Math.floor((maxY - minY) * invCell) + 1);
  const nz = Math.max(1, Math.floor((maxZ - minZ) * invCell) + 1);
  const denseCells = nx * ny * nz;
  const useDense = denseCells <= 262144;

  const cellX = new Int32Array(elemCount);
  const cellY = new Int32Array(elemCount);
  const cellZ = new Int32Array(elemCount);
  const strideZ = nx * ny;

  let bucketCount = denseCells;
  let hashMask = 0;
  if (!useDense) {
    let p = 1;
    const target = Math.max(16, elemCount * 2);
    while (p < target) p <<= 1;
    bucketCount = p;
    hashMask = p - 1;
  }

  const counts = new Int32Array(bucketCount);
  const elemBucket = new Int32Array(elemCount);

  for (let i = 0; i < elemCount; i++) {
    const gx = Math.floor((elemX[i]! - minX) * invCell);
    const gy = Math.floor((elemY[i]! - minY) * invCell);
    const gz = Math.floor((elemZ[i]! - minZ) * invCell);
    cellX[i] = gx;
    cellY[i] = gy;
    cellZ[i] = gz;
    const b = useDense
      ? gx + gy * nx + gz * strideZ
      : (Math.imul(gx, 73856093) ^ Math.imul(gy, 19349663) ^ Math.imul(gz, 83492791)) & hashMask;
    elemBucket[i] = b;
    counts[b] = (counts[b] ?? 0) + 1;
  }

  const offsets = new Int32Array(bucketCount + 1);
  for (let b = 0; b < bucketCount; b++) {
    offsets[b + 1] = offsets[b]! + counts[b]!;
  }
  const cursor = new Int32Array(offsets.subarray(0, bucketCount));
  const items = new Int32Array(elemCount);
  for (let i = 0; i < elemCount; i++) {
    const b = elemBucket[i]!;
    items[cursor[b]!] = i;
    cursor[b] = cursor[b]! + 1;
  }

  const invR2 = 1 / CREV_R2;
  const invH90 = 1 / H_90_MESH_REF;

  for (let i = 0; i < elemCount; i++) {
    const areaI = elemArea[i]!;
    if (areaI <= 0) {
      out[i] = 1;
      continue;
    }
    const pix = elemX[i]!, piy = elemY[i]!, piz = elemZ[i]!;
    const nix = elemNx[i]!, niy = elemNy[i]!, niz = elemNz[i]!;
    const gx = cellX[i]!, gy = cellY[i]!, gz = cellZ[i]!;

    const x0 = gx > 0 ? gx - 1 : 0;
    const x1 = gx + 1 < nx ? gx + 1 : nx - 1;
    const y0 = gy > 0 ? gy - 1 : 0;
    const y1 = gy + 1 < ny ? gy + 1 : ny - 1;
    const z0 = gz > 0 ? gz - 1 : 0;
    const z1 = gz + 1 < nz ? gz + 1 : nz - 1;

    let sum = 0;
    for (let qz = z0; qz <= z1; qz++) {
      const zOff = qz * strideZ;
      for (let qy = y0; qy <= y1; qy++) {
        const yOff = zOff + qy * nx;
        for (let qx = x0; qx <= x1; qx++) {
          const b = useDense
            ? yOff + qx
            : (Math.imul(qx, 73856093) ^ Math.imul(qy, 19349663) ^ Math.imul(qz, 83492791)) & hashMask;
          const start = offsets[b]!;
          const end = offsets[b + 1]!;
          for (let k = start; k < end; k++) {
            const j = items[k]!;
            if (j === i) continue;
            if (!useDense && (cellX[j] !== qx || cellY[j] !== qy || cellZ[j] !== qz)) continue;
            const njx = elemNx[j]!, njy = elemNy[j]!, njz = elemNz[j]!;
            if (nix * njx + niy * njy + niz * njz <= -0.5) continue;
            const dx = elemX[j]! - pix;
            const dy = elemY[j]! - piy;
            const dz = elemZ[j]! - piz;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 > 1e-8 && d2 < CREV_R2) {
              const wRad = 1 - d2 * invR2;
              const conv = (nix - njx) * dx + (niy - njy) * dy + (niz - njz) * dz;
              sum += elemArea[j]! * wRad * wRad * conv;
            }
          }
        }
      }
    }

    const H = CREV_NORM * sum;
    out[i] = H > 0 ? 1 / (1 + H * invH90) : 1;
  }

  return out;
}

// ---------------------------------------------------------------------------
// Hemisphere Cosine-Weighted Sampling & Shared Two-Scale Visibility Bake
// ---------------------------------------------------------------------------

function buildCosineHemisphereRays(count: number): Float32Array {
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count;
    const sinTheta = Math.sqrt(u);
    const cosTheta = Math.sqrt(Math.max(0, 1 - u));
    const phi = i * GOLDEN_ANGLE;
    out[i * 3] = sinTheta * Math.cos(phi);
    out[i * 3 + 1] = sinTheta * Math.sin(phi);
    out[i * 3 + 2] = cosTheta;
  }
  return out;
}

export interface TwoScaleVisibilityOptions {
  /** Macro hemisphere sky visibility ray count (default 12). */
  visRayCount?: number;
  /** Macro hemisphere sky visibility max distance `SKY_R` (default 6.0). */
  visRadius?: number;
  /** Macro hemisphere sky visibility near-field exclusion `SKY_TMIN` (default 1.5). */
  visFadeStart?: number;
  /** Optional precomputed per-vertex `crevVis` (used when computed on unmerged DC quads before merge). */
  precomputedCrevVis?: Float32Array;
  /** Skip computing `crevVis` and fill with 1.0. */
  skipCrevVis?: boolean;
}

export interface TwoScaleVisibilityResult {
  readonly skyVis: Float32Array;
  readonly crevVis: Float32Array;
  readonly vAmb: Float32Array;
  readonly bentN: Float32Array;
  readonly uniqueBakeKeys: number;
  readonly crevVisMs: number;
  readonly skyVisMs: number;
}

/**
 * Shared Two-Scale Visibility Bake for `surfacemesh-v3` (used by both `mesh-compiler.ts` and `legacy-mesh.ts`).
 *
 * Scale 1 (`crevVis`):
 *   - Reuses `opts.precomputedCrevVis` when computed on unmerged quads, otherwise runs
 *     `computeCreviceVisibilityCSR` directly over triangles (`R = 2.5`, `H_90_MESH_REF = 0.218775`).
 * Scale 2 (`skyVis`, `bentN`):
 *   - 12 cosine-weighted hemisphere rays with Council #6 near-field exclusion
 *     (`SKY_TMIN = 1.5`, `SKY_R = 6.0`).
 *   - Council #8 semantics: every ray starts at `vis = 1` and ONLY attenuates `skyVis` /
 *     tilts `bentN` on front-face hits at `t >= SKY_TMIN`. Near hits (`t < 1.5`) belong to
 *     `crevVis` and never darken `skyVis` or tilt `bentN` upward!
 *   - Spatially deduplicated by quantized `(pos, geoN)`.
 */
export function bakeTwoScaleMeshVisibility(
  positions: Float32Array,
  geoN: Float32Array,
  indices: Uint32Array,
  triGeoN: Float32Array,
  bvh: FlatTriangleBVH,
  vertexCount: number,
  triCount: number,
  opts?: TwoScaleVisibilityOptions,
): TwoScaleVisibilityResult {
  const visRayCount = opts?.visRayCount ?? 12;
  const visRadius = opts?.visRadius ?? SKY_R_DEFAULT;
  const visFadeStart = opts?.visFadeStart ?? SKY_TMIN_DEFAULT;

  const skyVis = new Float32Array(vertexCount);
  skyVis.fill(1);
  const crevVis = new Float32Array(vertexCount);
  crevVis.fill(1);
  const vAmb = new Float32Array(vertexCount);
  vAmb.fill(1);
  const bentN = new Float32Array(vertexCount * 3);
  bentN.set(geoN);

  if (vertexCount === 0 || triCount === 0) {
    return { skyVis, crevVis, vAmb, bentN, uniqueBakeKeys: 0, crevVisMs: 0, skyVisMs: 0 };
  }

  // Scale 1: Local crevice visibility
  const tCrev0 = performance.now();
  let crevVisMs = 0;
  if (opts?.precomputedCrevVis) {
    crevVis.set(opts.precomputedCrevVis);
  } else if (!opts?.skipCrevVis) {
    const elemX = new Float32Array(triCount);
    const elemY = new Float32Array(triCount);
    const elemZ = new Float32Array(triCount);
    const elemNx = new Float32Array(triCount);
    const elemNy = new Float32Array(triCount);
    const elemNz = new Float32Array(triCount);
    const elemArea = new Float32Array(triCount);

    for (let t = 0; t < triCount; t++) {
      const io = t * 3;
      const o0 = indices[io]! * 3, o1 = indices[io + 1]! * 3, o2 = indices[io + 2]! * 3;
      const x0 = positions[o0]!, y0 = positions[o0 + 1]!, z0 = positions[o0 + 2]!;
      const x1 = positions[o1]!, y1 = positions[o1 + 1]!, z1 = positions[o1 + 2]!;
      const x2 = positions[o2]!, y2 = positions[o2 + 1]!, z2 = positions[o2 + 2]!;
      elemX[t] = (x0 + x1 + x2) * (1 / 3);
      elemY[t] = (y0 + y1 + y2) * (1 / 3);
      elemZ[t] = (z0 + z1 + z2) * (1 / 3);
      elemNx[t] = triGeoN[t * 3]!;
      elemNy[t] = triGeoN[t * 3 + 1]!;
      elemNz[t] = triGeoN[t * 3 + 2]!;
      const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
      const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
      elemArea[t] = 0.5 * Math.hypot(
        e1y * e2z - e1z * e2y,
        e1z * e2x - e1x * e2z,
        e1x * e2y - e1y * e2x,
      );
    }

    const triCrev = computeCreviceVisibilityCSR(
      elemX, elemY, elemZ, elemNx, elemNy, elemNz, elemArea, triCount,
    );

    const vSum = new Float32Array(vertexCount);
    const vW = new Float32Array(vertexCount);
    for (let t = 0; t < triCount; t++) {
      const io = t * 3;
      const w = elemArea[t]!;
      const c = triCrev[t]!;
      const fnx = triGeoN[t * 3]!, fny = triGeoN[t * 3 + 1]!, fnz = triGeoN[t * 3 + 2]!;
      for (let k = 0; k < 3; k++) {
        const vi = indices[io + k]!;
        const vo = vi * 3;
        if (geoN[vo]! * fnx + geoN[vo + 1]! * fny + geoN[vo + 2]! * fnz > 0.5) {
          vSum[vi] = vSum[vi]! + c * w;
          vW[vi] = vW[vi]! + w;
        }
      }
    }
    for (let vi = 0; vi < vertexCount; vi++) {
      if (vW[vi]! > 0) crevVis[vi] = vSum[vi]! / vW[vi]!;
    }
    crevVisMs = performance.now() - tCrev0;
  }

  // Scale 2: Macro hemisphere sky visibility & bent normal (spatially deduplicated)
  const tSky0 = performance.now();
  let uniqueBakeKeys = 0;

  if (visRayCount > 0) {
    const vCentX = new Float32Array(vertexCount);
    const vCentY = new Float32Array(vertexCount);
    const vCentZ = new Float32Array(vertexCount);
    const vBestDot = new Float32Array(vertexCount);
    const vSelfTri = new Int32Array(vertexCount);
    vBestDot.fill(-2);
    vSelfTri.fill(-1);

    for (let t = 0; t < triCount; t++) {
      const io = t * 3;
      const i0 = indices[io]!;
      const i1 = indices[io + 1]!;
      const i2 = indices[io + 2]!;
      const o0 = i0 * 3, o1 = i1 * 3, o2 = i2 * 3;
      const cx = (positions[o0]! + positions[o1]! + positions[o2]!) * (1 / 3);
      const cy = (positions[o0 + 1]! + positions[o1 + 1]! + positions[o2 + 1]!) * (1 / 3);
      const cz = (positions[o0 + 2]! + positions[o1 + 2]! + positions[o2 + 2]!) * (1 / 3);
      const fnx = triGeoN[t * 3]!, fny = triGeoN[t * 3 + 1]!, fnz = triGeoN[t * 3 + 2]!;

      const d0 = geoN[o0]! * fnx + geoN[o0 + 1]! * fny + geoN[o0 + 2]! * fnz;
      if (d0 > vBestDot[i0]!) {
        vBestDot[i0] = d0; vCentX[i0] = cx; vCentY[i0] = cy; vCentZ[i0] = cz; vSelfTri[i0] = t;
      }
      const d1 = geoN[o1]! * fnx + geoN[o1 + 1]! * fny + geoN[o1 + 2]! * fnz;
      if (d1 > vBestDot[i1]!) {
        vBestDot[i1] = d1; vCentX[i1] = cx; vCentY[i1] = cy; vCentZ[i1] = cz; vSelfTri[i1] = t;
      }
      const d2 = geoN[o2]! * fnx + geoN[o2 + 1]! * fny + geoN[o2 + 2]! * fnz;
      if (d2 > vBestDot[i2]!) {
        vBestDot[i2] = d2; vCentX[i2] = cx; vCentY[i2] = cy; vCentZ[i2] = cz; vSelfTri[i2] = t;
      }
    }

    const rays = buildCosineHemisphereRays(visRayCount);
    const invRays = 1 / visRayCount;
    const fadeSpan = Math.max(1e-6, visRadius - visFadeStart);

    // Spatial deduplication keyed by quantized (pos @ 1/16, geoN @ 1/16)
    const bakeCache = new Map<string, readonly [number, number, number, number]>();

    for (let vi = 0; vi < vertexCount; vi++) {
      const co = vi * 3;
      const vx = positions[co]!, vy = positions[co + 1]!, vz = positions[co + 2]!;
      const gnx = geoN[co]!, gny = geoN[co + 1]!, gnz = geoN[co + 2]!;

      const qx = Math.round(vx * 16);
      const qy = Math.round(vy * 16);
      const qz = Math.round(vz * 16);
      const qnx = Math.round(gnx * 16);
      const qny = Math.round(gny * 16);
      const qnz = Math.round(gnz * 16);
      const key = `${qx},${qy},${qz},${qnx},${qny},${qnz}`;

      const cached = bakeCache.get(key);
      if (cached !== undefined) {
        skyVis[vi] = cached[0];
        bentN[co] = cached[1];
        bentN[co + 1] = cached[2];
        bentN[co + 2] = cached[3];
        continue;
      }
      uniqueBakeKeys++;

      const ox = vx + 0.04 * gnx;
      const oy = vy + 0.04 * gny;
      const oz = vz + 0.04 * gnz;
      const selfTri = vSelfTri[vi]!;

      // Duff et al. (2017) branchless orthonormal basis
      const sign = gnz >= 0 ? 1 : -1;
      const a = -1 / (sign + gnz);
      const b = gnx * gny * a;
      const tX = 1 + sign * gnx * gnx * a;
      const tY = sign * b;
      const tZ = -sign * gnx;
      const bX = b;
      const bY = sign + gny * gny * a;
      const bZ = -gny;

      let visSum = 0;
      let bnx = 0, bny = 0, bnz = 0;
      for (let r = 0; r < visRayCount; r++) {
        const ro = r * 3;
        const lx = rays[ro]!, ly = rays[ro + 1]!, lz = rays[ro + 2]!;
        const rdx = lx * tX + ly * bX + lz * gnx;
        const rdy = lx * tY + ly * bY + lz * gny;
        const rdz = lx * tZ + ly * bZ + lz * gnz;

        // Council #8 semantics: start ray intersection at minT = visFadeStart so near blockers
        // (owned by crevVis) cannot occlude distant blockers behind them in [visFadeStart, visRadius].
        const hitT = intersectBVHClosestSky(
          bvh, positions, indices, triGeoN,
          ox, oy, oz, rdx, rdy, rdz,
          gnx, gny, gnz,
          selfTri, visFadeStart, visRadius,
        );
        let vis = 1;
        if (hitT >= visFadeStart) {
          const s = (hitT - visFadeStart) / fadeSpan;
          const u = s < 0 ? 0 : s > 1 ? 1 : s;
          vis = u * u * (3 - 2 * u);
        }
        visSum += vis;
        bnx += vis * rdx;
        bny += vis * rdy;
        bnz += vis * rdz;
      }

      const sVal = visSum * invRays;
      const bLen = Math.hypot(bnx, bny, bnz);
      const outBx = bLen > 1e-4 ? bnx / bLen : gnx;
      const outBy = bLen > 1e-4 ? bny / bLen : gny;
      const outBz = bLen > 1e-4 ? bnz / bLen : gnz;

      skyVis[vi] = sVal;
      bentN[co] = outBx;
      bentN[co + 1] = outBy;
      bentN[co + 2] = outBz;
      bakeCache.set(key, [sVal, outBx, outBy, outBz]);
    }
  }
  const skyVisMs = performance.now() - tSky0;

  for (let vi = 0; vi < vertexCount; vi++) {
    const s = skyVis[vi]!;
    const c = crevVis[vi]!;
    vAmb[vi] = s < c ? s : c;
  }

  return { skyVis, crevVis, vAmb, bentN, uniqueBakeKeys, crevVisMs, skyVisMs };
}

/**
 * Count non-manifold or boundary undirected edges within each part using pre-crease-split
 * `geometryVertexId`. A closed oriented manifold edge MUST appear exactly once forward
 * (`posCount === 1`) and once backward (`negCount === 1`); anything else (e.g. a 4-triangle
 * pinch edge with `posCount === 2, negCount === 2`) counts as unmatched.
 */
export function computeUnmatchedHalfEdges(
  indices: Uint32Array,
  geometryVertexId: Uint32Array,
  triPartId: Uint16Array,
  triCount: number,
): number {
  if (triCount === 0) return 0;
  let maxGid = 0;
  for (let i = 0; i < geometryVertexId.length; i++) {
    const g = geometryVertexId[i]!;
    if (g > maxGid) maxGid = g;
  }
  const stride = maxGid + 1;
  // Store packed (posCount << 16) | negCount (clamped at 0xffff per direction)
  const partEdges = new Map<number, Map<number, number>>();

  for (let t = 0; t < triCount; t++) {
    const pid = triPartId[t]!;
    let edgeMap = partEdges.get(pid);
    if (!edgeMap) {
      edgeMap = new Map<number, number>();
      partEdges.set(pid, edgeMap);
    }
    const io = t * 3;
    const g0 = geometryVertexId[indices[io]!]!;
    const g1 = geometryVertexId[indices[io + 1]!]!;
    const g2 = geometryVertexId[indices[io + 2]!]!;

    for (let e = 0; e < 3; e++) {
      const a = e === 0 ? g0 : e === 1 ? g1 : g2;
      const b = e === 0 ? g1 : e === 1 ? g2 : g0;
      if (a === b) continue;
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      const key = lo * stride + hi;
      const prev = edgeMap.get(key) ?? 0;
      if (a < b) {
        const pos = Math.min(0xffff, ((prev >>> 16) & 0xffff) + 1);
        edgeMap.set(key, ((pos << 16) | (prev & 0xffff)) >>> 0);
      } else {
        const neg = Math.min(0xffff, (prev & 0xffff) + 1);
        edgeMap.set(key, ((prev & 0xffff0000) | neg) >>> 0);
      }
    }
  }

  let unmatched = 0;
  for (const edgeMap of partEdges.values()) {
    for (const packed of edgeMap.values()) {
      const pos = (packed >>> 16) & 0xffff;
      const neg = packed & 0xffff;
      if (pos !== 1 || neg !== 1) {
        unmatched++;
      }
    }
  }
  return unmatched;
}

/** Maximum cosine across all 3 angles of a triangle (smaller maxCos <=> larger minimum angle). */
function maxTriAngleCos(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
): number {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const bcx = cx - bx, bcy = cy - by, bcz = cz - bz;
  const lAB = Math.hypot(abx, aby, abz);
  const lAC = Math.hypot(acx, acy, acz);
  const lBC = Math.hypot(bcx, bcy, bcz);
  if (lAB < 1e-8 || lAC < 1e-8 || lBC < 1e-8) return 2;
  const cA = (abx * acx + aby * acy + abz * acz) / (lAB * lAC);
  const cB = (-abx * bcx - aby * bcy - abz * bcz) / (lAB * lBC);
  const cC = (acx * bcx + acy * bcy + acz * bcz) / (lAC * lBC);
  return cA > cB ? (cA > cC ? cA : cC) : (cB > cC ? cB : cC);
}

/** Return the minimum interior angle of a triangle in degrees. */
export function minTriAngleDeg(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number,
): number {
  const mc = maxTriAngleCos(ax, ay, az, bx, by, bz, cx, cy, cz);
  if (mc >= 2) return 0;
  const clamped = mc < -1 ? -1 : mc > 1 ? 1 : mc;
  return (Math.acos(clamped) * 180) / Math.PI;
}

// ---------------------------------------------------------------------------
// Per-Part Tile-Pruned Manifold QEF Dual Contouring Extraction
// ---------------------------------------------------------------------------

interface ExtractedPartMesh {
  readonly part: PlacedPartIR;
  readonly vertCount: number;
  readonly verts: Float32Array;
  readonly tris: Uint32Array;
  readonly triCount: number;
  /** Sign-change quads emitted in step 4 (for bounded coplanar quad merging). */
  readonly quads: Int32Array; // [a, b, c, d, axisFlag, ...] length quadCount * 5
  readonly quadCount: number;
  /** Retained per-8³-tile evaluator cache reused across Stages B1, B2, and B3. */
  readonly getTileEv: (wx: number, wy: number, wz: number) => TilePartEvaluator;
}

function extractPartManifoldDC(
  ev: SceneEvaluator,
  part: PlacedPartIR,
  packOffset: readonly [number, number, number],
  opts: Required<
    Pick<MeshCompileOptions, 'cellStep' | 'phaseOffset' | 'coarseBand' | 'qefSvdTrunc'>
  >,
  counters: {
    coarseActiveCells: number;
    fineSignChangeCells: number;
    splitCells: number;
    qefFallbacks: number;
    qefClamped: number;
    degenerateSkipped: number;
  },
): ExtractedPartMesh {
  const h = opts.cellStep;
  const invH = 1 / h;
  const phase = opts.phaseOffset * h;
  const b = part.worldBounds;
  const pad = 1.25;
  const cMinX = Math.floor(b.minX - pad);
  const cMaxX = Math.ceil(b.maxX + pad);
  const cMinY = Math.floor(b.minY - pad);
  const cMaxY = Math.ceil(b.maxY + pad);
  const cMinZ = Math.floor(b.minZ - pad);
  const cMaxZ = Math.ceil(b.maxZ + pad);

  const band = Math.min(2.5, Math.max(opts.coarseBand, 0.9 / Math.max(0.25, part.node.minLip)));

  const fMinX = Math.floor((cMinX - 1 - phase) * invH);
  const fMaxX = Math.ceil((cMaxX + 1 - phase) * invH);
  const fMinY = Math.floor((cMinY - 1 - phase) * invH);
  const fMaxY = Math.ceil((cMaxY + 1 - phase) * invH);
  const fMinZ = Math.floor((cMinZ - 1 - phase) * invH);
  const fMaxZ = Math.ceil((cMaxZ + 1 - phase) * invH);

  const nx = Math.max(2, fMaxX - fMinX + 1);
  const ny = Math.max(2, fMaxY - fMinY + 1);
  const nz = Math.max(2, fMaxZ - fMinZ + 1);
  const cnx = nx - 1;
  const cny = ny - 1;
  const cnz = nz - 1;
  const cStrideZ = cnx * cny;
  const gStrideZ = nx * ny;

  const activeCellMask = new Uint8Array(cnx * cny * cnz);
  const activeCells: number[] = [];

  // Tile-indexed evaluator cache (8³ world tiles) so both Step 1 & Step 2-3 reuse pruned DAGs!
  const tNx = Math.ceil((cMaxX - cMinX + 1) / TILE_SIZE);
  const tNy = Math.ceil((cMaxY - cMinY + 1) / TILE_SIZE);
  const tNz = Math.ceil((cMaxZ - cMinZ + 1) / TILE_SIZE);
  const tileCache = new Array<TilePartEvaluator | null>(tNx * tNy * tNz).fill(null);
  const getTileEv = (wx: number, wy: number, wz: number): TilePartEvaluator => {
    let tx = Math.floor((wx - cMinX) / TILE_SIZE);
    let ty = Math.floor((wy - cMinY) / TILE_SIZE);
    let tz = Math.floor((wz - cMinZ) / TILE_SIZE);
    if (tx < 0) tx = 0; else if (tx >= tNx) tx = tNx - 1;
    if (ty < 0) ty = 0; else if (ty >= tNy) ty = tNy - 1;
    if (tz < 0) tz = 0; else if (tz >= tNz) tz = tNz - 1;
    const ti = tx + ty * tNx + tz * tNx * tNy;
    let cached = tileCache[ti];
    if (cached === null || cached === undefined) {
      const x0 = cMinX + tx * TILE_SIZE;
      const y0 = cMinY + ty * TILE_SIZE;
      const z0 = cMinZ + tz * TILE_SIZE;
      cached = ev.createTileEvaluator(
        part.id,
        x0 - 1.5, y0 - 1.5, z0 - 1.5,
        x0 + TILE_SIZE + 0.5, y0 + TILE_SIZE + 0.5, z0 + TILE_SIZE + 0.5,
      );
      tileCache[ti] = cached;
    }
    return cached;
  };

  // Step 1: Coarse h=1.0 narrow-band pass using 8³ tile-pruned scalar-only SDF evaluation
  const tileHalfDiag = Math.sqrt(3) * (TILE_SIZE * 0.5) + 1.0 + band;
  for (let tz = cMinZ; tz <= cMaxZ; tz += TILE_SIZE) {
    const tzEnd = Math.min(cMaxZ, tz + TILE_SIZE - 1);
    for (let ty = cMinY; ty <= cMaxY; ty += TILE_SIZE) {
      const tyEnd = Math.min(cMaxY, ty + TILE_SIZE - 1);
      for (let tx = cMinX; tx <= cMaxX; tx += TILE_SIZE) {
        const txEnd = Math.min(cMaxX, tx + TILE_SIZE - 1);
        const tileEv = getTileEv(tx, ty, tz);
        if (tileEv.isEmpty) continue;

        // Exact-only tile rejection when distance at center exceeds tile half-diagonal + band
        if (tileEv.isExact) {
          const dC = tileEv.evalScalarAtWorld(
            0.5 * (tx + txEnd),
            0.5 * (ty + tyEnd),
            0.5 * (tz + tzEnd),
          );
          if (dC > tileHalfDiag || dC < -tileHalfDiag) continue;
        }

        for (let gz = tz; gz <= tzEnd; gz++) {
          for (let gy = ty; gy <= tyEnd; gy++) {
            for (let gx = tx; gx <= txEnd; gx++) {
              const d = tileEv.evalScalarAtWorld(gx, gy, gz);
              if (d > band || d < -band) continue;
              counters.coarseActiveCells++;
              const fx0 = Math.max(0, Math.floor((gx - 0.5 - phase) * invH) - fMinX);
              const fx1 = Math.min(cnx - 1, Math.floor((gx + 0.5 - phase) * invH) - fMinX + 1);
              const fy0 = Math.max(0, Math.floor((gy - 0.5 - phase) * invH) - fMinY);
              const fy1 = Math.min(cny - 1, Math.floor((gy + 0.5 - phase) * invH) - fMinY + 1);
              const fz0 = Math.max(0, Math.floor((gz - 0.5 - phase) * invH) - fMinZ);
              const fz1 = Math.min(cnz - 1, Math.floor((gz + 0.5 - phase) * invH) - fMinZ + 1);
              for (let fz = fz0; fz <= fz1; fz++) {
                const zOff = fz * cStrideZ;
                for (let fy = fy0; fy <= fy1; fy++) {
                  const yOff = zOff + fy * cnx;
                  for (let fx = fx0; fx <= fx1; fx++) {
                    const ci = yOff + fx;
                    if (activeCellMask[ci] === 0) {
                      activeCellMask[ci] = 1;
                      activeCells.push(ci);
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  if (activeCells.length === 0) {
    return {
      part,
      vertCount: 0,
      verts: new Float32Array(0),
      tris: new Uint32Array(0),
      triCount: 0,
      quads: new Int32Array(0),
      quadCount: 0,
      getTileEv,
    };
  }

  // Step 2: Deduplicated scalar-only quarter-phase lattice corner distances (NaN = unevaluated)
  const cornerD = new Float32Array(nx * ny * nz);
  cornerD.fill(Number.NaN);
  const evalCorner = (fx: number, fy: number, fz: number): number => {
    const gi = fx + fy * nx + fz * gStrideZ;
    let v = cornerD[gi]!;
    if (v !== v) {
      const wx = (fMinX + fx) * h + phase;
      const wy = (fMinY + fy) * h + phase;
      const wz = (fMinZ + fz) * h + phase;
      v = getTileEv(wx, wy, wz).evalScalarAtWorld(wx, wy, wz);
      cornerD[gi] = v;
    }
    return v;
  };

  const cellVert = new Int32Array(cnx * cny * cnz);
  cellVert.fill(-1);
  // Maps cell index -> Int32Array(12) mapping each sign-changing cube edge index (0..11) to its dual vertex ID.
  const splitCellEdgeVerts = new Map<number, Int32Array>();

  const vertCoords: number[] = [];
  const ata = new Float64Array(6);
  const atb = new Float64Array(3);
  const crossPx: number[] = [];
  const crossPy: number[] = [];
  const crossPz: number[] = [];
  const crossNx: number[] = [];
  const crossNy: number[] = [];
  const crossNz: number[] = [];
  const cellCornerD = new Float64Array(8);

  const pxOff = packOffset[0];
  const pyOff = packOffset[1];
  const pzOff = packOffset[2];

  // Step 3: Solve QEF dual vertices per inside-corner connected component.
  // Cache each unique grid edge crossing `(gx, gy, gz, axis)` so adjacent cells sharing an
  // edge evaluate root-finding + gradient ONCE instead of 4×!
  const edgeStrideX = 3;
  const edgeStrideY = nx * 3;
  const edgeStrideZ = gStrideZ * 3;
  const edgePosCache = new Map<number, readonly [number, number, number, number, number, number]>();
  const geoNScratch = new Float64Array(3);

  const getEdgeCrossing = (
    tileEv: TilePartEvaluator,
    fxA: number, fyA: number, fzA: number,
    fxB: number, fyB: number, fzB: number,
    dA: number, dB: number,
  ): readonly [number, number, number, number, number, number] => {
    const loX = fxA < fxB ? fxA : fxB;
    const loY = fyA < fyB ? fyA : fyB;
    const loZ = fzA < fzB ? fzA : fzB;
    const axis = fxA !== fxB ? 0 : fyA !== fyB ? 1 : 2;
    const key = loX * edgeStrideX + loY * edgeStrideY + loZ * edgeStrideZ + axis;
    let cached = edgePosCache.get(key);
    if (cached !== undefined) return cached;
    const ax = (fMinX + fxA) * h + phase;
    const ay = (fMinY + fyA) * h + phase;
    const az = (fMinZ + fzA) * h + phase;
    const bx = (fMinX + fxB) * h + phase;
    const by = (fMinY + fyB) * h + phase;
    const bz = (fMinZ + fzB) * h + phase;
    const t = solveEdgeCrossingT(tileEv, ax, ay, az, bx, by, bz, dA, dB);
    const ex = ax + t * (bx - ax);
    const ey = ay + t * (by - ay);
    const ez = az + t * (bz - az);
    tileEv.evalGeoNormalAtWorld(ex, ey, ez, geoNScratch);
    cached = [ex, ey, ez, geoNScratch[0]!, geoNScratch[1]!, geoNScratch[2]!];
    edgePosCache.set(key, cached);
    return cached;
  };
  // Pre-scan sign-changing cells and resolve consistent saddle-face pairings.
  // Theorem: every non-manifold 4-quad edge (vA, vB) in Manifold DC occurs IFF the shared
  // saddle face f between cells A and B maps all 4 of its edges to ONE cycle in A AND ONE
  // cycle in B. Flipping f splits both cycles into 2 (+2 total dual vertices) and can never
  // merge any other cycle, so a single bounded relaxation mathematically guarantees 0 pinch edges.
  interface SignChangeCell {
    readonly ci: number;
    readonly fx: number;
    readonly fy: number;
    readonly fz: number;
    readonly insideMask: number;
    readonly cornerD: Float64Array;
    readonly faceRules: boolean[];
    edgeComps: Int8Array;
  }

  const signCells: SignChangeCell[] = [];
  const ciToSignIdx = new Map<number, number>();
  const saddleFaceRule = new Map<number, boolean>();
  const cellFaceKey = (fx: number, fy: number, fz: number, f: number): number => {
    // Map each of the 6 faces to its unique canonical (-X/-Y/-Z) owner cell + axis (0,1,2)
    let ox = fx, oy = fy, oz = fz, axis = 0;
    if (f === 0) { axis = 0; }
    else if (f === 1) { ox = fx + 1; axis = 0; }
    else if (f === 2) { axis = 1; }
    else if (f === 3) { oy = fy + 1; axis = 1; }
    else if (f === 4) { axis = 2; }
    else { oz = fz + 1; axis = 2; }
    return (ox + oy * (cnx + 1) + oz * (cnx + 1) * (cny + 1)) * 3 + axis;
  };
  const oppFaceOf = [1, 0, 3, 2, 5, 4] as const;
  const faceDx = [-1, 1, 0, 0, 0, 0] as const;
  const faceDy = [0, 0, -1, 1, 0, 0] as const;
  const faceDz = [0, 0, 0, 0, -1, 1] as const;

  const cornerScratch = new Float64Array(8);
  for (let ai = 0; ai < activeCells.length; ai++) {
    const ci = activeCells[ai]!;
    const fz = (ci / cStrideZ) | 0;
    const rem = ci - fz * cStrideZ;
    const fy = (rem / cnx) | 0;
    const fx = rem - fy * cnx;

    let insideMask = 0;
    for (let c = 0; c < 8; c++) {
      const d = evalCorner(fx + CORNER_DX[c]!, fy + CORNER_DY[c]!, fz + CORNER_DZ[c]!);
      cornerScratch[c] = d;
      if (d <= OCCUPANCY_EPS) insideMask |= 1 << c;
    }
    if (insideMask === 0 || insideMask === 0xff) continue;
    counters.fineSignChangeCells++;

    const cd = cornerScratch.slice();
    const cachedComps = NON_SADDLE_EDGE_COMPS[insideMask]!;
    let faceRules: boolean[];
    let edgeComps: Int8Array;
    if (cachedComps !== null) {
      faceRules = ALL_TRUE_FACE_RULES;
      edgeComps = cachedComps;
    } else {
      faceRules = [true, true, true, true, true, true];
      for (let f = 0; f < 6; f++) {
        if (!isSaddleFaceMask(insideMask, f)) continue;
        const fKey = cellFaceKey(fx, fy, fz, f);
        let rule = saddleFaceRule.get(fKey);
        if (rule === undefined) {
          const fc = CUBE_FACES[f]!.corners;
          const d0 = cd[fc[0]]!, d1 = cd[fc[1]]!, d2 = cd[fc[2]]!, d3 = cd[fc[3]]!;
          const denom = d0 + d2 - d1 - d3;
          if (Math.abs(denom) > 1e-12) {
            rule = (d0 * d2 - d1 * d3) / denom <= OCCUPANCY_EPS;
          } else {
            const cMinWX = (fMinX + fx) * h + phase;
            const cMinWY = (fMinY + fy) * h + phase;
            const cMinWZ = (fMinZ + fz) * h + phase;
            const mx = cMinWX + 0.25 * h * (CORNER_DX[fc[0]]! + CORNER_DX[fc[1]]! + CORNER_DX[fc[2]]! + CORNER_DX[fc[3]]!);
            const my = cMinWY + 0.25 * h * (CORNER_DY[fc[0]]! + CORNER_DY[fc[1]]! + CORNER_DY[fc[2]]! + CORNER_DY[fc[3]]!);
            const mz = cMinWZ + 0.25 * h * (CORNER_DZ[fc[0]]! + CORNER_DZ[fc[1]]! + CORNER_DZ[fc[2]]! + CORNER_DZ[fc[3]]!);
            rule = getTileEv(cMinWX, cMinWY, cMinWZ).evalScalarAtWorld(mx, my, mz) <= OCCUPANCY_EPS;
          }
          saddleFaceRule.set(fKey, rule);
        }
        faceRules[f] = rule;
      }
      edgeComps = buildCellEdgeComponents(insideMask, faceRules);
    }

    const sIdx = signCells.length;
    ciToSignIdx.set(ci, sIdx);
    signCells.push({
      ci,
      fx,
      fy,
      fz,
      insideMask,
      cornerD: cd,
      faceRules,
      edgeComps,
    });
  }

  // Flip any mutually self-merged saddle face until no shared face pinches 4 quads onto one edge.
  if (saddleFaceRule.size > 0) {
    let flipped = true;
    while (flipped) {
      flipped = false;
      for (let si = 0; si < signCells.length; si++) {
        const cellA = signCells[si]!;
        for (let f = 1; f < 6; f += 2) {
          if (!isSaddleFaceMask(cellA.insideMask, f)) continue;
          const feA = CUBE_FACES[f]!.edges;
          const compA0 = cellA.edgeComps[feA[0]]!;
          if (
            cellA.edgeComps[feA[1]]! !== compA0 ||
            cellA.edgeComps[feA[2]]! !== compA0 ||
            cellA.edgeComps[feA[3]]! !== compA0
          ) {
            continue;
          }
          const nfx = cellA.fx + faceDx[f]!;
          const nfy = cellA.fy + faceDy[f]!;
          const nfz = cellA.fz + faceDz[f]!;
          if (nfx < 0 || nfy < 0 || nfz < 0 || nfx >= cnx || nfy >= cny || nfz >= cnz) continue;
          const nbSi = ciToSignIdx.get(nfx + nfy * cnx + nfz * cStrideZ);
          if (nbSi === undefined) continue;
          const cellB = signCells[nbSi]!;
          const oppF = oppFaceOf[f]!;
          const feB = CUBE_FACES[oppF]!.edges;
          const compB0 = cellB.edgeComps[feB[0]]!;
          if (
            cellB.edgeComps[feB[1]]! !== compB0 ||
            cellB.edgeComps[feB[2]]! !== compB0 ||
            cellB.edgeComps[feB[3]]! !== compB0
          ) {
            continue;
          }
          const nextRule = !cellA.faceRules[f]!;
          cellA.faceRules[f] = nextRule;
          cellB.faceRules[oppF] = nextRule;
          cellA.edgeComps = buildCellEdgeComponents(cellA.insideMask, cellA.faceRules);
          cellB.edgeComps = buildCellEdgeComponents(cellB.insideMask, cellB.faceRules);
          flipped = true;
        }
      }
    }
  }

  for (let si = 0; si < signCells.length; si++) {
    const sc = signCells[si]!;
    const { ci, fx, fy, fz, cornerD: cd, edgeComps } = sc;
    for (let c = 0; c < 8; c++) cellCornerD[c] = cd[c]!;

    const cMinWX = (fMinX + fx) * h + phase;
    const cMinWY = (fMinY + fy) * h + phase;
    const cMinWZ = (fMinZ + fz) * h + phase;
    const cMaxWX = cMinWX + h;
    const cMaxWY = cMinWY + h;
    const cMaxWZ = cMinWZ + h;
    const tileEv = getTileEv(cMinWX, cMinWY, cMinWZ);

    let numComps = 0;
    for (let e = 0; e < 12; e++) {
      if (edgeComps[e]! + 1 > numComps) numComps = edgeComps[e]! + 1;
    }

    const isSplit = numComps > 1;
    let splitLut: Int32Array | null = null;
    if (isSplit) {
      counters.splitCells++;
      splitLut = new Int32Array(12);
      splitLut.fill(-1);
      splitCellEdgeVerts.set(ci, splitLut);
    }

    for (let cm = 0; cm < numComps; cm++) {
      crossPx.length = 0;
      crossPy.length = 0;
      crossPz.length = 0;
      crossNx.length = 0;
      crossNy.length = 0;
      crossNz.length = 0;

      for (let e = 0; e < 12; e++) {
        if (edgeComps[e]! !== cm) continue;
        const [a, bCorner] = CUBE_EDGES[e]!;
        const cr = getEdgeCrossing(
          tileEv,
          fx + CORNER_DX[a]!, fy + CORNER_DY[a]!, fz + CORNER_DZ[a]!,
          fx + CORNER_DX[bCorner]!, fy + CORNER_DY[bCorner]!, fz + CORNER_DZ[bCorner]!,
          cellCornerD[a]!,
          cellCornerD[bCorner]!,
        );
        crossPx.push(cr[0]);
        crossPy.push(cr[1]);
        crossPz.push(cr[2]);
        crossNx.push(cr[3]);
        crossNy.push(cr[4]);
        crossNz.push(cr[5]);
      }

      const m = crossPx.length;
      if (m === 0) continue;

      let pAvgX = 0, pAvgY = 0, pAvgZ = 0;
      for (let i = 0; i < m; i++) {
        pAvgX += crossPx[i]!;
        pAvgY += crossPy[i]!;
        pAvgZ += crossPz[i]!;
      }
      pAvgX /= m;
      pAvgY /= m;
      pAvgZ /= m;

      ata.fill(0);
      atb.fill(0);
      for (let i = 0; i < m; i++) {
        const gnx = crossNx[i]!, gny = crossNy[i]!, gnz = crossNz[i]!;
        const dx = crossPx[i]! - pAvgX;
        const dy = crossPy[i]! - pAvgY;
        const dz = crossPz[i]! - pAvgZ;
        const bi = gnx * dx + gny * dy + gnz * dz;
        ata[0]! += gnx * gnx;
        ata[1]! += gnx * gny;
        ata[2]! += gnx * gnz;
        ata[3]! += gny * gny;
        ata[4]! += gny * gnz;
        ata[5]! += gnz * gnz;
        atb[0]! += gnx * bi;
        atb[1]! += gny * bi;
        atb[2]! += gnz * bi;
      }

      const solved = solveQef3x3(
        ata,
        atb,
        pAvgX,
        pAvgY,
        pAvgZ,
        cMinWX,
        cMaxWX,
        cMinWY,
        cMaxWY,
        cMinWZ,
        cMaxWZ,
        opts.qefSvdTrunc,
      );
      if (solved.fallback) counters.qefFallbacks++;
      if (solved.clamped) counters.qefClamped++;

      const vId = (vertCoords.length / 3) | 0;
      vertCoords.push(solved.x + pxOff, solved.y + pyOff, solved.z + pzOff);

      if (splitLut !== null) {
        for (let e = 0; e < 12; e++) {
          if (edgeComps[e]! === cm) splitLut[e] = vId;
        }
      } else {
        cellVert[ci] = vId;
      }
    }
  }

  const vertCount = (vertCoords.length / 3) | 0;
  const verts = new Float32Array(vertCoords);

  const getCellEdgeVert = (fx: number, fy: number, fz: number, cubeEdgeIdx: number): number => {
    if (fx < 0 || fy < 0 || fz < 0 || fx >= cnx || fy >= cny || fz >= cnz) return -1;
    const ci = fx + fy * cnx + fz * cStrideZ;
    const v = cellVert[ci]!;
    if (v >= 0) return v;
    const lut = splitCellEdgeVerts.get(ci);
    if (!lut) return -1;
    return lut[cubeEdgeIdx] ?? -1;
  };

  // Emit raw quads (kept intact so coplanar flat quads can be merged before triangulation!)
  const quadList: number[] = [];
  const pushQuad = (v0: number, v1: number, v2: number, v3: number, flip: boolean, axisTag: number): void => {
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) return;
    const a = v0;
    const bV = flip ? v3 : v1;
    const c = v2;
    const d = flip ? v1 : v3;
    if (a === bV || bV === c || c === d || d === a) return;
    quadList.push(a, bV, c, d, axisTag);
  };

  for (let ai = 0; ai < activeCells.length; ai++) {
    const ci = activeCells[ai]!;
    const fz = (ci / cStrideZ) | 0;
    const rem = ci - fz * cStrideZ;
    const fy = (rem / cnx) | 0;
    const fx = rem - fy * cnx;
    if (fx === 0 || fy === 0 || fz === 0) continue;

    const d0 = cornerD[fx + fy * nx + fz * gStrideZ]!;
    if (d0 !== d0) continue;
    const in0 = d0 <= OCCUPANCY_EPS;

    // Primal X edge (fx,fy,fz)->(fx+1,fy,fz) is cube edge 3, 1, 0, 2 in the 4 incident cells.
    const dX = cornerD[fx + 1 + fy * nx + fz * gStrideZ]!;
    if (dX === dX && (dX <= OCCUPANCY_EPS) !== in0) {
      pushQuad(
        getCellEdgeVert(fx, fy - 1, fz - 1, 3),
        getCellEdgeVert(fx, fy, fz - 1, 2),
        getCellEdgeVert(fx, fy, fz, 0),
        getCellEdgeVert(fx, fy - 1, fz, 1),
        !in0,
        in0 ? 0 : 1,
      );
    }

    // Primal Y edge (fx,fy,fz)->(fx,fy+1,fz) is cube edge 7, 5, 4, 6 in the 4 incident cells.
    const dY = cornerD[fx + (fy + 1) * nx + fz * gStrideZ]!;
    if (dY === dY && (dY <= OCCUPANCY_EPS) !== in0) {
      pushQuad(
        getCellEdgeVert(fx - 1, fy, fz - 1, 7),
        getCellEdgeVert(fx - 1, fy, fz, 5),
        getCellEdgeVert(fx, fy, fz, 4),
        getCellEdgeVert(fx, fy, fz - 1, 6),
        !in0,
        in0 ? 2 : 3,
      );
    }

    // Primal Z edge (fx,fy,fz)->(fx,fy,fz+1) is cube edge 11, 10, 8, 9 in the 4 incident cells.
    const dZ = cornerD[fx + fy * nx + (fz + 1) * gStrideZ]!;
    if (dZ === dZ && (dZ <= OCCUPANCY_EPS) !== in0) {
      pushQuad(
        getCellEdgeVert(fx - 1, fy - 1, fz, 11),
        getCellEdgeVert(fx, fy - 1, fz, 10),
        getCellEdgeVert(fx, fy, fz, 8),
        getCellEdgeVert(fx - 1, fy, fz, 9),
        !in0,
        in0 ? 4 : 5,
      );
    }
  }

  return {
    part,
    vertCount,
    verts,
    tris: new Uint32Array(0),
    triCount: 0,
    quads: new Int32Array(quadList),
    quadCount: (quadList.length / 5) | 0,
    getTileEv,
  };
}

// ---------------------------------------------------------------------------
// Watertight Conforming Boundary-Ring Flat Quad Merging
// ---------------------------------------------------------------------------

interface FlatQuadRec {
  a: number;
  b: number;
  c: number;
  d: number;
  planeAxis: 0 | 1 | 2;
  planeSign: 1 | -1;
  planeCoord: number;
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  flags: number;
  matId: number;
  partId: number;
  crevVis: number;
}

interface MergedFlatRect {
  readonly a: number;
  readonly b: number;
  readonly c: number;
  readonly d: number;
  readonly planeAxis: 0 | 1 | 2;
  readonly planeSign: 1 | -1;
  readonly planeCoord: number;
  readonly u0: number;
  readonly u1: number;
  readonly v0: number;
  readonly v1: number;
  readonly flags: number;
  readonly matId: number;
  readonly crevVis: number;
  /** Full ordered perimeter DC vertex IDs around rectangle (length 4 for unmerged/non-snapped). */
  readonly ring: readonly number[];
  readonly isMerged: boolean;
}

/**
 * Merge strictly coplanar `MESH_FLAG_PLANAR` quads agreeing in
 * `(planeAxis, planeSign, planeCoord, flags, matId)` AND `crevVis` homogeneity
 * (`maxCrev - minCrev <= CREV_MERGE_TOL`), capped at `maxFlatEdge`.
 *
 * Returns merged rectangles with full perimeter rings so the caller can enforce
 * the Zero T-Junctions theorem (`keepVert` + centroid fan when `k > 4`).
 */
function mergeCoplanarFlatQuads(
  quads: FlatQuadRec[],
  maxFlatEdge: number,
): { rects: MergedFlatRect[]; mergedCount: number } {
  const out: MergedFlatRect[] = [];
  if (quads.length === 0) return { rects: out, mergedCount: 0 };

  if (maxFlatEdge <= 0.55) {
    for (let i = 0; i < quads.length; i++) {
      const q = quads[i]!;
      out.push({
        a: q.a, b: q.b, c: q.c, d: q.d,
        planeAxis: q.planeAxis, planeSign: q.planeSign, planeCoord: q.planeCoord,
        u0: q.u0, u1: q.u1, v0: q.v0, v1: q.v1,
        flags: q.flags, matId: q.matId, crevVis: q.crevVis,
        ring: [q.a, q.b, q.c, q.d],
        isMerged: false,
      });
    }
    return { rects: out, mergedCount: 0 };
  }

  // Group by integer key: (planeAxis, planeSign, quantized planeCoord, flags, matId)
  const groups = new Map<number, FlatQuadRec[]>();
  for (let i = 0; i < quads.length; i++) {
    const q = quads[i]!;
    const qPlane = Math.round(q.planeCoord * 1000);
    const key =
      (qPlane + 1048576) * 131072 +
      (q.matId << 9) +
      (q.flags << 3) +
      (q.planeAxis << 1) +
      (q.planeSign > 0 ? 1 : 0);
    let g = groups.get(key);
    if (!g) {
      g = [];
      groups.set(key, g);
    }
    g.push(q);
  }

  let mergedCount = 0;
  const EPS = 1e-3;
  const step = 0.5;
  const maxCells = Math.max(1, Math.floor((maxFlatEdge + EPS) / step));

  for (const group of groups.values()) {
    if (group.length === 1) {
      const q = group[0]!;
      out.push({
        a: q.a, b: q.b, c: q.c, d: q.d,
        planeAxis: q.planeAxis, planeSign: q.planeSign, planeCoord: q.planeCoord,
        u0: q.u0, u1: q.u1, v0: q.v0, v1: q.v1,
        flags: q.flags, matId: q.matId, crevVis: q.crevVis,
        ring: [q.a, q.b, q.c, q.d],
        isMerged: false,
      });
      continue;
    }

    let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
    const gridQuads: Array<{ q: FlatQuadRec; gu0: number; gv0: number }> = [];

    for (let i = 0; i < group.length; i++) {
      const q = group[i]!;
      const gu0 = Math.round(q.u0 / step);
      const gu1 = Math.round(q.u1 / step);
      const gv0 = Math.round(q.v0 / step);
      const gv1 = Math.round(q.v1 / step);
      const snapped =
        gu1 - gu0 === 1 &&
        gv1 - gv0 === 1 &&
        Math.abs(gu0 * step - q.u0) < 0.01 &&
        Math.abs(gu1 * step - q.u1) < 0.01 &&
        Math.abs(gv0 * step - q.v0) < 0.01 &&
        Math.abs(gv1 * step - q.v1) < 0.01;
      if (!snapped) {
        out.push({
          a: q.a, b: q.b, c: q.c, d: q.d,
          planeAxis: q.planeAxis, planeSign: q.planeSign, planeCoord: q.planeCoord,
          u0: q.u0, u1: q.u1, v0: q.v0, v1: q.v1,
          flags: q.flags, matId: q.matId, crevVis: q.crevVis,
          ring: [q.a, q.b, q.c, q.d],
          isMerged: false,
        });
        continue;
      }
      gridQuads.push({ q, gu0, gv0 });
      if (gu0 < minU) minU = gu0;
      if (gu1 > maxU) maxU = gu1;
      if (gv0 < minV) minV = gv0;
      if (gv1 > maxV) maxV = gv1;
    }

    if (gridQuads.length === 0) continue;
    const gw = maxU - minU;
    const gh = maxV - minV;
    if (gw <= 0 || gh <= 0 || gw * gh > 262144) {
      for (let i = 0; i < gridQuads.length; i++) {
        const q = gridQuads[i]!.q;
        out.push({
          a: q.a, b: q.b, c: q.c, d: q.d,
          planeAxis: q.planeAxis, planeSign: q.planeSign, planeCoord: q.planeCoord,
          u0: q.u0, u1: q.u1, v0: q.v0, v1: q.v1,
          flags: q.flags, matId: q.matId, crevVis: q.crevVis,
          ring: [q.a, q.b, q.c, q.d],
          isMerged: false,
        });
      }
      continue;
    }

    const grid = new Int32Array(gw * gh);
    for (let i = 0; i < gridQuads.length; i++) {
      const gq = gridQuads[i]!;
      const cellIdx = (gq.gv0 - minV) * gw + (gq.gu0 - minU);
      if (grid[cellIdx] === 0) {
        grid[cellIdx] = i + 1;
      } else {
        const q = gq.q;
        out.push({
          a: q.a, b: q.b, c: q.c, d: q.d,
          planeAxis: q.planeAxis, planeSign: q.planeSign, planeCoord: q.planeCoord,
          u0: q.u0, u1: q.u1, v0: q.v0, v1: q.v1,
          flags: q.flags, matId: q.matId, crevVis: q.crevVis,
          ring: [q.a, q.b, q.c, q.d],
          isMerged: false,
        });
      }
    }

    const used = new Uint8Array(gw * gh);
    const quadAt = (cx: number, cy: number): FlatQuadRec => gridQuads[grid[cy * gw + cx]! - 1]!.q;

    for (let y = 0; y < gh; y++) {
      for (let x = 0; x < gw; x++) {
        const idx = y * gw + x;
        if (grid[idx] === 0 || used[idx] !== 0) continue;
        const q0 = quadAt(x, y);
        let minC = q0.crevVis;
        let maxC = q0.crevVis;
        let sumC = q0.crevVis;

        let rectW = 1;
        while (x + rectW < gw && rectW < maxCells) {
          const ni = y * gw + (x + rectW);
          if (grid[ni] === 0 || used[ni] !== 0) break;
          const prevQ = quadAt(x + rectW - 1, y);
          const nextQ = quadAt(x + rectW, y);
          // Require shared manifold internal edge (handles split DC cells safely)
          if (prevQ.b !== nextQ.a || prevQ.c !== nextQ.d) break;
          const nc = nextQ.crevVis;
          const nMin = nc < minC ? nc : minC;
          const nMax = nc > maxC ? nc : maxC;
          if (nMax - nMin > CREV_MERGE_TOL) break;
          minC = nMin;
          maxC = nMax;
          sumC += nc;
          rectW++;
        }

        let rectH = 1;
        while (y + rectH < gh && rectH < maxCells) {
          let rowOk = true;
          let rowMin = minC;
          let rowMax = maxC;
          let rowSum = 0;
          for (let dx = 0; dx < rectW; dx++) {
            const ni = (y + rectH) * gw + (x + dx);
            if (grid[ni] === 0 || used[ni] !== 0) {
              rowOk = false;
              break;
            }
            const curQ = quadAt(x + dx, y + rectH);
            const belowQ = quadAt(x + dx, y + rectH - 1);
            if (belowQ.d !== curQ.a || belowQ.c !== curQ.b) {
              rowOk = false;
              break;
            }
            if (dx > 0) {
              const leftQ = quadAt(x + dx - 1, y + rectH);
              if (leftQ.b !== curQ.a || leftQ.c !== curQ.d) {
                rowOk = false;
                break;
              }
            }
            const nc = curQ.crevVis;
            if (nc < rowMin) rowMin = nc;
            if (nc > rowMax) rowMax = nc;
            if (rowMax - rowMin > CREV_MERGE_TOL) {
              rowOk = false;
              break;
            }
            rowSum += nc;
          }
          if (!rowOk) break;
          minC = rowMin;
          maxC = rowMax;
          sumC += rowSum;
          rectH++;
        }

        for (let dy = 0; dy < rectH; dy++) {
          for (let dx = 0; dx < rectW; dx++) {
            used[(y + dy) * gw + (x + dx)] = 1;
          }
        }

        if (rectW === 1 && rectH === 1) {
          out.push({
            a: q0.a, b: q0.b, c: q0.c, d: q0.d,
            planeAxis: q0.planeAxis, planeSign: q0.planeSign, planeCoord: q0.planeCoord,
            u0: q0.u0, u1: q0.u1, v0: q0.v0, v1: q0.v1,
            flags: q0.flags, matId: q0.matId, crevVis: q0.crevVis,
            ring: [q0.a, q0.b, q0.c, q0.d],
            isMerged: false,
          });
        } else {
          mergedCount += rectW * rectH - 1;
          const ring: number[] = [];
          // Bottom edge: u0 -> u1 at v0
          for (let dx = 0; dx < rectW; dx++) ring.push(quadAt(x + dx, y).a);
          // Right edge: v0 -> v1 at u1
          for (let dy = 0; dy < rectH; dy++) ring.push(quadAt(x + rectW - 1, y + dy).b);
          // Top edge: u1 -> u0 at v1
          for (let dx = rectW - 1; dx >= 0; dx--) ring.push(quadAt(x + dx, y + rectH - 1).c);
          // Left edge: v1 -> v0 at u0
          for (let dy = rectH - 1; dy >= 0; dy--) ring.push(quadAt(x, y + dy).d);

          out.push({
            a: quadAt(x, y).a,
            b: quadAt(x + rectW - 1, y).b,
            c: quadAt(x + rectW - 1, y + rectH - 1).c,
            d: quadAt(x, y + rectH - 1).d,
            planeAxis: q0.planeAxis,
            planeSign: q0.planeSign,
            planeCoord: q0.planeCoord,
            u0: (minU + x) * step,
            u1: (minU + x + rectW) * step,
            v0: (minV + y) * step,
            v1: (minV + y + rectH) * step,
            flags: q0.flags,
            matId: q0.matId,
            crevVis: sumC / (rectW * rectH),
            ring,
            isMerged: true,
          });
        }
      }
    }
  }

  return { rects: out, mergedCount };
}

/** Canonicalize a flat axis-aligned quad's 4 vertices into (u0,v0), (u1,v0), (u1,v1), (u0,v1). */
function canonicalizeFlatQuad(
  verts: Float32Array,
  i0: number,
  i1: number,
  i2: number,
  i3: number,
  gnx: number,
  gny: number,
  gnz: number,
  flags: number,
  partId: number,
): FlatQuadRec | null {
  const ax = Math.abs(gnx), ay = Math.abs(gny), az = Math.abs(gnz);
  let planeAxis: 0 | 1 | 2;
  let planeSign: 1 | -1;
  if (ax > 0.9995) { planeAxis = 0; planeSign = gnx >= 0 ? 1 : -1; }
  else if (ay > 0.9995) { planeAxis = 1; planeSign = gny >= 0 ? 1 : -1; }
  else if (az > 0.9995) { planeAxis = 2; planeSign = gnz >= 0 ? 1 : -1; }
  else return null;

  const ids = [i0, i1, i2, i3];
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  let sumP = 0, pMin = Infinity, pMax = -Infinity;
  const us = [0, 0, 0, 0];
  const vs = [0, 0, 0, 0];
  for (let k = 0; k < 4; k++) {
    const o = ids[k]! * 3;
    const x = verts[o]!, y = verts[o + 1]!, z = verts[o + 2]!;
    const p = planeAxis === 0 ? x : planeAxis === 1 ? y : z;
    const u = planeAxis === 0 ? y : x;
    const v = planeAxis === 2 ? y : z;
    sumP += p;
    if (p < pMin) pMin = p;
    if (p > pMax) pMax = p;
    us[k] = u; vs[k] = v;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  if (pMax - pMin > 1e-2) return null;

  let a = -1, b = -1, c = -1, d = -1;
  const tol = 0.05;
  for (let k = 0; k < 4; k++) {
    const isU0 = Math.abs(us[k]! - minU) < tol;
    const isU1 = Math.abs(us[k]! - maxU) < tol;
    const isV0 = Math.abs(vs[k]! - minV) < tol;
    const isV1 = Math.abs(vs[k]! - maxV) < tol;
    if (isU0 && isV0) a = ids[k]!;
    else if (isU1 && isV0) b = ids[k]!;
    else if (isU1 && isV1) c = ids[k]!;
    else if (isU0 && isV1) d = ids[k]!;
  }
  if (a < 0 || b < 0 || c < 0 || d < 0) return null;

  return {
    a, b, c, d,
    planeAxis,
    planeSign,
    planeCoord: sumP * 0.25,
    u0: minU,
    u1: maxU,
    v0: minV,
    v1: maxV,
    flags,
    matId: 0,
    partId,
    crevVis: 1,
  };
}

/** Choose split diagonal and outward-consistent winding for a non-planar DC quad. */
function chooseCurvedQuadDiagonal(
  verts: Float32Array,
  a: number, b: number, c: number, d: number,
  refNx: number, refNy: number, refNz: number,
): boolean {
  const oa = a * 3, ob = b * 3, oc = c * 3, od = d * 3;
  const ax = verts[oa]!, ay = verts[oa + 1]!, az = verts[oa + 2]!;
  const bx = verts[ob]!, by = verts[ob + 1]!, bz = verts[ob + 2]!;
  const cx = verts[oc]!, cy = verts[oc + 1]!, cz = verts[oc + 2]!;
  const dx = verts[od]!, dy = verts[od + 1]!, dz = verts[od + 2]!;

  const triDot = (
    x0: number, y0: number, z0: number,
    x1: number, y1: number, z1: number,
    x2: number, y2: number, z2: number,
  ): number => {
    const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
    const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
    return (e1y * e2z - e1z * e2y) * refNx + (e1z * e2x - e1x * e2z) * refNy + (e1x * e2y - e1y * e2x) * refNz;
  };

  const s0Ok = triDot(ax, ay, az, bx, by, bz, cx, cy, cz) >= 0 && triDot(ax, ay, az, cx, cy, cz, dx, dy, dz) >= 0;
  const s1Ok = triDot(ax, ay, az, bx, by, bz, dx, dy, dz) >= 0 && triDot(bx, by, bz, cx, cy, cz, dx, dy, dz) >= 0;
  if (s0Ok !== s1Ok) return s0Ok;

  const mc0 = Math.max(
    maxTriAngleCos(ax, ay, az, bx, by, bz, cx, cy, cz),
    maxTriAngleCos(ax, ay, az, cx, cy, cz, dx, dy, dz),
  );
  const mc1 = Math.max(
    maxTriAngleCos(ax, ay, az, bx, by, bz, dx, dy, dz),
    maxTriAngleCos(bx, by, bz, cx, cy, cz, dx, dy, dz),
  );
  return mc0 <= mc1;
}

/** Verify outward winding for canonical `(a, b, c, d)` on an axis-aligned plane. */
function quadNormalMatchesSign(
  verts: Float32Array,
  q: { readonly a: number; readonly b: number; readonly c: number; readonly planeAxis: 0 | 1 | 2; readonly planeSign: 1 | -1 },
): boolean {
  const o0 = q.a * 3, o1 = q.b * 3, o2 = q.c * 3;
  const e1x = verts[o1]! - verts[o0]!;
  const e1y = verts[o1 + 1]! - verts[o0 + 1]!;
  const e1z = verts[o1 + 2]! - verts[o0 + 2]!;
  const e2x = verts[o2]! - verts[o0]!;
  const e2y = verts[o2 + 1]! - verts[o0 + 1]!;
  const e2z = verts[o2 + 2]! - verts[o0 + 2]!;
  const nx = e1y * e2z - e1z * e2y;
  const ny = e1z * e2x - e1x * e2z;
  const nz = e1x * e2y - e1y * e2x;
  const comp = q.planeAxis === 0 ? nx : q.planeAxis === 1 ? ny : nz;
  return comp * q.planeSign > 0;
}

// ---------------------------------------------------------------------------
// Public Compiler Entry Points
// ---------------------------------------------------------------------------

import { compileScene } from '../sdf/compiler';

/** Compile a continuous `SceneIR` directly into a `SurfaceMeshIR` in one call. */
export function compileAsset(scene: SceneIR, opts?: MeshCompileOptions): SurfaceMeshIR {
  const vol = compileScene(scene);
  return compileSurfaceMeshFromVolume(vol, opts);
}

/**
 * Rebuild exact per-fragment stamp records from a `SceneIR` and asset `packOffset`.
 * Shared by both `compileSurfaceMesh` and `.pmesh` deserialization.
 */
export function buildMeshStampsFromScene(
  scene: SceneIR,
  packOffset: readonly [number, number, number],
  evaluator?: SceneEvaluator,
): MeshStampRecord[] {
  const ev = evaluator ?? createSceneEvaluator(scene);
  const packMat = makeTranslationMat4(packOffset[0], packOffset[1], packOffset[2]);
  const stamps: MeshStampRecord[] = [];
  for (let pi = 0; pi < scene.parts.length; pi++) {
    const part = scene.parts[pi]!;
    const exported = ev.getPartStampsAndScatters(part.id);
    for (let si = 0; si < exported.stamps.length; si++) {
      const st = exported.stamps[si]!;
      const localToAsset = mulMat4(packMat, mulMat4(part.worldMat, st.localToPart));
      const assetToLocal = invRigidMat4(localToAsset);
      stamps.push({
        partId: part.id,
        face: st.op.face,
        originUV: st.op.originUV,
        rows: st.op.rows,
        legendIds: st.legendIds,
        protectedFlag: Boolean(st.op.protected),
        localToAsset,
        assetToLocal,
        op: st.op,
        evalOwnerScalarAtLocal: (lx, ly, lz) => st.evalOwnerScalarAtLocal(lx, ly, lz),
      });
    }
  }
  return stamps;
}

export function compileSurfaceMeshFromVolume(
  volume: AuthoredVolumeIR,
  opts?: MeshCompileOptions,
): SurfaceMeshIR {
  const scene = lastCompiledSceneByVolume.get(volume);
  if (!scene) {
    throw new Error(
      'compileSurfaceMeshFromVolume: missing SceneIR in lastCompiledSceneByVolume for AuthoredVolumeIR',
    );
  }
  return compileSurfaceMesh(scene, {
    w: volume.w,
    l: volume.l,
    h: volume.h,
    rotationCenter: volume.rotationCenter,
    packOffset: volume.packOffset ?? [0, 0, 0],
    sourceVolume: volume,
    compileOpts: opts,
  });
}

export interface CompileSceneMeshParams {
  w: number;
  l: number;
  h: number;
  rotationCenter: readonly [number, number];
  packOffset: readonly [number, number, number];
  sourceVolume?: AuthoredVolumeIR;
  compileOpts?: MeshCompileOptions;
}

export function compileSurfaceMesh(scene: SceneIR, params: CompileSceneMeshParams): SurfaceMeshIR {
  const tStart = performance.now();
  const cOpts = params.compileOpts ?? {};
  const extractOpts = {
    cellStep: cOpts.cellStep ?? 0.5,
    phaseOffset: cOpts.phaseOffset ?? 0.5,
    coarseBand: cOpts.coarseBand ?? 1.5,
    qefSvdTrunc: cOpts.qefSvdTrunc ?? 0.1,
  };
  const sharpCos = cOpts.sharpCosThreshold ?? DEFAULT_SHARP_COS;
  const maxFlatEdge = cOpts.maxFlatEdge ?? 2.0;
  const visRayCount = cOpts.visRayCount ?? 12;
  const visRadius = cOpts.visRadius ?? SKY_R_DEFAULT;
  const visFadeStart = cOpts.visFadeStart ?? SKY_TMIN_DEFAULT;
  const skipVisibilityBake = cOpts.skipVisibilityBake ?? false;

  const ev = createSceneEvaluator(scene);
  const counters = {
    coarseActiveCells: 0,
    fineSignChangeCells: 0,
    splitCells: 0,
    qefFallbacks: 0,
    qefClamped: 0,
    degenerateSkipped: 0,
  };

  // Stage B1: Per-part tile-pruned Manifold QEF DC extraction (retains tileCache across B1, B2, B3!)
  const partMeshes: ExtractedPartMesh[] = [];
  let rawTriCount = 0;
  for (let i = 0; i < scene.parts.length; i++) {
    const pm = extractPartManifoldDC(ev, scene.parts[i]!, params.packOffset, extractOpts, counters);
    partMeshes.push(pm);
    rawTriCount += pm.quadCount * 2;
  }
  const tExtract = performance.now();

  const pxOff = params.packOffset[0];
  const pyOff = params.packOffset[1];
  const pzOff = params.packOffset[2];

  // Check if a quad looks like a flat axis-aligned card purely from its 4 DC vertex coordinates
  const getAxisAlignedPlane = (
    verts: Float32Array,
    a: number,
    b: number,
    c: number,
    d: number,
  ): { axis: 0 | 1 | 2; sign: 1 | -1 } | null => {
    const o0 = a * 3, o1 = b * 3, o2 = c * 3, o3 = d * 3;
    const x0 = verts[o0]!, y0 = verts[o0 + 1]!, z0 = verts[o0 + 2]!;
    const x1 = verts[o1]!, y1 = verts[o1 + 1]!, z1 = verts[o1 + 2]!;
    const x2 = verts[o2]!, y2 = verts[o2 + 1]!, z2 = verts[o2 + 2]!;
    const x3 = verts[o3]!, y3 = verts[o3 + 1]!, z3 = verts[o3 + 2]!;
    const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
    const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-8) return null;
    const inv = 1 / len;
    const ux = Math.abs(nx * inv), uy = Math.abs(ny * inv), uz = Math.abs(nz * inv);
    if (ux > 0.9995) {
      if (Math.max(x0, x1, x2, x3) - Math.min(x0, x1, x2, x3) > 1e-2) return null;
      return { axis: 0, sign: nx >= 0 ? 1 : -1 };
    }
    if (uy > 0.9995) {
      if (Math.max(y0, y1, y2, y3) - Math.min(y0, y1, y2, y3) > 1e-2) return null;
      return { axis: 1, sign: ny >= 0 ? 1 : -1 };
    }
    if (uz > 0.9995) {
      if (Math.max(z0, z1, z2, z3) - Math.min(z0, z1, z2, z3) > 1e-2) return null;
      return { axis: 2, sign: nz >= 0 ? 1 : -1 };
    }
    return null;
  };

  // Stage B2a: Classify ALL unmerged quads across all parts using retained tileEv
  interface CurvedQuadRec {
    readonly a: number;
    readonly b: number;
    readonly c: number;
    readonly d: number;
    readonly flags: number;
    readonly refNx: number;
    readonly refNy: number;
    readonly refNz: number;
    readonly elemIdx: number;
  }

  const partFlatQuads: FlatQuadRec[][] = partMeshes.map(() => []);
  const partFlatElemIdx: number[][] = partMeshes.map(() => []);
  const partCurvedQuads: CurvedQuadRec[][] = partMeshes.map(() => []);

  const elemXList: number[] = [];
  const elemYList: number[] = [];
  const elemZList: number[] = [];
  const elemNxList: number[] = [];
  const elemNyList: number[] = [];
  const elemNzList: number[] = [];

  for (let pi = 0; pi < partMeshes.length; pi++) {
    const pm = partMeshes[pi]!;
    if (pm.quadCount === 0) continue;
    const { part, verts, quads, quadCount, getTileEv } = pm;
    const partNoOutline = part.noOutline ? MESH_FLAG_NO_OUTLINE : 0;
    const flatQuads = partFlatQuads[pi]!;
    const flatElemIdx = partFlatElemIdx[pi]!;
    const curvedQuads = partCurvedQuads[pi]!;

    for (let qi = 0; qi < quadCount; qi++) {
      const qo = qi * 5;
      const a = quads[qo]!;
      const b = quads[qo + 1]!;
      const c = quads[qo + 2]!;
      const d = quads[qo + 3]!;

      const oa = a * 3, ob = b * 3, oc = c * 3, od = d * 3;
      const ax = verts[oa]!, ay = verts[oa + 1]!, az = verts[oa + 2]!;
      const bx = verts[ob]!, by = verts[ob + 1]!, bz = verts[ob + 2]!;
      const cx0 = verts[oc]!, cy0 = verts[oc + 1]!, cz0 = verts[oc + 2]!;
      const dx = verts[od]!, dy = verts[od + 1]!, dz = verts[od + 2]!;
      const cx = (ax + bx + cx0 + dx) * 0.25;
      const cy = (ay + by + cy0 + dy) * 0.25;
      const cz = (az + bz + cz0 + dz) * 0.25;

      // Exact quad normal & area via diagonals (p2 - p0) x (p3 - p1)
      const d1x = cx0 - ax, d1y = cy0 - ay, d1z = cz0 - az;
      const d2x = dx - bx, d2y = dy - by, d2z = dz - bz;
      const qnxRaw = d1y * d2z - d1z * d2y;
      const qnyRaw = d1z * d2x - d1x * d2z;
      const qnzRaw = d1x * d2y - d1y * d2x;
      const qLen = Math.hypot(qnxRaw, qnyRaw, qnzRaw);
      const invQ = qLen > 1e-12 ? 1 / qLen : 0;
      const qnx = qnxRaw * invQ;
      const qny = qnyRaw * invQ;
      const qnz = qnzRaw * invQ;

      const elemIdx = elemXList.length;
      elemXList.push(cx);
      elemYList.push(cy);
      elemZList.push(cz);
      elemNxList.push(qnx);
      elemNyList.push(qny);
      elemNzList.push(qnz);

      const tileEv = getTileEv(cx - pxOff, cy - pyOff, cz - pzOff);
      const cEval = tileEv.evalFullAtWorld(cx - pxOff, cy - pyOff, cz - pzOff);

      const aa = getAxisAlignedPlane(verts, a, b, c, d);
      if (aa) {
        const gnx = aa.axis === 0 ? aa.sign : 0;
        const gny = aa.axis === 1 ? aa.sign : 0;
        const gnz = aa.axis === 2 ? aa.sign : 0;
        const canon = canonicalizeFlatQuad(verts, a, b, c, d, gnx, gny, gnz, partNoOutline, part.id);
        if (canon) {
          if (cEval.normalTransferred) canon.flags |= MESH_FLAG_NORMAL_TRANSFERRED;
          if (cEval.protectedFlag) canon.flags |= MESH_FLAG_PROTECTED;
          const dotGeo = cEval.geoN[0] * gnx + cEval.geoN[1] * gny + cEval.geoN[2] * gnz;
          if (
            cEval.planar &&
            cEval.isOrtho90 &&
            !cEval.inSmin &&
            !cEval.normalTransferred &&
            dotGeo > 0.999
          ) {
            canon.flags |= MESH_FLAG_PLANAR | MESH_FLAG_SHARP_FACE;
            if (tileEv.constantMatId > 0) {
              canon.matId = tileEv.constantMatId;
            } else {
              // Strictly certify constant material ONLY when the pruned 8³ tile DAG proves it!
              canon.flags |= MESH_FLAG_VARYING_MAT;
              canon.matId = 0;
            }
            flatQuads.push(canon);
            flatElemIdx.push(elemIdx);
            continue;
          }
        }
      }

      curvedQuads.push({
        a, b, c, d,
        flags: partNoOutline,
        refNx: cEval.geoN[0],
        refNy: cEval.geoN[1],
        refNz: cEval.geoN[2],
        elemIdx,
      });
    }
  }

  // Stage B2b: Physical short-range cosine-weighted hemisphere ambient visibility
  // (`V_crev ∈ [0, 1]`, `R = visFadeStart = SKY_TMIN = 1.5`) evaluated at UNMERGED 0.5-unit
  // quad centroids against an exact front-facing BVH. Matches macro `skyVis`'s near-field
  // exclusion (`t >= SKY_TMIN`) so near-field contact occlusion `t < SKY_TMIN` has unit weight
  // with no attenuation hole and no cross-scale double-counting (immune to buried multi-part
  // faces, strictly monotone from concave seams, 1.0 on convex/flat surfaces).
  const tCrevStart = performance.now();
  const elemCount = elemXList.length;
  let unmergedCrevVis: Float32Array;
  if (skipVisibilityBake || elemCount === 0) {
    unmergedCrevVis = new Float32Array(elemCount);
    unmergedCrevVis.fill(1);
  } else {
    // Build a temporary exact-geometry BVH using un-split flat-merged quads (identical planes,
    // ~5-7x fewer triangles than raw quads).
    const occPosList: number[] = [];
    const occIdxList: number[] = [];
    const occTriNList: number[] = [];
    let occVertBase = 0;

    const pushOccTri = (
      i0: number, i1: number, i2: number,
      nx: number, ny: number, nz: number,
      verts: Float32Array,
    ): void => {
      const o0 = i0 * 3, o1 = i1 * 3, o2 = i2 * 3;
      const e1x = verts[o1]! - verts[o0]!, e1y = verts[o1 + 1]! - verts[o0 + 1]!, e1z = verts[o1 + 2]! - verts[o0 + 2]!;
      const e2x = verts[o2]! - verts[o0]!, e2y = verts[o2 + 1]! - verts[o0 + 1]!, e2z = verts[o2 + 2]! - verts[o0 + 2]!;
      const tx = e1y * e2z - e1z * e2y;
      const ty = e1z * e2x - e1x * e2z;
      const tz = e1x * e2y - e1y * e2x;
      if (tx * tx + ty * ty + tz * tz < 1e-16) return;
      occIdxList.push(occVertBase + i0, occVertBase + i1, occVertBase + i2);
      occTriNList.push(nx, ny, nz);
    };

    const pushOccCurvedTri = (
      i0: number, i1: number, i2: number,
      verts: Float32Array,
    ): void => {
      const o0 = i0 * 3, o1 = i1 * 3, o2 = i2 * 3;
      const e1x = verts[o1]! - verts[o0]!, e1y = verts[o1 + 1]! - verts[o0 + 1]!, e1z = verts[o1 + 2]! - verts[o0 + 2]!;
      const e2x = verts[o2]! - verts[o0]!, e2y = verts[o2 + 1]! - verts[o0 + 1]!, e2z = verts[o2 + 2]! - verts[o0 + 2]!;
      const tx = e1y * e2z - e1z * e2y;
      const ty = e1z * e2x - e1x * e2z;
      const tz = e1x * e2y - e1y * e2x;
      const l2 = tx * tx + ty * ty + tz * tz;
      if (l2 < 1e-16) return;
      const inv = 1 / Math.sqrt(l2);
      occIdxList.push(occVertBase + i0, occVertBase + i1, occVertBase + i2);
      occTriNList.push(tx * inv, ty * inv, tz * inv);
    };

    for (let pi = 0; pi < partMeshes.length; pi++) {
      const pm = partMeshes[pi]!;
      if (pm.quadCount === 0) continue;
      const { verts, vertCount } = pm;
      for (let i = 0; i < vertCount * 3; i++) occPosList.push(verts[i]!);

      const flatQuads = partFlatQuads[pi]!;
      const { rects: occRects } = mergeCoplanarFlatQuads(flatQuads, maxFlatEdge);
      for (let i = 0; i < occRects.length; i++) {
        const r = occRects[i]!;
        const nx = r.planeAxis === 0 ? r.planeSign : 0;
        const ny = r.planeAxis === 1 ? r.planeSign : 0;
        const nz = r.planeAxis === 2 ? r.planeSign : 0;
        if (quadNormalMatchesSign(verts, r)) {
          pushOccTri(r.a, r.b, r.c, nx, ny, nz, verts);
          pushOccTri(r.a, r.c, r.d, nx, ny, nz, verts);
        } else {
          pushOccTri(r.a, r.c, r.b, nx, ny, nz, verts);
          pushOccTri(r.a, r.d, r.c, nx, ny, nz, verts);
        }
      }

      const curvedQuads = partCurvedQuads[pi]!;
      for (let i = 0; i < curvedQuads.length; i++) {
        const q = curvedQuads[i]!;
        const { a, b, c, d, refNx, refNy, refNz } = q;
        if (chooseCurvedQuadDiagonal(verts, a, b, c, d, refNx, refNy, refNz)) {
          pushOccCurvedTri(a, b, c, verts);
          pushOccCurvedTri(a, c, d, verts);
        } else {
          pushOccCurvedTri(a, b, d, verts);
          pushOccCurvedTri(b, c, d, verts);
        }
      }

      occVertBase += vertCount;
    }

    const occPos = new Float32Array(occPosList);
    const occIdx = new Uint32Array(occIdxList);
    const occTriN = new Float32Array(occTriNList);
    const occTriCount = (occIdx.length / 3) | 0;
    const occBvh = buildFlatBVH(occPos, occIdx, occTriCount);

    unmergedCrevVis = computeShortRangeHemisphereVisibility(
      occBvh,
      occPos,
      occIdx,
      occTriN,
      new Float32Array(elemXList),
      new Float32Array(elemYList),
      new Float32Array(elemZList),
      new Float32Array(elemNxList),
      new Float32Array(elemNyList),
      new Float32Array(elemNzList),
      elemCount,
      { rayCount: 32, radius: visFadeStart },
    );
  }
  const crevVisMs = performance.now() - tCrevStart;

  // Accumulate exact unmerged 0.5×0.5 flat-quad crevVis per (dcVertIdx, axisDir)
  // so flat walls stay strictly C0-continuous with zero merge-seam step discontinuities
  // and zero cross-crease bleed across 90-degree edges.
  const partDcFlatCrevSum: Float32Array[] = [];
  const partDcFlatCrevCnt: Uint16Array[] = [];
  for (let pi = 0; pi < partMeshes.length; pi++) {
    const pm = partMeshes[pi]!;
    const flatQuads = partFlatQuads[pi]!;
    const flatElemIdx = partFlatElemIdx[pi]!;
    const sumArr = new Float32Array(pm.vertCount * 6);
    const cntArr = new Uint16Array(pm.vertCount * 6);
    for (let i = 0; i < flatQuads.length; i++) {
      const q = flatQuads[i]!;
      const cv = unmergedCrevVis[flatElemIdx[i]!]!;
      q.crevVis = cv;
      const ad = q.planeAxis * 2 + (q.planeSign > 0 ? 0 : 1);
      const ka = q.a * 6 + ad, kb = q.b * 6 + ad, kc = q.c * 6 + ad, kd = q.d * 6 + ad;
      sumArr[ka] = sumArr[ka]! + cv; cntArr[ka] = cntArr[ka]! + 1;
      sumArr[kb] = sumArr[kb]! + cv; cntArr[kb] = cntArr[kb]! + 1;
      sumArr[kc] = sumArr[kc]! + cv; cntArr[kc] = cntArr[kc]! + 1;
      sumArr[kd] = sumArr[kd]! + cv; cntArr[kd] = cntArr[kd]! + 1;
    }
    partDcFlatCrevSum.push(sumArr);
    partDcFlatCrevCnt.push(cntArr);
  }

  // Stage B2c: Watertight conforming boundary-ring flat quad merging + max-min-angle curved split
  const tMergeStart = performance.now();

  interface PartFinalTris {
    readonly part: PlacedPartIR;
    readonly getTileEv: (wx: number, wy: number, wz: number) => TilePartEvaluator;
    readonly dcVertCount: number;
    readonly dcFlatCrevSum: Float32Array;
    readonly dcFlatCrevCnt: Uint16Array;
    /** Local DC vertices + interior centroid vertices inserted when `k > 4`. */
    readonly verts: Float32Array;
    readonly triIndices: Uint32Array;
    readonly triFlags: Uint8Array;
    readonly triMatId: Uint8Array;
    readonly triGeoN: Float32Array;
    readonly triCrevVis: Float32Array;
    /** 1 = emitted from verified planar MergedFlatRect; 0 = curved/non-planar quad triangle. */
    readonly triIsPrePlanar: Uint8Array;
    readonly triCount: number;
  }

  const finalParts: PartFinalTris[] = [];
  let totalTris = 0;
  let mergedQuadsTotal = 0;

  for (let pi = 0; pi < partMeshes.length; pi++) {
    const pm = partMeshes[pi]!;
    if (pm.quadCount === 0) continue;
    const { part, verts, vertCount: dcVertCount, getTileEv } = pm;
    const flatQuads = partFlatQuads[pi]!;
    const curvedQuads = partCurvedQuads[pi]!;

    const { rects, mergedCount } = mergeCoplanarFlatQuads(flatQuads, maxFlatEdge);
    mergedQuadsTotal += mergedCount;

    // Zero T-Junctions theorem: mark all curved quad vertices + all flat rect corners.
    const keepVert = new Uint8Array(dcVertCount);
    for (let i = 0; i < curvedQuads.length; i++) {
      const q = curvedQuads[i]!;
      keepVert[q.a] = 1;
      keepVert[q.b] = 1;
      keepVert[q.c] = 1;
      keepVert[q.d] = 1;
    }
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i]!;
      keepVert[r.a] = 1;
      keepVert[r.b] = 1;
      keepVert[r.c] = 1;
      keepVert[r.d] = 1;
    }

    // Upper bound on emitted triangles (each rect emits at most ring.length tris when fanned)
    let estTris = curvedQuads.length * 2;
    for (let i = 0; i < rects.length; i++) {
      const rl = rects[i]!.ring.length;
      estTris += rl <= 4 ? 2 : rl;
    }

    const tIdx = new Uint32Array(estTris * 3);
    const tFlags = new Uint8Array(estTris);
    const tMatId = new Uint8Array(estTris);
    const tGeoN = new Float32Array(estTris * 3);
    const tCrev = new Float32Array(estTris);
    const tPrePlanar = new Uint8Array(estTris);
    const extraVertCoords: number[] = [];
    let allVertCount = dcVertCount;
    let tc = 0;

    const getX = (vi: number) => (vi < dcVertCount ? verts[vi * 3]! : extraVertCoords[(vi - dcVertCount) * 3]!);
    const getY = (vi: number) => (vi < dcVertCount ? verts[vi * 3 + 1]! : extraVertCoords[(vi - dcVertCount) * 3 + 1]!);
    const getZ = (vi: number) => (vi < dcVertCount ? verts[vi * 3 + 2]! : extraVertCoords[(vi - dcVertCount) * 3 + 2]!);

    const emitTri = (
      i0: number,
      i1: number,
      i2: number,
      flags: number,
      matId: number,
      crev: number,
      prePlanar: number,
      exactNx?: number,
      exactNy?: number,
      exactNz?: number,
    ): void => {
      if (i0 === i1 || i1 === i2 || i2 === i0) return;
      const x0 = getX(i0), y0 = getY(i0), z0 = getZ(i0);
      const x1 = getX(i1), y1 = getY(i1), z1 = getZ(i1);
      const x2 = getX(i2), y2 = getY(i2), z2 = getZ(i2);
      const e1x = x1 - x0, e1y = y1 - y0, e1z = z1 - z0;
      const e2x = x2 - x0, e2y = y2 - y0, e2z = z2 - z0;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const l2 = nx * nx + ny * ny + nz * nz;
      if (l2 < 1e-16) {
        counters.degenerateSkipped++;
        return;
      }
      tIdx[tc * 3] = i0;
      tIdx[tc * 3 + 1] = i1;
      tIdx[tc * 3 + 2] = i2;
      tFlags[tc] = flags;
      tMatId[tc] = matId;
      tCrev[tc] = crev;
      tPrePlanar[tc] = prePlanar;
      if (exactNx !== undefined && exactNy !== undefined && exactNz !== undefined) {
        tGeoN[tc * 3] = exactNx;
        tGeoN[tc * 3 + 1] = exactNy;
        tGeoN[tc * 3 + 2] = exactNz;
      } else {
        const inv = 1 / Math.sqrt(l2);
        tGeoN[tc * 3] = nx * inv;
        tGeoN[tc * 3 + 1] = ny * inv;
        tGeoN[tc * 3 + 2] = nz * inv;
      }
      tc++;
    };

    const activeRing: number[] = [];
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i]!;
      const nx = r.planeAxis === 0 ? r.planeSign : 0;
      const ny = r.planeAxis === 1 ? r.planeSign : 0;
      const nz = r.planeAxis === 2 ? r.planeSign : 0;
      const ccw = quadNormalMatchesSign(verts, r);

      activeRing.length = 0;
      const rawRing = r.ring;
      const rl = rawRing.length;
      if (ccw) {
        for (let ri = 0; ri < rl; ri++) {
          const v = rawRing[ri]!;
          if (keepVert[v] === 1 && (activeRing.length === 0 || activeRing[activeRing.length - 1] !== v)) {
            activeRing.push(v);
          }
        }
      } else {
        for (let ri = rl - 1; ri >= 0; ri--) {
          const v = rawRing[ri]!;
          if (keepVert[v] === 1 && (activeRing.length === 0 || activeRing[activeRing.length - 1] !== v)) {
            activeRing.push(v);
          }
        }
      }
      if (activeRing.length > 1 && activeRing[activeRing.length - 1] === activeRing[0]) {
        activeRing.pop();
      }

      const k = activeRing.length;
      if (k === 3) {
        emitTri(activeRing[0]!, activeRing[1]!, activeRing[2]!, r.flags, r.matId, r.crevVis, 1, nx, ny, nz);
      } else if (k === 4) {
        emitTri(activeRing[0]!, activeRing[1]!, activeRing[2]!, r.flags, r.matId, r.crevVis, 1, nx, ny, nz);
        emitTri(activeRing[0]!, activeRing[2]!, activeRing[3]!, r.flags, r.matId, r.crevVis, 1, nx, ny, nz);
      } else if (k > 4) {
        const uMid = (r.u0 + r.u1) * 0.5;
        const vMid = (r.v0 + r.v1) * 0.5;
        const pMid = r.planeCoord;
        let mx: number, my: number, mz: number;
        if (r.planeAxis === 0) { mx = pMid; my = uMid; mz = vMid; }
        else if (r.planeAxis === 1) { mx = uMid; my = pMid; mz = vMid; }
        else { mx = uMid; my = vMid; mz = pMid; }
        const cIdx = allVertCount++;
        extraVertCoords.push(mx, my, mz);
        for (let bi = 0; bi < k; bi++) {
          const b0 = activeRing[bi]!;
          const b1 = activeRing[(bi + 1) % k]!;
          emitTri(cIdx, b0, b1, r.flags, r.matId, r.crevVis, 1, nx, ny, nz);
        }
      }
    }

    // Non-planar quads: reuse the exact diagonal/winding decision used in Stage B2b
    for (let i = 0; i < curvedQuads.length; i++) {
      const q = curvedQuads[i]!;
      const { a, b, c, d, flags, refNx, refNy, refNz, elemIdx } = q;
      const crev = unmergedCrevVis[elemIdx]!;
      if (chooseCurvedQuadDiagonal(verts, a, b, c, d, refNx, refNy, refNz)) {
        emitTri(a, b, c, flags, 0, crev, 0);
        emitTri(a, c, d, flags, 0, crev, 0);
      } else {
        emitTri(a, b, d, flags, 0, crev, 0);
        emitTri(b, c, d, flags, 0, crev, 0);
      }
    }

    let finalVerts = verts;
    if (extraVertCoords.length > 0) {
      finalVerts = new Float32Array(dcVertCount * 3 + extraVertCoords.length);
      finalVerts.set(verts, 0);
      finalVerts.set(extraVertCoords, dcVertCount * 3);
    }

    finalParts.push({
      part,
      getTileEv,
      dcVertCount,
      dcFlatCrevSum: partDcFlatCrevSum[pi]!,
      dcFlatCrevCnt: partDcFlatCrevCnt[pi]!,
      verts: finalVerts,
      triIndices: tIdx.subarray(0, tc * 3),
      triFlags: tFlags.subarray(0, tc),
      triMatId: tMatId.subarray(0, tc),
      triGeoN: tGeoN.subarray(0, tc * 3),
      triCrevVis: tCrev.subarray(0, tc),
      triIsPrePlanar: tPrePlanar.subarray(0, tc),
      triCount: tc,
    });
    totalTris += tc;
  }
  const tMergeEnd = performance.now();

  // Stage B3: Branch-true crease-split vertex dedup (integer/flat-list keys!), DAG-certified triMatId,
  //           pre-split geometryVertexId, dihedral sharp-face tagging & geometry diagnostics.
  const indices = new Uint32Array(totalTris * 3);
  const triPartId = new Uint16Array(totalTris);
  const triFlags = new Uint8Array(totalTris);
  const triMatId = new Uint8Array(totalTris);
  const triGeoN = new Float32Array(totalTris * 3);

  const outPos: number[] = [];
  const outGeoN: number[] = [];
  const outShadeN: number[] = [];
  const outGeomVertId: number[] = [];
  const outCrevPlanar: number[] = []; // >= 0 exact planar crevVis; -1 curved (filled by normal-aligned average)

  let triBase = 0;
  let geomVertBase = 0;
  let sharpFaceCount = 0;
  let planarFaceCount = 0;
  let varyingMatTriCount = 0;
  let maxAbsSurfaceDist = 0;
  let minAngleDeg = totalTris > 0 ? 180 : 0;

  for (let pi = 0; pi < finalParts.length; pi++) {
    const fp = finalParts[pi]!;
    const { part, getTileEv, verts, triIndices, triCount, triIsPrePlanar, triCrevVis } = fp;
    if (triCount === 0) continue;

    const localVertCount = (verts.length / 3) | 0;
    const edgeToTri = new Map<number, number>();
    const edgeStride = Math.max(1048576, localVertCount + 1);
    const localNormCache = new Map<number, PartWorldEval>();

    // Per-local-geometric-vertex linked list for O(1) zero-string shading-vertex dedup
    const bucketHead = new Int32Array(localVertCount);
    bucketHead.fill(-1);
    const bucketNext: number[] = [];
    const bucketKey: number[] = [];
    const bucketVertIdx: number[] = [];

    const getOrCreateVert = (
      localIdx: number,
      vx: number, vy: number, vz: number,
      gnx: number, gny: number, gnz: number,
      snx: number, sny: number, snz: number,
      fnx: number, fny: number, fnz: number,
      crevQuant: number,
      planarCrev: number,
    ): number => {
      const qgx = Math.round(gnx * 16) + 16;
      const qgy = Math.round(gny * 16) + 16;
      const qgz = Math.round(gnz * 16) + 16;
      const qsx = Math.round(snx * 16) + 16;
      const qsy = Math.round(sny * 16) + 16;
      const qsz = Math.round(snz * 16) + 16;
      const nPack =
        (qgx & 0x3f) |
        ((qgy & 0x3f) << 6) |
        ((qgz & 0x3f) << 12) |
        ((qsx & 0x3f) << 18) |
        ((qsy & 0x3f) << 24);
      const fullKey = nPack + qsz * 0x40000000 + (crevQuant + 1) * 0x1000000000;

      for (let node = bucketHead[localIdx]!; node !== -1; node = bucketNext[node]!) {
        if (bucketKey[node] === fullKey) {
          const cand = bucketVertIdx[node]!;
          const co = cand * 3;
          // Guard against quantization/Float32 rounding pushing a shared vertex below the 0.5 branch consistency floor
          if (outGeoN[co]! * fnx + outGeoN[co + 1]! * fny + outGeoN[co + 2]! * fnz >= 0.501) {
            return cand;
          }
        }
      }

      const outVertIdx = (outPos.length / 3) | 0;
      outPos.push(vx, vy, vz);
      outGeoN.push(gnx, gny, gnz);
      outShadeN.push(snx, sny, snz);
      outGeomVertId.push(geomVertBase + localIdx);
      outCrevPlanar.push(planarCrev);

      const nodeIdx = bucketNext.length;
      bucketNext.push(bucketHead[localIdx]!);
      bucketKey.push(fullKey);
      bucketVertIdx.push(outVertIdx);
      bucketHead[localIdx] = nodeIdx;
      return outVertIdx;
    };

    for (let lt = 0; lt < triCount; lt++) {
      const gt = triBase + lt;
      const i0 = triIndices[lt * 3]!;
      const i1 = triIndices[lt * 3 + 1]!;
      const i2 = triIndices[lt * 3 + 2]!;

      const fnx = fp.triGeoN[lt * 3]!;
      const fny = fp.triGeoN[lt * 3 + 1]!;
      const fnz = fp.triGeoN[lt * 3 + 2]!;
      triGeoN[gt * 3] = fnx;
      triGeoN[gt * 3 + 1] = fny;
      triGeoN[gt * 3 + 2] = fnz;
      triPartId[gt] = part.id;

      const p0x = verts[i0 * 3]!, p0y = verts[i0 * 3 + 1]!, p0z = verts[i0 * 3 + 2]!;
      const p1x = verts[i1 * 3]!, p1y = verts[i1 * 3 + 1]!, p1z = verts[i1 * 3 + 2]!;
      const p2x = verts[i2 * 3]!, p2y = verts[i2 * 3 + 1]!, p2z = verts[i2 * 3 + 2]!;
      const cx = (p0x + p1x + p2x) * (1 / 3);
      const cy = (p0y + p1y + p2y) * (1 / 3);
      const cz = (p0z + p1z + p2z) * (1 / 3);

      const triAng = minTriAngleDeg(p0x, p0y, p0z, p1x, p1y, p1z, p2x, p2y, p2z);
      if (triAng < minAngleDeg) minAngleDeg = triAng;

      const tileEv = getTileEv(cx - pxOff, cy - pyOff, cz - pzOff);
      let flags = fp.triFlags[lt]!;
      let matId = fp.triMatId[lt]!;
      const crev = triCrevVis[lt]!;

      if (triIsPrePlanar[lt] === 1) {
        const ad = Math.abs(tileEv.evalScalarAtWorld(cx - pxOff, cy - pyOff, cz - pzOff));
        if (Number.isFinite(ad) && ad > maxAbsSurfaceDist) maxAbsSurfaceDist = ad;

        const axisDir =
          Math.abs(fnx) > 0.9 ? (fnx > 0 ? 0 : 1) :
          Math.abs(fny) > 0.9 ? (fny > 0 ? 2 : 3) :
          (fnz > 0 ? 4 : 5);
        const vIds = [i0, i1, i2];
        const vXs = [p0x, p1x, p2x];
        const vYs = [p0y, p1y, p2y];
        const vZs = [p0z, p1z, p2z];
        for (let c = 0; c < 3; c++) {
          const li = vIds[c]!;
          let planarV = -1;
          if (li >= fp.dcVertCount) {
            planarV = crev;
          } else {
            const kFlat = li * 6 + axisDir;
            const cnt = fp.dcFlatCrevCnt[kFlat]!;
            if (cnt > 0) planarV = fp.dcFlatCrevSum[kFlat]! / cnt;
          }
          // Share vertices across adjacent coplanar rects (crevQuant = -1) for C0 continuity.
          indices[gt * 3 + c] = getOrCreateVert(
            li, vXs[c]!, vYs[c]!, vZs[c]!,
            fnx, fny, fnz, fnx, fny, fnz, fnx, fny, fnz,
            -1, planarV,
          );
        }
      } else {
        // Curved / non-planar triangle: evaluate centroid FIRST via retained tileEv!
        const cEval = tileEv.evalFullAtWorld(cx - pxOff, cy - pyOff, cz - pzOff);
        const ad = Math.abs(cEval.d);
        if (Number.isFinite(ad) && ad > maxAbsSurfaceDist) maxAbsSurfaceDist = ad;
        if (cEval.normalTransferred) flags |= MESH_FLAG_NORMAL_TRANSFERRED;
        if (cEval.protectedFlag) flags |= MESH_FLAG_PROTECTED;

        const cGnx = cEval.geoN[0], cGny = cEval.geoN[1], cGnz = cEval.geoN[2];
        const cSnx = cEval.shadeN[0], cSny = cEval.shadeN[1], cSnz = cEval.shadeN[2];
        const cDot = cGnx * fnx + cGny * fny + cGnz * fnz;

        const isPlanarTri =
          cEval.planar &&
          cEval.isOrtho90 &&
          !cEval.inSmin &&
          !cEval.normalTransferred &&
          cDot > 0.999;

        const vList = [i0, i1, i2];
        const vPx = [p0x, p1x, p2x];
        const vPy = [p0y, p1y, p2y];
        const vPz = [p0z, p1z, p2z];

        if (isPlanarTri) {
          flags |= MESH_FLAG_PLANAR | MESH_FLAG_SHARP_FACE;
          for (let c = 0; c < 3; c++) {
            const dcIdx = vList[c]!;
            const vx = vPx[c]!, vy = vPy[c]!, vz = vPz[c]!;
            indices[gt * 3 + c] = getOrCreateVert(dcIdx, vx, vy, vz, fnx, fny, fnz, fnx, fny, fnz, fnx, fny, fnz, -1, -1);
          }
        } else {
          for (let c = 0; c < 3; c++) {
            const dcIdx = vList[c]!;
            const vx = vPx[c]!, vy = vPy[c]!, vz = vPz[c]!;

            let cached = localNormCache.get(dcIdx);
            if (!cached) {
              cached = tileEv.evalFullAtWorld(vx - pxOff, vy - pyOff, vz - pzOff);
              localNormCache.set(dcIdx, cached);
            }
            if (cached.normalTransferred) flags |= MESH_FLAG_NORMAL_TRANSFERRED;
            if (cached.protectedFlag) flags |= MESH_FLAG_PROTECTED;

            let gnx: number, gny: number, gnz: number;
            let snx: number, sny: number, snz: number;
            let sampleNt = cached.normalTransferred;

            const cachedDot = cached.geoN[0] * fnx + cached.geoN[1] * fny + cached.geoN[2] * fnz;
            if (!cached.planar && cachedDot > 0.85) {
              gnx = cached.geoN[0]; gny = cached.geoN[1]; gnz = cached.geoN[2];
              snx = cached.shadeN[0]; sny = cached.shadeN[1]; snz = cached.shadeN[2];
            } else {
              // Shift 0.05 toward centroid to avoid sampling perpendicular sharp CSG seam branch
              const sx = vx + 0.05 * (cx - vx) - pxOff;
              const sy = vy + 0.05 * (cy - vy) - pyOff;
              const sz = vz + 0.05 * (cz - vz) - pzOff;
              const sample = tileEv.evalFullAtWorld(sx, sy, sz);
              gnx = sample.geoN[0]; gny = sample.geoN[1]; gnz = sample.geoN[2];
              snx = sample.shadeN[0]; sny = sample.shadeN[1]; snz = sample.shadeN[2];
              sampleNt = sample.normalTransferred;
              if (sample.normalTransferred) flags |= MESH_FLAG_NORMAL_TRANSFERRED;
              if (sample.protectedFlag) flags |= MESH_FLAG_PROTECTED;

              if (gnx * fnx + gny * fny + gnz * fnz < 0.501) {
                if (cDot >= 0.501) {
                  gnx = cGnx; gny = cGny; gnz = cGnz;
                  if (!sampleNt) { snx = cSnx; sny = cSny; snz = cSnz; }
                } else {
                  gnx = fnx; gny = fny; gnz = fnz;
                  if (!sampleNt) { snx = fnx; sny = fny; snz = fnz; }
                }
              }
            }
            if (!sampleNt && snx * fnx + sny * fny + snz * fnz < 0) {
              snx = gnx; sny = gny; snz = gnz;
            }
            indices[gt * 3 + c] = getOrCreateVert(dcIdx, vx, vy, vz, gnx, gny, gnz, snx, sny, snz, fnx, fny, fnz, -1, -1);
          }
        }

        // DAG-certified triMatId: strictly certify constant material ONLY when tileEv.constantMatId > 0!
        if (tileEv.constantMatId > 0) {
          matId = tileEv.constantMatId;
          flags &= ~MESH_FLAG_VARYING_MAT;
        } else {
          matId = 0;
          flags |= MESH_FLAG_VARYING_MAT;
        }
      }

      triFlags[gt] = flags;
      triMatId[gt] = matId;
      if ((flags & MESH_FLAG_VARYING_MAT) !== 0) varyingMatTriCount++;

      // Dihedral sharp-face tagging across shared geometric edges
      const pairs: readonly (readonly [number, number])[] = [
        [i0, i1],
        [i1, i2],
        [i2, i0],
      ];
      for (let pe = 0; pe < 3; pe++) {
        const [ea, eb] = pairs[pe]!;
        const lo = ea < eb ? ea : eb;
        const hi = ea < eb ? eb : ea;
        const key = lo * edgeStride + hi;
        const other = edgeToTri.get(key);
        if (other === undefined) {
          edgeToTri.set(key, gt);
        } else {
          const dot =
            triGeoN[other * 3]! * fnx +
            triGeoN[other * 3 + 1]! * fny +
            triGeoN[other * 3 + 2]! * fnz;
          if (dot < sharpCos) {
            triFlags[gt] = (triFlags[gt] ?? 0) | MESH_FLAG_SHARP_FACE;
            triFlags[other] = (triFlags[other] ?? 0) | MESH_FLAG_SHARP_FACE;
          }
        }
      }
    }

    triBase += triCount;
    geomVertBase += localVertCount;
  }

  const vertexCount = (outPos.length / 3) | 0;
  const positions = new Float32Array(outPos);
  const geoN = new Float32Array(outGeoN);
  const shadeN = new Float32Array(outShadeN);
  const geometryVertexId = new Uint32Array(outGeomVertId);

  // Assemble per-vertex crevVis: exact R.crevVis for planar vertices, area-weighted normal-aligned avg for curved
  const precomputedCrevVis = new Float32Array(vertexCount);
  const curvedCrevSum = new Float32Array(vertexCount);
  const curvedCrevW = new Float32Array(vertexCount);
  let tBaseCurv = 0;
  for (let pi = 0; pi < finalParts.length; pi++) {
    const fp = finalParts[pi]!;
    if (fp.triCount === 0) continue;
    for (let lt = 0; lt < fp.triCount; lt++) {
      if (fp.triIsPrePlanar[lt] === 1) continue;
      const gt = tBaseCurv + lt;
      const io = gt * 3;
      const c = fp.triCrevVis[lt]!;
      const fnx = triGeoN[io]!, fny = triGeoN[io + 1]!, fnz = triGeoN[io + 2]!;
      const o0 = indices[io]! * 3, o1 = indices[io + 1]! * 3, o2 = indices[io + 2]! * 3;
      const e1x = positions[o1]! - positions[o0]!, e1y = positions[o1 + 1]! - positions[o0 + 1]!, e1z = positions[o1 + 2]! - positions[o0 + 2]!;
      const e2x = positions[o2]! - positions[o0]!, e2y = positions[o2 + 1]! - positions[o0 + 1]!, e2z = positions[o2 + 2]! - positions[o0 + 2]!;
      const w = 0.5 * Math.hypot(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x);
      for (let k = 0; k < 3; k++) {
        const vi = indices[io + k]!;
        if (outCrevPlanar[vi]! >= 0) continue;
        const vo = vi * 3;
        if (geoN[vo]! * fnx + geoN[vo + 1]! * fny + geoN[vo + 2]! * fnz > 0.5) {
          curvedCrevSum[vi] = curvedCrevSum[vi]! + c * w;
          curvedCrevW[vi] = curvedCrevW[vi]! + w;
        }
      }
    }
    tBaseCurv += fp.triCount;
  }
  for (let vi = 0; vi < vertexCount; vi++) {
    const pv = outCrevPlanar[vi]!;
    if (pv >= 0) {
      precomputedCrevVis[vi] = pv;
    } else if (curvedCrevW[vi]! > 0) {
      precomputedCrevVis[vi] = curvedCrevSum[vi]! / curvedCrevW[vi]!;
    } else {
      precomputedCrevVis[vi] = 1;
    }
  }

  let badVertexNormalTris = 0;
  for (let t = 0; t < totalTris; t++) {
    const f = triFlags[t]!;
    if ((f & MESH_FLAG_SHARP_FACE) !== 0) sharpFaceCount++;
    if ((f & MESH_FLAG_PLANAR) !== 0) planarFaceCount++;
    const io = t * 3;
    const fnx = triGeoN[io]!, fny = triGeoN[io + 1]!, fnz = triGeoN[io + 2]!;
    const o0 = indices[io]! * 3, o1 = indices[io + 1]! * 3, o2 = indices[io + 2]! * 3;
    if (
      geoN[o0]! * fnx + geoN[o0 + 1]! * fny + geoN[o0 + 2]! * fnz < 0.5 ||
      geoN[o1]! * fnx + geoN[o1 + 1]! * fny + geoN[o1 + 2]! * fnz < 0.5 ||
      geoN[o2]! * fnx + geoN[o2 + 1]! * fny + geoN[o2 + 2]! * fnz < 0.5
    ) {
      badVertexNormalTris++;
    }
  }
  const unmatchedHalfEdges = computeUnmatchedHalfEdges(indices, geometryVertexId, triPartId, totalTris);
  const tNormals = performance.now();

  // Stage B4: Flat indexed median-split BVH across all parts
  const bvh = buildFlatBVH(positions, indices, totalTris);
  const tBvh = performance.now();

  // Stage B5: Scale 2 macro hemisphere skyVis + bentN (reusing unmerged precomputedCrevVis!)
  let skyVis: Float32Array;
  let crevVis: Float32Array;
  let vAmb: Float32Array;
  let bentN: Float32Array;
  let uniqueBakeKeys = 0;
  let skyVisMs = 0;
  if (skipVisibilityBake || totalTris === 0) {
    skyVis = new Float32Array(vertexCount);
    skyVis.fill(1);
    crevVis = precomputedCrevVis;
    vAmb = new Float32Array(vertexCount);
    vAmb.set(crevVis);
    bentN = new Float32Array(geoN);
  } else {
    const baked = bakeTwoScaleMeshVisibility(
      positions,
      geoN,
      indices,
      triGeoN,
      bvh,
      vertexCount,
      totalTris,
      {
        visRayCount,
        visRadius,
        visFadeStart,
        precomputedCrevVis,
      },
    );
    skyVis = baked.skyVis;
    crevVis = baked.crevVis;
    vAmb = baked.vAmb;
    bentN = baked.bentN;
    uniqueBakeKeys = baked.uniqueBakeKeys;
    skyVisMs = baked.skyVisMs;
  }

  // Stage B6: Extract exact `stamp` & deterministic `scatter` records
  const stamps: MeshStampRecord[] = buildMeshStampsFromScene(scene, [pxOff, pyOff, pzOff], ev);
  const scatterPatches: MeshScatterPatch[] = [];

  for (let pi = 0; pi < scene.parts.length; pi++) {
    const part = scene.parts[pi]!;
    const exported = ev.getPartStampsAndScatters(part.id);

    if (exported.scatters.length > 0 && totalTris > 0) {
      // Gather candidate exposed triangle centroids for this part
      const candTris: number[] = [];
      for (let t = 0; t < totalTris; t++) {
        if (triPartId[t] === part.id) candTris.push(t);
      }
      if (candTris.length === 0) continue;

      for (let sci = 0; sci < exported.scatters.length; sci++) {
        const sc = exported.scatters[sci]!;
        const worldToLocal = mulMat4(sc.partToLocal, part.invWorldMat);
        const wm = worldToLocal.m;
        const rng = mulberry32(sc.op.seed);

        const order = candTris.slice();
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          const tmp = order[i]!;
          order[i] = order[j]!;
          order[j] = tmp;
        }

        const minSpacing = Math.max(1.5, sc.op.minSpacing ?? 2.0);
        const minSpacing2 = minSpacing * minSpacing;
        const clusterSize = sc.op.clusterSize ?? 2;
        const patchRadius = clusterSize >= 3 ? 1.55 : 1.25;
        const placed: Vec3[] = [];
        const faceBias = sc.op.faceBias;

        for (let ci = 0; ci < order.length && placed.length < sc.op.count; ci++) {
          const ti = order[ci]!;
          const io = ti * 3;
          const o0 = indices[io]! * 3;
          const o1 = indices[io + 1]! * 3;
          const o2 = indices[io + 2]! * 3;
          const ax = (positions[o0]! + positions[o1]! + positions[o2]!) * (1 / 3);
          const ay = (positions[o0 + 1]! + positions[o1 + 1]! + positions[o2 + 1]!) * (1 / 3);
          const az = (positions[o0 + 2]! + positions[o1 + 2]! + positions[o2 + 2]!) * (1 / 3);
          const nx = triGeoN[ti * 3]!;
          const ny = triGeoN[ti * 3 + 1]!;
          const nz = triGeoN[ti * 3 + 2]!;

          if (faceBias) {
            const bl = Math.hypot(faceBias[0], faceBias[1], faceBias[2]) || 1;
            if ((nx * faceBias[0] + ny * faceBias[1] + nz * faceBias[2]) / bl < 0.2) continue;
          }

          // Skip deeply occluded interior triangle undersides so blossoms sit on visible exterior canopy
          const avgV = (vAmb[indices[io]!]! + vAmb[indices[io + 1]!]! + vAmb[indices[io + 2]!]!) * (1 / 3);
          if (avgV < 0.4) continue;

          // Verify owner SDF d <= 0.5 and optional mask d <= 0
          const wx = ax - pxOff, wy = ay - pyOff, wz = az - pzOff;
          const lx = wm[0] * wx + wm[1] * wy + wm[2] * wz + wm[3];
          const ly = wm[4] * wx + wm[5] * wy + wm[6] * wz + wm[7];
          const lz = wm[8] * wx + wm[9] * wy + wm[10] * wz + wm[11];
          if (sc.evalOwnerScalarAtLocal(lx, ly, lz) > 0.5) continue;
          if (sc.evalMaskScalarAtLocal(lx, ly, lz) > 0) continue;

          let tooClose = false;
          for (let k = 0; k < placed.length; k++) {
            const pc = placed[k]!;
            const dx = ax - pc[0], dy = ay - pc[1], dz = az - pc[2];
            if (dx * dx + dy * dy + dz * dz < minSpacing2) {
              tooClose = true;
              break;
            }
          }
          if (tooClose) continue;

          placed.push([ax, ay, az]);
          scatterPatches.push({
            partId: part.id,
            center: [ax, ay, az],
            radius: patchRadius,
            normal: [nx, ny, nz],
            matId: sc.matId,
            protectedFlag: true,
          });
        }
      }
    }
  }

  // Stage B7: Post-merge conservative material certificate table (Council #9 P2).
  // Leaves triMatId, triFlags, merge topology, BVH, and scatter order untouched.
  const tCertStart = performance.now();
  let certifiedFragmentMat: Uint16Array | undefined;
  let certifiedTriCount = 0;
  if (totalTris > 0) {
    let certs: Uint16Array | undefined;
    let pad = 0;
    const certTilesByPart = new Map<number, Map<number, TileMaterialCertifier>>();
    let certTilesByPartFb: Map<string, TileMaterialCertifier> | null = null;
    const getTileCertifier = (
      partId: number,
      tx: number, ty: number, tz: number,
      x0: number, y0: number, z0: number,
      x1: number, y1: number, z1: number,
      tag: number,
    ): TileMaterialCertifier => {
      if (
        tx >= -1024 && tx < 1024 &&
        ty >= -1024 && ty < 1024 &&
        tz >= -1024 && tz < 1024
      ) {
        let partTiles = certTilesByPart.get(partId);
        if (partTiles === undefined) {
          partTiles = new Map();
          certTilesByPart.set(partId, partTiles);
        }
        const tKey = tag * 17179869184 + (tx + 1024) + (ty + 1024) * 2048 + (tz + 1024) * 4194304;
        let certifier = partTiles.get(tKey);
        if (certifier === undefined) {
          certifier = ev.createTileMaterialCertifier(partId, x0, y0, z0, x1, y1, z1);
          partTiles.set(tKey, certifier);
        }
        return certifier;
      }
      if (certTilesByPartFb === null) certTilesByPartFb = new Map();
      const fk = `${partId}:${tag}:${tx},${ty},${tz}`;
      let certifier = certTilesByPartFb.get(fk);
      if (certifier === undefined) {
        certifier = ev.createTileMaterialCertifier(partId, x0, y0, z0, x1, y1, z1);
        certTilesByPartFb.set(fk, certifier);
      }
      return certifier;
    };

    for (let ti = 0; ti < totalTris; ti++) {
      if ((triFlags[ti]! & MESH_FLAG_VARYING_MAT) === 0 && triMatId[ti]! > 0) continue;
      if (certs === undefined) {
        certs = new Uint16Array(totalTris);
        pad = computeMatEvalEpsClamp(maxAbsSurfaceDist) + 1e-3;
      }
      const io = ti * 3;
      const o0 = indices[io]! * 3;
      const o1 = indices[io + 1]! * 3;
      const o2 = indices[io + 2]! * 3;
      const x0 = positions[o0]! - pxOff;
      const y0 = positions[o0 + 1]! - pyOff;
      const z0 = positions[o0 + 2]! - pzOff;
      const x1 = positions[o1]! - pxOff;
      const y1 = positions[o1 + 1]! - pyOff;
      const z1 = positions[o1 + 2]! - pzOff;
      const x2 = positions[o2]! - pxOff;
      const y2 = positions[o2 + 1]! - pyOff;
      const z2 = positions[o2 + 2]! - pzOff;

      let minX = x0, maxX = x0;
      if (x1 < minX) minX = x1; else if (x1 > maxX) maxX = x1;
      if (x2 < minX) minX = x2; else if (x2 > maxX) maxX = x2;
      let minY = y0, maxY = y0;
      if (y1 < minY) minY = y1; else if (y1 > maxY) maxY = y1;
      if (y2 < minY) minY = y2; else if (y2 > maxY) maxY = y2;
      let minZ = z0, maxZ = z0;
      if (z1 < minZ) minZ = z1; else if (z1 > maxZ) maxZ = z1;
      if (z2 < minZ) minZ = z2; else if (z2 > maxZ) maxZ = z2;

      const bx0 = minX - pad, bx1 = maxX + pad;
      const by0 = minY - pad, by1 = maxY + pad;
      const bz0 = minZ - pad, bz1 = maxZ + pad;
      const partId = triPartId[ti]!;
      const cx = (bx0 + bx1) * 0.5;
      const cy = (by0 + by1) * 0.5;
      const cz = (bz0 + bz1) * 0.5;
      // 4x4x4 world tile pre-prunes DAG once per tile; O(1) return on constantCert.
      const tx = Math.floor(cx / 4);
      const ty = Math.floor(cy / 4);
      const tz = Math.floor(cz / 4);
      const tileX0 = tx * 4 - 1;
      const tileY0 = ty * 4 - 1;
      const tileZ0 = tz * 4 - 1;
      const tileX1 = tileX0 + 6;
      const tileY1 = tileY0 + 6;
      const tileZ1 = tileZ0 + 6;

      let cert;
      if (bx0 >= tileX0 && bx1 <= tileX1 && by0 >= tileY0 && by1 <= tileY1 && bz0 >= tileZ0 && bz1 <= tileZ1) {
        const tileCert = getTileCertifier(
          partId, tx, ty, tz, tileX0, tileY0, tileZ0, tileX1, tileY1, tileZ1, 0,
        );
        cert = tileCert.constantCert !== null
          ? tileCert.constantCert
          : tileCert.certifyWorldBox(bx0, by0, bz0, bx1, by1, bz1);
      } else {
        cert = ev.certifyMaterialInWorldBox(partId, bx0, by0, bz0, bx1, by1, bz1);
      }
      if (cert !== null && cert.matId > 0) {
        let flagsOr = 0;
        if (cert.protectedFlag) flagsOr |= MESH_FLAG_PROTECTED;
        if (cert.normalTransferred) flagsOr |= MESH_FLAG_NORMAL_TRANSFERRED;
        certs[ti] = ((flagsOr & 0xff) << 8) | (cert.matId & 0xff);
        certifiedTriCount++;
      }
    }
    if (certifiedTriCount > 0) {
      certifiedFragmentMat = certs;
    }
  }
  const tVis = performance.now();
  const certifyMs = tVis - tCertStart;

  const vertexBytes =
    positions.byteLength +
    geoN.byteLength +
    shadeN.byteLength +
    bentN.byteLength +
    skyVis.byteLength +
    crevVis.byteLength +
    vAmb.byteLength +
    geometryVertexId.byteLength +
    triPartId.byteLength +
    triFlags.byteLength +
    triMatId.byteLength +
    triGeoN.byteLength;
  const indexBytes = indices.byteLength;
  const bvhBytes =
    bvh.bounds.byteLength +
    bvh.leftOrTriStart.byteLength +
    bvh.rightOrTriCount.byteLength +
    bvh.triIndices.byteLength;

  const diagnostics: MeshCompileDiagnostics = {
    compileMs: tVis - tStart,
    extractMs: tExtract - tStart,
    mergeMs: tMergeEnd - tMergeStart,
    normalsMs: tNormals - tMergeEnd,
    bvhMs: tBvh - tNormals,
    crevVisMs,
    skyVisMs,
    visibilityMs: crevVisMs + skyVisMs,
    partCount: scene.parts.length,
    coarseActiveCells: counters.coarseActiveCells,
    fineSignChangeCells: counters.fineSignChangeCells,
    splitCells: counters.splitCells,
    qefFallbacks: counters.qefFallbacks,
    qefClamped: counters.qefClamped,
    degenerateSkipped: counters.degenerateSkipped,
    mergedQuads: mergedQuadsTotal,
    uniqueBakeKeys,
    unmatchedHalfEdges,
    badVertexNormalTris,
    maxAbsSurfaceDist,
    minTriAngleDeg: minAngleDeg,
    varyingMatTriCount,
    certifiedTriCount,
    certifyMs,
    totalBytes: vertexBytes + indexBytes + bvhBytes,
    vertexBytes,
    indexBytes,
    bvhBytes,
    sharpFaceCount,
    planarFaceCount,
    vertexCount,
    rawTriCount,
    triCount: totalTris,
    stampCount: stamps.length,
    scatterPatchCount: scatterPatches.length,
  };

  return {
    encoding: 'surfacemesh-v3',
    w: params.w,
    l: params.l,
    h: params.h,
    rotationCenter: params.rotationCenter,
    packOffset: params.packOffset,
    palette: scene.palette,
    scene,
    sourceVolume: params.sourceVolume,
    vertexCount,
    triCount: totalTris,
    indices,
    geometryVertexId,
    positions,
    geoN,
    shadeN,
    bentN,
    skyVis,
    crevVis,
    vAmb,
    triPartId,
    triFlags,
    triGeoN,
    triMatId,
    ...(certifiedFragmentMat !== undefined ? { certifiedFragmentMat } : {}),
    stamps,
    scatterPatches,
    bvh,
    diagnostics,
  };
}

/** Convenience helper returning a `Vec3` triangle normal for tests/diagnostics. */
export function getTriangleGeoN(mesh: SurfaceMeshIR, triIdx: number): Vec3 {
  const o = triIdx * 3;
  return [mesh.triGeoN[o]!, mesh.triGeoN[o + 1]!, mesh.triGeoN[o + 2]!];
}
