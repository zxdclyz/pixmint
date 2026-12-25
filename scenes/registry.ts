/**
 * Built-in catalog of starter props and flagship scenes shared by CLI,
 * static Playground baker, and smoke tests.
 */

import type { AuthoredVolumeIR } from '../packages/core/src';
import { buildFloatingWindmillScene } from './floating-windmill/index';
import { buildTownDriveScene } from './game-town-drive/index';
import { buildLighthouseCoveScene } from './lighthouse-cove/index';
import { buildMechaHangarScene } from './mecha-hangar/index';
import { buildRamenAlleyScene } from './ramen-alley/index';
import type { BuiltShowcaseScene } from './scene-kit';
import { buildLantern } from './starter/lantern';
import { buildCornerCafeBuilding } from './street-corner/ground-and-building';
import { buildStreetCornerScene } from './street-corner/index';
import {
  buildBistroSet,
  buildCompactCityCar,
  buildCornerStreetLamp,
} from './street-corner/vehicles-and-props';
import { buildSundialPlazaScene } from './sundial-plaza/index';

export interface PropEntry {
  readonly id: string;
  readonly labelEn: string;
  readonly labelZh: string;
  readonly bgHex: string;
  readonly build: () => AuthoredVolumeIR;
}

export interface SceneEntry {
  readonly id:
    | 'street-corner'
    | 'ramen-alley'
    | 'lighthouse-cove'
    | 'floating-windmill'
    | 'sundial-plaza'
    | 'mecha-hangar'
    | 'game-town-drive';
  readonly labelEn: string;
  readonly labelZh: string;
  readonly animated: boolean;
  readonly includeInPlayground: boolean;
  readonly build: () => BuiltShowcaseScene;
}

export const BUILTIN_PROPS: readonly PropEntry[] = [
  {
    id: 'lantern',
    labelEn: 'Stone Lantern (Starter)',
    labelZh: '石灯笼（入门）',
    bgHex: '#1f2436',
    build: buildLantern,
  },
  {
    id: 'compact-city-car',
    labelEn: 'Retro City Car',
    labelZh: '复古小车',
    bgHex: '#1f2436',
    build: buildCompactCityCar,
  },
  {
    id: 'cafe-building',
    labelEn: 'Corner Cafe Building',
    labelZh: '街角咖啡馆',
    bgHex: '#1f2436',
    build: buildCornerCafeBuilding,
  },
  {
    id: 'bistro-set',
    labelEn: 'Cafe Bistro Set',
    labelZh: '露天茶座',
    bgHex: '#1f2436',
    build: buildBistroSet,
  },
  {
    id: 'corner-street-lamp',
    labelEn: 'Corner Street Lamp',
    labelZh: '复古路灯',
    bgHex: '#1f2436',
    build: buildCornerStreetLamp,
  },
];

export const BUILTIN_SCENES: readonly SceneEntry[] = [
  {
    id: 'street-corner',
    labelEn: 'Sunlit Corner Cafe',
    labelZh: '阳光街角咖啡馆',
    animated: false,
    includeInPlayground: true,
    build: () => buildStreetCornerScene(),
  },
  {
    id: 'ramen-alley',
    labelEn: 'Midnight Ramen Alley',
    labelZh: '深夜拉面街',
    animated: false,
    includeInPlayground: true,
    build: () => buildRamenAlleyScene(),
  },
  {
    id: 'lighthouse-cove',
    labelEn: 'Cliffside Lighthouse Cove',
    labelZh: '海崖灯塔湾',
    animated: true,
    includeInPlayground: true,
    build: () => buildLighthouseCoveScene(),
  },
  {
    id: 'floating-windmill',
    labelEn: 'Skybound Windmill Isle',
    labelZh: '天空风车岛',
    animated: true,
    includeInPlayground: true,
    build: () => buildFloatingWindmillScene(),
  },
  {
    id: 'sundial-plaza',
    labelEn: 'Sundial Belltower Plaza',
    labelZh: '日晷钟楼广场',
    animated: true,
    includeInPlayground: true,
    build: () => buildSundialPlazaScene(),
  },
  {
    id: 'mecha-hangar',
    labelEn: 'Tactical Mecha Hangar',
    labelZh: '战术机甲机库',
    animated: true,
    includeInPlayground: true,
    build: () => buildMechaHangarScene(),
  },
  {
    id: 'game-town-drive',
    labelEn: 'Cozy Town Car Drive',
    labelZh: '复古小车穿城',
    animated: true,
    includeInPlayground: false,
    build: () => {
      const s = buildTownDriveScene();
      return {
        presetId: 'game-town-drive',
        label: s.label,
        prepared: s.prepared,
        bases: s.bases,
        compileMs: s.compileMs,
        assetBreakdown: s.assetBreakdown,
        totalTris: s.totalTris,
        uniqueTris: s.uniqueTris,
        totalEstBytes: s.totalEstBytes,
        paletteColorCount: s.paletteColorCount,
        paletteRampCount: s.paletteRampCount,
        defaultWidth: 320,
        defaultHeight: 180,
      };
    },
  },
];

export function findProp(id: string): PropEntry | undefined {
  return BUILTIN_PROPS.find((p) => p.id === id);
}

export function findScene(id: string): SceneEntry | undefined {
  return BUILTIN_SCENES.find((s) => s.id === id);
}
