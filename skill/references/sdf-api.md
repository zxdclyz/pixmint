# Pixmint SDF API Cheat Sheet

Import everything from `@pixmint/core` (or `packages/core/src`).

## Coordinate System
- `+X` right, `+Y` front (toward camera at yaw `0°`), `+Z` up.
- Virtual ground plane sits at `z = -0.5`.
- Keep radii `>= 0.5` so features exist cleanly on a 1× pixel grid.

## Palettes
```ts
const PAL = createMaterialPalette(
  'my-asset',
  [
    {
      name: 'plaster',
      finish: 'MATTE', // 'MATTE' | 'SATIN' | 'METAL' | 'GLASS' | 'EMISSIVE'
      tiers: ['#5e575e', '#948786', '#d6c8bc', '#f2e9de'],
      outline: { lit: '#4a4146', shadow: '#262129' },
    },
  ],
  { backgroundHex: '#1f2436', groundShadowHex: '#131724' },
);
```

## Primitives (`sdf.*`)
| Call | Notes |
| --- | --- |
| `sdf.box([sx, sy, sz], { radius?, chamfer?, mat? })` | Rounded or 45° chamfered box |
| `sdf.boxBounds(min, max, opts?)` | Legacy inclusive box adapter |
| `sdf.ellipsoid([rx, ry, rz], { mat? })` | Smooth ellipsoid / sphere |
| `sdf.cylinder(height, rBot, rTop?, { axis?, radius?, mat? })` | Cylinder or tapered cone |
| `sdf.extrude(poly2D, depth, { axis?, bevel?, taper?, refCurve?, mat? })` | 2D polygon extrusion |
| `sdf.revolve(profileRZ, { mat? })` | Lathe around Z axis |
| `sdf.sweep(points, radii, { smooth?, mat? })` | Round-cone pipe/branch chain |
| `sdf.loft(sections, { axis?, mat? })` | Multi-section loft |
| `sdf.plane(normal, offset)` | Half-space (intersect with a box to bound) |

## CSG & Transforms
- `sdf.union(a, b, { smooth?: k, chamfer?: r })` — combines solids (smooth `k` blends only within a single part)
- `sdf.subtract(host, cutter, { cutMat?, smooth?, chamfer? })` — carves cutter from host
- `sdf.intersect(a, b, opts?)`
- `sdf.offset(node, d)` / `sdf.shell(node, thickness)`
- `sdf.transform(node, { pos?, rot?, scale? })` — positive uniform scale only
- `sdf.mirror(node, axis, pivot?)`
- `sdf.radial(node, count, axis?, center?)`

## Surface Painting, Stamps & Scatter
- `sdf.paint(node, { kind: 'solid', mat, protected? })`
- `sdf.paint(node, { kind: 'stripes', axis, width, mats, phase?, protected? })` — use `width >= 4.0`
- `sdf.paint(node, { kind: 'inlay', mask, mat, protected? })`
- `sdf.stamp(node, face, originUV, rows, legend, { protected? })` — crisp per-fragment pixel decals
- `sdf.scatter(node, mat, { seed, count, clusterSize?, minSpacing?, faceBias?, region?, protected? })`
- `sdf.normalTransfer(detail, envelope, weight)` — soft macro normals for fluffy foliage canopies

## Rigid Socket Assembly (`createSceneBuilder`)
```ts
const b = createSceneBuilder(PAL);
const hull = b.definePart('hull', 'paint', node, {
  sockets: { top: { pos: [0, 0, 8], normal: [0, 0, 1] } },
  noOutline: false,
});
const turret = b.definePart('turret', 'metal', turretNode, {
  sockets: { bottom: { pos: [0, 0, -2], normal: [0, 0, -1] } },
});
const pHull = b.place(hull, { name: 'hull' });
b.place(turret, {
  name: 'turret',
  mate: { from: 'bottom', toPart: pHull, toSocket: 'top' },
});
export const buildAsset = () => b.compile();
```
