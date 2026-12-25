/**
 * Zero-dependency binary `.pmesh` (+ gzip) codec for `SurfaceMeshIR`.
 *
 * Layout (little-endian):
 *   Bytes 0..3:   ASCII magic 'PMSH' (0x48534d50)
 *   Bytes 4..7:   version = 1 (Uint32)
 *   Bytes 8..11:  jsonByteLength (Uint32)
 *   Bytes 12..15: flags = 0 (Uint32)
 *   Bytes 16..:   UTF-8 JSON header, zero-padded to 4-byte boundary
 *   Payload:      4-byte-aligned TypedArray slices in fixed order
 *
 * Universal: uses only standard TypedArrays, TextEncoder/TextDecoder, and
 * Web Streams CompressionStream/DecompressionStream (Node 20+ and browsers).
 */

import { meshNeedsEvaluator } from '../raster/raster-cpu';
import type { SceneIR } from '../sdf/nodes';
import type {
  FlatTriangleBVH,
  MaterialPalette,
  MeshCompileDiagnostics,
  MeshScatterPatch,
  SurfaceMeshIR,
} from '../types';
import { buildMeshStampsFromScene } from './compiler';

const PMESH_MAGIC = 0x48534d50; // 'PMSH' little-endian
const PMESH_VERSION = 1;

function align4(n: number): number {
  return (n + 3) & ~3;
}

interface SerializedPalette {
  name: string;
  colors: number[];
  groundShadowIndex: number;
  backgroundIndex: number;
  ramps: MaterialPalette['ramps'];
}

interface PmeshHeader {
  encoding: 'surfacemesh-v3';
  w: number;
  l: number;
  h: number;
  rotationCenter: [number, number];
  packOffset: [number, number, number];
  palette: SerializedPalette;
  vertexCount: number;
  triCount: number;
  bvhNodeCount: number;
  hasCertifiedFragmentMat: boolean;
  scatterPatches: MeshScatterPatch[];
  diagnostics: MeshCompileDiagnostics;
  embeddedScene?: SceneIR;
}

function serializePalette(palette: MaterialPalette): SerializedPalette {
  return {
    name: palette.name,
    colors: Array.from(palette.colors),
    groundShadowIndex: palette.groundShadowIndex,
    backgroundIndex: palette.backgroundIndex,
    ramps: palette.ramps,
  };
}

function deserializePalette(sp: SerializedPalette): MaterialPalette {
  const colors = Uint32Array.from(sp.colors);
  const rampsById: MaterialPalette['rampsById'] = [];
  for (const ramp of Object.values(sp.ramps)) {
    rampsById[ramp.id] = ramp;
  }
  return {
    name: sp.name,
    colors,
    groundShadowIndex: sp.groundShadowIndex,
    backgroundIndex: sp.backgroundIndex,
    ramps: sp.ramps,
    rampsById,
  };
}

export interface SerializeMeshOptions {
  /**
   * Whether to embed `mesh.scene` inside the `.pmesh` header.
   * Defaults to `true` when the mesh has uncertified varying-material triangles
   * or exact per-fragment stamps, and `false` otherwise.
   */
  embedScene?: boolean;
}

/** Serialize a `SurfaceMeshIR` into a deterministic little-endian `.pmesh` Uint8Array. */
export function serializeMesh(mesh: SurfaceMeshIR, opts?: SerializeMeshOptions): Uint8Array {
  const needsScene = meshNeedsEvaluator(mesh) || mesh.stamps.length > 0;
  const embedScene = opts?.embedScene ?? needsScene;

  if (embedScene && mesh.scene === undefined && needsScene) {
    throw new Error(
      'serializeMesh: mesh requires SceneIR for uncertified varying materials or stamps, but mesh.scene is missing.',
    );
  }

  const header: PmeshHeader = {
    encoding: mesh.encoding,
    w: mesh.w,
    l: mesh.l,
    h: mesh.h,
    rotationCenter: [mesh.rotationCenter[0], mesh.rotationCenter[1]],
    packOffset: [mesh.packOffset[0], mesh.packOffset[1], mesh.packOffset[2]],
    palette: serializePalette(mesh.palette),
    vertexCount: mesh.vertexCount,
    triCount: mesh.triCount,
    bvhNodeCount: mesh.bvh.nodeCount,
    hasCertifiedFragmentMat: mesh.certifiedFragmentMat !== undefined,
    scatterPatches: mesh.scatterPatches.map((p) => ({
      partId: p.partId,
      center: [p.center[0], p.center[1], p.center[2]],
      radius: p.radius,
      normal: [p.normal[0], p.normal[1], p.normal[2]],
      matId: p.matId,
      protectedFlag: p.protectedFlag,
    })),
    diagnostics: mesh.diagnostics,
    ...(embedScene && mesh.scene !== undefined ? { embeddedScene: mesh.scene } : {}),
  };

  const encoder = new TextEncoder();
  const jsonBytes = encoder.encode(JSON.stringify(header));
  const jsonPaddedLen = align4(jsonBytes.byteLength);

  const slices: ArrayBufferView[] = [
    mesh.indices,
    mesh.geometryVertexId,
    mesh.positions,
    mesh.geoN,
    mesh.shadeN,
    mesh.bentN,
    mesh.skyVis,
    mesh.crevVis,
    mesh.vAmb,
    mesh.triGeoN,
    mesh.bvh.bounds,
    mesh.bvh.leftOrTriStart,
    mesh.bvh.rightOrTriCount,
    mesh.bvh.triIndices,
    mesh.triPartId,
    ...(mesh.certifiedFragmentMat !== undefined ? [mesh.certifiedFragmentMat] : []),
    mesh.triFlags,
    mesh.triMatId,
  ];

  let payloadBytes = 0;
  for (const s of slices) payloadBytes += align4(s.byteLength);

  const totalBytes = 16 + jsonPaddedLen + payloadBytes;
  const out = new Uint8Array(totalBytes);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  dv.setUint32(0, PMESH_MAGIC, true);
  dv.setUint32(4, PMESH_VERSION, true);
  dv.setUint32(8, jsonBytes.byteLength, true);
  dv.setUint32(12, 0, true);

  out.set(jsonBytes, 16);
  let cursor = 16 + jsonPaddedLen;
  for (const s of slices) {
    const view = new Uint8Array(s.buffer, s.byteOffset, s.byteLength);
    out.set(view, cursor);
    cursor += align4(s.byteLength);
  }
  return out;
}

/** Deserialize a `.pmesh` Uint8Array back into an immutable `SurfaceMeshIR`. */
export function deserializeMesh(bytes: Uint8Array, externalScene?: SceneIR): SurfaceMeshIR {
  if (bytes.byteLength < 16) {
    throw new Error(`deserializeMesh: buffer too small (${bytes.byteLength} bytes).`);
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = dv.getUint32(0, true);
  if (magic !== PMESH_MAGIC) {
    throw new Error(`deserializeMesh: invalid magic 0x${magic.toString(16)} (expected 'PMSH').`);
  }
  const version = dv.getUint32(4, true);
  if (version !== PMESH_VERSION) {
    throw new Error(`deserializeMesh: unsupported version ${version} (expected ${PMESH_VERSION}).`);
  }
  const jsonLen = dv.getUint32(8, true);
  const jsonPaddedLen = align4(jsonLen);
  if (16 + jsonPaddedLen > bytes.byteLength) {
    throw new Error('deserializeMesh: truncated JSON header.');
  }

  const decoder = new TextDecoder();
  const header = JSON.parse(decoder.decode(bytes.subarray(16, 16 + jsonLen))) as PmeshHeader;
  const vc = header.vertexCount;
  const tc = header.triCount;
  const nc = header.bvhNodeCount;

  let cursor = 16 + jsonPaddedLen;
  const readBytes = (len: number): ArrayBuffer => {
    const padded = align4(len);
    if (cursor + padded > bytes.byteLength) {
      throw new Error(`deserializeMesh: truncated payload at offset ${cursor} (need ${padded} bytes).`);
    }
    const copy = bytes.slice(cursor, cursor + len);
    cursor += padded;
    return copy.buffer;
  };

  const indices = new Uint32Array(readBytes(tc * 3 * 4));
  const geometryVertexId = new Uint32Array(readBytes(vc * 4));
  const positions = new Float32Array(readBytes(vc * 3 * 4));
  const geoN = new Float32Array(readBytes(vc * 3 * 4));
  const shadeN = new Float32Array(readBytes(vc * 3 * 4));
  const bentN = new Float32Array(readBytes(vc * 3 * 4));
  const skyVis = new Float32Array(readBytes(vc * 4));
  const crevVis = new Float32Array(readBytes(vc * 4));
  const vAmb = new Float32Array(readBytes(vc * 4));
  const triGeoN = new Float32Array(readBytes(tc * 3 * 4));
  const bvhBounds = new Float32Array(readBytes(nc * 6 * 4));
  const bvhLeft = new Int32Array(readBytes(nc * 4));
  const bvhRight = new Int32Array(readBytes(nc * 4));
  const bvhTriIdx = new Uint32Array(readBytes(tc * 4));
  const triPartId = new Uint16Array(readBytes(tc * 2));
  const certifiedFragmentMat = header.hasCertifiedFragmentMat
    ? new Uint16Array(readBytes(tc * 2))
    : undefined;
  const triFlags = new Uint8Array(readBytes(tc));
  const triMatId = new Uint8Array(readBytes(tc));

  const scene = externalScene ?? header.embeddedScene;
  const stamps = scene ? buildMeshStampsFromScene(scene, header.packOffset) : [];
  const bvh: FlatTriangleBVH = {
    nodeCount: nc,
    bounds: bvhBounds,
    leftOrTriStart: bvhLeft,
    rightOrTriCount: bvhRight,
    triIndices: bvhTriIdx,
  };

  const mesh: SurfaceMeshIR = {
    encoding: header.encoding,
    w: header.w,
    l: header.l,
    h: header.h,
    rotationCenter: header.rotationCenter,
    packOffset: header.packOffset,
    palette: deserializePalette(header.palette),
    ...(scene !== undefined ? { scene } : {}),
    vertexCount: vc,
    triCount: tc,
    indices,
    geometryVertexId,
    positions,
    geoN,
    shadeN,
    bentN,
    skyVis,
    crevVis,
    vAmb,
    triPartId,
    triFlags,
    triGeoN,
    triMatId,
    ...(certifiedFragmentMat !== undefined ? { certifiedFragmentMat } : {}),
    stamps,
    scatterPatches: header.scatterPatches,
    bvh,
    diagnostics: header.diagnostics,
  };

  if (meshNeedsEvaluator(mesh) && mesh.scene === undefined) {
    throw new Error(
      'deserializeMesh: mesh has uncertified varying-material triangles and requires a SceneIR (pass externalScene or serialize with embedScene: true).',
    );
  }
  return mesh;
}

async function pipeStream(
  input: Uint8Array,
  transform: CompressionStream | DecompressionStream,
): Promise<Uint8Array> {
  const writer = transform.writable.getWriter();
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  const writePromise = writer.write(copy).then(() => writer.close());

  const reader = transform.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  await writePromise;

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/** Encode a `SurfaceMeshIR` into gzip-compressed `.pmesh.gz` bytes (browser + Node 20+). */
export async function encodePmeshGzip(
  mesh: SurfaceMeshIR,
  opts?: SerializeMeshOptions,
): Promise<Uint8Array> {
  const raw = serializeMesh(mesh, opts);
  return pipeStream(raw, new CompressionStream('gzip'));
}

/** Decode gzip-compressed `.pmesh.gz` bytes back into a `SurfaceMeshIR` (browser + Node 20+). */
export async function decodePmeshGzip(
  gzBytes: Uint8Array,
  externalScene?: SceneIR,
): Promise<SurfaceMeshIR> {
  const raw = await pipeStream(gzBytes, new DecompressionStream('gzip'));
  return deserializeMesh(raw, externalScene);
}
