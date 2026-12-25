# Pixmint Architecture

Pixmint compiles **continuous parametric SDF/CSG scenes** into watertight, sharp-feature surface meshes (`SurfaceMeshIR v3`), rasterized strictly at 1× logical pixel resolution with zero WebGL and zero runtime dependencies.

```text
Parametric SDF/CSG + Named Sockets (SceneIR)
  → Quarter-phase Manifold QEF Dual Contouring (h = 0.5)
  → Watertight Conforming Coplanar Merge (unmatchedHalfEdges === 0)
  → Branch-True Crease-Split Normals (badVertexNormalTris === 0)
  → Flat Median-Split Triangle BVH
  → Two-Scale Visibility (local crevVis + macro skyVis / bentN)
  → Conservative Interval Material Certificates (.pmesh.gz ready)
  → Deterministic Fixed-Point 1× CPU Rasterizer + SH1/Oklab 4-Tier Lighting
  → 2.5D Real-Time Canvas  |  Same-Source 8-Direction Transparent Sprite Sheets
```

## 1. Why Continuous SDF + Dual Contouring?

Discrete voxel sprite stacking hits an irreducible geometric ceiling on rotated curves: the same unit-cube discretization creates both missing diagonal V-notches (which need filling) and protruding corner teeth (which need removing). No 2D morphological filter can resolve both opposite errors simultaneously.

Low-resolution 3D post-process filters avoid voxel teeth, but typically introduce shimmer, blurred lighting gradients, bloom, and uncontrolled color counts that break true pixel-art discipline.

**`SurfaceMeshIR v3`** solves both extremes at the representation layer:
- Preserves exact continuous `sdf.*` authoring (rounded boxes, smooth CSG unions, revolved domes, curved stripes).
- Recovers **razor-sharp 90° architectural corners** via QEF vertex placement inside each `h = 0.5` cell.
- Maintains **watertight conforming boundary rings** when merging coplanar flat quads—eliminating T-junction cracks and stray outline speckles on sunlit slabs.
- Assigns **centroid-first branch-true normals** so orthogonal surfaces never bleed normals across intersections.

## 2. Physical SH1 + Oklab 4-Tier Lighting

Pixmint replaces hand-tuned shading thresholds with an invariant clear-day outdoor model (`LIGHTING_ENV_V1`):
- `sun = 0.72`, `sky = 0.16`, `scatter = 0.12`, `ground = 0.04`.
- Direct sun is **never** multiplied by ambient occlusion—cast shadows are resolved exclusively by terminator-exact BVH rays.
- Indirect visibility splits into two decoupled scales:
  - **`crevVis`**: local signed surface-normal convergence (`R = 2.5`), preserving recessed beams and architectural crevices without darkening flat sunlit walls.
  - **`skyVis` + `bentN`**: macro 12-ray cosine-weighted hemisphere visibility (`t ∈ [1.5, 6.0]`), strictly excluding near-field hits.
- Linear irradiance converts to Oklab perceptual lightness (`cbrt(E_lin)`) and quantizes cleanly at uniform cutpoints `[0.46, 0.67, 0.88]`.

## 3. Zero-Alloc CPU Performance & Interval Material Certification

Instead of evaluating unpruned SDF trees for every covered pixel:
1. A post-merge **conservative `[dLo, dHi]` interval prover** attaches a compact `certifiedFragmentMat` table (`Uint16Array`) to each mesh, proving when material and flags are strictly constant over a triangle's Newton-clamped AABB.
2. Residual varying triangles fall through to a pruned, zero-allocation evaluator using the exact same Newton surface projection protocol.
3. The rasterizer pre-transforms unique vertices once per frame, reuses a flat `FrameWorkspace`, bounds outline/edge passes to the occupied screen bbox, and traverses a test-children-before-push BVH for shadows.

On the 11-instance, 138k-triangle `street-corner` scene at `360×220`, single-thread CPU rendering drops from `38.2 ms` to **`12.45 ms` p50 (3.1× speedup)** with **bit-exact SHA-256 frame parity**.

## 4. Static Binary Format (`.pmesh.gz`)

Compiled `SurfaceMeshIR` meshes serialize into a compact little-endian binary format (`PMSH` magic, 4-byte-aligned TypedArrays, optional embedded `SceneIR` only when varying materials or stamps require it) wrapped in universal Web Streams gzip (`CompressionStream` / `DecompressionStream`).

Static web deployments pre-bake scenes once at build time and load them in milliseconds with zero cold compile on the client, while keeping live 360° orbit, live `1.0× / 1.5× / 2.0×` pixel density switching, dynamic sun angle sweeping, and 8-direction sprite export fully interactive.
