import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';

import { createAppServer } from '../server.mjs';
import { BALANCE } from '../balance.js';
import { ORDER_TYPES } from '../src/data/constants.js';
import {
  BUILDING_BUNDLES,
  CHARACTER_BUNDLES,
  MAP_BUNDLES,
} from '../src/render/CharacterBundleRenderer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function httpGet(port, reqPath) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: reqPath,
        method: 'GET',
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

function encodeMaskedClientTextFrame(str) {
  const payload = Buffer.from(str, 'utf8');
  const len = payload.length;
  const maskKey = crypto.randomBytes(4);
  let header;

  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x81; // FIN + TEXT
    header[1] = 0x80 | len; // MASK=1
  } else if (len <= 0xffff) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x81;
    header[1] = 0x80 | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i] ^ maskKey[i & 3];
  }

  return Buffer.concat([header, maskKey, masked]);
}

function encodeMaskedCloseFrame() {
  const maskKey = crypto.randomBytes(4);
  const header = Buffer.from([0x88, 0x80 | 2]);
  const payload = Buffer.from([0x03 ^ maskKey[0], 0xe8 ^ maskKey[1]]);
  return Buffer.concat([header, maskKey, payload]);
}

function connectRawWsClient(port, reqPath = '/ws') {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const key = crypto.randomBytes(16).toString('base64');
    const expectedAccept = crypto
      .createHash('sha1')
      .update(key + WS_GUID, 'utf8')
      .digest('base64');

    let upgraded = false;
    let buffer = Buffer.alloc(0);
    const messageQueue = [];
    const waiters = [];

    const dispatchMessage = (msg) => {
      for (let i = 0; i < waiters.length; i++) {
        const w = waiters[i];
        if (!w.predicate || w.predicate(msg)) {
          waiters.splice(i, 1);
          clearTimeout(w.timer);
          w.resolve(msg);
          return;
        }
      }
      messageQueue.push(msg);
    };

    const parseFrames = () => {
      while (buffer.length >= 2) {
        const b0 = buffer[0];
        const b1 = buffer[1];
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let len = b1 & 0x7f;
        let offset = 2;

        if (len === 126) {
          if (buffer.length < offset + 2) return;
          len = buffer.readUInt16BE(offset);
          offset += 2;
        } else if (len === 127) {
          if (buffer.length < offset + 8) return;
          len = Number(buffer.readBigUInt64BE(offset));
          offset += 8;
        }

        const maskLen = masked ? 4 : 0;
        if (buffer.length < offset + maskLen + len) return;

        let payload = buffer.subarray(offset + maskLen, offset + maskLen + len);
        if (masked) {
          const maskKey = buffer.subarray(offset, offset + 4);
          const unmasked = Buffer.allocUnsafe(len);
          for (let i = 0; i < len; i++) {
            unmasked[i] = payload[i] ^ maskKey[i & 3];
          }
          payload = unmasked;
        }

        buffer = buffer.subarray(offset + maskLen + len);

        if (opcode === 0x1) {
          const parsed = JSON.parse(payload.toString('utf8'));
          dispatchMessage(parsed);
        } else if (opcode === 0x9) {
          // Pong reply
          const pLen = payload.length;
          const mk = crypto.randomBytes(4);
          const hdr = Buffer.from([0x8a, 0x80 | pLen]);
          const mp = Buffer.allocUnsafe(pLen);
          for (let i = 0; i < pLen; i++) mp[i] = payload[i] ^ mk[i & 3];
          if (socket.writable) socket.write(Buffer.concat([hdr, mk, mp]));
        } else if (opcode === 0x8) {
          socket.end();
        }
      }
    };

    socket.on('connect', () => {
      const req = [
        `GET ${reqPath} HTTP/1.1`,
        `Host: 127.0.0.1:${port}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`,
        'Sec-WebSocket-Version: 13',
        '',
        '',
      ].join('\r\n');
      socket.write(req);
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!upgraded) {
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) return;
        const rawHeaders = buffer.subarray(0, headerEnd).toString('utf8');
        buffer = buffer.subarray(headerEnd + 4);

        if (!rawHeaders.startsWith('HTTP/1.1 101')) {
          reject(new Error(`WebSocket upgrade failed:\n${rawHeaders}`));
          socket.destroy();
          return;
        }
        if (!rawHeaders.includes(`Sec-WebSocket-Accept: ${expectedAccept}`)) {
          reject(new Error('Invalid Sec-WebSocket-Accept header'));
          socket.destroy();
          return;
        }
        upgraded = true;
        resolve({
          socket,
          sendJson(obj) {
            socket.write(encodeMaskedClientTextFrame(JSON.stringify(obj)));
          },
          waitForMessage(predicate = null, timeoutMs = 4000) {
            for (let i = 0; i < messageQueue.length; i++) {
              if (!predicate || predicate(messageQueue[i])) {
                return Promise.resolve(messageQueue.splice(i, 1)[0]);
              }
            }
            return new Promise((resMsg, rejMsg) => {
              const timer = setTimeout(() => {
                const idx = waiters.findIndex((w) => w.resolve === resMsg);
                if (idx !== -1) waiters.splice(idx, 1);
                rejMsg(new Error(`Timed out after ${timeoutMs}ms waiting for WS message`));
              }, timeoutMs);
              waiters.push({ predicate, resolve: resMsg, reject: rejMsg, timer });
            });
          },
          close() {
            if (!socket.destroyed) {
              try {
                socket.write(encodeMaskedCloseFrame());
              } catch {
                // ignore
              }
              socket.destroy();
            }
          },
        });
      }
      if (upgraded && buffer.length > 0) {
        parseFrames();
      }
    });

    socket.on('error', (err) => {
      if (!upgraded) reject(err);
    });
  });
}

test('HTTP static server serves expected assets with proper Content-Types and blocks path traversal', async (t) => {
  const { server, rooms } = createAppServer({ rootDir: ROOT_DIR });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  t.after(async () => {
    rooms.closeAll();
    await new Promise((resolve) => server.close(resolve));
  });

  const checks = [
    ['/', 'text/html'],
    ['/index.html', 'text/html'],
    ['/styles/main.css', 'text/css'],
    ['/styles/orbit-lobby.css', 'text/css'],
    ['/src/main.js', 'javascript'],
    ['/src/ui/orbit-lobby.js', 'javascript'],
    ['/src/ui/orbit-art.js', 'javascript'],
    ['/manifest.webmanifest', 'manifest+json'],
    ['/sw.js', 'javascript'],
    ['/assets/icon.svg', 'image/svg+xml'],
    ['/assets/fonts/russo-one-400.woff2', 'font/woff2'],
    ['/assets/fonts/exo-2-var.woff2', 'font/woff2'],
    ['/assets/lobby/bg-space-orbit.jpg', 'image/jpeg'],
    ['/assets/characters/lotus/monk_lotus_squad_bundle.json', 'application/json'],
    ['/old-resources/', 'text/html'],
    ['/old-resources/index.html', 'text/html'],
  ];

  for (const [reqPath, expectedMime] of checks) {
    const res = await httpGet(port, reqPath);
    assert.equal(res.status, 200, `Expected 200 for ${reqPath}, got ${res.status}`);
    assert.ok(
      String(res.headers['content-type'] || '').includes(expectedMime),
      `Expected Content-Type containing "${expectedMime}" for ${reqPath}, got "${res.headers['content-type']}"`
    );
    assert.ok(res.body.length > 0, `Expected non-empty body for ${reqPath}`);
  }

  // Cloud health check endpoint (/health)
  const healthRes = await httpGet(port, '/health');
  assert.equal(healthRes.status, 200, `Expected 200 for /health, got ${healthRes.status}`);
  assert.ok(
    String(healthRes.headers['content-type'] || '').includes('application/json'),
    `Expected JSON Content-Type for /health, got "${healthRes.headers['content-type']}"`
  );
  const healthJson = JSON.parse(healthRes.body);
  assert.equal(healthJson.ok, true);
  assert.equal(typeof healthJson.rooms, 'number');
  assert.equal(typeof healthJson.clients, 'number');

  // Path traversal & disallowed paths must be rejected (404)
  for (const badPath of [
    '/../package.json',
    '/src/../../package.json',
    '/old-resources/../package.json',
    '/%2e%2e/package.json',
    '/server.mjs',
    '/package.json',
  ]) {
    const res = await httpGet(port, badPath);
    assert.equal(res.status, 404, `Expected 404 for ${badPath}, got ${res.status}`);
  }
});

test('WebSocket RFC-6455 multiplayer room lifecycle, dual-team commands, and strict Fog-of-War snapshot isolation', async (t) => {
  const { server, rooms } = createAppServer({ rootDir: ROOT_DIR });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  let ws0 = null;
  let ws1 = null;

  t.after(async () => {
    ws0?.close();
    ws1?.close();
    rooms.closeAll();
    await new Promise((resolve) => server.close(resolve));
  });

  ws0 = await connectRawWsClient(port, '/ws');
  ws1 = await connectRawWsClient(port, '/ws');

  // 1. Team 0 creates room
  ws0.sendJson({ type: 'create_room', faction: 'vanguard', mapId: 'twin_bridges' });
  const created = await ws0.waitForMessage((m) => m.type === 'room_created');
  assert.match(created.code, /^[A-Z]{4}$/, `Expected 4-letter uppercase room code, got ${created.code}`);
  assert.equal(created.team, 0);
  assert.equal(created.faction, 'vanguard');
  assert.equal(created.mapId, 'twin_bridges');

  // 2. Team 1 joins with 4-letter code
  ws1.sendJson({ type: 'join_room', code: created.code, faction: 'swarm' });
  const joined = await ws1.waitForMessage((m) => m.type === 'room_joined');
  assert.equal(joined.code, created.code);
  assert.equal(joined.team, 1);
  assert.equal(joined.faction, 'swarm');

  const [start0, start1] = await Promise.all([
    ws0.waitForMessage((m) => m.type === 'match_start'),
    ws1.waitForMessage((m) => m.type === 'match_start'),
  ]);
  assert.equal(start0.team, 0);
  assert.equal(start1.team, 1);
  assert.equal(start0.team0Faction, 'vanguard');
  assert.equal(start0.team1Faction, 'swarm');

  // 3. Initial state snapshots + strict Fog-of-War security
  const [initSnap0, initSnap1] = await Promise.all([
    ws0.waitForMessage((m) => m.type === 'state'),
    ws1.waitForMessage((m) => m.type === 'state'),
  ]);

  assert.equal(initSnap0.snapshot.viewerTeam, 0);
  assert.equal(initSnap1.snapshot.viewerTeam, 1);

  // Team 0 must see own CC & SCVs, and ZERO Team 1 entities
  assert.ok(
    initSnap0.snapshot.entities.some((e) => e.team === 0 && e.typeId === 'cc'),
    'Team 0 snapshot must include Team 0 CC'
  );
  assert.equal(
    initSnap0.snapshot.entities.some((e) => e.team === 1),
    false,
    'FOG SECURITY VIOLATION: Team 0 snapshot leaked unscouted Team 1 HQ or units'
  );

  // Team 1 must see own Hatchery & Drones, and ZERO Team 0 entities
  assert.ok(
    initSnap1.snapshot.entities.some((e) => e.team === 1 && e.typeId === 'hatchery'),
    'Team 1 snapshot must include Team 1 Hatchery'
  );
  assert.equal(
    initSnap1.snapshot.entities.some((e) => e.team === 0),
    false,
    'FOG SECURITY VIOLATION: Team 1 snapshot leaked unscouted Team 0 HQ or units'
  );

  // 4. Send valid commands from both Team 0 and Team 1
  ws0.sendJson({
    type: 'cmd',
    cmd: { type: 'build', buildingTypeId: 'depot', tileX: 12, tileY: 34 },
  });
  const ack0 = await ws0.waitForMessage((m) => m.type === 'cmd_ack');
  assert.equal(ack0.ok, true, `Team 0 build cmd rejected: ${ack0.reason}`);

  ws1.sendJson({
    type: 'cmd',
    cmd: { type: 'build', buildingTypeId: 'biopod', tileX: 12, tileY: 11 },
  });
  const ack1 = await ws1.waitForMessage((m) => m.type === 'cmd_ack');
  assert.equal(ack1.ok, true, `Team 1 build cmd rejected: ${ack1.reason}`);

  // Wait for subsequent state ticks and verify commands applied while Fog-of-War stays intact
  const nextSnap0 = await ws0.waitForMessage(
    (m) => m.type === 'state' && m.snapshot.entities.some((e) => e.team === 0 && e.typeId === 'depot')
  );
  const nextSnap1 = await ws1.waitForMessage(
    (m) => m.type === 'state' && m.snapshot.entities.some((e) => e.team === 1 && e.typeId === 'biopod')
  );

  assert.equal(
    nextSnap0.snapshot.entities.some((e) => e.team === 1),
    false,
    'Team 0 must still not see Team 1 buildings/units after build commands'
  );
  assert.equal(
    nextSnap1.snapshot.entities.some((e) => e.team === 0),
    false,
    'Team 1 must still not see Team 0 buildings/units after build commands'
  );

  // 5. Team 0 surrenders -> both clients receive ended snapshot with Team 1 victorious
  ws0.sendJson({ type: 'cmd', cmd: { type: 'surrender' } });
  const [surrenderAck, endSnap0, endSnap1] = await Promise.all([
    ws0.waitForMessage((m) => m.type === 'cmd_ack'),
    ws0.waitForMessage((m) => m.type === 'state' && m.snapshot.status === 'ended'),
    ws1.waitForMessage((m) => m.type === 'state' && m.snapshot.status === 'ended'),
  ]);
  assert.equal(surrenderAck.ok, true);
  assert.equal(endSnap0.snapshot.winnerTeam, 1);
  assert.equal(endSnap0.snapshot.winReason, 'surrender');
  assert.equal(endSnap1.snapshot.winnerTeam, 1);
  assert.equal(endSnap1.snapshot.winReason, 'surrender');
});

function rawWsUpgradeRequest(port, extraHeaders = []) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const key = crypto.randomBytes(16).toString('base64');
    let raw = '';
    socket.on('connect', () => {
      const req = [
        'GET /ws HTTP/1.1',
        `Host: 127.0.0.1:${port}`,
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Key: ${key}`,
        'Sec-WebSocket-Version: 13',
        ...extraHeaders,
        '',
        '',
      ].join('\r\n');
      socket.write(req);
    });
    socket.on('data', (chunk) => {
      raw += chunk.toString('utf8');
      if (raw.includes('\r\n\r\n')) {
        socket.destroy();
        resolve(raw);
      }
    });
    socket.on('error', reject);
  });
}

test('Security hardening: HTTP headers, URL length cap, CSWSH Origin check, WS mask/payload limits, and rate limiting', async (t) => {
  const { server, rooms } = createAppServer({
    rootDir: ROOT_DIR,
    roomLimits: { maxRoomActionsPer10s: 3 },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const cleanupSockets = [];
  t.after(async () => {
    for (const s of cleanupSockets) {
      try {
        s.destroy();
      } catch {
        // ignore
      }
    }
    rooms.closeAll();
    await new Promise((resolve) => server.close(resolve));
  });

  // 1. HTTP security headers & overly long URL cap
  const indexRes = await httpGet(port, '/');
  assert.equal(indexRes.status, 200);
  assert.ok(String(indexRes.headers['content-security-policy'] || '').includes("script-src 'self'"));
  assert.equal(indexRes.headers['x-frame-options'], 'DENY');
  assert.equal(indexRes.headers['x-content-type-options'], 'nosniff');
  assert.equal(indexRes.headers['referrer-policy'], 'no-referrer');

  const longRes = await httpGet(port, `/${'a'.repeat(2100)}`);
  assert.equal(longRes.status, 414);

  // 2. CSWSH protection: cross-origin WebSocket upgrade rejected with 403, matching Origin accepted with 101
  const evilUpgrade = await rawWsUpgradeRequest(port, ['Origin: https://evil.example']);
  assert.ok(evilUpgrade.startsWith('HTTP/1.1 403'), `Expected 403 for evil Origin, got:\n${evilUpgrade}`);

  const goodUpgrade = await rawWsUpgradeRequest(port, [`Origin: http://127.0.0.1:${port}`]);
  assert.ok(goodUpgrade.startsWith('HTTP/1.1 101'), `Expected 101 for same-host Origin, got:\n${goodUpgrade}`);

  // 3. Unmasked client WebSocket frame must fail with protocol close
  const wsUnmasked = await connectRawWsClient(port, '/ws');
  cleanupSockets.push(wsUnmasked.socket);
  const unmaskedClose = new Promise((resolve) => wsUnmasked.socket.once('close', () => resolve(true)));
  const unmaskedPayload = Buffer.from(JSON.stringify({ type: 'ping' }), 'utf8');
  wsUnmasked.socket.write(Buffer.concat([Buffer.from([0x81, unmaskedPayload.length]), unmaskedPayload]));
  assert.equal(await unmaskedClose, true, 'Unmasked client frame must close WebSocket');

  // 4. Oversized frame (> 64 KiB) must close connection instead of buffering unbounded payloads
  const wsBig = await connectRawWsClient(port, '/ws');
  cleanupSockets.push(wsBig.socket);
  const bigClose = new Promise((resolve) => wsBig.socket.once('close', () => resolve(true)));
  wsBig.sendJson({ type: 'ping', pad: 'x'.repeat(70 * 1024) });
  assert.equal(await bigClose, true, 'Oversized frame > 64 KiB must close WebSocket');

  // 5. Prototype keys normalize safely & room action rate limit triggers RATE_LIMITED
  const wsClient = await connectRawWsClient(port, '/ws');
  cleanupSockets.push(wsClient.socket);
  wsClient.sendJson({ type: 'create_room', faction: 'constructor', mapId: 'toString' });
  const roomMsg = await wsClient.waitForMessage((m) => m.type === 'room_created');
  assert.equal(roomMsg.faction, 'vanguard');
  assert.equal(roomMsg.mapId, 'twin_bridges');

  wsClient.sendJson({ type: 'join_room', code: 'ZZZZ' });
  await wsClient.waitForMessage((m) => m.type === 'error' && m.code === 'ROOM_NOT_FOUND');
  wsClient.sendJson({ type: 'join_room', code: 'ZZZZ' });
  await wsClient.waitForMessage((m) => m.type === 'error' && m.code === 'ROOM_NOT_FOUND');
  wsClient.sendJson({ type: 'join_room', code: 'ZZZZ' }); // 4th room action exceeds limit=3
  const rateMsg = await wsClient.waitForMessage((m) => m.type === 'error');
  assert.equal(rateMsg.code, 'RATE_LIMITED');
});

test('Multiplayer map rules: room creator chooses map (or random), Quick Match always assigns random map', async (t) => {
  const { server, rooms } = createAppServer({ rootDir: ROOT_DIR });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const cleanupSockets = [];

  t.after(async () => {
    for (const sock of cleanupSockets) {
      try { sock.destroy(); } catch {}
    }
    rooms.closeAll();
    await new Promise((resolve) => server.close(resolve));
  });

  const validMaps = new Set(['twin_bridges', 'volcano_basin', 'astro_deck']);

  // 1. Creator chooses an explicit map ('volcano_basin') -> joiner plays that exact map
  const c0 = await connectRawWsClient(port, '/ws');
  const c1 = await connectRawWsClient(port, '/ws');
  cleanupSockets.push(c0.socket, c1.socket);

  c0.sendJson({ type: 'create_room', faction: 'vanguard', mapId: 'volcano_basin' });
  const createdExplicit = await c0.waitForMessage((m) => m.type === 'room_created');
  assert.equal(createdExplicit.mapId, 'volcano_basin');

  c1.sendJson({ type: 'join_room', code: createdExplicit.code, faction: 'lotus' });
  const [s0, s1] = await Promise.all([
    c0.waitForMessage((m) => m.type === 'match_start'),
    c1.waitForMessage((m) => m.type === 'match_start'),
  ]);
  assert.equal(s0.mapId, 'volcano_basin');
  assert.equal(s1.mapId, 'volcano_basin');

  // 2. Creator picks 'random' -> resolves to a valid arena map
  const r0 = await connectRawWsClient(port, '/ws');
  cleanupSockets.push(r0.socket);
  r0.sendJson({ type: 'create_room', faction: 'swarm', mapId: 'random' });
  const createdRandom = await r0.waitForMessage((m) => m.type === 'room_created');
  assert.ok(validMaps.has(createdRandom.mapId), `Expected valid shuffled map, got ${createdRandom.mapId}`);

  // 3. Quick Match ignores client map choice and starts both players on a valid random arena (and resolves random faction)
  const validFactions = new Set(['vanguard', 'swarm', 'lotus']);
  const q0 = await connectRawWsClient(port, '/ws');
  const q1 = await connectRawWsClient(port, '/ws');
  cleanupSockets.push(q0.socket, q1.socket);

  q0.sendJson({ type: 'quick_match', faction: 'random', mapId: 'twin_bridges' });
  const queued = await q0.waitForMessage((m) => m.type === 'quick_match_queued');
  assert.equal(queued.mapId, 'random');

  q1.sendJson({ type: 'quick_match', faction: 'swarm', mapId: 'astro_deck' });
  const [qm0, qm1] = await Promise.all([
    q0.waitForMessage((m) => m.type === 'match_start'),
    q1.waitForMessage((m) => m.type === 'match_start'),
  ]);
  assert.ok(validMaps.has(qm0.mapId), `Quick Match must pick a valid arena, got ${qm0.mapId}`);
  assert.equal(qm0.mapId, qm1.mapId, 'Both Quick Match players must share the same rolled arena');
  assert.ok(validFactions.has(qm0.team0Faction), `Random Quick Match faction must resolve to a valid faction, got ${qm0.team0Faction}`);
});

test('Presence API: tracks active player count, handles leave=1, and ignores malformed session IDs', async (t) => {
  const { server, rooms } = createAppServer({ rootDir: ROOT_DIR });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  t.after(async () => {
    rooms.closeAll();
    await new Promise((resolve) => server.close(resolve));
  });

  const p1 = await httpGet(port, '/api/presence?sid=player_session_01');
  assert.equal(p1.status, 200);
  assert.equal(p1.headers['cache-control'], 'no-store');
  assert.equal(JSON.parse(p1.body.toString('utf8')).online, 1);

  const p2 = await httpGet(port, '/api/presence?sid=player_session_02');
  assert.equal(JSON.parse(p2.body.toString('utf8')).online, 2);

  // Malformed SID should not inflate count
  const bad = await httpGet(port, '/api/presence?sid=bad!id');
  assert.equal(JSON.parse(bad.body.toString('utf8')).online, 2);

  // Leaving decrements active count immediately
  const leave1 = await httpGet(port, '/api/presence?sid=player_session_01&leave=1');
  assert.equal(JSON.parse(leave1.body.toString('utf8')).online, 1);

  // Refreshing same sid with newer gen keeps online count steady, and stale leave=1 is ignored
  const refresh2 = await httpGet(port, '/api/presence?sid=player_session_02&gen=2');
  assert.equal(JSON.parse(refresh2.body.toString('utf8')).online, 1);
  const staleLeave = await httpGet(port, '/api/presence?sid=player_session_02&gen=1&leave=1');
  assert.equal(JSON.parse(staleLeave.body.toString('utf8')).online, 1);
  const currentLeave = await httpGet(port, '/api/presence?sid=player_session_02&gen=2&leave=1');
  assert.equal(JSON.parse(currentLeave.body.toString('utf8')).online, 0);
});

test('HTTP static server serves all 8 active unit, enemy recolor, building, and map JSON bundles with HTTP 200 and application/json', async (t) => {
  const { server, rooms } = createAppServer({ rootDir: ROOT_DIR });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  t.after(async () => {
    rooms.closeAll();
    await new Promise((resolve) => server.close(resolve));
  });

  const expectedBundleUrls = [
    '/assets/characters/lotus/monk_lotus_squad_bundle.json',
    '/assets/characters/lotus/monk_lotus_enemy_squad_bundle.json',
    '/assets/characters/vanguard/vanguard_squad_bundle.json',
    '/assets/characters/swarm/swarm_squad_bundle.json',
    '/assets/buildings/vanguard/vanguard_buildings_bundle.json',
    '/assets/buildings/swarm/swarm_buildings_bundle.json',
    '/assets/buildings/lotus/lotus_buildings_bundle.json',
    '/assets/maps/arenas_bundle.json',
  ];

  const registryUrls = new Set([
    ...Object.values(CHARACTER_BUNDLES).flatMap((b) => (b.enemySrc ? [b.src, b.enemySrc] : [b.src])),
    ...Object.values(BUILDING_BUNDLES).map((b) => b.src),
    ...Object.values(MAP_BUNDLES).map((b) => b.src),
  ]);
  assert.equal(registryUrls.size, expectedBundleUrls.length, 'Expected exactly 8 unique bundle URLs in registries');
  for (const url of expectedBundleUrls) {
    assert.ok(registryUrls.has(url), `Registry missing bundle URL ${url}`);
    const res = await httpGet(port, url);
    assert.equal(res.status, 200, `Expected HTTP 200 for ${url}, got ${res.status}`);
    assert.ok(
      String(res.headers['content-type'] || '').includes('application/json'),
      `Expected application/json Content-Type for ${url}, got "${res.headers['content-type']}"`
    );
    const parsed = JSON.parse(res.body);
    assert.equal(parsed.schemaVersion, '1.0', `${url} schemaVersion`);
    assert.equal(parsed.bundleType, 'squad', `${url} bundleType`);
    assert.equal(parsed.unitCount, parsed.characters.length, `${url} unitCount`);
  }
});

test('HTTP static server supports gzip compression and ETag 304 conditional caching', async (t) => {
  const { server, rooms } = createAppServer({ rootDir: ROOT_DIR });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  t.after(async () => {
    rooms.closeAll();
    await new Promise((resolve) => server.close(resolve));
  });

  const requestRaw = (reqPath, headers = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: reqPath, method: 'GET', headers }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) }));
      });
      req.on('error', reject);
      req.end();
    });

  const target = '/assets/maps/arenas_bundle.json';
  const rawRes = await requestRaw(target);
  assert.equal(rawRes.status, 200);
  assert.ok(rawRes.headers.etag, 'Expected ETag header');

  const gzRes = await requestRaw(target, { 'Accept-Encoding': 'gzip, deflate' });
  assert.equal(gzRes.status, 200);
  assert.equal(gzRes.headers['content-encoding'], 'gzip');
  assert.ok(gzRes.buf.length < rawRes.buf.length * 0.4, 'Gzipped JSON bundle should be dramatically smaller than raw');
  assert.equal(gunzipSync(gzRes.buf).toString('utf8'), rawRes.buf.toString('utf8'));

  const notModRes = await requestRaw(target, {
    'Accept-Encoding': 'gzip',
    'If-None-Match': rawRes.headers.etag,
  });
  assert.equal(notModRes.status, 304);
  assert.equal(notModRes.buf.length, 0);
});

test('WebSocket multiplayer Fog Fairness: firing from Fog of War briefly reveals shooter in opponent snapshot and hides after expiry', async (t) => {
  const { server, rooms } = createAppServer({ rootDir: ROOT_DIR });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  let ws0 = null;
  let ws1 = null;

  t.after(async () => {
    ws0?.close();
    ws1?.close();
    rooms.closeAll();
    await new Promise((resolve) => server.close(resolve));
  });

  ws0 = await connectRawWsClient(port, '/ws');
  ws1 = await connectRawWsClient(port, '/ws');

  ws0.sendJson({ type: 'create_room', faction: 'vanguard', mapId: 'twin_bridges' });
  const created = await ws0.waitForMessage((m) => m.type === 'room_created');

  ws1.sendJson({ type: 'join_room', code: created.code, faction: 'vanguard' });
  await ws1.waitForMessage((m) => m.type === 'room_joined');
  await Promise.all([
    ws0.waitForMessage((m) => m.type === 'match_start'),
    ws1.waitForMessage((m) => m.type === 'match_start'),
  ]);

  const room = rooms.rooms.get(created.code);
  assert.ok(room && room.world, 'Active multiplayer room must own a GameWorld');
  const world = room.world;

  // Place Team 0 victim, Team 1 Siege Tank in Fog of War, silent spotter, and deep-Fog unit
  const victim = world._createUnitEntity(0, 'marine', 270, 520);
  victim.order = ORDER_TYPES.HOLD;
  victim.hp = 500;
  victim.maxHp = 500;

  const tank = world._createUnitEntity(1, 'tank', 270, 315);
  tank.isSieged = true;
  tank.attackCooldown = 0;

  const spotter = world._createUnitEntity(1, 'wraith', 270, 365);
  spotter.order = ORDER_TYPES.HOLD;
  spotter.attackCooldown = 999;

  const deepFogUnit = world._createUnitEntity(1, 'marine', 270, 210);
  deepFogUnit.order = ORDER_TYPES.HOLD;

  // 1. Wait for Team 0 snapshot to receive firingReveals + revealed Siege Tank
  const revealedMsg = await ws0.waitForMessage(
    (m) =>
      m.type === 'state' &&
      Array.isArray(m.snapshot?.firingReveals) &&
      m.snapshot.firingReveals.some((fr) => fr.shooterId === tank.id),
    4000
  );
  // Stop subsequent tank shots so the 1.5s reveal window can expire cleanly
  tank.attackCooldown = 999;

  const revealSnap = revealedMsg.snapshot;
  assert.equal(
    revealSnap.entities.some((e) => e.id === tank.id),
    true,
    'Attacked client snapshot must include shooter while firing reveal is active'
  );
  assert.equal(
    revealSnap.entities.some((e) => e.id === deepFogUnit.id),
    false,
    'Distant enemy unit in Fog of War must remain hidden in attacked client snapshot'
  );
  assert.equal(
    revealSnap.visionZones.length,
    0,
    'Gunfire reveal must not populate visionZones'
  );

  // Shooter team snapshot must not leak victim-side firingReveals
  const shooterSnap = await ws1.waitForMessage((m) => m.type === 'state', 4000);
  assert.equal(shooterSnap.snapshot.firingReveals.length, 0);

  // 2. Wait past firingRevealDurationSec and confirm reveal + shooter vanish cleanly from Team 0 snapshot
  const expiryWaitMs = Math.ceil((BALANCE.combat.firingRevealDurationSec + 2.0) * 1000);
  const expiredMsg = await ws0.waitForMessage(
    (m) =>
      m.type === 'state' &&
      (!m.snapshot?.firingReveals || m.snapshot.firingReveals.length === 0) &&
      !m.snapshot?.entities?.some((e) => e.id === tank.id),
    expiryWaitMs
  );
  assert.equal(expiredMsg.snapshot.firingReveals.length, 0);
  assert.equal(expiredMsg.snapshot.entities.some((e) => e.id === tank.id), false);
});

test('Security & protocol regressions: server-only src blocked, Brotli compression, WS RSV/binary/PING limits, presence IP binding, and dev CSRF guard', async (t) => {
  const { server, rooms } = createAppServer({
    rootDir: ROOT_DIR,
    enableDevTools: true,
    trustProxy: true,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const cleanupSockets = [];

  t.after(async () => {
    for (const sock of cleanupSockets) {
      try { sock.destroy(); } catch {}
    }
    rooms.closeAll();
    await new Promise((resolve) => server.close(resolve));
  });

  const requestRaw = (method, reqPath, headers = {}, body = null) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: reqPath, method, headers }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) }));
      });
      req.on('error', reject);
      if (body != null) req.write(body);
      req.end();
    });

  // 1. Server-only modules are blocked from HTTP static serving
  assert.equal((await requestRaw('GET', '/src/net/MultiplayerRooms.js')).status, 404);
  assert.equal((await requestRaw('GET', '/src/net/WsProtocol.js')).status, 404);

  // 2. Brotli compression works when client advertises Accept-Encoding: br
  const target = '/assets/maps/arenas_bundle.json';
  const rawRes = await requestRaw('GET', target);
  const brRes = await requestRaw('GET', target, { 'Accept-Encoding': 'br, gzip' });
  assert.equal(brRes.status, 200);
  assert.equal(brRes.headers['content-encoding'], 'br');
  assert.equal(brotliDecompressSync(brRes.buf).toString('utf8'), rawRes.buf.toString('utf8'));

  // 3. Dev music-patterns POST endpoint rejects cross-origin / bad-Host / non-JSON CSRF attempts
  const payload = JSON.stringify({ patterns: {} });
  const csrfOrigin = await requestRaw(
    'POST',
    '/api/dev/music-patterns',
    {
      'Content-Type': 'application/json',
      Origin: 'https://evil.example',
      'Content-Length': Buffer.byteLength(payload),
    },
    payload
  );
  assert.equal(csrfOrigin.status, 403);

  const csrfFetchSite = await requestRaw(
    'POST',
    '/api/dev/music-patterns',
    {
      'Content-Type': 'application/json',
      'Sec-Fetch-Site': 'cross-site',
      'Content-Length': Buffer.byteLength(payload),
    },
    payload
  );
  assert.equal(csrfFetchSite.status, 403);

  const csrfContentType = await requestRaw(
    'POST',
    '/api/dev/music-patterns',
    {
      'Content-Type': 'text/plain',
      'Content-Length': Buffer.byteLength(payload),
    },
    payload
  );
  assert.equal(csrfContentType.status, 403);

  const csrfHost = await requestRaw(
    'POST',
    '/api/dev/music-patterns',
    {
      Host: 'evil.example:3000',
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
    },
    payload
  );
  assert.equal(csrfHost.status, 403);

  // 4. Presence API binds sid to originating client IP (prevents spoofed leave=1 eviction) and caps SIDs per IP
  const pA = await requestRaw('GET', '/api/presence?sid=ip_bound_sid_01', { 'X-Forwarded-For': '203.0.113.10' });
  assert.equal(JSON.parse(pA.buf.toString('utf8')).online, 1);

  // Spoofed leave=1 from another IP cannot evict ip_bound_sid_01
  const spoofLeave = await requestRaw('GET', '/api/presence?sid=ip_bound_sid_01&leave=1', {
    'X-Forwarded-For': '203.0.113.99',
  });
  assert.equal(JSON.parse(spoofLeave.buf.toString('utf8')).online, 1);

  // Per-IP SID cap bounds table poisoning from one IP
  for (let i = 0; i < 20; i++) {
    await requestRaw('GET', `/api/presence?sid=flood_sid_${i}_000`, { 'X-Forwarded-For': '203.0.113.55' });
  }
  const afterFlood = await requestRaw('GET', '/api/presence', { 'X-Forwarded-For': '203.0.113.10' });
  assert.ok(
    JSON.parse(afterFlood.buf.toString('utf8')).online <= 13,
    'Per-IP presence cap must prevent one IP from flooding presence count'
  );

  // 5. WebSocket RFC-6455 hardening: reject non-zero RSV bits, BINARY frames (1003), and PING flood
  const makeMaskedFrame = (firstByte, dataBuf) => {
    const mk = crypto.randomBytes(4);
    const hdr = Buffer.from([firstByte, 0x80 | dataBuf.length]);
    const masked = Buffer.allocUnsafe(dataBuf.length);
    for (let i = 0; i < dataBuf.length; i++) masked[i] = dataBuf[i] ^ mk[i & 3];
    return Buffer.concat([hdr, mk, masked]);
  };

  const waitClosed = (socket) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Expected WebSocket socket to close')), 2000);
      socket.once('close', () => {
        clearTimeout(timer);
        resolve(true);
      });
    });

  // Non-zero RSV1 bit (0xc1 = FIN + RSV1 + TEXT)
  const wsRsv = await connectRawWsClient(port, '/ws');
  cleanupSockets.push(wsRsv.socket);
  const rsvClosed = waitClosed(wsRsv.socket);
  wsRsv.socket.write(makeMaskedFrame(0xc1, Buffer.from('{}')));
  assert.equal(await rsvClosed, true);

  // BINARY opcode (0x82)
  const wsBin = await connectRawWsClient(port, '/ws');
  cleanupSockets.push(wsBin.socket);
  const binClosed = waitClosed(wsBin.socket);
  wsBin.socket.write(makeMaskedFrame(0x82, Buffer.from([1, 2, 3])));
  assert.equal(await binClosed, true);

  // Rapid PING flood (>10 pings/sec)
  const wsPing = await connectRawWsClient(port, '/ws');
  cleanupSockets.push(wsPing.socket);
  const pingClosed = waitClosed(wsPing.socket);
  for (let i = 0; i < 14; i++) {
    if (wsPing.socket.writable) {
      wsPing.socket.write(makeMaskedFrame(0x89, Buffer.alloc(0)));
    }
  }
  assert.equal(await pingClosed, true);
});

test('MultiplayerRooms regressions: Quick Match preserves opponent at maxRooms, rematch votes gated & deduplicated, disconnect sends winnerTeam, and state packs fogGridB64', async (t) => {
  const { server, rooms } = createAppServer({ rootDir: ROOT_DIR, roomLimits: { maxRooms: 1 } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const cleanupSockets = [];

  t.after(async () => {
    for (const sock of cleanupSockets) {
      try { sock.destroy(); } catch {}
    }
    rooms.closeAll();
    await new Promise((resolve) => server.close(resolve));
  });

  // 1. Queue q0 for Quick Match BEFORE the single room slot fills up
  const q0 = await connectRawWsClient(port, '/ws');
  const q1 = await connectRawWsClient(port, '/ws');
  cleanupSockets.push(q0.socket, q1.socket);

  q0.sendJson({ type: 'quick_match', faction: 'lotus' });
  await q0.waitForMessage((m) => m.type === 'quick_match_queued');
  assert.equal(rooms.quickMatchQueue.length, 1);

  // Fill the single room slot
  const r0 = await connectRawWsClient(port, '/ws');
  const r1 = await connectRawWsClient(port, '/ws');
  cleanupSockets.push(r0.socket, r1.socket);

  r0.sendJson({ type: 'create_room', faction: 'vanguard', mapId: 'twin_bridges' });
  const created = await r0.waitForMessage((m) => m.type === 'room_created');
  r1.sendJson({ type: 'join_room', code: created.code, faction: 'swarm' });
  await Promise.all([
    r0.waitForMessage((m) => m.type === 'match_start'),
    r1.waitForMessage((m) => m.type === 'match_start'),
  ]);

  // 2. State snapshots pack fogGrid into compact base64 fogGridB64 (no 1296-element JSON array)
  const stateMsg = await r0.waitForMessage((m) => m.type === 'state');
  assert.equal(typeof stateMsg.snapshot.fogGridB64, 'string');
  assert.ok(stateMsg.snapshot.fogGridB64.length > 0 && stateMsg.snapshot.fogGridB64.length < 600);
  assert.equal(stateMsg.snapshot.fogGrid, undefined);

  // 3. Quick Match at maxRooms=1 rejects second joiner cleanly WITHOUT dropping queued opponent q0
  q1.sendJson({ type: 'quick_match', faction: 'vanguard' });
  const fullErr = await q1.waitForMessage((m) => m.type === 'error');
  assert.equal(fullErr.code, 'SERVER_BUSY');
  assert.equal(rooms.quickMatchQueue.length, 1, 'Queued Quick Match opponent must not be dropped when server is at maxRooms');

  // 4. Rematch vote during active PLAYING match is ignored
  r0.sendJson({ type: 'rematch_vote' });
  r1.sendJson({ type: 'rematch_vote' });
  const activeRoom = rooms.rooms.get(created.code);
  assert.equal(activeRoom.rematchVotes.size, 0, 'Rematch votes must be ignored while match is still playing');

  // 5. Mid-match disconnect delivers opponent_left with winnerTeam and winReason="disconnect"
  r1.socket.destroy();
  const oppLeft = await r0.waitForMessage((m) => m.type === 'opponent_left');
  assert.equal(oppLeft.winnerTeam, 0);
  assert.equal(oppLeft.winReason, 'disconnect');
});
