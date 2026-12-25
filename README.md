<div align="center">

# Pixmint

**Zero-dependency TypeScript engine that compiles continuous 3D SDF code into crisp, true 1× pixel art, 2.5D scenes, and game-ready transparent sprite sheets.**

[English](README.md) · [简体中文](README.zh-CN.md)

[![License: MITNC-1.0](https://img.shields.io/badge/license-MITNC--1.0-1f2436?style=flat-square)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/runtime%20deps-0-16a34a?style=flat-square)](#architecture)
[![Zero WebGL](https://img.shields.io/badge/WebGL-none%20(pure%20CPU)-2563eb?style=flat-square)](#architecture)

<p>
  <img src="docs/media/density-wipe.gif" width="49%" alt="Same SDF model switched live between 1.0x, 1.5x, and 2.0x pixel density with zero recompile" />
  <img src="docs/media/sundial-plaza.gif" width="49%" alt="Sundial plaza 24h dynamic sun shadow sweep" />
</p>
<p>
  <img src="docs/media/street-corner-orbit.gif" width="32%" alt="Sunlit corner cafe 360 orbit" />
  <img src="docs/media/ramen-alley-orbit.gif" width="32%" alt="Midnight ramen alley 360 orbit" />
  <img src="docs/media/mecha-hangar.gif" width="32%" alt="Tactical mecha hangar animated diorama" />
</p>

<img src="docs/media/game-town-drive-hero.png" width="100%" alt="103-instance cozy town driving scene rendered on pure CPU" />

</div>

---

## Why Pixmint?

Most 3D-to-pixel-art tools fall into two traps:
- **Discrete voxel sprite stacking** keeps true pixels, but breaks on rotated curves with diagonal V-notches, guessed normals, and missing cross-object cast shadows.
- **Low-res 3D post-process filters** smooth curves, but smuggle in anti-aliasing, bloom, vignette, and uncontrolled colors—looking like blurred 3D instead of genuine pixel art.

**Pixmint takes a third path:**

1. **True Pixel Art by Construction** — Continuous SDF/CSG + rigid sockets compile through watertight, sharp-feature **Manifold QEF Dual Contouring (`SurfaceMeshIR v3`)** directly into a fixed-point `1×` CPU rasterizer. Guaranteed **`0` off-palette colors**, **`0` semi-alpha pixels**, sharp 90° architectural corners, and smooth 360° curves.
2. **One Model, Any Pixel Density** — Switch live between `1.0× Retro`, `1.5× Sweet Spot`, and `2.0× HD` with **zero recompile**.
3. **Same-Source Game Assets** — Render 100+ instance 2.5D scenes in pure CPU **or** export bit-exact **`1× / 4×` transparent 8-direction Sprite Sheets + pivot JSON** from the exact same compiled mesh.
4. **Built for Code & AI Agents** — Parametric `sdf.*` primitives, rigid `mate` sockets, automated topology/purity audits, and a universal [`skill/SKILL.md`](skill/SKILL.md).

---

## Approach Comparison

| Dimension | Voxel Sprite Stacking | Low-Res 3D Filters / Shaders | **Pixmint** |
| --- | --- | --- | --- |
| Source representation | Discrete voxel grid | Polygons / splats / point clouds | **Continuous SDF/CSG + sockets** |
| Rotated curves | Diagonal notches / spikes | Smooth (often shimmers) | **Watertight sharp-feature DC mesh** |
| Sharp 90° corners | Axis-aligned steps | Anti-aliased / blurred | **Crisp analytical edges** |
| Palette & alpha purity | Usually clean | Often broken by bloom / dither | **`0` off-palette, `0` semi-alpha** |
| Live pixel density | Fixed to voxel bake | Re-renders low-res FBO | **Live `1.0× / 1.5× / 2.0×`, zero recompile** |
| Cross-object cast shadows | Limited / fake | Engine shadow maps | **Terminator-exact BVH rays** |
| 8-dir transparent sprites | Yes | Rarely clean | **Same-source `1×/4×` PNG + JSON** |
| Runtime dependency | Zero | WebGL / Three.js / Godot | **Zero deps, zero WebGL (Node + Browser)** |

---

## Quick Start

```bash
npm install
npm test
```

### 1. Bake & Launch the Static Playground

The Playground serves **pre-baked `.pmesh.gz` meshes** so scenes open instantly in any browser with zero client-side cold compile—while still offering live 360° orbit, live `1.0×/1.5×/2.0×` density switching, dynamic sun sweeping, and sprite export.

```bash
npm run bake:playground
npm run dev:playground
```

### 2. Author, Audit & Export via CLI

```bash
# List built-in starter props and flagship scenes
npm run cli -- list

# Compile & verify watertight topology, normals, palette, and alpha purity
npm run cli -- audit scenes/starter/lantern.ts

# Export game-ready 8-direction transparent sprite strip (1x + 4x PNG + JSON)
npm run cli -- export-sprite scenes/starter/lantern.ts --out ./out --scale 4

# Pre-bake a static gzipped mesh for instant web loading
npm run cli -- bake scenes/starter/lantern.ts --out ./out/lantern.pmesh.gz
```

### 3. Minimal Asset Example

```ts
import { createMaterialPalette, createSceneBuilder, sdf } from '@pixmint/core';

const PALETTE = createMaterialPalette(
  'lantern',
  [
    { name: 'stone', finish: 'MATTE', tiers: ['#4c5061', '#696e80', '#8d92a3', '#b8bcc9'], outline: { lit: '#363947', shadow: '#1f222c' } },
    { name: 'glow',  finish: 'EMISSIVE', tiers: ['#ff9c38', '#ffc44f', '#ffe07d', '#fff4bd'], outline: { lit: '#b85c1b', shadow: '#78340e' } },
  ],
  { backgroundHex: '#1f2436', groundShadowHex: '#131724' },
);

export function buildAsset() {
  const b = createSceneBuilder(PALETTE);
  const base = b.definePart('base', 'stone', sdf.box([10, 10, 4], { chamfer: 0.5 }), {
    sockets: { top: { pos: [0, 0, 2], normal: [0, 0, 1] } },
  });
  const bulb = b.definePart('bulb', 'glow', sdf.ellipsoid([2.2, 2.2, 2.6]), {
    sockets: { bottom: { pos: [0, 0, -2.6], normal: [0, 0, -1] } },
  });
  const pBase = b.place(base, { name: 'base' });
  b.place(bulb, { name: 'bulb', mate: { from: 'bottom', toPart: pBase, toSocket: 'top' } });
  return b.compile();
}
```

---

## Architecture & Repository Layout

```text
pixmint/
├── packages/
│   ├── core/        # @pixmint/core — zero runtime deps, zero node:* imports (Browser + Node)
│   └── cli/         # @pixmint/cli  — list / audit / export-sprite / bake / preview
├── apps/
│   └── playground/  # Bilingual static web viewer loading pre-baked .pmesh.gz meshes
├── scenes/          # Starter props + 7 flagship scenes (street-corner, ramen-alley, mecha-hangar, ...)
├── skill/           # Universal Coding Agent Skill (SKILL.md + SDF cheat sheet)
├── tests/           # Calibration card, interval prover, .pmesh.gz parity, sprite purity
└── docs/            # Deep dives: architecture, standards, authoring, benchmarking
```

Read more in [`docs/architecture.md`](docs/architecture.md), [`docs/pixel-art-standards.md`](docs/pixel-art-standards.md), [`docs/authoring-sdf.md`](docs/authoring-sdf.md), and [`docs/benchmarking.md`](docs/benchmarking.md).

---

## Agent Skill

Point any skill-compatible coding agent at [`skill/SKILL.md`](skill/SKILL.md) to let it author parametric SDF models, verify every asset with `pixmint audit`, and export transparent 8-direction sprite sheets automatically.

---

## License

Licensed under the **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)** (`SPDX-License-Identifier: LicenseRef-MITNC-1.0`) — source-available (not OSI open source). See [`LICENSE`](LICENSE) for full terms.

Copyright © 2026 Yuze Li.
