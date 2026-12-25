# True Pixel-Art Engineering Standards

Pixmint treats pixel art as a set of measurable, automatable engineering constraints—not a blur or post-processing filter.

| Invariant | Target | Enforcement |
| --- | --- | --- |
| Logical pixel grid | Strict `1×` integer grid, 0 MSAA | Fixed-point top-left rasterizer |
| Upscaling | Integer nearest-neighbor only | `upscaleNearest` / CSS `image-rendering: pixelated` |
| Palette purity | `offPalettePixels === 0` | Locked master palette + 4-tier ramps |
| Alpha discipline | `semiAlphaPixels === 0` | Hard binary alpha (`0x00` or `0xFF`) |
| Topology integrity | `unmatchedHalfEdges === 0` | Pre-split geometric edge check per part |
| Normal ownership | `badVertexNormalTris === 0` | Centroid-first branch validation |
| Sprite framing | `clippedFrames === 0` | Automatic 8-direction bounding-box sizing |

## Design Rules

- **No post-process bloom, vignette, or semi-transparent dither soup**: form and depth are communicated through clean lighting tiers, accurate cast shadows, two-scale AO, and selective 1px exterior outlines.
- **4-tier hue-shifted ramps**: shadows shift cool, highlights shift warm; never mix arbitrary greyscale darkening into base albedos.
- **Minimum feature widths**: keep decorative stripes `>= 4.0` units wide so oblique rotations remain unbroken.
- **Selective outlines**: exterior silhouette only by default; disable outlines (`noOutline: true`) on organic foliage, grass, and water.
