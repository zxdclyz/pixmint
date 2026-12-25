/**
 * Probe 02 Component 2 — Exact Orthonormal Camera Basis, Rigid Transforms & Framing.
 *
 * Council #2 projection decomposition for arbitrary CameraSpec { squash: s, lift: l }:
 *   k = hypot(s, l)
 *   R = (1, 0, 0)              screen-right unit axis
 *   D = (0, s, -l) / k         screen-down unit axis
 *   V = (0, l, s) / k          toward-camera unit depth axis (dot(D, V) === 0 strictly)
 *   rayDir = -V
 *   ex = R, ey = D / k
 *
 *   sx    = ox + dot(P, R)
 *   sy    = oy + k * dot(P, D)
 *   depth = dot(P, V)
 *   P0(px, py) = (px - ox) * ex + (py - oy) * ey
 *   ray(t) = P0 + t * rayDir   =>  depth(ray(t)) = -t
 */

import type {
  CameraBasis,
  CameraSpec,
  EnhancedVolumeIR,
  RigidTransform,
  SceneGBuffer,
  Vec3,
} from '../types';

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (len < 1e-8 || !Number.isFinite(len)) {
    throw new Error(`Cannot normalize degenerate vector (${v[0]}, ${v[1]}, ${v[2]})`);
  }
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** Established 1:1 Z-slice stylized default framing (k = hypot(0.68, 1.0)). */
export const DEFAULT_CAMERA: CameraSpec = { squash: 0.68, lift: 1.0 };

/** Normalized upper-left 3/4 side-key light (+X right => -X lit side; +Y softly lit front; +Z bright top). */
export const DEFAULT_LIGHT_DIR: Vec3 = normalizeVec3([-0.50, 0.18, 0.847]);

function cleanZero(v: number): number {
  return v === 0 ? 0 : v;
}

function normalizeAngle(rad: number): number {
  const twoPi = Math.PI * 2;
  let r = rad % twoPi;
  if (r < 0) r += twoPi;
  if (r >= twoPi) r = 0;
  return cleanZero(r);
}

function snapTrig(v: number): number {
  if (Math.abs(v) < 1e-12) return 0;
  if (Math.abs(v - 1) < 1e-12) return 1;
  if (Math.abs(v + 1) < 1e-12) return -1;
  return v;
}

/** Strictly isotropic orthographic camera preset (k === 1.0). */
export function orthoCamera(elevationDeg: number): CameraSpec {
  if (!Number.isFinite(elevationDeg)) {
    throw new Error(`orthoCamera elevationDeg must be finite, got ${elevationDeg}`);
  }
  const rad = normalizeAngle((elevationDeg * Math.PI) / 180);
  return { squash: snapTrig(Math.sin(rad)), lift: snapTrig(Math.cos(rad)) };
}

/** Build the exact orthonormal camera basis (R, D, V) and explicit vertical screen scale k. */
export function buildCameraBasis(camera: CameraSpec): CameraBasis {
  const s = cleanZero(clamp(camera.squash, 0, 1));
  const l = cleanZero(Math.max(0, camera.lift));
  const k = Math.hypot(s, l);
  if (!Number.isFinite(k) || k < 1e-6) {
    throw new Error(`CameraSpec (squash=${camera.squash}, lift=${camera.lift}) is degenerate`);
  }
  const invK = 1 / k;
  const invK2 = invK * invK;
  return {
    squash: s,
    lift: l,
    k,
    R: [1, 0, 0],
    D: [0, cleanZero(s * invK), cleanZero(-l * invK)],
    V: [0, cleanZero(l * invK), cleanZero(s * invK)],
    rayDir: [0, cleanZero(-l * invK), cleanZero(-s * invK)],
    ex: [1, 0, 0],
    ey: [0, cleanZero(s * invK2), cleanZero(-l * invK2)],
  };
}

/** Precomputed row-major 3×3 rigid rotation + positive uniform scale + translation. */
export interface InstanceMatrix {
  readonly pos: Vec3;
  readonly scale: number;
  readonly invScale: number;
  /** Row-major 3×3 pure orthonormal rotation M = Rz(yaw) * Rx(pitch) * Ry(roll). */
  readonly m: readonly [number, number, number, number, number, number, number, number, number];
}

/**
 * Build row-major 3×3 rigid transform M = Rz(yaw) * Rx(pitch) * Ry(roll) with uniform scale.
 * Inverse is simply invM = M^T / scale (unit normals transform via M * n_local unchanged).
 */
export function buildInstanceMatrix(t?: RigidTransform): InstanceMatrix {
  const pos: Vec3 = t?.pos ?? [0, 0, 0];
  const yaw = normalizeAngle(t?.yaw ?? 0);
  const pitch = normalizeAngle(t?.pitch ?? 0);
  const roll = normalizeAngle(t?.roll ?? 0);
  const scale = t?.scale ?? 1.0;
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new Error(`RigidTransform scale must be finite and > 0, got ${scale}`);
  }
  const ct = snapTrig(Math.cos(yaw));
  const st = snapTrig(Math.sin(yaw));
  const cp = snapTrig(Math.cos(pitch));
  const sp = snapTrig(Math.sin(pitch));
  const cr = snapTrig(Math.cos(roll));
  const sr = snapTrig(Math.sin(roll));
  const m: readonly [number, number, number, number, number, number, number, number, number] = [
    cleanZero(ct * cr - st * sp * sr),
    cleanZero(-st * cp),
    cleanZero(ct * sr + st * sp * cr),
    cleanZero(st * cr + ct * sp * sr),
    cleanZero(ct * cp),
    cleanZero(st * sr - ct * sp * cr),
    cleanZero(-cp * sr),
    cleanZero(sp),
    cleanZero(cp * cr),
  ];
  return { pos, scale, invScale: 1 / scale, m };
}

/** Transform a local direction vector by pure rotation M (preserves unit length). */
export function transformDirLocalToWorld(mat: InstanceMatrix, lx: number, ly: number, lz: number): Vec3 {
  const m = mat.m;
  return [
    m[0] * lx + m[1] * ly + m[2] * lz,
    m[3] * lx + m[4] * ly + m[5] * lz,
    m[6] * lx + m[7] * ly + m[8] * lz,
  ];
}

/** Transform a world direction vector by M^T (preserves unit length, unscaled). */
export function transformDirWorldToLocalUnit(mat: InstanceMatrix, wx: number, wy: number, wz: number): Vec3 {
  const m = mat.m;
  return [
    m[0] * wx + m[3] * wy + m[6] * wz,
    m[1] * wx + m[4] * wy + m[7] * wz,
    m[2] * wx + m[5] * wy + m[8] * wz,
  ];
}

/** Transform an asset-space point p_a (rotating about (cx, cy, 0)) into world space. */
export function localToWorldPoint(
  mat: InstanceMatrix,
  cx: number,
  cy: number,
  lx: number,
  ly: number,
  lz: number,
): Vec3 {
  const dx = lx - cx;
  const dy = ly - cy;
  const dz = lz;
  const m = mat.m;
  const s = mat.scale;
  return [
    mat.pos[0] + s * (m[0] * dx + m[1] * dy + m[2] * dz),
    mat.pos[1] + s * (m[3] * dx + m[4] * dy + m[5] * dz),
    mat.pos[2] + s * (m[6] * dx + m[7] * dy + m[8] * dz),
  ];
}

/** Transform a world-space point into asset space (rotating about (cx, cy, 0)). */
export function worldToLocalPoint(
  mat: InstanceMatrix,
  cx: number,
  cy: number,
  wx: number,
  wy: number,
  wz: number,
): Vec3 {
  const dx = wx - mat.pos[0];
  const dy = wy - mat.pos[1];
  const dz = wz - mat.pos[2];
  const m = mat.m;
  const is = mat.invScale;
  return [
    cx + is * (m[0] * dx + m[3] * dy + m[6] * dz),
    cy + is * (m[1] * dx + m[4] * dy + m[7] * dz),
    is * (m[2] * dx + m[5] * dy + m[8] * dz),
  ];
}

export interface FramingOptions {
  includeShadow?: boolean;
  lightDir?: Vec3;
}

export interface FramingVolume {
  readonly w: number;
  readonly l: number;
  readonly h: number;
  readonly rotationCenter?: readonly [number, number];
}

function shadowReach(vol: FramingVolume, lightDir: Vec3 | undefined): number {
  const light = normalizeVec3(lightDir ?? DEFAULT_LIGHT_DIR);
  const lz = Math.max(1e-3, light[2]);
  return (vol.h / lz) * Math.hypot(light[0], light[1]);
}

/** Yaw-independent logical origin matching standard framing (plus optional shadow room). */
export function computeDefaultOrigin(
  vol: FramingVolume,
  width: number,
  height: number,
  camera: CameraSpec,
  opts?: FramingOptions,
): { originX: number; originY: number } {
  const squash = clamp(camera.squash, 0, 1);
  const lift = camera.lift;
  const radius = Math.hypot(vol.w / 2, vol.l / 2);
  const zTop = (vol.h - 0.5) * Math.abs(lift);
  const zBot = 0.5 * Math.abs(lift);
  const reach = opts?.includeShadow ? shadowReach(vol, opts.lightDir) : 0;
  let yMin = -radius * squash - zTop;
  let yMax = radius * squash + zBot;
  const margin = 3;
  if (reach > 0) {
    const shadowYMin = yMin - reach * squash;
    const shadowYMax = yMax + reach * squash;
    const shadowFits =
      shadowYMax - shadowYMin + margin * 2 <= height && radius + reach + margin <= width / 2;
    if (shadowFits) {
      yMin = shadowYMin;
      yMax = shadowYMax;
    }
  }
  const oMin = margin - yMin;
  const oMax = height - 1 - margin - yMax;
  const preferred = Math.floor(height * 0.68);
  const originY =
    oMin <= oMax ? Math.round(Math.min(oMax, Math.max(oMin, preferred))) : Math.round((oMin + oMax) / 2);
  return { originX: Math.floor(width / 2), originY };
}

/** Square frame that fits every yaw of `vol` under `camera`, including outline and optional shadow slack. */
export function recommendFrameSize(
  vol: FramingVolume,
  camera: CameraSpec,
  opts?: FramingOptions,
): number {
  const squash = clamp(camera.squash, 0, 1);
  const lift = Math.abs(camera.lift);
  const radius = Math.hypot(vol.w / 2, vol.l / 2);
  const yMin = -radius * squash - (vol.h - 0.5) * lift;
  const yMax = radius * squash + 0.5 * lift;
  let span = Math.max(radius * 2, yMax - yMin);
  if (opts?.includeShadow) {
    const reach = shadowReach(vol, opts.lightDir);
    span = Math.max(span + 2 * reach, radius * 2 + 2 * reach);
  }
  return Math.max(8, Math.ceil(span + 12));
}

/** Single-pass strict integer nearest-neighbor upscale of RGBA + paletteIdx. */
export function upscaleNearest(
  frame: SceneGBuffer,
  factor: number,
): { width: number; height: number; rgba: Uint8ClampedArray; paletteIdx: Uint8Array } {
  if (!Number.isInteger(factor) || factor < 1) {
    throw new Error(`upscaleNearest factor must be an integer >= 1, got ${factor}`);
  }
  if (factor === 1) {
    return {
      width: frame.width,
      height: frame.height,
      rgba: new Uint8ClampedArray(frame.rgba),
      paletteIdx: new Uint8Array(frame.paletteIdx),
    };
  }
  const width = frame.width * factor;
  const height = frame.height * factor;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const paletteIdx = new Uint8Array(width * height);
  const srcRgba = frame.rgba;
  const srcPal = frame.paletteIdx;
  for (let y = 0; y < frame.height; y++) {
    const y0 = y * factor;
    const srcRow = y * frame.width;
    for (let x = 0; x < frame.width; x++) {
      const src = srcRow + x;
      const so = src * 4;
      const r = srcRgba[so] ?? 0;
      const g = srcRgba[so + 1] ?? 0;
      const b = srcRgba[so + 2] ?? 0;
      const a = srcRgba[so + 3] ?? 0;
      const pi = srcPal[src] ?? 0;
      const x0 = x * factor;
      for (let dy = 0; dy < factor; dy++) {
        const dstRow = (y0 + dy) * width + x0;
        for (let dx = 0; dx < factor; dx++) {
          const dst = dstRow + dx;
          const dO = dst * 4;
          rgba[dO] = r;
          rgba[dO + 1] = g;
          rgba[dO + 2] = b;
          rgba[dO + 3] = a;
          paletteIdx[dst] = pi;
        }
      }
    }
  }
  return { width, height, rgba, paletteIdx };
}
