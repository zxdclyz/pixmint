/**
 * Unified hue-shifted pixel-art palette & spatial layout blueprint
 * for "Midnight Ramen Izakaya Alley" (深夜拉面屋台) 2.5D diorama.
 *
 * Cold midnight-indigo/plum shadows -> warm incandescent lantern amber/cream highlights.
 * All modular assets share this exact palette (well under 255 colors) and coordinate
 * constants so wet flagstones, curb porch, machiya ramen shop, lanterns, vending machine,
 * delivery bike, and autumn maple lock together cleanly.
 */

import { createMaterialPalette } from '../../packages/core/src';

export const RAMEN_ALLEY_BG = '#121628';

/** Diorama ground plane elevation constants (in local base units before scene groundPosZ shift). */
export const ALLEY_TOP_Z = 2.0;
export const CURB_TOP_Z = 4.0;
export const CURB_X = 18.0;
export const CURB_Y = 10.0;
export const BASE_HALF_X = 42.0;
export const BASE_HALF_Y = 38.0;

/**
 * Curated cohesive midnight Japanese alley palette (15 materials, ~52 opaque colors).
 * Covers MATTE, SATIN, METAL, GLASS, and EMISSIVE finishes on one shared color ramp table.
 */
export const RAMEN_ALLEY_PALETTE = createMaterialPalette(
  'pixmint-ramen-alley-v1',
  [
    // 1. Wet dark-slate alley flagstones (deep indigo shadow -> damp cool blue-slate)
    {
      name: 'slateAlley',
      finish: 'MATTE',
      tiers: ['#191c2e', '#262b42', '#38405c', '#525e7d'],
      outline: { lit: '#191c2e', shadow: '#0d0e1a' },
    },
    // 2. Damp satin curb borders & stepping stone sheen
    {
      name: 'slateWet',
      finish: 'SATIN',
      tiers: ['#20253b', '#303854', '#485475', '#6e7ea3'],
      outline: { lit: '#1c2033', shadow: '#0d0e1a' },
    },
    // 3. Granite curb porch, foundation plinth, planter & stepping stones
    {
      name: 'curbStone',
      finish: 'MATTE',
      tiers: ['#2c2d42', '#494a61', '#707085', '#9e9ba8'],
      outline: { lit: '#242538', shadow: '#0d0e1a' },
    },
    // 4. Glazed dark kawara roof tiles (blue-black slate sheen)
    {
      name: 'kawaraRoof',
      finish: 'SATIN',
      tiers: ['#151829', '#232942', '#394263', '#5c688f'],
      outline: { lit: '#121524', shadow: '#0d0e1a' },
    },
    // 5. Aged Japanese shikkui plaster exterior walls (cool mauve shadow -> warm cream)
    {
      name: 'plasterWall',
      finish: 'MATTE',
      tiers: ['#524757', '#807078', '#b5a299', '#e0ceb8'],
      outline: { lit: '#423947', shadow: '#0d0e1a' },
    },
    // 6. Charred yakisugi dark cedar siding, posts, beams & lattice
    {
      name: 'cedarDark',
      finish: 'MATTE',
      tiers: ['#1f1621', '#36242b', '#543836', '#7a5446'],
      outline: { lit: '#18111a', shadow: '#0d0e1a' },
    },
    // 7. Warm hinoki/oak counter bar, stools, shoji mullions & crates
    {
      name: 'woodWarm',
      finish: 'MATTE',
      tiers: ['#422524', '#6e3e2f', '#a6633f', '#d69558'],
      outline: { lit: '#331d1c', shadow: '#0d0e1a' },
    },
    // 8. Classic izakaya crimson (noren curtain, chochin bands, vending machine, bike)
    {
      name: 'norenRed',
      finish: 'MATTE',
      tiers: ['#4a1423', '#802133', '#bd3640', '#e6665c'],
      outline: { lit: '#3b101c', shadow: '#0d0e1a' },
    },
    // 9. Warm cream cloth, noren panels, vending trim, signage & ramen bowls
    {
      name: 'cream',
      finish: 'MATTE',
      tiers: ['#7a6b78', '#b09a96', '#decab5', '#fff0d6'],
      outline: { lit: '#5e525c', shadow: '#0d0e1a' },
    },
    // 10. Wrought iron & rubber (lantern caps, drain grate, brackets, tires)
    {
      name: 'ironDark',
      finish: 'METAL',
      tiers: ['#151724', '#272b40', '#454e6b', '#7582a3'],
      outline: { lit: '#12131f', shadow: '#0d0e1a' },
    },
    // 11. Brushed steel / galvanized exhaust chimney, AC unit, bike chrome
    {
      name: 'steel',
      finish: 'METAL',
      tiers: ['#333d54', '#566582', '#8a9bb5', '#cce0f0'],
      outline: { lit: '#283042', shadow: '#0d0e1a' },
    },
    // 12. Glossy midnight rain puddles & reflective night glass (deep indigo -> cool slate cyan)
    {
      name: 'puddleGlass',
      finish: 'GLASS',
      tiers: ['#12182e', '#1c2947', '#2b476e', '#4f7ea6'],
      outline: { lit: '#101629', shadow: '#0d0e1a' },
    },
    // 13. Warm glowing lanterns, ramen shop interior, shoji paper & vending lights
    {
      name: 'lanternGlow',
      finish: 'EMISSIVE',
      tiers: ['#7a3a1e', '#cf6d27', '#ffad3b', '#fff0a3'],
      outline: { lit: '#542614', shadow: '#0d0e1a' },
    },
    // 14. Autumn Japanese red-leaf maple foliage (crimson shadow -> fiery vermilion)
    {
      name: 'mapleCrimson',
      finish: 'MATTE',
      tiers: ['#451422', '#78202c', '#b83735', '#ed6b47'],
      outline: { lit: '#36101b', shadow: '#0d0e1a' },
    },
    // 15. Teal-blue plastic sake crate, ceramic accents & cold vending drinks
    {
      name: 'bottleTeal',
      finish: 'SATIN',
      tiers: ['#193647', '#27576e', '#3f8599', '#78c4cc'],
      outline: { lit: '#142b38', shadow: '#0d0e1a' },
    },
  ],
  {
    backgroundHex: RAMEN_ALLEY_BG,
    groundShadowHex: '#0c0e1a',
  },
);
