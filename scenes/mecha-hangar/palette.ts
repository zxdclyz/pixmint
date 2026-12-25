/**
 * Unified hue-shifted sci-fi pixel-art palette & spatial layout blueprint
 * for the "Tactical Mecha Hangar Bay" (战术机甲整备格纳库) showcase diorama.
 *
 * Cool gunmetal/slate-indigo shadows -> brushed titanium speculars,
 * industrial safety yellow-ochre, olive-teal tactical mech armor,
 * crimson hazard accents, glowing cyan HUD/reactor/visor, and warm amber work-lights.
 *
 * All modular assets share this single palette (<< 255 colors) and exact
 * coordinate constants so deck, walls, catwalk, crane, control tower, radar dish,
 * articulated mech, cargo bot, power crates, and work stand interlock cleanly.
 */

import { createMaterialPalette } from '../../packages/core/src';

export const MECHA_HANGAR_BG = '#121724';

/** Diorama ground plane elevation constants (in authored local units before scene groundPosZ shift). */
export const DECK_TOP_Z = 2.0;
export const DECK_HALF_X = 44.0;
export const DECK_HALF_Y = 38.0;

/** Heavy rear L-shaped armored bulkhead inner wall faces (+X of -X wall, +Y of -Y wall). */
export const WALL_WEST_INNER_X = -38.0;
export const WALL_NORTH_INNER_Y = -32.0;
export const WALL_NORTH_TOP_Z = 54.0;
export const WALL_WEST_TOP_Z = 45.0;

/** Central circular mech maintenance pad center (authored XY). */
export const PAD_X = 2.0;
export const PAD_Y = -4.0;

/** Exact mech waist turntable pivot height above deck top (in authored units). */
export const MECH_WAIST_LOCAL_Z = 15.5;
export const MECH_WAIST_X = PAD_X;
export const MECH_WAIST_Y = PAD_Y;
export const MECH_WAIST_WORLD_Z_OFFSET = DECK_TOP_Z + MECH_WAIST_LOCAL_Z;
export const MECH_UPPER_YAW_AMP_RAD = (26.0 * Math.PI) / 180.0;
export const MECH_UPPER_YAW_PHASE_OFFSET = 0.4;

/** Control tower & rooftop radar dish exact mount pivot (authored XY & Z above deck). */
export const TOWER_MIN_X = -38.0;
export const TOWER_MAX_X = -25.0;
export const TOWER_MIN_Y = -4.0;
export const TOWER_MAX_Y = 13.0;
export const TOWER_BOT_Z = 18.0;
export const TOWER_TOP_Z = 33.0;
export const RADAR_PIVOT_X = -31.5;
export const RADAR_PIVOT_Y = 4.5;
export const RADAR_PIVOT_Z = TOWER_TOP_Z;

/** Overhead wall-riding gantry crane rails & motion envelope (authored coordinates). */
export const CRANE_BASE_X = -2.0;
export const CRANE_TRAVEL_AMP_X = 22.0; // travels [-24.0, +20.0] along X (sweeps shadow across mech & pad!)
export const CRANE_PHASE_OFFSET = -0.82; // hero frame 0 sits left of mech & HUD screen wall (x ≈ -18.1)!
export const CRANE_MIN_Y = -28.5;
export const CRANE_MAX_Y = 12.0; // extends forward over mech pad so live girder shadow sweeps mech armor & floor!
export const CRANE_HOOK_MIN_Z = 44.5; // clears BOTH mech-upper (~36.0) AND radar-dish (~42.5) by >= 2.0u!
export const CRANE_GIRDER_BOT_Z = 48.0;
export const CRANE_GIRDER_TOP_Z = 52.0;

/** Autonomous logistics cargo-bot open foreground lane (authored coordinates). */
export const CARGO_LANE_Y = 23.0;
export const CARGO_TRAVEL_AMP_X = 24.0; // travels [-24.0, +24.0] along open front lane
export const CARGO_PHASE_OFFSET = 0.72; // hero frame 0 sits left-front balancing right-side work stand

/** Scene density & framing default. */
export const MECHA_HANGAR_DEFAULT_DENSITY = 1.5;

/**
 * Curated hard-surface tactical sci-fi palette (15 materials, ~62 opaque colors).
 * Covers MATTE, METAL, SATIN, GLASS, and EMISSIVE finishes on one shared color table.
 */
export const MECHA_HANGAR_PALETTE = createMaterialPalette(
  'pixmint-mecha-hangar-v1',
  [
    // 1. Dark gunmetal slate hangar deck floor & recessed bays
    {
      name: 'deckSlate',
      finish: 'MATTE',
      tiers: ['#1c2233', '#293245', '#3d4961', '#5a6882'],
      outline: { lit: '#181e2e', shadow: '#0c101a' },
    },
    // 2. Heavy armored bulkhead wall panels (cool steel-blue concrete/composite)
    {
      name: 'wallArmor',
      finish: 'MATTE',
      tiers: ['#242c40', '#364159', '#4f5e7a', '#70829e'],
      outline: { lit: '#1e2536', shadow: '#0c101a' },
    },
    // 3. Dark structural steel, gantry rails, hydraulic joints, tires & treads
    {
      name: 'steelDark',
      finish: 'METAL',
      tiers: ['#181d2b', '#2b3347', '#45506b', '#6d7c99'],
      outline: { lit: '#141824', shadow: '#0c101a' },
    },
    // 4. Brushed mid-tone steel (catwalk, trusses, mullions, deck trim, tool frames)
    {
      name: 'steelMid',
      finish: 'METAL',
      tiers: ['#333e54', '#52627d', '#7c8fa8', '#b0c2d6'],
      outline: { lit: '#273042', shadow: '#0c101a' },
    },
    // 5. Bright titanium / chrome (hydraulic pistons, autocannon barrels, radar ribs)
    {
      name: 'steelBright',
      finish: 'METAL',
      tiers: ['#4a5975', '#7689a6', '#a8b9cf', '#e1ecf7'],
      outline: { lit: '#39465e', shadow: '#0c101a' },
    },
    // 6. Tactical olive-teal mech primary armor (Armored Core / Into the Breach vibe!)
    {
      name: 'mechTeal',
      finish: 'SATIN',
      tiers: ['#1e383b', '#2f5c59', '#4d877a', '#85bfa8'],
      outline: { lit: '#182b2e', shadow: '#0c101a' },
    },
    // 7. Pale sage-titanium secondary mech trim armor
    {
      name: 'mechTealLight',
      finish: 'SATIN',
      tiers: ['#3d5758', '#5e827d', '#8fb5a8', '#c6e0d2'],
      outline: { lit: '#2e4243', shadow: '#0c101a' },
    },
    // 8. Industrial safety yellow-ochre (crane girders, pad hazard ring, bot, clamps)
    {
      name: 'hazardYellow',
      finish: 'SATIN',
      tiers: ['#6b4218', '#b0741c', '#e6b12c', '#ffdf6b'],
      outline: { lit: '#4f3011', shadow: '#0c101a' },
    },
    // 9. Deep charcoal-slate hazard stripe bands & armor vents
    {
      name: 'hazardBlack',
      finish: 'MATTE',
      tiers: ['#141824', '#212736', '#31394d', '#47526b'],
      outline: { lit: '#0f121c', shadow: '#0c101a' },
    },
    // 10. Crimson tactical warning accents, missile tips, fuel drums, tool chest
    {
      name: 'crimson',
      finish: 'SATIN',
      tiers: ['#4f1621', '#852432', '#c23c42', '#eb736b'],
      outline: { lit: '#3b1019', shadow: '#0c101a' },
    },
    // 11. Military matte olive-drab supply crates & munitions cases
    {
      name: 'crateOlive',
      finish: 'MATTE',
      tiers: ['#293327', '#42523a', '#637851', '#8fa375'],
      outline: { lit: '#1f261d', shadow: '#0c101a' },
    },
    // 12. Dark reflective cockpit & control tower observation glass
    {
      name: 'glass',
      finish: 'GLASS',
      tiers: ['#13243b', '#224766', '#3d85a6', '#91e2ed'],
      outline: { lit: '#0f1c2e', shadow: '#0c101a' },
    },
    // 13. Glowing cyan reactor core, T-visor, HUD consoles, floor alignment & power cells
    {
      name: 'cyanGlow',
      finish: 'EMISSIVE',
      tiers: ['#14566e', '#1fa6bf', '#57e3f2', '#c4ffff'],
      outline: { lit: '#0e3c4d', shadow: '#0c101a' },
    },
    // 14. Warm amber deck work-lights, headlights & crane beacons
    {
      name: 'amberGlow',
      finish: 'EMISSIVE',
      tiers: ['#6e3814', '#c46f21', '#f7b239', '#ffeda1'],
      outline: { lit: '#4d260d', shadow: '#0c101a' },
    },
    // 15. Bright crimson warning strobes & alert LEDs
    {
      name: 'crimsonGlow',
      finish: 'EMISSIVE',
      tiers: ['#61131e', '#b52834', '#f25752', '#ffc2b8'],
      outline: { lit: '#420d14', shadow: '#0c101a' },
    },
  ],
  {
    backgroundHex: MECHA_HANGAR_BG,
    groundShadowHex: '#0c101a',
  },
);
