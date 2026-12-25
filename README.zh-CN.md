<div align="center">

# Pixmint

**零依赖 TypeScript 引擎：将连续 3D SDF 代码编译为严格 1× 真像素画、2.5D 微缩场景与游戏级透明精灵图。**

[English](README.md) · [简体中文](README.zh-CN.md)

[![License: MITNC-1.0](https://img.shields.io/badge/license-MITNC--1.0-1f2436?style=flat-square)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/runtime%20deps-0-16a34a?style=flat-square)](#仓库结构)
[![Zero WebGL](https://img.shields.io/badge/WebGL-none%20(pure%20CPU)-2563eb?style=flat-square)](#仓库结构)

<p>
  <img src="docs/media/density-wipe.gif" width="49%" alt="同一份 SDF 模型零重编译实时切换 1.0x / 1.5x / 2.0x 像素密度" />
  <img src="docs/media/sundial-plaza.gif" width="49%" alt="日晷钟楼广场 24 小时动态太阳阴影" />
</p>
<p>
  <img src="docs/media/street-corner-orbit.gif" width="32%" alt="阳光街角咖啡馆 360 旋转" />
  <img src="docs/media/ramen-alley-orbit.gif" width="32%" alt="深夜拉面街 360 旋转" />
  <img src="docs/media/mecha-hangar.gif" width="32%" alt="战术机甲机库动态场景" />
</p>

<img src="docs/media/game-town-drive-hero.png" width="100%" alt="103 实例小镇驾驶场景纯 CPU 渲染" />

</div>

---

## 为什么做 Pixmint？

现有的 3D 转像素方案大多卡在两个极端：
- **离散体素切片（Sprite Stacking）**：守住了真像素纪律，但旋转曲面必然出现 V 形缺口与锯齿，法线靠猜，也缺少跨物体真投影。
- **低分辨率 3D 滤镜 / Shader**：曲面光滑了，但混入抗锯齿、Bloom、暗角与失控色彩，看起来像“糊掉的低分 3D”，而非真像素画。

**Pixmint 走第三条路：**
1. **原生真像素纪律**：连续 SDF/CSG + 刚体插槽 → 水密锐边 **Manifold QEF Dual Contouring (`SurfaceMeshIR v3`)** → 定点 `1×` CPU 光栅器。保证 **`0` 越界色、`0` 半透明**，兼得锐利 90° 硬边与光滑 360° 曲面。
2. **一模多密度**：同一份 SDF 模型，**零重编译**实时切换 `1.0× Retro` / `1.5× Sweet Spot` / `2.0× HD`。
3. **同源双输出**：既能纯 CPU 跑 100+ 实例 2.5D 场景，也能同源一键导出 **`1× / 4×` 透明 8 方向 Sprite Sheet + pivot JSON**。
4. **代码与 AI Agent 原生**：参数化 `sdf.*` 原语、命名刚体插槽 `mate`、自动化拓扑/纯度体检，附带通用 [`skill/SKILL.md`](skill/SKILL.md)。

---

## 快速上手

```bash
npm install
npm test

# 预烘焙静态 .pmesh.gz 并启动 Playground（零前端冷编译）
npm run bake:playground
npm run dev:playground

# CLI：列出内置资产 / 体检 / 导 8 方向透明精灵 / 预烘焙
npm run cli -- list
npm run cli -- audit scenes/starter/lantern.ts
npm run cli -- export-sprite scenes/starter/lantern.ts --out ./out --scale 4
npm run cli -- bake scenes/starter/lantern.ts --out ./out/lantern.pmesh.gz
```

---

## 仓库结构

```text
pixmint/
├── packages/
│   ├── core/        # @pixmint/core — 零运行时依赖、零 node:* 导入（浏览器 + Node 通用）
│   └── cli/         # @pixmint/cli  — list / audit / export-sprite / bake / preview
├── apps/
│   └── playground/  # 中英双语静态预览页（直接加载预烘焙 .pmesh.gz）
├── scenes/          # 入门示例 + 7 个旗舰场景
├── skill/           # 通用 Coding Agent Skill（SKILL.md + API 速查）
├── tests/           # 6 件石膏校准卡、区间证明、.pmesh.gz 比特一致、精灵纯度测试
└── docs/            # 架构原理、像素标准、建模指南与基准测试说明
```

更多技术细节见 [`docs/architecture.md`](docs/architecture.md) 与 [`docs/benchmarking.md`](docs/benchmarking.md)。

---

## 许可协议

本项目采用 **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)**（`SPDX-License-Identifier: LicenseRef-MITNC-1.0`，Source-Available，非 OSI 开源协议）。完整条款请参阅 [`LICENSE`](LICENSE)。

Copyright © 2026 Yuze Li.
