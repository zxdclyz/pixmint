/**
 * Same-source transparent 8-direction sprite export.
 * Uses the identical SurfaceMeshIR + renderPreparedSceneCPU path as the 2.5D scene.
 */

import {
  DEFAULT_CAMERA,
  DEFAULT_LIGHT_DIR,
  computeDefaultOrigin,
  recommendFrameSize,
} from '../raster/camera';
import { prepareScene, renderPreparedSceneCPU } from '../raster/raster-cpu';
import type { SurfaceMeshIR } from '../types';

export const SPRITE_YAWS_DEG: readonly number[] = [0, 45, 90, 135, 180, 225, 270, 315];

export interface SpriteStripMeta {
  name: string;
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  originX: number;
  originY: number;
  pivot: { x: number; y: number };
  yawsDeg: readonly number[];
  paletteColorCount: number;
  source: 'SurfaceMeshIR+renderPreparedSceneCPU';
  style: {
    opaqueBackground: false;
    virtualGroundShadow: false;
    outlines: true;
  };
}

export interface SpriteStripExport {
  meta: SpriteStripMeta;
  rgba1x: Uint8ClampedArray;
  width1x: number;
  height1x: number;
  rgba4x: Uint8ClampedArray;
  width4x: number;
  height4x: number;
  sceneColors: Uint32Array;
}

export interface SpriteAuditResult {
  semiAlphaCount: number;
  offPaletteCount: number;
  clippedFrames: number;
  opaquePixels: number;
}

function packedOf(rgba: Uint8ClampedArray | Uint8Array, offset: number): number {
  return (
    ((((rgba[offset] ?? 0) & 255) << 24) |
      (((rgba[offset + 1] ?? 0) & 255) << 16) |
      (((rgba[offset + 2] ?? 0) & 255) << 8) |
      ((rgba[offset + 3] ?? 0) & 255)) >>>
    0
  );
}

function paletteSet(allowedPaletteRgba: Uint32Array | readonly number[]): Set<number> {
  const set = new Set<number>();
  for (let i = 0; i < allowedPaletteRgba.length; i++) {
    const c = allowedPaletteRgba[i] ?? 0;
    if (c !== 0) set.add(c >>> 0);
  }
  return set;
}

export function auditTransparentSpriteSheet(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  allowedPaletteRgba: Uint32Array | readonly number[],
  frameCount: number,
): SpriteAuditResult {
  if (!Number.isInteger(frameCount) || frameCount < 1) {
    throw new Error(`frameCount must be a positive integer, got ${frameCount}`);
  }
  if (width % frameCount !== 0) {
    throw new Error(`sprite sheet width ${width} is not divisible by frameCount ${frameCount}`);
  }
  const frameW = width / frameCount;
  const allowed = paletteSet(allowedPaletteRgba);
  let semiAlphaCount = 0;
  let offPaletteCount = 0;
  let opaquePixels = 0;
  const clipped = new Array<boolean>(frameCount).fill(false);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const a = rgba[o + 3] ?? 0;
      if (a !== 0 && a !== 255) semiAlphaCount++;
      if (a === 255) {
        opaquePixels++;
        if (!allowed.has(packedOf(rgba, o))) offPaletteCount++;
        const frame = Math.floor(x / frameW);
        const lx = x - frame * frameW;
        if (lx === 0 || lyEdge(y, height) || lx === frameW - 1) clipped[frame] = true;
      }
    }
  }

  let clippedFrames = 0;
  for (const hit of clipped) if (hit) clippedFrames++;
  return { semiAlphaCount, offPaletteCount, clippedFrames, opaquePixels };
}

function lyEdge(y: number, height: number): boolean {
  return y === 0 || y === height - 1;
}

export function upscaleNearestRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  factor: number,
): { width: number; height: number; rgba: Uint8ClampedArray } {
  if (!Number.isInteger(factor) || factor < 1) {
    throw new Error(`upscale factor must be an integer >= 1, got ${factor}`);
  }
  if (factor === 1) return { width, height, rgba: new Uint8ClampedArray(rgba) };
  const outW = width * factor;
  const outH = height * factor;
  const out = new Uint8ClampedArray(outW * outH * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const so = (y * width + x) * 4;
      const r = rgba[so] ?? 0;
      const g = rgba[so + 1] ?? 0;
      const b = rgba[so + 2] ?? 0;
      const a = rgba[so + 3] ?? 0;
      for (let dy = 0; dy < factor; dy++) {
        for (let dx = 0; dx < factor; dx++) {
          const dO = ((y * factor + dy) * outW + (x * factor + dx)) * 4;
          out[dO] = r;
          out[dO + 1] = g;
          out[dO + 2] = b;
          out[dO + 3] = a;
        }
      }
    }
  }
  return { width: outW, height: outH, rgba: out };
}

function blit(
  dst: Uint8ClampedArray,
  dstW: number,
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dx: number,
  dy: number,
): void {
  for (let y = 0; y < srcH; y++) {
    for (let x = 0; x < srcW; x++) {
      const so = (y * srcW + x) * 4;
      const dO = ((dy + y) * dstW + (dx + x)) * 4;
      dst[dO] = src[so] ?? 0;
      dst[dO + 1] = src[so + 1] ?? 0;
      dst[dO + 2] = src[so + 2] ?? 0;
      dst[dO + 3] = src[so + 3] ?? 0;
    }
  }
}

export function exportTransparentSpriteStrip8(name: string, mesh: SurfaceMeshIR): SpriteStripExport {
  const vol = mesh.sourceVolume ?? {
    w: mesh.w,
    l: mesh.l,
    h: mesh.h,
    rotationCenter: mesh.rotationCenter,
  };
  const frameSize = recommendFrameSize(vol as never, DEFAULT_CAMERA, {
    includeShadow: false,
    lightDir: DEFAULT_LIGHT_DIR,
  });
  const frameWidth = frameSize;
  const frameHeight = frameSize;
  const origin = computeDefaultOrigin(vol as never, frameWidth, frameHeight, DEFAULT_CAMERA, {
    includeShadow: false,
    lightDir: DEFAULT_LIGHT_DIR,
  });

  const prepared = prepareScene({
    instances: [{ id: 1, mesh, transform: { yaw: 0, pitch: 0, roll: 0 } }],
    lightDir: DEFAULT_LIGHT_DIR,
  });
  const instances = prepared.scene.instances as unknown as Array<{
    transform: { yaw: number; pitch: number; roll: number };
  }>;

  const width1x = frameWidth * SPRITE_YAWS_DEG.length;
  const height1x = frameHeight;
  const rgba1x = new Uint8ClampedArray(width1x * height1x * 4);

  for (let i = 0; i < SPRITE_YAWS_DEG.length; i++) {
    const yawDeg = SPRITE_YAWS_DEG[i]!;
    instances[0]!.transform = { yaw: (yawDeg * Math.PI) / 180, pitch: 0, roll: 0 };
    const frame = renderPreparedSceneCPU(prepared, {
      width: frameWidth,
      height: frameHeight,
      originX: origin.originX,
      originY: origin.originY,
      camera: DEFAULT_CAMERA,
      lightDir: DEFAULT_LIGHT_DIR,
      style: {
        opaqueBackground: false,
        virtualGroundShadow: false,
        outlines: true,
        sun: 'bvh',
        ao: true,
      },
    });
    blit(rgba1x, width1x, frame.rgba, frameWidth, frameHeight, i * frameWidth, 0);
  }

  const up = upscaleNearestRgba(rgba1x, width1x, height1x, 4);
  const paletteColorCount = Math.max(0, prepared.sceneColors.length - 1);
  return {
    meta: {
      name,
      frameWidth,
      frameHeight,
      frameCount: SPRITE_YAWS_DEG.length,
      originX: origin.originX,
      originY: origin.originY,
      pivot: { x: origin.originX, y: origin.originY },
      yawsDeg: SPRITE_YAWS_DEG,
      paletteColorCount,
      source: 'SurfaceMeshIR+renderPreparedSceneCPU',
      style: {
        opaqueBackground: false,
        virtualGroundShadow: false,
        outlines: true,
      },
    },
    rgba1x,
    width1x,
    height1x,
    rgba4x: up.rgba,
    width4x: up.width,
    height4x: up.height,
    sceneColors: prepared.sceneColors,
  };
}
