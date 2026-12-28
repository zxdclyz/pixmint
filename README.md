<div align="center">

# Pixmint

**Zero-dependency TypeScript engine that compiles continuous 3D SDF code into crisp, true 1× pixel art, 2.5D scenes, and game-ready transparent sprite sheets.**

[English](README.md) · [简体中文](README.zh-CN.md)

[![Live Playground](https://img.shields.io/badge/Live%20Playground-Try%20It%20Now-f59e0b?style=for-the-badge)](https://zxdclyz.github.io/pixmint/)

[![License: MITNC-1.0](https://img.shields.io/badge/license-MITNC--1.0-1f2436?style=flat-square)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/runtime%20deps-0-16a34a?style=flat-square)](#architecture)
[![Zero WebGL](https://img.shields.io/badge/WebGL-none%20(pure%20CPU)-2563eb?style=flat-square)](#architecture)

<sub><a href="https://zxdclyz.github.io/pixmint/"><strong>Open Live Playground →</strong></a> · Default <code>1.5×</code> Sweet Spot · Live 360° Orbit · Zero Install</sub>

<p>
  <img src="docs/media/autumn-shrine.gif" width="49%" alt="Autumn Maple Shrine and Lantern Pond diorama on deep twilight plum backdrop with drifting river lanterns, koi fish, and turning waterwheel" />
  <img src="docs/media/deku-sanctuary.gif" width="49%" alt="Great Deku Tree and Master Sword cutaway sanctuary diorama on pale forest-mist backdrop with sakura canopy, recessed crystal pool, cutaway waterfall, wooden bridge, and Koroks" />
</p>
<p>
  <img src="docs/media/alpine-express.gif" width="49%" alt="Alpine Viaduct Steam Express 4-car steam train crossing a 3-arch viaduct on crisp morning sky" />
  <img src="docs/media/mecha-hangar.gif" width="49%" alt="Tactical Mecha Hangar cutaway diorama on dark slate-navy backdrop with 4 moving actors" />
</p>
<sub>All 4 boutique cutaway dioramas at exact <code>1210×820</code> (<code>1.476</code>, <code>D=1.5</code>, pure CPU, dark/light diagonal checkerboard, ~1.55 MiB total) — <strong>Top:</strong> Autumn Maple Shrine &amp; Deku Tree Sanctuary &nbsp;·&nbsp; <strong>Bottom:</strong> Alpine Steam Express &amp; Tactical Mecha Hangar</sub>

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

### Under the Hood — 4-Layer Pipeline (Day & Night)

<p align="center">
  <img src="docs/media/pipeline-wipe.gif" width="100%" alt="4-layer Pixmint rendering pipeline diptych across sunlit Day and lantern-lit Night scenes" /><br />
  <sub><strong>Analytic 3D Normals → Flat Palette → Real-Time BVH Shadows &amp; AO → 1px Selective Outlines</strong></sub>
</p>

### One Model, Any Pixel Density (Macro Close-Up)

<p align="center">
  <img src="docs/media/density-macro.gif" width="100%" alt="Tight macro close-up comparing 1.0x, 1.5x, and 2.0x pixel density on the exact same SDF café and retro car with zero recompile" /><br />
  <sub>Same compiled SDF café &amp; retro car viewed live at <code>1.0×</code> (12× zoom), <code>1.5×</code> (8× zoom), and <code>2.0×</code> (6× zoom) — pixel-locked at <code>12.0</code> screen px/unit, <strong>zero recompile</strong>.</sub>
</p>

---

## Full-Bleed 2.5D Game Worlds

<p align="center">
  <img src="docs/media/game-canyon-sanctum.gif" width="49%" alt="Canyon Ruin Sanctum sunlit 2.5D terracotta canyon RPG world with seamless continuous waterfall, roaming adventurer, and sentinel golem rendered on pure CPU" />
  <img src="docs/media/game-frost-citadel.gif" width="49%" alt="Moonlit Frost Citadel winter 2.5D fortress RPG world with pointed-hat mage, frost fox, vaulted ice-ferry arch, waterwheel, and snowfall rendered on pure CPU" /><br />
  <sub>Two bespoke <code>yaw=34°</code> 4-tier <code>960×540</code> (<code>16:9</code>, 8.0s, ~620 KiB pair, Warm Desert vs Moonlit Snow) — <strong>Left:</strong> <strong>Canyon Ruin Sanctum</strong> (sunlit terracotta canyon, seamless continuous waterfall, roaming adventurer &amp; sentinel golem) &nbsp;·&nbsp; <strong>Right:</strong> <strong>Moonlit Frost Citadel</strong> (winter fortress, pointed-hat mage &amp; frost fox, vaulted ice-ferry arch, waterwheel &amp; snowfall)</sub>
</p>

---

## Showcase Gallery (11 Living Scenes)

<sub>4 hero dioramas + 2 full-bleed game worlds above + 5 gallery dioramas below — 11 living scenes (plus 2 pipeline/density GIFs &amp; 1 sprite card = 14 visuals total: 13 moving GIFs + 1 PNG-8), all rendered on pure CPU at <code>D=1.5</code> with <code>0</code> off-palette colors and <code>0</code> semi-alpha pixels.</sub>

<p align="center">
  <img src="docs/media/sundial-plaza.gif" width="100%" alt="Sundial Belltower Plaza 24-hour dynamic sun shadow time-lapse on warm cream backdrop" /><br />
  <sub><strong>Sundial Belltower Plaza</strong> — 24h dynamic sun shadow time-lapse on warm cream (<code>1360×770</code>, 9.6s calm sweep)</sub>
</p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/media/street-corner.gif" width="100%" alt="Sunlit Corner Café 360-degree smooth orbit on warm editorial cream" /><br />
      <sub><strong>Sunlit Corner Café</strong> — Calm 360° orbit, warm cream (<code>1.22</code>, 12.0s)</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/media/ramen-alley.gif" width="100%" alt="Midnight Ramen Alley 360-degree smooth orbit on midnight indigo backdrop" /><br />
      <sub><strong>Midnight Ramen Alley</strong> — Calm 360° orbit, midnight indigo (<code>1.22</code>, 12.0s)</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/media/lighthouse-cove.gif" width="100%" alt="Cliffside Lighthouse Cove diorama with bobbing trawler and buoy on deep coastal twilight backdrop" /><br />
      <sub><strong>Cliffside Lighthouse Cove</strong> — Bobbing trawler &amp; buoy, coastal twilight (<code>1.476</code>, 4.8s)</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/media/floating-windmill.gif" width="100%" alt="Skybound Windmill Isle diorama with spinning sails, moving shadows, and hovering airship on bright Ghibli sky" /><br />
      <sub><strong>Skybound Windmill Isle</strong> — Spinning sails, shadows &amp; airship, bright sky (<code>1.476</code>, 9.6s)</sub>
    </td>
  </tr>
</table>

### Same-Source 8-Direction Transparent Sprites

<p align="center">
  <img src="docs/media/sprite-sheet-8dir.png" width="100%" alt="8-direction 4x transparent sprite sheet showcase on light architectural checkerboard" /><br />
  <sub>Bit-exact <code>1× / 4×</code> transparent PNG strips + pivot JSON exported from the exact same compiled <code>SurfaceMeshIR</code> (<code>9.1 KiB</code> PNG-8, <code>0</code> semi-alpha, <code>0</code> off-palette).</sub>
</p>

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

Try it immediately in the browser with zero install via the **[Live Playground](https://zxdclyz.github.io/pixmint/)**, or run locally:

```bash
npm install
npm test
```

### 1. Bake & Launch the Static Playground

The Playground serves **pre-baked `.pmesh.gz` meshes** so scenes open instantly in any browser with zero client-side cold compile—while still offering live 360° orbit, live `1.0× / 1.5× / 2.0×` density switching (defaulting to the `1.5×` sweet spot), dynamic sun sweeping, and sprite export.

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

## Architecture

```text
pixmint/
├── packages/
│   ├── core/        # @pixmint/core — zero runtime deps, zero node:* imports (Browser + Node)
│   └── cli/         # @pixmint/cli  — list / audit / export-sprite / bake / preview
├── apps/
│   └── playground/  # Bilingual static web viewer loading pre-baked .pmesh.gz meshes
├── scenes/          # Starter props + 7 built-in scenes (street-corner, ramen-alley, mecha-hangar, ...)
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
