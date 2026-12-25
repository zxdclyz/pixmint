/**
 * Probe 02 Component 1 — Continuous SDF/CSG + Rigid Socket-DAG Modeling API
 *
 * Council #1 Architectural Lock:
 * - Coordinate system: integer voxel centers (voxel (ix,iy,iz) occupies [ix-0.5, ix+0.5)^3),
 *   +X Right, +Y Front, +Z Up, z = 0 ground.
 * - Zero camera parameters (no compensateSquash).
 * - Zero silent radius clamping: radius < 0.5 throws immediately.
 * - Explicit field-capability tag (`exact: boolean`) on every node.
 * - Serializable DAG IR (`SdfNode`, `MaterialField`, `SceneIR`).
 */

import type {
  AuthoredVolumeIR,
  Axis,
  DeclaredCavity,
  Face,
  MaterialPalette,
  Vec2,
  Vec3,
} from '../types';
import { compileScene } from './compiler';

// ---------------------------------------------------------------------------
// Blend, Transform, Socket & Material Field Types
// ---------------------------------------------------------------------------

export type BlendMode = 'hard' | { readonly smooth: number } | { readonly chamfer: number };

export type RotInput =
  | readonly [number, number, number]
  | { readonly yaw?: number; readonly pitch?: number; readonly roll?: number };

export interface TransformSpec {
  readonly pos?: Vec3;
  /** Radians: M = Rz(yaw) * Rx(pitch) * Ry(roll). Tuple form is [pitch, roll, yaw]. */
  readonly rot?: RotInput;
  /** Strictly positive uniform scalar scale (default 1). */
  readonly scale?: number;
}

export interface Mat4 {
  /** Column-major or row-major? Row-major 3x4 affine: [m00,m01,m02,tx, m10,m11,m12,ty, m20,m21,m22,tz]. */
  readonly m: readonly [
    number, number, number, number,
    number, number, number, number,
    number, number, number, number,
  ];
}

export interface Socket {
  readonly pos: Vec3;
  readonly normal: Vec3;
  readonly up?: Vec3;
}

export type MaterialCoord = 'u' | 'v' | 'theta' | 'x' | 'y' | 'z';

export type MaterialField =
  | { readonly kind: 'solid'; readonly mat: string }
  | {
      readonly kind: 'stripes';
      readonly coord: MaterialCoord;
      readonly width: number | readonly number[];
      readonly mats: readonly string[];
      readonly phase?: number;
    }
  | {
      readonly kind: 'inlay';
      readonly mask: SdfNode;
      readonly mat: string;
      readonly requireHit?: boolean;
      readonly protected?: boolean;
    }
  | {
      readonly kind: 'face';
      readonly dir: Vec3;
      readonly minDot: number;
      readonly mat: string;
      readonly protected?: boolean;
    };

export interface StampOp {
  readonly face: Face;
  readonly originUV: Vec2;
  readonly rows: readonly string[];
  readonly legend: Readonly<Record<string, string>>;
  readonly protected?: boolean;
}

export interface ScatterOp {
  readonly mat: string;
  readonly seed: number;
  readonly count: number;
  readonly clusterSize?: 2 | 3;
  readonly minSpacing?: number;
  readonly faceBias?: Vec3;
  readonly mask?: SdfNode;
}

export type LoftShape =
  | { readonly kind: 'rect'; readonly w: number; readonly h: number; readonly radius?: number }
  | { readonly kind: 'ellipse'; readonly rx: number; readonly ry: number }
  | { readonly kind: 'poly'; readonly pts: readonly Vec2[] };

export interface LoftSection {
  readonly pos: number;
  readonly shape: LoftShape;
}

export interface ExtrudeOpts {
  readonly axis?: Axis;
  readonly bevel?: number;
  readonly taper?: number;
  readonly mat?: string;
  /** Optional shared 2D centerline polyline for consistent stripe phase across curved arches/shells. */
  readonly refCurve?: readonly Vec2[];
}

export interface CylinderOpts {
  readonly axis?: Axis;
  readonly radius?: number;
  readonly mat?: string;
}

export interface AABB3 {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

// ---------------------------------------------------------------------------
// SdfNode Discriminated Union (Serializable, Immutable, Capability-Tagged)
// ---------------------------------------------------------------------------

interface BaseNode {
  readonly exact: boolean;
  /** Conservative minimum Lipschitz slope in (0, 1]: d(p) >= minLip * dist(p, bounds) outside bounds. */
  readonly minLip: number;
  /** Conservative local-space bounding box (null for unbounded half-space planes). */
  readonly bounds: AABB3 | null;
}

export interface BoxNode extends BaseNode {
  readonly kind: 'box';
  readonly size: Vec3;
  readonly radius: number;
  readonly chamfer: number;
  readonly mat?: string;
}

export interface PlaneNode extends BaseNode {
  readonly kind: 'plane';
  readonly normal: Vec3;
  readonly offset: number;
  readonly mat?: string;
}

export interface EllipsoidNode extends BaseNode {
  readonly kind: 'ellipsoid';
  readonly radii: Vec3;
  readonly mat?: string;
}

export interface CylinderNode extends BaseNode {
  readonly kind: 'cylinder';
  readonly height: number;
  readonly rBot: number;
  readonly rTop: number;
  readonly axis: Axis;
  readonly radius: number;
  readonly mat?: string;
}

export interface ExtrudeNode extends BaseNode {
  readonly kind: 'extrude';
  readonly poly2D: readonly Vec2[];
  readonly depth: number;
  readonly axis: Axis;
  readonly bevel: number;
  readonly taper: number;
  readonly mat?: string;
  readonly refCurve?: readonly Vec2[];
  readonly polySignedArea: number;
}

export interface RevolveNode extends BaseNode {
  readonly kind: 'revolve';
  readonly profileRZ: readonly Vec2[];
  readonly mat?: string;
}

export interface SweepNode extends BaseNode {
  readonly kind: 'sweep';
  readonly points: readonly Vec3[];
  readonly radii: readonly number[];
  readonly smooth: number;
  readonly mat?: string;
}

export interface LoftNode extends BaseNode {
  readonly kind: 'loft';
  readonly sections: readonly LoftSection[];
  readonly axis: Axis;
  readonly mat?: string;
}

export interface UnionNode extends BaseNode {
  readonly kind: 'union';
  readonly children: readonly SdfNode[];
  readonly blend: BlendMode;
}

export interface SubtractNode extends BaseNode {
  readonly kind: 'subtract';
  readonly base: SdfNode;
  readonly cutter: SdfNode;
  readonly blend: BlendMode;
  readonly cutMat?: string;
}

export interface IntersectNode extends BaseNode {
  readonly kind: 'intersect';
  readonly a: SdfNode;
  readonly b: SdfNode;
  readonly blend: BlendMode;
}

export interface OffsetNode extends BaseNode {
  readonly kind: 'offset';
  readonly child: SdfNode;
  readonly distance: number;
}

export interface ShellNode extends BaseNode {
  readonly kind: 'shell';
  readonly child: SdfNode;
  readonly thickness: number;
}

export interface TransformNode extends BaseNode {
  readonly kind: 'transform';
  readonly child: SdfNode;
  readonly pos: Vec3;
  readonly rot: readonly [number, number, number]; // [pitch, roll, yaw]
  readonly scale: number;
  readonly isOrtho90: boolean;
}

export interface MirrorNode extends BaseNode {
  readonly kind: 'mirror';
  readonly child: SdfNode;
  readonly axis: Axis;
  readonly pivot: number;
}

export interface RadialNode extends BaseNode {
  readonly kind: 'radial';
  readonly child: SdfNode;
  readonly count: number;
  readonly axis: Axis;
  readonly center: Vec3;
  readonly useExplicitUnion: boolean;
}

export interface PaintNode extends BaseNode {
  readonly kind: 'paint';
  readonly child: SdfNode;
  readonly field: MaterialField;
}

export interface StampNode extends BaseNode {
  readonly kind: 'stamp';
  readonly child: SdfNode;
  readonly stamp: StampOp;
}

export interface ScatterNode extends BaseNode {
  readonly kind: 'scatter';
  readonly child: SdfNode;
  readonly scatter: ScatterOp;
}

export interface NormalTransferNode extends BaseNode {
  readonly kind: 'normalTransfer';
  readonly detail: SdfNode;
  readonly envelope: SdfNode;
  readonly weight: number;
}

export type SdfNode =
  | BoxNode
  | PlaneNode
  | EllipsoidNode
  | CylinderNode
  | ExtrudeNode
  | RevolveNode
  | SweepNode
  | LoftNode
  | UnionNode
  | SubtractNode
  | IntersectNode
  | OffsetNode
  | ShellNode
  | TransformNode
  | MirrorNode
  | RadialNode
  | PaintNode
  | StampNode
  | ScatterNode
  | NormalTransferNode;

// ---------------------------------------------------------------------------
// Validation & Math Helpers
// ---------------------------------------------------------------------------

function assertFinite(v: number, label: string): number {
  if (!Number.isFinite(v)) {
    throw new Error(`sdf: ${label} must be finite, got ${v}`);
  }
  return v;
}

function assertRadius(r: number, label: string): number {
  assertFinite(r, label);
  if (r < 0.5) {
    throw new Error(`sdf: ${label} must be >= 0.5 (no silent clamping), got ${r}`);
  }
  return r;
}

function assertOptionalCorner(r: number | undefined, label: string): number {
  if (r === undefined || r === 0) return 0;
  return assertRadius(r, label);
}

function assertPositive(v: number, label: string): number {
  assertFinite(v, label);
  if (v <= 0) {
    throw new Error(`sdf: ${label} must be > 0, got ${v}`);
  }
  return v;
}

function assertBlend(blend: BlendMode | undefined): BlendMode {
  if (blend === undefined || blend === 'hard') return 'hard';
  if ('smooth' in blend) {
    assertFinite(blend.smooth, 'blend.smooth');
    if (blend.smooth <= 0) {
      throw new Error(`sdf: blend.smooth must be > 0, got ${blend.smooth}`);
    }
    return { smooth: blend.smooth };
  }
  assertFinite(blend.chamfer, 'blend.chamfer');
  if (blend.chamfer <= 0) {
    throw new Error(`sdf: blend.chamfer must be > 0, got ${blend.chamfer}`);
  }
  return { chamfer: blend.chamfer };
}

export function normalizeRot(rot: RotInput | undefined): readonly [number, number, number] {
  if (!rot) return [0, 0, 0];
  if (Array.isArray(rot)) {
    return [
      assertFinite(rot[0], 'rot[0]'),
      assertFinite(rot[1], 'rot[1]'),
      assertFinite(rot[2], 'rot[2]'),
    ];
  }
  const obj = rot as { readonly yaw?: number; readonly pitch?: number; readonly roll?: number };
  return [
    assertFinite(obj.pitch ?? 0, 'rot.pitch'),
    assertFinite(obj.roll ?? 0, 'rot.roll'),
    assertFinite(obj.yaw ?? 0, 'rot.yaw'),
  ];
}

export function snapTrig(x: number): number {
  return Math.abs(x) < 1e-12 ? 0 : Math.abs(Math.abs(x) - 1) < 1e-12 ? Math.sign(x) : x;
}

/**
 * Compute row-major 3x4 affine matrix M = T(pos) * Rz(yaw) * Rx(pitch) * Ry(roll) * S(scale).
 */
export function makeTransformMatrix(
  pos: Vec3,
  rot: readonly [number, number, number],
  scale: number,
): { mat: Mat4; isOrtho90: boolean } {
  const [pitch, roll, yaw] = rot;
  const cz = snapTrig(Math.cos(yaw));
  const sz = snapTrig(Math.sin(yaw));
  const cx = snapTrig(Math.cos(pitch));
  const sx = snapTrig(Math.sin(pitch));
  const cy = snapTrig(Math.cos(roll));
  const sy = snapTrig(Math.sin(roll));

  // R = Rz * Rx * Ry
  const r00 = cz * cy - sz * sx * sy;
  const r01 = -sz * cx;
  const r02 = cz * sy + sz * sx * cy;
  const r10 = sz * cy + cz * sx * sy;
  const r11 = cz * cx;
  const r12 = sz * sy - cz * sx * cy;
  const r20 = -cx * sy;
  const r21 = sx;
  const r22 = cx * cy;

  const isOrtho90 =
    isZeroOrOne(r00) && isZeroOrOne(r01) && isZeroOrOne(r02) &&
    isZeroOrOne(r10) && isZeroOrOne(r11) && isZeroOrOne(r12) &&
    isZeroOrOne(r20) && isZeroOrOne(r21) && isZeroOrOne(r22);

  return {
    mat: {
      m: [
        r00 * scale, r01 * scale, r02 * scale, pos[0],
        r10 * scale, r11 * scale, r12 * scale, pos[1],
        r20 * scale, r21 * scale, r22 * scale, pos[2],
      ],
    },
    isOrtho90,
  };
}

function isZeroOrOne(v: number): boolean {
  const a = Math.abs(v);
  return a < 1e-12 || Math.abs(a - 1) < 1e-12;
}

export function mulMat4(a: Mat4, b: Mat4): Mat4 {
  const am = a.m;
  const bm = b.m;
  return {
    m: [
      am[0] * bm[0] + am[1] * bm[4] + am[2] * bm[8],
      am[0] * bm[1] + am[1] * bm[5] + am[2] * bm[9],
      am[0] * bm[2] + am[1] * bm[6] + am[2] * bm[10],
      am[0] * bm[3] + am[1] * bm[7] + am[2] * bm[11] + am[3],
      am[4] * bm[0] + am[5] * bm[4] + am[6] * bm[8],
      am[4] * bm[1] + am[5] * bm[5] + am[6] * bm[9],
      am[4] * bm[2] + am[5] * bm[6] + am[6] * bm[10],
      am[4] * bm[3] + am[5] * bm[7] + am[6] * bm[11] + am[7],
      am[8] * bm[0] + am[9] * bm[4] + am[10] * bm[8],
      am[8] * bm[1] + am[9] * bm[5] + am[10] * bm[9],
      am[8] * bm[2] + am[9] * bm[6] + am[10] * bm[10],
      am[8] * bm[3] + am[9] * bm[7] + am[10] * bm[11] + am[11],
    ],
  };
}

export function invRigidMat4(a: Mat4): Mat4 {
  const m = a.m;
  // Works for rigid OR uniform-scaled orthogonal transforms: M = s * R | t
  const s2 = m[0] * m[0] + m[4] * m[4] + m[8] * m[8];
  const invS2 = 1 / s2;
  const r00 = m[0] * invS2, r01 = m[4] * invS2, r02 = m[8] * invS2;
  const r10 = m[1] * invS2, r11 = m[5] * invS2, r12 = m[9] * invS2;
  const r20 = m[2] * invS2, r21 = m[6] * invS2, r22 = m[10] * invS2;
  const tx = -(r00 * m[3] + r01 * m[7] + r02 * m[11]);
  const ty = -(r10 * m[3] + r11 * m[7] + r12 * m[11]);
  const tz = -(r20 * m[3] + r21 * m[7] + r22 * m[11]);
  return {
    m: [r00, r01, r02, tx, r10, r11, r12, ty, r20, r21, r22, tz],
  };
}

export function transformPoint(a: Mat4, p: Vec3): Vec3 {
  const m = a.m;
  return [
    m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
    m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
    m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
  ];
}

export function identityMat4(): Mat4 {
  return { m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] };
}

export function socketToMat4(socket: Socket): Mat4 {
  const nLen = Math.hypot(socket.normal[0], socket.normal[1], socket.normal[2]);
  if (nLen < 1e-8) throw new Error('socket: degenerate normal');
  const nx = socket.normal[0] / nLen;
  const ny = socket.normal[1] / nLen;
  const nz = socket.normal[2] / nLen;

  // Choose default up reference perpendicular to normal
  let ux = 0, uy = 0, uz = 1;
  if (socket.up) {
    ux = socket.up[0];
    uy = socket.up[1];
    uz = socket.up[2];
  } else if (Math.abs(nz) > 0.99) {
    ux = 0; uy = 1; uz = 0;
  }
  // Orthogonalize up against normal: tangent = normalize(up × normal)
  let tx = uy * nz - uz * ny;
  let ty = uz * nx - ux * nz;
  let tz = ux * ny - uy * nx;
  const tLen = Math.hypot(tx, ty, tz);
  if (tLen < 1e-8) {
    throw new Error('socket: up vector is collinear with normal');
  }
  tx /= tLen; ty /= tLen; tz /= tLen;
  // bitangent = normal × tangent (matches orthogonal up direction)
  const bx = ny * tz - nz * ty;
  const by = nz * tx - nx * tz;
  const bz = nx * ty - ny * tx;

  // Columns: [tangent, bitangent, normal], origin = pos
  return {
    m: [
      snapTrig(tx), snapTrig(bx), snapTrig(nx), socket.pos[0],
      snapTrig(ty), snapTrig(by), snapTrig(ny), socket.pos[1],
      snapTrig(tz), snapTrig(bz), snapTrig(nz), socket.pos[2],
    ],
  };
}

// ---------------------------------------------------------------------------
// Conservative Bounds Helpers
// ---------------------------------------------------------------------------

function makeBox(minX: number, maxX: number, minY: number, maxY: number, minZ: number, maxZ: number): AABB3 {
  return { minX, maxX, minY, maxY, minZ, maxZ };
}

function inflateBox(b: AABB3 | null, pad: number): AABB3 | null {
  if (!b) return null;
  return makeBox(b.minX - pad, b.maxX + pad, b.minY - pad, b.maxY + pad, b.minZ - pad, b.maxZ + pad);
}

function unionBox(a: AABB3 | null, b: AABB3 | null): AABB3 | null {
  if (!a || !b) return null;
  return makeBox(
    Math.min(a.minX, b.minX), Math.max(a.maxX, b.maxX),
    Math.min(a.minY, b.minY), Math.max(a.maxY, b.maxY),
    Math.min(a.minZ, b.minZ), Math.max(a.maxZ, b.maxZ),
  );
}

function intersectBox(a: AABB3 | null, b: AABB3 | null): AABB3 | null {
  if (!a) return b;
  if (!b) return a;
  return makeBox(
    Math.max(a.minX, b.minX), Math.min(a.maxX, b.maxX),
    Math.max(a.minY, b.minY), Math.min(a.maxY, b.maxY),
    Math.max(a.minZ, b.minZ), Math.min(a.maxZ, b.maxZ),
  );
}

export function transformAABB(b: AABB3, mat: Mat4): AABB3 {
  const m = mat.m;
  const cx = (b.minX + b.maxX) * 0.5;
  const cy = (b.minY + b.maxY) * 0.5;
  const cz = (b.minZ + b.maxZ) * 0.5;
  const hx = (b.maxX - b.minX) * 0.5;
  const hy = (b.maxY - b.minY) * 0.5;
  const hz = (b.maxZ - b.minZ) * 0.5;

  const ncx = m[0] * cx + m[1] * cy + m[2] * cz + m[3];
  const ncy = m[4] * cx + m[5] * cy + m[6] * cz + m[7];
  const ncz = m[8] * cx + m[9] * cy + m[10] * cz + m[11];

  const nhx = Math.abs(m[0]) * hx + Math.abs(m[1]) * hy + Math.abs(m[2]) * hz;
  const nhy = Math.abs(m[4]) * hx + Math.abs(m[5]) * hy + Math.abs(m[6]) * hz;
  const nhz = Math.abs(m[8]) * hx + Math.abs(m[9]) * hy + Math.abs(m[10]) * hz;

  return makeBox(ncx - nhx, ncx + nhx, ncy - nhy, ncy + nhy, ncz - nhz, ncz + nhz);
}

function polySignedArea2D(pts: readonly Vec2[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    area += p[0] * q[1] - q[0] * p[1];
  }
  return area * 0.5;
}

function polyBounds2D(pts: readonly Vec2[]): [number, number, number, number] {
  let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
  for (const [u, v] of pts) {
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  return [minU, maxU, minV, maxV];
}

function loftShapeBounds2D(shape: LoftShape): [number, number, number, number] {
  if (shape.kind === 'rect') {
    const hw = shape.w * 0.5;
    const hh = shape.h * 0.5;
    return [-hw, hw, -hh, hh];
  }
  if (shape.kind === 'ellipse') {
    return [-shape.rx, shape.rx, -shape.ry, shape.ry];
  }
  return polyBounds2D(shape.pts);
}

function axisBox(
  minU: number, maxU: number,
  minV: number, maxV: number,
  minW: number, maxW: number,
  axis: Axis,
): AABB3 {
  if (axis === 'Z') return makeBox(minU, maxU, minV, maxV, minW, maxW);
  if (axis === 'Y') return makeBox(minU, maxU, minW, maxW, minV, maxV);
  return makeBox(minW, maxW, minU, maxU, minV, maxV);
}

function checkRadialSectorFits(child: SdfNode, count: number, axis: Axis, center: Vec3): boolean {
  if (!child.bounds) return false;
  const b = child.bounds;
  const halfAngle = Math.PI / count;
  const corners: Vec3[] = [
    [b.minX, b.minY, b.minZ], [b.maxX, b.minY, b.minZ],
    [b.minX, b.maxY, b.minZ], [b.maxX, b.maxY, b.minZ],
    [b.minX, b.minY, b.maxZ], [b.maxX, b.minY, b.maxZ],
    [b.minX, b.maxY, b.maxZ], [b.maxX, b.maxY, b.maxZ],
  ];
  let minA = Infinity;
  let maxA = -Infinity;
  for (const c of corners) {
    const dx = c[0] - center[0];
    const dy = c[1] - center[1];
    const dz = c[2] - center[2];
    const u = axis === 'X' ? dy : dx;
    const v = axis === 'Z' ? dy : dz;
    if (Math.hypot(u, v) < 1e-6) return false; // crosses axis -> fall back to explicit union
    const a = Math.atan2(v, u);
    if (a < minA) minA = a;
    if (a > maxA) maxA = a;
  }
  return maxA - minA < halfAngle * 2 - 1e-3 && minA > -halfAngle + 1e-3 && maxA < halfAngle - 1e-3;
}

// ---------------------------------------------------------------------------
// 10-Family Continuous SDF/CSG Constructors (`sdf.*`)
// ---------------------------------------------------------------------------

export const sdf = {
  // 1. Basic solids & half-space
  box(size: Vec3, opts?: { radius?: number; chamfer?: number; mat?: string }): BoxNode {
    const sx = assertPositive(size[0], 'box.size[0]');
    const sy = assertPositive(size[1], 'box.size[1]');
    const sz = assertPositive(size[2], 'box.size[2]');
    const radius = assertOptionalCorner(opts?.radius, 'box.radius');
    const chamfer = assertOptionalCorner(opts?.chamfer, 'box.chamfer');
    if (radius > 0 && chamfer > 0) {
      throw new Error('sdf.box: cannot specify both radius and chamfer');
    }
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    return {
      kind: 'box',
      exact: true,
      minLip: 1,
      size: [sx, sy, sz],
      radius,
      chamfer,
      mat: opts?.mat,
      bounds: makeBox(-hx, hx, -hy, hy, -hz, hz),
    };
  },

  /** Legacy inclusive integer interval adapter: boxBounds([0,0,0],[3,3,3]) -> exact 4x4x4 centered at (1.5,1.5,1.5). */
  boxBounds(min: Vec3, max: Vec3, opts?: { radius?: number; chamfer?: number; mat?: string }): TransformNode {
    const sx = max[0] - min[0] + 1;
    const sy = max[1] - min[1] + 1;
    const sz = max[2] - min[2] + 1;
    const cx = (min[0] + max[0]) * 0.5;
    const cy = (min[1] + max[1]) * 0.5;
    const cz = (min[2] + max[2]) * 0.5;
    return sdf.transform(sdf.box([sx, sy, sz], opts), { pos: [cx, cy, cz] });
  },

  plane(normal: Vec3, offset: number, mat?: string): PlaneNode {
    const len = Math.hypot(normal[0], normal[1], normal[2]);
    if (len < 1e-8 || !Number.isFinite(len)) {
      throw new Error(`sdf.plane: degenerate normal (${normal.join(', ')})`);
    }
    assertFinite(offset, 'plane.offset');
    return {
      kind: 'plane',
      exact: true,
      minLip: 1,
      normal: [normal[0] / len, normal[1] / len, normal[2] / len],
      offset,
      mat,
      bounds: null,
    };
  },

  // 2. Ellipsoid, sphere & cylinder/cone
  ellipsoid(radii: Vec3 | number, mat?: string): EllipsoidNode {
    const rx = assertRadius(typeof radii === 'number' ? radii : radii[0], 'ellipsoid.rx');
    const ry = assertRadius(typeof radii === 'number' ? radii : radii[1], 'ellipsoid.ry');
    const rz = assertRadius(typeof radii === 'number' ? radii : radii[2], 'ellipsoid.rz');
    const minR = Math.min(rx, ry, rz);
    const maxR = Math.max(rx, ry, rz);
    const exact = Math.abs(rx - ry) < 1e-9 && Math.abs(ry - rz) < 1e-9;
    return {
      kind: 'ellipsoid',
      exact,
      minLip: exact ? 1 : minR / maxR,
      radii: [rx, ry, rz],
      mat,
      bounds: makeBox(-rx, rx, -ry, ry, -rz, rz),
    };
  },

  cylinder(height: number, rBot: number, rTop?: number, opts?: CylinderOpts): CylinderNode {
    const h = assertPositive(height, 'cylinder.height');
    const rb = assertRadius(rBot, 'cylinder.rBot');
    const rt = rTop === undefined ? rb : assertRadius(rTop, 'cylinder.rTop');
    const rad = assertOptionalCorner(opts?.radius, 'cylinder.radius');
    const axis = opts?.axis ?? 'Z';
    const maxR = Math.max(rb, rt);
    const hh = h * 0.5;
    return {
      kind: 'cylinder',
      exact: true,
      minLip: 1,
      height: h,
      rBot: rb,
      rTop: rt,
      axis,
      radius: rad,
      mat: opts?.mat,
      bounds: axisBox(-maxR, maxR, -maxR, maxR, -hh, hh, axis),
    };
  },

  // 3. Extrude (exact 2D polygon SDF + axial + Euclidean bevel + intrinsic chart)
  extrude(poly2D: readonly Vec2[], depth: number, opts?: ExtrudeOpts): ExtrudeNode {
    if (poly2D.length < 3) throw new Error('sdf.extrude: poly2D requires >= 3 vertices');
    const d = assertPositive(depth, 'extrude.depth');
    const bevel = assertOptionalCorner(opts?.bevel, 'extrude.bevel');
    const taper = opts?.taper ?? 0;
    assertFinite(taper, 'extrude.taper');
    const axis = opts?.axis ?? 'Z';
    const [minU, maxU, minV, maxV] = polyBounds2D(poly2D);
    const hd = d * 0.5;
    const halfH = Math.max(0, hd - bevel);
    // Match evalNode extrude scaling: s(w) = max(0.05, 1 - taper * (w / halfH)) across w in [-hd, hd]
    const ratio = Math.abs(taper) > 1e-9 && halfH > 1e-9 ? hd / halfH : 0;
    const scaleStart = Math.max(0.05, 1 + taper * ratio);
    const scaleEnd = Math.max(0.05, 1 - taper * ratio);
    const minScale = Math.min(1, scaleStart, scaleEnd);
    const maxScale = Math.max(1, scaleStart, scaleEnd);
    const bMinU = Math.min(minU * minScale, minU * maxScale) - bevel;
    const bMaxU = Math.max(maxU * minScale, maxU * maxScale) + bevel;
    const bMinV = Math.min(minV * minScale, minV * maxScale) - bevel;
    const bMaxV = Math.max(maxV * minScale, maxV * maxScale) + bevel;
    const maxW = Math.max(hd, bevel);
    return {
      kind: 'extrude',
      exact: Math.abs(taper) < 1e-9,
      minLip: 1,
      poly2D: poly2D.map(([u, v]) => [assertFinite(u, 'poly.u'), assertFinite(v, 'poly.v')] as const),
      depth: d,
      axis,
      bevel,
      taper,
      mat: opts?.mat,
      refCurve: opts?.refCurve?.map(([u, v]) => [u, v] as const),
      polySignedArea: polySignedArea2D(poly2D),
      bounds: axisBox(bMinU, bMaxU, bMinV, bMaxV, -maxW, maxW, axis),
    };
  },

  // 4. Revolve around Z axis: profileRZ = [[r, z], ...] closed continuous polygon
  revolve(profileRZ: readonly Vec2[], opts?: { mat?: string }): RevolveNode {
    if (profileRZ.length < 3) throw new Error('sdf.revolve: profileRZ requires >= 3 vertices');
    let maxR = 0, minZ = Infinity, maxZ = -Infinity;
    for (const [r, z] of profileRZ) {
      assertFinite(r, 'revolve.r');
      assertFinite(z, 'revolve.z');
      if (r > maxR) maxR = r;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    if (maxR < 0.5) throw new Error(`sdf.revolve: max radius must be >= 0.5, got ${maxR}`);
    return {
      kind: 'revolve',
      exact: true,
      minLip: 1,
      profileRZ: profileRZ.map(([r, z]) => [r, z] as const),
      mat: opts?.mat,
      bounds: makeBox(-maxR, maxR, -maxR, maxR, minZ, maxZ),
    };
  },

  // 5. Sweep (exact IQ sdRoundCone chain; smooth > 0 blends joints with polynomial smin)
  sweep(
    points: readonly Vec3[],
    radii: number | readonly [number, number] | readonly number[],
    opts?: { smooth?: number; mat?: string },
  ): SweepNode {
    if (points.length < 2) throw new Error('sdf.sweep: requires >= 2 points');
    const n = points.length;
    const rads: number[] = [];
    if (typeof radii === 'number') {
      const r = assertRadius(radii, 'sweep.radius');
      for (let i = 0; i < n; i++) rads.push(r);
    } else if (radii.length === 2 && n > 2) {
      const r0 = assertRadius(radii[0]!, 'sweep.radii[0]');
      const r1 = assertRadius(radii[1]!, 'sweep.radii[1]');
      const cumLen: number[] = [0];
      let totalLen = 0;
      for (let i = 1; i < n; i++) {
        const a = points[i - 1]!;
        const b = points[i]!;
        totalLen += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        cumLen.push(totalLen);
      }
      for (let i = 0; i < n; i++) {
        const t = totalLen > 1e-12 ? cumLen[i]! / totalLen : 0;
        rads.push(r0 + (r1 - r0) * t);
      }
    } else if (radii.length === n) {
      for (let i = 0; i < n; i++) rads.push(assertRadius(radii[i]!, `sweep.radii[${i}]`));
    } else {
      throw new Error(`sdf.sweep: radii length (${radii.length}) must be 1, 2, or match points (${n})`);
    }

    const smooth = opts?.smooth ?? 0;
    if (smooth < 0 || !Number.isFinite(smooth)) {
      throw new Error(`sdf.sweep: smooth must be >= 0, got ${smooth}`);
    }

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      const p = points[i]!;
      const r = rads[i]!;
      if (p[0] - r < minX) minX = p[0] - r;
      if (p[0] + r > maxX) maxX = p[0] + r;
      if (p[1] - r < minY) minY = p[1] - r;
      if (p[1] + r > maxY) maxY = p[1] + r;
      if (p[2] - r < minZ) minZ = p[2] - r;
      if (p[2] + r > maxZ) maxZ = p[2] + r;
    }
    // Chained pairwise smin across (n - 1) segments has (n - 2) merges, each lowering d by up to k/4
    const pad = Math.max(0, n - 2) * smooth * 0.25;
    return {
      kind: 'sweep',
      exact: smooth === 0,
      minLip: 1,
      points: points.map(([x, y, z]) => [x, y, z] as const),
      radii: rads,
      smooth,
      mat: opts?.mat,
      bounds: makeBox(minX - pad, maxX + pad, minY - pad, maxY + pad, minZ - pad, maxZ + pad),
    };
  },

  // 6. Loft (non-exact implicit field with analytical partial derivatives including ∂d/∂z)
  loft(sections2D: readonly LoftSection[], opts?: { axis?: Axis; mat?: string }): LoftNode {
    if (sections2D.length < 2) throw new Error('sdf.loft: requires >= 2 sections');
    const sorted = [...sections2D].sort((a, b) => a.pos - b.pos);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i]!.pos <= sorted[i - 1]!.pos) {
        throw new Error('sdf.loft: section positions must be strictly increasing');
      }
    }
    let minSecLip = 1;
    for (const s of sorted) {
      if (s.shape.kind === 'rect') {
        assertPositive(s.shape.w, 'loft.rect.w');
        assertPositive(s.shape.h, 'loft.rect.h');
        assertOptionalCorner(s.shape.radius, 'loft.rect.radius');
      } else if (s.shape.kind === 'ellipse') {
        const rx = assertRadius(s.shape.rx, 'loft.ellipse.rx');
        const ry = assertRadius(s.shape.ry, 'loft.ellipse.ry');
        minSecLip = Math.min(minSecLip, Math.min(rx, ry) / Math.max(rx, ry));
      } else if (s.shape.pts.length < 3) {
        throw new Error('sdf.loft: poly section requires >= 3 vertices');
      }
    }
    const axis = opts?.axis ?? 'Z';
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const s of sorted) {
      const [u0, u1, v0, v1] = loftShapeBounds2D(s.shape);
      if (u0 < minU) minU = u0;
      if (u1 > maxU) maxU = u1;
      if (v0 < minV) minV = v0;
      if (v1 > maxV) maxV = v1;
    }
    return {
      kind: 'loft',
      exact: false,
      minLip: minSecLip * Math.SQRT1_2,
      sections: sorted,
      axis,
      mat: opts?.mat,
      bounds: axisBox(minU, maxU, minV, maxV, sorted[0]!.pos, sorted[sorted.length - 1]!.pos, axis),
    };
  },

  // 7. CSG Booleans
  union(nodes: readonly SdfNode[], blend?: BlendMode): UnionNode {
    if (nodes.length === 0) throw new Error('sdf.union: requires at least 1 node');
    const b = assertBlend(blend);
    const mergeCount = Math.max(0, nodes.length - 1);
    const rawPad = b === 'hard' ? 0 : 'smooth' in b ? mergeCount * b.smooth * 0.25 : mergeCount * b.chamfer * Math.SQRT1_2;
    let bounds: AABB3 | null = nodes[0]!.bounds;
    let exact = b === 'hard' && nodes[0]!.exact;
    let minLip = nodes[0]!.minLip;
    for (let i = 1; i < nodes.length; i++) {
      bounds = unionBox(bounds, nodes[i]!.bounds);
      if (!nodes[i]!.exact) exact = false;
      if (nodes[i]!.minLip < minLip) minLip = nodes[i]!.minLip;
    }
    if (b !== 'hard') exact = false;
    const inflatedPad = rawPad > 0 ? rawPad / Math.max(minLip, 1e-6) : 0;
    return {
      kind: 'union',
      exact,
      minLip,
      children: [...nodes],
      blend: b,
      bounds: inflatedPad > 0 ? inflateBox(bounds, inflatedPad) : bounds,
    };
  },

  subtract(base: SdfNode, cutter: SdfNode, opts?: { blend?: BlendMode; cutMat?: string }): SubtractNode {
    const b = assertBlend(opts?.blend);
    // Subtraction cannot expand outside base's volume (smax(dA, -dB, k) >= dA), so base.bounds & base.minLip stay conservative.
    return {
      kind: 'subtract',
      exact: b === 'hard' && base.exact && cutter.exact,
      minLip: base.minLip,
      base,
      cutter,
      blend: b,
      cutMat: opts?.cutMat,
      bounds: base.bounds,
    };
  },

  intersect(a: SdfNode, b: SdfNode, blend?: BlendMode): IntersectNode {
    const bl = assertBlend(blend);
    return {
      kind: 'intersect',
      exact: bl === 'hard' && a.exact && b.exact,
      minLip: Math.min(a.minLip, b.minLip) * Math.SQRT1_2,
      a,
      b,
      blend: bl,
      bounds: intersectBox(a.bounds, b.bounds),
    };
  },

  // 8. Offset & Shell
  offset(node: SdfNode, d: number): OffsetNode {
    assertFinite(d, 'offset.d');
    const pad = d > 0 ? d / Math.max(node.minLip, 1e-6) : 0;
    return {
      kind: 'offset',
      exact: node.exact,
      minLip: node.minLip,
      child: node,
      distance: d,
      bounds: pad > 0 ? inflateBox(node.bounds, pad) : node.bounds,
    };
  },

  shell(node: SdfNode, thickness: number): ShellNode {
    const t = assertPositive(thickness, 'shell.thickness');
    const pad = (t * 0.5) / Math.max(node.minLip, 1e-6);
    return {
      kind: 'shell',
      exact: node.exact,
      minLip: node.minLip,
      child: node,
      thickness: t,
      // |d| - t/2 expands outward by (t/2) / minLip
      bounds: inflateBox(node.bounds, pad),
    };
  },

  // 9. Continuous Transforms & Symmetry
  transform(node: SdfNode, spec: TransformSpec): TransformNode {
    const pos: Vec3 = spec.pos
      ? [assertFinite(spec.pos[0], 'pos[0]'), assertFinite(spec.pos[1], 'pos[1]'), assertFinite(spec.pos[2], 'pos[2]')]
      : [0, 0, 0];
    const rot = normalizeRot(spec.rot);
    const scale = spec.scale === undefined ? 1 : assertPositive(spec.scale, 'transform.scale');
    const { mat, isOrtho90 } = makeTransformMatrix(pos, rot, scale);
    return {
      kind: 'transform',
      exact: node.exact,
      minLip: node.minLip,
      child: node,
      pos,
      rot,
      scale,
      isOrtho90,
      bounds: node.bounds ? transformAABB(node.bounds, mat) : null,
    };
  },

  mirror(node: SdfNode, axis: Axis, pivot = 0): MirrorNode {
    assertFinite(pivot, 'mirror.pivot');
    let bounds: AABB3 | null = null;
    if (node.bounds) {
      const b = node.bounds;
      if (axis === 'X') {
        bounds = unionBox(b, makeBox(2 * pivot - b.maxX, 2 * pivot - b.minX, b.minY, b.maxY, b.minZ, b.maxZ));
      } else if (axis === 'Y') {
        bounds = unionBox(b, makeBox(b.minX, b.maxX, 2 * pivot - b.maxY, 2 * pivot - b.minY, b.minZ, b.maxZ));
      } else {
        bounds = unionBox(b, makeBox(b.minX, b.maxX, b.minY, b.maxY, 2 * pivot - b.maxZ, 2 * pivot - b.minZ));
      }
    }
    return {
      kind: 'mirror',
      exact: node.exact,
      minLip: node.minLip,
      child: node,
      axis,
      pivot,
      bounds,
    };
  },

  radial(node: SdfNode, count: number, axis: Axis = 'Z', center: Vec3 = [0, 0, 0]): RadialNode {
    if (!Number.isInteger(count) || count < 2) {
      throw new Error(`sdf.radial: count must be an integer >= 2, got ${count}`);
    }
    const useExplicitUnion = !checkRadialSectorFits(node, count, axis, center);
    let bounds: AABB3 | null = null;
    if (node.bounds) {
      const b = node.bounds;
      let maxR = 0;
      const cs: Vec3[] = [
        [b.minX, b.minY, b.minZ], [b.maxX, b.minY, b.minZ],
        [b.minX, b.maxY, b.minZ], [b.maxX, b.maxY, b.minZ],
        [b.minX, b.minY, b.maxZ], [b.maxX, b.minY, b.maxZ],
        [b.minX, b.maxY, b.maxZ], [b.maxX, b.maxY, b.maxZ],
      ];
      for (const c of cs) {
        const u = axis === 'X' ? c[1] - center[1] : c[0] - center[0];
        const v = axis === 'Z' ? c[1] - center[1] : c[2] - center[2];
        const r = Math.hypot(u, v);
        if (r > maxR) maxR = r;
      }
      if (axis === 'Z') bounds = makeBox(center[0] - maxR, center[0] + maxR, center[1] - maxR, center[1] + maxR, b.minZ, b.maxZ);
      else if (axis === 'Y') bounds = makeBox(center[0] - maxR, center[0] + maxR, b.minY, b.maxY, center[2] - maxR, center[2] + maxR);
      else bounds = makeBox(b.minX, b.maxX, center[1] - maxR, center[1] + maxR, center[2] - maxR, center[2] + maxR);
    }
    return {
      kind: 'radial',
      // Folded radial arrays can be discontinuous across sector boundaries; never treat folded radial as exact for tile rejection.
      exact: useExplicitUnion ? node.exact : false,
      minLip: node.minLip,
      child: node,
      count,
      axis,
      center,
      useExplicitUnion,
      bounds,
    };
  },

  // 10. Attributes & Normal Transfer
  paint(node: SdfNode, field: MaterialField): PaintNode {
    if (field.kind === 'stripes') {
      if (field.mats.length === 0) throw new Error('sdf.paint(stripes): mats cannot be empty');
      if (typeof field.width === 'number') {
        assertPositive(field.width, 'stripes.width');
      } else if (field.width.length !== field.mats.length) {
        throw new Error('sdf.paint(stripes): width array length must match mats length');
      }
    }
    return {
      kind: 'paint',
      exact: node.exact,
      minLip: node.minLip,
      child: node,
      field,
      bounds: node.bounds,
    };
  },

  stamp(
    node: SdfNode,
    face: Face,
    originUV: Vec2,
    rows: readonly string[],
    legend: Readonly<Record<string, string>>,
    opts?: { protected?: boolean },
  ): StampNode {
    return {
      kind: 'stamp',
      exact: node.exact,
      minLip: node.minLip,
      child: node,
      stamp: { face, originUV, rows: [...rows], legend: { ...legend }, protected: opts?.protected },
      bounds: node.bounds,
    };
  },

  scatter(
    node: SdfNode,
    mat: string,
    opts: {
      seed: number;
      count: number;
      clusterSize?: 2 | 3;
      minSpacing?: number;
      faceBias?: Vec3;
      mask?: SdfNode;
    },
  ): ScatterNode {
    if (!Number.isInteger(opts.count) || opts.count < 0) {
      throw new Error(`sdf.scatter: count must be a non-negative integer, got ${opts.count}`);
    }
    return {
      kind: 'scatter',
      exact: node.exact,
      minLip: node.minLip,
      child: node,
      scatter: {
        mat,
        seed: opts.seed,
        count: opts.count,
        clusterSize: opts.clusterSize ?? 2,
        minSpacing: opts.minSpacing ?? 2,
        faceBias: opts.faceBias,
        mask: opts.mask,
      },
      bounds: node.bounds,
    };
  },

  normalTransfer(detail: SdfNode, envelope: SdfNode, weight: number): NormalTransferNode {
    assertFinite(weight, 'normalTransfer.weight');
    if (weight < 0 || weight > 1) {
      throw new Error(`sdf.normalTransfer: weight must be in [0, 1], got ${weight}`);
    }
    // Occupancy & matId come 100% from detail.
    return {
      kind: 'normalTransfer',
      exact: detail.exact,
      minLip: detail.minLip,
      detail,
      envelope,
      weight,
      bounds: detail.bounds,
    };
  },
};

// ---------------------------------------------------------------------------
// Rigid Socket-DAG Scene Builder
// ---------------------------------------------------------------------------

export interface PartTemplate {
  readonly name: string;
  readonly defaultMat: string;
  readonly node: SdfNode;
  readonly sockets: Readonly<Record<string, Socket>>;
  readonly noOutline: boolean;
}

export interface MateSpec {
  readonly from: string;
  readonly toPart: PartHandle;
  readonly toSocket: string;
  readonly offset?: Vec3;
  readonly rot?: RotInput;
}

export interface PlaceOpts {
  readonly name?: string;
  readonly transform?: TransformSpec;
  readonly mate?: MateSpec;
}

export interface PartHandle {
  readonly id: number;
  readonly name: string;
  readonly template: PartTemplate;
  readonly worldMat: Mat4;
  readonly isOrtho90: boolean;
  readonly worldBounds: AABB3;
  worldSocket(name: string): Socket;
}

export interface PlacedPartIR {
  readonly id: number;
  readonly name: string;
  readonly defaultMat: string;
  readonly node: SdfNode;
  readonly worldMat: Mat4;
  readonly invWorldMat: Mat4;
  readonly isOrtho90: boolean;
  readonly worldBounds: AABB3;
  readonly noOutline: boolean;
  readonly sockets: Readonly<Record<string, Socket>>;
  readonly matedTo?: number;
}

export interface CarveOpIR {
  readonly cutter: SdfNode;
  readonly targetPartIds?: readonly number[];
}

export interface SceneIR {
  readonly palette: MaterialPalette;
  readonly parts: readonly PlacedPartIR[];
  readonly carves: readonly CarveOpIR[];
  readonly cavities: readonly DeclaredCavity[];
  readonly gameplayAnchor?: Vec3;
}

function buildAutoSockets(b: AABB3): Record<string, Socket> {
  const cx = (b.minX + b.maxX) * 0.5;
  const cy = (b.minY + b.maxY) * 0.5;
  const cz = (b.minZ + b.maxZ) * 0.5;
  return {
    '+X': { pos: [b.maxX, cy, cz], normal: [1, 0, 0], up: [0, 0, 1] },
    '-X': { pos: [b.minX, cy, cz], normal: [-1, 0, 0], up: [0, 0, 1] },
    '+Y': { pos: [cx, b.maxY, cz], normal: [0, 1, 0], up: [0, 0, 1] },
    '-Y': { pos: [cx, b.minY, cz], normal: [0, -1, 0], up: [0, 0, 1] },
    '+Z': { pos: [cx, cy, b.maxZ], normal: [0, 0, 1], up: [0, 1, 0] },
    '-Z': { pos: [cx, cy, b.minZ], normal: [0, 0, -1], up: [0, 1, 0] },
    center: { pos: [cx, cy, cz], normal: [0, 0, 1], up: [0, 1, 0] },
  };
}

function isMatOrtho90(m: Mat4): boolean {
  const a = m.m;
  const scale = Math.hypot(a[0], a[4], a[8]);
  if (scale < 1e-12) return false;
  const invS = 1 / scale;
  return (
    isZeroOrOne(a[0] * invS) && isZeroOrOne(a[1] * invS) && isZeroOrOne(a[2] * invS) &&
    isZeroOrOne(a[4] * invS) && isZeroOrOne(a[5] * invS) && isZeroOrOne(a[6] * invS) &&
    isZeroOrOne(a[8] * invS) && isZeroOrOne(a[9] * invS) && isZeroOrOne(a[10] * invS)
  );
}

const handleSceneOwner = new WeakMap<PartHandle, symbol>();

export interface SceneBuilder {
  definePart(
    name: string,
    defaultMat: string,
    node: SdfNode,
    opts?: { sockets?: Readonly<Record<string, Socket>>; noOutline?: boolean },
  ): PartTemplate;
  place(template: PartTemplate, opts?: PlaceOpts): PartHandle;
  carveAll(cutter: SdfNode, targetParts?: readonly PartHandle[]): void;
  declareCavity(cavity: DeclaredCavity): void;
  setGameplayAnchor(anchor: Vec3): void;
  toSceneIR(): SceneIR;
  compile(opts?: { bruteForce?: boolean }): AuthoredVolumeIR;
}

export function createSceneBuilder(palette: MaterialPalette): SceneBuilder {
  const builderId = Symbol('SceneBuilder');
  const placedParts: PlacedPartIR[] = [];
  const carves: CarveOpIR[] = [];
  const cavities: DeclaredCavity[] = [];
  let gameplayAnchor: Vec3 | undefined;

  const ensureMat = (mat: string): void => {
    if (!palette.ramps[mat]) {
      throw new Error(`SceneBuilder: unknown material "${mat}" in palette "${palette.name}"`);
    }
  };

  return {
    definePart(name, defaultMat, node, opts) {
      ensureMat(defaultMat);
      if (!node.bounds) {
        throw new Error(`definePart("${name}"): part root SDF must be bounded (intersect planes with a box)`);
      }
      const auto = buildAutoSockets(node.bounds);
      const sockets: Record<string, Socket> = { ...auto, ...(opts?.sockets ?? {}) };
      return {
        name,
        defaultMat,
        node,
        sockets,
        noOutline: opts?.noOutline ?? false,
      };
    },

    place(template, opts) {
      if (opts?.transform && opts?.mate) {
        throw new Error(`place("${opts.name ?? template.name}"): specify either transform or mate, not both`);
      }
      const id = placedParts.length + 1;
      if (id > 65535) throw new Error('SceneBuilder: exceeded 65535 parts');
      const name = opts?.name ?? template.name;

      let worldMat: Mat4;
      let matedTo: number | undefined;
      if (opts?.mate) {
        const { from, toPart, toSocket, offset, rot } = opts.mate;
        if (handleSceneOwner.get(toPart) !== builderId) {
          throw new Error(`place("${name}"): target part "${toPart.name}" does not belong to this SceneBuilder`);
        }
        const childSock = template.sockets[from];
        if (!childSock) {
          throw new Error(`place("${name}"): missing child socket "${from}" on template "${template.name}"`);
        }
        const parentPlaced = placedParts.find((p) => p.id === toPart.id);
        if (!parentPlaced) {
          throw new Error(`place("${name}"): target part "${toPart.name}" does not exist in this scene`);
        }
        const parentSock = parentPlaced.sockets[toSocket];
        if (!parentSock) {
          throw new Error(`place("${name}"): missing parent socket "${toSocket}" on part "${toPart.name}"`);
        }
        // Closed-form rigid socket mate: M_child = M_parent * M_parentSock * M_offset * inv(M_childSock)
        // Guard: cycle detection (since DAG is built sequentially, referencing self/future is impossible,
        // and we also verify the ancestor chain stays acyclic).
        let cursor: number | undefined = parentPlaced.id;
        while (cursor !== undefined) {
          if (cursor === id) throw new Error(`place("${name}"): cyclic socket mate detected`);
          cursor = placedParts[cursor - 1]?.matedTo;
        }

        const mParentSock = mulMat4(parentPlaced.worldMat, socketToMat4(parentSock));
        const mChildSock = socketToMat4(childSock);
        const { mat: mOffset } = makeTransformMatrix(offset ?? [0, 0, 0], normalizeRot(rot), 1);
        worldMat = mulMat4(mulMat4(mParentSock, mOffset), invRigidMat4(mChildSock));
        matedTo = parentPlaced.id;
      } else {
        const t = opts?.transform;
        const pos = t?.pos ?? [0, 0, 0];
        const rot = normalizeRot(t?.rot);
        const scale = t?.scale === undefined ? 1 : assertPositive(t.scale, 'place.transform.scale');
        worldMat = makeTransformMatrix(pos, rot, scale).mat;
      }

      const invWorldMat = invRigidMat4(worldMat);
      const isOrtho90 = isMatOrtho90(worldMat);
      const worldBounds = transformAABB(template.node.bounds!, worldMat);

      const record: PlacedPartIR = {
        id,
        name,
        defaultMat: template.defaultMat,
        node: template.node,
        worldMat,
        invWorldMat,
        isOrtho90,
        worldBounds,
        noOutline: template.noOutline,
        sockets: template.sockets,
        matedTo,
      };
      placedParts.push(record);

      const handle: PartHandle = {
        id,
        name,
        template,
        worldMat,
        isOrtho90,
        worldBounds,
        worldSocket(sockName: string): Socket {
          const s = template.sockets[sockName];
          if (!s) throw new Error(`PartHandle("${name}"): missing socket "${sockName}"`);
          const wm = worldMat.m;
          const pos = transformPoint(worldMat, s.pos);
          const nx = wm[0] * s.normal[0] + wm[1] * s.normal[1] + wm[2] * s.normal[2];
          const ny = wm[4] * s.normal[0] + wm[5] * s.normal[1] + wm[6] * s.normal[2];
          const nz = wm[8] * s.normal[0] + wm[9] * s.normal[1] + wm[10] * s.normal[2];
          const nl = Math.hypot(nx, ny, nz);
          const out: Socket = { pos, normal: [nx / nl, ny / nl, nz / nl] };
          if (s.up) {
            const ux = wm[0] * s.up[0] + wm[1] * s.up[1] + wm[2] * s.up[2];
            const uy = wm[4] * s.up[0] + wm[5] * s.up[1] + wm[6] * s.up[2];
            const uz = wm[8] * s.up[0] + wm[9] * s.up[1] + wm[10] * s.up[2];
            const ul = Math.hypot(ux, uy, uz);
            return { ...out, up: [ux / ul, uy / ul, uz / ul] };
          }
          return out;
        },
      };
      handleSceneOwner.set(handle, builderId);
      return handle;
    },

    carveAll(cutter, targetParts) {
      carves.push({
        cutter,
        targetPartIds: targetParts ? targetParts.map((p) => p.id) : undefined,
      });
    },

    declareCavity(cavity) {
      cavities.push(cavity);
    },

    setGameplayAnchor(anchor) {
      gameplayAnchor = [anchor[0], anchor[1], anchor[2]];
    },

    toSceneIR() {
      return {
        palette,
        parts: placedParts,
        carves,
        cavities,
        gameplayAnchor,
      };
    },

    compile(opts) {
      return compileScene(this.toSceneIR(), opts);
    },
  };
}

/**
 * Helper for detecting socket cycles on an explicit graph (useful in validation tests).
 */
export function validateSocketGraphAcyclic(edges: ReadonlyArray<readonly [string, string]>): void {
  const adj = new Map<string, string[]>();
  for (const [child, parent] of edges) {
    let list = adj.get(child);
    if (!list) {
      list = [];
      adj.set(child, list);
    }
    list.push(parent);
  }
  const state = new Map<string, 1 | 2>(); // 1 = visiting, 2 = done
  const dfs = (u: string): void => {
    const s = state.get(u);
    if (s === 1) throw new Error(`Socket graph cycle detected at "${u}"`);
    if (s === 2) return;
    state.set(u, 1);
    const nexts = adj.get(u);
    if (nexts) {
      for (const v of nexts) dfs(v);
    }
    state.set(u, 2);
  };
  for (const k of adj.keys()) dfs(k);
}
