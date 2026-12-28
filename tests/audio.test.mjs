import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import {
  MUSIC_MANIFEST,
  SFX_CATALOG,
  STINGER_MANIFEST,
  resolveCanonicalKind,
} from '../src/audio/AudioManifest.js';
import {
  DEFAULT_MUSIC_PATTERNS,
  formatPatternsLiteral,
  freqToNoteName,
  getTrackDurationSec,
  noteNameToFreq,
  nudgeFreqSemitones,
  sanitizeMusicPatterns,
} from '../src/audio/MusicPatterns.js';
import { SoundEngine, computePanFromWorldX } from '../src/audio/SoundEngine.js';
import { MATCH_TIMING, WORLD_WIDTH } from '../src/data/constants.js';
import { GameWorld } from '../src/sim/GameWorld.js';
import { createAppServer } from '../server.mjs';

function createMockAudioContext() {
  const created = { oscillators: 0, bufferSources: 0, panners: [], filters: 0, compressors: 0 };
  const makeParam = (initial = 0) => ({
    value: initial,
    setValueAtTime(v) {
      this.value = v;
    },
    linearRampToValueAtTime(v) {
      this.value = v;
    },
    exponentialRampToValueAtTime(v) {
      this.value = v;
    },
    setValueCurveAtTime(curve) {
      if (curve && curve.length) this.value = curve[curve.length - 1];
    },
    cancelScheduledValues() {},
  });
  const makeNode = (extra = {}) => ({
    connect() {},
    disconnect() {},
    ...extra,
  });

  const ctx = {
    state: 'running',
    currentTime: 10,
    sampleRate: 44100,
    destination: makeNode(),
    created,
    resume() {
      this.state = 'running';
      return Promise.resolve();
    },
    suspend() {
      this.state = 'suspended';
      return Promise.resolve();
    },
    createGain() {
      return makeNode({ gain: makeParam(1) });
    },
    createDynamicsCompressor() {
      created.compressors += 1;
      return makeNode({
        threshold: makeParam(-14),
        knee: makeParam(16),
        ratio: makeParam(5),
        attack: makeParam(0.004),
        release: makeParam(0.14),
      });
    },
    createStereoPanner() {
      const panner = makeNode({ pan: makeParam(0) });
      created.panners.push(panner);
      return panner;
    },
    createBiquadFilter() {
      created.filters += 1;
      return makeNode({
        type: 'lowpass',
        frequency: makeParam(1000),
        Q: makeParam(1),
        gain: makeParam(0),
      });
    },
    createWaveShaper() {
      return makeNode({ curve: null, oversample: 'none' });
    },
    createOscillator() {
      created.oscillators += 1;
      return makeNode({
        type: 'sine',
        frequency: makeParam(440),
        start() {},
        stop() {},
      });
    },
    createBuffer(channels, length, sampleRate) {
      const data = new Float32Array(length);
      return {
        numberOfChannels: channels,
        length,
        sampleRate,
        duration: length / sampleRate,
        getChannelData() {
          return data;
        },
      };
    },
    createBufferSource() {
      created.bufferSources += 1;
      return makeNode({
        buffer: null,
        loop: false,
        playbackRate: makeParam(1),
        start() {},
        stop() {},
      });
    },
  };
  return ctx;
}

function httpRequest(port, method, reqPath, body = null) {
  return new Promise((resolve, reject) => {
    const headers = body != null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {};
    const req = http.request(
      { host: '127.0.0.1', port, method, path: reqPath, headers },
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

function httpGet(port, reqPath) {
  return httpRequest(port, 'GET', reqPath);
}

test('SoundEngine: 5-bus volume controls, clamping, faction, pause, and music state', () => {
  const sfx = new SoundEngine();
  assert.equal(sfx.getMasterVolume(), 0.8);
  assert.equal(sfx.getMusicVolume(), 0.6);
  assert.equal(sfx.getSfxVolume(), 1.0);
  assert.equal(sfx.getAlertsVolume(), 1.0);
  assert.equal(sfx.getUiVolume(), 1.0);
  assert.equal(sfx.getActiveFaction(), 'vanguard');
  assert.equal(sfx.getMusicState(), 'none');
  assert.equal(sfx.isPaused(), false);

  sfx.setMusicVolume(0.45);
  sfx.setAlertsVolume(0.75);
  sfx.setActiveFaction('lotus');
  sfx.setPaused(true);
  sfx.setMusicState('overtime');
  assert.equal(sfx.getMusicVolume(), 0.45);
  assert.equal(sfx.getAlertsVolume(), 0.75);
  assert.equal(sfx.getActiveFaction(), 'lotus');
  assert.equal(sfx.isPaused(), true);
  assert.equal(sfx.getMusicState(), 'overtime');

  // Out-of-range / invalid values clamp safely
  sfx.setMusicVolume(99);
  sfx.setAlertsVolume(-5);
  sfx.setActiveFaction('invalid_faction');
  sfx.setMusicState('bogus');
  assert.equal(sfx.getMusicVolume(), 1);
  assert.equal(sfx.getAlertsVolume(), 0);
  assert.equal(sfx.getActiveFaction(), 'lotus');
  assert.equal(sfx.getMusicState(), 'none');
});

test('AudioManifest: canonical resolution maps aliases and strictly suppresses base-under-attack', () => {
  assert.equal(resolveCanonicalKind('attack_laser'), 'laser');
  assert.equal(resolveCanonicalKind('proj_chi_orb'), 'chi_orb');
  assert.equal(resolveCanonicalKind('glaive_bounce'), 'glaive');
  assert.equal(resolveCanonicalKind('overtime_start'), 'overtime');
  assert.equal(resolveCanonicalKind('tiebreaker_start'), 'tiebreaker');
  assert.equal(resolveCanonicalKind('build_complete'), 'building_complete');

  // No base-under-attack sound anywhere
  assert.equal(resolveCanonicalKind('under_attack'), null);
  assert.equal(resolveCanonicalKind('base_under_attack'), null);
  assert.equal(resolveCanonicalKind('alert'), null);
  assert.equal(resolveCanonicalKind('warning'), null);
  assert.equal(Object.hasOwn(STINGER_MANIFEST, 'under_attack'), false);
  assert.equal(SFX_CATALOG.some((s) => s.id === 'under_attack'), false);

  // Music manifest covers the 3 active match phases (Lobby is quiet space with random flyby/star events)
  assert.deepEqual(Object.keys(MUSIC_MANIFEST).sort(), ['battle', 'overtime', 'tiebreaker']);
});

test('SoundEngine: spatial stereo panning maps world X to [-0.65, +0.65]', () => {
  assert.ok(Math.abs(computePanFromWorldX(0, WORLD_WIDTH) - -0.65) < 1e-6);
  assert.ok(Math.abs(computePanFromWorldX(WORLD_WIDTH / 2, WORLD_WIDTH) - 0) < 1e-6);
  assert.ok(Math.abs(computePanFromWorldX(WORLD_WIDTH, WORLD_WIDTH) - 0.65) < 1e-6);
  assert.equal(computePanFromWorldX(null, WORLD_WIDTH), 0);
  assert.equal(computePanFromWorldX(undefined, WORLD_WIDTH), 0);
  assert.equal(computePanFromWorldX(Number.NaN, WORLD_WIDTH), 0);
  assert.equal(computePanFromWorldX(-500, WORLD_WIDTH), -0.65);
  assert.equal(computePanFromWorldX(9999, WORLD_WIDTH), 0.65);
});

test('SoundEngine: every SFX catalog sound synthesizes cleanly across all 3 factions with compressor & panner', () => {
  const ctx = createMockAudioContext();
  const engine = new SoundEngine();
  engine._ensureContext(ctx);
  assert.equal(ctx.created.compressors, 1, 'Expected DynamicsCompressorNode in SFX/UI/Alerts chain');
  assert.equal(engine._sfxHighpass?.type, 'highpass', 'Expected 52Hz speaker-safety highpass on SFX bus');
  assert.equal(engine._sfxLowpass?.type, 'lowpass', 'Expected 6.2kHz anti-static lowpass on SFX bus');
  assert.equal(engine._music._sfxPocketEq?.type, 'peaking', 'Expected SFX-pocket peaking EQ on Music bus');
  assert.equal(engine._music._highShelfEq?.type, 'highshelf', 'Expected high-shelf roll-off EQ on Music bus');

  for (const faction of ['vanguard', 'swarm', 'lotus']) {
    engine.setActiveFaction(faction);
    for (const item of SFX_CATALOG) {
      ctx.currentTime += 2.0; // advance past any cooldown or alert duration
      const ok = engine.playPreview(item.bus, item.id, { pan: 0.45, bypassCooldown: true });
      assert.equal(ok, true, `Expected ${item.id} (${faction}) to play cleanly`);
    }
  }

  assert.ok(ctx.created.oscillators > 100, 'Expected layered oscillators across catalog');
  assert.ok(ctx.created.panners.length > 20, 'Expected StereoPannerNode usage for panned SFX');

  // Background lifecycle suspend/resume
  engine.suspendForBackground();
  assert.equal(ctx.state, 'suspended');
  engine.resumeFromBackground();
  assert.equal(ctx.state, 'running');

  // Lobby mode uses quiet space ambience (no music sequencer loop) and schedules occasional flyby/star timer
  engine.setMusicState('lobby');
  const music = engine._music;
  assert.equal(music._seqState, 'none', 'Lobby must not run procedural music sequencer');
  assert.equal(music._seqTimer, null, 'Lobby must not start sequencer interval');
  assert.notEqual(music._lobbyAmbientTimer, null, 'Lobby schedules random rocket/star space event timer');
  music.dispose();
  assert.equal(music._lobbyAmbientTimer, null, 'dispose() clears lobby ambient timer cleanly');
});

test('SoundEngine: voice cap reserves high-priority headroom and alert queue serializes by priority', () => {
  const ctx = createMockAudioContext();
  const engine = new SoundEngine();
  engine._ensureContext(ctx);

  // Fill 16 standard voice slots
  for (let i = 0; i < 16; i++) {
    const played = engine.playPreview('sfx', 'laser', { bypassCooldown: true });
    assert.equal(played, true);
  }
  // 17th standard voice is capped
  assert.equal(engine.playPreview('sfx', 'laser', { bypassCooldown: true }), false);
  // High-priority event (yamato, priority 3) uses reserved headroom
  assert.equal(engine.playPreview('sfx', 'yamato', { bypassCooldown: true }), true);

  // Advance clock & test non-overlapping Alerts & Stingers queue prioritization
  ctx.currentTime += 5.0;
  engine.processEvents([
    { kind: 'unit_ready', x: 270, y: 480 },       // starts immediately (prio 1)
    { kind: 'building_complete', x: 270, y: 480 }, // queued (prio 1)
    { kind: 'overtime', x: 270, y: 480 },          // queued & sorted ahead (prio 3)
    { kind: 'upgrade_complete', x: 270, y: 480 },  // queued behind overtime (prio 2)
  ]);
  assert.equal(engine._alertQueue.length, 3);
  assert.equal(engine._alertQueue[0].kind, 'overtime');
  assert.equal(engine._alertQueue[1].kind, 'upgrade_complete');
  assert.equal(engine._alertQueue[2].kind, 'building_complete');

  // Match-end victory stinger (prio 4) preempts & clears lower-priority queued chimes
  engine.processEvents([{ kind: 'victory' }]);
  assert.equal(engine._alertQueue.length, 0);
  if (engine._alertTimer) clearTimeout(engine._alertTimer);
});

test('Simulation audio events: material deaths, Lotus shield break, Medic heal, countdown ticks, and zero under_attack', () => {
  // 1. Material-specific unit & building deaths across all 3 factions
  const worldVL = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'lotus', mapId: 'twin_bridges' });
  worldVL.fog.enabled = false;
  worldVL.serializeForTeam(0);
  worldVL.serializeForTeam(1);

  const tank = worldVL._createUnitEntity(0, 'tank', 200, 400);
  const marine = worldVL._createUnitEntity(0, 'marine', 220, 400);
  const acolyte = worldVL._createUnitEntity(1, 'acolyte', 240, 400);
  const shrine = worldVL.entities.find((e) => e.team === 1 && e.kind === 'building');
  const cc = worldVL.entities.find((e) => e.team === 0 && e.kind === 'building');

  // Verify Lotus shield break emits shield_break and damaging buildings emits NO under_attack
  assert.ok(acolyte.maxShield > 0 && acolyte.shield > 0);
  worldVL.combat._applyDamage(worldVL, 0, acolyte, acolyte.shield + 5, acolyte.shield + 5, marine);
  worldVL.combat._applyDamage(worldVL, 1, cc, 25, 25, acolyte);

  const snap0Shield = worldVL.serializeForTeam(0);
  const snap1Shield = worldVL.serializeForTeam(1);
  assert.ok(snap1Shield.audioEvents.some((e) => e.kind === 'shield_break'), 'Lotus owner hears shield_break');
  assert.ok(snap0Shield.audioEvents.some((e) => e.kind === 'shield_break'), 'Visible attacker hears shield_break');
  assert.equal(
    snap0Shield.audioEvents.some((e) => String(e.kind).includes('under_attack')),
    false,
    'Damaging main base must NOT emit under_attack audio'
  );

  // Trigger unit & building deaths
  worldVL.combat._applyDamage(worldVL, 1, tank, 9999, 9999, acolyte);
  worldVL.combat._applyDamage(worldVL, 1, marine, 9999, 9999, acolyte);
  worldVL.combat._applyDamage(worldVL, 0, acolyte, 9999, 9999, marine);
  worldVL.combat._applyDamage(worldVL, 0, shrine, 9999, 9999, marine);

  const snap0Deaths = worldVL.serializeForTeam(0).audioEvents.map((e) => e.kind);
  const snap1Deaths = worldVL.serializeForTeam(1).audioEvents.map((e) => e.kind);
  assert.ok(snap0Deaths.includes('unit_lost_mech'), `Expected unit_lost_mech, got ${snap0Deaths}`);
  assert.ok(snap0Deaths.includes('unit_lost_bio'), `Expected unit_lost_bio, got ${snap0Deaths}`);
  assert.ok(snap0Deaths.includes('enemy_killed_lotus'), `Expected enemy_killed_lotus, got ${snap0Deaths}`);
  assert.ok(snap0Deaths.includes('building_destroyed_lotus'), `Expected building_destroyed_lotus, got ${snap0Deaths}`);
  assert.ok(snap1Deaths.includes('enemy_killed_mech'), `Expected enemy_killed_mech, got ${snap1Deaths}`);
  assert.ok(snap1Deaths.includes('unit_lost_lotus'), `Expected unit_lost_lotus, got ${snap1Deaths}`);
  assert.ok(snap1Deaths.includes('building_destroyed_lotus'), `Expected building_destroyed_lotus, got ${snap1Deaths}`);

  // 2. Medic heal pulse is emitted and rate-limited, and Swarm hive collapse emits building_destroyed_bio
  const worldHeal = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges', testingMode: true });
  worldHeal.fog.enabled = false;
  worldHeal.serializeForTeam(0);
  worldHeal.serializeForTeam(1);
  const injuredMarine = worldHeal._createUnitEntity(0, 'marine', 250, 700);
  injuredMarine.hp = Math.max(5, Math.floor(injuredMarine.maxHp * 0.4));
  worldHeal._createUnitEntity(0, 'medic', 260, 700);
  for (let i = 0; i < 5; i++) worldHeal.update(0.05);
  const healEvents = worldHeal.serializeForTeam(0).audioEvents.filter((e) => e.kind === 'medic_heal');
  assert.equal(healEvents.length, 1, 'Expected exactly 1 rate-limited medic_heal pulse within 0.25s');

  const hatchery = worldHeal.entities.find((e) => e.team === 1 && e.kind === 'building');
  worldHeal.combat._applyDamage(worldHeal, 0, hatchery, 9999, 9999, injuredMarine);
  const swarmDeathKinds = worldHeal.serializeForTeam(1).audioEvents.map((e) => e.kind);
  assert.ok(swarmDeathKinds.includes('building_destroyed_bio'), `Expected building_destroyed_bio, got ${swarmDeathKinds}`);

  // 3. Countdown ticks fire once per integer second approaching Overtime, urgent on final 3s
  const worldClock = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  worldClock.time = MATCH_TIMING.REGULATION_SEC - 3.4;
  worldClock.serializeForTeam(0);
  for (let i = 0; i < 6; i++) worldClock.update(0.2); // crosses 3s and 2s boundaries
  const ticks = worldClock.serializeForTeam(0).audioEvents.filter((e) => e.kind === 'countdown_tick');
  assert.ok(ticks.length >= 2, `Expected countdown ticks, got ${ticks.length}`);
  assert.equal(ticks.some((t) => t.urgent === true), true, 'Expected urgent flag in final 3 seconds');
});

test('Server: audio MIME types, /api/audio-manifest discovery, and dev soundboard opt-in security', async (t) => {
  // Default production server blocks /tools/soundboard.html
  const { server: prodServer } = createAppServer();
  await new Promise((resolve) => prodServer.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => prodServer.close(resolve)));
  const prodPort = prodServer.address().port;

  const blockedHtml = await httpGet(prodPort, '/tools/soundboard.html');
  const blockedJs = await httpGet(prodPort, '/tools/soundboard.js');
  assert.equal(blockedHtml.status, 404);
  assert.equal(blockedJs.status, 404);

  const prodManifest = await httpGet(prodPort, '/api/audio-manifest');
  assert.equal(prodManifest.status, 200);
  const prodJson = JSON.parse(prodManifest.body);
  assert.equal(prodJson.ok, true);
  assert.equal(typeof prodJson.music, 'object');
  assert.equal(typeof prodJson.stingers, 'object');

  // Dev-enabled server exposes soundboard and discovers drop-in .ogg/.mp3 files with proper MIME types
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'starfront-audio-test-'));
  t.after(() => fs.rm(tmpDir, { recursive: true, force: true }));
  await fs.mkdir(path.join(tmpDir, 'assets', 'audio', 'music'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'assets', 'audio', 'stingers'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, 'tools'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, 'assets', 'audio', 'music', 'lobby.mp3'), Buffer.from('ID3fake'));
  await fs.writeFile(path.join(tmpDir, 'assets', 'audio', 'stingers', 'victory.ogg'), Buffer.from('OggSfake'));
  await fs.writeFile(path.join(tmpDir, 'tools', 'soundboard.html'), '<!doctype html><title>SB</title>');
  await fs.writeFile(path.join(tmpDir, 'tools', 'soundboard.js'), 'export const ok = true;');

  const { server: devServer } = createAppServer({ rootDir: tmpDir, enableDevTools: true });
  await new Promise((resolve) => devServer.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => devServer.close(resolve)));
  const devPort = devServer.address().port;

  const sbHtml = await httpGet(devPort, '/tools/soundboard.html');
  const sbJs = await httpGet(devPort, '/tools/soundboard.js');
  assert.equal(sbHtml.status, 200);
  assert.ok(String(sbHtml.headers['content-type']).includes('text/html'));
  assert.equal(sbJs.status, 200);
  assert.ok(String(sbJs.headers['content-type']).includes('application/javascript'));

  const manifestRes = await httpGet(devPort, '/api/audio-manifest');
  assert.equal(manifestRes.status, 200);
  const manifest = JSON.parse(manifestRes.body);
  assert.deepEqual(manifest.music.lobby, ['/assets/audio/music/lobby.mp3']);
  assert.deepEqual(manifest.stingers.victory, ['/assets/audio/stingers/victory.ogg']);

  const mp3Res = await httpGet(devPort, '/assets/audio/music/lobby.mp3');
  const oggRes = await httpGet(devPort, '/assets/audio/stingers/victory.ogg');
  assert.equal(mp3Res.status, 200);
  assert.equal(mp3Res.headers['content-type'], 'audio/mpeg');
  assert.equal(oggRes.status, 200);
  assert.equal(oggRes.headers['content-type'], 'audio/ogg');

  // Production server rejects POST /api/dev/music-patterns with 405
  const prodPost = await httpRequest(prodPort, 'POST', '/api/dev/music-patterns', JSON.stringify({}));
  assert.equal(prodPost.status, 405);

  // Dev server persists edited overtime note cleanly into MusicPatterns.js
  await fs.mkdir(path.join(tmpDir, 'src', 'audio'), { recursive: true });
  const realMusicPatterns = await fs.readFile(path.resolve('src/audio/MusicPatterns.js'), 'utf8');
  await fs.writeFile(path.join(tmpDir, 'src', 'audio', 'MusicPatterns.js'), realMusicPatterns, 'utf8');

  const edited = sanitizeMusicPatterns(DEFAULT_MUSIC_PATTERNS);
  edited.overtime.motif[4] = 739.99; // F#5 instead of F5
  const devPost = await httpRequest(
    devPort,
    'POST',
    '/api/dev/music-patterns',
    JSON.stringify({ patterns: edited })
  );
  assert.equal(devPost.status, 200);
  const savedSrc = await fs.readFile(path.join(tmpDir, 'src', 'audio', 'MusicPatterns.js'), 'utf8');
  assert.ok(savedSrc.includes('739.99'), 'Expected saved overtime motif note in MusicPatterns.js');
});

test('MusicPatterns & live pattern editing: ~1-min arrangements, note conversion, live overtime edit, and reset', () => {
  assert.equal(freqToNoteName(440), 'A4');
  assert.equal(freqToNoteName(698.46), 'F5');
  assert.equal(freqToNoteName(null), 'REST');
  assert.equal(noteNameToFreq('A4'), 440);
  assert.equal(noteNameToFreq('REST'), null);
  assert.equal(freqToNoteName(nudgeFreqSemitones(698.46, 1)), 'F#5');
  assert.equal(freqToNoteName(nudgeFreqSemitones(698.46, -1)), 'E5');
  assert.ok(formatPatternsLiteral(DEFAULT_MUSIC_PATTERNS).includes('export const DEFAULT_MUSIC_PATTERNS'));

  // Battle & Overtime arrangements are ~1 minute long (55–68s) and reference only valid sections
  const battleDur = getTrackDurationSec(DEFAULT_MUSIC_PATTERNS.battle);
  const overtimeDur = getTrackDurationSec(DEFAULT_MUSIC_PATTERNS.overtime);
  assert.ok(battleDur >= 55 && battleDur <= 68, `Expected ~1m battle track, got ${battleDur.toFixed(1)}s`);
  assert.ok(overtimeDur >= 55 && overtimeDur <= 68, `Expected ~1m overtime track, got ${overtimeDur.toFixed(1)}s`);
  for (const key of ['battle', 'overtime', 'tiebreaker']) {
    const tr = DEFAULT_MUSIC_PATTERNS[key];
    for (const secId of tr.arrangement) {
      assert.ok(Object.hasOwn(tr.sections, secId), `Missing section ${secId} in ${key}`);
    }
  }

  const ctx = createMockAudioContext();
  const engine = new SoundEngine();
  engine._ensureContext(ctx);

  // Verify every section across battle, overtime, and tiebreaker renders cleanly
  const music = engine._music;
  for (const key of ['battle', 'overtime', 'tiebreaker']) {
    const tr = engine.getMusicPattern(key);
    const stepSec = 60 / tr.bpm / 4;
    for (const sec of Object.values(tr.sections)) {
      for (let step = 0; step < 16; step++) {
        music._renderSeqStep(key, sec, step, 0, ctx.currentTime + step * stepSec, stepSec);
      }
    }
  }

  const ot = engine.getMusicPattern('overtime');
  const origNote = ot.motif[4];
  ot.motif[4] = noteNameToFreq('G5');
  assert.equal(engine.setMusicPattern('overtime', ot), true);
  assert.equal(engine.getMusicPattern('overtime').motif[4], noteNameToFreq('G5'));
  assert.equal(engine.getMusicPattern('overtime').sections.B1.motif[4], noteNameToFreq('G5'));
  assert.equal(engine.previewMusicNote(noteNameToFreq('G5'), 'motif'), true);
  assert.equal(engine.previewMusicNote(noteNameToFreq('D4'), 'counter'), true);

  engine.setMusicState('overtime');
  engine.jumpMusicToBar(20);
  assert.equal(engine.getMusicPlayhead().bar, 20);
  engine.setMusicLoopSection('D1');
  engine.setMusicLoopSection(null);
  music.dispose();

  engine.resetMusicPattern('overtime');
  assert.equal(engine.getMusicPattern('overtime').motif[4], origNote);
});

test('Verdant Mutants audio verification: every attack, unit ability, command power, and bio collapse emits and synthesizes cleanly', () => {
  const world = new GameWorld({
    team0Faction: 'swarm',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
    testingMode: true,
  });
  world.fog.enabled = false;
  world.teams[0].minerals = 3000;
  world.teams[0].gas = 1500;
  world.teams[0].energy = 100;
  world.serializeForTeam(0);

  // 1. Trigger Verdant Mutants unit abilities (Root Burrow & Wild Stampede) + command powers (Spore Owl & Wild Overgrowth)
  const boar = world._createUnitEntity(0, 'roach', 200, 720);
  boar.hp = 40;
  assert.equal(world.useUnitAbility(0, [boar.id], 'tunnel_regen').ok, true);

  const behemoth = world._createUnitEntity(0, 'ultralisk', 260, 720);
  assert.equal(world.useUnitAbility(0, [behemoth.id], 'frenzy_roar').ok, true);

  assert.equal(world.useCommandAbility(0, 'watcher_spore', 270, 480).ok, true);
  world.teams[0].energy = 100;
  assert.equal(world.useCommandAbility(0, 'swarm_frenzy').ok, true);

  // 2. Trigger attacks across all 5 Verdant projectile/weapon types (melee, acid, spine, glaive, cleave)
  const target = world._createUnitEntity(1, 'tank', 270, 560);
  target.hp = 5000;
  target.maxHp = 5000;
  const target2 = world._createUnitEntity(1, 'marine', 290, 560);
  target2.hp = 5000;
  target2.maxHp = 5000;

  world._createUnitEntity(0, 'bugling', 260, 560);
  world._createUnitEntity(0, 'roach', 220, 560);
  world._createUnitEntity(0, 'hydralisk', 210, 560);
  world._createUnitEntity(0, 'mutalisk', 230, 560);
  world._createUnitEntity(0, 'ultralisk', 255, 560);

  const emitted = new Set();
  for (let i = 0; i < 30; i++) {
    world.update(0.1);
    const snap = world.serializeForTeam(0);
    for (const ev of snap.audioEvents) {
      emitted.add(resolveCanonicalKind(ev.kind));
    }
  }

  for (const required of ['burrow', 'frenzy_roar', 'watcher_spore', 'swarm_frenzy', 'melee', 'acid', 'spine', 'glaive', 'cleave']) {
    assert.ok(emitted.has(required), `Expected Verdant Mutants audio event "${required}", got: ${[...emitted].join(', ')}`);
  }

  // 3. Verify SoundEngine synthesizes every Verdant Mutants event cleanly with activeFaction = 'swarm'
  const ctx = createMockAudioContext();
  const engine = new SoundEngine();
  engine._ensureContext(ctx);
  engine.setActiveFaction('swarm');

  const verdantSounds = [
    'melee',
    'acid',
    'spine',
    'glaive',
    'cleave',
    'burrow',
    'frenzy_roar',
    'swarm_frenzy',
    'watcher_spore',
    'unit_lost_bio',
    'enemy_killed_bio',
    'building_destroyed_bio',
    'build_start',
    'building_complete',
    'unit_ready',
    'select',
    'move',
    'attack_move',
  ];

  const prevOsc = ctx.created.oscillators;
  const prevBuf = ctx.created.bufferSources;
  for (const kind of verdantSounds) {
    ctx.currentTime += 2.0;
    const item = SFX_CATALOG.find((s) => s.id === kind);
    assert.ok(item, `SFX_CATALOG missing Verdant sound "${kind}"`);
    assert.equal(engine.playPreview(item.bus, kind, { pan: -0.35, bypassCooldown: true }), true);
  }
  assert.ok(ctx.created.oscillators > prevOsc + 15, 'Expected oscillators generated across Verdant Mutants voices');
  assert.ok(ctx.created.bufferSources > prevBuf + 10, 'Expected filtered pink-air buffers across Verdant Mutants voices');
});

test('Audio lifecycle & sanitization regressions: mute suspends context, background stops timers, and MusicPatterns strips newlines/dollar patterns', () => {
  // 1. Mute suspends AudioContext; unlock() while muted returns false and keeps context suspended
  const ctx = createMockAudioContext();
  const engine = new SoundEngine();
  engine._ensureContext(ctx);
  assert.equal(ctx.state, 'running');

  engine.setMuted(true);
  assert.equal(ctx.state, 'suspended', 'Muting SoundEngine must suspend AudioContext');
  assert.equal(engine.unlock(), false, 'unlock() while muted must skip resuming context');
  assert.equal(ctx.state, 'suspended');

  engine.setMuted(false);
  assert.equal(ctx.state, 'running', 'Unmuting SoundEngine must resume AudioContext');

  // 2. Background suspend clears active lobby ambient & battle sequencer timers; resume restores them
  engine.setMusicState('lobby');
  assert.notEqual(engine._music._lobbyAmbientTimer, null);
  engine.suspendForBackground();
  assert.equal(ctx.state, 'suspended');
  assert.equal(engine._music._lobbyAmbientTimer, null, 'Background suspend must clear lobby ambient timer');
  engine.resumeFromBackground();
  assert.equal(ctx.state, 'running');
  assert.notEqual(engine._music._lobbyAmbientTimer, null, 'Background resume must restore lobby ambient timer');

  engine.setMusicState('battle');
  assert.notEqual(engine._music._seqTimer, null);
  engine.suspendForBackground();
  assert.equal(engine._music._seqTimer, null, 'Background suspend must stop procedural sequencer interval');
  engine.resumeFromBackground();
  assert.notEqual(engine._music._seqTimer, null, 'Background resume must restart procedural sequencer interval');
  engine._music.dispose();

  // 3. MusicPatterns strips control chars / line breaks from section labels and preserves $& safely
  const raw = JSON.parse(JSON.stringify(DEFAULT_MUSIC_PATTERNS));
  raw.battle.sections.A1.label = "Drop\nconsole.log('pwn') // $& \u2028\u2029End";
  const sanitized = sanitizeMusicPatterns(raw);
  assert.equal(
    /[\r\n\u2028\u2029]/.test(sanitized.battle.sections.A1.label),
    false,
    'Sanitized section label must not contain newline or line separator characters'
  );
  const literal = formatPatternsLiteral(sanitized);
  assert.equal(literal.includes("\nconsole.log('pwn')"), false, 'Serialized JS literal must not inject code lines');
  assert.equal(literal.includes('$&'), true, 'Dollar replacement sequences in labels must serialize literally');
});
