// Zero-dependency ISO/IEC 18004 QR Code encoder (Versions 1-10, Byte Mode, ECC Level M).
// Designed for instant, offline, CSP-safe SVG rendering of room invite URLs.

const EC_LEVEL_M_BITS = 0b00;

// Version 1..10 specs for Error Correction Level M:
// [totalCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data]
const VERSION_M_SPECS = Object.freeze([
  null,
  [26, 10, 1, 16, 0, 0], // V1  (21x21, max 14 bytes)
  [44, 16, 1, 28, 0, 0], // V2  (25x25, max 26 bytes)
  [70, 26, 1, 44, 0, 0], // V3  (29x29, max 42 bytes)
  [100, 18, 2, 32, 0, 0], // V4  (33x33, max 62 bytes)
  [134, 24, 2, 43, 0, 0], // V5  (37x37, max 84 bytes)
  [172, 16, 4, 27, 0, 0], // V6  (41x41, max 106 bytes)
  [196, 18, 4, 31, 0, 0], // V7  (45x45, max 122 bytes)
  [242, 22, 2, 38, 2, 39], // V8  (49x49, max 152 bytes)
  [292, 22, 3, 36, 2, 37], // V9  (53x53, max 180 bytes)
  [346, 26, 4, 43, 1, 44], // V10 (57x57, max 213 bytes)
]);

const ALIGNMENT_CENTERS = Object.freeze([
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
]);

// GF(256) tables with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildRsGenerator(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function computeRsRemainder(data, ecCount) {
  const gen = buildRsGenerator(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor);
  }
  return rem;
}

function encodeUtf8Bytes(text) {
  const str = String(text ?? '');
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const out = [];
  for (let i = 0; i < str.length; i++) {
    out.push(str.charCodeAt(i) & 0xff);
  }
  return new Uint8Array(out);
}

function selectVersion(byteLen) {
  for (let v = 1; v < VERSION_M_SPECS.length; v++) {
    const [, , g1b, g1d, g2b, g2d] = VERSION_M_SPECS[v];
    const dataBytes = g1b * g1d + g2b * g2d;
    const countBits = v <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + byteLen * 8;
    if (neededBits <= dataBytes * 8) {
      return v;
    }
  }
  throw new RangeError(`QR payload too long (${byteLen} bytes, max 213)`);
}

function buildDataCodewords(bytes, version) {
  const [, , g1b, g1d, g2b, g2d] = VERSION_M_SPECS[version];
  const totalDataBytes = g1b * g1d + g2b * g2d;
  const totalDataBits = totalDataBytes * 8;
  const countBits = version <= 9 ? 8 : 16;

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, countBits);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }

  // Terminator (up to 4 zero bits)
  const termLen = Math.min(4, totalDataBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);

  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(totalDataBytes);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) {
      b = (b << 1) | bits[i + j];
    }
    codewords[byteIdx++] = b;
  }

  // Alternating pad bytes 0xEC, 0x11
  let padToggle = 0;
  while (byteIdx < totalDataBytes) {
    codewords[byteIdx++] = padToggle === 0 ? 0xec : 0x11;
    padToggle ^= 1;
  }

  return codewords;
}

function interleaveBlocks(dataCodewords, version) {
  const [totalCodewords, ecPerBlock, g1b, g1d, g2b, g2d] = VERSION_M_SPECS[version];
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;

  for (let i = 0; i < g1b; i++) {
    const slice = dataCodewords.subarray(offset, offset + g1d);
    dataBlocks.push(slice);
    ecBlocks.push(computeRsRemainder(slice, ecPerBlock));
    offset += g1d;
  }
  for (let i = 0; i < g2b; i++) {
    const slice = dataCodewords.subarray(offset, offset + g2d);
    dataBlocks.push(slice);
    ecBlocks.push(computeRsRemainder(slice, ecPerBlock));
    offset += g2d;
  }

  const out = new Uint8Array(totalCodewords);
  let pos = 0;
  const maxDataLen = Math.max(g1d, g2d);
  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < dataBlocks.length; b++) {
      if (i < dataBlocks[b].length) {
        out[pos++] = dataBlocks[b][i];
      }
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (let b = 0; b < ecBlocks.length; b++) {
      out[pos++] = ecBlocks[b][i];
    }
  }
  return out;
}

function computeFormatBits(ecLevelBits, maskPattern) {
  const data = (ecLevelBits << 3) | (maskPattern & 0b111);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) {
      rem ^= 0x1f25 << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function applyMaskCondition(mask, r, c) {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function drawFormatBits(modules, size, formatBits) {
  // Copy 1: top-left around finder
  for (let i = 0; i <= 5; i++) modules[8 * size + i] = (formatBits >>> (14 - i)) & 1;
  modules[8 * size + 7] = (formatBits >>> 8) & 1;
  modules[8 * size + 8] = (formatBits >>> 7) & 1;
  modules[7 * size + 8] = (formatBits >>> 6) & 1;
  for (let i = 0; i <= 5; i++) modules[(5 - i) * size + 8] = (formatBits >>> (5 - i)) & 1;

  // Copy 2: bottom-left & top-right
  for (let i = 0; i < 7; i++) {
    modules[(size - 1 - i) * size + 8] = (formatBits >>> (14 - i)) & 1;
  }
  for (let i = 0; i < 8; i++) {
    modules[8 * size + (size - 8 + i)] = (formatBits >>> (7 - i)) & 1;
  }
}

function computePenalty(modules, size) {
  let penalty = 0;

  // Rule 1: 5+ consecutive same-color modules in rows & columns
  for (let r = 0; r < size; r++) {
    let runVal = modules[r * size];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      const v = modules[r * size + c];
      if (v === runVal) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runVal = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  for (let c = 0; c < size; c++) {
    let runVal = modules[c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      const v = modules[r * size + c];
      if (v === runVal) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runVal = v;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r * size + c];
      if (
        v === modules[r * size + c + 1] &&
        v === modules[(r + 1) * size + c] &&
        v === modules[(r + 1) * size + c + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 3: Finder-like 1:1:3:1:1 patterns with 4 light modules on either side
  const isPatA = (get, i) =>
    get(i) === 1 &&
    get(i + 1) === 0 &&
    get(i + 2) === 1 &&
    get(i + 3) === 1 &&
    get(i + 4) === 1 &&
    get(i + 5) === 0 &&
    get(i + 6) === 1 &&
    get(i + 7) === 0 &&
    get(i + 8) === 0 &&
    get(i + 9) === 0 &&
    get(i + 10) === 0;
  const isPatB = (get, i) =>
    get(i) === 0 &&
    get(i + 1) === 0 &&
    get(i + 2) === 0 &&
    get(i + 3) === 0 &&
    get(i + 4) === 1 &&
    get(i + 5) === 0 &&
    get(i + 6) === 1 &&
    get(i + 7) === 1 &&
    get(i + 8) === 1 &&
    get(i + 9) === 0 &&
    get(i + 10) === 1;

  for (let r = 0; r < size; r++) {
    const getRow = (i) => modules[r * size + i];
    for (let c = 0; c <= size - 11; c++) {
      if (isPatA(getRow, c) || isPatB(getRow, c)) penalty += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    const getCol = (i) => modules[i * size + c];
    for (let r = 0; r <= size - 11; r++) {
      if (isPatA(getCol, r) || isPatB(getCol, r)) penalty += 40;
    }
  }

  // Rule 4: Balance of dark vs light modules
  let dark = 0;
  const total = size * size;
  for (let i = 0; i < total; i++) dark += modules[i];
  const pct = (dark * 100) / total;
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

export function encodeQr(text) {
  const bytes = encodeUtf8Bytes(text);
  const version = selectVersion(bytes.length);
  const size = version * 4 + 17;
  const modules = new Uint8Array(size * size);
  const isFunction = new Uint8Array(size * size);

  const setFunc = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r * size + c] = dark ? 1 : 0;
    isFunction[r * size + c] = 1;
  };

  // 1. Finder patterns + 1-module light separators
  const drawFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (onBorder || inCore));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // 2. Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // 3. Alignment patterns (V2+)
  const centers = ALIGNMENT_CENTERS[version];
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      const cr = centers[i];
      const cc = centers[j];
      // Skip corners overlapping the 3 finder patterns
      const overlapsTopLeft = cr <= 8 && cc <= 8;
      const overlapsTopRight = cr <= 8 && cc >= size - 9;
      const overlapsBottomLeft = cr >= size - 9 && cc <= 8;
      if (overlapsTopLeft || overlapsTopRight || overlapsBottomLeft) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // 4. Reserve format information modules & fixed dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 8 + i, false);
  }
  for (let i = 0; i < 7; i++) {
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true); // Dark module at (4*version + 9, 8)

  // 5. Version information blocks (V7+)
  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = Boolean((vBits >>> i) & 1);
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFunc(r, c, bit);
      setFunc(c, r, bit);
    }
  }

  // 6. Encode data + Reed-Solomon error correction and zigzag-place bits
  const dataCodewords = buildDataCodewords(bytes, version);
  const fullCodewords = interleaveBlocks(dataCodewords, version);
  const totalBits = fullCodewords.length * 8;
  let bitIndex = 0;
  let upward = true;

  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5; // Skip vertical timing column
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = rightCol - dc;
        if (isFunction[r * size + c]) continue;
        let bit = 0;
        if (bitIndex < totalBits) {
          bit = (fullCodewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1;
          bitIndex += 1;
        }
        modules[r * size + c] = bit;
      }
    }
    upward = !upward;
  }

  // 7. Evaluate all 8 mask patterns and choose lowest penalty
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules = null;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = modules.slice();
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const idx = r * size + c;
        if (!isFunction[idx] && applyMaskCondition(mask, r, c)) {
          candidate[idx] ^= 1;
        }
      }
    }
    drawFormatBits(candidate, size, computeFormatBits(EC_LEVEL_M_BITS, mask));
    const pen = computePenalty(candidate, size);
    if (pen < bestPenalty) {
      bestPenalty = pen;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  return {
    version,
    size,
    mask: bestMask,
    modules: bestModules,
  };
}

export function renderQrSvg(text, { margin = 4, darkColor = '#14111f', lightColor = '#ffffff' } = {}) {
  const { size, modules } = encodeQr(text);
  const total = size + margin * 2;
  const paths = [];

  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!modules[r * size + c]) {
        c += 1;
        continue;
      }
      const start = c;
      while (c < size && modules[r * size + c]) c += 1;
      const run = c - start;
      paths.push(`M${start + margin},${r + margin}h${run}v1h-${run}z`);
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="Room invite QR code"><rect width="${total}" height="${total}" fill="${lightColor}"/><path d="${paths.join('')}" fill="${darkColor}"/></svg>`;
}
