/**
 * Two-sided unit-cube staircase support-slab helper for discrete voxel-proxy faces
 * (`MESH_FLAG_VOXEL_STAIR`).
 *
 * Derivation:
 *   Consider a continuous half-space `n · x <= d` (unit `n`) sampled at integer unit-cube
 *   voxel centers `c ∈ Z^3`. Any exposed face `F` between a solid voxel (`n · c <= d`) and
 *   an empty face-neighbor (`n · (c + e_k) > d`) satisfies `d - |n_k| < n · c <= d`.
 *   For every point `p ∈ F`, the coordinate along axis `k` sits at `c_k + 0.5 * sign(n_k)`
 *   and the remaining two coordinates span `c_j ± 0.5`, so:
 *     `n · (p - c) ∈ [|n_k| - 0.5 * ||n||_1, 0.5 * ||n||_1]`
 *   Combining both bounds yields:
 *     `d - 0.5 * ||n||_1 < n · p <= d + 0.5 * ||n||_1`.
 *   Because both the receiving point and the occluding point (entry or exit face of a
 *   same-surface staircase voxel) carry this discretization error around the plane, the
 *   normal displacement between any two exposed points on the same discrete plane is
 *   bounded by the full two-sided projection span `||n||_1 = |nx| + |ny| + |nz|`.
 *   (The earlier `max(0.5 * ||n||_1, ||n||_∞)` covered only one side of the plane and
 *   misclassified same-slope hits on diagonal planes such as `x + y + z <= 0`.)
 *
 * Scope & inherent input limitations:
 *   - Assumes the local discrete surface approximates a single plane with unit effective
 *     normal `n` (stored in `shadeN`); neighborhood PCA normals deviate near ridges,
 *     corners, and curved features.
 *   - On very grazing rays (`n · L -> 0`), `tSlab = ||n||_1 / (n · L)` grows large. To
 *     prevent punching through real occluders, the rasterizer skips ONLY hits on the same
 *     instance, same `partId`, flagged `MESH_FLAG_VOXEL_STAIR`, with matching quantized
 *     `shadeN` (`|Δq| <= 1`) and `t <= tSlab`. Other parts and cross-instance blockers are
 *     never skipped.
 *   - Two distinct parallel same-part sheets sharing the same `shadeN` within normal
 *     distance `<= ||n||_1` cannot be disambiguated by a scalar slab bound alone (though
 *     an overhang's underside has opposite cube face normal so `MESH_FLAG_VOXEL_STAIR` is
 *     not set there).
 *   - Never used on continuous SDF meshes or `flat-face` literal cube meshes.
 */

/**
 * Two-sided unit-cube staircase support-slab depth along unit normal `(nx, ny, nz)`:
 * `||n||_1 = |nx| + |ny| + |nz|`.
 */
export function voxelSupportSlabDepth(nx: number, ny: number, nz: number): number {
  return Math.abs(nx) + Math.abs(ny) + Math.abs(nz);
}
