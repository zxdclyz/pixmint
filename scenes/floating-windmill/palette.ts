/**
 * Unified hue-shifted pixel-art palette & spatial layout blueprint
 * for "Skybound Windmill Isle" (天空风车浮岛) floating sky-island diorama.
 *
 * Twilight indigo/plum shadows -> warm golden-hour terracotta/amber/cream highlights.
 * All modular assets in this diorama share this exact palette (well under 255 colors)
 * and coordinate constants so the floating island, windmill, spinning sails, brook,
 * stone bridge, sky-pier, hovering sky-skiff, trees, and props lock together cleanly.
 */

import { createMaterialPalette } from '../../packages/core/src';

export const FLOATING_WINDMILL_BG = '#1b2338';

/** Uniform showcase presentation scale so the diorama fills 240x160 crisply at 1x pixels. */
export const DIORAMA_SCALE = 1.4;

/** Elevation of the flat emerald meadow plateau inside sky-island-base (local Z). */
export const MEADOW_TOP_Z = 21.0;

/** Exact authored windmill placement on the island plateau (island-local coords). */
export const WINDMILL_POS_X = -8.0;
export const WINDMILL_POS_Y = -7.0;

/**
 * Exact rotor hub coordinates in windmill-tower local space (authored before packOffset).
 * - Tower front dormer stops at y = 7.5; axle shaft extends to y = 9.5.
 * - Sails hub spans y in [-1.5, 1.5] around its own center (0, 0, SAILS_HUB_Z_LOCAL),
 *   so placing sails with a microscopic 0.06 clearance puts hub center at y = 11.06
 *   in tower-local space (zero clipping, seamless visual attachment).
 */
export const TOWER_AXLE_END_Y = 9.5;
export const TOWER_HUB_Z_LOCAL = 21.0;
export const SAILS_CLEARANCE_GAP = 0.06;
export const SAILS_HUB_HALF_THICK_Y = 1.5;
export const SAILS_HUB_Y_IN_TOWER =
  TOWER_AXLE_END_Y + SAILS_CLEARANCE_GAP + SAILS_HUB_HALF_THICK_Y; // 11.06

/** Authored Z height of the sail hub inside windmill-sails local SDF coordinates. */
export const SAILS_HUB_Z_LOCAL = 13.0;
/** Conservative maximum radial reach of the 4-blade sail lattice from its hub center. */
export const SAILS_MAX_RADIUS = 13.0;

/** Brook centerline X coordinates (island-local). */
export const BROOK_CENTER_X = 10.0;

/** Sky-skiff seamless hover amplitude and pitch wobble (radians). */
export const SKIFF_BOB_AMPLITUDE = 1.1;
export const SKIFF_PITCH_RAD = (1.5 * Math.PI) / 180;

/**
 * Curated Ghibli twilight-hour sky-island palette (15 materials, ~60 opaque colors).
 * Covers MATTE, SATIN, METAL, GLASS, and EMISSIVE finishes on one shared ramp table.
 */
export const FLOATING_WINDMILL_PALETTE = createMaterialPalette(
  'pixmint-floating-windmill-v1',
  [
    // 1. Underside bedrock strata (cool plum-indigo shadows -> warm terracotta sandstone)
    {
      name: 'bedrock',
      finish: 'MATTE',
      tiers: ['#2c2238', '#573642', '#8f554b', '#c48362'],
      outline: { lit: '#241c2e', shadow: '#12101f' },
    },
    // 2. Upper cliff limestone rim & rocky ledges
    {
      name: 'limestone',
      finish: 'MATTE',
      tiers: ['#403c52', '#6e6573', '#a69696', '#d6c6b8'],
      outline: { lit: '#332f42', shadow: '#12101f' },
    },
    // 3. Lush emerald meadow plateau & storybook tree foliage
    {
      name: 'meadowGrass',
      finish: 'MATTE',
      tiers: ['#1c3b40', '#2d6350', '#549658', '#99cc6b'],
      outline: { lit: '#173036', shadow: '#12101f' },
    },
    // 4. Winding sunlit dirt footpath
    {
      name: 'dirtPath',
      finish: 'MATTE',
      tiers: ['#4d383c', '#7d5748', '#b5845e', '#e3ba86'],
      outline: { lit: '#3d2c30', shadow: '#12101f' },
    },
    // 5. Weathered masonry stone (tower plinth, bridge, steps, lantern pillar)
    {
      name: 'stone',
      finish: 'MATTE',
      tiers: ['#3a3f57', '#616880', '#9498ab', '#c9c8cf'],
      outline: { lit: '#2e3247', shadow: '#12101f' },
    },
    // 6. Warm cream exterior windmill stucco
    {
      name: 'stucco',
      finish: 'MATTE',
      tiers: ['#6d5d6e', '#a68c8f', '#d9c0a9', '#f5e6cc'],
      outline: { lit: '#574a59', shadow: '#12101f' },
    },
    // 7. Terracotta roof shingles & sky-skiff vermilion stripes
    {
      name: 'roofTerra',
      finish: 'MATTE',
      tiers: ['#54212c', '#8c3439', '#c45147', '#eb8467'],
      outline: { lit: '#421922', shadow: '#12101f' },
    },
    // 8. Verdigris copper trim & roof accents
    {
      name: 'roofCopper',
      finish: 'SATIN',
      tiers: ['#1f3e4a', '#31696d', '#549e96', '#96d6c3'],
      outline: { lit: '#18313b', shadow: '#12101f' },
    },
    // 9. Dark roasted oak timber (framing, door, pier pilings, sail spars, gondola)
    {
      name: 'woodDark',
      finish: 'MATTE',
      tiers: ['#2b1b26', '#4c2c2c', '#754636', '#a66e4c'],
      outline: { lit: '#21151e', shadow: '#12101f' },
    },
    // 10. Warm honey wood (pier deck, barrel, bridge rails, axle collar)
    {
      name: 'woodWarm',
      finish: 'MATTE',
      tiers: ['#523029', '#854e37', '#bf7c4a', '#e8af70'],
      outline: { lit: '#402520', shadow: '#12101f' },
    },
    // 11. Cream linen canvas (windmill sails, dirigible balloon, flour sacks, waterfall foam)
    {
      name: 'sailCanvas',
      finish: 'MATTE',
      tiers: ['#7e798f', '#b5a7ab', '#e6d7c3', '#fff6e3'],
      outline: { lit: '#635f73', shadow: '#12101f' },
    },
    // 12. Antique brass / ironwork (hub cap, bollards, barrel hoops, skiff propeller, lantern frame)
    {
      name: 'brass',
      finish: 'METAL',
      tiers: ['#3b2f38', '#6e513e', '#b0844a', '#ebd07f'],
      outline: { lit: '#2c222a', shadow: '#12101f' },
    },
    // 13. Sparkling turquoise brook & cliff waterfall cascade
    {
      name: 'water',
      finish: 'GLASS',
      tiers: ['#1c3c63', '#2e6f99', '#52b4cf', '#b8f7f0'],
      outline: { lit: '#162f4f', shadow: '#12101f' },
    },
    // 14. Warm glowing windows, sky-lantern & meadow path lantern
    {
      name: 'warmGlow',
      finish: 'EMISSIVE',
      tiers: ['#733b22', '#c77030', '#f7b140', '#fff0a3'],
      outline: { lit: '#542a18', shadow: '#12101f' },
    },
    // 15. Sunlit sakura/apricot blossom clusters & meadow wildflowers
    {
      name: 'blossom',
      finish: 'MATTE',
      tiers: ['#6b354b', '#ab526b', '#e08490', '#fcc9c2'],
      outline: { lit: '#54293b', shadow: '#12101f' },
    },
  ],
  {
    backgroundHex: FLOATING_WINDMILL_BG,
    groundShadowHex: '#101424',
  },
);
