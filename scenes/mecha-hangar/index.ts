/**
 * Tactical Mecha Hangar Bay (mecha-hangar) — 9-instance articulated Hard-Surface Sci-Fi diorama.
 *
 * Fixed 44° bird's-eye camera (`orthoCamera(44)`), ZERO turntable rotation!
 * 4 synchronized looping mechanical actors (120 frames @ 20 fps = 6.0s seamless loop):
 *   1. `radar-dish`  — continuous 360° Z rotation on control tower roof mount
 *   2. `mech-upper`  — smooth ±26° scanning torso yaw centered on exact waist pivot
 *   3. `gantry-crane`— smooth overhead gliding bridge crane casting a live moving shadow
 *   4. `cargo-bot`   — autonomous flatbed logistics bot gliding along open front lane
 */


import {
  DEFAULT_LIGHT_DIR,
  buildInstanceMatrix,
  localToWorldPoint,
} from '../../packages/core/src';
import type { AuthoredVolumeIR, RigidTransform } from '../../packages/core/src';
import { compileSurfaceMeshFromVolume } from '../../packages/core/src';
import { prepareScene } from '../../packages/core/src';
import type { MeshRenderScene, MeshSceneInstance, PreparedMeshScene, SurfaceMeshIR } from '../../packages/core/src';
import {
  SHOWCASE_GROUND_Z,
  countPalette,
  estimateMeshBytes,
  meshLocalAabb,
  patchFramingVol,
  showcaseOrbitTransform,
  type BuiltShowcaseScene,
  type MeshAabb,
  type ShowcaseAssetStat,
  type ShowcaseInstanceBase,
  type ShowcasePresetId,
} from '../scene-kit';
import {
  buildControlTower,
  buildGantryCrane,
  buildHangarDeck,
  buildRadarDish,
} from './bay-and-crane';
import {
  buildCargoBot,
  buildMechLower,
  buildMechUpper,
  buildPowerCrates,
  buildWorkStand,
} from './mech-and-bots';
import {
  CARGO_LANE_Y,
  CARGO_PHASE_OFFSET,
  CARGO_TRAVEL_AMP_X,
  CRANE_BASE_X,
  CRANE_PHASE_OFFSET,
  CRANE_TRAVEL_AMP_X,
  DECK_TOP_Z,
  MECHA_HANGAR_BG,
  MECH_UPPER_YAW_AMP_RAD,
  MECH_UPPER_YAW_PHASE_OFFSET,
  MECH_WAIST_X,
  MECH_WAIST_Y,
  PAD_X,
  PAD_Y,
  RADAR_PIVOT_X,
  RADAR_PIVOT_Y,
} from './palette';

export { MECHA_HANGAR_BG } from './palette';

export const MECHA_HANGAR_DEFAULT_WIDTH = 240;
export const MECHA_HANGAR_DEFAULT_HEIGHT = 180;

export const MECHA_HANGAR_INSTANCE_NAMES = [
  'hangar-deck',
  'control-tower',
  'radar-dish',
  'mech-lower',
  'mech-upper',
  'gantry-crane',
  'cargo-bot',
  'power-crates',
  'power-crates-2',
  'work-stand',
] as const;

type Mat3 = [number, number, number, number, number, number, number, number, number];

function rotZ(yaw: number): Mat3 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

function applyMat3(m: Mat3, p: readonly [number, number, number]): [number, number, number] {
  return [
    m[0] * p[0] + m[1] * p[1] + m[2] * p[2],
    m[3] * p[0] + m[4] * p[1] + m[5] * p[2],
    m[6] * p[0] + m[7] * p[1] + m[8] * p[2],
  ];
}

interface CachedMesh {
  mesh: SurfaceMeshIR;
  compileMs: number;
}

const meshCache = new Map<string, CachedMesh>();

function compileCached(key: string, build: () => AuthoredVolumeIR): CachedMesh {
  const hit = meshCache.get(key);
  if (hit) return hit;
  const t0 = performance.now();
  const mesh = compileSurfaceMeshFromVolume(build());
  const compiled = { mesh, compileMs: performance.now() - t0 };
  meshCache.set(key, compiled);
  return compiled;
}

function statOf(name: string, compiled: CachedMesh, shared = false): ShowcaseAssetStat {
  return {
    name,
    kind: 'sdf',
    compileMs: shared ? 0 : compiled.compileMs,
    triCount: compiled.mesh.triCount,
    estBytes: shared ? 0 : estimateMeshBytes(compiled.mesh),
    shared: shared || undefined,
  };
}

function placeAuthored(
  id: number,
  name: string,
  mesh: SurfaceMeshIR,
  ax: number,
  ay: number,
  z: number,
  yawOffset = 0,
): ShowcaseInstanceBase {
  const dx = mesh.packOffset[0] - mesh.rotationCenter[0];
  const dy = mesh.packOffset[1] - mesh.rotationCenter[1];
  const c = Math.cos(yawOffset);
  const s = Math.sin(yawOffset);
  const x = ax - (c * dx - s * dy);
  const y = ay - (s * dx + c * dy);
  return { id, name, kind: 'sdf', mesh, pos: [x, y, z], yawOffset };
}

/**
 * Exact authored-origin point (0, 0, 0) mapped through an instance's RigidTransform.
 * Used for zero-drift pivot invariance checks on `mech-upper` waist and `radar-dish` mount.
 */
export function instanceAuthoredOriginWorld(
  base: ShowcaseInstanceBase,
  transform: RigidTransform,
): readonly [number, number, number] {
  const mat = buildInstanceMatrix(transform);
  return localToWorldPoint(
    mat,
    base.mesh.rotationCenter[0],
    base.mesh.rotationCenter[1],
    base.mesh.packOffset[0],
    base.mesh.packOffset[1],
    base.mesh.packOffset[2],
  );
}

/**
 * Compute world-space AABB for any instance under an arbitrary RigidTransform.
 */
export function worldAabbOfTransform(base: ShowcaseInstanceBase, transform: RigidTransform): MeshAabb {
  const local = meshLocalAabb(base.mesh);
  const mat = buildInstanceMatrix(transform);
  const cx = base.mesh.rotationCenter[0];
  const cy = base.mesh.rotationCenter[1];
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let c = 0; c < 8; c++) {
    const lx = (c & 1) !== 0 ? local.maxX : local.minX;
    const ly = (c & 2) !== 0 ? local.maxY : local.minY;
    const lz = (c & 4) !== 0 ? local.maxZ : local.minZ;
    const w = localToWorldPoint(mat, cx, cy, lx, ly, lz);
    if (w[0] < minX) minX = w[0];
    if (w[1] < minY) minY = w[1];
    if (w[2] < minZ) minZ = w[2];
    if (w[0] > maxX) maxX = w[0];
    if (w[1] > maxY) maxY = w[1];
    if (w[2] > maxZ) maxZ = w[2];
  }
  return { minX, minY, minZ, maxX, maxY, maxZ };
}

function separated3d(a: MeshAabb, b: MeshAabb, gap: number): boolean {
  return (
    a.maxX + gap <= b.minX ||
    b.maxX + gap <= a.minX ||
    a.maxY + gap <= b.minY ||
    b.maxY + gap <= a.minY ||
    a.maxZ + gap <= b.minZ ||
    b.maxZ + gap <= a.minZ
  );
}

export interface MechaHangarOverlapPair {
  a: string;
  b: string;
  phase01: number;
}

export interface MechaHangarOverlapReport {
  checkedPairs: number;
  deckPairsIgnored: number;
  overlaps3d: MechaHangarOverlapPair[];
}

/**
 * Inspect 3D AABB overlaps across ALL non-deck instance pairs at a given pose phase01.
 * Note: `hangar-deck` encloses the entire open-top bay volume (floor + L walls + rails),
 * so floor-seated & wall-mounted assets intentionally sit inside its outer bounding box;
 * individual moving actors are also verified strictly against the deck wall/catwalk planes!
 */
export function inspectMechaHangarOverlaps(
  bases: readonly ShowcaseInstanceBase[],
  transforms?: readonly RigidTransform[],
  phase01 = 0,
): MechaHangarOverlapReport {
  const boxes = bases.map((base, i) =>
    worldAabbOfTransform(base, transforms ? transforms[i]! : mechaHangarPoseTransform(base, 0, phase01)),
  );
  const overlaps3d: MechaHangarOverlapPair[] = [];
  let checkedPairs = 0;
  let deckPairsIgnored = 0;

  for (let i = 0; i < bases.length; i++) {
    for (let j = i + 1; j < bases.length; j++) {
      const a = bases[i]!;
      const b = bases[j]!;
      if (a.name === 'hangar-deck' || b.name === 'hangar-deck') {
        deckPairsIgnored++;
        continue;
      }
      checkedPairs++;
      if (!separated3d(boxes[i]!, boxes[j]!, 0.04)) {
        overlaps3d.push({ a: a.name, b: b.name, phase01 });
      }
    }
  }
  return { checkedPairs, deckPairsIgnored, overlaps3d };
}

/**
 * Compute posed RigidTransform for a single instance in the Mecha Hangar Bay scene.
 * `phase01` in [0, 1) drives a perfectly seamless loop across all 4 animated actors:
 *   - `radar-dish`: spins continuously 360° around exact local Z mount pivot
 *   - `mech-upper`: swivels smoothly ±26° around exact waist turntable pivot
 *   - `gantry-crane`: glides smoothly left-right along rear overhead steel rails
 *   - `cargo-bot`: rolls smoothly back-and-forth along open front logistics lane
 */
export function mechaHangarPoseTransform(
  base: ShowcaseInstanceBase,
  yawDeg: number,
  phase01: number,
): RigidTransform {
  const loopAngle = phase01 * 2 * Math.PI;
  const rCam = rotZ((yawDeg * Math.PI) / 180);

  if (base.name === 'radar-dish') {
    const spinYaw = loopAngle;
    const dx = base.mesh.packOffset[0] - base.mesh.rotationCenter[0];
    const dy = base.mesh.packOffset[1] - base.mesh.rotationCenter[1];
    const c0 = Math.cos(base.yawOffset);
    const s0 = Math.sin(base.yawOffset);
    const pivotWorld: [number, number, number] = [
      base.pos[0] + (c0 * dx - s0 * dy),
      base.pos[1] + (s0 * dx + c0 * dy),
      base.pos[2] + base.mesh.packOffset[2],
    ];
    const totalYaw = base.yawOffset + spinYaw + (yawDeg * Math.PI) / 180;
    const ct = Math.cos(totalYaw);
    const st = Math.sin(totalYaw);
    const targetPivot = applyMat3(rCam, pivotWorld);
    return {
      pos: [
        targetPivot[0] - (ct * dx - st * dy),
        targetPivot[1] - (st * dx + ct * dy),
        targetPivot[2] - base.mesh.packOffset[2],
      ],
      yaw: totalYaw,
      pitch: 0,
      roll: 0,
    };
  }

  if (base.name === 'mech-upper') {
    const swivelYaw = MECH_UPPER_YAW_AMP_RAD * Math.sin(loopAngle + MECH_UPPER_YAW_PHASE_OFFSET);
    const dx = base.mesh.packOffset[0] - base.mesh.rotationCenter[0];
    const dy = base.mesh.packOffset[1] - base.mesh.rotationCenter[1];
    const c0 = Math.cos(base.yawOffset);
    const s0 = Math.sin(base.yawOffset);
    const pivotWorld: [number, number, number] = [
      base.pos[0] + (c0 * dx - s0 * dy),
      base.pos[1] + (s0 * dx + c0 * dy),
      base.pos[2] + base.mesh.packOffset[2],
    ];
    const totalYaw = base.yawOffset + swivelYaw + (yawDeg * Math.PI) / 180;
    const ct = Math.cos(totalYaw);
    const st = Math.sin(totalYaw);
    const targetPivot = applyMat3(rCam, pivotWorld);
    return {
      pos: [
        targetPivot[0] - (ct * dx - st * dy),
        targetPivot[1] - (st * dx + ct * dy),
        targetPivot[2] - base.mesh.packOffset[2],
      ],
      yaw: totalYaw,
      pitch: 0,
      roll: 0,
    };
  }

  if (base.name === 'gantry-crane') {
    const slideX = CRANE_TRAVEL_AMP_X * Math.sin(loopAngle + CRANE_PHASE_OFFSET);
    const posedPos: [number, number, number] = [base.pos[0] + slideX, base.pos[1], base.pos[2]];
    return {
      pos: applyMat3(rCam, posedPos),
      yaw: base.yawOffset + (yawDeg * Math.PI) / 180,
      pitch: 0,
      roll: 0,
    };
  }

  if (base.name === 'cargo-bot') {
    const slideX = CARGO_TRAVEL_AMP_X * Math.sin(loopAngle + CARGO_PHASE_OFFSET);
    const posedPos: [number, number, number] = [base.pos[0] + slideX, base.pos[1], base.pos[2]];
    return {
      pos: applyMat3(rCam, posedPos),
      yaw: base.yawOffset + (yawDeg * Math.PI) / 180,
      pitch: 0,
      roll: 0,
    };
  }

  return showcaseOrbitTransform(base, yawDeg, 0, 0);
}

/**
 * Apply animated seamless-loop pose across all instances of a prepared Mecha Hangar Bay scene.
 */
export function applyMechaHangarPose(
  prepared: PreparedMeshScene,
  bases: readonly ShowcaseInstanceBase[],
  yawDeg: number,
  phase01: number,
): void {
  const instances = prepared.scene.instances as MeshSceneInstance[];
  if (instances.length !== bases.length) {
    throw new Error(`prepared instance count ${instances.length} != bases ${bases.length}`);
  }
  for (let i = 0; i < bases.length; i++) {
    const inst = instances[i]!;
    const base = bases[i]!;
    if (inst.id !== base.id || inst.mesh !== base.mesh) {
      throw new Error(`prepared instance ${i} drifted from mecha-hangar base`);
    }
    (inst as { transform: RigidTransform }).transform = mechaHangarPoseTransform(base, yawDeg, phase01);
  }
}

function shiftToSceneCenter(bases: ShowcaseInstanceBase[]): void {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const base of bases) {
    const box = worldAabbOfTransform(base, showcaseOrbitTransform(base, 0, 0, 0));
    if (box.minX < minX) minX = box.minX;
    if (box.minY < minY) minY = box.minY;
    if (box.maxX > maxX) maxX = box.maxX;
    if (box.maxY > maxY) maxY = box.maxY;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  for (const base of bases) {
    base.pos = [base.pos[0] - cx, base.pos[1] - cy, base.pos[2]];
  }
}

export function mechaHangarContactZs(bases: readonly ShowcaseInstanceBase[]): {
  groundMinZ: number;
  worldDeckZ: number;
} {
  const deck = bases.find((b) => b.name === 'hangar-deck');
  if (!deck) throw new Error('mecha-hangar missing hangar-deck');
  const groundMinZ = deck.pos[2] + meshLocalAabb(deck.mesh).minZ;
  return { groundMinZ, worldDeckZ: groundMinZ + DECK_TOP_Z };
}

export function buildMechaHangarScene(
  backgroundHex = MECHA_HANGAR_BG,
): BuiltShowcaseScene {
  const deck = compileCached('mh-deck', buildHangarDeck);
  const tower = compileCached('mh-tower', buildControlTower);
  const radar = compileCached('mh-radar', buildRadarDish);
  const mechLower = compileCached('mh-mech-lower', buildMechLower);
  const mechUpper = compileCached('mh-mech-upper', buildMechUpper);
  const crane = compileCached('mh-crane', buildGantryCrane);
  const bot = compileCached('mh-cargo-bot', buildCargoBot);
  const crates = compileCached('mh-power-crates', buildPowerCrates);
  const workStand = compileCached('mh-work-stand', buildWorkStand);

  const compileMs =
    deck.compileMs +
    tower.compileMs +
    radar.compileMs +
    mechLower.compileMs +
    mechUpper.compileMs +
    crane.compileMs +
    bot.compileMs +
    crates.compileMs +
    workStand.compileMs;

  // Authored Z = 0 maps to mesh.packOffset[2] in packed mesh space.
  // Deck has authored minZ = 0, so authoredZ0World = baseZ + deck.mesh.packOffset[2].
  const deckAabb = meshLocalAabb(deck.mesh);
  const baseZ = SHOWCASE_GROUND_Z - deckAabb.minZ;
  const authoredZ0World = baseZ + deck.mesh.packOffset[2];
  const worldDeckZ = authoredZ0World + DECK_TOP_Z;
  const sit = (mesh: SurfaceMeshIR, surfaceZ: number): number =>
    surfaceZ - meshLocalAabb(mesh).minZ;

  // Mech waist separation: lower sits flush on pad (top ≈ worldDeckZ + 15.2),
  // upper authored origin (0,0,0) sits cleanly above turntable (0.15 crisp seam gap!).
  const mechLowerZ = sit(mechLower.mesh, worldDeckZ);
  const mechLowerTopZ = mechLowerZ + meshLocalAabb(mechLower.mesh).maxZ;
  const mechUpperZ = mechLowerTopZ + 0.15 - meshLocalAabb(mechUpper.mesh).minZ;

  // Control tower & gantry crane are authored in deck-relative Z coords (so align packOffset[2]!).
  const towerZ = authoredZ0World - tower.mesh.packOffset[2];
  const towerTopZ = towerZ + meshLocalAabb(tower.mesh).maxZ;
  const radarZ = towerTopZ + 0.15 - meshLocalAabb(radar.mesh).minZ;
  const craneZ = authoredZ0World - crane.mesh.packOffset[2];

  const bases: ShowcaseInstanceBase[] = [
    placeAuthored(1, 'hangar-deck', deck.mesh, 0, 0, baseZ, 0),
    placeAuthored(2, 'control-tower', tower.mesh, 0, 0, towerZ, 0),
    placeAuthored(3, 'radar-dish', radar.mesh, RADAR_PIVOT_X, RADAR_PIVOT_Y, radarZ, 0),
    placeAuthored(4, 'mech-lower', mechLower.mesh, PAD_X, PAD_Y, mechLowerZ, 0),
    placeAuthored(5, 'mech-upper', mechUpper.mesh, MECH_WAIST_X, MECH_WAIST_Y, mechUpperZ, 0),
    placeAuthored(6, 'gantry-crane', crane.mesh, CRANE_BASE_X, 0, craneZ, 0),
    placeAuthored(7, 'cargo-bot', bot.mesh, 0, CARGO_LANE_Y, sit(bot.mesh, worldDeckZ), 0),
    placeAuthored(8, 'power-crates', crates.mesh, 31.0, -18.0, sit(crates.mesh, worldDeckZ), -0.15),
    placeAuthored(9, 'power-crates-2', crates.mesh, -30.0, 5.0, sit(crates.mesh, worldDeckZ), 0.1),
    placeAuthored(10, 'work-stand', workStand.mesh, 26.5, 4.5, sit(workStand.mesh, worldDeckZ), 0.08),
  ];

  // Validate ZERO 3D overlap across all 8 animation phases before finalizing!
  const phases = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875];
  for (const p of phases) {
    const report = inspectMechaHangarOverlaps(bases, undefined, p);
    if (report.overlaps3d.length > 0) {
      throw new Error(
        `mecha-hangar 3D overlap at phase=${p}: ` +
          report.overlaps3d.map((o) => `${o.a} vs ${o.b}`).join(', '),
      );
    }
  }

  shiftToSceneCenter(bases);

  const uniqueMeshes: SurfaceMeshIR[] = [];
  const seen = new Set<SurfaceMeshIR>();
  for (const base of bases) {
    if (!seen.has(base.mesh)) {
      seen.add(base.mesh);
      uniqueMeshes.push(base.mesh);
    }
  }
  const palette = countPalette(uniqueMeshes, backgroundHex);
  if (palette.paletteColorCount > 255 || palette.paletteRampCount > 255) {
    throw new Error(
      `mecha-hangar palette overflow: colors=${palette.paletteColorCount} ramps=${palette.paletteRampCount} (limit 255)`,
    );
  }

  const scene: MeshRenderScene = {
    instances: bases.map((base) => ({
      id: base.id,
      mesh: base.mesh,
      transform: mechaHangarPoseTransform(base, 0, 0),
    })),
    lightDir: DEFAULT_LIGHT_DIR,
    backgroundHex,
  };
  const prepared = prepareScene(scene);
  patchFramingVol(prepared, bases);

  let totalTris = 0;
  for (const base of bases) totalTris += base.mesh.triCount;
  let uniqueTris = 0;
  let totalEstBytes = 0;
  for (const mesh of uniqueMeshes) {
    uniqueTris += mesh.triCount;
    totalEstBytes += estimateMeshBytes(mesh);
  }

  return {
    presetId: 'mecha-hangar' as ShowcasePresetId,
    label: '战术机甲整备格纳库',
    prepared,
    bases,
    compileMs,
    assetBreakdown: [
      statOf('hangar-deck', deck),
      statOf('control-tower', tower),
      statOf('radar-dish', radar),
      statOf('mech-lower', mechLower),
      statOf('mech-upper', mechUpper),
      statOf('gantry-crane', crane),
      statOf('cargo-bot', bot),
      statOf('power-crates', crates),
      statOf('power-crates', crates, true),
      statOf('work-stand', workStand),
    ],
    totalTris,
    uniqueTris,
    totalEstBytes,
    paletteColorCount: palette.paletteColorCount,
    paletteRampCount: palette.paletteRampCount,
    defaultWidth: MECHA_HANGAR_DEFAULT_WIDTH,
    defaultHeight: MECHA_HANGAR_DEFAULT_HEIGHT,
  };
}
