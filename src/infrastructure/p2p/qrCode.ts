// Pure TypeScript ISO/IEC 18004 QR Code Model 2 generator (ECC Level L, Byte Mode, Versions 1..14).
// Supports payloads up to ~458 UTF-8 bytes with zero external dependencies.

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: Uint8Array, eccLen: number): Uint8Array {
  const gen = rsGeneratorPoly(eccLen);
  const res = new Uint8Array(eccLen);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[eccLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < eccLen; j += 1) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

interface QrVersionSpec {
  ver: number;
  totalCodewords: number;
  eccPerBlock: number;
  g1Blocks: number;
  g1Data: number;
  g2Blocks: number;
  g2Data: number;
  align: number[];
}

// ISO/IEC 18004 Table 9 for Level L, Versions 1..14
const QR_SPECS_L: readonly QrVersionSpec[] = [
  { ver: 1, totalCodewords: 26, eccPerBlock: 7, g1Blocks: 1, g1Data: 19, g2Blocks: 0, g2Data: 0, align: [] },
  { ver: 2, totalCodewords: 44, eccPerBlock: 10, g1Blocks: 1, g1Data: 34, g2Blocks: 0, g2Data: 0, align: [6, 18] },
  { ver: 3, totalCodewords: 70, eccPerBlock: 15, g1Blocks: 1, g1Data: 55, g2Blocks: 0, g2Data: 0, align: [6, 22] },
  { ver: 4, totalCodewords: 100, eccPerBlock: 20, g1Blocks: 1, g1Data: 80, g2Blocks: 0, g2Data: 0, align: [6, 26] },
  { ver: 5, totalCodewords: 134, eccPerBlock: 26, g1Blocks: 1, g1Data: 108, g2Blocks: 0, g2Data: 0, align: [6, 30] },
  { ver: 6, totalCodewords: 172, eccPerBlock: 18, g1Blocks: 2, g1Data: 68, g2Blocks: 0, g2Data: 0, align: [6, 34] },
  { ver: 7, totalCodewords: 196, eccPerBlock: 20, g1Blocks: 2, g1Data: 78, g2Blocks: 0, g2Data: 0, align: [6, 22, 38] },
  { ver: 8, totalCodewords: 242, eccPerBlock: 24, g1Blocks: 2, g1Data: 97, g2Blocks: 0, g2Data: 0, align: [6, 24, 42] },
  { ver: 9, totalCodewords: 292, eccPerBlock: 30, g1Blocks: 2, g1Data: 116, g2Blocks: 0, g2Data: 0, align: [6, 26, 46] },
  { ver: 10, totalCodewords: 346, eccPerBlock: 18, g1Blocks: 2, g1Data: 68, g2Blocks: 2, g2Data: 69, align: [6, 28, 50] },
  { ver: 11, totalCodewords: 404, eccPerBlock: 20, g1Blocks: 4, g1Data: 81, g2Blocks: 0, g2Data: 0, align: [6, 30, 54] },
  { ver: 12, totalCodewords: 466, eccPerBlock: 24, g1Blocks: 2, g1Data: 92, g2Blocks: 2, g2Data: 93, align: [6, 32, 58] },
  { ver: 13, totalCodewords: 532, eccPerBlock: 26, g1Blocks: 4, g1Data: 107, g2Blocks: 0, g2Data: 0, align: [6, 34, 62] },
  { ver: 14, totalCodewords: 581, eccPerBlock: 30, g1Blocks: 3, g1Data: 115, g2Blocks: 1, g2Data: 116, align: [6, 26, 46, 66] },
];

function chooseSpec(byteLen: number): QrVersionSpec {
  for (const s of QR_SPECS_L) {
    const dataCap = s.g1Blocks * s.g1Data + s.g2Blocks * s.g2Data;
    const headerBytes = s.ver >= 10 ? 3 : 2;
    if (byteLen + headerBytes <= dataCap) return s;
  }
  throw new RangeError('Payload exceeds QR v14 L capacity (458 bytes).');
}

function encodeCodewords(bytes: Uint8Array, spec: QrVersionSpec): Uint8Array {
  const dataCap = spec.g1Blocks * spec.g1Data + spec.g2Blocks * spec.g2Data;
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, spec.ver >= 10 ? 16 : 8);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = dataCap * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const padBytes = [0xec, 0x11];
  let pIdx = 0;
  while (bits.length < maxBits) {
    pushBits(padBytes[pIdx % 2], 8);
    pIdx += 1;
  }

  const data = new Uint8Array(dataCap);
  for (let i = 0; i < dataCap; i += 1) {
    let v = 0;
    for (let b = 0; b < 8; b += 1) v = (v << 1) | bits[i * 8 + b];
    data[i] = v;
  }

  const dataBlocks: Uint8Array[] = [];
  const eccBlocks: Uint8Array[] = [];
  let off = 0;
  for (let i = 0; i < spec.g1Blocks; i += 1) {
    const blk = data.slice(off, off + spec.g1Data);
    off += spec.g1Data;
    dataBlocks.push(blk);
    eccBlocks.push(rsComputeEcc(blk, spec.eccPerBlock));
  }
  for (let i = 0; i < spec.g2Blocks; i += 1) {
    const blk = data.slice(off, off + spec.g2Data);
    off += spec.g2Data;
    dataBlocks.push(blk);
    eccBlocks.push(rsComputeEcc(blk, spec.eccPerBlock));
  }

  const interleaved = new Uint8Array(spec.totalCodewords);
  let out = 0;
  const maxDataLen = Math.max(spec.g1Data, spec.g2Data);
  for (let col = 0; col < maxDataLen; col += 1) {
    for (const blk of dataBlocks) {
      if (col < blk.length) interleaved[out++] = blk[col];
    }
  }
  for (let col = 0; col < spec.eccPerBlock; col += 1) {
    for (const blk of eccBlocks) interleaved[out++] = blk[col];
  }
  return interleaved;
}

function formatBitsBch(eccLevelBits2: number, mask3: number): number {
  const data = (eccLevelBits2 << 3) | mask3; // Level L = 0b01
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function versionBitsBch(ver: number): number {
  let rem = ver << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (ver << 12) | rem;
}

export interface QrMatrix {
  size: number;
  version: number;
  modules: boolean[][];
}

export function generateQrMatrix(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const spec = chooseSpec(bytes.length);
  const size = 17 + spec.ver * 4;
  const modules: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  const setFixed = (r: number, c: number, val: boolean) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r][c] = val;
    reserved[r][c] = true;
  };

  const drawFinder = (r0: number, c0: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = r0 + dr, c = c0 + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const on = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFixed(r, c, on);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment patterns
  if (spec.align.length >= 2) {
    for (const r of spec.align) {
      for (const c of spec.align) {
        if ((r <= 8 && c <= 8) || (r <= 8 && c >= size - 8) || (r >= size - 8 && c <= 8)) continue;
        for (let dr = -2; dr <= 2; dr += 1) {
          for (let dc = -2; dc <= 2; dc += 1) {
            const on = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
            setFixed(r + dr, c + dc, on);
          }
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFixed(6, i, i % 2 === 0);
    setFixed(i, 6, i % 2 === 0);
  }

  // Reserve format info + dark module
  setFixed(size - 8, 8, true);
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8][size - 1 - i] = true;
    if (i < 7) reserved[size - 1 - i][8] = true;
  }

  if (spec.ver >= 7) {
    const vBits = versionBitsBch(spec.ver);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vBits >>> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFixed(r, c, bit);
      setFixed(c, r, bit);
    }
  }

  // Place data bits in zig-zag columns, apply mask 0 ((r + c) % 2 === 0)
  const codewords = encodeCodewords(bytes, spec);
  let bitIdx = 0;
  let dirUp = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      const r = dirUp ? size - 1 - vert : vert;
      for (let lr = 0; lr < 2; lr += 1) {
        const c = right - lr;
        if (reserved[r][c]) continue;
        let bit = false;
        if (bitIdx < codewords.length * 8) {
          bit = ((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx += 1;
        }
        const mask = (r + c) % 2 === 0;
        modules[r][c] = mask ? !bit : bit;
      }
    }
    dirUp = !dirUp;
  }

  // Write format info for Level L (0b01), Mask 0 (0b000)
  const fmtBits = formatBitsBch(0b01, 0b000);
  for (let i = 0; i <= 5; i += 1) modules[8][i] = ((fmtBits >>> (14 - i)) & 1) === 1;
  modules[8][7] = ((fmtBits >>> 8) & 1) === 1;
  modules[8][8] = ((fmtBits >>> 7) & 1) === 1;
  modules[7][8] = ((fmtBits >>> 6) & 1) === 1;
  for (let i = 9; i <= 14; i += 1) modules[14 - i][8] = ((fmtBits >>> (14 - i)) & 1) === 1;

  for (let i = 0; i < 7; i += 1) modules[size - 1 - i][8] = ((fmtBits >>> (14 - i)) & 1) === 1;
  for (let i = 0; i < 8; i += 1) modules[8][size - 8 + i] = ((fmtBits >>> (7 - i)) & 1) === 1;

  return { size, version: spec.ver, modules };
}

export function qrMatrixToSvgDataUrl(qr: QrMatrix, quietZone = 3): string {
  const total = qr.size + quietZone * 2;
  const rects: string[] = [];
  for (let r = 0; r < qr.size; r += 1) {
    for (let c = 0; c < qr.size; c += 1) {
      if (qr.modules[r][c]) rects.push(`<rect x="${c + quietZone}" y="${r + quietZone}" width="1" height="1"/>`);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><g fill="#000000">${rects.join('')}</g></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
