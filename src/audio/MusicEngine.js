/**
 * Match-Phase Adaptive Music Engine for Starfront.
 *
 * Hybrid playback:
 *  - Checks /assets/audio/music/{lobby,battle,overtime,tiebreaker}.{ogg,mp3}
 *    using lazy fetch() + AudioContext.decodeAudioData() with codec ordering
 *    and session negative-caching (never re-fetches 404s).
 *  - Seamlessly falls back to a cohesive D-minor/D-Dorian procedural Web Audio
 *    sequencer whenever a drop-in track is not present.
 *  - Supports smooth crossfades, Pause low-pass muffling, and temporary ducking
 *    for major non-vocal stingers.
 *
 * Node.js ESM-safe (no top-level DOM/window access).
 */

import { MUSIC_MANIFEST } from './AudioManifest.js';
import {
  DEFAULT_MUSIC_PATTERNS,
  cloneMusicPatterns,
  sanitizeMusicPatterns,
} from './MusicPatterns.js';
import { playSynthVoice } from './SynthVoices.js';

const VALID_STATES = new Set(['none', 'lobby', 'battle', 'overtime', 'tiebreaker']);

function setParam(param, val, time) {
  if (!param) return;
  try {
    if (typeof param.setValueAtTime === 'function') {
      param.setValueAtTime(val, time);
    } else {
      param.value = val;
    }
  } catch {
    param.value = val;
  }
}

function rampLinear(param, val, time) {
  if (!param) return;
  try {
    if (typeof param.linearRampToValueAtTime === 'function') {
      param.linearRampToValueAtTime(val, time);
    } else {
      param.value = val;
    }
  } catch {
    param.value = val;
  }
}

function rampExp(param, val, time) {
  if (!param) return;
  const safe = Math.max(0.0001, val);
  try {
    if (typeof param.exponentialRampToValueAtTime === 'function') {
      param.exponentialRampToValueAtTime(safe, time);
    } else {
      param.value = safe;
    }
  } catch {
    param.value = safe;
  }
}

let _cachedAudioCtor = null;
let _cachedCanOgg = false;

export function selectPreferredUrls(files) {
  if (!Array.isArray(files) || files.length === 0) return [];
  if (typeof Audio === 'undefined') return [...files];

  if (_cachedAudioCtor !== Audio) {
    _cachedAudioCtor = Audio;
    _cachedCanOgg = false;
    try {
      const probe = new Audio();
      _cachedCanOgg = Boolean(
        probe.canPlayType?.('audio/ogg; codecs="vorbis"') ||
          probe.canPlayType?.('audio/ogg; codecs="opus"')
      );
    } catch {
      _cachedCanOgg = false;
    }
  }

  if (_cachedCanOgg) return [...files];
  // Safari / iOS: prioritize .mp3/.m4a ahead of .ogg
  return [...files].sort((a, b) => {
    const aOgg = a.endsWith('.ogg') ? 1 : 0;
    const bOgg = b.endsWith('.ogg') ? 1 : 0;
    return aOgg - bOgg;
  });
}

export class MusicEngine {
  constructor() {
    this._ctx = null;
    this._outputNode = null;       // pre-EQ entry (used by Lobby space flybys/stars)
    this._musicEqEntry = null;     // post-SFX-pocket-EQ entry (used by match music & loops)
    this._sfxPocketEq = null;
    this._highShelfEq = null;
    this._pauseFilter = null;
    this._pauseGain = null;
    this._duckGain = null;
    this._noiseBuffer = null;
    this._synthRes = null;

    this._state = 'none';
    this._paused = false;
    this._enabled = true;

    // File buffer cache: trackId -> { status: 'loading' | 'file' | 'procedural', buffer, url }
    this._trackCache = new Map();
    this._trackPromises = new Map();
    this._discoveredMusicFiles = null; // null = unknown, object = { [trackId]: string[] }
    this._activeFileSource = null;
    this._activeFileGain = null;
    this._activeFileState = null;

    // Quiet lobby space ambience timer (occasional random rocket flyby or falling star)
    this._lobbyAmbientTimer = null;
    this._lastLobbyEventKind = null;

    // Procedural lookahead sequencer state
    this._patterns = cloneMusicPatterns(DEFAULT_MUSIC_PATTERNS);
    this._seqTimer = null;
    this._seqGain = null;
    this._seqNextStepTime = 0;
    this._seqStep = 0;
    this._seqBar = 0;
    this._seqState = 'none';
    this._lastRenderedStep = -1;
    this._lastRenderedBar = 0;
    this._lastRenderedSection = null;
    this._loopSectionId = null; // optional dev-editor single-section loop lock

    this._duckUntil = 0;
  }

  getPattern(stateId) {
    if (!Object.hasOwn(this._patterns, stateId)) return null;
    return cloneMusicPatterns(this._patterns[stateId]);
  }

  getAllPatterns() {
    return cloneMusicPatterns(this._patterns);
  }

  setPattern(stateId, nextPattern) {
    if (!Object.hasOwn(this._patterns, stateId) || !nextPattern || typeof nextPattern !== 'object') {
      return false;
    }
    const sanitized = sanitizeMusicPatterns({ ...this._patterns, [stateId]: nextPattern });
    this._patterns[stateId] = sanitized[stateId];
    return true;
  }

  resetPattern(stateId = null) {
    if (stateId && Object.hasOwn(DEFAULT_MUSIC_PATTERNS, stateId)) {
      this._patterns[stateId] = cloneMusicPatterns(DEFAULT_MUSIC_PATTERNS[stateId]);
    } else {
      this._patterns = cloneMusicPatterns(DEFAULT_MUSIC_PATTERNS);
    }
  }

  setLoopSection(sectionId = null) {
    this._loopSectionId = typeof sectionId === 'string' && sectionId ? sectionId : null;
  }

  jumpToBar(barIndex) {
    const track = this._patterns[this._seqState];
    const totalBars = Array.isArray(track?.arrangement) && track.arrangement.length > 0
      ? track.arrangement.length
      : 1;
    const idx = Number(barIndex);
    if (!Number.isFinite(idx)) return;
    this._seqBar = ((Math.floor(idx) % totalBars) + totalBars) % totalBars;
    this._seqStep = 0;
    this._lastRenderedBar = this._seqBar;
  }

  getPlayhead() {
    return {
      state: this._seqState,
      step: this._lastRenderedStep,
      bar: this._lastRenderedBar,
      sectionId: this._lastRenderedSection,
    };
  }

  /**
   * Plays a single short audition note through the music output bus (for live pattern editing).
   */
  previewNote(freq, role = 'motif') {
    if (!this._ctx || !this._outputNode) return false;
    const hz = Number(freq);
    if (!Number.isFinite(hz) || hz < 24) return false;
    const ctx = this._ctx;
    const t = ctx.currentTime || 0;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = role === 'bass' ? 'sawtooth' : role === 'counter' ? 'sine' : 'triangle';
    setParam(osc.frequency, hz, t);
    const dur = role === 'bass' ? 0.18 : role === 'counter' ? 0.16 : 0.24;
    setParam(gain.gain, 0.0001, t);
    rampLinear(gain.gain, role === 'bass' ? 0.12 : role === 'counter' ? 0.09 : 0.11, t + 0.01);
    rampExp(gain.gain, 0.0001, t + dur);

    let lp = null;
    if (typeof ctx.createBiquadFilter === 'function') {
      lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      setParam(lp.frequency, role === 'bass' ? 720 : role === 'counter' ? 1100 : 1700, t);
      if (role === 'bass') rampExp(lp.frequency, 220, t + dur);
      osc.connect(lp);
      lp.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(this._outputNode);
    osc.onended = () => {
      try { osc.disconnect?.(); } catch {}
      try { lp?.disconnect?.(); } catch {}
      try { gain.disconnect?.(); } catch {}
    };
    osc.start(t);
    osc.stop(t + dur + 0.02);
    return true;
  }

  attach(ctx, musicGainNode, synthResOrNoise = null) {
    if (!ctx || !musicGainNode || this._ctx === ctx) return;
    this._ctx = ctx;
    if (synthResOrNoise && typeof synthResOrNoise === 'object' && 'whiteNoise' in synthResOrNoise) {
      this._synthRes = synthResOrNoise;
      this._noiseBuffer = synthResOrNoise.whiteNoise || null;
    } else {
      this._noiseBuffer = synthResOrNoise || null;
      this._synthRes = { whiteNoise: this._noiseBuffer, pinkNoise: this._noiseBuffer, softClipCurve: null };
    }

    const now = ctx.currentTime || 0;

    // Chain: sources -> pauseFilter -> pauseGain -> duckGain -> musicGainNode
    const duckGain = ctx.createGain();
    setParam(duckGain.gain, 1.0, now);
    duckGain.connect(musicGainNode);

    const pauseGain = ctx.createGain();
    setParam(pauseGain.gain, this._paused ? 0.48 : 1.0, now);
    pauseGain.connect(duckGain);

    let entry = pauseGain;
    if (typeof ctx.createBiquadFilter === 'function') {
      const pauseFilter = ctx.createBiquadFilter();
      pauseFilter.type = 'lowpass';
      setParam(pauseFilter.frequency, this._paused ? 720 : 18500, now);
      setParam(pauseFilter.Q, 0.7, now);
      pauseFilter.connect(pauseGain);
      this._pauseFilter = pauseFilter;
      entry = pauseFilter;
    }

    // Permanent "SFX Pocket" EQ for match music (carves space for weapons/bells/abilities)
    let musicEntry = entry;
    if (typeof ctx.createBiquadFilter === 'function') {
      const highShelf = ctx.createBiquadFilter();
      highShelf.type = 'highshelf';
      setParam(highShelf.frequency, 4200, now);
      setParam(highShelf.gain, -4.0, now);
      highShelf.connect(entry);

      const sfxPocket = ctx.createBiquadFilter();
      sfxPocket.type = 'peaking';
      setParam(sfxPocket.frequency, 1250, now);
      setParam(sfxPocket.Q, 0.9, now);
      setParam(sfxPocket.gain, -4.5, now);
      sfxPocket.connect(highShelf);

      this._highShelfEq = highShelf;
      this._sfxPocketEq = sfxPocket;
      musicEntry = sfxPocket;
    }

    const seqGain = ctx.createGain();
    setParam(seqGain.gain, 0.0001, now);
    seqGain.connect(musicEntry);

    this._outputNode = entry;
    this._musicEqEntry = musicEntry;
    this._pauseGain = pauseGain;
    this._duckGain = duckGain;
    this._seqGain = seqGain;

    if (this._state !== 'none' && this._enabled) {
      this._applyStatePlayback(this._state);
    }
  }

  setEnabled(enabled) {
    const next = Boolean(enabled);
    if (this._enabled === next) return;
    this._enabled = next;
    if (!this._ctx) return;
    if (!next) {
      this._stopPlayback(0.25);
    } else if (this._state !== 'none') {
      this._applyStatePlayback(this._state);
    }
  }

  getState() {
    return this._state;
  }

  setState(nextState) {
    const normalized = VALID_STATES.has(nextState) ? nextState : 'none';
    if (normalized === this._state) return;
    this._state = normalized;
    if (!this._ctx || !this._enabled) return;

    if (normalized === 'none') {
      this._stopPlayback(0.65);
    } else {
      this._applyStatePlayback(normalized);
    }
  }

  setPaused(paused) {
    const next = Boolean(paused);
    if (next === this._paused) return;
    this._paused = next;
    if (!this._ctx) return;

    const now = this._ctx.currentTime || 0;
    const dur = 0.28;
    if (this._pauseFilter) {
      try {
        this._pauseFilter.frequency.cancelScheduledValues?.(now);
      } catch {
        // Ignore mock errors
      }
      setParam(this._pauseFilter.frequency, this._pauseFilter.frequency.value || (next ? 18500 : 720), now);
      rampExp(this._pauseFilter.frequency, next ? 720 : 18500, now + dur);
    }
    if (this._pauseGain) {
      try {
        this._pauseGain.gain.cancelScheduledValues?.(now);
      } catch {
        // Ignore mock errors
      }
      setParam(this._pauseGain.gain, this._pauseGain.gain.value || (next ? 1.0 : 0.48), now);
      rampLinear(this._pauseGain.gain, next ? 0.48 : 1.0, now + dur);
    }
  }

  /**
   * Temporarily ducks music volume during major non-vocal stingers.
   */
  duck(level = 0.35, holdSec = 0.7, releaseSec = 0.45) {
    if (!this._ctx || !this._duckGain) return;
    const now = this._ctx.currentTime || 0;
    const clampedLevel = Math.max(0.08, Math.min(1.0, Number(level) || 0.35));
    const endHold = now + Math.max(0.1, holdSec);
    const endRelease = endHold + Math.max(0.15, releaseSec);

    if (endRelease < this._duckUntil) return;
    this._duckUntil = endRelease;

    const g = this._duckGain.gain;
    try {
      g.cancelScheduledValues?.(now);
    } catch {
      // Ignore
    }
    setParam(g, g.value ?? 1.0, now);
    rampLinear(g, clampedLevel, now + 0.06);
    setParam(g, clampedLevel, endHold);
    rampLinear(g, 1.0, endRelease);
  }

  setDiscoveredFiles(musicMap) {
    this._discoveredMusicFiles = musicMap && typeof musicMap === 'object' ? musicMap : null;
    // Only reload current track if an actual drop-in file was discovered for it
    if (this._ctx && this._enabled && this._state !== 'none') {
      const files = this._discoveredMusicFiles?.[this._state];
      if (Array.isArray(files) && files.length > 0) {
        const cached = this._trackCache.get(this._state);
        if (!cached || cached.status === 'procedural') {
          this._trackCache.delete(this._state);
          this._applyStatePlayback(this._state);
        }
      }
    }
  }

  /**
   * Clears cached missing-file entries (useful in the local dev soundboard after dropping in a new track).
   */
  resetCache() {
    this._trackCache.clear();
    this._trackPromises.clear();
    if (this._ctx && this._enabled && this._state !== 'none') {
      this._applyStatePlayback(this._state);
    }
  }

  suspendForBackground() {
    this._stopLobbyAmbience();
    if (this._seqTimer != null) {
      clearInterval(this._seqTimer);
      this._seqTimer = null;
    }
  }

  resumeFromBackground() {
    if (!this._ctx || !this._enabled || this._state === 'none') return;
    if (this._state === 'lobby') {
      this._startLobbyAmbience();
      return;
    }
    if (this._seqState !== 'none' && this._seqTimer == null && typeof setInterval === 'function') {
      this._seqNextStepTime = (this._ctx.currentTime || 0) + 0.05;
      this._seqTimer = setInterval(() => this._scheduleAhead(), 50);
    }
  }

  getTrackStatus() {
    const status = {};
    for (const key of Object.keys(MUSIC_MANIFEST)) {
      const cached = this._trackCache.get(key);
      status[key] = cached
        ? { status: cached.status, url: cached.url || null }
        : { status: 'procedural', url: null };
    }
    return status;
  }

  async _ensureTrackLoaded(stateId) {
    if (!this._ctx || typeof fetch !== 'function') {
      this._trackCache.set(stateId, { status: 'procedural', buffer: null, url: null });
      return this._trackCache.get(stateId);
    }

    const existing = this._trackCache.get(stateId);
    if (existing && existing.status !== 'loading') {
      return existing;
    }

    const inflight = this._trackPromises.get(stateId);
    if (inflight) return inflight;

    const def = MUSIC_MANIFEST[stateId];
    if (!def) {
      const entry = { status: 'procedural', buffer: null, url: null };
      this._trackCache.set(stateId, entry);
      return entry;
    }

    const loadingEntry = { status: 'loading', buffer: null, url: null };
    this._trackCache.set(stateId, loadingEntry);

    const loadTask = (async () => {
      // If server manifest discovery succeeded, only fetch files actually present on disk (zero 404s)
      const candidateFiles =
        this._discoveredMusicFiles !== null
          ? Array.isArray(this._discoveredMusicFiles[stateId])
            ? this._discoveredMusicFiles[stateId]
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
          if (buffer && buffer.duration > 0.2) {
            const loaded = { status: 'file', buffer, url };
            this._trackCache.set(stateId, loaded);
            return loaded;
          }
        } catch {
          // File missing or unsupported codec: try next candidate
        }
      }

      // If tiebreaker has no dedicated file but overtime has a real file, reuse overtime smoothly
      if (def.fallbackFileTrack) {
        const fb = this._trackCache.get(def.fallbackFileTrack);
        if (fb && fb.status === 'file' && fb.buffer) {
          const reused = { status: 'file', buffer: fb.buffer, url: fb.url, playbackRate: 1.035 };
          this._trackCache.set(stateId, reused);
          return reused;
        }
      }

      const fallback = { status: 'procedural', buffer: null, url: null };
      this._trackCache.set(stateId, fallback);
      return fallback;
    })().finally(() => {
      if (this._trackPromises.get(stateId) === loadTask) {
        this._trackPromises.delete(stateId);
      }
    });

    this._trackPromises.set(stateId, loadTask);
    return loadTask;
  }

  _applyStatePlayback(stateId) {
    if (!this._ctx || !this._outputNode) return;

    // Orbit Lobby has no music loop — quiet deep space with occasional random rocket/star pass-bys
    if (stateId === 'lobby') {
      this._stopFileLoop(0.6);
      this._stopProcedural(0.6);
      this._startLobbyAmbience();
      return;
    }

    this._stopLobbyAmbience();
    const cached = this._trackCache.get(stateId);

    if (cached && cached.status === 'file' && cached.buffer) {
      this._startFileLoop(stateId, cached);
      return;
    }

    // Start procedural immediately so there's zero silence while checking for optional drop-in files
    this._startProcedural(stateId);

    if (!cached) {
      this._ensureTrackLoaded(stateId).then((loaded) => {
        if (
          loaded &&
          loaded.status === 'file' &&
          loaded.buffer &&
          this._state === stateId &&
          this._enabled &&
          this._ctx
        ) {
          this._startFileLoop(stateId, loaded);
        }
      });
    }
  }

  _startLobbyAmbience() {
    if (this._lobbyAmbientTimer != null || typeof setTimeout !== 'function') return;
    const LOBBY_EVENT_POOL = [
      'lobby_rocket_1',
      'lobby_rocket_2',
      'lobby_rocket_3',
      'lobby_rocket_4',
      'lobby_star_1',
      'lobby_star_2',
      'lobby_star_3',
      'lobby_star_4',
    ];
    const scheduleNext = (minMs, maxMs) => {
      const delayMs = Math.round(minMs + Math.random() * (maxMs - minMs));
      this._lobbyAmbientTimer = setTimeout(() => {
        this._lobbyAmbientTimer = null;
        if (this._state !== 'lobby' || !this._enabled || !this._ctx || !this._outputNode) {
          return;
        }
        if (this._ctx.state !== 'suspended' && !this._paused) {
          const choices = LOBBY_EVENT_POOL.filter((k) => k !== this._lastLobbyEventKind);
          const kind = choices[Math.floor(Math.random() * choices.length)] || LOBBY_EVENT_POOL[0];
          this._lastLobbyEventKind = kind;
          playSynthVoice(this._ctx, this._outputNode, this._synthRes, kind, { pan: 0 });
        }
        scheduleNext(8500, 17000);
      }, delayMs);
    };
    // First quiet space event arrives gently after 4–7 seconds, then every 8.5–17 seconds
    scheduleNext(4000, 7000);
  }

  _stopLobbyAmbience() {
    if (this._lobbyAmbientTimer != null) {
      clearTimeout(this._lobbyAmbientTimer);
      this._lobbyAmbientTimer = null;
    }
  }

  _startFileLoop(stateId, entry) {
    if (!this._ctx || !this._outputNode || !entry.buffer) return;
    if (this._activeFileState === stateId && this._activeFileSource) return;

    const now = this._ctx.currentTime || 0;
    const fadeSec = 0.8;

    // Fade out procedural sequencer cleanly
    this._stopProcedural(fadeSec * 0.8);

    // Fade out any previous file source
    this._stopFileLoop(fadeSec);

    const def = MUSIC_MANIFEST[stateId];
    const src = this._ctx.createBufferSource();
    src.buffer = entry.buffer;
    src.loop = def?.loop !== false;
    if (entry.playbackRate && src.playbackRate) {
      setParam(src.playbackRate, entry.playbackRate, now);
    }

    const gain = this._ctx.createGain();
    setParam(gain.gain, 0.0001, now);
    rampLinear(gain.gain, def?.gain ?? 0.85, now + fadeSec);

    src.connect(gain);
    gain.connect(this._musicEqEntry || this._outputNode);
    src.start(now);

    this._activeFileSource = src;
    this._activeFileGain = gain;
    this._activeFileState = stateId;
  }

  _stopFileLoop(fadeSec = 0.5) {
    if (!this._activeFileSource) return;
    const src = this._activeFileSource;
    const gain = this._activeFileGain;
    this._activeFileSource = null;
    this._activeFileGain = null;
    this._activeFileState = null;

    if (!this._ctx) return;
    const now = this._ctx.currentTime || 0;
    if (gain) {
      try {
        gain.gain.cancelScheduledValues?.(now);
      } catch {
        // Ignore
      }
      setParam(gain.gain, gain.gain.value ?? 0.5, now);
      rampLinear(gain.gain, 0.0001, now + fadeSec);
    }
    src.onended = () => {
      try { src.disconnect?.(); } catch {}
      try { gain?.disconnect?.(); } catch {}
    };
    try {
      src.stop(now + fadeSec + 0.04);
    } catch {
      // Already stopped
      try { src.disconnect?.(); } catch {}
      try { gain?.disconnect?.(); } catch {}
    }
  }

  _startProcedural(stateId) {
    if (!this._ctx || !this._seqGain) return;
    const now = this._ctx.currentTime || 0;
    this._stopFileLoop(0.6);

    const prev = this._seqState;
    this._seqState = stateId;
    if (prev !== stateId) {
      this._seqStep = 0;
      this._seqBar = 0;
      this._seqNextStepTime = Math.max(now + 0.04, this._seqNextStepTime);
    }

    const def = MUSIC_MANIFEST[stateId];
    const targetGain = (def?.gain ?? 0.85) * 0.42;
    try {
      this._seqGain.gain.cancelScheduledValues?.(now);
    } catch {
      // Ignore
    }
    setParam(this._seqGain.gain, Math.max(0.0001, this._seqGain.gain.value || 0.0001), now);
    rampLinear(this._seqGain.gain, targetGain, now + 0.75);

    if (this._seqTimer == null && typeof setInterval === 'function') {
      this._seqNextStepTime = now + 0.05;
      this._seqTimer = setInterval(() => this._scheduleAhead(), 50);
    }
  }

  _stopProcedural(fadeSec = 0.5) {
    this._seqState = 'none';
    if (this._seqTimer != null) {
      clearInterval(this._seqTimer);
      this._seqTimer = null;
    }
    if (this._ctx && this._seqGain) {
      const now = this._ctx.currentTime || 0;
      try {
        this._seqGain.gain.cancelScheduledValues?.(now);
      } catch {
        // Ignore
      }
      setParam(this._seqGain.gain, this._seqGain.gain.value ?? 0.2, now);
      rampLinear(this._seqGain.gain, 0.0001, now + fadeSec);
    }
  }

  _stopPlayback(fadeSec = 0.5) {
    this._stopLobbyAmbience();
    this._stopFileLoop(fadeSec);
    this._stopProcedural(fadeSec);
  }

  _scheduleAhead() {
    if (!this._ctx || !this._seqGain || this._seqState === 'none' || !this._enabled) return;
    if (this._ctx.state === 'suspended') {
      this._seqNextStepTime = (this._ctx.currentTime || 0) + 0.06;
      return;
    }

    const track = this._patterns[this._seqState];
    if (!track) return;

    const now = this._ctx.currentTime || 0;
    if (this._seqNextStepTime < now - 0.25) {
      // Catch up cleanly after tab sleep without bursting queued notes
      this._seqNextStepTime = now + 0.05;
    }

    const totalBars =
      Array.isArray(track.arrangement) && track.arrangement.length > 0 ? track.arrangement.length : 1;
    const stepSec = 60 / track.bpm / 4; // 16th-note step
    const horizon = now + 0.14;

    let guard = 0;
    while (this._seqNextStepTime < horizon && guard < 8) {
      const barIdx = this._seqBar % totalBars;
      const sectionId =
        this._loopSectionId && track.sections && Object.hasOwn(track.sections, this._loopSectionId)
          ? this._loopSectionId
          : track.arrangement?.[barIdx] || track.primarySection || null;
      const sectionPat = (sectionId && track.sections?.[sectionId]) || track;

      this._lastRenderedStep = this._seqStep;
      this._lastRenderedBar = barIdx;
      this._lastRenderedSection = sectionId;
      this._renderSeqStep(this._seqState, sectionPat, this._seqStep, barIdx, this._seqNextStepTime, stepSec);

      this._seqNextStepTime += stepSec;
      this._seqStep = (this._seqStep + 1) % 16;
      if (this._seqStep === 0) {
        this._seqBar = (barIdx + 1) % totalBars;
      }
      guard++;
    }
  }

  _renderSeqStep(state, pat, step, bar, t, stepSec) {
    const ctx = this._ctx;
    const out = this._seqGain;

    // 1. Subtle warm sub-pad cushion on bar downbeat (only on sections with explicit padRoot)
    if (step === 0 && Number.isFinite(pat.padRoot) && pat.padRoot >= 40) {
      const padDur = stepSec * 15.4;
      const freqs = [pat.padRoot, pat.padRoot * 1.498]; // warm root + fifth
      for (let i = 0; i < freqs.length; i++) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        setParam(osc.frequency, freqs[i], t);
        const peak = i === 0 ? 0.04 : 0.024;
        setParam(gain.gain, 0, t);
        rampLinear(gain.gain, peak, t + Math.min(0.45, padDur * 0.25));
        rampLinear(gain.gain, peak * 0.72, t + padDur * 0.75);
        rampLinear(gain.gain, 0, t + padDur);
        osc.connect(gain);
        gain.connect(out);
        osc.onended = () => {
          try { osc.disconnect?.(); } catch {}
          try { gain.disconnect?.(); } catch {}
        };
        osc.start(t);
        osc.stop(t + padDur + 0.03);
      }
    }

    // 2. Driving synth bass (click-free 0->peak->0 envelope & smooth low-Q filter)
    const bassFreq = pat.bass?.[step];
    if (bassFreq) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      setParam(osc.frequency, bassFreq, t);

      const dur = stepSec * (state === 'battle' ? 1.3 : 0.8);
      const peak = state === 'battle' ? 0.14 : 0.15;
      setParam(gain.gain, 0, t);
      rampLinear(gain.gain, peak, t + 0.01);
      rampExp(gain.gain, 0.0005, t + dur);
      rampLinear(gain.gain, 0, t + dur + 0.012);

      let lp = null;
      if (typeof ctx.createBiquadFilter === 'function') {
        lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        setParam(lp.frequency, state === 'tiebreaker' ? 840 : state === 'overtime' ? 680 : 540, t);
        rampExp(lp.frequency, 210, t + dur);
        setParam(lp.Q, 0.9, t);
        osc.connect(lp);
        lp.connect(gain);
      } else {
        osc.connect(gain);
      }

      gain.connect(out);
      osc.onended = () => {
        try { osc.disconnect?.(); } catch {}
        try { lp?.disconnect?.(); } catch {}
        try { gain.disconnect?.(); } catch {}
      };
      osc.start(t);
      osc.stop(t + dur + 0.022);
    }

    // 3. Muted warm counter-arp / chord pluck (click-free 0->peak->0)
    const counterFreq = pat.counter?.[step];
    if (counterFreq) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      setParam(osc.frequency, counterFreq, t);
      const dur = stepSec * 1.45;
      setParam(gain.gain, 0, t);
      rampLinear(gain.gain, 0.046, t + 0.01);
      rampExp(gain.gain, 0.0005, t + dur);
      rampLinear(gain.gain, 0, t + dur + 0.012);

      let lp = null;
      if (typeof ctx.createBiquadFilter === 'function') {
        lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        setParam(lp.frequency, 1100, t);
        setParam(lp.Q, 0.7, t);
        osc.connect(lp);
        lp.connect(gain);
      } else {
        osc.connect(gain);
      }

      gain.connect(out);
      osc.onended = () => {
        try { osc.disconnect?.(); } catch {}
        try { lp?.disconnect?.(); } catch {}
        try { gain.disconnect?.(); } catch {}
      };
      osc.start(t);
      osc.stop(t + dur + 0.022);
    }

    // 4. Clean electronic kick pulse (smooth 7ms attack, zero-crossing release — no pop!)
    if (pat.kickSteps?.[step]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      setParam(osc.frequency, 108, t);
      rampExp(osc.frequency, 48, t + 0.085);
      setParam(gain.gain, 0, t);
      rampLinear(gain.gain, state === 'battle' ? 0.19 : 0.21, t + 0.007);
      rampExp(gain.gain, 0.0005, t + 0.105);
      rampLinear(gain.gain, 0, t + 0.12);
      osc.connect(gain);
      gain.connect(out);
      osc.onended = () => {
        try { osc.disconnect?.(); } catch {}
        try { gain.disconnect?.(); } catch {}
      };
      osc.start(t);
      osc.stop(t + 0.13);
    }

    // 5. Smooth crisp electronic snare snap (pure filtered pink-noise brush — zero bubble pop!)
    if (pat.snareSteps?.[step]) {
      const snareBuf = this._synthRes?.pinkNoise || this._noiseBuffer;
      if (snareBuf && typeof ctx.createBufferSource === 'function') {
        const src = ctx.createBufferSource();
        src.buffer = snareBuf;
        src.loop = true;
        const sGain = ctx.createGain();
        setParam(sGain.gain, 0, t);
        rampLinear(sGain.gain, 0.075, t + 0.005);
        rampExp(sGain.gain, 0.0005, t + 0.068);
        rampLinear(sGain.gain, 0, t + 0.082);
        let bp = null;
        if (typeof ctx.createBiquadFilter === 'function') {
          bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          setParam(bp.frequency, 1480, t);
          rampExp(bp.frequency, 780, t + 0.07);
          setParam(bp.Q, 1.5, t);
          src.connect(bp);
          bp.connect(sGain);
        } else {
          src.connect(sGain);
        }
        sGain.connect(out);
        src.onended = () => {
          try { src.disconnect?.(); } catch {}
          try { bp?.disconnect?.(); } catch {}
          try { sGain.disconnect?.(); } catch {}
        };
        const maxOff = Math.max(0, (snareBuf.duration || 0.8) - 0.12);
        src.start(t, Math.random() * maxOff, 0.092);
      }
    }

    // 6. Soft smooth hi-hat tick (warm pink noise, 4ms ramp & zero-crossing stop — zero click!)
    const hatBuf = this._synthRes?.pinkNoise || this._noiseBuffer;
    if (pat.hatSteps?.[step] && hatBuf && typeof ctx.createBufferSource === 'function') {
      const src = ctx.createBufferSource();
      src.buffer = hatBuf;
      src.loop = true;
      const gain = ctx.createGain();
      setParam(gain.gain, 0, t);
      rampLinear(
        gain.gain,
        state === 'tiebreaker' ? 0.036 : state === 'overtime' ? 0.028 : 0.025,
        t + 0.004
      );
      rampExp(gain.gain, 0.0005, t + 0.026);
      rampLinear(gain.gain, 0, t + 0.036);
      let bp = null;
      if (typeof ctx.createBiquadFilter === 'function') {
        bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        setParam(bp.frequency, 5200, t);
        setParam(bp.Q, 1.4, t);
        src.connect(bp);
        bp.connect(gain);
      } else {
        src.connect(gain);
      }
      gain.connect(out);
      src.onended = () => {
        try { src.disconnect?.(); } catch {}
        try { bp?.disconnect?.(); } catch {}
        try { gain.disconnect?.(); } catch {}
      };
      const maxOff = Math.max(0, (hatBuf.duration || 0.8) - 0.1);
      src.start(t, Math.random() * maxOff, 0.044);
    }

    // 7. Warm-filtered rhythmic lead motif (click-free 0->peak->0)
    const motifFreq = pat.motif?.[step];
    if (motifFreq) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      setParam(osc.frequency, motifFreq, t);
      const dur = stepSec * 1.9;
      setParam(gain.gain, 0, t);
      rampLinear(gain.gain, state === 'battle' ? 0.068 : 0.076, t + 0.012);
      rampExp(gain.gain, 0.0005, t + dur);
      rampLinear(gain.gain, 0, t + dur + 0.014);

      let lp = null;
      if (typeof ctx.createBiquadFilter === 'function') {
        lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        setParam(lp.frequency, 1650, t);
        setParam(lp.Q, 0.8, t);
        osc.connect(lp);
        lp.connect(gain);
      } else {
        osc.connect(gain);
      }

      gain.connect(out);
      osc.onended = () => {
        try { osc.disconnect?.(); } catch {}
        try { lp?.disconnect?.(); } catch {}
        try { gain.disconnect?.(); } catch {}
      };
      osc.start(t);
      osc.stop(t + dur + 0.024);
    }
  }

  dispose() {
    this._stopPlayback(0.05);
  }
}
