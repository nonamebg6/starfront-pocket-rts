/**
 * Hybrid Web Audio SoundEngine for Starfront: Pocket Cartoon RTS.
 *
 * 5-bus mixer architecture:
 *   sfxGain + uiGain + alertsGain + musicGain -> DynamicsCompressor -> masterGain -> destination
 *
 * Features:
 *  - Procedural Punchy Arcade Sci-Fi SFX with Vanguard / Swarm / Lotus faction palettes
 *  - Spatial stereo panning from event world X coordinates
 *  - Non-overlapping prioritized Alerts & Stingers queue (100% non-vocal) with music ducking
 *  - Match-phase adaptive music (Lobby / Battle / Overtime / Tiebreaker) with drop-in
 *    .ogg/.mp3 file support + procedural Web Audio fallback
 *  - Clean mobile/background-tab AudioContext suspend & resume
 *  - Gracefully no-ops in non-browser environments (Node.js tests)
 */

import { WORLD_WIDTH } from '../data/constants.js';
import {
  SFX_BY_ID,
  STINGER_MANIFEST,
  fetchAvailableAudioManifest,
  resolveCanonicalKind,
} from './AudioManifest.js';
import { MusicEngine, selectPreferredUrls } from './MusicEngine.js';
import { createSynthResources, playSynthVoice } from './SynthVoices.js';

const MAX_CONCURRENT_VOICES = 16;
const HIGH_PRIORITY_HEADROOM = 4;
const DEFAULT_COOLDOWN_SEC = 0.055;
const MAX_ALERT_QUEUE = 3;

export function computePanFromWorldX(x, worldWidth = WORLD_WIDTH) {
  if (x == null || x === '') return 0;
  const nx = Number(x);
  if (!Number.isFinite(nx) || !Number.isFinite(worldWidth) || worldWidth <= 0) {
    return 0;
  }
  const normalized = (nx / worldWidth) * 2 - 1;
  return Math.max(-0.65, Math.min(0.65, normalized * 0.65));
}

export class SoundEngine {
  constructor() {
    this._muted = false;
    this._masterVolume = 0.8;
    this._musicVolume = 0.6;
    this._sfxVolume = 1.0;
    this._alertsVolume = 1.0;
    this._uiVolume = 1.0;
    this._activeFaction = 'vanguard';
    this._paused = false;
    this._backgroundSuspended = false;

    this._ctx = null;
    this._masterGain = null;
    this._compressor = null;
    this._sfxHighpass = null;
    this._sfxLowpass = null;
    this._sfxGain = null;
    this._uiGain = null;
    this._alertsGain = null;
    this._musicGain = null;
    this._synthRes = null;

    this._music = new MusicEngine();
    this._voiceEndTimes = [];
    this._lastPlayedByKind = new Map();

    // Non-overlapping Alerts & Stingers queue + optional drop-in file buffer cache
    this._alertQueue = [];
    this._alertPlayingUntil = 0;
    this._alertTimer = null;
    this._stingerCache = new Map(); // id -> { status: 'loading' | 'file' | 'procedural', buffer, url }
    this._stingerPromises = new Map();
    this._discoveredStingerFiles = null;
    this._manifestProbeStarted = false;
    this._manifestPromise = null;
  }

  isContextRunning() {
    return Boolean(this._ctx && this._ctx.state === 'running');
  }

  _hasAudioSupport() {
    if (typeof window === 'undefined') return false;
    return Boolean(window.AudioContext || window.webkitAudioContext);
  }

  /**
   * Lazily constructs the Web Audio mixer graph (or accepts an injected AudioContext for testing).
   */
  _ensureContext(injectedCtx = null) {
    if (this._ctx) return this._ctx;

    let ctx = injectedCtx;
    if (!ctx) {
      if (!this._hasAudioSupport()) return null;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      try {
        ctx = new AudioCtx();
      } catch {
        return null;
      }
    }

    try {
      const master = ctx.createGain();
      const sfxGain = ctx.createGain();
      const uiGain = ctx.createGain();
      const alertsGain = ctx.createGain();
      const musicGain = ctx.createGain();

      let mixTarget = master;
      if (typeof ctx.createDynamicsCompressor === 'function') {
        try {
          const comp = ctx.createDynamicsCompressor();
          const now = ctx.currentTime || 0;
          comp.threshold?.setValueAtTime?.(-14, now);
          comp.knee?.setValueAtTime?.(16, now);
          comp.ratio?.setValueAtTime?.(5, now);
          comp.attack?.setValueAtTime?.(0.004, now);
          comp.release?.setValueAtTime?.(0.14, now);
          comp.connect(master);
          this._compressor = comp;
          mixTarget = comp;
        } catch {
          this._compressor = null;
        }
      }

      // Speaker-safety conditioning on SFX bus:
      // 52 Hz high-pass prevents phone/laptop speaker rattle; 6.2 kHz low-pass removes harsh static hiss.
      let sfxOut = sfxGain;
      if (typeof ctx.createBiquadFilter === 'function') {
        const now = ctx.currentTime || 0;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency?.setValueAtTime?.(52, now);
        hp.Q?.setValueAtTime?.(0.7, now);

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency?.setValueAtTime?.(6200, now);
        lp.Q?.setValueAtTime?.(0.65, now);

        sfxGain.connect(hp);
        hp.connect(lp);
        this._sfxHighpass = hp;
        this._sfxLowpass = lp;
        sfxOut = lp;
      }

      // SFX, UI, and Alerts share the punchy compressor; Music runs parallel to masterGain
      // so loud battle bursts never pump the music volume.
      sfxOut.connect(mixTarget);
      uiGain.connect(mixTarget);
      alertsGain.connect(mixTarget);
      musicGain.connect(master);
      master.connect(ctx.destination);

      this._ctx = ctx;
      this._masterGain = master;
      this._sfxGain = sfxGain;
      this._uiGain = uiGain;
      this._alertsGain = alertsGain;
      this._musicGain = musicGain;
      this._synthRes = createSynthResources(ctx);

      this._applyGains();
      this._music.attach(ctx, musicGain, this._synthRes);
      this._music.setPaused(this._paused);
      this._music.setEnabled(!this._muted && this._masterVolume > 0 && this._musicVolume > 0);
      this._discoverAssetsOnce();
      return ctx;
    } catch {
      return null;
    }
  }

  /**
   * Must be called from a user gesture on mobile/desktop browsers to unlock audio.
   */
  unlock() {
    if (this._muted || this._masterVolume <= 0) return false;
    const ctx = this._ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended' && !this._backgroundSuspended && typeof ctx.resume === 'function') {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {});
        }
      } catch {
        // Ignore gesture unlock errors
      }
    }
    return true;
  }

  suspendForBackground() {
    this._backgroundSuspended = true;
    if (this._alertTimer != null) {
      clearTimeout(this._alertTimer);
      this._alertTimer = null;
    }
    this._music.suspendForBackground?.();
    if (!this._ctx || typeof this._ctx.suspend !== 'function') return;
    if (this._ctx.state === 'running') {
      try {
        const p = this._ctx.suspend();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        // Ignore
      }
    }
  }

  resumeFromBackground() {
    this._backgroundSuspended = false;
    if (this._muted || this._masterVolume <= 0) return;
    if (this._ctx && typeof this._ctx.resume === 'function' && this._ctx.state === 'suspended') {
      try {
        const p = this._ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        // Ignore
      }
    }
    this._music.resumeFromBackground?.();
    if (this._alertQueue.length > 0) {
      this._pumpAlertQueue();
    }
  }

  _clampVol(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(1, n));
  }

  _applyGains() {
    if (!this._ctx || !this._masterGain) return;
    const now = this._ctx.currentTime || 0;
    const masterVal = this._muted ? 0 : this._masterVolume * 0.72;
    const setNodeGain = (node, val) => {
      if (!node || !node.gain) return;
      try {
        if (typeof node.gain.setValueAtTime === 'function') {
          node.gain.setValueAtTime(val, now);
        } else {
          node.gain.value = val;
        }
      } catch {
        node.gain.value = val;
      }
    };
    setNodeGain(this._masterGain, masterVal);
    setNodeGain(this._sfxGain, this._sfxVolume);
    setNodeGain(this._uiGain, this._uiVolume);
    setNodeGain(this._alertsGain, this._alertsVolume);
    setNodeGain(this._musicGain, this._musicVolume);
    const audioActive = !this._muted && this._masterVolume > 0;
    this._music.setEnabled(audioActive && this._musicVolume > 0);
    if (!audioActive) {
      if (this._alertTimer != null) {
        clearTimeout(this._alertTimer);
        this._alertTimer = null;
      }
      this._alertQueue.length = 0;
      if (this._ctx.state === 'running' && typeof this._ctx.suspend === 'function') {
        try {
          const p = this._ctx.suspend();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          // Ignore
        }
      }
    } else if (!this._backgroundSuspended && this._ctx.state === 'suspended' && typeof this._ctx.resume === 'function') {
      try {
        const p = this._ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        // Ignore
      }
    }
  }

  setMuted(muted) {
    this._muted = Boolean(muted);
    this._applyGains();
  }

  isMuted() {
    return this._muted;
  }

  setMasterVolume(vol) {
    this._masterVolume = this._clampVol(vol);
    this._applyGains();
  }

  getMasterVolume() {
    return this._masterVolume;
  }

  setMusicVolume(vol) {
    this._musicVolume = this._clampVol(vol);
    this._applyGains();
  }

  getMusicVolume() {
    return this._musicVolume;
  }

  setSfxVolume(vol) {
    this._sfxVolume = this._clampVol(vol);
    this._applyGains();
  }

  getSfxVolume() {
    return this._sfxVolume;
  }

  setAlertsVolume(vol) {
    this._alertsVolume = this._clampVol(vol);
    this._applyGains();
  }

  getAlertsVolume() {
    return this._alertsVolume;
  }

  setUiVolume(vol) {
    this._uiVolume = this._clampVol(vol);
    this._applyGains();
  }

  getUiVolume() {
    return this._uiVolume;
  }

  setActiveFaction(factionId) {
    if (factionId === 'vanguard' || factionId === 'swarm' || factionId === 'lotus') {
      this._activeFaction = factionId;
    }
  }

  getActiveFaction() {
    return this._activeFaction;
  }

  setMusicState(state) {
    this._music.setState(state);
  }

  getMusicState() {
    return this._music.getState();
  }

  getMusicPattern(stateId) {
    return this._music.getPattern(stateId);
  }

  getAllMusicPatterns() {
    return this._music.getAllPatterns();
  }

  setMusicPattern(stateId, pattern) {
    return this._music.setPattern(stateId, pattern);
  }

  resetMusicPattern(stateId = null) {
    this._music.resetPattern(stateId);
  }

  getMusicPlayhead() {
    return this._music.getPlayhead();
  }

  setMusicLoopSection(sectionId = null) {
    this._music.setLoopSection(sectionId);
  }

  jumpMusicToBar(barIndex) {
    this._music.jumpToBar(barIndex);
  }

  previewMusicNote(freq, role = 'motif') {
    const ctx = this._ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') this.unlock();
    return this._music.previewNote(freq, role);
  }

  setPaused(paused) {
    this._paused = Boolean(paused);
    this._music.setPaused(this._paused);
  }

  isPaused() {
    return this._paused;
  }

  computePanFromWorldX(x) {
    return computePanFromWorldX(x, WORLD_WIDTH);
  }

  /**
   * Processes an array of audio events emitted by GameWorld / CombatSystem.
   * Supports string event names and structured `{ kind, x, y, ... }` objects.
   */
  processEvents(audioEvents) {
    if (!Array.isArray(audioEvents) || audioEvents.length === 0) return;
    if (this._muted || this._masterVolume <= 0) return;

    const ctx = this._ensureContext();
    if (!ctx || ctx.state === 'suspended') return;

    for (let i = 0; i < audioEvents.length; i++) {
      const ev = audioEvents[i];
      if (!ev) continue;
      const rawKind = this._extractRawKind(ev);
      const kind = resolveCanonicalKind(rawKind);
      if (!kind) continue;

      const x = typeof ev === 'object' ? ev.x : null;
      const pan = computePanFromWorldX(x, WORLD_WIDTH);
      const urgent = typeof ev === 'object' ? Boolean(ev.urgent) : false;

      if (Object.hasOwn(STINGER_MANIFEST, kind)) {
        if (this._alertsVolume > 0) {
          this._enqueueAlert(kind, pan);
        }
      } else if (kind === 'countdown_tick') {
        if (this._alertsVolume > 0) {
          this._playDirect(kind, 'alerts', { pan: 0, urgent });
        }
      } else if (this._sfxVolume > 0) {
        this._playDirect(kind, 'sfx', { pan, urgent });
      }
    }
  }

  /**
   * Plays an immediate UI / command feedback sound (or routes stingers like match_start).
   */
  playUi(rawKind) {
    if (this._muted || this._masterVolume <= 0) return;
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      this.unlock();
      return;
    }

    const kind = resolveCanonicalKind(rawKind || 'click');
    if (!kind) return;

    if (Object.hasOwn(STINGER_MANIFEST, kind)) {
      if (this._alertsVolume > 0) {
        this._enqueueAlert(kind, 0);
      }
      return;
    }

    if (this._uiVolume <= 0) return;
    this._playDirect(kind, 'ui', { pan: 0 });
  }

  /**
   * Plays an audition/preview sound directly on the requested bus (used by Settings sliders & Soundboard).
   */
  playPreview(bus, rawKind, { pan = 0, bypassCooldown = false, urgent = false } = {}) {
    if (this._muted || this._masterVolume <= 0) return false;
    const ctx = this._ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      this.unlock();
    }

    const kind = resolveCanonicalKind(rawKind);
    if (!kind) return false;

    const targetBus = bus === 'ui' || bus === 'alerts' || bus === 'sfx'
      ? bus
      : SFX_BY_ID[kind]?.bus || 'sfx';

    if (targetBus === 'alerts' && Object.hasOwn(STINGER_MANIFEST, kind)) {
      if (this._alertsVolume <= 0) return false;
      this._enqueueAlert(kind, pan, { bypassCooldown });
      return true;
    }

    if (targetBus === 'sfx' && this._sfxVolume <= 0) return false;
    if (targetBus === 'ui' && this._uiVolume <= 0) return false;
    if (targetBus === 'alerts' && this._alertsVolume <= 0) return false;

    return this._playDirect(kind, targetBus, { pan, bypassCooldown, urgent });
  }

  _extractRawKind(ev) {
    if (typeof ev === 'string') return ev;
    if (typeof ev !== 'object') return null;
    if (ev.projectileType) return `proj_${ev.projectileType}`;
    if (ev.abilityId) return ev.abilityId;
    return ev.kind || ev.type || ev.sound || ev.event || null;
  }

  _canPlayVoice(kind, now, { bypassCooldown = false } = {}) {
    let write = 0;
    for (let i = 0; i < this._voiceEndTimes.length; i++) {
      if (this._voiceEndTimes[i] > now) {
        this._voiceEndTimes[write++] = this._voiceEndTimes[i];
      }
    }
    this._voiceEndTimes.length = write;
    const meta = SFX_BY_ID[kind];
    const priority = meta?.priority ?? 1;
    const cooldown = meta?.cooldownSec ?? DEFAULT_COOLDOWN_SEC;

    if (!bypassCooldown) {
      const last = this._lastPlayedByKind.get(kind);
      if (last !== undefined && now - last < cooldown) {
        return false;
      }
    }

    const limit =
      priority >= 3 ? MAX_CONCURRENT_VOICES + HIGH_PRIORITY_HEADROOM : MAX_CONCURRENT_VOICES;
    if (this._voiceEndTimes.length >= limit) {
      return false;
    }

    return true;
  }

  _reserveVoice(kind, now, durationSec) {
    this._lastPlayedByKind.set(kind, now);
    this._voiceEndTimes.push(now + durationSec);
  }

  _getBusNode(bus) {
    if (bus === 'ui') return this._uiGain || this._masterGain;
    if (bus === 'alerts') return this._alertsGain || this._masterGain;
    return this._sfxGain || this._masterGain;
  }

  _playDirect(kind, bus, { pan = 0, bypassCooldown = false, urgent = false } = {}) {
    const ctx = this._ctx;
    if (!ctx || !this._masterGain) return false;

    const now = ctx.currentTime || 0;
    if (!this._canPlayVoice(kind, now, { bypassCooldown })) {
      return false;
    }

    const meta = SFX_BY_ID[kind];
    const dur = meta?.durationSec ?? 0.2;
    this._reserveVoice(kind, now, dur);

    const busNode = this._getBusNode(bus);
    playSynthVoice(ctx, busNode, this._synthRes, kind, {
      pan,
      factionId: this._activeFaction,
      urgent,
    });
    return true;
  }

  // --- Non-Overlapping Alerts & Stingers Queue (100% Non-Vocal) ---

  _enqueueAlert(kind, pan = 0, { bypassCooldown = false } = {}) {
    const def = STINGER_MANIFEST[kind];
    if (!def || !this._ctx) return;

    const now = this._ctx.currentTime || 0;
    if (!bypassCooldown) {
      const last = this._lastPlayedByKind.get(kind);
      if (last !== undefined && now - last < def.cooldownSec) {
        return;
      }
    }

    // Avoid duplicating the exact same alert already waiting in queue
    if (this._alertQueue.some((item) => item.kind === kind)) {
      return;
    }

    const item = { kind, pan, priority: def.priority, enqueuedAt: now };

    // Match-end stingers (priority 4) clear lower-priority queued chimes immediately
    if (def.priority >= 4) {
      this._alertQueue = this._alertQueue.filter((q) => q.priority >= 4);
      this._alertPlayingUntil = Math.min(this._alertPlayingUntil, now);
    }

    this._alertQueue.push(item);
    this._alertQueue.sort((a, b) => b.priority - a.priority || a.enqueuedAt - b.enqueuedAt);

    if (this._alertQueue.length > MAX_ALERT_QUEUE) {
      this._alertQueue.length = MAX_ALERT_QUEUE;
    }

    this._pumpAlertQueue();
  }

  _pumpAlertQueue() {
    if (!this._ctx || this._alertQueue.length === 0) return;
    if (this._backgroundSuspended || this._ctx.state === 'suspended') return;
    if (this._muted || this._masterVolume <= 0 || this._alertsVolume <= 0) {
      this._alertQueue.length = 0;
      return;
    }

    const now = this._ctx.currentTime || 0;
    if (now < this._alertPlayingUntil) {
      if (this._alertTimer == null && typeof setTimeout === 'function') {
        const waitMs = Math.max(25, Math.ceil((this._alertPlayingUntil - now) * 1000) + 15);
        this._alertTimer = setTimeout(() => {
          this._alertTimer = null;
          this._pumpAlertQueue();
        }, waitMs);
      }
      return;
    }

    // Drop stale low-priority chimes that waited > 2.0s
    while (this._alertQueue.length > 0) {
      const head = this._alertQueue[0];
      if (head.priority <= 1 && now - head.enqueuedAt > 2.0) {
        this._alertQueue.shift();
      } else {
        break;
      }
    }

    const next = this._alertQueue.shift();
    if (!next) return;

    const def = STINGER_MANIFEST[next.kind];
    if (!def) return;

    this._lastPlayedByKind.set(next.kind, now);

    // Trigger optional background preload of drop-in file for future plays
    const cached = this._stingerCache.get(next.kind);
    if (!cached) {
      this._preloadStinger(next.kind);
    }

    let dur = def.durationSec;
    if (cached && cached.status === 'file' && cached.buffer && typeof this._ctx.createBufferSource === 'function') {
      const src = this._ctx.createBufferSource();
      src.buffer = cached.buffer;
      src.connect(this._alertsGain || this._masterGain);
      src.onended = () => {
        try {
          src.disconnect();
        } catch {
          // Ignore
        }
      };
      src.start(now);
      dur = Math.min(3.5, Math.max(0.15, cached.buffer.duration));
    } else {
      playSynthVoice(this._ctx, this._alertsGain || this._masterGain, this._synthRes, next.kind, {
        pan: next.pan,
        factionId: this._activeFaction,
      });
    }

    this._voiceEndTimes.push(now + dur);
    if (def.duckLevel < 0.95) {
      this._music.duck(def.duckLevel, Math.max(0.25, dur * 0.85), 0.42);
    }

    this._alertPlayingUntil = now + dur + 0.08;
    if (this._alertQueue.length > 0 && typeof setTimeout === 'function') {
      const waitMs = Math.max(40, Math.ceil((dur + 0.09) * 1000));
      if (this._alertTimer != null) clearTimeout(this._alertTimer);
      this._alertTimer = setTimeout(() => {
        this._alertTimer = null;
        this._pumpAlertQueue();
      }, waitMs);
    }
  }

  _discoverAssetsOnce() {
    if (this._manifestProbeStarted || typeof window === 'undefined') return;
    this._manifestProbeStarted = true;
    this._manifestPromise = fetchAvailableAudioManifest()
      .then((manifest) => {
        if (!manifest) return null;
        this._discoveredStingerFiles = manifest.stingers;
        this._music.setDiscoveredFiles(manifest.music);
        // Eagerly decode any stinger files that actually exist on disk (zero 404s)
        for (const id of Object.keys(manifest.stingers)) {
          if (Object.hasOwn(STINGER_MANIFEST, id) && manifest.stingers[id]?.length > 0) {
            this._preloadStinger(id);
          }
        }
        return manifest;
      })
      .catch(() => null);
  }

  _preloadStinger(kind) {
    if (!this._ctx || typeof fetch !== 'function') {
      this._stingerCache.set(kind, { status: 'procedural', buffer: null, url: null });
      return Promise.resolve();
    }
    const existing = this._stingerCache.get(kind);
    if (existing && existing.status !== 'loading') return Promise.resolve();
    const inflight = this._stingerPromises.get(kind);
    if (inflight) return inflight;

    const def = STINGER_MANIFEST[kind];
    if (!def) return Promise.resolve();

    this._stingerCache.set(kind, { status: 'loading', buffer: null, url: null });
    const task = (async () => {
      if (this._manifestPromise) {
        await this._manifestPromise;
      }
      const candidateFiles =
        this._discoveredStingerFiles !== null
          ? Array.isArray(this._discoveredStingerFiles[kind])
            ? this._discoveredStingerFiles[kind]
            : []
          : def.files;
      const urls = selectPreferredUrls(candidateFiles);
      for (const url of urls) {
        try {
          const res = await fetch(url, { cache: 'default' });
          if (!res.ok) continue;
          const arr = await res.arrayBuffer();
          if (!arr || arr.byteLength < 64) continue;
          const buffer = await this._ctx.decodeAudioData(arr.slice(0));
          if (buffer && buffer.duration > 0.05) {
            this._stingerCache.set(kind, { status: 'file', buffer, url });
            return;
          }
        } catch {
          // Missing optional file
        }
      }
      this._stingerCache.set(kind, { status: 'procedural', buffer: null, url: null });
    })().finally(() => {
      this._stingerPromises.delete(kind);
    });
    this._stingerPromises.set(kind, task);
    return task;
  }

  /**
   * Resets file caches and re-probes drop-in files (for the local dev soundboard).
   */
  async reloadAssets() {
    this._stingerCache.clear();
    this._manifestProbeStarted = false;
    this._discoveredStingerFiles = null;
    const manifest = await fetchAvailableAudioManifest();
    if (manifest) {
      this._manifestProbeStarted = true;
      this._discoveredStingerFiles = manifest.stingers;
      this._music.setDiscoveredFiles(manifest.music);
      for (const id of Object.keys(manifest.stingers)) {
        if (Object.hasOwn(STINGER_MANIFEST, id) && manifest.stingers[id]?.length > 0) {
          await this._preloadStinger(id);
        }
      }
    }
    this._music.resetCache();
  }

  /**
   * Live snapshot of engine state & file vs. procedural status (used by tools/soundboard.html & tests).
   */
  getDiagnostics() {
    const now = this._ctx?.currentTime || 0;
    this._voiceEndTimes = this._voiceEndTimes.filter((end) => end > now);
    const stingers = {};
    for (const key of Object.keys(STINGER_MANIFEST)) {
      const entry = this._stingerCache.get(key);
      stingers[key] = entry
        ? { status: entry.status, url: entry.url || null }
        : { status: 'procedural', url: null };
    }
    return {
      muted: this._muted,
      paused: this._paused,
      activeFaction: this._activeFaction,
      musicState: this._music.getState(),
      contextState: this._ctx?.state || 'uninitialized',
      activeVoices: this._voiceEndTimes.length,
      alertQueueLength: this._alertQueue.length,
      volumes: {
        master: this._masterVolume,
        music: this._musicVolume,
        sfx: this._sfxVolume,
        alerts: this._alertsVolume,
        ui: this._uiVolume,
      },
      musicTracks: this._music.getTrackStatus(),
      stingers,
    };
  }
}
