import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeQr, renderQrSvg } from '../src/ui/qr-code.js';
import { parseInviteRoomCode } from '../src/ui/HUDController.js';

// Independent GF(256) evaluator to verify Reed-Solomon syndromes on decoded QR blocks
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
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function checkRsSyndromes(codewords, ecCount) {
  for (let root = 0; root < ecCount; root++) {
    const alpha = GF_EXP[root];
    let sum = 0;
    for (let i = 0; i < codewords.length; i++) {
      sum = gfMul(sum, alpha) ^ codewords[i];
    }
    assert.equal(sum, 0, `RS syndrome at root alpha^${root} must be 0`);
  }
}

const ALIGN = [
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
];

const SPECS = [
  null,
  [26, 10, 1, 16, 0, 0],
  [44, 16, 1, 28, 0, 0],
  [70, 26, 1, 44, 0, 0],
  [100, 18, 2, 32, 0, 0],
  [134, 24, 2, 43, 0, 0],
  [172, 16, 4, 27, 0, 0],
  [196, 18, 4, 31, 0, 0],
  [242, 22, 2, 38, 2, 39],
  [292, 22, 3, 36, 2, 37],
  [346, 26, 4, 43, 1, 44],
];

function maskFn(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function decodeQrRoundTrip(qr) {
  const { version, size, mask, modules } = qr;
  assert.equal(size, version * 4 + 17);
  assert.equal(modules.length, size * size);

  // Verify fixed dark module
  assert.equal(modules[(size - 8) * size + 8], 1, 'Dark module must be set');

  // Verify timing patterns
  for (let i = 8; i < size - 8; i++) {
    const expected = i % 2 === 0 ? 1 : 0;
    assert.equal(modules[6 * size + i], expected, `Row timing mismatch at col ${i}`);
    assert.equal(modules[i * size + 6], expected, `Col timing mismatch at row ${i}`);
  }

  // Read both copies of format info and verify equality + BCH(15,5)
  let fmt1 = 0;
  for (let i = 0; i <= 5; i++) fmt1 = (fmt1 << 1) | modules[8 * size + i];
  fmt1 = (fmt1 << 1) | modules[8 * size + 7];
  fmt1 = (fmt1 << 1) | modules[8 * size + 8];
  fmt1 = (fmt1 << 1) | modules[7 * size + 8];
  for (let i = 5; i >= 0; i--) fmt1 = (fmt1 << 1) | modules[i * size + 8];

  let fmt2 = 0;
  for (let i = 0; i < 7; i++) fmt2 = (fmt2 << 1) | modules[(size - 1 - i) * size + 8];
  for (let i = 0; i < 8; i++) fmt2 = (fmt2 << 1) | modules[8 * size + (size - 8 + i)];

  assert.equal(fmt1, fmt2, 'Format info copies must match');
  const unmaskedFmt = fmt1 ^ 0x5412;
  let rem = unmaskedFmt;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  assert.equal(rem, 0, 'Format info BCH remainder must be 0');
  assert.equal((unmaskedFmt >>> 13) & 3, 0b00, 'EC level must be M (00)');
  assert.equal((unmaskedFmt >>> 10) & 7, mask, 'Format info mask must match');

  // Verify version info for V7+
  if (version >= 7) {
    let v1 = 0;
    let v2 = 0;
    for (let i = 0; i < 18; i++) {
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      v1 |= modules[r * size + c] << i;
      v2 |= modules[c * size + r] << i;
    }
    assert.equal(v1, v2, 'Version info copies must match');
    assert.equal(v1 >>> 12, version, 'Version info top bits must match version');
    let vrem = v1;
    for (let i = 17; i >= 12; i--) {
      if ((vrem >>> i) & 1) vrem ^= 0x1f25 << (i - 12);
    }
    assert.equal(vrem, 0, 'Version info BCH remainder must be 0');
  }

  // Reconstruct function mask
  const isFunc = new Uint8Array(size * size);
  const markRect = (r0, c0, r1, c1) => {
    for (let r = Math.max(0, r0); r <= Math.min(size - 1, r1); r++) {
      for (let c = Math.max(0, c0); c <= Math.min(size - 1, c1); c++) {
        isFunc[r * size + c] = 1;
      }
    }
  };
  markRect(0, 0, 8, 8);
  markRect(0, size - 8, 8, size - 1);
  markRect(size - 8, 0, size - 1, 8);
  for (let i = 0; i < size; i++) {
    isFunc[6 * size + i] = 1;
    isFunc[i * size + 6] = 1;
  }
  const centers = ALIGN[version];
  for (const cr of centers) {
    for (const cc of centers) {
      if ((cr <= 8 && cc <= 8) || (cr <= 8 && cc >= size - 9) || (cr >= size - 9 && cc <= 8)) continue;
      markRect(cr - 2, cc - 2, cr + 2, cc + 2);
    }
  }
  if (version >= 7) {
    markRect(0, size - 11, 5, size - 9);
    markRect(size - 11, 0, size - 9, 5);
  }

  // Read unmasked bitstream in QR zigzag order
  const [totalCodewords, ecPerBlock, g1b, g1d, g2b, g2d] = SPECS[version];
  const rawBytes = new Uint8Array(totalCodewords);
  let bitIdx = 0;
  let upward = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = rightCol - dc;
        if (isFunc[r * size + c]) continue;
        if (bitIdx < totalCodewords * 8) {
          const bit = modules[r * size + c] ^ (maskFn(mask, r, c) ? 1 : 0);
          rawBytes[bitIdx >>> 3] |= bit << (7 - (bitIdx & 7));
          bitIdx += 1;
        }
      }
    }
    upward = !upward;
  }

  // De-interleave blocks and check RS syndromes for every block
  const numBlocks = g1b + g2b;
  const blocks = [];
  for (let i = 0; i < g1b; i++) blocks.push(new Uint8Array(g1d + ecPerBlock));
  for (let i = 0; i < g2b; i++) blocks.push(new Uint8Array(g2d + ecPerBlock));

  let pos = 0;
  const maxData = Math.max(g1d, g2d);
  for (let i = 0; i < maxData; i++) {
    for (let b = 0; b < numBlocks; b++) {
      const dLen = b < g1b ? g1d : g2d;
      if (i < dLen) blocks[b][i] = rawBytes[pos++];
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (let b = 0; b < numBlocks; b++) {
      const dLen = b < g1b ? g1d : g2d;
      blocks[b][dLen + i] = rawBytes[pos++];
    }
  }

  const dataOut = [];
  for (let b = 0; b < numBlocks; b++) {
    checkRsSyndromes(blocks[b], ecPerBlock);
    const dLen = b < g1b ? g1d : g2d;
    for (let i = 0; i < dLen; i++) dataOut.push(blocks[b][i]);
  }

  // Parse Byte mode payload
  const readBits = (arr, offset, len) => {
    let v = 0;
    for (let i = 0; i < len; i++) {
      const bi = offset + i;
      v = (v << 1) | ((arr[bi >>> 3] >>> (7 - (bi & 7))) & 1);
    }
    return v;
  };
  const mode = readBits(dataOut, 0, 4);
  assert.equal(mode, 0b0100, 'Mode indicator must be Byte mode (0100)');
  const countBits = version <= 9 ? 8 : 16;
  const charCount = readBits(dataOut, 4, countBits);
  const decodedBytes = new Uint8Array(charCount);
  for (let i = 0; i < charCount; i++) {
    decodedBytes[i] = readBits(dataOut, 4 + countBits + i * 8, 8);
  }
  return new TextDecoder().decode(decodedBytes);
}

test('QR encoder produces spec-compliant, round-trip decodable codes across V1-V10', () => {
  const payloads = [
    'http://a.co/?r=1', // V2
    'http://192.168.1.42:8080/?room=K7NP', // V3
    'https://starfront-pocket.onrender.com/?room=ABCD', // V4
    'https://example-subdomain.starfront-pocket.game/play/match/?room=WXYZ&ref=qr_invite', // V5
    'https://example.com/' + 'x'.repeat(95) + '?room=M9PQ', // V7 (tests version info!)
    'https://example.com/' + 'y'.repeat(140) + '?room=Z3KT', // V9 (tests 2-group blocks!)
    'https://example.com/' + 'z'.repeat(175) + '?room=R8VN', // V10 (tests 16-bit byte count!)
  ];

  for (const url of payloads) {
    const qr = encodeQr(url);
    const decoded = decodeQrRoundTrip(qr);
    assert.equal(decoded, url, `Round-trip decode failed for version ${qr.version} (${url.length} bytes)`);
  }
});

test('renderQrSvg returns valid crisp SVG with quiet zone margin', () => {
  const svg = renderQrSvg('https://starfront-pocket.onrender.com/?room=K7NP', { margin: 3 });
  assert.ok(svg.startsWith('<svg '), 'Should start with <svg');
  assert.ok(svg.includes('viewBox="0 0 39 39"'), 'V4 (33x33) + 3 margin each side = 39x39');
  assert.ok(svg.includes('shape-rendering="crispEdges"'));
  assert.ok(svg.includes('<path d="M'));
});

test('parseInviteRoomCode parses valid 4-char room codes and rejects invalid/AUTO values', () => {
  assert.equal(parseInviteRoomCode('?room=k7np'), 'K7NP');
  assert.equal(parseInviteRoomCode('?foo=1&room=Ab3Z&bar=2'), 'AB3Z');
  assert.equal(parseInviteRoomCode('?room=AUTO'), null);
  assert.equal(parseInviteRoomCode('?room=auto'), null);
  assert.equal(parseInviteRoomCode('?room=ABC'), null);
  assert.equal(parseInviteRoomCode('?room=ABCDE'), null);
  assert.equal(parseInviteRoomCode(''), null);
  assert.equal(parseInviteRoomCode('?other=1234'), null);
});
