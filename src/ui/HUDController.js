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
import { getTutorialPart, TUTORIAL_PARTS } from './TutorialController.js';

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

export function getConstructOrderForFaction(faction) {
  if (!faction || !faction.buildings) return [];
  const preferredByFaction = {
    vanguard: ['depot', 'refinery', 'barracks', 'techlab', 'factory', 'starport', 'turret', 'cc'],
    swarm: ['biopod', 'extractor', 'pool', 'evo', 'warren', 'hydraden', 'spire', 'spore', 'hatchery'],
    lotus: ['shrine', 'chiwell', 'sanctum', 'meditation', 'astralhall', 'pagoda', 'obelisk', 'monastery'],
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

export class HUDController {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;

    this.lobbyConfig = {
      mode: 'ai', // 'ai' | 'mp' | 'tutorial' | 'test'
      playerFaction: 'vanguard',
      aiFaction: 'swarm',
      difficulty: 'veteran',
      mapId: 'twin_bridges',
      tutorialPartId: 'part1_building',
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
    this._lastToastTime = 0;
    this._toastTimer = null;
    this._lastShownAlertKey = null;
    this._endShown = false;
    this._mpWaiting = false;
    this._userDeselectedArmy = false;
    this._activeHudInfoKey = null;
    this._hudInfoTimer = null;
    this._completedTutParts = this._loadCompletedTutParts();
    this._cardDrag = null;
    this._suppressCardClickUntil = 0;
    this._guideTab = 'howto';
    this._isInMatchGuide = false;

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
      btnLobbySound: id('btn-lobby-sound'),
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
      playerFactionCards: id('player-faction-cards'),
      aiOptionsWrap: id('ai-options-wrap'),
      aiOpponentRow: id('ai-opponent-row'),
      aiFactionPills: id('ai-faction-pills'),
      aiDiffRow: id('ai-diff-row'),
      aiDiffPills: id('ai-diff-pills'),
      testModeNote: id('test-mode-note'),
      tutorialModeNote: id('tutorial-mode-note'),
      tutorialPartList: id('tutorial-part-list'),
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
      btnPower1: id('btn-power-1'),
      hudClock: id('hud-clock'),
      btnHudMute: id('btn-hud-mute'),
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
      btnTutorialNext: id('btn-tutorial-next'),
      btnTutorialSkip: id('btn-tutorial-skip'),
      btnTutorialClose: id('btn-tutorial-close'),

      // Canvas overlays
      tutorialMapTag: id('tutorial-map-tag'),
      tutorialMapLabel: id('tutorial-map-label'),
      arenaPromptChip: id('arena-prompt-chip'),
      arenaPromptText: id('arena-prompt-text'),
      btnPromptCancel: id('btn-prompt-cancel'),
      placementConfirmBar: id('placement-confirm-bar'),
      placementStatusLabel: id('placement-status-label'),
      btnPlaceCancel: id('btn-place-cancel'),
      btnPlaceConfirm: id('btn-place-confirm'),
      deckDragCancelWrap: id('deck-drag-cancel-wrap'),
      deckDragCancel: id('deck-drag-cancel'),
      deckDragCancelSub: id('deck-drag-cancel-sub'),
      arenaAlertToast: id('arena-alert-toast'),

      // Bottom command deck
      tabBase: id('tab-base'),
      tabArmy: id('tab-army'),
      armyTabCount: id('army-tab-count'),
      panelBase: id('panel-base'),
      panelArmy: id('panel-army'),
      buildFilterBar: id('build-filter-bar'),
      baseContent: id('base-content'),
      armyRow1: id('army-row-1'),
      armyRow2: id('army-row-2'),
      btnArmyDeselect: id('btn-army-deselect'),
      armyDeselectCnt: id('army-deselect-cnt'),
      btnBindSquad: id('btn-bind-squad'),
      unitAbilitiesGroup: id('unit-abilities-group'),

      // Guide / Pause modal
      guideModal: id('guide-modal'),
      guideModalTitle: id('guide-modal-title'),
      guideVersionBadge: id('guide-version-badge'),
      btnCloseGuide: id('btn-close-guide'),
      inmatchPauseBar: id('inmatch-pause-bar'),
      btnPauseResume: id('btn-pause-resume'),
      btnPauseMute: id('btn-pause-mute'),
      btnPauseQuit: id('btn-pause-quit'),
      guideBody: id('guide-body'),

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
    };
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
      this.lobbyConfig.mode = 'ai';
      this._syncLobbyUI();
    });
    el.btnModeMp?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.lobbyConfig.mode = 'mp';
      this._syncLobbyUI();
    });
    el.btnModeTutorial?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.lobbyConfig.mode = 'tutorial';
      this._syncLobbyUI();
    });
    el.btnModeTest?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.lobbyConfig.mode = 'test';
      this._syncLobbyUI();
    });

    // Sound buttons
    el.btnLobbySound?.addEventListener('click', () => this.callbacks.onToggleMute?.());
    el.btnHudMute?.addEventListener('click', () => this.callbacks.onToggleMute?.());
    el.btnPauseMute?.addEventListener('click', () => this.callbacks.onToggleMute?.());

    // Faction cards
    el.playerFactionCards?.querySelectorAll('[data-faction]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.lobbyConfig.playerFaction = btn.dataset.faction;
        this._syncLobbyUI();
      });
    });

    // AI faction & difficulty
    el.aiFactionPills?.querySelectorAll('[data-ai-faction]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.lobbyConfig.aiFaction = btn.dataset.aiFaction;
        this._syncLobbyUI();
      });
    });
    el.aiDiffPills?.querySelectorAll('[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.lobbyConfig.difficulty = btn.dataset.diff;
        this._syncLobbyUI();
      });
    });

    // Arena cards
    el.arenaCards?.querySelectorAll('[data-map]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.lobbyConfig.mapId = btn.dataset.map;
        this._syncLobbyUI();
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

    el.btnTutorialNext?.addEventListener('click', () => this.callbacks.onTutorialNextPart?.());
    el.btnTutorialSkip?.addEventListener('click', () => this.callbacks.onTutorialSkip?.());
    el.btnTutorialClose?.addEventListener('click', () => this.callbacks.onTutorialClose?.());
    el.btnOpenGuide?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.openGuideModal(false);
    });

    // In-match Top HUD
    el.topHud?.querySelectorAll('[data-hud-info]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.toggleHudInfo(btn.dataset.hudInfo);
      });
    });
    el.btnHudInfoClose?.addEventListener('click', () => this.hideHudInfo());
    document.getElementById('battle-canvas')?.addEventListener(
      'pointerdown',
      () => this.hideHudInfo(),
      { passive: true }
    );
    el.btnPower0?.addEventListener('click', () => this._onCommanderPowerClick(0));
    el.btnPower1?.addEventListener('click', () => this._onCommanderPowerClick(1));
    el.btnHudPause?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.openGuideModal(true);
    });

    // Prompt cancel & Placement confirm/cancel
    el.btnPromptCancel?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('cancel');
      this.cancelTransientModes();
    });
    el.btnPlaceCancel?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('cancel');
      this.cancelTransientModes();
    });
    el.deckDragCancel?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('cancel');
      this.cancelTransientModes();
    });
    el.btnPlaceConfirm?.addEventListener('click', () => {
      const pm = this.uiState.placementMode;
      if (!pm || pm.tileX == null || pm.tileY == null || !pm.valid) return;
      this.callbacks.onConfirmPlacement?.(pm.buildingTypeId, pm.tileX, pm.tileY);
    });

    // Bottom Command Deck Tabs
    el.tabBase?.addEventListener('click', () => this.openConstructMenu());
    el.tabArmy?.addEventListener('click', () => this.setActiveTab('army'));

    // Build Category Filter Bar
    el.buildFilterBar?.querySelectorAll('[data-build-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this.uiState.buildFilter = btn.dataset.buildFilter || 'all';
        this._syncBuildFilterButtons();
        this._constructLayoutSig = '';
        this._lastBaseSig = '';
        if (this._latestSnapshot) {
          this._updateBasePanel(this._latestSnapshot);
        }
      });
    });

    // Smooth vertical wheel -> horizontal card strip scrolling on desktop browsers
    el.baseContent?.addEventListener(
      'wheel',
      (e) => {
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
      const deckRect = document.getElementById('command-deck')?.getBoundingClientRect?.();

      if (!d.dragging) {
        if (
          Math.abs(dx) > 12 &&
          Math.abs(dx) > Math.abs(dy) * 1.15 &&
          (!deckRect || e.clientY >= deckRect.top)
        ) {
          this._cardDrag = null;
          return;
        }
        const pulledUp = dy < -12 && Math.abs(dy) >= Math.abs(dx) * 0.85;
        const leftDeck = Boolean(deckRect && e.clientY < deckRect.top);
        if (!pulledUp && !leftDeck) return;

        if (d.card.dataset.canAfford !== '1') {
          this.callbacks.onUiSound?.('error');
          this.showToastHtml(
            `Need ${renderCostHtml(d.def.mineralCost, d.def.gasCost || 0)}`
          );
          this._cardDrag = null;
          return;
        }
        d.dragging = true;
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
      this._cardDrag = null;
    };

    window.addEventListener('pointermove', onCardDragMove, { passive: false });
    window.addEventListener('pointerup', (e) => onCardDragEnd(e, false));
    window.addEventListener('pointercancel', (e) => onCardDragEnd(e, true));

    // Army Row 1: Subsets, Orders, Bind, Unit Ability & Big Deselect
    el.btnArmyDeselect?.addEventListener('click', () => this.deselectArmy());

    el.armyRow1?.querySelectorAll('[data-subset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this._userDeselectedArmy = false;
        const prevSubset = this.uiState.subsetMode;
        const nextSubset = btn.dataset.subset;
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
        this.uiState.orderMode = order;
        this._syncArmyRow1Buttons();
      });
    });

    el.btnBindSquad?.addEventListener('click', () => {
      this._syncArmySelectionState();
      const ids = Array.from(this.uiState.selectedUnitIds);
      if (ids.length === 0) {
        this.showToast('Select troop cards first!');
        this.callbacks.onUiSound?.('error');
        return;
      }
      const targetSquad = this.uiState.bindNextSquad || 'A';
      this.callbacks.onSendCommand?.({
        type: 'assign_squad',
        unitIds: ids,
        squadName: targetSquad,
      });
      this.callbacks.onUiSound?.('confirm');
      this.showToast(`Bound ${ids.length} units → Squad ${targetSquad}!`);
      this.uiState.bindNextSquad = targetSquad === 'A' ? 'B' : 'A';
      if (el.btnBindSquad) {
        el.btnBindSquad.textContent = `Set → ${this.uiState.bindNextSquad}`;
      }
    });

    // Guide Modal
    el.btnCloseGuide?.addEventListener('click', () => this.closeGuideModal());
    el.btnPauseResume?.addEventListener('click', () => this.closeGuideModal());
    el.btnPauseQuit?.addEventListener('click', () => {
      this.closeGuideModal();
      this.callbacks.onQuitToLobby?.();
    });
    el.guideModal?.querySelectorAll('[data-gtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this._guideTab = btn.dataset.gtab;
        this._renderGuideModalBody();
      });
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
    el.aiOptionsWrap?.classList.toggle('hidden', isMp);
    el.aiOpponentRow?.classList.toggle('hidden', isTut);
    el.aiDiffRow?.classList.toggle('hidden', isTest || isTut);
    el.testModeNote?.classList.toggle('hidden', !isTest);
    el.tutorialModeNote?.classList.toggle('hidden', !isTut);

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
    el.arenaCards?.querySelectorAll('[data-map]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.map === this.lobbyConfig.mapId);
    });

    if (el.btnLaunchBattle) {
      if (isTut) {
        const activePart = getTutorialPart(this.lobbyConfig.tutorialPartId);
        el.btnLaunchBattle.disabled = false;
        el.btnLaunchBattle.innerHTML = `${renderIcon('mode_tutorial', 'ico-md')}<span>START PART ${activePart.number}!</span>`;
      } else if (isTest) {
        el.btnLaunchBattle.disabled = false;
        el.btnLaunchBattle.innerHTML = `${renderIcon('mode_test', 'ico-md')}<span>LAUNCH TESTING!</span>`;
      } else if (!isMp) {
        el.btnLaunchBattle.disabled = false;
        el.btnLaunchBattle.innerHTML = `${renderIcon('play', 'ico-md')}<span>LAUNCH BATTLE!</span>`;
      } else if (this._mpWaiting) {
        el.btnLaunchBattle.disabled = true;
        el.btnLaunchBattle.innerHTML = `${renderIcon('hourglass', 'ico-md')}<span>WAITING FOR OPPONENT...</span>`;
      } else {
        el.btnLaunchBattle.disabled = false;
        el.btnLaunchBattle.innerHTML = `${renderIcon('mode_mp', 'ico-md')}<span>QUICK MATCH!</span>`;
      }
    }
  }

  _loadCompletedTutParts() {
    try {
      const raw = window.localStorage?.getItem('starfront_tutorial_done_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed : []);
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
      el.tutorialBanner?.classList.remove('completed');
      this.uiState.tutorialBeacon = null;
      this._lastTutUiTarget = null;
      this._updateTutorialPointer(null);
      el.tutorialMapTag?.classList.add('hidden');
      return;
    }

    el.tutorialBanner?.classList.remove('hidden');
    const isCompleted = Boolean(tutState.finished);
    el.tutorialBanner?.classList.toggle('completed', isCompleted);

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

    el.btnTutorialSkip?.classList.toggle('hidden', isCompleted);
    if (el.btnTutorialNext) {
      el.btnTutorialNext.classList.toggle('hidden', !isCompleted);
      if (isCompleted) {
        const nextKey = tutState.nextPartId ? 'next' : 'lobby';
        if (el.btnTutorialNext.dataset.nextKey !== nextKey) {
          el.btnTutorialNext.dataset.nextKey = nextKey;
          el.btnTutorialNext.innerHTML = tutState.nextPartId
            ? `${renderIcon('play', 'ico-sm')}<span>Next Part</span>`
            : `${renderIcon('trophy', 'ico-sm')}<span>Lobby</span>`;
        }
      }
    }

    this.uiState.tutorialBeacon = isCompleted ? null : tutState.beacon || null;
    this._lastTutUiTarget = isCompleted ? null : tutState.uiTarget || null;
    this._updateTutorialPointer(this._lastTutUiTarget);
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

    const rect = targetEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      el.tutorialPointer.classList.add('hidden');
      return;
    }

    el.tutorialPointer.classList.remove('hidden');

    const ring = el.tutorialPointerRing;
    const nextRingLeft = `${Math.round(rect.left - 3)}px`;
    const nextRingTop = `${Math.round(rect.top - 3)}px`;
    const nextRingW = `${Math.round(rect.width + 6)}px`;
    const nextRingH = `${Math.round(rect.height + 6)}px`;
    if (ring.style.left !== nextRingLeft) ring.style.left = nextRingLeft;
    if (ring.style.top !== nextRingTop) ring.style.top = nextRingTop;
    if (ring.style.width !== nextRingW) ring.style.width = nextRingW;
    if (ring.style.height !== nextRingH) ring.style.height = nextRingH;

    const tag = el.tutorialPointerTag;
    const nextLbl = uiTarget.label || 'TAP HERE';
    if (el.tutorialPointerLabel && el.tutorialPointerLabel.textContent !== nextLbl) {
      el.tutorialPointerLabel.textContent = nextLbl;
    }

    const placeBelow = rect.top < window.innerHeight * 0.45;
    tag.classList.toggle('below', placeBelow);
    tag.classList.toggle('above', !placeBelow);

    const tagW = tag.offsetWidth || 84;
    const tagH = tag.offsetHeight || 22;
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

    if (el.tutorialMapLabel && el.tutorialMapLabel.textContent !== beacon.label) {
      el.tutorialMapLabel.textContent = beacon.label;
    }
    tag.classList.remove('hidden');

    const tagW = tag.offsetWidth || 100;
    const tagH = tag.offsetHeight || 34;
    const arenaLeft = screenPos.arenaLeft ?? 0;
    const arenaRight = screenPos.arenaRight ?? 360;
    const arenaTop = screenPos.arenaTop ?? 0;
    const arenaBottom = screenPos.arenaBottom ?? 600;
    const ringR = screenPos.ringRadiusPx ?? 18;

    const placeBelow = screenPos.y - ringR - tagH - 6 < arenaTop + 6;
    tag.classList.toggle('below', placeBelow);
    tag.classList.toggle('above', !placeBelow);

    const rawLeft = screenPos.x - tagW * 0.5;
    const clampedLeft = Math.max(arenaLeft + 6, Math.min(arenaRight - tagW - 6, rawLeft));
    const rawTop = placeBelow ? screenPos.y + ringR + 4 : screenPos.y - ringR - tagH - 4;
    const clampedTop = Math.max(arenaTop + 6, Math.min(arenaBottom - tagH - 6, rawTop));

    const nextLeft = `${Math.round(clampedLeft)}px`;
    const nextTop = `${Math.round(clampedTop)}px`;
    if (tag.style.left !== nextLeft) tag.style.left = nextLeft;
    if (tag.style.top !== nextTop) tag.style.top = nextTop;
  }

  setMuteUI(muted) {
    const iconHtml = renderIcon(muted ? 'sound_off' : 'sound_on');
    if (this._el.btnLobbySound) this._el.btnLobbySound.innerHTML = iconHtml;
    if (this._el.btnHudMute) this._el.btnHudMute.innerHTML = iconHtml;
    if (this._el.btnPauseMute) {
      this._el.btnPauseMute.innerHTML = `${renderIcon(muted ? 'sound_off' : 'sound_on', 'ico-sm')}<span>Sound</span>`;
    }
  }

  showLobbyScreen() {
    this.uiState.screen = 'lobby';
    this._endShown = false;
    this.hideHudInfo();
    this.updateTutorialBanner(null);
    this.cancelTransientModes();
    this.hidePostMatch();
    this.closeGuideModal();
    this._el.lobbyScreen?.classList.remove('hidden');
    this._el.gameScreen?.classList.add('hidden');
  }

  showGameScreen() {
    this.uiState.screen = 'game';
    this._endShown = false;
    this._latestSnapshot = null;
    this._lastShownAlertKey = null;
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
    this._abilityLayoutSig = '';
    this._lastAbilitySig = '';
    this._lastTroopCardTap = null;
    this._lastTutPointerSel = null;
    this._lastTutUiTarget = null;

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
    this.uiState.placementMode = null;
    this.uiState.targetingAbility = null;
    this.uiState.settingRally = false;
    this.uiState.lassoRect = null;
    this.setDeckDragCancelVisible(false);
    this.hideHudInfo();
    this._lastBaseSig = '';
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
            ? 'Advanced tech resource harvested by building an Extractor on a green Gas Geyser (auto-assigns 2 Drones).'
            : isLotus
              ? 'Advanced tech resource harvested by building a Chi Well on a green Gas Geyser (auto-assigns 2 Initiates).'
              : 'Advanced tech resource harvested by building a Refinery on a green Gas Geyser (auto-assigns 2 SCVs).',
        };
      case 'supply':
        return {
          title: `${renderIcon('supply', 'ico-sm')}<span>Capacity (Used / Max)</span>`,
          body: isSwarm
            ? 'Current army size vs max Capacity. Build Bio-Pods (+10 capacity + Bio-Creep) or Hatcheries (+12) to train more units.'
            : isLotus
              ? 'Current army size vs max Capacity. Build Spirit Shrines (+10 capacity + Spirit Warp-In) or Monasteries (+12) to train more units.'
              : 'Current army size vs max Capacity. Build Capacity Depots (+10 capacity, auto-lower for allies) or Command Centers (+12) to train more units.',
        };
      case 'energy':
        return {
          title: `${renderIcon('energy', 'ico-sm')}<span>Commander Energy</span>`,
          body: 'Regenerates automatically (+2.5/s, +5/s in Overtime, plus bonus Energy while holding the central Watchtower). Spent on Commander Powers.',
        };
      case 'clock':
        return {
          title: `${renderIcon('clock', 'ico-sm')}<span>Match Clock &amp; Win Conditions</span>`,
          body: 'Win instantly by destroying ALL enemy Main Bases! At 3:30 -> 2X Overtime (double mining & energy, Sudden Death). At 4:30 -> Tiebreaker drains base HP until the stronger base wins.',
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

  toggleHudInfo(key) {
    if (!key) return;
    if (this._activeHudInfoKey === key && !this._el.hudInfoPopover?.classList.contains('hidden')) {
      this.hideHudInfo();
      return;
    }
    const info = this._getHudInfoContent(key);
    if (info) {
      this.showHudInfo(key, info.title, info.body);
    }
  }

  showHudInfo(key, titleHtml, body, durationMs = 6000) {
    const el = this._el;
    if (!el.hudInfoPopover) return;
    this._activeHudInfoKey = key;
    this.callbacks.onHudInfoOpened?.(key);
    if (el.hudInfoTitle) el.hudInfoTitle.innerHTML = titleHtml;
    if (el.hudInfoBody) el.hudInfoBody.textContent = body;
    el.hudInfoPopover.classList.remove('hidden');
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

  showToast(msg, durationMs = 2000) {
    const toast = this._el.arenaAlertToast;
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.remove('hidden');
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      toast.classList.add('hidden');
    }, durationMs);
  }

  showToastHtml(html, durationMs = 2000) {
    const toast = this._el.arenaAlertToast;
    if (!toast) return;
    toast.innerHTML = html;
    toast.classList.remove('hidden');
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      toast.classList.add('hidden');
    }, durationMs);
  }

  // ==================== MAIN SNAPSHOT RENDER UPDATE ====================
  updateFromSnapshot(snapshot) {
    if (!snapshot) return;
    this._latestSnapshot = snapshot;

    this._updateTopHud(snapshot);

    if (snapshot.alerts?.length) {
      const latest = snapshot.alerts[snapshot.alerts.length - 1];
      const key = `${latest.time?.toFixed(2)}_${latest.message}`;
      if (key !== this._lastShownAlertKey) {
        this._lastShownAlertKey = key;
        this.showToast(latest.message, 2300);
      }
    }

    const viewerTeam = snapshot.viewerTeam === 1 ? 1 : 0;
    const friendlyUnits = this._getFriendlyUnits(snapshot, viewerTeam);
    if (this._el.armyTabCount) {
      this._el.armyTabCount.textContent = String(friendlyUnits.length);
    }

    if (this.uiState.activeTab === 'base') {
      this._syncArmySelectionState();
      this._updateBasePanel(snapshot);
    } else {
      this._updateArmyPanel(snapshot);
    }

    this._updateOverlayBars();

    if (this._lastTutUiTarget) {
      this._updateTutorialPointer(this._lastTutUiTarget);
    }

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

    if (el.hudMinerals) el.hudMinerals.textContent = String(minerals);
    if (el.hudGas) el.hudGas.textContent = String(gas);
    if (el.hudSupply) el.hudSupply.textContent = `${supUsed}/${supCap}`;
    if (el.hudSupplyPill) {
      el.hudSupplyPill.classList.toggle('supply-blocked', supUsed >= supCap && supCap < 200);
    }
    if (el.hudEnergy) el.hudEnergy.textContent = String(energy);

    // Match clock
    const t = snapshot.time || 0;
    const clock = el.hudClock;
    if (clock) {
      clock.classList.remove('overtime', 'tiebreaker');
      if (snapshot.phase === MATCH_PHASE.TIEBREAKER || t >= MATCH_TIMING.OVERTIME_END_SEC) {
        clock.textContent = 'TIEBREAKER!';
        clock.classList.add('tiebreaker');
      } else if (snapshot.phase === MATCH_PHASE.OVERTIME || t >= MATCH_TIMING.REGULATION_SEC) {
        clock.textContent = '2X OVERTIME!';
        clock.classList.add('overtime');
      } else {
        clock.textContent = formatClock(MATCH_TIMING.REGULATION_SEC - t);
      }
    }

    // 2 Commander powers
    const abilities = faction ? Object.values(faction.commandAbilities || {}) : [];
    const btns = [el.btnPower0, el.btnPower1];
    btns.forEach((btn, idx) => {
      const ab = abilities[idx];
      if (!btn || !ab) return;
      btn.dataset.abilityId = ab.id;
      btn.classList.toggle('swarm-pwr', factionId === 'swarm');
      btn.classList.toggle('lotus-pwr', factionId === 'lotus');
      const cd = Math.ceil(ts.commandCooldowns?.[ab.id] || 0);
      const isTargeting =
        this.uiState.targetingAbility?.kind === 'command' &&
        this.uiState.targetingAbility?.abilityId === ab.id;
      const notReady = cd > 0 || energy < ab.energyCost;
      btn.classList.toggle('targeting', isTargeting);
      btn.classList.toggle('not-ready', notReady);
      btn.disabled = snapshot.status !== MATCH_STATUS.PLAYING;
      const nextTitle = `${ab.name} (${ab.energyCost} Energy): ${ab.description}`;
      if (btn.title !== nextTitle) btn.title = nextTitle;
      const icoEl = btn.querySelector('.pwr-ico');
      const costEl = btn.querySelector('.pwr-cost');
      if (icoEl && icoEl.dataset.icoKey !== ab.icon) {
        icoEl.dataset.icoKey = ab.icon;
        icoEl.innerHTML = renderIcon(ab.icon);
      }
      const costKey = cd > 0 ? `cd:${cd}` : `e:${ab.energyCost}`;
      if (costEl && costEl.dataset.costKey !== costKey) {
        costEl.dataset.costKey = costKey;
        costEl.innerHTML =
          cd > 0
            ? `<span>${cd}s</span>`
            : `${renderIcon('energy', 'ico-xs')}<span>${ab.energyCost}</span>`;
      }
    });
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
    const key = `power_${idx}`;
    const powerTitle = `${renderIcon(ab.icon, 'ico-sm')}<span>${escapeHtml(ab.name)}</span><span class="cost-item">${renderIcon('energy', 'ico-sm')}<span>${ab.energyCost}</span></span>`;

    if (cd > 0 || energy < ab.energyCost) {
      if (this._activeHudInfoKey === key && !this._el.hudInfoPopover?.classList.contains('hidden')) {
        this.hideHudInfo();
        return;
      }
      const statusNote =
        cd > 0
          ? `On cooldown (${cd}s left).`
          : `Need ${Math.max(1, ab.energyCost - energy)} more Energy.`;
      this.callbacks.onUiSound?.('click');
      this.showHudInfo(key, powerTitle, `${statusNote} ${ab.description}`);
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
      this.hideHudInfo();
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
    this.showHudInfo(key, powerTitle, `${ab.description} Tap the map to cast!`);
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

    const sig = [
      'construct',
      faction.id,
      activeFilter,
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
        card.title = `${def.name} — ${def.role || ''} (Tap or Drag onto map)`;

        card.innerHTML = `
          <div class="bc-top">
            <span class="bc-ico">${renderIcon(def.icon)}</span>
            <span class="bc-size">${def.tileW}x${def.tileH}</span>
          </div>
          <div class="bc-name">${escapeHtml(def.name)}</div>
          <div class="bc-role">${escapeHtml(def.role || '')}</div>
          <div class="bc-cost">${renderCostHtml(def.mineralCost, def.gasCost || 0)}</div>
          <div class="bc-req hidden"></div>
        `;

        const costEl = card.querySelector('.bc-cost');
        const reqEl = card.querySelector('.bc-req');

        card.addEventListener('pointerdown', (e) => {
          if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
          if (card.dataset.locked === '1') return;
          this._cardDrag = {
            pointerId: e.pointerId ?? 1,
            pointerType: e.pointerType || 'mouse',
            typeId,
            def,
            card,
            startX: e.clientX,
            startY: e.clientY,
            dragging: false,
          };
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
      const canAfford =
        (ts.minerals ?? 0) >= def.mineralCost && (ts.gas ?? 0) >= (def.gasCost || 0);
      const isArmed = this.uiState.placementMode?.buildingTypeId === typeId;

      card.classList.toggle('locked', locked);
      card.classList.toggle('armed', isArmed);
      card.disabled = locked;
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
          costEl.style.color = canAfford ? '#0369a1' : '#dc2626';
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

    const sig = [
      'insp',
      building.id,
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
      if (def.trains?.length > 0 && building.isConstructed) {
        rallyBtn = document.createElement('button');
        rallyBtn.type = 'button';
        rallyBtn.dataset.action = 'set-rally';
        rallyBtn.addEventListener('click', () => {
          this.callbacks.onUiSound?.('click');
          this.uiState.settingRally = !this.uiState.settingRally;
          this._lastBaseSig = '';
          this._updateOverlayBars();
          this._updateBasePanel(this._latestSnapshot);
        });
        actions.appendChild(rallyBtn);
      }

      const salvageBtn = document.createElement('button');
      salvageBtn.type = 'button';
      salvageBtn.className = 'chunky-btn btn-xs btn-coral';
      salvageBtn.innerHTML = `${renderIcon('salvage', 'ico-sm')}<span>Salvage</span>`;
      salvageBtn.addEventListener('click', () => {
        if (salvageBtn.dataset.canSalvage !== '1') return;
        this.callbacks.onUiSound?.('salvage');
        this.callbacks.onSendCommand?.({
          type: 'salvage',
          buildingId: building.id,
        });
        this.uiState.selectedBuildingId = null;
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
          slot.addEventListener('click', () => {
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
        note.textContent = 'Constructing... Units & Rally unlock when complete!';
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
          card.addEventListener('click', () => {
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
          card.addEventListener('click', () => {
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
    const statusLabel = building.isConstructed
      ? building.maxShield > 0
        ? `${Math.ceil(building.hp)}/${building.maxHp} HP · ${Math.ceil(building.shield || 0)}/${building.maxShield} SHD`
        : `${Math.ceil(building.hp)}/${building.maxHp} HP`
      : `Building ${Math.round((building.buildProgress || 0) * 100)}%`;
    refs.hpEl.textContent = statusLabel;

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
        slot.className = 'queue-slot';
        slot.disabled = false;
        slot.dataset.hasItem = '1';
        slot.title = 'Tap to cancel (100% refund)';
        slot.innerHTML = `${renderIcon(itemDef?.icon || 'hourglass', 'ico-sm')}<span>${pct}</span>${renderIcon('close', 'ico-sm')}`;
      } else {
        slot.className = 'queue-slot empty';
        slot.disabled = true;
        slot.dataset.hasItem = '0';
        slot.title = '';
        slot.textContent = `${i + 1}`;
      }
    }

    if (building.isConstructed) {
      for (const tRef of refs.trainCardRefs) {
        const { uDef, card, costEl } = tRef;
        const canAfford =
          (ts.minerals ?? 0) >= uDef.mineralCost && (ts.gas ?? 0) >= (uDef.gasCost || 0);
        const hasSupply = (ts.supplyUsed ?? 0) + (uDef.supplyCost || 0) <= (ts.supplyCap ?? 0);
        card.disabled = q.length >= 5;
        card.dataset.canAfford = canAfford ? '1' : '0';
        card.dataset.hasSupply = hasSupply ? '1' : '0';
        if (costEl) {
          costEl.style.color = canAfford && hasSupply ? '#0369a1' : '#dc2626';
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
        const canAfford =
          (ts.minerals ?? 0) >= upgDef.mineralCost && (ts.gas ?? 0) >= (upgDef.gasCost || 0);

        card.disabled = isDone || inProgress || q.length >= 5;
        card.dataset.isDone = isDone ? '1' : '0';
        card.dataset.inProgress = inProgress ? '1' : '0';
        card.dataset.canAfford = canAfford ? '1' : '0';
        if (badgeEl) {
          badgeEl.textContent = isDone ? 'DONE' : inProgress ? 'QUEUE' : 'TECH';
        }
        if (costEl) {
          costEl.style.color = isDone ? '#15803d' : canAfford ? '#0369a1' : '#dc2626';
          costEl.innerHTML = isDone
            ? `${renderIcon('check', 'ico-sm')}<span>Active</span>`
            : renderCostHtml(upgDef.mineralCost, upgDef.gasCost || 0);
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

    const cardsSig = [
      units.length,
      allTargetUnits.length,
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
    const armyLayoutSig = `${factionId}|${orderedTypes.join(',')}`;

    if (armyLayoutSig !== this._armyLayoutSig || row2.children.length === 0) {
      this._armyLayoutSig = armyLayoutSig;
      this._armyCardRefs.clear();
      const prevArmyScroll = row2.scrollLeft;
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
        card.addEventListener('click', () => {
          const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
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
    }

    // Update ALL ARMY + individual cards in-place
    const allRef = this._armyCardRefs.get('__all__');
    if (allRef) {
      const totalHp = allTargetUnits.reduce((s, u) => s + u.hp + (u.shield || 0), 0);
      const totalMax = allTargetUnits.reduce((s, u) => s + (u.maxHp || 1) + (u.maxShield || 0), 0);
      const allHpPct = Math.round((totalHp / Math.max(1, totalMax)) * 100);
      allRef.card.classList.toggle('selected', isFullAllArmyActive);
      if (allRef.cntEl) allRef.cntEl.textContent = String(allTargetUnits.length);
      if (allRef.hpEl) allRef.hpEl.style.width = `${allHpPct}%`;
    }

    for (const typeId of orderedTypes) {
      const ref = this._armyCardRefs.get(typeId);
      const g = groups.get(typeId);
      if (!ref || !g) continue;
      const isSel = this.uiState.selectedUnitTypes.has(typeId);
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
    row1.querySelectorAll('[data-subset]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.subset === this.uiState.subsetMode);
    });
    row1.querySelectorAll('[data-order]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.order === this.uiState.orderMode);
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

    if (abSig === this._lastAbilitySig) return;
    this._lastAbilitySig = abSig;

    if (layoutSig !== this._abilityLayoutSig) {
      this._abilityLayoutSig = layoutSig;
      this._unitAbilityBtnRefs.clear();
      container.innerHTML = '';

      for (const entry of entries) {
        const ab = entry.ability;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mini-chip chip-ability';
        btn.dataset.unitAbilityId = ab.id;
        btn.title = ab.description || ab.name;
        btn.addEventListener('click', () => this._onUnitAbilityClick(ab.id));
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
      const html = `${renderIcon(ab.icon, 'ico-sm')}<span>${escapeHtml(labelText)}</span>`;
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
          if (pm.tileX == null) {
            el.placementStatusLabel.innerHTML = `${renderIcon('pin', 'ico-sm')}<span>Place ${escapeHtml(bName)} — tap/drag map</span>`;
          } else if (pm.valid) {
            el.placementStatusLabel.innerHTML = `${renderIcon('check', 'ico-sm')}<span>${escapeHtml(bName)} (${pm.tileX},${pm.tileY})</span>`;
          } else {
            el.placementStatusLabel.innerHTML = `${renderIcon('cancel', 'ico-sm')}<span>${escapeHtml(pm.reason)}</span>`;
          }
        }
        if (el.btnPlaceConfirm) {
          el.btnPlaceConfirm.disabled = !(pm.tileX != null && pm.tileY != null && pm.valid);
        }
      }
    }

    // Floating prompt chip
    if (!el.arenaPromptChip || !el.arenaPromptText) return;
    if (ta) {
      el.arenaPromptText.textContent = `Tap map for ${ta.name}`;
      el.arenaPromptChip.classList.remove('hidden');
      el.btnPromptCancel?.classList.remove('hidden');
      return;
    }
    if (this.uiState.settingRally) {
      const snap = this._latestSnapshot;
      const selB = (snap?.entities || []).find((e) => e.id === this.uiState.selectedBuildingId);
      const isLotusWarp = selB?.factionId === 'lotus' && !selB?.isMainBase;
      el.arenaPromptText.textContent = isLotusWarp
        ? 'Tap inside Magenta Aura to Warp-In (or map to Rally)'
        : 'Tap map to set Rally Point';
      el.arenaPromptChip.classList.remove('hidden');
      el.btnPromptCancel?.classList.remove('hidden');
      return;
    }

    if (!pm && this.uiState.activeTab === 'army' && this.uiState.selectedUnitIds.size > 0) {
      const snap = this._latestSnapshot;
      const factionId = snap?.factionId || 'vanguard';
      const count = this.uiState.selectedUnitIds.size;
      let label = `${count} Units`;
      if (this.uiState.selectedUnitTypes.size === 1 && !this.uiState.lassoUnitIds) {
        const onlyType = Array.from(this.uiState.selectedUnitTypes)[0];
        const uName = getUnitDef(factionId, onlyType)?.name || onlyType;
        label = `${count} ${uName}${count > 1 ? 's' : ''}`;
      }
      const subMap = {
        all: 'All',
        scout: '1 Scout',
        half: '50% Split',
        squadA: 'Squad A',
        squadB: 'Squad B',
      };
      const ordLabel = this.uiState.orderMode === ORDER_TYPES.MOVE ? 'Move' : 'A-Move';
      el.arenaPromptText.textContent = `Tap map to send: ${label} (${subMap[this.uiState.subsetMode]} · ${ordLabel})`;
      el.arenaPromptChip.classList.remove('hidden');
      el.btnPromptCancel?.classList.add('hidden');
      return;
    }

    el.arenaPromptChip.classList.add('hidden');
  }

  // ==================== GUIDE / PAUSE MODAL ====================
  openGuideModal(inMatch = false) {
    this._isInMatchGuide = inMatch;
    this._el.inmatchPauseBar?.classList.toggle('hidden', !inMatch);
    if (this._el.guideVersionBadge) {
      this._el.guideVersionBadge.textContent = APP_VERSION_LABEL;
    }
    if (this._el.guideModalTitle) {
      this._el.guideModalTitle.innerHTML = inMatch
        ? `${renderIcon('pause', 'ico-sm')}<span>PAUSE &amp; FIELD GUIDE</span>`
        : `${renderIcon('guide', 'ico-sm')}<span>TECH TREE &amp; HOW TO PLAY</span>`;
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

    if (this._guideTab === 'howto') {
      body.innerHTML = `
        <div class="guide-box">
          <h4>${renderIcon('trophy', 'ico-sm')} 3-Minute Victory Rules</h4>
          <ul>
            <li><b>0:00 – 3:30 Regulation:</b> Harvest Minerals &amp; Gas, expand to high-yield flank <b>Gold Minerals</b>, and capture the center <b>Watchtower</b> for wide vision &amp; bonus Energy!</li>
            <li><b>3:30 – 4:30 2X Overtime:</b> Double resource &amp; Energy speed — Sudden Death!</li>
            <li><b>4:30+ Tiebreaker:</b> Main bases lose HP fast until one falls. Destroy all enemy Main Bases to win!</li>
            <li><b>Fog of War:</b> Scout hidden areas with units, hold the Watchtower, or cast your faction's vision Commander Power.</li>
          </ul>
        </div>
        <div class="guide-box">
          <h4>${renderIcon('tab_army', 'ico-sm')} Controls &amp; Tactical Micro</h4>
          <ul>
            <li><b>BASE &amp; BUILD:</b> Tap or drag building cards directly onto the map to build. Tap any friendly building on the map to train units, research tech, set its <b>Rally / Warp Point</b>, or <b>Salvage</b> for a 75% refund.</li>
            <li><b>ARMY &amp; Lasso:</b> Tap troop cards (or <b>ALL ARMY</b>) to multi-select, <b>double-tap</b> a troop card to isolate that unit type, or <b>drag a lasso box</b> on the map to grab a custom squad!</li>
            <li><b>Orders &amp; Abilities:</b> Pick <b>All / 1 Scout / 50% Split / Sq A-B</b> and <b>A-Move / Move / Hold</b>, then tap the map. Tap orange <b>Unit Ability</b> chips in the Army bar to fire unit powers!</li>
            <li><b>Gas &amp; HUD Tips:</b> Completed Gas Extractors auto-assign 2 workers (tap one with workers selected to add more). Tap any top HUD icon or clock for live info.</li>
          </ul>
        </div>
        <div class="guide-box">
          <h4>${renderIcon('vanguard', 'ico-sm')} Faction Signatures</h4>
          <ul>
            <li><b>Terran Vanguard:</b> <b>Capacity Depots</b> auto-lower for friendly ground units and block enemies. Medics heal bio troops, Siege Tanks fire long-range AoE artillery, and <b>M.U.L.E. Drop</b> super-mines minerals.</li>
            <li><b>Kryll Swarm:</b> Hatcheries &amp; Bio-Pods spread <b>Bio-Creep</b> (+22% speed &amp; passive HP regen). <b>Buglings</b> hatch in twins (×2), Mutalisks bounce glaives, and <b>Swarm Frenzy</b> supercharges your entire army.</li>
            <li><b>Lotus Covenant:</b> Every unit &amp; building has regenerating <b>Chi Shields</b> (recharges out of combat). Monasteries &amp; Spirit Shrines project a <b>Magenta Warp Field</b> — tap <b>Set Warp</b> on a Sanctum, Hall, or Pagoda inside that aura to spawn monks directly at the frontline!</li>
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

    const formatDps = (atk) => {
      if (!atk || !atk.damage || !atk.cooldown) return null;
      const base = atk.damage / atk.cooldown;
      const baseStr = Number.isInteger(base) ? `${base}` : base.toFixed(1);
      if (atk.bonusVsArmored > 0) {
        const arm = (atk.damage + atk.bonusVsArmored) / atk.cooldown;
        const armStr = Number.isInteger(arm) ? `${arm}` : arm.toFixed(1);
        return `${baseStr} DPS (${armStr} vs Armored)`;
      }
      return `${baseStr} DPS`;
    };

    const bHtml = Object.values(faction.buildings)
      .map((b) => {
        const chips = [];
        chips.push(
          b.shield > 0
            ? `<span class="guide-chip chip-hp">HP ${b.hp} + ${b.shield} Shd</span>`
            : `<span class="guide-chip chip-hp">HP ${b.hp}</span>`
        );
        if (b.armor > 0) chips.push(`<span class="guide-chip">Armor ${b.armor}</span>`);
        if (b.supplyProvided > 0) {
          chips.push(`<span class="guide-chip chip-util">+${b.supplyProvided} Capacity</span>`);
        }
        if (b.attack) {
          const dps = formatDps(b.attack);
          const tgt = formatTargeting(b.attack);
          if (dps) chips.push(`<span class="guide-chip chip-dps">${dps}</span>`);
          if (tgt) chips.push(`<span class="guide-chip chip-tgt">${tgt}</span>`);
          chips.push(`<span class="guide-chip">Rng ${b.attack.range}</span>`);
        }
        chips.push(`<span class="guide-chip">${b.buildTime}s build</span>`);
        if (b.requires?.length) {
          const reqNames = b.requires.map((r) => faction.buildings[r]?.name || r).join(', ');
          chips.push(`<span class="guide-chip chip-req">Req: ${escapeHtml(reqNames)}</span>`);
        }
        const metaParts = [b.role];
        if (b.trains?.length) {
          metaParts.push(
            `Trains: ${b.trains.map((id) => faction.units[id]?.name || id).join(', ')}`
          );
        }
        if (b.researches?.length) {
          metaParts.push(
            `Tech: ${b.researches.map((id) => faction.upgrades[id]?.name || id).join(', ')}`
          );
        }
        return `
          <div class="guide-entry">
            <div class="guide-entry-head">
              <span class="guide-entry-name">${renderIcon(b.icon, 'ico-sm')} ${escapeHtml(b.name)} <span class="guide-dim">(${b.tileW}×${b.tileH})</span></span>
              <span class="guide-entry-cost">${renderCostHtml(b.mineralCost, b.gasCost || 0)}</span>
            </div>
            <div class="guide-entry-sub">${escapeHtml(metaParts.join(' · '))}</div>
            <div class="guide-stat-chips">${chips.join('')}</div>
          </div>
        `;
      })
      .join('');

    const uHtml = Object.values(faction.units)
      .map((u) => {
        const chips = [];
        chips.push(
          u.shield > 0
            ? `<span class="guide-chip chip-hp">HP ${u.hp} + ${u.shield} Shd</span>`
            : `<span class="guide-chip chip-hp">HP ${u.hp}</span>`
        );
        chips.push(`<span class="guide-chip">Armor ${u.armor ?? 0}</span>`);

        if (u.isHealer && u.heal) {
          chips.push(`<span class="guide-chip chip-util">Heals ${u.heal.rate} HP/s</span>`);
          chips.push(`<span class="guide-chip chip-tgt">Targets: Bio Allies</span>`);
          chips.push(`<span class="guide-chip">Rng ${u.heal.range}</span>`);
        } else if (u.attack) {
          const dps = formatDps(u.attack);
          const tgt = formatTargeting(u.attack);
          if (dps) chips.push(`<span class="guide-chip chip-dps">${dps}</span>`);
          if (tgt) chips.push(`<span class="guide-chip chip-tgt">Targets: ${tgt}</span>`);
          chips.push(
            `<span class="guide-chip">${u.attack.range <= 32 ? 'Melee' : `Rng ${u.attack.range}`}</span>`
          );
          if (u.attack.splashRadius > 0) {
            chips.push(`<span class="guide-chip chip-pwr">AoE Splash</span>`);
          }
          if (u.attack.bounceCount > 0) {
            chips.push(`<span class="guide-chip chip-pwr">${u.attack.bounceCount + 1}-Hit Bounce</span>`);
          }
          if (u.siegeAttack) {
            const siegeDps = formatDps(u.siegeAttack);
            chips.push(
              `<span class="guide-chip chip-dps">Siege: ${siegeDps} · AoE · Rng ${u.siegeAttack.range}</span>`
            );
          }
        } else if (u.isWorker) {
          chips.push(`<span class="guide-chip chip-tgt">Harvester / Builder</span>`);
        }

        const traits = [u.isFlying ? 'Air Unit' : 'Ground Unit'];
        if (u.isArmored) traits.push('Armored');
        if (u.isBiological) traits.push('Bio');
        chips.push(`<span class="guide-chip">${traits.join(' · ')}</span>`);
        chips.push(`<span class="guide-chip">Spd ${u.moveSpeed}</span>`);
        chips.push(`<span class="guide-chip">${u.buildTime}s train</span>`);

        const twinBadge = u.spawnCount > 1 ? ` <span class="guide-chip chip-util">×${u.spawnCount}</span>` : '';
        const abHtml = u.ability
          ? `<div class="guide-entry-ability">${renderIcon(u.ability.icon, 'ico-xs')} <b>${escapeHtml(u.ability.name)}</b>${u.ability.cooldown ? ` (${u.ability.cooldown}s CD)` : ''}: ${escapeHtml(u.ability.description)}</div>`
          : '';

        return `
          <div class="guide-entry">
            <div class="guide-entry-head">
              <span class="guide-entry-name">${renderIcon(u.icon, 'ico-sm')} ${escapeHtml(u.name)}${twinBadge}</span>
              <span class="guide-entry-cost">${renderCostHtml(u.mineralCost, u.gasCost || 0)} · <span class="cost-item">${renderIcon('supply', 'ico-sm')}<span>${u.supplyCost}</span></span></span>
            </div>
            <div class="guide-entry-sub">${escapeHtml(u.role)}</div>
            <div class="guide-stat-chips">${chips.join('')}</div>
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
    };
    const reasonText = reasonMap[snapshot.winReason] || String(snapshot.winReason || 'MATCH ENDED').toUpperCase();
    const durStr = formatClock(endStats?.duration ?? snapshot.time ?? 0);
    if (el.postmatchReason) {
      el.postmatchReason.textContent = `${reasonText} · ${durStr}`;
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
