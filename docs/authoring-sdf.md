# Authoring Parametric SDF Assets

Every Pixmint asset is a pure TypeScript module returning either a `SceneIR` or a compiled `AuthoredVolumeIR`.

## Minimal Example (`scenes/starter/lantern.ts`)

```ts
import { createMaterialPalette, createSceneBuilder, sdf } from '@pixmint/core';

const PALETTE = createMaterialPalette(
  'lantern',
  [
    {
      name: 'stone',
      finish: 'MATTE',
      tiers: ['#4c5061', '#696e80', '#8d92a3', '#b8bcc9'],
      outline: { lit: '#363947', shadow: '#1f222c' },
    },
    {
      name: 'glow',
      finish: 'EMISSIVE',
      tiers: ['#ff9c38', '#ffc44f', '#ffe07d', '#fff4bd'],
      outline: { lit: '#b85c1b', shadow: '#78340e' },
    },
  ],
  { backgroundHex: '#1f2436', groundShadowHex: '#131724' },
);

export function buildAsset() {
  const b = createSceneBuilder(PALETTE);
  const base = b.definePart(
    'base',
    'stone',
    sdf.box([10, 10, 4], { chamfer: 0.5 }),
    { sockets: { top: { pos: [0, 0, 2], normal: [0, 0, 1] } } },
  );
  const bulb = b.definePart(
    'bulb',
    'glow',
    sdf.ellipsoid([2.2, 2.2, 2.6]),
    { sockets: { bottom: { pos: [0, 0, -2.6], normal: [0, 0, -1] } } },
  );

  const pBase = b.place(base, { name: 'base' });
  b.place(bulb, {
    name: 'bulb',
    mate: { from: 'bottom', toPart: pBase, toSocket: 'top' },
  });
  return b.compile();
}
```

## Auditing, Exporting & Baking

```bash
# Compile and verify topology, normals, and 8-direction purity
npx tsx packages/cli/src/index.ts audit scenes/starter/lantern.ts

# Export 1x + 4x transparent 8-direction sprite strip + pivot JSON
npx tsx packages/cli/src/index.ts export-sprite scenes/starter/lantern.ts --out ./out --scale 4

# Pre-bake static gzipped mesh for instant browser loading
npx tsx packages/cli/src/index.ts bake scenes/starter/lantern.ts --out ./out/lantern.pmesh.gz
```
