import {
  APP_VERSION_LABEL,
  ENTITY_KINDS,
  MATCH_PHASE,
  MATCH_STATUS,
  MATCH_TIMING,
  ORDER_TYPES,
} from '../data/constants.js';
import {
  FACTIONS,
  getBuildingDef,
  getCommandAbilityDef,
  getFaction,
  getUnitDef,
  getUpgradeDef,
} from '../data/factions.js';
import { MAP_LIST } from '../data/maps.js';
import { hydrateStaticIcons, renderCostHtml, renderIcon } from './Icons.js';
import * as _loadingTips from './loading-tips.js';
import { getTutorialPart, TUTORIAL_PARTS } from './TutorialController.js';

function pickRandomLoadingTip(excludeTip = '') {
  void _loadingTips;
  return globalThis.__STARFRONT_LOADING_TIPS__.pickRandomLoadingTip(excludeTip);
}

function formatClock(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const BUILDING_SHORT_DESC = Object.freeze({
  // Vanguard Mechs (4 words max each)
  cc: 'Main base, Worker Bots',
  depot: 'Adds capacity, ally gate',
  refinery: 'Extracts green Gas',
  barracks: 'Builds Marines and Medics',
  techlab: 'Researches mech upgrades',
  factory: 'Builds Mecha Tanks',
  starport: 'Builds air fleet',
  turret: 'Ground rocket defense',
  flak: 'Anti-air flak turret',
  // Verdant Mutants (4 words max each)
  hatchery: 'Base tree, Bio-Roots hub',
  biopod: 'Capacity and Bio-Roots aura',
  extractor: 'Extracts green Gas',
  pool: 'Spawns twin Thorn-Hounds',
  evo: 'Researches jungle mutations',
  warren: 'Grows siege Turtle-Boars',
  hydraden: 'Grows ranged Briar-Vipers',
  spire: 'Grows Canopy-Bats, Behemoths',
  spore: 'Ground Snap-Blossom turret',
  skyspore: 'Anti-air Sky-Needle turret',
  // Lotus Monks (4 words max each)
  monastery: 'Main base, Warp field',
  shrine: 'Capacity and Warp field',
  chiwell: 'Extracts green Gas',
  sanctum: 'Trains Acolytes and Channelers',
  meditation: 'Researches Chi upgrades',
  astralhall: 'Trains siege Lotus Sages',
  pagoda: 'Trains Sky Monks, Avatars',
  obelisk: 'Ground Chi turret',
  skyobelisk: 'Anti-air Sky Spire',
});

export function getCompactBuildingInfo(factionId, typeId) {
  const def = getBuildingDef(factionId, typeId);
  if (!def) return null;
  const desc = BUILDING_SHORT_DESC[typeId] || String(def.role || '').split(/\s+/).slice(0, 4).join(' ');
  const stats = [`HP ${def.hp}`];
  if (def.maxShield > 0) stats.push(`SHD ${def.maxShield}`);
  if (def.armor > 0) stats.push(`Armor ${def.armor}`);
  if (def.supplyProvided > 0) stats.push(`+${def.supplyProvided} Cap`);
  if (def.attack?.damage > 0) {
    stats.push(`DMG ${def.attack.damage}`);
    stats.push(`Range ${def.attack.range}`);
    if (def.attack.canTargetGround && def.attack.canTargetAir) stats.push('Ground & Air');
    else if (def.attack.canTargetAir) stats.push('Air Only');
    else stats.push('Ground');
  }
  const cost = def.gasCost > 0 ? `${def.mineralCost}M / ${def.gasCost}G` : `${def.mineralCost}M`;
  stats.push(cost);
  return {
    title: `${renderIcon(def.icon, 'ico-sm')}<span>${escapeHtml(def.name)}</span>`,
    desc,
    statsLine: stats.join(' · '),
    bodyHtml: `<div class="hud-info-desc">${escapeHtml(desc)}</div><div class="hud-info-stats">${escapeHtml(stats.join(' · '))}</div>`,
  };
}

export function getCompactUnitInfo(factionId, typeId) {
  const uDef = getUnitDef(factionId, typeId);
  if (!uDef) return null;
  const line1 = [`HP ${uDef.hp}`];
  if (uDef.maxShield > 0) line1.push(`SHD ${uDef.maxShield}`);
  if (uDef.armor > 0) line1.push(`Armor ${uDef.armor}`);
  line1.push(`Cap ${uDef.supplyCost ?? 1}`);
  if (uDef.spawnCount > 1) line1.push(`×${uDef.spawnCount}`);

  const line2 = [];
  if (uDef.isWorker) {
    line2.push('Mines Crystals & Gas');
  } else if (uDef.heal?.rate > 0) {
    line2.push(`Heal ${uDef.heal.rate}/s`);
    line2.push(`Range ${uDef.heal.range}`);
  } else if (uDef.attack?.damage > 0) {
    line2.push(`DMG ${uDef.attack.damage}`);
    if (uDef.attack.armorPen > 0) {
      line2.push(`${Math.round(uDef.attack.armorPen * 100)}% Pen`);
    }
    if (uDef.attack.buildingDamageMultiplier > 1) {
      line2.push(`+${Math.round((uDef.attack.buildingDamageMultiplier - 1) * 100)}% Bldg`);
    }
    line2.push(`Range ${uDef.attack.range}`);
    if (uDef.attack.canTargetGround && uDef.attack.canTargetAir) line2.push('Ground & Air');
    else if (uDef.attack.canTargetAir) line2.push('Air Only');
    else line2.push('Ground');
  }
  if (uDef.ability?.name) line2.push(uDef.ability.name);

  return {
    title: `${renderIcon(uDef.icon, 'ico-sm')}<span>${escapeHtml(uDef.name)}</span>`,
    statsLine: line1.join(' · '),
    detailLine: line2.join(' · '),
    bodyHtml: `<div class="hud-info-desc">${escapeHtml(line1.join(' · '))}</div>${line2.length ? `<div class="hud-info-stats">${escapeHtml(line2.join(' · '))}</div>` : ''}`,
  };
}

export function getCompactUpgradeInfo(factionId, upgId) {
  const upg = getUpgradeDef(factionId, upgId);
  if (!upg) return null;
  const cost = upg.gasCost > 0 ? `${upg.mineralCost}M / ${upg.gasCost}G` : `${upg.mineralCost}M`;
  return {
    title: `${renderIcon(upg.icon, 'ico-sm')}<span>${escapeHtml(upg.name)}</span>`,
    bodyHtml: `<div class="hud-info-desc">${escapeHtml(upg.description || '')}</div><div class="hud-info-stats">${escapeHtml(cost)}</div>`,
  };
}

export function getConstructOrderForFaction(faction) {
  if (!faction || !faction.buildings) return [];
  const preferredByFaction = {
    vanguard: ['depot', 'refinery', 'barracks', 'techlab', 'factory', 'starport', 'turret', 'flak', 'cc'],
    swarm: ['biopod', 'extractor', 'pool', 'evo', 'warren', 'hydraden', 'spire', 'spore', 'skyspore', 'hatchery'],
    lotus: ['shrine', 'chiwell', 'sanctum', 'meditation', 'astralhall', 'pagoda', 'obelisk', 'skyobelisk', 'monastery'],
  };
  const keys = Object.keys(faction.buildings);
  const preferred = (preferredByFaction[faction.id] || []).filter((id) => faction.buildings[id]);
  for (const id of keys) {
    if (!preferred.includes(id)) {
      preferred.push(id);
    }
  }
  return preferred;
}

export function getAllArmyTargetTypes(units, faction) {
  const presentTypes = [];
  const workerSet = new Set();
  for (const u of units || []) {
    if (!presentTypes.includes(u.typeId)) presentTypes.push(u.typeId);
    if (u.isWorker) workerSet.add(u.typeId);
  }
  const unitOrder = faction ? Object.keys(faction.units || {}) : presentTypes;
  const orderedTypes = unitOrder.filter((t) => presentTypes.includes(t));
  for (const t of presentTypes) {
    if (!orderedTypes.includes(t)) orderedTypes.push(t);
  }
  const combatTypes = orderedTypes.filter(
    (t) => !faction?.units?.[t]?.isWorker && !workerSet.has(t)
  );
  return combatTypes.length > 0 ? combatTypes : orderedTypes;
}

export function computeSyncedArmySelection(units, faction, uiState) {
  const unitList = units || [];
  const ownedIds = new Set(unitList.map((u) => u.id));
  const ownedTypes = new Set(unitList.map((u) => u.typeId));
  const allTargets = getAllArmyTargetTypes(unitList, faction);
  const subset = uiState.subsetMode || 'all';

  let lassoUnitIds = uiState.lassoUnitIds ? new Set(uiState.lassoUnitIds) : null;
  if (lassoUnitIds) {
    for (const id of Array.from(lassoUnitIds)) {
      if (!ownedIds.has(id)) lassoUnitIds.delete(id);
    }
    if (lassoUnitIds.size === 0) {
      lassoUnitIds = null;
    }
  }

  let selectedUnitTypes = new Set(uiState.selectedUnitTypes || []);
  for (const t of Array.from(selectedUnitTypes)) {
    if (!ownedTypes.has(t)) selectedUnitTypes.delete(t);
  }

  if (
    uiState.allArmyMode &&
    !lassoUnitIds &&
    subset !== 'squadA' &&
    subset !== 'squadB'
  ) {
    selectedUnitTypes = new Set(allTargets);
  }

  let pool;
  if (subset === 'squadA') {
    pool = unitList.filter((u) => u.squad === 'A');
  } else if (subset === 'squadB') {
    pool = unitList.filter((u) => u.squad === 'B');
  } else if (lassoUnitIds) {
    pool = unitList.filter((u) => lassoUnitIds.has(u.id));
  } else if (selectedUnitTypes.size > 0) {
    pool = unitList.filter((u) => selectedUnitTypes.has(u.typeId));
  } else {
    pool = [];
  }

  if (pool.length > 0 && subset === 'scout') {
    pool = [pool[0]];
  } else if (pool.length > 0 && subset === 'half') {
    const halfCount = Math.max(1, Math.ceil(pool.length / 2));
    pool = pool.slice(0, halfCount);
  }

  return {
    allTargets,
    lassoUnitIds,
    selectedUnitTypes,
    selectedUnitIds: new Set(pool.map((u) => u.id)),
    hasSelectedArmy: pool.length > 0,
  };
}

export function collectSelectedUnitAbilities(units, selectedUnitIds, factionId) {
  const selSet =
    selectedUnitIds instanceof Set ? selectedUnitIds : new Set(selectedUnitIds || []);
  if (selSet.size === 0) return [];

  const faction = getFaction(factionId);
  const unitOrder = faction ? Object.keys(faction.units || {}) : [];
  const rankMap = new Map(unitOrder.map((t, idx) => [t, idx]));

  const abilityMap = new Map();
  for (const u of units || []) {
    if (!selSet.has(u.id)) continue;
    const def = getUnitDef(u.factionId || factionId, u.typeId);
    const ab = def?.ability;
    if (!ab) continue;

    let entry = abilityMap.get(ab.id);
    if (!entry) {
      entry = {
        ability: ab,
        orderRank: rankMap.has(u.typeId) ? rankMap.get(u.typeId) : 999,
        eligibleUnits: [],
        readyUnits: [],
        minCd: Infinity,
      };
      abilityMap.set(ab.id, entry);
    }
    entry.eligibleUnits.push(u);
    const cd = u.abilityCooldown || 0;
    if (cd <= 0) {
      entry.readyUnits.push(u);
    }
    const ceilCd = Math.ceil(cd);
    if (ceilCd < entry.minCd) entry.minCd = ceilCd;
  }

  return Array.from(abilityMap.values())
    .sort((a, b) => a.orderRank - b.orderRank)
    .map((entry) => ({
      ...entry,
      minCd: Number.isFinite(entry.minCd) ? Math.max(0, entry.minCd) : 0,
      allSieged:
        entry.ability.id === 'siege_toggle' &&
        entry.eligibleUnits.length > 0 &&
        entry.eligibleUnits.every((u) => Boolean(u.isSieged)),
    }));
}

export function applyTroopCardSelection(uiState, typeId, { isDoubleTap = false } = {}) {
  const nextTypes = new Set(uiState?.selectedUnitTypes || []);
  if (isDoubleTap) {
    return {
      allArmyMode: false,
      lassoUnitIds: null,
      subsetMode: 'all',
      selectedUnitTypes: new Set([typeId]),
      userDeselected: false,
    };
  }

  if (nextTypes.has(typeId)) {
    nextTypes.delete(typeId);
  } else {
    nextTypes.add(typeId);
  }
  const subsetMode =
    uiState?.subsetMode === 'squadA' || uiState?.subsetMode === 'squadB'
      ? 'all'
      : uiState?.subsetMode || 'all';
  return {
    allArmyMode: false,
    lassoUnitIds: null,
    subsetMode,
    selectedUnitTypes: nextTypes,
    userDeselected: nextTypes.size === 0,
  };
}

export function getIdleWorkerIds(entities, viewerTeam) {
  if (!Array.isArray(entities) || entities.length === 0) return [];
  const team = viewerTeam === 1 ? 1 : 0;
  const ids = [];
  for (const e of entities) {
    if (!e || e.team !== team) continue;
    if (e.kind === ENTITY_KINDS.BUILDING || e.tileW != null) continue;
    if (e.isDead || (e.hp != null && e.hp <= 0)) continue;
    if (!e.isWorker || e.isMule) continue;
    if (e.order !== ORDER_TYPES.IDLE) continue;
    ids.push(e.id);
  }
  return ids;
}

export function computeTutorialMapTagLayout(screenPos, tagSize, bannerBounds = null) {
  const pad = 6;
  const tagW = Math.max(1, tagSize?.w || 100);
  const tagH = Math.max(1, tagSize?.h || 34);
  const ringR = screenPos?.ringRadiusPx ?? 18;

  const viewportW = Math.max(
    screenPos?.viewportWidth || 0,
    screenPos?.arenaRight || 0,
    tagW + pad * 2
  );
  const viewportH = Math.max(
    screenPos?.viewportHeight || 0,
    screenPos?.arenaBottom || 0,
    tagH + pad * 2
  );

  let minTop = pad;
  let maxBottom = viewportH - pad;
  if (bannerBounds) {
    if (bannerBounds.pos === 'top' && Number.isFinite(bannerBounds.bottom)) {
      minTop = Math.max(pad, bannerBounds.bottom + 4);
    } else if (bannerBounds.pos === 'bottom' && Number.isFinite(bannerBounds.top)) {
      maxBottom = Math.min(viewportH - pad, bannerBounds.top - 4);
    }
  }
  if (maxBottom - minTop < tagH) {
    minTop = pad;
    maxBottom = viewportH - pad;
  }

  const aboveTop = screenPos.y - ringR - tagH - 4;
  const belowTop = screenPos.y + ringR + 4;
  let placeBelow = aboveTop < minTop;
  if (placeBelow && belowTop + tagH > maxBottom && aboveTop >= pad) {
    placeBelow = false;
  }

  const rawLeft = screenPos.x - tagW * 0.5;
  const maxLeft = Math.max(pad, viewportW - tagW - pad);
  const left = Math.max(pad, Math.min(maxLeft, rawLeft));

  const rawTop = placeBelow ? belowTop : aboveTop;
  const maxTop = Math.max(minTop, maxBottom - tagH);
  const top = Math.max(minTop, Math.min(maxTop, rawTop));

  const arrowPad = Math.min(12, tagW * 0.5);
  const arrowX = Math.max(arrowPad, Math.min(tagW - arrowPad, screenPos.x - left));

  return {
    left: Math.round(left),
    top: Math.round(top),
    placeBelow,
    arrowX: Math.round(arrowX),
  };
}

export function resolveInitialLobbyMode({ isFirstVisit = false, onlineCount = 1 } = {}) {
  if (isFirstVisit) return 'tutorial';
  return typeof onlineCount === 'number' && onlineCount > 1 ? 'mp' : 'ai';
}

export function parseInviteRoomCode(search = '') {
  try {
    const params = new URLSearchParams(String(search || ''));
    const raw = params.get('room');
    if (!raw) return null;
    const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length !== 4 || clean === 'AUTO') return null;
    return clean;
  } catch {
    return null;
  }
}

export class HUDController {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;

    this.lobbyConfig = {
      mode: 'ai', // 'ai' | 'mp' | 'tutorial' | 'test'
      playerFaction: 'vanguard',
      aiFaction: 'random',
      difficulty: 'veteran',
      aiPersonality: 'random',
      mapId: 'twin_bridges',
      tutorialPartId: 'part0_orientation',
    };

    this.uiState = {
      screen: 'lobby', // 'lobby' | 'game'
      activeTab: 'base', // 'base' | 'army'
      baseSubMode: 'construct', // 'construct' | 'building'
      selectedBuildingId: null,
      placementMode: null, // { buildingTypeId, tileW, tileH, tileX, tileY, valid, reason }
      targetingAbility: null, // { kind: 'command'|'unit', abilityId, radius, name, unitIds? }
      settingRally: false,
      lassoRect: null,
      tutorialBeacon: null,
      tutorialSuppressPostMatch: false,

      // Base construct filter state
      buildFilter: 'all', // 'all' | 'base' | 'military' | 'science' | 'defense'

      // Army tab state
      allArmyMode: false,
      selectedUnitTypes: new Set(),
      lassoUnitIds: null, // Set<string> | null
      subsetMode: 'all', // 'all' | 'scout' | 'half' | 'squadA' | 'squadB'
      orderMode: ORDER_TYPES.ATTACK_MOVE, // 'attack_move' | 'move'
      selectedUnitIds: new Set(),
      hasSelectedArmy: false,
      bindNextSquad: 'A',
    };

    this._latestSnapshot = null;
    this._aiMatchInfo = null;
    this._lastToastTime = 0;
    this._toastTimer = null;
    this._centerBannerTimer = null;
    this._lastCountdownSec = null;
    this._lastShownAlertKey = null;
    this._endShown = false;
    this._mpWaiting = false;
    this._userChoseLobbyMode = false;
    this._userDeselectedArmy = false;
    this._activeHudInfoKey = null;
    this._hudInfoTimer = null;
    this._cancelActiveHold = null;
    this._completedTutParts = this._loadCompletedTutParts();
    this._settings = this._loadSettings();
    this._cardDrag = null;
    this._cardDragListenersAttached = false;
    this._onCardDragMove = null;
    this._onCardDragUp = null;
    this._onCardDragCancel = null;
    this._suppressCardClickUntil = 0;
    this._guideTab = 'settings';
    this._isInMatchGuide = false;
    this._dualPanelMq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(min-width: 960px) and (min-aspect-ratio: 11/10)')
        : null;
    this._lastPlacementLabelKey = '';
    this._lastHudVals = { minerals: null, gas: null, supply: null, energy: null, armyCount: null };
    this._tutPtrTagSize = { label: null, w: 84, h: 22 };
    this._tutMapTagSize = { label: null, w: 100, h: 34 };
    this._eventAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;

    this._lastBaseSig = '';
    this._constructLayoutSig = '';
    this._constructCardRefs = new Map();
    this._inspectorLayoutSig = '';
    this._inspectorRefs = null;
    this._lastArmyCardsSig = '';
    this._armyLayoutSig = '';
    this._armyCardRefs = new Map();
    this._armyAllTargetTypes = [];
    this._unitAbilityBtnRefs = new Map();
    this._abilityLayoutSig = '';
    this._lastAbilitySig = '';
    this._lastTroopCardTap = null;
    this._lastTutPointerSel = null;
    this._lastTutUiTarget = null;
    this._lastPlacementLabelKey = '';
    this._lastHudVals = { minerals: null, gas: null, supply: null, energy: null, armyCount: null };
    this._clearCardDrag();
    this._cancelActiveHold?.();
    this._testFogEnabled = true;
    this._testInstantBuild = false;
    this._testZeroCost = false;

    this._el = {};
    this._bindElements();
    this._bindEvents();
    this._syncLobbyUI();
  }

  _bindElements() {
    const id = (s) => document.getElementById(s);
    this._el = {
      lobbyScreen: id('lobby-screen'),
      gameScreen: id('game-screen'),
      lobbyOnlinePill: id('lobby-online-pill'),
      lobbyOnlineCount: id('lobby-online-count'),
      btnModeAi: id('btn-mode-ai'),
      btnModeMp: id('btn-mode-mp'),
      btnModeTutorial: id('btn-mode-tutorial'),
      btnModeTest: id('btn-mode-test'),
      mpPanel: id('mp-panel'),
      btnMpCreate: id('btn-mp-create'),
      btnMpQuick: id('btn-mp-quick'),
      inputRoomCode: id('input-room-code'),
      btnMpJoin: id('btn-mp-join'),
      mpRoomBox: id('mp-room-box'),
      mpRoomCode: id('mp-room-code'),
      btnMpCopy: id('btn-mp-copy'),
      mpStatusText: id('mp-status-text'),
      btnMpCancel: id('btn-mp-cancel'),
      mpErrorText: id('mp-error-text'),
      playerFactionLabel: id('player-faction-label'),
      playerFactionCards: id('player-faction-cards'),
      tutorialPanelLabel: id('tutorial-panel-label'),
      aiOptionsWrap: id('ai-options-wrap'),
      aiOpponentRow: id('ai-opponent-row'),
      aiFactionPills: id('ai-faction-pills'),
      aiDiffRow: id('ai-diff-row'),
      aiDiffPills: id('ai-diff-pills'),
      aiStyleRow: id('ai-style-row'),
      aiStylePills: id('ai-style-pills'),
      testModeNote: id('test-mode-note'),
      tutorialModeNote: id('tutorial-mode-note'),
      tutorialPartList: id('tutorial-part-list'),
      arenaPanel: id('arena-panel'),
      arenaCards: id('arena-cards'),
      btnOpenGuide: id('btn-open-guide'),
      btnLaunchBattle: id('btn-launch-battle'),

      // Top HUD
      topHud: id('top-hud'),
      hudMinerals: id('hud-minerals'),
      hudGas: id('hud-gas'),
      hudSupply: id('hud-supply'),
      hudSupplyPill: id('hud-supply-pill'),
      hudEnergy: id('hud-energy'),
      btnPower0: id('btn-power-0'),
      btnPower0Ico: id('btn-power-0')?.querySelector('.pwr-ico') || null,
      btnPower0Cost: id('btn-power-0')?.querySelector('.pwr-cost') || null,
      btnPower1: id('btn-power-1'),
      btnPower1Ico: id('btn-power-1')?.querySelector('.pwr-ico') || null,
      btnPower1Cost: id('btn-power-1')?.querySelector('.pwr-cost') || null,
      hudClock: id('hud-clock'),
      hudClockPhase: id('hud-clock')?.querySelector('.clock-phase') || null,
      hudClockTime: id('hud-clock')?.querySelector('.clock-time') || null,
      btnHudPause: id('btn-hud-pause'),
      hudInfoPopover: id('hud-info-popover'),
      hudInfoTitle: id('hud-info-title'),
      hudInfoBody: id('hud-info-body'),
      btnHudInfoClose: id('btn-hud-info-close'),

      // Interactive Tutorial Banner
      tutorialBanner: id('tutorial-banner'),
      tutorialStepBadge: id('tutorial-step-badge'),
      tutorialTitle: id('tutorial-title'),
      tutorialText: id('tutorial-text'),
      tutorialProgressFill: id('tutorial-progress-fill'),
      btnTutorialLobby: id('btn-tutorial-lobby'),
      btnTutorialNext: id('btn-tutorial-next'),
      btnTutorialBack: id('btn-tutorial-back'),
      btnTutorialSkip: id('btn-tutorial-skip'),
      btnTutorialClose: id('btn-tutorial-close'),

      // Canvas overlays
      tutorialMapTag: id('tutorial-map-tag'),
      tutorialMapLabel: id('tutorial-map-label'),
      arenaPromptChip: id('arena-prompt-chip'),
      arenaPromptText: id('arena-prompt-text'),
      btnPromptCancel: id('btn-prompt-cancel'),
      btnIdleWorkers: id('btn-idle-workers'),
      idleWorkerIco: id('idle-worker-ico'),
      idleWorkerCount: id('idle-worker-count'),
      placementConfirmBar: id('placement-confirm-bar'),
      placementStatusLabel: id('placement-status-label'),
      btnPlaceCancel: id('btn-place-cancel'),
      deckDragCancelWrap: id('deck-drag-cancel-wrap'),
      deckDragCancel: id('deck-drag-cancel'),
      deckDragCancelSub: id('deck-drag-cancel-sub'),
      arenaWrap: id('arena-wrap'),
      arenaPhaseBanner: id('arena-phase-banner'),
      arenaPhaseTitle: id('arena-phase-title'),
      arenaPhaseSub: id('arena-phase-sub'),
      arenaCountdown: id('arena-countdown'),
      arenaCountdownNum: id('arena-countdown-num'),

      // Bottom command deck
      tabBase: id('tab-base'),
      tabArmy: id('tab-army'),
      armyTabCount: id('army-tab-count'),
      panelBase: id('panel-base'),
      panelArmy: id('panel-army'),
      buildFilterBar: id('build-filter-bar'),
      baseContent: id('base-content'),
      armyRow1: id('army-row-1'),
      armySubsetBtns: id('army-row-1') ? Array.from(id('army-row-1').querySelectorAll('[data-subset]')) : [],
      armyOrderBtns: id('army-row-1') ? Array.from(id('army-row-1').querySelectorAll('[data-order]')) : [],
      armySquadBtns: id('army-row-1') ? Array.from(id('army-row-1').querySelectorAll('[data-assign-squad]')) : [],
      armyRow2: id('army-row-2'),
      btnArmyDeselect: id('btn-army-deselect'),
      armyDeselectCnt: id('army-deselect-cnt'),
      unitAbilitiesGroup: id('unit-abilities-group'),

      // Guide / Pause modal
      guideModal: id('guide-modal'),
      guideModalTitle: id('guide-modal-title'),
      guideVersionBadge: id('guide-version-badge'),
      btnCloseGuide: id('btn-close-guide'),
      inmatchPauseBar: id('inmatch-pause-bar'),
      btnPauseResume: id('btn-pause-resume'),
      btnPauseTutorial: id('btn-pause-tutorial'),
      btnPauseQuit: id('btn-pause-quit'),
      guideBody: id('guide-body'),

      // Testing Mode Game Settings dock & modal
      testSettingsDock: id('test-settings-dock'),
      btnTestSettings: id('btn-test-settings'),
      testSettingsSideBadge: id('test-settings-side-badge'),
      testSettingsModal: id('test-settings-modal'),
      btnCloseTestSettings: id('btn-close-test-settings'),
      btnTestSettingsDone: id('btn-test-settings-done'),
      btnTestSide0: id('btn-test-side-0'),
      btnTestSide1: id('btn-test-side-1'),
      testSide0Ico: id('test-side-0-ico'),
      testSide0Sub: id('test-side-0-sub'),
      testSide1Ico: id('test-side-1-ico'),
      testSide1Sub: id('test-side-1-sub'),
      btnTestOppStatic: id('btn-test-opp-static'),
      btnTestOppBot: id('btn-test-opp-bot'),
      testBotOptions: id('test-bot-options'),
      testBotDiffPills: id('test-bot-diff-pills'),
      testBotStylePills: id('test-bot-style-pills'),
      setTestFogToggle: id('set-test-fog-toggle'),
      setTestInstantBuildToggle: id('set-test-instant-build-toggle'),
      setTestZeroCostToggle: id('set-test-zero-cost-toggle'),

      // Post-match modal
      postmatchModal: id('postmatch-modal'),
      postmatchBanner: id('postmatch-banner'),
      postmatchReason: id('postmatch-reason'),
      postmatchChart: id('postmatch-chart'),
      postmatchStats: id('postmatch-stats'),
      postmatchMpNote: id('postmatch-mp-note'),
      btnRematch: id('btn-rematch'),
      btnBackLobby: id('btn-back-lobby'),

      // Tutorial UI Pointer
      tutorialPointer: id('tutorial-pointer'),
      tutorialPointerRing: id('tutorial-pointer-ring'),
      tutorialPointerTag: id('tutorial-pointer-tag'),
      tutorialPointerLabel: id('tutorial-pointer-label'),

      // Startup & Battle Loading Overlay
      loadingOverlay: id('loading-overlay'),
      loadingTitle: id('loading-title'),
      loadingSubtitle: id('loading-subtitle'),
      loadingMatchup: id('loading-matchup'),
      loadingF0Ico: id('loading-f0-ico'),
      loadingF0Name: id('loading-f0-name'),
      loadingF1Ico: id('loading-f1-ico'),
      loadingF1Name: id('loading-f1-name'),
      loadingArenaBadge: id('loading-arena-badge'),
      loadingStatus: id('loading-status'),
      loadingPct: id('loading-pct'),
      loadingBarTrack: id('loading-bar-track'),
      loadingBarFill: id('loading-bar-fill'),
      loadingTip: id('loading-tip'),
    };
    this._loadingHideTimer = null;
    this._hasShownLoadingScreen = false;
    if (this._el.loadingTip && !this._el.loadingTip.textContent) {
      this._el.loadingTip.textContent = pickRandomLoadingTip();
    }
    hydrateStaticIcons(document);
    if (this._el.guideVersionBadge) {
      this._el.guideVersionBadge.textContent = APP_VERSION_LABEL;
    }
  }

  _bindEvents() {
    const el = this._el;

    // Lobby mode toggle
    el.btnModeAi?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this._userChoseLobbyMode = true;
      this.lobbyConfig.mode = 'ai';
      this._syncLobbyUI();
    });
    el.btnModeMp?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this._userChoseLobbyMode = true;
      this.lobbyConfig.mode = 'mp';
      this._syncLobbyUI();
    });
    el.btnModeTutorial?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this._userChoseLobbyMode = true;
      this.lobbyConfig.mode = 'tutorial';
      this._syncLobbyUI();
    });
    el.btnModeTest?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this._userChoseLobbyMode = true;
      this.lobbyConfig.mode = 'test';
      this._syncLobbyUI();
    });

    // Faction cards
    el.playerFactionCards?.querySelectorAll('[data-faction]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.lobbyConfig.playerFaction = btn.dataset.faction;
        this._syncLobbyUI();
        this.callbacks.onLobbySelectionChange?.(this.lobbyConfig);
      });
    });

    // AI faction & difficulty
    el.aiFactionPills?.querySelectorAll('[data-ai-faction]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.lobbyConfig.aiFaction = btn.dataset.aiFaction;
        this._syncLobbyUI();
        this.callbacks.onLobbySelectionChange?.(this.lobbyConfig);
      });
    });
    el.aiDiffPills?.querySelectorAll('[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.lobbyConfig.difficulty = btn.dataset.diff;
        this._syncLobbyUI();
      });
    });
    el.aiStylePills?.querySelectorAll('[data-ai-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.lobbyConfig.aiPersonality = btn.dataset.aiStyle;
        this._syncLobbyUI();
      });
    });

    // Arena cards
    el.arenaCards?.querySelectorAll('[data-map]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.lobbyConfig.mapId = btn.dataset.map;
        this._syncLobbyUI();
        this.callbacks.onLobbySelectionChange?.(this.lobbyConfig);
      });
    });

    // Multiplayer controls
    el.btnMpCreate?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.clearMpError();
      this.callbacks.onMpCreateRoom?.({ ...this.lobbyConfig });
    });
    el.btnMpQuick?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.clearMpError();
      this.callbacks.onMpQuickMatch?.({ ...this.lobbyConfig });
    });
    el.btnMpJoin?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.clearMpError();
      const code = (el.inputRoomCode?.value || '').trim().toUpperCase();
      if (code.length !== 4) {
        this.showMpError('Enter a 4-letter Room Code!');
        return;
      }
      this.callbacks.onMpJoinRoom?.(code, { ...this.lobbyConfig });
    });
    el.inputRoomCode?.addEventListener('input', () => {
      el.inputRoomCode.value = el.inputRoomCode.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    });
    el.btnMpCopy?.addEventListener('click', async () => {
      const code = el.mpRoomCode?.textContent?.trim();
      if (!code || code === '----') return;
      try {
        await navigator.clipboard?.writeText(code);
        el.btnMpCopy.textContent = 'Copied!';
        setTimeout(() => {
          if (el.btnMpCopy) el.btnMpCopy.textContent = 'Copy';
        }, 1200);
      } catch {
        // Fallback ignore
      }
    });
    el.btnMpCancel?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('cancel');
      this.callbacks.onMpLeaveRoom?.();
    });

    // Launch Battle & Guide
    el.btnLaunchBattle?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('launch');
      if (
        this.lobbyConfig.mode === 'ai' ||
        this.lobbyConfig.mode === 'test' ||
        this.lobbyConfig.mode === 'tutorial'
      ) {
        this.callbacks.onLaunchAi?.({ ...this.lobbyConfig });
      } else {
        this.callbacks.onMpQuickMatch?.({ ...this.lobbyConfig });
      }
    });
    el.tutorialPartList?.querySelectorAll('[data-tut-part]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        const partId = btn.dataset.tutPart;
        if (partId) {
          this.lobbyConfig.tutorialPartId = partId;
          this._syncLobbyUI();
        }
      });
    });

    el.btnTutorialLobby?.addEventListener('click', () => this.callbacks.onTutorialLobby?.());
    el.btnTutorialNext?.addEventListener('click', () => this.callbacks.onTutorialNextPart?.());
    el.btnTutorialBack?.addEventListener('click', () => this.callbacks.onTutorialBack?.());
    el.btnTutorialSkip?.addEventListener('click', () => this.callbacks.onTutorialSkip?.());
    el.btnTutorialClose?.addEventListener('click', () => this.callbacks.onTutorialClose?.());
    el.btnPauseTutorial?.addEventListener('click', () => {
      this.closeGuideModal();
      this.callbacks.onTutorialRestore?.();
    });
    el.btnOpenGuide?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.openGuideModal(false);
    });

    // In-match Top HUD (Hold briefly to peek info, release to close)
    el.topHud?.querySelectorAll('[data-hud-info]').forEach((btn) => {
      this._bindHoldInfo(btn, () => {
        const key = btn.dataset.hudInfo;
        const info = this._getHudInfoContent(key);
        if (!info) return;
        this.callbacks.onUiSound?.('click');
        this.showHudInfo(key, info.title, info.body, 0, info.bodyHtml || null);
      });
    });
    el.btnHudInfoClose?.addEventListener('click', () => this.hideHudInfo());
    document.getElementById('battle-canvas')?.addEventListener(
      'pointerdown',
      () => this.hideHudInfo(),
      { passive: true }
    );
    [el.btnPower0, el.btnPower1].forEach((btn, idx) => {
      if (!btn) return;
      this._bindHoldInfo(btn, () => {
        const snap = this._latestSnapshot;
        const faction = getFaction(snap?.factionId || this.lobbyConfig.playerFaction);
        const ab = faction ? Object.values(faction.commandAbilities || {})[idx] : null;
        if (!ab) return;
        this.callbacks.onUiSound?.('click');
        this.showHudInfo(
          `power_${idx}`,
          `${renderIcon(ab.icon, 'ico-sm')}<span>${escapeHtml(ab.name)}</span>`,
          '',
          0,
          `<div class="hud-info-desc">${escapeHtml(ab.description || '')}</div><div class="hud-info-stats">Cost ${ab.energyCost} Energy · CD ${ab.cooldown}s</div>`
        );
      });
      btn.addEventListener('click', () => {
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (nowMs < this._suppressCardClickUntil) return;
        this._onCommanderPowerClick(idx);
      });
    });
    el.btnHudPause?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.openGuideModal(true);
    });

    // Prompt cancel & Placement confirm/cancel
    el.btnPromptCancel?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('cancel');
      this.cancelTransientModes();
    });
    el.btnIdleWorkers?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.selectIdleWorkers();
    });
    el.btnPlaceCancel?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('cancel');
      this.cancelTransientModes();
    });
    el.deckDragCancel?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('cancel');
      this.cancelTransientModes();
    });

    // Bottom Command Deck Tabs
    el.tabBase?.addEventListener('click', () => this.openConstructMenu());
    el.tabArmy?.addEventListener('click', () => this.setActiveTab('army'));

    // In landscape dual-panel, tapping empty background space in the Base sidebar returns to Construction and focuses Base tab
    el.panelBase?.addEventListener('click', (e) => {
      if (!this._isDesktopDualPanel()) return;
      if (this.uiState.placementMode) return;
      if (!e.target || e.target.isConnected === false) return;
      const interactiveSelector = 'button, input, a, .inspector-head, .queue-strip';
      const path = typeof e.composedPath === 'function' ? e.composedPath() : null;
      const hitInteractive = path
        ? path.some(
            (node) =>
              node &&
              typeof node.matches === 'function' &&
              node.matches(interactiveSelector)
          )
        : Boolean(e.target.closest?.(interactiveSelector));
      if (hitInteractive) return;
      const switchedTab = this.uiState.activeTab !== 'base';
      const inInspector = this.uiState.selectedBuildingId != null || this.uiState.baseSubMode !== 'construct';
      if (!switchedTab && !inInspector) return;
      this.callbacks.onUiSound?.('click');
      if (switchedTab) this.setActiveTab('base', true);
      if (inInspector) this.deselectBuildingToConstruct();
    });

    // Build Category Filter Bar (tapping an active category filter a second time clears it back to All)
    el.buildFilterBar?.querySelectorAll('[data-build-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        if (this._isDesktopDualPanel() && this.uiState.activeTab !== 'base') {
          this.setActiveTab('base', true);
        }
        const clicked = btn.dataset.buildFilter || 'all';
        this.uiState.buildFilter = clicked === this.uiState.buildFilter ? 'all' : clicked;
        this._syncBuildFilterButtons();
        this._constructLayoutSig = '';
        this._lastBaseSig = '';
        if (this._latestSnapshot) {
          this._updateBasePanel(this._latestSnapshot);
        }
      });
    });

    // Smooth vertical wheel -> horizontal card strip scrolling (mobile/narrow horizontal strip only; desktop sidebars scroll vertically)
    el.baseContent?.addEventListener(
      'wheel',
      (e) => {
        if (this._isDesktopDualPanel()) return;
        const scroller =
          el.baseContent.querySelector('.construct-grid') ||
          el.baseContent.querySelector('.train-strip');
        if (scroller && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          scroller.scrollLeft += e.deltaY;
          e.preventDefault();
        }
      },
      { passive: false }
    );
    el.armyRow2?.addEventListener(
      'wheel',
      (e) => {
        if (this._isDesktopDualPanel()) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          el.armyRow2.scrollLeft += e.deltaY;
          e.preventDefault();
        }
      },
      { passive: false }
    );

    // Drag-and-drop building placement from Construct cards onto battlefield
    const onCardDragMove = (e) => {
      const d = this._cardDrag;
      if (!d || (e.pointerId ?? 1) !== d.pointerId) return;
      const dx = e.clientX - d.startX;
      const dy = e.clientY - d.startY;
      const isDualPanel = this._isDesktopDualPanel();

      if (!d.dragging) {
        if (isDualPanel) {
          const panelRect = this._el.panelBase?.getBoundingClientRect?.();
          if (
            Math.abs(dy) > 14 &&
            Math.abs(dy) > Math.abs(dx) * 1.35 &&
            (!panelRect || e.clientX <= panelRect.right)
          ) {
            this._clearCardDrag();
            return;
          }
          const pulledRight = dx > 12 && Math.abs(dx) >= Math.abs(dy) * 0.75;
          const leftPanel = Boolean(panelRect && e.clientX > panelRect.right);
          if (!pulledRight && !leftPanel) return;
        } else {
          const deckRect = document.getElementById('command-deck')?.getBoundingClientRect?.();
          if (
            Math.abs(dx) > 12 &&
            Math.abs(dx) > Math.abs(dy) * 1.15 &&
            (!deckRect || e.clientY >= deckRect.top)
          ) {
            this._clearCardDrag();
            return;
          }
          const pulledUp = dy < -12 && Math.abs(dy) >= Math.abs(dx) * 0.85;
          const leftDeck = Boolean(deckRect && e.clientY < deckRect.top);
          if (!pulledUp && !leftDeck) return;
        }

        if (d.card.dataset.canAfford !== '1') {
          this.callbacks.onUiSound?.('error');
          this.showToastHtml(
            `Need ${renderCostHtml(d.def.mineralCost, d.def.gasCost || 0)}`
          );
          this._clearCardDrag();
          return;
        }
        d.dragging = true;
        this._cancelActiveHold?.();
        d.card.classList.add('dragging');
        this.callbacks.onUiSound?.('click');
        this.armPlacement(d.typeId);
        this.setDeckDragCancelVisible(true);
      }

      if (d.dragging) {
        e.preventDefault?.();
        const cancelRect = this._el.deckDragCancel?.getBoundingClientRect?.();
        const overCancel = Boolean(
          cancelRect &&
            cancelRect.width > 0 &&
            cancelRect.height > 0 &&
            e.clientX >= cancelRect.left &&
            e.clientX <= cancelRect.right &&
            e.clientY >= cancelRect.top &&
            e.clientY <= cancelRect.bottom
        );
        this.setDeckDragCancelHover(overCancel);
        this.callbacks.onDragPlaceMove?.(e.clientX, e.clientY, d.pointerType);
      }
    };

    const onCardDragEnd = (e, isCancel = false) => {
      const d = this._cardDrag;
      if (!d || (e.pointerId ?? 1) !== d.pointerId) return;
      d.card?.classList.remove('dragging');
      const cancelRect = this._el.deckDragCancel?.getBoundingClientRect?.();
      const droppedOnCancel = Boolean(
        cancelRect &&
          cancelRect.width > 0 &&
          cancelRect.height > 0 &&
          e.clientX >= cancelRect.left &&
          e.clientX <= cancelRect.right &&
          e.clientY >= cancelRect.top &&
          e.clientY <= cancelRect.bottom
      );
      this.setDeckDragCancelVisible(false);
      if (d.dragging) {
        this._suppressCardClickUntil =
          (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 260;
        const canvasRect = document.getElementById('battle-canvas')?.getBoundingClientRect?.();
        const overCanvas =
          !isCancel &&
          !droppedOnCancel &&
          canvasRect &&
          e.clientX >= canvasRect.left &&
          e.clientX <= canvasRect.right &&
          e.clientY >= canvasRect.top &&
          e.clientY <= canvasRect.bottom;
        if (overCanvas) {
          this.callbacks.onDragPlaceDrop?.(e.clientX, e.clientY, d.pointerType);
        } else {
          if (!isCancel) this.callbacks.onUiSound?.('cancel');
          this.cancelTransientModes();
        }
      }
      this._clearCardDrag();
    };

    const onCardDragUp = (e) => onCardDragEnd(e, false);
    const onCardDragCancel = (e) => onCardDragEnd(e, true);
    this._onCardDragMove = onCardDragMove;
    this._onCardDragUp = onCardDragUp;
    this._onCardDragCancel = onCardDragCancel;

    // Army Row 1: Subsets, Orders, Bind, Unit Ability & Big Deselect
    el.btnArmyDeselect?.addEventListener('click', () => this.deselectArmy());

    el.armyRow1?.querySelectorAll('[data-subset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this._activateArmyInteraction();
        this._userDeselectedArmy = false;
        const prevSubset = this.uiState.subsetMode;
        const clickedSubset = btn.dataset.subset;
        // Tapping an already-active subset chip toggles back to full ('all') selection
        const nextSubset = clickedSubset === prevSubset ? 'all' : clickedSubset;
        if (clickedSubset === 'half') {
          this.callbacks.onArmyMicroUsed?.(nextSubset === 'half' ? 'half' : 'subset_clear');
        } else {
          this.callbacks.onArmyMicroUsed?.('subset');
        }
        if (nextSubset === 'all') {
          const hadLassoOrSquad =
            Boolean(this.uiState.lassoUnitIds) ||
            prevSubset === 'squadA' ||
            prevSubset === 'squadB';
          this.uiState.subsetMode = 'all';
          this.uiState.lassoUnitIds = null;
          if (this.uiState.selectedUnitTypes.size === 0 || hadLassoOrSquad) {
            this._selectDefaultArmyTypes();
          }
        } else if (nextSubset === 'scout' || nextSubset === 'half') {
          if (this.uiState.selectedUnitTypes.size === 0 && !this.uiState.lassoUnitIds) {
            this._selectDefaultArmyTypes();
          }
          this.uiState.subsetMode = nextSubset;
        } else {
          this.uiState.subsetMode = nextSubset;
          this.uiState.lassoUnitIds = null;
          this.uiState.allArmyMode = false;
        }
        this._syncArmySelectionState();
        this._syncArmyRow1Buttons();
        this._lastArmyCardsSig = '';
        if (this._latestSnapshot) {
          this._updateArmyPanel(this._latestSnapshot);
        }
        this._updateOverlayBars();
      });
    });

    el.armyRow1?.querySelectorAll('[data-order]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const order = btn.dataset.order;
        if (order === ORDER_TYPES.HOLD) {
          this.callbacks.onUiSound?.('order');
          this.callbacks.onArmyMicroUsed?.('hold');
          this._syncArmySelectionState();
          const ids = Array.from(this.uiState.selectedUnitIds);
          if (ids.length > 0) {
            this.callbacks.onSendCommand?.({
              type: 'command_units',
              unitIds: ids,
              order: { type: ORDER_TYPES.HOLD },
            });
            this.showToast(`Hold Position (${ids.length})`);
          }
          return;
        }
        this.callbacks.onUiSound?.('click');
        this.callbacks.onArmyMicroUsed?.(order);
        this._activateArmyInteraction();
        this.uiState.orderMode = order;
        this._syncArmyRow1Buttons();
      });
    });

    el.armyRow1?.querySelectorAll('[data-assign-squad]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetSquad = btn.dataset.assignSquad;
        if (targetSquad !== 'A' && targetSquad !== 'B') return;
        this._activateArmyInteraction();
        this._syncArmySelectionState();
        const ids = Array.from(this.uiState.selectedUnitIds);
        if (ids.length === 0) {
          this.showToast('Select troops first!');
          this.callbacks.onUiSound?.('error');
          return;
        }
        const snap = this._latestSnapshot;
        const vt = snap?.viewerTeam === 1 ? 1 : 0;
        const friendlyUnits = snap ? this._getFriendlyUnits(snap, vt) : [];
        const unitById = new Map(friendlyUnits.map((u) => [u.id, u]));
        const selectedUnits = ids.map((id) => unitById.get(id)).filter(Boolean);
        const allInTargetSquad =
          selectedUnits.length > 0 && selectedUnits.every((u) => u.squad === targetSquad);

        if (allInTargetSquad) {
          this.callbacks.onSendCommand?.({
            type: 'assign_squad',
            unitIds: ids,
            squadName: null,
          });
          if (
            (targetSquad === 'A' && this.uiState.subsetMode === 'squadA') ||
            (targetSquad === 'B' && this.uiState.subsetMode === 'squadB')
          ) {
            this.uiState.subsetMode = 'all';
            this.uiState.lassoUnitIds = new Set(ids);
            this.uiState.allArmyMode = false;
          }
          this.callbacks.onUiSound?.('cancel');
          this.showToast(`Removed ${ids.length} from Squad ${targetSquad}`);
        } else {
          this.callbacks.onSendCommand?.({
            type: 'assign_squad',
            unitIds: ids,
            squadName: targetSquad,
          });
          this.callbacks.onArmyMicroUsed?.(targetSquad === 'A' ? 'squad_a' : 'squad');
          this.callbacks.onUiSound?.('confirm');
          this.showToast(`Assigned ${ids.length} → Squad ${targetSquad}`);
        }
        this._lastArmyCardsSig = '';
        this._syncArmySelectionState();
        this._syncArmyRow1Buttons();
        if (this._latestSnapshot) {
          this._updateArmyPanel(this._latestSnapshot);
        }
      });
    });

    // Guide Modal
    el.btnCloseGuide?.addEventListener('click', () => this.closeGuideModal());
    el.guideModal?.addEventListener('click', (e) => {
      if (e.target === el.guideModal) {
        this.callbacks.onUiSound?.('click');
        this.closeGuideModal();
      }
    });
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape') return;
        if (el.guideModal && !el.guideModal.classList.contains('hidden')) {
          this.closeGuideModal();
        } else if (el.testSettingsModal && !el.testSettingsModal.classList.contains('hidden')) {
          this.closeTestSettingsModal();
        }
      },
      this._eventAbort ? { signal: this._eventAbort.signal } : undefined
    );
    el.btnPauseResume?.addEventListener('click', () => this.closeGuideModal());
    el.btnPauseQuit?.addEventListener('click', () => {
      this.closeGuideModal();
      if (this.callbacks.onSurrender) {
        this.callbacks.onSurrender();
      } else {
        this.callbacks.onQuitToLobby?.();
      }
    });
    el.guideModal?.querySelectorAll('[data-gtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this._guideTab = btn.dataset.gtab;
        this._renderGuideModalBody();
      });
    });

    // Keep Settings Fullscreen toggle synced when user exits fullscreen via Back gesture / Escape
    const syncFs = () => this._syncFullscreenToggleDom();
    const fsOpts = this._eventAbort ? { signal: this._eventAbort.signal } : undefined;
    document.addEventListener('fullscreenchange', syncFs, fsOpts);
    document.addEventListener('webkitfullscreenchange', syncFs, fsOpts);

    // Testing Game Settings Dock & Modal (hover uncovers/covers, single click opens)
    el.testSettingsDock?.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'touch') {
        this._setTestDockContracted(false);
      }
    });
    el.testSettingsDock?.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'touch') {
        this._setTestDockContracted(true);
      }
    });
    el.btnTestSettings?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onUiSound?.('click');
      this._setTestDockContracted(true);
      this.openTestSettingsModal();
    });
    el.btnCloseTestSettings?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.closeTestSettingsModal();
    });
    el.btnTestSettingsDone?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('confirm');
      this.closeTestSettingsModal();
    });
    el.testSettingsModal?.addEventListener('click', (e) => {
      if (e.target === el.testSettingsModal) {
        this.callbacks.onUiSound?.('click');
        this.closeTestSettingsModal();
      }
    });
    el.btnTestSide0?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onTestSettingsChange?.({ viewerTeam: 0 });
    });
    el.btnTestSide1?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onTestSettingsChange?.({ viewerTeam: 1 });
    });
    el.btnTestOppStatic?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onTestSettingsChange?.({ opponentMode: 'static' });
    });
    el.btnTestOppBot?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onTestSettingsChange?.({ opponentMode: 'bot' });
    });
    el.testBotDiffPills?.querySelectorAll('[data-test-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.callbacks.onTestSettingsChange?.({ botDifficulty: btn.dataset.testDiff });
      });
    });
    el.testBotStylePills?.querySelectorAll('[data-test-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.callbacks.onTestSettingsChange?.({ botPersonality: btn.dataset.testStyle });
      });
    });
    el.setTestFogToggle?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onTestSettingsChange?.({ fogEnabled: !this._testFogEnabled });
    });
    el.setTestInstantBuildToggle?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onTestSettingsChange?.({ instantBuild: !this._testInstantBuild });
    });
    el.setTestZeroCostToggle?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.callbacks.onTestSettingsChange?.({ zeroCost: !this._testZeroCost });
    });

    // Post-Match Modal
    el.btnRematch?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('launch');
      this.callbacks.onRematch?.();
    });
    el.btnBackLobby?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.hidePostMatch();
      this.callbacks.onQuitToLobby?.();
    });
  }

  _syncLobbyUI() {
    const el = this._el;
    const isMp = this.lobbyConfig.mode === 'mp';
    const isTest = this.lobbyConfig.mode === 'test';
    const isTut = this.lobbyConfig.mode === 'tutorial';

    el.btnModeAi?.classList.toggle('active', !isMp && !isTest && !isTut);
    el.btnModeMp?.classList.toggle('active', isMp);
    el.btnModeTutorial?.classList.toggle('active', isTut);
    el.btnModeTest?.classList.toggle('active', isTest);
    el.mpPanel?.classList.toggle('hidden', !isMp);
    el.playerFactionLabel?.classList.toggle('hidden', isTut);
    el.playerFactionCards?.classList.toggle('hidden', isTut);
    el.tutorialPanelLabel?.classList.toggle('hidden', !isTut);
    el.aiOptionsWrap?.classList.toggle('hidden', isMp);
    el.aiOptionsWrap?.classList.toggle('is-tutorial', isTut);
    el.aiOpponentRow?.classList.toggle('hidden', isTut);
    el.aiDiffRow?.classList.toggle('hidden', isTest || isTut);
    el.aiStyleRow?.classList.toggle('hidden', isTest || isTut);
    el.testModeNote?.classList.toggle('hidden', !isTest);
    el.tutorialModeNote?.classList.toggle('hidden', !isTut);
    el.arenaPanel?.classList.toggle('hidden', isTut);

    this._syncTutorialPartCards();

    el.playerFactionCards?.querySelectorAll('[data-faction]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.faction === this.lobbyConfig.playerFaction);
    });
    el.aiFactionPills?.querySelectorAll('[data-ai-faction]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.aiFaction === this.lobbyConfig.aiFaction);
    });
    el.aiDiffPills?.querySelectorAll('[data-diff]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.diff === this.lobbyConfig.difficulty);
    });
    el.aiStylePills?.querySelectorAll('[data-ai-style]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.aiStyle === this.lobbyConfig.aiPersonality);
    });
    el.arenaCards?.querySelectorAll('[data-map]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.map === this.lobbyConfig.mapId);
    });

    if (el.btnLaunchBattle) {
      el.btnLaunchBattle.classList.remove('btn-lime');
      el.btnLaunchBattle.classList.add('btn-yellow');
      if (isTut) {
        const activePart = getTutorialPart(this.lobbyConfig.tutorialPartId);
        el.btnLaunchBattle.disabled = false;
        el.btnLaunchBattle.innerHTML = `${renderIcon('mode_tutorial', 'ico-lg')}<span>START PART ${activePart.number}!</span>`;
      } else if (isTest) {
        el.btnLaunchBattle.disabled = false;
        el.btnLaunchBattle.innerHTML = `${renderIcon('mode_test', 'ico-lg')}<span>LAUNCH TESTING!</span>`;
      } else if (!isMp) {
        el.btnLaunchBattle.disabled = false;
        el.btnLaunchBattle.innerHTML = `${renderIcon('play', 'ico-lg')}<span>LAUNCH BATTLE!</span>`;
      } else if (this._mpWaiting) {
        el.btnLaunchBattle.disabled = true;
        el.btnLaunchBattle.innerHTML = `${renderIcon('hourglass', 'ico-md')}<span>WAITING FOR OPPONENT...</span>`;
      } else {
        el.btnLaunchBattle.disabled = false;
        el.btnLaunchBattle.innerHTML = `${renderIcon('mode_mp', 'ico-lg')}<span>QUICK MATCH!</span>`;
      }
    }
  }

  _loadCompletedTutParts() {
    try {
      const raw = window.localStorage?.getItem('starfront_tutorial_done_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return new Set();
      const validIds = new Set(TUTORIAL_PARTS.map((p) => p.id));
      return new Set(parsed.filter((id) => typeof id === 'string' && validIds.has(id)));
    } catch {
      return new Set();
    }
  }

  _saveCompletedTutParts() {
    try {
      window.localStorage?.setItem(
        'starfront_tutorial_done_v1',
        JSON.stringify(Array.from(this._completedTutParts))
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  _loadSettings() {
    const defaults = {
      muted: false,
      masterVolume: 80,
      musicVolume: 60,
      sfxVolume: 100,
      alertsVolume: 100,
      uiVolume: 100,
      timePopups: true,
      analyticsEnabled: true,
    };
    try {
      const raw = window.localStorage?.getItem('starfront_settings_v1');
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return defaults;
      const clampPct = (v, fb) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : fb;
      };
      return {
        muted: Boolean(parsed.muted),
        masterVolume: clampPct(parsed.masterVolume, defaults.masterVolume),
        musicVolume: clampPct(parsed.musicVolume, defaults.musicVolume),
        sfxVolume: clampPct(parsed.sfxVolume, defaults.sfxVolume),
        alertsVolume: clampPct(parsed.alertsVolume, defaults.alertsVolume),
        uiVolume: clampPct(parsed.uiVolume, defaults.uiVolume),
        timePopups: parsed.timePopups !== false,
        analyticsEnabled: parsed.analyticsEnabled !== false,
      };
    } catch {
      return defaults;
    }
  }

  _saveSettings() {
    try {
      window.localStorage?.setItem('starfront_settings_v1', JSON.stringify(this._settings));
    } catch {
      // Ignore storage quota errors
    }
  }

  getSettings() {
    return { ...this._settings };
  }

  syncMutedSetting(muted) {
    this._settings.muted = Boolean(muted);
    this._saveSettings();
    if (
      this._guideTab === 'settings' &&
      !this._el.guideModal?.classList.contains('hidden')
    ) {
      this._syncSettingsPanelDom();
    }
  }

  _updateSetting(patch, notify = true) {
    Object.assign(this._settings, patch);
    this._saveSettings();
    if (!this._settings.timePopups) {
      this.hideCenterReminders();
    }
    if (notify) {
      this.callbacks.onSettingsChange?.(this.getSettings());
    }
    this._syncSettingsPanelDom();
  }

  _syncSettingsPanelDom() {
    const body = this._el.guideBody;
    if (!body || this._guideTab !== 'settings') return;
    const s = this._settings;
    const muteBtn = body.querySelector('#set-mute-toggle');
    if (muteBtn) {
      const soundOn = !s.muted;
      muteBtn.classList.toggle('is-on', soundOn);
      muteBtn.textContent = soundOn ? 'ON' : 'OFF';
      muteBtn.setAttribute('aria-pressed', String(soundOn));
    }
    const audioIco = body.querySelector('#set-audio-ico');
    if (audioIco) {
      audioIco.innerHTML = renderIcon(s.muted ? 'sound_off' : 'sound_on', 'ico-sm');
    }
    const popBtn = body.querySelector('#set-time-popups-toggle');
    if (popBtn) {
      popBtn.classList.toggle('is-on', s.timePopups);
      popBtn.textContent = s.timePopups ? 'ON' : 'OFF';
      popBtn.setAttribute('aria-pressed', String(s.timePopups));
    }
    const analyticsBtn = body.querySelector('#set-analytics-toggle');
    if (analyticsBtn) {
      const analyticsOn = s.analyticsEnabled !== false;
      analyticsBtn.classList.toggle('is-on', analyticsOn);
      analyticsBtn.textContent = analyticsOn ? 'ON' : 'OFF';
      analyticsBtn.setAttribute('aria-pressed', String(analyticsOn));
    }
    const syncSlider = (id, valId, val, disabled) => {
      const sl = body.querySelector(id);
      const vl = body.querySelector(valId);
      if (sl) {
        if (Number(sl.value) !== val) sl.value = String(val);
        sl.disabled = disabled;
      }
      if (vl) vl.textContent = `${val}%`;
    };
    syncSlider('#set-master-vol', '#set-master-val', s.masterVolume, s.muted);
    syncSlider('#set-music-vol', '#set-music-val', s.musicVolume, s.muted);
    syncSlider('#set-sfx-vol', '#set-sfx-val', s.sfxVolume, s.muted);
    syncSlider('#set-alerts-vol', '#set-alerts-val', s.alertsVolume, s.muted);
    syncSlider('#set-ui-vol', '#set-ui-val', s.uiVolume, s.muted);
    this._syncFullscreenToggleDom();
  }

  isDesktopDualPanel() {
    return this._isDesktopDualPanel();
  }

  _isDesktopDualPanel() {
    if (this._dualPanelMq) return this._dualPanelMq.matches;
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(min-width: 960px) and (min-aspect-ratio: 11/10)').matches
    );
  }

  _startCardDrag(dragState) {
    this._clearCardDrag();
    this._cardDrag = dragState;
    if (!this._cardDragListenersAttached && typeof window !== 'undefined' && this._onCardDragMove) {
      this._cardDragListenersAttached = true;
      window.addEventListener('pointermove', this._onCardDragMove, { passive: false });
      window.addEventListener('pointerup', this._onCardDragUp);
      window.addEventListener('pointercancel', this._onCardDragCancel);
    }
  }

  _clearCardDrag() {
    if (this._cardDrag?.card) {
      this._cardDrag.card.classList.remove('dragging');
    }
    this._cardDrag = null;
    if (this._cardDragListenersAttached && typeof window !== 'undefined' && this._onCardDragMove) {
      this._cardDragListenersAttached = false;
      window.removeEventListener('pointermove', this._onCardDragMove, { passive: false });
      window.removeEventListener('pointerup', this._onCardDragUp);
      window.removeEventListener('pointercancel', this._onCardDragCancel);
    }
  }

  destroy() {
    this._clearCardDrag();
    this._cancelActiveHold?.();
    this._eventAbort?.abort();
  }

  _isFullscreenSupported() {
    if (typeof document === 'undefined') return false;
    const root = document.documentElement;
    if (document.fullscreenEnabled === false && document.webkitFullscreenEnabled === false) {
      return false;
    }
    return Boolean(
      document.fullscreenEnabled ||
        document.webkitFullscreenEnabled ||
        root?.requestFullscreen ||
        root?.webkitRequestFullscreen
    );
  }

  _isFullscreenActive() {
    if (typeof document === 'undefined') return false;
    return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  }

  async _toggleFullscreen() {
    if (!this._isFullscreenSupported()) return;
    try {
      if (this._isFullscreenActive()) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          await document.webkitExitFullscreen();
        }
      } else {
        const root = document.documentElement;
        if (root?.requestFullscreen) {
          try {
            await root.requestFullscreen({ navigationUI: 'hide' });
          } catch {
            await root.requestFullscreen();
          }
        } else if (root?.webkitRequestFullscreen) {
          await root.webkitRequestFullscreen();
        }
      }
    } catch {
      // Browser blocked or does not permit fullscreen in this context
    } finally {
      this._syncFullscreenToggleDom();
    }
  }

  _syncFullscreenToggleDom() {
    const body = this._el.guideBody;
    if (!body || this._guideTab !== 'settings') return;
    const btn = body.querySelector('#set-fullscreen-toggle');
    if (!btn) return;
    const supported = this._isFullscreenSupported();
    const active = supported && this._isFullscreenActive();
    btn.disabled = !supported;
    btn.classList.toggle('is-on', active);
    btn.textContent = !supported ? 'N/A' : active ? 'ON' : 'OFF';
    btn.setAttribute('aria-pressed', String(active));
  }

  markTutorialPartDone(partId) {
    if (!partId) return;
    this._completedTutParts.add(partId);
    this._saveCompletedTutParts();
    this._syncTutorialPartCards();
  }

  _syncTutorialPartCards() {
    const el = this._el;
    el.tutorialPartList?.querySelectorAll('[data-tut-part]').forEach((btn) => {
      const id = btn.dataset.tutPart;
      btn.classList.toggle('active', id === this.lobbyConfig.tutorialPartId);
    });
    for (const part of TUTORIAL_PARTS) {
      const badge = document.getElementById(`tut-done-${part.id}`);
      if (badge) {
        badge.classList.toggle('hidden', !this._completedTutParts.has(part.id));
      }
    }
  }

  updateTutorialBanner(tutState) {
    const el = this._el;
    if (!tutState || !tutState.active || tutState.dismissed) {
      el.tutorialBanner?.classList.add('hidden');
      el.tutorialBanner?.classList.remove('completed', 'pos-top', 'pos-bottom');
      el.arenaWrap?.classList.remove('tut-banner-top', 'tut-banner-bottom');
      this.uiState.tutorialBeacon = null;
      this._lastTutUiTarget = null;
      this._updateTutorialPointer(null);
      el.tutorialMapTag?.classList.add('hidden');
      return;
    }

    el.tutorialBanner?.classList.remove('hidden');
    const isCompleted = Boolean(tutState.finished);
    const pos = tutState.bannerPos === 'bottom' ? 'bottom' : 'top';
    el.tutorialBanner?.classList.toggle('completed', isCompleted);
    el.tutorialBanner?.classList.toggle('pos-top', pos === 'top');
    el.tutorialBanner?.classList.toggle('pos-bottom', pos === 'bottom');
    el.arenaWrap?.classList.toggle('tut-banner-top', pos === 'top');
    el.arenaWrap?.classList.toggle('tut-banner-bottom', pos === 'bottom');

    if (el.tutorialStepBadge) {
      const badgeTxt = isCompleted
        ? `PART ${tutState.partNumber || 1} DONE`
        : `P${tutState.partNumber || 1} · ${tutState.stepIndex + 1}/${tutState.totalSteps}`;
      if (el.tutorialStepBadge.textContent !== badgeTxt) {
        el.tutorialStepBadge.textContent = badgeTxt;
      }
    }
    if (el.tutorialTitle) {
      const nextTitle = tutState.title || 'Tutorial';
      if (el.tutorialTitle.textContent !== nextTitle) {
        el.tutorialTitle.textContent = nextTitle;
      }
    }
    if (el.tutorialText) {
      const nextInst = tutState.instruction || '';
      if (el.tutorialText.textContent !== nextInst) {
        el.tutorialText.textContent = nextInst;
      }
    }
    if (el.tutorialProgressFill) {
      const pct = isCompleted
        ? 100
        : Math.round(((tutState.stepIndex + 1) / Math.max(1, tutState.totalSteps)) * 100);
      const nextW = `${pct}%`;
      if (el.tutorialProgressFill.style.width !== nextW) {
        el.tutorialProgressFill.style.width = nextW;
      }
    }

    el.btnTutorialBack?.classList.toggle('hidden', isCompleted || !tutState.canGoBack);
    el.btnTutorialSkip?.classList.toggle('hidden', isCompleted);
    el.btnTutorialLobby?.classList.toggle('hidden', !(isCompleted && Boolean(tutState.nextPartId)));
    if (el.btnTutorialNext) {
      el.btnTutorialNext.classList.toggle('hidden', !isCompleted);
      if (isCompleted) {
        const nextKey =
          tutState.nextPartId === 'part6_skirmish'
            ? 'pick_race'
            : tutState.nextPartId
              ? 'next'
              : 'lobby';
        if (el.btnTutorialNext.dataset.nextKey !== nextKey) {
          el.btnTutorialNext.dataset.nextKey = nextKey;
          el.btnTutorialNext.innerHTML =
            nextKey === 'pick_race'
              ? `${renderIcon('play', 'ico-sm')}<span>Pick Race</span>`
              : nextKey === 'next'
                ? `${renderIcon('play', 'ico-sm')}<span>Next Part</span>`
                : `${renderIcon('trophy', 'ico-sm')}<span>Lobby</span>`;
        }
      }
    }

    this.uiState.tutorialBeacon = isCompleted ? null : tutState.beacon || null;
    this._lastTutUiTarget = isCompleted ? null : tutState.uiTarget || null;
    this._updateTutorialPointer(this._lastTutUiTarget);
  }

  setTutorialRestoreAvailable(available) {
    const show = Boolean(available);
    this._el.btnPauseTutorial?.classList.toggle('hidden', !show);
    this._el.inmatchPauseBar?.classList.toggle('has-restore', show);
  }

  _updateTutorialPointer(uiTarget) {
    const el = this._el;
    if (!el.tutorialPointer || !el.tutorialPointerRing || !el.tutorialPointerTag) return;

    const modalOpen =
      (el.guideModal && !el.guideModal.classList.contains('hidden')) ||
      (el.postmatchModal && !el.postmatchModal.classList.contains('hidden'));

    if (!uiTarget?.selector || this.uiState.screen !== 'game' || modalOpen) {
      el.tutorialPointer.classList.add('hidden');
      this._lastTutPointerSel = null;
      return;
    }

    const targetEl = document.querySelector(uiTarget.selector);
    if (!targetEl) {
      el.tutorialPointer.classList.add('hidden');
      return;
    }

    if (uiTarget.selector !== this._lastTutPointerSel) {
      this._lastTutPointerSel = uiTarget.selector;
      try {
        targetEl.scrollIntoView?.({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      } catch {
        // Ignore older browsers without ScrollIntoViewOptions
      }
    }

    const nextLbl = uiTarget.label || 'TAP HERE';
    const labelChanged = el.tutorialPointerLabel && el.tutorialPointerLabel.textContent !== nextLbl;
    const wasHidden = el.tutorialPointer.classList.contains('hidden');

    // Batch layout reads before style/class writes to avoid forced synchronous reflow
    const rect = targetEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      el.tutorialPointer.classList.add('hidden');
      return;
    }

    const ring = el.tutorialPointerRing;
    const tag = el.tutorialPointerTag;
    const placeBelow = rect.top < window.innerHeight * 0.45;

    if (wasHidden) el.tutorialPointer.classList.remove('hidden');
    if (labelChanged) el.tutorialPointerLabel.textContent = nextLbl;

    let tagW = this._tutPtrTagSize.w;
    let tagH = this._tutPtrTagSize.h;
    if (wasHidden || labelChanged || this._tutPtrTagSize.label !== nextLbl) {
      tag.style.left = '0px';
      tagW = tag.offsetWidth || 84;
      tagH = tag.offsetHeight || 22;
      this._tutPtrTagSize = { label: nextLbl, w: tagW, h: tagH };
    }

    const nextRingLeft = `${Math.round(rect.left - 3)}px`;
    const nextRingTop = `${Math.round(rect.top - 3)}px`;
    const nextRingW = `${Math.round(rect.width + 6)}px`;
    const nextRingH = `${Math.round(rect.height + 6)}px`;
    if (ring.style.left !== nextRingLeft) ring.style.left = nextRingLeft;
    if (ring.style.top !== nextRingTop) ring.style.top = nextRingTop;
    if (ring.style.width !== nextRingW) ring.style.width = nextRingW;
    if (ring.style.height !== nextRingH) ring.style.height = nextRingH;

    tag.classList.toggle('below', placeBelow);
    tag.classList.toggle('above', !placeBelow);

    const rawLeft = rect.left + rect.width * 0.5 - tagW * 0.5;
    const clampedLeft = Math.max(8, Math.min(window.innerWidth - tagW - 8, rawLeft));
    const topPos = placeBelow
      ? Math.min(window.innerHeight - tagH - 6, rect.bottom + 8)
      : Math.max(6, rect.top - tagH - 8);

    const nextTagLeft = `${Math.round(clampedLeft)}px`;
    const nextTagTop = `${Math.round(topPos)}px`;
    if (tag.style.left !== nextTagLeft) tag.style.left = nextTagLeft;
    if (tag.style.top !== nextTagTop) tag.style.top = nextTagTop;
  }

  updateTutorialMapTag(beacon, screenPos) {
    const el = this._el;
    const tag = el.tutorialMapTag;
    if (!tag) return;

    const modalOpen =
      (el.guideModal && !el.guideModal.classList.contains('hidden')) ||
      (el.postmatchModal && !el.postmatchModal.classList.contains('hidden'));

    if (!beacon?.label || !screenPos || this.uiState.screen !== 'game' || modalOpen) {
      tag.classList.add('hidden');
      return;
    }

    const wasHidden = tag.classList.contains('hidden');
    const labelChanged = el.tutorialMapLabel && el.tutorialMapLabel.textContent !== beacon.label;
    if (labelChanged) {
      el.tutorialMapLabel.textContent = beacon.label;
    }
    if (wasHidden) tag.classList.remove('hidden');

    const wrapW = el.arenaWrap?.clientWidth || screenPos.viewportWidth || screenPos.arenaRight || 360;
    const wrapH = el.arenaWrap?.clientHeight || screenPos.viewportHeight || screenPos.arenaBottom || 600;

    let tagW = this._tutMapTagSize.w;
    let tagH = this._tutMapTagSize.h;
    if (
      wasHidden ||
      labelChanged ||
      this._tutMapTagSize.label !== beacon.label ||
      this._tutMapTagSize.wrapW !== wrapW
    ) {
      tag.style.left = '0px';
      tagW = tag.offsetWidth || 100;
      tagH = tag.offsetHeight || 34;
      this._tutMapTagSize = { label: beacon.label, w: tagW, h: tagH, wrapW };
    }

    let bannerBounds = null;
    if (el.tutorialBanner && !el.tutorialBanner.classList.contains('hidden')) {
      const bTop = el.tutorialBanner.offsetTop;
      const bH = el.tutorialBanner.offsetHeight;
      if (bH > 0) {
        bannerBounds = {
          pos: bTop + bH * 0.5 < wrapH * 0.5 ? 'top' : 'bottom',
          top: bTop,
          bottom: bTop + bH,
        };
      }
    }

    const layout = computeTutorialMapTagLayout(
      {
        ...screenPos,
        viewportWidth: wrapW,
        viewportHeight: wrapH,
      },
      { w: tagW, h: tagH },
      bannerBounds
    );

    tag.classList.toggle('below', layout.placeBelow);
    tag.classList.toggle('above', !layout.placeBelow);

    const nextLeft = `${layout.left}px`;
    const nextTop = `${layout.top}px`;
    const nextArrowX = `${layout.arrowX}px`;
    if (tag.style.left !== nextLeft) tag.style.left = nextLeft;
    if (tag.style.top !== nextTop) tag.style.top = nextTop;
    if (tag.style.getPropertyValue('--tut-arrow-x') !== nextArrowX) {
      tag.style.setProperty('--tut-arrow-x', nextArrowX);
    }
  }

  setMuteUI(_muted) {
    // Mute button removed from top HUD; audio controls remain in Settings.
  }

  hasUserChosenLobbyMode() {
    return this._userChoseLobbyMode;
  }

  setLobbyMode(mode) {
    if (mode !== 'ai' && mode !== 'mp' && mode !== 'tutorial' && mode !== 'test') return;
    this.lobbyConfig.mode = mode;
    this._syncLobbyUI();
  }

  applyInviteRoomCode(code) {
    const clean = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (clean.length !== 4 || clean === 'AUTO') return false;
    this._userChoseLobbyMode = true;
    this.lobbyConfig.mode = 'mp';
    this.clearMpError();
    if (this._el.inputRoomCode) {
      this._el.inputRoomCode.value = clean;
      this._el.inputRoomCode.dispatchEvent(new Event('input', { bubbles: true }));
    }
    this._syncLobbyUI();
    return true;
  }

  setOnlineCount(count) {
    const pill = this._el.lobbyOnlinePill;
    const val = this._el.lobbyOnlineCount;
    if (!pill || !val) return;
    if (count == null || !Number.isFinite(count) || count < 0) {
      pill.classList.add('hidden');
      return;
    }
    pill.classList.remove('hidden');
    val.textContent = String(Math.max(1, Math.floor(count)));
  }

  showLoadingScreen({
    mode = 'startup',
    title = null,
    subtitle = 'Preparing Command Deck',
    status = 'Loading resources...',
    progress = 0,
    factions = null,
    arenaName = null,
  } = {}) {
    const el = this._el;
    if (!el.loadingOverlay) return;

    if (this._loadingHideTimer != null) {
      clearTimeout(this._loadingHideTimer);
      this._loadingHideTimer = null;
    }

    el.loadingOverlay.classList.remove('hidden', 'is-hiding');
    el.loadingOverlay.setAttribute('aria-busy', 'true');

    if (el.loadingTitle) {
      if (title) {
        el.loadingTitle.textContent = title;
      } else {
        el.loadingTitle.innerHTML = 'STARFRONT <span class="accent-yellow">POCKET</span>';
      }
    }
    if (el.loadingSubtitle) {
      el.loadingSubtitle.textContent =
        subtitle || (mode === 'battle' ? 'Deploying to Arena' : 'Preparing Command Deck');
    }

    const showMatchup = mode === 'battle' && Array.isArray(factions) && factions.length >= 2;
    el.loadingMatchup?.classList.toggle('hidden', !showMatchup);
    if (showMatchup) {
      const f0 = getFaction(factions[0]);
      const f1 = getFaction(factions[1]);
      if (el.loadingF0Ico) {
        el.loadingF0Ico.innerHTML = renderIcon(f0?.id || 'vanguard', 'ico-lg');
      }
      if (el.loadingF0Name) {
        el.loadingF0Name.textContent = f0?.name || 'Vanguard Mechs';
      }
      if (el.loadingF1Ico) {
        el.loadingF1Ico.innerHTML = renderIcon(f1?.id || 'swarm', 'ico-lg');
      }
      if (el.loadingF1Name) {
        el.loadingF1Name.textContent = f1?.name || 'Verdant Mutants';
      }
    }

    const showArena = mode === 'battle' && Boolean(arenaName);
    el.loadingArenaBadge?.classList.toggle('hidden', !showArena);
    if (showArena && el.loadingArenaBadge) {
      el.loadingArenaBadge.textContent = arenaName;
    }

    if (el.loadingTip) {
      const keepInitialStartupTip =
        !this._hasShownLoadingScreen && mode === 'startup' && Boolean(el.loadingTip.textContent);
      if (!keepInitialStartupTip) {
        el.loadingTip.textContent = pickRandomLoadingTip(el.loadingTip.textContent);
      }
    }
    this._hasShownLoadingScreen = true;

    this.updateLoadingProgress(progress, status);
  }

  updateLoadingProgress(progress = 0, status = null) {
    const el = this._el;
    const pct = Math.max(0, Math.min(100, Math.round(Number(progress) || 0)));
    if (el.loadingPct) el.loadingPct.textContent = `${pct}%`;
    if (el.loadingBarTrack) el.loadingBarTrack.setAttribute('aria-valuenow', String(pct));
    if (el.loadingBarFill) el.loadingBarFill.style.width = `${Math.max(6, pct)}%`;
    if (status && el.loadingStatus) el.loadingStatus.textContent = status;
  }

  hideLoadingScreen({ immediate = false } = {}) {
    const el = this._el;
    if (!el.loadingOverlay) return;
    if (this._loadingHideTimer != null) {
      clearTimeout(this._loadingHideTimer);
      this._loadingHideTimer = null;
    }
    el.loadingOverlay.setAttribute('aria-busy', 'false');
    if (immediate) {
      el.loadingOverlay.classList.remove('is-hiding');
      el.loadingOverlay.classList.add('hidden');
      return;
    }
    el.loadingOverlay.classList.add('is-hiding');
    this._loadingHideTimer = setTimeout(() => {
      this._loadingHideTimer = null;
      el.loadingOverlay?.classList.add('hidden');
      el.loadingOverlay?.classList.remove('is-hiding');
    }, 220);
  }

  showLobbyScreen() {
    this.uiState.screen = 'lobby';
    this._endShown = false;
    this._latestSnapshot = null;
    this._aiMatchInfo = null;
    this._clearCardDrag();
    this._cancelActiveHold?.();
    this._suppressCardClickUntil = 0;
    this.uiState.selectedBuildingId = null;
    this.uiState.allArmyMode = false;
    this.uiState.selectedUnitTypes.clear();
    this.uiState.lassoUnitIds = null;
    this.uiState.selectedUnitIds.clear();
    this.uiState.hasSelectedArmy = false;
    this.hideHudInfo();
    this.hideCenterReminders();
    this.updateTutorialBanner(null);
    this.cancelTransientModes();
    this.hidePostMatch();
    this.closeGuideModal();
    this.closeTestSettingsModal();
    this.setTestSettingsState(null);
    this._el.btnIdleWorkers?.classList.add('hidden');
    this._el.lobbyScreen?.classList.remove('hidden');
    this._el.gameScreen?.classList.add('hidden');
  }

  showGameScreen() {
    this.uiState.screen = 'game';
    this._endShown = false;
    this._latestSnapshot = null;
    this._lastShownAlertKey = null;
    this.hideCenterReminders();
    this._lastBaseSig = '';
    this._constructLayoutSig = '';
    this._constructCardRefs.clear();
    this._inspectorLayoutSig = '';
    this._inspectorRefs = null;
    this._lastArmyCardsSig = '';
    this._armyLayoutSig = '';
    this._armyCardRefs.clear();
    this._armyAllTargetTypes = [];
    this._unitAbilityBtnRefs.clear();
    this._abilityLayoutSig = null;
    this._lastAbilitySig = '';
    if (this._el.unitAbilitiesGroup) this._el.unitAbilitiesGroup.innerHTML = '';
    if (this._el.armyRow2) this._el.armyRow2.innerHTML = '';
    if (this._el.baseContent) this._el.baseContent.innerHTML = '';
    this._lastTroopCardTap = null;
    this._lastTutPointerSel = null;
    this._lastTutUiTarget = null;
    this._lastPlacementLabelKey = '';
    this._lastHudVals = { minerals: null, gas: null, supply: null, energy: null, armyCount: null };
    this._clearCardDrag();
    this._cancelActiveHold?.();
    this._testFogEnabled = true;
    this._testInstantBuild = false;
    this._testZeroCost = false;

    this.uiState.activeTab = 'base';
    this.uiState.baseSubMode = 'construct';
    this.uiState.buildFilter = 'all';
    this._syncBuildFilterButtons();
    this.uiState.selectedBuildingId = null;
    this.uiState.allArmyMode = false;
    this.uiState.selectedUnitTypes.clear();
    this.uiState.lassoUnitIds = null;
    this.uiState.subsetMode = 'all';
    this.uiState.orderMode = ORDER_TYPES.ATTACK_MOVE;
    this.uiState.selectedUnitIds.clear();
    this.uiState.hasSelectedArmy = false;
    this.uiState.tutorialSuppressPostMatch = false;
    this._userDeselectedArmy = false;
    this.hideHudInfo();
    this.updateTutorialBanner(null);
    this.cancelTransientModes();
    this.hidePostMatch();
    this.closeGuideModal();
    this.closeTestSettingsModal();
    this._el.btnIdleWorkers?.classList.add('hidden');

    this._el.lobbyScreen?.classList.add('hidden');
    this._el.gameScreen?.classList.remove('hidden');
    this.setActiveTab('base', true);
    this._syncArmyRow1Buttons();
  }

  // Multiplayer Lobby State helpers
  setMpRoomState({ visible, code = '----', status = '' }) {
    this._mpWaiting = Boolean(visible);
    this._el.mpRoomBox?.classList.toggle('hidden', !visible);
    if (this._el.mpRoomCode) this._el.mpRoomCode.textContent = code || '----';
    if (this._el.mpStatusText) this._el.mpStatusText.textContent = status || '';
    this._syncLobbyUI();
  }

  showMpError(msg) {
    if (!this._el.mpErrorText) return;
    this._el.mpErrorText.textContent = msg;
    this._el.mpErrorText.classList.remove('hidden');
  }

  clearMpError() {
    this._el.mpErrorText?.classList.add('hidden');
  }

  // Tab & Mode Management
  setActiveTab(tab, silent = false) {
    if (!silent) this.callbacks.onUiSound?.('tab');
    this.uiState.activeTab = tab === 'army' ? 'army' : 'base';
    const isArmy = this.uiState.activeTab === 'army';

    this._el.tabBase?.classList.toggle('active', !isArmy);
    this._el.tabArmy?.classList.toggle('active', isArmy);
    this._el.panelBase?.classList.toggle('hidden', isArmy);
    this._el.panelArmy?.classList.toggle('hidden', !isArmy);

    if (isArmy) {
      this.uiState.placementMode = null;
      this.uiState.settingRally = false;
      // Auto-select all combat units if nothing is selected yet when entering Army tab
      if (!this._userDeselectedArmy && this.uiState.selectedUnitTypes.size === 0 && !this.uiState.lassoUnitIds) {
        this._selectDefaultArmyTypes();
      }
      this._syncArmySelectionState();
      this._lastArmyCardsSig = '';
    } else {
      this._userDeselectedArmy = false;
    }
    this._updateOverlayBars();
  }

  _activateArmyInteraction() {
    if (this.uiState.activeTab !== 'army') {
      this.uiState.activeTab = 'army';
      this._el.tabBase?.classList.remove('active');
      this._el.tabArmy?.classList.add('active');
      this._el.panelBase?.classList.add('hidden');
      this._el.panelArmy?.classList.remove('hidden');
    }
    this.uiState.placementMode = null;
    this.uiState.settingRally = false;
  }

  _syncBuildFilterButtons() {
    const bar = this._el.buildFilterBar;
    if (!bar) return;
    bar.querySelectorAll('[data-build-filter]').forEach((btn) => {
      btn.classList.toggle('active', (btn.dataset.buildFilter || 'all') === this.uiState.buildFilter);
    });
  }

  openConstructMenu(silent = false) {
    const wasBuilding = this.uiState.baseSubMode !== 'construct' || this.uiState.selectedBuildingId != null;
    this.uiState.selectedBuildingId = null;
    this.uiState.baseSubMode = 'construct';
    this.uiState.settingRally = false;
    this.setActiveTab('base', silent);
    if (wasBuilding) {
      this._constructLayoutSig = '';
      this._lastBaseSig = '';
    }
    if (this._latestSnapshot) {
      this._updateBasePanel(this._latestSnapshot);
    }
    this._updateOverlayBars();
  }

  deselectBuildingToConstruct() {
    if (this.uiState.selectedBuildingId == null && this.uiState.baseSubMode === 'construct') return;
    this.uiState.selectedBuildingId = null;
    this.uiState.baseSubMode = 'construct';
    this.uiState.settingRally = false;
    this._constructLayoutSig = '';
    this._lastBaseSig = '';
    if (this._latestSnapshot) {
      this._updateBasePanel(this._latestSnapshot);
    }
    this._updateOverlayBars();
  }

  deselectArmy() {
    if (
      this.uiState.selectedUnitIds.size === 0 &&
      this.uiState.selectedUnitTypes.size === 0 &&
      !this.uiState.lassoUnitIds
    ) {
      return;
    }
    this.callbacks.onUiSound?.('cancel');
    this._userDeselectedArmy = true;
    this.uiState.allArmyMode = false;
    this.uiState.selectedUnitTypes.clear();
    this.uiState.lassoUnitIds = null;
    this.uiState.selectedUnitIds = new Set();
    this.uiState.hasSelectedArmy = false;
    if (this.uiState.subsetMode === 'squadA' || this.uiState.subsetMode === 'squadB') {
      this.uiState.subsetMode = 'all';
    }
    if (this.uiState.targetingAbility?.kind === 'unit') {
      this.uiState.targetingAbility = null;
    }
    this._syncArmySelectionState();
    this._syncArmyRow1Buttons();
    this._lastArmyCardsSig = '';
    this._lastAbilitySig = '';
    if (this._latestSnapshot) {
      this._updateArmyPanel(this._latestSnapshot);
    }
    this._updateOverlayBars();
    this.callbacks.onArmyDeselected?.();
  }

  _selectDefaultArmyTypes() {
    const snap = this._latestSnapshot;
    if (!snap) return;
    const viewerTeam = snap.viewerTeam === 1 ? 1 : 0;
    const units = this._getFriendlyUnits(snap, viewerTeam);
    const faction = getFaction(snap.factionId || 'vanguard');
    const targets = getAllArmyTargetTypes(units, faction);
    this.uiState.allArmyMode = true;
    this.uiState.subsetMode = 'all';
    this.uiState.lassoUnitIds = null;
    this.uiState.selectedUnitTypes = new Set(targets);
  }

  selectOnlyUnitType(typeId) {
    if (!typeId) return;
    const snap = this._latestSnapshot;
    const factionId = snap?.factionId || this.lobbyConfig.playerFaction || 'vanguard';
    const next = applyTroopCardSelection(this.uiState, typeId, { isDoubleTap: true });
    this.uiState.allArmyMode = next.allArmyMode;
    this.uiState.lassoUnitIds = next.lassoUnitIds;
    this.uiState.subsetMode = next.subsetMode;
    this.uiState.selectedUnitTypes = next.selectedUnitTypes;
    this._userDeselectedArmy = next.userDeselected;
    this.setActiveTab('army', true);
    this._syncArmySelectionState();
    this._syncArmyRow1Buttons();
    this._lastArmyCardsSig = '';
    this._lastAbilitySig = '';
    if (this._latestSnapshot) {
      this._updateArmyPanel(this._latestSnapshot);
    }
    this._updateOverlayBars();
    const uDef = getUnitDef(factionId, typeId);
    const label = uDef?.name || typeId;
    this.callbacks.onArmyMicroUsed?.('isolate');
    this.showToast(`Selected ${label}s only`, 1300);
  }

  setDeckDragCancelVisible(visible) {
    this._el.deckDragCancelWrap?.classList.toggle('hidden', !visible);
    if (!visible) {
      this.setDeckDragCancelHover(false);
    }
  }

  setDeckDragCancelHover(over) {
    this._el.deckDragCancel?.classList.toggle('drag-over', Boolean(over));
    if (this._el.deckDragCancelSub) {
      const nextTxt = over ? 'Release to cancel placement' : 'Drop building here to cancel';
      if (this._el.deckDragCancelSub.textContent !== nextTxt) {
        this._el.deckDragCancelSub.textContent = nextTxt;
      }
    }
  }

  cancelTransientModes() {
    this._clearCardDrag();
    this._cancelActiveHold?.();
    this.uiState.placementMode = null;
    this.uiState.targetingAbility = null;
    this.uiState.settingRally = false;
    this.uiState.lassoRect = null;
    this.setDeckDragCancelVisible(false);
    this.hideHudInfo();
    this._lastBaseSig = '';
    this._lastPlacementLabelKey = '';
    this._updateOverlayBars();
  }

  _getHudInfoContent(key) {
    const factionId = this._latestSnapshot?.factionId || this.lobbyConfig.playerFaction || 'vanguard';
    const isSwarm = factionId === 'swarm';
    const isLotus = factionId === 'lotus';
    switch (key) {
      case 'minerals':
        return {
          title: `${renderIcon('minerals', 'ico-sm')}<span>Minerals (Crystals)</span>`,
          body: 'Primary resource mined by Workers from blue crystals (and rich Gold crystals on the map flanks). Spent on buildings, units, and upgrades.',
        };
      case 'gas':
        return {
          title: `${renderIcon('gas', 'ico-sm')}<span>Gas</span>`,
          body: isSwarm
            ? 'Advanced tech resource harvested by building a Root Siphon on a green Gas Geyser (auto-assigns 2 Root-Tenders).'
            : isLotus
              ? 'Advanced tech resource harvested by building a Chi Well on a green Gas Geyser (auto-assigns 2 Initiates).'
              : 'Advanced tech resource harvested by building a Gas Rig on a green Gas Geyser (auto-assigns 2 Worker Bots).',
        };
      case 'supply':
        return {
          title: `${renderIcon('supply', 'ico-sm')}<span>Capacity (Used / Max)</span>`,
          body: isSwarm
            ? 'Current army size vs max Capacity. Build Amber Lanterns (+10 capacity + Bio-Roots) or Heart-Trees (+12) to grow more units.'
            : isLotus
              ? 'Current army size vs max Capacity. Build Spirit Shrines (+10 capacity + Spirit Warp-In) or Monasteries (+12) to train more units.'
              : 'Current army size vs max Capacity. Build Capacity Vaults (+10 capacity, auto-lower for allies) or Citadel Cores (+12) to build more units.',
        };
      case 'energy':
        return {
          title: `${renderIcon('energy', 'ico-sm')}<span>Commander Energy</span>`,
          body: 'Regenerates automatically (+2.5/s, +5/s in Overtime, plus bonus Energy while holding the central Watchtower). Spent on Commander Powers.',
        };
      case 'clock':
        return {
          title: `${renderIcon('clock', 'ico-sm')}<span>Match Clock &amp; Win Rules</span>`,
          body: 'Match Phases: 0:00–3:30 Normal | 3:30–6:00 2X Overtime (2x mining & energy) | 6:00–6:15 Tiebreaker (Main Bases drain HP). Win Conditions: Destroy all enemy Main Bases to win. In Tiebreaker, the last Main Base standing wins — if both survive at 6:15, higher Main Base HP wins.',
          bodyHtml:
            '<div class="hud-info-sections">' +
            '<div class="hud-info-section">' +
            '<div class="hud-info-label">Match Phases</div>' +
            '<div class="hud-info-text"><strong>0:00–3:30</strong> Normal &middot; <strong>3:30–6:00</strong> 2X Overtime (2x mining &amp; energy) &middot; <strong>6:00–6:15</strong> Tiebreaker (Main Bases drain HP)</div>' +
            '</div>' +
            '<div class="hud-info-section">' +
            '<div class="hud-info-label">Win Conditions</div>' +
            '<div class="hud-info-text">Destroy all enemy Main Bases to win. In <strong>Tiebreaker</strong>, the last Main Base standing wins — if both survive at 6:15, higher Main Base HP wins.</div>' +
            '</div>' +
            '</div>',
        };
      default:
        return null;
    }
  }

  _syncHudInfoHighlight() {
    const el = this._el;
    el.topHud?.querySelectorAll('[data-hud-info]').forEach((btn) => {
      btn.classList.toggle('hud-info-active', btn.dataset.hudInfo === this._activeHudInfoKey);
    });
    el.btnPower0?.classList.toggle('hud-info-active', this._activeHudInfoKey === 'power_0');
    el.btnPower1?.classList.toggle('hud-info-active', this._activeHudInfoKey === 'power_1');
  }

  _bindHoldInfo(targetEl, onHoldFire) {
    if (!targetEl) return;
    const HOLD_MS = 350;
    let timer = null;
    let startX = 0;
    let startY = 0;
    let activePointerId = null;
    let holdOpened = false;

    const detachWindowListeners = () => {
      window.removeEventListener('pointerup', onWindowRelease, true);
      window.removeEventListener('pointercancel', onWindowRelease, true);
    };

    const clear = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (holdOpened) {
        holdOpened = false;
        this.hideHudInfo();
      }
      activePointerId = null;
      targetEl.classList.remove('hold-charging');
      detachWindowListeners();
      if (this._cancelActiveHold === clear) {
        this._cancelActiveHold = null;
      }
    };

    const onWindowRelease = (e) => {
      if (activePointerId == null) return;
      if (e && e.pointerId != null && e.pointerId !== activePointerId) return;
      const wasOpened = holdOpened;
      clear();
      if (wasOpened) {
        // Suppress trailing click at release time so holding never builds/trains/casts/selects
        this._suppressCardClickUntil =
          (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 450;
      }
    };

    targetEl.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      this._cancelActiveHold?.();
      clear();
      activePointerId = e.pointerId ?? 1;
      startX = e.clientX;
      startY = e.clientY;
      holdOpened = false;
      this._cancelActiveHold = clear;
      targetEl.classList.add('hold-charging');
      window.addEventListener('pointerup', onWindowRelease, true);
      window.addEventListener('pointercancel', onWindowRelease, true);
      timer = setTimeout(() => {
        timer = null;
        holdOpened = true;
        targetEl.classList.remove('hold-charging');
        // Cancel any pending card drag so releasing or drifting after hold never builds/drops
        if (this._cardDrag && this._cardDrag.card === targetEl && !this._cardDrag.dragging) {
          this._clearCardDrag();
        }
        this._suppressCardClickUntil =
          (typeof performance !== 'undefined' ? performance.now() : Date.now()) + 450;
        onHoldFire();
      }, HOLD_MS);
    });

    targetEl.addEventListener(
      'pointermove',
      (e) => {
        if (activePointerId == null || (e.pointerId ?? 1) !== activePointerId) return;
        if (!holdOpened && Math.hypot(e.clientX - startX, e.clientY - startY) > 10) {
          clear();
        }
      },
      { passive: true }
    );
    targetEl.addEventListener(
      'pointerleave',
      () => {
        if (!holdOpened) clear();
      },
      { passive: true }
    );
    // Block native click in capture phase if a hold opened or just released
    targetEl.addEventListener(
      'click',
      (e) => {
        const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (holdOpened || nowMs < this._suppressCardClickUntil) {
          e.stopImmediatePropagation();
          e.preventDefault();
        }
      },
      true
    );
    targetEl.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  toggleHudInfo(key) {
    if (!key) return;
    if (this._activeHudInfoKey === key && !this._el.hudInfoPopover?.classList.contains('hidden')) {
      this.hideHudInfo();
      return;
    }
    const info = this._getHudInfoContent(key);
    if (info) {
      this.showHudInfo(key, info.title, info.body, 6000, info.bodyHtml || null);
    }
  }

  showHudInfo(key, titleHtml, body, durationMs = 6000, bodyHtml = null) {
    const el = this._el;
    if (!el.hudInfoPopover) return;
    this._activeHudInfoKey = key;
    this.callbacks.onHudInfoOpened?.(key);
    if (el.hudInfoTitle) el.hudInfoTitle.innerHTML = titleHtml;
    if (el.hudInfoBody) {
      if (bodyHtml != null) {
        el.hudInfoBody.innerHTML = bodyHtml;
      } else {
        el.hudInfoBody.textContent = body;
      }
    }
    el.hudInfoPopover.classList.remove('hidden');
    el.arenaWrap?.classList.add('hud-info-open');
    this._syncHudInfoHighlight();

    if (this._hudInfoTimer) clearTimeout(this._hudInfoTimer);
    if (durationMs > 0) {
      this._hudInfoTimer = setTimeout(() => this.hideHudInfo(), durationMs);
    }
  }

  hideHudInfo() {
    if (this._hudInfoTimer) {
      clearTimeout(this._hudInfoTimer);
      this._hudInfoTimer = null;
    }
    this._activeHudInfoKey = null;
    this._el.hudInfoPopover?.classList.add('hidden');
    this._el.arenaWrap?.classList.remove('hud-info-open');
    this._syncHudInfoHighlight();
  }

  setOrderMode(order) {
    if (order === ORDER_TYPES.HOLD) {
      this._syncArmySelectionState();
      const ids = Array.from(this.uiState.selectedUnitIds);
      if (ids.length > 0) {
        this.callbacks.onSendCommand?.({
          type: 'command_units',
          unitIds: ids,
          order: { type: ORDER_TYPES.HOLD },
        });
      }
      return;
    }
    this.uiState.orderMode = order;
    this._syncArmyRow1Buttons();
    this._updateOverlayBars();
  }

  armPlacement(buildingTypeId) {
    const snap = this._latestSnapshot;
    const factionId = snap?.factionId || this.lobbyConfig.playerFaction;
    const def = getBuildingDef(factionId, buildingTypeId);
    if (!def) return;

    this.setActiveTab('base', true);
    this.uiState.targetingAbility = null;
    this.uiState.settingRally = false;
    this.uiState.placementMode = {
      buildingTypeId,
      tileW: def.tileW,
      tileH: def.tileH,
      tileX: null,
      tileY: null,
      valid: false,
      reason: `Tap/Drag Grid to Place ${def.name}`,
    };
    this._lastBaseSig = '';
    this._updateOverlayBars();
  }

  updatePlacementPreview(tileX, tileY, validation) {
    const pm = this.uiState.placementMode;
    if (!pm) return;
    pm.tileX = tileX;
    pm.tileY = tileY;
    pm.valid = Boolean(validation?.ok);
    pm.reason = validation?.ok ? `Ready at (${tileX}, ${tileY})` : (validation?.reason || 'Invalid spot');
    this._updateOverlayBars();
  }

  selectBuilding(buildingId) {
    this.uiState.placementMode = null;
    this.uiState.targetingAbility = null;
    this.uiState.settingRally = false;
    this.uiState.selectedBuildingId = buildingId;
    this.uiState.baseSubMode = 'building';
    this.setActiveTab('base', true);
    this._lastBaseSig = '';
    if (this._latestSnapshot) {
      this._updateBasePanel(this._latestSnapshot);
    }
    this._updateOverlayBars();
  }

  applyLassoSelection(unitIds) {
    if (!Array.isArray(unitIds) || unitIds.length === 0) {
      this.deselectArmy();
      return;
    }
    this._userDeselectedArmy = false;
    this.uiState.allArmyMode = false;
    this.uiState.lassoUnitIds = new Set(unitIds);
    this.uiState.selectedUnitTypes.clear();
    this.uiState.subsetMode = 'all';
    this.setActiveTab('army', true);
    this._syncArmySelectionState();
    this._syncArmyRow1Buttons();
    this._lastArmyCardsSig = '';
    if (this._latestSnapshot) {
      this._updateArmyPanel(this._latestSnapshot);
    }
  }

  showToast(_msg, _durationMs = 2000) {
    // Removed red floating alert toasts across the game to eliminate battlefield clutter
  }

  showToastHtml(_html, _durationMs = 2000) {
    // Removed red floating alert toasts across the game to eliminate battlefield clutter
  }

  hideCenterReminders() {
    if (this._centerBannerTimer) {
      clearTimeout(this._centerBannerTimer);
      this._centerBannerTimer = null;
    }
    this._lastCountdownSec = null;
    this._el.arenaPhaseBanner?.classList.add('hidden');
    this._el.arenaCountdown?.classList.add('hidden');
  }

  showCenterBanner(title, subtitle = '', tone = 'overtime', durationMs = 2600) {
    const banner = this._el.arenaPhaseBanner;
    if (!banner) return;
    if (this._el.arenaPhaseTitle) this._el.arenaPhaseTitle.textContent = title || '';
    if (this._el.arenaPhaseSub) this._el.arenaPhaseSub.textContent = subtitle || '';
    banner.classList.remove(
      'hidden',
      'tone-overtime-warn',
      'tone-overtime',
      'tone-tiebreaker-warn',
      'tone-tiebreaker',
      'tone-solo'
    );
    banner.classList.add(`tone-${tone}`);
    // Retrigger pop animation smoothly
    banner.style.animation = 'none';
    void banner.offsetWidth;
    banner.style.animation = '';

    if (this._centerBannerTimer) clearTimeout(this._centerBannerTimer);
    this._centerBannerTimer = setTimeout(() => {
      banner.classList.add('hidden');
      this._centerBannerTimer = null;
    }, durationMs);
  }

  _updateCenterCountdown(snapshot) {
    const box = this._el.arenaCountdown;
    const numEl = this._el.arenaCountdownNum;
    if (!box || !numEl) return;

    const isPlaying = snapshot.status === MATCH_STATUS.PLAYING;
    const t = snapshot.time || 0;
    const phase = snapshot.phase || MATCH_PHASE.REGULATION;
    const remToTiebreaker = MATCH_TIMING.OVERTIME_END_SEC - t;

    if (
      this._settings.timePopups &&
      isPlaying &&
      phase === MATCH_PHASE.OVERTIME &&
      remToTiebreaker > 0 &&
      remToTiebreaker <= 15
    ) {
      const sec = Math.max(1, Math.min(15, Math.ceil(remToTiebreaker)));
      // Keep center banner hidden so it never overlaps the 15-second countdown
      this._el.arenaPhaseBanner?.classList.add('hidden');
      box.classList.remove('hidden');
      box.classList.toggle('urgent', sec <= 5);
      if (this._lastCountdownSec !== sec) {
        this._lastCountdownSec = sec;
        numEl.textContent = String(sec);
        numEl.classList.remove('tick-pop');
        void numEl.offsetWidth;
        numEl.classList.add('tick-pop');
      }
    } else if (this._lastCountdownSec !== null || !box.classList.contains('hidden')) {
      this._lastCountdownSec = null;
      box.classList.add('hidden');
      box.classList.remove('urgent');
    }
  }

  // ==================== MAIN SNAPSHOT RENDER UPDATE ====================
  updateFromSnapshot(snapshot) {
    if (!snapshot) return;
    this._latestSnapshot = snapshot;

    this._updateTopHud(snapshot);
    this._updateCenterCountdown(snapshot);

    if (snapshot.alerts?.length) {
      const latest = snapshot.alerts[snapshot.alerts.length - 1];
      const key = `${latest.time?.toFixed(2)}_${latest.message}`;
      if (key !== this._lastShownAlertKey) {
        this._lastShownAlertKey = key;
        const kind = latest.kind || '';
        if (
          kind === 'overtime_warn' ||
          kind === 'overtime' ||
          kind === 'tiebreaker_warn' ||
          kind === 'tiebreaker'
        ) {
          if (this._settings.timePopups) {
            const [title, subtitle = ''] = String(latest.message || '').split('|');
            const tone = kind.replace('_', '-');
            this.showCenterBanner(title, subtitle, tone, kind === 'overtime' || kind === 'tiebreaker' ? 2800 : 2400);
          }
        } else {
          this.showToast(latest.message, 2300);
        }
      }
    }

    const viewerTeam = snapshot.viewerTeam === 1 ? 1 : 0;
    const friendlyUnits = this._getFriendlyUnits(snapshot, viewerTeam);
    if (this._el.armyTabCount && this._lastHudVals.armyCount !== friendlyUnits.length) {
      this._lastHudVals.armyCount = friendlyUnits.length;
      this._el.armyTabCount.textContent = String(friendlyUnits.length);
    }

    if (this._isDesktopDualPanel()) {
      this._updateBasePanel(snapshot);
      this._updateArmyPanel(snapshot);
    } else if (this.uiState.activeTab === 'base') {
      this._syncArmySelectionState();
      this._updateBasePanel(snapshot);
    } else {
      this._updateArmyPanel(snapshot);
    }

    this._updateOverlayBars();
    this._updateIdleWorkerButton(snapshot);

    if (
      snapshot.status === MATCH_STATUS.ENDED &&
      !this._endShown &&
      !(this.uiState.tutorialSuppressPostMatch && snapshot.winnerTeam === snapshot.viewerTeam)
    ) {
      this._endShown = true;
      this.cancelTransientModes();
      this.showPostMatch(snapshot);
    }
  }

  _updateTopHud(snapshot) {
    const el = this._el;
    const ts = snapshot.teamState || {};
    const factionId = snapshot.factionId || 'vanguard';
    const faction = getFaction(factionId);

    const minerals = Math.floor(ts.minerals ?? 0);
    const gas = Math.floor(ts.gas ?? 0);
    const supUsed = Math.floor(ts.supplyUsed ?? 0);
    const supCap = Math.floor(ts.supplyCap ?? 0);
    const energy = Math.floor(ts.energy ?? 0);
    const supStr = `${supUsed}/${supCap}`;

    if (el.hudMinerals && this._lastHudVals.minerals !== minerals) {
      this._lastHudVals.minerals = minerals;
      el.hudMinerals.textContent = String(minerals);
    }
    if (el.hudGas && this._lastHudVals.gas !== gas) {
      this._lastHudVals.gas = gas;
      el.hudGas.textContent = String(gas);
    }
    if (el.hudSupply && this._lastHudVals.supply !== supStr) {
      this._lastHudVals.supply = supStr;
      el.hudSupply.textContent = supStr;
    }
    if (el.hudSupplyPill) {
      el.hudSupplyPill.classList.toggle('supply-blocked', supUsed >= supCap && supCap < 200);
    }
    if (el.hudEnergy && this._lastHudVals.energy !== energy) {
      this._lastHudVals.energy = energy;
      el.hudEnergy.textContent = String(energy);
    }

    // Match clock
    const t = snapshot.time || 0;
    const clock = el.hudClock;
    if (clock) {
      const phase =
        snapshot.phase ||
        (t >= MATCH_TIMING.OVERTIME_END_SEC
          ? MATCH_PHASE.TIEBREAKER
          : t >= MATCH_TIMING.REGULATION_SEC
            ? MATCH_PHASE.OVERTIME
            : MATCH_PHASE.REGULATION);

      let phaseLabel = '';
      let timeLabel = '';
      let isOvertime = false;
      let isTiebreaker = false;
      let isTiebreakerSoon = false;

      if (phase === MATCH_PHASE.TIEBREAKER) {
        phaseLabel = 'TIEBREAK';
        timeLabel = formatClock(MATCH_TIMING.TIEBREAKER_MAX_SEC - t);
        isTiebreaker = true;
      } else if (phase === MATCH_PHASE.OVERTIME) {
        const remOt = MATCH_TIMING.OVERTIME_END_SEC - t;
        phaseLabel = '2X OT';
        timeLabel = formatClock(remOt);
        isOvertime = true;
        isTiebreakerSoon = remOt <= 15;
      } else {
        phaseLabel = '';
        timeLabel = formatClock(MATCH_TIMING.REGULATION_SEC - t);
      }

      clock.classList.toggle('overtime', isOvertime);
      clock.classList.toggle('tiebreaker', isTiebreaker);
      clock.classList.toggle('tiebreaker-soon', isTiebreakerSoon);

      if (el.hudClockPhase && el.hudClockTime) {
        if (el.hudClockPhase.textContent !== phaseLabel) {
          el.hudClockPhase.textContent = phaseLabel;
        }
        if (el.hudClockTime.textContent !== timeLabel) {
          el.hudClockTime.textContent = timeLabel;
        }
      } else {
        const fallback = phaseLabel ? `${phaseLabel} ${timeLabel}` : timeLabel;
        if (clock.textContent !== fallback) clock.textContent = fallback;
      }
    }

    // 2 Commander powers
    const isZeroCost = Boolean(snapshot.zeroCost);
    const abilities = faction ? Object.values(faction.commandAbilities || {}) : [];
    const powerSlots = [
      [el.btnPower0, el.btnPower0Ico, el.btnPower0Cost],
      [el.btnPower1, el.btnPower1Ico, el.btnPower1Cost],
    ];
    for (let idx = 0; idx < powerSlots.length; idx++) {
      const [btn, cachedIco, cachedCost] = powerSlots[idx];
      const ab = abilities[idx];
      if (!btn || !ab) continue;
      const effCost = isZeroCost ? 0 : ab.energyCost;
      if (btn.dataset.abilityId !== ab.id) btn.dataset.abilityId = ab.id;
      btn.classList.toggle('swarm-pwr', factionId === 'swarm');
      btn.classList.toggle('lotus-pwr', factionId === 'lotus');
      const cd = Math.ceil(ts.commandCooldowns?.[ab.id] || 0);
      const isTargeting =
        this.uiState.targetingAbility?.kind === 'command' &&
        this.uiState.targetingAbility?.abilityId === ab.id;
      const notReady = cd > 0 || energy < effCost;
      btn.classList.toggle('targeting', isTargeting);
      btn.classList.toggle('not-ready', notReady);
      btn.disabled = snapshot.status !== MATCH_STATUS.PLAYING;
      const nextTitle = `${ab.name} (${effCost} Energy): ${ab.description}`;
      if (btn.title !== nextTitle) btn.title = nextTitle;
      const icoEl = cachedIco || btn.querySelector('.pwr-ico');
      const costEl = cachedCost || btn.querySelector('.pwr-cost');
      if (icoEl && icoEl.dataset.icoKey !== ab.icon) {
        icoEl.dataset.icoKey = ab.icon;
        icoEl.innerHTML = renderIcon(ab.icon);
      }
      const costKey = cd > 0 ? `cd:${cd}` : `e:${effCost}`;
      if (costEl && costEl.dataset.costKey !== costKey) {
        costEl.dataset.costKey = costKey;
        costEl.innerHTML =
          cd > 0
            ? `<span>${cd}s</span>`
            : `${renderIcon('energy', 'ico-xs')}<span>${effCost}</span>`;
      }
    }
  }

  _onCommanderPowerClick(idx) {
    const snap = this._latestSnapshot;
    if (!snap || snap.status !== MATCH_STATUS.PLAYING) return;
    const faction = getFaction(snap.factionId);
    const ab = faction ? Object.values(faction.commandAbilities || {})[idx] : null;
    if (!ab) return;

    const ts = snap.teamState || {};
    const cd = Math.ceil(ts.commandCooldowns?.[ab.id] || 0);
    const energy = Math.floor(ts.energy ?? 0);
    const effCost = snap.zeroCost ? 0 : ab.energyCost;

    if (cd > 0 || energy < effCost) {
      this.callbacks.onUiSound?.('error');
      return;
    }

    if (ab.targetType === 'instant') {
      this.hideHudInfo();
      this.callbacks.onUiSound?.('click');
      this.callbacks.onSendCommand?.({
        type: 'command_ability',
        abilityId: ab.id,
      });
      return;
    }

    if (
      this.uiState.targetingAbility?.kind === 'command' &&
      this.uiState.targetingAbility?.abilityId === ab.id
    ) {
      this.callbacks.onUiSound?.('cancel');
      this.uiState.targetingAbility = null;
      this._updateOverlayBars();
      return;
    }

    this.callbacks.onUiSound?.('click');
    this.uiState.placementMode = null;
    this.uiState.settingRally = false;
    this.uiState.targetingAbility = {
      kind: 'command',
      abilityId: ab.id,
      name: ab.name,
      radius: ab.radius || 120,
      x: null,
      y: null,
    };
    this._updateOverlayBars();
  }

  // ==================== BASE & BUILD PANEL ====================
  _getFriendlyBuildings(snapshot) {
    const viewerTeam = snapshot.viewerTeam === 1 ? 1 : 0;
    return (snapshot.entities || []).filter(
      (e) => e.team === viewerTeam && (e.kind === ENTITY_KINDS.BUILDING || e.tileW != null)
    );
  }

  _getFriendlyUnits(snapshot, viewerTeam) {
    return (snapshot.entities || []).filter(
      (e) =>
        e.team === viewerTeam &&
        e.kind !== ENTITY_KINDS.BUILDING &&
        e.tileW == null &&
        !e.isMule
    );
  }

  _updateBasePanel(snapshot) {
    const buildings = this._getFriendlyBuildings(snapshot);
    const factionId = snapshot.factionId || 'vanguard';
    const faction = getFaction(factionId);
    const ts = snapshot.teamState || {};

    // Validate selected building still exists
    if (
      this.uiState.baseSubMode === 'building' &&
      (!this.uiState.selectedBuildingId ||
        !buildings.some((b) => b.id === this.uiState.selectedBuildingId))
    ) {
      this.uiState.selectedBuildingId = null;
      this.uiState.baseSubMode = 'construct';
    }

    const selectedB = buildings.find((b) => b.id === this.uiState.selectedBuildingId) || null;
    if (this._el.buildFilterBar) {
      this._el.buildFilterBar.classList.toggle(
        'hidden',
        Boolean(this.uiState.placementMode) || this.uiState.baseSubMode !== 'construct' || Boolean(selectedB)
      );
    }

    // Construct Grid vs Selected Building Inspector
    if (this.uiState.baseSubMode === 'construct' || !selectedB) {
      this._renderConstructGrid(snapshot, faction, buildings, ts);
    } else {
      this._renderBuildingInspector(snapshot, faction, selectedB, ts);
    }
  }

  _renderConstructGrid(snapshot, faction, buildings, ts) {
    if (!faction || !this._el.baseContent) return;
    const completedTypes = new Set(
      buildings.filter((b) => b.isConstructed).map((b) => b.typeId)
    );

    const order = getConstructOrderForFaction(faction);

    const activeFilter = this.uiState.buildFilter || 'all';
    const filteredOrder = order.filter((typeId) => {
      const def = faction.buildings[typeId];
      if (!def) return false;
      return activeFilter === 'all' || def.category === activeFilter;
    });

    const isZeroCost = Boolean(snapshot.zeroCost);
    const sig = [
      'construct',
      faction.id,
      activeFilter,
      isZeroCost ? '1' : '0',
      Math.floor(ts.minerals ?? 0),
      Math.floor(ts.gas ?? 0),
      this.uiState.placementMode?.buildingTypeId || '',
      Array.from(completedTypes).sort().join(','),
    ].join('|');

    if (sig === this._lastBaseSig) return;
    this._lastBaseSig = sig;

    const layoutSig = `${faction.id}|${activeFilter}|${filteredOrder.join(',')}`;
    const existingGrid = this._el.baseContent.querySelector('.construct-grid');

    if (!existingGrid || layoutSig !== this._constructLayoutSig) {
      this._constructLayoutSig = layoutSig;
      this._constructCardRefs.clear();
      this._inspectorLayoutSig = '';
      this._inspectorRefs = null;

      const grid = document.createElement('div');
      grid.className = 'construct-grid';

      for (const typeId of filteredOrder) {
        const def = faction.buildings[typeId];
        if (!def) continue;

        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'build-card';
        card.dataset.cat = def.category || 'base';
        card.dataset.buildType = typeId;
        card.title = `${def.name} (Hold for info)`;

        card.innerHTML = `
          <div class="bc-top">
            <span class="bc-ico">${renderIcon(def.icon)}</span>
            <span class="bc-size">${def.tileW}x${def.tileH}</span>
          </div>
          <div class="bc-name">${escapeHtml(def.name)}</div>
          <div class="bc-cost">${renderCostHtml(def.mineralCost, def.gasCost || 0)}</div>
          <div class="bc-req hidden"></div>
        `;

        const costEl = card.querySelector('.bc-cost');
        const reqEl = card.querySelector('.bc-req');

        this._bindHoldInfo(card, () => {
          const info = getCompactBuildingInfo(faction.id, typeId);
          if (!info) return;
          this.callbacks.onUiSound?.('click');
          this.showHudInfo(`bldg_${typeId}`, info.title, '', 0, info.bodyHtml);
        });

        card.addEventListener('pointerdown', (e) => {
          if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
          if (card.dataset.locked === '1') return;
          this._startCardDrag({
            pointerId: e.pointerId ?? 1,
            pointerType: e.pointerType || 'mouse',
            typeId,
            def,
            card,
            startX: e.clientX,
            startY: e.clientY,
            dragging: false,
          });
        });

        card.addEventListener('click', () => {
          const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
          if (nowMs < this._suppressCardClickUntil) return;
          if (card.dataset.locked === '1') {
            this.callbacks.onUiSound?.('error');
            return;
          }
          if (card.dataset.canAfford !== '1') {
            this.callbacks.onUiSound?.('error');
            this.showToastHtml(`Need ${renderCostHtml(def.mineralCost, def.gasCost || 0)}`);
            return;
          }
          this.callbacks.onUiSound?.('click');
          if (card.dataset.armed === '1') {
            this.cancelTransientModes();
          } else {
            this.armPlacement(typeId);
          }
        });

        this._constructCardRefs.set(typeId, { card, costEl, reqEl, def });
        grid.appendChild(card);
      }

      this._el.baseContent.innerHTML = '';
      this._el.baseContent.appendChild(grid);
    }

    // Update affordability / requirements / armed state in-place so scrollLeft never resets
    for (const typeId of filteredOrder) {
      const ref = this._constructCardRefs.get(typeId);
      if (!ref) continue;
      const { card, costEl, reqEl, def } = ref;

      const missingReq = (def.requires || []).filter((req) => !completedTypes.has(req));
      const locked = missingReq.length > 0;
      const effMin = isZeroCost ? 0 : def.mineralCost;
      const effGas = isZeroCost ? 0 : (def.gasCost || 0);
      const canAfford =
        isZeroCost || ((ts.minerals ?? 0) >= effMin && (ts.gas ?? 0) >= effGas);
      const isArmed = this.uiState.placementMode?.buildingTypeId === typeId;

      card.classList.toggle('locked', locked);
      card.classList.toggle('armed', isArmed);
      card.setAttribute('aria-disabled', locked ? 'true' : 'false');
      card.dataset.locked = locked ? '1' : '0';
      card.dataset.canAfford = canAfford ? '1' : '0';
      card.dataset.armed = isArmed ? '1' : '0';

      if (locked) {
        costEl?.classList.add('hidden');
        if (reqEl) {
          reqEl.classList.remove('hidden');
          reqEl.textContent = `Req: ${missingReq.map((r) => faction.buildings[r]?.name || r).join(', ')}`;
        }
      } else {
        reqEl?.classList.add('hidden');
        if (costEl) {
          costEl.classList.remove('hidden');
          const costKey = `${effMin}:${effGas}`;
          if (costEl.dataset.costKey !== costKey) {
            costEl.dataset.costKey = costKey;
            costEl.innerHTML = renderCostHtml(effMin, effGas);
          }
          costEl.style.color = '';
          costEl.classList.toggle('cost-unaffordable', !canAfford);
          card.classList.toggle('is-unaffordable', !canAfford);
        }
      }
    }
  }

  _renderBuildingInspector(snapshot, faction, building, ts) {
    if (!this._el.baseContent) return;
    const def = getBuildingDef(building.factionId, building.typeId);
    if (!def) return;

    const q = building.queue || [];
    const qSig = q
      .map((item) => `${item.typeId}:${Math.round((item.remaining || 0) * 4)}`)
      .join(',');
    const mainBaseCount = this._getFriendlyBuildings(snapshot).filter((b) => b.isMainBase).length;

    const isZeroCost = Boolean(snapshot.zeroCost);
    const sig = [
      'insp',
      building.id,
      isZeroCost ? '1' : '0',
      building.isConstructed ? '1' : Math.round((building.buildProgress || 0) * 20),
      Math.round(building.hp),
      Math.round(building.shield || 0),
      Math.floor(ts.minerals ?? 0),
      Math.floor(ts.gas ?? 0),
      Math.floor(ts.supplyUsed ?? 0),
      Math.floor(ts.supplyCap ?? 0),
      (ts.upgrades || []).join(','),
      qSig,
      this.uiState.settingRally ? '1' : '0',
      mainBaseCount,
    ].join('|');

    if (sig === this._lastBaseSig) return;
    this._lastBaseSig = sig;
    this._constructLayoutSig = '';
    this._constructCardRefs.clear();

    const wrap = this._el.baseContent;
    const inspectorLayoutSig = `${building.id}|${building.typeId}|${building.isConstructed ? '1' : '0'}`;

    if (
      !this._inspectorRefs ||
      this._inspectorLayoutSig !== inspectorLayoutSig ||
      !wrap.contains(this._inspectorRefs.head)
    ) {
      this._inspectorLayoutSig = inspectorLayoutSig;
      const prevTrainScroll = wrap.querySelector('.train-strip')?.scrollLeft || 0;
      wrap.innerHTML = '';

      // 1. Header
      const head = document.createElement('div');
      head.className = 'inspector-head';

      const info = document.createElement('div');
      info.className = 'inspector-info';
      const nameSpan = document.createElement('span');
      nameSpan.className = 'inspector-name';
      nameSpan.innerHTML = `${renderIcon(def.icon, 'ico-sm')}<span>${escapeHtml(def.name)}</span>`;
      const hpEl = document.createElement('span');
      hpEl.className = 'inspector-hp';
      info.appendChild(nameSpan);
      info.appendChild(hpEl);

      const actions = document.createElement('div');
      actions.className = 'inspector-actions';

      let rallyBtn = null;
      if (def.trains?.length > 0) {
        rallyBtn = document.createElement('button');
        rallyBtn.type = 'button';
        rallyBtn.dataset.action = 'set-rally';
        rallyBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.callbacks.onUiSound?.('click');
          const nextSettingRally = !this.uiState.settingRally;
          if (nextSettingRally && this._isDesktopDualPanel() && this.uiState.activeTab !== 'base') {
            this.setActiveTab('base', true);
          }
          this.uiState.placementMode = null;
          this.uiState.targetingAbility = null;
          this.uiState.settingRally = nextSettingRally;
          this._lastBaseSig = '';
          this._updateOverlayBars();
          this._updateBasePanel(this._latestSnapshot);
        });
        actions.appendChild(rallyBtn);
      }

      const salvageBtn = document.createElement('button');
      salvageBtn.type = 'button';
      salvageBtn.dataset.action = 'salvage';
      salvageBtn.className = 'chunky-btn btn-xs btn-coral';
      salvageBtn.innerHTML = `${renderIcon('salvage', 'ico-sm')}<span>Salvage</span>`;
      salvageBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (salvageBtn.dataset.canSalvage !== '1') return;
        this.callbacks.onUiSound?.('salvage');
        this.callbacks.onSendCommand?.({
          type: 'salvage',
          buildingId: building.id,
        });
        this.uiState.selectedBuildingId = null;
        this.uiState.settingRally = false;
        this.uiState.baseSubMode = 'construct';
        this._lastBaseSig = '';
        this._updateOverlayBars();
      });
      actions.appendChild(salvageBtn);

      head.appendChild(info);
      head.appendChild(actions);
      wrap.appendChild(head);

      // 2. 5-slot queue pills (tap to cancel for 100% refund)
      const queueSlots = [];
      if (def.trains?.length > 0 || def.researches?.length > 0) {
        const qStrip = document.createElement('div');
        qStrip.className = 'queue-strip';
        for (let i = 0; i < 5; i++) {
          const slot = document.createElement('button');
          slot.type = 'button';
          slot.className = 'queue-slot empty';
          slot.addEventListener('click', (e) => {
            e.stopPropagation();
            if (slot.dataset.hasItem !== '1') return;
            this.callbacks.onUiSound?.('cancel');
            this.callbacks.onSendCommand?.({
              type: 'cancel_queue',
              buildingId: building.id,
              idx: i,
            });
          });
          queueSlots.push(slot);
          qStrip.appendChild(slot);
        }
        wrap.appendChild(qStrip);
      }

      // 3. Trainable units & upgrades cards (persistent buttons so rapid spam clicks never drop)
      const strip = document.createElement('div');
      strip.className = 'train-strip';
      const trainCardRefs = [];
      const upgradeCardRefs = [];

      if (!building.isConstructed) {
        const note = document.createElement('div');
        note.style.cssText = 'font-size:11.5px;font-weight:500;color:#475569;padding:6px;';
        if (def.trains?.length > 0) {
          const isLotusWarp = building.factionId === 'lotus' && !building.isMainBase;
          note.textContent = isLotusWarp
            ? 'Constructing... Units unlock when complete. Set Warp is available now!'
            : 'Constructing... Units unlock when complete. Set Rally is available now!';
        } else {
          note.textContent = 'Constructing... Unlocks when complete!';
        }
        strip.appendChild(note);
      } else {
        for (const unitId of def.trains || []) {
          const uDef = getUnitDef(building.factionId, unitId);
          if (!uDef) continue;
          const card = document.createElement('button');
          card.type = 'button';
          card.className = 'train-card';
          card.dataset.trainUnit = unitId;
          const twinTag = uDef.spawnCount > 1 ? ` ×${uDef.spawnCount}` : '';
          card.innerHTML = `
            <div class="bc-top">
              <span class="bc-ico">${renderIcon(uDef.icon)}</span>
              <span class="bc-size"><span class="cost-item">${renderIcon('supply', 'ico-sm')}<span>${uDef.supplyCost}</span></span></span>
            </div>
            <div class="bc-name">${escapeHtml(uDef.name)}${twinTag}</div>
            <div class="bc-cost">${renderCostHtml(uDef.mineralCost, uDef.gasCost || 0)}</div>
          `;
          const costEl = card.querySelector('.bc-cost');
          this._bindHoldInfo(card, () => {
            const info = getCompactUnitInfo(building.factionId, unitId);
            if (!info) return;
            this.callbacks.onUiSound?.('click');
            this.showHudInfo(`unit_${unitId}`, info.title, '', 0, info.bodyHtml);
          });
          card.addEventListener('click', () => {
            const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
            if (nowMs < this._suppressCardClickUntil) return;
            if (card.dataset.canAfford !== '1') {
              this.callbacks.onUiSound?.('error');
              this.showToastHtml(`Need ${renderCostHtml(uDef.mineralCost, uDef.gasCost || 0)}`);
              return;
            }
            if (card.dataset.hasSupply !== '1') {
              this.callbacks.onUiSound?.('error');
              this.showToast('Capacity Full! Build a Capacity structure!');
              return;
            }
            this.callbacks.onUiSound?.('click');
            this.callbacks.onSendCommand?.({
              type: 'train_unit',
              buildingId: building.id,
              unitTypeId: unitId,
            });
          });
          trainCardRefs.push({ unitId, uDef, card, costEl });
          strip.appendChild(card);
        }

        for (const upgId of def.researches || []) {
          const upgDef = getUpgradeDef(building.factionId, upgId);
          if (!upgDef) continue;
          const card = document.createElement('button');
          card.type = 'button';
          card.className = 'train-card';
          card.dataset.researchId = upgId;
          card.innerHTML = `
            <div class="bc-top">
              <span class="bc-ico">${renderIcon(upgDef.icon)}</span>
              <span class="bc-size">TECH</span>
            </div>
            <div class="bc-name">${escapeHtml(upgDef.name)}</div>
            <div class="bc-cost"></div>
          `;
          card.title = upgDef.description;
          const badgeEl = card.querySelector('.bc-size');
          const costEl = card.querySelector('.bc-cost');
          this._bindHoldInfo(card, () => {
            const info = getCompactUpgradeInfo(building.factionId, upgId);
            if (!info) return;
            this.callbacks.onUiSound?.('click');
            this.showHudInfo(`upg_${upgId}`, info.title, '', 0, info.bodyHtml);
          });
          card.addEventListener('click', () => {
            const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
            if (nowMs < this._suppressCardClickUntil) return;
            if (card.dataset.isDone === '1' || card.dataset.inProgress === '1') return;
            if (card.dataset.canAfford !== '1') {
              this.callbacks.onUiSound?.('error');
              this.showToastHtml(`Need ${renderCostHtml(upgDef.mineralCost, upgDef.gasCost || 0)}`);
              return;
            }
            this.callbacks.onUiSound?.('click');
            this.callbacks.onSendCommand?.({
              type: 'research_upgrade',
              buildingId: building.id,
              upgradeId: upgId,
            });
          });
          upgradeCardRefs.push({ upgId, upgDef, card, badgeEl, costEl });
          strip.appendChild(card);
        }
      }

      wrap.appendChild(strip);
      strip.scrollLeft = prevTrainScroll;

      this._inspectorRefs = {
        head,
        hpEl,
        rallyBtn,
        salvageBtn,
        queueSlots,
        trainCardRefs,
        upgradeCardRefs,
      };
    }

    // Update Inspector DOM in-place so rapid taps never get dropped
    const refs = this._inspectorRefs;
    const hpCur = Math.max(0, Math.ceil(Number(building.hp) || 0));
    const maxHp = Math.max(0, Math.ceil(Number(building.maxHp) || 0));
    const shdCur = Math.max(0, Math.ceil(Number(building.shield) || 0));
    const maxShd = Math.max(0, Math.ceil(Number(building.maxShield) || 0));
    if (building.isConstructed) {
      const hpHtml =
        maxShd > 0
          ? `<span class="insp-hp-val">${hpCur}/${maxHp}</span><span class="insp-shd-val">${shdCur}/${maxShd}</span>`
          : `<span class="insp-hp-val">${hpCur}/${maxHp} HP</span>`;
      if (refs.hpEl.innerHTML !== hpHtml) {
        refs.hpEl.innerHTML = hpHtml;
      }
      refs.hpEl.title =
        maxShd > 0
          ? `HP ${hpCur}/${maxHp} · Shield ${shdCur}/${maxShd}`
          : `HP ${hpCur}/${maxHp}`;
    } else {
      const buildLabel = `${Math.round((Number(building.buildProgress) || 0) * 100)}%`;
      if (refs.hpEl.textContent !== buildLabel) {
        refs.hpEl.textContent = buildLabel;
      }
      refs.hpEl.title = `Constructing ${buildLabel}`;
    }

    if (refs.rallyBtn) {
      const isLotusWarp = building.factionId === 'lotus' && !building.isMainBase;
      refs.rallyBtn.className = `chunky-btn btn-xs ${this.uiState.settingRally ? 'btn-yellow' : 'btn-cyan'}`;
      const rallyKey = `${this.uiState.settingRally ? '1' : '0'}:${isLotusWarp ? '1' : '0'}`;
      if (refs.rallyBtn.dataset.rallyKey !== rallyKey) {
        refs.rallyBtn.dataset.rallyKey = rallyKey;
        refs.rallyBtn.innerHTML = this.uiState.settingRally
          ? `<span>${isLotusWarp ? 'Tap Aura...' : 'Tap Map...'}</span>`
          : `${renderIcon('rally', 'ico-sm')}<span>${isLotusWarp ? 'Set Warp' : 'Set Rally'}</span>`;
      }
    }

    const canSalvage = !building.isMainBase || mainBaseCount > 1;
    refs.salvageBtn.disabled = !canSalvage;
    refs.salvageBtn.dataset.canSalvage = canSalvage ? '1' : '0';
    refs.salvageBtn.title = canSalvage
      ? 'Salvage structure for 75% refund'
      : 'Cannot salvage your only HQ';

    for (let i = 0; i < refs.queueSlots.length; i++) {
      const slot = refs.queueSlots[i];
      const item = q[i];
      if (item) {
        const itemDef =
          item.kind === 'upgrade'
            ? getUpgradeDef(building.factionId, item.typeId)
            : getUnitDef(building.factionId, item.typeId);
        const pct =
          i === 0 && item.totalTime > 0
            ? ` ${Math.min(99, Math.round(((item.totalTime - item.remaining) / item.totalTime) * 100))}%`
            : '';
        const iconKey = itemDef?.icon || 'hourglass';
        const slotKey = `item:${iconKey}:${pct}`;
        if (slot.dataset.slotKey !== slotKey) {
          slot.dataset.slotKey = slotKey;
          slot.className = 'queue-slot';
          slot.disabled = false;
          slot.dataset.hasItem = '1';
          slot.title = 'Tap to cancel (100% refund)';
          slot.innerHTML = `${renderIcon(iconKey, 'ico-sm')}<span>${pct}</span>${renderIcon('close', 'ico-sm')}`;
        }
      } else {
        const emptyKey = `empty:${i}`;
        if (slot.dataset.slotKey !== emptyKey) {
          slot.dataset.slotKey = emptyKey;
          slot.className = 'queue-slot empty';
          slot.disabled = true;
          slot.dataset.hasItem = '0';
          slot.title = '';
          slot.textContent = `${i + 1}`;
        }
      }
    }

    if (building.isConstructed) {
      for (const tRef of refs.trainCardRefs) {
        const { uDef, card, costEl } = tRef;
        const effMin = isZeroCost ? 0 : uDef.mineralCost;
        const effGas = isZeroCost ? 0 : (uDef.gasCost || 0);
        const canAfford =
          isZeroCost || ((ts.minerals ?? 0) >= effMin && (ts.gas ?? 0) >= effGas);
        const hasSupply = (ts.supplyUsed ?? 0) + (uDef.supplyCost || 0) <= (ts.supplyCap ?? 0);
        card.disabled = q.length >= 5;
        card.dataset.canAfford = canAfford ? '1' : '0';
        card.dataset.hasSupply = hasSupply ? '1' : '0';
        if (costEl) {
          const costKey = `${effMin}:${effGas}`;
          if (costEl.dataset.costKey !== costKey) {
            costEl.dataset.costKey = costKey;
            costEl.innerHTML = renderCostHtml(effMin, effGas);
          }
          const ok = canAfford && hasSupply;
          costEl.style.color = '';
          costEl.classList.toggle('cost-unaffordable', !ok);
          card.classList.toggle('is-unaffordable', !ok);
        }
      }

      const researchedSet = new Set(ts.upgrades || []);
      const allPlayerBuildings = this._getFriendlyBuildings(snapshot);
      for (const uRef of refs.upgradeCardRefs) {
        const { upgId, upgDef, card, badgeEl, costEl } = uRef;
        const isDone = researchedSet.has(upgId);
        const inProgress = allPlayerBuildings.some((b) =>
          (b.queue || []).some((item) => item.kind === 'upgrade' && item.typeId === upgId)
        );
        const effMin = isZeroCost ? 0 : upgDef.mineralCost;
        const effGas = isZeroCost ? 0 : (upgDef.gasCost || 0);
        const canAfford =
          isZeroCost || ((ts.minerals ?? 0) >= effMin && (ts.gas ?? 0) >= effGas);

        card.disabled = isDone || inProgress || q.length >= 5;
        card.dataset.isDone = isDone ? '1' : '0';
        card.dataset.inProgress = inProgress ? '1' : '0';
        card.dataset.canAfford = canAfford ? '1' : '0';
        if (badgeEl) {
          badgeEl.textContent = isDone ? 'DONE' : inProgress ? 'QUEUE' : 'TECH';
        }
        if (costEl) {
          costEl.style.color = '';
          costEl.classList.toggle('cost-done', isDone);
          costEl.classList.toggle('cost-unaffordable', !isDone && !canAfford);
          card.classList.toggle('is-unaffordable', !isDone && !canAfford);
          const upgCostKey = isDone ? 'done' : `${effMin}:${effGas}`;
          if (costEl.dataset.costKey !== upgCostKey) {
            costEl.dataset.costKey = upgCostKey;
            costEl.innerHTML = isDone
              ? `${renderIcon('check', 'ico-sm')}<span>Active</span>`
              : renderCostHtml(effMin, effGas);
          }
        }
      }
    }
  }

  // ==================== ARMY PANEL & MULTI-SELECT TROOP CARDS ====================
  _updateArmyPanel(snapshot) {
    const viewerTeam = snapshot.viewerTeam === 1 ? 1 : 0;
    const units = this._getFriendlyUnits(snapshot, viewerTeam);
    const factionId = snapshot.factionId || 'vanguard';
    const faction = getFaction(factionId);

    // Group units by typeId
    const groups = new Map();
    for (const u of units) {
      let g = groups.get(u.typeId);
      if (!g) {
        g = { typeId: u.typeId, units: [], hpSum: 0, maxHpSum: 0, shieldSum: 0, maxShieldSum: 0 };
        groups.set(u.typeId, g);
      }
      g.units.push(u);
      g.hpSum += u.hp;
      g.maxHpSum += u.maxHp || 1;
      g.shieldSum += u.shield || 0;
      g.maxShieldSum += u.maxShield || 0;
    }

    this._syncArmySelectionState();
    this._syncArmyRow1Buttons();
    this._updateContextualUnitAbilityButton(units, factionId);

    // Ordered unit types
    const unitOrder = faction ? Object.keys(faction.units) : Array.from(groups.keys());
    const orderedTypes = unitOrder.filter((t) => groups.has(t));
    for (const t of groups.keys()) {
      if (!orderedTypes.includes(t)) orderedTypes.push(t);
    }

    const squadAUnits = units.filter((u) => u.squad === 'A');
    const squadBUnits = units.filter((u) => u.squad === 'B');
    if (this.uiState.subsetMode === 'squadA' && squadAUnits.length === 0) {
      this.uiState.subsetMode = 'all';
      this._syncArmySelectionState();
    } else if (this.uiState.subsetMode === 'squadB' && squadBUnits.length === 0) {
      this.uiState.subsetMode = 'all';
      this._syncArmySelectionState();
    }

    const allTargetTypes = getAllArmyTargetTypes(units, faction);
    this._armyAllTargetTypes = allTargetTypes;
    const allTargetSet = new Set(allTargetTypes);
    const allTargetUnits = units.filter((u) => allTargetSet.has(u.typeId));
    const isFullAllArmyActive =
      this.uiState.subsetMode === 'all' &&
      !this.uiState.lassoUnitIds &&
      allTargetTypes.length > 0 &&
      this.uiState.selectedUnitTypes.size === allTargetTypes.length &&
      allTargetTypes.every((t) => this.uiState.selectedUnitTypes.has(t));

    const squadHpBucket = (list) => {
      if (!list.length) return 0;
      const cur = list.reduce((s, u) => s + u.hp + (u.shield || 0), 0);
      const max = list.reduce((s, u) => s + (u.maxHp || 1) + (u.maxShield || 0), 0);
      return Math.round((cur / Math.max(1, max)) * 20);
    };

    const cardsSig = [
      units.length,
      allTargetUnits.length,
      squadAUnits.length,
      squadHpBucket(squadAUnits),
      squadBUnits.length,
      squadHpBucket(squadBUnits),
      this.uiState.subsetMode,
      this.uiState.allArmyMode ? 1 : 0,
      this.uiState.selectedUnitIds.size,
      Array.from(this.uiState.selectedUnitTypes).sort().join(','),
      this.uiState.lassoUnitIds ? this.uiState.lassoUnitIds.size : '',
      ...orderedTypes.map((t) => {
        const g = groups.get(t);
        const hpPct = Math.round(
          ((g.hpSum + g.shieldSum) / Math.max(1, g.maxHpSum + g.maxShieldSum)) * 20
        );
        return `${t}:${g.units.length}:${hpPct}`;
      }),
    ].join('|');

    if (cardsSig === this._lastArmyCardsSig || !this._el.armyRow2) return;
    this._lastArmyCardsSig = cardsSig;

    const row2 = this._el.armyRow2;
    const squadLayoutKey = `${squadAUnits.length > 0 ? 'A' : ''}${squadBUnits.length > 0 ? 'B' : ''}`;
    const armyLayoutSig = `${factionId}|${squadLayoutKey}|${orderedTypes.join(',')}`;

    if (armyLayoutSig !== this._armyLayoutSig || row2.children.length === 0) {
      this._armyLayoutSig = armyLayoutSig;
      this._armyCardRefs.clear();
      const prevArmyScroll = row2.scrollLeft;
      const prevArmyScrollTop = row2.scrollTop;
      row2.innerHTML = '';

      // [ALL ARMY (N)] card
      const allCard = document.createElement('button');
      allCard.type = 'button';
      allCard.className = 'troop-card all-card';
      allCard.dataset.troopType = '__all__';
      allCard.innerHTML = `
        <div class="tc-head">
          <span class="tc-ico">${renderIcon('tab_army')}</span>
          <span class="tc-cnt">0</span>
        </div>
        <div class="tc-name">ALL ARMY</div>
        <div class="tc-hp-bar"><div class="tc-hp-fill"></div></div>
      `;
      allCard.addEventListener('click', () => {
        this.callbacks.onUiSound?.('select');
        this._activateArmyInteraction();
        const snap = this._latestSnapshot;
        const vt = snap?.viewerTeam === 1 ? 1 : 0;
        const curUnits = snap ? this._getFriendlyUnits(snap, vt) : [];
        const curFaction = getFaction(snap?.factionId || factionId);
        const targets = getAllArmyTargetTypes(curUnits, curFaction);
        this._armyAllTargetTypes = targets;

        const alreadyFullAllArmy =
          this.uiState.subsetMode === 'all' &&
          !this.uiState.lassoUnitIds &&
          targets.length > 0 &&
          this.uiState.selectedUnitTypes.size === targets.length &&
          targets.every((t) => this.uiState.selectedUnitTypes.has(t));

        this.uiState.lassoUnitIds = null;
        this.uiState.subsetMode = 'all';

        if (alreadyFullAllArmy) {
          this.uiState.allArmyMode = false;
          this.uiState.selectedUnitTypes.clear();
          this._userDeselectedArmy = true;
        } else {
          this.uiState.allArmyMode = true;
          this.uiState.selectedUnitTypes = new Set(targets);
          this._userDeselectedArmy = false;
        }
        this._syncArmySelectionState();
        this._syncArmyRow1Buttons();
        this._lastArmyCardsSig = '';
        if (this._latestSnapshot) {
          this._updateArmyPanel(this._latestSnapshot);
        }
        this._updateOverlayBars();
      });
      this._armyCardRefs.set('__all__', {
        card: allCard,
        cntEl: allCard.querySelector('.tc-cnt'),
        hpEl: allCard.querySelector('.tc-hp-fill'),
      });
      row2.appendChild(allCard);

      // Conditional Squad A / Squad B cards (rendered only when at least 1 living unit is assigned)
      for (const sqTag of ['A', 'B']) {
        const sqList = sqTag === 'A' ? squadAUnits : squadBUnits;
        if (sqList.length === 0) continue;
        const sqMode = sqTag === 'A' ? 'squadA' : 'squadB';
        const sqKey = `__squad${sqTag}__`;
        const sqCard = document.createElement('button');
        sqCard.type = 'button';
        sqCard.className = `troop-card squad-card squad-${sqTag.toLowerCase()}`;
        sqCard.dataset.troopType = sqKey;
        sqCard.innerHTML = `
          <div class="tc-head">
            <span class="tc-ico squad-letter-ico">${sqTag}</span>
            <span class="tc-cnt">×0</span>
          </div>
          <div class="tc-name">SQUAD ${sqTag}</div>
          <div class="tc-hp-bar"><div class="tc-hp-fill"></div></div>
        `;
        sqCard.addEventListener('click', () => {
          this.callbacks.onUiSound?.('select');
          this._activateArmyInteraction();
          if (this.uiState.subsetMode === sqMode) {
            this.uiState.subsetMode = 'all';
            this.uiState.allArmyMode = false;
            this.uiState.lassoUnitIds = null;
            this.uiState.selectedUnitTypes.clear();
            this._userDeselectedArmy = true;
          } else {
            this.uiState.subsetMode = sqMode;
            this.uiState.allArmyMode = false;
            this.uiState.lassoUnitIds = null;
            this.uiState.selectedUnitTypes.clear();
            this._userDeselectedArmy = false;
          }
          this._syncArmySelectionState();
          this._syncArmyRow1Buttons();
          this._lastArmyCardsSig = '';
          this._lastAbilitySig = '';
          if (this._latestSnapshot) {
            this._updateArmyPanel(this._latestSnapshot);
          }
          this._updateOverlayBars();
        });
        this._armyCardRefs.set(sqKey, {
          card: sqCard,
          cntEl: sqCard.querySelector('.tc-cnt'),
          hpEl: sqCard.querySelector('.tc-hp-fill'),
        });
        row2.appendChild(sqCard);
      }

      // Individual troop-type cards
      for (const typeId of orderedTypes) {
        const uDef = getUnitDef(factionId, typeId);
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'troop-card';
        card.dataset.troopType = typeId;
        card.innerHTML = `
          <div class="tc-head">
            <span class="tc-ico">${renderIcon(uDef?.icon || typeId)}</span>
            <span class="tc-cnt">×0</span>
          </div>
          <div class="tc-name">${escapeHtml(uDef?.name || typeId)}</div>
          <div class="tc-hp-bar"><div class="tc-hp-fill"></div></div>
        `;
        this._bindHoldInfo(card, () => {
          const info = getCompactUnitInfo(factionId, typeId);
          if (!info) return;
          this.callbacks.onUiSound?.('click');
          this.showHudInfo(`troop_${typeId}`, info.title, '', 0, info.bodyHtml);
        });
        card.addEventListener('click', () => {
          const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
          if (nowMs < this._suppressCardClickUntil) return;
          const isDoubleTap =
            this._lastTroopCardTap &&
            this._lastTroopCardTap.typeId === typeId &&
            nowMs - this._lastTroopCardTap.time <= 380;
          if (isDoubleTap) {
            this._lastTroopCardTap = null;
            this.callbacks.onUiSound?.('confirm');
          } else {
            this._lastTroopCardTap = { typeId, time: nowMs };
            this.callbacks.onUiSound?.('select');
          }

          this._activateArmyInteraction();
          const next = applyTroopCardSelection(this.uiState, typeId, { isDoubleTap });
          this.uiState.allArmyMode = next.allArmyMode;
          this.uiState.lassoUnitIds = next.lassoUnitIds;
          this.uiState.subsetMode = next.subsetMode;
          this.uiState.selectedUnitTypes = next.selectedUnitTypes;
          this._userDeselectedArmy = next.userDeselected;

          this._syncArmySelectionState();
          this._syncArmyRow1Buttons();
          this._lastArmyCardsSig = '';
          this._lastAbilitySig = '';
          if (this._latestSnapshot) {
            this._updateArmyPanel(this._latestSnapshot);
          }
          this._updateOverlayBars();
          if (isDoubleTap) {
            this.showToast(`Selected ${uDef?.name || typeId}s only`, 1200);
          }
        });
        this._armyCardRefs.set(typeId, {
          card,
          cntEl: card.querySelector('.tc-cnt'),
          hpEl: card.querySelector('.tc-hp-fill'),
        });
        row2.appendChild(card);
      }
      row2.scrollLeft = prevArmyScroll;
      row2.scrollTop = prevArmyScrollTop;
    }

    // Update ALL ARMY + conditional Squad A/B + individual cards in-place
    const allRef = this._armyCardRefs.get('__all__');
    if (allRef) {
      const totalHp = allTargetUnits.reduce((s, u) => s + u.hp + (u.shield || 0), 0);
      const totalMax = allTargetUnits.reduce((s, u) => s + (u.maxHp || 1) + (u.maxShield || 0), 0);
      const allHpPct = Math.round((totalHp / Math.max(1, totalMax)) * 100);
      allRef.card.classList.toggle('selected', isFullAllArmyActive);
      if (allRef.cntEl) allRef.cntEl.textContent = String(allTargetUnits.length);
      if (allRef.hpEl) allRef.hpEl.style.width = `${allHpPct}%`;
    }

    for (const [sqTag, sqList, sqMode] of [
      ['A', squadAUnits, 'squadA'],
      ['B', squadBUnits, 'squadB'],
    ]) {
      const sqRef = this._armyCardRefs.get(`__squad${sqTag}__`);
      if (!sqRef) continue;
      const curHp = sqList.reduce((s, u) => s + u.hp + (u.shield || 0), 0);
      const maxHp = sqList.reduce((s, u) => s + (u.maxHp || 1) + (u.maxShield || 0), 0);
      const hpPct = Math.round((curHp / Math.max(1, maxHp)) * 100);
      const hpColor = hpPct > 55 ? '#22c55e' : hpPct > 28 ? '#facc15' : '#ef4444';
      sqRef.card.classList.toggle('selected', this.uiState.subsetMode === sqMode);
      if (sqRef.cntEl) sqRef.cntEl.textContent = `×${sqList.length}`;
      if (sqRef.hpEl) {
        sqRef.hpEl.style.width = `${hpPct}%`;
        sqRef.hpEl.style.background = hpColor;
      }
    }

    const isSquadSubset = this.uiState.subsetMode === 'squadA' || this.uiState.subsetMode === 'squadB';
    for (const typeId of orderedTypes) {
      const ref = this._armyCardRefs.get(typeId);
      const g = groups.get(typeId);
      if (!ref || !g) continue;
      const isSel = !isSquadSubset && this.uiState.selectedUnitTypes.has(typeId);
      const hpPct = Math.round(
        ((g.hpSum + g.shieldSum) / Math.max(1, g.maxHpSum + g.maxShieldSum)) * 100
      );
      const hpColor = hpPct > 55 ? '#22c55e' : hpPct > 28 ? '#facc15' : '#ef4444';
      ref.card.classList.toggle('selected', isSel);
      if (ref.cntEl) ref.cntEl.textContent = `×${g.units.length}`;
      if (ref.hpEl) {
        ref.hpEl.style.width = `${hpPct}%`;
        ref.hpEl.style.background = hpColor;
      }
    }
  }

  _syncArmySelectionState() {
    const snap = this._latestSnapshot;
    if (!snap) {
      this.uiState.selectedUnitIds = new Set();
      this.uiState.hasSelectedArmy = false;
      return;
    }

    const viewerTeam = snap.viewerTeam === 1 ? 1 : 0;
    const units = this._getFriendlyUnits(snap, viewerTeam);
    const faction = getFaction(snap.factionId || 'vanguard');
    const synced = computeSyncedArmySelection(units, faction, this.uiState);

    this._armyAllTargetTypes = synced.allTargets;
    this.uiState.lassoUnitIds = synced.lassoUnitIds;
    this.uiState.selectedUnitTypes = synced.selectedUnitTypes;
    this.uiState.selectedUnitIds = synced.selectedUnitIds;
    this.uiState.hasSelectedArmy = synced.hasSelectedArmy;

    const selCount = this.uiState.selectedUnitIds.size;
    if (this._el.btnArmyDeselect) {
      this._el.btnArmyDeselect.disabled = selCount === 0;
    }
    if (this._el.armyDeselectCnt) {
      this._el.armyDeselectCnt.textContent = String(selCount);
    }
  }

  _syncArmyRow1Buttons() {
    const row1 = this._el.armyRow1;
    if (!row1) return;
    const subsetBtns = this._el.armySubsetBtns?.length ? this._el.armySubsetBtns : row1.querySelectorAll('[data-subset]');
    subsetBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.subset === this.uiState.subsetMode);
    });
    const orderBtns = this._el.armyOrderBtns?.length ? this._el.armyOrderBtns : row1.querySelectorAll('[data-order]');
    orderBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.order === this.uiState.orderMode);
    });

    // Highlight Sq A / Sq B assign toggle when all selected units belong to that squad
    const snap = this._latestSnapshot;
    const vt = snap?.viewerTeam === 1 ? 1 : 0;
    const friendlyUnits = snap ? this._getFriendlyUnits(snap, vt) : [];
    const selIds = this.uiState.selectedUnitIds;
    const selUnits = selIds && selIds.size > 0 ? friendlyUnits.filter((u) => selIds.has(u.id)) : [];
    const squadBtns = this._el.armySquadBtns?.length ? this._el.armySquadBtns : row1.querySelectorAll('[data-assign-squad]');
    squadBtns.forEach((btn) => {
      const tag = btn.dataset.assignSquad;
      const isAssigned = selUnits.length > 0 && selUnits.every((u) => u.squad === tag);
      btn.classList.toggle('active', isAssigned);
    });
  }

  _updateContextualUnitAbilityButton(units, factionId) {
    const container = this._el.unitAbilitiesGroup;
    if (!container) return;

    const entries = collectSelectedUnitAbilities(units, this.uiState.selectedUnitIds, factionId);
    const activeTargetId =
      this.uiState.targetingAbility?.kind === 'unit'
        ? this.uiState.targetingAbility.abilityId
        : '';

    const layoutSig = entries.map((e) => e.ability.id).join('|');
    const abSig = entries.length
      ? entries
          .map(
            (e) =>
              `${e.ability.id}:${e.readyUnits.length}:${e.minCd}:${e.allSieged ? 1 : 0}:${activeTargetId === e.ability.id ? 1 : 0}`
          )
          .join('|')
      : 'none';

    if (abSig === this._lastAbilitySig && !(entries.length === 0 && container.childElementCount > 0)) return;
    this._lastAbilitySig = abSig;

    if (layoutSig !== this._abilityLayoutSig || (entries.length === 0 && container.childElementCount > 0)) {
      this._abilityLayoutSig = layoutSig;
      this._unitAbilityBtnRefs.clear();
      container.innerHTML = '';
      container.dataset.count = String(entries.length);

      for (const entry of entries) {
        const ab = entry.ability;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mini-chip chip-ability';
        btn.dataset.unitAbilityId = ab.id;
        btn.title = `${ab.name} (Hold for info)`;
        this._bindHoldInfo(btn, () => {
          this.callbacks.onUiSound?.('click');
          const cdTxt = ab.cooldown ? `CD ${ab.cooldown}s` : '';
          this.showHudInfo(
            `uab_${ab.id}`,
            `${renderIcon(ab.icon, 'ico-sm')}<span>${escapeHtml(ab.name)}</span>`,
            '',
            0,
            `<div class="hud-info-desc">${escapeHtml(ab.description || '')}</div>${cdTxt ? `<div class="hud-info-stats">${escapeHtml(cdTxt)}</div>` : ''}`
          );
        });
        btn.addEventListener('click', () => {
          const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
          if (nowMs < this._suppressCardClickUntil) return;
          this._onUnitAbilityClick(ab.id);
        });
        container.appendChild(btn);
        this._unitAbilityBtnRefs.set(ab.id, btn);
      }
    }

    for (const entry of entries) {
      const ab = entry.ability;
      const btn = this._unitAbilityBtnRefs.get(ab.id);
      if (!btn) continue;

      const isTargeting = activeTargetId === ab.id;
      const labelText =
        entry.readyUnits.length > 0
          ? ab.id === 'siege_toggle' && entry.allSieged
            ? 'Unsiege'
            : ab.name
          : `${entry.minCd}s`;
      btn.classList.toggle('targeting', isTargeting);
      btn.disabled = entry.readyUnits.length === 0;
      const html = `${renderIcon(ab.icon, 'ico-md')}<span>${escapeHtml(labelText)}</span>`;
      if (btn.innerHTML !== html) {
        btn.innerHTML = html;
      }
    }
  }

  _onUnitAbilityClick(abilityId = null) {
    const snap = this._latestSnapshot;
    if (!snap || snap.status !== MATCH_STATUS.PLAYING) return;
    const viewerTeam = snap.viewerTeam === 1 ? 1 : 0;
    const units = this._getFriendlyUnits(snap, viewerTeam);
    const factionId = snap.factionId || 'vanguard';

    const entries = collectSelectedUnitAbilities(units, this.uiState.selectedUnitIds, factionId);
    const chosen = abilityId
      ? entries.find((e) => e.ability.id === abilityId)
      : entries[0];
    if (!chosen || chosen.readyUnits.length === 0) return;

    const ability = chosen.ability;
    const eligibleIds = chosen.readyUnits.map((u) => u.id);

    if (ability.targetType === 'point') {
      if (
        this.uiState.targetingAbility?.kind === 'unit' &&
        this.uiState.targetingAbility?.abilityId === ability.id
      ) {
        this.callbacks.onUiSound?.('cancel');
        this.uiState.targetingAbility = null;
      } else {
        this.callbacks.onUiSound?.('click');
        this.uiState.targetingAbility = {
          kind: 'unit',
          abilityId: ability.id,
          name: ability.name,
          unitIds: eligibleIds,
          radius: ability.radius || ability.splashRadius || 24,
          x: null,
          y: null,
        };
      }
      this._lastAbilitySig = '';
      this._updateOverlayBars();
      return;
    }

    this.callbacks.onUiSound?.(ability.id);
    this.callbacks.onSendCommand?.({
      type: 'unit_ability',
      unitIds: eligibleIds,
      abilityId: ability.id,
    });
  }

  _updateOverlayBars() {
    const el = this._el;
    const pm = this.uiState.placementMode;
    const ta = this.uiState.targetingAbility;

    // Docked filter bar & placement bar in #panel-base
    if (el.buildFilterBar) {
      el.buildFilterBar.classList.toggle(
        'hidden',
        Boolean(pm) || this.uiState.baseSubMode !== 'construct'
      );
    }
    if (el.placementConfirmBar) {
      el.placementConfirmBar.classList.toggle('hidden', !pm);
      if (pm) {
        const factionId = this._latestSnapshot?.factionId || this.lobbyConfig.playerFaction;
        const bName = getBuildingDef(factionId, pm.buildingTypeId)?.name || pm.buildingTypeId;
        if (el.placementStatusLabel) {
          const nextKey =
            pm.tileX == null
              ? `idle:${bName}`
              : pm.valid
                ? `ok:${bName}:${pm.tileX},${pm.tileY}`
                : `err:${pm.reason || ''}`;
          if (this._lastPlacementLabelKey !== nextKey) {
            this._lastPlacementLabelKey = nextKey;
            if (pm.tileX == null) {
              el.placementStatusLabel.innerHTML = `${renderIcon('pin', 'ico-sm')}<span>Place ${escapeHtml(bName)} — tap/drag map</span>`;
            } else if (pm.valid) {
              el.placementStatusLabel.innerHTML = `${renderIcon('check', 'ico-sm')}<span>${escapeHtml(bName)} (${pm.tileX},${pm.tileY})</span>`;
            } else {
              el.placementStatusLabel.innerHTML = `${renderIcon('cancel', 'ico-sm')}<span>${escapeHtml(pm.reason)}</span>`;
            }
          }
        }
      } else {
        this._lastPlacementLabelKey = '';
      }
    }

    // Floating prompt chip
    if (el.arenaPromptChip && el.arenaPromptText) {
      if (ta) {
        el.arenaPromptText.textContent = `Tap map for ${ta.name}`;
        el.arenaPromptChip.classList.remove('hidden');
        el.btnPromptCancel?.classList.remove('hidden');
      } else if (this.uiState.settingRally) {
        const snap = this._latestSnapshot;
        const selB = (snap?.entities || []).find((e) => e.id === this.uiState.selectedBuildingId);
        const isLotusWarp = selB?.factionId === 'lotus' && !selB?.isMainBase;
        el.arenaPromptText.textContent = isLotusWarp
          ? 'Tap inside Magenta Aura to Warp-In (or map to Rally)'
          : 'Tap map to set Rally Point';
        el.arenaPromptChip.classList.remove('hidden');
        el.btnPromptCancel?.classList.remove('hidden');
      } else {
        el.arenaPromptChip.classList.add('hidden');
      }
      el.arenaWrap?.classList.toggle(
        'has-prompt-chip',
        !el.arenaPromptChip.classList.contains('hidden')
      );
    } else {
      el.arenaWrap?.classList.remove('has-prompt-chip');
    }
  }

  _updateIdleWorkerButton(snapshot) {
    const btn = this._el.btnIdleWorkers;
    if (!btn) return;
    const viewerTeam = snapshot?.viewerTeam === 1 ? 1 : 0;
    const idleIds = getIdleWorkerIds(snapshot?.entities, viewerTeam);
    const shouldShow = idleIds.length > 0 && snapshot?.status === MATCH_STATUS.PLAYING;
    btn.classList.toggle('hidden', !shouldShow);
    if (!shouldShow) return;

    if (this._el.idleWorkerCount) {
      const cntText = String(idleIds.length);
      if (this._el.idleWorkerCount.textContent !== cntText) {
        this._el.idleWorkerCount.textContent = cntText;
      }
    }

    const factionId = snapshot?.factionId || this.lobbyConfig.playerFaction || 'vanguard';
    const workerIconKey =
      factionId === 'swarm' ? 'drone' : factionId === 'lotus' ? 'initiate' : 'scv';
    if (this._el.idleWorkerIco && this._el.idleWorkerIco.dataset.icoKey !== workerIconKey) {
      this._el.idleWorkerIco.dataset.icoKey = workerIconKey;
      this._el.idleWorkerIco.innerHTML = renderIcon(workerIconKey, 'ico-sm');
    }

    const ariaLabel = `Select ${idleIds.length} idle worker${idleIds.length === 1 ? '' : 's'}`;
    if (btn.getAttribute('aria-label') !== ariaLabel) {
      btn.setAttribute('aria-label', ariaLabel);
    }
  }

  selectIdleWorkers() {
    const snap = this._latestSnapshot;
    const viewerTeam = snap?.viewerTeam === 1 ? 1 : 0;
    const idleIds = getIdleWorkerIds(snap?.entities, viewerTeam);
    if (idleIds.length === 0) {
      this._updateIdleWorkerButton(snap);
      return [];
    }
    this.cancelTransientModes();
    this.applyLassoSelection(idleIds);
    this.callbacks.onUiSound?.('select');
    this.callbacks.onIdleWorkersSelected?.(idleIds);
    return idleIds;
  }

  // ==================== GUIDE / PAUSE MODAL ====================
  openGuideModal(inMatch = false) {
    this.closeTestSettingsModal();
    this._isInMatchGuide = inMatch;
    this._guideTab = 'settings';
    this._el.inmatchPauseBar?.classList.toggle('hidden', !inMatch);
    if (this._el.guideVersionBadge) {
      this._el.guideVersionBadge.textContent = APP_VERSION_LABEL;
    }
    if (this._el.guideModalTitle) {
      this._el.guideModalTitle.innerHTML = inMatch
        ? `${renderIcon('pause', 'ico-sm')}<span>PAUSE &amp; SETTINGS</span>`
        : `${renderIcon('settings', 'ico-sm')}<span>SETTINGS &amp; TECH</span>`;
    }
    this._renderGuideModalBody();
    this._el.guideModal?.classList.remove('hidden');
  }

  closeGuideModal() {
    this._el.guideModal?.classList.add('hidden');
  }

  _renderGuideModalBody() {
    const body = this._el.guideBody;
    if (!body) return;

    this._el.guideModal?.querySelectorAll('[data-gtab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.gtab === this._guideTab);
    });

    if (this._guideTab === 'settings') {
      const s = this._settings;
      const soundOn = !s.muted;
      const fsSupported = this._isFullscreenSupported();
      const fsActive = fsSupported && this._isFullscreenActive();
      const fsSub = fsSupported
        ? 'Hide browser bars so the battlefield fills the whole screen'
        : 'Not supported in this browser — add to Home Screen for fullscreen';
      body.innerHTML = `
        <div class="settings-panel">
          <div class="settings-card">
            <div class="settings-card-title">${renderIcon('fullscreen', 'ico-sm')}<span>Display</span></div>
            <div class="settings-row">
              <div>
                <div class="settings-label">Fullscreen Mode</div>
                <div class="settings-sub">${fsSub}</div>
              </div>
              <button id="set-fullscreen-toggle" class="settings-toggle ${fsActive ? 'is-on' : ''}" type="button" aria-pressed="${fsActive}" ${fsSupported ? '' : 'disabled'}>${!fsSupported ? 'N/A' : fsActive ? 'ON' : 'OFF'}</button>
            </div>
          </div>

          <div class="settings-card">
            <div class="settings-card-title"><span id="set-audio-ico">${renderIcon(soundOn ? 'sound_on' : 'sound_off', 'ico-sm')}</span><span>Audio &amp; Volume</span></div>

            <div class="settings-row">
              <div>
                <div class="settings-label">Game Audio</div>
                <div class="settings-sub">Quickly mute or unmute all sound effects</div>
              </div>
              <button id="set-mute-toggle" class="settings-toggle ${soundOn ? 'is-on' : ''}" type="button" aria-pressed="${soundOn}">${soundOn ? 'ON' : 'OFF'}</button>
            </div>

            <div class="settings-row-stack">
              <div class="settings-row-head">
                <label class="settings-label" for="set-master-vol">Master Volume</label>
                <span id="set-master-val" class="settings-val">${s.masterVolume}%</span>
              </div>
              <input id="set-master-vol" class="settings-slider" type="range" min="0" max="100" step="5" value="${s.masterVolume}" ${s.muted ? 'disabled' : ''}>
            </div>

            <div class="settings-row-stack">
              <div class="settings-row-head">
                <label class="settings-label" for="set-music-vol">Music</label>
                <span id="set-music-val" class="settings-val">${s.musicVolume}%</span>
              </div>
              <input id="set-music-vol" class="settings-slider" type="range" min="0" max="100" step="5" value="${s.musicVolume}" ${s.muted ? 'disabled' : ''}>
            </div>

            <div class="settings-row-stack">
              <div class="settings-row-head">
                <label class="settings-label" for="set-sfx-vol">Battle SFX</label>
                <span id="set-sfx-val" class="settings-val">${s.sfxVolume}%</span>
              </div>
              <input id="set-sfx-vol" class="settings-slider" type="range" min="0" max="100" step="5" value="${s.sfxVolume}" ${s.muted ? 'disabled' : ''}>
            </div>

            <div class="settings-row-stack">
              <div class="settings-row-head">
                <label class="settings-label" for="set-alerts-vol">Alerts &amp; Stingers</label>
                <span id="set-alerts-val" class="settings-val">${s.alertsVolume}%</span>
              </div>
              <input id="set-alerts-vol" class="settings-slider" type="range" min="0" max="100" step="5" value="${s.alertsVolume}" ${s.muted ? 'disabled' : ''}>
            </div>

            <div class="settings-row-stack">
              <div class="settings-row-head">
                <label class="settings-label" for="set-ui-vol">UI Sounds</label>
                <span id="set-ui-val" class="settings-val">${s.uiVolume}%</span>
              </div>
              <input id="set-ui-vol" class="settings-slider" type="range" min="0" max="100" step="5" value="${s.uiVolume}" ${s.muted ? 'disabled' : ''}>
            </div>
          </div>

          <div class="settings-card">
            <div class="settings-card-title">${renderIcon('clock', 'ico-sm')}<span>Match Time Pop-ups</span></div>
            <div class="settings-row">
              <div>
                <div class="settings-label">Center Time Reminders</div>
                <div class="settings-sub">Show Overtime &amp; Tiebreaker pop-ups and the final 15-second countdown in the middle of the map</div>
              </div>
              <button id="set-time-popups-toggle" class="settings-toggle ${s.timePopups ? 'is-on' : ''}" type="button" aria-pressed="${s.timePopups}">${s.timePopups ? 'ON' : 'OFF'}</button>
            </div>
          </div>

          <div class="settings-card">
            <div class="settings-card-title">${renderIcon('settings', 'ico-sm')}<span>Privacy &amp; Analytics</span></div>
            <div class="settings-row">
              <div>
                <div class="settings-label">Anonymous Gameplay Stats</div>
                <div class="settings-sub">Share anonymous match and tutorial stats to help improve faction balance and new features</div>
              </div>
              <button id="set-analytics-toggle" class="settings-toggle ${s.analyticsEnabled !== false ? 'is-on' : ''}" type="button" aria-pressed="${s.analyticsEnabled !== false}">${s.analyticsEnabled !== false ? 'ON' : 'OFF'}</button>
            </div>
          </div>
        </div>
      `;

      body.querySelector('#set-mute-toggle')?.addEventListener('click', () => {
        const nextMuted = !this._settings.muted;
        this._updateSetting({ muted: nextMuted });
        if (!nextMuted) this.callbacks.onUiSound?.('click');
      });

      const bindSlider = (sel, key, previewBus, previewSound) => {
        const input = body.querySelector(sel);
        if (!input) return;
        input.addEventListener('input', () => {
          const val = Math.max(0, Math.min(100, Math.round(Number(input.value) || 0)));
          const patch = { [key]: val };
          if (key === 'masterVolume' && val > 0 && this._settings.muted) {
            patch.muted = false;
          }
          this._updateSetting(patch);
        });
        input.addEventListener('change', () => {
          if (!this._settings.muted && previewSound) {
            if (typeof this.callbacks.onAudioPreview === 'function') {
              this.callbacks.onAudioPreview(previewBus, previewSound);
            } else {
              this.callbacks.onUiSound?.(previewSound);
            }
          }
        });
      };

      bindSlider('#set-master-vol', 'masterVolume', 'sfx', 'confirm');
      bindSlider('#set-music-vol', 'musicVolume', null, null);
      bindSlider('#set-sfx-vol', 'sfxVolume', 'sfx', 'laser');
      bindSlider('#set-alerts-vol', 'alertsVolume', 'alerts', 'upgrade_complete');
      bindSlider('#set-ui-vol', 'uiVolume', 'ui', 'click');

      body.querySelector('#set-fullscreen-toggle')?.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this._toggleFullscreen();
      });

      body.querySelector('#set-time-popups-toggle')?.addEventListener('click', () => {
        this._updateSetting({ timePopups: !this._settings.timePopups });
        this.callbacks.onUiSound?.('click');
      });

      body.querySelector('#set-analytics-toggle')?.addEventListener('click', () => {
        this._updateSetting({ analyticsEnabled: this._settings.analyticsEnabled === false });
        this.callbacks.onUiSound?.('click');
      });
      return;
    }

    if (this._guideTab === 'howto') {
      body.innerHTML = `
        <div class="guide-box">
          <h4>${renderIcon('trophy', 'ico-sm')} 5-Minute Victory Rules</h4>
          <ul>
            <li><b>0:00 – 3:30 Regulation:</b> Harvest Minerals &amp; Gas, expand to high-yield flank <b>Gold Minerals</b>, and capture the center <b>Watchtower</b> for wide vision &amp; bonus Energy!</li>
            <li><b>3:30 – 6:00 2X Overtime:</b> Double resource &amp; Energy speed — Sudden Death with a live countdown to Tiebreaker!</li>
            <li><b>6:00+ Tiebreaker:</b> Main bases lose HP fast until one falls. Destroy all enemy Main Bases to win!</li>
            <li><b>Fog of War:</b> Scout hidden areas with units, hold the Watchtower, or cast your faction's vision Commander Power.</li>
          </ul>
        </div>
        <div class="guide-box">
          <h4>${renderIcon('tab_army', 'ico-sm')} Controls &amp; Tactical Micro</h4>
          <ul>
            <li><b>BASE &amp; BUILD:</b> Tap or drag building cards directly onto the map to build. Tap any friendly building on the map to train units, research tech, set its <b>Rally / Warp Point</b>, or <b>Salvage</b> for a 75% refund.</li>
            <li><b>ARMY &amp; Lasso:</b> Tap troop cards (or <b>ALL ARMY</b>) to multi-select, <b>double-tap</b> a troop card to isolate that unit type, or <b>drag a lasso box</b> on the map to grab a custom squad!</li>
            <li><b>Orders &amp; Abilities:</b> Pick <b>All / 1 Scout / 50% Split / Sq A-B</b> and <b>A-Move / Move / Hold</b>, then tap the map. Tap orange <b>Unit Ability</b> chips in the Army bar to fire unit powers!</li>
            <li><b>Gas &amp; HUD Tips:</b> Completed Gas Extractors auto-assign 2 workers (tap one with workers selected to add more). Hold (1s) any top HUD icon, building, or troop button for quick stats.</li>
            <li><b>Armor &amp; Penetration:</b> Armor cuts HP damage by <b>Armor / (100 + Armor)</b> (every +1 Armor adds +1% effective HP, equally fair to fast &amp; slow attackers). <b>Armor Pen</b> ignores a % of target Armor.</li>
          </ul>
        </div>
        <div class="guide-box">
          <h4>${renderIcon('vanguard', 'ico-sm')} Faction Signatures</h4>
          <ul>
            <li><b>Vanguard Mechs:</b> <b>Capacity Vaults</b> auto-lower for friendly ground units and block enemies. Medics heal bio troops, Mecha Tanks fire long-range AoE artillery in Siege Mode, and <b>Mega Worker Drop</b> super-mines minerals.</li>
            <li><b>Verdant Mutants:</b> Heart-Trees &amp; Amber Lanterns spread <b>Bio-Roots</b> (+22% speed &amp; passive HP regen). <b>Thorn-Hounds</b> spawn in twins (×2), Canopy-Bats bounce razor leaves, and <b>Wild Overgrowth</b> supercharges your entire army.</li>
            <li><b>Lotus Monks:</b> Every unit &amp; building has regenerating <b>Chi Shields</b> (recharges out of combat). Monasteries &amp; Spirit Shrines project a <b>Magenta Warp Field</b> — tap <b>Set Warp</b> on a Dojo, Hall, or Pagoda inside that aura to spawn monks directly at the frontline!</li>
          </ul>
        </div>
      `;
      return;
    }

    const faction = FACTIONS[this._guideTab];
    if (!faction) return;

    const formatTargeting = (atk) => {
      if (!atk) return null;
      if (atk.canTargetGround && atk.canTargetAir) return 'Ground & Air';
      if (atk.canTargetAir) return 'Air Only';
      if (atk.canTargetGround) return 'Ground Only';
      return null;
    };

    const formatArmorHtml = (armor) => {
      const val = Number(armor) || 0;
      if (val <= 0) return '0';
      const dr = Math.round((1 - 100 / (100 + val)) * 100);
      return `${val} <span class="guide-armor-dr">(${dr}% DMG Red)</span>`;
    };

    const formatHealthHtml = (hp, shield) =>
      shield > 0
        ? `${hp} <span class="guide-stat-shd">+ ${shield} Shd</span>`
        : `${hp}`;

    const formatDpsNum = (atk) => {
      if (!atk || !atk.damage || !atk.cooldown) return null;
      const base = atk.damage / atk.cooldown;
      return Number.isInteger(base) ? `${base}` : base.toFixed(1);
    };

    const renderCombatBand = (atk, { label = 'ATTACK', variant = 'is-attack' } = {}) => {
      if (!atk) return '';
      const dps = formatDpsNum(atk);
      const tgt = formatTargeting(atk);
      const rng = atk.range <= 32 ? 'Melee' : `Rng ${atk.range}`;
      const mods = [];
      if (atk.armorPen > 0) {
        mods.push(`<span class="guide-mod-item">${Math.round(atk.armorPen * 100)}% Armor Pen</span>`);
      }
      if (atk.buildingDamageMultiplier > 1) {
        mods.push(
          `<span class="guide-mod-item">+${Math.round((atk.buildingDamageMultiplier - 1) * 100)}% vs Bldgs</span>`
        );
      }
      if (atk.splashRadius > 0) {
        mods.push('<span class="guide-mod-item is-special">AoE Splash</span>');
      }
      if (atk.bounceCount > 0) {
        mods.push(`<span class="guide-mod-item is-special">${atk.bounceCount + 1}-Hit Bounce</span>`);
      }

      return `
        <div class="guide-combat-band ${variant}">
          <div class="guide-combat-main">
            <span class="guide-combat-dps">
              <span class="guide-combat-tag">${escapeHtml(label)}</span>
              <span>${dps ? `${dps} DPS` : '—'}</span>
            </span>
            <span class="guide-combat-meta">
              ${tgt ? `<span class="guide-tgt-pill">${escapeHtml(tgt)}</span>` : ''}
              <span class="guide-rng-text">${escapeHtml(rng)}</span>
            </span>
          </div>
          ${mods.length ? `<div class="guide-combat-mods">${mods.join('')}</div>` : ''}
        </div>
      `;
    };

    const bHtml = Object.values(faction.buildings)
      .map((b) => {
        const footItems = [
          `<span class="guide-foot-item"><span class="guide-foot-k">Build</span> ${b.buildTime}s</span>`,
        ];
        if (b.supplyProvided > 0) {
          footItems.push(
            `<span class="guide-foot-item is-highlight">+${b.supplyProvided} Capacity</span>`
          );
        }
        if (b.requires?.length) {
          const reqNames = b.requires.map((r) => faction.buildings[r]?.name || r).join(', ');
          footItems.push(
            `<span class="guide-foot-item is-req"><span class="guide-foot-k">Req</span> ${escapeHtml(reqNames)}</span>`
          );
        }

        const extraLines = [];
        if (b.trains?.length) {
          extraLines.push(
            `<div class="guide-entry-extra"><span class="guide-foot-k">Trains</span> ${escapeHtml(b.trains.map((id) => faction.units[id]?.name || id).join(', '))}</div>`
          );
        }
        if (b.researches?.length) {
          extraLines.push(
            `<div class="guide-entry-extra"><span class="guide-foot-k">Tech</span> ${escapeHtml(b.researches.map((id) => faction.upgrades[id]?.name || id).join(', '))}</div>`
          );
        }

        const atkHtml = b.attack ? renderCombatBand(b.attack, { label: 'DEFENSE', variant: 'is-attack' }) : '';

        return `
          <div class="guide-entry guide-entry-building">
            <div class="guide-entry-head">
              <span class="guide-entry-name">${renderIcon(b.icon, 'ico-sm')} <span>${escapeHtml(b.name)}</span> <span class="guide-dim">(${b.tileW}×${b.tileH})</span></span>
              <span class="guide-entry-cost">${renderCostHtml(b.mineralCost, b.gasCost || 0)}</span>
            </div>
            <div class="guide-entry-meta-line">
              <span class="guide-entry-role">${escapeHtml(b.role)}</span>
            </div>
            <div class="guide-stat-row">
              <div class="guide-stat-cell is-hp">
                <span class="guide-stat-label">HEALTH</span>
                <span class="guide-stat-val">${formatHealthHtml(b.hp, b.shield)}</span>
              </div>
              <div class="guide-stat-cell is-armor">
                <span class="guide-stat-label">ARMOR</span>
                <span class="guide-stat-val">${formatArmorHtml(b.armor)}</span>
              </div>
            </div>
            ${atkHtml}
            <div class="guide-foot-stats">${footItems.join('')}</div>
            ${extraLines.join('')}
          </div>
        `;
      })
      .join('');

    const uHtml = Object.values(faction.units)
      .map((u) => {
        const traits = [u.isFlying ? 'Air' : 'Ground'];
        if (u.isArmored) traits.push('Armored');
        if (u.isBiological) traits.push('Bio');

        let combatHtml = '';
        if (u.isHealer && u.heal) {
          combatHtml = `
            <div class="guide-combat-band is-util">
              <div class="guide-combat-main">
                <span class="guide-combat-dps">
                  <span class="guide-combat-tag">HEAL</span>
                  <span>${u.heal.rate} HP/s</span>
                </span>
                <span class="guide-combat-meta">
                  <span class="guide-tgt-pill">Bio Allies</span>
                  <span class="guide-rng-text">Rng ${u.heal.range}</span>
                </span>
              </div>
            </div>
          `;
        } else if (u.attack) {
          combatHtml += renderCombatBand(u.attack, { label: 'ATTACK', variant: 'is-attack' });
          if (u.siegeAttack) {
            combatHtml += renderCombatBand(u.siegeAttack, { label: 'SIEGE', variant: 'is-siege' });
          }
        } else if (u.isWorker) {
          combatHtml = `
            <div class="guide-combat-band is-worker">
              <div class="guide-combat-main">
                <span class="guide-combat-dps">
                  <span class="guide-combat-tag">ROLE</span>
                  <span>Harvester &amp; Builder</span>
                </span>
              </div>
            </div>
          `;
        }

        const footItems = [
          `<span class="guide-foot-item"><span class="guide-foot-k">Speed</span> ${u.moveSpeed}</span>`,
          `<span class="guide-foot-item"><span class="guide-foot-k">Train</span> ${u.buildTime}s</span>`,
        ];
        if (u.spawnCount > 1) {
          footItems.push(`<span class="guide-foot-item is-highlight">Spawns ×${u.spawnCount}</span>`);
        }

        const twinBadge = u.spawnCount > 1 ? ` <span class="guide-twin-badge">×${u.spawnCount}</span>` : '';
        const abHtml = u.ability
          ? `<div class="guide-entry-ability">${renderIcon(u.ability.icon, 'ico-xs')} <span><b>${escapeHtml(u.ability.name)}</b>${u.ability.cooldown ? ` <span class="guide-ab-cd">(${u.ability.cooldown}s CD)</span>` : ''}: ${escapeHtml(u.ability.description)}</span></div>`
          : '';

        return `
          <div class="guide-entry guide-entry-unit">
            <div class="guide-entry-head">
              <span class="guide-entry-name">${renderIcon(u.icon, 'ico-sm')} <span>${escapeHtml(u.name)}</span>${twinBadge}</span>
              <span class="guide-entry-cost">${renderCostHtml(u.mineralCost, u.gasCost || 0)} · <span class="cost-item">${renderIcon('supply', 'ico-sm')}<span>${u.supplyCost}</span></span></span>
            </div>
            <div class="guide-entry-meta-line">
              <span class="guide-entry-role">${escapeHtml(u.role)}</span>
              <span class="guide-entry-tags">${escapeHtml(traits.join(' · '))}</span>
            </div>
            <div class="guide-stat-row">
              <div class="guide-stat-cell is-hp">
                <span class="guide-stat-label">HEALTH</span>
                <span class="guide-stat-val">${formatHealthHtml(u.hp, u.shield)}</span>
              </div>
              <div class="guide-stat-cell is-armor">
                <span class="guide-stat-label">ARMOR</span>
                <span class="guide-stat-val">${formatArmorHtml(u.armor)}</span>
              </div>
            </div>
            ${combatHtml}
            <div class="guide-foot-stats">${footItems.join('')}</div>
            ${abHtml}
          </div>
        `;
      })
      .join('');

    const upHtml = Object.values(faction.upgrades)
      .map(
        (up) => `
          <div class="guide-entry">
            <div class="guide-entry-head">
              <span class="guide-entry-name">${renderIcon(up.icon, 'ico-sm')} ${escapeHtml(up.name)}</span>
              <span class="guide-entry-cost">${renderCostHtml(up.mineralCost, up.gasCost || 0)} · <span class="guide-dim">${up.researchTime}s</span></span>
            </div>
            <div class="guide-entry-sub">${escapeHtml(up.description)}</div>
          </div>
        `
      )
      .join('');

    const cmdHtml = Object.values(faction.commandAbilities || {})
      .map(
        (ab) => `
          <div class="guide-entry">
            <div class="guide-entry-head">
              <span class="guide-entry-name">${renderIcon(ab.icon, 'ico-sm')} ${escapeHtml(ab.name)}</span>
              <span class="guide-entry-cost"><span class="cost-item">${renderIcon('energy', 'ico-sm')}<span>${ab.energyCost}</span></span> · <span class="guide-dim">${ab.cooldown}s CD</span></span>
            </div>
            <div class="guide-entry-sub">${escapeHtml(ab.description)}</div>
          </div>
        `
      )
      .join('');

    body.innerHTML = `
      <div class="guide-box">
        <h4>${renderIcon('tab_army', 'ico-sm')} Units (${escapeHtml(faction.name)})</h4>
        <div class="guide-list">${uHtml}</div>
      </div>
      <div class="guide-box">
        <h4>${renderIcon('tab_base', 'ico-sm')} Structures</h4>
        <div class="guide-list">${bHtml}</div>
      </div>
      <div class="guide-box">
        <h4>${renderIcon('cat_science', 'ico-sm')} Tech Upgrades</h4>
        <div class="guide-list">${upHtml}</div>
      </div>
      <div class="guide-box">
        <h4>${renderIcon('energy', 'ico-sm')} Commander Powers</h4>
        <div class="guide-list">${cmdHtml}</div>
      </div>
    `;
  }

  setAiMatchInfo(info) {
    this._aiMatchInfo = info || null;
  }

  // ==================== TESTING GAME SETTINGS MODAL ====================
  _setTestDockContracted(contracted) {
    this._el.testSettingsDock?.classList.toggle('is-contracted', Boolean(contracted));
  }

  openTestSettingsModal() {
    this.closeGuideModal();
    this.hideHudInfo();
    this.cancelTransientModes();
    this._setTestDockContracted(true);
    this._el.testSettingsModal?.classList.remove('hidden');
  }

  closeTestSettingsModal() {
    this._el.testSettingsModal?.classList.add('hidden');
    this._setTestDockContracted(true);
  }

  resetForTeamSwitch() {
    this.hideHudInfo();
    this.cancelTransientModes();
    this.uiState.selectedBuildingId = null;
    this.uiState.baseSubMode = 'construct';
    this.uiState.buildFilter = 'all';
    this._syncBuildFilterButtons();
    this.uiState.allArmyMode = false;
    this.uiState.selectedUnitTypes.clear();
    this.uiState.lassoUnitIds = null;
    this.uiState.subsetMode = 'all';
    this.uiState.selectedUnitIds.clear();
    this.uiState.hasSelectedArmy = false;
    this._userDeselectedArmy = false;

    this._lastBaseSig = '';
    this._constructLayoutSig = '';
    this._constructCardRefs.clear();
    this._inspectorLayoutSig = '';
    this._inspectorRefs = null;
    this._lastArmyCardsSig = '';
    this._armyLayoutSig = '';
    this._armyCardRefs.clear();
    this._armyAllTargetTypes = [];
    this._unitAbilityBtnRefs.clear();
    this._abilityLayoutSig = null;
    this._lastAbilitySig = '';
    if (this._el.unitAbilitiesGroup) this._el.unitAbilitiesGroup.innerHTML = '';
    if (this._el.armyRow2) this._el.armyRow2.innerHTML = '';
    if (this._el.baseContent) this._el.baseContent.innerHTML = '';
    this._lastTroopCardTap = null;
    this._syncArmyRow1Buttons();
    this._el.btnIdleWorkers?.classList.add('hidden');
  }

  setTestSettingsState(state) {
    const el = this._el;
    if (!state || !state.enabled) {
      el.testSettingsDock?.classList.add('hidden');
      this._setTestDockContracted(true);
      this.closeTestSettingsModal();
      return;
    }

    const wasHidden = el.testSettingsDock?.classList.contains('hidden');
    const viewerTeam = state.viewerTeam === 1 ? 1 : 0;
    const isBot = state.opponentMode === 'bot';
    const fogEnabled = state.fogEnabled !== false;
    const instantBuild = Boolean(state.instantBuild);
    const zeroCost = Boolean(state.zeroCost);
    this._testFogEnabled = fogEnabled;
    this._testInstantBuild = instantBuild;
    this._testZeroCost = zeroCost;
    const f0 = getFaction(state.team0Faction || 'vanguard');
    const f1 = getFaction(state.team1Faction || 'swarm');

    el.testSettingsDock?.classList.remove('hidden');
    el.testSettingsDock?.classList.toggle('is-enemy-side', viewerTeam === 1);
    if (wasHidden) {
      this._setTestDockContracted(true);
    }
    if (el.testSettingsSideBadge) {
      el.testSettingsSideBadge.textContent = `${viewerTeam === 1 ? 'Enemy' : 'Player'} · ${isBot ? 'Bot' : 'Static'}`;
    }

    el.btnTestSide0?.classList.toggle('active', viewerTeam === 0);
    el.btnTestSide1?.classList.toggle('active', viewerTeam === 1);
    if (el.testSide0Ico && f0) el.testSide0Ico.innerHTML = renderIcon(f0.id, 'ico-sm');
    if (el.testSide0Sub && f0) el.testSide0Sub.textContent = f0.name;
    if (el.testSide1Ico && f1) el.testSide1Ico.innerHTML = renderIcon(f1.id, 'ico-sm');
    if (el.testSide1Sub && f1) el.testSide1Sub.textContent = f1.name;

    el.btnTestOppStatic?.classList.toggle('active', !isBot);
    el.btnTestOppBot?.classList.toggle('active', isBot);
    el.testBotOptions?.classList.toggle('hidden', !isBot);

    el.testBotDiffPills?.querySelectorAll('[data-test-diff]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.testDiff === (state.botDifficulty || 'veteran'));
    });
    el.testBotStylePills?.querySelectorAll('[data-test-style]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.testStyle === (state.botPersonality || 'random'));
    });

    if (el.setTestFogToggle) {
      el.setTestFogToggle.classList.toggle('is-on', fogEnabled);
      el.setTestFogToggle.setAttribute('aria-pressed', String(fogEnabled));
      el.setTestFogToggle.textContent = fogEnabled ? 'ON' : 'OFF';
    }
    if (el.setTestInstantBuildToggle) {
      el.setTestInstantBuildToggle.classList.toggle('is-on', instantBuild);
      el.setTestInstantBuildToggle.setAttribute('aria-pressed', String(instantBuild));
      el.setTestInstantBuildToggle.textContent = instantBuild ? 'ON' : 'OFF';
    }
    if (el.setTestZeroCostToggle) {
      el.setTestZeroCostToggle.classList.toggle('is-on', zeroCost);
      el.setTestZeroCostToggle.setAttribute('aria-pressed', String(zeroCost));
      el.setTestZeroCostToggle.textContent = zeroCost ? 'ON' : 'OFF';
    }
  }

  // ==================== POST-MATCH SCOREBOARD ====================
  showPostMatch(snapshot) {
    const el = this._el;
    const viewerTeam = snapshot.viewerTeam === 1 ? 1 : 0;
    const won = snapshot.winnerTeam === viewerTeam;
    const endStats = snapshot.endStats;

    if (el.postmatchBanner) {
      el.postmatchBanner.innerHTML = won
        ? `${renderIcon('trophy', 'ico-lg')}<span>VICTORY!</span>`
        : `${renderIcon('defeat', 'ico-lg')}<span>DEFEAT!</span>`;
      el.postmatchBanner.classList.toggle('victory', won);
      el.postmatchBanner.classList.toggle('defeat', !won);
    }

    const reasonMap = {
      elimination: 'HQ ELIMINATION',
      sudden_death: 'OVERTIME SUDDEN DEATH',
      tiebreaker: 'TIEBREAKER',
      surrender: 'SURRENDER',
      disconnect: 'OPPONENT DISCONNECTED',
    };
    const reasonText = reasonMap[snapshot.winReason] || String(snapshot.winReason || 'MATCH ENDED').toUpperCase();
    const durStr = formatClock(endStats?.duration ?? snapshot.time ?? 0);
    if (el.postmatchReason) {
      const aiSuffix = this._aiMatchInfo
        ? ` · vs ${this._aiMatchInfo.difficultyLabel} (${this._aiMatchInfo.personalityLabel})`
        : '';
      el.postmatchReason.textContent = `${reasonText} · ${durStr}${aiSuffix}`;
    }

    // SVG Army Value timeline chart
    this._renderArmyChart(endStats?.armyValueHistory || [], viewerTeam);

    // Stats comparison
    if (el.postmatchStats) {
      const myStats = endStats?.teams?.[viewerTeam] || snapshot.teamState?.stats || {};
      const enStats = endStats?.teams?.[1 - viewerTeam] || {};
      const rows = [
        [`${renderIcon('minerals', 'ico-sm')}<span>Minerals</span>`, Math.round(Number(myStats.mineralsHarvested) || 0), Math.round(Number(enStats.mineralsHarvested) || 0)],
        [`${renderIcon('gas', 'ico-sm')}<span>Gas</span>`, Math.round(Number(myStats.gasHarvested) || 0), Math.round(Number(enStats.gasHarvested) || 0)],
        [`${renderIcon('barracks', 'ico-sm')}<span>Trained</span>`, Math.round(Number(myStats.unitsTrained) || 0), Math.round(Number(enStats.unitsTrained) || 0)],
        [`${renderIcon('skull', 'ico-sm')}<span>Lost</span>`, Math.round(Number(myStats.unitsLost) || 0), Math.round(Number(enStats.unitsLost) || 0)],
        [`${renderIcon('tab_base', 'ico-sm')}<span>Built</span>`, Math.round(Number(myStats.buildingsBuilt) || 0), Math.round(Number(enStats.buildingsBuilt) || 0)],
        [`${renderIcon('yamato', 'ico-sm')}<span>Damage</span>`, Math.round(Number(myStats.damageDealt) || 0), Math.round(Number(enStats.damageDealt) || 0)],
      ];
      el.postmatchStats.innerHTML = rows
        .map(
          ([label, you, opp]) =>
            `<div class="stat-row"><span>${label}</span><span>${you} vs ${opp}</span></div>`
        )
        .join('');
    }

    if (el.postmatchMpNote) {
      el.postmatchMpNote.classList.add('hidden');
      el.postmatchMpNote.textContent = '';
    }
    if (el.btnRematch) {
      el.btnRematch.disabled = false;
      el.btnRematch.innerHTML = `${renderIcon('rematch', 'ico-sm')}<span>REMATCH</span>`;
    }

    el.postmatchModal?.classList.remove('hidden');
  }

  setPostMatchMpStatus(text, disableRematch = false) {
    if (this._el.postmatchMpNote) {
      this._el.postmatchMpNote.textContent = text;
      this._el.postmatchMpNote.classList.remove('hidden');
    }
    if (this._el.btnRematch) {
      this._el.btnRematch.disabled = disableRematch;
    }
  }

  hidePostMatch() {
    this._el.postmatchModal?.classList.add('hidden');
  }

  _renderArmyChart(history, viewerTeam) {
    const svg = this._el.postmatchChart;
    if (!svg) return;
    const W = 320;
    const H = 110;
    const padX = 10;
    const padY = 10;
    const plotW = W - padX * 2;
    const plotH = H - padY * 2;

    if (!history || history.length === 0) {
      svg.innerHTML = `<text x="160" y="60" text-anchor="middle" font-size="12" font-weight="600" fill="#64748b">No army history recorded</text>`;
      return;
    }

    const maxVal = Math.max(
      100,
      ...history.map((p) => Math.max(p.team0 || 0, p.team1 || 0))
    );
    const maxT = Math.max(1, history[history.length - 1].t || 1);

    const buildPath = (key) =>
      history
        .map((pt, i) => {
          const x = padX + ((pt.t || 0) / maxT) * plotW;
          const y = padY + plotH - ((pt[key] || 0) / maxVal) * plotH;
          return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');

    const youKey = viewerTeam === 1 ? 'team1' : 'team0';
    const oppKey = viewerTeam === 1 ? 'team0' : 'team1';
    const youPath = buildPath(youKey);
    const oppPath = buildPath(oppKey);

    svg.innerHTML = `
      <line x1="${padX}" y1="${padY + plotH * 0.5}" x2="${W - padX}" y2="${padY + plotH * 0.5}" stroke="#e2e8f0" stroke-width="1.5" stroke-dasharray="4 4"/>
      <line x1="${padX}" y1="${padY + plotH}" x2="${W - padX}" y2="${padY + plotH}" stroke="#14111f" stroke-width="2"/>
      <path d="${oppPath}" fill="none" stroke="#a855f7" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="${youPath}" fill="none" stroke="#38bdf8" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    `;
  }
}
