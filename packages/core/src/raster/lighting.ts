/**
 * Council #6 locked physical SH1 outdoor lighting + Oklab perceptual quantization.
 * Direct sun is NEVER multiplied by ambient visibility. AO attenuates indirect only.
 */

import type { MaterialFinish, PhysicalLightModel, Vec3 } from '../types';

export const LIGHTING_ENV_V1: PhysicalLightModel = Object.freeze({
  sun: 0.72,
  sky: 0.16,
  scatter: 0.12,
  ground: 0.04,
  thresholds: [0.46, 0.67, 0.88] as const,
  metalT3: 0.85,
  glassT3: 0.90,
});

export interface ShadeSurfacePixelInput {
  finish: MaterialFinish;
  worldShadeN: Vec3;
  worldBentN: Vec3;
  lightDir: Vec3;
  inCastShadow: boolean;
  skyVis: number;
  crevVis: number;
  aoEnabled?: boolean;
  model?: PhysicalLightModel;
}

export interface ShadeSurfacePixelResult {
  tier: 0 | 1 | 2 | 3;
  linearIrradiance: number;
  perceptualL: number;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function shadeSurfacePixel(input: ShadeSurfacePixelInput): ShadeSurfacePixelResult {
  const m = input.model ?? LIGHTING_ENV_V1;
  const ns = input.worldShadeN;
  const L = input.lightDir;
  const ndl = ns[0] * L[0] + ns[1] * L[1] + ns[2] * L[2];

  if (input.finish === 'EMISSIVE') {
    return { tier: ndl < 0 ? 2 : 3, linearIrradiance: 1, perceptualL: 1 };
  }

  const aoOff = input.aoEnabled === false;
  const vAmb = aoOff ? 1.0 : Math.min(input.skyVis, input.crevVis);
  const nb = aoOff ? ns : input.worldBentN;
  const nbDotL = nb[0] * L[0] + nb[1] * L[1] + nb[2] * L[2];
  const eAmbOpen =
    m.sky * (0.5 + 0.5 * nb[2]) +
    m.ground * (0.5 - 0.5 * nb[2]) +
    m.scatter * (0.5 + 0.5 * nbDotL);
  const eDirect = input.inCastShadow ? 0 : m.sun * Math.max(0, ndl);
  const linearIrradiance = clamp01(eDirect + vAmb * eAmbOpen);
  const perceptualL = Math.cbrt(linearIrradiance);

  const t1 = m.thresholds[0];
  const t2 = m.thresholds[1];
  const t3 =
    input.finish === 'METAL' ? m.metalT3 : input.finish === 'GLASS' ? m.glassT3 : m.thresholds[2];
  const tier: 0 | 1 | 2 | 3 =
    perceptualL < t1 ? 0 : perceptualL < t2 ? 1 : perceptualL < t3 ? 2 : 3;
  return { tier, linearIrradiance, perceptualL };
}
