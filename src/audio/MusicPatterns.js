/**
 * Procedural 1-minute multi-section music arrangements & note helpers for Starfront.
 *
 * Orbit Lobby uses quiet space with occasional random rocket flybys / falling stars.
 * Match tracks:
 *  - `battle`:     122 BPM, 32 bars (~1:03) — Deployment -> Hook -> Tactical Breakdown -> Climax
 *  - `overtime`:   138 BPM, 36 bars (~1:03) — Ignition -> Overtime Hook -> Pressure Bridge -> Overdrive Drop -> Finale
 *  - `tiebreaker`: 148 BPM, 16 bars (~0:26) — Relentless Sudden-Death Climax
 *
 * Editable live inside the local dev soundboard (`npm run soundboard`).
 * Node.js ESM-safe (zero DOM/window references).
 */

const PITCH_CLASSES = Object.freeze([
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
]);

export const NOTE_TABLE = Object.freeze((() => {
  const list = [];
  for (let midi = 28; midi <= 88; midi++) {
    // E1 (41.2 Hz) through E6 (1318.51 Hz)
    const name = `${PITCH_CLASSES[midi % 12]}${Math.floor(midi / 12) - 1}`;
    const freq = Math.round(440 * Math.pow(2, (midi - 69) / 12) * 100) / 100;
    list.push(Object.freeze({ name, midi, freq }));
  }
  return list;
})());

const FREQ_BY_NAME = Object.freeze(
  NOTE_TABLE.reduce((acc, n) => {
    acc[n.name] = n.freq;
    return acc;
  }, Object.create(null))
);

export function noteNameToFreq(name) {
  if (!name || name === 'REST' || name === '-') return null;
  const key = String(name).trim().toUpperCase();
  return Object.hasOwn(FREQ_BY_NAME, key) ? FREQ_BY_NAME[key] : null;
}

export function freqToNoteName(freq) {
  const hz = Number(freq);
  if (!Number.isFinite(hz) || hz <= 0) return 'REST';
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  const clamped = Math.max(28, Math.min(88, midi));
  return `${PITCH_CLASSES[clamped % 12]}${Math.floor(clamped / 12) - 1}`;
}

export function nudgeFreqSemitones(freq, deltaSemitones, minMidi = 28, maxMidi = 88) {
  const hz = Number(freq);
  if (!Number.isFinite(hz) || hz <= 0) {
    const mid = Math.round((minMidi + maxMidi) / 2);
    return NOTE_TABLE.find((n) => n.midi === mid)?.freq ?? 440;
  }
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  const next = Math.max(minMidi, Math.min(maxMidi, midi + deltaSemitones));
  return NOTE_TABLE.find((n) => n.midi === next)?.freq ?? hz;
}

export function getTrackDurationSec(track) {
  if (!track || !Number.isFinite(track.bpm) || track.bpm <= 0) return 0;
  const bars = Array.isArray(track.arrangement) && track.arrangement.length > 0 ? track.arrangement.length : 1;
  return bars * 4 * (60 / track.bpm);
}

export const DEFAULT_MUSIC_PATTERNS = Object.freeze({
  battle: {
    bpm: 122,
    primarySection: 'B1',
    bass: [73.42, 73.42, null, 73.42, 87.31, null, 73.42, 65.41, 73.42, 73.42, null, 98, 87.31, null, 65.41, 65.41],
    motif: [587.33, null, null, 659.25, null, null, 523.25, null, 440, null, 523.25, null, 587.33, null, null, null],
    kickSteps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0],
    hatSteps: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1],
    arrangement: [
      'A1', 'A2', 'A1', 'A2', 'A1', 'A2', 'A1', 'A3',
      'B1', 'B2', 'B1', 'B2', 'B1', 'B2', 'B1', 'B3',
      'C1', 'C2', 'C1', 'C2', 'C1', 'C2', 'C1', 'C3',
      'D1', 'D2', 'D1', 'D2', 'D1', 'D2', 'D1', 'D3',
    ],
    sections: {
      A1: {
        label: 'A1 · Deployment Groove',
        padRoot: null,
        bass: [73.42, 73.42, null, 73.42, 87.31, null, 73.42, 65.41, 73.42, 73.42, null, 98, 87.31, null, 65.41, 65.41],
        motif: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
        counter: [293.66, null, null, 220, null, null, 293.66, null, 261.63, null, null, 220, null, null, 261.63, null],
        kickSteps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
        snareSteps: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        hatSteps: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
      },
      A2: {
        label: 'A2 · Groove Answer (Bb -> C)',
        padRoot: null,
        bass: [58.27, 58.27, null, 58.27, 73.42, null, 58.27, null, 65.41, 65.41, null, 82.41, 98, null, 65.41, 65.41],
        motif: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
        counter: [349.23, null, null, 293.66, null, null, 349.23, null, 329.63, null, null, 261.63, null, null, 329.63, null],
        kickSteps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        hatSteps: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1],
      },
      A3: {
        label: 'A3 · Intro Lift Fill',
        padRoot: null,
        bass: [58.27, 58.27, null, 58.27, 65.41, null, 65.41, null, 82.41, null, 98, null, 110, null, 65.41, 65.41],
        motif: [null, null, null, null, null, null, null, null, 440, null, 523.25, null, 587.33, null, 659.25, null],
        counter: [349.23, null, 293.66, null, 329.63, null, 261.63, null, 329.63, null, 392, null, 440, null, null, null],
        kickSteps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1],
        hatSteps: [0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 1],
      },
      B1: {
        label: 'B1 · Main Battle Hook',
        padRoot: 146.83,
        bass: [73.42, 73.42, null, 73.42, 87.31, null, 73.42, 65.41, 73.42, 73.42, null, 98, 87.31, null, 65.41, 65.41],
        motif: [587.33, null, null, 659.25, null, null, 523.25, null, 440, null, 523.25, null, 587.33, null, null, null],
        counter: [293.66, null, 349.23, null, 440, null, 349.23, null, 293.66, null, 392, null, 349.23, null, 261.63, null],
        kickSteps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hatSteps: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1],
      },
      B2: {
        label: 'B2 · Main Hook Answer',
        padRoot: 116.54,
        bass: [58.27, 58.27, null, 58.27, 73.42, null, 58.27, null, 65.41, 65.41, null, 98, 87.31, null, 65.41, 55],
        motif: [698.46, null, null, 659.25, null, null, 587.33, null, 523.25, null, 659.25, null, 440, null, null, null],
        counter: [349.23, null, 293.66, null, 466.16, null, 349.23, null, 329.63, null, 392, null, 329.63, null, 261.63, null],
        kickSteps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hatSteps: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1],
      },
      B3: {
        label: 'B3 · Pre-Bridge Turnaround',
        padRoot: 130.81,
        bass: [98, 98, null, 87.31, 73.42, null, 65.41, null, 55, 55, null, 65.41, 73.42, null, 65.41, null],
        motif: [783.99, null, 698.46, null, 659.25, null, 523.25, null, 440, null, 523.25, null, 659.25, null, null, null],
        counter: [392, null, 349.23, null, 329.63, null, 261.63, null, 220, null, 261.63, null, 329.63, null, null, null],
        kickSteps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0],
        hatSteps: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
      },
      C1: {
        label: 'C1 · Tactical Breakdown (Dm9)',
        padRoot: 146.83,
        bass: [73.42, null, null, null, 73.42, null, 110, null, 73.42, null, null, 65.41, 73.42, null, null, null],
        motif: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
        counter: [293.66, null, 349.23, null, 440, null, 523.25, null, 440, null, 349.23, null, 329.63, null, 293.66, null],
        kickSteps: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        hatSteps: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
      },
      C2: {
        label: 'C2 · Breakdown Shift (Bb -> C)',
        padRoot: 116.54,
        bass: [58.27, null, null, null, 58.27, null, 87.31, null, 65.41, null, null, null, 65.41, null, 98, null],
        motif: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
        counter: [293.66, null, 349.23, null, 466.16, null, 440, null, 392, null, 329.63, null, 523.25, null, 392, null],
        kickSteps: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        hatSteps: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
      },
      C3: {
        label: 'C3 · Climax Build-Up',
        padRoot: 130.81,
        bass: [65.41, null, 65.41, null, 73.42, null, 73.42, null, 87.31, 87.31, 98, 98, 110, 110, 130.81, 130.81],
        motif: [null, null, null, null, 440, null, 523.25, null, 587.33, null, 659.25, null, 698.46, null, 783.99, null],
        counter: [329.63, null, 392, null, 349.23, null, 440, null, 392, null, 440, null, 523.25, null, 587.33, null],
        kickSteps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 1],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 1, 1, 1],
        hatSteps: [0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1],
      },
      D1: {
        label: 'D1 · Full Skirmish Climax',
        padRoot: 146.83,
        bass: [73.42, 73.42, 146.83, 73.42, 87.31, null, 73.42, 65.41, 73.42, 73.42, 146.83, 98, 87.31, null, 65.41, 65.41],
        motif: [587.33, null, null, 659.25, null, 698.46, 659.25, 587.33, 523.25, null, 440, null, 587.33, null, 698.46, null],
        counter: [293.66, null, 440, null, 349.23, null, 440, null, 293.66, null, 392, null, 349.23, null, 329.63, null],
        kickSteps: [1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
        hatSteps: [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1],
      },
      D2: {
        label: 'D2 · Climax Hero Answer',
        padRoot: 116.54,
        bass: [58.27, 58.27, 116.54, 58.27, 73.42, null, 58.27, null, 65.41, 65.41, 130.81, 98, 87.31, null, 65.41, 55],
        motif: [783.99, null, null, 698.46, null, 659.25, 587.33, 523.25, 659.25, null, null, 587.33, 523.25, null, 440, null],
        counter: [349.23, null, 466.16, null, 349.23, null, 293.66, null, 329.63, null, 392, null, 329.63, null, 261.63, null],
        kickSteps: [1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hatSteps: [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1],
      },
      D3: {
        label: 'D3 · Climax Loop Turnaround',
        padRoot: 110.0,
        bass: [98, 98, null, 87.31, 82.41, null, 73.42, null, 65.41, 65.41, null, 58.27, 55, null, 65.41, 65.41],
        motif: [880, null, 783.99, null, 698.46, null, 659.25, null, 587.33, null, 523.25, null, 440, null, null, null],
        counter: [392, null, 349.23, null, 329.63, null, 293.66, null, 261.63, null, 293.66, null, 329.63, null, null, null],
        kickSteps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1],
        hatSteps: [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 1, 0],
      },
    },
  },

  overtime: {
    bpm: 138,
    primarySection: 'B1',
    bass: [73.42, 146.83, 73.42, 146.83, 65.41, 130.81, 65.41, 130.81, 58.27, 116.54, 58.27, 116.54, 55, 110, 65.41, 130.81],
    motif: [587.33, null, 659.25, null, 698.46, null, 659.25, 587.33, 523.25, null, 587.33, null, 659.25, null, 880, null],
    kickSteps: [1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0],
    hatSteps: [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1],
    arrangement: [
      'A1', 'A2', 'A1', 'A2',
      'B1', 'B2', 'B1', 'B2', 'B1', 'B2', 'B1', 'B3',
      'C1', 'C2', 'C1', 'C2', 'C1', 'C2', 'C1', 'C3',
      'D1', 'D2', 'D1', 'D2', 'D1', 'D2', 'D1', 'D3',
      'B1', 'B2', 'D1', 'D2', 'A1', 'A2', 'D1', 'D3',
    ],
    sections: {
      A1: {
        label: 'A1 · 2X Ignition Octave Bass',
        padRoot: null,
        bass: [73.42, 146.83, 73.42, 146.83, 65.41, 130.81, 65.41, 130.81, 58.27, 116.54, 58.27, 116.54, 55, 110, 65.41, 130.81],
        motif: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
        counter: [293.66, null, null, 349.23, null, null, 329.63, null, 293.66, null, null, 349.23, null, null, 392, null],
        kickSteps: [1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hatSteps: [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0],
      },
      A2: {
        label: 'A2 · Ignition Drive Lift',
        padRoot: null,
        bass: [58.27, 116.54, 58.27, 116.54, 65.41, 130.81, 65.41, 130.81, 73.42, 146.83, 87.31, 174.61, 82.41, 164.81, 65.41, 130.81],
        motif: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
        counter: [349.23, null, null, 392, null, null, 440, null, 349.23, null, null, 440, null, null, 329.63, null],
        kickSteps: [1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
        hatSteps: [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1],
      },
      B1: {
        label: 'B1 · Signature Overtime Hook',
        padRoot: null,
        bass: [73.42, 146.83, 73.42, 146.83, 65.41, 130.81, 65.41, 130.81, 58.27, 116.54, 58.27, 116.54, 55, 110, 65.41, 130.81],
        motif: [587.33, null, 659.25, null, 698.46, null, 659.25, 587.33, 523.25, null, 587.33, null, 659.25, null, 880, null],
        counter: [293.66, null, 349.23, null, 329.63, null, 261.63, null, 293.66, null, 349.23, null, 329.63, null, 440, null],
        kickSteps: [1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hatSteps: [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1],
      },
      B2: {
        label: 'B2 · Overtime Hook Answer',
        padRoot: null,
        bass: [58.27, 116.54, 58.27, 116.54, 65.41, 130.81, 65.41, 130.81, 73.42, 146.83, 73.42, 146.83, 87.31, 174.61, 65.41, 130.81],
        motif: [783.99, null, 698.46, null, 659.25, null, 587.33, 523.25, 587.33, null, 698.46, null, 659.25, null, 523.25, null],
        counter: [349.23, null, 293.66, null, 329.63, null, 392, null, 349.23, null, 440, null, 392, null, 329.63, null],
        kickSteps: [1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hatSteps: [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1],
      },
      B3: {
        label: 'B3 · Hook Drop-Out Transition',
        padRoot: null,
        bass: [98, 196, 98, null, 87.31, 174.61, 87.31, null, 82.41, 164.81, 65.41, null, 55, 110, 55, null],
        motif: [880, null, 783.99, null, 698.46, null, 659.25, null, 587.33, null, 523.25, null, 440, null, null, null],
        counter: [392, null, 349.23, null, 329.63, null, 293.66, null, 261.63, null, 220, null, null, null, null, null],
        kickSteps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0],
        hatSteps: [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0],
      },
      C1: {
        label: 'C1 · Pressure Pocket (Dm)',
        padRoot: null,
        bass: [73.42, null, 73.42, null, 73.42, 146.83, null, 73.42, 65.41, null, 65.41, null, 73.42, 146.83, null, 65.41],
        motif: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
        counter: [293.66, 349.23, 440, null, 293.66, 349.23, 523.25, null, 329.63, 392, 440, null, 349.23, 440, 587.33, null],
        kickSteps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
        snareSteps: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        hatSteps: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1],
      },
      C2: {
        label: 'C2 · Pressure Pocket (Bb -> A)',
        padRoot: null,
        bass: [58.27, null, 58.27, null, 58.27, 116.54, null, 58.27, 55, null, 55, null, 65.41, 130.81, null, 55],
        motif: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
        counter: [293.66, 349.23, 466.16, null, 349.23, 440, 466.16, null, 329.63, 440, 523.25, null, 392, 440, 523.25, null],
        kickSteps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hatSteps: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 1],
      },
      C3: {
        label: 'C3 · Overdrive Riser Build',
        padRoot: null,
        bass: [58.27, 116.54, 65.41, 130.81, 73.42, 146.83, 82.41, 164.81, 87.31, 174.61, 98, 196, 110, 110, 130.81, 146.83],
        motif: [440, null, 523.25, null, 587.33, null, 659.25, null, 698.46, 783.99, 880, null, 880, 987.77, 1046.5, null],
        counter: [293.66, null, 329.63, null, 349.23, null, 392, null, 440, null, 523.25, null, 587.33, null, 659.25, null],
        kickSteps: [1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1, 1, 1, 1, 1],
        snareSteps: [0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1],
        hatSteps: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      },
      D1: {
        label: 'D1 · Full Overdrive Climax',
        padRoot: null,
        bass: [73.42, 146.83, 73.42, 146.83, 87.31, 174.61, 73.42, 146.83, 65.41, 130.81, 65.41, 130.81, 58.27, 116.54, 65.41, 130.81],
        motif: [880, null, 783.99, null, 698.46, null, 659.25, 698.46, 783.99, null, 698.46, null, 659.25, null, 587.33, null],
        counter: [440, null, 349.23, null, 440, null, 349.23, null, 392, null, 329.63, null, 349.23, null, 329.63, null],
        kickSteps: [1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
        hatSteps: [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1],
      },
      D2: {
        label: 'D2 · Overdrive Anthem Answer',
        padRoot: null,
        bass: [58.27, 116.54, 58.27, 116.54, 65.41, 130.81, 65.41, 130.81, 55, 110, 55, 110, 65.41, 130.81, 73.42, 146.83],
        motif: [698.46, null, 659.25, null, 587.33, null, 523.25, 587.33, 659.25, null, 783.99, null, 880, null, 1046.5, null],
        counter: [349.23, null, 466.16, null, 392, null, 329.63, null, 329.63, null, 440, null, 392, null, 440, null],
        kickSteps: [1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hatSteps: [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 1, 1, 1, 1],
      },
      D3: {
        label: 'D3 · Climax Turnaround Fill',
        padRoot: null,
        bass: [98, 196, 87.31, 174.61, 82.41, 164.81, 73.42, 146.83, 65.41, 130.81, 58.27, 116.54, 55, 110, 65.41, 130.81],
        motif: [1046.5, null, 880, null, 783.99, null, 698.46, null, 659.25, null, 587.33, null, 659.25, null, 880, null],
        counter: [392, null, 349.23, null, 329.63, null, 293.66, null, 329.63, null, 293.66, null, 329.63, null, 440, null],
        kickSteps: [1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1],
        hatSteps: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 0],
      },
    },
  },

  tiebreaker: {
    bpm: 148,
    primarySection: 'T1',
    bass: [73.42, 146.83, 73.42, 146.83, 87.31, 174.61, 73.42, 146.83, 65.41, 130.81, 58.27, 116.54, 55, 110, 65.41, 146.83],
    motif: [880, null, 698.46, 739.99, 880, null, 1046.5, null, 880, null, 739.99, 659.25, 587.33, null, 880, 1174.66],
    kickSteps: [1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 1],
    hatSteps: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    arrangement: [
      'T1', 'T2', 'T1', 'T2', 'T1', 'T2', 'T3', 'T4',
      'T1', 'T2', 'T1', 'T2', 'T1', 'T2', 'T3', 'T4',
    ],
    sections: {
      T1: {
        label: 'T1 · Tiebreaker Surge',
        padRoot: null,
        bass: [73.42, 146.83, 73.42, 146.83, 87.31, 174.61, 73.42, 146.83, 65.41, 130.81, 58.27, 116.54, 55, 110, 65.41, 146.83],
        motif: [880, null, 698.46, 739.99, 880, null, 1046.5, null, 880, null, 739.99, 659.25, 587.33, null, 880, 1174.66],
        counter: [440, null, 349.23, null, 440, null, 523.25, null, 392, null, 349.23, null, 329.63, null, 440, null],
        kickSteps: [1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 1],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hatSteps: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      },
      T2: {
        label: 'T2 · Sudden Death Answer',
        padRoot: null,
        bass: [58.27, 116.54, 58.27, 116.54, 65.41, 130.81, 65.41, 130.81, 87.31, 174.61, 82.41, 164.81, 73.42, 146.83, 65.41, 130.81],
        motif: [1046.5, null, 987.77, null, 880, null, 783.99, null, 880, null, 698.46, null, 659.25, null, 587.33, null],
        counter: [349.23, null, 466.16, null, 392, null, 523.25, null, 440, null, 392, null, 349.23, null, 329.63, null],
        kickSteps: [1, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
        hatSteps: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      },
      T3: {
        label: 'T3 · Percussion Pocket',
        padRoot: null,
        bass: [73.42, 146.83, null, 73.42, 73.42, 146.83, null, 65.41, 58.27, 116.54, null, 58.27, 55, 110, 65.41, 130.81],
        motif: [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null],
        counter: [440, 523.25, 587.33, null, 440, 523.25, 659.25, null, 392, 466.16, 587.33, null, 329.63, 440, 523.25, null],
        kickSteps: [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hatSteps: [0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1],
      },
      T4: {
        label: 'T4 · Climax Reset Fill',
        padRoot: null,
        bass: [98, 196, 87.31, 174.61, 73.42, 146.83, 65.41, 130.81, 58.27, 116.54, 55, 110, 65.41, 130.81, 73.42, 146.83],
        motif: [1174.66, null, 1046.5, null, 880, null, 783.99, null, 698.46, null, 659.25, null, 783.99, null, 880, null],
        counter: [392, null, 349.23, null, 329.63, null, 293.66, null, 349.23, null, 329.63, null, 392, null, 440, null],
        kickSteps: [1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 1, 1, 1],
        snareSteps: [0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 1, 1, 1, 1],
        hatSteps: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
      },
    },
  },
});

export function cloneMusicPatterns(src = DEFAULT_MUSIC_PATTERNS) {
  return JSON.parse(JSON.stringify(src));
}

function sanitizeNoteArray(arr, len = 16, fallback = []) {
  const out = [];
  for (let i = 0; i < len; i++) {
    const raw = Array.isArray(arr) ? arr[i] : fallback[i];
    if (raw === null || raw === undefined || raw === '') {
      out.push(null);
    } else {
      const n = Number(raw);
      out.push(Number.isFinite(n) && n >= 24 && n <= 4000 ? Math.round(n * 100) / 100 : null);
    }
  }
  return out;
}

function sanitizeBitArray(arr, len = 16, fallback = []) {
  const out = [];
  for (let i = 0; i < len; i++) {
    const raw = Array.isArray(arr) ? arr[i] : fallback[i];
    out.push(raw ? 1 : 0);
  }
  return out;
}

function sanitizeSection(srcSec, fallbackSec) {
  const fb = fallbackSec || {
    label: 'Pattern',
    padRoot: null,
    bass: new Array(16).fill(null),
    motif: new Array(16).fill(null),
    counter: new Array(16).fill(null),
    kickSteps: new Array(16).fill(0),
    snareSteps: new Array(16).fill(0),
    hatSteps: new Array(16).fill(0),
  };
  const s = srcSec && typeof srcSec === 'object' ? srcSec : fb;
  const rawPad = s.padRoot;
  const padNum = rawPad === null || rawPad === undefined || rawPad === '' ? null : Number(rawPad);
  const rawLabel =
    typeof s.label === 'string'
      ? s.label.replace(/[\r\n\u2028\u2029\x00-\x1f\x7f]/g, ' ').trim().slice(0, 48)
      : '';
  return {
    label: rawLabel || fb.label,
    padRoot: padNum != null && Number.isFinite(padNum) && padNum >= 40 && padNum <= 1000 ? Math.round(padNum * 100) / 100 : null,
    bass: sanitizeNoteArray(s.bass, 16, fb.bass),
    motif: sanitizeNoteArray(s.motif, 16, fb.motif),
    counter: sanitizeNoteArray(s.counter, 16, fb.counter),
    kickSteps: sanitizeBitArray(s.kickSteps, 16, fb.kickSteps),
    snareSteps: sanitizeBitArray(s.snareSteps, 16, fb.snareSteps),
    hatSteps: sanitizeBitArray(s.hatSteps, 16, fb.hatSteps),
  };
}

function arraysDiffer(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return true;
  }
  return false;
}

/**
 * Validates and normalizes a complete music patterns object.
 * Keeps top-level `bass`/`motif`/`kickSteps`/`hatSteps` synced with `sections[primarySection]`
 * for full backward compatibility with flat-pattern callers.
 */
export function sanitizeMusicPatterns(input) {
  const base = cloneMusicPatterns(DEFAULT_MUSIC_PATTERNS);
  if (!input || typeof input !== 'object') return base;

  for (const key of ['battle', 'overtime', 'tiebreaker']) {
    const src = input[key];
    if (!src || typeof src !== 'object') continue;
    const defTrack = base[key];
    const primaryId = defTrack.primarySection || Object.keys(defTrack.sections)[0];

    const bpm = Number(src.bpm);
    defTrack.bpm = Number.isFinite(bpm) ? Math.max(60, Math.min(220, Math.round(bpm))) : defTrack.bpm;

    const prevPrimary = defTrack.sections[primaryId];

    // Sanitize multi-section bank
    if (src.sections && typeof src.sections === 'object') {
      for (const secId of Object.keys(defTrack.sections)) {
        if (Object.hasOwn(src.sections, secId)) {
          defTrack.sections[secId] = sanitizeSection(src.sections[secId], defTrack.sections[secId]);
        }
      }
    }

    // Sanitize arrangement timeline
    if (Array.isArray(src.arrangement) && src.arrangement.length >= 1 && src.arrangement.length <= 64) {
      const validIds = new Set(Object.keys(defTrack.sections));
      const cleanArr = src.arrangement.filter((id) => typeof id === 'string' && validIds.has(id));
      if (cleanArr.length > 0) {
        defTrack.arrangement = cleanArr;
      }
    }

    // Backward-compatible sync: if caller edited top-level flat arrays directly without changing sections[primaryId], mirror them in
    const nextPrimary = defTrack.sections[primaryId];
    for (const field of ['bass', 'motif', 'kickSteps', 'hatSteps']) {
      const isBits = field.endsWith('Steps');
      const incomingFlat = Array.isArray(src[field])
        ? isBits
          ? sanitizeBitArray(src[field], 16, nextPrimary[field])
          : sanitizeNoteArray(src[field], 16, nextPrimary[field])
        : null;
      const sectionChanged = arraysDiffer(nextPrimary[field], prevPrimary[field]);
      if (incomingFlat && !sectionChanged && arraysDiffer(incomingFlat, prevPrimary[field])) {
        nextPrimary[field] = incomingFlat;
      }
      defTrack[field] = [...nextPrimary[field]];
    }
  }

  return base;
}

/**
 * Formats a sanitized patterns object as valid ES module source for `src/audio/MusicPatterns.js`.
 */
export function formatPatternsLiteral(patterns) {
  const clean = sanitizeMusicPatterns(patterns);
  const fmtRow = (arr) => `[${arr.map((v) => (v === null ? 'null' : String(v))).join(', ')}]`;
  const fmtStrRow = (arr) => `[${arr.map((v) => `'${v}'`).join(', ')}]`;
  const lines = ['export const DEFAULT_MUSIC_PATTERNS = Object.freeze({'];

  for (const key of ['battle', 'overtime', 'tiebreaker']) {
    const p = clean[key];
    lines.push(`  ${key}: {`);
    lines.push(`    bpm: ${p.bpm},`);
    lines.push(`    primarySection: '${p.primarySection}',`);
    lines.push(`    bass: ${fmtRow(p.bass)},`);
    lines.push(`    motif: ${fmtRow(p.motif)},`);
    lines.push(`    kickSteps: ${fmtRow(p.kickSteps)},`);
    lines.push(`    hatSteps: ${fmtRow(p.hatSteps)},`);
    lines.push(`    arrangement: ${fmtStrRow(p.arrangement)},`);
    lines.push('    sections: {');
    for (const [secId, sec] of Object.entries(p.sections)) {
      const safeLabel = String(sec.label || secId)
        .replace(/[\r\n\u2028\u2029\x00-\x1f\x7f]/g, ' ')
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'");
      lines.push(`      ${secId}: {`);
      lines.push(`        label: '${safeLabel}',`);
      lines.push(`        padRoot: ${sec.padRoot === null ? 'null' : sec.padRoot},`);
      lines.push(`        bass: ${fmtRow(sec.bass)},`);
      lines.push(`        motif: ${fmtRow(sec.motif)},`);
      lines.push(`        counter: ${fmtRow(sec.counter)},`);
      lines.push(`        kickSteps: ${fmtRow(sec.kickSteps)},`);
      lines.push(`        snareSteps: ${fmtRow(sec.snareSteps)},`);
      lines.push(`        hatSteps: ${fmtRow(sec.hatSteps)},`);
      lines.push('      },');
    }
    lines.push('    },');
    lines.push('  },');
  }
  lines.push('});');
  return lines.join('\n');
}
