/**
 * Authoritative `oct16-v1` Signed Octahedral Normal Codec (Council #1 + Council #2).
 *
 * Encodes a unit 3D vector into two signed 8-bit integers in [-127, 127] packed into a Uint16:
 *   low byte  = ox & 0xff (two's complement int8)
 *   high byte = oy & 0xff (two's complement int8)
 *
 * Properties:
 *   - All 6 cardinal axes (±X, ±Y, ±Z) round-trip with EXACT 0.0 error:
 *       +Z (0, 0, 1)  -> (0, 0)       -> 0x0000
 *       +X (1, 0, 0)  -> (127, 0)     -> 0x007f
 *       -X (-1, 0, 0) -> (-127, 0)    -> 0x0081
 *       +Y (0, 1, 0)  -> (0, 127)     -> 0x7f00
 *       -Y (0, -1, 0) -> (0, -127)    -> 0x8100
 *       -Z (0, 0, -1) -> (127, 127)   -> 0x7f7f
 *   - IMPORTANT: 0x0000 is a valid normal (+Z). Voxel occupancy MUST always come from matId !== 0.
 *   - Matches GLSL ES 3.00 bit-for-bit via `(int(bits << 24) >> 24)` / `(int(bits << 16) >> 24)`.
 */

function signNotZero(v: number): number {
  return v >= 0 ? 1 : -1;
}

function clampInt127(v: number): number {
  const r = Math.round(v);
  return r < -127 ? -127 : r > 127 ? 127 : r;
}

export function encodeOct16(nx: number, ny: number, nz: number): number {
  const len = Math.hypot(nx, ny, nz);
  if (len < 1e-8 || !Number.isFinite(len)) {
    throw new Error(`encodeOct16: degenerate normal (${nx}, ${ny}, ${nz})`);
  }
  const x = nx / len;
  const y = ny / len;
  const z = nz / len;
  const l1 = Math.abs(x) + Math.abs(y) + Math.abs(z);
  let ox = x / l1;
  let oy = y / l1;
  if (z < 0) {
    const tmpX = (1 - Math.abs(oy)) * signNotZero(ox);
    const tmpY = (1 - Math.abs(ox)) * signNotZero(oy);
    ox = tmpX;
    oy = tmpY;
  }
  const qx = clampInt127(ox * 127);
  const qy = clampInt127(oy * 127);
  return (qx & 0xff) | ((qy & 0xff) << 8);
}

export function decodeOct16Into(packed: number, out: Float32Array, offset: number): void {
  const qx = (packed << 24) >> 24;
  const qy = (packed << 16) >> 24;
  let x = qx / 127;
  let y = qy / 127;
  const z = 1 - Math.abs(x) - Math.abs(y);
  if (z < 0) {
    const nx = (1 - Math.abs(y)) * signNotZero(x);
    const ny = (1 - Math.abs(x)) * signNotZero(y);
    x = nx;
    y = ny;
  }
  const len = Math.hypot(x, y, z);
  if (len < 1e-8) {
    out[offset] = 0;
    out[offset + 1] = 0;
    out[offset + 2] = 1;
    return;
  }
  out[offset] = x / len;
  out[offset + 1] = y / len;
  out[offset + 2] = z / len;
}

export function decodeOct16(packed: number): [number, number, number] {
  const buf = new Float32Array(3);
  decodeOct16Into(packed, buf, 0);
  return [buf[0]!, buf[1]!, buf[2]!];
}
