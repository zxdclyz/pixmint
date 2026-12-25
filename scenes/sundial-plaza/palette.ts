/**
 * Unified hue-shifted pixel-art palette & spatial layout blueprint
 * for the "Sun-Dial Belltower Plaza" (地中海日晷钟楼广场) 24h sun time-lapse diorama.
 *
 * Cool Mediterranean twilight-slate/mauve shadows -> sun-drenched cream stucco,
 * warm ochre limestone, Venetian terracotta tiles, Aegean blue shutters,
 * turquoise fountain water (GLASS), bronze bell (METAL), deep cypress green,
 * and vibrant bougainvillea magenta accents.
 */

import { createMaterialPalette } from '../../packages/core/src';

export const SUNDIAL_PLAZA_BG = '#1c2438';

/** Diorama elevation constants (local base units before scene groundPosZ shift). */
export const LOWER_TOP_Z = 2.0;
export const UPPER_TOP_Z = 10.0;
export const BASE_HALF_X = 44.0;
export const BASE_HALF_Y = 40.0;
export const TERRACE_EDGE_Y = -10.0;

/** Center of the inlaid sunburst sundial mosaic & octagonal fountain in the lower courtyard. */
export const SUNDIAL_CENTER_X = 2.0;
export const SUNDIAL_CENTER_Y = 16.0;

/**
 * Curated cohesive Mediterranean palette (16 materials, ~70 opaque colors <= 255).
 * Covers MATTE, SATIN, METAL, and GLASS finishes on one shared color ramp table.
 */
export const SUNDIAL_PLAZA_PALETTE = createMaterialPalette(
  'pixmint-sundial-plaza-v1',
  [
    // 1. Warm pale ochre limestone (plaza paving, steps, fountain basin, balustrades)
    {
      name: 'limestone',
      finish: 'MATTE',
      tiers: ['#5b5263', '#8c7e82', '#c9b497', '#f0dec0'],
      outline: { lit: '#483f52', shadow: '#141524' },
    },
    // 2. Darker weathered limestone (grout seams, plinths, stair risers, coping bands)
    {
      name: 'limestoneDark',
      finish: 'MATTE',
      tiers: ['#3c384a', '#615a69', '#8f8384', '#bfa997'],
      outline: { lit: '#302c3d', shadow: '#141524' },
    },
    // 3. Sun-drenched Mediterranean cream stucco (belltower shaft, colonnade back wall)
    {
      name: 'stucco',
      finish: 'MATTE',
      tiers: ['#78606d', '#b5938a', '#e6c8a3', '#fff0cf'],
      outline: { lit: '#5e4957', shadow: '#141524' },
    },
    // 4. Venetian terracotta roof tiles & urn planters
    {
      name: 'terracotta',
      finish: 'MATTE',
      tiers: ['#59262c', '#943e38', '#cf6344', '#f29563'],
      outline: { lit: '#451d23', shadow: '#141524' },
    },
    // 5. Shaded terracotta flute valley / tile course stripe
    {
      name: 'terracottaDark',
      finish: 'MATTE',
      tiers: ['#3d1a24', '#692a2b', '#964236', '#bd6648'],
      outline: { lit: '#2e131c', shadow: '#141524' },
    },
    // 6. Iconic Aegean blue shutters, doors, awning stripes & mosaic inlays
    {
      name: 'aegeanBlue',
      finish: 'SATIN',
      tiers: ['#1c2d54', '#274d80', '#3d7db5', '#78bce0'],
      outline: { lit: '#162242', shadow: '#141524' },
    },
    // 7. Crisp warm off-white fabric & mosaic highlights (awnings, dial face, sundial rays)
    {
      name: 'creamFabric',
      finish: 'MATTE',
      tiers: ['#857c8c', '#bfb0a8', '#ebe0cc', '#fff8e8'],
      outline: { lit: '#695f70', shadow: '#141524' },
    },
    // 8. Warm cedar/olive timber (pergola beams, market stall counter, café table)
    {
      name: 'woodWarm',
      finish: 'MATTE',
      tiers: ['#4a2d28', '#7d4c36', '#b57647', '#e0a668'],
      outline: { lit: '#38211f', shadow: '#141524' },
    },
    // 9. Dark walnut structural wood (bell yoke, pergola tie-beams, shutter frames)
    {
      name: 'woodDark',
      finish: 'MATTE',
      tiers: ['#2b1c24', '#4a2e2e', '#70473a', '#9c6c52'],
      outline: { lit: '#21151d', shadow: '#141524' },
    },
    // 10. Wrought iron (weathervane, clock hands, café chair frames, window grilles)
    {
      name: 'wroughtIron',
      finish: 'METAL',
      tiers: ['#1b1f30', '#323a52', '#586480', '#91a0ba'],
      outline: { lit: '#161929', shadow: '#141524' },
    },
    // 11. Gleaming cast bronze (belfry bell, weathervane orb, sundial dial ring)
    {
      name: 'bronze',
      finish: 'METAL',
      tiers: ['#4a3022', '#82572d', '#c48d41', '#f7cf79'],
      outline: { lit: '#382319', shadow: '#141524' },
    },
    // 12. Luminous turquoise Aegean fountain water (GLASS)
    {
      name: 'fountainWater',
      finish: 'GLASS',
      tiers: ['#143e54', '#1d7187', '#35b2bd', '#94f2e8'],
      outline: { lit: '#103142', shadow: '#141524' },
    },
    // 13. Sunlit fountain spray arcs & seafoam crest
    {
      name: 'waterFoam',
      finish: 'SATIN',
      tiers: ['#568296', '#8ec2cc', '#c7edf0', '#f2ffff'],
      outline: { lit: '#3f6375', shadow: '#141524' },
    },
    // 14. Deep Tuscan cypress foliage (cool pine-teal shadows -> sunlit warm olive)
    {
      name: 'cypress',
      finish: 'MATTE',
      tiers: ['#182e33', '#274f43', '#437d4c', '#82ad5e'],
      outline: { lit: '#122429', shadow: '#141524' },
    },
    // 15. Vibrant Mediterranean bougainvillea magenta-crimson blossoms
    {
      name: 'bougainvillea',
      finish: 'MATTE',
      tiers: ['#54173c', '#91225d', '#d13d82', '#f781b5'],
      outline: { lit: '#40112f', shadow: '#141524' },
    },
    // 16. Bright Sicilian orange/citrus fruit in market crates
    {
      name: 'citrus',
      finish: 'MATTE',
      tiers: ['#7a3319', '#ba581e', '#ed8e2b', '#ffd059'],
      outline: { lit: '#5e2612', shadow: '#141524' },
    },
  ],
  {
    backgroundHex: SUNDIAL_PLAZA_BG,
    groundShadowHex: '#111626',
  },
);
