import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CAMERA,
  DEFAULT_LIGHT_DIR,
  buildInstanceMatrix,
  computeDefaultOrigin,
  decodePmeshGzip,
  hexToRgba,
  localToWorldPoint,
  orthoCamera,
  prepareScene,
  renderPreparedSceneCPU,
  type PreparedMeshScene,
  type SurfaceMeshIR,
} from '../packages/core/src';
import {
  DEFAULT_ANIM_CYCLE_SECONDS,
  PLAYGROUND_GROUND_Z,
  PLAYGROUND_ORBIT_DEG_PER_SEC,
  PLAYGROUND_SCENE_CAMERA_DEG,
  SUNDIAL_ANIM_CYCLE_SECONDS,
  animCycleSecondsForWork,
  applyGroundAnchoredDensity,
  computeEffectiveCssScale,
  computePlaygroundDisplaySize,
  computeStablePlaygroundOrigin,
  formatSunClockLabel,
  resolvePlaygroundCamera,
  scaleFramingVolume,
} from '../apps/playground/src/main';
import type { PlaygroundManifest } from '../apps/playground/scripts/bake-static';
import { buildFloatingWindmillScene } from '../scenes/floating-windmill/index';
import { applyShowcaseOrbit, meshLocalAabb, patchFramingVol, type ShowcaseInstanceBase } from '../scenes/scene-kit';
import { buildStreetCornerScene } from '../scenes/street-corner/index';
import { buildSundialPlazaScene, evaluateSunState } from '../scenes/sundial-plaza/index';

interface SceneFramingInfo {
  defaultWidth: number;
  defaultHeight: number;
  framingVol: {
    w: number;
    l: number;
    h: number;
    rotationCenter: [number, number];
  };
}

function loadSceneFraming(
  sceneId: string,
  fallback: () => {
    prepared: PreparedMeshScene;
    defaultWidth: number;
    defaultHeight: number;
  },
): SceneFramingInfo {
  const manifestPath = resolve(process.cwd(), 'apps/playground/public/meshes/manifest.json');
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PlaygroundManifest;
    const entry = manifest.scenes.find((s) => s.id === sceneId);
    if (entry) {
      return {
        defaultWidth: entry.defaultWidth,
        defaultHeight: entry.defaultHeight,
        framingVol: entry.framingVol,
      };
    }
  }
  const built = fallback();
  const fv = built.prepared.framingVol;
  return {
    defaultWidth: built.defaultWidth,
    defaultHeight: built.defaultHeight,
    framingVol: {
      w: fv.w,
      l: fv.l,
      h: fv.h,
      rotationCenter: [fv.rotationCenter[0], fv.rotationCenter[1]],
    },
  };
}

interface LoadedShowcaseScene {
  prepared: PreparedMeshScene;
  bases: ShowcaseInstanceBase[];
  bgHex: string;
  baseWidth: number;
  baseHeight: number;
}

async function loadManifestScene(
  sceneId: string,
  fallback: () => {
    prepared: PreparedMeshScene;
    bases: ShowcaseInstanceBase[];
    defaultWidth: number;
    defaultHeight: number;
  },
): Promise<LoadedShowcaseScene> {
  const meshDir = resolve(process.cwd(), 'apps/playground/public/meshes');
  const manifestPath = resolve(meshDir, 'manifest.json');
  if (existsSync(manifestPath)) {
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PlaygroundManifest;
    const entry = manifest.scenes.find((s) => s.id === sceneId);
    if (entry) {
      const cache = new Map<string, SurfaceMeshIR>();
      for (const p of entry.placements) {
        if (cache.has(p.meshKey)) continue;
        const info = manifest.meshes[p.meshKey]!;
        const gz = new Uint8Array(readFileSync(resolve(meshDir, info.file)));
        cache.set(p.meshKey, await decodePmeshGzip(gz));
      }
      const bases: ShowcaseInstanceBase[] = entry.placements.map((p) => ({
        id: p.id,
        name: p.name,
        kind: p.kind,
        mesh: cache.get(p.meshKey)!,
        pos: [p.pos[0], p.pos[1], p.pos[2]],
        yawOffset: p.yawOffset,
        ...(p.scale !== undefined ? { scale: p.scale } : {}),
      }));
      const prepared = prepareScene({
        instances: bases.map((b) => ({
          id: b.id,
          mesh: b.mesh,
          transform: { pos: b.pos, yaw: b.yawOffset, pitch: 0, roll: 0, scale: b.scale ?? 1 },
        })),
        lightDir: DEFAULT_LIGHT_DIR,
        backgroundHex: entry.bgHex,
      });
      patchFramingVol(prepared, bases);
      return {
        prepared,
        bases,
        bgHex: entry.bgHex,
        baseWidth: entry.defaultWidth,
        baseHeight: entry.defaultHeight,
      };
    }
  }
  const built = fallback();
  return {
    prepared: built.prepared,
    bases: built.bases,
    bgHex: built.prepared.scene.backgroundHex ?? '#1a1f2e',
    baseWidth: built.defaultWidth,
    baseHeight: built.defaultHeight,
  };
}

const loadStreetCorner = (): Promise<LoadedShowcaseScene> =>
  loadManifestScene('street-corner', buildStreetCornerScene);

const loadSundialPlaza = (): Promise<LoadedShowcaseScene> =>
  loadManifestScene('sundial-plaza', buildSundialPlazaScene);

interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
  count: number;
}

function measureMaskBBox(
  width: number,
  height: number,
  include: (pix: number, packed: number) => boolean,
  rgba: Uint8ClampedArray,
): BBox {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  let count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pix = y * width + x;
      const o = pix * 4;
      const packed = (((rgba[o]! << 24) | (rgba[o + 1]! << 16) | (rgba[o + 2]! << 8) | rgba[o + 3]!) >>> 0);
      if (!include(pix, packed)) continue;
      count++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: count > 0 ? maxX - minX + 1 : 0,
    height: count > 0 ? maxY - minY + 1 : 0,
    count,
  };
}

function worldMinZ(inst: PreparedMeshScene['scene']['instances'][number]): number {
  const local = meshLocalAabb(inst.mesh);
  const mat = buildInstanceMatrix(inst.transform);
  const cx = inst.mesh.rotationCenter[0];
  const cy = inst.mesh.rotationCenter[1];
  let minZ = Infinity;
  for (let c = 0; c < 8; c++) {
    const lx = (c & 1) !== 0 ? local.maxX : local.minX;
    const ly = (c & 2) !== 0 ? local.maxY : local.minY;
    const lz = (c & 4) !== 0 ? local.maxZ : local.minZ;
    const w = localToWorldPoint(mat, cx, cy, lx, ly, lz);
    if (w[2] < minZ) minZ = w[2];
  }
  return minZ;
}

function auditFrame(rgba: Uint8ClampedArray, sceneColors: Uint32Array): { semiAlpha: number; offPalette: number } {
  const allowed = new Set<number>();
  for (let i = 0; i < sceneColors.length; i++) {
    const c = sceneColors[i]!;
    if (c !== 0) allowed.add(c >>> 0);
  }
  let semiAlpha = 0;
  let offPalette = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3]!;
    if (a !== 0 && a !== 255) semiAlpha++;
    if (a === 255) {
      const packed = (((rgba[i]! << 24) | (rgba[i + 1]! << 16) | (rgba[i + 2]! << 8) | 255) >>> 0);
      if (!allowed.has(packed)) offPalette++;
    }
  }
  return { semiAlpha, offPalette };
}

describe('playground isotropic density & camera helpers', () => {
  it('selects orthoCamera(44) for 2.5D scenes in both scene and sprite modes and DEFAULT_CAMERA for props', () => {
    const sceneCam = resolvePlaygroundCamera('scene', 'scene');
    const spriteSceneCam = resolvePlaygroundCamera('sprite', 'scene');
    const expected = orthoCamera(PLAYGROUND_SCENE_CAMERA_DEG);
    expect(sceneCam).toEqual(expected);
    expect(spriteSceneCam).toEqual(expected);
    expect(Math.hypot(sceneCam.squash, sceneCam.lift)).toBeCloseTo(1, 6);

    expect(resolvePlaygroundCamera('scene', 'prop')).toEqual(DEFAULT_CAMERA);
    expect(resolvePlaygroundCamera('sprite', 'prop')).toEqual(DEFAULT_CAMERA);
  });

  it('uses a calm auto-orbit speed and slower per-scene animation loop durations', () => {
    expect(PLAYGROUND_ORBIT_DEG_PER_SEC).toBe(12);
    expect(SUNDIAL_ANIM_CYCLE_SECONDS).toBe(24);
    expect(DEFAULT_ANIM_CYCLE_SECONDS).toBe(8);
    expect(animCycleSecondsForWork('sundial-plaza')).toBe(24);
    expect(animCycleSecondsForWork('floating-windmill')).toBe(12);
    expect(animCycleSecondsForWork('mecha-hangar')).toBe(10);
    expect(animCycleSecondsForWork('lighthouse-cove')).toBe(8);
    expect(animCycleSecondsForWork('unknown-scene')).toBe(8);
    expect(animCycleSecondsForWork(undefined)).toBe(8);
  });

  it('maps sunSlider clock piecewise-linearly with exact 07:00 / 12:00 / 18:00', () => {
    expect(formatSunClockLabel(0)).toBe('07:00');
    expect(formatSunClockLabel(0.5)).toBe('12:00');
    expect(formatSunClockLabel(1)).toBe('18:00');
    expect(formatSunClockLabel(0.9999)).toBe('17:59');
  });

  it('keeps integer CSS display scale balanced around default 1.5x density', () => {
    expect(computeEffectiveCssScale(2, 1.0)).toBe(3);
    expect(computeEffectiveCssScale(2, 1.5)).toBe(2);
    expect(computeEffectiveCssScale(2, 2.0)).toBe(2);
    expect(computeEffectiveCssScale(1, 2.0)).toBe(1);
  });

  it('scales street-corner isotropically at 1.0x / 1.5x / 2.0x with zero stretch, zero off-palette & anchored shadow', async () => {
    const scene = await loadStreetCorner();
    const cam = resolvePlaygroundCamera('scene', 'scene');
    const yawDeg = 35;

    const results = new Map<
      number,
      { objBox: BBox; shadowBox: BBox; groundZ: number; rgba: Uint8ClampedArray; w: number; h: number }
    >();

    for (const D of [1.0, 1.5, 2.0]) {
      const w = Math.max(32, Math.round(scene.baseWidth * D));
      const h = Math.max(32, Math.round(scene.baseHeight * D));

      applyShowcaseOrbit(scene.prepared, scene.bases, yawDeg, 0);
      applyGroundAnchoredDensity(scene.prepared.scene.instances, D);

      const groundInst = scene.prepared.scene.instances[0]!;
      const gZ = worldMinZ(groundInst);

      const framingVol = scaleFramingVolume(scene.prepared.framingVol, D);
      const origin = computeDefaultOrigin(framingVol, w, h, cam, {
        includeShadow: true,
        lightDir: DEFAULT_LIGHT_DIR,
      });

      const frame = renderPreparedSceneCPU(scene.prepared, {
        width: w,
        height: h,
        originX: origin.originX,
        originY: origin.originY,
        camera: cam,
        lightDir: DEFAULT_LIGHT_DIR,
        style: {
          opaqueBackground: true,
          virtualGroundShadow: true,
          outlines: true,
          sun: 'bvh',
          ao: true,
          backgroundHex: scene.bgHex,
        },
      });

      const audit = auditFrame(frame.rgba, frame.sceneColors);
      expect(audit.semiAlpha).toBe(0);
      expect(audit.offPalette).toBe(0);

      const firstPal = scene.bases[0]!.mesh.palette;
      const bgPacked = hexToRgba(scene.bgHex) >>> 0;
      const gsPacked = (firstPal.colors[firstPal.groundShadowIndex] ?? 0x131724ff) >>> 0;
      const instBuf = frame.instanceBuf;
      const objBox = measureMaskBBox(
        w,
        h,
        (pix, packed) => instBuf[pix]! !== 0 && packed !== bgPacked,
        frame.rgba,
      );
      const shadowBox = measureMaskBBox(
        w,
        h,
        (pix, packed) => instBuf[pix]! === 0 && packed === gsPacked,
        frame.rgba,
      );

      expect(objBox.count).toBeGreaterThan(0);
      expect(shadowBox.count).toBeGreaterThan(0);
      // Unclipped on all sides
      expect(objBox.minX).toBeGreaterThan(0);
      expect(objBox.minY).toBeGreaterThan(0);
      expect(objBox.maxX).toBeLessThan(w - 1);
      expect(objBox.maxY).toBeLessThan(h - 1);

      // Ground plane anchored strictly at GROUND_Z = -0.5
      expect(gZ).toBeCloseTo(PLAYGROUND_GROUND_Z, 3);

      results.set(D, { objBox, shadowBox, groundZ: gZ, rgba: new Uint8ClampedArray(frame.rgba), w, h });
    }

    const r1 = results.get(1.0)!;
    const baseAspect = r1.objBox.width / r1.objBox.height;

    for (const D of [1.5, 2.0]) {
      const r = results.get(D)!;
      const widthScale = r.objBox.width / r1.objBox.width;
      const heightScale = r.objBox.height / r1.objBox.height;
      const aspect = r.objBox.width / r.objBox.height;
      const aspectErr = Math.abs(aspect - baseAspect) / baseAspect;

      expect(Math.abs(widthScale - D) / D).toBeLessThan(0.02);
      expect(Math.abs(heightScale - D) / D).toBeLessThan(0.02);
      expect(aspectErr).toBeLessThan(0.02);

      // Shadow remains anchored to the scaled ground plane and scales in area ~ D^2
      expect(Math.abs(r.groundZ - r1.groundZ)).toBeLessThan(1e-3);
      expect(r.shadowBox.minY).toBeLessThanOrEqual(r.objBox.maxY);
      expect(r.shadowBox.maxY).toBeGreaterThanOrEqual(r.objBox.minY);
      expect(Math.abs(r.shadowBox.minY / r.h - r1.shadowBox.minY / r1.h)).toBeLessThan(0.02);
      const areaRatio = r.shadowBox.count / r1.shadowBox.count;
      expect(Math.abs(Math.sqrt(areaRatio) - D) / D).toBeLessThan(0.1);
    }

    // Re-rendering D=1.5 after resetting from bases must be bit-exact (no density compounding)
    const r15 = results.get(1.5)!;
    applyShowcaseOrbit(scene.prepared, scene.bases, yawDeg, 0);
    applyGroundAnchoredDensity(scene.prepared.scene.instances, 1.5);
    const origin15 = computeDefaultOrigin(
      scaleFramingVolume(scene.prepared.framingVol, 1.5),
      r15.w,
      r15.h,
      cam,
      { includeShadow: true, lightDir: DEFAULT_LIGHT_DIR },
    );
    const repeat = renderPreparedSceneCPU(scene.prepared, {
      width: r15.w,
      height: r15.h,
      originX: origin15.originX,
      originY: origin15.originY,
      camera: cam,
      lightDir: DEFAULT_LIGHT_DIR,
      style: {
        opaqueBackground: true,
        virtualGroundShadow: true,
        outlines: true,
        sun: 'bvh',
        ao: true,
        backgroundHex: scene.bgHex,
      },
    });
    expect(Buffer.compare(Buffer.from(repeat.rgba), Buffer.from(r15.rgba))).toBe(0);
  }, 60_000);

  it('keeps sundial-plaza origin and building geometry locked (0px shift) across dawn/mid-morning/noon while shadows move', async () => {
    const scene = await loadSundialPlaza();
    const D = 1.5;
    const w = Math.max(32, Math.round(scene.baseWidth * D));
    const h = Math.max(32, Math.round(scene.baseHeight * D));
    const cam = resolvePlaygroundCamera('scene', 'scene');
    const firstPal = scene.bases[0]!.mesh.palette;
    const bgPacked = hexToRgba(scene.bgHex) >>> 0;
    const gsPacked = (firstPal.colors[firstPal.groundShadowIndex] ?? 0x131724ff) >>> 0;

    const phases = [0, 0.12, 0.25];
    const samples: Array<{
      origin: { originX: number; originY: number };
      objBox: BBox;
      shadowBox: BBox;
    }> = [];

    for (const phase of phases) {
      applyShowcaseOrbit(scene.prepared, scene.bases, 0, 0);
      applyGroundAnchoredDensity(scene.prepared.scene.instances, D);
      const framingVol = scaleFramingVolume(scene.prepared.framingVol, D);
      const origin = computeStablePlaygroundOrigin(framingVol, w, h, cam);
      const lightDir = evaluateSunState(phase).lightDir;

      const frame = renderPreparedSceneCPU(scene.prepared, {
        width: w,
        height: h,
        originX: origin.originX,
        originY: origin.originY,
        camera: cam,
        lightDir,
        style: {
          opaqueBackground: true,
          virtualGroundShadow: true,
          outlines: true,
          sun: 'bvh',
          ao: true,
          backgroundHex: scene.bgHex,
        },
      });

      const instBuf = frame.instanceBuf;
      const objBox = measureMaskBBox(
        w,
        h,
        (pix, packed) => instBuf[pix]! !== 0 && packed !== bgPacked,
        frame.rgba,
      );
      const shadowBox = measureMaskBBox(
        w,
        h,
        (pix, packed) => instBuf[pix]! === 0 && packed === gsPacked,
        frame.rgba,
      );
      expect(objBox.count).toBeGreaterThan(0);
      expect(shadowBox.count).toBeGreaterThan(0);
      samples.push({ origin, objBox, shadowBox });
    }

    const base = samples[0]!;
    for (const s of samples.slice(1)) {
      expect(s.origin).toEqual(base.origin);
      expect(s.objBox.minX).toBe(base.objBox.minX);
      expect(s.objBox.minY).toBe(base.objBox.minY);
      expect(s.objBox.maxX).toBe(base.objBox.maxX);
      expect(s.objBox.maxY).toBe(base.objBox.maxY);
    }

    // Shadows must actually move across dawn -> mid-morning -> noon.
    const shadowMoved = samples.some(
      (s) =>
        s.shadowBox.minX !== base.shadowBox.minX ||
        s.shadowBox.maxX !== base.shadowBox.maxX ||
        s.shadowBox.minY !== base.shadowBox.minY ||
        s.shadowBox.maxY !== base.shadowBox.maxY,
    );
    expect(shadowMoved).toBe(true);
  }, 60_000);

  it('keeps street-corner geometry identical (0px stretch/shift) between scene and sprite modes at D=1.5', async () => {
    const scene = await loadStreetCorner();
    const D = 1.5;
    const w = Math.max(32, Math.round(scene.baseWidth * D));
    const h = Math.max(32, Math.round(scene.baseHeight * D));
    const bgPacked = hexToRgba(scene.bgHex) >>> 0;

    const renderMode = (m: 'scene' | 'sprite') => {
      const isSprite = m === 'sprite';
      const cam = resolvePlaygroundCamera(m, 'scene');
      applyShowcaseOrbit(scene.prepared, scene.bases, 35, 0);
      applyGroundAnchoredDensity(scene.prepared.scene.instances, D);
      const framingVol = scaleFramingVolume(scene.prepared.framingVol, D);
      const origin = computeStablePlaygroundOrigin(framingVol, w, h, cam);

      const frame = renderPreparedSceneCPU(scene.prepared, {
        width: w,
        height: h,
        originX: origin.originX,
        originY: origin.originY,
        camera: cam,
        lightDir: DEFAULT_LIGHT_DIR,
        style: {
          opaqueBackground: !isSprite,
          virtualGroundShadow: !isSprite,
          outlines: true,
          sun: 'bvh',
          ao: true,
          backgroundHex: scene.bgHex,
        },
      });
      const audit = auditFrame(frame.rgba, frame.sceneColors);
      expect(audit.semiAlpha).toBe(0);
      expect(audit.offPalette).toBe(0);

      const instBuf = frame.instanceBuf;
      const objBox = measureMaskBBox(
        w,
        h,
        (pix, packed) => instBuf[pix]! !== 0 && packed !== bgPacked,
        frame.rgba,
      );
      return { origin, objBox };
    };

    const sceneRes = renderMode('scene');
    const spriteRes = renderMode('sprite');

    expect(spriteRes.origin).toEqual(sceneRes.origin);
    expect(spriteRes.objBox.width).toBe(sceneRes.objBox.width);
    expect(spriteRes.objBox.height).toBe(sceneRes.objBox.height);
    expect(spriteRes.objBox.minX).toBe(sceneRes.objBox.minX);
    expect(spriteRes.objBox.minY).toBe(sceneRes.objBox.minY);
    expect(spriteRes.objBox.maxX).toBe(sceneRes.objBox.maxX);
    expect(spriteRes.objBox.maxY).toBe(sceneRes.objBox.maxY);
  }, 60_000);

  it('keeps computePlaygroundDisplaySize strictly identical across density 1.0/1.5/2.0 on desktop and mobile', () => {
    const cam = resolvePlaygroundCamera('scene', 'scene');
    const entry = loadSceneFraming('street-corner', buildStreetCornerScene);

    // Verify helper signature takes strictly 1 input argument (no density parameter).
    expect(computePlaygroundDisplaySize.length).toBe(1);

    const viewports = [
      { name: 'desktop', stageWidth: 1280, stageHeight: 800, isMobile: false },
      { name: 'mobile', stageWidth: 390, stageHeight: 844, isMobile: true },
    ] as const;

    for (const vp of viewports) {
      for (const zoomMode of ['auto', 2] as const) {
        const outputs = [1.0, 1.5, 2.0].map((_density) =>
          computePlaygroundDisplaySize({
            baseWidth: entry.defaultWidth,
            baseHeight: entry.defaultHeight,
            framingVol: entry.framingVol,
            cam,
            kind: 'scene',
            zoomMode,
            stageWidth: vp.stageWidth,
            stageHeight: vp.stageHeight,
            isMobile: vp.isMobile,
          }),
        );
        expect(outputs[1], `${vp.name}/${zoomMode} 1.5x`).toStrictEqual(outputs[0]);
        expect(outputs[2], `${vp.name}/${zoomMode} 2.0x`).toStrictEqual(outputs[0]);
      }
    }
  }, 60_000);

  it('frames street-corner, floating-windmill, and sundial-plaza at 75%-96% of 390x844 mobile width in auto mode', () => {
    const cam = resolvePlaygroundCamera('scene', 'scene');
    const stageWidth = 390;
    const stageHeight = 844;
    const targets = [
      ['street-corner', buildStreetCornerScene],
      ['floating-windmill', buildFloatingWindmillScene],
      ['sundial-plaza', buildSundialPlazaScene],
    ] as const;

    for (const [sceneId, build] of targets) {
      const { defaultWidth: baseWidth, defaultHeight: baseHeight, framingVol } = loadSceneFraming(sceneId, build);

      const res = computePlaygroundDisplaySize({
        baseWidth,
        baseHeight,
        framingVol,
        cam,
        kind: 'scene',
        zoomMode: 'auto',
        stageWidth,
        stageHeight,
        isMobile: true,
      });

      const radius = Math.hypot(framingVol.w / 2, framingVol.l / 2);
      const rawSubjW = Math.min(baseWidth, 2 * radius + 16);
      const subjectW = Math.max(baseWidth * 0.56, rawSubjW);
      const renderedSubjectW = subjectW * res.baseScale;
      const widthPct = renderedSubjectW / stageWidth;

      expect(widthPct, `${sceneId} mobile subject width pct`).toBeGreaterThanOrEqual(0.75);
      expect(widthPct, `${sceneId} mobile subject width pct`).toBeLessThanOrEqual(0.96);
      expect(res.dispW).toBe(Math.round(baseWidth * res.baseScale));
      expect(res.dispH).toBe(Math.round(baseHeight * res.baseScale));
    }
  }, 60_000);
});
