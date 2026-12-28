/**
 * Procedural Web Audio sci-fi SFX synthesizer for Starfront.
 *
 * Engineered for clean, pleasant, speaker-safe playback on both phone speakers
 * and headphones (zero raw white-noise hiss, zero post-filter clipping/aliasing,
 * zero sub-50Hz speaker rattle):
 *  - Every saturation stage sits strictly BEFORE a warm low-pass filter.
 *  - Every noise layer uses naturally tilted pink noise through resonant filters.
 *  - Every unit's sound is modeled after iconic sci-fi cinema & RTS references
 *    and timed to its exact fire rate in `balance.js`:
 *      * Vanguard Mechs: Marine pulse blasters, Interceptor wing cannons,
 *        Mecha Tank artillery, solid-fuel rockets, Dreadnought plasma & Nova Cannon
 *      * Verdant Mutants: nimble Thorn-Hound fang swipes, wet Turtle-Boar venom
 *        globs, taut Briar-Viper quills, spinning Canopy-Bat razor leaves,
 *        colossal Bramble Behemoth tusk cleaves & Spore Owl nocturnal calls
 *      * Lotus Monks: martial air-whip strikes, focused chi
 *        orbs, sweeping crescent waves, resonant spiritual beams & temple gongs
 *      * Orbit Lobby: 4 physical-Doppler rocket flybys & 4 cosmic falling stars
 *
 * Node.js ESM-safe (zero top-level DOM/window references).
 */

function jitter(base, pct = 0.055) {
  return base * (1 + (Math.random() * 2 - 1) * pct);
}

function safeFreq(val) {
  return Math.max(48, Math.min(12000, Number.isFinite(val) ? val : 440));
}

function setParam(param, value, time) {
  if (!param) return;
  try {
    if (typeof param.setValueAtTime === 'function') {
      param.setValueAtTime(value, time);
    } else {
      param.value = value;
    }
  } catch {
    param.value = value;
  }
}

function rampLinear(param, value, time) {
  if (!param) return;
  try {
    if (typeof param.linearRampToValueAtTime === 'function') {
      param.linearRampToValueAtTime(value, time);
    } else {
      param.value = value;
    }
  } catch {
    param.value = value;
  }
}

function rampExp(param, value, time) {
  if (!param) return;
  const safeVal = Math.max(0.0001, value);
  try {
    if (typeof param.exponentialRampToValueAtTime === 'function') {
      param.exponentialRampToValueAtTime(safeVal, time);
    } else {
      param.value = safeVal;
    }
  } catch {
    param.value = safeVal;
  }
}

function applyValueCurve(param, curve, startTime, duration) {
  if (!param || !curve || curve.length < 2) return;
  try {
    if (typeof param.setValueCurveAtTime === 'function') {
      param.setValueCurveAtTime(curve, startTime, duration);
      return;
    }
  } catch {
    // Fall through to linear approximation
  }
  const mid = curve[Math.floor(curve.length / 2)];
  const end = curve[curve.length - 1];
  setParam(param, curve[0], startTime);
  rampLinear(param, mid, startTime + duration * 0.5);
  rampLinear(param, end, startTime + duration);
}

/**
 * Generates physically-modeled 2D flyby Doppler curves (approach -> closest pass -> recede).
 */
function buildFlybyCurves({
  steps = 40,
  baseFreq = 440,
  speedRatio = 0.3,
  proximity = 0.32,
  peakGain = 0.14,
  dir = 1,
  maxPan = 0.65,
  centerOffset = 0,
  freqFallRatio = 0,
} = {}) {
  const freqCurve = new Float32Array(steps);
  const gainCurve = new Float32Array(steps);
  const panCurve = new Float32Array(steps);
  const d = Math.max(0.08, proximity);

  for (let i = 0; i < steps; i++) {
    const u = i / (steps - 1);
    const x = u * 2 - 1 - centerOffset;
    const dist = Math.hypot(x, d);
    const vr = x / dist;

    const dopplerMult = 1 / Math.max(0.35, 1 + speedRatio * vr);
    const fallMult = 1 - freqFallRatio * u;
    freqCurve[i] = safeFreq(baseFreq * dopplerMult * Math.max(0.25, fallMult));

    const edgeWindow = Math.sin(Math.PI * u);
    const prox = Math.pow(d / dist, 0.9);
    gainCurve[i] = Math.max(0.0001, peakGain * Math.pow(edgeWindow, 0.7) * prox);

    panCurve[i] = Math.max(-0.65, Math.min(0.65, dir * maxPan * vr));
  }

  return { freqCurve, gainCurve, panCurve };
}

function createDopplerPanner(ctx, bus, panCurve, now, dur) {
  if (typeof ctx.createStereoPanner !== 'function') return bus;
  try {
    const panner = ctx.createStereoPanner();
    applyValueCurve(panner.pan, panCurve, now, dur);
    panner.connect(bus);
    return panner;
  } catch {
    return bus;
  }
}

function playDopplerOsc(ctx, dest, now, dur, {
  type = 'sine',
  freqCurve,
  gainCurve,
  freqScale = 1.0,
  gainScale = 1.0,
  filterType = null,
  filterFreqCurve = null,
  filterQ = 1.0,
}) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;

  const fCurve = freqScale === 1.0 ? freqCurve : freqCurve.map((f) => safeFreq(f * freqScale));
  const gCurve = gainScale === 1.0 ? gainCurve : gainCurve.map((g) => Math.max(0.0001, g * gainScale));

  applyValueCurve(osc.frequency, fCurve, now, dur);
  applyValueCurve(gain.gain, gCurve, now, dur);

  let filter = null;
  if (filterType && filterFreqCurve && typeof ctx.createBiquadFilter === 'function') {
    filter = ctx.createBiquadFilter();
    filter.type = filterType;
    applyValueCurve(filter.frequency, filterFreqCurve, now, dur);
    setParam(filter.Q, filterQ, now);
    osc.connect(filter);
    filter.connect(gain);
  } else {
    osc.connect(gain);
  }

  gain.connect(dest);
  osc.onended = () => {
    try { osc.disconnect(); } catch {}
    try { filter?.disconnect(); } catch {}
    try { gain.disconnect(); } catch {}
  };
  osc.start(now);
  osc.stop(now + dur + 0.03);
}

function playDopplerNoise(ctx, dest, buffer, now, dur, {
  filterType = 'bandpass',
  freqCurve,
  gainCurve,
  freqScale = 1.0,
  gainScale = 1.0,
  q = 2.0,
}) {
  if (!buffer || typeof ctx.createBufferSource !== 'function') return;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;

  const gain = ctx.createGain();
  const gCurve = gainScale === 1.0 ? gainCurve : gainCurve.map((g) => Math.max(0.0001, g * gainScale));
  applyValueCurve(gain.gain, gCurve, now, dur);

  let filter = null;
  if (typeof ctx.createBiquadFilter === 'function') {
    filter = ctx.createBiquadFilter();
    filter.type = filterType;
    const fCurve = freqScale === 1.0 ? freqCurve : freqCurve.map((f) => safeFreq(f * freqScale));
    applyValueCurve(filter.frequency, fCurve, now, dur);
    setParam(filter.Q, q, now);
    src.connect(filter);
    filter.connect(gain);
  } else {
    src.connect(gain);
  }

  gain.connect(dest);
  src.onended = () => {
    try { src.disconnect(); } catch {}
    try { filter?.disconnect(); } catch {}
    try { gain.disconnect(); } catch {}
  };
  const maxOff = Math.max(0, (buffer.duration || 0.8) - 0.1);
  src.start(now, Math.random() * maxOff, dur + 0.03);
}

/**
 * Pre-generates smooth pink noise (warm -3 dB/oct natural acoustic tilt),
 * white noise (for MusicEngine hi-hats only), and a gentle pre-filter warmth curve.
 */
export function createSynthResources(ctx) {
  if (!ctx || typeof ctx.createBuffer !== 'function') {
    return { whiteNoise: null, pinkNoise: null, warmCurve: null };
  }

  const sampleRate = ctx.sampleRate || 44100;
  const length = Math.max(1024, Math.floor(sampleRate * 1.2));

  // Smooth Paul Kellet pink noise (warm acoustic air, never harsh bright static)
  const pinkNoise = ctx.createBuffer(1, length, sampleRate);
  const pData = pinkNoise.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    pData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.12;
    b6 = white * 0.115926;
  }

  // Mild warm analog-style saturation (ALWAYS placed BEFORE filters, never raw into output)
  const len = 512;
  const warmCurve = new Float32Array(len);
  const drive = 1.75;
  const norm = Math.tanh(drive);
  for (let i = 0; i < len; i++) {
    const x = (i * 2) / (len - 1) - 1;
    warmCurve[i] = Math.tanh(x * drive) / norm;
  }

  return { whiteNoise: pinkNoise, pinkNoise, warmCurve };
}

function createVoiceDest(ctx, bus, pan = 0) {
  const clampedPan = Math.max(-0.65, Math.min(0.65, Number(pan) || 0));
  if (Math.abs(clampedPan) > 0.02 && typeof ctx.createStereoPanner === 'function') {
    try {
      const panner = ctx.createStereoPanner();
      setParam(panner.pan, clampedPan, ctx.currentTime || 0);
      panner.connect(bus);
      return panner;
    } catch {
      return bus;
    }
  }
  return bus;
}

/**
 * Clean oscillator with optional PRE-filter warm saturation and smooth filter sweep.
 * Signal order: osc -> [warmCurve] -> [filter] -> gain -> dest (zero post-filter aliasing!).
 */
function playOsc(ctx, dest, now, {
  type = 'sine',
  startFreq = 440,
  endFreq = null,
  midFreq = null,
  midAt = 0.04,
  attack = 0.008,
  duration = 0.14,
  peak = 0.18,
  filterType = null,
  filterFreq = 2200,
  filterEndFreq = null,
  filterQ = 1.0,
  warmCurve = null,
  lfoRate = 0,
  lfoDepth = 0,
} = {}) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  setParam(osc.frequency, safeFreq(startFreq), now);
  if (midFreq != null) {
    rampExp(osc.frequency, safeFreq(midFreq), now + Math.min(duration * 0.8, midAt));
  }
  if (endFreq != null) {
    rampExp(osc.frequency, safeFreq(endFreq), now + duration);
  }

  setParam(gain.gain, 0.0005, now);
  rampLinear(gain.gain, Math.max(0.001, peak), now + Math.min(attack, duration * 0.45));
  rampExp(gain.gain, 0.0005, now + duration);

  let node = osc;
  let shaper = null;
  let filter = null;

  // Optional warm saturation BEFORE filter so harmonics stay silky and speaker-safe
  if (warmCurve && typeof ctx.createWaveShaper === 'function') {
    try {
      shaper = ctx.createWaveShaper();
      shaper.curve = warmCurve;
      node.connect(shaper);
      node = shaper;
    } catch {
      shaper = null;
    }
  }

  if (filterType && typeof ctx.createBiquadFilter === 'function') {
    filter = ctx.createBiquadFilter();
    filter.type = filterType;
    setParam(filter.frequency, safeFreq(filterFreq), now);
    if (filterEndFreq != null) {
      rampExp(filter.frequency, safeFreq(filterEndFreq), now + duration);
    }
    setParam(filter.Q, filterQ, now);
    node.connect(filter);
    node = filter;
  }

  node.connect(gain);

  let outNode = gain;
  let amGain = null;
  let lfo = null;
  let lfoAmp = null;
  if (lfoRate > 0 && lfoDepth > 0) {
    amGain = ctx.createGain();
    lfo = ctx.createOscillator();
    lfoAmp = ctx.createGain();
    setParam(amGain.gain, 1.0 - lfoDepth * 0.5, now);
    lfo.type = 'sine';
    setParam(lfo.frequency, lfoRate, now);
    setParam(lfoAmp.gain, lfoDepth * 0.5, now);
    lfo.connect(lfoAmp);
    lfoAmp.connect(amGain.gain);
    gain.connect(amGain);
    lfo.start(now);
    lfo.stop(now + duration + 0.03);
    outNode = amGain;
  }

  outNode.connect(dest);
  osc.onended = () => {
    try { osc.disconnect(); } catch {}
    try { shaper?.disconnect(); } catch {}
    try { filter?.disconnect(); } catch {}
    try { gain.disconnect(); } catch {}
    try { lfo?.disconnect(); } catch {}
    try { lfoAmp?.disconnect(); } catch {}
    try { amGain?.disconnect(); } catch {}
  };
  osc.start(now);
  osc.stop(now + duration + 0.025);
}

/**
 * Clean 2-operator FM voice with mandatory smooth lowpass/bandpass filter (no harsh aliasing).
 */
function playFM(ctx, dest, now, {
  carrierType = 'sine',
  modType = 'sine',
  carrierStart = 220,
  carrierEnd = null,
  modStart = 440,
  modEnd = null,
  modDepthStart = 120,
  modDepthEnd = null,
  attack = 0.008,
  duration = 0.2,
  peak = 0.16,
  filterType = 'lowpass',
  filterStart = 2400,
  filterEnd = 650,
  filterQ = 1.2,
} = {}) {
  const carrier = ctx.createOscillator();
  const mod = ctx.createOscillator();
  const modGain = ctx.createGain();
  const gain = ctx.createGain();

  carrier.type = carrierType;
  mod.type = modType;

  setParam(carrier.frequency, safeFreq(carrierStart), now);
  if (carrierEnd != null) rampExp(carrier.frequency, safeFreq(carrierEnd), now + duration);

  setParam(mod.frequency, safeFreq(modStart), now);
  if (modEnd != null) rampExp(mod.frequency, safeFreq(modEnd), now + duration);

  setParam(modGain.gain, Math.max(0.01, modDepthStart), now);
  if (modDepthEnd != null) rampExp(modGain.gain, Math.max(0.01, modDepthEnd), now + duration);

  setParam(gain.gain, 0.0005, now);
  rampLinear(gain.gain, Math.max(0.001, peak), now + Math.min(attack, duration * 0.45));
  rampExp(gain.gain, 0.0005, now + duration);

  mod.connect(modGain);
  modGain.connect(carrier.frequency);

  let filter = null;
  if (filterType && typeof ctx.createBiquadFilter === 'function') {
    filter = ctx.createBiquadFilter();
    filter.type = filterType;
    setParam(filter.frequency, safeFreq(filterStart), now);
    if (filterEnd != null) rampExp(filter.frequency, safeFreq(filterEnd), now + duration);
    setParam(filter.Q, filterQ, now);
    carrier.connect(filter);
    filter.connect(gain);
  } else {
    carrier.connect(gain);
  }

  gain.connect(dest);
  carrier.onended = () => {
    try { carrier.disconnect(); } catch {}
    try { mod.disconnect(); } catch {}
    try { modGain.disconnect(); } catch {}
    try { filter?.disconnect(); } catch {}
    try { gain.disconnect(); } catch {}
  };
  carrier.start(now);
  mod.start(now);
  carrier.stop(now + duration + 0.025);
  mod.stop(now + duration + 0.025);
}

/**
 * Clean sculpted air/body layer using ONLY warm pink noise + resonant filter (zero white-noise static).
 */
function playPinkAir(ctx, dest, pinkBuffer, now, {
  duration = 0.14,
  attack = 0.008,
  peak = 0.14,
  filterType = 'bandpass',
  startFreq = 1000,
  midFreq = null,
  midAt = 0.05,
  endFreq = 350,
  q = 2.0,
  lfoRate = 0,
  lfoDepth = 0,
} = {}) {
  if (!pinkBuffer || typeof ctx.createBufferSource !== 'function') return;
  const src = ctx.createBufferSource();
  src.buffer = pinkBuffer;
  src.loop = true;

  const gain = ctx.createGain();
  setParam(gain.gain, 0.0005, now);
  rampLinear(gain.gain, Math.max(0.001, peak), now + Math.min(attack, duration * 0.45));
  rampExp(gain.gain, 0.0005, now + duration);

  let filter = null;
  if (typeof ctx.createBiquadFilter === 'function') {
    filter = ctx.createBiquadFilter();
    filter.type = filterType;
    setParam(filter.frequency, safeFreq(startFreq), now);
    if (midFreq != null) {
      rampExp(filter.frequency, safeFreq(midFreq), now + Math.min(duration * 0.75, midAt));
    }
    if (endFreq != null) {
      rampExp(filter.frequency, safeFreq(endFreq), now + duration);
    }
    setParam(filter.Q, q, now);
    src.connect(filter);
    filter.connect(gain);
  } else {
    src.connect(gain);
  }

  let outNode = gain;
  let amGain = null;
  let lfo = null;
  let lfoAmp = null;
  if (lfoRate > 0 && lfoDepth > 0) {
    amGain = ctx.createGain();
    lfo = ctx.createOscillator();
    lfoAmp = ctx.createGain();
    setParam(amGain.gain, 1.0 - lfoDepth * 0.5, now);
    lfo.type = 'sine';
    setParam(lfo.frequency, lfoRate, now);
    setParam(lfoAmp.gain, lfoDepth * 0.5, now);
    lfo.connect(lfoAmp);
    lfoAmp.connect(amGain.gain);
    gain.connect(amGain);
    lfo.start(now);
    lfo.stop(now + duration + 0.03);
    outNode = amGain;
  }

  outNode.connect(dest);
  src.onended = () => {
    try { src.disconnect(); } catch {}
    try { filter?.disconnect(); } catch {}
    try { gain.disconnect(); } catch {}
    try { lfo?.disconnect(); } catch {}
    try { lfoAmp?.disconnect(); } catch {}
    try { amGain?.disconnect(); } catch {}
  };
  const maxOff = Math.max(0, (pinkBuffer.duration || 0.8) - 0.1);
  src.start(now, Math.random() * maxOff, duration + 0.025);
}

/**
 * Clean resonant metallic clank / bronze gong (steel breeches, hydraulic locks, temple gongs).
 */
function playMetallicResonance(ctx, dest, now, {
  baseFreq = 320,
  duration = 0.16,
  peak = 0.13,
  ratios = [1.0, 1.47, 2.09, 2.76],
} = {}) {
  for (let i = 0; i < ratios.length; i++) {
    const ratio = ratios[i];
    const partDur = duration * (1 - i * 0.16);
    playOsc(ctx, dest, now, {
      type: 'sine',
      startFreq: baseFreq * ratio,
      endFreq: baseFreq * ratio * 0.97,
      attack: 0.003,
      duration: Math.max(0.035, partDur),
      peak: peak / (1 + i * 0.8),
    });
  }
}

// --- Lotus Spiritual Acoustic Helpers ---

function playSingingBowl(ctx, dest, now, fundamental, duration = 0.34, peak = 0.14) {
  const f = safeFreq(fundamental);
  playOsc(ctx, dest, now, { type: 'sine', startFreq: f, attack: 0.018, duration, peak });
  playOsc(ctx, dest, now, { type: 'sine', startFreq: f + 2.3, attack: 0.024, duration: duration * 0.9, peak: peak * 0.5 });
  playOsc(ctx, dest, now, { type: 'sine', startFreq: f * 2.756, attack: 0.01, duration: duration * 0.48, peak: peak * 0.18 });
}

function playTempleBell(ctx, dest, res, now, fundamental, duration = 0.5, peak = 0.17) {
  const f = safeFreq(fundamental);
  playPinkAir(ctx, dest, res.pinkNoise, now, {
    duration: 0.022,
    attack: 0.002,
    peak: peak * 0.35,
    filterType: 'bandpass',
    startFreq: f * 1.7,
    endFreq: f * 1.1,
    q: 4.0,
  });
  playMetallicResonance(ctx, dest, now, {
    baseFreq: f,
    duration,
    peak,
    ratios: [1.0, 1.502, 2.008, 2.756],
  });
}

function playWoodenStrike(ctx, dest, res, now, pitch = 410, peak = 0.18) {
  const p = safeFreq(pitch);
  playOsc(ctx, dest, now, {
    type: 'sine',
    startFreq: p * 1.1,
    endFreq: p * 0.78,
    attack: 0.002,
    duration: 0.048,
    peak,
  });
  playPinkAir(ctx, dest, res.pinkNoise, now, {
    duration: 0.034,
    attack: 0.002,
    peak: peak * 0.55,
    filterType: 'bandpass',
    startFreq: p * 2.0,
    endFreq: p * 1.2,
    q: 6.0,
  });
}

function playChimeNotes(ctx, dest, now, freqs, {
  stepSec = 0.075,
  noteDur = 0.18,
  peak = 0.15,
  type = 'triangle',
  filterFreq = 2800,
} = {}) {
  for (let i = 0; i < freqs.length; i++) {
    const t = now + i * stepSec;
    playOsc(ctx, dest, t, {
      type,
      startFreq: freqs[i],
      attack: 0.008,
      duration: noteDur,
      peak: peak * (i === freqs.length - 1 ? 1.08 : 0.92),
      filterType: 'lowpass',
      filterFreq,
    });
  }
}

/**
 * Plays a canonical procedural sound voice routed to `bus` with stereo `pan`
 * and optional `factionId` for faction-flavored UI/order cues.
 */
export function playSynthVoice(ctx, bus, res, kind, {
  pan = 0,
  factionId = 'vanguard',
  urgent = false,
} = {}) {
  if (!ctx || !bus) return;
  const now = ctx.currentTime || 0;
  const out = createVoiceDest(ctx, bus, pan);
  const fac = factionId === 'swarm' || factionId === 'lotus' ? factionId : 'vanguard';

  switch (kind) {
    // =========================================================================
    // VANGUARD MECHS (Pulse Blasters, Interceptor Cannons, Mecha Tanks, Nova Cannon)
    // =========================================================================
    case 'laser': {
      // Marine (0.70s cd, squads): Crisp sci-fi pulse blaster bolt.
      // Clean resonant laser-twang sweep + tiny trigger snap — zero static hiss!
      const p = jitter(1.0, 0.07);
      // Iconic fast resonant laser bolt sweep (2200 -> 260 Hz in 70ms)
      playOsc(ctx, out, now, {
        type: 'sawtooth',
        startFreq: 2150 * p,
        midFreq: 680 * p,
        midAt: 0.024,
        endFreq: 230 * p,
        attack: 0.002,
        duration: 0.082,
        peak: 0.15,
        filterType: 'bandpass',
        filterFreq: 2400 * p,
        filterEndFreq: 480 * p,
        filterQ: 2.6,
      });
      // Clean tight punchy transient core (makes it feel like a tactile blaster shot)
      playOsc(ctx, out, now, {
        type: 'triangle',
        startFreq: 960 * p,
        endFreq: 210 * p,
        attack: 0.002,
        duration: 0.048,
        peak: 0.13,
      });
      break;
    }

    case 'pulse': {
      // Interceptor Aerospace Fighter (0.85s cd): Twin sleek wing laser bolts!
      const p = jitter(1.0, 0.06);
      for (let i = 0; i < 2; i++) {
        const t = now + i * 0.052;
        const fScale = (1 - i * 0.07) * p;
        playOsc(ctx, out, t, {
          type: 'sawtooth',
          startFreq: 2850 * fScale,
          midFreq: 920 * fScale,
          midAt: 0.022,
          endFreq: 340 * fScale,
          attack: 0.002,
          duration: 0.078,
          peak: 0.14,
          filterType: 'bandpass',
          filterFreq: 2900 * fScale,
          filterEndFreq: 640 * fScale,
          filterQ: 3.4,
        });
        playOsc(ctx, out, t, {
          type: 'sine',
          startFreq: 1420 * fScale,
          endFreq: 380 * fScale,
          attack: 0.002,
          duration: 0.065,
          peak: 0.09,
        });
      }
      break;
    }

    case 'plasma': {
      // Dreadnought (0.46s fast cd): Authoritative Heavy Plasma bolt!
      // Deep, warm, velvety resonant energy pulse — built to sound awesome firing 2x/sec.
      const p = jitter(1.0, 0.05);
      playFM(ctx, out, now, {
        carrierType: 'sawtooth',
        modType: 'sine',
        carrierStart: 480 * p,
        carrierEnd: 125 * p,
        modStart: 720 * p,
        modEnd: 185 * p,
        modDepthStart: 190,
        modDepthEnd: 24,
        attack: 0.005,
        duration: 0.135,
        peak: 0.16,
        filterType: 'lowpass',
        filterStart: 1900 * p,
        filterEndFreq: 380 * p,
        filterEnd: 380 * p,
        filterQ: 2.2,
      });
      // Solid capital-ship low energy punch
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 165 * p,
        endFreq: 68 * p,
        attack: 0.004,
        duration: 0.11,
        peak: 0.14,
      });
      break;
    }

    case 'shell': {
      // Mecha Tank Mobile Cannon (1.15s cd): Crisp armored tank gun — steel breech + dry blast!
      const p = jitter(1.0, 0.05);
      // Clean metallic breech clack
      playMetallicResonance(ctx, out, now, {
        baseFreq: 460 * p,
        duration: 0.048,
        peak: 0.095,
        ratios: [1.0, 1.68, 2.52],
      });
      // Warm saturated cannon body (filtered cleanly below 850 Hz — punchy, not a drum!)
      playOsc(ctx, out, now, {
        type: 'sawtooth',
        startFreq: 215 * p,
        endFreq: 64 * p,
        attack: 0.003,
        duration: 0.125,
        peak: 0.21,
        warmCurve: res.warmCurve,
        filterType: 'lowpass',
        filterFreq: 860 * p,
        filterEndFreq: 165,
        filterQ: 1.4,
      });
      // Smooth warm blast air puff (pink noise, low-passed <= 620 Hz — zero static)
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.18,
        attack: 0.004,
        peak: 0.21,
        filterType: 'lowpass',
        startFreq: 640 * p,
        endFreq: 115,
        q: 1.1,
      });
      break;
    }

    case 'artillery': {
      // Mecha Tank Siege Mode (2.0s cd, AoE): Heavy Shock Artillery Cannon!
      // Metallic barrel lock -> deep warm shockwave blast -> rolling thunder rumble.
      const p = jitter(1.0, 0.04);
      // Solid steel breech recoil click
      playMetallicResonance(ctx, out, now, {
        baseFreq: 310 * p,
        duration: 0.075,
        peak: 0.11,
        ratios: [1.0, 1.54, 2.32],
      });
      // Deep warm shock-cannon core (warm saturation BEFORE smooth 620 Hz lowpass)
      playOsc(ctx, out, now, {
        type: 'sawtooth',
        startFreq: 155 * p,
        endFreq: 54 * p,
        attack: 0.005,
        duration: 0.24,
        peak: 0.25,
        warmCurve: res.warmCurve,
        filterType: 'lowpass',
        filterFreq: 620 * p,
        filterEndFreq: 110,
        filterQ: 1.5,
      });
      // Spacious distant rolling cannon thunder (warm low-passed pink air, zero hiss)
      playPinkAir(ctx, out, res.pinkNoise, now + 0.008, {
        duration: 0.38,
        attack: 0.008,
        peak: 0.28,
        filterType: 'lowpass',
        startFreq: 520 * p,
        endFreq: 90,
        q: 1.0,
      });
      break;
    }

    case 'missile': {
      // Rocket Sentry (0.75s cd): Smooth ignited rocket launch ("FSHWOO!") — zero harsh static!
      const p = jitter(1.0, 0.06);
      // Soft pneumatic launch-tube pop
      playOsc(ctx, out, now, {
        type: 'triangle',
        startFreq: 290 * p,
        endFreq: 105 * p,
        attack: 0.003,
        duration: 0.04,
        peak: 0.14,
      });
      // Smooth aerodynamic solid-fuel rocket thrust sweep (resonant pink air, capped <= 1800 Hz)
      playPinkAir(ctx, out, res.pinkNoise, now + 0.01, {
        duration: 0.21,
        attack: 0.022,
        peak: 0.21,
        filterType: 'bandpass',
        startFreq: 520 * p,
        midFreq: 1480 * p,
        midAt: 0.085,
        endFreq: 680 * p,
        q: 2.8,
      });
      // Subtle high aerodynamic rocket whistle
      playOsc(ctx, out, now + 0.015, {
        type: 'sine',
        startFreq: 740 * p,
        midFreq: 1180 * p,
        midAt: 0.085,
        endFreq: 590 * p,
        attack: 0.025,
        duration: 0.18,
        peak: 0.06,
      });
      break;
    }

    case 'yamato': {
      // Dreadnought Nova Cannon (16s cd): Colossal superlaser plasma discharge!
      // Stage 1 (0..260ms): Clean harmonic twin-turbine electromagnetic charge spin-up
      playOsc(ctx, out, now, {
        type: 'sawtooth',
        startFreq: 170,
        endFreq: 960,
        attack: 0.03,
        duration: 0.26,
        peak: 0.12,
        filterType: 'bandpass',
        filterFreq: 520,
        filterEndFreq: 2600,
        filterQ: 3.0,
      });
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 255,
        endFreq: 1440,
        attack: 0.035,
        duration: 0.26,
        peak: 0.095,
      });

      // Stage 2 (245..760ms): Colossal resonant superlaser plasma beam discharge!
      const fire = now + 0.245;
      // Searing high-energy plasma beam sweep (clean FM with smooth sweeping filter — zero static!)
      playFM(ctx, out, fire, {
        carrierType: 'sawtooth',
        modType: 'sine',
        carrierStart: 1480,
        carrierEnd: 135,
        modStart: 740,
        modEnd: 95,
        modDepthStart: 420,
        modDepthEnd: 35,
        attack: 0.008,
        duration: 0.48,
        peak: 0.2,
        filterType: 'lowpass',
        filterStart: 3200,
        filterEnd: 320,
        filterQ: 2.4,
      });
      // Deep warm sub-energy roar (NOT a kick drum — sustained energy beam weight!)
      playOsc(ctx, out, fire, {
        type: 'sawtooth',
        startFreq: 160,
        endFreq: 62,
        attack: 0.012,
        duration: 0.46,
        peak: 0.2,
        warmCurve: res.warmCurve,
        filterType: 'lowpass',
        filterFreq: 420,
        filterEndFreq: 120,
      });
      // Smooth warm shockwave blast wash (low-passed pink noise <= 680 Hz)
      playPinkAir(ctx, out, res.pinkNoise, fire, {
        duration: 0.5,
        attack: 0.015,
        peak: 0.24,
        filterType: 'lowpass',
        startFreq: 720,
        endFreq: 110,
        q: 1.2,
      });
      break;
    }

    case 'stimpack': {
      // Overdrive: smooth pressurized hydraulic hiss + energetic boost lift
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.16,
        attack: 0.01,
        peak: 0.14,
        filterType: 'bandpass',
        startFreq: 2400,
        endFreq: 1250,
        q: 2.4,
      });
      playOsc(ctx, out, now + 0.025, {
        type: 'triangle',
        startFreq: 310,
        endFreq: 860,
        attack: 0.018,
        duration: 0.19,
        peak: 0.12,
        filterType: 'lowpass',
        filterFreq: 1900,
      });
      break;
    }

    case 'siege_toggle': {
      // Mecha Tank Siege Mode hydraulic transformation: smooth servo whir + twin steel locks
      playOsc(ctx, out, now, {
        type: 'triangle',
        startFreq: 210,
        endFreq: 330,
        attack: 0.01,
        duration: 0.11,
        peak: 0.11,
        filterType: 'lowpass',
        filterFreq: 900,
      });
      playMetallicResonance(ctx, out, now + 0.02, {
        baseFreq: 250,
        duration: 0.09,
        peak: 0.14,
        ratios: [1.0, 1.48, 2.18],
      });
      playMetallicResonance(ctx, out, now + 0.115, {
        baseFreq: 375,
        duration: 0.11,
        peak: 0.16,
        ratios: [1.0, 1.56, 2.34],
      });
      break;
    }

    case 'mule_drop': {
      // Smooth orbital drop-pod retro-thruster landing + clean steel strut lock
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.22,
        attack: 0.02,
        peak: 0.18,
        filterType: 'bandpass',
        startFreq: 1150,
        endFreq: 280,
        q: 2.0,
      });
      playMetallicResonance(ctx, out, now + 0.16, {
        baseFreq: 225,
        duration: 0.14,
        peak: 0.17,
        ratios: [1.0, 1.52, 2.24],
      });
      break;
    }

    case 'scanner_sweep': {
      // Orbital Recon Sweep: clean aerospace sonar ping + soft echo
      for (let i = 0; i < 2; i++) {
        const t = now + i * 0.2;
        const scale = i === 0 ? 1.0 : 0.52;
        playOsc(ctx, out, t, {
          type: 'sine',
          startFreq: i === 0 ? 1240 : 1560,
          endFreq: i === 0 ? 1180 : 1510,
          attack: 0.01,
          duration: 0.26,
          peak: 0.16 * scale,
        });
        playOsc(ctx, out, t, {
          type: 'triangle',
          startFreq: i === 0 ? 620 : 780,
          attack: 0.012,
          duration: 0.2,
          peak: 0.055 * scale,
          filterType: 'lowpass',
          filterFreq: 1400,
        });
      }
      break;
    }

    case 'medic_heal': {
      // Gentle soothing sci-fi bio-restoration shimmer (clean pure sines, zero hiss)
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 523.25,
        endFreq: 783.99,
        attack: 0.03,
        duration: 0.18,
        peak: 0.06,
      });
      playOsc(ctx, out, now + 0.025, {
        type: 'sine',
        startFreq: 783.99,
        endFreq: 1046.5,
        attack: 0.03,
        duration: 0.17,
        peak: 0.048,
      });
      break;
    }

    case 'unit_lost_mech':
    case 'enemy_killed_mech': {
      // Clean punchy mech explosion: steel clank + warm low-passed blast rumble (zero fuzz)
      const isLost = kind === 'unit_lost_mech';
      const p = jitter(isLost ? 0.9 : 1.06, 0.06);
      playMetallicResonance(ctx, out, now, {
        baseFreq: 310 * p,
        duration: 0.12,
        peak: 0.12,
        ratios: [1.0, 1.62, 2.38],
      });
      playOsc(ctx, out, now, {
        type: 'sawtooth',
        startFreq: 155 * p,
        endFreq: 56,
        attack: 0.005,
        duration: 0.18,
        peak: 0.18,
        warmCurve: res.warmCurve,
        filterType: 'lowpass',
        filterFreq: 560 * p,
        filterEndFreq: 110,
      });
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.25,
        attack: 0.006,
        peak: 0.22,
        filterType: 'lowpass',
        startFreq: 720 * p,
        endFreq: 105,
        q: 1.1,
      });
      break;
    }

    case 'building_destroyed_mech': {
      // Cinematic two-stage industrial detonation (warm deep rumble + heavy steel collapse)
      playOsc(ctx, out, now, {
        type: 'sawtooth',
        startFreq: 128,
        endFreq: 52,
        attack: 0.008,
        duration: 0.34,
        peak: 0.22,
        warmCurve: res.warmCurve,
        filterType: 'lowpass',
        filterFreq: 480,
        filterEndFreq: 95,
      });
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.5,
        attack: 0.01,
        peak: 0.28,
        filterType: 'lowpass',
        startFreq: 680,
        endFreq: 85,
        q: 1.0,
      });
      playMetallicResonance(ctx, out, now + 0.08, {
        baseFreq: 195,
        duration: 0.26,
        peak: 0.14,
        ratios: [1.0, 1.51, 2.22, 3.04],
      });
      break;
    }

    // =========================================================================
    // VERDANT MUTANTS (Thorn-Hound Fangs, Turtle-Boar Venom, Briar-Viper Quills,
    // Canopy-Bat Razor Leaves, Bramble Behemoth Cleaves, Spore Owl Call)
    // =========================================================================
    case 'melee': {
      // Thorn-Hound (0.52s cd, twin packs): Ultra-clean nimble fang/thorn swipe!
      const p = jitter(1.0, 0.08);
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.048,
        attack: 0.003,
        peak: 0.14,
        filterType: 'bandpass',
        startFreq: 1350 * p,
        endFreq: 480 * p,
        q: 2.8,
      });
      playOsc(ctx, out, now, {
        type: 'triangle',
        startFreq: 520 * p,
        endFreq: 185 * p,
        attack: 0.002,
        duration: 0.032,
        peak: 0.12,
        filterType: 'lowpass',
        filterFreq: 1400,
      });
      break;
    }

    case 'acid': {
      // Turtle-Boar (1.05s cd): Viscous bio-venom glob spit + soft sap fizz!
      const p = jitter(1.0, 0.06);
      // Juicy resonant bio-glob spit
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.12,
        attack: 0.006,
        peak: 0.19,
        filterType: 'bandpass',
        startFreq: 380 * p,
        midFreq: 1220 * p,
        midAt: 0.042,
        endFreq: 420 * p,
        q: 6.2,
      });
      // Wet organic throat-gulp body
      playOsc(ctx, out, now, {
        type: 'triangle',
        startFreq: 195 * p,
        midFreq: 430 * p,
        midAt: 0.035,
        endFreq: 145 * p,
        attack: 0.006,
        duration: 0.11,
        peak: 0.13,
        filterType: 'lowpass',
        filterFreq: 950 * p,
      });
      // Gentle soft venom sizzle tail (pink noise, restrained peak)
      playPinkAir(ctx, out, res.pinkNoise, now + 0.055, {
        duration: 0.1,
        attack: 0.012,
        peak: 0.085,
        filterType: 'bandpass',
        startFreq: 2100 * p,
        endFreq: 1250 * p,
        q: 2.4,
      });
      break;
    }

    case 'spine': {
      // Briar-Viper & Snap-Blossom (0.68s cd): Crisp taut thorn-quill dart ("THWIP!")
      const p = jitter(1.0, 0.07);
      playOsc(ctx, out, now, {
        type: 'triangle',
        startFreq: 1480 * p,
        endFreq: 310 * p,
        attack: 0.002,
        duration: 0.058,
        peak: 0.15,
        filterType: 'bandpass',
        filterFreq: 1650 * p,
        filterEndFreq: 480 * p,
        filterQ: 2.8,
      });
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.06,
        attack: 0.002,
        peak: 0.13,
        filterType: 'bandpass',
        startFreq: 1950 * p,
        endFreq: 680 * p,
        q: 3.2,
      });
      break;
    }

    case 'glaive': {
      // Canopy-Bat (0.92s cd): Spinning bioluminescent razor-leaf whirling through air (28 Hz flutter)!
      const p = jitter(1.0, 0.06);
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.2,
        attack: 0.012,
        peak: 0.18,
        filterType: 'bandpass',
        startFreq: 1150 * p,
        midFreq: 1850 * p,
        midAt: 0.065,
        endFreq: 720 * p,
        q: 4.0,
        lfoRate: 28,
        lfoDepth: 0.8,
      });
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 660 * p,
        midFreq: 820 * p,
        midAt: 0.055,
        endFreq: 410 * p,
        attack: 0.008,
        duration: 0.17,
        peak: 0.1,
        lfoRate: 28,
        lfoDepth: 0.75,
      });
      break;
    }

    case 'cleave': {
      // Bramble Behemoth (0.95s cd, AoE): Colossal antler-tusk cleave + heavy mossy stomp!
      const p = jitter(1.0, 0.05);
      // Wide sweeping tusk air-rend (warm low-mid pink noise)
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.18,
        attack: 0.01,
        peak: 0.23,
        filterType: 'bandpass',
        startFreq: 860 * p,
        endFreq: 210 * p,
        q: 1.7,
      });
      // Heavy crushing impact weight (warm saturated low-passed body — NOT a tom drum)
      playOsc(ctx, out, now + 0.025, {
        type: 'sawtooth',
        startFreq: 122 * p,
        endFreq: 54,
        attack: 0.006,
        duration: 0.19,
        peak: 0.21,
        warmCurve: res.warmCurve,
        filterType: 'lowpass',
        filterFreq: 380,
        filterEndFreq: 95,
      });
      playPinkAir(ctx, out, res.pinkNoise, now + 0.02, {
        duration: 0.24,
        attack: 0.008,
        peak: 0.22,
        filterType: 'lowpass',
        startFreq: 360,
        endFreq: 85,
      });
      break;
    }

    case 'burrow': {
      // Turtle-Boar Root Burrow: warm subterranean root & earth shift (zero static)
      for (let i = 0; i < 2; i++) {
        playPinkAir(ctx, out, res.pinkNoise, now + i * 0.1, {
          duration: 0.16,
          attack: 0.018,
          peak: 0.21 - i * 0.03,
          filterType: 'lowpass',
          startFreq: 420 - i * 70,
          endFreq: 115,
          q: 2.0,
        });
      }
      break;
    }

    case 'frenzy_roar':
    case 'swarm_frenzy': {
      // Primal non-vocal Wild Stampede / Wild Overgrowth jungle surge (warm, zero harshness)
      const isGlobal = kind === 'swarm_frenzy';
      const dur = isGlobal ? 0.38 : 0.29;
      playOsc(ctx, out, now, {
        type: 'sawtooth',
        startFreq: 108,
        midFreq: isGlobal ? 188 : 158,
        midAt: dur * 0.42,
        endFreq: 94,
        attack: 0.025,
        duration: dur,
        peak: 0.16,
        warmCurve: res.warmCurve,
        filterType: 'lowpass',
        filterFreq: 780,
        filterEndFreq: 360,
        filterQ: 2.4,
        lfoRate: 22,
        lfoDepth: 0.45,
      });
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: dur,
        attack: 0.03,
        peak: 0.18,
        filterType: 'bandpass',
        startFreq: 360,
        endFreq: 1100,
        q: 2.2,
      });
      break;
    }

    case 'watcher_spore': {
      // Spore Owl Scout Call: soft fluttering wing whoosh + hollow bioluminescent nocturnal owl-flute echo
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.16,
        attack: 0.02,
        peak: 0.14,
        filterType: 'bandpass',
        startFreq: 380,
        endFreq: 960,
        q: 3.0,
      });
      // First hollow flute-owl note
      playOsc(ctx, out, now + 0.02, {
        type: 'sine',
        startFreq: 620,
        midFreq: 560,
        midAt: 0.08,
        endFreq: 490,
        attack: 0.022,
        duration: 0.16,
        peak: 0.13,
      });
      // Soft echoing second owl note
      playOsc(ctx, out, now + 0.15, {
        type: 'sine',
        startFreq: 520,
        endFreq: 425,
        attack: 0.025,
        duration: 0.2,
        peak: 0.11,
      });
      break;
    }

    case 'unit_lost_bio':
    case 'enemy_killed_bio': {
      // Clean wet organic burst (resonant squelch + soft visceral drop, zero harsh fizz)
      const p = jitter(kind === 'unit_lost_bio' ? 0.9 : 1.06, 0.07);
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.15,
        attack: 0.005,
        peak: 0.21,
        filterType: 'bandpass',
        startFreq: 840 * p,
        endFreq: 210 * p,
        q: 4.2,
      });
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 235 * p,
        endFreq: 92 * p,
        attack: 0.005,
        duration: 0.12,
        peak: 0.14,
      });
      break;
    }

    case 'building_destroyed_bio': {
      // Deep organic plantation timber & root collapse (warm resonant rumble + snapping roots)
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.46,
        attack: 0.014,
        peak: 0.27,
        filterType: 'lowpass',
        startFreq: 540,
        endFreq: 95,
        q: 2.2,
      });
      playOsc(ctx, out, now, {
        type: 'triangle',
        startFreq: 135,
        endFreq: 54,
        attack: 0.01,
        duration: 0.3,
        peak: 0.17,
        filterType: 'lowpass',
        filterFreq: 320,
      });
      break;
    }

    // =========================================================================
    // LOTUS MONKS (Martial Air-Whips, Focused Chi Orbs, Warm Spiritual Temple)
    // =========================================================================
    case 'chi_strike': {
      // Acolyte (0.70s cd): Swift martial arts air-whip + grounded palm/staff impact!
      const p = jitter(1.0, 0.06);
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.068,
        attack: 0.005,
        peak: 0.17,
        filterType: 'bandpass',
        startFreq: 640 * p,
        endFreq: 1680 * p,
        q: 2.8,
      });
      playWoodenStrike(ctx, out, res, now + 0.016, 375 * p, 0.18);
      playOsc(ctx, out, now + 0.018, {
        type: 'sine',
        startFreq: 587.33 * p,
        attack: 0.008,
        duration: 0.09,
        peak: 0.055,
      });
      break;
    }

    case 'chi_orb': {
      // Channeler / Sky Monk / Obelisk (0.78–0.85s cd): Zenyatta-inspired focused chi orb!
      // Silky breath-push + clean warm spiritual orb flick (pleasant & iconic, NOT a xylophone!)
      const p = jitter(1.0, 0.045);
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.085,
        attack: 0.006,
        peak: 0.12,
        filterType: 'bandpass',
        startFreq: 1120 * p,
        endFreq: 520 * p,
        q: 3.2,
      });
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 660 * p,
        endFreq: 390 * p,
        attack: 0.006,
        duration: 0.125,
        peak: 0.14,
      });
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 990 * p,
        endFreq: 585 * p,
        attack: 0.005,
        duration: 0.095,
        peak: 0.065,
      });
      break;
    }

    case 'chi_wave': {
      // Lotus Sage (1.25s cd, AoE): Sweeping crescent wave of spiritual wind + singing-bowl wash!
      const p = jitter(1.0, 0.04);
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.25,
        attack: 0.025,
        peak: 0.2,
        filterType: 'bandpass',
        startFreq: 360 * p,
        midFreq: 1380 * p,
        midAt: 0.095,
        endFreq: 340 * p,
        q: 2.6,
      });
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 293.66 * p,
        endFreq: 246.94 * p,
        attack: 0.02,
        duration: 0.26,
        peak: 0.13,
      });
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 296.5 * p,
        endFreq: 249.5 * p,
        attack: 0.024,
        duration: 0.25,
        peak: 0.08,
      });
      break;
    }

    case 'astral_beam': {
      // Astral Avatar (0.95s cd, AoE): Majestic focused golden-pink spiritual energy beam!
      // Velvety harmonic beam projection + silky ionized air stream (zero harsh crackle!).
      const p = jitter(1.0, 0.03);
      playOsc(ctx, out, now, {
        type: 'triangle',
        startFreq: 220 * p,
        endFreq: 204 * p,
        attack: 0.02,
        duration: 0.27,
        peak: 0.15,
        filterType: 'lowpass',
        filterFreq: 1150,
        filterEndFreq: 680,
      });
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 330 * p,
        endFreq: 306 * p,
        attack: 0.022,
        duration: 0.27,
        peak: 0.11,
      });
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 660 * p,
        endFreq: 587 * p,
        attack: 0.025,
        duration: 0.24,
        peak: 0.065,
      });
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.25,
        attack: 0.02,
        peak: 0.11,
        filterType: 'bandpass',
        startFreq: 1250 * p,
        endFreq: 640 * p,
        q: 3.2,
      });
      break;
    }

    case 'chi_blink': {
      // Acolyte Teleport: silky inward wind-step zip + whisper-soft bronze arrival ping
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.115,
        attack: 0.05,
        peak: 0.17,
        filterType: 'bandpass',
        startFreq: 420,
        endFreq: 1950,
        q: 2.8,
      });
      playTempleBell(ctx, out, res, now + 0.058, 880.0, 0.18, 0.085);
      break;
    }

    case 'warp_in': {
      // Sanctuary Warp-In: gentle rising air-vortex blooming into warm spiritual temple resonance
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.25,
        attack: 0.06,
        peak: 0.13,
        filterType: 'bandpass',
        startFreq: 320,
        endFreq: 1220,
        q: 2.6,
      });
      playSingingBowl(ctx, out, now + 0.03, 440.0, 0.28, 0.11);
      playTempleBell(ctx, out, res, now + 0.11, 880.0, 0.3, 0.095);
      break;
    }

    case 'astral_storm': {
      // Astral Avatar Storm (16s cd): Deep bronze temple gong + sweeping swirling mystical tempest!
      playMetallicResonance(ctx, out, now, {
        baseFreq: 146.83,
        duration: 0.62,
        peak: 0.21,
        ratios: [1.0, 1.502, 2.18, 2.76],
      });
      // Swirling mystical wind vortex (smooth pink air with gentle 7 Hz gusting — zero static!)
      playPinkAir(ctx, out, res.pinkNoise, now + 0.02, {
        duration: 0.6,
        attack: 0.06,
        peak: 0.22,
        filterType: 'bandpass',
        startFreq: 380,
        midFreq: 1420,
        midAt: 0.22,
        endFreq: 480,
        q: 2.5,
        lfoRate: 7,
        lfoDepth: 0.55,
      });
      // Shimmering harmonic astral pulse inside the vortex
      playSingingBowl(ctx, out, now + 0.08, 587.33, 0.44, 0.09);
      playSingingBowl(ctx, out, now + 0.18, 880.0, 0.38, 0.075);
      break;
    }

    case 'chrono_meditation': {
      // Serene time-dilation wind swell + warm Tibetan singing-bowl bloom
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.4,
        attack: 0.12,
        peak: 0.14,
        filterType: 'bandpass',
        startFreq: 280,
        endFreq: 1080,
        q: 2.5,
      });
      playSingingBowl(ctx, out, now + 0.03, 293.66, 0.42, 0.13);
      playSingingBowl(ctx, out, now + 0.11, 440.0, 0.38, 0.11);
      break;
    }

    case 'third_eye': {
      // Solitary clear bronze temple bell opening cleanly into quiet awareness
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.22,
        attack: 0.06,
        peak: 0.085,
        filterType: 'bandpass',
        startFreq: 620,
        endFreq: 1320,
        q: 2.8,
      });
      playTempleBell(ctx, out, res, now, 659.25, 0.54, 0.18);
      break;
    }

    case 'shield_break': {
      // Halo / Protoss-inspired Chi Shield Collapse: clear descending energy-field power-down!
      const p = jitter(1.0, 0.04);
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 920 * p,
        endFreq: 215 * p,
        attack: 0.005,
        duration: 0.18,
        peak: 0.15,
        lfoRate: 24,
        lfoDepth: 0.45,
      });
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 1380 * p,
        endFreq: 320 * p,
        attack: 0.005,
        duration: 0.14,
        peak: 0.075,
      });
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.17,
        attack: 0.008,
        peak: 0.14,
        filterType: 'bandpass',
        startFreq: 1350 * p,
        endFreq: 320 * p,
        q: 2.4,
      });
      break;
    }

    case 'unit_lost_lotus':
    case 'enemy_killed_lotus': {
      // Calm spiritual energy sigh + receding warm bowl echo
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.21,
        attack: 0.015,
        peak: 0.15,
        filterType: 'bandpass',
        startFreq: 1050,
        endFreq: 280,
        q: 2.4,
      });
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 440,
        endFreq: 329.63,
        attack: 0.01,
        duration: 0.22,
        peak: 0.11,
      });
      break;
    }

    case 'building_destroyed_lotus': {
      // Warm stone/timber sanctuary collapse + deep fading bronze temple gong
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.46,
        attack: 0.015,
        peak: 0.24,
        filterType: 'lowpass',
        startFreq: 480,
        endFreq: 95,
      });
      playMetallicResonance(ctx, out, now, {
        baseFreq: 146.83,
        duration: 0.52,
        peak: 0.18,
        ratios: [1.0, 1.502, 2.21, 2.86],
      });
      break;
    }

    // =========================================================================
    // LOBBY SPACE AMBIENT EVENTS (4 Doppler Rockets + 4 Cosmic Falling Stars)
    // =========================================================================
    case 'lobby_rocket':
    case 'lobby_rocket_1':
    case 'lobby_rocket_2':
    case 'lobby_rocket_3':
    case 'lobby_rocket_4': {
      const variant =
        kind === 'lobby_rocket'
          ? `lobby_rocket_${1 + Math.floor(Math.random() * 4)}`
          : kind;
      const dir = pan > 0.05 ? -1 : pan < -0.05 ? 1 : Math.random() < 0.5 ? 1 : -1;

      if (variant === 'lobby_rocket_1') {
        const dur = 1.65;
        const fly = buildFlybyCurves({
          baseFreq: jitter(138, 0.06),
          speedRatio: 0.28,
          proximity: 0.34,
          peakGain: 0.14,
          dir,
        });
        const sweepOut = createDopplerPanner(ctx, bus, fly.panCurve, now, dur);
        playDopplerNoise(ctx, sweepOut, res?.pinkNoise, now, dur, {
          filterType: 'lowpass',
          freqCurve: fly.freqCurve,
          freqScale: 2.8,
          gainCurve: fly.gainCurve,
          gainScale: 1.2,
          q: 1.2,
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'sine',
          freqCurve: fly.freqCurve,
          gainCurve: fly.gainCurve,
          gainScale: 0.55,
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'triangle',
          freqCurve: fly.freqCurve,
          freqScale: 1.5,
          gainCurve: fly.gainCurve,
          gainScale: 0.18,
          filterType: 'lowpass',
          filterFreqCurve: fly.freqCurve.map((f) => safeFreq(f * 2.2)),
        });
      } else if (variant === 'lobby_rocket_2') {
        const dur = 1.05;
        const fly = buildFlybyCurves({
          baseFreq: jitter(240, 0.06),
          speedRatio: 0.44,
          proximity: 0.2,
          peakGain: 0.14,
          dir,
          centerOffset: -0.08,
        });
        const sweepOut = createDopplerPanner(ctx, bus, fly.panCurve, now, dur);
        playDopplerNoise(ctx, sweepOut, res?.pinkNoise, now, dur, {
          filterType: 'bandpass',
          freqCurve: fly.freqCurve,
          freqScale: 2.6,
          gainCurve: fly.gainCurve,
          gainScale: 1.15,
          q: 2.8,
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'triangle',
          freqCurve: fly.freqCurve,
          gainCurve: fly.gainCurve,
          gainScale: 0.42,
          filterType: 'lowpass',
          filterFreqCurve: fly.freqCurve.map((f) => safeFreq(f * 3.0)),
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'sine',
          freqCurve: fly.freqCurve,
          freqScale: 2.02,
          gainCurve: fly.gainCurve,
          gainScale: 0.16,
        });
      } else if (variant === 'lobby_rocket_3') {
        const dur = 2.4;
        const fly = buildFlybyCurves({
          steps: 48,
          baseFreq: jitter(78, 0.05),
          speedRatio: 0.2,
          proximity: 0.52,
          peakGain: 0.15,
          dir,
        });
        const sweepOut = createDopplerPanner(ctx, bus, fly.panCurve, now, dur);
        playDopplerNoise(ctx, sweepOut, res?.pinkNoise, now, dur, {
          filterType: 'lowpass',
          freqCurve: fly.freqCurve,
          freqScale: 2.6,
          gainCurve: fly.gainCurve,
          gainScale: 1.35,
          q: 1.0,
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'sine',
          freqCurve: fly.freqCurve,
          gainCurve: fly.gainCurve,
          gainScale: 0.72,
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'sine',
          freqCurve: fly.freqCurve,
          freqScale: 1.045,
          gainCurve: fly.gainCurve,
          gainScale: 0.45,
        });
      } else {
        const dur = 1.5;
        const fly = buildFlybyCurves({
          baseFreq: jitter(293.66, 0.04),
          speedRatio: 0.34,
          proximity: 0.28,
          peakGain: 0.11,
          dir,
        });
        const sweepOut = createDopplerPanner(ctx, bus, fly.panCurve, now, dur);
        playDopplerNoise(ctx, sweepOut, res?.pinkNoise, now, dur, {
          filterType: 'bandpass',
          freqCurve: fly.freqCurve,
          freqScale: 1.8,
          gainCurve: fly.gainCurve,
          gainScale: 0.85,
          q: 3.4,
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'sine',
          freqCurve: fly.freqCurve,
          gainCurve: fly.gainCurve,
          gainScale: 0.55,
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'sine',
          freqCurve: fly.freqCurve,
          freqScale: 1.498,
          gainCurve: fly.gainCurve,
          gainScale: 0.32,
        });
      }
      break;
    }

    case 'lobby_star':
    case 'lobby_star_1':
    case 'lobby_star_2':
    case 'lobby_star_3':
    case 'lobby_star_4': {
      const variant =
        kind === 'lobby_star'
          ? `lobby_star_${1 + Math.floor(Math.random() * 4)}`
          : kind;
      const dir = pan > 0.05 ? -1 : pan < -0.05 ? 1 : Math.random() < 0.5 ? 1 : -1;

      if (variant === 'lobby_star_1') {
        const dur = 1.18;
        const fall = buildFlybyCurves({
          steps: 44,
          baseFreq: jitter(2250, 0.06),
          speedRatio: 0.38,
          proximity: 0.24,
          peakGain: 0.11,
          dir,
          centerOffset: -0.1,
          freqFallRatio: 0.32,
        });
        const sweepOut = createDopplerPanner(ctx, bus, fall.panCurve, now, dur);
        playDopplerNoise(ctx, sweepOut, res?.pinkNoise, now, dur, {
          filterType: 'bandpass',
          freqCurve: fall.freqCurve,
          freqScale: 1.25,
          gainCurve: fall.gainCurve,
          gainScale: 1.65,
          q: 11.5,
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'sine',
          freqCurve: fall.freqCurve,
          gainCurve: fall.gainCurve,
          gainScale: 0.45,
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'sine',
          freqCurve: fall.freqCurve,
          freqScale: 1.503,
          gainCurve: fall.gainCurve,
          gainScale: 0.16,
        });
      } else if (variant === 'lobby_star_2') {
        const dur = 1.78;
        const fall = buildFlybyCurves({
          steps: 48,
          baseFreq: jitter(1480, 0.05),
          speedRatio: 0.26,
          proximity: 0.44,
          peakGain: 0.1,
          dir,
          freqFallRatio: 0.22,
        });
        const sweepOut = createDopplerPanner(ctx, bus, fall.panCurve, now, dur);
        playDopplerNoise(ctx, sweepOut, res?.pinkNoise, now, dur, {
          filterType: 'bandpass',
          freqCurve: fall.freqCurve,
          freqScale: 1.5,
          gainCurve: fall.gainCurve,
          gainScale: 1.35,
          q: 8.5,
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'sine',
          freqCurve: fall.freqCurve,
          gainCurve: fall.gainCurve,
          gainScale: 0.42,
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'sine',
          freqCurve: fall.freqCurve,
          freqScale: 1.006,
          gainCurve: fall.gainCurve,
          gainScale: 0.34,
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'sine',
          freqCurve: fall.freqCurve,
          freqScale: 2.0,
          gainCurve: fall.gainCurve,
          gainScale: 0.14,
        });
      } else if (variant === 'lobby_star_3') {
        const dur = 1.55;
        const fall = buildFlybyCurves({
          steps: 48,
          baseFreq: jitter(1720, 0.05),
          speedRatio: 0.46,
          proximity: 0.22,
          peakGain: 0.13,
          dir,
          centerOffset: -0.05,
          freqFallRatio: 0.42,
        });
        const sweepOut = createDopplerPanner(ctx, bus, fall.panCurve, now, dur);
        playDopplerNoise(ctx, sweepOut, res?.pinkNoise, now, dur, {
          filterType: 'bandpass',
          freqCurve: fall.freqCurve,
          freqScale: 0.92,
          gainCurve: fall.gainCurve,
          gainScale: 1.55,
          q: 5.2,
        });
        playDopplerOsc(ctx, sweepOut, now, dur, {
          type: 'sine',
          freqCurve: fall.freqCurve,
          gainCurve: fall.gainCurve,
          gainScale: 0.36,
        });
        playOsc(ctx, sweepOut, now + dur * 0.24, {
          type: 'sine',
          startFreq: 86,
          endFreq: 54,
          attack: dur * 0.24,
          duration: dur * 0.68,
          peak: 0.09,
        });
      } else {
        const dur1 = 1.35;
        const fall1 = buildFlybyCurves({
          steps: 42,
          baseFreq: jitter(2550, 0.05),
          speedRatio: 0.36,
          proximity: 0.26,
          peakGain: 0.1,
          dir,
          centerOffset: -0.14,
          freqFallRatio: 0.34,
        });
        const sweep1 = createDopplerPanner(ctx, bus, fall1.panCurve, now, dur1);
        playDopplerNoise(ctx, sweep1, res?.pinkNoise, now, dur1, {
          filterType: 'bandpass',
          freqCurve: fall1.freqCurve,
          freqScale: 1.15,
          gainCurve: fall1.gainCurve,
          gainScale: 1.45,
          q: 12.0,
        });
        playDopplerOsc(ctx, sweep1, now, dur1, {
          type: 'sine',
          freqCurve: fall1.freqCurve,
          gainCurve: fall1.gainCurve,
          gainScale: 0.38,
        });

        const splitAt = now + 0.32;
        const dur2 = 1.25;
        const fall2 = buildFlybyCurves({
          steps: 40,
          baseFreq: jitter(1880, 0.05),
          speedRatio: 0.32,
          proximity: 0.32,
          peakGain: 0.08,
          dir,
          centerOffset: 0.12,
          freqFallRatio: 0.36,
        });
        const sweep2 = createDopplerPanner(ctx, bus, fall2.panCurve, splitAt, dur2);
        playDopplerNoise(ctx, sweep2, res?.pinkNoise, splitAt, dur2, {
          filterType: 'bandpass',
          freqCurve: fall2.freqCurve,
          freqScale: 1.18,
          gainCurve: fall2.gainCurve,
          gainScale: 1.3,
          q: 10.5,
        });
        playDopplerOsc(ctx, sweep2, splitAt, dur2, {
          type: 'sine',
          freqCurve: fall2.freqCurve,
          gainCurve: fall2.gainCurve,
          gainScale: 0.32,
        });
      }
      break;
    }

    // =========================================================================
    // SHARED MACRO, ALERTS & MUSICAL STINGERS (100% NON-VOCAL)
    // =========================================================================
    case 'build_start': {
      if (fac === 'lotus') {
        playWoodenStrike(ctx, out, res, now, 390, 0.17);
        playPinkAir(ctx, out, res.pinkNoise, now, {
          duration: 0.14,
          attack: 0.02,
          peak: 0.11,
          filterType: 'bandpass',
          startFreq: 520,
          endFreq: 1250,
          q: 2.4,
        });
      } else if (fac === 'swarm') {
        playPinkAir(ctx, out, res.pinkNoise, now, {
          duration: 0.14,
          attack: 0.01,
          peak: 0.18,
          filterType: 'bandpass',
          startFreq: 380,
          endFreq: 940,
          q: 3.6,
        });
      } else {
        playMetallicResonance(ctx, out, now, {
          baseFreq: 420,
          duration: 0.095,
          peak: 0.14,
          ratios: [1.0, 1.56, 2.38],
        });
      }
      break;
    }

    case 'salvage': {
      playMetallicResonance(ctx, out, now, {
        baseFreq: 310,
        duration: 0.09,
        peak: 0.13,
        ratios: [1.0, 1.44, 2.12],
      });
      playPinkAir(ctx, out, res.pinkNoise, now, {
        duration: 0.14,
        attack: 0.008,
        peak: 0.14,
        filterType: 'bandpass',
        startFreq: 920,
        endFreq: 280,
      });
      break;
    }

    case 'countdown_tick': {
      const f = urgent ? 1174.66 : 880.0;
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: f,
        attack: 0.003,
        duration: 0.05,
        peak: urgent ? 0.16 : 0.11,
      });
      break;
    }

    case 'building_complete': {
      if (fac === 'lotus') {
        playTempleBell(ctx, out, res, now, 587.33, 0.28, 0.14);
        playTempleBell(ctx, out, res, now + 0.09, 880.0, 0.32, 0.14);
      } else if (fac === 'swarm') {
        // Warm organic hollow-wood bloom marimba + leafy rustle for Verdant plantations
        playWoodenStrike(ctx, out, res, now, 440.0, 0.15);
        playWoodenStrike(ctx, out, res, now + 0.085, 659.25, 0.15);
        playOsc(ctx, out, now + 0.085, {
          type: 'sine',
          startFreq: 659.25,
          attack: 0.01,
          duration: 0.24,
          peak: 0.11,
        });
      } else {
        playChimeNotes(ctx, out, now, [587.33, 880.0], {
          stepSec: 0.085,
          noteDur: 0.2,
          peak: 0.16,
          type: 'triangle',
        });
      }
      break;
    }

    case 'unit_ready': {
      if (fac === 'lotus') {
        playSingingBowl(ctx, out, now, 739.99, 0.2, 0.12);
        playSingingBowl(ctx, out, now + 0.065, 880.0, 0.22, 0.12);
      } else if (fac === 'swarm') {
        // Crisp organic botanical double-pluck for Verdant mutant spawns
        playOsc(ctx, out, now, { type: 'sine', startFreq: 523.25, attack: 0.006, duration: 0.13, peak: 0.13 });
        playOsc(ctx, out, now + 0.06, { type: 'sine', startFreq: 783.99, attack: 0.006, duration: 0.16, peak: 0.13 });
        playPinkAir(ctx, out, res.pinkNoise, now, {
          duration: 0.075,
          attack: 0.006,
          peak: 0.08,
          filterType: 'bandpass',
          startFreq: 760,
          endFreq: 1320,
          q: 3.0,
        });
      } else {
        playChimeNotes(ctx, out, now, [739.99, 880.0], {
          stepSec: 0.065,
          noteDur: 0.15,
          peak: 0.14,
          type: 'triangle',
        });
      }
      break;
    }

    case 'upgrade_complete': {
      playChimeNotes(ctx, out, now, [587.33, 739.99, 880.0, 1174.66], {
        stepSec: 0.072,
        noteDur: 0.22,
        peak: 0.16,
        type: 'triangle',
      });
      playOsc(ctx, out, now + 0.216, {
        type: 'sine',
        startFreq: 587.33,
        attack: 0.015,
        duration: 0.26,
        peak: 0.12,
      });
      break;
    }

    case 'watchtower_captured': {
      playChimeNotes(ctx, out, now, [440.0, 587.33, 659.25, 880.0], {
        stepSec: 0.07,
        noteDur: 0.24,
        peak: 0.16,
        type: 'sine',
      });
      playOsc(ctx, out, now + 0.21, {
        type: 'triangle',
        startFreq: 1318.51,
        attack: 0.01,
        duration: 0.26,
        peak: 0.09,
      });
      break;
    }

    case 'match_start': {
      playChimeNotes(ctx, out, now, [293.66, 440.0, 587.33], {
        stepSec: 0.085,
        noteDur: 0.26,
        peak: 0.18,
        type: 'triangle',
        filterFreq: 2400,
      });
      playOsc(ctx, out, now + 0.17, {
        type: 'sine',
        startFreq: 146.83,
        attack: 0.012,
        duration: 0.3,
        peak: 0.15,
      });
      break;
    }

    case 'overtime': {
      for (let i = 0; i < 2; i++) {
        const t = now + i * 0.28;
        playOsc(ctx, out, t, {
          type: 'sawtooth',
          startFreq: 587.33,
          endFreq: 880.0,
          attack: 0.018,
          duration: 0.24,
          peak: 0.16,
          filterType: 'lowpass',
          filterFreq: 2000,
        });
        playOsc(ctx, out, t, {
          type: 'triangle',
          startFreq: 293.66,
          attack: 0.012,
          duration: 0.25,
          peak: 0.16,
        });
      }
      break;
    }

    case 'tiebreaker': {
      const notes = [659.25, 587.33, 880.0];
      for (let i = 0; i < notes.length; i++) {
        const t = now + i * 0.2;
        playOsc(ctx, out, t, {
          type: 'sawtooth',
          startFreq: notes[i],
          endFreq: notes[i] * 0.96,
          attack: 0.012,
          duration: i === 2 ? 0.34 : 0.17,
          peak: 0.16,
          filterType: 'lowpass',
          filterFreq: 2200,
        });
        playOsc(ctx, out, t, {
          type: 'triangle',
          startFreq: 146.83,
          endFreq: 73.42,
          attack: 0.008,
          duration: 0.2,
          peak: 0.17,
        });
      }
      break;
    }

    case 'victory': {
      const lead = [
        { f: 587.33, t: 0.0, dur: 0.13 },
        { f: 739.99, t: 0.12, dur: 0.13 },
        { f: 880.0, t: 0.24, dur: 0.15 },
        { f: 1174.66, t: 0.38, dur: 0.65 },
      ];
      for (const n of lead) {
        playOsc(ctx, out, now + n.t, {
          type: 'triangle',
          startFreq: n.f,
          attack: 0.012,
          duration: n.dur,
          peak: 0.2,
          filterType: 'lowpass',
          filterFreq: 3200,
        });
        playOsc(ctx, out, now + n.t, {
          type: 'sawtooth',
          startFreq: n.f * 0.5,
          attack: 0.015,
          duration: n.dur,
          peak: 0.08,
          filterType: 'lowpass',
          filterFreq: 1500,
        });
      }
      playOsc(ctx, out, now + 0.38, { type: 'sine', startFreq: 587.33, attack: 0.02, duration: 0.68, peak: 0.14 });
      playOsc(ctx, out, now + 0.38, { type: 'sine', startFreq: 880.0, attack: 0.02, duration: 0.66, peak: 0.12 });
      break;
    }

    case 'defeat': {
      const seq = [
        { f: 392.0, t: 0.0, dur: 0.2 },
        { f: 349.23, t: 0.22, dur: 0.2 },
        { f: 329.63, t: 0.44, dur: 0.22 },
        { f: 293.66, t: 0.66, dur: 0.44 },
      ];
      for (const n of seq) {
        playOsc(ctx, out, now + n.t, {
          type: 'sawtooth',
          startFreq: n.f,
          endFreq: n.f * 0.985,
          attack: 0.018,
          duration: n.dur,
          peak: 0.14,
          filterType: 'lowpass',
          filterFreq: 1100,
          filterEndFreq: 520,
        });
        playOsc(ctx, out, now + n.t, {
          type: 'triangle',
          startFreq: n.f * 0.5,
          attack: 0.02,
          duration: n.dur,
          peak: 0.14,
        });
      }
      break;
    }

    // =========================================================================
    // UI & FACTION ORDER FEEDBACK (100% NON-VOCAL, ZERO HARSH STATIC)
    // =========================================================================
    case 'select': {
      if (fac === 'lotus') {
        playWoodenStrike(ctx, out, res, now, 540, 0.12);
      } else if (fac === 'swarm') {
        playPinkAir(ctx, out, res.pinkNoise, now, {
          duration: 0.036,
          attack: 0.002,
          peak: 0.13,
          filterType: 'bandpass',
          startFreq: 1450,
          endFreq: 780,
          q: 3.5,
        });
      } else {
        playOsc(ctx, out, now, {
          type: 'triangle',
          startFreq: 740,
          endFreq: 1020,
          attack: 0.003,
          duration: 0.045,
          peak: 0.11,
        });
      }
      break;
    }

    case 'move':
    case 'rally': {
      if (fac === 'lotus') {
        playWoodenStrike(ctx, out, res, now, 490, 0.11);
        playPinkAir(ctx, out, res.pinkNoise, now + 0.01, {
          duration: 0.065,
          attack: 0.01,
          peak: 0.07,
          filterType: 'bandpass',
          startFreq: 700,
          endFreq: 1250,
          q: 2.6,
        });
      } else if (fac === 'swarm') {
        playPinkAir(ctx, out, res.pinkNoise, now, {
          duration: 0.062,
          attack: 0.005,
          peak: 0.13,
          filterType: 'bandpass',
          startFreq: 520,
          endFreq: 1200,
          q: 3.6,
        });
      } else {
        playOsc(ctx, out, now, {
          type: 'sine',
          startFreq: 510,
          endFreq: 760,
          attack: 0.004,
          duration: 0.075,
          peak: 0.12,
        });
      }
      break;
    }

    case 'attack_move': {
      if (fac === 'lotus') {
        playWoodenStrike(ctx, out, res, now, 580, 0.13);
        playPinkAir(ctx, out, res.pinkNoise, now + 0.012, {
          duration: 0.075,
          attack: 0.01,
          peak: 0.095,
          filterType: 'bandpass',
          startFreq: 860,
          endFreq: 1850,
          q: 2.8,
        });
      } else if (fac === 'swarm') {
        playPinkAir(ctx, out, res.pinkNoise, now, {
          duration: 0.055,
          attack: 0.003,
          peak: 0.14,
          filterType: 'bandpass',
          startFreq: 1550,
          endFreq: 680,
          q: 3.0,
        });
      } else {
        playChimeNotes(ctx, out, now, [660, 980], {
          stepSec: 0.04,
          noteDur: 0.065,
          peak: 0.12,
          type: 'triangle',
        });
      }
      break;
    }

    case 'confirm': {
      playChimeNotes(ctx, out, now, [587.33, 880.0], {
        stepSec: 0.048,
        noteDur: 0.095,
        peak: 0.12,
        type: 'sine',
      });
      break;
    }

    case 'place': {
      playMetallicResonance(ctx, out, now, {
        baseFreq: 360,
        duration: 0.075,
        peak: 0.13,
        ratios: [1.0, 1.6, 2.4],
      });
      break;
    }

    case 'cancel': {
      playOsc(ctx, out, now, {
        type: 'triangle',
        startFreq: 460,
        endFreq: 220,
        attack: 0.005,
        duration: 0.1,
        peak: 0.13,
      });
      break;
    }

    case 'error_resources': {
      playChimeNotes(ctx, out, now, [205, 165], {
        stepSec: 0.075,
        noteDur: 0.095,
        peak: 0.15,
        type: 'sawtooth',
        filterFreq: 760,
      });
      break;
    }

    case 'error_supply': {
      playOsc(ctx, out, now, { type: 'triangle', startFreq: 245, endFreq: 135, attack: 0.005, duration: 0.085, peak: 0.17 });
      playOsc(ctx, out, now + 0.085, { type: 'triangle', startFreq: 205, endFreq: 118, attack: 0.005, duration: 0.095, peak: 0.17 });
      break;
    }

    case 'error': {
      playChimeNotes(ctx, out, now, [220, 160], {
        stepSec: 0.07,
        noteDur: 0.1,
        peak: 0.14,
        type: 'sawtooth',
        filterFreq: 850,
      });
      break;
    }

    case 'click':
    default: {
      playOsc(ctx, out, now, {
        type: 'sine',
        startFreq: 640,
        endFreq: 840,
        attack: 0.003,
        duration: 0.045,
        peak: 0.1,
      });
      break;
    }
  }
}
