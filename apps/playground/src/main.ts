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
  orthoCamera,
  prepareScene,
  recommendFrameSize,
  renderPreparedSceneCPU,
  upscaleNearestRgba,
  type CameraSpec,
  type FrameWorkspace,
  type PreparedMeshScene,
  type RigidTransform,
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
import {
  SUNDIAL_HERO_PHASE,
  evaluateSunState,
  sunDirectionFromAngles,
} from '../../../scenes/sundial-plaza/index';
import type { ManifestSceneEntry, PlaygroundManifest } from '../scripts/bake-static';
import { I18N, type Lang } from './i18n';

type WorkKind = 'scene' | 'prop';
type Theme = 'dark' | 'light';
type ZoomMode = 'auto' | 1 | 2 | 3 | 4;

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
  preparedByTheme: Partial<Record<Theme, PreparedMeshScene>>;
  bases: ShowcaseInstanceBase[] | null;
  singleMesh: SurfaceMeshIR | null;
  darkBgHex: string;
  baseWidth: number;
  baseHeight: number;
  paletteColorCount: number;
  totalTris: number;
}

const DEFAULT_YAW = 35;
const DEFAULT_PITCH = 0;

/** Virtual ground contact plane used by the CPU rasterizer. */
export const PLAYGROUND_GROUND_Z = -0.5;
/** Golden bird's-eye elevation for 2.5D diorama scenes (strictly isotropic k = 1). */
export const PLAYGROUND_SCENE_CAMERA_DEG = 44;

const LIGHT_DAY_BG = '#ebe6dc';
const LIGHT_DAY_SHADOW = '#c2bdb2';
const NIGHT_SCENES = new Set<string>(['ramen-alley', 'mecha-hangar']);

/** Calm turntable rotation speed (deg/s) for auto-orbit (30s per full 360° turn). */
export const PLAYGROUND_ORBIT_DEG_PER_SEC = 12;
/** Default living-animation loop duration (seconds) for showcase scenes. */
export const DEFAULT_ANIM_CYCLE_SECONDS = 8.0;
/** Calmer timelapse loop duration (seconds) for the full-day sun sweep in `sundial-plaza`. */
export const SUNDIAL_ANIM_CYCLE_SECONDS = 24.0;

export function animCycleSecondsForWork(id?: string): number {
  switch (id) {
    case 'sundial-plaza':
      return SUNDIAL_ANIM_CYCLE_SECONDS;
    case 'floating-windmill':
      return 12.0;
    case 'mecha-hangar':
      return 10.0;
    case 'lighthouse-cove':
      return 8.0;
    default:
      return DEFAULT_ANIM_CYCLE_SECONDS;
  }
}

export function resolvePlaygroundCamera(_mode: 'scene' | 'sprite', kind: WorkKind): CameraSpec {
  return kind === 'scene' ? orthoCamera(PLAYGROUND_SCENE_CAMERA_DEG) : DEFAULT_CAMERA;
}

/**
 * Anchor framing to the neutral default light direction with ground shadow reserved
 * so toggling shadows, switching to Sprite Sheet mode, or animating the sun never
 * shifts the rendered building origin.
 */
export function computeStablePlaygroundOrigin(
  framingVol: PreparedMeshScene['framingVol'],
  width: number,
  height: number,
  cam: CameraSpec,
): { originX: number; originY: number } {
  return computeDefaultOrigin(framingVol, width, height, cam, {
    includeShadow: true,
    lightDir: DEFAULT_LIGHT_DIR,
  });
}

/**
 * Scale every instance's position & uniform scale isotropically around `groundZ`
 * so ground contact and shadow attachment remain exact at 1.0× / 1.5× / 2.0× density.
 * Callers must reset instance transforms from rest/animated poses before calling.
 */
export function applyGroundAnchoredDensity(
  instances: readonly { transform?: RigidTransform }[],
  density: number,
  groundZ = PLAYGROUND_GROUND_Z,
): void {
  if (density === 1) return;
  for (const inst of instances) {
    const t = inst.transform ?? {};
    const p = t.pos ?? [0, 0, 0];
    (inst as { transform: RigidTransform }).transform = {
      ...t,
      pos: [p[0] * density, p[1] * density, groundZ + (p[2] - groundZ) * density],
      scale: (t.scale ?? 1) * density,
    };
  }
}

export function scaleFramingVolume(
  vol: PreparedMeshScene['framingVol'],
  density: number,
): PreparedMeshScene['framingVol'] {
  if (density === 1) return vol;
  return {
    w: vol.w * density,
    l: vol.l * density,
    h: vol.h * density,
    rotationCenter: [vol.rotationCenter[0] * density, vol.rotationCenter[1] * density],
  };
}

/** Piecewise-linear solar clock: 0.0 -> 07:00, 0.5 -> 12:00, 1.0 -> 18:00. */
export function formatSunClockLabel(u: number): string {
  const clamped = Math.max(0, Math.min(1, u));
  const hour = clamped <= 0.5 ? 7.0 + 10.0 * clamped : 12.0 + 12.0 * (clamped - 0.5);
  const hh = Math.floor(hour);
  const mm = Math.min(59, Math.round((hour - hh) * 60));
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function computeEffectiveCssScale(zoom: number, density: number): number {
  return Math.max(1, Math.round((zoom * 1.5) / density));
}

/** Largest crisp integer scale fitting inside `availW × availH` (at least 1). */
export function computeAutoFitScale(frameW: number, frameH: number, availW: number, availH: number): number {
  if (frameW <= 0 || frameH <= 0 || availW <= 0 || availH <= 0) return 1;
  return Math.max(1, Math.floor(Math.min(availW / frameW, availH / frameH)));
}

export interface PlaygroundDisplaySizeInput {
  baseWidth: number;
  baseHeight: number;
  framingVol: PreparedMeshScene['framingVol'];
  cam: CameraSpec;
  kind: WorkKind;
  zoomMode: ZoomMode;
  stageWidth: number;
  stageHeight: number;
  isMobile: boolean;
}

export interface PlaygroundDisplaySize {
  dispW: number;
  dispH: number;
  baseScale: number;
}

function computeSubjectBounds(
  baseWidth: number,
  baseHeight: number,
  framingVol: PreparedMeshScene['framingVol'],
  cam: CameraSpec,
  kind: WorkKind,
): { subjectW: number; subjectH: number } {
  if (kind === 'prop') {
    return { subjectW: baseWidth, subjectH: baseHeight };
  }
  const squash = Math.abs(cam.squash);
  const lift = Math.abs(cam.lift);
  const radius = Math.hypot(framingVol.w / 2, framingVol.l / 2);
  const rawSubjW = Math.min(baseWidth, 2 * radius + 16);
  const rawSubjH = Math.min(baseHeight, 2 * radius * squash + framingVol.h * lift + 18);
  return {
    subjectW: Math.max(baseWidth * 0.56, rawSubjW),
    subjectH: Math.max(baseHeight * 0.62, rawSubjH),
  };
}

/**
 * Compute CSS display size for `#view` from unscaled 1.0× base dimensions and
 * 360°-safe subject bounds. Intentionally takes NO `density` parameter so
 * switching render density (1.0× ↔ 1.5× ↔ 2.0×) cannot shift display size.
 */
export function computePlaygroundDisplaySize(
  input: PlaygroundDisplaySizeInput,
): PlaygroundDisplaySize {
  const { baseWidth, baseHeight, framingVol, cam, kind, zoomMode, stageWidth, stageHeight, isMobile } = input;
  const safeBaseW = Math.max(1, baseWidth);
  const safeBaseH = Math.max(1, baseHeight);
  const { subjectW, subjectH } = computeSubjectBounds(safeBaseW, safeBaseH, framingVol, cam, kind);

  let baseScale: number;
  if (zoomMode === 'auto') {
    const padX = isMobile ? 20 : 48;
    const padY = isMobile ? 140 : 148;
    const availW = Math.max(120, stageWidth - padX);
    const availH = Math.max(120, stageHeight - padY);
    const fitScale = Math.min(availW / Math.max(1, subjectW), availH / Math.max(1, subjectH));
    const maxAutoScale = kind === 'prop' ? 6.0 : 4.0;
    baseScale = Math.max(1, Math.min(maxAutoScale, fitScale));
  } else {
    baseScale = zoomMode;
    const maxSubjW = Math.max(120, stageWidth * 2.2);
    const maxSubjH = Math.max(120, stageHeight * 2.2);
    if (subjectW * baseScale > maxSubjW || subjectH * baseScale > maxSubjH) {
      baseScale = Math.max(0.5, Math.min(maxSubjW / Math.max(1, subjectW), maxSubjH / Math.max(1, subjectH)));
    }
  }

  return {
    dispW: Math.round(safeBaseW * baseScale),
    dispH: Math.round(safeBaseH * baseScale),
    baseScale,
  };
}

export function isDaytimeWork(kind: WorkKind, id: string): boolean {
  return kind === 'prop' || !NIGHT_SCENES.has(id);
}

export function resolveThemeBackdrop(
  theme: Theme,
  kind: WorkKind,
  id: string,
  darkBgHex: string,
): { bgHex: string; groundShadowHex?: string } {
  if (theme === 'light' && isDaytimeWork(kind, id)) {
    return { bgHex: LIGHT_DAY_BG, groundShadowHex: LIGHT_DAY_SHADOW };
  }
  return { bgHex: darkBgHex };
}

let lang: Lang = 'en';
let theme: Theme = 'dark';
let manifest: PlaygroundManifest | null = null;
const meshCache = new Map<string, SurfaceMeshIR>();

let workItems: WorkItem[] = [];
let currentWork: LoadedWork | null = null;
let workspace: FrameWorkspace | null = null;
let mode: 'scene' | 'sprite' = 'scene';
let density = 1.5;
let zoomMode: ZoomMode = 'auto';
let lastCssScale = 1;
let yawDeg = DEFAULT_YAW;
let pitchDeg = DEFAULT_PITCH;
let autoOrbit = false;
let animate = true;
let customSunU: number | null = null;
let outlines = true;
let groundShadow = true;
let insetVisible = true;
let hintDismissed = false;
let animPhase = 0;
let lastFrameTs = 0;
let rafId: number | null = null;
let fpsAccum = 0;
let fpsCount = 0;
let lastStatusW = 0;
let lastStatusH = 0;
let lastCpuMs = 0;

// Gesture tracking
const activePointers = new Map<number, { x: number; y: number }>();
let dragging = false;
let dragStartX = 0;
let dragStartY = 0;
let dragYaw0 = 0;
let dragPitch0 = 0;
let pinchStartDist = 0;
let pinchStartScale = 1;
let lastTapTs = 0;
let sheetDragStartY: number | null = null;
let sheetDragDeltaY = 0;

// DOM refs (bound in init() so pure helpers can be imported in Node tests without a DOM)
let workSel: HTMLSelectElement;
let stage: HTMLElement;
let viewCanvas: HTMLCanvasElement;
let viewCtx: CanvasRenderingContext2D;
let inset: HTMLElement;
let insetCanvas: HTMLCanvasElement;
let insetCtx: CanvasRenderingContext2D;
let loadingEl: HTMLElement;
let statusPill: HTMLButtonElement;
let statusText: HTMLElement;
let billEl: HTMLElement;
let hintEl: HTMLElement;
let toolsToggle: HTMLButtonElement;
let toolsPop: HTMLElement;
let themeToggle: HTMLButtonElement;
let themeIconSun: HTMLElement;
let themeIconMoon: HTMLElement;
let mobMotionBtn: HTMLButtonElement;
let mobIconPause: HTMLElement;
let mobIconPlay: HTMLElement;
let sheetEl: HTMLElement;
let sheetScrim: HTMLElement;
let sheetOpenBtn: HTMLButtonElement;
let sheetHandleWrap: HTMLElement;
let metaThemeColor: HTMLMetaElement | null;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

function bindDom(): void {
  workSel = $<HTMLSelectElement>('work');
  stage = $('stage');
  viewCanvas = $<HTMLCanvasElement>('view');
  viewCtx = viewCanvas.getContext('2d')!;
  inset = $('inset');
  insetCanvas = $<HTMLCanvasElement>('inset-view');
  insetCtx = insetCanvas.getContext('2d')!;
  loadingEl = $('loading');
  statusPill = $<HTMLButtonElement>('status-pill');
  statusText = $('status-text');
  billEl = $('bill');
  hintEl = $('hint');
  toolsToggle = $<HTMLButtonElement>('tools-toggle');
  toolsPop = $('tools-pop');
  themeToggle = $<HTMLButtonElement>('theme-toggle');
  themeIconSun = $('theme-icon-sun');
  themeIconMoon = $('theme-icon-moon');
  mobMotionBtn = $<HTMLButtonElement>('mob-motion');
  mobIconPause = $('mob-icon-pause');
  mobIconPlay = $('mob-icon-play');
  sheetEl = $('sheet');
  sheetScrim = $('sheet-scrim');
  sheetOpenBtn = $<HTMLButtonElement>('sheet-open');
  sheetHandleWrap = $('sheet-handle-wrap');
  metaThemeColor = document.getElementById('meta-theme-color') as HTMLMetaElement | null;
}

function isMobileViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < 768;
}

function dismissHint(): void {
  if (hintDismissed) return;
  hintDismissed = true;
  hintEl.classList.add('faded');
}

function updateHintText(): void {
  const s = I18N[lang];
  const isTouch = isMobileViewport() || (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
  hintEl.textContent = isTouch ? s.hintTouch : s.hintDesktop;
}

function currentPrepared(work: LoadedWork): PreparedMeshScene {
  const cached = work.preparedByTheme[theme];
  if (cached) return cached;

  const backdrop = resolveThemeBackdrop(theme, work.kind, work.id, work.darkBgHex);
  let prepared: PreparedMeshScene;
  if (work.bases) {
    prepared = prepareScene({
      instances: work.bases.map((b) => ({
        id: b.id,
        mesh: b.mesh,
        transform: { pos: b.pos, yaw: b.yawOffset, pitch: 0, roll: 0, scale: b.scale ?? 1 },
      })),
      lightDir: DEFAULT_LIGHT_DIR,
      backgroundHex: backdrop.bgHex,
      ...(backdrop.groundShadowHex ? { groundShadowHex: backdrop.groundShadowHex } : {}),
    });
    patchFramingVol(prepared, work.bases);
  } else {
    prepared = prepareScene({
      instances: [{ id: 1, mesh: work.singleMesh!, transform: { yaw: 0, pitch: 0, roll: 0 } }],
      lightDir: DEFAULT_LIGHT_DIR,
      backgroundHex: backdrop.bgHex,
      ...(backdrop.groundShadowHex ? { groundShadowHex: backdrop.groundShadowHex } : {}),
    });
  }
  work.preparedByTheme[theme] = prepared;
  return prepared;
}

function applyThemeUi(): void {
  const s = I18N[lang];
  document.documentElement.dataset.theme = theme;
  themeIconSun.style.display = theme === 'dark' ? 'block' : 'none';
  themeIconMoon.style.display = theme === 'light' ? 'block' : 'none';
  const label = theme === 'dark' ? s.themeToLight : s.themeToDark;
  themeToggle.setAttribute('aria-label', label);
  themeToggle.title = label;
  if (metaThemeColor) {
    metaThemeColor.content = theme === 'dark' ? '#0e121b' : '#f4f1ea';
  }
  syncStageBackdrop();
}

function syncStageBackdrop(): void {
  if (!currentWork) {
    stage.style.backgroundColor = '';
    return;
  }
  if (mode === 'sprite') {
    stage.style.backgroundColor = '';
    return;
  }
  const backdrop = resolveThemeBackdrop(theme, currentWork.kind, currentWork.id, currentWork.darkBgHex);
  stage.style.backgroundColor = backdrop.bgHex;
}

function applyI18n(): void {
  const s = I18N[lang];
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  $('lang-toggle').textContent = s.langToggle;
  $('github-link').setAttribute('aria-label', s.githubLabel);
  $('mode-scene').textContent = s.modeScene;
  $('mode-sprite').textContent = s.modeSprite;
  $('lbl-load').textContent = s.loadTime;
  $('lbl-source').textContent = s.sourceMode;
  $('lbl-cpu').textContent = s.cpuFrame;
  $('lbl-instances').textContent = s.instances;
  $('lbl-tris').textContent = s.triangles;
  $('lbl-palette').textContent = s.palette;
  $('inset-label').textContent = s.insetTitle;
  $('lbl-tools').textContent = s.tools;
  $('lbl-angles').textContent = s.angles;
  $('lbl-zoom').textContent = s.zoom;
  $('lbl-outlines').textContent = s.outlines;
  $('lbl-shadow').textContent = s.groundShadow;
  $('lbl-inset').textContent = s.insetToggle;
  $('lbl-export').textContent = s.exportLabel;
  $('sheet-title').textContent = s.controls;
  $('sheet-close').textContent = s.close;
  $('sheet-lbl-mode').textContent = s.sheetMode;
  $('sheet-lbl-lighting').textContent = s.sheetLighting;
  $('sheet-lbl-camera').textContent = s.sheetCamera;
  $('sheet-lbl-display').textContent = s.sheetDisplay;
  $('sheet-lbl-export').textContent = s.sheetExport;
  $('sheet-lbl-stats').textContent = s.sheetStats;
  $('anim').textContent = s.livingAnim;
  $('spin').textContent = s.autoOrbit;
  mobMotionBtn.setAttribute('aria-label', s.playPause);
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n as keyof typeof s;
    if (s[key]) el.textContent = s[key];
  });
  document.querySelectorAll<HTMLElement>('.density-group').forEach((el) => {
    el.title = s.densityHint;
    el.setAttribute('aria-label', s.density);
  });
  document.querySelectorAll<HTMLButtonElement>('.sun-reset').forEach((btn) => {
    btn.title = s.sunDefault;
    btn.setAttribute('aria-label', s.sunDefault);
  });
  applyThemeUi();
  updateHintText();
  populateWorkSelect();
  syncAllControls();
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

function syncAllControls(): void {
  document.querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.mode === mode));
  });
  document.querySelectorAll<HTMLButtonElement>('.density').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(Number(btn.dataset.density) === density));
  });
  document.querySelectorAll<HTMLButtonElement>('.zoom').forEach((btn) => {
    const val = btn.dataset.zoom === 'auto' ? 'auto' : Number(btn.dataset.zoom);
    btn.setAttribute('aria-pressed', String(val === zoomMode));
  });
  document.querySelectorAll<HTMLButtonElement>('.anim-btn').forEach((btn) => {
    btn.disabled = !currentWork?.animated;
    btn.setAttribute('aria-pressed', String(animate));
  });
  document.querySelectorAll<HTMLButtonElement>('.spin-btn').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(autoOrbit));
  });
  document.querySelectorAll<HTMLInputElement>('.outlines-chk').forEach((chk) => {
    chk.checked = outlines;
  });
  document.querySelectorAll<HTMLInputElement>('.shadow-chk').forEach((chk) => {
    chk.checked = groundShadow;
  });
  document.querySelectorAll<HTMLInputElement>('.inset-chk').forEach((chk) => {
    chk.checked = insetVisible;
  });
  inset.classList.toggle('hidden', !insetVisible);

  const isProp = currentWork?.kind === 'prop';
  document.querySelectorAll<HTMLButtonElement>('.export-strip').forEach((btn) => {
    btn.disabled = !isProp;
    btn.title = isProp ? '' : I18N[lang].spriteExportHint;
  });

  const motionActive = currentWork?.animated ? animate : autoOrbit;
  mobMotionBtn.setAttribute('aria-pressed', String(motionActive));
  mobIconPause.style.display = motionActive ? 'block' : 'none';
  mobIconPlay.style.display = motionActive ? 'none' : 'block';
}

function setSunReadout(text: string, sliderVal?: string): void {
  document.querySelectorAll<HTMLElement>('.sun-label').forEach((el) => {
    el.textContent = text;
  });
  if (sliderVal !== undefined) {
    document.querySelectorAll<HTMLInputElement>('.sun-slider').forEach((el) => {
      el.value = sliderVal;
    });
  }
}

function setSheetOpen(open: boolean): void {
  sheetEl.classList.toggle('open', open);
  sheetScrim.classList.toggle('open', open);
  sheetOpenBtn.setAttribute('aria-expanded', String(open));
  if (!open) {
    sheetEl.style.transform = '';
    sheetEl.classList.remove('dragging');
  }
}

function setToolsOpen(open: boolean): void {
  toolsPop.classList.toggle('open', open);
  toolsToggle.setAttribute('aria-expanded', String(open));
}

function setBillOpen(open: boolean): void {
  billEl.classList.toggle('open', open);
  statusPill.setAttribute('aria-expanded', String(open));
}

function resetView(): void {
  yawDeg = currentWork?.animated ? 0 : DEFAULT_YAW;
  pitchDeg = DEFAULT_PITCH;
  zoomMode = 'auto';
  syncAllControls();
  renderFrame();
}

function toggleMotion(): void {
  if (currentWork?.animated) {
    animate = !animate;
  } else {
    autoOrbit = !autoOrbit;
  }
  syncAllControls();
  renderFrame();
}

function setDensity(next: number): void {
  density = next;
  syncAllControls();
  renderFrame();
}

function setTheme(next: Theme): void {
  theme = next;
  applyThemeUi();
  if (currentWork) renderFrame();
}

function stepZoom(dir: 1 | -1): void {
  const levels: readonly (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];
  const current = zoomMode === 'auto' ? lastCssScale : zoomMode;
  const idx = levels.findIndex((z) => z >= current);
  const baseIdx = idx === -1 ? levels.length - 1 : idx;
  const nextIdx = Math.max(0, Math.min(levels.length - 1, baseIdx + dir));
  zoomMode = levels[nextIdx]!;
  syncAllControls();
  renderFrame();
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

  const work: LoadedWork = {
    id: entry.id,
    kind: 'scene',
    animated: entry.animated,
    source: 'baked',
    loadMs: 0,
    preparedByTheme: {},
    bases,
    singleMesh: null,
    darkBgHex: entry.bgHex,
    baseWidth: entry.defaultWidth,
    baseHeight: entry.defaultHeight,
    paletteColorCount: entry.paletteColorCount,
    totalTris: entry.totalTris,
  };
  currentPrepared(work);
  work.loadMs = performance.now() - t0;
  return work;
}

async function loadWork(item: WorkItem): Promise<void> {
  const s = I18N[lang];
  loadingEl.textContent = manifest ? s.loading : s.loadingLive;
  loadingEl.classList.add('show');

  try {
    let loaded: LoadedWork;
    if (manifest && item.kind === 'scene') {
      const mScene = manifest.scenes.find((x) => x.id === item.id);
      if (!mScene) throw new Error(`Scene not in manifest: ${item.id}`);
      loaded = await loadBakedScene(mScene);
    } else if (manifest && item.kind === 'prop') {
      const mProp = manifest.props.find((x) => x.id === item.id);
      if (!mProp) throw new Error(`Prop not in manifest: ${item.id}`);
      const t0 = performance.now();
      const mesh = await fetchMesh(mProp.meshKey);
      const darkPrep = prepareScene({
        instances: [{ id: 1, mesh, transform: { yaw: 0, pitch: 0, roll: 0 } }],
        lightDir: DEFAULT_LIGHT_DIR,
        backgroundHex: mProp.bgHex,
      });
      const frameSize = recommendFrameSize(darkPrep.framingVol, DEFAULT_CAMERA, {
        includeShadow: true,
        lightDir: DEFAULT_LIGHT_DIR,
      });
      loaded = {
        id: mProp.id,
        kind: 'prop',
        animated: false,
        source: 'baked',
        loadMs: performance.now() - t0,
        preparedByTheme: { dark: darkPrep },
        bases: null,
        singleMesh: mesh,
        darkBgHex: mProp.bgHex,
        baseWidth: Math.max(frameSize, 48),
        baseHeight: Math.max(frameSize, 48),
        paletteColorCount: countPalette([mesh], mProp.bgHex).paletteColorCount,
        totalTris: mesh.triCount,
      };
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
        preparedByTheme: { dark: built.prepared },
        bases: built.bases,
        singleMesh: null,
        darkBgHex: built.prepared.scene.backgroundHex ?? '#1f2436',
        baseWidth: built.defaultWidth,
        baseHeight: built.defaultHeight,
        paletteColorCount: built.paletteColorCount,
        totalTris: built.totalTris,
      };
    } else {
      const t0 = performance.now();
      const pEntry = findProp(item.id)!;
      const mesh = compileSurfaceMeshFromVolume(pEntry.build());
      const darkPrep = prepareScene({
        instances: [{ id: 1, mesh, transform: { yaw: 0, pitch: 0, roll: 0 } }],
        lightDir: DEFAULT_LIGHT_DIR,
        backgroundHex: pEntry.bgHex,
      });
      const frameSize = recommendFrameSize(darkPrep.framingVol, DEFAULT_CAMERA, {
        includeShadow: true,
        lightDir: DEFAULT_LIGHT_DIR,
      });
      loaded = {
        id: pEntry.id,
        kind: 'prop',
        animated: false,
        source: 'live',
        loadMs: performance.now() - t0,
        preparedByTheme: { dark: darkPrep },
        bases: null,
        singleMesh: mesh,
        darkBgHex: pEntry.bgHex,
        baseWidth: Math.max(frameSize, 48),
        baseHeight: Math.max(frameSize, 48),
        paletteColorCount: countPalette([mesh], pEntry.bgHex).paletteColorCount,
        totalTris: mesh.triCount,
      };
    }

    currentWork = loaded;
    workspace = null;
    animPhase = loaded.id === 'sundial-plaza' ? SUNDIAL_HERO_PHASE : 0;

    if (loaded.kind === 'scene' && loaded.animated) {
      yawDeg = 0;
      pitchDeg = 0;
    } else {
      yawDeg = DEFAULT_YAW;
      pitchDeg = DEFAULT_PITCH;
    }
    if (customSunU === null && loaded.id !== 'sundial-plaza') {
      setSunReadout('DEF', '0.5');
    }

    workSel.value = `${item.kind}:${item.id}`;
    syncStageBackdrop();
    syncAllControls();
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
  if (currentWork?.id === 'sundial-plaza') {
    const st = evaluateSunState(animPhase);
    setSunReadout(st.timeLabel, String(st.u.toFixed(2)));
    return st.lightDir;
  }
  return DEFAULT_LIGHT_DIR;
}

function applyCanvasDisplaySize(): void {
  if (!currentWork) return;
  const rect = stage.getBoundingClientRect();
  const isMobile = isMobileViewport();
  const cam = resolvePlaygroundCamera(mode, currentWork.kind);
  const { dispW, dispH, baseScale } = computePlaygroundDisplaySize({
    baseWidth: currentWork.baseWidth,
    baseHeight: currentWork.baseHeight,
    framingVol: currentPrepared(currentWork).framingVol,
    cam,
    kind: currentWork.kind,
    zoomMode,
    stageWidth: rect.width,
    stageHeight: rect.height,
    isMobile,
  });
  lastCssScale = baseScale;
  viewCanvas.style.width = `${dispW}px`;
  viewCanvas.style.height = `${dispH}px`;
  insetCanvas.style.width = `${Math.min(currentWork.baseWidth, isMobile ? 160 : 220)}px`;
  insetCanvas.style.height = 'auto';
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

  const prepared = currentPrepared(currentWork);
  const isSprite = mode === 'sprite';
  const cam = resolvePlaygroundCamera(mode, currentWork.kind);
  const lightDir = activeLightDir();
  const backdrop = resolveThemeBackdrop(theme, currentWork.kind, currentWork.id, currentWork.darkBgHex);

  if (currentWork.bases) {
    if (currentWork.animated && animate) {
      if (currentWork.id === 'floating-windmill') {
        applyFloatingWindmillPose(prepared, currentWork.bases, yawDeg, animPhase);
      } else if (currentWork.id === 'mecha-hangar') {
        applyMechaHangarPose(prepared, currentWork.bases, yawDeg, animPhase);
      } else if (currentWork.id === 'lighthouse-cove') {
        applyLighthouseCovePose(prepared, currentWork.bases, yawDeg, animPhase);
      } else {
        applyShowcaseOrbit(prepared, currentWork.bases, yawDeg, pitchDeg);
      }
    } else {
      applyShowcaseOrbit(prepared, currentWork.bases, yawDeg, pitchDeg);
    }
  } else {
    const inst = prepared.scene.instances[0] as { transform: RigidTransform };
    inst.transform = {
      yaw: (yawDeg * Math.PI) / 180,
      pitch: (pitchDeg * Math.PI) / 180,
      roll: 0,
    };
  }
  applyGroundAnchoredDensity(prepared.scene.instances, density);

  const framingVol = scaleFramingVolume(prepared.framingVol, density);
  const origin = computeStablePlaygroundOrigin(framingVol, w, h, cam);

  const t0 = performance.now();
  const frame = renderPreparedSceneCPU(
    prepared,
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
        backgroundHex: backdrop.bgHex,
      },
    },
    workspace,
  );
  lastCpuMs = performance.now() - t0;

  const img = new ImageData(new Uint8ClampedArray(frame.rgba), w, h);
  viewCtx.putImageData(img, 0, 0);
  insetCtx.putImageData(img, 0, 0);

  applyCanvasDisplaySize();
  stage.classList.toggle('sprite', isSprite);
  syncStageBackdrop();

  fpsAccum += lastCpuMs;
  fpsCount++;
  const sizeChanged = w !== lastStatusW || h !== lastStatusH;
  if (sizeChanged || fpsCount >= 10 || statusText.textContent === '—') {
    const avg = sizeChanged ? lastCpuMs : fpsAccum / Math.max(1, fpsCount);
    const estFps = Math.min(999, Math.round(1000 / Math.max(avg, 0.5)));
    statusText.textContent = `${w}×${h} · ${avg.toFixed(0)} ms · ${estFps} ${I18N[lang].fpsLabel}`;
    lastStatusW = w;
    lastStatusH = h;
    if (sizeChanged || fpsCount >= 10) {
      fpsAccum = 0;
      fpsCount = 0;
    }
  }
  const cpuText = `${lastCpuMs.toFixed(1)} ms`;
  $('bill-cpu').textContent = cpuText;
  $('sheet-bill-cpu').textContent = cpuText;
}

function updateBill(): void {
  if (!currentWork) return;
  const s = I18N[lang];
  const load = `${currentWork.loadMs.toFixed(0)} ms`;
  const source = currentWork.source === 'baked' ? s.sourceBaked : s.sourceLive;
  const prepared = currentPrepared(currentWork);
  const instCount = String(prepared.instanceCount);
  const tris = currentWork.totalTris.toLocaleString();
  const pal = `${currentWork.paletteColorCount} colors`;
  $('bill-load').textContent = load;
  $('bill-source').textContent = source;
  $('bill-instances').textContent = instCount;
  $('bill-tris').textContent = tris;
  $('bill-palette').textContent = pal;
  $('sheet-bill-load').textContent = load;
  $('sheet-bill-source').textContent = source;
  $('sheet-bill-instances').textContent = instCount;
  $('sheet-bill-tris').textContent = tris;
  $('sheet-bill-palette').textContent = pal;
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
    yawDeg = (yawDeg + dt * PLAYGROUND_ORBIT_DEG_PER_SEC) % 360;
    dirty = true;
  }
  if (currentWork?.animated && animate) {
    animPhase = (animPhase + dt / animCycleSecondsForWork(currentWork.id)) % 1;
    dirty = true;
  }
  if (dirty) renderFrame();
  rafId = requestAnimationFrame(tick);
}

function pointerDist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

async function init(): Promise<void> {
  bindDom();
  insetVisible = !isMobileViewport();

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
    const nextIdx = (workSel.selectedIndex - 1 + workItems.length) % workItems.length;
    void loadWork(workItems[nextIdx]!);
  });
  $('next').addEventListener('click', () => {
    const nextIdx = (workSel.selectedIndex + 1) % workItems.length;
    void loadWork(workItems[nextIdx]!);
  });
  document.querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      mode = btn.dataset.mode === 'sprite' ? 'sprite' : 'scene';
      syncAllControls();
      renderFrame();
    });
  });
  themeToggle.addEventListener('click', () => {
    dismissHint();
    setTheme(theme === 'dark' ? 'light' : 'dark');
  });
  $('lang-toggle').addEventListener('click', () => {
    lang = lang === 'en' ? 'zh' : 'en';
    applyI18n();
  });
  statusPill.addEventListener('click', (e) => {
    e.stopPropagation();
    setToolsOpen(false);
    setBillOpen(!billEl.classList.contains('open'));
  });
  toolsToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    setBillOpen(false);
    setToolsOpen(!toolsPop.classList.contains('open'));
  });
  $('inset-toggle').addEventListener('click', () => {
    inset.classList.toggle('collapsed');
  });
  document.querySelectorAll<HTMLButtonElement>('.spin-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      dismissHint();
      autoOrbit = !autoOrbit;
      syncAllControls();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.anim-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      dismissHint();
      animate = !animate;
      syncAllControls();
      renderFrame();
    });
  });
  mobMotionBtn.addEventListener('click', () => {
    dismissHint();
    toggleMotion();
  });
  document.querySelectorAll<HTMLButtonElement>('.density').forEach((btn) => {
    btn.addEventListener('click', () => {
      dismissHint();
      setDensity(Number(btn.dataset.density));
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.zoom').forEach((btn) => {
    btn.addEventListener('click', () => {
      dismissHint();
      zoomMode = btn.dataset.zoom === 'auto' ? 'auto' : (Number(btn.dataset.zoom) as 1 | 2 | 3 | 4);
      syncAllControls();
      renderFrame();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.angle').forEach((btn) => {
    btn.addEventListener('click', () => {
      dismissHint();
      if (btn.dataset.reset) {
        resetView();
        return;
      }
      yawDeg = Number(btn.dataset.yaw);
      pitchDeg = Number(btn.dataset.pitch);
      renderFrame();
    });
  });
  document.querySelectorAll<HTMLInputElement>('.sun-slider').forEach((slider) => {
    slider.addEventListener('input', () => {
      dismissHint();
      const u = Number(slider.value);
      customSunU = u;
      setSunReadout(formatSunClockLabel(u), String(u));
      renderFrame();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.sun-reset').forEach((btn) => {
    btn.addEventListener('click', () => {
      customSunU = null;
      if (currentWork?.id !== 'sundial-plaza') {
        setSunReadout('DEF', '0.5');
      }
      renderFrame();
    });
  });
  document.querySelectorAll<HTMLInputElement>('.outlines-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      outlines = chk.checked;
      syncAllControls();
      renderFrame();
    });
  });
  document.querySelectorAll<HTMLInputElement>('.shadow-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      groundShadow = chk.checked;
      syncAllControls();
      renderFrame();
    });
  });
  document.querySelectorAll<HTMLInputElement>('.inset-chk').forEach((chk) => {
    chk.addEventListener('change', () => {
      insetVisible = chk.checked;
      syncAllControls();
    });
  });
  document.querySelectorAll<HTMLButtonElement>('.export-1x').forEach((btn) => {
    btn.addEventListener('click', () => exportCurrentPng(1));
  });
  document.querySelectorAll<HTMLButtonElement>('.export-4x').forEach((btn) => {
    btn.addEventListener('click', () => exportCurrentPng(4));
  });
  document.querySelectorAll<HTMLButtonElement>('.export-strip').forEach((btn) => {
    btn.addEventListener('click', () => exportSprite8());
  });

  // Mobile Bottom Sheet Drawer + swipe-down to dismiss
  sheetOpenBtn.addEventListener('click', () => {
    dismissHint();
    setBillOpen(false);
    setSheetOpen(true);
  });
  $('sheet-close').addEventListener('click', () => setSheetOpen(false));
  sheetScrim.addEventListener('click', () => setSheetOpen(false));
  sheetHandleWrap.addEventListener('pointerdown', (e) => {
    sheetDragStartY = e.clientY;
    sheetDragDeltaY = 0;
    sheetEl.classList.add('dragging');
    sheetHandleWrap.setPointerCapture(e.pointerId);
  });
  sheetHandleWrap.addEventListener('pointermove', (e) => {
    if (sheetDragStartY === null) return;
    sheetDragDeltaY = Math.max(0, e.clientY - sheetDragStartY);
    sheetEl.style.transform = `translateY(${sheetDragDeltaY}px)`;
  });
  sheetHandleWrap.addEventListener('pointerup', () => {
    if (sheetDragStartY === null) return;
    sheetDragStartY = null;
    sheetEl.classList.remove('dragging');
    if (sheetDragDeltaY > 90) {
      setSheetOpen(false);
    } else {
      sheetEl.style.transform = '';
    }
  });

  // Click outside closes desktop popovers
  document.addEventListener('pointerdown', (e) => {
    const target = e.target as Node;
    if (toolsPop.classList.contains('open') && !toolsPop.contains(target) && !toolsToggle.contains(target)) {
      setToolsOpen(false);
    }
    if (billEl.classList.contains('open') && !billEl.contains(target) && !statusPill.contains(target)) {
      setBillOpen(false);
    }
  });

  // Stage pointer gestures: 1-finger orbit, 2-finger pinch zoom, double-tap/double-click reset
  stage.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dismissHint();
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stage.setPointerCapture(e.pointerId);

    if (activePointers.size === 1) {
      const now = performance.now();
      if (e.pointerType !== 'mouse' && now - lastTapTs < 290) {
        resetView();
        lastTapTs = 0;
        return;
      }
      lastTapTs = now;
      dragging = true;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
      dragYaw0 = yawDeg;
      dragPitch0 = pitchDeg;
    } else if (activePointers.size === 2) {
      dragging = false;
      const pts = Array.from(activePointers.values());
      pinchStartDist = Math.max(10, pointerDist(pts[0]!, pts[1]!));
      pinchStartScale = zoomMode === 'auto' ? lastCssScale : zoomMode;
    }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 1 && dragging) {
      yawDeg = (dragYaw0 + (e.clientX - dragStartX) * 0.55) % 360;
      pitchDeg = Math.max(-30, Math.min(35, dragPitch0 + (e.clientY - dragStartY) * 0.35));
      renderFrame();
    } else if (activePointers.size === 2) {
      const pts = Array.from(activePointers.values());
      const dist = pointerDist(pts[0]!, pts[1]!);
      const ratio = dist / pinchStartDist;
      const next = Math.max(1, Math.min(4, Math.round(pinchStartScale * ratio))) as 1 | 2 | 3 | 4;
      if (next !== zoomMode) {
        zoomMode = next;
        syncAllControls();
        renderFrame();
      }
    }
  });
  const endPointer = (e: PointerEvent): void => {
    activePointers.delete(e.pointerId);
    if (activePointers.size < 2) pinchStartDist = 0;
    if (activePointers.size === 0) dragging = false;
  };
  stage.addEventListener('pointerup', endPointer);
  stage.addEventListener('pointercancel', endPointer);
  stage.addEventListener('dblclick', () => {
    dismissHint();
    resetView();
  });
  stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      dismissHint();
      if (Math.abs(e.deltaY) < 2) return;
      stepZoom(e.deltaY < 0 ? 1 : -1);
    },
    { passive: false },
  );

  // Desktop keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.key === 'Escape') {
      setToolsOpen(false);
      setBillOpen(false);
      setSheetOpen(false);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const nextIdx = (workSel.selectedIndex - 1 + workItems.length) % workItems.length;
      void loadWork(workItems[nextIdx]!);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      const nextIdx = (workSel.selectedIndex + 1) % workItems.length;
      void loadWork(workItems[nextIdx]!);
    } else if (e.key === ' ') {
      e.preventDefault();
      dismissHint();
      toggleMotion();
    } else if (e.key === '1') {
      dismissHint();
      setDensity(1);
    } else if (e.key === '2') {
      dismissHint();
      setDensity(1.5);
    } else if (e.key === '3') {
      dismissHint();
      setDensity(2);
    } else if (e.key === 'r' || e.key === 'R') {
      dismissHint();
      resetView();
    } else if (e.key === 't' || e.key === 'T') {
      dismissHint();
      setTheme(theme === 'dark' ? 'light' : 'dark');
    }
  });

  // Smart auto-fit zoom driven by ResizeObserver
  const ro = new ResizeObserver(() => {
    updateHintText();
    if (currentWork) {
      applyCanvasDisplaySize();
    }
  });
  ro.observe(stage);

  if (workItems.length > 0) {
    await loadWork(workItems[0]!);
  }
  if (rafId === null) rafId = requestAnimationFrame(tick);
}

if (typeof document !== 'undefined') {
  void init();
}
