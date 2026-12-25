/**
 * Stage A — Continuous SDF Ray-March / Bracketed Root-Refinement Oracle
 * (Council #7, frozen 4038fec camera & framing parity).
 *
 * Uses `createSceneEvaluator` & `lastCompiledSceneByVolume` directly with zero
 * voxelization so silhouette ownership, contact positions, and material boundaries
 * represent exact continuous SDF ground truth.
 */

import {
  DEFAULT_CAMERA,
  DEFAULT_LIGHT_DIR,
  buildCameraBasis,
  buildInstanceMatrix,
  computeDefaultOrigin,
  localToWorldPoint,
  normalizeVec3,
  transformDirLocalToWorld,
  transformDirWorldToLocalUnit,
  worldToLocalPoint,
  type InstanceMatrix,
} from '../raster/camera';
import { shadeSurfacePixel } from '../raster/lighting';
import {
  createSceneEvaluator,
  lastCompiledSceneByVolume,
  type SceneEvaluator,
} from '../sdf/compiler';
import type { AABB3, PlacedPartIR, SceneIR } from '../sdf/nodes';
import type { AuthoredVolumeIR, CameraSpec, Vec3 } from '../types';

export interface SdfOracleHandle {
  readonly volume: AuthoredVolumeIR;
  readonly scene: SceneIR;
  readonly evaluator: SceneEvaluator;
  readonly packOffset: readonly [number, number, number];
  readonly rotationCenter: readonly [number, number];
  readonly partById: Map<number, PlacedPartIR>;
}

export function createSdfOracle(volume: AuthoredVolumeIR): SdfOracleHandle {
  const scene = lastCompiledSceneByVolume.get(volume);
  if (!scene) {
    throw new Error(
      'createSdfOracle: missing SceneIR in lastCompiledSceneByVolume for AuthoredVolumeIR',
    );
  }
  const partById = new Map<number, PlacedPartIR>();
  for (const p of scene.parts) {
    partById.set(p.id, p);
  }
  return {
    volume,
    scene,
    evaluator: createSceneEvaluator(scene),
    packOffset: volume.packOffset ?? [0, 0, 0],
    rotationCenter: volume.rotationCenter,
    partById,
  };
}

export interface OracleHit {
  readonly hit: true;
  readonly tWorld: number;
  readonly depth: number;
  readonly partId: number;
  readonly partName: string;
  readonly matId: number;
  readonly hitPosWorld: Vec3;
  readonly hitPosAsset: Vec3;
  readonly hitPosScene: Vec3;
  readonly geoN: Vec3;
  readonly shadeN: Vec3;
  readonly worldGeoN: Vec3;
  readonly worldShadeN: Vec3;
  readonly planar: boolean;
  readonly normalTransferred: boolean;
  readonly protectedFlag: boolean;
  readonly noOutline: boolean;
  readonly sdfValue: number;
}

export interface OracleMiss {
  readonly hit: false;
  readonly minSignedDist: number;
}

export type OracleTraceResult = OracleHit | OracleMiss;

const AABB_PAD = 1.5;
const MAX_STEP = 0.14;
const MIN_STEP = 0.03;
const BISECT_ITERS = 24;
const SHADOW_BIAS = 0.025;
const MIN_GROUND_SHADOW_LZ = 1e-4;

function intersectRayAABB(
  b: AABB3,
  pad: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minT: number,
  maxT: number,
): [number, number] | null {
  let t0 = minT;
  let t1 = maxT;

  if (Math.abs(dx) < 1e-12) {
    if (ox < b.minX - pad || ox > b.maxX + pad) return null;
  } else {
    const inv = 1 / dx;
    let a = (b.minX - pad - ox) * inv;
    let c = (b.maxX + pad - ox) * inv;
    if (a > c) {
      const tmp = a;
      a = c;
      c = tmp;
    }
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    if (t0 > t1) return null;
  }

  if (Math.abs(dy) < 1e-12) {
    if (oy < b.minY - pad || oy > b.maxY + pad) return null;
  } else {
    const inv = 1 / dy;
    let a = (b.minY - pad - oy) * inv;
    let c = (b.maxY + pad - oy) * inv;
    if (a > c) {
      const tmp = a;
      a = c;
      c = tmp;
    }
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    if (t0 > t1) return null;
  }

  if (Math.abs(dz) < 1e-12) {
    if (oz < b.minZ - pad || oz > b.maxZ + pad) return null;
  } else {
    const inv = 1 / dz;
    let a = (b.minZ - pad - oz) * inv;
    let c = (b.maxZ + pad - oz) * inv;
    if (a > c) {
      const tmp = a;
      a = c;
      c = tmp;
    }
    if (a > t0) t0 = a;
    if (c < t1) t1 = c;
    if (t0 > t1) return null;
  }

  return [t0, t1];
}

function marchPart(
  ev: SceneEvaluator,
  part: PlacedPartIR,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minT: number,
  maxT: number,
  earlyExit: boolean,
): { t: number; minD: number } | { t: null; minD: number } {
  const span = intersectRayAABB(part.worldBounds, AABB_PAD, ox, oy, oz, dx, dy, dz, minT, maxT);
  if (!span) return { t: null, minD: Infinity };

  const [tEnter, tExit] = span;
  let t = tEnter;
  let prevT = tEnter;
  let prevD = ev.evalPartAtWorld(part.id, ox + t * dx, oy + t * dy, oz + t * dz).d;
  let minD = prevD;

  if (prevD <= 0) {
    return { t, minD };
  }

  const maxIters = Math.ceil((tExit - tEnter) / MIN_STEP) + 16;
  for (let iter = 0; iter < maxIters; iter++) {
    const step = Math.min(MAX_STEP, Math.max(MIN_STEP, prevD * 0.45));
    t = prevT + step;
    if (t > tExit) {
      // Sample exact exit endpoint once so grazing exits are never missed
      const dEnd = ev.evalPartAtWorld(part.id, ox + tExit * dx, oy + tExit * dy, oz + tExit * dz).d;
      if (dEnd < minD) minD = dEnd;
      if (dEnd <= 0) {
        if (earlyExit) return { t: tExit, minD };
        let lo = prevT;
        let hi = tExit;
        for (let b = 0; b < BISECT_ITERS; b++) {
          const mid = 0.5 * (lo + hi);
          const dm = ev.evalPartAtWorld(part.id, ox + mid * dx, oy + mid * dy, oz + mid * dz).d;
          if (dm <= 0) hi = mid;
          else lo = mid;
        }
        return { t: hi, minD };
      }
      break;
    }

    const d = ev.evalPartAtWorld(part.id, ox + t * dx, oy + t * dy, oz + t * dz).d;
    if (d < minD) minD = d;

    if (d <= 0) {
      if (earlyExit) return { t, minD };
      let lo = prevT;
      let hi = t;
      for (let b = 0; b < BISECT_ITERS; b++) {
        const mid = 0.5 * (lo + hi);
        const dm = ev.evalPartAtWorld(part.id, ox + mid * dx, oy + mid * dy, oz + mid * dz).d;
        if (dm <= 0) hi = mid;
        else lo = mid;
      }
      return { t: hi, minD };
    }

    prevT = t;
    prevD = d;
  }

  return { t: null, minD };
}

/**
 * Trace a single exact continuous SDF ray in world camera space against `oracle`.
 */
export function traceOracleRay(
  oracle: SdfOracleHandle,
  mat: InstanceMatrix,
  rayOriginWorld: Vec3,
  rayDirWorld: Vec3,
  minT = -1e4,
  maxT = 1e4,
  onlyPartId?: number,
): OracleTraceResult {
  const { packOffset, rotationCenter, scene, evaluator } = oracle;
  const cx = rotationCenter[0];
  const cy = rotationCenter[1];
  const localO = worldToLocalPoint(
    mat,
    cx,
    cy,
    rayOriginWorld[0],
    rayOriginWorld[1],
    rayOriginWorld[2],
  );
  const dUnitRaw = transformDirWorldToLocalUnit(
    mat,
    rayDirWorld[0],
    rayDirWorld[1],
    rayDirWorld[2],
  );
  const dLen = Math.hypot(dUnitRaw[0], dUnitRaw[1], dUnitRaw[2]);
  if (dLen < 1e-12) return { hit: false, minSignedDist: Infinity };
  const invDLen = 1 / dLen;
  const dx = dUnitRaw[0] * invDLen;
  const dy = dUnitRaw[1] * invDLen;
  const dz = dUnitRaw[2] * invDLen;

  const ox = localO[0] - packOffset[0];
  const oy = localO[1] - packOffset[1];
  const oz = localO[2] - packOffset[2];

  const tScaleToWorld = mat.scale * invDLen;
  let bestT = maxT / tScaleToWorld;
  const minTLocal = minT / tScaleToWorld;
  let bestPart: PlacedPartIR | null = null;
  let minSignedDist = Infinity;

  for (let i = 0; i < scene.parts.length; i++) {
    const part = scene.parts[i]!;
    if (onlyPartId !== undefined && part.id !== onlyPartId) continue;
    const res = marchPart(evaluator, part, ox, oy, oz, dx, dy, dz, minTLocal, bestT, false);
    if (res.minD < minSignedDist) minSignedDist = res.minD;
    if (res.t !== null && res.t < bestT) {
      bestT = res.t;
      bestPart = part;
    }
  }

  if (!bestPart) return { hit: false, minSignedDist };

  const sx = ox + bestT * dx;
  const sy = oy + bestT * dy;
  const sz = oz + bestT * dz;
  const ev = evaluator.evalPartAtWorld(bestPart.id, sx, sy, sz);

  const ax = sx + packOffset[0];
  const ay = sy + packOffset[1];
  const az = sz + packOffset[2];
  const hitPosWorld = localToWorldPoint(mat, cx, cy, ax, ay, az);
  const tWorld = bestT * tScaleToWorld;
  const worldGeoN = transformDirLocalToWorld(mat, ev.geoN[0], ev.geoN[1], ev.geoN[2]);
  const worldShadeN = transformDirLocalToWorld(mat, ev.shadeN[0], ev.shadeN[1], ev.shadeN[2]);

  return {
    hit: true,
    tWorld,
    depth: -tWorld,
    partId: bestPart.id,
    partName: bestPart.name,
    matId: ev.matId,
    hitPosWorld,
    hitPosAsset: [ax, ay, az],
    hitPosScene: [sx, sy, sz],
    geoN: ev.geoN,
    shadeN: ev.shadeN,
    worldGeoN,
    worldShadeN,
    planar: ev.planar,
    normalTransferred: ev.normalTransferred,
    protectedFlag: ev.protectedFlag,
    noOutline: bestPart.noOutline,
    sdfValue: ev.d,
  };
}

/** Check whether a scene-space point is occluded along unit scene-space `sunDir`. */
export function isOracleShadowed(
  oracle: SdfOracleHandle,
  sx: number,
  sy: number,
  sz: number,
  sunDx: number,
  sunDy: number,
  sunDz: number,
  maxT = 256,
): boolean {
  const { scene, evaluator } = oracle;
  for (let i = 0; i < scene.parts.length; i++) {
    const part = scene.parts[i]!;
    const res = marchPart(evaluator, part, sx, sy, sz, sunDx, sunDy, sunDz, 0, maxT, true);
    if (res.t !== null) return true;
  }
  return false;
}

export interface OraclePixelProbeOpts {
  width?: number;
  height?: number;
  yawDeg: number;
  px: number;
  py: number;
  camera?: CameraSpec;
  lightDir?: Vec3;
  virtualGroundShadow?: boolean;
  onlyPartId?: number;
}

/** Exact continuous SDF query for a specific logical pixel `(px, py)` under 4038fec framing. */
export function probeOraclePixel(
  oracle: SdfOracleHandle,
  opts: OraclePixelProbeOpts,
): OracleTraceResult {
  const camera = opts.camera ?? DEFAULT_CAMERA;
  const lightDir = normalizeVec3(opts.lightDir ?? DEFAULT_LIGHT_DIR);
  const includeShadow = opts.virtualGroundShadow ?? true;
  const size =
    opts.width ??
    opts.height ??
    recommendSize(oracle.volume, camera, includeShadow, lightDir);
  const width = opts.width ?? size;
  const height = opts.height ?? size;
  const { originX, originY } = computeDefaultOrigin(oracle.volume, width, height, camera, {
    includeShadow,
    lightDir,
  });
  const basis = buildCameraBasis(camera);
  const mat = buildInstanceMatrix({ yaw: (opts.yawDeg * Math.PI) / 180 });
  const dxScreen = opts.px - originX;
  const dyScreen = opts.py - originY;
  const p0: Vec3 = [
    dxScreen * basis.ex[0] + dyScreen * basis.ey[0],
    dxScreen * basis.ex[1] + dyScreen * basis.ey[1],
    dxScreen * basis.ex[2] + dyScreen * basis.ey[2],
  ];
  return traceOracleRay(oracle, mat, p0, basis.rayDir, -1e4, 1e4, opts.onlyPartId);
}

function recommendSize(
  vol: AuthoredVolumeIR,
  camera: CameraSpec,
  includeShadow: boolean,
  lightDir: Vec3,
): number {
  const s = Math.min(1, Math.max(0, camera.squash));
  const l = Math.abs(camera.lift);
  const radius = Math.hypot(vol.w / 2, vol.l / 2);
  const yMin = -radius * s - (vol.h - 0.5) * l;
  const yMax = radius * s + 0.5 * l;
  let span = Math.max(radius * 2, yMax - yMin);
  if (includeShadow) {
    const lz = Math.max(1e-3, lightDir[2]);
    const reach = (vol.h / lz) * Math.hypot(lightDir[0], lightDir[1]);
    span = Math.max(span + 2 * reach, radius * 2 + 2 * reach);
  }
  return Math.max(8, Math.ceil(span + 12));
}

export interface OracleFrame {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  readonly occupiedMask: Uint8Array;
  readonly groundShadowMask: Uint8Array;
  readonly partBuf: Uint16Array;
  readonly matBuf: Uint8Array;
  readonly zBuf: Float32Array;
  readonly tierBuf: Uint8Array;
  readonly shadowBuf: Uint8Array;
}

export interface OracleRenderOptions {
  width: number;
  height: number;
  yawDeg: number;
  camera?: CameraSpec;
  lightDir?: Vec3;
  originX?: number;
  originY?: number;
  virtualGroundShadow?: boolean;
  opaqueBackground?: boolean;
  backgroundHex?: string;
  outlines?: boolean;
}

function parseHexRgba(hex: string): number {
  const clean = hex.replace(/^#/, '');
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return (((r & 0xff) << 24) | ((g & 0xff) << 16) | ((b & 0xff) << 8) | 0xff) >>> 0;
  }
  return parseInt(clean, 16) >>> 0;
}

function writePacked(rgba: Uint8ClampedArray, pix: number, packed: number): void {
  const o = pix * 4;
  rgba[o] = (packed >>> 24) & 255;
  rgba[o + 1] = (packed >>> 16) & 255;
  rgba[o + 2] = (packed >>> 8) & 255;
  rgba[o + 3] = packed & 255;
}

/**
 * Render a full 1× continuous SDF oracle reference frame with exact camera framing,
 * exact continuous material evaluation, exact ray-marched cast shadows, and unmodified
 * `shadeSurfacePixel` (`V_amb = 1.0`, since oracle is the geometry/material/shadow truth).
 */
export function renderOracleFrame(oracle: SdfOracleHandle, opts: OracleRenderOptions): OracleFrame {
  const { width, height } = opts;
  const camera = opts.camera ?? DEFAULT_CAMERA;
  const light = normalizeVec3(opts.lightDir ?? DEFAULT_LIGHT_DIR);
  const virtualGroundShadow = opts.virtualGroundShadow ?? true;
  const opaqueBackground = opts.opaqueBackground ?? true;
  const outlines = opts.outlines ?? true;

  const defOrigin = computeDefaultOrigin(oracle.volume, width, height, camera, {
    includeShadow: virtualGroundShadow,
    lightDir: light,
  });
  const originX = opts.originX ?? defOrigin.originX;
  const originY = opts.originY ?? defOrigin.originY;
  const basis = buildCameraBasis(camera);
  const mat = buildInstanceMatrix({ yaw: (opts.yawDeg * Math.PI) / 180 });
  const sunLocal = transformDirWorldToLocalUnit(mat, light[0], light[1], light[2]);
  const sunLen = Math.hypot(sunLocal[0], sunLocal[1], sunLocal[2]) || 1;
  const sdx = sunLocal[0] / sunLen;
  const sdy = sunLocal[1] / sunLen;
  const sdz = sunLocal[2] / sunLen;

  const pal = oracle.scene.palette;
  const bgPacked = opts.backgroundHex
    ? parseHexRgba(opts.backgroundHex)
    : (pal.colors[pal.backgroundIndex] ?? 0x1f2436ff);
  const gsPacked = pal.colors[pal.groundShadowIndex] ?? 0x131724ff;

  const nPix = width * height;
  const rgba = new Uint8ClampedArray(nPix * 4);
  const occupiedMask = new Uint8Array(nPix);
  const groundShadowMask = new Uint8Array(nPix);
  const partBuf = new Uint16Array(nPix);
  const matBuf = new Uint8Array(nPix);
  const zBuf = new Float32Array(nPix);
  zBuf.fill(Number.NEGATIVE_INFINITY);
  const tierBuf = new Uint8Array(nPix);
  const shadowBuf = new Uint8Array(nPix);
  const noOutlineBuf = new Uint8Array(nPix);

  if (opaqueBackground) {
    for (let i = 0; i < nPix; i++) writePacked(rgba, i, bgPacked);
  }

  const canGroundShadow = virtualGroundShadow && light[2] > MIN_GROUND_SHADOW_LZ;
  const { ex, ey, rayDir } = basis;
  const cx = oracle.rotationCenter[0];
  const cy = oracle.rotationCenter[1];
  const pack = oracle.packOffset;

  for (let py = 0; py < height; py++) {
    const dyS = py - originY;
    const row = py * width;
    for (let px = 0; px < width; px++) {
      const dxS = px - originX;
      const pix = row + px;
      const p0: Vec3 = [
        dxS * ex[0] + dyS * ey[0],
        dxS * ex[1] + dyS * ey[1],
        dxS * ex[2] + dyS * ey[2],
      ];

      const res = traceOracleRay(oracle, mat, p0, rayDir);
      if (!res.hit) {
        if (canGroundShadow) {
          const tG = (-0.5 - p0[2]) / rayDir[2];
          const gx = p0[0] + tG * rayDir[0];
          const gy = p0[1] + tG * rayDir[1];
          const loc = worldToLocalPoint(mat, cx, cy, gx, gy, -0.5 + 1e-3);
          const sx = loc[0] - pack[0];
          const sy = loc[1] - pack[1];
          const sz = loc[2] - pack[2];
          if (isOracleShadowed(oracle, sx, sy, sz, sdx, sdy, sdz)) {
            groundShadowMask[pix] = 1;
            shadowBuf[pix] = 1;
            writePacked(rgba, pix, gsPacked);
          }
        }
        continue;
      }

      occupiedMask[pix] = 1;
      partBuf[pix] = res.partId;
      matBuf[pix] = res.matId;
      zBuf[pix] = res.depth;
      noOutlineBuf[pix] = res.noOutline ? 1 : 0;

      const ramp = pal.rampsById[res.matId];
      if (!ramp) continue;
      let inShadow = false;
      if (ramp.finish !== 'EMISSIVE') {
        const gDotL =
          res.worldGeoN[0] * light[0] +
          res.worldGeoN[1] * light[1] +
          res.worldGeoN[2] * light[2];
        if (gDotL > 0) {
          const sx = res.hitPosScene[0] + SHADOW_BIAS * res.geoN[0];
          const sy = res.hitPosScene[1] + SHADOW_BIAS * res.geoN[1];
          const sz = res.hitPosScene[2] + SHADOW_BIAS * res.geoN[2];
          inShadow = isOracleShadowed(oracle, sx, sy, sz, sdx, sdy, sdz);
        }
      }
      shadowBuf[pix] = inShadow ? 1 : 0;
      const shaded = shadeSurfacePixel({
        finish: ramp.finish,
        worldShadeN: res.worldShadeN,
        worldBentN: res.worldShadeN,
        lightDir: light,
        inCastShadow: inShadow,
        skyVis: 1,
        crevVis: 1,
        aoEnabled: false,
      });
      tierBuf[pix] = shaded.tier;
      writePacked(rgba, pix, pal.colors[ramp.tiers[shaded.tier]] ?? 0);
    }
  }

  if (outlines) {
    for (let py = 0; py < height; py++) {
      const row = py * width;
      for (let px = 0; px < width; px++) {
        const i = row + px;
        if (occupiedMask[i] !== 0) continue;
        let best = -1;
        let bestZ = Number.NEGATIVE_INFINITY;
        const consider = (j: number) => {
          if (occupiedMask[j] === 0) return;
          if (noOutlineBuf[j] !== 0) return;
          const zj = zBuf[j]!;
          if (zj > bestZ) {
            bestZ = zj;
            best = j;
          }
        };
        if (px > 0) consider(i - 1);
        if (px + 1 < width) consider(i + 1);
        if (py > 0) consider(i - width);
        if (py + 1 < height) consider(i + width);
        if (best < 0) continue;
        const ramp = pal.rampsById[matBuf[best] ?? 0];
        if (!ramp) continue;
        const palIdx =
          (tierBuf[best] ?? 0) >= 2 && (shadowBuf[best] ?? 0) === 0
            ? ramp.outline.lit
            : ramp.outline.shadow;
        writePacked(rgba, i, pal.colors[palIdx] ?? 0);
      }
    }
  }

  return {
    width,
    height,
    rgba,
    occupiedMask,
    groundShadowMask,
    partBuf,
    matBuf,
    zBuf,
    tierBuf,
    shadowBuf,
  };
}
