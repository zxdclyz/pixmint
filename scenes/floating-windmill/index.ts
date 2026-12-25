/**
 * Skybound Windmill Isle (floating-windmill) — 10-instance Ghibli floating sky-island diorama.
 * Exports modular builders, animated pose control (spinning sails + hovering sky-skiff),
 * and overlap/clearance inspection helpers.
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
import { buildSkyIslandBase, buildWindmillTower } from './island-and-mill';
import {
  BROOK_CENTER_X,
  DIORAMA_SCALE,
  FLOATING_WINDMILL_BG,
  MEADOW_TOP_Z,
  SAILS_HUB_Y_IN_TOWER,
  SAILS_HUB_Z_LOCAL,
  SKIFF_BOB_AMPLITUDE,
  SKIFF_PITCH_RAD,
  WINDMILL_POS_X,
  WINDMILL_POS_Y,
  TOWER_HUB_Z_LOCAL,
} from './palette';
import {
  buildGrainSacksBarrel,
  buildMeadowTree,
  buildPathLantern,
  buildSkyPier,
  buildSkySkiff,
  buildStoneBridge,
  buildWindmillSails,
} from './sails-and-props';

export { FLOATING_WINDMILL_BG } from './palette';

export const FLOATING_WINDMILL_DEFAULT_WIDTH = 240;
export const FLOATING_WINDMILL_DEFAULT_HEIGHT = 160;

export const FLOATING_WINDMILL_INSTANCE_NAMES = [
  'sky-island-base',
  'windmill-tower',
  'windmill-sails',
  'sky-pier',
  'sky-skiff',
  'stone-bridge',
  'meadow-tree',
  'meadow-tree-2',
  'grain-sacks-barrel',
  'path-lantern',
] as const;

type Mat3 = [number, number, number, number, number, number, number, number, number];

function mulMat3(a: Mat3, b: Mat3): Mat3 {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

function rotX(pitch: number): Mat3 {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}

function rotY(roll: number): Mat3 {
  const c = Math.cos(roll);
  const s = Math.sin(roll);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
}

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

function eulerZxyFromMatrix(m: Mat3): { yaw: number; pitch: number; roll: number } {
  const sp = Math.max(-1, Math.min(1, m[7]));
  const pitch = Math.asin(sp);
  const cp = Math.cos(pitch);
  if (Math.abs(cp) > 1e-8) {
    return {
      yaw: Math.atan2(-m[1], m[4]),
      pitch,
      roll: Math.atan2(-m[6], m[8]),
    };
  }
  return {
    yaw: Math.atan2(m[3], m[0]),
    pitch,
    roll: 0,
  };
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

function place(
  id: number,
  name: string,
  mesh: SurfaceMeshIR,
  x: number,
  y: number,
  z: number,
  yawOffset: number,
  scale?: number,
): ShowcaseInstanceBase {
  const base: ShowcaseInstanceBase = { id, name, kind: 'sdf', mesh, pos: [x, y, z], yawOffset };
  if (scale !== undefined && scale !== 1) base.scale = scale;
  return base;
}

/** Place so the mesh authored SDF origin (packOffset XY) lands on (ax, ay) at exact base.pos[2] = z. */
function placeAuthored(
  id: number,
  name: string,
  mesh: SurfaceMeshIR,
  ax: number,
  ay: number,
  z: number,
  yawOffset: number,
  scale = 1,
): ShowcaseInstanceBase {
  const dx = mesh.packOffset[0] - mesh.rotationCenter[0];
  const dy = mesh.packOffset[1] - mesh.rotationCenter[1];
  const c = Math.cos(yawOffset);
  const s = Math.sin(yawOffset);
  const x = ax - scale * (c * dx - s * dy);
  const y = ay - scale * (s * dx + c * dy);
  return place(id, name, mesh, x, y, z, yawOffset, scale);
}

/** Compute the asset-space hub coordinates of windmill-sails. */
function sailsHubAssetCoords(mesh: SurfaceMeshIR): [number, number, number] {
  return [
    mesh.packOffset[0],
    mesh.packOffset[1],
    SAILS_HUB_Z_LOCAL + mesh.packOffset[2],
  ];
}

/** Compute the exact world-space hub center of a windmill-sails instance under `transform`. */
export function floatingWindmillSailsWorldHub(
  base: ShowcaseInstanceBase,
  transform?: RigidTransform,
): readonly [number, number, number] {
  const t = transform ?? showcaseOrbitTransform(base, 0, 0, 0);
  const mat = buildInstanceMatrix(t);
  const [hx, hy, hz] = sailsHubAssetCoords(base.mesh);
  return localToWorldPoint(
    mat,
    base.mesh.rotationCenter[0],
    base.mesh.rotationCenter[1],
    hx,
    hy,
    hz,
  );
}

/**
 * Compute world-space AABB for any instance under an arbitrary RigidTransform.
 */
function worldAabbOfTransform(base: ShowcaseInstanceBase, transform: RigidTransform): MeshAabb {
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

function separated2d(a: MeshAabb, b: MeshAabb, gap: number): boolean {
  return (
    a.maxX + gap <= b.minX ||
    b.maxX + gap <= a.minX ||
    a.maxY + gap <= b.minY ||
    b.maxY + gap <= a.minY
  );
}

function separated3d(a: MeshAabb, b: MeshAabb, gap: number): boolean {
  return (
    separated2d(a, b, gap) ||
    a.maxZ + gap <= b.minZ ||
    b.maxZ + gap <= a.minZ
  );
}

export interface FloatingWindmillOverlapPair {
  a: string;
  b: string;
  overlap2d: boolean;
  overlap3d: boolean;
}

export interface FloatingWindmillOverlapReport {
  islandPairsIgnored: number;
  checkedPairs: number;
  overlaps2d: FloatingWindmillOverlapPair[];
  overlaps3d: FloatingWindmillOverlapPair[];
}

/**
 * Inspect 3D AABB overlaps between all pairs of diorama instances at rest or any pose.
 * Note: `sky-island-base` is the supporting terrain plateau (`MEADOW_TOP_Z = 16`), so
 * terrain-anchored props (tower, pier braces, bridge, trees, barrel, lantern) intentionally
 * touch it; however `windmill-sails` and `sky-skiff` are ALSO checked explicitly against
 * `sky-island-base` in tests and animation checks.
 */
export function inspectFloatingWindmillOverlaps(
  bases: readonly ShowcaseInstanceBase[],
  transforms?: readonly RigidTransform[],
): FloatingWindmillOverlapReport {
  const boxes = bases.map((base, i) =>
    worldAabbOfTransform(base, transforms ? transforms[i]! : showcaseOrbitTransform(base, 0, 0, 0)),
  );
  const overlaps2d: FloatingWindmillOverlapPair[] = [];
  const overlaps3d: FloatingWindmillOverlapPair[] = [];
  let islandPairsIgnored = 0;
  let checkedPairs = 0;
  for (let i = 0; i < bases.length; i++) {
    for (let j = i + 1; j < bases.length; j++) {
      const a = bases[i]!;
      const b = bases[j]!;
      // Ignore terrain contact except airborne moving actors (`windmill-sails`, `sky-skiff`)
      const isIsland = a.name === 'sky-island-base' || b.name === 'sky-island-base';
      const other = a.name === 'sky-island-base' ? b.name : a.name;
      if (isIsland && other !== 'windmill-sails' && other !== 'sky-skiff') {
        islandPairsIgnored++;
        continue;
      }
      checkedPairs++;
      const overlap2d = !separated2d(boxes[i]!, boxes[j]!, 0.04);
      const overlap3d = !separated3d(boxes[i]!, boxes[j]!, 0.04);
      const pair = { a: a.name, b: b.name, overlap2d, overlap3d };
      if (overlap2d) overlaps2d.push(pair);
      if (overlap3d) overlaps3d.push(pair);
    }
  }
  return { islandPairsIgnored, checkedPairs, overlaps2d, overlaps3d };
}

/**
 * Compute posed RigidTransform for a single instance in the Floating Windmill scene.
 * `phase01` in [0, 1) drives a seamless loop:
 *   - `windmill-sails`: spins around local Y axle centered strictly on its hub pivot
 *     by `spinAngle = phase01 * spinTurns * 2 * Math.PI`
 *   - `sky-skiff`: bobs vertically by `1.1 * sin(phase01 * 2π)` + gentle `±1.5°` pitch
 *   - all other instances: rigid orbit by `yawDeg`
 */
export function floatingWindmillPoseTransform(
  base: ShowcaseInstanceBase,
  yawDeg: number,
  phase01: number,
  spinTurns = 1,
): RigidTransform {
  const rCam = rotZ((yawDeg * Math.PI) / 180);
  const loopAngle = phase01 * 2 * Math.PI;

  if (base.name === 'windmill-sails') {
    const spinAngle = loopAngle * spinTurns;
    const s = base.scale ?? 1;
    const rBase = rotZ(base.yawOffset);
    const rInst = mulMat3(mulMat3(rCam, rBase), rotY(spinAngle));
    const [hubAx, hubAy, hubAz] = sailsHubAssetCoords(base.mesh);
    const hRel: [number, number, number] = [
      hubAx - base.mesh.rotationCenter[0],
      hubAy - base.mesh.rotationCenter[1],
      hubAz,
    ];
    const restHubOffset = applyMat3(rBase, hRel);
    const restWorldHub: [number, number, number] = [
      base.pos[0] + s * restHubOffset[0],
      base.pos[1] + s * restHubOffset[1],
      base.pos[2] + s * restHubOffset[2],
    ];
    const targetWorldHub = applyMat3(rCam, restWorldHub);
    const rotatedRel = applyMat3(rInst, hRel);
    const euler = eulerZxyFromMatrix(rInst);
    const transform: RigidTransform = {
      pos: [
        targetWorldHub[0] - s * rotatedRel[0],
        targetWorldHub[1] - s * rotatedRel[1],
        targetWorldHub[2] - s * rotatedRel[2],
      ],
      yaw: euler.yaw,
      pitch: euler.pitch,
      roll: euler.roll,
    };
    if (s !== 1) transform.scale = s;
    return transform;
  }

  if (base.name === 'sky-skiff') {
    const s = base.scale ?? 1;
    const bobZ = SKIFF_BOB_AMPLITUDE * Math.sin(loopAngle);
    const pitch = SKIFF_PITCH_RAD * Math.sin(loopAngle);
    const rInst = mulMat3(mulMat3(rCam, rotZ(base.yawOffset)), rotX(pitch));
    const euler = eulerZxyFromMatrix(rInst);
    const posedPos: [number, number, number] = [base.pos[0], base.pos[1], base.pos[2] + bobZ];
    const transform: RigidTransform = {
      pos: applyMat3(rCam, posedPos),
      yaw: euler.yaw,
      pitch: euler.pitch,
      roll: euler.roll,
    };
    if (s !== 1) transform.scale = s;
    return transform;
  }

  return showcaseOrbitTransform(base, yawDeg, 0, 0);
}

/**
 * Apply animated seamless-loop pose across all instances of a prepared Floating Windmill scene.
 */
export function applyFloatingWindmillPose(
  prepared: PreparedMeshScene,
  bases: readonly ShowcaseInstanceBase[],
  yawDeg: number,
  phase01: number,
  spinTurns = 1,
): void {
  const instances = prepared.scene.instances as MeshSceneInstance[];
  if (instances.length !== bases.length) {
    throw new Error(`prepared instance count ${instances.length} != bases ${bases.length}`);
  }
  for (let i = 0; i < bases.length; i++) {
    const inst = instances[i]!;
    const base = bases[i]!;
    if (inst.id !== base.id || inst.mesh !== base.mesh) {
      throw new Error(`prepared instance ${i} drifted from floating-windmill base`);
    }
    (inst as { transform: RigidTransform }).transform = floatingWindmillPoseTransform(
      base,
      yawDeg,
      phase01,
      spinTurns,
    );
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

export function floatingWindmillContactZs(bases: readonly ShowcaseInstanceBase[]): {
  groundMinZ: number;
  worldMeadowZ: number;
} {
  const island = bases.find((base) => base.name === 'sky-island-base');
  if (!island) throw new Error('floating-windmill missing sky-island-base');
  const scale = island.scale ?? 1;
  const islandAabb = meshLocalAabb(island.mesh);
  const groundMinZ = island.pos[2] + scale * islandAabb.minZ;
  return {
    groundMinZ,
    worldMeadowZ: groundMinZ + scale * MEADOW_TOP_Z,
  };
}

export function buildFloatingWindmillScene(
  backgroundHex = FLOATING_WINDMILL_BG,
): BuiltShowcaseScene {
  const island = compileCached('fw-island', buildSkyIslandBase);
  const tower = compileCached('fw-tower', buildWindmillTower);
  const sails = compileCached('fw-sails', buildWindmillSails);
  const pier = compileCached('fw-pier', buildSkyPier);
  const skiff = compileCached('fw-skiff', buildSkySkiff);
  const bridge = compileCached('fw-bridge', buildStoneBridge);
  const tree = compileCached('fw-tree', buildMeadowTree);
  const barrel = compileCached('fw-barrel', buildGrainSacksBarrel);
  const lantern = compileCached('fw-lantern', buildPathLantern);

  const compileMs =
    island.compileMs +
    tower.compileMs +
    sails.compileMs +
    pier.compileMs +
    skiff.compileMs +
    bridge.compileMs +
    tree.compileMs +
    barrel.compileMs +
    lantern.compileMs;

  const S = DIORAMA_SCALE;
  const islandAabb = meshLocalAabb(island.mesh);
  const baseZ = SHOWCASE_GROUND_Z - S * islandAabb.minZ;
  const worldMeadowZ = baseZ + S * islandAabb.minZ + S * MEADOW_TOP_Z;
  const sit = (mesh: SurfaceMeshIR, surfaceZ: number, scale = S): number =>
    surfaceZ - scale * meshLocalAabb(mesh).minZ;

  // Exact tower axle world Z and sails placement matching packOffset[2] and DIORAMA_SCALE
  const towerBaseZ = sit(tower.mesh, worldMeadowZ, S);
  const hubWorldZ = towerBaseZ + S * (tower.mesh.packOffset[2] + TOWER_HUB_Z_LOCAL);
  const sailsOriginZ = hubWorldZ - S * (sails.mesh.packOffset[2] + SAILS_HUB_Z_LOCAL);

  const bases: ShowcaseInstanceBase[] = [
    placeAuthored(1, 'sky-island-base', island.mesh, 0, 0, baseZ, 0, S),
    placeAuthored(
      2,
      'windmill-tower',
      tower.mesh,
      S * WINDMILL_POS_X,
      S * WINDMILL_POS_Y,
      towerBaseZ,
      0,
      S,
    ),
    placeAuthored(
      3,
      'windmill-sails',
      sails.mesh,
      S * WINDMILL_POS_X,
      S * (WINDMILL_POS_Y + SAILS_HUB_Y_IN_TOWER),
      sailsOriginZ,
      0,
      S,
    ),
    // Sky-pier authored deck underside at z = 0 sits flush at worldMeadowZ (knee braces dip under cliff)
    placeAuthored(
      4,
      'sky-pier',
      pier.mesh,
      S * 23.0,
      S * 0.5,
      worldMeadowZ - S * pier.mesh.packOffset[2],
      0,
      S,
    ),
    // Hovering sky-skiff floats beside the pier tip with generous clearance
    placeAuthored(
      5,
      'sky-skiff',
      skiff.mesh,
      S * 42.5,
      S * 0.5,
      sit(skiff.mesh, worldMeadowZ + S * 2.5, S),
      0.12,
      S,
    ),
    // Stone bridge spans East-West over the turquoise brook along the winding dirt footpath
    // Positioned at y = 9.5 so it clears even the worst-case 45-deg rotated sails AABB
    placeAuthored(
      6,
      'stone-bridge',
      bridge.mesh,
      S * BROOK_CENTER_X,
      S * 9.5,
      sit(bridge.mesh, worldMeadowZ, S),
      0,
      S,
    ),
    // Shared meadow tree #1 (left of windmill tower, framing silhouette)
    placeAuthored(
      7,
      'meadow-tree',
      tree.mesh,
      S * -25.0,
      S * -7.5,
      sit(tree.mesh, worldMeadowZ, S * 0.85),
      -0.45,
      S * 0.85,
    ),
    // Shared meadow tree #2 (back-right beside upper spring pool)
    placeAuthored(
      8,
      'meadow-tree-2',
      tree.mesh,
      S * 16.0,
      S * -13.5,
      sit(tree.mesh, worldMeadowZ, S * 0.92),
      1.85,
      S * 0.92,
    ),
    // Harvest grain sacks & wooden barrel on front-left meadow trail
    placeAuthored(
      9,
      'grain-sacks-barrel',
      barrel.mesh,
      S * -13.5,
      S * 11.0,
      sit(barrel.mesh, worldMeadowZ, S),
      0.25,
      S,
    ),
    // Glowing stone meadow path lantern near bridge & waterfall trail
    placeAuthored(
      10,
      'path-lantern',
      lantern.mesh,
      S * 1.5,
      S * 13.5,
      sit(lantern.mesh, worldMeadowZ, S),
      0,
      S,
    ),
  ];

  // Validate zero 3D overlap at rest pose before finalizing scene
  const report = inspectFloatingWindmillOverlaps(bases);
  if (report.overlaps3d.length > 0) {
    throw new Error(
      `floating-windmill 3D overlap: ${report.overlaps3d.map((p) => `${p.a} vs ${p.b}`).join(', ')}`,
    );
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
      `floating-windmill palette overflow: colors=${palette.paletteColorCount} ramps=${palette.paletteRampCount} (limit 255)`,
    );
  }

  const scene: MeshRenderScene = {
    instances: bases.map((base) => ({
      id: base.id,
      mesh: base.mesh,
      transform: showcaseOrbitTransform(base, 0, 0, 0),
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
    presetId: 'floating-windmill' as ShowcasePresetId,
    label: '天空风车浮岛',
    prepared,
    bases,
    compileMs,
    assetBreakdown: [
      statOf('sky-island-base', island),
      statOf('windmill-tower', tower),
      statOf('windmill-sails', sails),
      statOf('sky-pier', pier),
      statOf('sky-skiff', skiff),
      statOf('stone-bridge', bridge),
      statOf('meadow-tree', tree),
      statOf('meadow-tree', tree, true),
      statOf('grain-sacks-barrel', barrel),
      statOf('path-lantern', lantern),
    ],
    totalTris,
    uniqueTris,
    totalEstBytes,
    paletteColorCount: palette.paletteColorCount,
    paletteRampCount: palette.paletteRampCount,
    defaultWidth: FLOATING_WINDMILL_DEFAULT_WIDTH,
    defaultHeight: FLOATING_WINDMILL_DEFAULT_HEIGHT,
  };
}
