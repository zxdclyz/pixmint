<div align="center">

# Pixmint

**零依赖 TypeScript 引擎：将连续 3D SDF 代码编译为严格 1× 真像素画、2.5D 微缩场景与游戏级透明精灵图。**

[English](README.md) · [简体中文](README.zh-CN.md)

[![Live Playground](https://img.shields.io/badge/Live%20Playground-%E7%AB%8B%E5%8D%B3%E4%BD%93%E9%AA%8C-f59e0b?style=for-the-badge)](https://zxdclyz.github.io/pixmint/)

[![License: MITNC-1.0](https://img.shields.io/badge/license-MITNC--1.0-1f2436?style=flat-square)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/runtime%20deps-0-16a34a?style=flat-square)](#仓库结构)
[![Zero WebGL](https://img.shields.io/badge/WebGL-none%20(pure%20CPU)-2563eb?style=flat-square)](#仓库结构)

<sub><a href="https://zxdclyz.github.io/pixmint/"><strong>打开在线 Playground →</strong></a> · 默认 <code>1.5×</code> 甜点密度 · 实时 360° 旋转 · 零安装即开即玩</sub>

<p>
  <img src="docs/media/autumn-shrine.gif" width="49%" alt="暮色紫红背景上的红叶神社与灯笼池动态微缩场景：河灯缓缓漂过太鼓桥、锦鲤游弋、水车悠转" />
  <img src="docs/media/deku-sanctuary.gif" width="49%" alt="林雾浅绿背景上的德库树与大师剑切块圣殿微缩场景：樱花树冠、下沉水晶池、切面瀑布、木桥与呀哈哈" />
</p>
<p>
  <img src="docs/media/alpine-express.gif" width="49%" alt="清透晨雾蓝天背景上的高山峡谷高架桥蒸汽列车：4 节车厢穿梭隧道与三拱高架桥" />
  <img src="docs/media/mecha-hangar.gif" width="49%" alt="深石板蓝背景上的战术机甲机库切块微缩场景：含 4 个运动角色" />
</p>
<sub>4 个精选切块微缩箱庭，统一 <code>1210×820</code>（<code>1.476</code>，<code>D=1.5</code>，纯 CPU，明暗对角棋盘格，合计约 1.55 MiB）—— <strong>上：</strong>红叶神社与灯笼池 &amp; 德库树与大师剑圣殿 &nbsp;·&nbsp; <strong>下：</strong>高山特快蒸汽列车 &amp; 战术机甲机库</sub>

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

### 工作原理 — 4 层渲染管线（昼夜双联）

<p align="center">
  <img src="docs/media/pipeline-wipe.gif" width="100%" alt="Pixmint 亮色日间与暗色夜间场景的 4 层渲染管线拆解双联图" /><br />
  <sub><strong>解析 3D 法线 → 扁平受控调色板 → 实时 BVH 阴影与 AO → 1px 选择性描边</strong></sub>
</p>

### 一模多密度 — 微距特写对比

<p align="center">
  <img src="docs/media/density-macro.gif" width="100%" alt="同一份 SDF 咖啡馆与复古小车零重编译微距特写对比 1.0x、1.5x 与 2.0x 像素密度" /><br />
  <sub>同一份编译后的 SDF 街角咖啡馆与复古小车，等比例锁定 <code>12.0</code> 屏幕像素/单位，实时对比 <code>1.0×</code>（12× 放大）、<code>1.5×</code>（8× 放大）与 <code>2.0×</code>（6× 放大），<strong>零重编译</strong>。</sub>
</p>

---

## 全铺 2.5D 游戏世界

<p align="center">
  <img src="docs/media/game-canyon-sanctum.gif" width="49%" alt="峡谷遗迹圣殿阳光 2.5D 赤陶峡谷 RPG 世界：无缝连续瀑布、巡游冒险者与守卫石像，纯 CPU 渲染" />
  <img src="docs/media/game-frost-citadel.gif" width="49%" alt="月夜霜雪要塞冬夜 2.5D 堡垒 RPG 世界：尖顶帽法师、霜狐、拱桥冰渡船、水车与飘雪，纯 CPU 渲染" /><br />
  <sub>两幅独立定制 <code>yaw=34°</code> 四层高差 <code>960×540</code>（<code>16:9</code>，8.0s，双联约 620 KiB，暖漠日照 vs 月夜霜雪）—— <strong>左：</strong><strong>峡谷遗迹圣殿</strong>（阳光赤陶峡谷、无缝连续瀑布、巡游冒险者与守卫石像） &nbsp;·&nbsp; <strong>右：</strong><strong>月夜霜雪要塞</strong>（冬夜堡垒、原创尖顶帽法师与霜狐、拱桥冰渡船、水车与飘雪）</sub>
</p>

---

## 场景画廊（11 个动态场景）

<sub>上方 4 个主视觉微缩箱庭 + 2 个全铺游戏世界 + 下方 5 个画廊箱庭，共 11 个动态场景（另含 2 枚管线/密度拆解 GIF 与 1 张精灵图卡，总计 14 项视觉素材：13 张动态 GIF + 1 张 PNG-8），全部纯 CPU <code>D=1.5</code> 渲染，<code>0</code> 越界色、<code>0</code> 半透明。</sub>

<p align="center">
  <img src="docs/media/sundial-plaza.gif" width="100%" alt="暖米白背景上的日晷钟楼广场 24 小时动态太阳阴影延时摄影" /><br />
  <sub><strong>日晷钟楼广场</strong> — 24 小时动态太阳阴影延时摄影（<code>1360×770</code> 暖米白底，9.6s 舒缓扫掠）</sub>
</p>

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/media/street-corner.gif" width="100%" alt="暖米白背景上的阳光街角咖啡馆 360 度平滑环绕旋转" /><br />
      <sub><strong>阳光街角咖啡馆</strong> — 暖米白舒缓 360° 环绕（<code>1.22</code>，12.0s）</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/media/ramen-alley.gif" width="100%" alt="深夜靛蓝背景上的深夜拉面街 360 度平滑环绕旋转" /><br />
      <sub><strong>深夜拉面街</strong> — 深夜靛蓝舒缓 360° 环绕（<code>1.22</code>，12.0s）</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/media/lighthouse-cove.gif" width="100%" alt="深邃海岸暮色背景上的海崖灯塔湾动态场景，随浪起伏的渔船和浮标" /><br />
      <sub><strong>海崖灯塔湾</strong> — 海岸暮色、起伏渔船与浮标（<code>1.476</code>，4.8s）</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/media/floating-windmill.gif" width="100%" alt="清透吉卜力蓝天背景上的天空风车岛动态场景：风车旋转投射移动阴影、飞艇悬浮" /><br />
      <sub><strong>天空风车岛</strong> — 风车旋转、动态投影与悬浮飞艇（<code>1.476</code>，9.6s）</sub>
    </td>
  </tr>
</table>

### 同源 8 方向透明精灵图

<p align="center">
  <img src="docs/media/sprite-sheet-8dir.png" width="100%" alt="浅色建筑棋盘格底板上的 8 方向 4x 透明精灵图展示" /><br />
  <sub>从同一份编译后的 <code>SurfaceMeshIR</code> 直接导出比特级精确的 <code>1× / 4×</code> 透明 8 方向 PNG 与 pivot JSON（<code>9.1 KiB</code> PNG-8，<code>0</code> 半透明、<code>0</code> 越界色）。</sub>
</p>

---

## 技术路线对比

| 维度 | 离散体素切片（Sprite Stacking） | 低分辨率 3D 滤镜 / Shader | **Pixmint** |
| --- | --- | --- | --- |
| 源表达方式 | 离散体素网格 | 多边形 / 高斯泼溅 / 点云 | **连续 SDF/CSG + 刚体插槽** |
| 旋转曲面 | 对角缺口 / 锯齿毛刺 | 光滑（常伴随闪烁） | **水密锐边 DC 网格** |
| 锐利 90° 硬边 | 轴对齐阶梯 | 抗锯齿 / 发糊 | **解析级锐利硬边** |
| 调色板与透明纯度 | 通常干净 | 常被 Bloom / 抖动破坏 | **`0` 越界色、`0` 半透明** |
| 实时像素密度 | 固定于体素烘焙 | 重渲低分辨率 FBO | **实时 `1.0× / 1.5× / 2.0×`，零重编译** |
| 跨物体真投影 | 受限 / 假阴影 | 引擎阴影贴图 | **明暗交界线级精确 BVH 光线** |
| 8 方向透明精灵图 | 支持 | 很难干净抠图 | **同源 `1×/4×` PNG + JSON** |
| 运行时依赖 | 零依赖 | WebGL / Three.js / Godot | **零依赖、零 WebGL（Node + 浏览器）** |

---

## 快速上手

可直接打开 **[在线 Playground](https://zxdclyz.github.io/pixmint/)** 零安装体验，或在本地运行：

```bash
npm install
npm test
```

### 1. 预烘焙并启动静态 Playground

Playground 直接加载**预烘焙的 `.pmesh.gz` 网格**，浏览器打开即秒开、零前端冷编译；同时保留实时 360° 旋转、实时 `1.0× / 1.5× / 2.0×` 密度切换（默认 `1.5×` 甜点密度）、动态太阳扫掠与精灵导出。

```bash
npm run bake:playground
npm run dev:playground
```

### 2. 通过 CLI 创作、体检与导出

```bash
# 列出内置入门道具与旗舰场景
npm run cli -- list

# 编译并验证水密拓扑、法线、调色板与透明纯度
npm run cli -- audit scenes/starter/lantern.ts

# 导出游戏级 8 方向透明精灵条（1x + 4x PNG + JSON）
npm run cli -- export-sprite scenes/starter/lantern.ts --out ./out --scale 4

# 预烘焙静态 gzip 网格以实现网页秒开
npm run cli -- bake scenes/starter/lantern.ts --out ./out/lantern.pmesh.gz
```

### 3. 极简资产代码示例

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

## 仓库结构

```text
pixmint/
├── packages/
│   ├── core/        # @pixmint/core — 零运行时依赖、零 node:* 导入（浏览器 + Node 通用）
│   └── cli/         # @pixmint/cli  — list / audit / export-sprite / bake / preview
├── apps/
│   └── playground/  # 中英双语静态预览页（直接加载预烘焙 .pmesh.gz）
├── scenes/          # 入门示例 + 7 个内置场景（street-corner、ramen-alley、mecha-hangar 等）
├── skill/           # 通用 Coding Agent Skill（SKILL.md + API 速查）
├── tests/           # 6 件石膏校准卡、区间证明、.pmesh.gz 比特一致、精灵纯度测试
└── docs/            # 架构原理、像素标准、建模指南与基准测试说明
```

更多技术细节见 [`docs/architecture.md`](docs/architecture.md)、[`docs/pixel-art-standards.md`](docs/pixel-art-standards.md)、[`docs/authoring-sdf.md`](docs/authoring-sdf.md) 与 [`docs/benchmarking.md`](docs/benchmarking.md)。

---

## Agent Skill

将任何支持 Skill 的 Coding Agent 指向 [`skill/SKILL.md`](skill/SKILL.md)，即可自动编写参数化 SDF 模型、通过 `pixmint audit` 做拓扑与像素纯度校验，并导出透明 8 方向精灵图。

---

## 许可协议

本项目采用 **[MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)**（`SPDX-License-Identifier: LicenseRef-MITNC-1.0`，Source-Available，非 OSI 开源协议）。完整条款请参阅 [`LICENSE`](LICENSE)。

Copyright © 2026 Yuze Li.
