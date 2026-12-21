(function () {
  'use strict';

  const Art = window.StarfrontArt;

  // ==================== GAME DATA (MIRRORS STARFRONT POCKET) ====================
  const FACTION_ORDER = ['vanguard', 'swarm', 'lotus', 'random'];

  const FACTIONS = {
    vanguard: {
      id: 'vanguard',
      name: 'Terran Vanguard',
      shortName: 'Vanguard',
      badge: 'MECH & LASER',
      desc: 'Steel-clad space marines who fortify the line with grit and heavy fire.',
      techTab: 'vanguard',
    },
    swarm: {
      id: 'swarm',
      name: 'Kryll Swarm',
      shortName: 'Swarm',
      badge: 'BIO & CREEP',
      desc: 'A ravenous alien hive that evolves fast and swarms in endless waves.',
      techTab: 'swarm',
    },
    lotus: {
      id: 'lotus',
      name: 'Lotus Covenant',
      shortName: 'Lotus',
      badge: 'CHI & WARP',
      desc: 'Mystic warrior monks who bend astral chi and warp straight into battle.',
      techTab: 'lotus',
    },
    random: {
      id: 'random',
      name: 'Random Faction',
      shortName: 'Random',
      badge: 'SHUFFLE',
      desc: 'Roll Vanguard, Swarm, or Lotus at match start!',
      techTab: 'howto',
    },
  };

  const ARENAS = [
    {
      id: 'random',
      name: 'Random',
      meta: 'Shuffle Arena',
      desc: 'Picks Twin Bridges, Crater Basalt, or Astro-Deck at match start.',
    },
    {
      id: 'twin_bridges',
      name: 'Twin Bridges',
      meta: 'Choke Bridges',
      desc: 'Two wide canyon bridges flank a central Watchtower ford and dual gold plateaus.',
    },
    {
      id: 'volcano_basin',
      name: 'Crater Basalt',
      meta: 'Lava Flanks',
      desc: 'Bubbling lava trenches and chunky basalt pillars guard outer bridges and rich flank gold.',
    },
    {
      id: 'astro_deck',
      name: 'Astro-Deck',
      meta: 'Space Station',
      desc: 'Neon sky-bridges span deep space voids around a glowing orbital command spire.',
    },
  ];

  const DIFF_LABELS = {
    recruit: 'Recruit',
    veteran: 'Veteran',
    commander: 'Commander',
    grandmaster: 'GM',
  };

  const STYLE_LABELS = {
    random: 'Random',
    aggressive: 'Rusher',
    balanced: 'Tactician',
    macro: 'Expand',
    tech: 'Tech',
    turtle: 'Fortress',
  };

  const TUTORIAL_PARTS = [
    {
      id: 'part1_building',
      number: 1,
      name: 'SCVs, Resources & Building',
      desc: 'SCVs, Blue/Gold Crystals, Gas & Barracks',
      icon: 'cat_base',
      faction: 'vanguard',
      enemyFaction: 'swarm',
    },
    {
      id: 'part2_army',
      number: 2,
      name: 'Army & Upgrades',
      desc: 'Troop Roles, Capacity 30+, Tech Lab & Tanks',
      icon: 'cat_science',
      faction: 'vanguard',
      enemyFaction: 'swarm',
    },
    {
      id: 'part3_battling',
      number: 3,
      name: 'Battling & Winning',
      desc: 'Win Rules, Lasso, Watchtower & HQ Push',
      icon: 'tab_army',
      faction: 'vanguard',
      enemyFaction: 'swarm',
    },
    {
      id: 'part4_factions',
      number: 4,
      name: 'Kryll Swarm Faction',
      desc: 'Bio-Creep, Twin Buglings, Roaches & Frenzy',
      icon: 'swarm',
      faction: 'swarm',
      enemyFaction: 'vanguard',
    },
    {
      id: 'part5_lotus',
      number: 5,
      name: 'Lotus Covenant Faction',
      desc: 'Chi Shields, Set Warp-In Point, Blink & Chrono',
      icon: 'lotus',
      faction: 'lotus',
      enemyFaction: 'swarm',
    },
    {
      id: 'part6_skirmish',
      number: 6,
      name: 'First Real Battle',
      desc: 'Super-Easy Bot: Defend 1-Min Raids & Push Hive',
      icon: 'trophy',
      faction: 'vanguard',
      enemyFaction: 'swarm',
    },
  ];

  const TECH_DATA = {
    vanguard: {
      title: 'Terran Vanguard Tech Tree',
      powers: [
        { icon: 'scanner_sweep', name: 'Radar Scan', cost: '35 Energy', desc: 'Reveals a wide zone through Fog of War for 9s.' },
        { icon: 'mule_drop', name: 'M.U.L.E. Drop', cost: '45 Energy', desc: 'Drops a super-miner bot that harvests minerals at 3× speed.' },
      ],
      buildings: [
        { icon: 'cc', name: 'Command Center', min: 300, gas: 0, sub: 'Main base · Trains SCVs', chips: ['HP 1200', '+10 Cap'] },
        { icon: 'depot', name: 'Capacity Depot', min: 80, gas: 0, sub: 'Adds capacity · Auto-lowers for allies', chips: ['HP 320', '+8 Cap'] },
        { icon: 'refinery', name: 'Refinery', min: 65, gas: 0, sub: 'Extracts green Gas on geysers', chips: ['HP 360'] },
        { icon: 'barracks', name: 'Barracks', min: 130, gas: 0, sub: 'Trains Marines & Medics', chips: ['HP 560'] },
        { icon: 'techlab', name: 'Tech Lab', min: 110, gas: 40, sub: 'Researches Gauss, Shields & Siege Calibrators', chips: ['HP 420'] },
        { icon: 'factory', name: 'Factory', min: 165, gas: 75, sub: 'Builds Siege Tanks', chips: ['HP 680'] },
        { icon: 'starport', name: 'Starport', min: 185, gas: 100, sub: 'Builds Wraiths & Battlecruisers', chips: ['HP 640'] },
        { icon: 'turret', name: 'Missile Turret', min: 95, gas: 25, sub: 'Automated Ground & Air defense', chips: ['HP 360', '22 DPS'] },
      ],
      units: [
        { icon: 'scv', name: 'SCV', min: 45, gas: 0, sub: 'Harvester & builder', chips: ['HP 55', 'Cap 1'] },
        { icon: 'marine', name: 'Marine', min: 50, gas: 0, sub: 'Core ranged trooper · Stimpack ability', chips: ['HP 60', '16 DPS', 'Ground & Air'] },
        { icon: 'medic', name: 'Medic', min: 60, gas: 35, sub: 'Auto-heals friendly bio units', chips: ['HP 75', 'Heals 14/s'] },
        { icon: 'tank', name: 'Siege Tank', min: 140, gas: 75, sub: 'Armored artillery · Siege Mode AoE', chips: ['HP 175', 'AoE Splash'] },
        { icon: 'wraith', name: 'Wraith', min: 120, gas: 65, sub: 'Fast air interceptor', chips: ['HP 115', 'Air Unit'] },
        { icon: 'battlecruiser', name: 'Battlecruiser', min: 260, gas: 160, sub: 'Capital warship · Yamato Blast', chips: ['HP 420', 'Air Unit', 'Yamato'] },
      ],
    },
    swarm: {
      title: 'Kryll Swarm Tech Tree',
      powers: [
        { icon: 'watcher_spore', name: 'Watcher Eye', cost: '35 Energy', desc: 'Spawns a living spore sight orb that clears Fog of War.' },
        { icon: 'swarm_frenzy', name: 'Swarm Frenzy', cost: '45 Energy', desc: 'Supercharges attack & move speed of all Swarm units.' },
      ],
      buildings: [
        { icon: 'hatchery', name: 'Hatchery', min: 290, gas: 0, sub: 'Hive core · Spreads Bio-Creep · Trains Drones', chips: ['HP 1250', '+10 Cap'] },
        { icon: 'biopod', name: 'Bio-Pod', min: 75, gas: 0, sub: 'Capacity & Creep aura (+22% speed + regen)', chips: ['HP 300', '+8 Cap'] },
        { icon: 'extractor', name: 'Extractor', min: 60, gas: 0, sub: 'Extracts green Gas', chips: ['HP 350'] },
        { icon: 'pool', name: 'Spawning Pool', min: 120, gas: 0, sub: 'Hatches twin Buglings (×2)', chips: ['HP 520'] },
        { icon: 'evo', name: 'Evolution Chamber', min: 105, gas: 35, sub: 'Researches Razor Claws, Acid Spines & Carapace', chips: ['HP 420'] },
        { icon: 'warren', name: 'Roach Warren', min: 145, gas: 55, sub: 'Breeds armored Roaches', chips: ['HP 580'] },
        { icon: 'hydraden', name: 'Hydralisk Den', min: 165, gas: 80, sub: 'Breeds ranged Hydralisks', chips: ['HP 560'] },
        { icon: 'spire', name: 'Greater Spire', min: 190, gas: 110, sub: 'Breeds Mutalisks & Ultralisks', chips: ['HP 620'] },
        { icon: 'spore', name: 'Spore Colony', min: 90, gas: 20, sub: 'Defensive Ground & Air spore turret', chips: ['HP 350', '21 DPS'] },
      ],
      units: [
        { icon: 'drone', name: 'Drone', min: 45, gas: 0, sub: 'Harvester & builder', chips: ['HP 55', 'Cap 1'] },
        { icon: 'bugling', name: 'Bugling (×2)', min: 50, gas: 0, sub: 'Hatches in twins · Blazing melee rush', chips: ['HP 38 ×2', 'Melee'] },
        { icon: 'roach', name: 'Roach', min: 80, gas: 25, sub: 'Armored acid bruiser · Tunnel Heal', chips: ['HP 145', 'Armor 2'] },
        { icon: 'hydralisk', name: 'Hydralisk', min: 95, gas: 45, sub: 'High-DPS spine shooter', chips: ['HP 90', 'Ground & Air'] },
        { icon: 'mutalisk', name: 'Mutalisk', min: 115, gas: 75, sub: 'Agile flyer · 3-Hit Glaive Bounce', chips: ['HP 110', 'Air Unit'] },
        { icon: 'ultralisk', name: 'Ultralisk', min: 250, gas: 145, sub: 'Siege juggernaut · Mega Charge AoE', chips: ['HP 460', 'AoE Cleave'] },
      ],
    },
    lotus: {
      title: 'Lotus Covenant Tech Tree',
      powers: [
        { icon: 'third_eye', name: 'Third Eye', cost: '35 Energy', desc: 'Opens an astral beacon revealing Fog of War across the arena.' },
        { icon: 'chrono_meditation', name: 'Chrono Focus', cost: '45 Energy', desc: 'Accelerates production and research speed across your temples.' },
      ],
      buildings: [
        { icon: 'monastery', name: 'Monastery', min: 310, gas: 0, sub: 'Main base · Projects Magenta Warp Field', chips: ['HP 900 + 350 Shd', '+10 Cap'] },
        { icon: 'shrine', name: 'Spirit Shrine', min: 85, gas: 0, sub: 'Capacity & Frontline Warp-In anchor', chips: ['HP 220 + 140 Shd', '+8 Cap'] },
        { icon: 'chiwell', name: 'Chi Well', min: 65, gas: 0, sub: 'Extracts green Gas', chips: ['HP 240 + 120 Shd'] },
        { icon: 'sanctum', name: 'Lotus Sanctum', min: 135, gas: 0, sub: 'Warps Acolytes & Channelers', chips: ['HP 380 + 200 Shd'] },
        { icon: 'meditation', name: 'Meditation Hall', min: 115, gas: 45, sub: 'Researches Focused Chi, Barrier & Resonance', chips: ['HP 300 + 160 Shd'] },
        { icon: 'astralhall', name: 'Astral Hall', min: 170, gas: 80, sub: 'Warps AoE Lotus Sages', chips: ['HP 440 + 220 Shd'] },
        { icon: 'pagoda', name: 'Sky Pagoda', min: 195, gas: 105, sub: 'Warps Sky Monks & Astral Avatars', chips: ['HP 460 + 240 Shd'] },
        { icon: 'obelisk', name: 'Lotus Obelisk', min: 100, gas: 25, sub: 'Defensive Chi laser turret', chips: ['HP 240 + 140 Shd', '23 DPS'] },
      ],
      units: [
        { icon: 'initiate', name: 'Initiate', min: 45, gas: 0, sub: 'Shielded harvester & builder', chips: ['HP 40 + 20 Shd'] },
        { icon: 'acolyte', name: 'Acolyte', min: 75, gas: 0, sub: 'Melee martial monk · Chi Blink', chips: ['HP 75 + 45 Shd', 'Chi Blink'] },
        { icon: 'channeler', name: 'Channeler', min: 90, gas: 35, sub: 'Ranged chi orb caster', chips: ['HP 65 + 45 Shd', 'Ground & Air'] },
        { icon: 'sage', name: 'Lotus Sage', min: 145, gas: 75, sub: 'Long-range AoE astral wave monk', chips: ['HP 110 + 75 Shd', 'AoE Splash'] },
        { icon: 'skymonk', name: 'Sky Monk', min: 125, gas: 70, sub: 'Levitating air striker', chips: ['HP 85 + 55 Shd', 'Air Unit'] },
        { icon: 'avatar', name: 'Astral Avatar', min: 270, gas: 165, sub: 'Radiant titan · Astral Storm', chips: ['HP 260 + 200 Shd', 'Astral Storm'] },
      ],
    },
  };

  // ==================== PERSISTENT STATE ====================
  function loadJson(key, fallback) {
    try {
      const raw = window.localStorage && window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try {
      if (window.localStorage) window.localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Ignore storage errors in private / file:// modes
    }
  }

  const savedDone = loadJson('starfront_tutorial_done_v1', []);
  const savedSettings = loadJson('starfront_settings_v1', {});

  const state = {
    mode: 'ai', // 'ai' | 'mp' | 'tutorial' | 'test'
    playerFaction: 'vanguard',
    aiFaction: 'random',
    difficulty: 'veteran',
    aiPersonality: 'random',
    mapId: 'random',
    tutorialPartId: 'part1_building',
    completedTutParts: new Set(Array.isArray(savedDone) ? savedDone : []),
    mpRoom: null, // { code, status, isQueue }
    mpError: '',
    guideTab: 'howto',
    settings: {
      muted: Boolean(savedSettings.muted),
      masterVolume: typeof savedSettings.masterVolume === 'number' ? savedSettings.masterVolume : 80,
      sfxVolume: typeof savedSettings.sfxVolume === 'number' ? savedSettings.sfxVolume : 100,
      uiVolume: typeof savedSettings.uiVolume === 'number' ? savedSettings.uiVolume : 100,
      timePopups: savedSettings.timePopups !== false,
    },
  };

  // ==================== LIGHTWEIGHT CARTOON WEB AUDIO SYNTH ====================
  let audioCtx = null;

  function playUiSound(kind) {
    if (state.settings.muted) return;
    const gainScale = (state.settings.masterVolume / 100) * (state.settings.uiVolume / 100);
    if (gainScale <= 0.01) return;

    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      const vol = 0.12 * gainScale;

      if (kind === 'swap') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.exponentialRampToValueAtTime(560, now + 0.08);
        gain.gain.setValueAtTime(vol, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.start(now);
        osc.stop(now + 0.095);
      } else if (kind === 'launch') {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(392, now);
        osc.frequency.setValueAtTime(523.25, now + 0.07);
        osc.frequency.setValueAtTime(659.25, now + 0.14);
        gain.gain.setValueAtTime(vol * 1.25, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
        osc.start(now);
        osc.stop(now + 0.29);
      } else if (kind === 'cancel' || kind === 'error') {
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(240, now);
        osc.frequency.exponentialRampToValueAtTime(140, now + 0.11);
        gain.gain.setValueAtTime(vol * 0.7, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        osc.start(now);
        osc.stop(now + 0.125);
      } else if (kind === 'confirm') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(480, now);
        osc.frequency.exponentialRampToValueAtTime(720, now + 0.09);
        gain.gain.setValueAtTime(vol, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
        osc.start(now);
        osc.stop(now + 0.115);
      } else {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(640, now + 0.045);
        gain.gain.setValueAtTime(vol * 0.85, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
        osc.start(now);
        osc.stop(now + 0.06);
      }
    } catch {
      // AudioContext unavailable or blocked
    }
  }

  // ==================== DOM REFERENCES ====================
  const $ = (id) => document.getElementById(id);

  const el = {
    brandCrest: $('brand-crest'),
    settingsMuteDot: $('settings-mute-dot'),
    btnOpenGuide: $('btn-open-guide'),
    btnOpenSettings: $('btn-open-settings'),

    factionStage: $('faction-stage'),
    academyStage: $('academy-stage'),
    stageContextBar: $('stage-context-bar'),
    mpLiveBanner: $('mp-live-banner'),
    mpLiveCode: $('mp-live-code'),
    mpLiveStatus: $('mp-live-status'),
    btnMpLiveCopy: $('btn-mp-live-copy'),
    btnMpLiveLeave: $('btn-mp-live-leave'),

    heroShowcase: $('hero-showcase'),
    heroDiorama: $('hero-diorama'),
    btnFactionPrev: $('btn-faction-prev'),
    btnFactionNext: $('btn-faction-next'),
    factionTraitBadge: $('faction-trait-badge'),
    factionHeroName: $('faction-hero-name'),
    factionHeroDesc: $('faction-hero-desc'),
    btnInspectTech: $('btn-inspect-faction-tech'),
    factionTechLabel: $('faction-tech-link-label'),
    factionDock: $('faction-emblem-dock'),

    academyProgressPill: $('academy-progress-pill'),
    academyStageGrid: $('academy-stage-grid'),
    academySelectedNum: $('academy-selected-num'),
    academySelectedTitle: $('academy-selected-title'),
    academySelectedDesc: $('academy-selected-desc'),

    btnTicketArena: $('btn-ticket-arena'),
    ticketArenaThumb: $('ticket-arena-thumb'),
    ticketArenaVal: $('ticket-arena-val'),
    ticketArenaSub: $('ticket-arena-sub'),

    btnTicketRules: $('btn-ticket-rules'),
    ticketRulesIco: $('ticket-rules-ico'),
    ticketRulesK: $('ticket-rules-k'),
    ticketRulesVal: $('ticket-rules-val'),
    ticketRulesSub: $('ticket-rules-sub'),

    btnLaunch: $('btn-launch-battle'),
    launchCtaContent: $('launch-cta-content'),

    sheetArena: $('sheet-arena'),
    sheetArenaMpNote: $('sheet-arena-mp-note'),
    sheetArenaGrid: $('sheet-arena-grid'),

    sheetBot: $('sheet-bot'),
    sheetBotTitleText: $('sheet-bot-title-text'),
    sheetBotDiffGroup: $('sheet-bot-diff-group'),
    sheetBotStyleGroup: $('sheet-bot-style-group'),
    sheetTestNote: $('sheet-test-note'),
    botOppGrid: $('bot-opp-grid'),
    botDiffGrid: $('bot-diff-grid'),
    botStyleGrid: $('bot-style-grid'),

    sheetMp: $('sheet-mp'),
    btnMpCreate: $('btn-mp-create'),
    btnMpQuick: $('btn-mp-quick'),
    inputRoomCode: $('input-room-code'),
    btnMpJoin: $('btn-mp-join'),
    mpErrorText: $('mp-error-text'),
    mpRoomBox: $('mp-room-box'),
    mpRoomCode: $('mp-room-code'),
    mpStatusText: $('mp-status-text'),
    btnMpCopy: $('btn-mp-copy'),
    btnMpCancel: $('btn-mp-cancel'),

    sheetAcademy: $('sheet-academy'),
    sheetAcademyList: $('sheet-academy-list'),

    sheetGuide: $('sheet-guide'),
    guideBody: $('guide-body'),

    launchModal: $('launch-modal'),
    launchTitle: $('launch-modal-title'),
    launchSummary: $('launch-summary'),
    btnLaunchClose: $('btn-launch-close'),

    toast: $('ui-toast'),
  };

  let toastTimer = null;
  function showToast(msg) {
    if (!el.toast) return;
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 1800);
  }

  // ==================== SHEET / MODAL MANAGEMENT ====================
  const allSheets = [el.sheetArena, el.sheetBot, el.sheetMp, el.sheetAcademy, el.sheetGuide, el.launchModal];

  function closeAllSheets() {
    allSheets.forEach((s) => s && s.classList.add('hidden'));
  }

  function openSheet(sheetEl) {
    closeAllSheets();
    if (!sheetEl) return;
    sheetEl.classList.remove('hidden');
    playUiSound('click');
  }

  // ==================== RENDERING & SYNC ====================
  let renderedHeroFaction = null;

  function renderHeroDiorama(factionId, animate) {
    if (!el.heroDiorama) return;
    if (renderedHeroFaction !== factionId) {
      el.heroDiorama.innerHTML = Art.HERO_DIORAMAS[factionId] || Art.HERO_DIORAMAS.vanguard;
      renderedHeroFaction = factionId;
    }
    if (animate) {
      el.heroDiorama.classList.remove('is-entering');
      void el.heroDiorama.offsetWidth;
      el.heroDiorama.classList.add('is-entering');
    }
  }

  function renderArenaSheet() {
    if (!el.sheetArenaGrid) return;
    el.sheetArenaGrid.innerHTML = ARENAS.map((a) => {
      const active = a.id === state.mapId ? 'active' : '';
      return `
        <button class="arena-sheet-card ${active}" type="button" data-map="${a.id}">
          <div class="arena-sheet-thumb">${Art.MAP_THUMBS[a.id] || ''}</div>
          <div class="arena-sheet-name">${a.name}</div>
          <div class="arena-sheet-meta">${a.meta}</div>
        </button>
      `;
    }).join('');

    el.sheetArenaGrid.querySelectorAll('[data-map]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mapId = btn.dataset.map;
        playUiSound('click');
        syncUI();
      });
    });
  }

  function renderAcademyViews() {
    const doneCount = state.completedTutParts.size;
    if (el.academyProgressPill) {
      el.academyProgressPill.textContent = `${doneCount} / ${TUTORIAL_PARTS.length}`;
    }

    const activePart = TUTORIAL_PARTS.find((p) => p.id === state.tutorialPartId) || TUTORIAL_PARTS[0];
    if (el.academySelectedNum) el.academySelectedNum.textContent = `PART ${activePart.number}`;
    if (el.academySelectedTitle) el.academySelectedTitle.textContent = activePart.name;
    if (el.academySelectedDesc) el.academySelectedDesc.textContent = activePart.desc;

    // On-Stage 2x3 Grid
    if (el.academyStageGrid) {
      el.academyStageGrid.innerHTML = TUTORIAL_PARTS.map((p) => {
        const isActive = p.id === state.tutorialPartId;
        const isDone = state.completedTutParts.has(p.id);
        return `
          <button class="acad-card ${isActive ? 'active' : ''}" type="button" data-tut-part="${p.id}" role="radio" aria-checked="${isActive}">
            <div class="acad-card-top">
              <span class="acad-part-tag">PART ${p.number}</span>
              ${isDone ? `<span class="acad-done-badge" title="Completed">${Art.renderIcon('check', 'ico-xs')}</span>` : ''}
            </div>
            <div class="acad-card-name">
              ${Art.renderIcon(p.icon, 'ico-sm')}
              <span>${p.name}</span>
            </div>
            <div class="acad-card-desc">${p.desc}</div>
          </button>
        `;
      }).join('');

      el.academyStageGrid.querySelectorAll('[data-tut-part]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.tutorialPartId = btn.dataset.tutPart;
          playUiSound('click');
          syncUI();
        });
      });
    }

    // Academy Full Sheet List (with testable completion toggle)
    if (el.sheetAcademyList) {
      el.sheetAcademyList.innerHTML = TUTORIAL_PARTS.map((p) => {
        const isActive = p.id === state.tutorialPartId;
        const isDone = state.completedTutParts.has(p.id);
        return `
          <div class="acad-row-card ${isActive ? 'active' : ''}" data-tut-select="${p.id}">
            <div class="acad-row-main">
              <div class="acad-row-title">
                <span class="acad-part-tag">PART ${p.number}</span>
                ${Art.renderIcon(p.icon, 'ico-sm')}
                <span>${p.name}</span>
              </div>
              <div class="acad-row-sub">${p.desc}</div>
            </div>
            <button class="acad-check-toggle ${isDone ? 'is-done' : ''}" type="button" data-tut-toggle="${p.id}" aria-label="Toggle Part ${p.number} Completed" title="Toggle Completed">
              ${Art.renderIcon('check', 'ico-sm')}
            </button>
          </div>
        `;
      }).join('');

      el.sheetAcademyList.querySelectorAll('[data-tut-select]').forEach((row) => {
        row.addEventListener('click', (e) => {
          if (e.target.closest('[data-tut-toggle]')) return;
          state.tutorialPartId = row.dataset.tutSelect;
          playUiSound('click');
          syncUI();
        });
      });

      el.sheetAcademyList.querySelectorAll('[data-tut-toggle]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const pid = btn.dataset.tutToggle;
          if (state.completedTutParts.has(pid)) state.completedTutParts.delete(pid);
          else state.completedTutParts.add(pid);
          saveJson('starfront_tutorial_done_v1', Array.from(state.completedTutParts));
          playUiSound('confirm');
          syncUI();
        });
      });
    }
  }

  function renderGuideBody() {
    if (!el.guideBody) return;

    document.querySelectorAll('[data-gtab]').forEach((btn) => {
      const isActive = btn.dataset.gtab === state.guideTab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });

    if (state.guideTab === 'settings') {
      const s = state.settings;
      const soundOn = !s.muted;
      el.guideBody.innerHTML = `
        <div class="guide-section">
          <h3 class="guide-section-title">${Art.renderIcon(soundOn ? 'sound_on' : 'sound_off', 'ico-sm')}<span>Audio &amp; Volume</span></h3>
          <div class="settings-row">
            <div>
              <div class="settings-label">Game Audio</div>
              <div class="settings-sub">Quickly mute or unmute all sound effects</div>
            </div>
            <button id="set-mute-toggle" class="settings-toggle ${soundOn ? 'is-on' : ''}" type="button" aria-pressed="${soundOn}">${soundOn ? 'ON' : 'OFF'}</button>
          </div>
          <div class="settings-slider-group">
            <div class="settings-slider-head">
              <label class="settings-label" for="set-master-vol">Master Volume</label>
              <span id="set-master-val" class="settings-val">${s.masterVolume}%</span>
            </div>
            <input id="set-master-vol" class="settings-slider" type="range" min="0" max="100" step="5" value="${s.masterVolume}" ${s.muted ? 'disabled' : ''}>
          </div>
          <div class="settings-slider-group">
            <div class="settings-slider-head">
              <label class="settings-label" for="set-sfx-vol">Battle SFX</label>
              <span id="set-sfx-val" class="settings-val">${s.sfxVolume}%</span>
            </div>
            <input id="set-sfx-vol" class="settings-slider" type="range" min="0" max="100" step="5" value="${s.sfxVolume}" ${s.muted ? 'disabled' : ''}>
          </div>
          <div class="settings-slider-group">
            <div class="settings-slider-head">
              <label class="settings-label" for="set-ui-vol">UI Sounds</label>
              <span id="set-ui-val" class="settings-val">${s.uiVolume}%</span>
            </div>
            <input id="set-ui-vol" class="settings-slider" type="range" min="0" max="100" step="5" value="${s.uiVolume}" ${s.muted ? 'disabled' : ''}>
          </div>
        </div>

        <div class="guide-section">
          <h3 class="guide-section-title">${Art.renderIcon('clock', 'ico-sm')}<span>Match Time Pop-ups</span></h3>
          <div class="settings-row">
            <div>
              <div class="settings-label">Center Time Reminders</div>
              <div class="settings-sub">Show Overtime &amp; Tiebreaker pop-ups and the final 15-second countdown</div>
            </div>
            <button id="set-time-popups-toggle" class="settings-toggle ${s.timePopups ? 'is-on' : ''}" type="button" aria-pressed="${s.timePopups}">${s.timePopups ? 'ON' : 'OFF'}</button>
          </div>
        </div>
      `;

      el.guideBody.querySelector('#set-mute-toggle')?.addEventListener('click', () => {
        state.settings.muted = !state.settings.muted;
        saveJson('starfront_settings_v1', state.settings);
        if (!state.settings.muted) playUiSound('click');
        syncUI();
        renderGuideBody();
      });

      const bindSlider = (id, key) => {
        const input = el.guideBody.querySelector(id);
        if (!input) return;
        input.addEventListener('input', () => {
          state.settings[key] = Number(input.value) || 0;
          if (key === 'masterVolume' && state.settings[key] > 0) state.settings.muted = false;
          saveJson('starfront_settings_v1', state.settings);
          const valEl = el.guideBody.querySelector(id.replace('-vol', '-val'));
          if (valEl) valEl.textContent = `${state.settings[key]}%`;
          syncMuteIndicator();
        });
        input.addEventListener('change', () => playUiSound('click'));
      };
      bindSlider('#set-master-vol', 'masterVolume');
      bindSlider('#set-sfx-vol', 'sfxVolume');
      bindSlider('#set-ui-vol', 'uiVolume');

      el.guideBody.querySelector('#set-time-popups-toggle')?.addEventListener('click', () => {
        state.settings.timePopups = !state.settings.timePopups;
        saveJson('starfront_settings_v1', state.settings);
        playUiSound('click');
        renderGuideBody();
      });
      return;
    }

    if (state.guideTab === 'howto') {
      el.guideBody.innerHTML = `
        <div class="guide-section">
          <h3 class="guide-section-title">${Art.renderIcon('trophy', 'ico-sm')}<span>5-Minute Victory Rules</span></h3>
          <ul class="guide-list">
            <li><strong>0:00 – 3:30 Regulation:</strong> Harvest Minerals &amp; Gas, expand to flank <strong>Gold Minerals</strong>, and capture the center <strong>Watchtower</strong> for vision &amp; bonus Energy.</li>
            <li><strong>3:30 – 6:00 2X Overtime:</strong> Double resource &amp; Energy speed — Sudden Death with countdown to Tiebreaker.</li>
            <li><strong>6:00+ Tiebreaker:</strong> Main bases drain HP fast until one falls. Destroy all enemy Main Bases to win!</li>
          </ul>
        </div>
        <div class="guide-section">
          <h3 class="guide-section-title">${Art.renderIcon('tab_army', 'ico-sm')}<span>Controls &amp; Tactical Micro</span></h3>
          <ul class="guide-list">
            <li><strong>BASE &amp; BUILD:</strong> Tap or drag building cards onto the map. Tap any friendly building to train units, research tech, set Rally/Warp points, or Salvage for a 75% refund.</li>
            <li><strong>ARMY &amp; Lasso:</strong> Tap troop cards to multi-select, double-tap to isolate one type, or drag a lasso box on the map.</li>
            <li><strong>Orders &amp; Powers:</strong> Pick All / 1 Scout / 50% Split / Sq A-B and A-Move / Move / Hold, then tap the map.</li>
          </ul>
        </div>
        <div class="guide-section">
          <h3 class="guide-section-title">${Art.renderIcon('vanguard', 'ico-sm')}<span>Faction Signatures</span></h3>
          <ul class="guide-list">
            <li><strong>Terran Vanguard:</strong> Auto-lowering Capacity Depots, Medics, AoE Siege Tanks, and M.U.L.E. Drops.</li>
            <li><strong>Kryll Swarm:</strong> Bio-Creep (+22% speed &amp; regen), twin Buglings (×2), bouncing Mutalisks, and Swarm Frenzy.</li>
            <li><strong>Lotus Covenant:</strong> Recharging Chi Shields and Magenta Warp Fields for instant frontline spawning.</li>
          </ul>
        </div>
      `;
      return;
    }

    const tech = TECH_DATA[state.guideTab];
    if (!tech) return;

    const renderCost = (min, gas) => {
      let html = `<span class="cost-chip">${Art.renderIcon('minerals', 'ico-xs')}<span>${min}</span></span>`;
      if (gas > 0) html += `<span class="cost-chip">${Art.renderIcon('gas', 'ico-xs')}<span>${gas}</span></span>`;
      return html;
    };

    const renderList = (items, showCost) => items.map((item) => `
      <div class="tech-entry">
        <div class="tech-entry-head">
          <span class="tech-entry-name">${Art.renderIcon(item.icon, 'ico-sm')}<span>${item.name}</span></span>
          <span class="tech-entry-cost">${showCost ? renderCost(item.min, item.gas) : `<span class="cost-chip">${Art.renderIcon('energy', 'ico-xs')}<span>${item.cost}</span></span>`}</span>
        </div>
        <div class="tech-entry-sub">${item.sub || item.desc}</div>
        ${item.chips ? `<div class="tech-stat-row">${item.chips.map((c) => `<span class="tech-chip ${c.includes('HP') ? 'hp' : c.includes('DPS') || c.includes('AoE') ? 'dps' : 'pwr'}">${c}</span>`).join('')}</div>` : ''}
      </div>
    `).join('');

    el.guideBody.innerHTML = `
      <div class="guide-section">
        <h3 class="guide-section-title">${Art.renderIcon('energy', 'ico-sm')}<span>Commander Powers</span></h3>
        ${renderList(tech.powers, false)}
      </div>
      <div class="guide-section">
        <h3 class="guide-section-title">${Art.renderIcon('cat_base', 'ico-sm')}<span>Buildings</span></h3>
        ${renderList(tech.buildings, true)}
      </div>
      <div class="guide-section">
        <h3 class="guide-section-title">${Art.renderIcon('tab_army', 'ico-sm')}<span>Units</span></h3>
        ${renderList(tech.units, true)}
      </div>
    `;
  }

  function syncMuteIndicator() {
    el.settingsMuteDot?.classList.toggle('hidden', !state.settings.muted);
  }

  function syncUI(animateHero) {
    const isAi = state.mode === 'ai';
    const isMp = state.mode === 'mp';
    const isTut = state.mode === 'tutorial';
    const isTest = state.mode === 'test';

    // Update dynamic atmosphere on <body>
    const activeThemeFaction = isTut
      ? (TUTORIAL_PARTS.find((p) => p.id === state.tutorialPartId)?.faction || 'vanguard')
      : state.playerFaction;
    document.body.dataset.faction = activeThemeFaction;
    document.body.dataset.mode = state.mode;

    // Mode dock tabs
    document.querySelectorAll('.mode-tab[data-mode]').forEach((btn) => {
      const active = btn.dataset.mode === state.mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    // Center stage switch: Faction Showcase vs Starfront Academy
    el.factionStage?.classList.toggle('hidden', isTut);
    el.academyStage?.classList.toggle('hidden', !isTut);

    // Testing context pill on stage
    if (el.stageContextBar) {
      if (isTest) {
        el.stageContextBar.classList.remove('hidden');
        el.stageContextBar.innerHTML = `${Art.renderIcon('mode_test', 'ico-xs')}<span>Sandbox · No Timer · In-Match Side Switch</span>`;
      } else {
        el.stageContextBar.classList.add('hidden');
      }
    }

    // Floating Active 1v1 Room Ticket on stage
    const showLiveRoom = isMp && Boolean(state.mpRoom);
    el.mpLiveBanner?.classList.toggle('hidden', !showLiveRoom);
    if (showLiveRoom && state.mpRoom) {
      el.mpLiveCode.textContent = state.mpRoom.code;
      el.mpLiveStatus.textContent = state.mpRoom.status;
    }

    // Faction Hero Stage details
    const fac = FACTIONS[state.playerFaction] || FACTIONS.vanguard;
    renderHeroDiorama(fac.id, Boolean(animateHero));
    if (el.factionTraitBadge) el.factionTraitBadge.textContent = fac.badge;
    if (el.factionHeroName) el.factionHeroName.textContent = fac.name;
    if (el.factionHeroDesc) el.factionHeroDesc.textContent = fac.desc;
    if (el.factionTechLabel) {
      el.factionTechLabel.textContent =
        fac.id === 'random' ? 'Open Commander Field Guide' : `Inspect ${fac.shortName} Tech Tree`;
    }

    el.factionDock?.querySelectorAll('[data-faction]').forEach((btn) => {
      const active = btn.dataset.faction === state.playerFaction;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', String(active));
    });

    // Academy Views
    renderAcademyViews();

    // Loadout Tickets (Zone 3)
    const activeArena = ARENAS.find((a) => a.id === state.mapId) || ARENAS[0];
    const activePart = TUTORIAL_PARTS.find((p) => p.id === state.tutorialPartId) || TUTORIAL_PARTS[0];

    if (isTut) {
      // Ticket A shows Twin Bridges academy arena (read-only / info)
      el.ticketArenaThumb.innerHTML = Art.MAP_THUMBS.twin_bridges;
      el.ticketArenaVal.textContent = 'Twin Bridges';
      el.ticketArenaSub.textContent = 'Academy Arena';
      el.btnTicketArena.dataset.action = 'academy';

      // Ticket B opens full 6-Part Academy Sheet
      el.ticketRulesIco.innerHTML = Art.renderIcon(activePart.icon, 'ico-md');
      el.ticketRulesK.textContent = 'CHAPTER';
      el.ticketRulesVal.textContent = `Part ${activePart.number} of 6`;
      el.ticketRulesSub.textContent = `${state.completedTutParts.size}/6 Completed`;
    } else {
      el.ticketArenaThumb.innerHTML = Art.MAP_THUMBS[activeArena.id] || Art.MAP_THUMBS.random;
      el.ticketArenaVal.textContent = activeArena.name;
      el.ticketArenaSub.textContent = isMp ? 'Creator Map' : activeArena.meta;
      el.btnTicketArena.dataset.action = 'arena';

      if (isAi) {
        const oppName = FACTIONS[state.aiFaction]?.shortName || 'Random';
        el.ticketRulesIco.innerHTML = Art.renderIcon(
          state.aiFaction === 'random' ? 'mode_ai' : state.aiFaction,
          'ico-md'
        );
        el.ticketRulesK.textContent = 'BOT SETUP';
        const diffName = DIFF_LABELS[state.difficulty];
        el.ticketRulesVal.textContent = diffName === 'Commander' ? 'Commander' : `${diffName} Bot`;
        el.ticketRulesSub.textContent = `${oppName} · ${STYLE_LABELS[state.aiPersonality]}`;
      } else if (isMp) {
        el.ticketRulesIco.innerHTML = Art.renderIcon('mode_mp', 'ico-md');
        el.ticketRulesK.textContent = '1v1 ROOMS';
        el.ticketRulesVal.textContent = state.mpRoom ? `Code: ${state.mpRoom.code}` : 'Create / Join';
        el.ticketRulesSub.textContent = state.mpRoom ? 'Room Active' : '4-Letter Code';
      } else if (isTest) {
        const oppName = FACTIONS[state.aiFaction]?.shortName || 'Random';
        el.ticketRulesIco.innerHTML = Art.renderIcon(
          state.aiFaction === 'random' ? 'mode_test' : state.aiFaction,
          'ico-md'
        );
        el.ticketRulesK.textContent = 'SANDBOX';
        el.ticketRulesVal.textContent = `vs ${oppName}`;
        el.ticketRulesSub.textContent = 'Static / Bot Toggle';
      }
    }

    // Primary Launch CTA (Zone 4)
    if (el.btnLaunch && el.launchCtaContent) {
      if (isTut) {
        el.btnLaunch.disabled = false;
        el.launchCtaContent.innerHTML = `${Art.renderIcon('mode_tutorial', 'ico-lg')}<span>START PART ${activePart.number}!</span>`;
      } else if (isTest) {
        el.btnLaunch.disabled = false;
        el.launchCtaContent.innerHTML = `${Art.renderIcon('mode_test', 'ico-lg')}<span>LAUNCH TESTING!</span>`;
      } else if (isAi) {
        el.btnLaunch.disabled = false;
        el.launchCtaContent.innerHTML = `${Art.renderIcon('play', 'ico-lg')}<span>LAUNCH BATTLE!</span>`;
      } else if (state.mpRoom) {
        el.btnLaunch.disabled = true;
        el.launchCtaContent.innerHTML = `${Art.renderIcon('hourglass', 'ico-md')}<span>WAITING FOR OPPONENT...</span>`;
      } else {
        el.btnLaunch.disabled = false;
        el.launchCtaContent.innerHTML = `${Art.renderIcon('mode_mp', 'ico-lg')}<span>QUICK MATCH!</span>`;
      }
    }

    // Sync Arena Sheet
    el.sheetArenaMpNote?.classList.toggle('hidden', !isMp);
    renderArenaSheet();

    // Sync Bot / Testing Sheet
    if (el.sheetBotTitleText) {
      el.sheetBotTitleText.textContent = isTest ? 'SANDBOX OPPONENT' : 'BOT MATCH SETUP';
    }
    el.sheetBotDiffGroup?.classList.toggle('hidden', isTest);
    el.sheetBotStyleGroup?.classList.toggle('hidden', isTest);
    el.sheetTestNote?.classList.toggle('hidden', !isTest);

    el.botOppGrid?.querySelectorAll('[data-ai-faction]').forEach((b) => {
      b.classList.toggle('active', b.dataset.aiFaction === state.aiFaction);
    });
    el.botDiffGrid?.querySelectorAll('[data-diff]').forEach((b) => {
      b.classList.toggle('active', b.dataset.diff === state.difficulty);
    });
    el.botStyleGrid?.querySelectorAll('[data-ai-style]').forEach((b) => {
      b.classList.toggle('active', b.dataset.aiStyle === state.aiPersonality);
    });

    // Sync MP Sheet
    el.mpErrorText?.classList.toggle('hidden', !state.mpError);
    if (el.mpErrorText) el.mpErrorText.textContent = state.mpError;
    el.mpRoomBox?.classList.toggle('hidden', !state.mpRoom);
    if (state.mpRoom) {
      el.mpRoomCode.textContent = state.mpRoom.code;
      el.mpStatusText.textContent = state.mpRoom.status;
    }

    syncMuteIndicator();
  }

  // ==================== MULTIPLAYER SIMULATED ROOM HELPERS ====================
  function generateRoomCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let out = '';
    for (let i = 0; i < 4; i++) {
      out += alphabet[Math.floor(Math.random() * alphabet.length)];
    }
    return out;
  }

  function copyRoomCode(btnEl) {
    const code = state.mpRoom?.code;
    if (!code || code === 'AUTO') return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    playUiSound('confirm');
    showToast(`Copied room code ${code}!`);
    if (btnEl) {
      const prev = btnEl.textContent;
      btnEl.textContent = 'Copied!';
      setTimeout(() => {
        btnEl.textContent = prev;
      }, 1200);
    }
  }

  function startMpRoom(code, status, isQueue) {
    state.mpError = '';
    state.mpRoom = { code, status, isQueue: Boolean(isQueue) };
    playUiSound('confirm');
    syncUI();
  }

  function leaveMpRoom() {
    state.mpRoom = null;
    state.mpError = '';
    playUiSound('cancel');
    syncUI();
  }

  // ==================== LAUNCH BRIEFING (STANDALONE TEST FEEDBACK) ====================
  function openLaunchBriefing() {
    const rows = [];
    const activeArena = ARENAS.find((a) => a.id === state.mapId) || ARENAS[0];
    const yourFac = FACTIONS[state.playerFaction] || FACTIONS.vanguard;
    const oppFac = FACTIONS[state.aiFaction] || FACTIONS.random;

    if (state.mode === 'tutorial') {
      const part = TUTORIAL_PARTS.find((p) => p.id === state.tutorialPartId) || TUTORIAL_PARTS[0];
      el.launchTitle.textContent = 'STARFRONT ACADEMY';
      rows.push(['Mission', `Part ${part.number}: ${part.name}`]);
      rows.push(['Faction', FACTIONS[part.faction].name]);
      rows.push(['Opponent', FACTIONS[part.enemyFaction].name]);
      rows.push(['Arena', 'Twin Bridges']);
    } else if (state.mode === 'test') {
      el.launchTitle.textContent = 'SANDBOX TESTING';
      rows.push(['Your Faction', yourFac.name]);
      rows.push(['Opponent', oppFac.name]);
      rows.push(['Arena', activeArena.name]);
      rows.push(['Timer', 'Unlimited · Free Side Switch']);
    } else {
      el.launchTitle.textContent = 'VS BOT SKIRMISH';
      rows.push(['Your Faction', yourFac.name]);
      rows.push(['Opponent', oppFac.name]);
      rows.push(['Bot Level', DIFF_LABELS[state.difficulty]]);
      rows.push(['Bot Style', STYLE_LABELS[state.aiPersonality]]);
      rows.push(['Arena', activeArena.name]);
    }

    el.launchSummary.innerHTML = rows
      .map(([k, v]) => `<div class="launch-kv"><span class="launch-k">${k}</span><span class="launch-v">${v}</span></div>`)
      .join('');

    playUiSound('launch');
    closeAllSheets();
    el.launchModal.classList.remove('hidden');
  }

  // ==================== EVENT BINDINGS ====================
  function cycleFaction(delta) {
    const idx = FACTION_ORDER.indexOf(state.playerFaction);
    const nextIdx = (idx + delta + FACTION_ORDER.length) % FACTION_ORDER.length;
    state.playerFaction = FACTION_ORDER[nextIdx];
    playUiSound('swap');
    syncUI(true);
  }

  function bindEvents() {
    // Hydrate brand crest & static SVG icons
    if (el.brandCrest) el.brandCrest.innerHTML = Art.renderBrandCrest();
    Art.hydrateIcons(document);

    // Top chrome buttons
    el.btnOpenGuide?.addEventListener('click', () => {
      state.guideTab = 'howto';
      renderGuideBody();
      openSheet(el.sheetGuide);
    });
    el.btnOpenSettings?.addEventListener('click', () => {
      state.guideTab = 'settings';
      renderGuideBody();
      openSheet(el.sheetGuide);
    });

    // Inspect active faction tech tree link
    el.btnInspectTech?.addEventListener('click', () => {
      const fac = FACTIONS[state.playerFaction] || FACTIONS.vanguard;
      state.guideTab = fac.techTab || 'howto';
      renderGuideBody();
      openSheet(el.sheetGuide);
    });

    // Faction prev/next & dock buttons
    el.btnFactionPrev?.addEventListener('click', () => cycleFaction(-1));
    el.btnFactionNext?.addEventListener('click', () => cycleFaction(1));
    el.factionDock?.querySelectorAll('[data-faction]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.playerFaction === btn.dataset.faction) return;
        state.playerFaction = btn.dataset.faction;
        playUiSound('swap');
        syncUI(true);
      });
    });

    // Touch / pointer swipe on Hero Stage
    let swipeStartX = null;
    el.heroShowcase?.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      swipeStartX = e.clientX;
    });
    el.heroShowcase?.addEventListener('pointerup', (e) => {
      if (swipeStartX === null) return;
      const dx = e.clientX - swipeStartX;
      swipeStartX = null;
      if (Math.abs(dx) >= 38) {
        cycleFaction(dx < 0 ? 1 : -1);
      }
    });

    // Mode Dock tabs
    document.querySelectorAll('.mode-tab[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.mode === btn.dataset.mode) return;
        state.mode = btn.dataset.mode;
        playUiSound('click');
        syncUI(true);
      });
    });

    // Ticket A (Arena or Academy)
    el.btnTicketArena?.addEventListener('click', () => {
      if (state.mode === 'tutorial') {
        openSheet(el.sheetAcademy);
      } else {
        openSheet(el.sheetArena);
      }
    });

    // Ticket B (Bot Setup / 1v1 Live / Testing / Academy)
    el.btnTicketRules?.addEventListener('click', () => {
      if (state.mode === 'mp') {
        openSheet(el.sheetMp);
      } else if (state.mode === 'tutorial') {
        openSheet(el.sheetAcademy);
      } else {
        openSheet(el.sheetBot);
      }
    });

    // Bot & Testing Sheet choices
    el.botOppGrid?.querySelectorAll('[data-ai-faction]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.aiFaction = btn.dataset.aiFaction;
        playUiSound('click');
        syncUI();
      });
    });
    el.botDiffGrid?.querySelectorAll('[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.difficulty = btn.dataset.diff;
        playUiSound('click');
        syncUI();
      });
    });
    el.botStyleGrid?.querySelectorAll('[data-ai-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.aiPersonality = btn.dataset.aiStyle;
        playUiSound('click');
        syncUI();
      });
    });

    // 1v1 Live Multiplayer Sheet controls
    el.btnMpCreate?.addEventListener('click', () => {
      const code = generateRoomCode();
      const mapName = (ARENAS.find((a) => a.id === state.mapId) || ARENAS[0]).name;
      startMpRoom(code, `Room Ready (${mapName})! Share code & wait for opponent...`, false);
    });
    el.btnMpQuick?.addEventListener('click', () => {
      startMpRoom('AUTO', 'In Quick Match queue... waiting for opponent', true);
    });
    el.inputRoomCode?.addEventListener('input', () => {
      el.inputRoomCode.value = el.inputRoomCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    });
    el.btnMpJoin?.addEventListener('click', () => {
      const code = (el.inputRoomCode?.value || '').trim().toUpperCase();
      if (code.length !== 4) {
        state.mpError = 'Enter a 4-letter Room Code!';
        playUiSound('error');
        syncUI();
        return;
      }
      startMpRoom(code, `Joining room ${code}... waiting for host sync`, false);
    });
    el.btnMpCopy?.addEventListener('click', () => copyRoomCode(el.btnMpCopy));
    el.btnMpLiveCopy?.addEventListener('click', () => copyRoomCode(el.btnMpLiveCopy));
    el.btnMpCancel?.addEventListener('click', leaveMpRoom);
    el.btnMpLiveLeave?.addEventListener('click', leaveMpRoom);

    // Primary Launch CTA
    el.btnLaunch?.addEventListener('click', () => {
      if (state.mode === 'mp') {
        if (state.mpRoom) return;
        startMpRoom('AUTO', 'In Quick Match queue... waiting for opponent', true);
        showToast('Queued for 1v1 Quick Match!');
        return;
      }
      openLaunchBriefing();
    });

    el.btnLaunchClose?.addEventListener('click', () => {
      playUiSound('click');
      closeAllSheets();
    });

    // Guide tab switcher
    document.querySelectorAll('[data-gtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.guideTab = btn.dataset.gtab;
        playUiSound('click');
        renderGuideBody();
      });
    });

    // Close sheets on button click or backdrop click
    document.querySelectorAll('[data-close-sheet]').forEach((btn) => {
      btn.addEventListener('click', () => {
        playUiSound('click');
        closeAllSheets();
      });
    });

    allSheets.forEach((backdrop) => {
      backdrop?.addEventListener('click', (e) => {
        if (e.target === backdrop) {
          playUiSound('click');
          closeAllSheets();
        }
      });
    });

    // Keyboard shortcuts (Escape closes sheet, Left/Right cycles factions)
    window.addEventListener('keydown', (e) => {
      const anyOpen = allSheets.some((s) => s && !s.classList.contains('hidden'));
      if (e.key === 'Escape' && anyOpen) {
        playUiSound('click');
        closeAllSheets();
        return;
      }
      if (!anyOpen && state.mode !== 'tutorial') {
        if (e.key === 'ArrowLeft') cycleFaction(-1);
        else if (e.key === 'ArrowRight') cycleFaction(1);
      }
    });
  }

  // ==================== BOOT ====================
  bindEvents();
  syncUI(false);
})();
