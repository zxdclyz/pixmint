# Calibration & Verification Suite

Pixmint verifies visual correctness and engine invariants with zero-variance programmatic checks rather than subjective spot-checks alone.

## 6-Piece Pure-Plaster Calibration Card (`tests/fixtures/calibration-fixtures.ts`)

1. **`cal-exposure-cube`** — orthogonal `FACE_SNAP` cube verifying exact `3 / 2 / 1` tier assignments and material-ramp invariance.
2. **`cal-shader-sphere`** — smooth sphere validating full 4-tier distribution and clean back-band transitions.
3. **`cal-cornell-alcove`** — 2-wall L-alcove with ceiling lip verifying shadowed open floor stability and crisp 90° crevices.
4. **`cal-stairs-ramps`** — 45° diamond stepped pyramid and `1:2 / 1:4 / 1:8` ramps guarding against slope self-shadow acne and checkerboard AO noise.
5. **`cal-gallery-beams`** — 1px wall beam ladder and overhang galleries verifying local `crevVis` contrast without darkening sunlit walls.
6. **`cal-basin-hoop-nozzle`** — curved drum with protruding collar rings, deep circular basin, and hollow nozzle testing rim normal integrity.

## Automated Test Suites (`npm test`)

- **`tests/core-engine.test.ts`** — SH1 + Oklab invariants, watertight topology, branch-true normals, palette/alpha purity, and `FrameWorkspace` bit parity.
- **`tests/mat-certify.test.ts`** — interval material prover soundness across edge cases and fuzz grids.
- **`tests/pmesh-codec.test.ts`** — SHA-256 bit-exact render parity across `.pmesh` and `.pmesh.gz` round-trips (including varying stripes and scatter patches).
- **`tests/sprite-export.test.ts`** — 8-direction transparent PNG export purity (`0` semi-alpha, `0` off-palette, `0` clipped frames).
- **`tests/scenes-smoke.test.ts`** — compiles and audits all flagship scenes end-to-end.
