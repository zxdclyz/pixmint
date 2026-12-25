/**
 * Pre-compiles Playground scenes and standalone props into deduplicated
 * static `.pmesh.gz` assets + `manifest.json` for instant zero-compile startup.
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compileSurfaceMeshFromVolume,
  encodePmeshGzip,
  serializeMesh,
  type SurfaceMeshIR,
} from '../../../packages/core/src';
import { BUILTIN_PROPS, BUILTIN_SCENES } from '../../../scenes/registry';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(HERE, '..', 'public', 'meshes');

export interface ManifestMeshInfo {
  file: string;
  rawBytes: number;
  gzipBytes: number;
  triCount: number;
  vertexCount: number;
}

export interface ManifestPlacement {
  id: number;
  name: string;
  kind: 'sdf' | 'legacy';
  meshKey: string;
  pos: [number, number, number];
  yawOffset: number;
  scale?: number;
}

export interface ManifestSceneEntry {
  id: string;
  labelEn: string;
  labelZh: string;
  animated: boolean;
  bgHex: string;
  defaultWidth: number;
  defaultHeight: number;
  paletteColorCount: number;
  paletteRampCount: number;
  totalTris: number;
  uniqueTris: number;
  framingVol: {
    w: number;
    l: number;
    h: number;
    rotationCenter: [number, number];
  };
  placements: ManifestPlacement[];
}

export interface ManifestPropEntry {
  id: string;
  labelEn: string;
  labelZh: string;
  bgHex: string;
  meshKey: string;
}

export interface PlaygroundManifest {
  version: 1;
  generatedAt: string;
  meshes: Record<string, ManifestMeshInfo>;
  scenes: ManifestSceneEntry[];
  props: ManifestPropEntry[];
}

function rgbToHex(packed: number): string {
  const r = ((packed >>> 24) & 255).toString(16).padStart(2, '0');
  const g = ((packed >>> 16) & 255).toString(16).padStart(2, '0');
  const b = ((packed >>> 8) & 255).toString(16).padStart(2, '0');
  return `#${r}${g}${b}`;
}

async function main(): Promise<void> {
  const t0 = performance.now();
  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });

  const meshKeyByObj = new Map<SurfaceMeshIR, string>();
  const meshInfoByKey: Record<string, ManifestMeshInfo> = {};

  let totalRaw = 0;
  let totalGz = 0;

  async function ensureMesh(preferredKey: string, mesh: SurfaceMeshIR): Promise<string> {
    const existing = meshKeyByObj.get(mesh);
    if (existing) return existing;

    let key = preferredKey.replace(/[^a-zA-Z0-9_-]/g, '-');
    if (meshInfoByKey[key]) {
      let n = 2;
      while (meshInfoByKey[`${key}-${n}`]) n++;
      key = `${key}-${n}`;
    }

    const raw = serializeMesh(mesh);
    const gz = await encodePmeshGzip(mesh);
    const file = `${key}.pmesh.gz`;
    writeFileSync(resolve(OUT_DIR, file), gz);

    meshKeyByObj.set(mesh, key);
    meshInfoByKey[key] = {
      file,
      rawBytes: raw.byteLength,
      gzipBytes: gz.byteLength,
      triCount: mesh.triCount,
      vertexCount: mesh.vertexCount,
    };
    totalRaw += raw.byteLength;
    totalGz += gz.byteLength;
    console.log(
      `  mesh ${key.padEnd(28)} ${String(mesh.triCount).padStart(7)} tris | ${(raw.byteLength / 1024).toFixed(0).padStart(5)} KiB raw -> ${(gz.byteLength / 1024).toFixed(0).padStart(4)} KiB gz`,
    );
    return key;
  }

  const scenes: ManifestSceneEntry[] = [];
  for (const sEntry of BUILTIN_SCENES) {
    if (!sEntry.includeInPlayground) continue;
    const built = sEntry.build();
    const bgHex = built.prepared.scene.backgroundHex ?? '#1f2436';
    const placements: ManifestPlacement[] = [];
    let sceneGz = 0;
    const seen = new Set<string>();

    for (const base of built.bases) {
      const mKey = await ensureMesh(`${sEntry.id}__${base.name}`, base.mesh);
      if (!seen.has(mKey)) {
        seen.add(mKey);
        sceneGz += meshInfoByKey[mKey]!.gzipBytes;
      }
      placements.push({
        id: base.id,
        name: base.name,
        kind: base.kind,
        meshKey: mKey,
        pos: [base.pos[0], base.pos[1], base.pos[2]],
        yawOffset: base.yawOffset,
        ...(base.scale !== undefined ? { scale: base.scale } : {}),
      });
    }
    const fv = built.prepared.framingVol;
    scenes.push({
      id: sEntry.id,
      labelEn: sEntry.labelEn,
      labelZh: sEntry.labelZh,
      animated: sEntry.animated,
      bgHex,
      defaultWidth: built.defaultWidth,
      defaultHeight: built.defaultHeight,
      paletteColorCount: built.paletteColorCount,
      paletteRampCount: built.paletteRampCount,
      totalTris: built.totalTris,
      uniqueTris: built.uniqueTris,
      framingVol: {
        w: fv.w,
        l: fv.l,
        h: fv.h,
        rotationCenter: [fv.rotationCenter[0], fv.rotationCenter[1]],
      },
      placements,
    });
    console.log(`scene ${sEntry.id.padEnd(20)} gz total = ${(sceneGz / 1024).toFixed(0)} KiB (${seen.size} unique meshes)`);
  }

  const props: ManifestPropEntry[] = [];
  for (const pEntry of BUILTIN_PROPS) {
    const mesh = compileSurfaceMeshFromVolume(pEntry.build());
    const mKey = await ensureMesh(`prop__${pEntry.id}`, mesh);
    const bgPacked = mesh.palette.colors[mesh.palette.backgroundIndex] ?? 0x1f2436ff;
    props.push({
      id: pEntry.id,
      labelEn: pEntry.labelEn,
      labelZh: pEntry.labelZh,
      bgHex: pEntry.bgHex || rgbToHex(bgPacked),
      meshKey: mKey,
    });
  }

  const manifest: PlaygroundManifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    meshes: meshInfoByKey,
    scenes,
    props,
  };
  writeFileSync(resolve(OUT_DIR, 'manifest.json'), JSON.stringify(manifest));

  const elapsed = ((performance.now() - t0) / 1000).toFixed(2);
  console.log(
    `\nBaked ${Object.keys(meshInfoByKey).length} unique meshes (${scenes.length} scenes, ${props.length} props) in ${elapsed}s: ${(totalRaw / 1024 / 1024).toFixed(2)} MiB raw -> ${(totalGz / 1024 / 1024).toFixed(2)} MiB gz.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
