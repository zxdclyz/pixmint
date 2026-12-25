/**
 * Starter Example: Parametric Stone Lantern (~55 lines).
 * Demonstrates createMaterialPalette, continuous SDF primitives, boolean CSG,
 * EMISSIVE finish, and named rigid socket assembly (`mate`).
 */

import {
  createMaterialPalette,
  createSceneBuilder,
  sdf,
  type AuthoredVolumeIR,
} from '../../packages/core/src';

export const LANTERN_PALETTE = createMaterialPalette(
  'starter-lantern-v1',
  [
    {
      name: 'stone',
      finish: 'MATTE',
      tiers: ['#4c5061', '#696e80', '#8d92a3', '#b8bcc9'],
      outline: { lit: '#363947', shadow: '#1f222c' },
    },
    {
      name: 'iron',
      finish: 'METAL',
      tiers: ['#242936', '#383f52', '#525b73', '#7a86a3'],
      outline: { lit: '#1c202b', shadow: '#12151e' },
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

export function buildLantern(): AuthoredVolumeIR {
  const b = createSceneBuilder(LANTERN_PALETTE);

  const base = b.definePart(
    'base',
    'stone',
    sdf.union([
      sdf.transform(sdf.box([10, 10, 2], { chamfer: 0.5 }), { pos: [0, 0, 1] }),
      sdf.transform(sdf.cylinder(8, 2.6, 2.2), { pos: [0, 0, 6] }),
    ]),
    { sockets: { top: { pos: [0, 0, 10], normal: [0, 0, 1] } } },
  );

  const cage = b.definePart(
    'cage',
    'iron',
    sdf.subtract(
      sdf.box([7, 7, 7]),
      sdf.union([sdf.box([9, 4, 4.2]), sdf.box([4, 9, 4.2])]),
    ),
    {
      sockets: {
        bottom: { pos: [0, 0, -3.5], normal: [0, 0, -1] },
        top: { pos: [0, 0, 3.5], normal: [0, 0, 1] },
      },
    },
  );

  const flame = b.definePart(
    'flame',
    'glow',
    sdf.box([3.6, 3.6, 4.0], { radius: 0.6 }),
    { sockets: { center: { pos: [0, 0, 0], normal: [0, 0, 1] } } },
  );

  const roof = b.definePart(
    'roof',
    'stone',
    sdf.union([
      sdf.cylinder(2.4, 6.2, 1.8),
      sdf.transform(sdf.ellipsoid([1.5, 1.5, 1.5]), { pos: [0, 0, 2.0] }),
    ]),
    { sockets: { bottom: { pos: [0, 0, -1.2], normal: [0, 0, -1] } } },
  );

  const pBase = b.place(base, { name: 'base' });
  const pCage = b.place(cage, {
    name: 'cage',
    mate: { from: 'bottom', toPart: pBase, toSocket: 'top' },
  });
  b.place(flame, {
    name: 'flame',
    mate: { from: 'center', toPart: pCage, toSocket: 'bottom', offset: [0, 0, 3.5] },
  });
  b.place(roof, {
    name: 'roof',
    mate: { from: 'bottom', toPart: pCage, toSocket: 'top' },
  });

  return b.compile();
}

/** Standard entry point consumed by the Pixmint CLI (`pixmint audit scenes/starter/lantern.ts`). */
export const buildAsset = buildLantern;
