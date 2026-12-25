/**
 * Unified hue-shifted coastal daylight palette & spatial layout blueprint
 * for "Cliffside Lighthouse Cove" (悬崖灯塔海湾) realistic 2.5D diorama.
 *
 * Crisp maritime daylight: cool indigo-teal ocean shadows -> warm sunlit sand,
 * limestone, whitewash, signal red, copper dome, and glowing amber beacon.
 * All modular assets share this exact palette (well under 255 colors) and
 * coordinate constants so terrain, lighthouse, cottage, pier, boat, and props
 * lock together cleanly with zero overlaps.
 */

import { createMaterialPalette } from '../../packages/core/src';

export const LIGHTHOUSE_COVE_BG = '#172235';

/** Diorama ground/surface elevation constants (in local terrain base units). */
export const WATER_TOP_Z = 2.0;
export const BEACH_TOP_Z = 4.0;
export const PIER_DECK_HEIGHT = 3.0;
export const PIER_TOP_Z = WATER_TOP_Z + PIER_DECK_HEIGHT; // 5.0
export const CLIFF_MID_Z = 10.0;
export const CLIFF_TOP_Z = 14.0;
export const BASE_HALF_X = 44.0;
export const BASE_HALF_Y = 40.0;

/**
 * Curated cohesive coastal maritime daylight palette (16 materials, ~64 ramp colors).
 * Covers MATTE, SATIN, METAL, GLASS, and EMISSIVE finishes on one shared table.
 */
export const LIGHTHOUSE_COVE_PALETTE = createMaterialPalette(
  'pixmint-lighthouse-cove-v1',
  [
    // 1. Deep teal-cerulean ocean water
    {
      name: 'oceanDeep',
      finish: 'SATIN',
      tiers: ['#12334d', '#1c5373', '#297a99', '#4aa8bd'],
      outline: { lit: '#0f2940', shadow: '#0a1424' },
    },
    // 2. Crisp white-cyan seafoam shoreline rim & wave crests
    {
      name: 'seafoam',
      finish: 'MATTE',
      tiers: ['#5b9dad', '#8ec7cc', '#c9ebe6', '#f2fcf9'],
      outline: { lit: '#3f7687', shadow: '#0d1b2b' },
    },
    // 3. Warm sunlit cove beach sand
    {
      name: 'sand',
      finish: 'MATTE',
      tiers: ['#7a6050', '#b38d6b', '#dfc08e', '#f7e5b7'],
      outline: { lit: '#634c40', shadow: '#141724' },
    },
    // 4. Coastal limestone/basalt stepped cliff faces & stonework
    {
      name: 'cliffRock',
      finish: 'MATTE',
      tiers: ['#2c3245', '#4c5266', '#757a8a', '#a6a7b0'],
      outline: { lit: '#232838', shadow: '#0f1320' },
    },
    // 5. Sunlit coastal cliff meadow grass
    {
      name: 'grass',
      finish: 'MATTE',
      tiers: ['#23423b', '#3a6e4c', '#63a159', '#a6cf6b'],
      outline: { lit: '#1b332e', shadow: '#0f1722' },
    },
    // 6. Iconic maritime signal red (lighthouse bands, buoy, waterline, lifebuoy)
    {
      name: 'lighthouseRed',
      finish: 'MATTE',
      tiers: ['#541620', '#8c232d', '#c73a3b', '#eb6e5e'],
      outline: { lit: '#421119', shadow: '#140f1c' },
    },
    // 7. Crisp coastal lime whitewash (tower stripes, cottage walls, boat upper hull)
    {
      name: 'whitewash',
      finish: 'MATTE',
      tiers: ['#7a7f94', '#b0b3bf', '#dedad3', '#faf6ed'],
      outline: { lit: '#62667a', shadow: '#141724' },
    },
    // 8. Coastal slate-blue pitched roof & shutters
    {
      name: 'slateRoof',
      finish: 'MATTE',
      tiers: ['#1e293d', '#314461', '#4d6a8c', '#7c9cb8'],
      outline: { lit: '#161f30', shadow: '#0d121f' },
    },
    // 9. Dark weathered oak timber (pilings, doors, boat gunwale, firewood bark, pine trunk)
    {
      name: 'timberDark',
      finish: 'MATTE',
      tiers: ['#291b22', '#47302d', '#6e4c3b', '#9c7153'],
      outline: { lit: '#21151b', shadow: '#0f121e' },
    },
    // 10. Sun-bleached warm driftwood/timber (pier planks, crates, barrels, skiff, rope)
    {
      name: 'timberWarm',
      finish: 'MATTE',
      tiers: ['#4a3228', '#785239', '#ab7c52', '#d9ad77'],
      outline: { lit: '#3b261f', shadow: '#121320' },
    },
    // 11. Wrought iron (gallery deck, railings, bollards, buoy cage, barrel hoops)
    {
      name: 'iron',
      finish: 'METAL',
      tiers: ['#191d2b', '#2d354a', '#505e78', '#8696b3'],
      outline: { lit: '#141724', shadow: '#0a0d17' },
    },
    // 12. Warm coastal copper dome cap, finial & lantern trim
    {
      name: 'copper',
      finish: 'METAL',
      tiers: ['#42221c', '#783c2a', '#b86843', '#ebaa75'],
      outline: { lit: '#331a16', shadow: '#140f1a' },
    },
    // 13. Maritime glass (lantern room glazing, portholes, wheelhouse windows)
    {
      name: 'glass',
      finish: 'GLASS',
      tiers: ['#1e3a59', '#326387', '#5ca6bd', '#baf2ee'],
      outline: { lit: '#162b45', shadow: '#0c1626' },
    },
    // 14. Glowing amber beacon core, cottage windows, dockside lantern & buoy tip
    {
      name: 'beaconGlow',
      finish: 'EMISSIVE',
      tiers: ['#7d431e', '#cc7b29', '#fabd42', '#fff3a8'],
      outline: { lit: '#572d14', shadow: '#1a121c' },
    },
    // 15. Deep maritime navy hull & accents (fishing boat hull)
    {
      name: 'navyHull',
      finish: 'SATIN',
      tiers: ['#152238', '#223b5e', '#355d8c', '#5e8fc2'],
      outline: { lit: '#101a2c', shadow: '#0a101d' },
    },
    // 16. Deep wind-swept coastal pine foliage (contrasts crisply with bright meadow grass)
    {
      name: 'pineFoliage',
      finish: 'MATTE',
      tiers: ['#162b2c', '#22473e', '#356b50', '#5a9964'],
      outline: { lit: '#112122', shadow: '#0c141d' },
    },
  ],
  {
    backgroundHex: LIGHTHOUSE_COVE_BG,
    groundShadowHex: '#0e1524',
  },
);
