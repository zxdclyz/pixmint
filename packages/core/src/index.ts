/**
 * @pixmint/core — Zero-dependency 3D SDF to true 1× pixel-art engine.
 * Universal: runs identically in Node 20+ and modern browsers (zero WebGL).
 */

export * from './types';
export {
  packRgba,
  unpackRgba,
  hexToRgba,
  createMaterialPalette,
  TRUCK_PALETTE,
  COTTAGE_PALETTE,
  POTION_CART_PALETTE,
} from './palette';
export { encodeOct16, decodeOct16Into } from './oct16';

// Continuous SDF/CSG authoring & compilation
export {
  sdf,
  createSceneBuilder,
  mulMat4,
  invRigidMat4,
  transformPoint,
  identityMat4,
  socketToMat4,
  transformAABB,
  validateSocketGraphAcyclic,
  type AABB3,
  type BlendMode,
  type CarveOpIR,
  type LoftSection,
  type Mat4,
  type MaterialField,
  type MateSpec,
  type PartHandle,
  type PartTemplate,
  type PlaceOpts,
  type PlacedPartIR,
  type ScatterOp,
  type SceneBuilder,
  type SceneIR,
  type SdfNode,
  type Socket,
  type StampOp,
} from './sdf/nodes';
export {
  compileScene,
  createSceneEvaluator,
  lastCompiledSceneByVolume,
  type PartWorldEval,
  type SceneEvaluator,
} from './sdf/compiler';

// Sharp-feature manifold Dual Contouring mesh compiler & binary codec
export {
  compileAsset,
  compileSurfaceMesh,
  compileSurfaceMeshFromVolume,
  buildMeshStampsFromScene,
  buildFlatBVH,
  intersectBVHAny,
  intersectBVHClosest,
  computeUnmatchedHalfEdges,
  minTriAngleDeg,
  getTriangleGeoN,
  bakeTwoScaleMeshVisibility,
  CREV_R,
  H_90_MESH_REF,
  CREV_MERGE_TOL,
  SKY_TMIN_DEFAULT,
  SKY_R_DEFAULT,
  type BVHHit,
  type CompileSceneMeshParams,
  type TwoScaleVisibilityOptions,
  type TwoScaleVisibilityResult,
} from './mesh/compiler';
export {
  serializeMesh,
  deserializeMesh,
  encodePmeshGzip,
  decodePmeshGzip,
  type SerializeMeshOptions,
} from './mesh/pmesh';

// Deterministic 1× orthographic CPU rasterizer, camera & SH1+Oklab lighting
export {
  DEFAULT_CAMERA,
  DEFAULT_LIGHT_DIR,
  clamp,
  normalizeVec3,
  orthoCamera,
  buildCameraBasis,
  buildInstanceMatrix,
  transformDirLocalToWorld,
  transformDirWorldToLocalUnit,
  localToWorldPoint,
  worldToLocalPoint,
  computeDefaultOrigin,
  recommendFrameSize,
  upscaleNearest,
  type InstanceMatrix,
  type FramingOptions,
} from './raster/camera';
export {
  LIGHTING_ENV_V1,
  shadeSurfacePixel,
  type ShadeSurfacePixelInput,
  type ShadeSurfacePixelResult,
} from './raster/lighting';
export {
  buildScenePalette,
  type ScenePalette,
} from './raster/palette-scene';
export {
  createFrameWorkspace,
  prepareScene,
  renderPreparedSceneCPU,
  renderMeshSceneCPU,
  meshNeedsEvaluator,
  inspectMeshPixel,
} from './raster/raster-cpu';

// Continuous SDF ground-truth oracle
export {
  createSdfOracle,
  traceOracleRay,
  probeOraclePixel,
  isOracleShadowed,
  renderOracleFrame,
  type SdfOracleHandle,
  type OracleHit,
  type OracleMiss,
  type OracleTraceResult,
  type OracleFrame,
  type OracleRenderOptions,
} from './oracle/sdf-oracle';

// PNG & same-source 8-direction sprite export
export { encodePng, decodePng } from './export/png';
export {
  SPRITE_YAWS_DEG,
  exportTransparentSpriteStrip8,
  auditTransparentSpriteSheet,
  upscaleNearestRgba,
  type SpriteStripMeta,
  type SpriteStripExport,
  type SpriteAuditResult,
} from './export/sprite-export';
