import {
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
    .replace(/"/g, '&quot;');
}

export class HUDController {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;

    this.lobbyConfig = {
      mode: 'ai', // 'ai' | 'mp'
      playerFaction: 'vanguard',
      aiFaction: 'swarm',
      difficulty: 'veteran',
      mapId: 'twin_bridges',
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

      // Base construct filter state
      buildFilter: 'all', // 'all' | 'base' | 'military' | 'science' | 'defense'

      // Army tab state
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
    this._lastAbilitySig = '';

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
      aiFactionPills: id('ai-faction-pills'),
      aiDiffRow: id('ai-diff-row'),
      aiDiffPills: id('ai-diff-pills'),
      testModeNote: id('test-mode-note'),
      tutorialModeNote: id('tutorial-mode-note'),
      arenaCards: id('arena-cards'),
      btnOpenGuide: id('btn-open-guide'),
      btnLaunchBattle: id('btn-launch-battle'),

      // Top HUD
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

      // Interactive Tutorial Banner
      tutorialBanner: id('tutorial-banner'),
      tutorialStepBadge: id('tutorial-step-badge'),
      tutorialTitle: id('tutorial-title'),
      tutorialText: id('tutorial-text'),
      tutorialProgressFill: id('tutorial-progress-fill'),
      btnTutorialSkip: id('btn-tutorial-skip'),
      btnTutorialClose: id('btn-tutorial-close'),

      // Canvas overlays
      arenaPromptChip: id('arena-prompt-chip'),
      arenaPromptText: id('arena-prompt-text'),
      btnPromptCancel: id('btn-prompt-cancel'),
      placementConfirmBar: id('placement-confirm-bar'),
      placementStatusLabel: id('placement-status-label'),
      btnPlaceCancel: id('btn-place-cancel'),
      btnPlaceConfirm: id('btn-place-confirm'),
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
      btnUnitAbility: id('btn-unit-ability'),

      // Guide / Pause modal
      guideModal: id('guide-modal'),
      guideModalTitle: id('guide-modal-title'),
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
    };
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
    el.btnTutorialSkip?.addEventListener('click', () => this.callbacks.onTutorialSkip?.());
    el.btnTutorialClose?.addEventListener('click', () => this.callbacks.onTutorialClose?.());
    el.btnOpenGuide?.addEventListener('click', () => {
      this.callbacks.onUiSound?.('click');
      this.openGuideModal(false);
    });

    // In-match Top HUD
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

    // Army Row 1: Subsets, Orders, Bind, Unit Ability & Big Deselect
    el.btnArmyDeselect?.addEventListener('click', () => this.deselectArmy());

    el.armyRow1?.querySelectorAll('[data-subset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onUiSound?.('click');
        this._userDeselectedArmy = false;
        const nextSubset = btn.dataset.subset;
        this.uiState.subsetMode = nextSubset;
        if (nextSubset === 'squadA' || nextSubset === 'squadB') {
          this.uiState.lassoUnitIds = null;
        }
        this._syncArmySelectionState();
        this._syncArmyRow1Buttons();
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

    el.btnUnitAbility?.addEventListener('click', () => this._onUnitAbilityClick());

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
    el.aiDiffRow?.classList.toggle('hidden', isTest || isTut);
    el.testModeNote?.classList.toggle('hidden', !isTest);
    el.tutorialModeNote?.classList.toggle('hidden', !isTut);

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
        el.btnLaunchBattle.disabled = false;
        el.btnLaunchBattle.textContent = '🎓 START TUTORIAL!';
      } else if (isTest) {
        el.btnLaunchBattle.disabled = false;
        el.btnLaunchBattle.textContent = '🧪 LAUNCH TESTING!';
      } else if (!isMp) {
        el.btnLaunchBattle.disabled = false;
        el.btnLaunchBattle.textContent = '🚀 LAUNCH BATTLE!';
      } else if (this._mpWaiting) {
        el.btnLaunchBattle.disabled = true;
        el.btnLaunchBattle.textContent = '⏳ WAITING FOR OPPONENT...';
      } else {
        el.btnLaunchBattle.disabled = false;
        el.btnLaunchBattle.textContent = '⚡ QUICK MATCH!';
      }
    }
  }

  updateTutorialBanner(tutState) {
    const el = this._el;
    if (!tutState || !tutState.active || tutState.dismissed || tutState.finished) {
      el.tutorialBanner?.classList.add('hidden');
      this.uiState.tutorialBeacon = null;
      return;
    }

    el.tutorialBanner?.classList.remove('hidden');
    if (el.tutorialStepBadge) {
      el.tutorialStepBadge.textContent = `STEP ${tutState.stepIndex + 1}/${tutState.totalSteps}`;
    }
    if (el.tutorialTitle) {
      el.tutorialTitle.textContent = tutState.title || 'Tutorial';
    }
    if (el.tutorialText) {
      el.tutorialText.textContent = tutState.instruction || '';
    }
    if (el.tutorialProgressFill) {
      const pct = Math.round(((tutState.stepIndex + 1) / Math.max(1, tutState.totalSteps)) * 100);
      el.tutorialProgressFill.style.width = `${pct}%`;
    }
    this.uiState.tutorialBeacon = tutState.beacon || null;
  }

  setMuteUI(muted) {
    const icon = muted ? '🔇' : '🔊';
    if (this._el.btnLobbySound) this._el.btnLobbySound.textContent = icon;
    if (this._el.btnHudMute) this._el.btnHudMute.textContent = icon;
    if (this._el.btnPauseMute) this._el.btnPauseMute.textContent = `${icon} Sound`;
  }

  showLobbyScreen() {
    this.uiState.screen = 'lobby';
    this._endShown = false;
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
    this._lastAbilitySig = '';

    this.uiState.activeTab = 'base';
    this.uiState.baseSubMode = 'construct';
    this.uiState.buildFilter = 'all';
    this._syncBuildFilterButtons();
    this.uiState.selectedBuildingId = null;
    this.uiState.selectedUnitTypes.clear();
    this.uiState.lassoUnitIds = null;
    this.uiState.subsetMode = 'all';
    this.uiState.orderMode = ORDER_TYPES.ATTACK_MOVE;
    this.uiState.selectedUnitIds.clear();
    this.uiState.hasSelectedArmy = false;
    this._userDeselectedArmy = false;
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
  }

  _selectDefaultArmyTypes() {
    const snap = this._latestSnapshot;
    if (!snap) return;
    const viewerTeam = snap.viewerTeam === 1 ? 1 : 0;
    const units = this._getFriendlyUnits(snap, viewerTeam);
    const combatTypes = new Set();
    for (const u of units) {
      if (!u.isWorker) combatTypes.add(u.typeId);
    }
    if (combatTypes.size > 0) {
      this.uiState.selectedUnitTypes = combatTypes;
    } else if (units.length > 0) {
      this.uiState.selectedUnitTypes = new Set(units.map((u) => u.typeId));
    }
  }

  cancelTransientModes() {
    this.uiState.placementMode = null;
    this.uiState.targetingAbility = null;
    this.uiState.settingRally = false;
    this.uiState.lassoRect = null;
    this._lastBaseSig = '';
    this._updateOverlayBars();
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
    this.uiState.lassoUnitIds = new Set(unitIds);
    this.uiState.selectedUnitTypes.clear();
    if (this.uiState.subsetMode === 'squadA' || this.uiState.subsetMode === 'squadB') {
      this.uiState.subsetMode = 'all';
    }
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
      this._updateBasePanel(snapshot);
    } else {
      this._updateArmyPanel(snapshot);
    }

    this._updateOverlayBars();

    if (snapshot.status === MATCH_STATUS.ENDED && !this._endShown) {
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
      const cd = Math.ceil(ts.commandCooldowns?.[ab.id] || 0);
      const isTargeting =
        this.uiState.targetingAbility?.kind === 'command' &&
        this.uiState.targetingAbility?.abilityId === ab.id;
      btn.classList.toggle('targeting', isTargeting);
      btn.disabled = cd > 0 || energy < ab.energyCost || snapshot.status !== MATCH_STATUS.PLAYING;
      btn.title = `${ab.name} (${ab.energyCost}⚡): ${ab.description}`;
      const icoEl = btn.querySelector('.pwr-ico');
      const costEl = btn.querySelector('.pwr-cost');
      if (icoEl) icoEl.textContent = ab.icon;
      if (costEl) costEl.textContent = cd > 0 ? `${cd}s` : `${ab.energyCost}⚡`;
    });
  }

  _onCommanderPowerClick(idx) {
    const snap = this._latestSnapshot;
    if (!snap || snap.status !== MATCH_STATUS.PLAYING) return;
    const faction = getFaction(snap.factionId);
    const ab = faction ? Object.values(faction.commandAbilities || {})[idx] : null;
    if (!ab) return;

    if (ab.targetType === 'instant') {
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

    const order =
      faction.id === 'vanguard'
        ? ['depot', 'refinery', 'barracks', 'techlab', 'factory', 'starport', 'turret', 'cc']
        : ['biopod', 'extractor', 'pool', 'evo', 'warren', 'hydraden', 'spire', 'spore', 'hatchery'];

    const activeFilter = this.uiState.buildFilter || 'all';
    const filteredOrder = order.filter((typeId) => {
      const def = faction.buildings[typeId];
      if (!def) return false;
      return activeFilter === 'all' || def.category === activeFilter;
    });

    const sig = [
      'construct',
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
        card.title = `${def.name} — ${def.role || ''}`;

        const gasStr = def.gasCost > 0 ? ` 🧪${def.gasCost}` : '';
        card.innerHTML = `
          <div class="bc-top">
            <span class="bc-ico">${escapeHtml(def.icon)}</span>
            <span class="bc-size">${def.tileW}x${def.tileH}</span>
          </div>
          <div class="bc-name">${escapeHtml(def.name)}</div>
          <div class="bc-role">${escapeHtml(def.role || '')}</div>
          <div class="bc-cost">💎${def.mineralCost}${gasStr}</div>
          <div class="bc-req hidden"></div>
        `;

        const costEl = card.querySelector('.bc-cost');
        const reqEl = card.querySelector('.bc-req');

        card.addEventListener('click', () => {
          if (card.dataset.locked === '1') {
            this.callbacks.onUiSound?.('error');
            return;
          }
          if (card.dataset.canAfford !== '1') {
            this.callbacks.onUiSound?.('error');
            this.showToast(`Need 💎${def.mineralCost}${def.gasCost ? ` 🧪${def.gasCost}` : ''}`);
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
      nameSpan.textContent = `${def.icon} ${def.name}`;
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
      salvageBtn.textContent = '♻️ Salvage';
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
        note.style.cssText = 'font-size:11.5px;font-weight:900;color:#475569;padding:6px;';
        note.textContent = 'Constructing... Units & Rally unlock when complete!';
        strip.appendChild(note);
      } else {
        for (const unitId of def.trains || []) {
          const uDef = getUnitDef(building.factionId, unitId);
          if (!uDef) continue;
          const card = document.createElement('button');
          card.type = 'button';
          card.className = 'train-card';
          const gasStr = uDef.gasCost > 0 ? ` 🧪${uDef.gasCost}` : '';
          const twinTag = uDef.spawnCount > 1 ? ` ×${uDef.spawnCount}` : '';
          card.innerHTML = `
            <div class="bc-top">
              <span class="bc-ico">${escapeHtml(uDef.icon)}</span>
              <span class="bc-size">🏠${uDef.supplyCost}</span>
            </div>
            <div class="bc-name">${escapeHtml(uDef.name)}${twinTag}</div>
            <div class="bc-cost">💎${uDef.mineralCost}${gasStr}</div>
          `;
          const costEl = card.querySelector('.bc-cost');
          card.addEventListener('click', () => {
            if (card.dataset.canAfford !== '1') {
              this.callbacks.onUiSound?.('error');
              this.showToast(`Need 💎${uDef.mineralCost}${uDef.gasCost ? ` 🧪${uDef.gasCost}` : ''}`);
              return;
            }
            if (card.dataset.hasSupply !== '1') {
              this.callbacks.onUiSound?.('error');
              this.showToast('Supply Blocked! Build Supply structure!');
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
          card.innerHTML = `
            <div class="bc-top">
              <span class="bc-ico">${escapeHtml(upgDef.icon)}</span>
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
              this.showToast(`Need 💎${upgDef.mineralCost} 🧪${upgDef.gasCost}`);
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
      ? `${Math.ceil(building.hp)}/${building.maxHp} HP`
      : `Building ${Math.round((building.buildProgress || 0) * 100)}%`;
    refs.hpEl.textContent = statusLabel;

    if (refs.rallyBtn) {
      refs.rallyBtn.className = `chunky-btn btn-xs ${this.uiState.settingRally ? 'btn-yellow' : 'btn-cyan'}`;
      refs.rallyBtn.textContent = this.uiState.settingRally ? 'Tap Map...' : '🚩 Set Rally';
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
        slot.textContent = `${itemDef?.icon || '⏳'}${pct} ✕`;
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
          costEl.textContent = isDone ? '✓ Active' : `💎${upgDef.mineralCost} 🧪${upgDef.gasCost}`;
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
        g = { typeId: u.typeId, units: [], hpSum: 0, maxHpSum: 0 };
        groups.set(u.typeId, g);
      }
      g.units.push(u);
      g.hpSum += u.hp;
      g.maxHpSum += u.maxHp || 1;
    }

    // Prune unit types no longer owned
    for (const t of Array.from(this.uiState.selectedUnitTypes)) {
      if (!groups.has(t)) this.uiState.selectedUnitTypes.delete(t);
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

    const cardsSig = [
      units.length,
      Array.from(this.uiState.selectedUnitTypes).sort().join(','),
      this.uiState.lassoUnitIds ? this.uiState.lassoUnitIds.size : '',
      ...orderedTypes.map((t) => {
        const g = groups.get(t);
        const hpPct = Math.round((g.hpSum / Math.max(1, g.maxHpSum)) * 20);
        return `${t}:${g.units.length}:${hpPct}`;
      }),
    ].join('|');

    if (cardsSig === this._lastArmyCardsSig || !this._el.armyRow2) return;
    this._lastArmyCardsSig = cardsSig;

    const row2 = this._el.armyRow2;
    const combatTypes = orderedTypes.filter((t) => !faction?.units?.[t]?.isWorker);
    this._armyAllTargetTypes = combatTypes.length > 0 ? combatTypes : orderedTypes;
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
      allCard.innerHTML = `
        <div class="tc-head">
          <span class="tc-ico">⚔️</span>
          <span class="tc-cnt">0</span>
        </div>
        <div class="tc-name">ALL ARMY</div>
        <div class="tc-hp-bar"><div class="tc-hp-fill"></div></div>
      `;
      allCard.addEventListener('click', () => {
        this.callbacks.onUiSound?.('select');
        this.uiState.lassoUnitIds = null;
        if (this.uiState.subsetMode === 'squadA' || this.uiState.subsetMode === 'squadB') {
          this.uiState.subsetMode = 'all';
        }
        const targets = this._armyAllTargetTypes || [];
        const isAllSelectedNow =
          targets.length > 0 && targets.every((t) => this.uiState.selectedUnitTypes.has(t));
        if (isAllSelectedNow) {
          this.uiState.selectedUnitTypes.clear();
          this._userDeselectedArmy = true;
        } else {
          this.uiState.selectedUnitTypes = new Set(targets);
          this._userDeselectedArmy = false;
        }
        this._syncArmySelectionState();
        this._syncArmyRow1Buttons();
        this._lastArmyCardsSig = '';
        this._updateArmyPanel(this._latestSnapshot);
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
        card.innerHTML = `
          <div class="tc-head">
            <span class="tc-ico">${escapeHtml(uDef?.icon || '🤖')}</span>
            <span class="tc-cnt">×0</span>
          </div>
          <div class="tc-name">${escapeHtml(uDef?.name || typeId)}</div>
          <div class="tc-hp-bar"><div class="tc-hp-fill"></div></div>
        `;
        card.addEventListener('click', () => {
          this.callbacks.onUiSound?.('select');
          this.uiState.lassoUnitIds = null;
          if (this.uiState.subsetMode === 'squadA' || this.uiState.subsetMode === 'squadB') {
            this.uiState.subsetMode = 'all';
          }
          if (this.uiState.selectedUnitTypes.has(typeId)) {
            this.uiState.selectedUnitTypes.delete(typeId);
            if (this.uiState.selectedUnitTypes.size === 0) {
              this._userDeselectedArmy = true;
            }
          } else {
            this.uiState.selectedUnitTypes.add(typeId);
            this._userDeselectedArmy = false;
          }
          this._syncArmySelectionState();
          this._syncArmyRow1Buttons();
          this._lastArmyCardsSig = '';
          this._updateArmyPanel(this._latestSnapshot);
          this._updateOverlayBars();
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
      const allSelected =
        this._armyAllTargetTypes.length > 0 &&
        this._armyAllTargetTypes.every((t) => this.uiState.selectedUnitTypes.has(t));
      const totalHp = units.reduce((s, u) => s + u.hp, 0);
      const totalMax = units.reduce((s, u) => s + (u.maxHp || 1), 0);
      const allHpPct = Math.round((totalHp / Math.max(1, totalMax)) * 100);
      allRef.card.classList.toggle('selected', allSelected);
      if (allRef.cntEl) allRef.cntEl.textContent = String(units.length);
      if (allRef.hpEl) allRef.hpEl.style.width = `${allHpPct}%`;
    }

    for (const typeId of orderedTypes) {
      const ref = this._armyCardRefs.get(typeId);
      const g = groups.get(typeId);
      if (!ref || !g) continue;
      const isSel = this.uiState.selectedUnitTypes.has(typeId);
      const hpPct = Math.round((g.hpSum / Math.max(1, g.maxHpSum)) * 100);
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
    const subset = this.uiState.subsetMode;

    let pool;
    if (subset === 'squadA') {
      pool = units.filter((u) => u.squad === 'A');
    } else if (subset === 'squadB') {
      pool = units.filter((u) => u.squad === 'B');
    } else if (this.uiState.lassoUnitIds) {
      pool = units.filter((u) => this.uiState.lassoUnitIds.has(u.id));
    } else if (this.uiState.selectedUnitTypes.size > 0) {
      pool = units.filter((u) => this.uiState.selectedUnitTypes.has(u.typeId));
    } else {
      pool = [];
    }

    if (pool.length > 0 && subset === 'scout') {
      pool = [pool[0]];
    } else if (pool.length > 0 && subset === 'half') {
      const halfCount = Math.max(1, Math.ceil(pool.length / 2));
      pool = pool.slice(0, halfCount);
    }

    this.uiState.selectedUnitIds = new Set(pool.map((u) => u.id));
    this.uiState.hasSelectedArmy = pool.length > 0;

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
    const btn = this._el.btnUnitAbility;
    if (!btn) return;
    const selectedIds = this.uiState.selectedUnitIds;
    const selectedUnits = units.filter((u) => selectedIds.has(u.id));

    let chosenAbility = null;
    let eligibleUnits = [];
    for (const u of selectedUnits) {
      const def = getUnitDef(factionId, u.typeId);
      if (def?.ability) {
        if (!chosenAbility) {
          chosenAbility = def.ability;
          eligibleUnits.push(u);
        } else if (chosenAbility.id === def.ability.id) {
          eligibleUnits.push(u);
        }
      }
    }

    const readyUnits = eligibleUnits.filter((u) => (u.abilityCooldown || 0) <= 0);
    const minCd = eligibleUnits.reduce(
      (min, u) => Math.min(min, Math.ceil(u.abilityCooldown || 0)),
      Infinity
    );
    const isTargeting =
      this.uiState.targetingAbility?.kind === 'unit' &&
      this.uiState.targetingAbility?.abilityId === chosenAbility?.id;

    const abSig = chosenAbility
      ? `${chosenAbility.id}:${readyUnits.length}:${Number.isFinite(minCd) ? minCd : 0}:${isTargeting ? 1 : 0}`
      : 'none';
    if (abSig === this._lastAbilitySig) return;
    this._lastAbilitySig = abSig;

    if (!chosenAbility) {
      btn.classList.add('hidden');
      return;
    }

    btn.classList.remove('hidden');
    btn.classList.toggle('targeting', isTargeting);
    btn.disabled = readyUnits.length === 0;
    btn.textContent =
      readyUnits.length > 0
        ? `${chosenAbility.icon} ${chosenAbility.name}`
        : `${chosenAbility.icon} ${minCd}s`;
    btn.title = chosenAbility.description || chosenAbility.name;
    btn.dataset.unitAbilityId = chosenAbility.id;
  }

  _onUnitAbilityClick() {
    const snap = this._latestSnapshot;
    if (!snap || snap.status !== MATCH_STATUS.PLAYING) return;
    const viewerTeam = snap.viewerTeam === 1 ? 1 : 0;
    const units = this._getFriendlyUnits(snap, viewerTeam);
    const factionId = snap.factionId || 'vanguard';

    const selected = units.filter((u) => this.uiState.selectedUnitIds.has(u.id));
    let ability = null;
    const eligibleIds = [];
    for (const u of selected) {
      const def = getUnitDef(factionId, u.typeId);
      if (def?.ability && (u.abilityCooldown || 0) <= 0) {
        if (!ability) ability = def.ability;
        if (def.ability.id === ability.id) {
          eligibleIds.push(u.id);
        }
      }
    }
    if (!ability || eligibleIds.length === 0) return;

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
          radius: ability.splashRadius || 28,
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
            el.placementStatusLabel.textContent = `📍 Place ${bName} — tap/drag map`;
          } else if (pm.valid) {
            el.placementStatusLabel.textContent = `✅ ${bName} (${pm.tileX},${pm.tileY})`;
          } else {
            el.placementStatusLabel.textContent = `❌ ${pm.reason}`;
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
      el.arenaPromptText.textContent = 'Tap map to set Rally Point';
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
    if (this._el.guideModalTitle) {
      this._el.guideModalTitle.textContent = inMatch
        ? '⏸ PAUSE & FIELD GUIDE'
        : '📖 TECH TREE & HOW TO PLAY';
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
          <h4>🎯 3-Minute Victory Rules</h4>
          <ul>
            <li><b>0:00 – 3:30 Regulation:</b> Harvest Minerals &amp; Gas, expand to flank Gold nodes, capture the center Watchtower for bonus Energy!</li>
            <li><b>3:30 – 4:30 2X Overtime:</b> Double resource &amp; energy speed! Sudden Death!</li>
            <li><b>4:30+ Tiebreaker:</b> Main bases lose HP fast until one falls!</li>
          </ul>
        </div>
        <div class="guide-box">
          <h4>📱 Two-Thumb Mobile Controls</h4>
          <ul>
            <li><b>[BASE &amp; BUILD]:</b> Use quick-select pills (HQ, Barracks, etc.) so you never hunt buildings! Tap <b>+ Construct</b> to place buildings on the green grid.</li>
            <li><b>[ARMY]:</b> Tap troop cards (or <b>ALL ARMY</b>) to multi-select, choose <b>All / 1 Scout / 50% Split / Squad A/B</b>, then <b>tap anywhere on the map</b> to send them straight there!</li>
            <li><b>Auto-Gate Depots:</b> Vanguard Supply Depots automatically lower for friendly ground troops and block enemy ground troops!</li>
          </ul>
        </div>
      `;
      return;
    }

    const faction = FACTIONS[this._guideTab];
    if (!faction) return;

    const bHtml = Object.values(faction.buildings)
      .map((b) => {
        const req = b.requires?.length
          ? ` · Req: ${b.requires.map((r) => faction.buildings[r]?.name || r).join(', ')}`
          : '';
        return `<li><b>${escapeHtml(b.icon)} ${escapeHtml(b.name)}</b> (${b.tileW}x${b.tileH}) — 💎${b.mineralCost}${b.gasCost ? ` 🧪${b.gasCost}` : ''}${escapeHtml(req)}</li>`;
      })
      .join('');

    const uHtml = Object.values(faction.units)
      .map((u) => {
        const ab = u.ability ? ` · Power: <i>${escapeHtml(u.ability.name)}</i>` : '';
        return `<li><b>${escapeHtml(u.icon)} ${escapeHtml(u.name)}</b> — 💎${u.mineralCost}${u.gasCost ? ` 🧪${u.gasCost}` : ''} · 🏠${u.supplyCost} · ${escapeHtml(u.role)}${ab}</li>`;
      })
      .join('');

    const upHtml = Object.values(faction.upgrades)
      .map(
        (up) =>
          `<li><b>${escapeHtml(up.icon)} ${escapeHtml(up.name)}</b> — 💎${up.mineralCost} 🧪${up.gasCost} (${escapeHtml(up.description)})</li>`
      )
      .join('');

    body.innerHTML = `
      <div class="guide-box">
        <h4>🏗️ Structures (${escapeHtml(faction.name)})</h4>
        <ul>${bHtml}</ul>
      </div>
      <div class="guide-box">
        <h4>⚔️ Units</h4>
        <ul>${uHtml}</ul>
      </div>
      <div class="guide-box">
        <h4>🔬 Tech Upgrades</h4>
        <ul>${upHtml}</ul>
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
      el.postmatchBanner.textContent = won ? '🏆 VICTORY!' : '💥 DEFEAT!';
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
        ['💎 Minerals', myStats.mineralsHarvested || 0, enStats.mineralsHarvested || 0],
        ['🧪 Gas', myStats.gasHarvested || 0, enStats.gasHarvested || 0],
        ['🪖 Trained', myStats.unitsTrained || 0, enStats.unitsTrained || 0],
        ['💀 Lost', myStats.unitsLost || 0, enStats.unitsLost || 0],
        ['🏗️ Built', myStats.buildingsBuilt || 0, enStats.buildingsBuilt || 0],
        ['💥 Damage', Math.round(myStats.damageDealt || 0), Math.round(enStats.damageDealt || 0)],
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
      el.btnRematch.textContent = '🔄 REMATCH';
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
      svg.innerHTML = `<text x="160" y="60" text-anchor="middle" font-size="12" font-weight="900" fill="#64748b">No army history recorded</text>`;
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
