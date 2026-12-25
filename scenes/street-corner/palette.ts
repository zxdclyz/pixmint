/**
 * Unified hue-shifted pixel-art palette & spatial layout blueprint
 * for the "Sunlit Corner Café" (阳光街角咖啡馆) realistic 2.5D diorama.
 *
 * Cold slate/plum/indigo shadows -> warm sunlit ochre/cream highlights.
 * All modular assets in this diorama share this exact palette (well under 255 colors)
 * and coordinate constants so road, sidewalk, building, vehicles, and props lock together cleanly.
 */

import { createMaterialPalette } from '../../packages/core/src';

export const STREET_CORNER_BG = '#1a1f2e';

/** Diorama ground plane elevation constants (in local base units before scene groundPosZ shift). */
export const ROAD_TOP_Z = 2.0;
export const SIDEWALK_TOP_Z = 4.0;
export const CURB_X = 16.0;
export const CURB_Y = 12.0;
export const BASE_HALF_X = 44.0;
export const BASE_HALF_Y = 40.0;

/**
 * Curated cohesive urban late-afternoon palette (15 materials, ~54 opaque colors).
 * Covers MATTE, METAL, GLASS, and EMISSIVE finishes on one shared color ramp table.
 */
export const STREET_CORNER_PALETTE = createMaterialPalette(
  'pixmint-street-corner-v1',
  [
    // 1. Road asphalt (cool slate-indigo shadows -> weathered warm grey tarmac)
    {
      name: 'asphalt',
      finish: 'MATTE',
      tiers: ['#232638', '#353a4f', '#4e546b', '#6d738a'],
      outline: { lit: '#232638', shadow: '#141320' },
    },
    // 2. Sidewalk concrete & paving slabs (cool violet-grey -> warm sunlit limestone)
    {
      name: 'sidewalk',
      finish: 'MATTE',
      tiers: ['#4b4d63', '#747487', '#a6a1a8', '#d4ccb8'],
      outline: { lit: '#353a4f', shadow: '#141320' },
    },
    // 3. Stone curb, sills, parapet trim & tree planter stone
    {
      name: 'curbStone',
      finish: 'MATTE',
      tiers: ['#3b3d52', '#5f6175', '#8c8a96', '#bfb8ad'],
      outline: { lit: '#2f3145', shadow: '#141320' },
    },
    // 4. Warm café exterior cream stucco walls
    {
      name: 'stucco',
      finish: 'MATTE',
      tiers: ['#6d5a68', '#a38986', '#d9bfa0', '#f5e4c3'],
      outline: { lit: '#5c4957', shadow: '#141320' },
    },
    // 5. Terracotta red brick wainscot, chimney & roof parapet cap
    {
      name: 'brick',
      finish: 'MATTE',
      tiers: ['#4a222b', '#7a373b', '#ad5349', '#d68167'],
      outline: { lit: '#3d1c24', shadow: '#141320' },
    },
    // 6. Dark roasted oak timber (door, shopfront frames, bench slats, sign frame)
    {
      name: 'woodDark',
      finish: 'MATTE',
      tiers: ['#2b1b24', '#4a2b2b', '#734436', '#a36b4b'],
      outline: { lit: '#23161e', shadow: '#141320' },
    },
    // 7. Warm honey wood (bistro tabletops, café trim, delivery crate, chair seats)
    {
      name: 'woodWarm',
      finish: 'MATTE',
      tiers: ['#4d2c28', '#7d4935', '#b57448', '#e0a569'],
      outline: { lit: '#3d2220', shadow: '#141320' },
    },
    // 8. Café awning crimson red & classic postbox red
    {
      name: 'awningRed',
      finish: 'MATTE',
      tiers: ['#541925', '#872936', '#bd4045', '#e37164'],
      outline: { lit: '#42141e', shadow: '#141320' },
    },
    // 9. Crisp cream fabric & road crosswalk paint (awning stripes, parasol, crosswalk, car roof)
    {
      name: 'cream',
      finish: 'MATTE',
      tiers: ['#8a7c87', '#bfa9a1', '#e8d7be', '#fff3db'],
      outline: { lit: '#6d5a68', shadow: '#141320' },
    },
    // 10. Wrought iron & dark rubber (lamppost, balcony railing, chair legs, tires, manhole, chalkboard)
    {
      name: 'wroughtIron',
      finish: 'METAL',
      tiers: ['#1c1e2e', '#32374d', '#57607a', '#8f9bb5'],
      outline: { lit: '#181a28', shadow: '#141320' },
    },
    // 11. Brushed chrome / galvanized steel (AC unit, car bumpers, hubcaps, awning brackets)
    {
      name: 'chrome',
      finish: 'METAL',
      tiers: ['#3a445c', '#63718c', '#9aa8bf', '#dce8f5'],
      outline: { lit: '#2f374d', shadow: '#141320' },
    },
    // 12. Architectural & vehicle glass (shopfront windows, upstairs panes, windshield)
    {
      name: 'glass',
      finish: 'GLASS',
      tiers: ['#223354', '#385c80', '#63a1ba', '#b8f0eb'],
      outline: { lit: '#1c2a45', shadow: '#141320' },
    },
    // 13. Warm café interior & streetlamp emissive glow
    {
      name: 'warmGlow',
      finish: 'EMISSIVE',
      tiers: ['#6b3a24', '#bd6f33', '#f5ad42', '#ffeb99'],
      outline: { lit: '#4a2618', shadow: '#141320' },
    },
    // 14. Street tree & flower-box lush foliage (cool teal-green shadow -> sunlit olive/lime)
    {
      name: 'foliage',
      finish: 'MATTE',
      tiers: ['#1e383b', '#2f5c4d', '#528c56', '#94bd68'],
      outline: { lit: '#182d30', shadow: '#141320' },
    },
    // 15. Compact retro city car & café shutter teal-blue paint
    {
      name: 'carTeal',
      finish: 'SATIN',
      tiers: ['#1f384d', '#2e5d75', '#4c91a3', '#8cd0d6'],
      outline: { lit: '#192d3d', shadow: '#141320' },
    },
  ],
  {
    backgroundHex: STREET_CORNER_BG,
    groundShadowHex: '#121521',
  },
);
