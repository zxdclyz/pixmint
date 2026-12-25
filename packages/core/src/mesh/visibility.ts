/**
 * Short-range cosine-weighted hemisphere ambient visibility (`V_crev`).
 *
 * Evaluates against the closest front-facing occluder along each hemisphere ray
 * within the near-field radius `R` (matching macro `skyVis`'s near-field exclusion
 * `SKY_TMIN = 1.5` so near-field occlusion `t < SKY_TMIN` is neither attenuated nor
 * double-counted across scales):
 *
 *   V_crev(p, n, R) = 1 - (1 / N) * sum_{r=1..N} 1[t_r < R]
 *
 * Because rays are Fibonacci cosine-weighted over the `+n` hemisphere,
 * `(1 / N) * sum` integrates `(1 / pi) * cos(theta) d(omega)` directly.
 * Only front-facing triangles (`dot(d, n_tri) < 0`) strictly in front of the
 * ray origin (`dot(p - v0, n_tri) > 0`) and intersecting the `+n` half-space
 * can occlude, preventing buried multi-part faces or thin-wall backsides from
 * cancelling or leaking contact occlusion.
 */

import type { FlatTriangleBVH } from '../types';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const PLANE_EPS = 1e-5;
const DET_EPS = 1e-7;
const BARY_EPS = 1e-6;
const ORIGIN_BIAS = 1e-3;

export interface ShortRangeRayVisibilityOptions {
  /** Cosine-weighted hemisphere ray count (default 32). */
  rayCount?: number;
  /** Near-field occlusion radius `R` matching macro `SKY_TMIN` (default 1.5). */
  radius?: number;
}

function buildCosineHemisphereDirections(count: number): Float32Array {
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = (i + 0.5) / count;
    const sinTheta = Math.sqrt(u);
    const cosTheta = Math.sqrt(Math.max(0, 1 - u));
    const phi = i * GOLDEN_ANGLE;
    out[i * 3] = sinTheta * Math.cos(phi);
    out[i * 3 + 1] = sinTheta * Math.sin(phi);
    out[i * 3 + 2] = cosTheta;
  }
  return out;
}

/**
 * Compute short-range cosine-weighted hemisphere ambient visibility `V_crev ∈ [0, 1]`
 * at element centroids `(elemX, elemY, elemZ)` with unit outward geometric normals
 * `(elemNx, elemNy, elemNz)` against a front-facing triangle BVH.
 */
export function computeShortRangeHemisphereVisibility(
  bvh: FlatTriangleBVH,
  positions: Float32Array,
  indices: Uint32Array,
  triGeoN: Float32Array,
  elemX: Float32Array,
  elemY: Float32Array,
  elemZ: Float32Array,
  elemNx: Float32Array,
  elemNy: Float32Array,
  elemNz: Float32Array,
  elemCount: number,
  opts?: ShortRangeRayVisibilityOptions,
): Float32Array {
  const out = new Float32Array(elemCount);
  out.fill(1);
  if (elemCount === 0 || bvh.nodeCount === 0) return out;

  const rayCount = opts?.rayCount ?? 32;
  const radius = opts?.radius ?? 1.5;
  if (rayCount <= 0 || radius <= 0) return out;

  const r2 = radius * radius;
  const invRays = 1 / rayCount;
  const rays = buildCosineHemisphereDirections(rayCount);
  const { bounds, leftOrTriStart, rightOrTriCount, triIndices } = bvh;

  let stack = new Int32Array(256);
  // 13 floats per candidate triangle: v0(3), e1(3), e2(3), n(3), frontPlaneDist(1)
  let triCap = 256;
  let triData = new Float32Array(triCap * 13);

  for (let i = 0; i < elemCount; i++) {
    const nx = elemNx[i]!, ny = elemNy[i]!, nz = elemNz[i]!;
    if (nx * nx + ny * ny + nz * nz < 0.25) continue;
    const ox = elemX[i]! + ORIGIN_BIAS * nx;
    const oy = elemY[i]! + ORIGIN_BIAS * ny;
    const oz = elemZ[i]! + ORIGIN_BIAS * nz;

    // BVH sphere + half-space gather of front-facing candidate triangles within `radius`.
    let sp = 0;
    let candCount = 0;
    stack[sp++] = 0;

    while (sp > 0) {
      const ni = stack[--sp]!;
      const bo = ni * 6;
      const mnX = bounds[bo]!, mnY = bounds[bo + 1]!, mnZ = bounds[bo + 2]!;
      const mxX = bounds[bo + 3]!, mxY = bounds[bo + 4]!, mxZ = bounds[bo + 5]!;

      const cx = ox < mnX ? mnX : ox > mxX ? mxX : ox;
      const cy = oy < mnY ? mnY : oy > mxY ? mxY : oy;
      const cz = oz < mnZ ? mnZ : oz > mxZ ? mxZ : oz;
      const dx = cx - ox, dy = cy - oy, dz = cz - oz;
      if (dx * dx + dy * dy + dz * dz > r2) continue;

      // Reject AABBs completely behind the tangent plane through origin.
      const fx = (nx >= 0 ? mxX : mnX) - ox;
      const fy = (ny >= 0 ? mxY : mnY) - oy;
      const fz = (nz >= 0 ? mxZ : mnZ) - oz;
      if (fx * nx + fy * ny + fz * nz <= PLANE_EPS) continue;

      const left = leftOrTriStart[ni]!;
      if (left < 0) {
        const start = -(left + 1);
        const count = rightOrTriCount[ni]!;
        for (let t = start; t < start + count; t++) {
          const ti = triIndices[t]!;
          const ho = ti * 3;
          const o0 = indices[ho]! * 3;
          const o1 = indices[ho + 1]! * 3;
          const o2 = indices[ho + 2]! * 3;
          const v0x = positions[o0]!, v0y = positions[o0 + 1]!, v0z = positions[o0 + 2]!;
          const v1x = positions[o1]!, v1y = positions[o1 + 1]!, v1z = positions[o1 + 2]!;
          const v2x = positions[o2]!, v2y = positions[o2 + 1]!, v2z = positions[o2 + 2]!;

          const p0x = v0x - ox, p0y = v0y - oy, p0z = v0z - oz;
          const p1x = v1x - ox, p1y = v1y - oy, p1z = v1z - oz;
          const p2x = v2x - ox, p2y = v2y - oy, p2z = v2z - oz;
          if (
            p0x * nx + p0y * ny + p0z * nz <= PLANE_EPS &&
            p1x * nx + p1y * ny + p1z * nz <= PLANE_EPS &&
            p2x * nx + p2y * ny + p2z * nz <= PLANE_EPS
          ) {
            continue;
          }

          const tnx = triGeoN[ho]!, tny = triGeoN[ho + 1]!, tnz = triGeoN[ho + 2]!;
          // Signed perpendicular distance from origin to the occluding plane.
          // Front-facing occlusion requires origin strictly on the +n_tri side and within R.
          const planeDist = -(p0x * tnx + p0y * tny + p0z * tnz);
          if (planeDist <= PLANE_EPS || planeDist >= radius) continue;

          if (candCount >= triCap) {
            triCap <<= 1;
            const next = new Float32Array(triCap * 13);
            next.set(triData);
            triData = next;
          }
          const boff = candCount * 13;
          triData[boff] = v0x; triData[boff + 1] = v0y; triData[boff + 2] = v0z;
          triData[boff + 3] = v1x - v0x; triData[boff + 4] = v1y - v0y; triData[boff + 5] = v1z - v0z;
          triData[boff + 6] = v2x - v0x; triData[boff + 7] = v2y - v0y; triData[boff + 8] = v2z - v0z;
          triData[boff + 9] = tnx; triData[boff + 10] = tny; triData[boff + 11] = tnz;
          triData[boff + 12] = planeDist;
          candCount++;
        }
      } else {
        if (sp + 2 > stack.length) {
          const next = new Int32Array(stack.length * 2);
          next.set(stack);
          stack = next;
        }
        stack[sp++] = rightOrTriCount[ni]!;
        stack[sp++] = left;
      }
    }

    if (candCount === 0) continue;

    // Duff et al. (2017) branchless orthonormal basis
    const sign = nz >= 0 ? 1 : -1;
    const a = -1 / (sign + nz);
    const b = nx * ny * a;
    const tX = 1 + sign * nx * nx * a;
    const tY = sign * b;
    const tZ = -sign * nx;
    const bX = b;
    const bY = sign + ny * ny * a;
    const bZ = -ny;

    let occ = 0;
    for (let r = 0; r < rayCount; r++) {
      const ro = r * 3;
      const lx = rays[ro]!, ly = rays[ro + 1]!, lz = rays[ro + 2]!;
      const dx = lx * tX + ly * bX + lz * nx;
      const dy = lx * tY + ly * bY + lz * ny;
      const dz = lx * tZ + ly * bZ + lz * nz;

      let hit = false;
      for (let k = 0; k < candCount; k++) {
        const bo = k * 13;
        const dn = dx * triData[bo + 9]! + dy * triData[bo + 10]! + dz * triData[bo + 11]!;
        if (dn >= 0) continue;
        // Exact ray-plane distance lets us reject hits beyond the near-field radius
        // without running the Moller-Trumbore cross products.
        const tPlane = triData[bo + 12]! / -dn;
        if (tPlane <= PLANE_EPS || tPlane >= radius) continue;

        const e1x = triData[bo + 3]!, e1y = triData[bo + 4]!, e1z = triData[bo + 5]!;
        const e2x = triData[bo + 6]!, e2y = triData[bo + 7]!, e2z = triData[bo + 8]!;
        const hx = dy * e2z - dz * e2y;
        const hy = dz * e2x - dx * e2z;
        const hz = dx * e2y - dy * e2x;
        const det = e1x * hx + e1y * hy + e1z * hz;
        if (det > -DET_EPS && det < DET_EPS) continue;
        const inv = 1 / det;
        const sx = ox - triData[bo]!, sy = oy - triData[bo + 1]!, sz = oz - triData[bo + 2]!;
        const u = inv * (sx * hx + sy * hy + sz * hz);
        if (u < -BARY_EPS || u > 1 + BARY_EPS) continue;
        const qx = sy * e1z - sz * e1y;
        const qy = sz * e1x - sx * e1z;
        const qz = sx * e1y - sy * e1x;
        const v = inv * (dx * qx + dy * qy + dz * qz);
        if (v < -BARY_EPS || u + v > 1 + BARY_EPS) continue;

        hit = true;
        break;
      }

      if (hit) occ += 1;
    }

    out[i] = 1 - occ * invRays;
  }

  return out;
}
