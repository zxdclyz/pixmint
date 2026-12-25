/**
 * Probe 02 Component 1 — Fast Deterministic 2-Pass Pure-TS SDF/CSG Compiler
 *
 * Council #1 Architectural Lock:
 * - Pass 1: Coarse 8x8x8 tile conservative pruning (exact vs non-exact capability-gated)
 *   + zero-allocation flat typed scratch evaluation for occupancy (matId) & partId.
 * - Pass 2: Exposed surface shell only (26-exposed for oct16 normals/flags, 6-exposed for
 *   2x2x2 categorical stripe mode-vote & deterministic mulberry32 scatter).
 * - Pruned vs bruteForce: true must produce 100% bit-identical matId, partId, flags, normals.
 * - Raw (unnormalized) gradients carried through CSG; normalized only at terminal packing.
 */

import { encodeOct16 } from '../oct16';
import type {
  AuthoredVolumeIR,
  Axis,
  MaterialPalette,
  PartRecord,
  Vec2,
  Vec3,
} from '../types';
import {
  VOXEL_FLAG_FACE_SNAP,
  VOXEL_FLAG_NO_OUTLINE,
  VOXEL_FLAG_NORMAL_TRANSFERRED,
  VOXEL_FLAG_PROTECTED,
} from '../types';
import { bakeSurfaceIRFromEvaluator } from './surface';
import type {
  AABB3,
  BlendMode,
  LoftSection,
  Mat4,
  MaterialField,
  PlacedPartIR,
  ScatterOp,
  SceneIR,
  SdfNode,
  StampOp,
} from './nodes';
import {
  identityMat4,
  invRigidMat4,
  makeTransformMatrix,
  mulMat4,
  transformAABB,
  validateSocketGraphAcyclic,
} from './nodes';

const COMPILER_VERSION = 'sdf-compiler-v1';
const INV_SQRT2 = Math.SQRT1_2;
const INV_SQRT3 = 1 / Math.sqrt(3);
const TILE_SIZE = 8;
/**
 * Strict interior occupancy: a voxel is solid iff its center sits at least 1e-4
 * inside the SDF. Tangency (d === 0) has zero contact volume and must stay empty;
 * the same threshold absorbs ±1e-17 IEEE-754 flips on authored faces.
 */
const OCCUPANCY_EPS = -1e-4;
/** Paint-mask inclusion: slightly outside the surface so flush integer faces still hit. */
const INLAY_MASK_EPS = 1e-4;

// ---------------------------------------------------------------------------
// Scratch Evaluation Result (reused across all voxel evaluations, 0 allocs)
// ---------------------------------------------------------------------------

export interface EvalResult {
  d: number;
  gx: number;
  gy: number;
  gz: number;
  mat: number;
  flags: number;
  /** True when winning surface is an axis-aligned flat plane (eligible for FACE_SNAP). */
  planar: boolean;
  /** Intrinsic chart coordinates from winning primitive. */
  u: number;
  v: number;
  theta: number;
  /** Set when material came from a spatially varying stripes field (triggers 2x2x2 vote). */
  varyingMat: boolean;
  /** Set when node is inside an active smin blend (clears FACE_SNAP). */
  inSmin: boolean;
  /** Set when node applied normalTransfer (clears FACE_SNAP, sets NORMAL_TRANSFERRED). */
  normalTransferred: boolean;
  /** Optional scatter ops accumulated during compile. */
  hasPaintField: boolean;
}

function createEvalResult(): EvalResult {
  return {
    d: Infinity,
    gx: 0,
    gy: 0,
    gz: 1,
    mat: 0,
    flags: 0,
    planar: false,
    u: 0,
    v: 0,
    theta: 0,
    varyingMat: false,
    inSmin: false,
    normalTransferred: false,
    hasPaintField: false,
  };
}

// ---------------------------------------------------------------------------
// Compiled Flat Node Representation (precomputed inverse mats, arc-lengths, mat IDs)
// ---------------------------------------------------------------------------

interface Poly2DCompiled {
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly cumLen: Float64Array;
  readonly edgeLen: Float64Array;
  readonly edgeOrtho: Uint8Array;
  readonly totalLen: number;
  readonly count: number;
  readonly windingSign: number; // +1 for CCW, -1 for CW
}

function compilePoly2D(pts: readonly Vec2[]): Poly2DCompiled {
  const n = pts.length;
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const cumLen = new Float64Array(n);
  const edgeLen = new Float64Array(n);
  const edgeOrtho = new Uint8Array(n);
  let area = 0;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % n]!;
    xs[i] = p[0];
    ys[i] = p[1];
    area += p[0] * q[1] - q[0] * p[1];
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const len = Math.hypot(dx, dy);
    cumLen[i] = total;
    edgeLen[i] = len;
    if (len > 1e-12) {
      const ex = Math.abs(dx) / len;
      const ey = Math.abs(dy) / len;
      edgeOrtho[i] = ex < 1e-6 || ey < 1e-6 ? 1 : 0;
    }
    total += len;
  }
  return {
    xs,
    ys,
    cumLen,
    edgeLen,
    edgeOrtho,
    totalLen: total,
    count: n,
    windingSign: area >= 0 ? 1 : -1,
  };
}

interface RefCurveCompiled {
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly cumLen: Float64Array;
  readonly count: number;
}

function compileRefCurve(pts: readonly Vec2[]): RefCurveCompiled {
  const n = pts.length;
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const cumLen = new Float64Array(n);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i]!;
    xs[i] = p[0];
    ys[i] = p[1];
    cumLen[i] = total;
    if (i + 1 < n) {
      const q = pts[i + 1]!;
      total += Math.hypot(q[0] - p[0], q[1] - p[1]);
    }
  }
  return { xs, ys, cumLen, count: n };
}

interface CompiledBlend {
  readonly kind: 0 | 1 | 2; // 0=hard, 1=smooth, 2=chamfer
  readonly k: number;
}

function compileBlend(b: BlendMode): CompiledBlend {
  if (b === 'hard') return { kind: 0, k: 0 };
  if ('smooth' in b) return { kind: 1, k: b.smooth };
  return { kind: 2, k: b.chamfer };
}

type CompiledLoftShape =
  | { readonly kind: 'rect'; readonly hw: number; readonly hh: number; readonly r: number }
  | { readonly kind: 'ellipse'; readonly rx: number; readonly ry: number; readonly minR: number }
  | { readonly kind: 'poly'; readonly poly: Poly2DCompiled };

interface CompiledLoftSection {
  readonly pos: number;
  readonly shape: CompiledLoftShape;
}

type CompiledMatField =
  | { readonly kind: 'solid'; readonly matId: number }
  | {
      readonly kind: 'stripes';
      readonly coord: 0 | 1 | 2 | 3 | 4 | 5; // u,v,theta,x,y,z
      readonly matIds: Uint8Array;
      readonly widths: Float64Array;
      readonly totalPeriod: number;
      readonly phase: number;
    }
  | {
      readonly kind: 'inlay';
      readonly mask: CompiledNode;
      readonly matId: number;
      readonly protectedFlag: number;
      readonly hitRef: RequiredInlayRecord | null;
      readonly alwaysHit?: boolean;
    }
  | {
      readonly kind: 'face';
      readonly dx: number;
      readonly dy: number;
      readonly dz: number;
      readonly minDot: number;
      readonly matId: number;
      readonly protectedFlag: number;
    };

interface RequiredInlayRecord {
  readonly mat: string;
  touched: boolean;
  hits: number;
}

interface CompiledNode {
  readonly kind: SdfNode['kind'];
  readonly exact: boolean;
  readonly minLip: number;
  readonly bounds: AABB3 | null;
  readonly matId: number; // 0 = inherit
  // Primitive-specific packed fields
  readonly hx?: number;
  readonly hy?: number;
  readonly hz?: number;
  readonly radius?: number;
  readonly chamfer?: number;
  readonly nx?: number;
  readonly ny?: number;
  readonly nz?: number;
  readonly offset?: number;
  readonly rx?: number;
  readonly ry?: number;
  readonly rz?: number;
  readonly minR?: number;
  readonly axis?: 0 | 1 | 2; // X=0, Y=1, Z=2
  readonly halfH?: number;
  readonly rBot?: number;
  readonly rTop?: number;
  readonly poly?: Poly2DCompiled;
  readonly refCurve?: RefCurveCompiled;
  readonly taper?: number;
  readonly sweepPts?: Float64Array;
  readonly sweepRads?: Float64Array;
  readonly sweepCount?: number;
  readonly sweepSmooth?: number;
  readonly loftSections?: readonly CompiledLoftSection[];
  // Composite fields
  readonly children?: readonly CompiledNode[];
  readonly child?: CompiledNode;
  readonly other?: CompiledNode;
  readonly envelope?: CompiledNode;
  readonly blend?: CompiledBlend;
  readonly distance?: number;
  readonly thickness?: number;
  readonly invMat?: Float64Array; // 12 floats
  readonly fwdRot?: Float64Array; // 9 floats (rotation only)
  readonly scale?: number;
  readonly isOrtho90?: boolean;
  readonly pivot?: number;
  readonly count?: number;
  readonly center?: Vec3;
  readonly useExplicitUnion?: boolean;
  readonly radialCos?: Float64Array;
  readonly radialSin?: Float64Array;
  readonly matField?: CompiledMatField;
  readonly weight?: number;
  readonly stamp?: StampOp & { readonly legendIds: Record<string, number> };
  readonly scatter?: ScatterOp & { readonly matId: number; readonly maskCompiled?: CompiledNode };
  /** Conservative world-like inflation around bounds due to nested smin inside children. */
  readonly safePad: number;
  /** True if node subtree can possibly emit non-solid material. */
  readonly hasVaryingMat: boolean;
}

function axisToNum(a: Axis): 0 | 1 | 2 {
  return a === 'X' ? 0 : a === 'Y' ? 1 : 2;
}

function matToId(palette: MaterialPalette, name: string | undefined): number {
  if (!name) return 0;
  const r = palette.ramps[name];
  if (!r) throw new Error(`SDF Compiler: unknown material "${name}" in palette "${palette.name}"`);
  return r.id;
}

function mat4ToInvFloat64(m: Mat4): Float64Array {
  return Float64Array.from(m.m);
}

function mat4ToRotFloat64(m: Mat4, scale: number): Float64Array {
  const invS = 1 / scale;
  const a = m.m;
  return Float64Array.from([
    a[0] * invS, a[1] * invS, a[2] * invS,
    a[4] * invS, a[5] * invS, a[6] * invS,
    a[8] * invS, a[9] * invS, a[10] * invS,
  ]);
}

function compileLoftSection(s: LoftSection): CompiledLoftSection {
  if (s.shape.kind === 'rect') {
    return {
      pos: s.pos,
      shape: { kind: 'rect', hw: s.shape.w * 0.5, hh: s.shape.h * 0.5, r: s.shape.radius ?? 0 },
    };
  }
  if (s.shape.kind === 'ellipse') {
    return {
      pos: s.pos,
      shape: { kind: 'ellipse', rx: s.shape.rx, ry: s.shape.ry, minR: Math.min(s.shape.rx, s.shape.ry) },
    };
  }
  return { pos: s.pos, shape: { kind: 'poly', poly: compilePoly2D(s.shape.pts) } };
}

function compileMatField(
  palette: MaterialPalette,
  field: MaterialField,
  requiredInlays: RequiredInlayRecord[],
): CompiledMatField {
  if (field.kind === 'solid') {
    return { kind: 'solid', matId: matToId(palette, field.mat) };
  }
  if (field.kind === 'stripes') {
    const coordMap = { u: 0, v: 1, theta: 2, x: 3, y: 4, z: 5 } as const;
    const matIds = new Uint8Array(field.mats.length);
    const widths = new Float64Array(field.mats.length);
    let total = 0;
    for (let i = 0; i < field.mats.length; i++) {
      matIds[i] = matToId(palette, field.mats[i]);
      const w = typeof field.width === 'number' ? field.width : field.width[i]!;
      widths[i] = w;
      total += w;
    }
    return {
      kind: 'stripes',
      coord: coordMap[field.coord],
      matIds,
      widths,
      totalPeriod: total,
      phase: field.phase ?? 0,
    };
  }
  if (field.kind === 'inlay') {
    const hitRef: RequiredInlayRecord | null = field.requireHit
      ? { mat: field.mat, touched: false, hits: 0 }
      : null;
    if (hitRef) requiredInlays.push(hitRef);
    return {
      kind: 'inlay',
      mask: compileNode(field.mask, palette, [], [], []),
      matId: matToId(palette, field.mat),
      protectedFlag: field.protected ? VOXEL_FLAG_PROTECTED : 0,
      hitRef,
    };
  }
  const len = Math.hypot(field.dir[0], field.dir[1], field.dir[2]);
  return {
    kind: 'face',
    dx: field.dir[0] / len,
    dy: field.dir[1] / len,
    dz: field.dir[2] / len,
    minDot: field.minDot,
    matId: matToId(palette, field.mat),
    protectedFlag: field.protected ? VOXEL_FLAG_PROTECTED : 0,
  };
}

interface ScatterRecord {
  readonly op: ScatterOp;
  readonly matId: number;
  readonly owner: CompiledNode;
  readonly mask?: CompiledNode;
  localToPart: Mat4;
  partToLocal: Mat4;
}

interface StampRecord {
  readonly op: StampOp;
  readonly legendIds: Record<string, number>;
  readonly owner: CompiledNode;
  localToPart: Mat4;
  partToLocal: Mat4;
}

function compileNode(
  node: SdfNode,
  palette: MaterialPalette,
  scatters: ScatterRecord[],
  stamps: StampRecord[],
  requiredInlays: RequiredInlayRecord[],
): CompiledNode {
  switch (node.kind) {
    case 'box': {
      const r = node.radius;
      const c = node.chamfer;
      const hx = Math.max(0, node.size[0] * 0.5 - r);
      const hy = Math.max(0, node.size[1] * 0.5 - r);
      const hz = Math.max(0, node.size[2] * 0.5 - r);
      return {
        kind: 'box',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: matToId(palette, node.mat),
        hx,
        hy,
        hz,
        radius: r,
        chamfer: c,
        safePad: 0,
        hasVaryingMat: false,
      };
    }
    case 'plane':
      return {
        kind: 'plane',
        exact: true,
        minLip: node.minLip,
        bounds: null,
        matId: matToId(palette, node.mat),
        nx: node.normal[0],
        ny: node.normal[1],
        nz: node.normal[2],
        offset: node.offset,
        safePad: 0,
        hasVaryingMat: false,
      };
    case 'ellipsoid':
      return {
        kind: 'ellipsoid',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: matToId(palette, node.mat),
        rx: node.radii[0],
        ry: node.radii[1],
        rz: node.radii[2],
        minR: Math.min(node.radii[0], node.radii[1], node.radii[2]),
        safePad: 0,
        hasVaryingMat: false,
      };
    case 'cylinder':
      return {
        kind: 'cylinder',
        exact: true,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: matToId(palette, node.mat),
        halfH: Math.max(0, node.height * 0.5 - node.radius),
        rBot: Math.max(0, node.rBot - node.radius),
        rTop: Math.max(0, node.rTop - node.radius),
        radius: node.radius,
        axis: axisToNum(node.axis),
        safePad: 0,
        hasVaryingMat: false,
      };
    case 'extrude':
      return {
        kind: 'extrude',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: matToId(palette, node.mat),
        poly: compilePoly2D(node.poly2D),
        refCurve: node.refCurve ? compileRefCurve(node.refCurve) : undefined,
        halfH: Math.max(0, node.depth * 0.5 - node.bevel),
        radius: node.bevel,
        taper: node.taper,
        axis: axisToNum(node.axis),
        safePad: 0,
        hasVaryingMat: false,
      };
    case 'revolve':
      return {
        kind: 'revolve',
        exact: true,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: matToId(palette, node.mat),
        poly: compilePoly2D(node.profileRZ),
        safePad: 0,
        hasVaryingMat: false,
      };
    case 'sweep': {
      const n = node.points.length;
      const pts = new Float64Array(n * 3);
      const rads = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        pts[i * 3] = node.points[i]![0];
        pts[i * 3 + 1] = node.points[i]![1];
        pts[i * 3 + 2] = node.points[i]![2];
        rads[i] = node.radii[i]!;
      }
      return {
        kind: 'sweep',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: matToId(palette, node.mat),
        sweepPts: pts,
        sweepRads: rads,
        sweepCount: n,
        sweepSmooth: node.smooth,
        safePad: 0,
        hasVaryingMat: false,
      };
    }
    case 'loft':
      return {
        kind: 'loft',
        exact: false,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: matToId(palette, node.mat),
        loftSections: node.sections.map(compileLoftSection),
        axis: axisToNum(node.axis),
        safePad: 0,
        hasVaryingMat: false,
      };
    case 'union': {
      const children = node.children.map((c) => compileNode(c, palette, scatters, stamps, requiredInlays));
      const bl = compileBlend(node.blend);
      let varying = false;
      for (const c of children) {
        if (c.hasVaryingMat) varying = true;
      }
      return {
        kind: 'union',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: 0,
        children,
        blend: bl,
        safePad: 0,
        hasVaryingMat: varying,
      };
    }
    case 'subtract': {
      const base = compileNode(node.base, palette, scatters, stamps, requiredInlays);
      const cutter = compileNode(node.cutter, palette, scatters, stamps, requiredInlays);
      const bl = compileBlend(node.blend);
      return {
        kind: 'subtract',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: matToId(palette, node.cutMat),
        child: base,
        other: cutter,
        blend: bl,
        safePad: 0,
        hasVaryingMat: base.hasVaryingMat || cutter.hasVaryingMat,
      };
    }
    case 'intersect': {
      const a = compileNode(node.a, palette, scatters, stamps, requiredInlays);
      const b = compileNode(node.b, palette, scatters, stamps, requiredInlays);
      const bl = compileBlend(node.blend);
      return {
        kind: 'intersect',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: 0,
        child: a,
        other: b,
        blend: bl,
        safePad: 0,
        hasVaryingMat: a.hasVaryingMat || b.hasVaryingMat,
      };
    }
    case 'offset': {
      const child = compileNode(node.child, palette, scatters, stamps, requiredInlays);
      return {
        kind: 'offset',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: 0,
        child,
        distance: node.distance,
        safePad: 0,
        hasVaryingMat: child.hasVaryingMat,
      };
    }
    case 'shell': {
      const child = compileNode(node.child, palette, scatters, stamps, requiredInlays);
      return {
        kind: 'shell',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: 0,
        child,
        thickness: node.thickness,
        safePad: 0,
        hasVaryingMat: child.hasVaryingMat,
      };
    }
    case 'transform': {
      const sStart = scatters.length;
      const stStart = stamps.length;
      const child = compileNode(node.child, palette, scatters, stamps, requiredInlays);
      const { mat } = makeTransformMatrix(node.pos, node.rot, node.scale);
      for (let i = sStart; i < scatters.length; i++) {
        const rec = scatters[i]!;
        rec.localToPart = mulMat4(mat, rec.localToPart);
        rec.partToLocal = invRigidMat4(rec.localToPart);
      }
      for (let i = stStart; i < stamps.length; i++) {
        const rec = stamps[i]!;
        rec.localToPart = mulMat4(mat, rec.localToPart);
        rec.partToLocal = invRigidMat4(rec.localToPart);
      }
      const inv = invRigidMat4(mat);
      return {
        kind: 'transform',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: 0,
        child,
        invMat: mat4ToInvFloat64(inv),
        fwdRot: mat4ToRotFloat64(mat, node.scale),
        scale: node.scale,
        isOrtho90: node.isOrtho90,
        safePad: 0,
        hasVaryingMat: child.hasVaryingMat,
      };
    }
    case 'mirror': {
      const child = compileNode(node.child, palette, scatters, stamps, requiredInlays);
      return {
        kind: 'mirror',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: 0,
        child,
        axis: axisToNum(node.axis),
        pivot: node.pivot,
        safePad: 0,
        hasVaryingMat: child.hasVaryingMat,
      };
    }
    case 'radial': {
      const child = compileNode(node.child, palette, scatters, stamps, requiredInlays);
      const radialCos = new Float64Array(node.count);
      const radialSin = new Float64Array(node.count);
      for (let i = 0; i < node.count; i++) {
        const a = (2 * Math.PI * i) / node.count;
        radialCos[i] = Math.cos(a);
        radialSin[i] = Math.sin(a);
      }
      return {
        kind: 'radial',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: 0,
        child,
        axis: axisToNum(node.axis),
        count: node.count,
        center: node.center,
        useExplicitUnion: node.useExplicitUnion,
        radialCos,
        radialSin,
        safePad: 0,
        hasVaryingMat: child.hasVaryingMat,
      };
    }
    case 'paint': {
      const child = compileNode(node.child, palette, scatters, stamps, requiredInlays);
      const mf = compileMatField(palette, node.field, requiredInlays);
      return {
        kind: 'paint',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: 0,
        child,
        matField: mf,
        safePad: 0,
        hasVaryingMat: child.hasVaryingMat || mf.kind === 'stripes',
      };
    }
    case 'stamp': {
      const child = compileNode(node.child, palette, scatters, stamps, requiredInlays);
      const legendIds: Record<string, number> = {};
      for (const [ch, matName] of Object.entries(node.stamp.legend)) {
        legendIds[ch] = matToId(palette, matName);
      }
      const idMat = identityMat4();
      stamps.push({ op: node.stamp, legendIds, owner: child, localToPart: idMat, partToLocal: idMat });
      return {
        kind: 'stamp',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: 0,
        child,
        stamp: { ...node.stamp, legendIds },
        safePad: 0,
        hasVaryingMat: child.hasVaryingMat,
      };
    }
    case 'scatter': {
      const child = compileNode(node.child, palette, scatters, stamps, requiredInlays);
      const matId = matToId(palette, node.scatter.mat);
      const mask = node.scatter.mask ? compileNode(node.scatter.mask, palette, [], [], []) : undefined;
      const idMat = identityMat4();
      scatters.push({ op: node.scatter, matId, owner: child, mask, localToPart: idMat, partToLocal: idMat });
      return {
        kind: 'scatter',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: 0,
        child,
        safePad: 0,
        hasVaryingMat: child.hasVaryingMat,
      };
    }
    case 'normalTransfer': {
      const detail = compileNode(node.detail, palette, scatters, stamps, requiredInlays);
      // Envelope only contributes normals — never leak envelope scatter/stamp/inlay ops into detail.
      const envelope = compileNode(node.envelope, palette, [], [], []);
      return {
        kind: 'normalTransfer',
        exact: node.exact,
        minLip: node.minLip,
        bounds: node.bounds,
        matId: 0,
        child: detail,
        envelope,
        weight: node.weight,
        safePad: 0,
        hasVaryingMat: detail.hasVaryingMat,
      };
    }
  }
}

// ---------------------------------------------------------------------------
// Analytical SDF + Raw Gradient Evaluators (Zero Heap Allocations!)
// ---------------------------------------------------------------------------

// Scratch variables for 2D polygon SDF (single-threaded JS, zero alloc)
let _p2dDist = 0;
let _p2dGx = 0;
let _p2dGy = 1;
let _p2dArc = 0;
let _p2dOrtho = 0;

function evalPoly2D(poly: Poly2DCompiled, px: number, py: number, skipRZeroAxis = false): void {
  const n = poly.count;
  const xs = poly.xs;
  const ys = poly.ys;
  let minD2 = Infinity;
  let bestCx = 0;
  let bestCy = 0;
  let bestEdge = 0;
  let bestT = 0;
  let inside = false;

  let j = n - 1;
  for (let i = 0; i < n; i++) {
    const ax = xs[j]!;
    const ay = ys[j]!;
    const bx = xs[i]!;
    const by = ys[i]!;
    const ex = bx - ax;
    const ey = by - ay;
    // Skip edges lying on the revolution axis (r = 0) from distance computation so revolve never creates an interior rod.
    if (!skipRZeroAxis || Math.abs(ax) > 1e-6 || Math.abs(bx) > 1e-6) {
      const wx = px - ax;
      const wy = py - ay;
      const ee = ex * ex + ey * ey;
      let t = ee > 1e-18 ? (wx * ex + wy * ey) / ee : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const dx = wx - ex * t;
      const dy = wy - ey * t;
      const d2 = dx * dx + dy * dy;
      if (d2 < minD2) {
        minD2 = d2;
        bestCx = dx;
        bestCy = dy;
        bestEdge = j;
        bestT = t;
      }
    }
    // Ray casting parity test (always includes closing axis edges for exact point-in-polygon)
    if ((ay > py) !== (by > py) && px < ax + ((py - ay) * ex) / (by - ay)) {
      inside = !inside;
    }
    j = i;
  }

  const s = inside ? -1 : 1;
  const len = Math.sqrt(minD2);
  _p2dDist = s * len;
  _p2dArc = poly.cumLen[bestEdge]! + bestT * poly.edgeLen[bestEdge]!;
  _p2dOrtho = bestT > 1e-5 && bestT < 1 - 1e-5 ? poly.edgeOrtho[bestEdge]! : 0;

  if (len > 1e-12) {
    _p2dGx = (s * bestCx) / len;
    _p2dGy = (s * bestCy) / len;
  } else {
    // On an edge: compute outward unit edge normal from winding sign
    const iNext = (bestEdge + 1) % n;
    const ex = xs[iNext]! - xs[bestEdge]!;
    const ey = ys[iNext]! - ys[bestEdge]!;
    const el = Math.hypot(ex, ey) || 1;
    const ws = poly.windingSign;
    _p2dGx = (ws * ey) / el;
    _p2dGy = (-ws * ex) / el;
  }
}

function evalRefCurveArc(curve: RefCurveCompiled, px: number, py: number): number {
  const n = curve.count;
  if (n < 2) return 0;
  let minD2 = Infinity;
  let bestArc = 0;
  for (let i = 0; i < n - 1; i++) {
    const ax = curve.xs[i]!;
    const ay = curve.ys[i]!;
    const ex = curve.xs[i + 1]! - ax;
    const ey = curve.ys[i + 1]! - ay;
    const ee = ex * ex + ey * ey;
    let t = ee > 1e-18 ? ((px - ax) * ex + (py - ay) * ey) / ee : 0;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const dx = px - (ax + ex * t);
    const dy = py - (ay + ey * t);
    const d2 = dx * dx + dy * dy;
    if (d2 < minD2) {
      minD2 = d2;
      bestArc = curve.cumLen[i]! + t * Math.sqrt(ee);
    }
  }
  return bestArc;
}

function evalBox(
  hx: number, hy: number, hz: number,
  radius: number, chamfer: number,
  x: number, y: number, z: number,
  out: EvalResult,
): void {
  const sx = x >= 0 ? 1 : -1;
  const sy = y >= 0 ? 1 : -1;
  const sz = z >= 0 ? 1 : -1;
  const qx = Math.abs(x) - hx;
  const qy = Math.abs(y) - hy;
  const qz = Math.abs(z) - hz;
  const ox = qx > 0 ? qx : 0;
  const oy = qy > 0 ? qy : 0;
  const oz = qz > 0 ? qz : 0;
  const outLen = Math.hypot(ox, oy, oz);

  let d: number;
  let gx: number;
  let gy: number;
  let gz: number;
  if (outLen > 0) {
    d = outLen;
    gx = (sx * ox) / outLen;
    gy = (sy * oy) / outLen;
    gz = (sz * oz) / outLen;
  } else if (qx >= qy && qx >= qz) {
    d = qx;
    gx = sx; gy = 0; gz = 0;
  } else if (qy >= qz) {
    d = qy;
    gx = 0; gy = sy; gz = 0;
  } else {
    d = qz;
    gx = 0; gy = 0; gz = sz;
  }

  if (chamfer > 0) {
    // True 45° chamfered box: exact intersection of box SDF + edge/corner bevel planes
    const cxy = (qx + qy + chamfer) * INV_SQRT2;
    if (cxy > d) { d = cxy; gx = sx * INV_SQRT2; gy = sy * INV_SQRT2; gz = 0; }
    const cyz = (qy + qz + chamfer) * INV_SQRT2;
    if (cyz > d) { d = cyz; gx = 0; gy = sy * INV_SQRT2; gz = sz * INV_SQRT2; }
    const cxz = (qx + qz + chamfer) * INV_SQRT2;
    if (cxz > d) { d = cxz; gx = sx * INV_SQRT2; gy = 0; gz = sz * INV_SQRT2; }
    const cxyz = (qx + qy + qz + 2 * chamfer) * INV_SQRT3;
    if (cxyz > d) { d = cxyz; gx = sx * INV_SQRT3; gy = sy * INV_SQRT3; gz = sz * INV_SQRT3; }
    out.planar = false;
  } else if (radius > 0) {
    d -= radius;
    out.planar = Math.abs(gx) > 0.9995 || Math.abs(gy) > 0.9995 || Math.abs(gz) > 0.9995;
  } else {
    out.planar = true;
  }

  out.d = d;
  out.gx = gx;
  out.gy = gy;
  out.gz = gz;
  out.u = x;
  out.v = y;
  out.theta = 0;
}

function evalCylinder(
  h: number, r1: number, r2: number, rad: number,
  u: number, v: number, w: number,
  out: EvalResult,
): void {
  const q0 = Math.hypot(u, v);
  const q1 = w;
  const k2x = r2 - r1;
  const k2y = 2 * h;
  const k2Len2 = k2x * k2x + k2y * k2y;

  const rCap = q1 < 0 ? r1 : r2;
  const caX = q0 - Math.min(q0, rCap);
  const caY = Math.abs(q1) - h;

  let t = k2Len2 > 1e-18 ? ((r2 - q0) * k2x + (h - q1) * k2y) / k2Len2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cbX = q0 - r2 + k2x * t;
  const cbY = q1 - h + k2y * t;

  const s = cbX < 0 && caY < 0 ? -1 : 1;
  const ca2 = caX * caX + caY * caY;
  const cb2 = cbX * cbX + cbY * cbY;

  let d: number;
  let dq0: number;
  let dq1: number;

  if (ca2 <= cb2) {
    const len = Math.sqrt(ca2);
    d = s * len - rad;
    const sw = q1 >= 0 ? 1 : -1;
    if (s < 0) {
      // Strictly inside and closer to cap face
      dq0 = 0;
      dq1 = sw;
    } else if (len > 1e-12) {
      dq0 = caX / len;
      dq1 = (sw * caY) / len;
    } else {
      dq0 = 0;
      dq1 = sw;
    }
  } else {
    const len = Math.sqrt(cb2);
    d = s * len - rad;
    if (len > 1e-12) {
      dq0 = (s * cbX) / len;
      dq1 = (s * cbY) / len;
    } else {
      const k2l = Math.sqrt(k2Len2) || 1;
      dq0 = k2y / k2l;
      dq1 = -k2x / k2l;
    }
  }

  out.d = d;
  if (q0 > 1e-12) {
    out.gx = (dq0 * u) / q0;
    out.gy = (dq0 * v) / q0;
  } else {
    out.gx = 0;
    out.gy = 0;
  }
  out.gz = dq1;
  out.u = w;
  out.v = q0;
  out.theta = Math.atan2(v, u);
  // Council #6: sharp cylinder caps (rad === 0, closer to cap than side) are analytical planes.
  out.planar = rad === 0 && ca2 <= cb2 && (s < 0 || Math.abs(caX) < 1e-9);
}

function evalRoundCone(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  r1: number, r2: number,
  px: number, py: number, pz: number,
  out: EvalResult,
): void {
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const pax = px - ax, pay = py - ay, paz = pz - az;
  const l2 = bax * bax + bay * bay + baz * baz;
  if (l2 < 1e-12) {
    const rMax = r1 > r2 ? r1 : r2;
    const len = Math.hypot(pax, pay, paz);
    out.d = len - rMax;
    if (len > 1e-12) {
      out.gx = pax / len; out.gy = pay / len; out.gz = paz / len;
    } else {
      out.gx = 0; out.gy = 0; out.gz = 1;
    }
    return;
  }
  const l = Math.sqrt(l2);
  if (Math.abs(r1 - r2) >= l - 1e-6) {
    // One endpoint sphere completely encloses the other: return exact SDF & gradient of the larger sphere.
    if (r1 >= r2) {
      const len = Math.hypot(pax, pay, paz);
      out.d = len - r1;
      if (len > 1e-12) {
        out.gx = pax / len; out.gy = pay / len; out.gz = paz / len;
      } else {
        out.gx = 0; out.gy = 0; out.gz = 1;
      }
    } else {
      const qbx = px - bx, qby = py - by, qbz = pz - bz;
      const len = Math.hypot(qbx, qby, qbz);
      out.d = len - r2;
      if (len > 1e-12) {
        out.gx = qbx / len; out.gy = qby / len; out.gz = qbz / len;
      } else {
        out.gx = 0; out.gy = 0; out.gz = 1;
      }
    }
    return;
  }
  // Exact Inigo Quilez sdRoundCone:
  //   float b = (r1 - r2) / l;   (sin of cone half-angle)
  //   float a = sqrt(1 - b*b);   (cos of cone half-angle)
  //   float k = dot(q, vec2(-b, a));
  // Using q = (radialDist, axialDist) gives exact Euclidean distance AND unit gradient everywhere!
  const invL = 1 / l;
  const dx = bax * invL, dy = bay * invL, dz = baz * invL; // unit axis a -> b
  const y = pax * dx + pay * dy + paz * dz;                // axial coord from a (0..l)
  const rpx = pax - dx * y, rpy = pay - dy * y, rpz = paz - dz * y;
  const qx = Math.hypot(rpx, rpy, rpz);                    // radial distance >= 0
  const b = (r1 - r2) * invL;
  const a = Math.sqrt(Math.max(0, 1 - b * b));
  const k = qx * (-b) + y * a;

  if (k < 0) {
    // Near sphere cap a (r1)
    const len = Math.hypot(qx, y);
    out.d = len - r1;
    if (len > 1e-12) {
      out.gx = pax / len; out.gy = pay / len; out.gz = paz / len;
    } else {
      out.gx = -dx; out.gy = -dy; out.gz = -dz;
    }
    return;
  }
  if (k > a * l) {
    // Near sphere cap b (r2)
    const qbx = px - bx, qby = py - by, qbz = pz - bz;
    const len = Math.hypot(qbx, qby, qbz);
    out.d = len - r2;
    if (len > 1e-12) {
      out.gx = qbx / len; out.gy = qby / len; out.gz = qbz / len;
    } else {
      out.gx = dx; out.gy = dy; out.gz = dz;
    }
    return;
  }
  // Conical frustum body: d = qx*a + y*b - r1, grad = a * rHat + b * dHat
  out.d = qx * a + y * b - r1;
  if (qx > 1e-12) {
    const invQ = a / qx;
    out.gx = rpx * invQ + dx * b;
    out.gy = rpy * invQ + dy * b;
    out.gz = rpz * invQ + dz * b;
  } else {
    out.gx = dx; out.gy = dy; out.gz = dz;
  }
}

function evalLoftShape2D(shape: CompiledLoftShape, u: number, v: number): void {
  if (shape.kind === 'rect') {
    const su = u >= 0 ? 1 : -1;
    const sv = v >= 0 ? 1 : -1;
    const qx = Math.abs(u) - (shape.hw - shape.r);
    const qy = Math.abs(v) - (shape.hh - shape.r);
    const ox = qx > 0 ? qx : 0;
    const oy = qy > 0 ? qy : 0;
    const ol = Math.hypot(ox, oy);
    if (ol > 0) {
      _p2dDist = ol - shape.r;
      _p2dGx = (su * ox) / ol;
      _p2dGy = (sv * oy) / ol;
    } else if (qx >= qy) {
      _p2dDist = qx - shape.r;
      _p2dGx = su;
      _p2dGy = 0;
    } else {
      _p2dDist = qy - shape.r;
      _p2dGx = 0;
      _p2dGy = sv;
    }
    _p2dArc = 0;
    _p2dOrtho = 0;
    return;
  }
  if (shape.kind === 'ellipse') {
    const nx = u / shape.rx;
    const ny = v / shape.ry;
    const k0 = Math.hypot(nx, ny);
    _p2dDist = (k0 - 1) * shape.minR;
    if (k0 > 1e-12) {
      _p2dGx = (shape.minR * u) / (shape.rx * shape.rx * k0);
      _p2dGy = (shape.minR * v) / (shape.ry * shape.ry * k0);
    } else {
      _p2dGx = 1;
      _p2dGy = 0;
    }
    _p2dArc = 0;
    _p2dOrtho = 0;
    return;
  }
  evalPoly2D(shape.poly, u, v);
}

// Small stack of reusable EvalResult slots per recursion depth (avoids heap allocations in CSG!)
const MAX_EVAL_DEPTH = 64;
const EVAL_POOL_A: EvalResult[] = Array.from({ length: MAX_EVAL_DEPTH }, () => createEvalResult());
const EVAL_POOL_B: EvalResult[] = Array.from({ length: MAX_EVAL_DEPTH }, () => createEvalResult());

function copyEval(dst: EvalResult, src: EvalResult): void {
  dst.d = src.d;
  dst.gx = src.gx;
  dst.gy = src.gy;
  dst.gz = src.gz;
  dst.mat = src.mat;
  dst.flags = src.flags;
  dst.planar = src.planar;
  dst.u = src.u;
  dst.v = src.v;
  dst.theta = src.theta;
  dst.varyingMat = src.varyingMat;
  dst.inSmin = src.inSmin;
  dst.normalTransferred = src.normalTransferred;
  dst.hasPaintField = src.hasPaintField;
}

function swizzleToAxis(x: number, y: number, z: number, axis: 0 | 1 | 2): [number, number, number] {
  if (axis === 2) return [x, y, z];
  if (axis === 1) return [x, z, y];
  return [y, z, x];
}

function unswizzleGrad(gu: number, gv: number, gw: number, axis: 0 | 1 | 2, out: EvalResult): void {
  if (axis === 2) {
    out.gx = gu; out.gy = gv; out.gz = gw;
  } else if (axis === 1) {
    out.gx = gu; out.gy = gw; out.gz = gv;
  } else {
    out.gx = gw; out.gy = gu; out.gz = gv;
  }
}

function evalNode(
  node: CompiledNode,
  x: number,
  y: number,
  z: number,
  out: EvalResult,
  depth: number,
  scalarOnly: boolean,
): void {
  out.flags = 0;
  out.planar = false;
  out.varyingMat = false;
  out.inSmin = false;
  out.normalTransferred = false;
  out.hasPaintField = false;

  switch (node.kind) {
    case 'box':
      evalBox(node.hx!, node.hy!, node.hz!, node.radius!, node.chamfer!, x, y, z, out);
      out.mat = node.matId;
      return;

    case 'plane': {
      const nx = node.nx!, ny = node.ny!, nz = node.nz!;
      out.d = nx * x + ny * y + nz * z - node.offset!;
      out.gx = nx; out.gy = ny; out.gz = nz;
      out.mat = node.matId;
      out.planar = Math.abs(nx) > 0.9995 || Math.abs(ny) > 0.9995 || Math.abs(nz) > 0.9995;
      out.u = x; out.v = y; out.theta = 0;
      return;
    }

    case 'ellipsoid': {
      const rx = node.rx!, ry = node.ry!, rz = node.rz!, minR = node.minR!;
      if (node.exact) {
        const len = Math.hypot(x, y, z);
        out.d = len - rx;
        if (len > 1e-12) {
          out.gx = x / len; out.gy = y / len; out.gz = z / len;
        } else {
          out.gx = 0; out.gy = 0; out.gz = 1;
        }
      } else {
        const nx = x / rx, ny = y / ry, nz = z / rz;
        const k0 = Math.hypot(nx, ny, nz);
        out.d = (k0 - 1) * minR;
        if (k0 > 1e-12) {
          out.gx = (minR * x) / (rx * rx * k0);
          out.gy = (minR * y) / (ry * ry * k0);
          out.gz = (minR * z) / (rz * rz * k0);
        } else {
          out.gx = 0; out.gy = 0; out.gz = 1;
        }
      }
      out.mat = node.matId;
      out.u = x; out.v = y; out.theta = Math.atan2(y, x);
      return;
    }

    case 'cylinder': {
      const ax = node.axis!;
      let u: number, v: number, w: number;
      if (ax === 2) { u = x; v = y; w = z; }
      else if (ax === 1) { u = x; v = z; w = y; }
      else { u = y; v = z; w = x; }
      evalCylinder(node.halfH!, node.rBot!, node.rTop!, node.radius!, u, v, w, out);
      unswizzleGrad(out.gx, out.gy, out.gz, ax, out);
      out.mat = node.matId;
      return;
    }

    case 'extrude': {
      const ax = node.axis!;
      const [u, v, w] = swizzleToAxis(x, y, z, ax);
      const halfH = node.halfH!;
      const bevel = node.radius!;
      const taper = node.taper!;
      const poly = node.poly!;

      let d2: number;
      let g2u: number;
      let g2v: number;
      let g2w = 0;
      if (Math.abs(taper) > 1e-9 && halfH > 1e-9) {
        const rawS = 1 - taper * (w / halfH);
        const s = rawS > 0.05 ? rawS : 0.05;
        evalPoly2D(poly, u / s, v / s);
        d2 = _p2dDist * s;
        g2u = _p2dGx;
        g2v = _p2dGy;
        const dsDw = rawS > 0.05 ? -taper / halfH : 0;
        g2w = (_p2dDist - (_p2dGx * (u / s) + _p2dGy * (v / s))) * dsDw;
      } else {
        evalPoly2D(poly, u, v);
        d2 = _p2dDist;
        g2u = _p2dGx;
        g2v = _p2dGy;
      }

      const dw = Math.abs(w) - halfH;
      const sw = w >= 0 ? 1 : -1;
      const ox = d2 > 0 ? d2 : 0;
      const oy = dw > 0 ? dw : 0;
      const ol = Math.hypot(ox, oy);

      let gu: number, gv: number, gw: number;
      let planar = false;
      if (ol > 0) {
        out.d = ol - bevel;
        gu = (g2u * ox) / ol;
        gv = (g2v * ox) / ol;
        gw = (g2w * ox + sw * oy) / ol;
        planar = taper === 0 && (Math.abs(gu) > 0.9995 || Math.abs(gv) > 0.9995 || Math.abs(gw) > 0.9995);
      } else if (d2 > dw) {
        out.d = d2 - bevel;
        gu = g2u; gv = g2v; gw = g2w;
        planar = taper === 0 && _p2dOrtho === 1;
      } else {
        out.d = dw - bevel;
        gu = 0; gv = 0; gw = sw;
        planar = taper === 0;
      }

      unswizzleGrad(gu, gv, gw, ax, out);
      out.planar = planar;
      out.mat = node.matId;
      out.u = node.refCurve ? evalRefCurveArc(node.refCurve, u, v) : _p2dArc;
      out.v = w;
      out.theta = 0;
      return;
    }

    case 'revolve': {
      const r = Math.hypot(x, y);
      evalPoly2D(node.poly!, r, z, true);
      out.d = _p2dDist;
      if (r > 1e-12) {
        out.gx = (_p2dGx * x) / r;
        out.gy = (_p2dGx * y) / r;
      } else {
        out.gx = 0; out.gy = 0;
      }
      out.gz = _p2dGy;
      out.u = _p2dArc;
      out.v = z;
      out.theta = Math.atan2(y, x);
      out.mat = node.matId;
      // Council #6: horizontal revolve caps (ortho profile edge + |gz|≈1) are analytical planes.
      out.planar = _p2dOrtho === 1 && Math.abs(_p2dGy) > 0.9995;
      return;
    }

    case 'sweep': {
      const n = node.sweepCount!;
      const pts = node.sweepPts!;
      const rads = node.sweepRads!;
      const smooth = node.sweepSmooth!;
      const segOut = EVAL_POOL_A[depth]!;
      let accD = Infinity, accGx = 0, accGy = 0, accGz = 1;
      for (let i = 0; i < n - 1; i++) {
        const i0 = i * 3, i1 = i0 + 3;
        evalRoundCone(
          pts[i0]!, pts[i0 + 1]!, pts[i0 + 2]!,
          pts[i1]!, pts[i1 + 1]!, pts[i1 + 2]!,
          rads[i]!, rads[i + 1]!,
          x, y, z, segOut,
        );
        if (i === 0) {
          accD = segOut.d; accGx = segOut.gx; accGy = segOut.gy; accGz = segOut.gz;
        } else if (smooth > 0) {
          let h = 0.5 + (0.5 * (segOut.d - accD)) / smooth;
          if (h < 0) h = 0;
          else if (h > 1) h = 1;
          accD = segOut.d * (1 - h) + accD * h - smooth * h * (1 - h);
          accGx = segOut.gx * (1 - h) + accGx * h;
          accGy = segOut.gy * (1 - h) + accGy * h;
          accGz = segOut.gz * (1 - h) + accGz * h;
        } else if (segOut.d < accD) {
          accD = segOut.d; accGx = segOut.gx; accGy = segOut.gy; accGz = segOut.gz;
        }
      }
      out.d = accD; out.gx = accGx; out.gy = accGy; out.gz = accGz;
      out.mat = node.matId;
      out.inSmin = smooth > 0;
      out.u = x; out.v = y; out.theta = 0;
      return;
    }

    case 'loft': {
      const ax = node.axis!;
      const [u, v, w] = swizzleToAxis(x, y, z, ax);
      const secs = node.loftSections!;
      const last = secs.length - 1;
      const pFirst = secs[0]!.pos;
      const pLast = secs[last]!.pos;

      let dInterp: number, gu: number, gv: number, gw: number;
      if (w <= pFirst) {
        evalLoftShape2D(secs[0]!.shape, u, v);
        dInterp = _p2dDist; gu = _p2dGx; gv = _p2dGy; gw = 0;
      } else if (w >= pLast) {
        evalLoftShape2D(secs[last]!.shape, u, v);
        dInterp = _p2dDist; gu = _p2dGx; gv = _p2dGy; gw = 0;
      } else {
        let idx = 0;
        while (idx < last - 1 && w > secs[idx + 1]!.pos) idx++;
        const s0 = secs[idx]!;
        const s1 = secs[idx + 1]!;
        const invDz = 1 / (s1.pos - s0.pos);
        const t = (w - s0.pos) * invDz;
        evalLoftShape2D(s0.shape, u, v);
        const d0 = _p2dDist, g0u = _p2dGx, g0v = _p2dGy;
        evalLoftShape2D(s1.shape, u, v);
        const d1 = _p2dDist, g1u = _p2dGx, g1v = _p2dGy;
        dInterp = d0 + (d1 - d0) * t;
        gu = g0u + (g1u - g0u) * t;
        gv = g0v + (g1v - g0v) * t;
        gw = (d1 - d0) * invDz;
      }

      const dw = w < pFirst ? pFirst - w : w > pLast ? w - pLast : Math.max(pFirst - w, w - pLast);
      if (dw >= dInterp) {
        out.d = dw;
        unswizzleGrad(0, 0, w >= (pFirst + pLast) * 0.5 ? 1 : -1, ax, out);
      } else {
        out.d = dInterp;
        unswizzleGrad(gu, gv, gw, ax, out);
      }
      out.mat = node.matId;
      out.u = u; out.v = w; out.theta = 0;
      return;
    }

    case 'union': {
      const children = node.children!;
      const bl = node.blend!;
      const a = EVAL_POOL_A[depth]!;
      const b = EVAL_POOL_B[depth]!;
      evalNode(children[0]!, x, y, z, a, depth + 1, scalarOnly);
      if (bl.kind === 1) {
        a.planar = false;
        a.inSmin = true;
      }
      for (let i = 1; i < children.length; i++) {
        evalNode(children[i]!, x, y, z, b, depth + 1, scalarOnly);
        if (bl.kind === 0) {
          if (b.d < a.d) copyEval(a, b);
        } else if (bl.kind === 1) {
          const k = bl.k;
          let h = 0.5 + (0.5 * (b.d - a.d)) / k;
          if (h < 0) h = 0;
          else if (h > 1) h = 1;
          const d = b.d * (1 - h) + a.d * h - k * h * (1 - h);
          const gx = b.gx * (1 - h) + a.gx * h;
          const gy = b.gy * (1 - h) + a.gy * h;
          const gz = b.gz * (1 - h) + a.gz * h;
          const pickB = b.d < a.d;
          if (pickB) copyEval(a, b);
          a.d = d;
          a.gx = gx; a.gy = gy; a.gz = gz;
          a.planar = false;
          a.inSmin = true;
        } else {
          // Chamfer union
          const r = bl.k;
          const ch = (a.d + b.d - r) * INV_SQRT2;
          const m = a.d < b.d ? a.d : b.d;
          const pickB = b.d < a.d;
          const gx = ch < m ? (a.gx + b.gx) * INV_SQRT2 : (pickB ? b.gx : a.gx);
          const gy = ch < m ? (a.gy + b.gy) * INV_SQRT2 : (pickB ? b.gy : a.gy);
          const gz = ch < m ? (a.gz + b.gz) * INV_SQRT2 : (pickB ? b.gz : a.gz);
          if (pickB) copyEval(a, b);
          if (ch < m) {
            a.d = ch;
            a.planar = false;
          }
          a.gx = gx; a.gy = gy; a.gz = gz;
        }
      }
      copyEval(out, a);
      return;
    }

    case 'subtract': {
      const a = EVAL_POOL_A[depth]!;
      const b = EVAL_POOL_B[depth]!;
      const bl = node.blend!;
      evalNode(node.child!, x, y, z, a, depth + 1, scalarOnly);
      evalNode(node.other!, x, y, z, b, depth + 1, scalarOnly);
      const negB = -b.d;
      if (bl.kind === 0) {
        if (negB > a.d) {
          out.d = negB;
          out.gx = -b.gx; out.gy = -b.gy; out.gz = -b.gz;
          out.mat = node.matId !== 0 ? node.matId : a.mat;
          out.flags = a.flags;
          out.planar = b.planar && !a.inSmin;
          out.u = a.u; out.v = a.v; out.theta = a.theta;
          out.varyingMat = node.matId !== 0 ? false : a.varyingMat;
          out.inSmin = a.inSmin;
          out.normalTransferred = a.normalTransferred;
        } else {
          copyEval(out, a);
        }
      } else if (bl.kind === 1) {
        // Smooth subtract: smax(dA, -dB, k)
        const k = bl.k;
        let h = 0.5 - (0.5 * (a.d + b.d)) / k;
        if (h < 0) h = 0;
        else if (h > 1) h = 1;
        const d = a.d * (1 - h) + negB * h + k * h * (1 - h);
        const gx = a.gx * (1 - h) - b.gx * h;
        const gy = a.gy * (1 - h) - b.gy * h;
        const gz = a.gz * (1 - h) - b.gz * h;
        copyEval(out, a);
        if (negB > a.d && node.matId !== 0) {
          out.mat = node.matId;
          out.varyingMat = false;
        }
        out.d = d;
        out.gx = gx; out.gy = gy; out.gz = gz;
        out.planar = false;
        out.inSmin = true;
      } else {
        // Chamfer subtract
        const r = bl.k;
        const ch = (a.d + negB + r) * INV_SQRT2;
        if (ch >= a.d && ch >= negB) {
          copyEval(out, a);
          out.d = ch;
          out.gx = (a.gx - b.gx) * INV_SQRT2;
          out.gy = (a.gy - b.gy) * INV_SQRT2;
          out.gz = (a.gz - b.gz) * INV_SQRT2;
          out.planar = false;
        } else if (negB > a.d) {
          copyEval(out, a);
          out.d = negB;
          out.gx = -b.gx; out.gy = -b.gy; out.gz = -b.gz;
          if (node.matId !== 0) { out.mat = node.matId; out.varyingMat = false; }
          out.planar = b.planar;
        } else {
          copyEval(out, a);
        }
      }
      return;
    }

    case 'intersect': {
      const a = EVAL_POOL_A[depth]!;
      const b = EVAL_POOL_B[depth]!;
      const bl = node.blend!;
      evalNode(node.child!, x, y, z, a, depth + 1, scalarOnly);
      evalNode(node.other!, x, y, z, b, depth + 1, scalarOnly);
      if (bl.kind === 0) {
        if (b.d > a.d) {
          copyEval(out, b);
          if (out.mat === 0) out.mat = a.mat;
        } else {
          copyEval(out, a);
          if (out.mat === 0) out.mat = b.mat;
        }
      } else if (bl.kind === 1) {
        const k = bl.k;
        let h = 0.5 - (0.5 * (b.d - a.d)) / k;
        if (h < 0) h = 0;
        else if (h > 1) h = 1;
        const d = b.d * (1 - h) + a.d * h + k * h * (1 - h);
        const gx = b.gx * (1 - h) + a.gx * h;
        const gy = b.gy * (1 - h) + a.gy * h;
        const gz = b.gz * (1 - h) + a.gz * h;
        copyEval(out, b.d > a.d ? b : a);
        out.d = d;
        out.gx = gx; out.gy = gy; out.gz = gz;
        out.planar = false;
        out.inSmin = true;
      } else {
        const r = bl.k;
        const ch = (a.d + b.d + r) * INV_SQRT2;
        if (ch >= a.d && ch >= b.d) {
          copyEval(out, a.d >= b.d ? a : b);
          out.d = ch;
          out.gx = (a.gx + b.gx) * INV_SQRT2;
          out.gy = (a.gy + b.gy) * INV_SQRT2;
          out.gz = (a.gz + b.gz) * INV_SQRT2;
          out.planar = false;
        } else {
          copyEval(out, b.d > a.d ? b : a);
        }
      }
      return;
    }

    case 'offset':
      evalNode(node.child!, x, y, z, out, depth, scalarOnly);
      out.d -= node.distance!;
      if (node.distance! > 0 && out.planar) {
        const glen = Math.hypot(out.gx, out.gy, out.gz);
        if (glen > 1e-8) {
          const ax = Math.abs(out.gx) / glen;
          const ay = Math.abs(out.gy) / glen;
          const az = Math.abs(out.gz) / glen;
          out.planar = ax > 0.9995 || ay > 0.9995 || az > 0.9995;
        } else {
          out.planar = false;
        }
      }
      return;

    case 'shell': {
      evalNode(node.child!, x, y, z, out, depth, scalarOnly);
      const ht = node.thickness! * 0.5;
      if (out.d < 0) {
        out.d = -out.d - ht;
        out.gx = -out.gx;
        out.gy = -out.gy;
        out.gz = -out.gz;
      } else {
        out.d = out.d - ht;
      }
      return;
    }

    case 'transform': {
      const m = node.invMat!;
      const lx = m[0]! * x + m[1]! * y + m[2]! * z + m[3]!;
      const ly = m[4]! * x + m[5]! * y + m[6]! * z + m[7]!;
      const lz = m[8]! * x + m[9]! * y + m[10]! * z + m[11]!;
      evalNode(node.child!, lx, ly, lz, out, depth, scalarOnly);
      out.d *= node.scale!;
      const r = node.fwdRot!;
      const gx = out.gx, gy = out.gy, gz = out.gz;
      out.gx = r[0]! * gx + r[1]! * gy + r[2]! * gz;
      out.gy = r[3]! * gx + r[4]! * gy + r[5]! * gz;
      out.gz = r[6]! * gx + r[7]! * gy + r[8]! * gz;
      if (!node.isOrtho90) out.planar = false;
      return;
    }

    case 'mirror': {
      const ax = node.axis!;
      const piv = node.pivot!;
      let lx = x, ly = y, lz = z;
      let flip = false;
      if (ax === 0) { if (x < piv) { lx = 2 * piv - x; flip = true; } }
      else if (ax === 1) { if (y < piv) { ly = 2 * piv - y; flip = true; } }
      else { if (z < piv) { lz = 2 * piv - z; flip = true; } }
      evalNode(node.child!, lx, ly, lz, out, depth, scalarOnly);
      if (flip) {
        if (ax === 0) out.gx = -out.gx;
        else if (ax === 1) out.gy = -out.gy;
        else out.gz = -out.gz;
      }
      return;
    }

    case 'radial': {
      const ax = node.axis!;
      const cx = node.center![0], cy = node.center![1], cz = node.center![2];
      const count = node.count!;
      const dx = x - cx, dy = y - cy, dz = z - cz;
      const u = ax === 0 ? dy : dx;
      const v = ax === 2 ? dy : dz;
      const w = ax === 0 ? dx : ax === 1 ? dy : dz;

      if (!node.useExplicitUnion) {
        const best = EVAL_POOL_A[depth]!;
        const cand = EVAL_POOL_B[depth]!;
        const cosArr = node.radialCos!;
        const sinArr = node.radialSin!;
        const sector = (2 * Math.PI) / count;
        const rawA = Math.atan2(v, u);
        const baseIdx = ((Math.round(rawA / sector) % count) + count) % count;
        const sectorCount = count <= 3 ? count : 3;
        for (let k = 0; k < sectorCount; k++) {
          const i = count <= 3 ? k : (baseIdx + k - 1 + count) % count;
          const c = cosArr[i]!;
          const s = sinArr[i]!;
          const lu = u * c + v * s;
          const lv = -u * s + v * c;
          const lx = ax === 0 ? cx + w : cx + lu;
          const ly = ax === 0 ? cy + lu : ax === 1 ? cy + w : cy + lv;
          const lz = ax === 2 ? cz + w : cz + lv;
          evalNode(node.child!, lx, ly, lz, cand, depth + 1, scalarOnly);
          if (k === 0 || cand.d < best.d) {
            const gu = ax === 0 ? cand.gy : cand.gx;
            const gv = ax === 2 ? cand.gy : cand.gz;
            const gw = ax === 0 ? cand.gx : ax === 1 ? cand.gy : cand.gz;
            const rgu = gu * c - gv * s;
            const rgv = gu * s + gv * c;
            cand.gx = ax === 0 ? gw : rgu;
            cand.gy = ax === 0 ? rgu : ax === 1 ? gw : rgv;
            cand.gz = ax === 2 ? gw : rgv;
            if (Math.abs(s) > 1e-12 && Math.abs(c) > 1e-12) cand.planar = false;
            copyEval(best, cand);
          }
        }
        copyEval(out, best);
      } else {
        const best = EVAL_POOL_A[depth]!;
        const cand = EVAL_POOL_B[depth]!;
        const cosArr = node.radialCos!;
        const sinArr = node.radialSin!;
        for (let i = 0; i < count; i++) {
          const c = cosArr[i]!;
          const s = sinArr[i]!;
          const lu = u * c + v * s;
          const lv = -u * s + v * c;
          const lx = ax === 0 ? cx + w : cx + lu;
          const ly = ax === 0 ? cy + lu : ax === 1 ? cy + w : cy + lv;
          const lz = ax === 2 ? cz + w : cz + lv;
          evalNode(node.child!, lx, ly, lz, cand, depth + 1, scalarOnly);
          if (i === 0 || cand.d < best.d) {
            const gu = ax === 0 ? cand.gy : cand.gx;
            const gv = ax === 2 ? cand.gy : cand.gz;
            const gw = ax === 0 ? cand.gx : ax === 1 ? cand.gy : cand.gz;
            const rgu = gu * c - gv * s;
            const rgv = gu * s + gv * c;
            cand.gx = ax === 0 ? gw : rgu;
            cand.gy = ax === 0 ? rgu : ax === 1 ? gw : rgv;
            cand.gz = ax === 2 ? gw : rgv;
            if (Math.abs(s) > 1e-12 && Math.abs(c) > 1e-12) cand.planar = false;
            copyEval(best, cand);
          }
        }
        copyEval(out, best);
      }
      return;
    }

    case 'paint': {
      evalNode(node.child!, x, y, z, out, depth, scalarOnly);
      const mf = node.matField!;
      out.hasPaintField = true;
      if (mf.kind === 'solid') {
        out.mat = mf.matId;
        out.varyingMat = false;
      } else if (mf.kind === 'stripes') {
        let c = 0;
        switch (mf.coord) {
          case 0: c = out.u; break;
          case 1: c = out.v; break;
          case 2: c = out.theta; break;
          case 3: c = x; break;
          case 4: c = y; break;
          case 5: c = z; break;
        }
        let m = (c + mf.phase) % mf.totalPeriod;
        if (m < 0) m += mf.totalPeriod;
        let acc = 0;
        let chosen = mf.matIds[mf.matIds.length - 1]!;
        for (let i = 0; i < mf.widths.length; i++) {
          acc += mf.widths[i]!;
          if (m < acc) {
            chosen = mf.matIds[i]!;
            break;
          }
        }
        out.mat = chosen;
        out.varyingMat = true;
      } else if (mf.kind === 'inlay') {
        if (mf.alwaysHit) {
          out.mat = mf.matId;
          out.flags |= mf.protectedFlag;
          out.varyingMat = false;
        } else {
          const maskRes = EVAL_POOL_A[depth]!;
          evalNode(mf.mask, x, y, z, maskRes, depth + 1, true);
          if (maskRes.d <= INLAY_MASK_EPS) {
            out.mat = mf.matId;
            out.flags |= mf.protectedFlag;
            out.varyingMat = false;
            if (mf.hitRef && out.d <= OCCUPANCY_EPS) mf.hitRef.touched = true;
          }
        }
      } else if (!scalarOnly) {
        const len = Math.hypot(out.gx, out.gy, out.gz);
        if (len > 1e-8) {
          const dot = (out.gx * mf.dx + out.gy * mf.dy + out.gz * mf.dz) / len;
          if (dot >= mf.minDot) {
            out.mat = mf.matId;
            out.flags |= mf.protectedFlag;
            out.varyingMat = false;
          }
        }
      }
      return;
    }

    case 'stamp':
    case 'scatter':
      evalNode(node.child!, x, y, z, out, depth, scalarOnly);
      return;

    case 'normalTransfer': {
      evalNode(node.child!, x, y, z, out, depth, scalarOnly);
      // Occupancy & matId come 100% from detail.
      if (!scalarOnly && !_skipNormalTransfer && node.weight! > 0) {
        const env = EVAL_POOL_A[depth]!;
        evalNode(node.envelope!, x, y, z, env, depth + 1, false);
        const dl = Math.hypot(out.gx, out.gy, out.gz);
        const el = Math.hypot(env.gx, env.gy, env.gz);
        if (dl > 1e-8 && el > 1e-8) {
          const w = node.weight!;
          const nx = (out.gx / dl) * (1 - w) + (env.gx / el) * w;
          const ny = (out.gy / dl) * (1 - w) + (env.gy / el) * w;
          const nz = (out.gz / dl) * (1 - w) + (env.gz / el) * w;
          out.gx = nx;
          out.gy = ny;
          out.gz = nz;
          out.normalTransferred = true;
          out.planar = false;
        }
      }
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// True Distance-Only Scalar Evaluator & DAG Constant-Material Inspection
// (Read-only additive optimization; compileScene behavior is untouched.)
// ---------------------------------------------------------------------------

function evalPoly2DDist(poly: Poly2DCompiled, px: number, py: number, skipRZeroAxis = false): number {
  const n = poly.count;
  const xs = poly.xs;
  const ys = poly.ys;
  let minD2 = Infinity;
  let inside = false;

  let j = n - 1;
  for (let i = 0; i < n; i++) {
    const ax = xs[j]!;
    const ay = ys[j]!;
    const bx = xs[i]!;
    const by = ys[i]!;
    const ex = bx - ax;
    const ey = by - ay;
    if (!skipRZeroAxis || Math.abs(ax) > 1e-6 || Math.abs(bx) > 1e-6) {
      const wx = px - ax;
      const wy = py - ay;
      const ee = ex * ex + ey * ey;
      let t = ee > 1e-18 ? (wx * ex + wy * ey) / ee : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const dx = wx - ex * t;
      const dy = wy - ey * t;
      const d2 = dx * dx + dy * dy;
      if (d2 < minD2) minD2 = d2;
    }
    if ((ay > py) !== (by > py) && px < ax + ((py - ay) * ex) / (by - ay)) {
      inside = !inside;
    }
    j = i;
  }

  return (inside ? -1 : 1) * Math.sqrt(minD2);
}

function evalRoundConeDist(
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  r1: number, r2: number,
  px: number, py: number, pz: number,
): number {
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const pax = px - ax, pay = py - ay, paz = pz - az;
  const l2 = bax * bax + bay * bay + baz * baz;
  if (l2 < 1e-12) {
    return Math.hypot(pax, pay, paz) - (r1 > r2 ? r1 : r2);
  }
  const l = Math.sqrt(l2);
  if (Math.abs(r1 - r2) >= l - 1e-6) {
    if (r1 >= r2) return Math.hypot(pax, pay, paz) - r1;
    return Math.hypot(px - bx, py - by, pz - bz) - r2;
  }
  const invL = 1 / l;
  const dx = bax * invL, dy = bay * invL, dz = baz * invL;
  const y = pax * dx + pay * dy + paz * dz;
  const qx = Math.hypot(pax - dx * y, pay - dy * y, paz - dz * y);
  const b = (r1 - r2) * invL;
  const a = Math.sqrt(Math.max(0, 1 - b * b));
  const k = qx * (-b) + y * a;
  if (k < 0) return Math.hypot(qx, y) - r1;
  if (k > a * l) return Math.hypot(px - bx, py - by, pz - bz) - r2;
  return qx * a + y * b - r1;
}

function evalLoftShape2DDist(shape: CompiledLoftShape, u: number, v: number): number {
  if (shape.kind === 'rect') {
    const qx = Math.abs(u) - (shape.hw - shape.r);
    const qy = Math.abs(v) - (shape.hh - shape.r);
    const ox = qx > 0 ? qx : 0;
    const oy = qy > 0 ? qy : 0;
    const ol = Math.hypot(ox, oy);
    return (ol > 0 ? ol : qx >= qy ? qx : qy) - shape.r;
  }
  if (shape.kind === 'ellipse') {
    return (Math.hypot(u / shape.rx, v / shape.ry) - 1) * shape.minR;
  }
  return evalPoly2DDist(shape.poly, u, v, false);
}

/**
 * True distance-only scalar evaluator: skips gradient, atan2, refCurve, paint,
 * stamp, scatter, and normalTransfer work completely.
 */
function evalScalarNode(node: CompiledNode, x: number, y: number, z: number): number {
  switch (node.kind) {
    case 'box': {
      const qx = Math.abs(x) - node.hx!;
      const qy = Math.abs(y) - node.hy!;
      const qz = Math.abs(z) - node.hz!;
      const ox = qx > 0 ? qx : 0;
      const oy = qy > 0 ? qy : 0;
      const oz = qz > 0 ? qz : 0;
      const outLen = Math.hypot(ox, oy, oz);
      let d = outLen > 0 ? outLen : qx >= qy && qx >= qz ? qx : qy >= qz ? qy : qz;
      const ch = node.chamfer!;
      if (ch > 0) {
        const cxy = (qx + qy + ch) * INV_SQRT2;
        if (cxy > d) d = cxy;
        const cyz = (qy + qz + ch) * INV_SQRT2;
        if (cyz > d) d = cyz;
        const cxz = (qx + qz + ch) * INV_SQRT2;
        if (cxz > d) d = cxz;
        const cxyz = (qx + qy + qz + 2 * ch) * INV_SQRT3;
        if (cxyz > d) d = cxyz;
        return d;
      }
      return d - node.radius!;
    }

    case 'plane':
      return node.nx! * x + node.ny! * y + node.nz! * z - node.offset!;

    case 'ellipsoid':
      if (node.exact) return Math.hypot(x, y, z) - node.rx!;
      return (Math.hypot(x / node.rx!, y / node.ry!, z / node.rz!) - 1) * node.minR!;

    case 'cylinder': {
      const ax = node.axis!;
      let u: number, v: number, w: number;
      if (ax === 2) { u = x; v = y; w = z; }
      else if (ax === 1) { u = x; v = z; w = y; }
      else { u = y; v = z; w = x; }
      const h = node.halfH!, r1 = node.rBot!, r2 = node.rTop!, rad = node.radius!;
      const q0 = Math.hypot(u, v);
      const k2x = r2 - r1;
      const k2y = 2 * h;
      const k2Len2 = k2x * k2x + k2y * k2y;
      const rCap = w < 0 ? r1 : r2;
      const caX = q0 - (q0 < rCap ? q0 : rCap);
      const caY = Math.abs(w) - h;
      let t = k2Len2 > 1e-18 ? ((r2 - q0) * k2x + (h - w) * k2y) / k2Len2 : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const cbX = q0 - r2 + k2x * t;
      const cbY = w - h + k2y * t;
      const s = cbX < 0 && caY < 0 ? -1 : 1;
      const ca2 = caX * caX + caY * caY;
      const cb2 = cbX * cbX + cbY * cbY;
      return s * Math.sqrt(ca2 <= cb2 ? ca2 : cb2) - rad;
    }

    case 'extrude': {
      const ax = node.axis!;
      let u: number, v: number, w: number;
      if (ax === 2) { u = x; v = y; w = z; }
      else if (ax === 1) { u = x; v = z; w = y; }
      else { u = y; v = z; w = x; }
      const halfH = node.halfH!;
      const bevel = node.radius!;
      const taper = node.taper!;
      const poly = node.poly!;
      let d2: number;
      if (Math.abs(taper) > 1e-9 && halfH > 1e-9) {
        const rawS = 1 - taper * (w / halfH);
        const s = rawS > 0.05 ? rawS : 0.05;
        d2 = evalPoly2DDist(poly, u / s, v / s, false) * s;
      } else {
        d2 = evalPoly2DDist(poly, u, v, false);
      }
      const dw = Math.abs(w) - halfH;
      const ox = d2 > 0 ? d2 : 0;
      const oy = dw > 0 ? dw : 0;
      const ol = Math.hypot(ox, oy);
      return (ol > 0 ? ol : d2 > dw ? d2 : dw) - bevel;
    }

    case 'revolve':
      return evalPoly2DDist(node.poly!, Math.hypot(x, y), z, true);

    case 'sweep': {
      const n = node.sweepCount!;
      const pts = node.sweepPts!;
      const rads = node.sweepRads!;
      const smooth = node.sweepSmooth!;
      let accD = Infinity;
      for (let i = 0; i < n - 1; i++) {
        const i0 = i * 3, i1 = i0 + 3;
        const segD = evalRoundConeDist(
          pts[i0]!, pts[i0 + 1]!, pts[i0 + 2]!,
          pts[i1]!, pts[i1 + 1]!, pts[i1 + 2]!,
          rads[i]!, rads[i + 1]!,
          x, y, z,
        );
        if (i === 0) {
          accD = segD;
        } else if (smooth > 0) {
          let h = 0.5 + (0.5 * (segD - accD)) / smooth;
          if (h < 0) h = 0;
          else if (h > 1) h = 1;
          accD = segD * (1 - h) + accD * h - smooth * h * (1 - h);
        } else if (segD < accD) {
          accD = segD;
        }
      }
      return accD;
    }

    case 'loft': {
      const ax = node.axis!;
      let u: number, v: number, w: number;
      if (ax === 2) { u = x; v = y; w = z; }
      else if (ax === 1) { u = x; v = z; w = y; }
      else { u = y; v = z; w = x; }
      const secs = node.loftSections!;
      const last = secs.length - 1;
      const pFirst = secs[0]!.pos;
      const pLast = secs[last]!.pos;
      let dInterp: number;
      if (w <= pFirst) {
        dInterp = evalLoftShape2DDist(secs[0]!.shape, u, v);
      } else if (w >= pLast) {
        dInterp = evalLoftShape2DDist(secs[last]!.shape, u, v);
      } else {
        let idx = 0;
        while (idx < last - 1 && w > secs[idx + 1]!.pos) idx++;
        const s0 = secs[idx]!;
        const s1 = secs[idx + 1]!;
        const t = (w - s0.pos) / (s1.pos - s0.pos);
        const d0 = evalLoftShape2DDist(s0.shape, u, v);
        const d1 = evalLoftShape2DDist(s1.shape, u, v);
        dInterp = d0 + (d1 - d0) * t;
      }
      const dw = w < pFirst ? pFirst - w : w > pLast ? w - pLast : Math.max(pFirst - w, w - pLast);
      return dw >= dInterp ? dw : dInterp;
    }

    case 'union': {
      const children = node.children!;
      const bl = node.blend!;
      let accD = evalScalarNode(children[0]!, x, y, z);
      for (let i = 1; i < children.length; i++) {
        const bd = evalScalarNode(children[i]!, x, y, z);
        if (bl.kind === 0) {
          if (bd < accD) accD = bd;
        } else if (bl.kind === 1) {
          const k = bl.k;
          let h = 0.5 + (0.5 * (bd - accD)) / k;
          if (h < 0) h = 0;
          else if (h > 1) h = 1;
          accD = bd * (1 - h) + accD * h - k * h * (1 - h);
        } else {
          const ch = (accD + bd - bl.k) * INV_SQRT2;
          const m = accD < bd ? accD : bd;
          accD = ch < m ? ch : m;
        }
      }
      return accD;
    }

    case 'subtract': {
      const da = evalScalarNode(node.child!, x, y, z);
      const db = evalScalarNode(node.other!, x, y, z);
      const negB = -db;
      const bl = node.blend!;
      if (bl.kind === 0) return negB > da ? negB : da;
      if (bl.kind === 1) {
        const k = bl.k;
        let h = 0.5 - (0.5 * (da + db)) / k;
        if (h < 0) h = 0;
        else if (h > 1) h = 1;
        return da * (1 - h) + negB * h + k * h * (1 - h);
      }
      const ch = (da + negB + bl.k) * INV_SQRT2;
      return ch >= da && ch >= negB ? ch : negB > da ? negB : da;
    }

    case 'intersect': {
      const da = evalScalarNode(node.child!, x, y, z);
      const db = evalScalarNode(node.other!, x, y, z);
      const bl = node.blend!;
      if (bl.kind === 0) return db > da ? db : da;
      if (bl.kind === 1) {
        const k = bl.k;
        let h = 0.5 - (0.5 * (db - da)) / k;
        if (h < 0) h = 0;
        else if (h > 1) h = 1;
        return db * (1 - h) + da * h + k * h * (1 - h);
      }
      const ch = (da + db + bl.k) * INV_SQRT2;
      return ch >= da && ch >= db ? ch : db > da ? db : da;
    }

    case 'offset':
      return evalScalarNode(node.child!, x, y, z) - node.distance!;

    case 'shell':
      return Math.abs(evalScalarNode(node.child!, x, y, z)) - node.thickness! * 0.5;

    case 'transform': {
      const m = node.invMat!;
      const lx = m[0]! * x + m[1]! * y + m[2]! * z + m[3]!;
      const ly = m[4]! * x + m[5]! * y + m[6]! * z + m[7]!;
      const lz = m[8]! * x + m[9]! * y + m[10]! * z + m[11]!;
      return evalScalarNode(node.child!, lx, ly, lz) * node.scale!;
    }

    case 'mirror': {
      const ax = node.axis!;
      const piv = node.pivot!;
      let lx = x, ly = y, lz = z;
      if (ax === 0) { if (x < piv) lx = 2 * piv - x; }
      else if (ax === 1) { if (y < piv) ly = 2 * piv - y; }
      else { if (z < piv) lz = 2 * piv - z; }
      return evalScalarNode(node.child!, lx, ly, lz);
    }

    case 'radial': {
      const ax = node.axis!;
      const cx = node.center![0], cy = node.center![1], cz = node.center![2];
      const count = node.count!;
      const dx = x - cx, dy = y - cy, dz = z - cz;
      const u = ax === 0 ? dy : dx;
      const v = ax === 2 ? dy : dz;
      const w = ax === 0 ? dx : ax === 1 ? dy : dz;
      const cosArr = node.radialCos!;
      const sinArr = node.radialSin!;
      let bestD = Infinity;
      if (!node.useExplicitUnion) {
        const sector = (2 * Math.PI) / count;
        const rawA = Math.atan2(v, u);
        const baseIdx = ((Math.round(rawA / sector) % count) + count) % count;
        const sectorCount = count <= 3 ? count : 3;
        for (let k = 0; k < sectorCount; k++) {
          const i = count <= 3 ? k : (baseIdx + k - 1 + count) % count;
          const c = cosArr[i]!;
          const s = sinArr[i]!;
          const lu = u * c + v * s;
          const lv = -u * s + v * c;
          const lx = ax === 0 ? cx + w : cx + lu;
          const ly = ax === 0 ? cy + lu : ax === 1 ? cy + w : cy + lv;
          const lz = ax === 2 ? cz + w : cz + lv;
          const d = evalScalarNode(node.child!, lx, ly, lz);
          if (d < bestD) bestD = d;
        }
      } else {
        for (let i = 0; i < count; i++) {
          const c = cosArr[i]!;
          const s = sinArr[i]!;
          const lu = u * c + v * s;
          const lv = -u * s + v * c;
          const lx = ax === 0 ? cx + w : cx + lu;
          const ly = ax === 0 ? cy + lu : ax === 1 ? cy + w : cy + lv;
          const lz = ax === 2 ? cz + w : cz + lv;
          const d = evalScalarNode(node.child!, lx, ly, lz);
          if (d < bestD) bestD = d;
        }
      }
      return bestD;
    }

    case 'paint':
    case 'stamp':
    case 'scatter':
    case 'normalTransfer':
      return evalScalarNode(node.child!, x, y, z);
  }
}

/**
 * DAG-certified constant material ID inspection over a pruned tile DAG.
 * Returns `> 0` iff the subtree contains NO `paint` / `cutMat` / multi-material /
 * varying-stripe branches inside the tile, `0` otherwise.
 */
function inspectConstantMat(node: CompiledNode, defaultMatId: number): number {
  switch (node.kind) {
    case 'box':
    case 'plane':
    case 'ellipsoid':
    case 'cylinder':
    case 'extrude':
    case 'revolve':
    case 'sweep':
    case 'loft':
      return node.matId !== 0 ? node.matId : defaultMatId;

    case 'union': {
      const children = node.children!;
      if (children.length === 0) return 0;
      const first = inspectConstantMat(children[0]!, defaultMatId);
      if (first === 0) return 0;
      for (let i = 1; i < children.length; i++) {
        if (inspectConstantMat(children[i]!, defaultMatId) !== first) return 0;
      }
      return first;
    }

    case 'subtract':
      if (node.matId !== 0) return 0;
      return inspectConstantMat(node.child!, defaultMatId);

    case 'intersect': {
      const a = inspectConstantMat(node.child!, defaultMatId);
      if (a === 0) return 0;
      return inspectConstantMat(node.other!, defaultMatId) === a ? a : 0;
    }

    case 'paint':
      return 0;

    case 'offset':
    case 'shell':
    case 'transform':
    case 'mirror':
    case 'radial':
    case 'stamp':
    case 'scatter':
    case 'normalTransfer':
      return inspectConstantMat(node.child!, defaultMatId);
  }
}

/** True iff the pruned tile DAG contains any spatially varying paint (`stripes`/`inlay`/`face`) or `cutMat` branch. */
function hasVaryingPaintOrCutMat(node: CompiledNode): boolean {
  switch (node.kind) {
    case 'paint':
      return node.matField!.kind !== 'solid' || hasVaryingPaintOrCutMat(node.child!);
    case 'subtract':
      return node.matId !== 0 || hasVaryingPaintOrCutMat(node.child!) || hasVaryingPaintOrCutMat(node.other!);
    case 'intersect':
      return hasVaryingPaintOrCutMat(node.child!) || hasVaryingPaintOrCutMat(node.other!);
    case 'union': {
      const children = node.children!;
      for (let i = 0; i < children.length; i++) {
        if (hasVaryingPaintOrCutMat(children[i]!)) return true;
      }
      return false;
    }
    case 'offset':
    case 'shell':
    case 'transform':
    case 'mirror':
    case 'radial':
    case 'stamp':
    case 'scatter':
    case 'normalTransfer':
      return hasVaryingPaintOrCutMat(node.child!);
    default:
      return false;
  }
}

let _skipNormalTransfer = false;

export const lastCompiledSceneByVolume = new WeakMap<AuthoredVolumeIR, SceneIR>();

export interface PartWorldEval {
  d: number;
  geoN: Vec3;
  shadeN: Vec3;
  /** True unnormalized world-space geometric gradient magnitude `||∇d||`. */
  gradLen: number;
  planar: boolean;
  isOrtho90: boolean;
  inSmin: boolean;
  normalTransferred: boolean;
  matId: number;
  varyingMat: boolean;
  protectedFlag: boolean;
}

export interface PartStampExport {
  readonly op: StampOp;
  readonly legendIds: Record<string, number>;
  readonly localToPart: Mat4;
  readonly partToLocal: Mat4;
  evalOwnerScalarAtLocal(lx: number, ly: number, lz: number): number;
}

export interface PartScatterExport {
  readonly op: ScatterOp;
  readonly matId: number;
  readonly localToPart: Mat4;
  readonly partToLocal: Mat4;
  evalOwnerScalarAtLocal(lx: number, ly: number, lz: number): number;
  evalMaskScalarAtLocal(lx: number, ly: number, lz: number): number;
}

// ---------------------------------------------------------------------------
// Strictly Conservative [dLo, dHi] Interval Material Prover & Sub-DAG Pruner
// Conservative interval material certification (zero false certifications, zero-alloc residual)
// ---------------------------------------------------------------------------

const INTERVAL_ROUND_EPS = 1e-5;
const INTERVAL_TIE_EPS = 1e-6;

export interface CertifiedMatResult {
  /** > 0 iff matId, protectedFlag, and normalTransferred are ALL provably constant over the entire query box Q. */
  readonly matId: number;
  readonly protectedFlag: boolean;
  readonly normalTransferred: boolean;
}

export interface MatEvalOut {
  matId: number;
  protectedFlag: boolean;
  normalTransferred: boolean;
}

export interface ResidualMatEvaluator {
  /**
   * Zero-allocation material evaluation on a provably sound interval-pruned sub-DAG for Q.
   * Executes the EXACT same eval #1 + Newton projection eval #2 protocol as raster-cpu.ts:1269-1288:
   *   - first eval at (wx, wy, wz)
   *   - if Math.abs(d) > 1e-4 && gradLen > 1e-8:
   *       step = clamp(d / Math.max(gradLen, 0.25), -epsClamp, epsClamp)
   *       second eval at (wx - nx * step, wy - ny * step, wz - nz * step)
   *   - writes matId, protectedFlag, normalTransferred into `out`
   * Returns number of SDF evals executed (1 or 2).
   */
  evalMaterialAtWorld(
    wx: number,
    wy: number,
    wz: number,
    epsClamp: number,
    out: MatEvalOut,
  ): number;
}

/** Tri-state constant tracking over a query box: -1 = unknown, >= 0 = constant value (mat 0 = inherit). */
interface BoxSummary {
  readonly dLo: number;
  readonly dHi: number;
  readonly matConst: number;
  readonly protConst: -1 | 0 | 1;
  readonly ntConst: -1 | 0 | 1;
  readonly pruned: CompiledNode;
}

interface InlayMaskResult {
  readonly status: 'miss' | 'hit' | 'partial';
  readonly pruned: CompiledNode | null;
}

function absMin(a: number, b: number): number {
  return a > 0 ? a : b < 0 ? -b : 0;
}

function absMax(a: number, b: number): number {
  const aa = Math.abs(a);
  const ab = Math.abs(b);
  return aa > ab ? aa : ab;
}

function distBoxToAABB(
  x0: number, x1: number,
  y0: number, y1: number,
  z0: number, z1: number,
  b: AABB3,
): number {
  const dx = x1 < b.minX ? b.minX - x1 : x0 > b.maxX ? x0 - b.maxX : 0;
  const dy = y1 < b.minY ? b.minY - y1 : y0 > b.maxY ? y0 - b.maxY : 0;
  const dz = z1 < b.minZ ? b.minZ - z1 : z0 > b.maxZ ? z0 - b.maxZ : 0;
  return Math.hypot(dx, dy, dz);
}

function evalBoxDistScalar(
  hx: number, hy: number, hz: number,
  radius: number, chamfer: number,
  x: number, y: number, z: number,
): number {
  const qx = Math.abs(x) - hx;
  const qy = Math.abs(y) - hy;
  const qz = Math.abs(z) - hz;
  const ox = qx > 0 ? qx : 0;
  const oy = qy > 0 ? qy : 0;
  const oz = qz > 0 ? qz : 0;
  const outLen = Math.hypot(ox, oy, oz);
  let d = outLen > 0 ? outLen : qx >= qy && qx >= qz ? qx : qy >= qz ? qy : qz;
  if (chamfer > 0) {
    const cxy = (qx + qy + chamfer) * INV_SQRT2;
    if (cxy > d) d = cxy;
    const cyz = (qy + qz + chamfer) * INV_SQRT2;
    if (cyz > d) d = cyz;
    const cxz = (qx + qz + chamfer) * INV_SQRT2;
    if (cxz > d) d = cxz;
    const cxyz = (qx + qy + qz + 2 * chamfer) * INV_SQRT3;
    if (cxyz > d) d = cxyz;
    return d;
  }
  return d - radius;
}

function evalCylinderDistScalar(
  h: number, r1: number, r2: number, rad: number,
  u: number, v: number, w: number,
): number {
  const q0 = Math.hypot(u, v);
  const k2x = r2 - r1;
  const k2y = 2 * h;
  const k2Len2 = k2x * k2x + k2y * k2y;
  const rCap = w < 0 ? r1 : r2;
  const caX = q0 - (q0 < rCap ? q0 : rCap);
  const caY = Math.abs(w) - h;
  let t = k2Len2 > 1e-18 ? ((r2 - q0) * k2x + (h - w) * k2y) / k2Len2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cbX = q0 - r2 + k2x * t;
  const cbY = w - h + k2y * t;
  const s = cbX < 0 && caY < 0 ? -1 : 1;
  const ca2 = caX * caX + caY * caY;
  const cb2 = cbX * cbX + cbY * cbY;
  return s * Math.sqrt(ca2 <= cb2 ? ca2 : cb2) - rad;
}

/**
 * Provably unit-length (always > 1e-8) gradient check for `normalTransfer`.
 * Deliberately excludes `cylinder` because on the axis (q0 === 0, r < h) evalCylinder emits (0,0,0).
 */
function hasGuaranteedUnitGrad(node: CompiledNode): boolean {
  switch (node.kind) {
    case 'box':
    case 'plane':
      return true;
    case 'ellipsoid':
      return node.exact;
    case 'transform':
    case 'mirror':
    case 'offset':
    case 'shell':
    case 'paint':
    case 'stamp':
    case 'scatter':
      return hasGuaranteedUnitGrad(node.child!);
    case 'union':
      return node.blend!.kind === 0 && node.children!.every(hasGuaranteedUnitGrad);
    case 'subtract':
    case 'intersect':
      return (
        node.blend!.kind === 0 &&
        hasGuaranteedUnitGrad(node.child!) &&
        hasGuaranteedUnitGrad(node.other!)
      );
    default:
      return false;
  }
}

function stripeBandIndex(m: number, widths: Float64Array): number {
  let acc = 0;
  for (let i = 0; i < widths.length; i++) {
    acc += widths[i]!;
    if (m < acc) return i;
  }
  return widths.length - 1;
}

function allSameMatId(matIds: Uint8Array): number {
  if (matIds.length === 0) return -1;
  const first = matIds[0]!;
  for (let i = 1; i < matIds.length; i++) {
    if (matIds[i] !== first) return -1;
  }
  return first;
}

function evalInlayMaskOnBox(
  mask: CompiledNode,
  x0: number, x1: number,
  y0: number, y1: number,
  z0: number, z1: number,
  eps: number,
  tol: number,
  buildPruned: boolean,
): InlayMaskResult {
  switch (mask.kind) {
    case 'union':
      if (mask.blend!.kind === 0 && mask.children) {
        const children = mask.children;
        const kept: CompiledNode[] = [];
        let changed = false;
        for (let i = 0; i < children.length; i++) {
          const child = children[i]!;
          const res = evalInlayMaskOnBox(child, x0, x1, y0, y1, z0, z1, eps, tol, buildPruned);
          if (res.status === 'hit') {
            return { status: 'hit', pruned: null };
          }
          if (res.status === 'miss') {
            changed = true;
            continue;
          }
          const next = res.pruned ?? child;
          if (next !== child) changed = true;
          kept.push(next);
        }
        if (kept.length === 0) return { status: 'miss', pruned: null };
        if (!buildPruned) return { status: 'partial', pruned: mask };
        if (kept.length === 1) return { status: 'partial', pruned: kept[0]! };
        return {
          status: 'partial',
          pruned: changed ? { ...mask, children: kept } : mask,
        };
      }
      break;

    case 'transform': {
      const m = mask.invMat!;
      const cx = (x0 + x1) * 0.5;
      const cy = (y0 + y1) * 0.5;
      const cz = (z0 + z1) * 0.5;
      const hx = (x1 - x0) * 0.5;
      const hy = (y1 - y0) * 0.5;
      const hz = (z1 - z0) * 0.5;
      const ncx = m[0]! * cx + m[1]! * cy + m[2]! * cz + m[3]!;
      const ncy = m[4]! * cx + m[5]! * cy + m[6]! * cz + m[7]!;
      const ncz = m[8]! * cx + m[9]! * cy + m[10]! * cz + m[11]!;
      const nhx = Math.abs(m[0]!) * hx + Math.abs(m[1]!) * hy + Math.abs(m[2]!) * hz + INTERVAL_ROUND_EPS;
      const nhy = Math.abs(m[4]!) * hx + Math.abs(m[5]!) * hy + Math.abs(m[6]!) * hz + INTERVAL_ROUND_EPS;
      const nhz = Math.abs(m[8]!) * hx + Math.abs(m[9]!) * hy + Math.abs(m[10]!) * hz + INTERVAL_ROUND_EPS;
      const invS = 1 / mask.scale!;
      const res = evalInlayMaskOnBox(
        mask.child!,
        ncx - nhx, ncx + nhx,
        ncy - nhy, ncy + nhy,
        ncz - nhz, ncz + nhz,
        eps * invS,
        tol * invS,
        buildPruned,
      );
      if (res.status !== 'partial' || !buildPruned) return res;
      const nextChild = res.pruned ?? mask.child!;
      return {
        status: 'partial',
        pruned: nextChild === mask.child ? mask : { ...mask, child: nextChild },
      };
    }

    case 'mirror': {
      const ax = mask.axis!;
      const piv = mask.pivot!;
      let lx0 = x0, lx1 = x1, ly0 = y0, ly1 = y1, lz0 = z0, lz1 = z1;
      if (ax === 0) {
        if (x1 <= piv) { lx0 = 2 * piv - x1 - INTERVAL_ROUND_EPS; lx1 = 2 * piv - x0 + INTERVAL_ROUND_EPS; }
        else if (x0 < piv) { lx0 = piv; lx1 = Math.max(x1, 2 * piv - x0) + INTERVAL_ROUND_EPS; }
      } else if (ax === 1) {
        if (y1 <= piv) { ly0 = 2 * piv - y1 - INTERVAL_ROUND_EPS; ly1 = 2 * piv - y0 + INTERVAL_ROUND_EPS; }
        else if (y0 < piv) { ly0 = piv; ly1 = Math.max(y1, 2 * piv - y0) + INTERVAL_ROUND_EPS; }
      } else {
        if (z1 <= piv) { lz0 = 2 * piv - z1 - INTERVAL_ROUND_EPS; lz1 = 2 * piv - z0 + INTERVAL_ROUND_EPS; }
        else if (z0 < piv) { lz0 = piv; lz1 = Math.max(z1, 2 * piv - z0) + INTERVAL_ROUND_EPS; }
      }
      const res = evalInlayMaskOnBox(mask.child!, lx0, lx1, ly0, ly1, lz0, lz1, eps, tol, buildPruned);
      if (res.status !== 'partial' || !buildPruned) return res;
      const nextChild = res.pruned ?? mask.child!;
      return {
        status: 'partial',
        pruned: nextChild === mask.child ? mask : { ...mask, child: nextChild },
      };
    }

    case 'offset': {
      const d = mask.distance!;
      const res = evalInlayMaskOnBox(mask.child!, x0, x1, y0, y1, z0, z1, eps + d, tol, buildPruned);
      if (res.status !== 'partial' || !buildPruned) return res;
      const nextChild = res.pruned ?? mask.child!;
      return {
        status: 'partial',
        pruned: nextChild === mask.child ? mask : { ...mask, child: nextChild },
      };
    }

    case 'paint':
    case 'stamp':
    case 'scatter':
    case 'normalTransfer': {
      const res = evalInlayMaskOnBox(mask.child!, x0, x1, y0, y1, z0, z1, eps, tol, buildPruned);
      if (res.status !== 'partial' || !buildPruned) return res;
      return { status: 'partial', pruned: res.pruned ?? mask.child! };
    }
  }

  const s = analyzeNodeInBox(mask, x0, x1, y0, y1, z0, z1, buildPruned);
  if (s.dLo > eps + tol) return { status: 'miss', pruned: null };
  if (s.dHi <= eps - tol) return { status: 'hit', pruned: null };
  return { status: 'partial', pruned: s.pruned };
}

function analyzeNodeInBox(
  node: CompiledNode,
  x0: number, x1: number,
  y0: number, y1: number,
  z0: number, z1: number,
  buildPruned: boolean,
): BoxSummary {
  switch (node.kind) {
    case 'box': {
      const hx = node.hx!, hy = node.hy!, hz = node.hz!;
      const radius = node.radius!, chamfer = node.chamfer!;
      const qxLo = absMin(x0, x1) - hx;
      const qyLo = absMin(y0, y1) - hy;
      const qzLo = absMin(z0, z1) - hz;
      const oxLo = qxLo > 0 ? qxLo : 0;
      const oyLo = qyLo > 0 ? qyLo : 0;
      const ozLo = qzLo > 0 ? qzLo : 0;
      let dLo =
        oxLo > 0 || oyLo > 0 || ozLo > 0
          ? Math.hypot(oxLo, oyLo, ozLo)
          : Math.max(qxLo, qyLo, qzLo);
      if (chamfer > 0) {
        const cxyLo = (qxLo + qyLo + chamfer) * INV_SQRT2;
        if (cxyLo > dLo) dLo = cxyLo;
        const cyzLo = (qyLo + qzLo + chamfer) * INV_SQRT2;
        if (cyzLo > dLo) dLo = cyzLo;
        const cxzLo = (qxLo + qzLo + chamfer) * INV_SQRT2;
        if (cxzLo > dLo) dLo = cxzLo;
        const cxyzLo = (qxLo + qyLo + qzLo + 2 * chamfer) * INV_SQRT3;
        if (cxyzLo > dLo) dLo = cxyzLo;
      } else {
        dLo -= radius;
      }
      // evalBox is convex for all hx,hy,hz,radius,chamfer >= 0: exact max over B is at the 8 corners.
      let dHi = -Infinity;
      for (let ix = 0; ix < 2; ix++) {
        const x = ix === 0 ? x0 : x1;
        for (let iy = 0; iy < 2; iy++) {
          const y = iy === 0 ? y0 : y1;
          for (let iz = 0; iz < 2; iz++) {
            const z = iz === 0 ? z0 : z1;
            const d = evalBoxDistScalar(hx, hy, hz, radius, chamfer, x, y, z);
            if (d > dHi) dHi = d;
          }
        }
      }
      return {
        dLo: dLo - INTERVAL_ROUND_EPS,
        dHi: dHi + INTERVAL_ROUND_EPS,
        matConst: node.matId,
        protConst: 0,
        ntConst: 0,
        pruned: node,
      };
    }

    case 'plane': {
      const nx = node.nx!, ny = node.ny!, nz = node.nz!, offset = node.offset!;
      const dLo =
        (nx >= 0 ? nx * x0 : nx * x1) +
        (ny >= 0 ? ny * y0 : ny * y1) +
        (nz >= 0 ? nz * z0 : nz * z1) -
        offset;
      const dHi =
        (nx >= 0 ? nx * x1 : nx * x0) +
        (ny >= 0 ? ny * y1 : ny * y0) +
        (nz >= 0 ? nz * z1 : nz * z0) -
        offset;
      return {
        dLo: dLo - INTERVAL_ROUND_EPS,
        dHi: dHi + INTERVAL_ROUND_EPS,
        matConst: node.matId,
        protConst: 0,
        ntConst: 0,
        pruned: node,
      };
    }

    case 'ellipsoid': {
      if (node.exact) {
        const r = node.rx!;
        const dLo = Math.hypot(absMin(x0, x1), absMin(y0, y1), absMin(z0, z1)) - r;
        const dHi = Math.hypot(absMax(x0, x1), absMax(y0, y1), absMax(z0, z1)) - r;
        return {
          dLo: dLo - INTERVAL_ROUND_EPS,
          dHi: dHi + INTERVAL_ROUND_EPS,
          matConst: node.matId,
          protConst: 0,
          ntConst: 0,
          pruned: node,
        };
      }
      // Stretched ellipsoid: exact lower bound, conservative dHi = +Infinity (never use 8-corner max).
      const rx = node.rx!, ry = node.ry!, rz = node.rz!, minR = node.minR!;
      const k0Lo = Math.hypot(absMin(x0, x1) / rx, absMin(y0, y1) / ry, absMin(z0, z1) / rz);
      return {
        dLo: (k0Lo - 1) * minR - INTERVAL_ROUND_EPS,
        dHi: Infinity,
        matConst: node.matId,
        protConst: 0,
        ntConst: 0,
        pruned: node,
      };
    }

    case 'cylinder': {
      const h = node.halfH!, r1 = node.rBot!, r2 = node.rTop!, rad = node.radius!, ax = node.axis!;
      let u0: number, u1: number, v0: number, v1: number, w0: number, w1: number;
      if (ax === 2) { u0 = x0; u1 = x1; v0 = y0; v1 = y1; w0 = z0; w1 = z1; }
      else if (ax === 1) { u0 = x0; u1 = x1; v0 = z0; v1 = z1; w0 = y0; w1 = y1; }
      else { u0 = y0; u1 = y1; v0 = z0; v1 = z1; w0 = x0; w1 = x1; }

      const q0Lo = Math.hypot(absMin(u0, u1), absMin(v0, v1));
      const dBotLo = -h - w1;
      const dTopLo = w0 - h;
      let dLo = dBotLo > dTopLo ? dBotLo : dTopLo;
      const rMax = r1 > r2 ? r1 : r2;
      const outR = q0Lo - rMax;
      if (outR > 0 || dLo > 0) {
        const dOuter = Math.hypot(outR > 0 ? outR : 0, dLo > 0 ? dLo : 0);
        if (dOuter > dLo) dLo = dOuter;
      }
      const snx = 2 * h;
      const sny = r1 - r2;
      const snLen = Math.hypot(snx, sny);
      if (snLen > 1e-12) {
        const wSide = sny >= 0 ? w0 - h : w1 - h;
        const dSideLo = ((q0Lo - r2) * snx + wSide * sny) / snLen;
        if (dSideLo > dLo) dLo = dSideLo;
      }
      dLo -= rad;

      // Exact Euclidean SDF of convex frustum/cylinder/cone (minus rad) is convex; guard degenerate h=0 & r1!=r2.
      let dHi = Infinity;
      if (!(h === 0 && r1 !== r2)) {
        dHi = -Infinity;
        for (let iu = 0; iu < 2; iu++) {
          const u = iu === 0 ? u0 : u1;
          for (let iv = 0; iv < 2; iv++) {
            const v = iv === 0 ? v0 : v1;
            for (let iw = 0; iw < 2; iw++) {
              const w = iw === 0 ? w0 : w1;
              const d = evalCylinderDistScalar(h, r1, r2, rad, u, v, w);
              if (d > dHi) dHi = d;
            }
          }
        }
        dHi += INTERVAL_ROUND_EPS;
      }
      return {
        dLo: dLo - INTERVAL_ROUND_EPS,
        dHi,
        matConst: node.matId,
        protConst: 0,
        ntConst: 0,
        pruned: node,
      };
    }

    case 'extrude': {
      // Untapered extrude has exact Euclidean distance to poly2D extruded along w, minus bevel:
      // outside its exact AABB, dist(box, bounds) is a provably conservative lower bound.
      // Tapered extrude is NOT Lipschitz-1/distance-exact across w, so return [-Infinity, +Infinity].
      if (node.taper === 0 && node.bounds) {
        const dist = distBoxToAABB(x0, x1, y0, y1, z0, z1, node.bounds);
        if (dist > 0) {
          return {
            dLo: dist - INTERVAL_ROUND_EPS,
            dHi: Infinity,
            matConst: node.matId,
            protConst: 0,
            ntConst: 0,
            pruned: node,
          };
        }
      }
      return { dLo: -Infinity, dHi: Infinity, matConst: node.matId, protConst: 0, ntConst: 0, pruned: node };
    }
    case 'revolve':
    case 'sweep':
    case 'loft': {
      return { dLo: -Infinity, dHi: Infinity, matConst: node.matId, protConst: 0, ntConst: 0, pruned: node };
    }

    case 'transform': {
      const m = node.invMat!;
      const cx = (x0 + x1) * 0.5;
      const cy = (y0 + y1) * 0.5;
      const cz = (z0 + z1) * 0.5;
      const hx = (x1 - x0) * 0.5;
      const hy = (y1 - y0) * 0.5;
      const hz = (z1 - z0) * 0.5;
      const ncx = m[0]! * cx + m[1]! * cy + m[2]! * cz + m[3]!;
      const ncy = m[4]! * cx + m[5]! * cy + m[6]! * cz + m[7]!;
      const ncz = m[8]! * cx + m[9]! * cy + m[10]! * cz + m[11]!;
      const nhx = Math.abs(m[0]!) * hx + Math.abs(m[1]!) * hy + Math.abs(m[2]!) * hz + INTERVAL_ROUND_EPS;
      const nhy = Math.abs(m[4]!) * hx + Math.abs(m[5]!) * hy + Math.abs(m[6]!) * hz + INTERVAL_ROUND_EPS;
      const nhz = Math.abs(m[8]!) * hx + Math.abs(m[9]!) * hy + Math.abs(m[10]!) * hz + INTERVAL_ROUND_EPS;
      const c = analyzeNodeInBox(
        node.child!,
        ncx - nhx, ncx + nhx,
        ncy - nhy, ncy + nhy,
        ncz - nhz, ncz + nhz,
        buildPruned,
      );
      const s = node.scale!;
      return {
        dLo: c.dLo * s,
        dHi: c.dHi * s,
        matConst: c.matConst,
        protConst: c.protConst,
        ntConst: c.ntConst,
        pruned: buildPruned && c.pruned !== node.child ? { ...node, child: c.pruned } : node,
      };
    }

    case 'mirror': {
      const ax = node.axis!;
      const piv = node.pivot!;
      let lx0 = x0, lx1 = x1, ly0 = y0, ly1 = y1, lz0 = z0, lz1 = z1;
      if (ax === 0) {
        if (x1 <= piv) { lx0 = 2 * piv - x1 - INTERVAL_ROUND_EPS; lx1 = 2 * piv - x0 + INTERVAL_ROUND_EPS; }
        else if (x0 < piv) { lx0 = piv; lx1 = Math.max(x1, 2 * piv - x0) + INTERVAL_ROUND_EPS; }
      } else if (ax === 1) {
        if (y1 <= piv) { ly0 = 2 * piv - y1 - INTERVAL_ROUND_EPS; ly1 = 2 * piv - y0 + INTERVAL_ROUND_EPS; }
        else if (y0 < piv) { ly0 = piv; ly1 = Math.max(y1, 2 * piv - y0) + INTERVAL_ROUND_EPS; }
      } else {
        if (z1 <= piv) { lz0 = 2 * piv - z1 - INTERVAL_ROUND_EPS; lz1 = 2 * piv - z0 + INTERVAL_ROUND_EPS; }
        else if (z0 < piv) { lz0 = piv; lz1 = Math.max(z1, 2 * piv - z0) + INTERVAL_ROUND_EPS; }
      }
      const c = analyzeNodeInBox(node.child!, lx0, lx1, ly0, ly1, lz0, lz1, buildPruned);
      return {
        dLo: c.dLo,
        dHi: c.dHi,
        matConst: c.matConst,
        protConst: c.protConst,
        ntConst: c.ntConst,
        pruned: buildPruned && c.pruned !== node.child ? { ...node, child: c.pruned } : node,
      };
    }

    case 'offset': {
      const c = analyzeNodeInBox(node.child!, x0, x1, y0, y1, z0, z1, buildPruned);
      const d = node.distance!;
      return {
        dLo: c.dLo - d,
        dHi: c.dHi - d,
        matConst: c.matConst,
        protConst: c.protConst,
        ntConst: c.ntConst,
        pruned: buildPruned && c.pruned !== node.child ? { ...node, child: c.pruned } : node,
      };
    }

    case 'shell': {
      const c = analyzeNodeInBox(node.child!, x0, x1, y0, y1, z0, z1, buildPruned);
      const ht = node.thickness! * 0.5;
      const absLo = c.dLo > 0 ? c.dLo : c.dHi < 0 ? -c.dHi : 0;
      return {
        dLo: absLo - ht,
        dHi: Infinity,
        matConst: c.matConst,
        protConst: c.protConst,
        ntConst: c.ntConst,
        pruned: buildPruned && c.pruned !== node.child ? { ...node, child: c.pruned } : node,
      };
    }

    case 'radial': {
      const ax = node.axis!;
      const cx = node.center![0], cy = node.center![1], cz = node.center![2];
      const u0 = (ax === 0 ? y0 - cy : x0 - cx);
      const u1 = (ax === 0 ? y1 - cy : x1 - cx);
      const v0 = (ax === 2 ? y0 - cy : z0 - cz);
      const v1 = (ax === 2 ? y1 - cy : z1 - cz);
      const maxR = Math.hypot(absMax(u0, u1), absMax(v0, v1)) + INTERVAL_ROUND_EPS;
      const lx0 = ax === 0 ? x0 : cx - maxR;
      const lx1 = ax === 0 ? x1 : cx + maxR;
      const ly0 = ax === 1 ? y0 : cy - maxR;
      const ly1 = ax === 1 ? y1 : cy + maxR;
      const lz0 = ax === 2 ? z0 : cz - maxR;
      const lz1 = ax === 2 ? z1 : cz + maxR;
      const c = analyzeNodeInBox(node.child!, lx0, lx1, ly0, ly1, lz0, lz1, buildPruned);
      return {
        dLo: c.dLo,
        dHi: c.dHi,
        matConst: c.matConst,
        protConst: c.protConst,
        ntConst: c.ntConst,
        pruned: buildPruned && c.pruned !== node.child ? { ...node, child: c.pruned } : node,
      };
    }

    case 'union': {
      const children = node.children!;
      const bl = node.blend!;
      const summaries: BoxSummary[] = new Array(children.length);
      let bestDLo = Infinity;
      let bestDHi = Infinity;
      for (let i = 0; i < children.length; i++) {
        const s = analyzeNodeInBox(children[i]!, x0, x1, y0, y1, z0, z1, buildPruned);
        summaries[i] = s;
        if (s.dLo < bestDLo) bestDLo = s.dLo;
        if (s.dHi < bestDHi) bestDHi = s.dHi;
      }

      if (bl.kind === 0) {
        // Hard union: eliminate strictly dominated branches, preserving original order on ties.
        const keptNodes: CompiledNode[] = [];
        let changed = false;
        let matConst = -2;
        let protConst: -2 | -1 | 0 | 1 = -2;
        let ntConst: -2 | -1 | 0 | 1 = -2;
        for (let i = 0; i < summaries.length; i++) {
          const s = summaries[i]!;
          if (s.dLo > bestDHi + INTERVAL_TIE_EPS) {
            changed = true;
            continue;
          }
          if (matConst === -2) matConst = s.matConst;
          else if (matConst !== s.matConst) matConst = -1;
          if (protConst === -2) protConst = s.protConst;
          else if (protConst !== s.protConst) protConst = -1;
          if (ntConst === -2) ntConst = s.ntConst;
          else if (ntConst !== s.ntConst) ntConst = -1;
          if (buildPruned) {
            if (s.pruned !== children[i]) changed = true;
            keptNodes.push(s.pruned);
          }
        }
        const finalMat = matConst === -2 ? -1 : matConst;
        const finalProt: -1 | 0 | 1 = protConst === -2 ? -1 : protConst;
        const finalNt: -1 | 0 | 1 = ntConst === -2 ? -1 : ntConst;
        let pruned: CompiledNode = node;
        if (buildPruned) {
          if (keptNodes.length === 1) pruned = keptNodes[0]!;
          else if (changed) pruned = { ...node, children: keptNodes };
        }
        return { dLo: bestDLo, dHi: bestDHi, matConst: finalMat, protConst: finalProt, ntConst: finalNt, pruned };
      }

      // Smooth / chamfer union: keep all branches conservatively; still certify identical constants.
      let matConst = summaries[0]!.matConst;
      let protConst: -1 | 0 | 1 = summaries[0]!.protConst;
      let ntConst: -1 | 0 | 1 = summaries[0]!.ntConst;
      let changed = summaries[0]!.pruned !== children[0];
      for (let i = 1; i < summaries.length; i++) {
        const s = summaries[i]!;
        if (s.matConst !== matConst) matConst = -1;
        if (s.protConst !== protConst) protConst = -1;
        if (s.ntConst !== ntConst) ntConst = -1;
        if (s.pruned !== children[i]) changed = true;
      }

      let dLo = bestDLo;
      let dHi = bestDHi;
      if (bl.kind === 1) {
        dLo = bestDLo - (children.length - 1) * 0.25 * bl.k;
      } else {
        const r = bl.k;
        let accLo = summaries[0]!.dLo;
        let accHi = summaries[0]!.dHi;
        for (let i = 1; i < summaries.length; i++) {
          const bLo = summaries[i]!.dLo;
          const bHi = summaries[i]!.dHi;
          const chLo = (accLo + bLo - r) * INV_SQRT2;
          const chHi = (accHi + bHi - r) * INV_SQRT2;
          accLo = Math.min(accLo, bLo, chLo);
          accHi = Math.min(accHi, bHi, chHi);
        }
        dLo = accLo;
        dHi = accHi;
      }
      return {
        dLo,
        dHi,
        matConst,
        protConst,
        ntConst,
        pruned: buildPruned && changed ? { ...node, children: summaries.map((s) => s.pruned) } : node,
      };
    }

    case 'subtract': {
      const a = analyzeNodeInBox(node.child!, x0, x1, y0, y1, z0, z1, buildPruned);
      const b = analyzeNodeInBox(node.other!, x0, x1, y0, y1, z0, z1, buildPruned);
      const bl = node.blend!;
      const cutMat = node.matId;

      if (bl.kind === 0) {
        // Hard subtract: max(dA, -dB). Always inherits flags & normalTransferred from base (evalNode lines 1500-1504).
        if (a.dLo + b.dLo > INTERVAL_TIE_EPS) {
          return a;
        }
        const dLo = Math.max(a.dLo, -b.dHi);
        const dHi = Math.max(a.dHi, -b.dLo);
        const pruned =
          buildPruned && (a.pruned !== node.child || b.pruned !== node.other)
            ? { ...node, child: a.pruned, other: b.pruned }
            : node;
        if (a.dHi + b.dHi < -INTERVAL_TIE_EPS) {
          return {
            dLo: -b.dHi,
            dHi: -b.dLo,
            matConst: cutMat !== 0 ? cutMat : a.matConst,
            protConst: a.protConst,
            ntConst: a.ntConst,
            pruned,
          };
        }
        const matConst = cutMat === 0 ? a.matConst : a.matConst === cutMat ? cutMat : -1;
        return { dLo, dHi, matConst, protConst: a.protConst, ntConst: a.ntConst, pruned };
      }

      const pruned =
        buildPruned && (a.pruned !== node.child || b.pruned !== node.other)
          ? { ...node, child: a.pruned, other: b.pruned }
          : node;
      if (bl.kind === 1) {
        const dLo = Math.max(a.dLo, -b.dHi);
        const dHi = Math.max(a.dHi, -b.dLo) + 0.25 * bl.k;
        let matConst: number;
        if (cutMat === 0) matConst = a.matConst;
        else if (a.dLo + b.dLo > INTERVAL_TIE_EPS) matConst = a.matConst;
        else if (a.dHi + b.dHi < -INTERVAL_TIE_EPS) matConst = cutMat;
        else matConst = a.matConst === cutMat ? cutMat : -1;
        return { dLo, dHi, matConst, protConst: a.protConst, ntConst: a.ntConst, pruned };
      }

      // Chamfer subtract: d = max(dA, -dB, ch); mat = cutMat only when -dB > dA AND -dB > ch.
      const chLo = (a.dLo - b.dHi + bl.k) * INV_SQRT2;
      const chHi = (a.dHi - b.dLo + bl.k) * INV_SQRT2;
      const dLo = Math.max(a.dLo, -b.dHi, chLo);
      const dHi = Math.max(a.dHi, -b.dLo, chHi);
      const matConst =
        cutMat === 0 || a.dLo + b.dLo > INTERVAL_TIE_EPS
          ? a.matConst
          : a.matConst === cutMat
            ? cutMat
            : -1;
      return { dLo, dHi, matConst, protConst: a.protConst, ntConst: a.ntConst, pruned };
    }

    case 'intersect': {
      const a = analyzeNodeInBox(node.child!, x0, x1, y0, y1, z0, z1, buildPruned);
      const b = analyzeNodeInBox(node.other!, x0, x1, y0, y1, z0, z1, buildPruned);
      const bl = node.blend!;

      if (bl.kind === 0) {
        const dLo = Math.max(a.dLo, b.dLo);
        const dHi = Math.max(a.dHi, b.dHi);
        // Hard intersect borrows the other branch's mat when winner's mat === 0.
        const matIfA = a.matConst > 0 ? a.matConst : a.matConst === 0 ? b.matConst : -1;
        const matIfB = b.matConst > 0 ? b.matConst : b.matConst === 0 ? a.matConst : -1;
        if (a.dLo > b.dHi + INTERVAL_TIE_EPS) {
          const pruned =
            buildPruned && a.matConst > 0
              ? a.pruned
              : buildPruned && (a.pruned !== node.child || b.pruned !== node.other)
                ? { ...node, child: a.pruned, other: b.pruned }
                : node;
          return { dLo: a.dLo, dHi: a.dHi, matConst: matIfA, protConst: a.protConst, ntConst: a.ntConst, pruned };
        }
        if (b.dLo > a.dHi + INTERVAL_TIE_EPS) {
          const pruned =
            buildPruned && b.matConst > 0
              ? b.pruned
              : buildPruned && (a.pruned !== node.child || b.pruned !== node.other)
                ? { ...node, child: a.pruned, other: b.pruned }
                : node;
          return { dLo: b.dLo, dHi: b.dHi, matConst: matIfB, protConst: b.protConst, ntConst: b.ntConst, pruned };
        }
        const pruned =
          buildPruned && (a.pruned !== node.child || b.pruned !== node.other)
            ? { ...node, child: a.pruned, other: b.pruned }
            : node;
        return {
          dLo,
          dHi,
          matConst: matIfA >= 0 && matIfA === matIfB ? matIfA : -1,
          protConst: a.protConst >= 0 && a.protConst === b.protConst ? a.protConst : -1,
          ntConst: a.ntConst >= 0 && a.ntConst === b.ntConst ? a.ntConst : -1,
          pruned,
        };
      }

      const pruned =
        buildPruned && (a.pruned !== node.child || b.pruned !== node.other)
          ? { ...node, child: a.pruned, other: b.pruned }
          : node;
      let dLo = Math.max(a.dLo, b.dLo);
      let dHi = Math.max(a.dHi, b.dHi);
      if (bl.kind === 1) {
        dHi += 0.25 * bl.k;
      } else {
        dLo = Math.max(dLo, (a.dLo + b.dLo + bl.k) * INV_SQRT2);
        dHi = Math.max(dHi, (a.dHi + b.dHi + bl.k) * INV_SQRT2);
      }
      return {
        dLo,
        dHi,
        matConst: a.matConst >= 0 && a.matConst === b.matConst ? a.matConst : -1,
        protConst: a.protConst >= 0 && a.protConst === b.protConst ? a.protConst : -1,
        ntConst: a.ntConst >= 0 && a.ntConst === b.ntConst ? a.ntConst : -1,
        pruned,
      };
    }

    case 'paint': {
      const c = analyzeNodeInBox(node.child!, x0, x1, y0, y1, z0, z1, buildPruned);
      const mf = node.matField!;
      if (mf.kind === 'solid') {
        return {
          dLo: c.dLo,
          dHi: c.dHi,
          matConst: mf.matId,
          // solid paint overwrites matId but NEVER clears protectedFlag or normalTransferred.
          protConst: c.protConst,
          ntConst: c.ntConst,
          pruned: buildPruned && c.pruned !== node.child ? { ...node, child: c.pruned } : node,
        };
      }

      if (mf.kind === 'inlay') {
        if (mf.alwaysHit) {
          return {
            dLo: c.dLo,
            dHi: c.dHi,
            matConst: mf.matId,
            protConst: mf.protectedFlag !== 0 ? 1 : c.protConst,
            ntConst: c.ntConst,
            pruned: buildPruned && c.pruned !== node.child ? { ...node, child: c.pruned } : node,
          };
        }
        const maskRes = evalInlayMaskOnBox(
          mf.mask,
          x0, x1, y0, y1, z0, z1,
          INLAY_MASK_EPS,
          INTERVAL_ROUND_EPS,
          buildPruned,
        );
        if (maskRes.status === 'miss') {
          return c;
        }
        if (maskRes.status === 'hit') {
          let pruned: CompiledNode = node;
          if (buildPruned) {
            const nextField: CompiledMatField =
              mf.protectedFlag === 0
                ? { kind: 'solid', matId: mf.matId }
                : { ...mf, alwaysHit: true };
            pruned = { ...node, child: c.pruned, matField: nextField };
          }
          return {
            dLo: c.dLo,
            dHi: c.dHi,
            matConst: mf.matId,
            protConst: mf.protectedFlag !== 0 ? 1 : c.protConst,
            ntConst: c.ntConst,
            pruned,
          };
        }
        const nextMask = maskRes.pruned ?? mf.mask;
        const pruned =
          buildPruned && (c.pruned !== node.child || nextMask !== mf.mask)
            ? { ...node, child: c.pruned, matField: nextMask === mf.mask ? mf : { ...mf, mask: nextMask } }
            : node;
        return {
          dLo: c.dLo,
          dHi: c.dHi,
          matConst: c.matConst === mf.matId ? mf.matId : -1,
          protConst: mf.protectedFlag !== 0 ? (c.protConst === 1 ? 1 : -1) : c.protConst,
          ntConst: c.ntConst,
          pruned,
        };
      }

      if (mf.kind === 'stripes') {
        let matConst = allSameMatId(mf.matIds);
        if (matConst < 0 && (mf.coord === 3 || mf.coord === 4 || mf.coord === 5)) {
          const P = mf.totalPeriod;
          const lo = (mf.coord === 3 ? x0 : mf.coord === 4 ? y0 : z0) - INTERVAL_ROUND_EPS;
          const hi = (mf.coord === 3 ? x1 : mf.coord === 4 ? y1 : z1) + INTERVAL_ROUND_EPS;
          const s0 = lo + mf.phase;
          const s1 = hi + mf.phase;
          if (
            P > 0 &&
            Number.isFinite(P) &&
            Math.abs(s0) < 1e8 &&
            Math.abs(s1) < 1e8 &&
            s1 - s0 < P
          ) {
            const k0 = Math.floor(s0 / P);
            const k1 = Math.floor(s1 / P);
            let m0 = s0 % P;
            if (m0 < 0) m0 += P;
            let m1 = s1 % P;
            if (m1 < 0) m1 += P;
            if (k0 === k1 && m0 >= 0 && m1 < P && m0 <= m1 && Math.abs(s1 - s0 - (m1 - m0)) < 1e-5) {
              const i0 = stripeBandIndex(m0, mf.widths);
              const i1 = stripeBandIndex(m1, mf.widths);
              const mFirst = mf.matIds[i0]!;
              let same = true;
              for (let i = i0 + 1; i <= i1; i++) {
                if (mf.matIds[i] !== mFirst) {
                  same = false;
                  break;
                }
              }
              if (same) matConst = mFirst;
            }
          }
        }
        let pruned: CompiledNode = node;
        if (buildPruned) {
          if (matConst >= 0) {
            pruned = { ...node, child: c.pruned, matField: { kind: 'solid', matId: matConst } };
          } else if (c.pruned !== node.child) {
            pruned = { ...node, child: c.pruned };
          }
        }
        return { dLo: c.dLo, dHi: c.dHi, matConst, protConst: c.protConst, ntConst: c.ntConst, pruned };
      }

      // paint(face): depends on gradient direction, so keep conservatively unless mat matches child.
      return {
        dLo: c.dLo,
        dHi: c.dHi,
        matConst: c.matConst === mf.matId ? mf.matId : -1,
        protConst: mf.protectedFlag !== 0 ? (c.protConst === 1 ? 1 : -1) : c.protConst,
        ntConst: c.ntConst,
        pruned: buildPruned && c.pruned !== node.child ? { ...node, child: c.pruned } : node,
      };
    }

    case 'stamp':
    case 'scatter': {
      const c = analyzeNodeInBox(node.child!, x0, x1, y0, y1, z0, z1, buildPruned);
      return {
        dLo: c.dLo,
        dHi: c.dHi,
        matConst: c.matConst,
        protConst: c.protConst,
        ntConst: c.ntConst,
        pruned: buildPruned && c.pruned !== node.child ? { ...node, child: c.pruned } : node,
      };
    }

    case 'normalTransfer': {
      const c = analyzeNodeInBox(node.child!, x0, x1, y0, y1, z0, z1, buildPruned);
      if (node.weight! <= 0) {
        return c;
      }
      const env = buildPruned
        ? analyzeNodeInBox(node.envelope!, x0, x1, y0, y1, z0, z1, true).pruned
        : node.envelope!;
      const ntConst: -1 | 0 | 1 =
        c.ntConst === 1 ||
        (hasGuaranteedUnitGrad(node.child!) && hasGuaranteedUnitGrad(node.envelope!))
          ? 1
          : -1;
      return {
        dLo: c.dLo,
        dHi: c.dHi,
        matConst: c.matConst,
        protConst: c.protConst,
        ntConst,
        pruned:
          buildPruned && (c.pruned !== node.child || env !== node.envelope)
            ? { ...node, child: c.pruned, envelope: env }
            : node,
      };
    }
  }
}

export interface TilePartEvaluator {
  readonly isEmpty: boolean;
  readonly isExact: boolean;
  /** `> 0` iff pruned tile DAG contains NO `paint`/`cutMat`/multi-material/varying-stripe branches. */
  readonly constantMatId: number;
  /** True iff pruned tile DAG contains any `stripes`/`inlay`/`face` paint or `cutMat` branch. */
  readonly hasVaryingPaint: boolean;
  evalScalarAtWorld(wx: number, wy: number, wz: number): number;
  evalGradMagAtWorld(wx: number, wy: number, wz: number): number;
  evalGeoNormalAtWorld(wx: number, wy: number, wz: number, out: Float64Array): void;
  evalFullAtWorld(wx: number, wy: number, wz: number): PartWorldEval;
}

export interface TileMaterialCertifier {
  /** Non-null iff the entire tile box is proven constant (O(1) return for any sub-box). */
  readonly constantCert: CertifiedMatResult | null;
  certifyWorldBox(
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number,
  ): CertifiedMatResult | null;
}

export interface SceneEvaluator {
  evalPartAtWorld(partId: number, wx: number, wy: number, wz: number): PartWorldEval;
  evalScalarAtWorld(partId: number, wx: number, wy: number, wz: number): number;
  createTileEvaluator(
    partId: number,
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
  ): TilePartEvaluator;
  certifyMaterialInWorldBox(
    partId: number,
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number,
  ): CertifiedMatResult | null;
  createTileMaterialCertifier(
    partId: number,
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number,
  ): TileMaterialCertifier;
  createResidualMatEvaluator(
    partId: number,
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number,
  ): ResidualMatEvaluator;
  getPartStampsAndScatters(partId: number): {
    readonly stamps: readonly PartStampExport[];
    readonly scatters: readonly PartScatterExport[];
  };
}

export function createSceneEvaluator(scene: SceneIR): SceneEvaluator {
  const palette = scene.palette;
  const partMap = new Map<
    number,
    {
      readonly placed: PlacedPartIR;
      readonly compiled: CompiledNode;
      readonly defaultMatId: number;
      readonly scaleInv: number;
      readonly activeCarves: CompiledNode[];
      readonly stamps: PartStampExport[];
      readonly scatters: PartScatterExport[];
    }
  >();
  const compiledCarves = scene.carves.map((c) => ({
    node: compileNode(c.cutter, palette, [], [], []),
    targets: c.targetPartIds ? new Set(c.targetPartIds) : null,
  }));
  const rawEval = createEvalResult();
  const geoEval = createEvalResult();
  const carveEval = createEvalResult();
  const fallbackEval = createEvalResult();

  for (const p of scene.parts) {
    const im = p.invWorldMat.m;
    const rawScatters: ScatterRecord[] = [];
    const rawStamps: StampRecord[] = [];
    const compiled = compileNode(p.node, palette, rawScatters, rawStamps, []);
    const stamps: PartStampExport[] = rawStamps.map((st) => ({
      op: st.op,
      legendIds: st.legendIds,
      localToPart: st.localToPart,
      partToLocal: st.partToLocal,
      evalOwnerScalarAtLocal(lx: number, ly: number, lz: number): number {
        evalNode(st.owner, lx, ly, lz, rawEval, 0, true);
        return rawEval.d;
      },
    }));
    const scatters: PartScatterExport[] = rawScatters.map((sc) => ({
      op: sc.op,
      matId: sc.matId,
      localToPart: sc.localToPart,
      partToLocal: sc.partToLocal,
      evalOwnerScalarAtLocal(lx: number, ly: number, lz: number): number {
        evalNode(sc.owner, lx, ly, lz, rawEval, 0, true);
        return rawEval.d;
      },
      evalMaskScalarAtLocal(lx: number, ly: number, lz: number): number {
        if (!sc.mask) return -1;
        evalNode(sc.mask, lx, ly, lz, rawEval, 0, true);
        return rawEval.d;
      },
    }));
    partMap.set(p.id, {
      placed: p,
      compiled,
      defaultMatId: matToId(palette, p.defaultMat),
      scaleInv: Math.hypot(im[0], im[4], im[8]) || 1,
      activeCarves: compiledCarves.filter((c) => !c.targets || c.targets.has(p.id)).map((c) => c.node),
      stamps,
      scatters,
    });
  }

  const resolveWorldNormal = (
    compiled: CompiledNode,
    wm: readonly number[],
    lx: number,
    ly: number,
    lz: number,
    ev: EvalResult,
  ): { n: Vec3; usedFallback: boolean } => {
    const glen = Math.hypot(ev.gx, ev.gy, ev.gz);
    if (glen < 1e-6 || !Number.isFinite(glen)) {
      const [fgx, fgy, fgz] = evalFallbackGrad(compiled, lx, ly, lz, fallbackEval);
      const [tx, ty, tz] = applyRotMat(wm, fgx, fgy, fgz);
      const tl = Math.hypot(tx, ty, tz) || 1;
      return { n: [tx / tl, ty / tl, tz / tl], usedFallback: true };
    }
    const [tx, ty, tz] = applyRotMat(wm, ev.gx / glen, ev.gy / glen, ev.gz / glen);
    const tl = Math.hypot(tx, ty, tz) || 1;
    return { n: [tx / tl, ty / tl, tz / tl], usedFallback: false };
  };

  const evalFullNodeAtWorld = (
    entry: {
      readonly placed: PlacedPartIR;
      readonly defaultMatId: number;
      readonly scaleInv: number;
      readonly activeCarves: CompiledNode[];
    },
    node: CompiledNode,
    wx: number,
    wy: number,
    wz: number,
  ): PartWorldEval => {
    const { placed: p, defaultMatId, scaleInv, activeCarves } = entry;
    const im = p.invWorldMat.m;
    const wm = p.worldMat.m;
    const lx = im[0] * wx + im[1] * wy + im[2] * wz + im[3];
    const ly = im[4] * wx + im[5] * wy + im[6] * wz + im[7];
    const lz = im[8] * wx + im[9] * wy + im[10] * wz + im[11];

    evalNode(node, lx, ly, lz, rawEval, 0, false);
    let d = rawEval.d / scaleInv;
    let carveWon = false;
    let carvePlanar = false;
    let carveGradLen = 1;
    let cnx = 0, cny = 0, cnz = 1;

    for (let ci = 0; ci < activeCarves.length; ci++) {
      evalNode(activeCarves[ci]!, wx, wy, wz, carveEval, 0, false);
      const negD = -carveEval.d;
      if (negD > d + (carveWon ? 1e-12 : 0)) {
        const cgx = -carveEval.gx, cgy = -carveEval.gy, cgz = -carveEval.gz;
        const cl = Math.hypot(cgx, cgy, cgz);
        if (cl > 1e-6 && Number.isFinite(cl)) {
          d = negD;
          cnx = cgx / cl; cny = cgy / cl; cnz = cgz / cl;
          carveGradLen = cl;
          carveWon = true;
          carvePlanar = carveEval.planar;
        }
      }
    }

    if (carveWon) {
      const n: Vec3 = [cnx, cny, cnz];
      return {
        d,
        geoN: n,
        shadeN: n,
        gradLen: carveGradLen,
        planar: carvePlanar && !rawEval.inSmin && !rawEval.normalTransferred,
        isOrtho90: p.isOrtho90,
        inSmin: rawEval.inSmin,
        normalTransferred: false,
        matId: rawEval.mat !== 0 ? rawEval.mat : defaultMatId,
        varyingMat: rawEval.varyingMat,
        protectedFlag: (rawEval.flags & VOXEL_FLAG_PROTECTED) !== 0,
      };
    }

    const shadeRes = resolveWorldNormal(node, wm, lx, ly, lz, rawEval);
    let geoN: Vec3 = shadeRes.n;
    let gradLen = Math.hypot(rawEval.gx, rawEval.gy, rawEval.gz);
    if (rawEval.normalTransferred) {
      _skipNormalTransfer = true;
      try {
        evalNode(node, lx, ly, lz, geoEval, 0, false);
      } finally {
        _skipNormalTransfer = false;
      }
      geoN = resolveWorldNormal(node, wm, lx, ly, lz, geoEval).n;
      gradLen = Math.hypot(geoEval.gx, geoEval.gy, geoEval.gz);
    }

    return {
      d,
      geoN,
      shadeN: shadeRes.n,
      gradLen: Number.isFinite(gradLen) && gradLen > 1e-6 ? gradLen : 1,
      planar:
        !shadeRes.usedFallback &&
        rawEval.planar &&
        p.isOrtho90 &&
        !rawEval.inSmin &&
        !rawEval.normalTransferred,
      isOrtho90: p.isOrtho90,
      inSmin: rawEval.inSmin,
      normalTransferred: rawEval.normalTransferred,
      matId: rawEval.mat !== 0 ? rawEval.mat : defaultMatId,
      varyingMat: rawEval.varyingMat,
      protectedFlag: (rawEval.flags & VOXEL_FLAG_PROTECTED) !== 0,
    };
  };

  const evalScalarNodeAtWorld = (
    entry: {
      readonly placed: PlacedPartIR;
      readonly scaleInv: number;
      readonly activeCarves: CompiledNode[];
    },
    node: CompiledNode,
    wx: number,
    wy: number,
    wz: number,
  ): number => {
    const im = entry.placed.invWorldMat.m;
    const lx = im[0] * wx + im[1] * wy + im[2] * wz + im[3];
    const ly = im[4] * wx + im[5] * wy + im[6] * wz + im[7];
    const lz = im[8] * wx + im[9] * wy + im[10] * wz + im[11];
    let d = evalScalarNode(node, lx, ly, lz) / entry.scaleInv;
    const activeCarves = entry.activeCarves;
    for (let ci = 0; ci < activeCarves.length; ci++) {
      const negD = -evalScalarNode(activeCarves[ci]!, wx, wy, wz);
      if (negD > d) d = negD;
    }
    return d;
  };

  const evalGradMagNodeAtWorld = (
    entry: {
      readonly placed: PlacedPartIR;
      readonly scaleInv: number;
      readonly activeCarves: CompiledNode[];
    },
    node: CompiledNode,
    wx: number,
    wy: number,
    wz: number,
  ): number => {
    const im = entry.placed.invWorldMat.m;
    const lx = im[0] * wx + im[1] * wy + im[2] * wz + im[3];
    const ly = im[4] * wx + im[5] * wy + im[6] * wz + im[7];
    const lz = im[8] * wx + im[9] * wy + im[10] * wz + im[11];
    _skipNormalTransfer = true;
    try {
      evalNode(node, lx, ly, lz, rawEval, 0, false);
    } finally {
      _skipNormalTransfer = false;
    }
    let d = rawEval.d / entry.scaleInv;
    let gLen = Math.hypot(rawEval.gx, rawEval.gy, rawEval.gz);
    const activeCarves = entry.activeCarves;
    for (let ci = 0; ci < activeCarves.length; ci++) {
      evalNode(activeCarves[ci]!, wx, wy, wz, carveEval, 0, false);
      const negD = -carveEval.d;
      if (negD > d) {
        d = negD;
        gLen = Math.hypot(carveEval.gx, carveEval.gy, carveEval.gz);
      }
    }
    return Number.isFinite(gLen) && gLen > 1e-6 ? gLen : 1;
  };

  const evalGeoNormalNodeAtWorld = (
    entry: {
      readonly placed: PlacedPartIR;
      readonly scaleInv: number;
      readonly activeCarves: CompiledNode[];
    },
    node: CompiledNode,
    wx: number,
    wy: number,
    wz: number,
    out: Float64Array,
  ): void => {
    const im = entry.placed.invWorldMat.m;
    const wm = entry.placed.worldMat.m;
    const lx = im[0] * wx + im[1] * wy + im[2] * wz + im[3];
    const ly = im[4] * wx + im[5] * wy + im[6] * wz + im[7];
    const lz = im[8] * wx + im[9] * wy + im[10] * wz + im[11];
    _skipNormalTransfer = true;
    try {
      evalNode(node, lx, ly, lz, rawEval, 0, false);
    } finally {
      _skipNormalTransfer = false;
    }
    let d = rawEval.d / entry.scaleInv;
    let carveWon = false;
    let cnx = 0, cny = 0, cnz = 1;
    const activeCarves = entry.activeCarves;
    for (let ci = 0; ci < activeCarves.length; ci++) {
      evalNode(activeCarves[ci]!, wx, wy, wz, carveEval, 0, false);
      const negD = -carveEval.d;
      if (negD > d + (carveWon ? 1e-12 : 0)) {
        const cgx = -carveEval.gx, cgy = -carveEval.gy, cgz = -carveEval.gz;
        const cl = Math.hypot(cgx, cgy, cgz);
        if (cl > 1e-6 && Number.isFinite(cl)) {
          d = negD;
          cnx = cgx / cl; cny = cgy / cl; cnz = cgz / cl;
          carveWon = true;
        }
      }
    }
    if (carveWon) {
      out[0] = cnx; out[1] = cny; out[2] = cnz;
      return;
    }
    const glen = Math.hypot(rawEval.gx, rawEval.gy, rawEval.gz);
    let ux: number, uy: number, uz: number;
    if (glen < 1e-6 || !Number.isFinite(glen)) {
      evalFallbackGradInto(node, lx, ly, lz, fallbackEval);
      ux = _fgx; uy = _fgy; uz = _fgz;
    } else {
      ux = rawEval.gx / glen; uy = rawEval.gy / glen; uz = rawEval.gz / glen;
    }
    const tx = wm[0] * ux + wm[1] * uy + wm[2] * uz;
    const ty = wm[4] * ux + wm[5] * uy + wm[6] * uz;
    const tz = wm[8] * ux + wm[9] * uy + wm[10] * uz;
    const tl = Math.hypot(tx, ty, tz) || 1;
    out[0] = tx / tl; out[1] = ty / tl; out[2] = tz / tl;
  };

  const canAnyCarveCompete = (
    activeCarves: CompiledNode[],
    partDLoLocal: number,
    scaleInv: number,
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number,
  ): boolean => {
    if (activeCarves.length === 0) return false;
    const partDLoWorld = partDLoLocal / scaleInv;
    if (!Number.isFinite(partDLoWorld)) return true;
    const x0 = minX - INTERVAL_ROUND_EPS;
    const x1 = maxX + INTERVAL_ROUND_EPS;
    const y0 = minY - INTERVAL_ROUND_EPS;
    const y1 = maxY + INTERVAL_ROUND_EPS;
    const z0 = minZ - INTERVAL_ROUND_EPS;
    const z1 = maxZ + INTERVAL_ROUND_EPS;
    for (let ci = 0; ci < activeCarves.length; ci++) {
      const cs = analyzeNodeInBox(activeCarves[ci]!, x0, x1, y0, y1, z0, z1, false);
      if (!Number.isFinite(cs.dLo) || cs.dLo + partDLoWorld <= INTERVAL_ROUND_EPS) {
        return true;
      }
    }
    return false;
  };

  const emptyTile: TilePartEvaluator = {
    isEmpty: true,
    isExact: true,
    constantMatId: 0,
    hasVaryingPaint: false,
    evalScalarAtWorld: () => 1e6,
    evalGradMagAtWorld: () => 1,
    evalGeoNormalAtWorld: (_wx, _wy, _wz, out) => {
      out[0] = 0; out[1] = 0; out[2] = 1;
    },
    evalFullAtWorld: () => ({
      d: 1e6,
      geoN: [0, 0, 1],
      shadeN: [0, 0, 1],
      gradLen: 1,
      planar: false,
      isOrtho90: false,
      inSmin: false,
      normalTransferred: false,
      matId: 0,
      varyingMat: false,
      protectedFlag: false,
    }),
  };

  return {
    evalPartAtWorld(partId: number, wx: number, wy: number, wz: number): PartWorldEval {
      const entry = partMap.get(partId);
      if (!entry) {
        throw new Error(`createSceneEvaluator: unknown partId ${partId}`);
      }
      return evalFullNodeAtWorld(entry, entry.compiled, wx, wy, wz);
    },

    evalScalarAtWorld(partId: number, wx: number, wy: number, wz: number): number {
      const entry = partMap.get(partId);
      if (!entry) {
        throw new Error(`createSceneEvaluator: unknown partId ${partId}`);
      }
      return evalScalarNodeAtWorld(entry, entry.compiled, wx, wy, wz);
    },

    createTileEvaluator(
      partId: number,
      minX: number,
      minY: number,
      minZ: number,
      maxX: number,
      maxY: number,
      maxZ: number,
    ): TilePartEvaluator {
      const entry = partMap.get(partId);
      if (!entry) {
        throw new Error(`createSceneEvaluator: unknown partId ${partId}`);
      }
      const tileWorldBox: AABB3 = { minX, minY, minZ, maxX, maxY, maxZ };
      const tileLocalBox = transformAABB(tileWorldBox, entry.placed.invWorldMat);
      const tileNode = pruneNodeForTile(
        entry.compiled,
        tileLocalBox.minX, tileLocalBox.maxX,
        tileLocalBox.minY, tileLocalBox.maxY,
        tileLocalBox.minZ, tileLocalBox.maxZ,
      );
      if (!tileNode) return emptyTile;
      const scalarNode = pruneScalarNodeForTile(
        tileNode,
        tileLocalBox.minX, tileLocalBox.maxX,
        tileLocalBox.minY, tileLocalBox.maxY,
        tileLocalBox.minZ, tileLocalBox.maxZ,
      );
      if (!scalarNode) return emptyTile;
      const constantMatId = inspectConstantMat(tileNode, entry.defaultMatId);
      const hasVaryingPaint = constantMatId === 0 && hasVaryingPaintOrCutMat(tileNode);
      const isExact = tileNode.exact && entry.activeCarves.every((c) => c.exact);
      return {
        isEmpty: false,
        isExact,
        constantMatId,
        hasVaryingPaint,
        evalScalarAtWorld: (wx, wy, wz) => evalScalarNodeAtWorld(entry, scalarNode, wx, wy, wz),
        evalGradMagAtWorld: (wx, wy, wz) => evalGradMagNodeAtWorld(entry, scalarNode, wx, wy, wz),
        evalGeoNormalAtWorld: (wx, wy, wz, out) => evalGeoNormalNodeAtWorld(entry, scalarNode, wx, wy, wz, out),
        evalFullAtWorld: (wx, wy, wz) => evalFullNodeAtWorld(entry, tileNode, wx, wy, wz),
      };
    },

    certifyMaterialInWorldBox(
      partId: number,
      minX: number, minY: number, minZ: number,
      maxX: number, maxY: number, maxZ: number,
    ): CertifiedMatResult | null {
      const entry = partMap.get(partId);
      if (!entry) {
        throw new Error(`createSceneEvaluator: unknown partId ${partId}`);
      }
      if (!(minX <= maxX && minY <= maxY && minZ <= maxZ)) return null;
      const m = entry.placed.invWorldMat.m;
      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const hx = (maxX - minX) * 0.5;
      const hy = (maxY - minY) * 0.5;
      const hz = (maxZ - minZ) * 0.5;
      const ncx = m[0] * cx + m[1] * cy + m[2] * cz + m[3];
      const ncy = m[4] * cx + m[5] * cy + m[6] * cz + m[7];
      const ncz = m[8] * cx + m[9] * cy + m[10] * cz + m[11];
      const nhx = Math.abs(m[0]) * hx + Math.abs(m[1]) * hy + Math.abs(m[2]) * hz + INTERVAL_ROUND_EPS;
      const nhy = Math.abs(m[4]) * hx + Math.abs(m[5]) * hy + Math.abs(m[6]) * hz + INTERVAL_ROUND_EPS;
      const nhz = Math.abs(m[8]) * hx + Math.abs(m[9]) * hy + Math.abs(m[10]) * hz + INTERVAL_ROUND_EPS;

      const summary = analyzeNodeInBox(
        entry.compiled,
        ncx - nhx, ncx + nhx,
        ncy - nhy, ncy + nhy,
        ncz - nhz, ncz + nhz,
        false,
      );
      if (canAnyCarveCompete(entry.activeCarves, summary.dLo, entry.scaleInv, minX, minY, minZ, maxX, maxY, maxZ)) {
        return null;
      }
      if (summary.matConst < 0 || summary.protConst < 0 || summary.ntConst < 0) {
        return null;
      }
      const finalMatId = summary.matConst !== 0 ? summary.matConst : entry.defaultMatId;
      if (finalMatId <= 0) return null;
      return {
        matId: finalMatId,
        protectedFlag: summary.protConst === 1,
        normalTransferred: summary.ntConst === 1,
      };
    },

    createTileMaterialCertifier(
      partId: number,
      minX: number, minY: number, minZ: number,
      maxX: number, maxY: number, maxZ: number,
    ): TileMaterialCertifier {
      const entry = partMap.get(partId);
      if (!entry) {
        throw new Error(`createSceneEvaluator: unknown partId ${partId}`);
      }
      if (!(minX <= maxX && minY <= maxY && minZ <= maxZ)) {
        return { constantCert: null, certifyWorldBox: () => null };
      }
      const m = entry.placed.invWorldMat.m;
      const scaleInv = entry.scaleInv;
      const defaultMatId = entry.defaultMatId;
      const buildCertifier = (
        rootNode: CompiledNode,
        rootCarves: CompiledNode[],
        minX: number, minY: number, minZ: number,
        maxX: number, maxY: number, maxZ: number,
        padEps: number,
      ): TileMaterialCertifier => {
        if (!(minX <= maxX && minY <= maxY && minZ <= maxZ)) {
          return { constantCert: null, certifyWorldBox: () => null };
        }
        const tx0 = minX - padEps, tx1 = maxX + padEps;
        const ty0 = minY - padEps, ty1 = maxY + padEps;
        const tz0 = minZ - padEps, tz1 = maxZ + padEps;
        const tcx = (tx0 + tx1) * 0.5;
        const tcy = (ty0 + ty1) * 0.5;
        const tcz = (tz0 + tz1) * 0.5;
        const thx = (tx1 - tx0) * 0.5;
        const thy = (ty1 - ty0) * 0.5;
        const thz = (tz1 - tz0) * 0.5;
        const ncx = m[0] * tcx + m[1] * tcy + m[2] * tcz + m[3];
        const ncy = m[4] * tcx + m[5] * tcy + m[6] * tcz + m[7];
        const ncz = m[8] * tcx + m[9] * tcy + m[10] * tcz + m[11];
        const nhx = Math.abs(m[0]) * thx + Math.abs(m[1]) * thy + Math.abs(m[2]) * thz + INTERVAL_ROUND_EPS;
        const nhy = Math.abs(m[4]) * thx + Math.abs(m[5]) * thy + Math.abs(m[6]) * thz + INTERVAL_ROUND_EPS;
        const nhz = Math.abs(m[8]) * thx + Math.abs(m[9]) * thy + Math.abs(m[10]) * thz + INTERVAL_ROUND_EPS;

        const summary = analyzeNodeInBox(
          rootNode,
          ncx - nhx, ncx + nhx,
          ncy - nhy, ncy + nhy,
          ncz - nhz, ncz + nhz,
          true,
        );

        let tileCarves: CompiledNode[] = [];
        if (rootCarves.length > 0) {
          const partDLoWorld = summary.dLo / scaleInv;
          if (!Number.isFinite(partDLoWorld)) {
            tileCarves = rootCarves;
          } else {
            const cx0 = tx0 - INTERVAL_ROUND_EPS;
            const cx1 = tx1 + INTERVAL_ROUND_EPS;
            const cy0 = ty0 - INTERVAL_ROUND_EPS;
            const cy1 = ty1 + INTERVAL_ROUND_EPS;
            const cz0 = tz0 - INTERVAL_ROUND_EPS;
            const cz1 = tz1 + INTERVAL_ROUND_EPS;
            for (let ci = 0; ci < rootCarves.length; ci++) {
              const carve = rootCarves[ci]!;
              const cs = analyzeNodeInBox(carve, cx0, cx1, cy0, cy1, cz0, cz1, false);
              if (!Number.isFinite(cs.dLo) || cs.dLo + partDLoWorld <= INTERVAL_ROUND_EPS) {
                tileCarves.push(carve);
              }
            }
          }
        }

        if (tileCarves.length === 0) {
          if (summary.matConst === 0 && defaultMatId <= 0) {
            return { constantCert: null, certifyWorldBox: () => null };
          }
          if (summary.matConst >= 0 && summary.protConst >= 0 && summary.ntConst >= 0) {
            const finalMatId = summary.matConst !== 0 ? summary.matConst : defaultMatId;
            if (finalMatId > 0) {
              const cert: CertifiedMatResult = {
                matId: finalMatId,
                protectedFlag: summary.protConst === 1,
                normalTransferred: summary.ntConst === 1,
              };
              return { constantCert: cert, certifyWorldBox: () => cert };
            }
          }
        }

        const prunedNode = summary.pruned;
        const hasCarves = tileCarves.length > 0;
        return {
          constantCert: null,
          certifyWorldBox(
            bx0: number, by0: number, bz0: number,
            bx1: number, by1: number, bz1: number,
          ): CertifiedMatResult | null {
            if (!(bx0 <= bx1 && by0 <= by1 && bz0 <= bz1)) return null;
            const cx = (bx0 + bx1) * 0.5;
            const cy = (by0 + by1) * 0.5;
            const cz = (bz0 + bz1) * 0.5;
            const hx = (bx1 - bx0) * 0.5;
            const hy = (by1 - by0) * 0.5;
            const hz = (bz1 - bz0) * 0.5;
            const lcx = m[0] * cx + m[1] * cy + m[2] * cz + m[3];
            const lcy = m[4] * cx + m[5] * cy + m[6] * cz + m[7];
            const lcz = m[8] * cx + m[9] * cy + m[10] * cz + m[11];
            const lhx = Math.abs(m[0]) * hx + Math.abs(m[1]) * hy + Math.abs(m[2]) * hz + INTERVAL_ROUND_EPS;
            const lhy = Math.abs(m[4]) * hx + Math.abs(m[5]) * hy + Math.abs(m[6]) * hz + INTERVAL_ROUND_EPS;
            const lhz = Math.abs(m[8]) * hx + Math.abs(m[9]) * hy + Math.abs(m[10]) * hz + INTERVAL_ROUND_EPS;

            const sub = analyzeNodeInBox(
              prunedNode,
              lcx - lhx, lcx + lhx,
              lcy - lhy, lcy + lhy,
              lcz - lhz, lcz + lhz,
              false,
            );
            if (hasCarves && canAnyCarveCompete(tileCarves, sub.dLo, scaleInv, bx0, by0, bz0, bx1, by1, bz1)) {
              return null;
            }
            if (sub.matConst < 0 || sub.protConst < 0 || sub.ntConst < 0) {
              return null;
            }
            const finalMatId = sub.matConst !== 0 ? sub.matConst : defaultMatId;
            if (finalMatId <= 0) return null;
            return {
              matId: finalMatId,
              protectedFlag: sub.protConst === 1,
              normalTransferred: sub.ntConst === 1,
            };
          },
        };
      };
      return buildCertifier(entry.compiled, entry.activeCarves, minX, minY, minZ, maxX, maxY, maxZ, 1e-3);
    },

    createResidualMatEvaluator(
      partId: number,
      minX: number, minY: number, minZ: number,
      maxX: number, maxY: number, maxZ: number,
    ): ResidualMatEvaluator {
      const entry = partMap.get(partId);
      if (!entry) {
        throw new Error(`createSceneEvaluator: unknown partId ${partId}`);
      }
      const im = entry.placed.invWorldMat.m;
      const wm = entry.placed.worldMat.m;
      const defaultMatId = entry.defaultMatId;
      const scaleInv = entry.scaleInv;

      let prunedNode: CompiledNode = entry.compiled;
      let residualCarves: CompiledNode[] = entry.activeCarves;
      if (minX <= maxX && minY <= maxY && minZ <= maxZ) {
        const cx = (minX + maxX) * 0.5;
        const cy = (minY + maxY) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        const hx = (maxX - minX) * 0.5;
        const hy = (maxY - minY) * 0.5;
        const hz = (maxZ - minZ) * 0.5;
        const ncx = im[0] * cx + im[1] * cy + im[2] * cz + im[3];
        const ncy = im[4] * cx + im[5] * cy + im[6] * cz + im[7];
        const ncz = im[8] * cx + im[9] * cy + im[10] * cz + im[11];
        const nhx = Math.abs(im[0]) * hx + Math.abs(im[1]) * hy + Math.abs(im[2]) * hz + INTERVAL_ROUND_EPS;
        const nhy = Math.abs(im[4]) * hx + Math.abs(im[5]) * hy + Math.abs(im[6]) * hz + INTERVAL_ROUND_EPS;
        const nhz = Math.abs(im[8]) * hx + Math.abs(im[9]) * hy + Math.abs(im[10]) * hz + INTERVAL_ROUND_EPS;

        const summary = analyzeNodeInBox(
          entry.compiled,
          ncx - nhx, ncx + nhx,
          ncy - nhy, ncy + nhy,
          ncz - nhz, ncz + nhz,
          true,
        );
        prunedNode = summary.pruned;
        if (
          entry.activeCarves.length > 0 &&
          !canAnyCarveCompete(entry.activeCarves, summary.dLo, scaleInv, minX, minY, minZ, maxX, maxY, maxZ)
        ) {
          residualCarves = [];
        }
      }

      const carveCount = residualCarves.length;
      return {
        evalMaterialAtWorld(
          wx: number,
          wy: number,
          wz: number,
          epsClamp: number,
          out: MatEvalOut,
        ): number {
          const lx = im[0] * wx + im[1] * wy + im[2] * wz + im[3];
          const ly = im[4] * wx + im[5] * wy + im[6] * wz + im[7];
          const lz = im[8] * wx + im[9] * wy + im[10] * wz + im[11];

          evalNode(prunedNode, lx, ly, lz, rawEval, 0, false);
          let d = rawEval.d / scaleInv;
          let carveWon = false;
          let cnx = 0, cny = 0, cnz = 1, carveGradLen = 1;

          for (let ci = 0; ci < carveCount; ci++) {
            evalNode(residualCarves[ci]!, wx, wy, wz, carveEval, 0, false);
            const negD = -carveEval.d;
            if (negD > d + (carveWon ? 1e-12 : 0)) {
              const cgx = -carveEval.gx, cgy = -carveEval.gy, cgz = -carveEval.gz;
              const cl = Math.hypot(cgx, cgy, cgz);
              if (cl > 1e-6 && Number.isFinite(cl)) {
                d = negD;
                cnx = cgx / cl; cny = cgy / cl; cnz = cgz / cl;
                carveGradLen = cl;
                carveWon = true;
              }
            }
          }

          if (Math.abs(d) > 1e-4) {
            let nx: number, ny: number, nz: number, gradLen: number;
            if (carveWon) {
              nx = cnx; ny = cny; nz = cnz; gradLen = carveGradLen;
            } else {
              let ev = rawEval;
              if (rawEval.normalTransferred) {
                _skipNormalTransfer = true;
                try {
                  evalNode(prunedNode, lx, ly, lz, geoEval, 0, false);
                } finally {
                  _skipNormalTransfer = false;
                }
                ev = geoEval;
              }
              const rawGlen = Math.hypot(ev.gx, ev.gy, ev.gz);
              let ux: number, uy: number, uz: number;
              if (rawGlen < 1e-6 || !Number.isFinite(rawGlen)) {
                evalFallbackGradInto(prunedNode, lx, ly, lz, fallbackEval);
                ux = _fgx; uy = _fgy; uz = _fgz;
                gradLen = 1;
              } else {
                ux = ev.gx / rawGlen; uy = ev.gy / rawGlen; uz = ev.gz / rawGlen;
                gradLen = rawGlen;
              }
              const tx = wm[0] * ux + wm[1] * uy + wm[2] * uz;
              const ty = wm[4] * ux + wm[5] * uy + wm[6] * uz;
              const tz = wm[8] * ux + wm[9] * uy + wm[10] * uz;
              const tl = Math.hypot(tx, ty, tz) || 1;
              nx = tx / tl; ny = ty / tl; nz = tz / tl;
            }

            if (gradLen > 1e-8) {
              const rawStep = d / Math.max(gradLen, 0.25);
              const step = rawStep < -epsClamp ? -epsClamp : rawStep > epsClamp ? epsClamp : rawStep;
              const wx2 = wx - nx * step;
              const wy2 = wy - ny * step;
              const wz2 = wz - nz * step;
              const lx2 = im[0] * wx2 + im[1] * wy2 + im[2] * wz2 + im[3];
              const ly2 = im[4] * wx2 + im[5] * wy2 + im[6] * wz2 + im[7];
              const lz2 = im[8] * wx2 + im[9] * wy2 + im[10] * wz2 + im[11];

              evalNode(prunedNode, lx2, ly2, lz2, rawEval, 0, false);
              let carveWon2 = false;
              if (carveCount > 0) {
                let d2 = rawEval.d / scaleInv;
                for (let ci = 0; ci < carveCount; ci++) {
                  evalNode(residualCarves[ci]!, wx2, wy2, wz2, carveEval, 0, false);
                  const negD2 = -carveEval.d;
                  if (negD2 > d2 + (carveWon2 ? 1e-12 : 0)) {
                    const cl2 = Math.hypot(-carveEval.gx, -carveEval.gy, -carveEval.gz);
                    if (cl2 > 1e-6 && Number.isFinite(cl2)) {
                      d2 = negD2;
                      carveWon2 = true;
                    }
                  }
                }
              }
              out.matId = rawEval.mat !== 0 ? rawEval.mat : defaultMatId;
              out.protectedFlag = (rawEval.flags & VOXEL_FLAG_PROTECTED) !== 0;
              out.normalTransferred = carveWon2 ? false : rawEval.normalTransferred;
              return 2;
            }
          }

          out.matId = rawEval.mat !== 0 ? rawEval.mat : defaultMatId;
          out.protectedFlag = (rawEval.flags & VOXEL_FLAG_PROTECTED) !== 0;
          out.normalTransferred = carveWon ? false : rawEval.normalTransferred;
          return 1;
        },
      };
    },

    getPartStampsAndScatters(partId: number) {
      const entry = partMap.get(partId);
      if (!entry) {
        throw new Error(`createSceneEvaluator: unknown partId ${partId}`);
      }
      return { stamps: entry.stamps, scatters: entry.scatters };
    },
  };
}

// ---------------------------------------------------------------------------
// Public Direct Evaluator (for gradient unit tests in tests/sdf.test.ts)
// ---------------------------------------------------------------------------

export interface SdfEvalSample {
  d: number;
  gx: number;
  gy: number;
  gz: number;
  planar: boolean;
  u: number;
  v: number;
  theta: number;
  matId: number;
  flags: number;
}

export function evaluateSdfNode(
  node: SdfNode,
  x: number,
  y: number,
  z: number,
  palette?: MaterialPalette,
): SdfEvalSample {
  const dummyPalette: MaterialPalette = palette ?? {
    name: 'eval-dummy',
    colors: new Uint32Array([0]),
    groundShadowIndex: 0,
    backgroundIndex: 0,
    ramps: {},
    rampsById: [undefined],
  };
  const scatters: ScatterRecord[] = [];
  const stamps: StampRecord[] = [];
  const requiredInlays: RequiredInlayRecord[] = [];
  const compiled = compileNode(node, dummyPalette, scatters, stamps, requiredInlays);
  const res = createEvalResult();
  evalNode(compiled, x, y, z, res, 0, false);
  return {
    d: res.d,
    gx: res.gx,
    gy: res.gy,
    gz: res.gz,
    planar: res.planar,
    u: res.u,
    v: res.v,
    theta: res.theta,
    matId: res.mat,
    flags: res.flags,
  };
}

// ---------------------------------------------------------------------------
// Conservative Tile-Pruning Helper
// ---------------------------------------------------------------------------

function aabbIntersectsTile(
  b: AABB3 | null,
  pad: number,
  tMinX: number, tMaxX: number,
  tMinY: number, tMaxY: number,
  tMinZ: number, tMaxZ: number,
): boolean {
  if (!b) return true;
  return (
    b.maxX + pad >= tMinX && b.minX - pad <= tMaxX &&
    b.maxY + pad >= tMinY && b.minY - pad <= tMaxY &&
    b.maxZ + pad >= tMinZ && b.minZ - pad <= tMaxZ
  );
}

/**
 * Check if a tile can be safely rejected using a single center evaluation.
 * STRICTLY gated on `node.exact === true` (never skips non-exact ellipsoid/loft/smin!).
 */
function canRejectExactTile(
  node: CompiledNode,
  cx: number, cy: number, cz: number,
  halfDiag: number,
  res: EvalResult,
): boolean {
  if (!node.exact) return false;
  evalNode(node, cx, cy, cz, res, 0, true);
  // Exact Euclidean distance > halfDiag guarantees no point inside the tile has d <= 0.
  return res.d > halfDiag + 1e-4;
}

/**
 * Build a pruned copy of a CompiledNode restricted to a tile's local-space AABB.
 * Drops union branches whose conservative AABB (+ nested smin safePad) misses the tile.
 */
function pruneNodeForTile(
  node: CompiledNode,
  minX: number, maxX: number,
  minY: number, maxY: number,
  minZ: number, maxZ: number,
): CompiledNode | null {
  if (!aabbIntersectsTile(node.bounds, node.safePad, minX, maxX, minY, maxY, minZ, maxZ)) {
    return null;
  }
  if (node.kind === 'union' && node.children) {
    // Use blend support radius k / child.minLip for smin/chamfer so non-exact children (e.g. stretched ellipsoids)
    // match bruteForce bit-for-bit. Never prune children with minLip <= 0.05 against a finite distance margin.
    const pad = node.blend!.kind === 0 ? 0 : node.blend!.k;
    const kept: CompiledNode[] = [];
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i]!;
      if (pad > 0 && child.minLip <= 0.05) {
        kept.push(child);
        continue;
      }
      const effPad = pad > 0 ? pad / child.minLip : 0;
      const c = pruneNodeForTile(
        child,
        minX - effPad, maxX + effPad,
        minY - effPad, maxY + effPad,
        minZ - effPad, maxZ + effPad,
      );
      if (c) kept.push(c);
    }
    if (kept.length === 0) return null;
    if (kept.length === 1 && node.blend!.kind === 0) return kept[0]!;
    return { ...node, children: kept };
  }
  if (node.kind === 'subtract' && node.child && node.other) {
    // When cutMat is explicitly set, the cutter can win (-dB >= dA) deep inside base even where cutter.d > 0.
    // Keep the cutter intact so Pass 1 matches bruteForce bit-for-bit.
    if (node.matId !== 0) {
      return node;
    }
    const pad = node.blend!.kind === 0 ? 1.5 : node.blend!.k;
    // Non-exact cutters (tapered extrude, and offset/shell of them) are not Lipschitz-1,
    // so an AABB miss does not prove the subtract distance is unchanged on this tile.
    const bKeep =
      !node.other.exact || node.other.minLip <= 0.05
        ? node.other
        : pruneNodeForTile(
            node.other,
            minX - pad / node.other.minLip, maxX + pad / node.other.minLip,
            minY - pad / node.other.minLip, maxY + pad / node.other.minLip,
            minZ - pad / node.other.minLip, maxZ + pad / node.other.minLip,
          );
    if (!bKeep) return node.child;
    return { ...node, other: bKeep };
  }
  return node;
}

/**
 * Scalar-only tile pruning used exclusively for SDF distance / geometric-normal evaluation
 * (never for `constantMatId` or material shading). Transparently strips `paint`, `stamp`,
 * `scatter`, and `normalTransfer`, and recurses through `transform`, `mirror`, `offset`,
 * and `subtract.child`.
 */
function pruneScalarNodeForTile(
  node: CompiledNode,
  minX: number, maxX: number,
  minY: number, maxY: number,
  minZ: number, maxZ: number,
): CompiledNode | null {
  if (!aabbIntersectsTile(node.bounds, node.safePad, minX, maxX, minY, maxY, minZ, maxZ)) {
    return null;
  }
  switch (node.kind) {
    case 'union': {
      if (!node.children) return node;
      const pad = node.blend!.kind === 0 ? 0 : node.blend!.k;
      const kept: CompiledNode[] = [];
      let changed = false;
      for (let i = 0; i < node.children.length; i++) {
        const child = node.children[i]!;
        if (pad > 0 && child.minLip <= 0.05) {
          kept.push(child);
          continue;
        }
        const effPad = pad > 0 ? pad / child.minLip : 0;
        const c = pruneScalarNodeForTile(
          child,
          minX - effPad, maxX + effPad,
          minY - effPad, maxY + effPad,
          minZ - effPad, maxZ + effPad,
        );
        if (c) {
          if (c !== child) changed = true;
          kept.push(c);
        } else {
          changed = true;
        }
      }
      if (kept.length === 0) return null;
      if (kept.length === 1 && node.blend!.kind === 0) return kept[0]!;
      if (!changed) return node;
      const exact = node.blend!.kind === 0 ? kept.every((k) => k.exact) : false;
      return { ...node, children: kept, exact };
    }
    case 'subtract': {
      if (!node.child || !node.other) return node;
      const isHard = node.blend!.kind === 0;
      const pad = isHard ? 1.5 : node.blend!.k;
      const c =
        !isHard && node.child.minLip <= 0.05
          ? node.child
          : pruneScalarNodeForTile(
              node.child,
              isHard ? minX : minX - pad / node.child.minLip,
              isHard ? maxX : maxX + pad / node.child.minLip,
              isHard ? minY : minY - pad / node.child.minLip,
              isHard ? maxY : maxY + pad / node.child.minLip,
              isHard ? minZ : minZ - pad / node.child.minLip,
              isHard ? maxZ : maxZ + pad / node.child.minLip,
            );
      if (!c) return null;
      const bKeep =
        !node.other.exact || node.other.minLip <= 0.05
          ? node.other
          : pruneScalarNodeForTile(
              node.other,
              minX - pad / node.other.minLip, maxX + pad / node.other.minLip,
              minY - pad / node.other.minLip, maxY + pad / node.other.minLip,
              minZ - pad / node.other.minLip, maxZ + pad / node.other.minLip,
            );
      if (!bKeep) return c;
      if (c === node.child && bKeep === node.other) return node;
      return { ...node, child: c, other: bKeep, exact: isHard && c.exact && bKeep.exact };
    }
    case 'paint':
    case 'stamp':
    case 'scatter':
    case 'normalTransfer':
      return pruneScalarNodeForTile(node.child!, minX, maxX, minY, maxY, minZ, maxZ);
    case 'transform': {
      const m = node.invMat!;
      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const hx = (maxX - minX) * 0.5;
      const hy = (maxY - minY) * 0.5;
      const hz = (maxZ - minZ) * 0.5;
      const ncx = m[0]! * cx + m[1]! * cy + m[2]! * cz + m[3]!;
      const ncy = m[4]! * cx + m[5]! * cy + m[6]! * cz + m[7]!;
      const ncz = m[8]! * cx + m[9]! * cy + m[10]! * cz + m[11]!;
      const nhx = Math.abs(m[0]!) * hx + Math.abs(m[1]!) * hy + Math.abs(m[2]!) * hz + INTERVAL_ROUND_EPS;
      const nhy = Math.abs(m[4]!) * hx + Math.abs(m[5]!) * hy + Math.abs(m[6]!) * hz + INTERVAL_ROUND_EPS;
      const nhz = Math.abs(m[8]!) * hx + Math.abs(m[9]!) * hy + Math.abs(m[10]!) * hz + INTERVAL_ROUND_EPS;
      const c = pruneScalarNodeForTile(
        node.child!,
        ncx - nhx, ncx + nhx,
        ncy - nhy, ncy + nhy,
        ncz - nhz, ncz + nhz,
      );
      if (!c) return null;
      return c === node.child ? node : { ...node, child: c, exact: c.exact };
    }
    case 'mirror': {
      const ax = node.axis!;
      const piv = node.pivot!;
      let lx0 = minX, lx1 = maxX, ly0 = minY, ly1 = maxY, lz0 = minZ, lz1 = maxZ;
      if (ax === 0) {
        if (maxX <= piv) { lx0 = 2 * piv - maxX - INTERVAL_ROUND_EPS; lx1 = 2 * piv - minX + INTERVAL_ROUND_EPS; }
        else if (minX < piv) { lx0 = piv; lx1 = Math.max(maxX, 2 * piv - minX) + INTERVAL_ROUND_EPS; }
      } else if (ax === 1) {
        if (maxY <= piv) { ly0 = 2 * piv - maxY - INTERVAL_ROUND_EPS; ly1 = 2 * piv - minY + INTERVAL_ROUND_EPS; }
        else if (minY < piv) { ly0 = piv; ly1 = Math.max(maxY, 2 * piv - minY) + INTERVAL_ROUND_EPS; }
      } else {
        if (maxZ <= piv) { lz0 = 2 * piv - maxZ - INTERVAL_ROUND_EPS; lz1 = 2 * piv - minZ + INTERVAL_ROUND_EPS; }
        else if (minZ < piv) { lz0 = piv; lz1 = Math.max(maxZ, 2 * piv - minZ) + INTERVAL_ROUND_EPS; }
      }
      const c = pruneScalarNodeForTile(node.child!, lx0, lx1, ly0, ly1, lz0, lz1);
      if (!c) return null;
      return c === node.child ? node : { ...node, child: c, exact: c.exact };
    }
    case 'offset':
    case 'shell':
      // offset (especially d < 0) and shell shift interior level sets onto d = 0, so
      // tile zero-set pruning inside their subtree can drop active cutters/surfaces.
      return node;
    default:
      return node;
  }
}

// ---------------------------------------------------------------------------
// Deterministic PRNG & FNV-1a Canonical Scene Hash
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fnv1aHash(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function computeModelHash(scene: SceneIR): string {
  const canonical = JSON.stringify({
    v: COMPILER_VERSION,
    palette: scene.palette.name,
    anchor: scene.gameplayAnchor,
    parts: scene.parts.map((p) => ({
      id: p.id,
      name: p.name,
      defaultMat: p.defaultMat,
      worldMat: p.worldMat.m,
      noOutline: p.noOutline,
      node: p.node,
    })),
    carves: scene.carves,
    cavities: scene.cavities,
  });
  return `${COMPILER_VERSION}:${fnv1aHash(canonical)}`;
}

// ---------------------------------------------------------------------------
// Tetrahedral Central-Difference Fallback Gradient (h = 1e-3, never NaN!)
// ---------------------------------------------------------------------------

let _fgx = 0;
let _fgy = 0;
let _fgz = 1;

function evalFallbackGradInto(
  node: CompiledNode,
  lx: number, ly: number, lz: number,
  res: EvalResult,
): void {
  const h = 1e-3;
  evalNode(node, lx + h, ly - h, lz - h, res, 0, true); const d0 = res.d;
  evalNode(node, lx - h, ly - h, lz + h, res, 0, true); const d1 = res.d;
  evalNode(node, lx - h, ly + h, lz - h, res, 0, true); const d2 = res.d;
  evalNode(node, lx + h, ly + h, lz + h, res, 0, true); const d3 = res.d;
  const gx = d0 - d1 - d2 + d3;
  const gy = -d0 - d1 + d2 + d3;
  const gz = -d0 + d1 - d2 + d3;
  const len = Math.hypot(gx, gy, gz);
  if (len < 1e-8 || !Number.isFinite(len)) {
    _fgx = 0; _fgy = 0; _fgz = 1;
  } else {
    _fgx = gx / len; _fgy = gy / len; _fgz = gz / len;
  }
}

function evalFallbackGrad(
  node: CompiledNode,
  lx: number, ly: number, lz: number,
  res: EvalResult,
): [number, number, number] {
  const h = 1e-3;
  evalNode(node, lx + h, ly - h, lz - h, res, 0, true); const d0 = res.d;
  evalNode(node, lx - h, ly - h, lz + h, res, 0, true); const d1 = res.d;
  evalNode(node, lx - h, ly + h, lz - h, res, 0, true); const d2 = res.d;
  evalNode(node, lx + h, ly + h, lz + h, res, 0, true); const d3 = res.d;
  const gx = d0 - d1 - d2 + d3;
  const gy = -d0 - d1 + d2 + d3;
  const gz = -d0 + d1 - d2 + d3;
  const len = Math.hypot(gx, gy, gz);
  if (len < 1e-8 || !Number.isFinite(len)) return [0, 0, 1];
  return [gx / len, gy / len, gz / len];
}

function applyRotMat(m: readonly number[], x: number, y: number, z: number): [number, number, number] {
  return [
    m[0]! * x + m[1]! * y + m[2]! * z,
    m[4]! * x + m[5]! * y + m[6]! * z,
    m[8]! * x + m[9]! * y + m[10]! * z,
  ];
}

// ---------------------------------------------------------------------------
// Main 2-Pass Compiler
// ---------------------------------------------------------------------------

interface CompiledPartData {
  readonly placed: PlacedPartIR;
  readonly compiled: CompiledNode;
  readonly defaultMatId: number;
  readonly scatters: ScatterRecord[];
  readonly stamps: StampRecord[];
  readonly requiredInlays: RequiredInlayRecord[];
}

export function compileScene(scene: SceneIR, opts?: { bruteForce?: boolean }): AuthoredVolumeIR {
  const bruteForce = opts?.bruteForce ?? false;
  const palette = scene.palette;

  // Validate socket graph acyclicity directly inside compileScene so raw SceneIRs cannot bypass cycle detection.
  const socketEdges: Array<readonly [string, string]> = [];
  for (const p of scene.parts) {
    if (p.matedTo !== undefined) {
      socketEdges.push([String(p.id), String(p.matedTo)]);
    }
  }
  validateSocketGraphAcyclic(socketEdges);

  if (scene.parts.length === 0) {
    const empty: AuthoredVolumeIR = {
      w: 1, l: 1, h: 1,
      rotationCenter: [0, 0],
      matId: new Uint8Array(1),
      partId: new Uint16Array(1),
      flags: new Uint8Array(1),
      normals: new Uint16Array(1),
      normalEncoding: 'oct16-v1',
      modelHash: computeModelHash(scene),
      palette,
      parts: [],
      cavities: [...scene.cavities],
      packOffset: [0, 0, 0],
    };
    lastCompiledSceneByVolume.set(empty, scene);
    empty.surface = bakeSurfaceIRFromEvaluator(empty, createSceneEvaluator(scene));
    return empty;
  }

  // Compile part DAGs & global carves
  const compiledParts: CompiledPartData[] = [];
  let gMinX = Infinity, gMaxX = -Infinity;
  let gMinY = Infinity, gMaxY = -Infinity;
  let gMinZ = Infinity, gMaxZ = -Infinity;

  for (const p of scene.parts) {
    const scatters: ScatterRecord[] = [];
    const stamps: StampRecord[] = [];
    const requiredInlays: RequiredInlayRecord[] = [];
    const compiled = compileNode(p.node, palette, scatters, stamps, requiredInlays);
    compiledParts.push({
      placed: p,
      compiled,
      defaultMatId: matToId(palette, p.defaultMat),
      scatters,
      stamps,
      requiredInlays,
    });
    const b = p.worldBounds;
    if (b.minX < gMinX) gMinX = b.minX;
    if (b.maxX > gMaxX) gMaxX = b.maxX;
    if (b.minY < gMinY) gMinY = b.minY;
    if (b.maxY > gMaxY) gMaxY = b.maxY;
    if (b.minZ < gMinZ) gMinZ = b.minZ;
    if (b.maxZ > gMaxZ) gMaxZ = b.maxZ;
  }

  const compiledCarves = scene.carves.map((c) => {
    return {
      node: compileNode(c.cutter, palette, [], [], []),
      targets: c.targetPartIds ? new Set(c.targetPartIds) : null,
    };
  });

  // Allocate conservative world integer lattice covering all placed parts
  const bMinX = Math.floor(gMinX) - 1;
  const bMaxX = Math.ceil(gMaxX) + 1;
  const bMinY = Math.floor(gMinY) - 1;
  const bMaxY = Math.ceil(gMaxY) + 1;
  const bMinZ = Math.floor(gMinZ) - 1;
  const bMaxZ = Math.ceil(gMaxZ) + 1;

  const rw = Math.max(1, bMaxX - bMinX + 1);
  const rl = Math.max(1, bMaxY - bMinY + 1);
  const rh = Math.max(1, bMaxZ - bMinZ + 1);
  const rawTotal = rw * rl * rh;
  const rawStrideZ = rw * rl;

  const rawMat = new Uint8Array(rawTotal);
  const rawPart = new Uint16Array(rawTotal);
  const rawFlags = new Uint8Array(rawTotal);
  const rawNormals = new Uint16Array(rawTotal);
  const rawEval = createEvalResult();
  const carveEval = createEvalResult();
  const fallbackEval = createEvalResult();
  const subEval = createEvalResult();

  // Pass 1: Scalar occupancy & material
  for (let pi = 0; pi < compiledParts.length; pi++) {
    const cp = compiledParts[pi]!;
    const p = cp.placed;
    const im = p.invWorldMat.m;
    const pb = p.worldBounds;
    const pMinX = Math.max(bMinX, Math.floor(pb.minX) - 1);
    const pMaxX = Math.min(bMaxX, Math.ceil(pb.maxX) + 1);
    const pMinY = Math.max(bMinY, Math.floor(pb.minY) - 1);
    const pMaxY = Math.min(bMaxY, Math.ceil(pb.maxY) + 1);
    const pMinZ = Math.max(bMinZ, Math.floor(pb.minZ) - 1);
    const pMaxZ = Math.min(bMaxZ, Math.ceil(pb.maxZ) + 1);

    const activeCarves = compiledCarves.filter((c) => !c.targets || c.targets.has(p.id));
    const hasCarves = activeCarves.length > 0;
    const reqInlays = cp.requiredInlays;
    const hasReqInlays = reqInlays.length > 0;

    if (bruteForce) {
      for (let wz = pMinZ; wz <= pMaxZ; wz++) {
        const izOff = (wz - bMinZ) * rawStrideZ;
        for (let wy = pMinY; wy <= pMaxY; wy++) {
          const iyOff = izOff + (wy - bMinY) * rw;
          for (let wx = pMinX; wx <= pMaxX; wx++) {
            const lx = im[0] * wx + im[1] * wy + im[2] * wz + im[3];
            const ly = im[4] * wx + im[5] * wy + im[6] * wz + im[7];
            const lz = im[8] * wx + im[9] * wy + im[10] * wz + im[11];
            if (hasReqInlays) {
              for (let ri = 0; ri < reqInlays.length; ri++) reqInlays[ri]!.touched = false;
            }
            evalNode(cp.compiled, lx, ly, lz, rawEval, 0, true);
            if (rawEval.d <= OCCUPANCY_EPS) {
              let carved = false;
              if (hasCarves) {
                for (let ci = 0; ci < activeCarves.length; ci++) {
                  evalNode(activeCarves[ci]!.node, wx, wy, wz, carveEval, 0, true);
                  if (carveEval.d <= OCCUPANCY_EPS) { carved = true; break; }
                }
              }
              if (!carved) {
                const idx = iyOff + (wx - bMinX);
                rawMat[idx] = rawEval.mat !== 0 ? rawEval.mat : cp.defaultMatId;
                rawPart[idx] = p.id;
                if (hasReqInlays) {
                  for (let ri = 0; ri < reqInlays.length; ri++) {
                    if (reqInlays[ri]!.touched) reqInlays[ri]!.hits++;
                  }
                }
              }
            }
          }
        }
      }
    } else {
      const halfDiag = Math.sqrt(3) * (TILE_SIZE * 0.5) + 0.01;
      for (let tz = pMinZ; tz <= pMaxZ; tz += TILE_SIZE) {
        const tzEnd = Math.min(pMaxZ, tz + TILE_SIZE - 1);
        for (let ty = pMinY; ty <= pMaxY; ty += TILE_SIZE) {
          const tyEnd = Math.min(pMaxY, ty + TILE_SIZE - 1);
          for (let tx = pMinX; tx <= pMaxX; tx += TILE_SIZE) {
            const txEnd = Math.min(pMaxX, tx + TILE_SIZE - 1);
            // Transform tile world AABB into part local space for safe pruning
            const tileWorldBox: AABB3 = {
              minX: tx - 0.5, maxX: txEnd + 0.5,
              minY: ty - 0.5, maxY: tyEnd + 0.5,
              minZ: tz - 0.5, maxZ: tzEnd + 0.5,
            };
            const tileLocalBox = transformAABB(tileWorldBox, p.invWorldMat);
            const tileNode = pruneNodeForTile(
              cp.compiled,
              tileLocalBox.minX, tileLocalBox.maxX,
              tileLocalBox.minY, tileLocalBox.maxY,
              tileLocalBox.minZ, tileLocalBox.maxZ,
            );
            if (!tileNode) continue;

            // Exact-only brick-center rejection (never skips ellipsoid/loft/smin/folded radial)
            const wcx = (tx + txEnd) * 0.5;
            const wcy = (ty + tyEnd) * 0.5;
            const wcz = (tz + tzEnd) * 0.5;
            const lcx = im[0] * wcx + im[1] * wcy + im[2] * wcz + im[3];
            const lcy = im[4] * wcx + im[5] * wcy + im[6] * wcz + im[7];
            const lcz = im[8] * wcx + im[9] * wcy + im[10] * wcz + im[11];
            const localHalfDiag = halfDiag * Math.hypot(im[0], im[4], im[8]);
            if (canRejectExactTile(tileNode, lcx, lcy, lcz, localHalfDiag, rawEval)) {
              continue;
            }

            for (let wz = tz; wz <= tzEnd; wz++) {
              const izOff = (wz - bMinZ) * rawStrideZ;
              for (let wy = ty; wy <= tyEnd; wy++) {
                const iyOff = izOff + (wy - bMinY) * rw;
                for (let wx = tx; wx <= txEnd; wx++) {
                  const lx = im[0] * wx + im[1] * wy + im[2] * wz + im[3];
                  const ly = im[4] * wx + im[5] * wy + im[6] * wz + im[7];
                  const lz = im[8] * wx + im[9] * wy + im[10] * wz + im[11];
                  if (hasReqInlays) {
                    for (let ri = 0; ri < reqInlays.length; ri++) reqInlays[ri]!.touched = false;
                  }
                  evalNode(tileNode, lx, ly, lz, rawEval, 0, true);
                  if (rawEval.d <= OCCUPANCY_EPS) {
                    let carved = false;
                    if (hasCarves) {
                      for (let ci = 0; ci < activeCarves.length; ci++) {
                        evalNode(activeCarves[ci]!.node, wx, wy, wz, carveEval, 0, true);
                        if (carveEval.d <= OCCUPANCY_EPS) { carved = true; break; }
                      }
                    }
                    if (!carved) {
                      const idx = iyOff + (wx - bMinX);
                      rawMat[idx] = rawEval.mat !== 0 ? rawEval.mat : cp.defaultMatId;
                      rawPart[idx] = p.id;
                      if (hasReqInlays) {
                        for (let ri = 0; ri < reqInlays.length; ri++) {
                          if (reqInlays[ri]!.touched) reqInlays[ri]!.hits++;
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }

    if (hasReqInlays) {
      for (let ri = 0; ri < reqInlays.length; ri++) {
        const req = reqInlays[ri]!;
        if (req.hits === 0) {
          throw new Error(
            `SDF Compiler: required inlay (mat="${req.mat}") on part "${p.name}" produced 0 hits`,
          );
        }
      }
    }
  }

  // Pass 2: Exposed surface shell only (26-exposed for oct16 normals/flags, 6-exposed for stripe mode-vote)
  const partById = new Map<number, CompiledPartData>();
  const carvesByPart = new Map<number, typeof compiledCarves>();
  for (const cp of compiledParts) {
    partById.set(cp.placed.id, cp);
    carvesByPart.set(
      cp.placed.id,
      compiledCarves.filter((c) => !c.targets || c.targets.has(cp.placed.id)),
    );
  }

  const voteCounts = new Int16Array(256);
  const voteMatList = new Uint8Array(8);
  const exposed6ByPart = new Map<number, number[]>();

  for (let iz = 0; iz < rh; iz++) {
    const wz = iz + bMinZ;
    const zOff = iz * rawStrideZ;
    for (let iy = 0; iy < rl; iy++) {
      const wy = iy + bMinY;
      const yOff = zOff + iy * rw;
      for (let ix = 0; ix < rw; ix++) {
        const idx = yOff + ix;
        if (rawMat[idx] === 0) continue;

        const pid = rawPart[idx]!;
        // 6-exposure test (air-exposed exterior shell for stripe voting & scatter)
        const exp6 =
          ix === 0 || rawMat[idx - 1] === 0 ||
          ix === rw - 1 || rawMat[idx + 1] === 0 ||
          iy === 0 || rawMat[idx - rw] === 0 ||
          iy === rl - 1 || rawMat[idx + rw] === 0 ||
          iz === 0 || rawMat[idx - rawStrideZ] === 0 ||
          iz === rh - 1 || rawMat[idx + rawStrideZ] === 0;

        // 26-exposure test includes part boundaries so isolated part renders (onlyPartId) keep real normals & flags.
        let exp26 = exp6;
        if (!exp26) {
          outer: for (let dz = -1; dz <= 1; dz++) {
            const nzOff = (iz + dz) * rawStrideZ;
            for (let dy = -1; dy <= 1; dy++) {
              const nyOff = nzOff + (iy + dy) * rw;
              for (let dx = -1; dx <= 1; dx++) {
                const nIdx = nyOff + ix + dx;
                if (rawMat[nIdx] === 0 || rawPart[nIdx] !== pid) {
                  exp26 = true;
                  break outer;
                }
              }
            }
          }
        }
        if (!exp26) {
          rawNormals[idx] = encodeOct16(0, 0, 1);
          continue;
        }

        const cp = partById.get(pid)!;
        const p = cp.placed;
        const im = p.invWorldMat.m;
        const wm = p.worldMat.m;
        const wx = ix + bMinX;
        const lx = im[0] * wx + im[1] * wy + im[2] * wz + im[3];
        const ly = im[4] * wx + im[5] * wy + im[6] * wz + im[7];
        const lz = im[8] * wx + im[9] * wy + im[10] * wz + im[11];

        evalNode(cp.compiled, lx, ly, lz, rawEval, 0, false);

        // Compute world-space normal (check if carved surface wins)
        let gx = rawEval.gx, gy = rawEval.gy, gz = rawEval.gz;
        let flags = rawEval.flags;
        let planar = rawEval.planar && p.isOrtho90 && !rawEval.inSmin && !rawEval.normalTransferred;
        let wnx = 0, wny = 0, wnz = 1;
        let usedCarveNormal = false;

        // Check global carves: track the closest winning cutter (max -dCutter) with a canonical normal tie-breaker
        // so normals are strictly order-independent even on exact equidistant ties.
        const activeCarves = carvesByPart.get(pid)!;
        if (activeCarves.length > 0) {
          const scaleInv = Math.hypot(im[0], im[4], im[8]) || 1;
          const hostDistWorld = Math.abs(rawEval.d) / scaleInv;
          let bestCarveScore = -Infinity;
          for (let ci = 0; ci < activeCarves.length; ci++) {
            evalNode(activeCarves[ci]!.node, wx, wy, wz, carveEval, 0, false);
            const negD = -carveEval.d;
            const carveDistWorld = Math.abs(carveEval.d);
            if (carveDistWorld < hostDistWorld + 1e-4) {
              // Cutter surface dominates here — negate cutter world normal
              const cgx = -carveEval.gx, cgy = -carveEval.gy, cgz = -carveEval.gz;
              const cl = Math.hypot(cgx, cgy, cgz);
              if (cl > 1e-6) {
                const cnx = cgx / cl, cny = cgy / cl, cnz = cgz / cl;
                const betterScore = negD > bestCarveScore + 1e-12;
                const tieWins =
                  !usedCarveNormal ||
                  (Math.abs(negD - bestCarveScore) <= 1e-12 &&
                    (cnx < wnx - 1e-12 ||
                      (Math.abs(cnx - wnx) <= 1e-12 &&
                        (cny < wny - 1e-12 || (Math.abs(cny - wny) <= 1e-12 && cnz < wnz)))));
                if (betterScore || tieWins) {
                  bestCarveScore = negD;
                  wnx = cnx; wny = cny; wnz = cnz;
                  usedCarveNormal = true;
                  planar = carveEval.planar && !rawEval.inSmin && !rawEval.normalTransferred;
                }
              }
            }
          }
        }

        if (!usedCarveNormal) {
          const glen = Math.hypot(gx, gy, gz);
          if (glen < 1e-6 || !Number.isFinite(glen)) {
            const [fgx, fgy, fgz] = evalFallbackGrad(cp.compiled, lx, ly, lz, fallbackEval);
            const [tx, ty, tz] = applyRotMat(wm, fgx, fgy, fgz);
            const tl = Math.hypot(tx, ty, tz) || 1;
            wnx = tx / tl; wny = ty / tl; wnz = tz / tl;
            planar = false;
          } else {
            const [tx, ty, tz] = applyRotMat(wm, gx / glen, gy / glen, gz / glen);
            const tl = Math.hypot(tx, ty, tz) || 1;
            wnx = tx / tl; wny = ty / tl; wnz = tz / tl;
          }
        }

        if (planar) flags |= VOXEL_FLAG_FACE_SNAP;
        if (rawEval.normalTransferred) flags |= VOXEL_FLAG_NORMAL_TRANSFERRED;
        if (p.noOutline) flags |= VOXEL_FLAG_NO_OUTLINE;

        // Pass 2 material update (supports face-based paint fields)
        let finalMat = rawEval.mat !== 0 ? rawEval.mat : cp.defaultMatId;

        // Boundary 2x2x2 categorical mode-vote for 6-exposed voxels on varying fields (stripes).
        // Skip voting when a face/inlay/protected override already won at the voxel center.
        if (
          exp6 &&
          rawEval.varyingMat &&
          (flags & VOXEL_FLAG_PROTECTED) === 0 &&
          cp.compiled.hasVaryingMat
        ) {
          const centerMat = finalMat;
          let uniqueCount = 0;
          for (let sz = -1; sz <= 1; sz += 2) {
            for (let sy = -1; sy <= 1; sy += 2) {
              for (let sx = -1; sx <= 1; sx += 2) {
                const swx = wx + sx * 0.25;
                const swy = wy + sy * 0.25;
                const swz = wz + sz * 0.25;
                const slx = im[0] * swx + im[1] * swy + im[2] * swz + im[3];
                const sly = im[4] * swx + im[5] * swy + im[6] * swz + im[7];
                const slz = im[8] * swx + im[9] * swy + im[10] * swz + im[11];
                evalNode(cp.compiled, slx, sly, slz, subEval, 0, true);
                if (subEval.d <= OCCUPANCY_EPS) {
                  const sm = subEval.mat !== 0 ? subEval.mat : cp.defaultMatId;
                  if (voteCounts[sm] === 0) voteMatList[uniqueCount++] = sm;
                  voteCounts[sm] = (voteCounts[sm] ?? 0) + 1;
                }
              }
            }
          }
          if (uniqueCount > 0) {
            let bestMat = centerMat;
            let bestCount = -1;
            for (let k = 0; k < uniqueCount; k++) {
              const m = voteMatList[k]!;
              const c = voteCounts[m]!;
              if (
                c > bestCount ||
                (c === bestCount && (m === centerMat || (bestMat !== centerMat && m < bestMat)))
              ) {
                bestCount = c;
                bestMat = m;
              }
              voteCounts[m] = 0;
            }
            finalMat = bestMat;
          }
        }

        rawMat[idx] = finalMat;
        rawFlags[idx] = flags;
        rawNormals[idx] = encodeOct16(wnx, wny, wnz);

        if (exp6) {
          let list = exposed6ByPart.get(pid);
          if (!list) {
            list = [];
            exposed6ByPart.set(pid, list);
          }
          list.push(idx);
        }
      }
    }
  }

  // Deterministic stamps (applied per part in stamp-local frame, scoped to owning subtree)
  for (const cp of compiledParts) {
    if (cp.stamps.length === 0) continue;
    const p = cp.placed;
    for (const st of cp.stamps) {
      const { face, originUV, rows, protected: isProt } = st.op;
      const protFlag = isProt ? VOXEL_FLAG_PROTECTED : 0;
      const localToWorld = mulMat4(p.worldMat, st.localToPart);
      const worldToLocal = invRigidMat4(localToWorld);
      const lm = localToWorld.m;
      const wmInv = worldToLocal.m;
      const lScale = Math.hypot(lm[0], lm[4], lm[8]) || 1;
      const unitAxisAligned =
        Math.abs(lScale - 1) < 1e-6 &&
        Math.abs(Math.abs(lm[0]) - Math.round(Math.abs(lm[0]))) < 1e-6 &&
        Math.abs(Math.abs(lm[1]) - Math.round(Math.abs(lm[1]))) < 1e-6 &&
        Math.abs(Math.abs(lm[2]) - Math.round(Math.abs(lm[2]))) < 1e-6 &&
        Math.abs(Math.abs(lm[4]) - Math.round(Math.abs(lm[4]))) < 1e-6 &&
        Math.abs(Math.abs(lm[5]) - Math.round(Math.abs(lm[5]))) < 1e-6 &&
        Math.abs(Math.abs(lm[6]) - Math.round(Math.abs(lm[6]))) < 1e-6 &&
        Math.abs(Math.abs(lm[8]) - Math.round(Math.abs(lm[8]))) < 1e-6 &&
        Math.abs(Math.abs(lm[9]) - Math.round(Math.abs(lm[9]))) < 1e-6 &&
        Math.abs(Math.abs(lm[10]) - Math.round(Math.abs(lm[10]))) < 1e-6;
      const localStep = unitAxisAligned ? 1 : 0.5 / lScale;
      const lb = st.owner.bounds ?? transformAABB(p.worldBounds, worldToLocal);

      for (let r = 0; r < rows.length; r++) {
        const row = rows[r]!;
        for (let c = 0; c < row.length; c++) {
          const ch = row[c]!;
          const mId = st.legendIds[ch];
          if (!mId) continue;
          const u = Math.round(originUV[0] + c);
          const v = Math.round(originUV[1] + r);

          let tStart = 0, tEnd = 0, tDir = -1;
          if (face === '+Y') { tStart = Math.ceil(lb.maxY); tEnd = Math.floor(lb.minY); tDir = -1; }
          else if (face === '-Y') { tStart = Math.floor(lb.minY); tEnd = Math.ceil(lb.maxY); tDir = 1; }
          else if (face === '+X') { tStart = Math.ceil(lb.maxX); tEnd = Math.floor(lb.minX); tDir = -1; }
          else if (face === '-X') { tStart = Math.floor(lb.minX); tEnd = Math.ceil(lb.maxX); tDir = 1; }
          else if (face === '+Z') { tStart = Math.ceil(lb.maxZ); tEnd = Math.floor(lb.minZ); tDir = -1; }
          else { tStart = Math.floor(lb.minZ); tEnd = Math.ceil(lb.maxZ); tDir = 1; }

          let hitIdx = -1;
          for (let t = tStart; tDir < 0 ? t >= tEnd - 1e-6 : t <= tEnd + 1e-6; t += tDir * localStep) {
            let slx: number, sly: number, slz: number;
            if (face === '+Y' || face === '-Y') { slx = u; sly = t; slz = v; }
            else if (face === '+X' || face === '-X') { slx = t; sly = u; slz = v; }
            else { slx = u; sly = v; slz = t; }
            const wx = lm[0] * slx + lm[1] * sly + lm[2] * slz + lm[3];
            const wy = lm[4] * slx + lm[5] * sly + lm[6] * slz + lm[7];
            const wz = lm[8] * slx + lm[9] * sly + lm[10] * slz + lm[11];
            const ix = Math.round(wx) - bMinX;
            const iy = Math.round(wy) - bMinY;
            const iz = Math.round(wz) - bMinZ;
            if (ix < 0 || ix >= rw || iy < 0 || iy >= rl || iz < 0 || iz >= rh) continue;
            const i = iz * rawStrideZ + iy * rw + ix;
            if (rawPart[i] === p.id && rawMat[i] !== 0) {
              const vwx = ix + bMinX, vwy = iy + bMinY, vwz = iz + bMinZ;
              const vlx = wmInv[0] * vwx + wmInv[1] * vwy + wmInv[2] * vwz + wmInv[3];
              const vly = wmInv[4] * vwx + wmInv[5] * vwy + wmInv[6] * vwz + wmInv[7];
              const vlz = wmInv[8] * vwx + wmInv[9] * vwy + wmInv[10] * vwz + wmInv[11];
              evalNode(st.owner, vlx, vly, vlz, rawEval, 0, true);
              if (rawEval.d <= 0.5) {
                hitIdx = i;
                break;
              }
            }
          }
          if (hitIdx >= 0) {
            rawMat[hitIdx] = mId;
            rawFlags[hitIdx] = (rawFlags[hitIdx] ?? 0) | protFlag;
          }
        }
      }
    }
  }

  // Deterministic post-voxel 6-exposed scatter (scoped to owning subtree & local transform; PRESERVES host normals!)
  const neighborOffsets = [-1, 1, -rw, rw, -rawStrideZ, rawStrideZ];
  for (const cp of compiledParts) {
    if (cp.scatters.length === 0) continue;
    const exposed = exposed6ByPart.get(cp.placed.id);
    if (!exposed || exposed.length === 0) continue;
    const exposedSet = new Set(exposed);

    for (const sc of cp.scatters) {
      const worldToLocal = mulMat4(sc.partToLocal, cp.placed.invWorldMat);
      const wmInv = worldToLocal.m;
      const inScatterScope = (vIdx: number): boolean => {
        const vz = Math.floor(vIdx / rawStrideZ);
        const vrem = vIdx - vz * rawStrideZ;
        const vy = Math.floor(vrem / rw);
        const vx = vrem - vy * rw;
        const wx = vx + bMinX, wy = vy + bMinY, wz = vz + bMinZ;
        const lx = wmInv[0] * wx + wmInv[1] * wy + wmInv[2] * wz + wmInv[3];
        const ly = wmInv[4] * wx + wmInv[5] * wy + wmInv[6] * wz + wmInv[7];
        const lz = wmInv[8] * wx + wmInv[9] * wy + wmInv[10] * wz + wmInv[11];
        evalNode(sc.owner, lx, ly, lz, rawEval, 0, true);
        if (rawEval.d > 0.5) return false;
        if (sc.mask) {
          evalNode(sc.mask, lx, ly, lz, rawEval, 0, true);
          if (rawEval.d > 0) return false;
        }
        return true;
      };

      const rng = mulberry32(sc.op.seed);
      const candidates = exposed.slice();
      // Fisher-Yates deterministic shuffle
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = candidates[i]!;
        candidates[i] = candidates[j]!;
        candidates[j] = tmp;
      }

      const targetSize = sc.op.clusterSize ?? 2;
      const minSpacing2 = Math.pow(sc.op.minSpacing ?? 2, 2);
      const placedCenters: Array<[number, number, number]> = [];
      let clustersDone = 0;

      for (let ci = 0; ci < candidates.length && clustersDone < sc.op.count; ci++) {
        const seedIdx = candidates[ci]!;
        const iz = Math.floor(seedIdx / rawStrideZ);
        const rem = seedIdx - iz * rawStrideZ;
        const iy = Math.floor(rem / rw);
        const ix = rem - iy * rw;

        if (!inScatterScope(seedIdx)) continue;

        let tooClose = false;
        for (let pi = 0; pi < placedCenters.length; pi++) {
          const c = placedCenters[pi]!;
          const dx = ix - c[0], dy = iy - c[1], dz = iz - c[2];
          if (dx * dx + dy * dy + dz * dz < minSpacing2) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        // Grow cluster strictly to requested targetSize (2 or 3) before committing — never commit a 1-voxel cluster.
        const cluster: number[] = [seedIdx];
        for (let g = 1; g < targetSize; g++) {
          const frontier = cluster[cluster.length - 1]!;
          const startDir = Math.floor(rng() * 6);
          let added = false;
          for (let d = 0; d < 6; d++) {
            const nIdx = frontier + neighborOffsets[(startDir + d) % 6]!;
            if (
              exposedSet.has(nIdx) &&
              rawMat[nIdx] !== sc.matId &&
              !cluster.includes(nIdx) &&
              inScatterScope(nIdx)
            ) {
              cluster.push(nIdx);
              added = true;
              break;
            }
          }
          if (!added) break;
        }
        if (cluster.length >= targetSize) {
          for (let k = 0; k < cluster.length; k++) {
            rawMat[cluster[k]!] = sc.matId;
          }
          placedCenters.push([ix, iy, iz]);
          clustersDone++;
        }
      }
    }
  }

  // Tight-pack + centroid X/Y centering (within 0.5px of rotationCenter = ((w-1)/2, (l-1)/2))
  let tMinX = rw, tMaxX = -1, tMinY = rl, tMaxY = -1, tMinZ = rh, tMaxZ = -1;
  let sumX = 0, sumY = 0, occCount = 0;
  for (let iz = 0; iz < rh; iz++) {
    const zOff = iz * rawStrideZ;
    for (let iy = 0; iy < rl; iy++) {
      const yOff = zOff + iy * rw;
      for (let ix = 0; ix < rw; ix++) {
        if (rawMat[yOff + ix] !== 0) {
          if (ix < tMinX) tMinX = ix;
          if (ix > tMaxX) tMaxX = ix;
          if (iy < tMinY) tMinY = iy;
          if (iy > tMaxY) tMaxY = iy;
          if (iz < tMinZ) tMinZ = iz;
          if (iz > tMaxZ) tMaxZ = iz;
          sumX += ix;
          sumY += iy;
          occCount++;
        }
      }
    }
  }

  if (occCount === 0) {
    const empty: AuthoredVolumeIR = {
      w: 1, l: 1, h: 1,
      rotationCenter: [0, 0],
      matId: new Uint8Array(1),
      partId: new Uint16Array(1),
      flags: new Uint8Array(1),
      normals: new Uint16Array(1),
      normalEncoding: 'oct16-v1',
      modelHash: computeModelHash(scene),
      palette,
      parts: [],
      cavities: [...scene.cavities],
      packOffset: [0, 0, 0],
    };
    lastCompiledSceneByVolume.set(empty, scene);
    empty.surface = bakeSurfaceIRFromEvaluator(empty, createSceneEvaluator(scene));
    return empty;
  }

  const tightW = tMaxX - tMinX + 1;
  const tightL = tMaxY - tMinY + 1;
  const tightH = tMaxZ - tMinZ + 1;
  const centX = sumX / occCount - tMinX;
  const centY = sumY / occCount - tMinY;

  // Pad asymmetrically on left/right so centroid lands within 0.5px of (w-1)/2
  let padLeft = 0, padRight = 0;
  const diffX = centX - (tightW - 1) * 0.5;
  if (diffX > 0.5) padRight = Math.ceil(diffX * 2 - 1);
  else if (diffX < -0.5) padLeft = Math.ceil(-diffX * 2 - 1);

  let padBack = 0, padFront = 0;
  const diffY = centY - (tightL - 1) * 0.5;
  if (diffY > 0.5) padFront = Math.ceil(diffY * 2 - 1);
  else if (diffY < -0.5) padBack = Math.ceil(-diffY * 2 - 1);

  const w = tightW + padLeft + padRight;
  const l = tightL + padBack + padFront;
  const h = tightH;
  const strideZ = w * l;
  const total = w * l * h;

  const matId = new Uint8Array(total);
  const partId = new Uint16Array(total);
  const flags = new Uint8Array(total);
  const normals = new Uint16Array(total);

  const pMinXs = new Int32Array(scene.parts.length + 1).fill(0x7fffffff);
  const pMaxXs = new Int32Array(scene.parts.length + 1).fill(-0x7fffffff);
  const pMinYs = new Int32Array(scene.parts.length + 1).fill(0x7fffffff);
  const pMaxYs = new Int32Array(scene.parts.length + 1).fill(-0x7fffffff);
  const pMinZs = new Int32Array(scene.parts.length + 1).fill(0x7fffffff);
  const pMaxZs = new Int32Array(scene.parts.length + 1).fill(-0x7fffffff);
  const pCounts = new Int32Array(scene.parts.length + 1);

  for (let iz = 0; iz < tightH; iz++) {
    const srcZ = (iz + tMinZ) * rawStrideZ;
    const dstZ = iz * strideZ;
    for (let iy = 0; iy < tightL; iy++) {
      const srcY = srcZ + (iy + tMinY) * rw;
      const dy = iy + padBack;
      const dstY = dstZ + dy * w;
      for (let ix = 0; ix < tightW; ix++) {
        const srcIdx = srcY + ix + tMinX;
        const m = rawMat[srcIdx]!;
        if (m === 0) continue;
        const dx = ix + padLeft;
        const dstIdx = dstY + dx;
        const pid = rawPart[srcIdx]!;
        matId[dstIdx] = m;
        partId[dstIdx] = pid;
        flags[dstIdx] = rawFlags[srcIdx]!;
        normals[dstIdx] = rawNormals[srcIdx]!;
        if (dx < pMinXs[pid]!) pMinXs[pid] = dx;
        if (dx > pMaxXs[pid]!) pMaxXs[pid] = dx;
        if (dy < pMinYs[pid]!) pMinYs[pid] = dy;
        if (dy > pMaxYs[pid]!) pMaxYs[pid] = dy;
        if (iz < pMinZs[pid]!) pMinZs[pid] = iz;
        if (iz > pMaxZs[pid]!) pMaxZs[pid] = iz;
        pCounts[pid] = (pCounts[pid] ?? 0) + 1;
      }
    }
  }

  const parts: PartRecord[] = scene.parts.map((p) => {
    const cnt = pCounts[p.id]!;
    if (cnt === 0) {
      return {
        id: p.id,
        name: p.name,
        defaultMat: p.defaultMat,
        bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0, cx: 0, cy: 0, cz: 0 },
        voxelCount: 0,
      };
    }
    const minX = pMinXs[p.id]!, maxX = pMaxXs[p.id]!;
    const minY = pMinYs[p.id]!, maxY = pMaxYs[p.id]!;
    const minZ = pMinZs[p.id]!, maxZ = pMaxZs[p.id]!;
    return {
      id: p.id,
      name: p.name,
      defaultMat: p.defaultMat,
      bounds: {
        minX, maxX, minY, maxY, minZ, maxZ,
        cx: (minX + maxX) * 0.5,
        cy: (minY + maxY) * 0.5,
        cz: (minZ + maxZ) * 0.5,
      },
      voxelCount: cnt,
    };
  });

  const packOffset: readonly [number, number, number] = [
    padLeft - tMinX - bMinX,
    padBack - tMinY - bMinY,
    -tMinZ - bMinZ,
  ];

  const gameplayAnchor = scene.gameplayAnchor
    ? ([
        scene.gameplayAnchor[0] + packOffset[0],
        scene.gameplayAnchor[1] + packOffset[1],
        scene.gameplayAnchor[2] + packOffset[2],
      ] as const)
    : undefined;

  const cavities = scene.cavities.map((c) => ({
    ...c,
    region: {
      minX: c.region.minX + packOffset[0],
      maxX: c.region.maxX + packOffset[0],
      minY: c.region.minY + packOffset[1],
      maxY: c.region.maxY + packOffset[1],
      minZ: c.region.minZ + packOffset[2],
      maxZ: c.region.maxZ + packOffset[2],
    },
  }));

  const vol: AuthoredVolumeIR = {
    w, l, h,
    rotationCenter: [(w - 1) * 0.5, (l - 1) * 0.5],
    gameplayAnchor,
    matId,
    partId,
    flags,
    normals,
    normalEncoding: 'oct16-v1',
    modelHash: computeModelHash(scene),
    palette,
    parts,
    cavities,
    packOffset,
  };
  lastCompiledSceneByVolume.set(vol, scene);
  vol.surface = bakeSurfaceIRFromEvaluator(vol, createSceneEvaluator(scene));
  return vol;
}
