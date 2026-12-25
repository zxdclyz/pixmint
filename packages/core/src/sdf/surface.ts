/**
 * Council #6 sparse per-exposed-face SurfaceIR baker + two-scale visibility.
 * Packed layout: 5*(w*l*h) + 11*F bytes. Zero hash-map allocations.
 */

import { decodeOct16Into, encodeOct16 } from '../oct16';
import {
  FACE_NORMALS,
  SURFACE_FACE_FLAT,
  VOXEL_FLAG_PROTECTED,
  type AuthoredVolumeIR,
  type SurfaceIR,
  type SurfaceSample,
  type Vec3,
} from '../types';

const UNEXPOSED = 0xffffffff;
/** Must match compiler.ts: occupied iff d <= -1e-4. Duplicated to avoid a cycle with compiler.ts. */
const OCCUPANCY_EPS = -1e-4;
const CREV_R = 2.5;
const CREV_R2 = CREV_R * CREV_R;
const CREV_NORM = 3 / (Math.PI * CREV_R * CREV_R * CREV_R);
const CREV_CELL = 4; // |C_j - C_i| can reach 4 while ||p_j - p_i|| < R=2.5 because t ∈ [0,1]
const SKY_R = 6.0;
const SKY_TMIN = 1.5;
const SKY_LAUNCH = 1e-3;
const TIE_EPS = 1e-11;
const DIR_ZERO_EPS = 1e-9;

/**
 * Infinite 90° interior-corner reference for V_crev = 1 / (1 + max(0, H) / H_90_REF).
 * Continuous Melchior integral is 16/(35π) ≈ 0.145478. The discrete R=2.5 kernel on a
 * true infinite wall-floor corner measures H_i = 0.223228429002693, pinned here so
 * V_crev(90°) === 0.50 by construction.
 */
export const H_90_REF = 0.223228429002693;

export interface SurfacePartEval {
  d: number;
  geoN: Vec3;
  shadeN: Vec3;
  planar: boolean;
  isOrtho90: boolean;
  inSmin: boolean;
  normalTransferred: boolean;
  matId: number;
  varyingMat: boolean;
  protectedFlag: boolean;
}

export interface SurfaceEvaluator {
  evalPartAtWorld(partId: number, wx: number, wy: number, wz: number): SurfacePartEval;
}

export type LegacySurfaceMode = 'legacy-pca' | 'flat-face';

interface SkyRay {
  tx: number;
  ty: number;
  nz: number;
  w: number;
}

const SKY_RAYS: readonly SkyRay[] = (() => {
  const rays: SkyRay[] = [];
  const phi1 = (38 * Math.PI) / 180;
  const c1 = Math.cos(phi1);
  const s1 = Math.sin(phi1);
  const phi2 = (68 * Math.PI) / 180;
  const c2 = Math.cos(phi2);
  const s2 = Math.sin(phi2);
  // Polar angles from geoN: θ = 90° − elevation. Split at the midpoint θ=37°.
  const thetaSplit = (37 * Math.PI) / 180;
  const sin2Split = Math.sin(thetaSplit) * Math.sin(thetaSplit);
  // Cosine-weighted hemisphere measure / π so Σ w = 1.
  const wRing1 = (1 / 8) * (1 - sin2Split); // Δφ=π/4, θ∈[37°,90°]
  const wRing2 = (1 / 4) * sin2Split; // Δφ=π/2, θ∈[0°,37°]
  for (let j = 0; j < 8; j++) {
    const az = Math.PI / 8 + (j * Math.PI) / 4;
    rays.push({ tx: c1 * Math.cos(az), ty: c1 * Math.sin(az), nz: s1, w: wRing1 });
  }
  for (let j = 0; j < 4; j++) {
    const az = Math.PI / 4 + (j * Math.PI) / 2;
    rays.push({ tx: c2 * Math.cos(az), ty: c2 * Math.sin(az), nz: s2, w: wRing2 });
  }
  let sum = 0;
  for (const r of rays) sum += r.w;
  if (Math.abs(sum - 1) > 1e-12) {
    for (const r of rays) r.w /= sum;
  }
  return rays;
})();

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function u8From01(x: number): number {
  return Math.round(clamp01(x) * 255);
}

function isOcc(vol: AuthoredVolumeIR, ix: number, iy: number, iz: number): boolean {
  if (ix < 0 || iy < 0 || iz < 0 || ix >= vol.w || iy >= vol.l || iz >= vol.h) return false;
  return (vol.matId[ix + iy * vol.w + iz * vol.w * vol.l] ?? 0) !== 0;
}

function normalize3(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z);
  if (len < 1e-8 || !Number.isFinite(len)) return [0, 0, 1];
  return [x / len, y / len, z / len];
}

export function projectIntoHemisphere(n: Vec3, ng: Vec3): Vec3 {
  let nx = n[0];
  let ny = n[1];
  let nz = n[2];
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-8 || !Number.isFinite(len)) return [ng[0], ng[1], ng[2]];
  nx /= len;
  ny /= len;
  nz /= len;
  if (nx * ng[0] + ny * ng[1] + nz * ng[2] < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  return [nx, ny, nz];
}

export function getFaceSlot(surface: SurfaceIR, voxelIdx: number, face: number): number {
  const mask = surface.voxelFaceMask[voxelIdx] ?? 0;
  const bit = 1 << face;
  if ((mask & bit) === 0) return -1;
  const start = surface.voxelFaceStart[voxelIdx]!;
  if (start === UNEXPOSED) return -1;
  let below = mask & (bit - 1);
  let offset = 0;
  while (below !== 0) {
    below &= below - 1;
    offset++;
  }
  return start + offset;
}

export function measureSurfaceIRBytes(vol: { w: number; l: number; h: number; surface?: SurfaceIR }): number {
  const surface = vol.surface;
  if (!surface) throw new Error('measureSurfaceIRBytes: volume is missing SurfaceIR');
  return 5 * (vol.w * vol.l * vol.h) + 11 * surface.faceCount;
}

export function packedSurfaceIRByteLength(surface: SurfaceIR): number {
  return (
    surface.voxelFaceStart.byteLength +
    surface.voxelFaceMask.byteLength +
    surface.tCrossU8.byteLength +
    surface.geoN.byteLength +
    surface.shadeN.byteLength +
    surface.bentN.byteLength +
    surface.faceFlags.byteLength +
    surface.crossMatId.byteLength +
    surface.skyVisU8.byteLength +
    surface.crevVisU8.byteLength
  );
}

function voxelCenterOf(vol: AuthoredVolumeIR, voxelIdx: number): [number, number, number] {
  const strideZ = vol.w * vol.l;
  const iz = (voxelIdx / strideZ) | 0;
  const rem = voxelIdx - iz * strideZ;
  const iy = (rem / vol.w) | 0;
  const ix = rem - iy * vol.w;
  return [ix, iy, iz];
}

export function surfaceAt(vol: AuthoredVolumeIR, voxelIdx: number, face: number): SurfaceSample | null {
  const surface = vol.surface;
  if (!surface) return null;
  const slot = getFaceSlot(surface, voxelIdx, face);
  if (slot < 0) return null;
  const [ix, iy, iz] = voxelCenterOf(vol, voxelIdx);
  const ng = FACE_NORMALS[face]!;
  const t = (surface.tCrossU8[slot] ?? 0) / 255;
  const geo = new Float32Array(3);
  const shade = new Float32Array(3);
  const bent = new Float32Array(3);
  decodeOct16Into(surface.geoN[slot] ?? 0, geo, 0);
  decodeOct16Into(surface.shadeN[slot] ?? 0, shade, 0);
  decodeOct16Into(surface.bentN[slot] ?? 0, bent, 0);
  return {
    slot,
    pCross: [ix + t * ng[0], iy + t * ng[1], iz + t * ng[2]],
    geoN: [geo[0]!, geo[1]!, geo[2]!],
    shadeN: [shade[0]!, shade[1]!, shade[2]!],
    bentN: [bent[0]!, bent[1]!, bent[2]!],
    isFlat: ((surface.faceFlags[slot] ?? 0) & SURFACE_FACE_FLAT) !== 0,
    skyVis: (surface.skyVisU8[slot] ?? 0) / 255,
    crevVis: (surface.crevVisU8[slot] ?? 0) / 255,
    crossMatId: surface.crossMatId[slot] ?? 0,
  };
}

function solveCrossingT(
  ev: SurfaceEvaluator,
  partId: number,
  wx: number,
  wy: number,
  wz: number,
  nx: number,
  ny: number,
  nz: number,
): number {
  const d0 = ev.evalPartAtWorld(partId, wx, wy, wz).d;
  const d1 = ev.evalPartAtWorld(partId, wx + nx, wy + ny, wz + nz).d;
  // Occupied center has d0 <= OCCUPANCY_EPS; empty neighbor has d1 > OCCUPANCY_EPS.
  // Solve for d = 0 when the neighbor is strictly outside; otherwise the crossing
  // sits in the (-1e-4, 0] band and the face midpoint is the stable sample.
  if (!(d0 <= OCCUPANCY_EPS && d1 > OCCUPANCY_EPS)) return 0.5;
  let lo = 0;
  let hi = 1;
  let dLo = d0;
  let dHi = d1;
  for (let iter = 0; iter < 2; iter++) {
    const denom = dHi - dLo;
    let mid = denom > 1e-9 ? lo - (dLo * (hi - lo)) / denom : 0.5 * (lo + hi);
    if (mid <= lo + 0.05 * (hi - lo) || mid >= hi - 0.05 * (hi - lo)) {
      mid = 0.5 * (lo + hi);
    }
    const dMid = ev.evalPartAtWorld(partId, wx + mid * nx, wy + mid * ny, wz + mid * nz).d;
    if (dMid <= 0) {
      lo = mid;
      dLo = dMid;
    } else {
      hi = mid;
      dHi = dMid;
    }
  }
  const denom = dHi - dLo;
  return clamp01(denom > 1e-9 ? lo - (dLo * (hi - lo)) / denom : 0.5 * (lo + hi));
}

function allocSurface(n: number, faceCount: number): SurfaceIR {
  const voxelFaceStart = new Uint32Array(n);
  voxelFaceStart.fill(UNEXPOSED);
  return {
    encoding: 'surface-v1',
    voxelFaceStart,
    voxelFaceMask: new Uint8Array(n),
    faceCount,
    tCrossU8: new Uint8Array(faceCount),
    geoN: new Uint16Array(faceCount),
    shadeN: new Uint16Array(faceCount),
    bentN: new Uint16Array(faceCount),
    faceFlags: new Uint8Array(faceCount),
    crossMatId: new Uint8Array(faceCount),
    skyVisU8: new Uint8Array(faceCount),
    crevVisU8: new Uint8Array(faceCount),
  };
}

function fillExposureMasks(vol: AuthoredVolumeIR, surface: SurfaceIR): number {
  const { w, l, h, matId } = vol;
  const strideZ = w * l;
  let faceCount = 0;
  for (let iz = 0; iz < h; iz++) {
    const zOff = iz * strideZ;
    for (let iy = 0; iy < l; iy++) {
      const yOff = zOff + iy * w;
      for (let ix = 0; ix < w; ix++) {
        const idx = yOff + ix;
        if ((matId[idx] ?? 0) === 0) continue;
        let mask = 0;
        let cnt = 0;
        for (let f = 0; f < 6; f++) {
          const ng = FACE_NORMALS[f]!;
          if (!isOcc(vol, ix + ng[0], iy + ng[1], iz + ng[2])) {
            mask |= 1 << f;
            cnt++;
          }
        }
        if (mask !== 0) {
          surface.voxelFaceStart[idx] = faceCount;
          surface.voxelFaceMask[idx] = mask;
          faceCount += cnt;
        }
      }
    }
  }
  return faceCount;
}

function writeFace(
  surface: SurfaceIR,
  slot: number,
  t: number,
  geoN: Vec3,
  shadeN: Vec3,
  isFlat: boolean,
  crossMatId: number,
): void {
  surface.tCrossU8[slot] = u8From01(t);
  surface.geoN[slot] = encodeOct16(geoN[0], geoN[1], geoN[2]);
  surface.shadeN[slot] = encodeOct16(shadeN[0], shadeN[1], shadeN[2]);
  surface.bentN[slot] = surface.geoN[slot]!;
  surface.faceFlags[slot] = isFlat ? SURFACE_FACE_FLAT : 0;
  surface.crossMatId[slot] = crossMatId;
}

export function bakeSurfaceIRFromEvaluator(vol: AuthoredVolumeIR, ev: SurfaceEvaluator): SurfaceIR {
  const n = vol.w * vol.l * vol.h;
  const scratch = allocSurface(n, 0);
  const faceCount = fillExposureMasks(vol, scratch);
  const surface = allocSurface(n, faceCount);
  surface.voxelFaceStart.set(scratch.voxelFaceStart);
  surface.voxelFaceMask.set(scratch.voxelFaceMask);

  const pack = vol.packOffset ?? [0, 0, 0];
  const { w, l, h, matId, partId, flags } = vol;
  const strideZ = w * l;
  let slot = 0;

  for (let iz = 0; iz < h; iz++) {
    const wz = iz - pack[2];
    const zOff = iz * strideZ;
    for (let iy = 0; iy < l; iy++) {
      const wy = iy - pack[1];
      const yOff = zOff + iy * w;
      for (let ix = 0; ix < w; ix++) {
        const idx = yOff + ix;
        const mask = surface.voxelFaceMask[idx]!;
        if (mask === 0) continue;
        const wx = ix - pack[0];
        const pid = partId[idx]!;
        const vMat = matId[idx]!;
        const vProt = ((flags[idx] ?? 0) & VOXEL_FLAG_PROTECTED) !== 0;

        for (let f = 0; f < 6; f++) {
          if ((mask & (1 << f)) === 0) continue;
          const ng = FACE_NORMALS[f]!;
          const nx = ng[0];
          const ny = ng[1];
          const nz = ng[2];
          let t = solveCrossingT(ev, pid, wx, wy, wz, nx, ny, nz);
          let sample = ev.evalPartAtWorld(pid, wx + t * nx, wy + t * ny, wz + t * nz);
          let geoN: Vec3 = sample.geoN;
          let shadeN: Vec3 = sample.shadeN;
          let isFlat = false;
          const gDotNg = geoN[0] * nx + geoN[1] * ny + geoN[2] * nz;

          if (sample.planar && sample.isOrtho90 && !sample.inSmin && gDotNg > 0.999) {
            isFlat = true;
            geoN = [nx, ny, nz];
            shadeN = sample.normalTransferred ? sample.shadeN : [nx, ny, nz];
            t = 0.5;
          } else if (!sample.normalTransferred && gDotNg < 0.05) {
            const probe = ev.evalPartAtWorld(
              pid,
              wx + (t - 0.25) * nx,
              wy + (t - 0.25) * ny,
              wz + (t - 0.25) * nz,
            );
            const pDot = probe.geoN[0] * nx + probe.geoN[1] * ny + probe.geoN[2] * nz;
            if (pDot >= 0.05) {
              geoN = probe.geoN;
              shadeN = probe.shadeN;
            } else {
              geoN = [nx, ny, nz];
              shadeN = [nx, ny, nz];
              t = 0.5;
              isFlat = sample.planar && sample.isOrtho90;
            }
          }

          let cMat = vMat;
          if (!vProt && sample.matId !== 0) cMat = sample.matId;
          writeFace(surface, slot, t, geoN, shadeN, isFlat, cMat);
          slot++;
        }
      }
    }
  }

  bakeVisibilityOnSurface(vol, surface);
  return surface;
}

export function bakeLegacySurfaceIR(vol: AuthoredVolumeIR, mode: LegacySurfaceMode): SurfaceIR {
  const n = vol.w * vol.l * vol.h;
  const scratch = allocSurface(n, 0);
  const faceCount = fillExposureMasks(vol, scratch);
  const surface = allocSurface(n, faceCount);
  surface.voxelFaceStart.set(scratch.voxelFaceStart);
  surface.voxelFaceMask.set(scratch.voxelFaceMask);

  const { w, l, h, matId, normals } = vol;
  const strideZ = w * l;
  const pca = new Float32Array(3);
  let slot = 0;
  const isFlat = mode === 'flat-face';

  for (let iz = 0; iz < h; iz++) {
    const zOff = iz * strideZ;
    for (let iy = 0; iy < l; iy++) {
      const yOff = zOff + iy * w;
      for (let ix = 0; ix < w; ix++) {
        const idx = yOff + ix;
        const mask = surface.voxelFaceMask[idx]!;
        if (mask === 0) continue;
        if (!isFlat) decodeOct16Into(normals[idx] ?? 0, pca, 0);
        for (let f = 0; f < 6; f++) {
          if ((mask & (1 << f)) === 0) continue;
          const ng = FACE_NORMALS[f]!;
          const nrm: Vec3 = isFlat
            ? [ng[0], ng[1], ng[2]]
            : projectIntoHemisphere([pca[0]!, pca[1]!, pca[2]!], ng);
          writeFace(surface, slot, 0.5, nrm, nrm, isFlat, matId[idx]!);
          slot++;
        }
      }
    }
  }

  bakeVisibilityOnSurface(vol, surface);
  return surface;
}

function decodeAllGeoN(surface: SurfaceIR): Float32Array {
  const out = new Float32Array(surface.faceCount * 3);
  for (let i = 0; i < surface.faceCount; i++) {
    decodeOct16Into(surface.geoN[i] ?? 0, out, i * 3);
  }
  return out;
}

function facePoint(
  vol: AuthoredVolumeIR,
  surface: SurfaceIR,
  voxelIdx: number,
  face: number,
  slot: number,
): [number, number, number] {
  const [ix, iy, iz] = voxelCenterOf(vol, voxelIdx);
  const ng = FACE_NORMALS[face]!;
  const t = (surface.tCrossU8[slot] ?? 0) / 255;
  return [ix + t * ng[0], iy + t * ng[1], iz + t * ng[2]];
}

/** Measure discrete H_i at one face slot (same kernel as bakeVisibilityOnSurface). */
export function measureCreviceH(
  vol: AuthoredVolumeIR,
  surface: SurfaceIR,
  slot: number,
  voxelIdx: number,
  face: number,
): number {
  const geo = decodeAllGeoN(surface);
  return creviceHAt(vol, surface, geo, slot, voxelIdx, face);
}

function creviceHAt(
  vol: AuthoredVolumeIR,
  surface: SurfaceIR,
  geo: Float32Array,
  slotI: number,
  voxelIdx: number,
  faceI: number,
): number {
  const { w, l, h } = vol;
  const strideZ = w * l;
  const [ix, iy, iz] = voxelCenterOf(vol, voxelIdx);
  const [pix, piy, piz] = facePoint(vol, surface, voxelIdx, faceI, slotI);
  const oi = slotI * 3;
  const nix = geo[oi]!;
  const niy = geo[oi + 1]!;
  const niz = geo[oi + 2]!;

  const x0 = Math.max(0, ix - CREV_CELL);
  const x1 = Math.min(w - 1, ix + CREV_CELL);
  const y0 = Math.max(0, iy - CREV_CELL);
  const y1 = Math.min(l - 1, iy + CREV_CELL);
  const z0 = Math.max(0, iz - CREV_CELL);
  const z1 = Math.min(h - 1, iz + CREV_CELL);

  let sum = 0;
  for (let qz = z0; qz <= z1; qz++) {
    const qzOff = qz * strideZ;
    for (let qy = y0; qy <= y1; qy++) {
      const qyOff = qzOff + qy * w;
      for (let qx = x0; qx <= x1; qx++) {
        const qIdx = qyOff + qx;
        const qMask = surface.voxelFaceMask[qIdx]!;
        if (qMask === 0) continue;
        let slotJ = surface.voxelFaceStart[qIdx]!;
        for (let f = 0; f < 6; f++) {
          if ((qMask & (1 << f)) === 0) continue;
          if (slotJ !== slotI) {
            const oj = slotJ * 3;
            const njx = geo[oj]!;
            const njy = geo[oj + 1]!;
            const njz = geo[oj + 2]!;
            if (nix * njx + niy * njy + niz * njz > -0.5) {
              const [pjx, pjy, pjz] = facePoint(vol, surface, qIdx, f, slotJ);
              const dx = pjx - pix;
              const dy = pjy - piy;
              const dz = pjz - piz;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 > 1e-8 && d2 < CREV_R2) {
                const ngj = FACE_NORMALS[f]!;
                const areaW = Math.abs(njx * ngj[0] + njy * ngj[1] + njz * ngj[2]);
                const wRad = 1 - d2 / CREV_R2;
                const conv = (nix - njx) * dx + (niy - njy) * dy + (niz - njz) * dz;
                sum += areaW * wRad * wRad * conv;
              }
            }
          }
          slotJ++;
        }
      }
    }
  }
  return CREV_NORM * sum;
}

function traceBoundedGridHitDist(
  vol: AuthoredVolumeIR,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  ignoreVoxelIdx: number,
): number {
  const { w, l, h, matId } = vol;
  const strideZ = w * l;
  const gox = ox + 0.5;
  const goy = oy + 0.5;
  const goz = oz + 0.5;

  let tMin = 0;
  let tMax = maxDist;
  let stepX = 0;
  let invDx = 0;
  if (Math.abs(dx) < DIR_ZERO_EPS) {
    if (gox < 0 || gox >= w) return -1;
  } else {
    invDx = 1 / dx;
    let t0 = (0 - gox) * invDx;
    let t1 = (w - gox) * invDx;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    stepX = dx > 0 ? 1 : -1;
  }
  let stepY = 0;
  let invDy = 0;
  if (Math.abs(dy) < DIR_ZERO_EPS) {
    if (goy < 0 || goy >= l) return -1;
  } else {
    invDy = 1 / dy;
    let t0 = (0 - goy) * invDy;
    let t1 = (l - goy) * invDy;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    stepY = dy > 0 ? 1 : -1;
  }
  let stepZ = 0;
  let invDz = 0;
  if (Math.abs(dz) < DIR_ZERO_EPS) {
    if (goz < 0 || goz >= h) return -1;
  } else {
    invDz = 1 / dz;
    let t0 = (0 - goz) * invDz;
    let t1 = (h - goz) * invDz;
    if (t0 > t1) {
      const tmp = t0;
      t0 = t1;
      t1 = tmp;
    }
    if (t0 > tMin) tMin = t0;
    if (t1 < tMax) tMax = t1;
    stepZ = dz > 0 ? 1 : -1;
  }
  if (tMin >= tMax) return -1;

  const sx = gox + tMin * dx;
  const sy = goy + tMin * dy;
  const sz = goz + tMin * dz;
  let ix = Math.max(0, Math.min(w - 1, Math.floor(sx)));
  let iy = Math.max(0, Math.min(l - 1, Math.floor(sy)));
  let iz = Math.max(0, Math.min(h - 1, Math.floor(sz)));

  let tNextX = stepX === 0 ? Infinity : (ix + (stepX > 0 ? 1 : 0) - gox) * invDx;
  let tNextY = stepY === 0 ? Infinity : (iy + (stepY > 0 ? 1 : 0) - goy) * invDy;
  let tNextZ = stepZ === 0 ? Infinity : (iz + (stepZ > 0 ? 1 : 0) - goz) * invDz;

  let tCur = tMin;
  for (let step = 0; step < 32; step++) {
    let tLeave = tNextX;
    if (tNextY < tLeave) tLeave = tNextY;
    if (tNextZ < tLeave) tLeave = tNextZ;
    const tExit = tLeave < tMax ? tLeave : tMax;
    if (tExit - tCur > TIE_EPS) {
      const vi = ix + iy * w + iz * strideZ;
      if (vi !== ignoreVoxelIdx && (matId[vi] ?? 0) !== 0) {
        return tCur;
      }
    }
    if (tLeave >= tMax) return -1;
    const thresh = tLeave + TIE_EPS;
    if (stepX !== 0 && tNextX <= thresh) {
      ix += stepX;
      if (ix < 0 || ix >= w) return -1;
      tNextX = (ix + (stepX > 0 ? 1 : 0) - gox) * invDx;
    }
    if (stepY !== 0 && tNextY <= thresh) {
      iy += stepY;
      if (iy < 0 || iy >= l) return -1;
      tNextY = (iy + (stepY > 0 ? 1 : 0) - goy) * invDy;
    }
    if (stepZ !== 0 && tNextZ <= thresh) {
      iz += stepZ;
      if (iz < 0 || iz >= h) return -1;
      tNextZ = (iz + (stepZ > 0 ? 1 : 0) - goz) * invDz;
    }
    tCur = tLeave;
  }
  return -1;
}

function tangentFrame(gnx: number, gny: number, gnz: number): [number, number, number, number, number, number] {
  let ux: number;
  let uy: number;
  let uz: number;
  if (Math.abs(gnz) < 0.9) {
    const inv = 1 / Math.hypot(-gny, gnx);
    ux = -gny * inv;
    uy = gnx * inv;
    uz = 0;
  } else {
    const inv = 1 / Math.hypot(gnz, -gnx);
    ux = gnz * inv;
    uy = 0;
    uz = -gnx * inv;
  }
  const vx = gny * uz - gnz * uy;
  const vy = gnz * ux - gnx * uz;
  const vz = gnx * uy - gny * ux;
  return [ux, uy, uz, vx, vy, vz];
}

export function bakeVisibilityOnSurface(vol: AuthoredVolumeIR, surface: SurfaceIR): void {
  const geo = decodeAllGeoN(surface);
  const { w, l, h } = vol;
  const strideZ = w * l;

  for (let iz = 0; iz < h; iz++) {
    const zOff = iz * strideZ;
    for (let iy = 0; iy < l; iy++) {
      const yOff = zOff + iy * w;
      for (let ix = 0; ix < w; ix++) {
        const idx = yOff + ix;
        const mask = surface.voxelFaceMask[idx]!;
        if (mask === 0) continue;
        let slot = surface.voxelFaceStart[idx]!;
        for (let f = 0; f < 6; f++) {
          if ((mask & (1 << f)) === 0) continue;
          const H = creviceHAt(vol, surface, geo, slot, idx, f);
          const vCrev = 1 / (1 + Math.max(0, H) / H_90_REF);
          surface.crevVisU8[slot] = u8From01(vCrev);

          const o = slot * 3;
          const gnx = geo[o]!;
          const gny = geo[o + 1]!;
          const gnz = geo[o + 2]!;
          const [px, py, pz] = facePoint(vol, surface, idx, f, slot);
          const ox = px + SKY_LAUNCH * gnx;
          const oy = py + SKY_LAUNCH * gny;
          const oz = pz + SKY_LAUNCH * gnz;
          const [ux, uy, uz, vx, vy, vz] = tangentFrame(gnx, gny, gnz);

          let vSky = 0;
          let bx = 0;
          let by = 0;
          let bz = 0;
          for (let k = 0; k < SKY_RAYS.length; k++) {
            const ray = SKY_RAYS[k]!;
            const rdx = ray.tx * ux + ray.ty * vx + ray.nz * gnx;
            const rdy = ray.tx * uy + ray.ty * vy + ray.nz * gny;
            const rdz = ray.tx * uz + ray.ty * vz + ray.nz * gnz;
            const tHit = traceBoundedGridHitDist(vol, ox, oy, oz, rdx, rdy, rdz, SKY_R, idx);
            let vk = 1;
            if (tHit >= SKY_TMIN) {
              const u = clamp01((tHit - SKY_TMIN) / (SKY_R - SKY_TMIN));
              vk = u * u * (3 - 2 * u);
            }
            const wk = ray.w * vk;
            vSky += wk;
            bx += wk * rdx;
            by += wk * rdy;
            bz += wk * rdz;
          }
          surface.skyVisU8[slot] = u8From01(vSky);
          const bLen = Math.hypot(bx, by, bz);
          if (bLen < 1e-4) {
            surface.bentN[slot] = surface.geoN[slot]!;
          } else {
            surface.bentN[slot] = encodeOct16(bx / bLen, by / bLen, bz / bLen);
          }
          slot++;
        }
      }
    }
  }
}
