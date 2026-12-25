#!/usr/bin/env tsx
/**
 * Pixmint CLI — list / audit / export-sprite / bake / preview
 *
 * Usage:
 *   pixmint list
 *   pixmint audit <name-or-path>
 *   pixmint export-sprite <name-or-path> [--out <dir>] [--scale 4]
 *   pixmint bake <name-or-path> --out <file.pmesh.gz>
 *   pixmint preview
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  auditTransparentSpriteSheet,
  compileAsset,
  compileSurfaceMeshFromVolume,
  encodePng,
  encodePmeshGzip,
  exportTransparentSpriteStrip8,
  serializeMesh,
  upscaleNearestRgba,
  type AuthoredVolumeIR,
  type SceneIR,
  type SurfaceMeshIR,
} from '../../core/src';
import { BUILTIN_PROPS, BUILTIN_SCENES, findProp } from '../../../scenes/registry';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..', '..');

function isSceneIR(val: unknown): val is SceneIR {
  return typeof val === 'object' && val !== null && 'parts' in val && 'palette' in val && !('matId' in val);
}

function isVolumeIR(val: unknown): val is AuthoredVolumeIR {
  return typeof val === 'object' && val !== null && 'matId' in val && 'normals' in val;
}

async function loadTargetMesh(target: string): Promise<{ name: string; mesh: SurfaceMeshIR; compileMs: number }> {
  const builtin = findProp(target);
  if (builtin) {
    const t0 = performance.now();
    const vol = builtin.build();
    const mesh = compileSurfaceMeshFromVolume(vol);
    return { name: builtin.id, mesh, compileMs: performance.now() - t0 };
  }

  const filePath = resolve(process.cwd(), target);
  if (!existsSync(filePath)) {
    throw new Error(`Unknown built-in prop "${target}" and file not found: ${filePath}`);
  }
  const mod = (await import(pathToFileURL(filePath).href)) as {
    buildAsset?: () => SceneIR | AuthoredVolumeIR;
    default?: () => SceneIR | AuthoredVolumeIR;
  };
  const fn = mod.buildAsset ?? mod.default;
  if (typeof fn !== 'function') {
    throw new Error(`Module ${filePath} must export buildAsset() or default() returning SceneIR or AuthoredVolumeIR.`);
  }
  const t0 = performance.now();
  const produced = fn();
  let mesh: SurfaceMeshIR;
  if (isVolumeIR(produced)) {
    mesh = compileSurfaceMeshFromVolume(produced);
  } else if (isSceneIR(produced)) {
    mesh = compileAsset(produced);
  } else {
    throw new Error(`buildAsset() in ${filePath} must return SceneIR or AuthoredVolumeIR.`);
  }
  const name = basename(filePath).replace(/\.(ts|js|mjs|cjs)$/, '');
  return { name, mesh, compileMs: performance.now() - t0 };
}

function parseFlag(args: readonly string[], flag: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && i + 1 < args.length) return args[i + 1];
    if (args[i]!.startsWith(`${flag}=`)) return args[i]!.slice(flag.length + 1);
  }
  return undefined;
}

function cmdList(): void {
  console.log('Starter & Standalone Props:');
  for (const p of BUILTIN_PROPS) {
    console.log(`  - ${p.id.padEnd(22)} ${p.labelEn}`);
  }
  console.log('\nFlagship Scenes:');
  for (const s of BUILTIN_SCENES) {
    const tag = s.animated ? 'animated' : 'static';
    console.log(`  - ${s.id.padEnd(22)} ${s.labelEn} (${tag})`);
  }
}

async function cmdAudit(target: string): Promise<void> {
  const { name, mesh, compileMs } = await loadTargetMesh(target);
  const strip = exportTransparentSpriteStrip8(name, mesh);
  const audit1x = auditTransparentSpriteSheet(strip.rgba1x, strip.width1x, strip.height1x, strip.sceneColors, 8);
  const d = mesh.diagnostics;

  const summary = {
    name,
    compileMs: Number(compileMs.toFixed(1)),
    vertexCount: mesh.vertexCount,
    triCount: mesh.triCount,
    unmatchedHalfEdges: d.unmatchedHalfEdges,
    badVertexNormalTris: d.badVertexNormalTris,
    varyingMatTriCount: d.varyingMatTriCount,
    certifiedTriCount: d.certifiedTriCount ?? 0,
    maxAbsSurfaceDist: Number(d.maxAbsSurfaceDist.toFixed(5)),
    paletteColorCount: strip.meta.paletteColorCount,
    sprite8: {
      frameSize: `${strip.meta.frameWidth}x${strip.meta.frameHeight}`,
      ...audit1x,
    },
  };
  console.log(JSON.stringify(summary, null, 2));

  const failed =
    d.unmatchedHalfEdges !== 0 ||
    d.badVertexNormalTris !== 0 ||
    audit1x.semiAlphaCount !== 0 ||
    audit1x.offPaletteCount !== 0 ||
    audit1x.clippedFrames !== 0;

  if (failed) {
    console.error('\nAUDIT FAILED: one or more topology/purity gates violated.');
    process.exitCode = 1;
  } else {
    console.log('\nAUDIT PASSED.');
  }
}

async function cmdExportSprite(target: string, args: readonly string[]): Promise<void> {
  const outDir = resolve(process.cwd(), parseFlag(args, '--out') ?? './out');
  const scaleRaw = Number(parseFlag(args, '--scale') ?? '4');
  if (!Number.isInteger(scaleRaw) || scaleRaw < 1 || scaleRaw > 16) {
    throw new Error(`Invalid --scale value: ${scaleRaw} (expected integer 1..16).`);
  }

  const { name, mesh } = await loadTargetMesh(target);
  const strip = exportTransparentSpriteStrip8(name, mesh);
  const audit1x = auditTransparentSpriteSheet(strip.rgba1x, strip.width1x, strip.height1x, strip.sceneColors, 8);
  const scaled = upscaleNearestRgba(strip.rgba1x, strip.width1x, strip.height1x, scaleRaw);

  mkdirSync(outDir, { recursive: true });
  const p1 = resolve(outDir, `${name}_strip_1x.png`);
  const pS = resolve(outDir, `${name}_strip_${scaleRaw}x.png`);
  const pMeta = resolve(outDir, `${name}_strip.json`);

  writeFileSync(p1, encodePng(strip.width1x, strip.height1x, strip.rgba1x));
  writeFileSync(pS, encodePng(scaled.width, scaled.height, scaled.rgba));
  writeFileSync(
    pMeta,
    JSON.stringify({ ...strip.meta, scale: scaleRaw, audit: audit1x }, null, 2),
  );

  console.log(`Exported ${name}:`);
  console.log(`  1x PNG : ${p1} (${strip.width1x}x${strip.height1x})`);
  console.log(`  ${scaleRaw}x PNG : ${pS} (${scaled.width}x${scaled.height})`);
  console.log(`  JSON   : ${pMeta}`);
  console.log(`  Audit  : semiAlpha=${audit1x.semiAlphaCount}, offPalette=${audit1x.offPaletteCount}, clipped=${audit1x.clippedFrames}`);

  if (audit1x.semiAlphaCount !== 0 || audit1x.offPaletteCount !== 0 || audit1x.clippedFrames !== 0) {
    process.exitCode = 1;
  }
}

async function cmdBake(target: string, args: readonly string[]): Promise<void> {
  const outPathArg = parseFlag(args, '--out');
  if (!outPathArg) {
    throw new Error('Missing required --out <file.pmesh.gz> argument.');
  }
  const outPath = resolve(process.cwd(), outPathArg);
  const { name, mesh, compileMs } = await loadTargetMesh(target);
  const raw = serializeMesh(mesh);
  const gz = await encodePmeshGzip(mesh);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, gz);
  console.log(
    `Baked ${name} in ${compileMs.toFixed(1)} ms -> ${outPath} (raw ${(raw.byteLength / 1024).toFixed(1)} KiB, gzip ${(gz.byteLength / 1024).toFixed(1)} KiB)`,
  );
}

function cmdPreview(): void {
  const child = spawn('npm', ['--workspace', '@pixmint/playground', 'run', 'dev'], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });
  child.on('exit', (code) => {
    process.exitCode = code ?? 0;
  });
}

function printHelp(): void {
  console.log(`Pixmint CLI — 3D SDF to True 1x Pixel Art

Commands:
  list                                            List built-in props and scenes
  audit <name-or-path>                            Compile & verify topology + palette/alpha purity
  export-sprite <name-or-path> [--out dir] [--scale 4]  Export 8-direction transparent sprite strip
  bake <name-or-path> --out <file.pmesh.gz>       Pre-compile asset to gzipped .pmesh.gz
  preview                                         Launch local Playground dev server`);
}

async function main(): Promise<void> {
  const [, , cmd, ...rest] = process.argv;
  if (!cmd || cmd === '-h' || cmd === '--help' || cmd === 'help') {
    printHelp();
    return;
  }
  if (cmd === 'list') {
    cmdList();
    return;
  }
  if (cmd === 'preview') {
    cmdPreview();
    return;
  }
  const target = rest[0];
  if (!target || target.startsWith('-')) {
    throw new Error(`Command "${cmd}" requires a built-in prop name or module path.`);
  }
  if (cmd === 'audit') {
    await cmdAudit(target);
    return;
  }
  if (cmd === 'export-sprite') {
    await cmdExportSprite(target, rest.slice(1));
    return;
  }
  if (cmd === 'bake') {
    await cmdBake(target, rest.slice(1));
    return;
  }
  throw new Error(`Unknown command "${cmd}". Run "pixmint help" for usage.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
