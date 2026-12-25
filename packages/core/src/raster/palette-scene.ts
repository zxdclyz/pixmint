/**
 * Probe 02 Component 2 — Multi-Palette ScenePalette Interning & Ramp Remapping.
 *
 * Asset palettes (TRUCK_PALETTE, COTTAGE_PALETTE, POTION_CART_PALETTE) each start local
 * matId at 1. buildScenePalette() interns all unique opaque 0xRRGGBBAA colors into one
 * master table (<= 255 opaque colors; index 0 = 0x00000000 transparent) and maps every
 * instance's (palette, localMatId) to a globally unique sceneRampId (1..255).
 */

import type { MaterialPalette, MaterialRamp, RenderScene } from '../types';

export interface ScenePalette {
  /** Index 0 = transparent (0x00000000); indices 1..255 = unique opaque 0xRRGGBBAA colors. */
  sceneColors: Uint32Array;
  backgroundIndex: number;
  groundShadowIndex: number;
  /** Global MaterialRamp table indexed by sceneRampId (0 = undefined). */
  sceneRamps: Array<MaterialRamp | undefined>;
  /** Per-instance remap table: instance.id -> Uint8Array(256) mapping localMatId -> sceneRampId. */
  instanceRampRemap: Map<number, Uint8Array>;
}

function parseHexRgba(hex: string): number {
  const clean = hex.replace(/^#/, '');
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      throw new Error(`Invalid hex color: ${hex}`);
    }
    return (((r & 0xff) << 24) | ((g & 0xff) << 16) | ((b & 0xff) << 8) | 0xff) >>> 0;
  }
  if (clean.length === 8) {
    const val = parseInt(clean, 16) >>> 0;
    if ((val & 0xff) !== 0xff) {
      throw new Error(`ScenePalette requires opaque colors (AA=0xFF), got ${hex}`);
    }
    return val;
  }
  throw new Error(`Invalid hex color: ${hex}`);
}

const DEFAULT_BG_HEX = '#1f2436';
const DEFAULT_GROUND_SHADOW_HEX = '#131724';

export function buildScenePalette(scene: RenderScene): ScenePalette {
  const colorsList: number[] = [0x00000000];
  const colorToIdx = new Map<number, number>();

  const internColor = (packed: number): number => {
    const u32 = packed >>> 0;
    if ((u32 & 0xff) !== 0xff) {
      throw new Error(
        `ScenePalette: non-opaque color 0x${u32.toString(16).padStart(8, '0')} (alpha must be 0xFF)`,
      );
    }
    const existing = colorToIdx.get(u32);
    if (existing !== undefined) return existing;
    const idx = colorsList.length;
    if (idx > 255) {
      throw new Error(
        `ScenePalette: unique opaque colors exceed 255 limit across ${scene.instances.length} instances`,
      );
    }
    colorsList.push(u32);
    colorToIdx.set(u32, idx);
    return idx;
  };

  const firstPal = scene.instances[0]?.volume.palette;
  const bgPacked = scene.backgroundHex
    ? parseHexRgba(scene.backgroundHex)
    : firstPal
      ? (firstPal.colors[firstPal.backgroundIndex] ?? parseHexRgba(DEFAULT_BG_HEX))
      : parseHexRgba(DEFAULT_BG_HEX);
  const groundShadowPacked = scene.groundShadowHex
    ? parseHexRgba(scene.groundShadowHex)
    : firstPal
      ? (firstPal.colors[firstPal.groundShadowIndex] ?? parseHexRgba(DEFAULT_GROUND_SHADOW_HEX))
      : parseHexRgba(DEFAULT_GROUND_SHADOW_HEX);

  const backgroundIndex = internColor(bgPacked);
  const groundShadowIndex = internColor(groundShadowPacked);

  const sceneRamps: Array<MaterialRamp | undefined> = [undefined];
  const rampKeyToSceneId = new Map<string, number>();
  const paletteRemaps = new Map<MaterialPalette, Uint8Array>();
  const instanceRampRemap = new Map<number, Uint8Array>();
  const seenIds = new Set<number>();

  for (const inst of scene.instances) {
    if (!Number.isInteger(inst.id) || inst.id < 1 || inst.id > 65535) {
      throw new Error(`RenderInstance id must be an integer in 1..65535, got ${inst.id}`);
    }
    if (seenIds.has(inst.id)) {
      throw new Error(`Duplicate RenderInstance id ${inst.id}`);
    }
    seenIds.add(inst.id);

    const pal = inst.volume.palette;
    let remap = paletteRemaps.get(pal);
    if (!remap) {
      // Intern all opaque non-zero colors defined in this palette.
      for (let ci = 1; ci < pal.colors.length; ci++) {
        const c = pal.colors[ci] ?? 0;
        if (c !== 0) internColor(c);
      }

      remap = new Uint8Array(256);
      for (let localId = 1; localId < pal.rampsById.length; localId++) {
        const ramp = pal.rampsById[localId];
        if (!ramp) continue;
        if (localId > 255) {
          throw new Error(`Palette "${pal.name}" ramp id ${localId} exceeds Uint8 range (1..255)`);
        }
        const mapIdx = (localColorIdx: number, label: string): number => {
          if (localColorIdx === 0 || localColorIdx >= pal.colors.length) {
            throw new Error(
              `Palette "${pal.name}" ramp "${ramp.name}" ${label} references invalid color index ${localColorIdx}`,
            );
          }
          const c = pal.colors[localColorIdx] ?? 0;
          return internColor(c);
        };
        const tiers: readonly [number, number, number, number] = [
          mapIdx(ramp.tiers[0], 'tier[0]'),
          mapIdx(ramp.tiers[1], 'tier[1]'),
          mapIdx(ramp.tiers[2], 'tier[2]'),
          mapIdx(ramp.tiers[3], 'tier[3]'),
        ];
        const outlineLit = mapIdx(ramp.outline.lit, 'outline.lit');
        const outlineShadow = mapIdx(ramp.outline.shadow, 'outline.shadow');
        const valueKey = `${ramp.finish}|${tiers[0]},${tiers[1]},${tiers[2]},${tiers[3]}|${outlineLit},${outlineShadow}`;
        const existingRampId = rampKeyToSceneId.get(valueKey);
        if (existingRampId !== undefined) {
          remap[localId] = existingRampId;
          continue;
        }
        const sceneRampId = sceneRamps.length;
        if (sceneRampId > 255) {
          throw new Error(
            `ScenePalette: unique material ramps exceed 255 limit (palette "${pal.name}", ramp "${ramp.name}")`,
          );
        }
        const interned: MaterialRamp = {
          id: sceneRampId,
          name: ramp.name,
          finish: ramp.finish,
          tiers,
          outline: {
            lit: outlineLit,
            shadow: outlineShadow,
          },
        };
        sceneRamps.push(interned);
        rampKeyToSceneId.set(valueKey, sceneRampId);
        remap[localId] = sceneRampId;
      }
      paletteRemaps.set(pal, remap);
    }

    instanceRampRemap.set(inst.id, remap);
  }

  return {
    sceneColors: new Uint32Array(colorsList),
    backgroundIndex,
    groundShadowIndex,
    sceneRamps,
    instanceRampRemap,
  };
}
