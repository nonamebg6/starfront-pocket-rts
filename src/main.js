import { BALANCE } from '../balance.js';
import { ENTITY_KINDS, MATCH_PHASE, MATCH_STATUS, ORDER_TYPES, TILE_SIZE } from './data/constants.js';
import { getBuildingDef, getFaction, getUnitDef, resolveFactionId } from './data/factions.js';
import { getMap, resolveMapId } from './data/maps.js';
import { GameWorld } from './sim/GameWorld.js';
import { Pathing } from './sim/Pathing.js';
import { AICommander } from './ai/AICommander.js';
import { SoundEngine } from './audio/SoundEngine.js';
import { NetClient } from './net/NetClient.js';
import { ArenaRenderer } from './render/ArenaRenderer.js';
import { findClosestVisibleEnemyNear, InputController } from './input/InputController.js';
import { HUDController, parseInviteRoomCode, resolveInitialLobbyMode } from './ui/HUDController.js';
import {
  getNextTutorialPartId,
  getTutorialPart,
  setupTutorialWorld,
  TutorialController,
} from './ui/TutorialController.js';
import { TelemetryClient } from './telemetry.js';

const AUDIO_KIND_MAP = {
  building_complete: 'building_complete',
  overtime_start: 'overtime',
  tiebreaker_start: 'tiebreaker',
  ui_queue: 'click',
  ui_cancel: 'cancel',
};

function classifyCommandErrorAudio(reason) {
  const msg = String(reason || '');
  if (/mineral|gas|resource/i.test(msg)) return 'error_resources';
  if (/capacity|supply/i.test(msg)) return 'error_supply';
  return 'error';
}

function normalizeAudioEvents(events) {
  if (!Array.isArray(events) || events.length === 0) return [];
  return events.map((ev) => {
    if (!ev || typeof ev !== 'object') return ev;
    const raw = String(ev.kind || ev.type || '');
    if (raw.startsWith('attack_')) {
      return { ...ev, kind: raw.slice(7) };
    }
    if (AUDIO_KIND_MAP[raw]) {
      return { ...ev, kind: AUDIO_KIND_MAP[raw] };
    }
    return ev;
  });
}

function adaptSnapshotForRenderer(snapshot) {
  if (!snapshot) return null;

  const rawEntities = snapshot.entities || [];
  let entities = rawEntities;
  for (let i = 0; i < rawEntities.length; i++) {
    const ent = rawEntities[i];
    if ((ent.kind === ENTITY_KINDS.BUILDING || ent.tileW != null) && ent.rallyPoint && (ent.rallyX !== ent.rallyPoint.x || ent.rallyY !== ent.rallyPoint.y)) {
      if (entities === rawEntities) entities = rawEntities.slice();
      entities[i] = {
        ...ent,
        rallyX: ent.rallyPoint.x,
        rallyY: ent.rallyPoint.y,
      };
    }
  }

  const rawProjectiles = snapshot.projectiles || [];
  let projectiles = rawProjectiles;
  for (let i = 0; i < rawProjectiles.length; i++) {
    const p = rawProjectiles[i];
    if (!p.projectileType) {
      if (projectiles === rawProjectiles) projectiles = rawProjectiles.slice();
      projectiles[i] = {
        ...p,
        projectileType: p.kind === 'glaive_bounce' ? 'glaive' : p.kind || 'laser',
      };
    }
  }

  const rawEffects = snapshot.effects || [];
  let effects = rawEffects;
  for (let i = 0; i < rawEffects.length; i++) {
    const fx = rawEffects[i];
    if (fx.maxDuration == null) {
      if (effects === rawEffects) effects = rawEffects.slice();
      effects[i] = {
        ...fx,
        maxDuration: fx.duration ?? 0.35,
      };
    }
  }

  if (entities === rawEntities && projectiles === rawProjectiles && effects === rawEffects) {
    return snapshot;
  }

  return {
    ...snapshot,
    entities,
    projectiles,
    effects,
  };
}

class StarfrontApp {
  constructor() {
    this.canvas = document.getElementById('battle-canvas');
    this.sound = new SoundEngine();
    this.renderer = new ArenaRenderer(this.canvas);
    this.net = new NetClient();
    this.telemetry = new TelemetryClient();

    this.mode = null; // 'ai' | 'mp'
    this.world = null;
    this.ai = null;
    this.tutorial = null;
    this.testSettings = null;
    this.viewerTeam = 0;
    this.mpPathing = null;
    this.mpFactionIds = ['vanguard', 'swarm'];
    this.mpMapId = 'twin_bridges';
    this.currentSnapshot = null;
    this.paused = false;

    this._rafId = null;
    this._lastFrameMs = 0;
    this._lastLobbyConfig = null;
    this._lastResolvedMatch = null;
    this._tutAutoNextTimer = null;
    this._matchLaunchSeq = 0;
    this._appReady = false;
    this._wasBackgrounded = false;
    this._lastResumeRecoveryMs = 0;
    this._endedFramePainted = false;
    this._lastTutorialPollMs = 0;
    this._activeLocalMatchMeta = null;
    this._matchTelemetrySent = false;
    this._tutorialPartStartedAt = 0;
    this._tutorialStepEnteredAt = 0;
    this._guideModalEl = document.getElementById('guide-modal');
    this._testSettingsModalEl = document.getElementById('test-settings-modal');
    this._tutorialBannerEl = document.getElementById('tutorial-banner');

    this.hud = new HUDController({
      onUiSound: (kind) => {
        this.sound.unlock();
        this.sound.playUi(kind);
      },
      onAudioPreview: (bus, kind) => {
        this.sound.unlock();
        this.sound.playPreview(bus, kind, { bypassCooldown: true });
      },
      onToggleMute: () => {
        this.sound.unlock();
        const nextMuted = !this.sound.isMuted();
        this.sound.setMuted(nextMuted);
        this.hud.syncMutedSetting(nextMuted);
        this.hud.setMuteUI(this.sound.isMuted());
      },
      onSettingsChange: (settings) => {
        if (!settings) return;
        this.sound.unlock();
        this.sound.setMasterVolume((settings.masterVolume ?? 80) / 100);
        this.sound.setMusicVolume((settings.musicVolume ?? 60) / 100);
        this.sound.setSfxVolume((settings.sfxVolume ?? 100) / 100);
        this.sound.setAlertsVolume((settings.alertsVolume ?? 100) / 100);
        this.sound.setUiVolume((settings.uiVolume ?? 100) / 100);
        this.sound.setMuted(Boolean(settings.muted));
        this.hud.setMuteUI(this.sound.isMuted());
        this.telemetry.setEnabled(settings.analyticsEnabled !== false);
      },
      onTestSettingsChange: (patch) => this.updateTestSettings(patch),
      onLobbySelectionChange: () => {
        this._syncIdleWarmupPriority();
        const pf = this.hud?.lobbyConfig?.playerFaction;
        if (pf && pf !== 'random') {
          this.sound.setActiveFaction(pf);
        }
      },
      onLaunchAi: (cfg) => this.startAiMatch(cfg),
      onMpCreateRoom: (cfg) => this.mpCreateRoom(cfg),
      onMpJoinRoom: (code, cfg) => this.mpJoinRoom(code, cfg),
      onMpQuickMatch: (cfg) => this.mpQuickMatch(cfg),
      onMpLeaveRoom: () => this.mpLeaveRoom(),
      onSendCommand: (cmd) => this.dispatchCommand(cmd),
      onConfirmPlacement: (buildingTypeId, tileX, tileY) =>
        this.confirmPlacement(buildingTypeId, tileX, tileY),
      onDragPlaceMove: (clientX, clientY, pointerType) =>
        this.input?.previewPlacementAtClientPoint(clientX, clientY, pointerType),
      onDragPlaceDrop: (clientX, clientY, pointerType) =>
        this.input?.confirmPlacementAtClientPoint(clientX, clientY, pointerType),
      onRematch: () => this.handleRematch(),
      onSurrender: () => this.surrenderMatch(),
      onQuitToLobby: () => this.returnToLobby(),
      onHudInfoOpened: (key) => {
        this.tutorial?.onHudInfoOpened?.(key);
        this._lastTutorialPollMs = 0;
      },
      onArmyDeselected: () => {
        this.tutorial?.onArmyDeselected?.();
        this._lastTutorialPollMs = 0;
      },
      onArmyMicroUsed: (kind) => {
        this.tutorial?.onArmyMicroUsed?.(kind);
        this._lastTutorialPollMs = 0;
      },
      onIdleWorkersSelected: (idleIds) => {
        this.tutorial?.onIdleWorkerButtonClicked?.(idleIds);
        this._lastTutorialPollMs = 0;
      },
      onTutorialBack: () => {
        if (!this.tutorial || !this.world) return;
        this.sound.playUi('click');
        const res = this.tutorial.prevStep(this.world, this.hud.uiState);
        this.hud.updateTutorialBanner(res.state);
      },
      onTutorialSkip: () => {
        if (!this.tutorial || !this.world) return;
        this.sound.playUi('click');
        const prevState = this.tutorial.getState(this.hud.uiState);
        const res = this.tutorial.skipStep(this.world, this.hud.uiState);
        if (res.advanced) {
          this.telemetry.trackEvent('tutorial_step_skipped', {
            partId: prevState.partId,
            partNumber: prevState.partNumber,
            stepId: prevState.stepId,
            stepIndex: prevState.stepIndex,
          });
          this._tutorialStepEnteredAt = Date.now();
        }
        if (res.partCompleted && res.partId) {
          const partDurSec = this._tutorialPartStartedAt
            ? Math.max(0, Math.round((Date.now() - this._tutorialPartStartedAt) / 1000))
            : 0;
          this.telemetry.trackEvent('tutorial_part_completed', {
            partId: res.partId,
            partNumber: prevState.partNumber,
            durationSec: partDurSec,
            viaSkip: true,
          });
          this.hud.markTutorialPartDone(res.partId);
          if (res.nextPartId) {
            this._scheduleTutorialAutoAdvance(res.nextPartId);
          }
        }
        this.hud.updateTutorialBanner(res.state);
        if (!res.state.active) {
          this.renderer.resize();
        }
      },
      onTutorialLobby: () => {
        this._clearTutorialAutoAdvance();
        this.sound.playUi('click');
        const nextPartId = this.tutorial?.getState(this.hud.uiState)?.nextPartId;
        this._returnToTutorialMenuForPart(nextPartId);
      },
      onTutorialNextPart: () => {
        const nextPartId = this.tutorial?.getState(this.hud.uiState)?.nextPartId;
        if (nextPartId && getTutorialPart(nextPartId)?.allowPlayerFactionSelect) {
          this.sound.playUi('confirm');
          this._returnToTutorialMenuForPart(nextPartId);
        } else if (nextPartId) {
          this._launchTutorialPart(nextPartId);
        } else {
          this._clearTutorialAutoAdvance();
          this.sound.playUi('confirm');
          this.returnToLobby();
        }
      },
      onTutorialClose: () => {
        if (!this.tutorial) return;
        const prevState = this.tutorial.getState(this.hud.uiState);
        if (!prevState.finished) {
          this.telemetry.trackEvent('tutorial_dismissed', {
            partId: prevState.partId,
            partNumber: prevState.partNumber,
            stepId: prevState.stepId,
            stepIndex: prevState.stepIndex,
          });
        }
        this._clearTutorialAutoAdvance();
        this.hud.uiState.tutorialSuppressPostMatch = false;
        this.sound.playUi('cancel');
        const st = this.tutorial.dismiss();
        this.hud.updateTutorialBanner(st);
        const matchEnded = this.world?.status === MATCH_STATUS.ENDED;
        this.hud.setTutorialRestoreAvailable(!matchEnded && !st.noAssistance && !st.finished);
        this.renderer.resize();
        if (matchEnded && this.currentSnapshot) {
          this._endedFramePainted = false;
          this.hud.updateFromSnapshot(this.currentSnapshot);
        }
      },
      onTutorialRestore: () => {
        if (!this.tutorial) return;
        this.sound.playUi('confirm');
        const st = this.tutorial.restore(this.hud.uiState);
        this.hud.uiState.tutorialSuppressPostMatch = Boolean(st.nextPartId);
        this.hud.setTutorialRestoreAvailable(false);
        this.hud.updateTutorialBanner(st);
        this.renderer.resize();
      },
    });

    this.input = new InputController(this.canvas, this.renderer, {
      getViewerTeam: () => this.viewerTeam,
      getUiState: () => this.hud.uiState,
      getSnapshot: () => this.currentSnapshot,
      onPlacePreview: (tileX, tileY) => {
        const pm = this.hud.uiState.placementMode;
        if (!pm) return;
        const check = this.validatePlacement(pm.buildingTypeId, tileX, tileY);
        this.hud.updatePlacementPreview(
          check.tileX ?? tileX,
          check.tileY ?? tileY,
          check
        );
      },
      onPlaceConfirm: (tileX, tileY) => {
        const pm = this.hud.uiState.placementMode;
        if (!pm) return;
        const check = this.validatePlacement(pm.buildingTypeId, tileX, tileY);
        const fx = check.tileX ?? tileX;
        const fy = check.tileY ?? tileY;
        this.hud.updatePlacementPreview(fx, fy, check);
        if (check.ok) {
          this.confirmPlacement(pm.buildingTypeId, fx, fy);
        } else {
          this.sound.playUi('error');
        }
      },
      onTargetAbility: (wx, wy) => {
        const ta = this.hud.uiState.targetingAbility;
        if (!ta) return;
        if (ta.kind === 'command') {
          this.dispatchCommand({
            type: 'command_ability',
            abilityId: ta.abilityId,
            target: { x: wx, y: wy },
          });
        } else if (ta.kind === 'unit') {
          this.dispatchCommand({
            type: 'unit_ability',
            unitIds: ta.unitIds || [],
            abilityId: ta.abilityId,
            target: { x: wx, y: wy },
          });
        }
        this.sound.playUi(ta.abilityId);
        this.hud.cancelTransientModes();
      },
      onTargetPreview: (wx, wy) => {
        if (this.hud.uiState.targetingAbility) {
          this.hud.uiState.targetingAbility.x = wx;
          this.hud.uiState.targetingAbility.y = wy;
        }
      },
      onSetRally: (wx, wy) => {
        const bid = this.hud.uiState.selectedBuildingId;
        if (bid) {
          const entities = this.currentSnapshot?.entities || [];
          const selB = entities.find((e) => e.id === bid);
          this.dispatchCommand({
            type: 'set_rally',
            buildingId: bid,
            x: wx,
            y: wy,
          });
          this.sound.playUi('rally');
          if (selB?.factionId === 'lotus' && !selB.isMainBase) {
            const warpRadius = getFaction('lotus')?.warpRadius || 130;
            const inWarpField = entities.some(
              (e) =>
                e.kind === ENTITY_KINDS.BUILDING &&
                e.team === selB.team &&
                e.isConstructed &&
                (e.isWarpAnchor || e.typeId === 'shrine' || e.typeId === 'monastery') &&
                Math.hypot(wx - e.x, wy - e.y) <= warpRadius
            );
            this.hud.showToast(
              inWarpField
                ? 'Warp Point Set! (Instant Spawn)'
                : 'Edge-Warp + Walk Rally Set!',
              inWarpField ? 1500 : 1900
            );
          } else {
            this.hud.showToast('Rally Point Updated!', 1300);
          }
        }
        this.hud.uiState.settingRally = false;
        this.hud.cancelTransientModes();
      },
      onArmyMapTap: (wx, wy, hitEnemyId, hitResource) => {
        // In landscape dual-panel, tapping empty map ground also returns the left Base panel to Construction
        if (
          hitEnemyId == null &&
          hitResource == null &&
          this.hud.isDesktopDualPanel() &&
          (this.hud.uiState.selectedBuildingId != null || this.hud.uiState.baseSubMode !== 'construct')
        ) {
          this.hud.deselectBuildingToConstruct();
        }
        const unitIds = Array.from(this.hud.uiState.selectedUnitIds);
        if (unitIds.length === 0) return;

        const snap = this.currentSnapshot;
        const entityById = new Map();
        for (const ent of snap?.entities || []) {
          entityById.set(ent.id, ent);
        }
        const workerIds = [];
        const combatIds = [];
        for (const id of unitIds) {
          const ent = entityById.get(id);
          if (ent?.isWorker) workerIds.push(id);
          else combatIds.push(id);
        }

        const orderMode = this.hud.uiState.orderMode || ORDER_TYPES.ATTACK_MOVE;
        const enemyCheckRadius = BALANCE.combat.smartAttackMoveEnemyRadius ?? 95;

        // A. Direct tap on enemy entity (when not explicitly in Move mode)
        if (hitEnemyId != null && orderMode !== ORDER_TYPES.MOVE) {
          this.renderer.addTapMarker?.(wx, wy, 'attack');
          this.dispatchCommand({
            type: 'command_units',
            unitIds,
            order: { type: ORDER_TYPES.ATTACK_TARGET, targetId: hitEnemyId, x: wx, y: wy },
          });
          this.sound.playUi('attack_move');
          return;
        }

        // B. Resource tap with selected workers -> return workers to mining!
        if (hitResource != null && workerIds.length > 0) {
          if (hitResource.kind === 'gas' && !hitResource.hasFriendlyExtractor) {
            this.sound.playUi('error');
            const fac = getFaction(this.currentSnapshot?.factionId);
            const gasName = fac ? getBuildingDef(fac.id, fac.gasBuilding)?.name : null;
            this.hud.showToast(`Build a ${gasName || 'Gas Extractor'} on Gas first!`, 1800);
            if (combatIds.length === 0) return;
          } else {
            this.renderer.addTapMarker?.(wx, wy, 'harvest');
            this.dispatchCommand({
              type: 'command_units',
              unitIds: workerIds,
              order: {
                type: ORDER_TYPES.HARVEST,
                targetResourceId: hitResource.resourceId,
                x: wx,
                y: wy,
              },
            });
            this.sound.playUi('confirm');
            if (combatIds.length > 0) {
              if (orderMode === ORDER_TYPES.MOVE) {
                this.dispatchCommand({
                  type: 'command_units',
                  unitIds: combatIds,
                  order: { type: ORDER_TYPES.MOVE, x: wx, y: wy },
                });
              } else {
                const closestTarget = this._findSmartAttackTargetNear(wx, wy, enemyCheckRadius, combatIds, entityById);
                if (closestTarget) {
                  this.dispatchCommand({
                    type: 'command_units',
                    unitIds: combatIds,
                    order: {
                      type: ORDER_TYPES.ATTACK_TARGET,
                      targetId: closestTarget.id,
                      x: closestTarget.x,
                      y: closestTarget.y,
                    },
                  });
                } else {
                  const combatOrder = this._hasVisibleEnemyNear(wx, wy, enemyCheckRadius)
                    ? ORDER_TYPES.ATTACK_MOVE
                    : ORDER_TYPES.MOVE;
                  this.dispatchCommand({
                    type: 'command_units',
                    unitIds: combatIds,
                    order: { type: combatOrder, x: wx, y: wy },
                  });
                }
              }
            }
            return;
          }
        }

        const targetIds = hitResource != null && workerIds.length > 0 ? combatIds : unitIds;
        if (targetIds.length === 0) return;

        // C. Explicit Move mode OR Smart Attack-Move:
        //    - Within enemyCheckRadius of visible enemies -> target the closest enemy to the click!
        //    - Far from visible enemies (or Move mode) -> Move to disengage cleanly.
        if (orderMode !== ORDER_TYPES.MOVE) {
          const closestTarget = this._findSmartAttackTargetNear(
            wx,
            wy,
            enemyCheckRadius,
            targetIds,
            entityById
          );
          if (closestTarget) {
            this.renderer.addTapMarker?.(closestTarget.x, closestTarget.y, 'attack');
            this.dispatchCommand({
              type: 'command_units',
              unitIds: targetIds,
              order: {
                type: ORDER_TYPES.ATTACK_TARGET,
                targetId: closestTarget.id,
                x: closestTarget.x,
                y: closestTarget.y,
              },
            });
            this.sound.playUi('attack_move');
            return;
          }
          if (this._hasVisibleEnemyNear(wx, wy, enemyCheckRadius)) {
            this.renderer.addTapMarker?.(wx, wy, 'attack');
            this.dispatchCommand({
              type: 'command_units',
              unitIds: targetIds,
              order: { type: ORDER_TYPES.ATTACK_MOVE, x: wx, y: wy },
            });
            this.sound.playUi('attack_move');
            return;
          }
        }

        this.renderer.addTapMarker?.(wx, wy, 'move');
        this.dispatchCommand({
          type: 'command_units',
          unitIds: targetIds,
          order: { type: ORDER_TYPES.MOVE, x: wx, y: wy },
        });
        this.sound.playUi('move');
      },
      onSelectBuilding: (buildingId) => {
        this.sound.playUi('select');
        this.hud.selectBuilding(buildingId);
        this.tutorial?.onBuildingSelected?.(buildingId);
        this._lastTutorialPollMs = 0;
      },
      onLassoChange: (rect) => {
        this.hud.uiState.lassoRect = rect;
      },
      onLassoSelect: (unitIds, isDrag = false) => {
        if (unitIds?.length) {
          this.sound.playUi('select');
          this.hud.applyLassoSelection(unitIds);
          this.tutorial?.onUnitSelectedOnMap?.(unitIds, isDrag);
          if (isDrag) {
            this.tutorial?.onLassoSelected?.(unitIds);
          }
          this._lastTutorialPollMs = 0;
        } else {
          this.hud.deselectArmy();
        }
      },
      onSelectUnitTypeOnly: (typeId) => {
        this.sound.playUi('confirm');
        this.hud.selectOnlyUnitType(typeId);
        this.tutorial?.onUnitSelectedOnMap?.([typeId], false);
      },
      onMapEmptyTap: () => {
        if (
          this.hud.uiState.selectedBuildingId != null ||
          this.hud.uiState.baseSubMode !== 'construct'
        ) {
          this.sound.playUi('click');
          this.hud.deselectBuildingToConstruct();
        }
      },
      onCancelMode: () => {
        this.sound.playUi('cancel');
        this.hud.cancelTransientModes();
      },
      onPlacementDragChange: (active) => {
        this.hud.setDeckDragCancelVisible(active);
      },
      onPlacementCancelHover: (over) => {
        this.hud.setDeckDragCancelHover(over);
      },
      onShortcut: (action) => {
        if (action === 'tab_base') this.hud.openConstructMenu();
        else if (action === 'tab_army') this.hud.setActiveTab('army');
        else if (action === 'order_attack_move') this.hud.setOrderMode(ORDER_TYPES.ATTACK_MOVE);
        else if (action === 'order_move') this.hud.setOrderMode(ORDER_TYPES.MOVE);
        else if (action === 'order_hold') this.hud.setOrderMode(ORDER_TYPES.HOLD);
      },
    });

    this._wireNetworkEvents();
    this._bindGlobalListeners();
    this._registerServiceWorker();
    const inviteRoomCode = parseInviteRoomCode(window.location?.search || '');
    if (inviteRoomCode) {
      this._initialModeResolved = true;
      this.hud.applyInviteRoomCode(inviteRoomCode);
      this._stripInviteQueryParam();
    } else {
      this._initFirstVisitStartupMode();
    }
    this._startPresenceHeartbeat();
    const initialSettings = this.hud.getSettings();
    this.telemetry.setEnabled(initialSettings.analyticsEnabled !== false);
    this.telemetry.installLifecycleHooks();
    this.telemetry.trackEvent('session_start', {
      ...this.telemetry.getDeviceContext(),
      inviteJoin: Boolean(inviteRoomCode),
    });
    this.sound.setMasterVolume((initialSettings.masterVolume ?? 80) / 100);
    this.sound.setMusicVolume((initialSettings.musicVolume ?? 60) / 100);
    this.sound.setSfxVolume((initialSettings.sfxVolume ?? 100) / 100);
    this.sound.setAlertsVolume((initialSettings.alertsVolume ?? 100) / 100);
    this.sound.setUiVolume((initialSettings.uiVolume ?? 100) / 100);
    this.sound.setMuted(Boolean(initialSettings.muted));
    if (this.hud?.lobbyConfig?.playerFaction && this.hud.lobbyConfig.playerFaction !== 'random') {
      this.sound.setActiveFaction(this.hud.lobbyConfig.playerFaction);
    }
    this.sound.setMusicState('lobby');
    this.hud.setMuteUI(this.sound.isMuted());
    this._bootstrapApp();
  }

  _syncIdleWarmupPriority() {
    const cfg = this.hud?.lobbyConfig;
    if (!cfg) return;
    const factions = [];
    if (cfg.playerFaction && cfg.playerFaction !== 'random') {
      factions.push(cfg.playerFaction);
    }
    if (cfg.aiFaction && cfg.aiFaction !== 'random') {
      factions.push(cfg.aiFaction);
    }
    const mapId = cfg.mapId && cfg.mapId !== 'random' ? cfg.mapId : 'twin_bridges';
    this.renderer.setIdlePriority({ factions, mapId });
  }

  async _bootstrapApp() {
    const bootSeq = this._matchLaunchSeq;
    this.hud.showLoadingScreen({
      mode: 'startup',
      subtitle: 'Preparing Command Deck',
      status: 'Initializing Starfront...',
      progress: 8,
    });
    try {
      await this.renderer.prepareStartupAssets({
        onProgress: (pct, label) => {
          if (bootSeq === this._matchLaunchSeq && !this._appReady) {
            this.hud.updateLoadingProgress(pct, label);
          }
        },
      });
    } catch {
      // Non-fatal: continue into lobby with procedural fallbacks if needed
    }
    this._appReady = true;
    this._syncIdleWarmupPriority();
    if (bootSeq === this._matchLaunchSeq) {
      this.hud.hideLoadingScreen();
      if (this.hud.uiState.screen === 'lobby') {
        this.renderer.startIdleWarmup();
      }
    }
  }

  _hasVisibleEnemyNear(wx, wy, radius) {
    return Boolean(
      findClosestVisibleEnemyNear(this.currentSnapshot?.entities, this.viewerTeam, wx, wy, radius)
    );
  }

  _findSmartAttackTargetNear(wx, wy, radius, unitIds, entityById) {
    const snap = this.currentSnapshot;
    if (!snap) return null;
    let canHitAir = false;
    let canHitGround = false;
    for (const id of unitIds || []) {
      const ent = entityById?.get(id);
      if (!ent) continue;
      const uDef = getUnitDef(ent.factionId || snap.factionId, ent.typeId);
      const atk = ent.isSieged && uDef?.siegeAttack ? uDef.siegeAttack : uDef?.attack;
      if (!atk) continue;
      if (atk.canTargetAir) canHitAir = true;
      if (atk.canTargetGround) canHitGround = true;
    }
    if (!canHitAir && !canHitGround) return null;
    return findClosestVisibleEnemyNear(snap.entities, this.viewerTeam, wx, wy, radius, {
      canHitAir,
      canHitGround,
    });
  }

  _syncViewportSize() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const activeTag = document.activeElement?.tagName;
    const keyboardLikelyOpen = activeTag === 'INPUT' || activeTag === 'TEXTAREA';
    if (!keyboardLikelyOpen) {
      const vh = Math.round(window.visualViewport?.height || window.innerHeight || 0);
      if (vh >= 240) {
        document.documentElement.style.setProperty('--app-height', `${vh}px`);
      }
    }
    this.renderer?.resize();
  }

  _recoverDomImages() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    const now = Date.now();
    document.querySelectorAll('img').forEach((img) => {
      const origSrc = img.dataset.starfrontSrc || img.getAttribute('src');
      if (!origSrc) return;
      if (!img.dataset.starfrontSrc) {
        img.dataset.starfrontSrc = origSrc;
      }
      if (img.complete && img.naturalWidth === 0) {
        const lastRetry = Number(img.dataset.starfrontRetryAt || 0);
        if (now - lastRetry < 1000) return;
        img.dataset.starfrontRetryAt = String(now);
        img.removeAttribute('src');
        const restore = () => {
          if (!img.getAttribute('src')) {
            img.setAttribute('src', origSrc);
          }
        };
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(restore);
        } else {
          setTimeout(restore, 0);
        }
      } else if (img.complete && img.naturalWidth > 0) {
        img.decode?.().catch(() => {});
      }
    });
  }

  _getActiveMatchRecoveryContext() {
    if (this.mode === 'ai' && this.world) {
      return {
        factions: this.world.teamFactions,
        mapId: this.world.mapId,
        viewerTeam: this.viewerTeam,
        bothViews: Boolean(this.testSettings?.enabled),
        resumeIdleWarmup: false,
      };
    }
    if (this.mode === 'mp') {
      return {
        factions: this.mpFactionIds,
        mapId: this.mpMapId,
        viewerTeam: this.viewerTeam,
        bothViews: false,
        resumeIdleWarmup: false,
      };
    }
    return {
      factions: null,
      mapId: null,
      viewerTeam: 0,
      bothViews: false,
      resumeIdleWarmup: Boolean(this._appReady && this.hud?.uiState?.screen === 'lobby'),
    };
  }

  _repaintCurrentFrameIfAvailable() {
    if (this.hud?.uiState?.screen !== 'game') return;
    if (this.mode === 'ai' && this.world) {
      const snap = adaptSnapshotForRenderer(this.world.serializeForTeam(this.viewerTeam));
      this.currentSnapshot = snap;
      this.renderer.render(snap, this.hud.uiState);
    } else if (this.currentSnapshot) {
      this.renderer.render(this.currentSnapshot, this.hud.uiState);
    }
  }

  _handleAppBackground() {
    this._wasBackgrounded = true;
    this.sound.suspendForBackground();
    this.renderer?.pauseIdleWarmup();
  }

  _handleAppResume({ forceAll = false } = {}) {
    const now = Date.now();
    if (!forceAll && !this._wasBackgrounded && now - this._lastResumeRecoveryMs < 400) {
      return;
    }
    this._wasBackgrounded = false;
    this._lastResumeRecoveryMs = now;

    this.sound.resumeFromBackground();
    this._syncViewportSize();
    this._recoverDomImages();

    const ctx = this._getActiveMatchRecoveryContext();
    this.renderer
      ?.recoverAfterResume({
        ...ctx,
        forceAll,
        onRebaked: () => this._repaintCurrentFrameIfAvailable(),
      })
      ?.then(() => this._repaintCurrentFrameIfAvailable())
      ?.catch(() => {});

    this._repaintCurrentFrameIfAvailable();
  }

  _bindGlobalListeners() {
    const unlockOnce = () => {
      if (this.sound.isMuted() || this.sound.getMasterVolume() <= 0) return;
      this.sound.unlock();
      if (this.sound.isContextRunning?.()) {
        window.removeEventListener('pointerdown', unlockOnce);
        window.removeEventListener('keydown', unlockOnce);
      }
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });

    this.renderer?.setContextRestoredHandler?.(() => {
      this._handleAppResume({ forceAll: true });
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this._handleAppBackground();
      } else {
        this._handleAppResume();
      }
    });
    window.addEventListener('pagehide', () => {
      this._handleAppBackground();
    });
    window.addEventListener('pageshow', (e) => {
      if (e?.persisted || this._wasBackgrounded) {
        this._handleAppResume({ forceAll: Boolean(e?.persisted) });
      }
    });
    window.addEventListener('online', () => {
      this._handleAppResume();
    });

    let resizeRaf = null;
    const scheduleViewportSync = () => {
      if (resizeRaf !== null) return;
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = null;
        this._syncViewportSize();
      });
    };

    window.addEventListener('resize', scheduleViewportSync);
    window.addEventListener('orientationchange', () => {
      scheduleViewportSync();
      window.setTimeout(scheduleViewportSync, 140);
    });
    window.visualViewport?.addEventListener('resize', scheduleViewportSync);
    document.addEventListener('fullscreenchange', () => {
      scheduleViewportSync();
      window.setTimeout(scheduleViewportSync, 140);
    });
    document.addEventListener('webkitfullscreenchange', () => {
      scheduleViewportSync();
      window.setTimeout(scheduleViewportSync, 140);
    });

    const arenaWrap = document.getElementById('arena-wrap');
    if (arenaWrap && typeof ResizeObserver !== 'undefined') {
      this._arenaResizeObserver = new ResizeObserver(() => {
        this.renderer?.resize();
      });
      this._arenaResizeObserver.observe(arenaWrap);
    }

    this._syncViewportSize();
  }

  _createPresenceSid() {
    try {
      const bytes = new Uint8Array(10);
      window.crypto.getRandomValues(bytes);
      return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return `tab_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
    }
  }

  _getPresenceIdentity() {
    const SID_KEY = 'starfront_presence_sid_v1';
    const GEN_KEY = 'starfront_presence_gen_v1';
    let sid = '';
    let gen = 1;
    try {
      const storedSid = window.sessionStorage?.getItem(SID_KEY);
      if (storedSid && /^[A-Za-z0-9_-]{8,40}$/.test(storedSid)) {
        sid = storedSid;
      } else {
        sid = this._createPresenceSid();
        window.sessionStorage?.setItem(SID_KEY, sid);
      }
      const prevGen = Number.parseInt(window.sessionStorage?.getItem(GEN_KEY) || '0', 10);
      gen = Number.isFinite(prevGen) && prevGen > 0 ? prevGen + 1 : 1;
      window.sessionStorage?.setItem(GEN_KEY, String(gen));
    } catch {
      sid = sid || this._createPresenceSid();
      gen = 1;
    }
    return { sid, gen };
  }

  _stripInviteQueryParam() {
    try {
      const url = new URL(window.location.href);
      if (!url.searchParams.has('room')) return;
      url.searchParams.delete('room');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, '', nextUrl);
    } catch {
      // Ignore history API restrictions
    }
  }

  _initFirstVisitStartupMode() {
    const VISITED_KEY = 'starfront_has_visited_v1';
    let isFirstVisit = false;
    try {
      const visited = window.localStorage?.getItem(VISITED_KEY);
      if (!visited) {
        isFirstVisit = true;
        window.localStorage?.setItem(VISITED_KEY, '1');
      }
    } catch {
      isFirstVisit = false;
    }

    if (isFirstVisit) {
      this._initialModeResolved = true;
      this.hud.setLobbyMode(resolveInitialLobbyMode({ isFirstVisit: true }));
    } else {
      this._initialModeResolved = false;
    }
  }

  _startPresenceHeartbeat() {
    const { sid, gen } = this._getPresenceIdentity();
    this._presenceSid = sid;
    this._presenceGen = gen;
    const ping = async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const res = await fetch(
          `/api/presence?sid=${encodeURIComponent(this._presenceSid)}&gen=${this._presenceGen}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (typeof data?.online === 'number') {
          this.hud.setOnlineCount(data.online);
          if (!this._initialModeResolved) {
            this._initialModeResolved = true;
            if (!this.hud.hasUserChosenLobbyMode() && this.hud.uiState.screen === 'lobby') {
              this.hud.setLobbyMode(
                resolveInitialLobbyMode({ isFirstVisit: false, onlineCount: data.online })
              );
            }
          }
        }
      } catch {
        // Offline / static file fallback: leave current pill untouched
      }
    };

    ping();
    this._presenceTimer = window.setInterval(ping, 18000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        ping();
      }
    });
    window.addEventListener('pagehide', () => {
      try {
        fetch(
          `/api/presence?sid=${encodeURIComponent(this._presenceSid)}&gen=${this._presenceGen}&leave=1`,
          {
            keepalive: true,
            cache: 'no-store',
          }
        ).catch(() => {});
      } catch {
        // Ignore unload errors
      }
    });
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      const hadController = Boolean(navigator.serviceWorker.controller);
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || refreshing) return;
        refreshing = true;
        window.location.reload();
      });
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((reg) => reg?.update?.().catch(() => {}))
        .catch(() => {});
    }
  }

  _wireNetworkEvents() {
    this.net.on('room_created', (msg) => {
      this.hud.clearMpError();
      this.telemetry.trackEvent('mp_room_created', {
        mapId: msg.mapId || 'unknown',
        faction: msg.faction || 'unknown',
      });
      const mapName = getMap(msg.mapId)?.name || 'Arena';
      this.hud.setMpRoomState({
        visible: true,
        code: msg.code,
        status: `Room Ready (${mapName})! Share code & wait for opponent...`,
      });
    });

    this.net.on('room_joined', (msg) => {
      this.hud.clearMpError();
      this.telemetry.trackEvent('mp_room_joined', {
        mapId: msg.mapId || 'unknown',
        faction: msg.faction || 'unknown',
        team: msg.team === 1 ? 1 : 0,
      });
      this.hud.setMpRoomState({
        visible: true,
        code: msg.code,
        status: 'Opponent connected! Starting match...',
      });
    });

    this.net.on('quick_match_queued', (msg) => {
      this.hud.clearMpError();
      this.telemetry.trackEvent('mp_quick_match_queued', {
        faction: msg?.faction || 'unknown',
      });
      this.hud.setMpRoomState({
        visible: true,
        code: 'AUTO',
        status: 'In Quick Match queue... waiting for opponent',
      });
    });

    this.net.on('match_start', async (msg) => {
      const launchSeq = ++this._matchLaunchSeq;
      this._stopLoop();
      this.renderer.pauseIdleWarmup();
      this.mode = 'mp';
      this.world = null;
      this.ai = null;
      this.tutorial = null;
      this.testSettings = null;
      this.viewerTeam = msg.team === 1 ? 1 : 0;
      this.mpMapId = msg.mapId || 'twin_bridges';
      this.mpFactionIds = [
        msg.team0Faction || 'vanguard',
        msg.team1Faction || 'swarm',
      ];
      const map = getMap(this.mpMapId) || getMap('twin_bridges');
      this.mpPathing = new Pathing(map);

      const needsLoad = !this.renderer.isMatchReady({
        factions: this.mpFactionIds,
        mapId: this.mpMapId,
        viewerTeam: this.viewerTeam,
      });

      if (needsLoad) {
        this.hud.showLoadingScreen({
          mode: 'battle',
          subtitle: '1v1 Live Match',
          status: 'Preparing Battlefield...',
          progress: 6,
          factions: [
            this.mpFactionIds[this.viewerTeam],
            this.mpFactionIds[1 - this.viewerTeam],
          ],
          arenaName: map?.name || this.mpMapId,
        });
      }

      this.hud.setAiMatchInfo(null);
      this.hud.setTestSettingsState(null);
      this.hud.setMpRoomState({ visible: false });
      this.hud.showGameScreen();
      this.renderer.resize();
      this.input.attach();
      this._startLoop();

      if (needsLoad) {
        await Promise.race([
          this.renderer.prepareMatchAssets({
            factions: this.mpFactionIds,
            mapId: this.mpMapId,
            viewerTeam: this.viewerTeam,
            onProgress: (pct, label) => {
              if (launchSeq === this._matchLaunchSeq) {
                this.hud.updateLoadingProgress(pct, label);
              }
            },
          }),
          new Promise((r) => setTimeout(r, 12000)),
        ]);
        if (launchSeq !== this._matchLaunchSeq) return;
        this.renderer.resize();
        this.hud.hideLoadingScreen();
      }

      this.sound.setActiveFaction(this.mpFactionIds[this.viewerTeam]);
      this.sound.setPaused(false);
      this.sound.setMusicState('battle');
      this.sound.playUi('match_start');
      this.telemetry.trackEvent('match_started', {
        mode: '1v1',
        mapId: this.mpMapId,
        faction: this.mpFactionIds[this.viewerTeam],
        enemyFaction: this.mpFactionIds[1 - this.viewerTeam],
      });
    });

    this.net.on('rematch_voted', (msg) => {
      if (msg.team !== this.viewerTeam) {
        this.hud.setPostMatchMpStatus('Opponent voted for Rematch! Tap REMATCH to start!', false);
      }
    });

    this.net.on('opponent_left', (msg) => {
      if (this.hud.uiState.screen === 'game') {
        const snap = this.currentSnapshot || {};
        if (snap.status !== MATCH_STATUS.ENDED) {
          this._stopLoop();
          this.sound.setMusicState('none');
          const endedSnap = {
            ...snap,
            status: MATCH_STATUS.ENDED,
            viewerTeam: this.viewerTeam,
            winnerTeam: msg?.winnerTeam ?? this.viewerTeam,
            winReason: msg?.winReason || 'disconnect',
          };
          this.currentSnapshot = endedSnap;
          this.hud.cancelTransientModes();
          this.hud.showPostMatch(endedSnap);
        }
        this.hud.setPostMatchMpStatus('Opponent disconnected from match.', true);
      } else {
        this.hud.setMpRoomState({ visible: false });
        this.hud.showMpError('Opponent disconnected from room.');
      }
    });

    this.net.on('cmd_ack', (msg) => {
      if (msg && msg.ok === false && msg.reason) {
        this.sound.playUi(classifyCommandErrorAudio(msg.reason));
        this.hud.showToast(msg.reason, 1400);
      }
    });

    this.net.on('error', (msg) => {
      const message = msg?.message || 'Network error';
      this.hud.showMpError(message);
    });

    this.net.on('close', () => {
      if (this.mode === 'mp' && this.hud.uiState.screen === 'lobby') {
        this.hud.setMpRoomState({ visible: false });
      }
    });
  }

  async _ensureNetConnected() {
    await this.net.connect();
  }

  async mpCreateRoom(cfg) {
    try {
      await this._ensureNetConnected();
      this.net.createRoom({ faction: cfg.playerFaction, mapId: cfg.mapId });
    } catch {
      this.hud.showMpError('Could not connect to multiplayer server.');
    }
  }

  async mpJoinRoom(code, cfg) {
    try {
      await this._ensureNetConnected();
      this.net.joinRoom(code, { faction: cfg.playerFaction });
    } catch {
      this.hud.showMpError('Could not connect to multiplayer server.');
    }
  }

  async mpQuickMatch(cfg) {
    try {
      await this._ensureNetConnected();
      this.net.quickMatch({ faction: cfg.playerFaction, mapId: 'random' });
    } catch {
      this.hud.showMpError('Could not connect to multiplayer server.');
    }
  }

  mpLeaveRoom() {
    this.net.leaveRoom();
    this.hud.setMpRoomState({ visible: false });
  }

  _clearTutorialAutoAdvance() {
    if (this._tutAutoNextTimer != null) {
      clearTimeout(this._tutAutoNextTimer);
      this._tutAutoNextTimer = null;
    }
  }

  _launchTutorialPart(partId) {
    if (!partId) return;
    this._clearTutorialAutoAdvance();
    this.sound.playUi('launch');
    this.hud.lobbyConfig.tutorialPartId = partId;
    this.hud._syncLobbyUI?.();
    this.startAiMatch({
      ...this.hud.lobbyConfig,
      mode: 'tutorial',
      tutorialPartId: partId,
    });
  }

  _returnToTutorialMenuForPart(partId) {
    this._clearTutorialAutoAdvance();
    this.hud.lobbyConfig.mode = 'tutorial';
    if (partId) {
      this.hud.lobbyConfig.tutorialPartId = partId;
    }
    this.hud._syncLobbyUI?.();
    this.returnToLobby();
  }

  _scheduleTutorialAutoAdvance(nextPartId, delayMs = 4000) {
    this._clearTutorialAutoAdvance();
    if (!nextPartId) return;
    this._tutAutoNextTimer = setTimeout(() => {
      this._tutAutoNextTimer = null;
      if (!this.tutorial || this.mode !== 'ai') return;
      if (getTutorialPart(nextPartId)?.allowPlayerFactionSelect) {
        this._returnToTutorialMenuForPart(nextPartId);
      } else {
        this._launchTutorialPart(nextPartId);
      }
    }, delayMs);
  }

  async startAiMatch(cfg, { isRematch = false } = {}) {
    const launchSeq = ++this._matchLaunchSeq;
    this._initialModeResolved = true;
    this._endedFramePainted = false;
    this._lastTutorialPollMs = 0;
    this._clearTutorialAutoAdvance();
    this._stopLoop();
    this.hud.hidePostMatch();
    this.renderer.pauseIdleWarmup();

    const isTesting = cfg.mode === 'test';
    const isTutorial = cfg.mode === 'tutorial';
    const prevResolved = isRematch ? this._lastResolvedMatch : null;
    const tutPart = isTutorial
      ? getTutorialPart(cfg.tutorialPartId || this.hud.lobbyConfig.tutorialPartId || 'part0_orientation')
      : null;
    const isUnassistedTutorialBot = Boolean(isTutorial && tutPart?.noAssistance);
    const playerFaction =
      isTutorial && !tutPart?.allowPlayerFactionSelect
        ? tutPart.faction
        : resolveFactionId(cfg.playerFaction, Math.random, prevResolved?.playerFaction ?? null);
    const aiFaction = isTutorial
      ? tutPart.enemyFaction
      : resolveFactionId(cfg.aiFaction, Math.random, prevResolved?.aiFaction ?? null);
    const chosenMapId = isTutorial
      ? 'twin_bridges'
      : resolveMapId(cfg.mapId, Math.random, prevResolved?.mapId ?? null);
    const matchFactions = [playerFaction, aiFaction];
    const mapObj = getMap(chosenMapId);

    const needsLoad = !this.renderer.isMatchReady({
      factions: matchFactions,
      mapId: chosenMapId,
      viewerTeam: 0,
      bothViews: isTesting,
    });

    if (needsLoad) {
      this.hud.showLoadingScreen({
        mode: 'battle',
        subtitle: isTutorial
          ? tutPart?.title || 'Starfront Academy'
          : isTesting
            ? 'Sandbox Testing'
            : 'Deploying to Arena',
        status: 'Preparing Battlefield...',
        progress: 6,
        factions: matchFactions,
        arenaName: mapObj?.name || chosenMapId,
      });

      await this.renderer.prepareMatchAssets({
        factions: matchFactions,
        mapId: chosenMapId,
        viewerTeam: 0,
        bothViews: isTesting,
        onProgress: (pct, label) => {
          if (launchSeq === this._matchLaunchSeq) {
            this.hud.updateLoadingProgress(pct, label);
          }
        },
      });
      if (launchSeq !== this._matchLaunchSeq) return;
    }

    this._lastLobbyConfig = {
      ...cfg,
      playerFaction:
        isTutorial && !tutPart?.allowPlayerFactionSelect ? tutPart.faction : cfg.playerFaction,
      aiFaction: isTutorial ? tutPart.enemyFaction : cfg.aiFaction,
      tutorialPartId: tutPart?.id || cfg.tutorialPartId,
    };
    this.mode = 'ai';
    this.viewerTeam = 0;
    this.mpPathing = null;

    this.world = new GameWorld({
      team0Faction: playerFaction,
      team1Faction: aiFaction,
      mapId: chosenMapId,
      passiveEnemy: isTesting,
      testingMode: isTesting,
      passiveTeam: isTesting ? 1 : null,
      tutorialMode: isTutorial && !isUnassistedTutorialBot,
    });
    if (isTutorial && tutPart && !isUnassistedTutorialBot) {
      setupTutorialWorld(this.world, tutPart.id);
    }
    this.testSettings = isTesting
      ? {
          enabled: true,
          viewerTeam: 0,
          opponentMode: 'static', // 'static' | 'bot'
          botDifficulty: cfg.difficulty || 'veteran',
          botPersonality: cfg.aiPersonality || 'random',
          fogEnabled: true,
          instantBuild: false,
          zeroCost: false,
          team0Faction: playerFaction,
          team1Faction: aiFaction,
        }
      : null;
    this.ai = isTesting
      ? null
      : isTutorial
        ? isUnassistedTutorialBot
          ? new AICommander(this.world, {
              team: 1,
              difficulty: tutPart.botDifficulty || 'tutorial_easy',
              personality: tutPart.botPersonality || 'balanced',
            })
          : null
        : new AICommander(this.world, {
            team: 1,
            difficulty: cfg.difficulty,
            personality: cfg.aiPersonality || 'random',
            excludeDifficulty: prevResolved?.difficulty ?? null,
            excludePersonality: prevResolved?.personality ?? null,
          });
    this._lastResolvedMatch = {
      playerFaction,
      aiFaction,
      mapId: chosenMapId,
      difficulty: this.ai?.difficulty || null,
      personality: this.ai?.personality || null,
    };
    this.hud.setAiMatchInfo(
      this.ai
        ? {
            difficultyLabel: this.ai.getDifficultyLabel(),
            personalityLabel: this.ai.getPersonalityLabel(),
          }
        : null
    );
    this.tutorial = isTutorial
      ? new TutorialController(this.world, playerFaction, tutPart.id)
      : null;

    this._matchTelemetrySent = false;
    this._activeLocalMatchMeta = {
      matchUid: this.telemetry.createMatchUid(),
      mode: isTutorial ? 'tutorial' : isTesting ? 'sandbox' : 'bot',
      mapRandom: !isTutorial && cfg.mapId === 'random',
      team0Random: !isTutorial && cfg.playerFaction === 'random',
      team1Random: !isTutorial && cfg.aiFaction === 'random',
      aiDifficulty: this.ai?.difficulty || null,
      aiPersonality: this.ai?.personality || null,
      tutorialPartId: tutPart?.id || null,
    };
    this.telemetry.trackEvent('match_started', {
      mode: this._activeLocalMatchMeta.mode,
      mapId: chosenMapId,
      faction: playerFaction,
      enemyFaction: aiFaction,
      isRematch: Boolean(isRematch),
      aiDifficulty: this.ai?.difficulty || undefined,
      aiPersonality: this.ai?.personality || undefined,
      tutorialPartId: tutPart?.id || undefined,
    });
    if (isTutorial && tutPart) {
      this._tutorialPartStartedAt = Date.now();
      this._tutorialStepEnteredAt = this._tutorialPartStartedAt;
      this.telemetry.trackEvent('tutorial_part_started', {
        partId: tutPart.id,
        partNumber: tutPart.number,
        faction: playerFaction,
      });
    } else {
      this._tutorialPartStartedAt = 0;
      this._tutorialStepEnteredAt = 0;
    }

    this.hud.cancelTransientModes();
    this.hud.openConstructMenu();
    this.hud.showGameScreen();
    this.hud.setTutorialRestoreAvailable(false);
    this.hud.setTestSettingsState(this.testSettings);
    this.hud.uiState.tutorialSuppressPostMatch = Boolean(
      isTutorial && tutPart && getNextTutorialPartId(tutPart.id)
    );
    if (this.tutorial && tutPart) {
      this.hud.updateTutorialBanner(this.tutorial.getState(this.hud.uiState));
      if (isUnassistedTutorialBot) {
        this.hud.showCenterBanner(
          'SOLO BATTLE — ON YOUR OWN!',
          'Use everything you learned to defeat the Easy Bot — no hints, no boosts!',
          'solo',
          5200
        );
      }
    } else if (isTesting) {
      const mapLabel = cfg.mapId === 'random' ? ` (${mapObj?.name || chosenMapId})` : '';
      this.hud.showToast(`Testing Mode${mapLabel} — Enemy will not attack!`, 2600);
    } else if (cfg.mapId === 'random') {
      this.hud.showToast(`Random Arena: ${mapObj?.name || chosenMapId}!`, 2200);
    }
    this.renderer.resize();

    // Paint initial frame synchronously before dismissing the loading overlay so Frame 1 is crisp
    const initialSnap = adaptSnapshotForRenderer(this.world.serializeForTeam(this.viewerTeam));
    this.currentSnapshot = initialSnap;
    this.hud.updateFromSnapshot(initialSnap);
    this.renderer.render(initialSnap, this.hud.uiState);
    this.hud.updateTutorialMapTag(
      this.hud.uiState.tutorialBeacon,
      this.renderer.getTutorialBeaconScreenPos()
    );

    if (needsLoad) {
      this.hud.hideLoadingScreen();
    }

    this.input.attach();
    this.sound.setActiveFaction(playerFaction);
    this.sound.setPaused(false);
    this.sound.setMusicState('battle');
    this.sound.playUi('match_start');
    this._startLoop();
  }

  updateTestSettings(patch = {}) {
    if (this.mode !== 'ai' || !this.world || !this.testSettings?.enabled) return;

    const prevTeam = this.testSettings.viewerTeam;
    if (patch.viewerTeam === 0 || patch.viewerTeam === 1) {
      this.testSettings.viewerTeam = patch.viewerTeam;
    }
    if (patch.opponentMode === 'static' || patch.opponentMode === 'bot') {
      this.testSettings.opponentMode = patch.opponentMode;
    }
    if (typeof patch.botDifficulty === 'string' && patch.botDifficulty) {
      this.testSettings.botDifficulty = patch.botDifficulty;
    }
    if (typeof patch.botPersonality === 'string' && patch.botPersonality) {
      this.testSettings.botPersonality = patch.botPersonality;
    }
    if (typeof patch.fogEnabled === 'boolean') {
      this.testSettings.fogEnabled = patch.fogEnabled;
      this.world.setFogEnabled(patch.fogEnabled);
    }
    if (typeof patch.instantBuild === 'boolean') {
      this.testSettings.instantBuild = patch.instantBuild;
    }
    if (typeof patch.zeroCost === 'boolean') {
      this.testSettings.zeroCost = patch.zeroCost;
    }

    const nextTeam = this.testSettings.viewerTeam;
    if (nextTeam !== prevTeam) {
      this.viewerTeam = nextTeam;
      this.sound.setActiveFaction(this.world.teamFactions[this.viewerTeam]);
      this.hud.resetForTeamSwitch();
    }

    const opponentTeam = 1 - this.viewerTeam;
    if (this.testSettings.opponentMode === 'bot') {
      this.world.setPassiveTeam(null);
      this.world.setInstantBuild(this.testSettings.instantBuild, this.viewerTeam);
      this.world.setZeroCost(this.testSettings.zeroCost, this.viewerTeam);
      const needsNewAi =
        !this.ai ||
        this.ai.team !== opponentTeam ||
        this.ai.requestedDifficulty !== this.testSettings.botDifficulty ||
        this.ai.requestedPersonality !== this.testSettings.botPersonality;
      if (needsNewAi) {
        this.ai = new AICommander(this.world, {
          team: opponentTeam,
          difficulty: this.testSettings.botDifficulty,
          personality: this.testSettings.botPersonality,
        });
      }
      this.hud.setAiMatchInfo({
        difficultyLabel: this.ai.getDifficultyLabel(),
        personalityLabel: this.ai.getPersonalityLabel(),
      });
    } else {
      this.ai = null;
      this.world.setPassiveTeam(opponentTeam);
      this.world.setInstantBuild(this.testSettings.instantBuild, null);
      this.world.setZeroCost(this.testSettings.zeroCost, null);
      this.hud.setAiMatchInfo(null);
    }

    this.hud.setTestSettingsState(this.testSettings);

    // Refresh snapshot & render immediately so the switched perspective appears right away
    const snap = this.world.serializeForTeam(this.viewerTeam);
    const adapted = adaptSnapshotForRenderer(snap);
    this.currentSnapshot = adapted;
    this.hud.updateFromSnapshot(adapted);
    this.renderer.render(adapted, this.hud.uiState);
  }

  validatePlacement(buildingTypeId, tileX, tileY) {
    if (this.mode === 'ai' && this.world) {
      return this.world.canPlaceBuilding(this.viewerTeam, buildingTypeId, tileX, tileY);
    }
    if (this.mode === 'mp' && this.mpPathing && this.currentSnapshot) {
      const mockWorld = {
        teamFactions: this.mpFactionIds,
        entities: this.currentSnapshot.entities || [],
        resources: this.currentSnapshot.resources || [],
      };
      return this.mpPathing.canPlaceBuilding(
        mockWorld,
        this.viewerTeam,
        buildingTypeId,
        tileX,
        tileY
      );
    }
    return { ok: false, reason: 'Not ready' };
  }

  confirmPlacement(buildingTypeId, tileX, tileY) {
    const check = this.validatePlacement(buildingTypeId, tileX, tileY);
    if (!check.ok) {
      this.sound.playUi(classifyCommandErrorAudio(check.reason));
      this.hud.showToast(check.reason || 'Cannot place here');
      return;
    }

    const fx = check.tileX ?? tileX;
    const fy = check.tileY ?? tileY;
    this.dispatchCommand({
      type: 'build_structure',
      buildingTypeId,
      tileX: fx,
      tileY: fy,
    });
    this.sound.playUi('place');
    this.hud.cancelTransientModes();
  }

  dispatchCommand(cmd) {
    if (!cmd) return;
    this.tutorial?.onPlayerCommand(cmd);
    this._lastTutorialPollMs = 0;
    if (this.mode === 'ai' && this.world) {
      const res = this.world.applyPlayerCommand(this.viewerTeam, cmd);
      if (res && res.ok === false && res.reason) {
        this.sound.playUi(classifyCommandErrorAudio(res.reason));
        this.hud.showToast(res.reason, 1500);
      }
    } else if (this.mode === 'mp') {
      this.net.sendCommand(cmd);
    }
  }

  _recordLocalMatchEnded() {
    if (
      this.mode !== 'ai' ||
      !this.world ||
      this.world.status !== MATCH_STATUS.ENDED ||
      this._matchTelemetrySent ||
      !this._activeLocalMatchMeta
    ) {
      return;
    }
    this._matchTelemetrySent = true;
    const summary = this.world.getMatchTelemetry();
    this.telemetry.trackMatch({
      ...this._activeLocalMatchMeta,
      ...summary,
    });
  }

  handleRematch() {
    this.telemetry.trackEvent('rematch_clicked', {
      mode: this.mode === 'mp' ? '1v1' : this._activeLocalMatchMeta?.mode || 'bot',
    });
    if (this.mode === 'ai' && this._lastLobbyConfig) {
      this.startAiMatch(this._lastLobbyConfig, { isRematch: true });
    } else if (this.mode === 'mp') {
      this.net.requestRematch();
      this.hud.setPostMatchMpStatus('Voted for Rematch! Waiting for opponent...', true);
    }
  }

  surrenderMatch() {
    this._clearTutorialAutoAdvance();
    if (this.mode === 'ai' && this.world) {
      this.world.applyPlayerCommand(this.viewerTeam, { type: 'surrender' });
      this._recordLocalMatchEnded();
      const snap = this.world.serializeForTeam(this.viewerTeam);
      const adapted = adaptSnapshotForRenderer(snap);
      this.currentSnapshot = adapted;
      if (adapted.audioEvents?.length) {
        this.sound.processEvents(normalizeAudioEvents(adapted.audioEvents));
      }
      this.hud.updateFromSnapshot(adapted);
      this.renderer.render(adapted, this.hud.uiState);
      return;
    }
    if (this.mode === 'mp') {
      const sent = this.net.sendCommand({ type: 'surrender' });
      if (!sent) {
        const snap = this.currentSnapshot || {};
        this.hud.showPostMatch({
          ...snap,
          status: MATCH_STATUS.ENDED,
          viewerTeam: this.viewerTeam,
          winnerTeam: 1 - this.viewerTeam,
          winReason: 'surrender',
        });
        this.hud.setPostMatchMpStatus('Disconnected from server.', true);
      }
      return;
    }
    this.returnToLobby();
  }

  returnToLobby() {
    this._matchLaunchSeq += 1;
    this._initialModeResolved = true;
    this._endedFramePainted = false;
    this._clearTutorialAutoAdvance();
    this._stopLoop();
    this.input.detach();
    if (this.mode === 'mp') {
      this.net.leaveRoom();
    }
    this.world = null;
    this.ai = null;
    this.tutorial = null;
    this.testSettings = null;
    this.mode = null;
    this._lastResolvedMatch = null;
    this.currentSnapshot = null;
    this.hud.hideLoadingScreen({ immediate: true });
    this.hud.updateTutorialBanner(null);
    this.hud.setTutorialRestoreAvailable(false);
    this.hud.setTestSettingsState(null);
    this.hud.showLobbyScreen();
    this.hud.setMpRoomState({ visible: false });
    this._syncViewportSize();
    window.requestAnimationFrame(() => {
      if (this.hud.uiState.screen === 'lobby') {
        this._syncViewportSize();
      }
    });
    this.sound.setPaused(false);
    const pf = this.hud?.lobbyConfig?.playerFaction;
    if (pf && pf !== 'random') {
      this.sound.setActiveFaction(pf);
    }
    this.sound.setMusicState('lobby');
    this._syncIdleWarmupPriority();
    this.renderer.startIdleWarmup();
  }

  _startLoop() {
    this._lastFrameMs = performance.now();
    this._endedFramePainted = false;
    const tick = (nowMs) => {
      const rawDt = (nowMs - this._lastFrameMs) / 1000;
      this._lastFrameMs = nowMs;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));

      let snap = null;
      const guideOpen = Boolean(this._guideModalEl && !this._guideModalEl.classList.contains('hidden'));
      const testSettingsOpen = Boolean(
        this._testSettingsModalEl && !this._testSettingsModalEl.classList.contains('hidden')
      );
      const modalPaused = guideOpen || testSettingsOpen;
      this.sound.setPaused(modalPaused);

      // Pause rendering & snapshot serialization behind paused or post-match modals to save mobile GPU/battery
      const tutorialPendingEnd = Boolean(
        this.tutorial &&
          !this.tutorial.finished &&
          !this.tutorial.dismissed &&
          this.world?.status === MATCH_STATUS.ENDED &&
          this.world?.winnerTeam === this.viewerTeam
      );
      if (this.mode === 'ai' && (modalPaused || (this._endedFramePainted && !tutorialPendingEnd))) {
        this._rafId = requestAnimationFrame(tick);
        return;
      }

      if (this.mode === 'ai' && this.world) {
        if (this.world.status === MATCH_STATUS.PLAYING) {
          this.world.update(dt);
          this.ai?.update(dt);
        }
        const matchEndedNow = this.world.status === MATCH_STATUS.ENDED;
        if (this.tutorial && (matchEndedNow || nowMs - this._lastTutorialPollMs >= 100)) {
          this._lastTutorialPollMs = nowMs;
          const prevStepId = this.tutorial.currentStep?.id || null;
          const prevStepIndex = this.tutorial.stepIndex;
          const prevPartNumber = this.tutorial.part?.number || 0;
          const tutRes = this.tutorial.update(this.world, this.hud.uiState);
          if (tutRes.advanced) {
            const nowWall = Date.now();
            const stepDurSec = this._tutorialStepEnteredAt
              ? Math.max(0, Math.round((nowWall - this._tutorialStepEnteredAt) / 1000))
              : 0;
            this._tutorialStepEnteredAt = nowWall;
            if (prevStepId) {
              this.telemetry.trackEvent('tutorial_step_completed', {
                partId: this.tutorial.partId,
                partNumber: prevPartNumber,
                stepId: prevStepId,
                stepIndex: prevStepIndex,
                stepDurationSec: stepDurSec,
              });
            }
            if (!tutRes.state?.noAssistance) {
              this.sound.playUi('confirm');
            }
            if (tutRes.partCompleted && tutRes.partId) {
              const partDurSec = this._tutorialPartStartedAt
                ? Math.max(0, Math.round((nowWall - this._tutorialPartStartedAt) / 1000))
                : 0;
              this.telemetry.trackEvent('tutorial_part_completed', {
                partId: tutRes.partId,
                partNumber: prevPartNumber,
                durationSec: partDurSec,
                viaSkip: false,
              });
              this.hud.markTutorialPartDone(tutRes.partId);
              this.hud.setTutorialRestoreAvailable(false);
              this.hud.cancelTransientModes();
              if (tutRes.nextPartId) {
                this._scheduleTutorialAutoAdvance(tutRes.nextPartId);
              }
            }
          }
          const wasBeaconHidden = this._tutorialBannerEl?.classList.contains('hidden');
          this.hud.updateTutorialBanner(tutRes.state);
          if (tutRes.finished && !wasBeaconHidden) {
            this.renderer.resize();
          }
        }
        snap = this.world.serializeForTeam(this.viewerTeam);
      } else if (this.mode === 'mp') {
        if (this._endedFramePainted) {
          this._rafId = requestAnimationFrame(tick);
          return;
        }
        snap = this.net.getInterpolatedView();
      }

      if (snap) {
        const adapted = adaptSnapshotForRenderer(snap);
        this.currentSnapshot = adapted;
        if (adapted.status === MATCH_STATUS.ENDED) {
          this.sound.setMusicState('none');
        } else if (adapted.phase === MATCH_PHASE.TIEBREAKER) {
          this.sound.setMusicState('tiebreaker');
        } else if (adapted.phase === MATCH_PHASE.OVERTIME) {
          this.sound.setMusicState('overtime');
        } else {
          this.sound.setMusicState('battle');
        }
        if (adapted.audioEvents?.length) {
          this.sound.processEvents(normalizeAudioEvents(adapted.audioEvents));
        }
        this.hud.updateFromSnapshot(adapted);
        if (!modalPaused) {
          this.renderer.render(adapted, this.hud.uiState);
          this.hud.updateTutorialMapTag(
            this.hud.uiState.tutorialBeacon,
            this.renderer.getTutorialBeaconScreenPos()
          );
        }
        if (adapted.status === MATCH_STATUS.ENDED) {
          this.hud.setTutorialRestoreAvailable(false);
          this._recordLocalMatchEnded();
          if (
            !this.tutorial ||
            this.tutorial.finished ||
            this.tutorial.dismissed ||
            adapted.winnerTeam !== this.viewerTeam
          ) {
            this._endedFramePainted = true;
          }
        }
      }

      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  _stopLoop() {
    this._clearTutorialAutoAdvance();
    if (this._rafId != null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new StarfrontApp();
  const host = globalThis.location?.hostname || '';
  if (host === '127.0.0.1' || host === 'localhost') {
    window.__starfrontApp = app;
  }
});
