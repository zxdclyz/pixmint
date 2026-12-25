---
name: pixmint
description: Author parametric 3D SDF assets and compile them into true 1x pixel art, 2.5D scenes, and transparent 8-direction sprite sheets with zero off-palette colors and zero semi-alpha pixels.
license: LicenseRef-MITNC-1.0
---

# Pixmint — Parametric SDF to True 1× Pixel Art

Use this skill whenever building crisp, game-ready pixel-art props, vehicles, architecture, or miniature dioramas from code.

Instead of asking a 3D engine to blur/post-process polygons or guessing normals from discrete voxels, Pixmint compiles **continuous signed distance fields (SDF/CSG)** with **named rigid sockets** into watertight sharp-feature meshes (`SurfaceMeshIR v3`), rasterized strictly at 1× with physical SH1 + Oklab 4-tier lighting.

## Authoring Workflow

1. **Plan Parts & Palette First**
   - Define a cohesive master palette with `createMaterialPalette(name, ramps, groundShadowHex, bgHex)`.
   - Every ramp needs 4 hue-shifted tiers (`[deepShadow, shadow, midAlbedo, highlight]`) plus selective `outline: { lit, shadow }`.
   - Keep finishes intentional: `MATTE` (stone/wood/foliage), `SATIN` (painted hulls/awnings), `METAL` (trim/iron), `GLASS` (windows), `EMISSIVE` (lanterns/screens).

2. **Build with Parametric `sdf.*` & Named Sockets (`mate`)**
   - Read [references/sdf-api.md](./references/sdf-api.md) for exact primitive and CSG signatures.
   - Use **one semantic part per logical component** (`definePart`), and assemble parts with `mate` sockets instead of magic world offsets so resizing a part never disconnects children.
   - Export `export function buildAsset()` returning either `SceneIR` (`b.toSceneIR()`) or `AuthoredVolumeIR` (`b.compile()`).

3. **Verify Automatically (Never Skip)**
   ```bash
   npx tsx packages/cli/src/index.ts audit path/to/your-asset.ts
   ```
   Every asset must pass ALL hard gates before delivery:
   - `unmatchedHalfEdges === 0` (watertight manifold mesh)
   - `badVertexNormalTris === 0` (no cross-branch normal bleed)
   - `semiAlphaCount === 0` (hard binary alpha)
   - `offPaletteCount === 0` (100% locked palette purity)
   - `clippedFrames === 0` (nothing clipped across all 8 directions)

4. **Export Game-Ready Assets or Bake for Web**
   ```bash
   # Transparent 8-direction sprite strip (1x + 4x + pivot JSON)
   npx tsx packages/cli/src/index.ts export-sprite path/to/your-asset.ts --out ./out --scale 4

   # Pre-baked static mesh for instant browser loading
   npx tsx packages/cli/src/index.ts bake path/to/your-asset.ts --out ./out/asset.pmesh.gz
   ```

## Quality Rules

See [references/pixel-standards.md](./references/pixel-standards.md) for the complete checklist. Quick reminders:
- Minimum stripe width `>= 4.0` units so rotated stripes stay continuous without shimmering.
- Set `noOutline: true` on organic foliage, grass tufts, or water surfaces.
- Keep flush joints exact (`z_top === z_bottom`); unintended 0.4-unit protrusions become visible dark marks on the continuous mesh.
- Keep detail sizes `>= 1.0` world unit so features survive 1× pixel rasterization cleanly.
