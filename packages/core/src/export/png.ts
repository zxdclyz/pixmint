/**
 * Zero-dependency PNG encode/decode (Node + browser, fully synchronous).
 *
 * Encoder writes RGBA8, filter-0 scanlines, wrapped in a zlib *stored* stream
 * (RFC 1950/1951). Those files are standard PNGs; uncompressed is fine for
 * 40–600px pixel-art strips.
 *
 * Decoder accepts 8-bit non-interlaced grayscale / RGB / gray+alpha / RGBA,
 * PNG filters 0–4, and any zlib deflate stream (stored, fixed, or dynamic
 * Huffman). CRC and Adler32 are checked.
 */

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(data: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < data.length; i++) {
    a += data[i]!;
    b += a;
    if ((i & 0xfff) === 0xfff) {
      a %= 65521;
      b %= 65521;
    }
  }
  a %= 65521;
  b %= 65521;
  return ((b << 16) | a) >>> 0;
}

function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function u32be(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, false);
  return b;
}

/** Deflate stored-blocks (BTYPE=00) for an already-filtered raw image. */
function deflateStore(raw: Uint8Array): Uint8Array {
  const MAX = 65535;
  const blocks: Uint8Array[] = [];
  let off = 0;
  do {
    const n = Math.min(MAX, raw.length - off);
    const final = off + n >= raw.length;
    const block = new Uint8Array(5 + n);
    // Byte-aligned header: BFINAL in bit 0, BTYPE=00 in bits 1–2.
    block[0] = final ? 0x01 : 0x00;
    block[1] = n & 0xff;
    block[2] = (n >>> 8) & 0xff;
    const nlen = (~n) & 0xffff;
    block[3] = nlen & 0xff;
    block[4] = (nlen >>> 8) & 0xff;
    if (n > 0) block.set(raw.subarray(off, off + n), 5);
    blocks.push(block);
    off += n;
  } while (off < raw.length);
  return concatBytes(blocks);
}

function zlibStore(raw: Uint8Array): Uint8Array {
  const deflated = deflateStore(raw);
  const out = new Uint8Array(2 + deflated.length + 4);
  // CMF/FLG = 0x78 0x01 (deflate, 32K window, fastest). 0x7801 % 31 === 0.
  out[0] = 0x78;
  out[1] = 0x01;
  out.set(deflated, 2);
  new DataView(out.buffer).setUint32(2 + deflated.length, adler32(raw), false);
  return out;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  if (type.length !== 4) throw new Error(`bad png chunk type ${type}`);
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
  return out;
}

export function encodePng(
  width: number,
  height: number,
  rgba: Uint8ClampedArray | Uint8Array,
): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`encodePng: invalid dimensions ${width}x${height}`);
  }
  const need = width * height * 4;
  if (rgba.length < need) {
    throw new Error(`encodePng: rgba length ${rgba.length} < ${need}`);
  }
  const stride = width * 4;
  const raw = new Uint8Array(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const dst = y * (stride + 1);
    raw[dst] = 0; // filter None
    raw.set(rgba.subarray(y * stride, y * stride + stride), dst + 1);
  }
  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0; // no interlace
  return concatBytes([
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlibStore(raw)),
    pngChunk('IEND', new Uint8Array(0)),
  ]);
}

// --- inflate (RFC 1951), sufficient for standard PNG IDAT streams ---

const LEN_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163,
  195, 227, 258,
] as const;
const LEN_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
] as const;
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049,
  3073, 4097, 6145, 8193, 12289, 16385, 24577,
] as const;
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
] as const;
const CLEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15] as const;

class BitReader {
  private pos = 0;
  private bit = 0;
  private readonly data: Uint8Array;

  constructor(data: Uint8Array) {
    this.data = data;
  }

  get(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) {
      if (this.pos >= this.data.length) throw new Error('PNG inflate: unexpected end of deflate stream');
      v |= ((this.data[this.pos]! >> this.bit) & 1) << i;
      this.bit++;
      if (this.bit === 8) {
        this.bit = 0;
        this.pos++;
      }
    }
    return v;
  }

  align(): void {
    if (this.bit !== 0) {
      this.bit = 0;
      this.pos++;
    }
  }
}

interface Huff {
  counts: Uint16Array;
  symbols: Uint16Array;
}

function buildHuff(lengths: ArrayLike<number>, n: number): Huff {
  const counts = new Uint16Array(16);
  for (let i = 0; i < n; i++) {
    const len = lengths[i] ?? 0;
    if (len < 0 || len > 15) throw new Error(`PNG inflate: bad code length ${len}`);
    counts[len] = (counts[len] ?? 0) + 1;
  }
  let left = 1;
  for (let len = 1; len <= 15; len++) {
    left = (left << 1) - (counts[len] ?? 0);
    if (left < 0) throw new Error('PNG inflate: over-subscribed huffman tree');
  }
  const offs = new Uint16Array(16);
  for (let len = 1; len < 15; len++) {
    offs[len + 1] = (offs[len] ?? 0) + (counts[len] ?? 0);
  }
  const total = (offs[15] ?? 0) + (counts[15] ?? 0);
  const symbols = new Uint16Array(total);
  const next = offs.slice();
  for (let sym = 0; sym < n; sym++) {
    const len = lengths[sym] ?? 0;
    if (len !== 0) {
      const at = next[len] ?? 0;
      symbols[at] = sym;
      next[len] = at + 1;
    }
  }
  return { counts, symbols };
}

function readSymbol(br: BitReader, h: Huff): number {
  let code = 0;
  let first = 0;
  let index = 0;
  for (let len = 1; len <= 15; len++) {
    code |= br.get(1);
    const count = h.counts[len] ?? 0;
    if (code - count < first) {
      const sym = h.symbols[index + (code - first)];
      if (sym === undefined) throw new Error('PNG inflate: huffman symbol out of range');
      return sym;
    }
    index += count;
    first = (first + count) << 1;
    code <<= 1;
  }
  throw new Error('PNG inflate: invalid huffman code');
}

const FIXED_LIT = (() => {
  const lens = new Uint8Array(288);
  for (let i = 0; i <= 143; i++) lens[i] = 8;
  for (let i = 144; i <= 255; i++) lens[i] = 9;
  for (let i = 256; i <= 279; i++) lens[i] = 7;
  for (let i = 280; i <= 287; i++) lens[i] = 8;
  return buildHuff(lens, 288);
})();

const FIXED_DIST = buildHuff(new Uint8Array(32).fill(5), 32);

class OutBuf {
  private buf = new Uint8Array(4096);
  length = 0;

  push(b: number): void {
    if (this.length >= 32_000_000) throw new Error('PNG inflate: output exceeds 32MB');
    if (this.length === this.buf.length) {
      const next = new Uint8Array(this.buf.length * 2);
      next.set(this.buf);
      this.buf = next;
    }
    this.buf[this.length++] = b & 255;
  }

  copyFrom(dist: number, len: number): void {
    if (dist <= 0 || dist > this.length) {
      throw new Error(`PNG inflate: bad distance ${dist} (have ${this.length})`);
    }
    for (let i = 0; i < len; i++) this.push(this.buf[this.length - dist]!);
  }

  bytes(): Uint8Array {
    return this.buf.subarray(0, this.length);
  }
}

function inflateCodes(br: BitReader, lit: Huff, dist: Huff, out: OutBuf): void {
  for (;;) {
    const sym = readSymbol(br, lit);
    if (sym < 256) {
      out.push(sym);
      continue;
    }
    if (sym === 256) return;
    if (sym > 285) throw new Error(`PNG inflate: invalid length symbol ${sym}`);
    const li = sym - 257;
    const lenBase = LEN_BASE[li];
    const lenExtra = LEN_EXTRA[li];
    if (lenBase === undefined || lenExtra === undefined) {
      throw new Error(`PNG inflate: bad length code ${sym}`);
    }
    const length = lenBase + br.get(lenExtra);
    const ds = readSymbol(br, dist);
    if (ds > 29) throw new Error(`PNG inflate: invalid distance symbol ${ds}`);
    const distBase = DIST_BASE[ds];
    const distExtra = DIST_EXTRA[ds];
    if (distBase === undefined || distExtra === undefined) {
      throw new Error(`PNG inflate: bad distance code ${ds}`);
    }
    out.copyFrom(distBase + br.get(distExtra), length);
  }
}

function inflateDeflate(data: Uint8Array): Uint8Array {
  const br = new BitReader(data);
  const out = new OutBuf();
  let final = false;
  while (!final) {
    final = br.get(1) === 1;
    const type = br.get(2);
    if (type === 0) {
      br.align();
      const len = br.get(16);
      const nlen = br.get(16);
      if ((len ^ nlen) !== 0xffff) throw new Error('PNG inflate: stored block length mismatch');
      for (let i = 0; i < len; i++) out.push(br.get(8));
    } else if (type === 1) {
      inflateCodes(br, FIXED_LIT, FIXED_DIST, out);
    } else if (type === 2) {
      const nLit = br.get(5) + 257;
      const nDist = br.get(5) + 1;
      const nClen = br.get(4) + 4;
      if (nLit > 286 || nDist > 32) throw new Error('PNG inflate: bad dynamic block counts');
      const clens = new Uint8Array(19);
      for (let i = 0; i < nClen; i++) {
        const idx = CLEN_ORDER[i];
        if (idx === undefined) throw new Error('PNG inflate: bad code-length order');
        clens[idx] = br.get(3);
      }
      const clenHuff = buildHuff(clens, 19);
      const lens = new Uint8Array(nLit + nDist);
      let filled = 0;
      let prev = 0;
      while (filled < lens.length) {
        const sym = readSymbol(br, clenHuff);
        let n = 0;
        let value = 0;
        if (sym < 16) {
          n = 1;
          value = sym;
          prev = sym;
        } else if (sym === 16) {
          if (filled === 0) throw new Error('PNG inflate: repeat-length with no previous');
          n = 3 + br.get(2);
          value = prev;
        } else if (sym === 17) {
          n = 3 + br.get(3);
          value = 0;
          prev = 0;
        } else if (sym === 18) {
          n = 11 + br.get(7);
          value = 0;
          prev = 0;
        } else {
          throw new Error(`PNG inflate: bad code-length symbol ${sym}`);
        }
        if (filled + n > lens.length) throw new Error('PNG inflate: code-length overrun');
        for (let k = 0; k < n; k++) lens[filled++] = value;
      }
      inflateCodes(br, buildHuff(lens.subarray(0, nLit), nLit), buildHuff(lens.subarray(nLit), nDist), out);
    } else {
      throw new Error(`PNG inflate: invalid block type ${type}`);
    }
  }
  return out.bytes();
}

function inflateZlib(z: Uint8Array): Uint8Array {
  if (z.length < 6) throw new Error('PNG inflate: zlib stream too short');
  const cmf = z[0]!;
  const flg = z[1]!;
  if (((cmf << 8) + flg) % 31 !== 0) throw new Error('PNG inflate: bad zlib header checksum');
  if ((cmf & 0x0f) !== 8) throw new Error(`PNG inflate: unsupported method ${cmf & 0x0f}`);
  if ((flg & 0x20) !== 0) throw new Error('PNG inflate: preset dictionaries are not supported');
  const raw = inflateDeflate(z.subarray(2, z.length - 4));
  const view = new DataView(z.buffer, z.byteOffset, z.byteLength);
  const expect = view.getUint32(z.length - 4, false);
  const got = adler32(raw);
  if (got !== expect) {
    throw new Error(`PNG inflate: adler32 mismatch (got 0x${got.toString(16)}, expected 0x${expect.toString(16)})`);
  }
  return raw;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilter(raw: Uint8Array, height: number, stride: number, bpp: number): Uint8Array {
  const expected = height * (stride + 1);
  if (raw.length !== expected) {
    throw new Error(`PNG decode: inflated size ${raw.length} != ${expected}`);
  }
  const out = new Uint8Array(height * stride);
  let src = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[src]!;
    src++;
    const rowStart = y * stride;
    const prevStart = rowStart - stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i]!;
      const left = i >= bpp ? out[rowStart + i - bpp]! : 0;
      const up = y > 0 ? out[prevStart + i]! : 0;
      const ul = y > 0 && i >= bpp ? out[prevStart + i - bpp]! : 0;
      let v: number;
      if (filter === 0) v = x;
      else if (filter === 1) v = x + left;
      else if (filter === 2) v = x + up;
      else if (filter === 3) v = x + ((left + up) >> 1);
      else if (filter === 4) v = x + paeth(left, up, ul);
      else throw new Error(`PNG decode: unsupported filter ${filter}`);
      out[rowStart + i] = v & 255;
    }
    src += stride;
  }
  return out;
}

function toRgba(pixels: Uint8Array, width: number, height: number, colorType: number): Uint8ClampedArray {
  const n = width * height;
  const rgba = new Uint8ClampedArray(n * 4);
  if (colorType === 6) {
    rgba.set(pixels.subarray(0, n * 4));
    return rgba;
  }
  if (colorType === 2) {
    for (let i = 0; i < n; i++) {
      rgba[i * 4] = pixels[i * 3]!;
      rgba[i * 4 + 1] = pixels[i * 3 + 1]!;
      rgba[i * 4 + 2] = pixels[i * 3 + 2]!;
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  }
  if (colorType === 0) {
    for (let i = 0; i < n; i++) {
      const v = pixels[i]!;
      rgba[i * 4] = v;
      rgba[i * 4 + 1] = v;
      rgba[i * 4 + 2] = v;
      rgba[i * 4 + 3] = 255;
    }
    return rgba;
  }
  if (colorType === 4) {
    for (let i = 0; i < n; i++) {
      const v = pixels[i * 2]!;
      rgba[i * 4] = v;
      rgba[i * 4 + 1] = v;
      rgba[i * 4 + 2] = v;
      rgba[i * 4 + 3] = pixels[i * 2 + 1]!;
    }
    return rgba;
  }
  throw new Error(`PNG decode: unsupported color type ${colorType}`);
}

export function decodePng(bytes: Uint8Array): { width: number; height: number; rgba: Uint8ClampedArray } {
  if (bytes.length < 8) throw new Error('PNG decode: file too short');
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) throw new Error('PNG decode: bad signature');
  }
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let haveIhdr = false;
  const idatParts: Uint8Array[] = [];
  let offset = 8;
  let sawIend = false;
  while (offset + 12 <= bytes.length) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, bytes.byteLength - offset);
    const length = view.getUint32(0, false);
    if (offset + 12 + length > bytes.length) throw new Error('PNG decode: chunk overruns file');
    const type = String.fromCharCode(bytes[offset + 4]!, bytes[offset + 5]!, bytes[offset + 6]!, bytes[offset + 7]!);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    const expectCrc = view.getUint32(8 + length, false);
    const gotCrc = crc32(bytes.subarray(offset + 4, offset + 8 + length));
    if (expectCrc !== gotCrc) throw new Error(`PNG decode: CRC mismatch on ${type}`);
    if (type === 'IHDR') {
      if (haveIhdr) throw new Error('PNG decode: duplicate IHDR');
      if (length !== 13) throw new Error('PNG decode: bad IHDR');
      const ihdr = new DataView(data.buffer, data.byteOffset, data.byteLength);
      width = ihdr.getUint32(0, false);
      height = ihdr.getUint32(4, false);
      bitDepth = data[8]!;
      colorType = data[9]!;
      const compression = data[10]!;
      const filter = data[11]!;
      const interlace = data[12]!;
      if (width <= 0 || height <= 0) throw new Error('PNG decode: empty image');
      if (width * height > 32_000_000) throw new Error('PNG decode: image too large');
      if (bitDepth !== 8) throw new Error(`PNG decode: only 8-bit PNG is supported (got ${bitDepth})`);
      if (compression !== 0 || filter !== 0) throw new Error('PNG decode: invalid IHDR compression/filter');
      if (interlace !== 0) throw new Error('PNG decode: interlaced PNG is not supported');
      haveIhdr = true;
    } else if (type === 'IDAT') {
      if (!haveIhdr) throw new Error('PNG decode: IDAT before IHDR');
      idatParts.push(data);
    } else if (type === 'IEND') {
      sawIend = true;
      break;
    }
    offset += 12 + length;
  }
  if (!haveIhdr) throw new Error('PNG decode: missing IHDR');
  if (!sawIend) throw new Error('PNG decode: missing IEND');
  if (idatParts.length === 0) throw new Error('PNG decode: missing IDAT');
  const bpp = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 4 ? 2 : colorType === 6 ? 4 : -1;
  if (bpp < 0) throw new Error(`PNG decode: unsupported color type ${colorType}`);
  const inflated = inflateZlib(concatBytes(idatParts));
  const pixels = unfilter(inflated, height, width * bpp, bpp);
  return { width, height, rgba: toRgba(pixels, width, height, colorType) };
}
