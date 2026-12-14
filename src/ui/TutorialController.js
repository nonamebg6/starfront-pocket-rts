import {
  ENTITY_KINDS,
  MATCH_STATUS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../data/constants.js';
import { getFaction } from '../data/factions.js';

export const TUTORIAL_STEP_IDS = Object.freeze([
  'build_supply',
  'build_gas',
  'build_prod',
  'train_units',
  'move_army',
  'capture_watchtower',
  'use_power',
  'win_skirmish',
  'destroy_hq',
]);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export class TutorialController {
  constructor(world, playerFaction = 'vanguard') {
    this.world = world;
    this.playerFaction = playerFaction || world?.teamFactions?.[0] || 'vanguard';
    const faction = getFaction(this.playerFaction);

    const supplyId = faction?.supplyBuilding || 'depot';
    const gasId = faction?.gasBuilding || 'refinery';
    const prodId = this.playerFaction === 'swarm' ? 'pool' : 'barracks';
    const starterUnitId = this.playerFaction === 'swarm' ? 'bugling' : 'marine';
    const reconId = this.playerFaction === 'swarm' ? 'watcher_spore' : 'scanner_sweep';

    const supplyName = faction?.buildings?.[supplyId]?.name || 'Supply Depot';
    const gasName = faction?.buildings?.[gasId]?.name || 'Refinery';
    const prodName = faction?.buildings?.[prodId]?.name || 'Barracks';
    const unitName = faction?.units?.[starterUnitId]?.name || 'Marine';
    const reconDef = faction?.commandAbilities?.[reconId];
    const reconName = reconDef?.name || 'Radar Scan';
    const reconIcon = reconDef?.icon || '📡';

    this.stepIndex = 0;
    this.finished = false;
    this.dismissed = false;
    this._usedCommandAbility = false;
    this._patrolIds = [];

    const getTeam0Hq = (w) =>
      (w?.entities || []).find((e) => e.team === 0 && e.kind === ENTITY_KINDS.BUILDING && e.isMainBase && !e.isDead);
    const getTeam1Hq = (w) =>
      (w?.entities || []).find((e) => e.team === 1 && e.kind === ENTITY_KINDS.BUILDING && e.isMainBase && !e.isDead);
    const getHomeGas = (w) => {
      const hq = getTeam0Hq(w);
      const hx = hq ? hq.x : WORLD_WIDTH * 0.5;
      const hy = hq ? hq.y : WORLD_HEIGHT * 0.85;
      return (w?.resources || [])
        .filter((r) => r.kind === 'gas' && (r.amount == null || r.amount > 0))
        .sort((a, b) => Math.hypot(a.x - hx, a.y - hy) - Math.hypot(b.x - hx, b.y - hy))[0] || null;
    };

    this.steps = [
      {
        id: 'build_supply',
        title: `Build ${supplyName}`,
        instruction: `Workers mine automatically! Tap ${supplyName} below, then tap open grass near your base to raise your Supply cap.`,
        getBeacon: (w) => {
          const hq = getTeam0Hq(w);
          const bx = clamp((hq?.x ?? 270) + 86, 40, WORLD_WIDTH - 40);
          const by = clamp((hq?.y ?? 840) - 54, 40, WORLD_HEIGHT - 40);
          return { x: bx, y: by, label: `Build ${supplyName}` };
        },
        isDone: (w) =>
          (w.entities || []).some(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.BUILDING && !e.isDead && e.typeId === supplyId
          ),
      },
      {
        id: 'build_gas',
        title: `Build ${gasName}`,
        instruction: `Advanced tech needs Gas! Tap ${gasName} below, then tap the glowing green Gas Geyser (auto-assigns 2 workers).`,
        getBeacon: (w) => {
          const gas = getHomeGas(w);
          return gas ? { x: gas.x, y: gas.y, label: `Place ${gasName}` } : null;
        },
        isDone: (w) =>
          (w.entities || []).some(
            (e) =>
              e.team === 0 &&
              e.kind === ENTITY_KINDS.BUILDING &&
              !e.isDead &&
              (e.typeId === gasId || e.isGasExtractor)
          ),
      },
      {
        id: 'build_prod',
        title: `Build ${prodName}`,
        instruction: `Tap the ⚔️ Military filter pill, select ${prodName}, and place it on open ground to unlock combat troops.`,
        getBeacon: (w) => {
          const hq = getTeam0Hq(w);
          const bx = clamp((hq?.x ?? 270) - 86, 45, WORLD_WIDTH - 45);
          const by = clamp((hq?.y ?? 840) - 62, 45, WORLD_HEIGHT - 45);
          return { x: bx, y: by, label: `Build ${prodName}` };
        },
        isDone: (w) =>
          (w.entities || []).some(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.BUILDING && !e.isDead && e.typeId === prodId
          ),
      },
      {
        id: 'train_units',
        title: `Train 3 ${unitName}s`,
        instruction: `Tap your ${prodName} on the map (when finished), then tap ${unitName} rapidly to train 3 combat units!`,
        getBeacon: (w) => {
          const prod = (w.entities || []).find(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.BUILDING && !e.isDead && e.typeId === prodId
          );
          if (!prod) return null;
          return {
            x: prod.x,
            y: prod.y,
            label: prod.isConstructed ? `Tap ${prodName}` : 'Building...',
          };
        },
        isDone: (w) =>
          (w.entities || []).filter(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isDead && e.hp > 0 && !e.isWorker
          ).length >= 3,
      },
      {
        id: 'move_army',
        title: 'March to Watchtower',
        instruction: 'Open [⚔️ ARMY] below! Troops auto-select — tap the central Watchtower to march there (A-Move moves fast when clear).',
        getBeacon: (w) =>
          w.watchtower ? { x: w.watchtower.x, y: w.watchtower.y, label: 'Tap Here' } : null,
        isDone: (w) => {
          if (w.watchtower?.ownerTeam === 0) return true;
          const wx = w.watchtower?.x ?? WORLD_WIDTH * 0.5;
          const wy = w.watchtower?.y ?? WORLD_HEIGHT * 0.5;
          return (w.entities || []).some(
            (e) =>
              e.team === 0 &&
              e.kind === ENTITY_KINDS.UNIT &&
              !e.isDead &&
              e.hp > 0 &&
              !e.isWorker &&
              Math.hypot(e.x - wx, e.y - wy) <= 80
          );
        },
      },
      {
        id: 'capture_watchtower',
        title: 'Capture Watchtower',
        instruction: 'Stand inside the Watchtower ring for 1.5s to capture it — clearing Fog of War and boosting Energy (⚡)!',
        getBeacon: (w) =>
          w.watchtower ? { x: w.watchtower.x, y: w.watchtower.y, label: 'Hold to Capture' } : null,
        isDone: (w) => w.watchtower?.ownerTeam === 0,
      },
      {
        id: 'use_power',
        title: `Scout with ${reconName}`,
        instruction: `Tap ${reconIcon} ${reconName} in the top bar, then tap the hidden Enemy HQ at the top to reveal through Fog of War!`,
        onEnter: (w) => {
          if (w.teams?.[0]) {
            w.teams[0].energy = Math.max(w.teams[0].energy, reconDef?.energyCost || 35, 50);
            if (w.teams[0].commandCooldowns) {
              w.teams[0].commandCooldowns[reconId] = 0;
            }
          }
        },
        getBeacon: (w) => {
          const enemyHq = getTeam1Hq(w);
          return enemyHq ? { x: enemyHq.x, y: enemyHq.y, label: `Scan Here (${reconIcon})` } : null;
        },
        isDone: (w) =>
          this._usedCommandAbility ||
          (w.visionZones || []).some((z) => z.team === 0),
      },
      {
        id: 'win_skirmish',
        title: 'Win the Skirmish',
        instruction: 'Defeat the enemy patrol! Tap near enemies in A-Move to attack (red ring) — tap far away to retreat/reposition (green ring).',
        onEnter: (w) => {
          this._patrolIds = typeof w.spawnTutorialPatrol === 'function' ? w.spawnTutorialPatrol() : [];
        },
        getBeacon: (w) => {
          const alive = (w.entities || []).filter(
            (e) => this._patrolIds.includes(e.id) && !e.isDead && e.hp > 0
          );
          if (alive.length === 0) return null;
          const cx = alive.reduce((s, e) => s + e.x, 0) / alive.length;
          const cy = alive.reduce((s, e) => s + e.y, 0) / alive.length;
          return { x: cx, y: cy, label: `Attack Patrol (${alive.length})` };
        },
        isDone: (w) => {
          if (this._patrolIds.length === 0) return true;
          return !this._patrolIds.some((id) => {
            const ent = w.getEntityById ? w.getEntityById(id) : (w.entities || []).find((e) => e.id === id);
            return ent && !ent.isDead && ent.hp > 0;
          });
        },
      },
      {
        id: 'destroy_hq',
        title: 'Destroy Enemy HQ!',
        instruction: 'Final push! Train reinforcements at your base or march straight north to destroy the Enemy HQ and claim Victory!',
        getBeacon: (w) => {
          const enemyHq = getTeam1Hq(w);
          return enemyHq ? { x: enemyHq.x, y: enemyHq.y, label: 'Destroy HQ' } : null;
        },
        isDone: (w) => w.status === MATCH_STATUS.ENDED && w.winnerTeam === 0,
      },
    ];
  }

  get currentStep() {
    if (this.finished || this.stepIndex >= this.steps.length) return null;
    return this.steps[this.stepIndex];
  }

  onPlayerCommand(cmd) {
    if (cmd && cmd.type === 'command_ability') {
      this._usedCommandAbility = true;
    }
  }

  getState() {
    const step = this.currentStep;
    const active = !this.finished && !this.dismissed && Boolean(step);
    return {
      active,
      dismissed: this.dismissed,
      finished: this.finished,
      stepIndex: Math.min(this.stepIndex, this.steps.length - 1),
      totalSteps: this.steps.length,
      stepId: step?.id || 'complete',
      title: step?.title || 'Tutorial Complete!',
      instruction: step?.instruction || '',
      beacon: active && step?.getBeacon ? step.getBeacon(this.world) : null,
    };
  }

  _advanceToNextStep(world) {
    const completedStep = this.currentStep;
    this.stepIndex += 1;
    if (this.stepIndex >= this.steps.length) {
      this.finished = true;
      return {
        advanced: true,
        finished: true,
        completedTitle: completedStep?.title || 'Tutorial',
        state: this.getState(),
      };
    }

    const nextStep = this.steps[this.stepIndex];
    if (typeof nextStep?.onEnter === 'function') {
      nextStep.onEnter(world);
    }

    return {
      advanced: true,
      finished: false,
      completedTitle: completedStep?.title || 'Step',
      state: this.getState(),
    };
  }

  update(world = this.world) {
    if (!world || this.finished) {
      return { advanced: false, finished: this.finished, state: this.getState() };
    }

    const step = this.currentStep;
    if (!step) {
      this.finished = true;
      return { advanced: false, finished: true, state: this.getState() };
    }

    if (step.isDone(world)) {
      return this._advanceToNextStep(world);
    }

    return { advanced: false, finished: false, state: this.getState() };
  }

  skipStep(world = this.world) {
    if (this.finished || this.dismissed) {
      return { advanced: false, finished: this.finished, state: this.getState() };
    }
    if (this.stepIndex >= this.steps.length - 1) {
      this.dismissed = true;
      return {
        advanced: true,
        finished: false,
        completedTitle: this.currentStep?.title || 'Tutorial',
        state: this.getState(),
      };
    }
    return this._advanceToNextStep(world);
  }

  dismiss() {
    this.dismissed = true;
    return this.getState();
  }
}
