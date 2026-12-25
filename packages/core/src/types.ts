/**
 * Pixmint Core — Unified Shared Contracts
 *
 * Coordinate System:
 *   +X = Right, +Y = Front (toward camera at yaw = 0), +Z = Up (z = 0 is ground).
 *   Integer voxel centers: voxel (ix, iy, iz) occupies [ix - 0.5, ix + 0.5)^3.
 *   Rotation center: ((w - 1) / 2, (l - 1) / 2).
 *   Virtual ground plane: z = -0.5.
 */

export type Vec2 = readonly [number, number];
export type Vec3 = readonly [number, number, number];
export type Axis = 'X' | 'Y' | 'Z';
export type Face = '+X' | '-X' | '+Y' | '-Y' | '+Z' | '-Z';

/** Canonical face index order shared across compiler, rasterizer, and tests. */
export const FACE_INDEX: Record<Face, 0 | 1 | 2 | 3 | 4 | 5> = {
  '+X': 0,
  '-X': 1,
  '+Y': 2,
  '-Y': 3,
  '+Z': 4,
  '-Z': 5,
};

export const FACE_NORMALS: readonly Vec3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

export interface IntAABB {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cy: number;
  cz: number;
}

export type MaterialFinish = 'MATTE' | 'SATIN' | 'METAL' | 'GLASS' | 'EMISSIVE';

export interface MaterialRamp {
  /** 1..255 (0 is reserved for empty). */
  id: number;
  /** Semantic key (e.g., 'bodyRed', 'glass', 'metal'). */
  name: string;
  finish: MaterialFinish;
  /** 4-tier hue-shifted palette indices: [deepShadow, shadow, midAlbedo, highlight]. */
  tiers: readonly [deepShadow: number, shadow: number, midAlbedo: number, highlight: number];
  /** Selective outline palette indices for lit vs shadowed edges. */
  outline: {
    readonly lit: number;
    readonly shadow: number;
  };
}

export interface MaterialPalette {
  name: string;
  /** Packed 0xRRGGBBAA master colors (index 0 reserved for transparent 0x00000000). */
  colors: Uint32Array;
  groundShadowIndex: number;
  backgroundIndex: number;
  ramps: Record<string, MaterialRamp>;
  rampsById: Array<MaterialRamp | undefined>;
}

/** Bitmask for per-voxel flags (`Uint8Array`). */
export const VOXEL_FLAG_NONE = 0;
export const VOXEL_FLAG_PROTECTED = 1 << 0;
export const VOXEL_FLAG_HARD_CREASE = 1 << 1;
export const VOXEL_FLAG_FACE_SNAP = 1 << 2;
export const VOXEL_FLAG_NORMAL_TRANSFERRED = 1 << 3;
export const VOXEL_FLAG_NO_OUTLINE = 1 << 4;

/** SurfaceIR face flag bit 0: exact cardinal / ortho-90 flat cap or face. */
export const SURFACE_FACE_FLAT = 1 << 0;

/** Physical outdoor SH1 + Oklab quantization constants. */
export interface PhysicalLightModel {
  readonly sun: number;
  readonly sky: number;
  readonly scatter: number;
  readonly ground: number;
  readonly thresholds: readonly [t1: number, t2: number, t3: number];
  readonly metalT3: number;
  readonly glassT3: number;
}

/** Sparse per-exposed-face SurfaceIR (`surface-v1`). */
export interface SurfaceIR {
  readonly encoding: 'surface-v1';
  readonly voxelFaceStart: Uint32Array;
  readonly voxelFaceMask: Uint8Array;
  readonly faceCount: number;
  readonly tCrossU8: Uint8Array;
  readonly geoN: Uint16Array;
  readonly shadeN: Uint16Array;
  readonly bentN: Uint16Array;
  readonly faceFlags: Uint8Array;
  readonly crossMatId: Uint8Array;
  readonly skyVisU8: Uint8Array;
  readonly crevVisU8: Uint8Array;
}

export interface SurfaceSample {
  slot: number;
  pCross: Vec3;
  geoN: Vec3;
  shadeN: Vec3;
  bentN: Vec3;
  isFlat: boolean;
  skyVis: number;
  crevVis: number;
  crossMatId: number;
}

export interface DeclaredCavity {
  name: string;
  region: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
  };
  minOpenFraction?: number;
  openingFace: Face;
}

export interface PartRecord {
  id: number;
  name: string;
  defaultMat: string;
  bounds: IntAABB;
  voxelCount: number;
}

export interface EnhancedVolumeIR {
  w: number;
  l: number;
  h: number;
  rotationCenter: readonly [number, number];
  gameplayAnchor?: Vec3;
  matId: Uint8Array;
  partId: Uint16Array;
  flags: Uint8Array;
  normals?: Uint16Array;
  normalEncoding?: 'oct16-v1';
  modelHash?: string;
  surface?: SurfaceIR;
  palette: MaterialPalette;
  parts: PartRecord[];
  cavities: DeclaredCavity[];
  packOffset?: readonly [number, number, number];
}

export type AuthoredVolumeIR = EnhancedVolumeIR & {
  normals: Uint16Array;
  normalEncoding: 'oct16-v1';
};

export interface CameraSpec {
  squash: number;
  lift: number;
}

export interface CameraBasis {
  readonly squash: number;
  readonly lift: number;
  readonly k: number;
  readonly R: Vec3;
  readonly D: Vec3;
  readonly V: Vec3;
  readonly rayDir: Vec3;
  readonly ex: Vec3;
  readonly ey: Vec3;
}

export interface RigidTransform {
  pos?: Vec3;
  yaw?: number;
  pitch?: number;
  roll?: number;
  scale?: number;
}

export interface RenderInstance {
  id: number;
  volume: AuthoredVolumeIR;
  transform?: RigidTransform;
  castsShadow?: boolean;
  receivesShadow?: boolean;
}

export interface RenderScene {
  instances: readonly RenderInstance[];
  lightDir?: Vec3;
  backgroundHex?: string;
  groundShadowHex?: string;
}

export interface RenderStyle {
  mode?: 'lit' | 'unlit' | 'partId' | 'normal' | 'shadow' | 'ao';
  sun?: 'off' | 'dda';
  shadowOrigin?: 'hit' | 'face-center';
  shadowCombine?: 'max' | 'cap1' | 'add';
  ao?: 'off' | 'corner';
  aoThreshold?: number;
  outlines?: boolean;
  interiorCrease?: 'off' | 'selout' | 'shadow';
  ridgeAccent?: boolean;
  sampling?: 'center' | 'material-rgss4';
  virtualGroundShadow?: boolean;
  opaqueBackground?: boolean;
  onlyPartId?: number;
}

export interface SceneGBuffer {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  paletteIdx: Uint8Array;
  zBuf: Float32Array;
  instanceBuf: Uint16Array;
  partBuf: Uint16Array;
  sceneRampBuf: Uint8Array;
  flagBuf: Uint8Array;
  worldNsBuf: Float32Array;
  worldNgBuf: Float32Array;
  localCellBuf: Int16Array;
  hitFaceBuf: Uint8Array;
  tierBuf: Uint8Array;
  shadowBuf: Uint8Array;
  aoSumBuf: Uint8Array;
  sliceBuf: Uint16Array;
  sceneColors: Uint32Array;
}

// ---------------------------------------------------------------------------
// SurfaceMeshIR v3 & 1x Pixel-Art Rasterizer Contracts
// ---------------------------------------------------------------------------

/** Bitmask for per-triangle / per-pixel mesh flags (`Uint8Array`). */
export const MESH_FLAG_NONE = 0;
export const MESH_FLAG_PLANAR = 1 << 0;
export const MESH_FLAG_SHARP_FACE = 1 << 1;
export const MESH_FLAG_NORMAL_TRANSFERRED = 1 << 2;
export const MESH_FLAG_NO_OUTLINE = 1 << 3;
export const MESH_FLAG_PROTECTED = 1 << 4;
/** Set on triangles whose material can vary across the triangle (`triMatId[t] === 0`). */
export const MESH_FLAG_VARYING_MAT = 1 << 5;
/** Optional flag for discrete voxel-proxy staircase faces (never set on continuous SDF meshes). */
export const MESH_FLAG_VOXEL_STAIR = 1 << 6;

/** Flat array-backed bounding volume hierarchy over all triangles in a `SurfaceMeshIR`. */
export interface FlatTriangleBVH {
  readonly nodeCount: number;
  readonly bounds: Float32Array;
  readonly leftOrTriStart: Int32Array;
  readonly rightOrTriCount: Int32Array;
  readonly triIndices: Uint32Array;
}

/** 4x4 row-major matrix container matching `sdf/nodes.ts`. */
export interface Mat4Ref {
  readonly m: readonly number[];
}

/** Compact local-space stamp record evaluated per fragment during rasterization. */
export interface MeshStampRecord {
  readonly partId: number;
  readonly face: Face;
  readonly originUV: Vec2;
  readonly rows: readonly string[];
  readonly legendIds: Readonly<Record<string, number>>;
  readonly protectedFlag: boolean;
  readonly localToAsset: Mat4Ref;
  readonly assetToLocal: Mat4Ref;
  readonly op: unknown;
  evalOwnerScalarAtLocal(lx: number, ly: number, lz: number): number;
}

/** Deterministic surface-hugging scatter patch (e.g. blossom clusters on canopy). */
export interface MeshScatterPatch {
  readonly partId: number;
  readonly center: Vec3;
  readonly radius: number;
  readonly normal: Vec3;
  readonly matId: number;
  readonly protectedFlag: boolean;
}

export interface MeshCompileDiagnostics {
  readonly compileMs: number;
  readonly extractMs: number;
  readonly normalsMs: number;
  readonly mergeMs: number;
  readonly bvhMs: number;
  readonly crevVisMs: number;
  readonly skyVisMs: number;
  readonly visibilityMs: number;
  readonly partCount: number;
  readonly coarseActiveCells: number;
  readonly fineSignChangeCells: number;
  readonly splitCells: number;
  readonly qefFallbacks: number;
  readonly qefClamped: number;
  readonly degenerateSkipped: number;
  readonly mergedQuads: number;
  readonly uniqueBakeKeys: number;
  readonly unmatchedHalfEdges: number;
  readonly badVertexNormalTris: number;
  readonly maxAbsSurfaceDist: number;
  readonly minTriAngleDeg: number;
  readonly varyingMatTriCount: number;
  readonly certifiedTriCount?: number;
  readonly certifyMs?: number;
  readonly totalBytes: number;
  readonly vertexBytes: number;
  readonly indexBytes: number;
  readonly bvhBytes: number;
  readonly sharpFaceCount: number;
  readonly planarFaceCount: number;
  readonly vertexCount: number;
  readonly rawTriCount: number;
  readonly triCount: number;
  readonly stampCount: number;
  readonly scatterPatchCount: number;
}

export interface MeshCompileOptions {
  /** Dual Contouring step size (default: 0.5). */
  cellStep?: number;
  /** Phase offset fraction of cellStep (default: 0.5). */
  phaseOffset?: number;
  /** Coarse active-cell distance band (default: 1.5). */
  coarseBand?: number;
  /** Relative singular-value truncation threshold for 3x3 QEF Jacobi (default: 0.1). */
  qefSvdTrunc?: number;
  /** Dihedral cosine threshold for tagging sharp edges/faces (default: cos(25 deg)). */
  sharpCosThreshold?: number;
  /** Maximum flat quad edge length when merging coplanar planar faces (default: 2.0). */
  maxFlatEdge?: number;
  /** Macro hemisphere sky visibility ray count (default: 12). */
  visRayCount?: number;
  /** Macro hemisphere sky visibility max distance (default: 6.0). */
  visRadius?: number;
  /** Macro hemisphere sky visibility near-field exclusion (default: 1.5). */
  visFadeStart?: number;
  /** Skip two-scale visibility bake (for ablations). */
  skipVisibilityBake?: boolean;
}

/**
 * Indexed crease-split SurfaceMeshIR in asset/grid space.
 */
export interface SurfaceMeshIR {
  readonly encoding: 'surfacemesh-v3';
  readonly w: number;
  readonly l: number;
  readonly h: number;
  readonly rotationCenter: readonly [number, number];
  readonly packOffset: readonly [number, number, number];
  readonly palette: MaterialPalette;
  /** Source SceneIR when compiled from continuous SDF. */
  readonly scene?: import('./sdf/nodes').SceneIR;
  readonly sourceVolume?: AuthoredVolumeIR;
  readonly vertexCount: number;
  readonly triCount: number;
  readonly indices: Uint32Array;
  readonly geometryVertexId: Uint32Array;
  readonly positions: Float32Array;
  readonly geoN: Float32Array;
  readonly shadeN: Float32Array;
  readonly bentN: Float32Array;
  readonly skyVis: Float32Array;
  readonly crevVis: Float32Array;
  readonly vAmb: Float32Array;
  readonly triPartId: Uint16Array;
  readonly triFlags: Uint8Array;
  readonly triGeoN: Float32Array;
  readonly triMatId: Uint8Array;
  readonly certifiedFragmentMat?: Uint16Array;
  readonly stamps: readonly MeshStampRecord[];
  readonly scatterPatches: readonly MeshScatterPatch[];
  readonly bvh: FlatTriangleBVH;
  readonly diagnostics: MeshCompileDiagnostics;
}

export interface MeshSceneInstance {
  readonly id: number;
  readonly mesh: SurfaceMeshIR;
  readonly transform?: RigidTransform;
  readonly castsShadow?: boolean;
  readonly receivesShadow?: boolean;
}

export interface MeshRenderScene {
  readonly instances: readonly MeshSceneInstance[];
  readonly lightDir?: Vec3;
  readonly backgroundHex?: string;
  readonly groundShadowHex?: string;
}

export interface MeshRenderStyle {
  sun?: 'off' | 'bvh';
  ao?: boolean;
  filterOrphanGroundShadow?: boolean;
  sunlitEdgeSeparation?: boolean;
  outlines?: boolean;
  virtualGroundShadow?: boolean;
  opaqueBackground?: boolean;
  backgroundHex?: string;
  onlyPartId?: number;
}

export interface MeshRenderOptions {
  width: number;
  height: number;
  camera?: CameraSpec;
  originX?: number;
  originY?: number;
  lightDir?: Vec3;
  yawDeg?: number;
  style?: MeshRenderStyle;
}

export interface MeshFrameCraftStats {
  orphanGroundShadowRemoved: number;
  edgeStepsUp: number;
  edgeStepsDown: number;
  outlinePixelsWritten: number;
  shadowedSurfacePixels: number;
  groundShadowPixels: number;
  occupiedPixels: number;
}

export interface SurfaceFrame {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  readonly paletteIdx: Uint8Array;
  readonly zBuf: Float32Array;
  readonly instanceBuf: Uint16Array;
  readonly partBuf: Uint16Array;
  readonly matBuf: Uint8Array;
  readonly sceneRampBuf: Uint8Array;
  readonly flagBuf: Uint8Array;
  readonly rawTierBuf: Uint8Array;
  readonly rawShadowBuf: Uint8Array;
  readonly perceptualLBuf: Float32Array;
  readonly tierBuf: Uint8Array;
  readonly shadowBuf: Uint8Array;
  readonly localPosBuf: Float32Array;
  readonly worldPosBuf: Float32Array;
  readonly worldGeoNBuf: Float32Array;
  readonly worldShadeNBuf: Float32Array;
  readonly worldNgBuf: Float32Array;
  readonly worldNsBuf: Float32Array;
  readonly aoSumBuf: Uint8Array;
  readonly localCellBuf: Int16Array;
  readonly hitFaceBuf: Uint8Array;
  readonly sliceBuf: Uint16Array;
  readonly patchBuf: Uint32Array;
  readonly vAmbBuf: Float32Array;
  readonly skyVisBuf: Float32Array;
  readonly crevVisBuf: Float32Array;
  readonly sdfEvalCount: number;
  readonly sceneColors: Uint32Array;
  readonly craftStats: MeshFrameCraftStats;
}

export interface PreparedMeshScene {
  readonly scene: MeshRenderScene;
  readonly instanceCount: number;
  readonly shadowCasterCount: number;
  readonly sceneColors: Uint32Array;
  readonly framingVol: {
    readonly w: number;
    readonly l: number;
    readonly h: number;
    readonly rotationCenter: readonly [number, number];
  };
}

export interface FrameWorkspace {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
  readonly paletteIdx: Uint8Array;
  readonly zBuf: Float32Array;
  readonly instanceBuf: Uint16Array;
  readonly partBuf: Uint16Array;
  readonly matBuf: Uint8Array;
  readonly sceneRampBuf: Uint8Array;
  readonly flagBuf: Uint8Array;
  readonly rawTierBuf: Uint8Array;
  readonly rawShadowBuf: Uint8Array;
  readonly perceptualLBuf: Float32Array;
  readonly tierBuf: Uint8Array;
  readonly shadowBuf: Uint8Array;
  readonly localPosBuf: Float32Array;
  readonly worldPosBuf: Float32Array;
  readonly worldGeoNBuf: Float32Array;
  readonly worldShadeNBuf: Float32Array;
  readonly aoSumBuf: Uint8Array;
  readonly localCellBuf: Int16Array;
  readonly hitFaceBuf: Uint8Array;
  readonly sliceBuf: Uint16Array;
  readonly patchBuf: Uint32Array;
  readonly instSlotBuf: Int16Array;
  readonly vAmbBuf: Float32Array;
  readonly skyVisBuf: Float32Array;
  readonly crevVisBuf: Float32Array;
  readonly bary0Buf: Float32Array;
  readonly bary1Buf: Float32Array;
  readonly edgeDelta: Int8Array;
  vScreenZ: Float32Array;
  vFixedX: Int32Array;
  vFixedY: Int32Array;
}

/** Shared Newton-step clamp for fragment-time SDF material evaluation. */
export function computeMatEvalEpsClamp(maxAbsSurfaceDist: number): number {
  return Math.max(0.05, Math.min(0.15, maxAbsSurfaceDist || 0.08));
}

export interface PixelInspectReport {
  readonly px: number;
  readonly py: number;
  readonly inBounds: boolean;
  readonly occupied: boolean;
  readonly instanceId: number;
  readonly partId: number;
  readonly triIdx: number;
  readonly matId: number;
  readonly sceneRampId: number;
  readonly flags: number;
  readonly rawTier: number;
  readonly tier: number;
  readonly rawShadow: number;
  readonly shadow: number;
  readonly perceptualL: number;
  readonly skyVis: number;
  readonly crevVis: number;
  readonly vAmb: number;
  readonly localPos: readonly [number, number, number] | null;
  readonly worldPos: readonly [number, number, number] | null;
  readonly worldGeoN: readonly [number, number, number] | null;
  readonly worldShadeN: readonly [number, number, number] | null;
  readonly rgbaHex: string;
}
