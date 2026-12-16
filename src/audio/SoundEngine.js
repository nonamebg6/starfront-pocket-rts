/**
 * Procedural WebAudio synthesizer tuned for 2000s Saturday-morning kids TV
 * cartoon sci-fi SFX. Zero external audio assets; gracefully no-ops in
 * non-browser environments (e.g., Node.js tests).
 */

const MAX_CONCURRENT_VOICES = 10;
const DEFAULT_COOLDOWN_SEC = 0.055;

const HIGH_PRIORITY_KINDS = new Set([
  'victory',
  'win',
  'defeat',
  'lose',
  'overtime',
  'sudden_death',
  'tiebreaker',
  'match_start',
  'launch',
  'yamato',
  'scanner_sweep',
  'watcher_spore',
]);

export class SoundEngine {
  constructor() {
    this._muted = false;
    this._masterVolume = 0.8;
    this._sfxVolume = 1.0;
    this._uiVolume = 1.0;
    this._ctx = null;
    this._masterGain = null;
    this._sfxGain = null;
    this._uiGain = null;
    this._outGain = null;
    this._noiseBuffer = null;
    this._voiceEndTimes = [];
    this._lastPlayedByKind = new Map();
  }

  /**
   * Returns true if WebAudio is supported in the current runtime.
   */
  _hasAudioSupport() {
    if (typeof window === 'undefined') return false;
    return Boolean(window.AudioContext || window.webkitAudioContext);
  }

  /**
   * Lazily creates the AudioContext, master gain, and reusable noise buffer.
   */
  _ensureContext() {
    if (this._ctx) return this._ctx;
    if (!this._hasAudioSupport()) return null;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    try {
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      const sfxGain = ctx.createGain();
      const uiGain = ctx.createGain();
      sfxGain.connect(master);
      uiGain.connect(master);
      master.connect(ctx.destination);

      this._ctx = ctx;
      this._masterGain = master;
      this._sfxGain = sfxGain;
      this._uiGain = uiGain;
      this._outGain = sfxGain;
      this._applyGains();
      this._noiseBuffer = this._createNoiseBuffer(ctx);
      return ctx;
    } catch {
      return null;
    }
  }

  _createNoiseBuffer(ctx) {
    const length = Math.floor(ctx.sampleRate * 0.6);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  /**
   * Must be called from a user gesture on mobile/desktop browsers to unlock audio.
   */
  unlock() {
    const ctx = this._ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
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

  _clampVol(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(1, n));
  }

  _applyGains() {
    if (!this._ctx || !this._masterGain) return;
    const masterVal = this._muted ? 0 : this._masterVolume * 0.525;
    const setNodeGain = (node, val) => {
      if (!node) return;
      try {
        node.gain.setValueAtTime(val, this._ctx.currentTime);
      } catch {
        node.gain.value = val;
      }
    };
    setNodeGain(this._masterGain, masterVal);
    setNodeGain(this._sfxGain, this._sfxVolume);
    setNodeGain(this._uiGain, this._uiVolume);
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

  setSfxVolume(vol) {
    this._sfxVolume = this._clampVol(vol);
    this._applyGains();
  }

  getSfxVolume() {
    return this._sfxVolume;
  }

  setUiVolume(vol) {
    this._uiVolume = this._clampVol(vol);
    this._applyGains();
  }

  getUiVolume() {
    return this._uiVolume;
  }

  /**
   * Processes an array of audio events emitted by GameWorld / CombatSystem.
   * Supports both string event names and structured event objects.
   */
  processEvents(audioEvents) {
    if (!Array.isArray(audioEvents) || audioEvents.length === 0) return;
    if (this._muted || this._masterVolume <= 0 || this._sfxVolume <= 0) return;

    const ctx = this._ensureContext();
    if (!ctx || ctx.state === 'suspended') return;

    for (let i = 0; i < audioEvents.length; i++) {
      const ev = audioEvents[i];
      if (!ev) continue;
      const kind = this._resolveEventKind(ev);
      if (kind) {
        this._trigger(kind, 'sfx');
      }
    }
  }

  /**
   * Plays an immediate UI / command feedback sound.
   */
  playUi(kind) {
    if (this._muted || this._masterVolume <= 0 || this._uiVolume <= 0) return;
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      this.unlock();
      return;
    }
    this._trigger(String(kind || 'click'), 'ui');
  }

  _resolveEventKind(ev) {
    if (typeof ev === 'string') return ev;
    if (typeof ev !== 'object') return null;

    if (ev.projectileType) {
      return `proj_${ev.projectileType}`;
    }
    if (ev.abilityId) {
      return ev.abilityId;
    }
    return ev.type || ev.kind || ev.sound || ev.event || null;
  }

  _canPlayVoice(kind, now) {
    // Prune expired voices
    this._voiceEndTimes = this._voiceEndTimes.filter((end) => end > now);
    const isPriority = HIGH_PRIORITY_KINDS.has(kind);

    if (!isPriority) {
      const last = this._lastPlayedByKind.get(kind);
      if (last !== undefined && now - last < DEFAULT_COOLDOWN_SEC) {
        return false;
      }
      if (this._voiceEndTimes.length >= MAX_CONCURRENT_VOICES) {
        return false;
      }
    } else if (this._voiceEndTimes.length >= MAX_CONCURRENT_VOICES + 2) {
      return false;
    }

    return true;
  }

  _reserveVoice(kind, now, durationSec) {
    this._lastPlayedByKind.set(kind, now);
    this._voiceEndTimes.push(now + durationSec);
  }

  _trigger(rawKind, channel = 'sfx') {
    const ctx = this._ctx;
    if (!ctx || !this._masterGain) return;
    this._outGain =
      channel === 'ui'
        ? this._uiGain || this._masterGain
        : this._sfxGain || this._masterGain;

    const kind = String(rawKind).toLowerCase();
    const now = ctx.currentTime;

    if (!this._canPlayVoice(kind, now)) return;

    switch (kind) {
      // --- Cartoon Laser / Energy Pew-Pews ---
      case 'attack_laser':
      case 'attack_pulse':
      case 'attack_plasma':
      case 'proj_laser':
      case 'proj_pulse':
      case 'proj_plasma':
      case 'laser':
      case 'pulse':
      case 'plasma':
      case 'shoot_laser':
        this._reserveVoice(kind, now, 0.14);
        this._playLaserPew(ctx, now, kind.includes('plasma') ? 0.85 : 1.0);
        break;

      // --- Chunky Cartoon Cannon / Artillery / Missile Booms ---
      case 'attack_shell':
      case 'attack_artillery':
      case 'attack_missile':
      case 'proj_shell':
      case 'proj_artillery':
      case 'proj_missile':
      case 'shell':
      case 'artillery':
      case 'missile':
      case 'cannon':
      case 'explosion':
      case 'boom':
      case 'unit_death_mech':
      case 'building_destroyed':
        this._reserveVoice(kind, now, 0.28);
        this._playCartoonBoom(
          ctx,
          now,
          kind.includes('artillery') || kind.includes('building') ? 1.2 : 0.9
        );
        break;

      case 'yamato':
        this._reserveVoice(kind, now, 0.48);
        this._playYamatoBlast(ctx, now);
        break;

      // --- Lotus Covenant Chi & Astral Attacks ---
      case 'attack_chi_strike':
      case 'attack_chi_orb':
      case 'attack_chi_wave':
      case 'attack_astral_beam':
      case 'proj_chi_strike':
      case 'proj_chi_orb':
      case 'proj_chi_wave':
      case 'proj_astral_beam':
      case 'chi_strike':
      case 'chi_orb':
      case 'chi_wave':
      case 'astral_beam':
        this._reserveVoice(kind, now, 0.16);
        this._playCartoonChime(
          ctx,
          now,
          kind.includes('wave') || kind.includes('beam') ? [587.33, 880] : [783.99, 1046.5],
          0.05,
          0.11,
          'sine'
        );
        break;

      case 'chi_blink':
        this._reserveVoice(kind, now, 0.22);
        this._playSlideTone(ctx, now, 620, 1280, 0.15, 'sine', 0.22);
        break;

      case 'warp_in':
        this._reserveVoice(kind, now, 0.28);
        this._playCartoonChime(ctx, now, [523.25, 659.25, 1046.5], 0.06, 0.14, 'sine');
        break;

      case 'astral_storm':
        this._reserveVoice(kind, now, 0.45);
        this._playYamatoBlast(ctx, now);
        break;

      case 'chrono_meditation':
        this._reserveVoice(kind, now, 0.34);
        this._playCartoonChime(ctx, now, [440, 659.25, 880, 1174.66], 0.06, 0.16, 'triangle');
        break;

      case 'third_eye':
        this._reserveVoice(kind, now, 0.38);
        this._playRadarPing(ctx, now);
        break;

      // --- Bouncy Bio-Slime Pops & Swarm Attacks ---
      case 'attack_acid':
      case 'attack_spine':
      case 'attack_glaive':
      case 'attack_melee':
      case 'attack_cleave':
      case 'proj_acid':
      case 'proj_spine':
      case 'proj_glaive':
      case 'proj_melee':
      case 'proj_cleave':
      case 'acid':
      case 'spine':
      case 'glaive':
      case 'melee':
      case 'cleave':
      case 'bio_pop':
      case 'slime':
      case 'unit_death_bio':
      case 'unit_lost':
      case 'enemy_killed':
        this._reserveVoice(kind, now, 0.16);
        this._playBioPop(
          ctx,
          now,
          kind.includes('cleave') || kind === 'unit_lost' ? 0.72 : 1.05
        );
        break;

      // --- Medic Heal Beam ---
      case 'heal':
      case 'medic_heal':
        this._reserveVoice(kind, now, 0.18);
        this._playHealSparkle(ctx, now);
        break;

      // --- Construction & Production Pop-ins ---
      case 'build_start':
      case 'construct':
      case 'place':
      case 'confirm':
        this._reserveVoice(kind, now, 0.2);
        this._playSpringPop(ctx, now);
        break;

      case 'building_complete':
      case 'build_complete':
      case 'building_ready':
      case 'train_complete':
      case 'unit_ready':
        this._reserveVoice(kind, now, 0.28);
        this._playCartoonChime(ctx, now, [523.25, 783.99], 0.08, 0.15, 'triangle');
        break;

      case 'upgrade_complete':
      case 'research_complete':
        this._reserveVoice(kind, now, 0.36);
        this._playCartoonChime(
          ctx,
          now,
          [440, 554.37, 659.25, 880],
          0.07,
          0.14,
          'triangle'
        );
        break;

      case 'salvage':
      case 'cancel':
      case 'ui_cancel':
        this._reserveVoice(kind, now, 0.16);
        this._playSlideTone(ctx, now, 480, 180, 0.14, 'triangle', 0.22);
        break;

      // --- Radar / Scanner / Watchtower ---
      case 'scanner_sweep':
      case 'scan':
      case 'radar':
      case 'ping':
      case 'watchtower':
      case 'watchtower_captured':
        this._reserveVoice(kind, now, 0.45);
        this._playRadarPing(ctx, now);
        break;

      case 'watcher_spore':
        this._reserveVoice(kind, now, 0.35);
        this._playWatcherSpore(ctx, now);
        break;

      // --- Abilities ---
      case 'stimpack':
      case 'frenzy_roar':
      case 'swarm_frenzy':
        this._reserveVoice(kind, now, 0.26);
        this._playPowerUpWhoosh(ctx, now);
        break;

      case 'siege_toggle':
      case 'siege':
        this._reserveVoice(kind, now, 0.22);
        this._playSiegeClunk(ctx, now);
        break;

      case 'tunnel_regen':
      case 'burrow':
        this._reserveVoice(kind, now, 0.24);
        this._playBioPop(ctx, now, 0.65);
        break;

      case 'mule_drop':
        this._reserveVoice(kind, now, 0.3);
        this._playCartoonChime(ctx, now, [392, 587.33, 783.99], 0.07, 0.16, 'square');
        break;

      // --- Match State / Alerts ---
      case 'alert':
      case 'under_attack':
      case 'warning':
        this._reserveVoice(kind, now, 0.26);
        this._playCartoonChime(ctx, now, [660, 520], 0.09, 0.14, 'square');
        break;

      case 'overtime':
      case 'overtime_start':
      case 'sudden_death':
      case 'tiebreaker':
      case 'tiebreaker_start':
        this._reserveVoice(kind, now, 0.65);
        this._playOvertimeSiren(ctx, now);
        break;

      case 'victory':
      case 'win':
        this._reserveVoice(kind, now, 0.8);
        this._playVictoryStinger(ctx, now);
        break;

      case 'defeat':
      case 'lose':
        this._reserveVoice(kind, now, 0.85);
        this._playDefeatStinger(ctx, now);
        break;

      // --- UI Feedback ---
      case 'order':
      case 'move':
      case 'rally':
      case 'ui_queue':
        this._reserveVoice(kind, now, 0.11);
        this._playSlideTone(ctx, now, 420, 640, 0.09, 'sine', 0.18);
        break;

      case 'attack_move':
      case 'attack':
        this._reserveVoice(kind, now, 0.13);
        this._playSlideTone(ctx, now, 520, 860, 0.11, 'triangle', 0.2);
        break;

      case 'error':
      case 'invalid':
      case 'locked':
        this._reserveVoice(kind, now, 0.2);
        this._playCartoonChime(ctx, now, [190, 145], 0.08, 0.18, 'sawtooth');
        break;

      case 'match_start':
      case 'launch':
        this._reserveVoice(kind, now, 0.35);
        this._playCartoonChime(ctx, now, [440, 587.33, 880], 0.08, 0.18, 'triangle');
        break;

      case 'click':
      case 'tap':
      case 'tab':
      case 'select':
      default:
        this._reserveVoice(kind, now, 0.08);
        this._playSlideTone(ctx, now, 560, 740, 0.06, 'sine', 0.15);
        break;
    }
  }

  _playLaserPew(ctx, now, pitchScale = 1.0) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1020 * pitchScale, now);
    osc.frequency.exponentialRampToValueAtTime(210 * pitchScale, now + 0.11);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gain);
    gain.connect(this._outGain || this._masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  _playCartoonBoom(ctx, now, intensity = 1.0) {
    // Low rubbery bass thump
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(155 * intensity, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);

    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(0.32, now + 0.012);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(oscGain);
    oscGain.connect(this._outGain || this._masterGain);
    osc.start(now);
    osc.stop(now + 0.25);

    // Filtered noise punch
    if (this._noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this._noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(520, now);
      filter.frequency.exponentialRampToValueAtTime(140, now + 0.18);
      filter.Q.value = 1.4;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.22, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this._outGain || this._masterGain);
      noise.start(now);
      noise.stop(now + 0.21);
    }
  }

  _playYamatoBlast(ctx, now) {
    this._playSlideTone(ctx, now, 280, 960, 0.15, 'sawtooth', 0.2);
    this._playCartoonBoom(ctx, now + 0.12, 1.3);
  }

  _playBioPop(ctx, now, pitchScale = 1.0) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240 * pitchScale, now);
    osc.frequency.exponentialRampToValueAtTime(640 * pitchScale, now + 0.055);
    osc.frequency.exponentialRampToValueAtTime(190 * pitchScale, now + 0.13);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.connect(gain);
    gain.connect(this._outGain || this._masterGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  _playHealSparkle(ctx, now) {
    this._playCartoonChime(ctx, now, [659.25, 880, 1046.5], 0.045, 0.1, 'sine');
  }

  _playSpringPop(ctx, now) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.16);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.26, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    osc.connect(gain);
    gain.connect(this._outGain || this._masterGain);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  _playRadarPing(ctx, now) {
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.16;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(i === 0 ? 1180 : 1480, t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(i === 0 ? 0.22 : 0.14, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);

      osc.connect(gain);
      gain.connect(this._outGain || this._masterGain);
      osc.start(t);
      osc.stop(t + 0.25);
    }
  }

  _playWatcherSpore(ctx, now) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.12);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.26);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    osc.connect(gain);
    gain.connect(this._outGain || this._masterGain);
    osc.start(now);
    osc.stop(now + 0.31);
  }

  _playPowerUpWhoosh(ctx, now) {
    this._playSlideTone(ctx, now, 300, 1100, 0.2, 'sawtooth', 0.18);
  }

  _playSiegeClunk(ctx, now) {
    this._playCartoonChime(ctx, now, [210, 315], 0.06, 0.22, 'square');
  }

  _playOvertimeSiren(ctx, now) {
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.28;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(587.33, t);
      osc.frequency.linearRampToValueAtTime(880, t + 0.14);
      osc.frequency.linearRampToValueAtTime(587.33, t + 0.25);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.24, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);

      osc.connect(gain);
      gain.connect(this._outGain || this._masterGain);
      osc.start(t);
      osc.stop(t + 0.27);
    }
  }

  _playVictoryStinger(ctx, now) {
    // Cheerful Saturday-morning cartoon fanfare: C5 - E5 - G5 - C6
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const offsets = [0, 0.11, 0.22, 0.34];
    const durations = [0.1, 0.1, 0.11, 0.38];

    for (let i = 0; i < notes.length; i++) {
      const t = now + offsets[i];
      const dur = durations[i];
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i === notes.length - 1 ? 'triangle' : 'square';
      osc.frequency.setValueAtTime(notes[i], t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.2, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

      osc.connect(gain);
      gain.connect(this._outGain || this._masterGain);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
  }

  _playDefeatStinger(ctx, now) {
    // Comical cartoon "wah-wah-waaah" descending trombone slide
    const notes = [
      { f1: 311.13, f2: 293.66, t: 0, dur: 0.17 },
      { f1: 277.18, f2: 261.63, t: 0.19, dur: 0.17 },
      { f1: 246.94, f2: 185.0, t: 0.38, dur: 0.42 },
    ];
    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      const start = now + n.t;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(n.f1, start);
      osc.frequency.linearRampToValueAtTime(n.f2, start + n.dur);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + n.dur);

      osc.connect(gain);
      gain.connect(this._outGain || this._masterGain);
      osc.start(start);
      osc.stop(start + n.dur + 0.02);
    }
  }

  _playSlideTone(ctx, now, startFreq, endFreq, duration, waveType, peakGain) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = waveType;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(peakGain, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(this._outGain || this._masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  _playCartoonChime(ctx, now, freqs, stepSec, peakGain, waveType) {
    for (let i = 0; i < freqs.length; i++) {
      const t = now + i * stepSec;
      const dur = stepSec * 1.6;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = waveType;
      osc.frequency.setValueAtTime(freqs[i], t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(peakGain, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);

      osc.connect(gain);
      gain.connect(this._outGain || this._masterGain);
      osc.start(t);
      osc.stop(t + dur + 0.01);
    }
  }
}
