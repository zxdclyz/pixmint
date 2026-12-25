/**
 * Pixmint Static Playground — loads pre-baked `.pmesh.gz` meshes directly
 * (zero cold compile on static deployments!) with graceful live SDF compile fallback
 * during local dev when meshes haven't been baked yet.
 */

import {
  DEFAULT_CAMERA,
  DEFAULT_LIGHT_DIR,
  compileSurfaceMeshFromVolume,
  computeDefaultOrigin,
  createFrameWorkspace,
  decodePmeshGzip,
  encodePng,
  exportTransparentSpriteStrip8,
  prepareScene,
  recommendFrameSize,
  renderPreparedSceneCPU,
  upscaleNearestRgba,
  type FrameWorkspace,
  type PreparedMeshScene,
  type SurfaceMeshIR,
  type Vec3,
} from '../../../packages/core/src';
import { applyFloatingWindmillPose } from '../../../scenes/floating-windmill/index';
import { applyLighthouseCovePose } from '../../../scenes/lighthouse-cove/index';
import { applyMechaHangarPose } from '../../../scenes/mecha-hangar/index';
import { BUILTIN_PROPS, BUILTIN_SCENES, findProp, findScene } from '../../../scenes/registry';
import {
  applyShowcaseOrbit,
  countPalette,
  patchFramingVol,
  type ShowcaseInstanceBase,
} from '../../../scenes/scene-kit';
import { evaluateSunState, sunDirectionFromAngles } from '../../../scenes/sundial-plaza/index';
import type { ManifestSceneEntry, PlaygroundManifest } from '../scripts/bake-static';
import { I18N, type Lang } from './i18n';

type WorkKind = 'scene' | 'prop';

interface WorkItem {
  id: string;
  kind: WorkKind;
  labelEn: string;
  labelZh: string;
  animated: boolean;
}

interface LoadedWork {
  id: string;
  kind: WorkKind;
  animated: boolean;
  source: 'baked' | 'live';
  loadMs: number;
  prepared: PreparedMeshScene;
  bases: ShowcaseInstanceBase[] | null;
  singleMesh: SurfaceMeshIR | null;
  bgHex: string;
  baseWidth: number;
  baseHeight: number;
  paletteColorCount: number;
  totalTris: number;
}

const DEFAULT_YAW = 35;
const DEFAULT_PITCH = 0;

let lang: Lang = 'en';
let manifest: PlaygroundManifest | null = null;
const meshCache = new Map<string, SurfaceMeshIR>();

let workItems: WorkItem[] = [];
let currentWork: LoadedWork | null = null;
let workspace: FrameWorkspace | null = null;
let mode: 'scene' | 'sprite' = 'scene';
let density = 1;
let zoom = 3;
let yawDeg = DEFAULT_YAW;
let pitchDeg = DEFAULT_PITCH;
let autoOrbit = false;
let animate = true;
let customSunU: number | null = null;
let outlines = true;
let groundShadow = true;
let animPhase = 0;
let lastFrameTs = 0;
let rafId: number | null = null;
let fpsAccum = 0;
let fpsCount = 0;
let lastCpuMs = 0;
let dragging = false;
let dragStartX = 0;
let dragStartY = 0;
let dragYaw0 = 0;
let dragPitch0 = 0;

// DOM refs
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const workSel = $<HTMLSelectElement>('work');
const stage = $('stage');
const viewCanvas = $<HTMLCanvasElement>('view');
const viewCtx = viewCanvas.getContext('2d')!;
const inset = $('inset');
const insetCanvas = $<HTMLCanvasElement>('inset-view');
const insetCtx = insetCanvas.getContext('2d')!;
const loadingEl = $('loading');
const statusText = $('status-text');
const billEl = $('bill');
const settingsPop = $('settings-pop');
const sunSlider = $<HTMLInputElement>('sun-slider');
const sunLabel = $('sun-label');
const spinBtn = $<HTMLButtonElement>('spin');
const animBtn = $<HTMLButtonElement>('anim');
const exportStripBtn = $<HTMLButtonElement>('export-strip');
const outlinesChk = $<HTMLInputElement>('outlines');
const shadowChk = $<HTMLInputElement>('ground-shadow');

function applyI18n(): void {
  const s = I18N[lang];
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  $('mode-scene').textContent = s.modeScene;
  $('mode-sprite').textContent = s.modeSprite;
  $('lang-toggle').textContent = s.langToggle;
  $('details-toggle').textContent = s.details;
  $('lbl-load').textContent = s.loadTime;
  $('lbl-source').textContent = s.sourceMode;
  $('lbl-cpu').textContent = s.cpuFrame;
  $('lbl-instances').textContent = s.instances;
  $('lbl-tris').textContent = s.triangles;
  $('lbl-palette').textContent = s.palette;
  $('inset-toggle').textContent = s.insetTitle;
  spinBtn.textContent = s.autoOrbit;
  animBtn.textContent = s.livingAnim;
  $('lbl-density').textContent = s.density;
  $('lbl-sun').textContent = s.sun;
  $('lbl-zoom').textContent = s.zoom;
  $('lbl-angles').textContent = s.angles;
  $('lbl-export').textContent = s.exportLabel;
  $('export-1x').textContent = s.export1x;
  $('export-4x').textContent = s.export4x;
  exportStripBtn.textContent = s.exportStrip;
  $('settings-toggle').textContent = s.settings;
  $('lbl-outlines').textContent = s.outlines;
  $('lbl-shadow').textContent = s.groundShadow;
  document.querySelectorAll<HTMLButtonElement>('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n as keyof typeof s;
    if (s[key]) el.textContent = s[key];
  });
  populateWorkSelect();
  updateBill();
}

function populateWorkSelect(): void {
  const s = I18N[lang];
  const prevVal = workSel.value;
  workSel.innerHTML = '';

  const ogScenes = document.createElement('optgroup');
  ogScenes.label = s.groupScenes;
  const ogProps = document.createElement('optgroup');
  ogProps.label = s.groupProps;

  for (const item of workItems) {
    const opt = document.createElement('option');
    opt.value = `${item.kind}:${item.id}`;
    opt.textContent = lang === 'zh' ? item.labelZh : item.labelEn;
    (item.kind === 'scene' ? ogScenes : ogProps).appendChild(opt);
  }
  if (ogScenes.children.length > 0) workSel.appendChild(ogScenes);
  if (ogProps.children.length > 0) workSel.appendChild(ogProps);
  if (prevVal) workSel.value = prevVal;
}

async function fetchManifest(): Promise<PlaygroundManifest | null> {
  try {
    const res = await fetch('./meshes/manifest.json', { cache: 'no-cache' });
    if (!res.ok) return null;
    return (await res.json()) as PlaygroundManifest;
  } catch {
    return null;
  }
}

async function fetchMesh(key: string): Promise<SurfaceMeshIR> {
  const cached = meshCache.get(key);
  if (cached) return cached;
  if (!manifest) throw new Error('manifest not loaded');
  const info = manifest.meshes[key];
  if (!info) throw new Error(`missing mesh key: ${key}`);
  const res = await fetch(`./meshes/${info.file}`);
  if (!res.ok) throw new Error(`failed to fetch ${info.file}: ${res.status}`);
  const gz = new Uint8Array(await res.arrayBuffer());
  const mesh = await decodePmeshGzip(gz);
  meshCache.set(key, mesh);
  return mesh;
}

async function loadBakedScene(entry: ManifestSceneEntry): Promise<LoadedWork> {
  const t0 = performance.now();
  const uniqueKeys = Array.from(new Set(entry.placements.map((p) => p.meshKey)));
  await Promise.all(uniqueKeys.map((k) => fetchMesh(k)));

  const bases: ShowcaseInstanceBase[] = entry.placements.map((p) => ({
    id: p.id,
    name: p.name,
    kind: p.kind,
    mesh: meshCache.get(p.meshKey)!,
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
    id: entry.id,
    kind: 'scene',
    animated: entry.animated,
    source: 'baked',
    loadMs: performance.now() - t0,
    prepared,
    bases,
    singleMesh: null,
    bgHex: entry.bgHex,
    baseWidth: entry.defaultWidth,
    baseHeight: entry.defaultHeight,
    paletteColorCount: entry.paletteColorCount,
    totalTris: entry.totalTris,
  };
}

async function loadWork(item: WorkItem): Promise<void> {
  const s = I18N[lang];
  loadingEl.textContent = manifest ? s.loading : s.loadingLive;
  loadingEl.classList.add('show');

  try {
    let loaded: LoadedWork;
    if (manifest && item.kind === 'scene') {
      const mScene = manifest.scenes.find((x) => x.id === item.id);
      if (mScene) {
        loaded = await loadBakedScene(mScene);
      } else {
        throw new Error(`Scene not in manifest: ${item.id}`);
      }
    } else if (manifest && item.kind === 'prop') {
      const mProp = manifest.props.find((x) => x.id === item.id);
      if (mProp) {
        const t0 = performance.now();
        const mesh = await fetchMesh(mProp.meshKey);
        const prepared = prepareScene({
          instances: [{ id: 1, mesh, transform: { yaw: 0, pitch: 0, roll: 0 } }],
          lightDir: DEFAULT_LIGHT_DIR,
          backgroundHex: mProp.bgHex,
        });
        const frameSize = recommendFrameSize(prepared.framingVol, DEFAULT_CAMERA, {
          includeShadow: true,
          lightDir: DEFAULT_LIGHT_DIR,
        });
        loaded = {
          id: mProp.id,
          kind: 'prop',
          animated: false,
          source: 'baked',
          loadMs: performance.now() - t0,
          prepared,
          bases: null,
          singleMesh: mesh,
          bgHex: mProp.bgHex,
          baseWidth: Math.max(frameSize, 48),
          baseHeight: Math.max(frameSize, 48),
          paletteColorCount: countPalette([mesh], mProp.bgHex).paletteColorCount,
          totalTris: mesh.triCount,
        };
      } else {
        throw new Error(`Prop not in manifest: ${item.id}`);
      }
    } else if (item.kind === 'scene') {
      const t0 = performance.now();
      const sEntry = findScene(item.id)!;
      const built = sEntry.build();
      loaded = {
        id: sEntry.id,
        kind: 'scene',
        animated: sEntry.animated,
        source: 'live',
        loadMs: performance.now() - t0,
        prepared: built.prepared,
        bases: built.bases,
        singleMesh: null,
        bgHex: built.prepared.scene.backgroundHex ?? '#1f2436',
        baseWidth: built.defaultWidth,
        baseHeight: built.defaultHeight,
        paletteColorCount: built.paletteColorCount,
        totalTris: built.totalTris,
      };
    } else {
      const t0 = performance.now();
      const pEntry = findProp(item.id)!;
      const mesh = compileSurfaceMeshFromVolume(pEntry.build());
      const prepared = prepareScene({
        instances: [{ id: 1, mesh, transform: { yaw: 0, pitch: 0, roll: 0 } }],
        lightDir: DEFAULT_LIGHT_DIR,
        backgroundHex: pEntry.bgHex,
      });
      const frameSize = recommendFrameSize(prepared.framingVol, DEFAULT_CAMERA, {
        includeShadow: true,
        lightDir: DEFAULT_LIGHT_DIR,
      });
      loaded = {
        id: pEntry.id,
        kind: 'prop',
        animated: false,
        source: 'live',
        loadMs: performance.now() - t0,
        prepared,
        bases: null,
        singleMesh: mesh,
        bgHex: pEntry.bgHex,
        baseWidth: Math.max(frameSize, 48),
        baseHeight: Math.max(frameSize, 48),
        paletteColorCount: countPalette([mesh], pEntry.bgHex).paletteColorCount,
        totalTris: mesh.triCount,
      };
    }

    currentWork = loaded;
    workspace = null;
    exportStripBtn.disabled = loaded.kind !== 'prop';
    exportStripBtn.title = loaded.kind === 'prop' ? '' : I18N[lang].spriteExportHint;
    animBtn.disabled = !loaded.animated;
    animPhase = 0;

    if (loaded.kind === 'scene' && loaded.animated) {
      yawDeg = 0;
      pitchDeg = 0;
    } else {
      yawDeg = DEFAULT_YAW;
      pitchDeg = DEFAULT_PITCH;
    }

    workSel.value = `${item.kind}:${item.id}`;
    updateBill();
    renderFrame();
  } finally {
    loadingEl.classList.remove('show');
  }
}

function activeLightDir(): Vec3 {
  if (customSunU !== null) {
    const elevDeg = 28 + 40 * Math.sin(customSunU * Math.PI);
    const azDeg = -115 + 200 * customSunU;
    return sunDirectionFromAngles(elevDeg, azDeg);
  }
  if (currentWork?.id === 'sundial-plaza' && animate) {
    const st = evaluateSunState(animPhase);
    sunLabel.textContent = st.timeLabel;
    sunSlider.value = String(st.u.toFixed(2));
    return st.lightDir;
  }
  return DEFAULT_LIGHT_DIR;
}

function renderFrame(): void {
  if (!currentWork) return;
  const w = Math.max(32, Math.round(currentWork.baseWidth * density));
  const h = Math.max(32, Math.round(currentWork.baseHeight * density));
  if (!workspace || workspace.width !== w || workspace.height !== h) {
    workspace = createFrameWorkspace(w, h);
    viewCanvas.width = w;
    viewCanvas.height = h;
    insetCanvas.width = w;
    insetCanvas.height = h;
  }

  const cam = { squash: DEFAULT_CAMERA.squash * density, lift: DEFAULT_CAMERA.lift * density };
  const lightDir = activeLightDir();
  const isSprite = mode === 'sprite';

  if (currentWork.bases) {
    if (currentWork.animated && animate) {
      if (currentWork.id === 'floating-windmill') {
        applyFloatingWindmillPose(currentWork.prepared, currentWork.bases, yawDeg, animPhase);
      } else if (currentWork.id === 'mecha-hangar') {
        applyMechaHangarPose(currentWork.prepared, currentWork.bases, yawDeg, animPhase);
      } else if (currentWork.id === 'lighthouse-cove') {
        applyLighthouseCovePose(currentWork.prepared, currentWork.bases, yawDeg, animPhase);
      } else {
        applyShowcaseOrbit(currentWork.prepared, currentWork.bases, yawDeg, pitchDeg);
      }
    } else {
      applyShowcaseOrbit(currentWork.prepared, currentWork.bases, yawDeg, pitchDeg);
    }
  } else {
    const inst = currentWork.prepared.scene.instances[0] as { transform: { yaw: number; pitch: number; roll: number } };
    inst.transform = {
      yaw: (yawDeg * Math.PI) / 180,
      pitch: (pitchDeg * Math.PI) / 180,
      roll: 0,
    };
  }

  const origin = computeDefaultOrigin(currentWork.prepared.framingVol, w, h, cam, {
    includeShadow: !isSprite && groundShadow,
    lightDir,
  });

  const t0 = performance.now();
  const frame = renderPreparedSceneCPU(
    currentWork.prepared,
    {
      width: w,
      height: h,
      originX: origin.originX,
      originY: origin.originY,
      camera: cam,
      lightDir,
      style: {
        opaqueBackground: !isSprite,
        virtualGroundShadow: !isSprite && groundShadow,
        outlines,
        sun: 'bvh',
        ao: true,
        backgroundHex: currentWork.bgHex,
      },
    },
    workspace,
  );
  lastCpuMs = performance.now() - t0;

  const img = new ImageData(new Uint8ClampedArray(frame.rgba), w, h);
  viewCtx.putImageData(img, 0, 0);
  insetCtx.putImageData(img, 0, 0);

  // Integer CSS nearest-neighbor scaling (compensate density so apparent size stays consistent)
  const effScale = Math.max(1, Math.round(zoom / density));
  viewCanvas.style.width = `${w * effScale}px`;
  viewCanvas.style.height = `${h * effScale}px`;
  insetCanvas.style.width = `${w}px`;
  insetCanvas.style.height = `${h}px`;
  stage.classList.toggle('sprite', isSprite);

  fpsAccum += lastCpuMs;
  fpsCount++;
  if (fpsCount >= 12) {
    const avg = fpsAccum / fpsCount;
    const estFps = Math.min(999, Math.round(1000 / Math.max(avg, 0.5)));
    statusText.textContent = `${w}×${h} · ${avg.toFixed(1)} ms · ${estFps} ${I18N[lang].fpsLabel}`;
    fpsAccum = 0;
    fpsCount = 0;
  } else if (statusText.textContent === '—') {
    statusText.textContent = `${w}×${h} · ${lastCpuMs.toFixed(1)} ms`;
  }
  $('bill-cpu').textContent = `${lastCpuMs.toFixed(1)} ms`;
}

function updateBill(): void {
  if (!currentWork) return;
  const s = I18N[lang];
  $('bill-load').textContent = `${currentWork.loadMs.toFixed(0)} ms`;
  $('bill-source').textContent = currentWork.source === 'baked' ? s.sourceBaked : s.sourceLive;
  $('bill-instances').textContent = String(currentWork.prepared.instanceCount);
  $('bill-tris').textContent = currentWork.totalTris.toLocaleString();
  $('bill-palette').textContent = `${currentWork.paletteColorCount} colors`;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportCurrentPng(scale: number): void {
  if (!currentWork || !workspace) return;
  const { width, height, rgba } = workspace;
  const scaled = upscaleNearestRgba(rgba, width, height, scale);
  const png = encodePng(scaled.width, scaled.height, scaled.rgba);
  downloadBlob(new Blob([new Uint8Array(png)], { type: 'image/png' }), `${currentWork.id}_${scale}x.png`);
}

function exportSprite8(): void {
  if (!currentWork?.singleMesh) return;
  const strip = exportTransparentSpriteStrip8(currentWork.id, currentWork.singleMesh);
  const png4x = encodePng(strip.width4x, strip.height4x, strip.rgba4x);
  downloadBlob(new Blob([new Uint8Array(png4x)], { type: 'image/png' }), `${currentWork.id}_sprite8_4x.png`);
  downloadBlob(
    new Blob([JSON.stringify(strip.meta, null, 2)], { type: 'application/json' }),
    `${currentWork.id}_sprite8.json`,
  );
}

function tick(ts: number): void {
  const dt = lastFrameTs ? Math.min(0.1, (ts - lastFrameTs) / 1000) : 0;
  lastFrameTs = ts;
  let dirty = false;

  if (autoOrbit && !dragging) {
    yawDeg = (yawDeg + dt * 28) % 360;
    dirty = true;
  }
  if (currentWork?.animated && animate) {
    animPhase = (animPhase + dt / 6.0) % 1;
    dirty = true;
  }
  if (dirty) renderFrame();
  rafId = requestAnimationFrame(tick);
}

async function init(): Promise<void> {
  manifest = await fetchManifest();
  if (manifest) {
    workItems = [
      ...manifest.scenes.map((s) => ({
        id: s.id,
        kind: 'scene' as const,
        labelEn: s.labelEn,
        labelZh: s.labelZh,
        animated: s.animated,
      })),
      ...manifest.props.map((p) => ({
        id: p.id,
        kind: 'prop' as const,
        labelEn: p.labelEn,
        labelZh: p.labelZh,
        animated: false,
      })),
    ];
  } else {
    workItems = [
      ...BUILTIN_SCENES.filter((s) => s.includeInPlayground).map((s) => ({
        id: s.id,
        kind: 'scene' as const,
        labelEn: s.labelEn,
        labelZh: s.labelZh,
        animated: s.animated,
      })),
      ...BUILTIN_PROPS.map((p) => ({
        id: p.id,
        kind: 'prop' as const,
        labelEn: p.labelEn,
        labelZh: p.labelZh,
        animated: false,
      })),
    ];
  }

  applyI18n();

  workSel.addEventListener('change', () => {
    const [kind, id] = workSel.value.split(':') as [WorkKind, string];
    const item = workItems.find((x) => x.kind === kind && x.id === id);
    if (item) void loadWork(item);
  });
  $('prev').addEventListener('click', () => {
    const idx = workSel.selectedIndex;
    const nextIdx = (idx - 1 + workItems.length) % workItems.length;
    void loadWork(workItems[nextIdx]!);
  });
  $('next').addEventListener('click', () => {
    const idx = workSel.selectedIndex;
    const nextIdx = (idx + 1) % workItems.length;
    void loadWork(workItems[nextIdx]!);
  });
  $('mode-scene').addEventListener('click', () => {
    mode = 'scene';
    $('mode-scene').setAttribute('aria-pressed', 'true');
    $('mode-sprite').setAttribute('aria-pressed', 'false');
    renderFrame();
  });
  $('mode-sprite').addEventListener('click', () => {
    mode = 'sprite';
    $('mode-scene').setAttribute('aria-pressed', 'false');
    $('mode-sprite').setAttribute('aria-pressed', 'true');
    renderFrame();
  });
  $('lang-toggle').addEventListener('click', () => {
    lang = lang === 'en' ? 'zh' : 'en';
    applyI18n();
  });
  $('details-toggle').addEventListener('click', () => billEl.classList.toggle('open'));
  $('settings-toggle').addEventListener('click', () => settingsPop.classList.toggle('open'));
  $('inset-toggle').addEventListener('click', () => inset.classList.toggle('collapsed'));
  spinBtn.addEventListener('click', () => {
    autoOrbit = !autoOrbit;
    spinBtn.setAttribute('aria-pressed', String(autoOrbit));
  });
  animBtn.addEventListener('click', () => {
    animate = !animate;
    animBtn.setAttribute('aria-pressed', String(animate));
    renderFrame();
  });
  document.querySelectorAll<HTMLButtonElement>('.density').forEach((btn) => {
    btn.addEventListener('click', () => {
      density = Number(btn.dataset.density);
      document.querySelectorAll('.density').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      renderFrame();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.zoom').forEach((btn) => {
    btn.addEventListener('click', () => {
      zoom = Number(btn.dataset.zoom);
      document.querySelectorAll('.zoom').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      renderFrame();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.angle').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.reset) {
        yawDeg = currentWork?.animated ? 0 : DEFAULT_YAW;
        pitchDeg = DEFAULT_PITCH;
      } else {
        yawDeg = Number(btn.dataset.yaw);
        pitchDeg = Number(btn.dataset.pitch);
      }
      renderFrame();
    });
  });
  sunSlider.addEventListener('input', () => {
    const u = Number(sunSlider.value);
    customSunU = u;
    const hour = 7 + 11 * u;
    const hh = Math.floor(hour).toString().padStart(2, '0');
    const mm = Math.round((hour - Math.floor(hour)) * 60).toString().padStart(2, '0');
    sunLabel.textContent = `${hh}:${mm}`;
    renderFrame();
  });
  $('sun-reset').addEventListener('click', () => {
    customSunU = null;
    sunLabel.textContent = 'DEF';
    renderFrame();
  });
  outlinesChk.addEventListener('change', () => {
    outlines = outlinesChk.checked;
    renderFrame();
  });
  shadowChk.addEventListener('change', () => {
    groundShadow = shadowChk.checked;
    renderFrame();
  });
  $('export-1x').addEventListener('click', () => exportCurrentPng(1));
  $('export-4x').addEventListener('click', () => exportCurrentPng(4));
  exportStripBtn.addEventListener('click', () => exportSprite8());

  viewCanvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragYaw0 = yawDeg;
    dragPitch0 = pitchDeg;
    viewCanvas.setPointerCapture(e.pointerId);
  });
  viewCanvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    yawDeg = (dragYaw0 + (e.clientX - dragStartX) * 0.6) % 360;
    pitchDeg = Math.max(-30, Math.min(35, dragPitch0 + (e.clientY - dragStartY) * 0.4));
    renderFrame();
  });
  viewCanvas.addEventListener('pointerup', () => {
    dragging = false;
  });

  if (workItems.length > 0) {
    await loadWork(workItems[0]!);
  }
  if (rafId === null) rafId = requestAnimationFrame(tick);
}

void init();
