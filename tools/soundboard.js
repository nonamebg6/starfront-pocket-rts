import { MUSIC_MANIFEST, SFX_CATALOG, STINGER_MANIFEST } from '/src/audio/AudioManifest.js';
import {
  NOTE_TABLE,
  formatPatternsLiteral,
  freqToNoteName,
  getTrackDurationSec,
  noteNameToFreq,
  nudgeFreqSemitones,
} from '/src/audio/MusicPatterns.js';
import { SoundEngine } from '/src/audio/SoundEngine.js';

const engine = new SoundEngine();
let panMode = 'center';
let sweepIdx = 0;

// Music Pattern Editor state (defaults straight to 2X Overtime -> B1 Signature Hook)
let editorTrack = 'overtime';
let editorSection = 'B1';
let loopSectionOnly = false;
let lastHighlightedStep = -1;
let lastHighlightedBar = -1;

const MOTIF_NOTES = NOTE_TABLE.filter((n) => n.midi >= 55 && n.midi <= 88);   // G3 .. E6
const COUNTER_NOTES = NOTE_TABLE.filter((n) => n.midi >= 48 && n.midi <= 81); // C3 .. A5
const BASS_NOTES = NOTE_TABLE.filter((n) => n.midi >= 28 && n.midi <= 64);    // E1 .. E4

const GROUP_LABELS = {
  lobby: 'Orbit Lobby · Passing Rockets & Falling Stars (Physical Doppler)',
  vanguard: 'Vanguard Mechs (Pulse Blasters, Mecha Tanks, Rockets, Nova Cannon)',
  swarm: 'Verdant Mutants (Fangs, Venom, Quills, Razor Leaves, Cleaves, Spore Owl)',
  lotus: 'Lotus Monks (Mystical, Monkish / Humane, Spiritual)',
  shared: 'Shared Macro & Countdown',
  alerts: 'Non-Vocal Alerts & Musical Stingers (Queued)',
  ui: 'UI & Faction Order Feedback (Non-Vocal)',
};

const GROUP_ORDER = ['lobby', 'vanguard', 'swarm', 'lotus', 'shared', 'alerts', 'ui'];

function formatSec(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = String(s % 60).padStart(2, '0');
  return `${m}:${rem}`;
}

function getPanValue() {
  if (panMode === 'left') return -0.65;
  if (panMode === 'right') return 0.65;
  if (panMode === 'sweep') {
    const vals = [-0.65, -0.32, 0, 0.32, 0.65];
    const v = vals[sweepIdx % vals.length];
    sweepIdx++;
    return v;
  }
  return 0;
}

function setSaveBadge(text, mode = 'proc') {
  const badge = document.getElementById('ed-save-status');
  if (!badge) return;
  badge.textContent = text;
  badge.className = `badge ${mode === 'file' ? 'badge-file' : mode === 'dirty' ? 'badge-dirty' : 'badge-proc'}`;
}

function markDirty() {
  setSaveBadge('Unsaved edits — click Save to Project', 'dirty');
}

function syncMusicButtons() {
  const cur = engine.getMusicState();
  document.querySelectorAll('#music-group button[data-music]').forEach((b) => {
    b.classList.toggle('active', b.dataset.music === cur);
  });
  const playBtn = document.getElementById('ed-play-toggle');
  if (playBtn) {
    const isPlayingThis = cur === editorTrack;
    playBtn.textContent = isPlayingThis ? 'Stop Track' : 'Play Track';
    playBtn.classList.toggle('active', isPlayingThis);
  }
}

function buildNoteOptionsHtml(notes, currentFreq, allowRest = true) {
  const curName = freqToNoteName(currentFreq);
  const opts = [];
  if (allowRest) {
    opts.push(`<option value="REST"${curName === 'REST' ? ' selected' : ''}>-</option>`);
  }
  for (const n of notes) {
    opts.push(`<option value="${n.name}"${curName === n.name ? ' selected' : ''}>${n.name}</option>`);
  }
  return opts.join('');
}

function createNoteCell({ freq, notes, minMidi, maxMidi, stepIdx, role, onChange }) {
  const cell = document.createElement('div');
  cell.className = `note-cell${stepIdx % 4 === 0 ? ' beat-start' : ''}${freq ? ' has-note' : ''}`;
  cell.dataset.step = String(stepIdx);

  const sel = document.createElement('select');
  sel.className = 'note-select';
  sel.innerHTML = buildNoteOptionsHtml(notes, freq, true);
  sel.addEventListener('change', () => {
    engine.unlock();
    const nextFreq = noteNameToFreq(sel.value);
    cell.classList.toggle('has-note', Boolean(nextFreq));
    onChange(nextFreq);
    if (nextFreq) engine.previewMusicNote(nextFreq, role);
  });

  const nudgeRow = document.createElement('div');
  nudgeRow.className = 'nudge-row';

  const btnDown = document.createElement('button');
  btnDown.type = 'button';
  btnDown.className = 'nudge-btn';
  btnDown.title = 'Down 1 semitone';
  btnDown.textContent = '-';
  btnDown.addEventListener('click', () => {
    engine.unlock();
    const cur = noteNameToFreq(sel.value);
    const nextFreq = nudgeFreqSemitones(cur, -1, minMidi, maxMidi);
    sel.value = freqToNoteName(nextFreq);
    cell.classList.add('has-note');
    onChange(nextFreq);
    engine.previewMusicNote(nextFreq, role);
  });

  const btnUp = document.createElement('button');
  btnUp.type = 'button';
  btnUp.className = 'nudge-btn';
  btnUp.title = 'Up 1 semitone';
  btnUp.textContent = '+';
  btnUp.addEventListener('click', () => {
    engine.unlock();
    const cur = noteNameToFreq(sel.value);
    const nextFreq = nudgeFreqSemitones(cur, 1, minMidi, maxMidi);
    sel.value = freqToNoteName(nextFreq);
    cell.classList.add('has-note');
    onChange(nextFreq);
    engine.previewMusicNote(nextFreq, role);
  });

  nudgeRow.appendChild(btnDown);
  nudgeRow.appendChild(btnUp);
  cell.appendChild(sel);
  cell.appendChild(nudgeRow);
  return cell;
}

function renderMusicEditor() {
  const track = engine.getMusicPattern(editorTrack);
  const grid = document.getElementById('ed-grid');
  const arrBox = document.getElementById('ed-arrangement-box');
  const bpmInput = document.getElementById('ed-bpm');
  if (!track || !grid || !arrBox) return;

  const sectionIds = Object.keys(track.sections || {});
  if (!sectionIds.includes(editorSection)) {
    editorSection = track.primarySection || sectionIds[0];
  }
  const sec = track.sections[editorSection];
  if (!sec) return;

  if (bpmInput) bpmInput.value = String(track.bpm);
  engine.setMusicLoopSection(loopSectionOnly ? editorSection : null);

  // Render Song Arrangement Timeline + Section Selector
  const arr = track.arrangement || [];
  const durLabel = formatSec(getTrackDurationSec(track));
  arrBox.innerHTML = '';

  const barWrap = document.createElement('div');
  barWrap.className = 'arrangement-bar';

  const head = document.createElement('div');
  head.className = 'arrangement-head';
  const headLeft = document.createElement('span');
  const strong = document.createElement('strong');
  strong.textContent = `${arr.length} Bars (${durLabel})`;
  headLeft.appendChild(strong);
  headLeft.appendChild(document.createTextNode(' · Click any bar on the timeline to jump & edit its section'));
  const readoutSpan = document.createElement('span');
  readoutSpan.id = 'ed-bar-readout';
  readoutSpan.textContent = `Editing: ${sec.label}`;
  head.appendChild(headLeft);
  head.appendChild(readoutSpan);
  barWrap.appendChild(head);

  const timeline = document.createElement('div');
  timeline.className = 'timeline-bars';
  timeline.id = 'ed-timeline-bars';
  arr.forEach((secId, barIdx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    const family = secId.charAt(0).toUpperCase();
    btn.className = `bar-pill sec-${family}${secId === editorSection ? ' is-selected' : ''}`;
    btn.dataset.bar = String(barIdx);
    btn.dataset.sec = secId;
    btn.title = `Bar ${barIdx + 1}: ${track.sections[secId]?.label || secId}`;
    btn.textContent = `${barIdx + 1}:${secId}`;
    btn.addEventListener('click', () => {
      engine.unlock();
      editorSection = secId;
      if (engine.getMusicState() === editorTrack) {
        engine.jumpMusicToBar(barIdx);
      }
      renderMusicEditor();
    });
    timeline.appendChild(btn);
  });
  barWrap.appendChild(timeline);

  const secTabs = document.createElement('div');
  secTabs.className = 'section-tabs';
  for (const secId of sectionIds) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = track.sections[secId]?.label || secId;
    b.classList.toggle('active', secId === editorSection);
    b.addEventListener('click', () => {
      editorSection = secId;
      renderMusicEditor();
    });
    secTabs.appendChild(b);
  }
  barWrap.appendChild(secTabs);
  arrBox.appendChild(barWrap);

  // Render 16-Step Grid for the Selected Section
  grid.innerHTML = '';
  const commitSection = (mutator) => {
    const nextTrack = engine.getMusicPattern(editorTrack);
    if (!nextTrack?.sections?.[editorSection]) return;
    mutator(nextTrack.sections[editorSection]);
    engine.setMusicPattern(editorTrack, nextTrack);
    markDirty();
  };

  // Step number header row (1..16)
  const headRow = document.createElement('div');
  headRow.className = 'seq-row';
  const headLabel = document.createElement('div');
  headLabel.className = 'seq-label';
  headLabel.textContent = 'Step';
  headRow.appendChild(headLabel);
  for (let i = 0; i < 16; i++) {
    const el = document.createElement('div');
    el.className = `step-num${i % 4 === 0 ? ' beat-start' : ''}`;
    el.dataset.step = String(i);
    el.textContent = String(i + 1);
    headRow.appendChild(el);
  }
  grid.appendChild(headRow);

  const addNoteRow = (labelText, field, notes, minMidi, maxMidi, role) => {
    const row = document.createElement('div');
    row.className = 'seq-row';
    const lbl = document.createElement('div');
    lbl.className = 'seq-label';
    lbl.textContent = labelText;
    row.appendChild(lbl);
    for (let i = 0; i < 16; i++) {
      row.appendChild(
        createNoteCell({
          freq: sec[field][i],
          notes,
          minMidi,
          maxMidi,
          stepIdx: i,
          role,
          onChange: (nextFreq) => {
            commitSection((s) => {
              s[field][i] = nextFreq;
            });
          },
        })
      );
    }
    grid.appendChild(row);
  };

  addNoteRow('Lead Motif', 'motif', MOTIF_NOTES, 55, 88, 'motif');
  addNoteRow('Counter', 'counter', COUNTER_NOTES, 48, 81, 'counter');
  addNoteRow('Bass', 'bass', BASS_NOTES, 28, 64, 'bass');

  const addDrumRow = (labelText, field, extraClass = '') => {
    const row = document.createElement('div');
    row.className = 'seq-row';
    const lbl = document.createElement('div');
    lbl.className = 'seq-label';
    lbl.textContent = labelText;
    row.appendChild(lbl);
    for (let i = 0; i < 16; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isOn = Boolean(sec[field][i]);
      btn.className = `pad-btn${extraClass ? ` ${extraClass}` : ''}${i % 4 === 0 ? ' beat-start' : ''}${isOn ? ' is-on' : ''}`;
      btn.dataset.step = String(i);
      btn.textContent = isOn ? 'ON' : '-';
      btn.addEventListener('click', () => {
        engine.unlock();
        let toggled = 0;
        commitSection((s) => {
          toggled = s[field][i] ? 0 : 1;
          s[field][i] = toggled;
        });
        btn.classList.toggle('is-on', Boolean(toggled));
        btn.textContent = toggled ? 'ON' : '-';
      });
      row.appendChild(btn);
    }
    grid.appendChild(row);
  };

  addDrumRow('Kick', 'kickSteps');
  addDrumRow('Snare', 'snareSteps', 'snare-pad');
  addDrumRow('Hi-Hat', 'hatSteps', 'hat-pad');
  syncMusicButtons();
  lastHighlightedBar = -1;
  lastHighlightedStep = -1;
  rebuildPlayheadCaches();
}

let cachedBarEls = [];
let cachedStepCells = new Map();
let lastManifestSig = '';

function rebuildPlayheadCaches() {
  const tl = document.getElementById('ed-timeline-bars');
  cachedBarEls = tl ? Array.from(tl.querySelectorAll('[data-bar]')) : [];
  const grid = document.getElementById('ed-grid');
  cachedStepCells = new Map();
  if (grid) {
    grid.querySelectorAll('[data-step]').forEach((el) => {
      const s = Number(el.dataset.step);
      if (!cachedStepCells.has(s)) cachedStepCells.set(s, []);
      cachedStepCells.get(s).push(el);
    });
  }
}

function updatePlayheadHighlight() {
  if (document.hidden || engine.getMusicState() === 'none') return;
  const ph = engine.getMusicPlayhead();
  const isThisTrack = ph.state === editorTrack;
  const activeBar = isThisTrack ? ph.bar : -1;
  const activeStep = isThisTrack && ph.sectionId === editorSection ? ph.step : -1;

  if (activeBar !== lastHighlightedBar) {
    if (lastHighlightedBar >= 0 && cachedBarEls[lastHighlightedBar]) {
      cachedBarEls[lastHighlightedBar].classList.remove('is-now');
    }
    if (activeBar >= 0 && cachedBarEls[activeBar]) {
      cachedBarEls[activeBar].classList.add('is-now');
    }
    lastHighlightedBar = activeBar;
    const readout = document.getElementById('ed-bar-readout');
    if (readout && isThisTrack && ph.sectionId) {
      readout.textContent = `Playing Bar ${activeBar + 1} (${ph.sectionId}) · Editing ${editorSection}`;
    }
  }

  if (activeStep !== lastHighlightedStep) {
    if (lastHighlightedStep >= 0) {
      cachedStepCells.get(lastHighlightedStep)?.forEach((el) => el.classList.remove('is-playing'));
    }
    if (activeStep >= 0) {
      cachedStepCells.get(activeStep)?.forEach((el) => el.classList.add('is-playing'));
    }
    lastHighlightedStep = activeStep;
  }
}

function renderStatus() {
  if (document.hidden) return;
  const diag = engine.getDiagnostics();
  const ctxPill = document.getElementById('ctx-status');
  if (ctxPill) {
    const nextCtx = `Audio: ${diag.contextState} · Music: ${diag.musicState}`;
    if (ctxPill.textContent !== nextCtx) ctxPill.textContent = nextCtx;
    ctxPill.classList.toggle('is-live', diag.contextState === 'running');
  }
  const voiceEl = document.getElementById('voice-counter');
  if (voiceEl) {
    const nextVoice = `Active Voices: ${diag.activeVoices} · Alert Queue: ${diag.alertQueueLength}`;
    if (voiceEl.textContent !== nextVoice) voiceEl.textContent = nextVoice;
  }

  const list = document.getElementById('manifest-status');
  if (!list) return;
  const sigParts = [];
  for (const id of Object.keys(MUSIC_MANIFEST)) {
    const st = diag.musicTracks[id];
    sigParts.push(`m:${id}:${st?.status || 'procedural'}:${st?.url || ''}`);
  }
  for (const id of Object.keys(STINGER_MANIFEST)) {
    const st = diag.stingers[id];
    sigParts.push(`s:${id}:${st?.status || 'procedural'}:${st?.url || ''}`);
  }
  const sig = sigParts.join('|');
  if (sig === lastManifestSig) return;
  lastManifestSig = sig;

  list.textContent = '';
  const appendRow = (prefix, label, st) => {
    const isFile = st?.status === 'file';
    const row = document.createElement('div');
    row.className = 'manifest-item';
    const left = document.createElement('span');
    left.textContent = `${prefix} · ${label}`;
    const badge = document.createElement('span');
    badge.className = `badge ${isFile ? 'badge-file' : 'badge-proc'}`;
    badge.textContent = isFile ? `FILE (${st.url})` : 'PROCEDURAL';
    row.appendChild(left);
    row.appendChild(badge);
    list.appendChild(row);
  };
  for (const [id, def] of Object.entries(MUSIC_MANIFEST)) {
    appendRow('Music', def.label, diag.musicTracks[id]);
  }
  for (const [id, def] of Object.entries(STINGER_MANIFEST)) {
    appendRow('Stinger', def.label, diag.stingers[id]);
  }
}

function renderCatalog() {
  const root = document.getElementById('sfx-root');
  if (!root) return;
  const byGroup = new Map();
  for (const g of GROUP_ORDER) byGroup.set(g, []);
  for (const item of SFX_CATALOG) {
    if (!byGroup.has(item.group)) byGroup.set(item.group, []);
    byGroup.get(item.group).push(item);
  }

  root.innerHTML = '';
  for (const group of GROUP_ORDER) {
    const items = byGroup.get(group) || [];
    if (items.length === 0) continue;

    const section = document.createElement('div');
    section.className = 'sfx-group';

    const title = document.createElement('h3');
    title.className = `sfx-group-title ${group}`;
    title.textContent = GROUP_LABELS[group] || group;
    section.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'sfx-grid';

    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sfx-btn';
      btn.innerHTML = `<span>${item.label}</span><small>${item.id} · ${item.bus}</small>`;
      btn.addEventListener('click', () => {
        engine.unlock();
        engine.playPreview(item.bus, item.id, {
          pan: item.bus === 'sfx' ? getPanValue() : 0,
          bypassCooldown: true,
        });
        renderStatus();
      });
      grid.appendChild(btn);
    }

    section.appendChild(grid);
    root.appendChild(section);
  }
}

function bindSlider(inputId, valId, setter) {
  const sl = document.getElementById(inputId);
  const vl = document.getElementById(valId);
  if (!sl) return;
  sl.addEventListener('input', () => {
    const pct = Number(sl.value) || 0;
    if (vl) vl.textContent = `${pct}%`;
    engine.unlock();
    setter(pct / 100);
    renderStatus();
  });
}

bindSlider('sl-master', 'val-master', (v) => engine.setMasterVolume(v));
bindSlider('sl-music', 'val-music', (v) => engine.setMusicVolume(v));
bindSlider('sl-sfx', 'val-sfx', (v) => engine.setSfxVolume(v));
bindSlider('sl-alerts', 'val-alerts', (v) => engine.setAlertsVolume(v));
bindSlider('sl-ui', 'val-ui', (v) => engine.setUiVolume(v));

document.getElementById('btn-mute')?.addEventListener('click', (e) => {
  engine.unlock();
  const next = !engine.isMuted();
  engine.setMuted(next);
  e.currentTarget.textContent = `Mute: ${next ? 'ON' : 'OFF'}`;
  e.currentTarget.classList.toggle('active', next);
  renderStatus();
});

document.getElementById('btn-reload')?.addEventListener('click', async () => {
  engine.unlock();
  await engine.reloadAssets();
  renderStatus();
});

document.getElementById('btn-pause')?.addEventListener('click', (e) => {
  engine.unlock();
  const next = !engine.isPaused();
  engine.setPaused(next);
  e.currentTarget.textContent = `Pause Low-Pass: ${next ? 'ON' : 'OFF'}`;
  e.currentTarget.classList.toggle('active', next);
  renderStatus();
});

document.getElementById('faction-group')?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-faction]');
  if (!btn) return;
  engine.unlock();
  const fac = btn.dataset.faction;
  engine.setActiveFaction(fac);
  document.querySelectorAll('#faction-group button').forEach((b) => {
    b.classList.toggle('active', b === btn);
  });
  engine.playPreview('ui', 'select', { bypassCooldown: true });
  renderStatus();
});

document.getElementById('pan-group')?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-pan]');
  if (!btn) return;
  panMode = btn.dataset.pan;
  document.querySelectorAll('#pan-group button').forEach((b) => {
    b.classList.toggle('active', b === btn);
  });
});

document.getElementById('music-group')?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-music]');
  if (!btn) return;
  engine.unlock();
  engine.setMusicState(btn.dataset.music);
  syncMusicButtons();
  setTimeout(renderStatus, 180);
});

// --- Music Pattern Editor listeners ---
document.getElementById('ed-track-tabs')?.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-ed-track]');
  if (!btn) return;
  editorTrack = btn.dataset.edTrack;
  const t = engine.getMusicPattern(editorTrack);
  editorSection = t?.primarySection || Object.keys(t?.sections || {})[0] || 'B1';
  document.querySelectorAll('#ed-track-tabs button[data-ed-track]').forEach((b) => {
    b.classList.toggle('active', b === btn);
  });
  if (engine.getMusicState() !== 'none') {
    engine.unlock();
    engine.setMusicState(editorTrack);
  }
  lastHighlightedStep = -1;
  lastHighlightedBar = -1;
  renderMusicEditor();
  renderStatus();
});

document.getElementById('ed-play-toggle')?.addEventListener('click', () => {
  engine.unlock();
  if (engine.getMusicState() === editorTrack) {
    engine.setMusicState('none');
  } else {
    engine.setMusicState(editorTrack);
  }
  syncMusicButtons();
  renderStatus();
});

document.getElementById('ed-loop-sec')?.addEventListener('change', (e) => {
  loopSectionOnly = Boolean(e.target.checked);
  engine.setMusicLoopSection(loopSectionOnly ? editorSection : null);
});

document.getElementById('ed-bpm')?.addEventListener('change', (e) => {
  const next = engine.getMusicPattern(editorTrack);
  if (!next) return;
  const val = Math.max(60, Math.min(220, Math.round(Number(e.target.value) || next.bpm)));
  e.target.value = String(val);
  next.bpm = val;
  engine.setMusicPattern(editorTrack, next);
  renderMusicEditor();
  markDirty();
});

document.getElementById('ed-reset')?.addEventListener('click', () => {
  engine.resetMusicPattern(editorTrack);
  renderMusicEditor();
  setSaveBadge('Track reset to saved defaults', 'proc');
});

document.getElementById('ed-copy')?.addEventListener('click', async () => {
  const code = formatPatternsLiteral(engine.getAllMusicPatterns());
  try {
    await navigator.clipboard.writeText(code);
    setSaveBadge('Copied MusicPatterns.js block to clipboard!', 'file');
  } catch {
    setSaveBadge('Clipboard unavailable — use Save to Project', 'dirty');
  }
});

document.getElementById('ed-save')?.addEventListener('click', async () => {
  setSaveBadge('Saving to src/audio/MusicPatterns.js...', 'dirty');
  try {
    const res = await fetch('/api/dev/music-patterns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ patterns: engine.getAllMusicPatterns() }),
    });
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || `HTTP ${res.status}`);
    }
    setSaveBadge('Saved to src/audio/MusicPatterns.js!', 'file');
  } catch (err) {
    setSaveBadge(`Save failed: ${err?.message || 'error'}`, 'dirty');
  }
});

document.getElementById('btn-queue-stress')?.addEventListener('click', () => {
  engine.unlock();
  engine.processEvents([
    { kind: 'unit_ready', x: 270, y: 480 },
    { kind: 'upgrade_complete', x: 270, y: 480 },
    { kind: 'overtime', x: 270, y: 480 },
  ]);
  renderStatus();
});

document.getElementById('btn-burst')?.addEventListener('click', () => {
  engine.unlock();
  const fac = engine.getActiveFaction();
  const pool =
    fac === 'lotus'
      ? ['chi_strike', 'chi_orb', 'chi_wave', 'shield_break']
      : fac === 'swarm'
        ? ['melee', 'acid', 'spine', 'glaive']
        : ['laser', 'pulse', 'shell', 'artillery'];
  for (let i = 0; i < 8; i++) {
    setTimeout(() => {
      const kind = pool[i % pool.length];
      const pan = -0.6 + (i / 7) * 1.2;
      engine.playPreview('sfx', kind, { pan, bypassCooldown: true });
      renderStatus();
    }, i * 65);
  }
});

  renderMusicEditor();
  rebuildPlayheadCaches();
  renderCatalog();
  renderStatus();
  setInterval(renderStatus, 500);
  setInterval(updatePlayheadHighlight, 55);
