# True Pixel-Art Authoring Standards

Every asset generated with Pixmint adheres to measurable engineering constraints:

1. **Single 1× Logical Grid**: No fractional pixels, no anti-aliasing, no MSAA, no post-process blur or bloom. Upscale only with integer nearest-neighbor scaling.
2. **Locked Palette Purity**: `offPaletteCount === 0` across every frame and exported sprite sheet. Use 4-tier hue-shifted ramps (cool shadows, warm highlights).
3. **Binary Alpha**: `semiAlphaCount === 0`. Every pixel is either fully transparent (`0x00`) or fully opaque (`0xFF`).
4. **Watertight Sharp-Feature Geometry**: `unmatchedHalfEdges === 0` and `badVertexNormalTris === 0`. Continuous SDF evaluation eliminates voxel rotation spikes and V-notches.
5. **Stripe & Thin-Feature Discipline**:
   - Keep striped patterns (awnings, road markings, lighthouse bands) `>= 4.0` units wide.
   - Avoid sub-unit protruding stubs unless intentional—continuous meshes faithfully render even `0.4`-unit reliefs.
6. **Selective Outlines**:
   - Exterior 1px outline only (no noisy interior black dots).
   - Set `noOutline: true` on organic tree canopies, hedges, and water patches.
7. **Consistent Lighting**:
   - Do not bake directional shadows into albedo ramps. Physical SH1 + Oklab 4-tier lighting and exact BVH shadows handle all illumination dynamically.
8. **Same-Source Exports**:
   - Always export 8-direction transparent sprites directly from the compiled `SurfaceMeshIR` so proportions, lighting, and palette match the 2.5D scene bit-for-bit.
