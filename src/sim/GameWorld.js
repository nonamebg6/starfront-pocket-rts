import { BALANCE } from '../../balance.js';
import {
  ENTITY_KINDS,
  GRID_COLS,
  GRID_ROWS,
  MATCH_PHASE,
  MATCH_STATUS,
  MATCH_TIMING,
  ORDER_TYPES,
  TILE_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../data/constants.js';
import {
  getBuildingDef,
  getCommandAbilityDef,
  getFaction,
  getUnitDef,
  getUpgradeDef,
} from '../data/factions.js';
import { getMap } from '../data/maps.js';
import { CombatSystem } from './CombatSystem.js';
import { FogOfWar } from './FogOfWar.js';
import { Pathing } from './Pathing.js';

const VALID_ORDER_TYPES = new Set([
  ORDER_TYPES.MOVE,
  ORDER_TYPES.ATTACK_MOVE,
  ORDER_TYPES.ATTACK_TARGET,
  ORDER_TYPES.HOLD,
  ORDER_TYPES.HARVEST,
]);
const MAX_SUPPLY_CAP = 200;
const MAX_ARMY_HISTORY_SAMPLES = 240;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function safeCoord(value, fallback, min, max) {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return clamp(fallback, min, max);
  }
  const num = Number(value);
  return Number.isFinite(num) ? clamp(num, min, max) : clamp(fallback, min, max);
}

function normalizeIdList(ids, maxCount = 200) {
  const raw = Array.isArray(ids) ? ids : ids != null ? [ids] : [];
  const out = [];
  const seen = new Set();
  const scanLimit = Math.min(raw.length, maxCount * 2);
  for (let i = 0; i < scanLimit; i++) {
    const id = raw[i];
    if ((typeof id !== 'string' && typeof id !== 'number') || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= maxCount) break;
  }
  return out;
}

export class GameWorld {
  constructor({
    team0Faction = 'vanguard',
    team1Faction = 'swarm',
    playerFaction,
    enemyFaction,
    mapId = 'twin_bridges',
    passiveEnemy = false,
    testingMode = false,
    passiveTeam = undefined,
    tutorialMode = false,
  } = {}) {
    const f0 = playerFaction || team0Faction || 'vanguard';
    const f1 = enemyFaction || team1Faction || 'swarm';

    if (!getFaction(f0)) throw new Error(`Unknown faction for team 0: ${f0}`);
    if (!getFaction(f1)) throw new Error(`Unknown faction for team 1: ${f1}`);

    const map = getMap(mapId) || getMap('twin_bridges');
    if (!map) throw new Error(`Unknown map: ${mapId}`);

    this.map = map;
    this.mapId = map.id;
    this.teamFactions = [f0, f1];
    this.testingMode = Boolean(testingMode || passiveEnemy);
    this.passiveTeam =
      passiveTeam === 0 || passiveTeam === 1
        ? passiveTeam
        : passiveTeam === null
          ? null
          : passiveEnemy
            ? 1
            : null;
    this.passiveEnemy = this.passiveTeam !== null;
    this.instantBuild = false;
    this.instantBuildTeam = null;
    this.zeroCost = false;
    this.zeroCostTeam = null;
    this.tutorialMode = Boolean(tutorialMode);

    this.time = 0;
    this.tickCount = 0;
    this.phase = MATCH_PHASE.REGULATION;
    this._warnedOvertime30 = false;
    this._warnedOvertime10 = false;
    this._warnedTiebreaker60 = false;
    this._warnedTiebreaker30 = false;
    this.status = MATCH_STATUS.PLAYING;
    this.winnerTeam = null;
    this.winReason = null;

    this.nextEntityId = 1;
    this.nextProjectileId = 1;
    this.nextEffectId = 1;
    this.nextVisionZoneId = 1;
    this.nextStormZoneId = 1;

    this.entities = [];
    this.entitiesById = new Map();
    this._buildings = [];
    this._units = [];
    this._pathGridDirty = true;
    this._fogDirty = true;
    this.resources = map.resources.map((r) => ({ ...r }));
    this.resourcesById = new Map(this.resources.map((r) => [r.id, r]));
    this._lastKnownResourceAmount = [
      new Map(this.resources.map((r) => [r.id, r.amount])),
      new Map(this.resources.map((r) => [r.id, r.amount])),
    ];

    this.projectiles = [];
    this.effects = [];
    this.visionZones = [];
    this.firingReveals = [];
    this.stormZones = [];

    this.watchtower = {
      ...map.watchtower,
      ownerTeam: null,
      captureTeam: null,
      captureProgress: 0,
    };

    this.teams = [0, 1].map((team) => ({
      team,
      factionId: this.teamFactions[team],
      minerals: team === 0 && this.tutorialMode ? Math.max(BALANCE.economy.startingMinerals, 350) : BALANCE.economy.startingMinerals,
      gas: BALANCE.economy.startingGas,
      energy: BALANCE.economy.startingEnergy,
      maxEnergy: BALANCE.economy.maxEnergy,
      supplyUsed: 0,
      supplyCap: 0,
      upgrades: [],
      commandCooldowns: {},
      buffs: {
        swarmFrenzyTimer: 0,
        chronoMeditationTimer: 0,
      },
      stats: {
        mineralsHarvested: 0,
        gasHarvested: 0,
        unitsTrained: 0,
        unitsLost: 0,
        buildingsBuilt: 0,
        damageDealt: 0,
        armyValue: 0,
      },
      telemetry: {
        peakArmyValue: 0,
        watchtowerSec: 0,
        unitsTrainedByType: {},
        unitsLostByType: {},
        buildingsBuiltByType: {},
        abilitiesUsedByType: {},
        damageDealtByUnitType: {},
      },
    }));

    this.teamAudioQueues = [[], []];
    this.teamAlertQueues = [[], []];
    this.armyValueHistory = [];
    this._nextHistorySampleTime = 0;
    this._lastCountdownTickSec = null;

    this.fog = new FogOfWar(GRID_COLS, GRID_ROWS);
    this.pathing = new Pathing(this.map);
    this.combat = new CombatSystem();

    this._spawnStartingForces();
    this._recomputeTeamSupplyAndStats();
    this._sampleArmyHistory();
    this.pathing.updateGrid(this);
    this.fog.update(this);
  }

  setPassiveTeam(team) {
    const prevPassive = this.passiveTeam;
    const nextPassive = team === 0 || team === 1 ? team : null;
    this.passiveTeam = nextPassive;
    this.passiveEnemy = nextPassive !== null;

    if (prevPassive !== null && prevPassive !== nextPassive) {
      // Unfreeze any HOLD units on the team that is no longer passive so Player or Bot can command them naturally
      for (const e of this.entities) {
        if (
          e.kind === ENTITY_KINDS.UNIT &&
          !e.isDead &&
          e.team === prevPassive &&
          !e.isWorker &&
          e.order === ORDER_TYPES.HOLD
        ) {
          e.order = ORDER_TYPES.IDLE;
        }
      }
    }

    if (nextPassive !== null) {
      // Immediately halt combat units on the newly static team (workers keep harvesting quietly)
      for (const e of this.entities) {
        if (e.kind === ENTITY_KINDS.UNIT && !e.isDead && e.team === nextPassive) {
          e.healTargetId = null;
          e.pendingAbility = null;
          if (!e.isWorker || e.order !== ORDER_TYPES.HARVEST) {
            e.wantsMove = false;
            e.moveTarget = null;
            e.targetEntityId = null;
            e.order = ORDER_TYPES.HOLD;
          }
        }
      }
    }
  }

  setFogEnabled(enabled) {
    this.fog.setEnabled(Boolean(enabled), this);
  }

  _isInstantBuildForTeam(team) {
    return Boolean(this.instantBuild && (this.instantBuildTeam === null || this.instantBuildTeam === team));
  }

  _isZeroCostForTeam(team) {
    return Boolean(this.zeroCost && (this.zeroCostTeam === null || this.zeroCostTeam === team));
  }

  setZeroCost(enabled, team = null) {
    this.zeroCost = Boolean(enabled);
    this.zeroCostTeam = team === 0 || team === 1 ? team : null;
  }

  setInstantBuild(enabled, team = null) {
    this.instantBuild = Boolean(enabled);
    this.instantBuildTeam = team === 0 || team === 1 ? team : null;
    if (!this.instantBuild) return;

    let completedAny = false;
    for (const b of [...this.entities]) {
      if (
        b.kind !== ENTITY_KINDS.BUILDING ||
        b.isDead ||
        b.hp <= 0 ||
        !this._isInstantBuildForTeam(b.team)
      ) {
        continue;
      }
      if (!b.isConstructed) {
        this._completeBuildingConstruction(b);
        completedAny = true;
      }
      while (b.queue && b.queue.length > 0) {
        this._completeBuildingQueueHead(b);
        completedAny = true;
      }
    }
    if (completedAny) {
      this._recomputeTeamSupplyAndStats();
      this.pathing.updateGrid(this);
      this.fog.update(this);
    }
  }

  _spawnStartingForces() {
    for (let team = 0; team < 2; team++) {
      const faction = getFaction(this.teamFactions[team]);
      const hqSpot = this.map.startingHQs[team];
      const hq = this._createBuildingEntity(
        team,
        faction.startingBuilding,
        hqSpot.tileX,
        hqSpot.tileY,
        true
      );
      hq.rallyPoint = {
        x: hq.x,
        y: team === 0 ? hq.y - 50 : hq.y + 50,
      };

      const baseMinerals = this.resources.filter(
        (r) =>
          r.kind === 'mineral' &&
          (r.teamHint === team || Math.hypot(r.x - hq.x, r.y - hq.y) < 220)
      );

      for (let i = 0; i < BALANCE.economy.startingWorkers; i++) {
        const res = baseMinerals[i % Math.max(1, baseMinerals.length)];
        const angle = ((i - 2) * 0.42) + (team === 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
        const sx = clamp(hq.x + Math.cos(angle) * 42, 16, WORLD_WIDTH - 16);
        const sy = clamp(hq.y + Math.sin(angle) * 42, 16, WORLD_HEIGHT - 16);
        const worker = this._createUnitEntity(team, faction.workerUnit, sx, sy);
        if (res) {
          worker.order = ORDER_TYPES.HARVEST;
          worker.targetResourceId = res.id;
          worker.harvestState = 'to_resource';
        }
      }
    }

    if (this.testingMode) {
      const enemyFactionId = this.teamFactions[1];
      const staging = this.map.stagingPoints?.[1] || { x: WORLD_WIDTH * 0.5, y: 355 };
      const dummyTypes =
        enemyFactionId === 'vanguard'
          ? ['marine', 'marine', 'marine', 'tank']
          : enemyFactionId === 'lotus'
            ? ['acolyte', 'acolyte', 'channeler', 'sage']
            : ['bugling', 'bugling', 'bugling', 'roach'];
      for (let i = 0; i < dummyTypes.length; i++) {
        const dx = clamp(staging.x + (i - 1.5) * 34, 24, WORLD_WIDTH - 24);
        const dy = clamp(staging.y, 24, WORLD_HEIGHT - 24);
        const dummy = this._createUnitEntity(1, dummyTypes[i], dx, dy);
        dummy.order = ORDER_TYPES.HOLD;
        dummy.wantsMove = false;
      }
    }
  }

  spawnTutorialPatrol(includeAir = false) {
    const enemyFactionId = this.teamFactions[1];
    const staging = this.map.stagingPoints?.[1] || { x: WORLD_WIDTH * 0.5, y: 355 };
    const patrolTypes = includeAir
      ? enemyFactionId === 'vanguard'
        ? ['marine', 'marine', 'wraith']
        : enemyFactionId === 'lotus'
          ? ['acolyte', 'channeler', 'skymonk']
          : ['bugling', 'bugling', 'mutalisk']
      : enemyFactionId === 'vanguard'
        ? ['marine', 'marine']
        : enemyFactionId === 'lotus'
          ? ['acolyte', 'channeler']
          : ['bugling', 'bugling', 'bugling'];
    const spawnedIds = [];
    for (let i = 0; i < patrolTypes.length; i++) {
      const dx = clamp(staging.x + (i - (patrolTypes.length - 1) / 2) * 32, 24, WORLD_WIDTH - 24);
      const dy = clamp(staging.y, 24, WORLD_HEIGHT - 24);
      const unit = this._createUnitEntity(1, patrolTypes[i], dx, dy);
      unit.hp = Math.max(15, Math.round(unit.maxHp * (unit.isFlying ? 0.5 : 0.6)));
      unit.order = ORDER_TYPES.HOLD;
      unit.wantsMove = false;
      spawnedIds.push(unit.id);
    }
    this.pathing.updateGrid(this);
    this.fog.update(this);
    return spawnedIds;
  }

  _createBuildingEntity(team, buildingTypeId, tileX, tileY, constructed = false, resourceId = null) {
    const factionId = this.teamFactions[team];
    const def = getBuildingDef(factionId, buildingTypeId);
    const id = `b_${this.nextEntityId++}`;
    const x = (tileX + def.tileW / 2) * TILE_SIZE;
    const y = (tileY + def.tileH / 2) * TILE_SIZE;
    const building = {
      id,
      kind: ENTITY_KINDS.BUILDING,
      typeId: def.id,
      factionId,
      team,
      tileX,
      tileY,
      tileW: def.tileW,
      tileH: def.tileH,
      x,
      y,
      radius: Math.max(def.tileW, def.tileH) * TILE_SIZE * 0.45,
      hp: constructed ? def.hp : Math.max(1, Math.round(def.hp * 0.1)),
      maxHp: def.hp,
      shield: def.shield ? (constructed ? def.shield : Math.round(def.shield * 0.1)) : 0,
      maxShield: def.shield || 0,
      lastDamagedAt: -999,
      lastAttackAt: -999,
      armor: def.armor || 0,
      sightRange: def.sightRange || 120,
      isMainBase: Boolean(def.isMainBase),
      isWarpAnchor: Boolean(def.isWarpAnchor),
      autoLowersForAllies: Boolean(def.autoLowersForAllies),
      isGasExtractor: Boolean(def.isGasExtractor),
      isStaticDefense: Boolean(def.isStaticDefense),
      isArmored: true,
      isFlying: false,
      isConstructed: constructed,
      buildProgress: constructed ? 1 : 0,
      buildTime: def.buildTime,
      isLowered: false,
      resourceId,
      queue: [],
      attack: def.attack ? { ...def.attack } : null,
      attackCooldown: 0,
      abilityCooldown: 0,
      autoTargetId: null,
      facing: team === 0 ? -Math.PI / 2 : Math.PI / 2,
      rallyPoint: {
        x,
        y: clamp(team === 0 ? y - 48 : y + 48, 16, WORLD_HEIGHT - 16),
      },
      hasCustomRally: false,
      isDead: false,
    };
    this.entities.push(building);
    this._buildings.push(building);
    this._pathGridDirty = true;
    this._fogDirty = true;
    this.entitiesById.set(id, building);
    return building;
  }

  _createUnitEntity(team, unitTypeId, x, y) {
    const factionId = this.teamFactions[team];
    const def = getUnitDef(factionId, unitTypeId);
    const id = `u_${this.nextEntityId++}`;
    let maxHp = def.hp;
    const combatShieldsBonus = BALANCE.vanguard.upgrades.combat_shields.hpBonus;
    if (
      factionId === 'vanguard' &&
      (unitTypeId === 'marine' || unitTypeId === 'medic') &&
      this.hasUpgrade(team, 'combat_shields')
    ) {
      maxHp += combatShieldsBonus;
    }

    let maxShield = def.shield || 0;
    if (
      factionId === 'lotus' &&
      maxShield > 0 &&
      this.hasUpgrade(team, 'harmonic_barrier')
    ) {
      maxShield = Math.round(maxShield * BALANCE.lotus.upgrades.harmonic_barrier.shieldMultiplier);
    }

    const perUnitSupply = (def.supplyCost || 0) / (def.spawnCount || 1);
    const unit = {
      id,
      kind: ENTITY_KINDS.UNIT,
      typeId: def.id,
      factionId,
      team,
      x: clamp(x, def.radius || 9, WORLD_WIDTH - (def.radius || 9)),
      y: clamp(y, def.radius || 9, WORLD_HEIGHT - (def.radius || 9)),
      vx: 0,
      vy: 0,
      facing: team === 0 ? -Math.PI / 2 : Math.PI / 2,
      radius: def.radius || 9,
      hp: maxHp,
      maxHp,
      shield: maxShield,
      maxShield,
      lastDamagedAt: -999,
      lastAttackAt: -999,
      armor: def.armor || 0,
      moveSpeed: def.moveSpeed || 70,
      sightRange: def.sightRange || 135,
      supplyCost: perUnitSupply,
      mineralCost: Math.round((def.mineralCost || 0) / (def.spawnCount || 1)),
      gasCost: Math.round((def.gasCost || 0) / (def.spawnCount || 1)),
      isWorker: Boolean(def.isWorker),
      isMule: false,
      isBiological: Boolean(def.isBiological),
      isArmored: Boolean(def.isArmored),
      isFlying: Boolean(def.isFlying),
      isHealer: Boolean(def.isHealer),
      attack: def.attack ? { ...def.attack } : null,
      heal: def.heal ? { ...def.heal } : null,
      attackCooldown: 0,
      abilityCooldown: 0,
      stimTimer: 0,
      frenzyTimer: 0,
      burrowTimer: 0,
      isSieged: false,
      isBurrowed: false,
      healTargetId: null,
      autoTargetId: null,
      guardPos: null,
      pendingAbility: null,
      order: ORDER_TYPES.IDLE,
      targetX: null,
      targetY: null,
      targetEntityId: null,
      targetResourceId: null,
      harvestState: null,
      cargoAmount: 0,
      cargoKind: null,
      miningTimer: 0,
      moveTarget: null,
      wantsMove: false,
      path: [],
      _pathGoal: null,
      _repathTimer: 0,
      squad: null,
      lifeTimer: null,
      isDead: false,
    };
    this.entities.push(unit);
    this._units.push(unit);
    this._fogDirty = true;
    this.entitiesById.set(id, unit);
    return unit;
  }

  _createMuleEntity(team, x, y, duration = 25) {
    const id = `u_${this.nextEntityId++}`;
    const unit = {
      id,
      kind: ENTITY_KINDS.UNIT,
      typeId: 'mule',
      factionId: this.teamFactions[team],
      team,
      x: clamp(x, 12, WORLD_WIDTH - 12),
      y: clamp(y, 12, WORLD_HEIGHT - 12),
      vx: 0,
      vy: 0,
      facing: team === 0 ? -Math.PI / 2 : Math.PI / 2,
      radius: 10.5,
      hp: BALANCE.economy.muleHp,
      maxHp: BALANCE.economy.muleHp,
      lastDamagedAt: -999,
      lastAttackAt: -999,
      armor: 0,
      moveSpeed: BALANCE.economy.muleMoveSpeed,
      sightRange: 110,
      supplyCost: 0,
      mineralCost: 0,
      gasCost: 0,
      isWorker: true,
      isMule: true,
      isBiological: false,
      isArmored: false,
      isFlying: false,
      isHealer: false,
      attack: null,
      heal: null,
      attackCooldown: 0,
      abilityCooldown: 0,
      stimTimer: 0,
      frenzyTimer: 0,
      burrowTimer: 0,
      isSieged: false,
      isBurrowed: false,
      healTargetId: null,
      autoTargetId: null,
      guardPos: null,
      pendingAbility: null,
      order: ORDER_TYPES.IDLE,
      targetX: null,
      targetY: null,
      targetEntityId: null,
      targetResourceId: null,
      harvestState: null,
      cargoAmount: 0,
      cargoKind: null,
      miningTimer: 0,
      moveTarget: null,
      wantsMove: false,
      path: [],
      _pathGoal: null,
      _repathTimer: 0,
      squad: null,
      lifeTimer: duration,
      isDead: false,
    };
    this.entities.push(unit);
    this._units.push(unit);
    this._fogDirty = true;
    this.entitiesById.set(id, unit);
    return unit;
  }

  getEntityById(id) {
    return this.entitiesById.get(id) || null;
  }

  getResourceById(id) {
    return this.resourcesById.get(id) || null;
  }

  hasUpgrade(team, upgradeId) {
    return this.teams[team]?.upgrades?.includes(upgradeId) || false;
  }

  isWorldVisibleToTeam(team, x, y) {
    return this.fog.isWorldVisibleToTeam(team, x, y);
  }

  getGhostBuildingsForTeam(team) {
    return this.fog.getGhostBuildingsForTeam(team);
  }

  canPlaceBuilding(team, buildingTypeId, tileX, tileY) {
    return this.pathing.canPlaceBuilding(this, team, buildingTypeId, tileX, tileY);
  }

  getHarvestMultiplier() {
    return this.phase === MATCH_PHASE.REGULATION
      ? 1
      : BALANCE.match.overtimeHarvestMultiplier;
  }

  addProjectile(proj) {
    this.projectiles.push({
      id: `p_${this.nextProjectileId++}`,
      ...proj,
    });
  }

  addEffect(eff) {
    this.effects.push({
      id: `e_${this.nextEffectId++}`,
      ...eff,
    });
  }

  pushAudioForTeam(team, kind, x = null, y = null, checkVisibility = false, extra = null) {
    const t = team === 1 ? 1 : 0;
    if (checkVisibility && x != null && y != null && !this.fog.isWorldVisibleToTeam(t, x, y)) {
      return;
    }
    if (this.teamAudioQueues[t].length < 24) {
      this.teamAudioQueues[t].push(
        extra && typeof extra === 'object'
          ? { kind, x, y, time: this.time, ...extra }
          : { kind, x, y, time: this.time }
      );
    }
  }

  pushAudioForAll(kind, x = null, y = null, extra = null) {
    this.pushAudioForTeam(0, kind, x, y, false, extra);
    this.pushAudioForTeam(1, kind, x, y, false, extra);
  }

  pushAlertForTeam(team, kind, message, x = null, y = null) {
    const t = team === 1 ? 1 : 0;
    if (this.teamAlertQueues[t].length < 16) {
      this.teamAlertQueues[t].push({ kind, message, x, y, time: this.time });
    }
  }

  _getEntityAudioMaterial(entity) {
    if (!entity) return 'mech';
    if (entity.factionId === 'lotus') return 'lotus';
    if (entity.factionId === 'swarm' || entity.isBiological) return 'bio';
    return 'mech';
  }

  _incTelemetryCount(team, bucket, key, amount = 1) {
    if (!key || !(amount > 0)) return;
    const tel = this.teams[team]?.telemetry;
    if (!tel || !tel[bucket]) return;
    tel[bucket][key] = (tel[bucket][key] || 0) + amount;
  }

  onEntityDied(entity, killerTeam) {
    if (entity.kind === ENTITY_KINDS.UNIT && !entity.isMule) {
      this.teams[entity.team].stats.unitsLost += 1;
      this._incTelemetryCount(entity.team, 'unitsLostByType', entity.typeId, 1);
    }
    this.addEffect({
      team: entity.team,
      kind: entity.kind === ENTITY_KINDS.BUILDING ? 'building_destroy' : 'unit_death',
      x: entity.x,
      y: entity.y,
      radius: entity.kind === ENTITY_KINDS.BUILDING ? 36 : 16,
      duration: 0.45,
      remaining: 0.45,
    });
    const mat = this._getEntityAudioMaterial(entity);
    if (entity.kind === ENTITY_KINDS.BUILDING) {
      this.pushAudioForTeam(entity.team, `building_destroyed_${mat}`, entity.x, entity.y, false);
      if (killerTeam !== undefined && killerTeam !== entity.team) {
        this.pushAudioForTeam(killerTeam, `building_destroyed_${mat}`, entity.x, entity.y, true);
      }
    } else {
      this.pushAudioForTeam(entity.team, `unit_lost_${mat}`, entity.x, entity.y, false);
      if (killerTeam !== undefined && killerTeam !== entity.team) {
        this.pushAudioForTeam(killerTeam, `enemy_killed_${mat}`, entity.x, entity.y, true);
      }
    }
  }

  _hasTechRequirements(team, buildingDef) {
    if (!buildingDef.requires || buildingDef.requires.length === 0) return true;
    return buildingDef.requires.every((reqId) =>
      this.entities.some(
        (e) =>
          e.kind === ENTITY_KINDS.BUILDING &&
          !e.isDead &&
          e.hp > 0 &&
          e.team === team &&
          e.typeId === reqId &&
          e.isConstructed
      )
    );
  }

  _pushGroundUnitsOutOfRect(tileX, tileY, tileW, tileH) {
    const rx = tileX * TILE_SIZE;
    const ry = tileY * TILE_SIZE;
    const rw = tileW * TILE_SIZE;
    const rh = tileH * TILE_SIZE;
    const units = this._units || this.entities;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== ENTITY_KINDS.UNIT || u.isDead || u.isFlying) continue;
      const r = u.radius || 9;
      const overlaps = u.x + r > rx && u.x - r < rx + rw && u.y + r > ry && u.y - r < ry + rh;
      const nearNewBuilding =
        !overlaps &&
        r > TILE_SIZE * 0.5 &&
        u.x + r + TILE_SIZE > rx &&
        u.x - r - TILE_SIZE < rx + rw &&
        u.y + r + TILE_SIZE > ry &&
        u.y - r - TILE_SIZE < ry + rh;

      if (overlaps) {
        const leftD = u.x - rx;
        const rightD = rx + rw - u.x;
        const topD = u.y - ry;
        const botD = ry + rh - u.y;
        const m = Math.min(leftD, rightD, topD, botD);
        if (m === leftD) u.x = clamp(rx - r - 2, r, WORLD_WIDTH - r);
        else if (m === rightD) u.x = clamp(rx + rw + r + 2, r, WORLD_WIDTH - r);
        else if (m === topD) u.y = clamp(ry - r - 2, r, WORLD_HEIGHT - r);
        else u.y = clamp(ry + rh + r + 2, r, WORLD_HEIGHT - r);
        this.pathing._pushOutOfObstacles(this, u);
      }

      if ((overlaps || nearNewBuilding) && !this.pathing.isPointWalkable(u.team, u.x, u.y, r)) {
        const safe = this.pathing.findNearestWalkablePoint(u.team, u.x, u.y, r);
        u.x = safe.x;
        u.y = safe.y;
        this.pathing._pushOutOfObstacles(this, u);
        u.path = [];
        u._repathTimer = 0;
      }
    }
  }

  buildStructureOnTile(team, buildingTypeId, tileX, tileY) {
    if (this.status !== MATCH_STATUS.PLAYING) {
      return { ok: false, reason: 'Match has ended' };
    }
    const t = team === 1 ? 1 : 0;
    const factionId = this.teamFactions[t];
    const def = getBuildingDef(factionId, buildingTypeId);
    if (!def) {
      return { ok: false, reason: 'Unknown building type' };
    }

    const place = this.canPlaceBuilding(t, buildingTypeId, tileX, tileY);
    if (!place.ok) {
      return { ok: false, reason: place.reason };
    }

    if (!this._hasTechRequirements(t, def)) {
      return { ok: false, reason: 'Missing tech prerequisite' };
    }

    const teamState = this.teams[t];
    const freeCost = this._isZeroCostForTeam(t);
    const minCost = freeCost ? 0 : def.mineralCost;
    const gasCost = freeCost ? 0 : def.gasCost;
    if (teamState.minerals < minCost || teamState.gas < gasCost) {
      return { ok: false, reason: 'Insufficient resources' };
    }

    teamState.minerals -= minCost;
    teamState.gas -= gasCost;
    teamState.stats.buildingsBuilt += 1;
    this._incTelemetryCount(t, 'buildingsBuiltByType', buildingTypeId, 1);

    const finalX = place.tileX ?? tileX;
    const finalY = place.tileY ?? tileY;
    const immediate = this._isInstantBuildForTeam(t);
    const building = this._createBuildingEntity(
      t,
      buildingTypeId,
      finalX,
      finalY,
      immediate,
      place.geyser ? place.geyser.id : null
    );

    this.pathing.updateGrid(this);
    if (!def.autoLowersForAllies) {
      this._pushGroundUnitsOutOfRect(finalX, finalY, def.tileW, def.tileH);
    }
    const units = this._units || this.entities;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind === ENTITY_KINDS.UNIT && !u.isDead && !u.isFlying && u.wantsMove) {
        u._repathTimer = 0;
      }
    }

    if (immediate) {
      if (building.isGasExtractor) {
        this._assignWorkersToCompletedExtractor(building);
      }
      this._recomputeTeamSupplyAndStats();
      this.fog.update(this);
      this.pushAudioForTeam(t, 'building_complete', building.x, building.y);
    } else {
      this.fog.update(this);
      this.pushAudioForTeam(t, 'build_start', building.x, building.y);
    }

    return { ok: true, buildingId: building.id, building };
  }

  buildGasExtractor(team, resourceId) {
    const t = team === 1 ? 1 : 0;
    const geyser = this.getResourceById(resourceId);
    if (!geyser || geyser.kind !== 'gas') {
      return { ok: false, reason: 'Invalid gas geyser' };
    }
    const faction = getFaction(this.teamFactions[t]);
    return this.buildStructureOnTile(t, faction.gasBuilding, geyser.tileX, geyser.tileY);
  }

  _getPendingQueuedSupply(team) {
    let pending = 0;
    for (const b of this.entities) {
      if (
        b.kind !== ENTITY_KINDS.BUILDING ||
        b.isDead ||
        b.hp <= 0 ||
        b.team !== team ||
        !b.queue
      ) {
        continue;
      }
      for (const item of b.queue) {
        if (item.kind === 'unit') {
          const uDef = getUnitDef(b.factionId, item.typeId);
          pending += uDef?.supplyCost || 0;
        }
      }
    }
    return pending;
  }

  trainUnit(team, buildingId, unitTypeId) {
    if (this.status !== MATCH_STATUS.PLAYING) {
      return { ok: false, reason: 'Match has ended' };
    }
    const t = team === 1 ? 1 : 0;
    const building = this.getEntityById(buildingId);
    if (
      !building ||
      building.kind !== ENTITY_KINDS.BUILDING ||
      building.isDead ||
      building.hp <= 0 ||
      building.team !== t
    ) {
      return { ok: false, reason: 'Invalid production building' };
    }
    if (!building.isConstructed) {
      return { ok: false, reason: 'Building is still under construction' };
    }

    const bDef = getBuildingDef(building.factionId, building.typeId);
    if (!bDef || !bDef.trains.includes(unitTypeId)) {
      return { ok: false, reason: 'Building cannot train this unit' };
    }
    if (building.queue.length >= BALANCE.economy.maxQueueLength) {
      return { ok: false, reason: 'Production queue is full' };
    }

    const uDef = getUnitDef(building.factionId, unitTypeId);
    if (!uDef) {
      return { ok: false, reason: 'Unknown unit type' };
    }

    this._recomputeTeamSupplyAndStats();
    const teamState = this.teams[t];
    const pendingSupply = this._getPendingQueuedSupply(t);
    if (teamState.supplyUsed + pendingSupply + uDef.supplyCost > teamState.supplyCap) {
      return { ok: false, reason: 'Capacity limit reached' };
    }
    const freeCost = this._isZeroCostForTeam(t);
    const minCost = freeCost ? 0 : uDef.mineralCost;
    const gasCost = freeCost ? 0 : uDef.gasCost;
    if (teamState.minerals < minCost || teamState.gas < gasCost) {
      return { ok: false, reason: 'Insufficient resources' };
    }

    teamState.minerals -= minCost;
    teamState.gas -= gasCost;

    building.queue.push({
      kind: 'unit',
      typeId: unitTypeId,
      totalTime: uDef.buildTime,
      remaining: uDef.buildTime,
      mineralCost: minCost,
      gasCost: gasCost,
    });

    if (this._isInstantBuildForTeam(t)) {
      while (building.queue.length > 0) {
        this._completeBuildingQueueHead(building);
      }
      this._recomputeTeamSupplyAndStats();
      this.pathing.updateGrid(this);
      this.fog.update(this);
    } else {
      this.pushAudioForTeam(t, 'ui_queue', building.x, building.y);
    }
    return { ok: true };
  }

  researchUpgrade(team, buildingId, upgradeId) {
    if (this.status !== MATCH_STATUS.PLAYING) {
      return { ok: false, reason: 'Match has ended' };
    }
    const t = team === 1 ? 1 : 0;
    const building = this.getEntityById(buildingId);
    if (
      !building ||
      building.kind !== ENTITY_KINDS.BUILDING ||
      building.isDead ||
      building.hp <= 0 ||
      building.team !== t
    ) {
      return { ok: false, reason: 'Invalid research building' };
    }
    if (!building.isConstructed) {
      return { ok: false, reason: 'Building is still under construction' };
    }

    const bDef = getBuildingDef(building.factionId, building.typeId);
    if (!bDef || !bDef.researches.includes(upgradeId)) {
      return { ok: false, reason: 'Building cannot research this upgrade' };
    }
    if (building.queue.length >= BALANCE.economy.maxQueueLength) {
      return { ok: false, reason: 'Research queue is full' };
    }

    const teamState = this.teams[t];
    if (teamState.upgrades.includes(upgradeId)) {
      return { ok: false, reason: 'Upgrade already researched' };
    }

    const alreadyQueued = this.entities.some(
      (e) =>
        e.kind === ENTITY_KINDS.BUILDING &&
        !e.isDead &&
        e.team === t &&
        e.queue?.some((q) => q.kind === 'upgrade' && q.typeId === upgradeId)
    );
    if (alreadyQueued) {
      return { ok: false, reason: 'Upgrade already in progress' };
    }

    const upgDef = getUpgradeDef(building.factionId, upgradeId);
    if (!upgDef) {
      return { ok: false, reason: 'Unknown upgrade' };
    }
    const freeCost = this._isZeroCostForTeam(t);
    const minCost = freeCost ? 0 : upgDef.mineralCost;
    const gasCost = freeCost ? 0 : upgDef.gasCost;
    if (teamState.minerals < minCost || teamState.gas < gasCost) {
      return { ok: false, reason: 'Insufficient resources' };
    }

    teamState.minerals -= minCost;
    teamState.gas -= gasCost;

    building.queue.push({
      kind: 'upgrade',
      typeId: upgradeId,
      totalTime: upgDef.researchTime,
      remaining: upgDef.researchTime,
      mineralCost: minCost,
      gasCost: gasCost,
    });

    if (this._isInstantBuildForTeam(t)) {
      while (building.queue.length > 0) {
        this._completeBuildingQueueHead(building);
      }
      this._recomputeTeamSupplyAndStats();
    } else {
      this.pushAudioForTeam(t, 'ui_queue', building.x, building.y);
    }
    return { ok: true };
  }

  cancelQueueItem(team, buildingId, idx) {
    if (this.status !== MATCH_STATUS.PLAYING) {
      return { ok: false, reason: 'Match has ended' };
    }
    const t = team === 1 ? 1 : 0;
    const building = this.getEntityById(buildingId);
    if (
      !building ||
      building.kind !== ENTITY_KINDS.BUILDING ||
      building.isDead ||
      building.team !== t
    ) {
      return { ok: false, reason: 'Invalid building' };
    }
    if (!Number.isInteger(idx) || idx < 0 || idx >= building.queue.length) {
      return { ok: false, reason: 'Invalid queue index' };
    }

    const [removed] = building.queue.splice(idx, 1);
    this.teams[t].minerals += removed.mineralCost || 0;
    this.teams[t].gas += removed.gasCost || 0;
    this.pushAudioForTeam(t, 'ui_cancel', building.x, building.y);
    return { ok: true };
  }

  salvageStructure(team, buildingId) {
    if (this.status !== MATCH_STATUS.PLAYING) {
      return { ok: false, reason: 'Match has ended' };
    }
    const t = team === 1 ? 1 : 0;
    const building = this.getEntityById(buildingId);
    if (
      !building ||
      building.kind !== ENTITY_KINDS.BUILDING ||
      building.isDead ||
      building.hp <= 0 ||
      building.team !== t
    ) {
      return { ok: false, reason: 'Invalid building' };
    }

    if (building.isMainBase) {
      const mainBases = this.entities.filter(
        (e) =>
          e.kind === ENTITY_KINDS.BUILDING &&
          !e.isDead &&
          e.hp > 0 &&
          e.team === t &&
          e.isMainBase
      );
      if (mainBases.length <= 1) {
        return { ok: false, reason: 'Cannot salvage your only main base' };
      }
    }

    // Refund queued items 100%, and 75% of building cost
    for (const item of building.queue) {
      this.teams[t].minerals += item.mineralCost || 0;
      this.teams[t].gas += item.gasCost || 0;
    }
    building.queue.length = 0;

    const bDef = getBuildingDef(building.factionId, building.typeId);
    if (bDef && !this._isZeroCostForTeam(t)) {
      const ratio = BALANCE.economy.salvageRefundRatio;
      const totalMax = Math.max(1, (building.maxHp || 0) + (building.maxShield || 0));
      const totalCur = Math.max(0, (building.hp || 0) + (building.shield || 0));
      const hpRatio = clamp(totalCur / totalMax, 0, 1);
      this.teams[t].minerals += Math.round((bDef.mineralCost || 0) * ratio * hpRatio);
      this.teams[t].gas += Math.round((bDef.gasCost || 0) * ratio * hpRatio);
    }

    building.hp = 0;
    building.isDead = true;
    this.entities = this.entities.filter((e) => !e.isDead);
    this.entitiesById.delete(building.id);
    this._rebuildEntityPartitions();
    this._pathGridDirty = true;

    this._recomputeTeamSupplyAndStats();
    this.pathing.updateGrid(this);
    this._pathGridDirty = false;
    this.fog.update(this);
    this._fogDirty = false;
    this.pushAudioForTeam(t, 'salvage', building.x, building.y);
    return { ok: true };
  }

  setRallyPoint(team, buildingIds, x, y) {
    if (this.status !== MATCH_STATUS.PLAYING) {
      return { ok: false, reason: 'Match has ended' };
    }
    const t = team === 1 ? 1 : 0;
    const ids = normalizeIdList(buildingIds, 50);
    const rx = safeCoord(x, WORLD_WIDTH * 0.5, 12, WORLD_WIDTH - 12);
    const ry = safeCoord(y, WORLD_HEIGHT * 0.5, 12, WORLD_HEIGHT - 12);
    let updated = 0;

    for (const id of ids) {
      const b = this.getEntityById(id);
      if (b && b.kind === ENTITY_KINDS.BUILDING && !b.isDead && b.team === t) {
        b.rallyPoint = { x: rx, y: ry };
        b.hasCustomRally = true;
        updated += 1;
      }
    }
    return { ok: updated > 0, updated };
  }

  assignSquad(team, unitIds, squadName) {
    if (this.status !== MATCH_STATUS.PLAYING) {
      return { ok: false, reason: 'Match has ended' };
    }
    const t = team === 1 ? 1 : 0;
    const ids = normalizeIdList(unitIds, 200);
    const normalized = squadName === 'A' || squadName === 'B' ? squadName : null;
    let updated = 0;

    for (const id of ids) {
      const u = this.getEntityById(id);
      if (u && u.kind === ENTITY_KINDS.UNIT && !u.isDead && u.team === t) {
        u.squad = normalized;
        updated += 1;
      }
    }
    return { ok: updated > 0, updated };
  }

  _findNearestResource(x, y, preferKind = null) {
    let best = null;
    let bestDist = Infinity;
    for (const r of this.resources) {
      if (r.amount <= 0) continue;
      if (preferKind === 'mineral' && r.kind !== 'mineral' && r.kind !== 'gold_mineral') continue;
      if (preferKind === 'gas' && r.kind !== 'gas') continue;
      const d = Math.hypot(r.x - x, r.y - y);
      if (d < bestDist) {
        bestDist = d;
        best = r;
      }
    }
    return best;
  }

  _isFormationSegmentWalkable(team, x0, y0, x1, y1, radius = 9) {
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const stepSize = TILE_SIZE * 0.5;
    const steps = Math.max(1, Math.ceil(dist / stepSize));
    const wide = (radius || 9) > TILE_SIZE * 0.5;
    for (let s = 0; s <= steps; s++) {
      const frac = s / steps;
      const sx = x0 + (x1 - x0) * frac;
      const sy = y0 + (y1 - y0) * frac;
      if (wide) {
        if (!this.pathing.isPointWalkable(team, sx, sy, radius)) {
          return false;
        }
      } else {
        const col = Math.floor(sx / TILE_SIZE);
        const row = Math.floor(sy / TILE_SIZE);
        if (!this.pathing.isTileWalkable(team, col, row)) {
          return false;
        }
      }
    }
    return true;
  }

  commandUnits(team, unitIds, order) {
    if (this.status !== MATCH_STATUS.PLAYING) {
      return { ok: false, reason: 'Match has ended' };
    }
    const t = team === 1 ? 1 : 0;
    const ids = normalizeIdList(unitIds, 200);
    if (!order || !VALID_ORDER_TYPES.has(order.type)) {
      return { ok: false, reason: 'Invalid order' };
    }

    let count = 0;
    const moveGroup = [];

    for (const id of ids) {
      const u = this.getEntityById(id);
      if (!u || u.kind !== ENTITY_KINDS.UNIT || u.isDead || u.hp <= 0 || u.team !== t) {
        continue;
      }

      // M.U.L.E.s are temporary harvesters only (prevents remote scouting/Watchtower hold abuse)
      if (u.isMule && order.type !== ORDER_TYPES.HARVEST) {
        continue;
      }

      if (order.type === ORDER_TYPES.HARVEST) {
        if (!u.isWorker) continue;
        u.pendingAbility = null;
        u.healTargetId = null;
        u.autoTargetId = null;
        u.guardPos = null;
        u._pathGoal = null;
        u._repathTimer = 0;

        let res = order.targetResourceId ? this.getResourceById(order.targetResourceId) : null;
        if (!res && order.x != null && order.y != null) {
          res = this._findNearestResource(
            safeCoord(order.x, u.x, 0, WORLD_WIDTH),
            safeCoord(order.y, u.y, 0, WORLD_HEIGHT),
            null
          );
        }
        if (!res) {
          res = this._findNearestResource(u.x, u.y, 'mineral');
        }
        if (res) {
          u.order = ORDER_TYPES.HARVEST;
          u.targetEntityId = null;
          u.targetResourceId = res.id;
          u.miningTimer = 0;
          u.harvestState = u.cargoAmount > 0 ? 'returning' : 'to_resource';
          u.moveTarget = u.harvestState === 'to_resource' ? { x: res.x, y: res.y } : null;
          u.wantsMove = true;
          u.path = [];
          u._pathGoal = null;
          u._repathTimer = 0;
          count += 1;
        }
        continue;
      }

      if (order.type === ORDER_TYPES.ATTACK_TARGET) {
        if (!order.targetId) continue;
        const target = this.getEntityById(order.targetId);
        const visible =
          target &&
          !target.isDead &&
          target.hp > 0 &&
          target.team !== t &&
          (target.kind === ENTITY_KINDS.BUILDING
            ? this.fog?._isBuildingSeen(t, target)
            : this.isWorldVisibleToTeam(t, target.x, target.y));
        if (!visible) {
          continue;
        }
        u.pendingAbility = null;
        u.healTargetId = null;
        u.autoTargetId = null;
        u.guardPos = null;
        u._pathGoal = null;
        u.targetResourceId = null;
        u.harvestState = null;
        u.order = ORDER_TYPES.ATTACK_TARGET;
        u.targetEntityId = target.id;
        u.targetX = safeCoord(target.x, u.x, 10, WORLD_WIDTH - 10);
        u.targetY = safeCoord(target.y, u.y, 10, WORLD_HEIGHT - 10);
        u.moveTarget = { x: u.targetX, y: u.targetY };
        u.wantsMove = true;
        u.path = [];
        u._repathTimer = 0;
        count += 1;
        continue;
      }

      u.pendingAbility = null;
      u.healTargetId = null;
      u.autoTargetId = null;
      u.guardPos = null;
      u._pathGoal = null;
      u._repathTimer = 0;

      // Clear harvest state for non-harvest orders
      u.targetResourceId = null;
      u.harvestState = null;

      if (order.type === ORDER_TYPES.HOLD) {
        u.order = ORDER_TYPES.HOLD;
        u.targetX = u.x;
        u.targetY = u.y;
        u.moveTarget = null;
        u.wantsMove = false;
        u.targetEntityId = null;
        u.path = [];
        count += 1;
        continue;
      }

      // Collect MOVE, ATTACK_MOVE for group formation spread
      moveGroup.push(u);
    }

    if (moveGroup.length === 1) {
      const u = moveGroup[0];
      const tx = safeCoord(order.x, u.x, 10, WORLD_WIDTH - 10);
      const ty = safeCoord(order.y, u.y, 10, WORLD_HEIGHT - 10);
      u.order = order.type;
      u.targetEntityId = null;
      u.targetX = tx;
      u.targetY = ty;
      u.moveTarget = { x: tx, y: ty };
      u.wantsMove = true;
      u.path = [];
      u._repathTimer = 0;
      count += 1;
    } else if (moveGroup.length > 1) {
      let cx = 0;
      let cy = 0;
      for (const u of moveGroup) {
        cx += u.x;
        cy += u.y;
      }
      cx /= moveGroup.length;
      cy /= moveGroup.length;

      const tx = safeCoord(order.x, cx, 12, WORLD_WIDTH - 12);
      const ty = safeCoord(order.y, cy, 12, WORLD_HEIGHT - 12);

      const dx = tx - cx;
      const dy = ty - cy;
      const dist = Math.hypot(dx, dy);
      const fx = dist > 1 ? dx / dist : 0;
      const fy = dist > 1 ? dy / dist : (t === 0 ? -1 : 1);
      const px = -fy;
      const py = fx;

      const getRoleTier = (u) => (u.isHealer ? 2 : u.isWorker ? 1 : 0);
      const getRange = (u) => {
        const eff = this.combat.getEffectiveAttack(this, u);
        return eff ? eff.range : 0;
      };

      const sorted = [...moveGroup].sort((a, b) => {
        const tierDiff = getRoleTier(a) - getRoleTier(b);
        if (tierDiff !== 0) return tierDiff;
        const rangeDiff = getRange(a) - getRange(b);
        if (rangeDiff !== 0) return rangeDiff;
        const radDiff = (a.radius || 9) - (b.radius || 9);
        if (radDiff !== 0) return radDiff;
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      });

      const spacing = BALANCE.combat.formationSpacing ?? 22;
      const rowSpacing = BALANCE.combat.formationRowSpacing ?? 22;
      const curve = BALANCE.combat.formationConcaveCurve ?? 0.25;
      const maxPerRow = Math.max(1, BALANCE.combat.formationMaxPerRow ?? 5);

      // Build formation ranks, starting a new rank whenever roleTier changes so
      // non-combat workers/healers always form behind armed combat units.
      const rows = [];
      let currentRow = [];
      let currentTier = null;
      for (const u of sorted) {
        const tier = getRoleTier(u);
        if (currentRow.length >= maxPerRow || (currentTier !== null && tier !== currentTier)) {
          rows.push(currentRow);
          currentRow = [];
        }
        currentRow.push(u);
        currentTier = tier;
      }
      if (currentRow.length > 0) {
        rows.push(currentRow);
      }
      const totalRows = rows.length;

      const rawCol = clamp(Math.floor(tx / TILE_SIZE), 0, GRID_COLS - 1);
      const rawRow = clamp(Math.floor(ty / TILE_SIZE), 0, GRID_ROWS - 1);
      let ax = tx;
      let ay = ty;
      if (!this.pathing.isTileWalkable(t, rawCol, rawRow)) {
        const grid = this.pathing.teamGrids[t];
        const [wc, wr] = this.pathing._findNearestWalkableTile(grid, rawCol, rawRow);
        ax = clamp((wc + 0.5) * TILE_SIZE, 12, WORLD_WIDTH - 12);
        ay = clamp((wr + 0.5) * TILE_SIZE, 12, WORLD_HEIGHT - 12);
      }

      const usedGroundSlots = [];
      const isNearUsed = (x, y) =>
        usedGroundSlots.some((s) => Math.hypot(s.x - x, s.y - y) < 6);

      for (let rowIdx = 0; rowIdx < totalRows; rowIdx++) {
        const rowUnits = rows[rowIdx];
        const rowLen = rowUnits.length;

        let meanRowCurve = 0;
        const lats = new Array(rowLen);
        const rawCurves = new Array(rowLen);
        for (let colIdx = 0; colIdx < rowLen; colIdx++) {
          const lat = (colIdx - (rowLen - 1) / 2) * spacing;
          const rc = Math.abs(lat) * curve;
          lats[colIdx] = lat;
          rawCurves[colIdx] = rc;
          meanRowCurve += rc;
        }
        meanRowCurve /= rowLen;

        for (let colIdx = 0; colIdx < rowLen; colIdx++) {
          const u = rowUnits[colIdx];
          const uRad = u.radius || 9;
          const margin = Math.max(12, uRad);
          const lat = lats[colIdx];
          const along = ((totalRows - 1) / 2 - rowIdx) * rowSpacing + (rawCurves[colIdx] - meanRowCurve);

          let uAx = ax;
          let uAy = ay;
          if (!u.isFlying && uRad > TILE_SIZE * 0.5 && !this.pathing.isPointWalkable(t, ax, ay, uRad)) {
            const safeA = this.pathing.findNearestWalkablePoint(t, ax, ay, uRad);
            uAx = clamp(safeA.x, margin, WORLD_WIDTH - margin);
            uAy = clamp(safeA.y, margin, WORLD_HEIGHT - margin);
          }

          const baseX = u.isFlying ? tx : uAx;
          const baseY = u.isFlying ? ty : uAy;
          const rawX = clamp(baseX + px * lat + fx * along, margin, WORLD_WIDTH - margin);
          const rawY = clamp(baseY + py * lat + fy * along, margin, WORLD_HEIGHT - margin);

          let ux = rawX;
          let uy = rawY;

          if (!u.isFlying) {
            const alphas = [1.0, 0.75, 0.5, 0.25, 0];
            for (const alpha of alphas) {
              const candX = clamp(uAx + (rawX - uAx) * alpha, margin, WORLD_WIDTH - margin);
              const candY = clamp(uAy + (rawY - uAy) * alpha, margin, WORLD_HEIGHT - margin);
              if (this._isFormationSegmentWalkable(t, uAx, uAy, candX, candY, uRad)) {
                ux = candX;
                uy = candY;
                break;
              }
            }

            if (isNearUsed(ux, uy)) {
              let foundAlt = false;
              const radii = [12, 22];
              for (const rad of radii) {
                for (let k = 0; k < 8; k++) {
                  const ang = (k * Math.PI) / 4;
                  const altX = clamp(uAx + Math.cos(ang) * rad, margin, WORLD_WIDTH - margin);
                  const altY = clamp(uAy + Math.sin(ang) * rad, margin, WORLD_HEIGHT - margin);
                  if (
                    !isNearUsed(altX, altY) &&
                    this._isFormationSegmentWalkable(t, uAx, uAy, altX, altY, uRad)
                  ) {
                    ux = altX;
                    uy = altY;
                    foundAlt = true;
                    break;
                  }
                }
                if (foundAlt) break;
              }
            }

            usedGroundSlots.push({ x: ux, y: uy });
          }

          u.order = order.type;
          u.targetEntityId = null;
          u.targetX = ux;
          u.targetY = uy;
          u.moveTarget = { x: ux, y: uy };
          u.wantsMove = true;
          u.path = [];
          u._repathTimer = 0;
          count += 1;
        }
      }
    }

    return { ok: count > 0, count };
  }

  useUnitAbility(team, unitIds, abilityId, target = null) {
    if (this.status !== MATCH_STATUS.PLAYING) {
      return { ok: false, reason: 'Match has ended' };
    }
    const t = team === 1 ? 1 : 0;
    const ids = normalizeIdList(unitIds, 200);
    let activated = 0;
    let didBlink = false;

    for (const id of ids) {
      const u = this.getEntityById(id);
      if (!u || u.kind !== ENTITY_KINDS.UNIT || u.isDead || u.hp <= 0 || u.team !== t) {
        continue;
      }
      const def = getUnitDef(u.factionId, u.typeId);
      if (!def?.ability || def.ability.id !== abilityId) continue;
      if (u.abilityCooldown > 0) continue;

      if (abilityId === 'stimpack') {
        if (u.hp <= (def.ability.hpCost || 10)) continue;
        u.hp -= def.ability.hpCost || 10;
        u.stimTimer = def.ability.duration || 7;
        u.abilityCooldown = def.ability.cooldown || 12;
        activated += 1;
        this.addEffect({
          team: t,
          kind: 'stimpack',
          x: u.x,
          y: u.y,
          radius: 16,
          duration: 0.35,
          remaining: 0.35,
        });
        this.pushAudioForTeam(t, 'stimpack', u.x, u.y);
      } else if (abilityId === 'siege_toggle') {
        u.isSieged = !u.isSieged;
        u.abilityCooldown = def.ability.cooldown || 1.5;
        if (u.isSieged) {
          u.wantsMove = false;
          u.path = [];
        }
        activated += 1;
        this.addEffect({
          team: t,
          kind: 'siege_toggle',
          x: u.x,
          y: u.y,
          radius: 20,
          duration: 0.3,
          remaining: 0.3,
        });
        this.pushAudioForTeam(t, 'siege_toggle', u.x, u.y);
      } else if (abilityId === 'yamato') {
        const tx = safeCoord(target?.x, u.x, 8, WORLD_WIDTH - 8);
        const ty = safeCoord(target?.y, u.y, 8, WORLD_HEIGHT - 8);
        const range = def.ability.range || 210;
        if (Math.hypot(tx - u.x, ty - u.y) <= range) {
          u.pendingAbility = null;
          u.abilityCooldown = def.ability.cooldown || 16;
          this.combat.executeYamato(this, u, tx, ty);
        } else {
          u.pendingAbility = { id: 'yamato', x: tx, y: ty };
          u.moveTarget = { x: tx, y: ty };
          u.wantsMove = true;
        }
        activated += 1;
      } else if (abilityId === 'tunnel_regen') {
        u.burrowTimer = def.ability.duration || 3;
        u.isBurrowed = true;
        u.abilityCooldown = def.ability.cooldown || 14;
        u.wantsMove = false;
        u.path = [];
        activated += 1;
        this.addEffect({
          team: t,
          kind: 'burrow',
          x: u.x,
          y: u.y,
          radius: 18,
          duration: 0.4,
          remaining: 0.4,
        });
        this.pushAudioForTeam(t, 'burrow', u.x, u.y);
      } else if (abilityId === 'frenzy_roar') {
        u.frenzyTimer = def.ability.duration || 6;
        u.abilityCooldown = def.ability.cooldown || 14;
        activated += 1;
        this.addEffect({
          team: t,
          kind: 'frenzy_roar',
          x: u.x,
          y: u.y,
          radius: 24,
          duration: 0.45,
          remaining: 0.45,
        });
        this.pushAudioForTeam(t, 'frenzy_roar', u.x, u.y);
      } else if (abilityId === 'chi_blink') {
        const tx = safeCoord(target?.x, u.x, 8, WORLD_WIDTH - 8);
        const ty = safeCoord(target?.y, u.y, 8, WORLD_HEIGHT - 8);
        const cdMult = this.hasUpgrade(t, 'astral_resonance')
          ? BALANCE.lotus.upgrades.astral_resonance.cooldownMultiplier
          : 1;
        u.pendingAbility = null;
        u.abilityCooldown = (def.ability.cooldown || 12) * cdMult;
        this.combat.executeChiBlink(this, u, tx, ty);
        didBlink = true;
        activated += 1;
      } else if (abilityId === 'astral_storm') {
        const tx = safeCoord(target?.x, u.x, 8, WORLD_WIDTH - 8);
        const ty = safeCoord(target?.y, u.y, 8, WORLD_HEIGHT - 8);
        const range = def.ability.range || 195;
        const cdMult = this.hasUpgrade(t, 'astral_resonance')
          ? BALANCE.lotus.upgrades.astral_resonance.cooldownMultiplier
          : 1;
        if (Math.hypot(tx - u.x, ty - u.y) <= range) {
          u.pendingAbility = null;
          u.abilityCooldown = (def.ability.cooldown || 16) * cdMult;
          this.combat.executeAstralStorm(this, u, tx, ty);
        } else {
          u.pendingAbility = { id: 'astral_storm', x: tx, y: ty };
          u.moveTarget = { x: tx, y: ty };
          u.wantsMove = true;
        }
        activated += 1;
      }
    }

    if (activated > 0) {
      this._incTelemetryCount(t, 'abilitiesUsedByType', abilityId, 1);
    }
    if (didBlink) {
      this.fog.update(this);
      this._fogDirty = false;
    }

    return { ok: activated > 0, activated };
  }

  useCommandAbility(team, abilityId, target = null) {
    if (this.status !== MATCH_STATUS.PLAYING) {
      return { ok: false, reason: 'Match has ended' };
    }
    const t = team === 1 ? 1 : 0;
    const teamState = this.teams[t];
    const def = getCommandAbilityDef(teamState.factionId, abilityId);
    if (!def) {
      return { ok: false, reason: 'Unknown command ability' };
    }
    if ((teamState.commandCooldowns[abilityId] || 0) > 0) {
      return { ok: false, reason: 'Command ability on cooldown' };
    }
    const energyCost = this._isZeroCostForTeam(t) ? 0 : def.energyCost;
    if (teamState.energy < energyCost) {
      return { ok: false, reason: 'Insufficient energy' };
    }

    const tx = safeCoord(target?.x, WORLD_WIDTH / 2, 16, WORLD_WIDTH - 16);
    const ty = safeCoord(target?.y, WORLD_HEIGHT / 2, 16, WORLD_HEIGHT - 16);

    // Require vision or home build zone for M.U.L.E. Drop (prevents blind Fog-of-War base scouting / Watchtower capture)
    if (abilityId === 'mule_drop') {
      const bz = this.map.buildZones?.[t];
      const dropRow = Math.floor(ty / TILE_SIZE);
      const inHomeZone = Boolean(bz && dropRow >= bz.minRow && dropRow <= bz.maxRow);
      if (!inHomeZone && !this.fog.isWorldVisibleToTeam(t, tx, ty)) {
        return { ok: false, reason: 'Requires vision to deploy M.U.L.E.' };
      }
    }

    teamState.energy -= energyCost;
    teamState.commandCooldowns[abilityId] = def.cooldown;
    this._incTelemetryCount(t, 'abilitiesUsedByType', abilityId, 1);

    if (
      abilityId === 'scanner_sweep' ||
      abilityId === 'watcher_spore' ||
      abilityId === 'third_eye'
    ) {
      this.visionZones.push({
        id: `vz_${this.nextVisionZoneId++}`,
        team: t,
        kind: abilityId,
        x: tx,
        y: ty,
        radius: def.radius || 130,
        duration: def.duration || 10,
        remaining: def.duration || 10,
      });
      this.addEffect({
        team: t,
        kind: abilityId,
        x: tx,
        y: ty,
        radius: def.radius || 130,
        duration: 0.7,
        remaining: 0.7,
      });
      this.fog.update(this);
      this.pushAudioForTeam(
        t,
        abilityId === 'third_eye'
          ? 'third_eye'
          : abilityId === 'watcher_spore'
            ? 'watcher_spore'
            : 'scan',
        tx,
        ty
      );
    } else if (abilityId === 'mule_drop') {
      const mule = this._createMuleEntity(t, tx, ty, def.duration || 25);
      this.pathing._pushOutOfObstacles(this, mule);
      const targetRefinery = this.entities.find((b) => {
        if (
          b.kind !== ENTITY_KINDS.BUILDING ||
          b.isDead ||
          b.hp <= 0 ||
          b.team !== t ||
          !b.isConstructed ||
          !b.isGasExtractor ||
          !b.resourceId
        ) {
          return false;
        }
        const halfW = ((b.tileW || 2) * TILE_SIZE) * 0.5 + 14;
        const halfH = ((b.tileH || 2) * TILE_SIZE) * 0.5 + 14;
        return Math.abs(tx - b.x) <= halfW && Math.abs(ty - b.y) <= halfH;
      });
      const targetGeyser = targetRefinery ? this.getResourceById(targetRefinery.resourceId) : null;
      const targetResource =
        targetGeyser && targetGeyser.amount > 0
          ? targetGeyser
          : this._findNearestResource(mule.x, mule.y, 'mineral');
      if (targetResource) {
        mule.order = ORDER_TYPES.HARVEST;
        mule.targetResourceId = targetResource.id;
        mule.harvestState = 'to_resource';
      }
      this.addEffect({
        team: t,
        kind: 'mule_drop',
        x: mule.x,
        y: mule.y,
        radius: 26,
        duration: 0.6,
        remaining: 0.6,
      });
      this.fog.update(this);
      this.pushAudioForTeam(t, 'mule_drop', mule.x, mule.y);
    } else if (abilityId === 'swarm_frenzy') {
      teamState.buffs.swarmFrenzyTimer = def.duration || 8;
      this.addEffect({
        team: t,
        kind: 'swarm_frenzy',
        x: WORLD_WIDTH / 2,
        y: WORLD_HEIGHT / 2,
        radius: 60,
        duration: 0.6,
        remaining: 0.6,
      });
      this.pushAudioForTeam(t, 'swarm_frenzy');
      this.pushAlertForTeam(t, 'buff', 'Wild Overgrowth Active!');
    } else if (abilityId === 'chrono_meditation') {
      teamState.buffs.chronoMeditationTimer = def.duration || 12;
      this.addEffect({
        team: t,
        kind: 'chrono_meditation',
        x: WORLD_WIDTH / 2,
        y: WORLD_HEIGHT / 2,
        radius: 65,
        duration: 0.7,
        remaining: 0.7,
      });
      this.pushAudioForTeam(t, 'chrono_meditation');
      this.pushAlertForTeam(t, 'buff', 'Chrono Focus Active (+60% Speed)!');
    }

    return { ok: true };
  }

  applyPlayerCommand(team, cmd) {
    if (!cmd || typeof cmd !== 'object' || typeof cmd.type !== 'string') {
      return { ok: false, reason: 'Invalid command' };
    }
    if (team !== 0 && team !== 1) {
      return { ok: false, reason: 'Invalid team' };
    }
    const t = team;

    switch (cmd.type) {
      case 'build':
      case 'build_structure':
        return this.buildStructureOnTile(t, cmd.buildingTypeId, cmd.tileX, cmd.tileY);

      case 'build_gas':
        return this.buildGasExtractor(t, cmd.resourceId);

      case 'train':
      case 'train_unit':
        return this.trainUnit(t, cmd.buildingId, cmd.unitTypeId);

      case 'research':
      case 'research_upgrade':
        return this.researchUpgrade(t, cmd.buildingId, cmd.upgradeId);

      case 'cancel_queue':
        return this.cancelQueueItem(t, cmd.buildingId, cmd.idx ?? cmd.index);

      case 'salvage':
        return this.salvageStructure(t, cmd.buildingId);

      case 'rally':
      case 'set_rally':
        return this.setRallyPoint(
          t,
          cmd.buildingIds || (cmd.buildingId ? [cmd.buildingId] : []),
          cmd.x,
          cmd.y
        );

      case 'assign_squad':
        return this.assignSquad(t, cmd.unitIds || [], cmd.squadName ?? cmd.squad ?? null);

      case 'command_units':
      case 'order': {
        const order = cmd.order || {
          type: cmd.orderType,
          x: cmd.x,
          y: cmd.y,
          targetId: cmd.targetId,
          targetResourceId: cmd.targetResourceId,
        };
        return this.commandUnits(t, cmd.unitIds || [], order);
      }

      case 'unit_ability':
        return this.useUnitAbility(t, cmd.unitIds || [], cmd.abilityId, cmd.target || null);

      case 'command_ability':
        return this.useCommandAbility(t, cmd.abilityId, cmd.target || null);

      case 'surrender':
        return this.surrender(t);

      default:
        return { ok: false, reason: `Unknown command type: ${cmd.type}` };
    }
  }

  _hasCompletedGasExtractorOn(team, resourceId) {
    const buildings = this._buildings || this.entities;
    for (let i = 0; i < buildings.length; i++) {
      const e = buildings[i];
      if (
        e.kind === ENTITY_KINDS.BUILDING &&
        !e.isDead &&
        e.hp > 0 &&
        e.team === team &&
        e.isGasExtractor &&
        e.isConstructed &&
        e.resourceId === resourceId
      ) {
        return true;
      }
    }
    return false;
  }

  _assignWorkersToCompletedExtractor(building) {
    const geyser = this.getResourceById(building.resourceId);
    if (!geyser || geyser.amount <= 0) return;

    const candidates = this.entities
      .filter(
        (e) =>
          e.kind === ENTITY_KINDS.UNIT &&
          !e.isDead &&
          e.hp > 0 &&
          e.team === building.team &&
          e.isWorker &&
          !e.isMule &&
          e.order === ORDER_TYPES.HARVEST &&
          this.getResourceById(e.targetResourceId)?.kind !== 'gas'
      )
      .sort(
        (a, b) =>
          Math.hypot(a.x - building.x, a.y - building.y) -
          Math.hypot(b.x - building.x, b.y - building.y)
      );

    const limit = Math.min(BALANCE.economy.autoGasWorkersOnComplete, candidates.length);
    for (let i = 0; i < limit; i++) {
      const worker = candidates[i];
      worker.targetResourceId = geyser.id;
      worker.harvestState = 'to_resource';
      worker.cargoAmount = 0;
      worker.cargoKind = null;
      worker.path = [];
    }
  }

  _updateWorkers(dt) {
    const harvestMult = this.getHarvestMultiplier();

    const units = this._units || this.entities;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== ENTITY_KINDS.UNIT || u.isDead || u.hp <= 0) continue;

      if (u.lifeTimer !== null) {
        u.lifeTimer -= dt;
        if (u.lifeTimer <= 0) {
          u.hp = 0;
          u.isDead = true;
          continue;
        }
      }

      if (!u.isWorker || u.order !== ORDER_TYPES.HARVEST) continue;

      let res = u.targetResourceId ? this.getResourceById(u.targetResourceId) : null;
      if (!res || res.amount <= 0) {
        const wantGas = res?.kind === 'gas';
        res = this._findNearestResource(u.x, u.y, wantGas ? 'gas' : 'mineral');
        if (wantGas && (!res || !this._hasCompletedGasExtractorOn(u.team, res.id))) {
          res = this._findNearestResource(u.x, u.y, 'mineral');
        }
        if (!res) {
          u.order = ORDER_TYPES.IDLE;
          u.wantsMove = false;
          continue;
        }
        u.targetResourceId = res.id;
        u.harvestState = 'to_resource';
      }

      if (res.kind === 'gas' && !this._hasCompletedGasExtractorOn(u.team, res.id)) {
        const fallbackMineral = this._findNearestResource(u.x, u.y, 'mineral');
        if (fallbackMineral) {
          u.targetResourceId = fallbackMineral.id;
          u.harvestState = 'to_resource';
          res = fallbackMineral;
        } else {
          u.wantsMove = false;
          continue;
        }
      }

      if (u.harvestState === 'returning') {
        let nearestBase = null;
        let baseDist = Infinity;
        const buildings = this._buildings || this.entities;
        for (let bi = 0; bi < buildings.length; bi++) {
          const b = buildings[bi];
          if (
            b.kind === ENTITY_KINDS.BUILDING &&
            !b.isDead &&
            b.hp > 0 &&
            b.team === u.team &&
            b.isMainBase &&
            b.isConstructed
          ) {
            const d = Math.hypot(b.x - u.x, b.y - u.y);
            if (d < baseDist) {
              baseDist = d;
              nearestBase = b;
            }
          }
        }
        if (!nearestBase) {
          u.wantsMove = false;
          continue;
        }

        if (baseDist <= 44) {
          const teamState = this.teams[u.team];
          if (u.cargoKind === 'gas') {
            teamState.gas += u.cargoAmount;
            teamState.stats.gasHarvested += u.cargoAmount;
          } else {
            teamState.minerals += u.cargoAmount;
            teamState.stats.mineralsHarvested += u.cargoAmount;
          }
          u.cargoAmount = 0;
          u.cargoKind = null;
          u.harvestState = 'to_resource';
          u.moveTarget = { x: res.x, y: res.y };
          u.wantsMove = true;
        } else {
          u.moveTarget = { x: nearestBase.x, y: nearestBase.y };
          u.wantsMove = true;
        }
      } else if (u.harvestState === 'mining') {
        u.wantsMove = false;
        const dxRes = res.x - u.x;
        const dyRes = res.y - u.y;
        if (dxRes * dxRes + dyRes * dyRes > 1e-4) {
          u.facing = Math.atan2(dyRes, dxRes);
        }
        u.miningTimer -= dt;
        if (u.miningTimer <= 0) {
          const baseYield = res.yieldPerTrip || 8;
          const deducted = Math.min(res.amount, baseYield);
          res.amount -= deducted;
          const muleBonus = u.isMule ? BALANCE.economy.muleYieldMultiplier : 1;
          u.cargoAmount = Math.round(deducted * harvestMult * muleBonus);
          u.cargoKind = res.kind === 'gas' ? 'gas' : 'mineral';
          u.harvestState = 'returning';
        }
      } else {
        // to_resource
        const d = Math.hypot(res.x - u.x, res.y - u.y);
        const reach = res.kind === 'gas' ? 40 : 28;
        if (d <= reach) {
          u.wantsMove = false;
          const dxRes = res.x - u.x;
          const dyRes = res.y - u.y;
          if (dxRes * dxRes + dyRes * dyRes > 1e-4) {
            u.facing = Math.atan2(dyRes, dxRes);
          }
          u.harvestState = 'mining';
          u.miningTimer = u.isMule
            ? BALANCE.economy.muleMiningTimeSec
            : BALANCE.economy.workerMiningTimeSec;
        } else {
          u.moveTarget = { x: res.x, y: res.y };
          u.wantsMove = true;
        }
      }
    }
  }

  _completeBuildingConstruction(b) {
    if (!b || b.isConstructed) return;
    b.buildProgress = 1;
    b.isConstructed = true;
    b.hp = b.maxHp;
    if (b.maxShield > 0) {
      b.shield = b.maxShield;
    }
    this.pushAudioForTeam(b.team, 'building_complete', b.x, b.y);
    if (b.isGasExtractor) {
      this._assignWorkersToCompletedExtractor(b);
    }
  }

  _completeBuildingQueueHead(b) {
    if (!b?.queue?.length) return;
    const item = b.queue.shift();
    if (item.kind === 'unit') {
      const def = getUnitDef(b.factionId, item.typeId);
      const count = def?.spawnCount || 1;

      // Lotus Spirit Warp-In: non-worker combat units warp directly at the Set Point if inside any Warp Field (Shrine/Monastery),
      // at the closest Warp Field edge if Set Point is outside, or at the forward Shrine closest to map center when no custom rally is set.
      let spawnOrigin = b;
      let didWarpIn = false;
      let directWarpPoint = null;
      let warpLandedAtRally = false;
      const factionDef = getFaction(b.factionId);
      if (factionDef?.hasWarpIn && !def?.isWorker) {
        const warpRadius = factionDef.warpRadius || BALANCE.lotus.warpRadius || 130;
        const anchors = this.entities.filter(
          (cand) =>
            cand.kind === ENTITY_KINDS.BUILDING &&
            !cand.isDead &&
            cand.hp > 0 &&
            cand.team === b.team &&
            cand.isConstructed &&
            cand.isWarpAnchor
        );

        if (b.hasCustomRally && b.rallyPoint && anchors.length > 0) {
          const insideAnchor = anchors.find(
            (a) => Math.hypot(b.rallyPoint.x - a.x, b.rallyPoint.y - a.y) <= warpRadius
          );
          if (insideAnchor) {
            directWarpPoint = { x: b.rallyPoint.x, y: b.rallyPoint.y };
            didWarpIn = true;
            warpLandedAtRally = true;
          } else {
            let bestAnchor = anchors[0];
            let bestDistSq = Infinity;
            for (const a of anchors) {
              const dSq = (a.x - b.rallyPoint.x) ** 2 + (a.y - b.rallyPoint.y) ** 2;
              if (dSq < bestDistSq) {
                bestDistSq = dSq;
                bestAnchor = a;
              }
            }
            const dxA = b.rallyPoint.x - bestAnchor.x;
            const dyA = b.rallyPoint.y - bestAnchor.y;
            const distA = Math.hypot(dxA, dyA) || 1;
            const ux = dxA / distA;
            const uy = dyA / distA;
            const minOut = Math.max(bestAnchor.tileW, bestAnchor.tileH) * TILE_SIZE * 0.5 + 14;
            const edgeDist = Math.max(minOut, Math.min(warpRadius - 10, distA));
            directWarpPoint = {
              x: clamp(bestAnchor.x + ux * edgeDist, 14, WORLD_WIDTH - 14),
              y: clamp(bestAnchor.y + uy * edgeDist, 14, WORLD_HEIGHT - 14),
            };
            didWarpIn = true;
            warpLandedAtRally = false;
          }
        } else {
          const refX = WORLD_WIDTH / 2;
          const refY = WORLD_HEIGHT / 2;
          let bestShrine = null;
          let bestDistSq = Infinity;
          for (const cand of anchors) {
            if (cand.typeId !== 'shrine') continue;
            const dSq = (cand.x - refX) ** 2 + (cand.y - refY) ** 2;
            if (dSq < bestDistSq) {
              bestDistSq = dSq;
              bestShrine = cand;
            }
          }
          if (bestShrine) {
            spawnOrigin = bestShrine;
            didWarpIn = true;
          }
        }
      }

      const useRallyForAngle = b.hasCustomRally || !didWarpIn;
      const dx = useRallyForAngle ? (b.rallyPoint?.x ?? spawnOrigin.x) - spawnOrigin.x : 0;
      const dy = useRallyForAngle ? (b.rallyPoint?.y ?? spawnOrigin.y) - spawnOrigin.y : 0;
      const baseAngle =
        dx === 0 && dy === 0
          ? b.team === 0
            ? -Math.PI / 2
            : Math.PI / 2
          : Math.atan2(dy, dx);
      const unitRad = def?.radius || 9;
      const spawnDist =
        Math.max(spawnOrigin.tileW, spawnOrigin.tileH) * TILE_SIZE * 0.5 + Math.max(14, unitRad + 2);

      for (let i = 0; i < count; i++) {
        const offsetAngle = baseAngle + (i - (count - 1) / 2) * 0.35;
        let sx;
        let sy;
        if (directWarpPoint) {
          const spreadX = count > 1 ? (i - (count - 1) / 2) * 14 : 0;
          sx = clamp(directWarpPoint.x + spreadX, 14, WORLD_WIDTH - 14);
          sy = clamp(directWarpPoint.y, 14, WORLD_HEIGHT - 14);
        } else {
          sx = spawnOrigin.x + Math.cos(offsetAngle) * spawnDist;
          sy = spawnOrigin.y + Math.sin(offsetAngle) * spawnDist;
        }
        if (!def?.isFlying) {
          if (unitRad > TILE_SIZE * 0.5) {
            if (!this.pathing.isPointWalkable(b.team, sx, sy, unitRad)) {
              const safe = this.pathing.findNearestWalkablePoint(b.team, sx, sy, unitRad);
              sx = safe.x;
              sy = safe.y;
            }
          } else {
            const col = clamp(Math.floor(sx / TILE_SIZE), 0, GRID_COLS - 1);
            const row = clamp(Math.floor(sy / TILE_SIZE), 0, GRID_ROWS - 1);
            if (!this.pathing.isTileWalkable(b.team, col, row)) {
              const grid = this.pathing.teamGrids[b.team === 1 ? 1 : 0];
              const [wc, wr] = this.pathing._findNearestWalkableTile(grid, col, row);
              sx = (wc + 0.5) * TILE_SIZE;
              sy = (wr + 0.5) * TILE_SIZE;
            }
          }
        }
        const unit = this._createUnitEntity(b.team, item.typeId, sx, sy);
        unit.facing = baseAngle;
        this.pathing._pushOutOfObstacles(this, unit);
        this.teams[b.team].stats.unitsTrained += 1;
        this._incTelemetryCount(b.team, 'unitsTrainedByType', item.typeId, 1);

        if (didWarpIn) {
          this.addEffect({
            team: b.team,
            kind: 'warp_in',
            x: unit.x,
            y: unit.y,
            radius: (unit.radius || 10) + 18,
            duration: 0.65,
            remaining: 0.65,
          });
        }

        if (unit.isWorker) {
          const mineral = this._findNearestResource(unit.x, unit.y, 'mineral');
          if (mineral) {
            unit.order = ORDER_TYPES.HARVEST;
            unit.targetResourceId = mineral.id;
            unit.harvestState = 'to_resource';
          }
        } else if (
          b.rallyPoint &&
          (!didWarpIn || (b.hasCustomRally && !warpLandedAtRally))
        ) {
          this.commandUnits(b.team, [unit.id], {
            type: ORDER_TYPES.ATTACK_MOVE,
            x: b.rallyPoint.x,
            y: b.rallyPoint.y,
          });
        }
      }
      this.pushAudioForTeam(
        b.team,
        didWarpIn ? 'warp_in' : 'unit_ready',
        directWarpPoint ? directWarpPoint.x : spawnOrigin.x,
        directWarpPoint ? directWarpPoint.y : spawnOrigin.y
      );
    } else if (item.kind === 'upgrade') {
      const teamState = this.teams[b.team];
      if (!teamState.upgrades.includes(item.typeId)) {
        teamState.upgrades.push(item.typeId);
      }
      if (item.typeId === 'combat_shields') {
        const shieldHp = BALANCE.vanguard.upgrades.combat_shields.hpBonus;
        for (const u of this.entities) {
          if (
            u.kind === ENTITY_KINDS.UNIT &&
            !u.isDead &&
            u.hp > 0 &&
            u.team === b.team &&
            u.factionId === 'vanguard' &&
            (u.typeId === 'marine' || u.typeId === 'medic')
          ) {
            u.maxHp += shieldHp;
            u.hp += shieldHp;
          }
        }
      } else if (item.typeId === 'harmonic_barrier') {
        const mult = BALANCE.lotus.upgrades.harmonic_barrier.shieldMultiplier;
        for (const u of this.entities) {
          if (
            u.kind === ENTITY_KINDS.UNIT &&
            !u.isDead &&
            u.hp > 0 &&
            u.team === b.team &&
            u.factionId === 'lotus' &&
            u.maxShield > 0
          ) {
            const oldMax = u.maxShield;
            const newMax = Math.round(oldMax * mult);
            u.maxShield = newMax;
            u.shield = Math.min(newMax, u.shield + (newMax - oldMax));
          }
        }
      }
      const upgDef = getUpgradeDef(b.factionId, item.typeId);
      this.pushAudioForTeam(b.team, 'upgrade_complete', b.x, b.y);
      this.pushAlertForTeam(
        b.team,
        'upgrade',
        `${upgDef?.name || item.typeId} Complete!`
      );
    }
  }

  _updateBuildings(dt) {
    for (const b of this.entities) {
      if (b.kind !== ENTITY_KINDS.BUILDING || b.isDead || b.hp <= 0) continue;
      const tutRate = this.tutorialMode && b.team === 0 ? 2.5 : 1;

      if (!b.isConstructed) {
        if (this._isInstantBuildForTeam(b.team)) {
          this._completeBuildingConstruction(b);
          continue;
        }
        const dur = Math.max(0.1, b.buildTime || 1);
        b.buildProgress = Math.min(1, b.buildProgress + (dt * tutRate) / dur);
        b.hp = Math.min(b.maxHp, b.hp + (b.maxHp * 0.9 * dt * tutRate) / dur);
        if (b.maxShield > 0) {
          b.shield = Math.min(b.maxShield, b.shield + (b.maxShield * 0.9 * dt * tutRate) / dur);
        }
        if (b.buildProgress >= 1) {
          this._completeBuildingConstruction(b);
        }
        continue;
      }

      // Auto-lowering Supply Depots
      if (b.autoLowersForAllies) {
        const lowerRadius = BALANCE.combat.depotLowerRadius;
        const allyNear = this.entities.some(
          (u) =>
            u.kind === ENTITY_KINDS.UNIT &&
            !u.isDead &&
            u.hp > 0 &&
            u.team === b.team &&
            !u.isFlying &&
            Math.hypot(u.x - b.x, u.y - b.y) <= lowerRadius
        );
        b.isLowered = allyNear;
      }

      // Production & research queue
      if (b.queue.length > 0) {
        if (this._isInstantBuildForTeam(b.team)) {
          while (b.queue.length > 0) {
            this._completeBuildingQueueHead(b);
          }
          continue;
        }
        const item = b.queue[0];
        const chronoRate =
          b.factionId === 'lotus' && (this.teams[b.team]?.buffs?.chronoMeditationTimer || 0) > 0
            ? BALANCE.combat.chronoMeditationSpeedMultiplier
            : 1;
        item.remaining -= dt * tutRate * chronoRate;
        if (item.remaining <= 0) {
          if (item.kind === 'unit' && !this._isZeroCostForTeam(b.team)) {
            const uDef = getUnitDef(b.factionId, item.typeId);
            const ts = this.teams[b.team];
            if (uDef && ts && ts.supplyUsed + (uDef.supplyCost || 0) > ts.supplyCap) {
              item.remaining = 0;
              continue;
            }
          }
          this._completeBuildingQueueHead(b);
          this._recomputeTeamSupplyAndStats();
        }
      }
    }
  }

  _updateWatchtower(dt) {
    const wt = this.watchtower;
    if (!wt) return;
    const rSq = (wt.radius || 40) ** 2;
    let c0 = 0;
    let c1 = 0;

    const units = this._units || this.entities;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.kind !== ENTITY_KINDS.UNIT || u.isDead || u.hp <= 0 || u.isMule) continue;
      const dx = u.x - wt.x;
      const dy = u.y - wt.y;
      if (dx * dx + dy * dy <= rSq) {
        if (u.team === 0) c0++;
        else if (u.team === 1) c1++;
      }
    }

    const capSec = Math.max(0.1, BALANCE.match.watchtowerCaptureSec);
    if (c0 > 0 && c1 === 0 && wt.ownerTeam !== 0) {
      if (wt.captureTeam !== 0) {
        wt.captureTeam = 0;
        wt.captureProgress = 0;
      }
      wt.captureProgress += dt / capSec;
      if (wt.captureProgress >= 1) {
        wt.ownerTeam = 0;
        wt.captureProgress = 1;
        this.pushAudioForTeam(0, 'watchtower_captured', wt.x, wt.y);
        this.pushAlertForTeam(0, 'watchtower', 'Watchtower Captured!');
      }
    } else if (c1 > 0 && c0 === 0 && wt.ownerTeam !== 1) {
      if (wt.captureTeam !== 1) {
        wt.captureTeam = 1;
        wt.captureProgress = 0;
      }
      wt.captureProgress += dt / capSec;
      if (wt.captureProgress >= 1) {
        wt.ownerTeam = 1;
        wt.captureProgress = 1;
        this.pushAudioForTeam(1, 'watchtower_captured', wt.x, wt.y);
        this.pushAlertForTeam(1, 'watchtower', 'Watchtower Captured!');
      }
    }

    if (wt.ownerTeam === 0 || wt.ownerTeam === 1) {
      const owner = this.teams[wt.ownerTeam];
      owner.energy = Math.min(owner.maxEnergy, owner.energy + (wt.energyBonusPerSec || 1.4) * dt);
      if (owner.telemetry) {
        owner.telemetry.watchtowerSec += dt;
      }
    }
  }

  _recomputeTeamSupplyAndStats() {
    for (let t = 0; t < 2; t++) {
      this.teams[t].supplyUsed = 0;
      this.teams[t].supplyCap = 0;
      this.teams[t].stats.armyValue = 0;
    }

    for (const e of this.entities) {
      if (e.isDead || e.hp <= 0) continue;
      const teamState = this.teams[e.team];
      if (!teamState) continue;

      if (e.kind === ENTITY_KINDS.BUILDING && e.isConstructed) {
        const def = getBuildingDef(e.factionId, e.typeId);
        teamState.supplyCap += def?.supplyProvided || 0;
      } else if (e.kind === ENTITY_KINDS.UNIT) {
        teamState.supplyUsed += e.supplyCost || 0;
        if (!e.isWorker) {
          teamState.stats.armyValue += (e.mineralCost || 0) + (e.gasCost || 0) * 1.5;
        }
      }
    }

    for (let t = 0; t < 2; t++) {
      this.teams[t].supplyCap = Math.min(MAX_SUPPLY_CAP, this.teams[t].supplyCap);
      this.teams[t].supplyUsed = Math.round(this.teams[t].supplyUsed * 10) / 10;
      this.teams[t].stats.armyValue = Math.round(this.teams[t].stats.armyValue);
      if (
        this.teams[t].telemetry &&
        this.teams[t].stats.armyValue > this.teams[t].telemetry.peakArmyValue
      ) {
        this.teams[t].telemetry.peakArmyValue = this.teams[t].stats.armyValue;
      }
    }
  }

  _sampleArmyHistory() {
    if (this.armyValueHistory.length < MAX_ARMY_HISTORY_SAMPLES) {
      this.armyValueHistory.push({
        t: Math.round(this.time),
        team0: this.teams[0].stats.armyValue,
        team1: this.teams[1].stats.armyValue,
      });
    }
    this._nextHistorySampleTime = this.time + 5;
  }

  _rebuildEntityPartitions() {
    this._buildings.length = 0;
    this._units.length = 0;
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (e.isDead || e.hp <= 0) continue;
      if (e.kind === ENTITY_KINDS.BUILDING) this._buildings.push(e);
      else if (e.kind === ENTITY_KINDS.UNIT) this._units.push(e);
    }
  }

  _checkWinConditions() {
    const mainBases = [0, 0];
    const mainBaseHp = [0, 0];
    const totalValue = [0, 0];

    for (const e of this.entities) {
      if (e.isDead || e.hp <= 0) continue;
      totalValue[e.team] += e.hp + (e.shield || 0);
      if (e.kind === ENTITY_KINDS.BUILDING && e.isMainBase) {
        mainBases[e.team] += 1;
        mainBaseHp[e.team] += e.hp + (e.shield || 0);
      }
    }

    const reasonFromPhase = () =>
      this.phase === MATCH_PHASE.REGULATION
        ? 'elimination'
        : this.phase === MATCH_PHASE.OVERTIME
          ? 'sudden_death'
          : 'tiebreaker';

    if (mainBases[0] === 0 && mainBases[1] > 0) {
      this._endMatch(1, reasonFromPhase());
      return;
    }
    if (mainBases[1] === 0 && mainBases[0] > 0) {
      this._endMatch(0, reasonFromPhase());
      return;
    }
    if (mainBases[0] === 0 && mainBases[1] === 0) {
      const winner =
        totalValue[0] + this.teams[0].minerals >= totalValue[1] + this.teams[1].minerals ? 0 : 1;
      this._endMatch(winner, reasonFromPhase());
      return;
    }

    if (!this.testingMode && !this.tutorialMode && this.time >= MATCH_TIMING.TIEBREAKER_MAX_SEC) {
      let winner = 0;
      if (Math.abs(mainBaseHp[0] - mainBaseHp[1]) > 0.01) {
        winner = mainBaseHp[0] > mainBaseHp[1] ? 0 : 1;
      } else {
        winner =
          totalValue[0] + this.teams[0].minerals >= totalValue[1] + this.teams[1].minerals
            ? 0
            : 1;
      }
      this._endMatch(winner, 'tiebreaker');
    }
  }

  surrender(team) {
    if (this.status === MATCH_STATUS.ENDED) {
      return { ok: false, reason: 'Match already ended' };
    }
    const t = team === 1 ? 1 : 0;
    this._endMatch(1 - t, 'surrender');
    return { ok: true };
  }

  _endMatch(winnerTeam, winReason) {
    if (this.status === MATCH_STATUS.ENDED) return;
    this.status = MATCH_STATUS.ENDED;
    this.winnerTeam = winnerTeam;
    this.winReason = winReason;
    this._sampleArmyHistory();
    this.pushAudioForTeam(winnerTeam, 'victory');
    this.pushAudioForTeam(1 - winnerTeam, 'defeat');
  }

  getMatchTelemetry() {
    const roundMap = (obj) => {
      const out = {};
      if (!obj || typeof obj !== 'object') return out;
      for (const [key, val] of Object.entries(obj)) {
        const rounded = Math.round(Number(val) || 0);
        if (rounded > 0) out[key] = rounded;
      }
      return out;
    };
    const buildTeamStats = (teamIdx) => {
      const ts = this.teams[teamIdx];
      const st = ts.stats;
      const tel = ts.telemetry || {};
      return {
        mineralsHarvested: Math.round(st.mineralsHarvested || 0),
        gasHarvested: Math.round(st.gasHarvested || 0),
        unitsTrained: Math.round(st.unitsTrained || 0),
        unitsLost: Math.round(st.unitsLost || 0),
        buildingsBuilt: Math.round(st.buildingsBuilt || 0),
        damageDealt: Math.round(st.damageDealt || 0),
        finalArmyValue: Math.round(st.armyValue || 0),
        peakArmyValue: Math.round(tel.peakArmyValue || 0),
        watchtowerSec: Math.round(tel.watchtowerSec || 0),
        upgrades: [...ts.upgrades],
        unitsTrainedByType: roundMap(tel.unitsTrainedByType),
        unitsLostByType: roundMap(tel.unitsLostByType),
        buildingsBuiltByType: roundMap(tel.buildingsBuiltByType),
        abilitiesUsedByType: roundMap(tel.abilitiesUsedByType),
        damageDealtByUnitType: roundMap(tel.damageDealtByUnitType),
      };
    };

    return {
      mapId: this.mapId,
      durationSec: Math.max(0, Math.round(this.time || 0)),
      endPhase: this.phase,
      status: this.status,
      winnerTeam: this.winnerTeam,
      winReason: this.winReason || 'unknown',
      team0Faction: this.teamFactions[0],
      team1Faction: this.teamFactions[1],
      team0Stats: buildTeamStats(0),
      team1Stats: buildTeamStats(1),
    };
  }

  update(dt) {
    if (this.status !== MATCH_STATUS.PLAYING || !Number.isFinite(dt) || dt <= 0) {
      return;
    }

    this.time += dt;
    this.tickCount += 1;

    // Phase transitions (stay in Regulation with no timer limit in Testing or Tutorial mode)
    const prevPhase = this.phase;
    if (this.testingMode || this.tutorialMode) {
      this.phase = MATCH_PHASE.REGULATION;
    } else if (this.time >= MATCH_TIMING.OVERTIME_END_SEC) {
      this.phase = MATCH_PHASE.TIEBREAKER;
    } else if (this.time >= MATCH_TIMING.REGULATION_SEC) {
      this.phase = MATCH_PHASE.OVERTIME;
    } else {
      this.phase = MATCH_PHASE.REGULATION;
    }

    if (this.phase !== prevPhase) {
      this._lastCountdownTickSec = null;
      if (this.phase === MATCH_PHASE.OVERTIME) {
        const otDurSec = Math.max(0, Math.round(MATCH_TIMING.OVERTIME_END_SEC - MATCH_TIMING.REGULATION_SEC));
        const otM = Math.floor(otDurSec / 60);
        const otS = String(otDurSec % 60).padStart(2, '0');
        const otMsg = `2X OVERTIME|Double Resources • Tiebreaker in ${otM}:${otS}`;
        this.pushAudioForAll('overtime_start');
        this.pushAlertForTeam(0, 'overtime', otMsg);
        this.pushAlertForTeam(1, 'overtime', otMsg);
      } else if (this.phase === MATCH_PHASE.TIEBREAKER) {
        this.pushAudioForAll('tiebreaker_start');
        this.pushAlertForTeam(0, 'tiebreaker', 'TIEBREAKER|Main Bases Losing HP!');
        this.pushAlertForTeam(1, 'tiebreaker', 'TIEBREAKER|Main Bases Losing HP!');
      }
    }

    if (!this.testingMode && !this.tutorialMode) {
      if (this.phase === MATCH_PHASE.REGULATION) {
        const remToOvertime = MATCH_TIMING.REGULATION_SEC - this.time;
        if (!this._warnedOvertime30 && remToOvertime <= 30 && remToOvertime > 10) {
          this._warnedOvertime30 = true;
          this.pushAlertForTeam(0, 'overtime_warn', '2X OVERTIME IN 30s|Double Mining & Energy Soon');
          this.pushAlertForTeam(1, 'overtime_warn', '2X OVERTIME IN 30s|Double Mining & Energy Soon');
        } else if (!this._warnedOvertime10 && remToOvertime <= 10 && remToOvertime > 0) {
          this._warnedOvertime10 = true;
          this._warnedOvertime30 = true;
          this.pushAlertForTeam(0, 'overtime_warn', '2X OVERTIME IN 10s|Prepare for Sudden Death');
          this.pushAlertForTeam(1, 'overtime_warn', '2X OVERTIME IN 10s|Prepare for Sudden Death');
        }
        if (remToOvertime <= 10 && remToOvertime > 0) {
          const tickSec = Math.ceil(remToOvertime);
          if (tickSec !== this._lastCountdownTickSec) {
            this._lastCountdownTickSec = tickSec;
            this.pushAudioForAll('countdown_tick', null, null, { urgent: tickSec <= 3 });
          }
        }
      } else if (this.phase === MATCH_PHASE.OVERTIME) {
        const remToTiebreaker = MATCH_TIMING.OVERTIME_END_SEC - this.time;
        if (!this._warnedTiebreaker60 && remToTiebreaker <= 60 && remToTiebreaker > 30) {
          this._warnedTiebreaker60 = true;
          this.pushAlertForTeam(0, 'tiebreaker_warn', 'TIEBREAKER IN 1:00|Destroy Enemy HQ Before Drain');
          this.pushAlertForTeam(1, 'tiebreaker_warn', 'TIEBREAKER IN 1:00|Destroy Enemy HQ Before Drain');
        } else if (!this._warnedTiebreaker30 && remToTiebreaker <= 30 && remToTiebreaker > 15) {
          this._warnedTiebreaker30 = true;
          this._warnedTiebreaker60 = true;
          this.pushAlertForTeam(0, 'tiebreaker_warn', 'TIEBREAKER IN 30s|Base HP Drain Approaching');
          this.pushAlertForTeam(1, 'tiebreaker_warn', 'TIEBREAKER IN 30s|Base HP Drain Approaching');
        }
        if (remToTiebreaker <= 15 && remToTiebreaker > 0) {
          const tickSec = Math.ceil(remToTiebreaker);
          if (tickSec !== this._lastCountdownTickSec) {
            this._lastCountdownTickSec = tickSec;
            this.pushAudioForAll('countdown_tick', null, null, { urgent: tickSec <= 3 });
          }
        }
      }
    }

    // Energy regen & cooldowns
    const energyRegen =
      this.phase === MATCH_PHASE.REGULATION
        ? BALANCE.economy.energyRegenRegulation
        : BALANCE.economy.energyRegenOvertime;
    for (let t = 0; t < 2; t++) {
      const ts = this.teams[t];
      ts.energy = Math.min(ts.maxEnergy, ts.energy + energyRegen * dt);
      if (ts.buffs.swarmFrenzyTimer > 0) {
        ts.buffs.swarmFrenzyTimer = Math.max(0, ts.buffs.swarmFrenzyTimer - dt);
      }
      if (ts.buffs.chronoMeditationTimer > 0) {
        ts.buffs.chronoMeditationTimer = Math.max(0, ts.buffs.chronoMeditationTimer - dt);
      }
      for (const abId of Object.keys(ts.commandCooldowns)) {
        if (ts.commandCooldowns[abId] > 0) {
          ts.commandCooldowns[abId] = Math.max(0, ts.commandCooldowns[abId] - dt);
        }
      }
    }

    // Vision zones
    for (let i = this.visionZones.length - 1; i >= 0; i--) {
      this.visionZones[i].remaining -= dt;
      if (this.visionZones[i].remaining <= 0) {
        this.visionZones.splice(i, 1);
      }
    }

    // Firing reveals (brief shooter reveal when firing from Fog of War)
    for (let i = this.firingReveals.length - 1; i >= 0; i--) {
      this.firingReveals[i].remaining -= dt;
      if (this.firingReveals[i].remaining <= 1e-6) {
        this.firingReveals.splice(i, 1);
      }
    }

    // Projectiles & effects (homing projectiles resolve damage & impact flash on arrival)
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (p.targetId) {
        const liveTarget = this.getEntityById(p.targetId);
        if (liveTarget && !liveTarget.isDead && liveTarget.hp > 0) {
          p.targetX = liveTarget.x;
          p.targetY = liveTarget.y;
        }
      }
      p.remaining -= dt;
      if (p.remaining <= 0) {
        this.projectiles.splice(i, 1);
        if (p.impact) {
          this.combat.onProjectileImpact(this, p);
        }
      } else {
        const progress = 1 - p.remaining / Math.max(0.001, p.duration);
        p.x = p.startX + (p.targetX - p.startX) * progress;
        p.y = p.startY + (p.targetY - p.startY) * progress;
      }
    }
    for (let i = this.effects.length - 1; i >= 0; i--) {
      this.effects[i].remaining -= dt;
      if (this.effects[i].remaining <= 0) {
        this.effects.splice(i, 1);
      }
    }

    this._rebuildEntityPartitions();
    this._updateBuildings(dt);
    this._updateWorkers(dt);
    this._updateWatchtower(dt);

    // Update pathing grid only when buildings changed; update fog pre-combat only if entities were freshly spawned
    if (this._pathGridDirty) {
      this.pathing.updateGrid(this);
      this._pathGridDirty = false;
    }
    if (this._fogDirty) {
      this.fog.update(this);
      this._fogDirty = false;
    }

    this.combat.update(this, dt);
    this._rebuildEntityPartitions();
    this.pathing.stepMovement(this, dt, (w, u) => this.combat.getEffectiveMoveSpeed(w, u));

    // Transition finished MOVE/RETREAT orders to IDLE
    for (const e of this.entities) {
      if (
        e.kind === ENTITY_KINDS.UNIT &&
        !e.isDead &&
        !e.wantsMove &&
        (e.order === ORDER_TYPES.MOVE || e.order === ORDER_TYPES.RETREAT)
      ) {
        if (e.order === ORDER_TYPES.RETREAT) {
          e.guardPos = null;
        }
        e.order = ORDER_TYPES.IDLE;
      }
    }

    // Tiebreaker main base HP drain
    if (!this.testingMode && !this.tutorialMode && this.phase === MATCH_PHASE.TIEBREAKER) {
      const drainRate = BALANCE.match.tiebreakerDrainHpPerSec;
      for (const e of this.entities) {
        if (e.kind === ENTITY_KINDS.BUILDING && !e.isDead && e.hp > 0 && e.isMainBase) {
          const drain = drainRate * dt;
          e.lastDamagedAt = this.time;
          let rem = drain;
          if (e.shield > 0) {
            const sDrain = Math.min(e.shield, rem);
            e.shield -= sDrain;
            rem -= sDrain;
          }
          if (rem > 0) {
            e.hp -= rem;
          }
          if (e.hp <= 0) {
            e.hp = 0;
            e.shield = 0;
            e.isDead = true;
            this.onEntityDied(e, 1 - e.team);
          }
        }
      }
    }

    // Prune dead entities
    let removedBuilding = false;
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const ent = this.entities[i];
      if (ent.isDead || ent.hp <= 0) {
        if (ent.kind === ENTITY_KINDS.BUILDING) removedBuilding = true;
        this.entitiesById.delete(ent.id);
        this.entities.splice(i, 1);
      }
    }
    this._rebuildEntityPartitions();
    if (removedBuilding || this._pathGridDirty) {
      this.pathing.updateGrid(this);
      this._pathGridDirty = false;
    }

    // Update fog once per tick after movement & deaths
    this.fog.update(this);
    this._fogDirty = false;
    this._recomputeTeamSupplyAndStats();

    if (this.time >= this._nextHistorySampleTime) {
      this._sampleArmyHistory();
    }

    this._checkWinConditions();
  }

  _serializeEntity(e, isFriendly) {
    if (e.kind === ENTITY_KINDS.BUILDING) {
      return {
        id: e.id,
        kind: e.kind,
        typeId: e.typeId,
        factionId: e.factionId,
        team: e.team,
        tileX: e.tileX,
        tileY: e.tileY,
        tileW: e.tileW,
        tileH: e.tileH,
        x: e.x,
        y: e.y,
        radius: e.radius,
        hp: e.hp,
        maxHp: e.maxHp,
        shield: e.shield || 0,
        maxShield: e.maxShield || 0,
        armor: e.armor,
        sightRange: e.sightRange,
        isMainBase: e.isMainBase,
        isWarpAnchor: Boolean(e.isWarpAnchor),
        autoLowersForAllies: e.autoLowersForAllies,
        isGasExtractor: e.isGasExtractor,
        isStaticDefense: e.isStaticDefense,
        isConstructed: e.isConstructed,
        buildProgress: e.buildProgress,
        isLowered: e.isLowered,
        facing: e.facing ?? (e.team === 0 ? -Math.PI / 2 : Math.PI / 2),
        lastMeleeHitAt: e.lastMeleeHitAt ?? -999,
        lastMeleeHitAngle: e.lastMeleeHitAngle ?? 0,
        lastMeleeHitHeavy: Boolean(e.lastMeleeHitHeavy),
        resourceId: e.resourceId ?? null,
        rallyPoint: isFriendly ? { ...e.rallyPoint } : null,
        hasCustomRally: isFriendly ? Boolean(e.hasCustomRally) : false,
        queue: isFriendly ? e.queue.map((q) => ({ ...q })) : [],
      };
    }

    return {
      id: e.id,
      kind: e.kind,
      typeId: e.typeId,
      factionId: e.factionId,
      team: e.team,
      x: e.x,
      y: e.y,
      vx: e.vx,
      vy: e.vy,
      facing: e.facing ?? (e.team === 0 ? -Math.PI / 2 : Math.PI / 2),
      radius: e.radius,
      hp: e.hp,
      maxHp: e.maxHp,
      shield: e.shield || 0,
      maxShield: e.maxShield || 0,
      armor: this.combat.getEffectiveArmor(this, e),
      sightRange: e.sightRange,
      isWorker: e.isWorker,
      isMule: e.isMule,
      isBiological: e.isBiological,
      isArmored: e.isArmored,
      isFlying: e.isFlying,
      isHealer: e.isHealer,
      isSieged: e.isSieged,
      isBurrowed: e.isBurrowed,
      stimTimer: e.stimTimer,
      frenzyTimer: e.frenzyTimer,
      abilityCooldown: e.abilityCooldown,
      healTargetId: e.healTargetId,
      cargoAmount: e.cargoAmount,
      cargoKind: e.cargoKind,
      harvestState: e.isWorker ? e.harvestState : null,
      lastAttackAt: e.lastAttackAt ?? -999,
      attackAnimDuration: e.attackAnimDuration ?? 0,
      attackWindupSec: e.attackWindupSec ?? 0,
      attackImpactPct: e.attackImpactPct ?? 0,
      attackStartPhase: e.attackStartPhase ?? 0,
      lastDamagedAt: e.lastDamagedAt ?? -999,
      lastMeleeHitAt: e.lastMeleeHitAt ?? -999,
      lastMeleeHitAngle: e.lastMeleeHitAngle ?? 0,
      lastMeleeHitHeavy: Boolean(e.lastMeleeHitHeavy),
      order: isFriendly ? e.order : null,
      targetX: isFriendly ? e.targetX : null,
      targetY: isFriendly ? e.targetY : null,
      squad: isFriendly ? e.squad : null,
    };
  }

  serializeForTeam(viewerTeam = 0) {
    const team = viewerTeam === 1 ? 1 : 0;
    const enemyTeam = 1 - team;

    const entities = [];
    const visibleIds = new Set();

    for (const e of this.entities) {
      if (e.isDead || e.hp <= 0) continue;
      if (e.team === team) {
        entities.push(this._serializeEntity(e, true));
        visibleIds.add(e.id);
      } else if (this.fog.isWorldVisibleToTeam(team, e.x, e.y)) {
        entities.push(this._serializeEntity(e, false));
        visibleIds.add(e.id);
      }
    }

    const ghostBuildings = this.fog
      .getGhostBuildingsForTeam(team)
      .filter((g) => !visibleIds.has(g.id));

    const projectiles = this.projectiles
      .filter(
        (p) =>
          p.team === team ||
          this.fog.isWorldVisibleToTeam(team, p.x, p.y) ||
          this.fog.isWorldVisibleToTeam(team, p.targetX, p.targetY)
      )
      .map((p) => ({
        id: p.id,
        team: p.team,
        kind: p.kind,
        x: p.x,
        y: p.y,
        startX: p.startX,
        startY: p.startY,
        targetX: p.targetX,
        targetY: p.targetY,
        duration: p.duration,
        remaining: p.remaining,
        ...(p.color ? { color: p.color } : {}),
      }));

    const effects = this.effects
      .filter((ef) => ef.team === team || this.fog.isWorldVisibleToTeam(team, ef.x, ef.y))
      .map((ef) => ({ ...ef }));

    const visionZones = this.visionZones
      .filter((vz) => vz.team === team || this.fog.isWorldVisibleToTeam(team, vz.x, vz.y))
      .map((vz) => ({ ...vz }));

    const firingReveals = this.firingReveals
      .filter((fr) => fr.team === team && fr.remaining > 0)
      .map((fr) => ({ ...fr }));

    const ts = this.teams[team];
    const teamState = {
      team: ts.team,
      factionId: ts.factionId,
      minerals: ts.minerals,
      gas: ts.gas,
      energy: ts.energy,
      maxEnergy: ts.maxEnergy,
      supplyUsed: ts.supplyUsed,
      supplyCap: ts.supplyCap,
      upgrades: [...ts.upgrades],
      commandCooldowns: { ...ts.commandCooldowns },
      buffs: { ...ts.buffs },
      stats: { ...ts.stats },
    };

    const audioEvents = this.teamAudioQueues[team].splice(0);
    const alerts = this.teamAlertQueues[team].splice(0);

    const knownRes = this._lastKnownResourceAmount[team];
    const serializedResources = this.resources.map((r) => {
      const visible = this.fog.isWorldVisibleToTeam(team, r.x, r.y);
      if (visible) {
        knownRes.set(r.id, r.amount);
      }
      const knownAmt = knownRes.has(r.id) ? knownRes.get(r.id) : r.amount;
      return { ...r, amount: knownAmt };
    });

    const wt = this.watchtower;
    const wtVisible = wt ? this.fog.isWorldVisibleToTeam(team, wt.x, wt.y) : false;
    const serializedWatchtower = wt
      ? {
          ...wt,
          captureTeam: wtVisible ? wt.captureTeam : null,
          captureProgress: wtVisible ? wt.captureProgress : 0,
        }
      : null;

    return {
      viewerTeam: team,
      mapId: this.mapId,
      factionId: this.teamFactions[team],
      enemyFactionId: this.teamFactions[enemyTeam],
      time: this.time,
      tickCount: this.tickCount,
      phase: this.phase,
      status: this.status,
      winnerTeam: this.winnerTeam,
      winReason: this.winReason,
      entities,
      ghostBuildings,
      fogGrid: new Uint8Array(this.fog.getGridForTeam(team)),
      fogVersion: this.fog.version,
      fogEnabled: this.fog.enabled !== false,
      zeroCost: this._isZeroCostForTeam(team),
      teamState,
      resources: serializedResources,
      projectiles,
      effects,
      visionZones,
      firingReveals,
      watchtower: serializedWatchtower,
      audioEvents,
      alerts,
      endStats:
        this.status === MATCH_STATUS.ENDED
          ? {
              winnerTeam: this.winnerTeam,
              winReason: this.winReason,
              duration: this.time,
              teams: [
                { ...this.teams[0].stats, factionId: this.teamFactions[0] },
                { ...this.teams[1].stats, factionId: this.teamFactions[1] },
              ],
              armyValueHistory: this.armyValueHistory.map((p) => ({ ...p })),
            }
          : null,
    };
  }
}
