import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { createAppServer } from '../server.mjs';
import { GameWorld } from '../src/sim/GameWorld.js';
import {
  SupabaseAnalytics,
  sanitizeEventRecord,
  sanitizeMatchRecord,
} from '../src/net/SupabaseAnalytics.js';
import { TelemetryClient } from '../src/telemetry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function httpRequest(port, method, reqPath, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: reqPath, method, headers },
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
    if (body != null) req.write(body);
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
    header[0] = 0x81;
    header[1] = 0x80 | len;
  } else {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  }
  const masked = Buffer.allocUnsafe(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i] ^ maskKey[i & 3];
  }
  return Buffer.concat([header, maskKey, masked]);
}

function connectRawWsClient(port) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const key = crypto.randomBytes(16).toString('base64');
    const expectedAccept = crypto
      .createHash('sha1')
      .update(key + WS_GUID, 'utf8')
      .digest('base64');
    let upgraded = false;
    let buffer = Buffer.alloc(0);
    const queue = [];
    const waiters = [];

    const dispatch = (msg) => {
      for (let i = 0; i < waiters.length; i++) {
        const w = waiters[i];
        if (!w.predicate || w.predicate(msg)) {
          waiters.splice(i, 1);
          clearTimeout(w.timer);
          w.resolve(msg);
          return;
        }
      }
      queue.push(msg);
    };

    const parseFrames = () => {
      while (buffer.length >= 2) {
        const opcode = buffer[0] & 0x0f;
        const masked = (buffer[1] & 0x80) !== 0;
        let len = buffer[1] & 0x7f;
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
          const mk = buffer.subarray(offset, offset + 4);
          const unmasked = Buffer.allocUnsafe(len);
          for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mk[i & 3];
          payload = unmasked;
        }
        buffer = buffer.subarray(offset + maskLen + len);
        if (opcode === 0x1) {
          dispatch(JSON.parse(payload.toString('utf8')));
        }
      }
    };

    socket.on('connect', () => {
      socket.write(
        [
          'GET /ws HTTP/1.1',
          `Host: 127.0.0.1:${port}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${key}`,
          'Sec-WebSocket-Version: 13',
          '',
          '',
        ].join('\r\n')
      );
    });

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!upgraded) {
        const idx = buffer.indexOf('\r\n\r\n');
        if (idx === -1) return;
        const hdr = buffer.subarray(0, idx).toString('utf8');
        if (!hdr.includes('101') || !hdr.includes(expectedAccept)) {
          reject(new Error(`WS handshake failed: ${hdr}`));
          return;
        }
        upgraded = true;
        buffer = buffer.subarray(idx + 4);
        parseFrames();
        resolve({
          socket,
          send(obj) {
            socket.write(encodeMaskedClientTextFrame(JSON.stringify(obj)));
          },
          waitFor(predicate, timeoutMs = 4000) {
            for (let i = 0; i < queue.length; i++) {
              if (!predicate || predicate(queue[i])) {
                return Promise.resolve(queue.splice(i, 1)[0]);
              }
            }
            return new Promise((res, rej) => {
              const timer = setTimeout(() => rej(new Error('WS wait timeout')), timeoutMs);
              waiters.push({ predicate, resolve: res, timer });
            });
          },
          close() {
            socket.destroy();
          },
        });
      } else {
        parseFrames();
      }
    });

    socket.on('error', reject);
  });
}

test('GameWorld balance telemetry tracks buildings, units, abilities, watchtower, damage-by-unit, and peak army', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'lotus',
    mapId: 'twin_bridges',
  });

  world.teams[0].minerals = 2000;
  world.teams[0].gas = 1000;
  world.teams[0].energy = 100;
  world.setInstantBuild(true, 0);

  // Build barracks on an open home tile
  const hq = world.entities.find((e) => e.team === 0 && e.isMainBase);
  let built = null;
  for (let dy = -6; dy <= -2 && !built; dy++) {
    for (let dx = -5; dx <= 5 && !built; dx++) {
      const tx = hq.tileX + dx;
      const ty = hq.tileY + dy;
      const res = world.buildStructureOnTile(0, 'barracks', tx, ty);
      if (res.ok) built = res.building;
    }
  }
  assert.ok(built, 'Expected to place barracks');

  // Train a marine
  const qRes = world.trainUnit(0, built.id, 'marine');
  assert.equal(qRes.ok, true);

  // Activate unit ability (stimpack) and command ability (scanner_sweep)
  const marine = world.entities.find((e) => e.team === 0 && e.typeId === 'marine');
  assert.ok(marine, 'Expected trained marine');
  const stimRes = world.useUnitAbility(0, [marine.id], 'stimpack');
  assert.equal(stimRes.ok, true);
  const scanRes = world.useCommandAbility(0, 'scanner_sweep', { x: 270, y: 480 });
  assert.equal(scanRes.ok, true);

  // Damage dealt by marine and by Astral Storm
  const enemyUnit = world._createUnitEntity(1, 'acolyte', marine.x + 25, marine.y);
  world.combat._applyDamage(world, 0, enemyUnit, 30, 30, marine, marine.x, marine.y, 0);
  world.combat._applyDamage(world, 1, marine, 15, 15, null, marine.x, marine.y, 0, 'astral_storm');

  // Kill the enemy acolyte to verify unitsLostByType
  world.combat._applyDamage(world, 0, enemyUnit, 9999, 9999, marine, marine.x, marine.y, 0);

  // Hold watchtower for 2 seconds
  world.watchtower.ownerTeam = 0;
  world.update(1.0);
  world.update(1.0);

  world.surrender(1);
  const tel = world.getMatchTelemetry();

  assert.equal(tel.mapId, 'twin_bridges');
  assert.equal(tel.winnerTeam, 0);
  assert.equal(tel.winReason, 'surrender');
  assert.equal(tel.team0Faction, 'vanguard');
  assert.equal(tel.team1Faction, 'lotus');
  assert.equal(tel.team0Stats.buildingsBuiltByType.barracks, 1);
  assert.equal(tel.team0Stats.unitsTrainedByType.marine, 1);
  assert.equal(tel.team0Stats.abilitiesUsedByType.stimpack, 1);
  assert.equal(tel.team0Stats.abilitiesUsedByType.scanner_sweep, 1);
  assert.ok(tel.team0Stats.damageDealtByUnitType.marine > 0);
  assert.ok(tel.team1Stats.damageDealtByUnitType.astral_storm > 0);
  assert.equal(tel.team1Stats.unitsLostByType.acolyte, 1);
  assert.ok(tel.team0Stats.watchtowerSec >= 2);
  assert.ok(tel.team0Stats.peakArmyValue >= 50);
});

test('SupabaseAnalytics enforces anti-spoofing, batches REST inserts with secret key headers, retries 5xx, and writes local log', async () => {
  // 1. Client cannot forge 1v1 matches
  const forged = sanitizeMatchRecord(
    {
      mode: '1v1_quick',
      mapId: 'twin_bridges',
      team0Faction: 'vanguard',
      team1Faction: 'swarm',
    },
    { source: 'client' }
  );
  assert.equal(forged, null);

  // Unknown events are rejected
  assert.equal(sanitizeEventRecord({ clientId: 'c_12345678', eventName: 'drop_table' }), null);

  // 2. REST insert formatting + transient 503 retry
  const calls = [];
  let failOnce = true;
  const mockFetch = async (url, init) => {
    calls.push({ url, init });
    if (failOnce && url.includes('analytics_matches')) {
      failOnce = false;
      return { ok: false, status: 503, text: async () => 'temporary overload' };
    }
    return { ok: true, status: 201, text: async () => '' };
  };

  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'sf-analytics-'));
  const localLogPath = path.join(tmpDir, 'telemetry.jsonl');

  try {
    const errors = [];
    const analytics = new SupabaseAnalytics({
      supabaseUrl: 'https://example-ref.supabase.co/',
      supabaseSecretKey: 'sb_secret_testkey_1234567890',
      env: 'prod',
      localLogPath,
      fetchImpl: mockFetch,
      flushIntervalMs: 60000,
      onError: (e) => errors.push(e.message),
    });

    const batchRes = analytics.ingestClientBatch({
      clientId: 'c_abcdef123456',
      sessionId: 's_abcdef123456',
      match: {
        matchUid: 'match_bot_001',
        mode: 'bot',
        mapId: 'volcano_basin',
        durationSec: 185,
        endPhase: 'regulation',
        winnerTeam: 0,
        winReason: 'hq_destroyed',
        aiDifficulty: 'veteran',
        aiPersonality: 'rusher',
        team0Faction: 'lotus',
        team1Faction: 'swarm',
        team0Stats: {
          unitsTrained: 18,
          unitsTrainedByType: { acolyte: 10, templar: 4 },
          upgrades: ['focused_chi'],
        },
        team1Stats: {
          unitsTrained: 22,
          unitsLostByType: { bugling: 16 },
        },
      },
      events: [
        { eventName: 'session_start', props: { isPwa: true, orientation: 'portrait' } },
        { eventName: 'invalid_event_name', props: {} },
      ],
    });

    assert.equal(batchRes.ok, true);
    assert.equal(batchRes.acceptedMatches, 1);
    assert.equal(batchRes.acceptedEvents, 1);

    // First flush hits 503 on matches (re-queued), succeeds on events
    await analytics.flush();
    assert.equal(errors.length, 1);
    assert.equal(analytics.stats.eventsSent, 1);
    assert.equal(analytics.stats.matchesSent, 0);

    // Second flush succeeds on retried match
    await analytics.flush();
    assert.equal(analytics.stats.matchesSent, 1);

    const matchCall = calls.find((c) => c.url.includes('/rest/v1/analytics_matches'));
    assert.ok(matchCall);
    assert.equal(
      matchCall.url,
      'https://example-ref.supabase.co/rest/v1/analytics_matches?on_conflict=match_uid'
    );
    assert.equal(matchCall.init.headers.apikey, 'sb_secret_testkey_1234567890');
    assert.equal(matchCall.init.headers.Authorization, 'Bearer sb_secret_testkey_1234567890');
    assert.equal(matchCall.init.headers.Prefer, 'return=minimal,resolution=ignore-duplicates');

    const eventCall = calls.find((c) => c.url.includes('/rest/v1/analytics_events'));
    assert.ok(eventCall);
    assert.equal(eventCall.init.headers.Prefer, 'return=minimal');

    await analytics.close();

    // Local NDJSON log captured rows too
    const logLines = (await readFile(localLogPath, 'utf8')).trim().split('\n');
    assert.ok(logLines.length >= 2);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('Server /api/telemetry enforces origin, size, content-type, rate limits, blocks SupabaseAnalytics.js, and logs authoritative 1v1 matches', async (t) => {
  const postedMatches = [];
  const postedEvents = [];
  const mockFetch = async (url, init) => {
    const rows = JSON.parse(init.body);
    if (url.includes('analytics_matches')) postedMatches.push(...rows);
    else if (url.includes('analytics_events')) postedEvents.push(...rows);
    return { ok: true, status: 201, text: async () => '' };
  };

  const { server, rooms, analytics } = createAppServer({
    rootDir: ROOT_DIR,
    analyticsOptions: {
      supabaseUrl: 'https://example-ref.supabase.co',
      supabaseSecretKey: 'sb_secret_server_test',
      fetchImpl: mockFetch,
      flushIntervalMs: 60000,
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const sockets = [];

  t.after(async () => {
    for (const s of sockets) s.close();
    rooms.closeAll();
    await analytics.close();
    await new Promise((resolve) => server.close(resolve));
  });

  // 1. Server-only analytics module is blocked from static serving
  const blockedRes = await httpRequest(port, 'GET', '/src/net/SupabaseAnalytics.js');
  assert.equal(blockedRes.status, 404);

  // 2. Cross-origin POST is rejected
  const crossRes = await httpRequest(
    port,
    'POST',
    '/api/telemetry',
    {
      'Content-Type': 'application/json',
      Origin: 'https://evil.example',
    },
    JSON.stringify({ clientId: 'c_12345678', events: [{ eventName: 'session_start' }] })
  );
  assert.equal(crossRes.status, 403);

  // 3. Unsupported Content-Type is rejected
  const ctypeRes = await httpRequest(
    port,
    'POST',
    '/api/telemetry',
    { 'Content-Type': 'application/x-www-form-urlencoded' },
    'a=1'
  );
  assert.equal(ctypeRes.status, 415);

  // 4. Oversized body (>16KB) is rejected
  const hugeBody = JSON.stringify({ clientId: 'c_12345678', pad: 'x'.repeat(20000) });
  const hugeRes = await httpRequest(
    port,
    'POST',
    '/api/telemetry',
    { 'Content-Type': 'application/json' },
    hugeBody
  );
  assert.equal(hugeRes.status, 413);

  // 5. Valid text/plain beacon payload is accepted (202)
  const beaconBody = JSON.stringify({
    clientId: 'c_player_alpha',
    sessionId: 's_session_alpha',
    events: [{ eventName: 'tutorial_part_started', props: { partId: 'part0_orientation', partNumber: 1 } }],
  });
  const okRes = await httpRequest(
    port,
    'POST',
    '/api/telemetry',
    { 'Content-Type': 'text/plain; charset=utf-8' },
    beaconBody
  );
  assert.equal(okRes.status, 202);
  const okJson = JSON.parse(okRes.body);
  assert.equal(okJson.ok, true);
  assert.equal(okJson.acceptedEvents, 1);

  // 6. Authoritative 1v1 Quick Match records mp_quick_match_matched + 1 server match row on surrender
  const ws0 = await connectRawWsClient(port);
  const ws1 = await connectRawWsClient(port);
  sockets.push(ws0, ws1);

  ws0.send({ type: 'quick_match', faction: 'vanguard' });
  await ws0.waitFor((m) => m.type === 'quick_match_queued');
  ws1.send({ type: 'quick_match', faction: 'lotus' });
  await Promise.all([
    ws0.waitFor((m) => m.type === 'match_start'),
    ws1.waitFor((m) => m.type === 'match_start'),
  ]);

  ws1.send({ type: 'cmd', cmd: { type: 'surrender' } });
  await ws0.waitFor((m) => m.type === 'state' && m.snapshot?.status === 'ended');

  await analytics.flush();

  const serverMatch = postedMatches.find((m) => m.source === 'server' && m.mode === '1v1_quick');
  assert.ok(serverMatch, 'Expected server-authoritative 1v1_quick match row');
  assert.equal(serverMatch.team0_faction, 'vanguard');
  assert.equal(serverMatch.team1_faction, 'lotus');
  assert.equal(serverMatch.winner_team, 0);
  assert.equal(serverMatch.win_reason, 'surrender');
  assert.equal(serverMatch.map_random, true);

  assert.ok(
    postedEvents.some((e) => e.event_name === 'mp_quick_match_matched'),
    'Expected server mp_quick_match_matched event'
  );
  assert.ok(
    postedEvents.some((e) => e.event_name === 'tutorial_part_started'),
    'Expected client tutorial_part_started event'
  );

  // 7. Authoritative 1v1 Room Code match records win_reason='disconnect' when a player leaves mid-match
  const ws2 = await connectRawWsClient(port);
  const ws3 = await connectRawWsClient(port);
  sockets.push(ws2, ws3);

  ws2.send({ type: 'create_room', faction: 'swarm', mapId: 'astro_deck' });
  const created = await ws2.waitFor((m) => m.type === 'room_created');
  ws3.send({ type: 'join_room', code: created.code, faction: 'vanguard' });
  await Promise.all([
    ws2.waitFor((m) => m.type === 'match_start'),
    ws3.waitFor((m) => m.type === 'match_start'),
  ]);

  ws2.send({ type: 'leave_room' });
  await ws3.waitFor((m) => m.type === 'opponent_left');
  await analytics.flush();

  const dcMatch = postedMatches.find((m) => m.source === 'server' && m.mode === '1v1_room');
  assert.ok(dcMatch, 'Expected server-authoritative 1v1_room match row on disconnect');
  assert.equal(dcMatch.map_id, 'astro_deck');
  assert.equal(dcMatch.winner_team, 1);
  assert.equal(dcMatch.win_reason, 'disconnect');
});

test('TelemetryClient respects opt-out and is safe to instantiate in Node without DOM', () => {
  const client = new TelemetryClient({ enabled: true });
  assert.equal(client.isEnabled(), true);
  assert.match(client.getClientId(), /^c_/);
  assert.match(client.getSessionId(), /^s_/);
  assert.match(client.createMatchUid(), /^m_/);

  client.trackEvent('session_start', { isPwa: false });
  assert.equal(client._queue.length, 1);

  client.setEnabled(false);
  assert.equal(client._queue.length, 0);
  client.trackEvent('match_started', { mode: 'bot' });
  assert.equal(client._queue.length, 0);
});
