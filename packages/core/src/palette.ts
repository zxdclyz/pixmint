import type { MaterialFinish, MaterialPalette, MaterialRamp } from './types';

/** Pack 0..255 RGBA into unsigned 32-bit 0xRRGGBBAA. */
export function packRgba(r: number, g: number, b: number, a = 255): number {
  return (((r & 0xff) << 24) | ((g & 0xff) << 16) | ((b & 0xff) << 8) | (a & 0xff)) >>> 0;
}

export function unpackRgba(packed: number): [number, number, number, number] {
  return [(packed >>> 24) & 0xff, (packed >>> 16) & 0xff, (packed >>> 8) & 0xff, packed & 0xff];
}

export function hexToRgba(hex: string): number {
  const clean = hex.replace(/^#/, '');
  if (clean.length !== 6) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return packRgba(r, g, b, 255);
}

interface RampDef {
  name: string;
  finish: MaterialFinish;
  /** 4 hue-shifted hex colors: [deepShadow, shadow, midAlbedo, highlight]. */
  tiers: readonly [string, string, string, string];
  outline: { readonly lit: string; readonly shadow: string };
}

/**
 * Create a strictly locked hue-shifted MaterialPalette.
 * Master color table deduplicates shared poles (e.g., deep dark navy/plum shadows, warm cream highlights)
 * so total palette stays compact (<= 36 colors) while every ramp shifts cold-dark → warm-light.
 */
export function createMaterialPalette(
  name: string,
  defs: RampDef[],
  opts: { backgroundHex: string; groundShadowHex: string },
): MaterialPalette {
  const colorsList: number[] = [0x00000000]; // index 0 = transparent
  const hexToIdx = new Map<string, number>();

  const intern = (hex: string): number => {
    const key = hex.toLowerCase();
    const existing = hexToIdx.get(key);
    if (existing !== undefined) return existing;
    const idx = colorsList.length;
    if (idx > 255) throw new Error('Master palette exceeds 255 opaque colors');
    colorsList.push(hexToRgba(key));
    hexToIdx.set(key, idx);
    return idx;
  };

  const backgroundIndex = intern(opts.backgroundHex);
  const groundShadowIndex = intern(opts.groundShadowHex);

  const ramps: Record<string, MaterialRamp> = {};
  const rampsById: Array<MaterialRamp | undefined> = [undefined];

  defs.forEach((def, i) => {
    const id = i + 1;
    const ramp: MaterialRamp = {
      id,
      name: def.name,
      finish: def.finish,
      tiers: [
        intern(def.tiers[0]),
        intern(def.tiers[1]),
        intern(def.tiers[2]),
        intern(def.tiers[3]),
      ],
      outline: {
        lit: intern(def.outline.lit),
        shadow: intern(def.outline.shadow),
      },
    };
    ramps[def.name] = ramp;
    rampsById[id] = ramp;
  });

  return {
    name,
    colors: new Uint32Array(colorsList),
    groundShadowIndex,
    backgroundIndex,
    ramps,
    rampsById,
  };
}

/**
 * Utility-Truck Master Palette (<= 36 opaque colors, cold-purple shadows → warm-amber highlights).
 * Every material ramp shifts hue across dark→light instead of muddy linear RGB scaling.
 */
export const TRUCK_PALETTE: MaterialPalette = createMaterialPalette(
  'pixmint-utility-truck-v1',
  [
    {
      // Classic vermilion/terracotta utility truck body (shadows shift plum-crimson, highlights shift coral-orange)
      name: 'bodyRed',
      finish: 'SATIN',
      tiers: ['#561d34', '#8d2b3b', '#cf473e', '#f28252'],
      outline: { lit: '#561d34', shadow: '#261426' },
    },
    {
      // Warm cream racing stripe & cab roof accent (shadows shift dusty mauve, highlights shift buttercream)
      name: 'stripeCream',
      finish: 'MATTE',
      tiers: ['#7d6a70', '#b59d93', '#e5d5b8', '#fff4d6'],
      outline: { lit: '#7d6a70', shadow: '#261426' },
    },
    {
      // Tinted cyan-blue cab glass (shadows shift deep indigo, highlights shift sky-mint)
      name: 'glass',
      finish: 'GLASS',
      tiers: ['#243354', '#395d82', '#64a3ba', '#b8f0eb'],
      outline: { lit: '#243354', shadow: '#19192b' },
    },
    {
      // Dark rubber tires & mudflaps (cool slate-indigo shadows, warm charcoal highlight)
      name: 'tire',
      finish: 'MATTE',
      tiers: ['#19192b', '#2b2d42', '#42475e', '#62697d'],
      outline: { lit: '#19192b', shadow: '#11101d' },
    },
    {
      // Brushed steel / chrome bumper, grille, exhaust, wheel rims
      name: 'chrome',
      finish: 'METAL',
      tiers: ['#42475e', '#747f96', '#b0bcc9', '#eef5f7'],
      outline: { lit: '#42475e', shadow: '#19192b' },
    },
    {
      // Dark chassis undercarriage & bed liner
      name: 'chassis',
      finish: 'MATTE',
      tiers: ['#19192b', '#2c3147', '#475066', '#677185'],
      outline: { lit: '#19192b', shadow: '#11101d' },
    },
    {
      // Warm timber cargo bed floor planks / crates
      name: 'wood',
      finish: 'MATTE',
      tiers: ['#4a282c', '#7a4536', '#b36f47', '#de9e5e'],
      outline: { lit: '#4a282c', shadow: '#261426' },
    },
    {
      // Amber/gold headlights & roof beacon
      name: 'headlight',
      finish: 'EMISSIVE',
      tiers: ['#b36f47', '#de9e5e', '#ffd466', '#fff4d6'],
      outline: { lit: '#7a4536', shadow: '#261426' },
    },
    {
      // Bright ruby taillights
      name: 'taillight',
      finish: 'EMISSIVE',
      tiers: ['#561d34', '#8d2b3b', '#e63946', '#ff8c7a'],
      outline: { lit: '#561d34', shadow: '#261426' },
    },
  ],
  {
    backgroundHex: '#23283b',
    groundShadowHex: '#151826',
  },
);

/**
 * Storybook Cottage & Organic Tree Master Palette (35 opaque colors <= 38).
 * Warm storybook hue-shifted ramps: cold-purple/indigo/teal shadows → rich sunlit gold/apricot highlights.
 * Shared deep outline poles keep total colors tight (35 opaque) while every ramp shifts hue cleanly.
 */
export const COTTAGE_PALETTE: MaterialPalette = createMaterialPalette(
  'pixmint-cozy-cottage-v1',
  [
    {
      // Warm ivory-cream stucco walls (lavender-taupe shadow → warm buttercream highlight)
      name: 'plaster',
      finish: 'MATTE',
      tiers: ['#6e5f6e', '#a69291', '#dcc8ac', '#f5e7c8'],
      outline: { lit: '#6e5f6e', shadow: '#1a1424' },
    },
    {
      // Storybook shingled terracotta roof (deep plum-wine → brick → rich terracotta → warm coral-terracotta)
      name: 'roofTerracotta',
      finish: 'MATTE',
      tiers: ['#4c1e30', '#7e2f38', '#b84c3c', '#df764c'],
      outline: { lit: '#4c1e30', shadow: '#1a1424' },
    },
    {
      // Velvety mossy roof & stone accent (deep pine-teal → sage moss → olive → warm sunlit moss)
      name: 'roofMoss',
      finish: 'MATTE',
      tiers: ['#1a2b30', '#354f3d', '#587849', '#829e59'],
      outline: { lit: '#1a2b30', shadow: '#1a1424' },
    },
    {
      // Rich dark walnut/cedar beams, tree trunk, door, fence, porch posts
      name: 'timber',
      finish: 'MATTE',
      tiers: ['#301e26', '#4f2a2a', '#7a4534', '#ad6e44'],
      outline: { lit: '#301e26', shadow: '#1a1424' },
    },
    {
      // Cool slate-blue cobblestone foundation, chimney, boulders, stepping stones
      name: 'stone',
      finish: 'MATTE',
      tiers: ['#2f3245', '#515466', '#7f7e85', '#b5ada1'],
      outline: { lit: '#2f3245', shadow: '#1a1424' },
    },
    {
      // Lush meadow turf (deep teal-pine → emerald shade → vibrant meadow → warm sunlit green)
      name: 'grass',
      finish: 'MATTE',
      tiers: ['#1a2b30', '#2e5e44', '#56964e', '#829e59'],
      outline: { lit: '#1a2b30', shadow: '#1a1424' },
    },
    {
      // Deep inner/shaded tree canopy leaves for painterly volume depth (shares deep pine & moss tones)
      name: 'foliageDark',
      finish: 'MATTE',
      tiers: ['#1a2b30', '#1d3b3c', '#2e5e44', '#354f3d'],
      outline: { lit: '#1a2b30', shadow: '#1a1424' },
    },
    {
      // Vibrant sunlit outer leaf canopy (blue-green → emerald → fresh leaf → warm sunlit green)
      name: 'foliageLeaf',
      finish: 'MATTE',
      tiers: ['#1d3b3c', '#2e5e44', '#56964e', '#94c960'],
      outline: { lit: '#1d3b3c', shadow: '#1a1424' },
    },
    {
      // Soft cherry-peach / wildflower blossom clusters
      name: 'blossom',
      finish: 'MATTE',
      tiers: ['#642b44', '#a84d66', '#e6808e', '#ffccb8'],
      outline: { lit: '#642b44', shadow: '#1a1424' },
    },
    {
      // Cozy warm amber-gold lit windows & porch/garden lanterns (shares deep walnut/cedar shadows)
      name: 'windowGlow',
      finish: 'EMISSIVE',
      tiers: ['#4f2a2a', '#ad6e44', '#ffb340', '#ffe68a'],
      outline: { lit: '#4f2a2a', shadow: '#1a1424' },
    },
    {
      // Warm sandy-ochre garden path & flower-bed earth (shares deep walnut pole)
      name: 'soil',
      finish: 'MATTE',
      tiers: ['#301e26', '#4f2a2a', '#7c5640', '#ad6e44'],
      outline: { lit: '#301e26', shadow: '#1a1424' },
    },
  ],
  {
    backgroundHex: '#1f2436',
    groundShadowHex: '#131724',
  },
);

/**
 * Whimsical Traveling Potion Cart Master Palette (35 opaque colors <= 35).
 * Derived from refs/briefs.json potion-cart.proposedPalette with dark-viewer background/shadow.
 */
export const POTION_CART_PALETTE: MaterialPalette = createMaterialPalette(
  'pixmint-potion-cart-v1',
  [
    {
      name: 'awningRed',
      finish: 'MATTE',
      tiers: ['#531a17', '#7f2f37', '#ad434b', '#d9716b'],
      outline: { lit: '#531a17', shadow: '#261717' },
    },
    {
      name: 'awningCream',
      finish: 'MATTE',
      tiers: ['#a88d76', '#d8bc9b', '#fce4bc', '#fff4dc'],
      outline: { lit: '#7a3e1d', shadow: '#261717' },
    },
    {
      name: 'timber',
      finish: 'MATTE',
      tiers: ['#462312', '#7a3e1d', '#b86227', '#e08942'],
      outline: { lit: '#462312', shadow: '#261717' },
    },
    {
      name: 'iron',
      finish: 'METAL',
      tiers: ['#261717', '#413b3b', '#625e66', '#94919a'],
      outline: { lit: '#261717', shadow: '#261717' },
    },
    {
      name: 'lanternGlow',
      finish: 'EMISSIVE',
      tiers: ['#7a3e1d', '#c87103', '#f7b715', '#ffe67a'],
      outline: { lit: '#462312', shadow: '#261717' },
    },
    {
      name: 'potionGreen',
      finish: 'GLASS',
      tiers: ['#204a32', '#26882a', '#52b84a', '#b8f0a4'],
      outline: { lit: '#204a32', shadow: '#261717' },
    },
    {
      name: 'potionRuby',
      finish: 'GLASS',
      tiers: ['#531a17', '#8f1d28', '#bd1e2d', '#d9716b'],
      outline: { lit: '#531a17', shadow: '#261717' },
    },
    {
      name: 'potionBlue',
      finish: 'GLASS',
      tiers: ['#172b52', '#1f569c', '#3d86cc', '#9fd8f5'],
      outline: { lit: '#172b52', shadow: '#261717' },
    },
    {
      name: 'potionPlum',
      finish: 'GLASS',
      tiers: ['#3a1d4a', '#632973', '#813589', '#c98bd4'],
      outline: { lit: '#3a1d4a', shadow: '#261717' },
    },
    {
      name: 'parchment',
      finish: 'MATTE',
      tiers: ['#7a3e1d', '#a88d76', '#d8bc9b', '#fce4bc'],
      outline: { lit: '#7a3e1d', shadow: '#261717' },
    },
  ],
  {
    backgroundHex: '#1f2436',
    groundShadowHex: '#131724',
  },
);
