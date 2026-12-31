import { BALANCE } from '../../balance.js';
import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  TILE_SIZE,
  GRID_COLS,
  GRID_ROWS,
  ENTITY_KINDS,
  ORDER_TYPES,
  MATCH_PHASE,
  MATCH_STATUS,
} from '../data/constants.js';
import { getFaction, getBuildingDef, getUnitDef } from '../data/factions.js';

const DIFFICULTY_PRESETS = BALANCE.ai.difficulties;
const SPECIAL_DIFFICULTY_PRESETS = BALANCE.ai.tutorialEasy
  ? { tutorial_easy: BALANCE.ai.tutorialEasy }
  : {};
const PERSONALITY_MODIFIERS = BALANCE.ai.personalities;
const FACTION_PROFILES = BALANCE.ai.factionProfiles || {};

export const AI_DIFFICULTY_IDS = Object.freeze(Object.keys(DIFFICULTY_PRESETS));
export const AI_PERSONALITY_IDS = Object.freeze(Object.keys(PERSONALITY_MODIFIERS));

function getDifficultyPreset(difficultyId) {
  if (difficultyId && Object.hasOwn(DIFFICULTY_PRESETS, difficultyId)) {
    return DIFFICULTY_PRESETS[difficultyId];
  }
  if (difficultyId && Object.hasOwn(SPECIAL_DIFFICULTY_PRESETS, difficultyId)) {
    return SPECIAL_DIFFICULTY_PRESETS[difficultyId];
  }
  return DIFFICULTY_PRESETS.veteran;
}

const AIR_TECH_BUILDINGS = new Set(['starport', 'spire', 'pagoda']);
const GROUND_DEFENSE_BUILDINGS = new Set(['turret', 'spore', 'obelisk']);
const AIR_DEFENSE_BUILDINGS = new Set(['flak', 'skyspore', 'skyobelisk']);
const STATIC_DEFENSE_BUILDINGS = new Set(['turret', 'spore', 'obelisk', 'flak', 'skyspore', 'skyobelisk']);
const MAIN_BASE_BUILDINGS = new Set(['cc', 'hatchery', 'monastery']);
const LIGHT_SWARM_UNITS = new Set(['bugling', 'marine', 'acolyte']);
const SIEGE_GROUND_UNITS = new Set(['tank', 'roach', 'sage']);
const FAST_AIR_RAIDERS = new Set(['wraith', 'mutalisk', 'skymonk']);

function distSq(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function resolveDifficulty(requested, rng = Math.random, excludeId = null) {
  if (requested === 'random') {
    const pool =
      excludeId && AI_DIFFICULTY_IDS.length > 1
        ? AI_DIFFICULTY_IDS.filter((id) => id !== excludeId)
        : AI_DIFFICULTY_IDS;
    const list = pool.length > 0 ? pool : AI_DIFFICULTY_IDS;
    const r = typeof rng === 'function' ? rng() : Math.random();
    const idx = clamp(Math.floor(r * list.length), 0, list.length - 1);
    return list[idx] || 'veteran';
  }
  if (requested && Object.hasOwn(DIFFICULTY_PRESETS, requested)) {
    return requested;
  }
  if (requested && Object.hasOwn(SPECIAL_DIFFICULTY_PRESETS, requested)) {
    return requested;
  }
  return 'veteran';
}

export function resolvePersonality(requested, rng = Math.random, excludeId = null) {
  if (requested === 'random') {
    const pool =
      excludeId && AI_PERSONALITY_IDS.length > 1
        ? AI_PERSONALITY_IDS.filter((id) => id !== excludeId)
        : AI_PERSONALITY_IDS;
    const list = pool.length > 0 ? pool : AI_PERSONALITY_IDS;
    const r = typeof rng === 'function' ? rng() : Math.random();
    const idx = clamp(Math.floor(r * list.length), 0, list.length - 1);
    return list[idx] || 'balanced';
  }
  if (requested && Object.hasOwn(PERSONALITY_MODIFIERS, requested)) {
    return requested;
  }
  return 'balanced';
}

export function getPersonalityLabel(personalityId, factionId = null) {
  if (personalityId === 'random') return 'Random';
  if (personalityId === 'faction' && factionId && Object.hasOwn(FACTION_PROFILES, factionId)) {
    return FACTION_PROFILES[factionId].label || 'By Race';
  }
  return PERSONALITY_MODIFIERS[personalityId]?.label || 'Tactician';
}

export function getDifficultyLabel(difficultyId) {
  if (difficultyId === 'random') return 'Random';
  return getDifficultyPreset(difficultyId)?.label || 'Veteran';
}

export class AICommander {
  constructor(
    world,
    {
      team = 1,
      difficulty = 'veteran',
      personality = 'balanced',
      rng = Math.random,
      excludeDifficulty = null,
      excludePersonality = null,
    } = {}
  ) {
    this.world = world;
    this.team = team === 1 ? 1 : 0;
    this.enemyTeam = 1 - this.team;
    this.requestedDifficulty = difficulty || 'veteran';
    this.difficulty = resolveDifficulty(this.requestedDifficulty, rng, excludeDifficulty);
    this.requestedPersonality = personality || 'balanced';
    this.personality = resolvePersonality(this.requestedPersonality, rng, excludePersonality);

    this.preset = getDifficultyPreset(this.difficulty);
    const basePers = PERSONALITY_MODIFIERS[this.personality];
    const initFactionId = this._getFactionId();
    const factionOverride =
      this.personality === 'faction' && Object.hasOwn(FACTION_PROFILES, initFactionId)
        ? FACTION_PROFILES[initFactionId]
        : null;
    this.persMod = factionOverride ? { ...basePers, ...factionOverride } : basePers;
    this.factionSignature = this.persMod.signature || null;

    // Timers
    this._decisionTimer = 0.2;
    this._microTimer = 0.3;

    // Scouting
    this._scoutDispatched = false;
    this._scoutUnitId = null;
    this._scoutStage = 0;
    this._scoutTarget = null;
    this._lastRescoutTime = -999;
    this._lastScanTime = -999;

    // Tactical state machine
    this.posture = 'STAGE'; // 'STAGE' | 'CONTEST_MID' | 'DEFEND' | 'PUSH' | 'COUNTER_ATTACK' | 'RETREAT'
    this._postureEnteredAt = 0;
    this._waveCount = 0;
    this._pushCommittedSupply = 0;
    this._pushUnitIds = new Set();
    this._pushTarget = null;
    this._lastAttackOrderTime = -999;
    this._lastPushEndTime = -999;
    this._lastWtContestTime = -999;
    this._defendPeakThreatSupply = 0;
    this._lastDefendOrderAt = -999;
    this._lastDefendPos = null;
    this._lastRetreatOrderAt = -999;
    this._placeFailUntil = new Map();
    this._retreatUntil = -999;
    this._lastRallyUpdate = -999;

    // Flank Harass Squad
    this._harassUnitIds = new Set();
    this._harassStage = 'idle'; // 'idle' | 'flank' | 'raid' | 'retreat'
    this._harassSide = this.team === 1 ? 1 : -1;
    this._harassLastLaunchTime = -999;
    this._harassTarget = null;
    this._harassInitialCount = 0;

    // Fog-of-War fair enemy intelligence memory
    this._intel = {
      enemyAirSupply: 0,
      enemyAirSeenAt: -999,
      enemyArmoredSupply: 0,
      enemyArmoredSeenAt: -999,
      enemyLightSwarmSupply: 0,
      enemyLightSwarmSeenAt: -999,
      enemySiegeSupply: 0,
      enemySiegeSeenAt: -999,
      enemyStaticDefenseCount: 0,
      enemyArmySupply: 0,
      enemyArmySeenAt: -999,
      enemyArmyPos: null,
      enemyExpansionPos: null,
      enemyExpansionSeenAt: -999,
      enemyWorkerPos: null,
      enemyWorkerSeenAt: -999,
      underAttack: false,
      underAttackAt: -999,
      earlyRushed: false,
    };
  }

  getPersonalityLabel() {
    return this.persMod?.label || getPersonalityLabel(this.personality, this._getFactionId());
  }

  getDifficultyLabel() {
    return getDifficultyLabel(this.difficulty);
  }

  update(dt) {
    if (!this.world || this.world.status === MATCH_STATUS.ENDED) return;
    if (!Number.isFinite(dt) || dt <= 0) return;

    this._decisionTimer -= dt;
    this._microTimer -= dt;

    if (this._decisionTimer <= 0) {
      this._decisionTimer = this.preset.decisionInterval;
      this._runMacroAndStrategy();
    }

    if (this._microTimer <= 0) {
      this._microTimer = this.preset.microInterval;
      this._runTacticalAndMicro();
    }
  }

  // ==================== HELPERS ====================

  _getTeamState() {
    return this.world.teams?.[this.team] || null;
  }

  _getFactionId() {
    const teamState = this._getTeamState();
    return teamState?.factionId || (this.team === 0 ? 'vanguard' : 'swarm');
  }

  _getFactionStructureIds(factionId, faction) {
    const isVanguard = factionId === 'vanguard';
    const isLotus = factionId === 'lotus';
    return {
      hqId: faction.startingBuilding,
      supplyId: faction.supplyBuilding,
      gasId: faction.gasBuilding,
      defId: faction.defenseBuilding,
      aaDefId: faction.airDefenseBuilding || null,
      prod1: isVanguard ? 'barracks' : isLotus ? 'sanctum' : 'pool',
      tech: isVanguard ? 'techlab' : isLotus ? 'meditation' : 'evo',
      prod2: isVanguard ? 'factory' : isLotus ? 'astralhall' : 'warren',
      prod2b: isVanguard || isLotus ? null : 'hydraden',
      prod3: isVanguard ? 'starport' : isLotus ? 'pagoda' : 'spire',
    };
  }

  _getOwnEntities() {
    const list = [];
    for (const e of this.world.entities || []) {
      if (e && !e.isDead && e.hp > 0 && e.team === this.team) {
        list.push(e);
      }
    }
    return list;
  }

  _getVisibleEnemies() {
    const list = [];
    for (const e of this.world.entities || []) {
      if (
        e &&
        !e.isDead &&
        e.hp > 0 &&
        e.team === this.enemyTeam &&
        this.world.isWorldVisibleToTeam(this.team, e.x, e.y)
      ) {
        list.push(e);
      }
    }
    return list;
  }

  _unitSupply(u) {
    if (!u) return 0;
    if (typeof u.supplyCost === 'number' && u.supplyCost > 0) return u.supplyCost;
    const def = getUnitDef(u.factionId, u.typeId);
    if (!def) return 1;
    return (def.supplyCost || 1) / (def.spawnCount || 1);
  }

  _totalSupply(units) {
    let sum = 0;
    for (const u of units || []) {
      sum += this._unitSupply(u);
    }
    return sum;
  }

  _getHomeAnchor() {
    const startHq = this.world.map?.startingHQs?.[this.team];
    const startPos = startHq
      ? {
          x: (startHq.tileX + startHq.tileW / 2) * TILE_SIZE,
          y: (startHq.tileY + startHq.tileH / 2) * TILE_SIZE,
        }
      : this.team === 0
        ? { x: WORLD_WIDTH * 0.5, y: 830 }
        : { x: WORLD_WIDTH * 0.5, y: 130 };

    const ownBases = this._getOwnEntities().filter(
      (e) => e.kind === ENTITY_KINDS.BUILDING && e.isMainBase
    );
    if (ownBases.length > 0) {
      let closest = ownBases[0];
      let bestD = distSq(closest.x, closest.y, startPos.x, startPos.y);
      for (let i = 1; i < ownBases.length; i++) {
        const d = distSq(ownBases[i].x, ownBases[i].y, startPos.x, startPos.y);
        if (d < bestD) {
          bestD = d;
          closest = ownBases[i];
        }
      }
      return { x: closest.x, y: closest.y };
    }
    return startPos;
  }

  _getExpansionBase(ownBuildings) {
    const home = this._getHomeAnchor();
    const bases = ownBuildings.filter((b) => b.isMainBase);
    for (const b of bases) {
      if (distSq(b.x, b.y, home.x, home.y) > 130 * 130) {
        return b;
      }
    }
    return null;
  }

  _getEnemyStartAnchor() {
    const hq = this.world.map?.startingHQs?.[this.enemyTeam];
    if (hq) {
      return {
        x: (hq.tileX + hq.tileW / 2) * TILE_SIZE,
        y: (hq.tileY + hq.tileH / 2) * TILE_SIZE,
      };
    }
    return this.team === 0
      ? { x: WORLD_WIDTH * 0.5, y: 130 }
      : { x: WORLD_WIDTH * 0.5, y: 830 };
  }

  _getStagingPoint() {
    const pt = this.world.map?.stagingPoints?.[this.team];
    if (pt) return pt;
    return this.team === 0 ? { x: 270, y: 605 } : { x: 270, y: 355 };
  }

  _isInEnemyHalf(x, y) {
    return this.team === 1 ? y > WORLD_HEIGHT * 0.52 : y < WORLD_HEIGHT * 0.48;
  }

  _applyCmd(cmd) {
    if (typeof this.world.applyPlayerCommand === 'function') {
      return this.world.applyPlayerCommand(this.team, cmd);
    }
    return { ok: false };
  }

  _setPosture(next, matchTime) {
    if (this.posture !== next) {
      this.posture = next;
      this._postureEnteredAt = matchTime;
    }
  }

  // ==================== FOW-FAIR INTELLIGENCE ====================

  _updateIntel(visibleEnemies, ownBuildings, ownUnits, matchTime) {
    const intel = this._intel;

    // Decay old memory so AI doesn't stay locked on stale sightings
    if (matchTime - intel.enemyAirSeenAt > 36) intel.enemyAirSupply *= 0.5;
    if (matchTime - intel.enemyAirSeenAt > 60) intel.enemyAirSupply = 0;
    if (matchTime - intel.enemyArmoredSeenAt > 36) intel.enemyArmoredSupply *= 0.5;
    if (matchTime - intel.enemyArmoredSeenAt > 60) intel.enemyArmoredSupply = 0;
    if (matchTime - intel.enemyLightSwarmSeenAt > 36) intel.enemyLightSwarmSupply *= 0.5;
    if (matchTime - intel.enemyLightSwarmSeenAt > 60) intel.enemyLightSwarmSupply = 0;
    if (matchTime - intel.enemySiegeSeenAt > 36) intel.enemySiegeSupply *= 0.5;
    if (matchTime - intel.enemySiegeSeenAt > 60) intel.enemySiegeSupply = 0;
    if (matchTime - intel.enemyArmySeenAt > 35) intel.enemyArmySupply *= 0.65;
    if (matchTime - intel.enemyArmySeenAt > 65) intel.enemyArmySupply = 0;
    if (matchTime - intel.enemyWorkerSeenAt > 45) intel.enemyWorkerPos = null;
    if (matchTime - intel.underAttackAt > 12) intel.underAttack = false;
    if (intel.earlyRushed && (matchTime > 90 || matchTime - intel.underAttackAt > 30)) {
      intel.earlyRushed = false;
    }

    const enemyStart = this._getEnemyStartAnchor();

    let visAir = 0;
    let visArmored = 0;
    let visLight = 0;
    let visSiege = 0;
    let visCombat = 0;
    let sumX = 0;
    let sumY = 0;
    let combatCnt = 0;

    const defenseIdsSeen = new Set();
    let sawEnemyExpansion = false;

    for (const e of visibleEnemies) {
      if (e.kind === ENTITY_KINDS.UNIT) {
        if (e.isWorker) {
          intel.enemyWorkerPos = { x: e.x, y: e.y };
          intel.enemyWorkerSeenAt = matchTime;
          continue;
        }
        const sup = this._unitSupply(e);
        visCombat += sup;
        sumX += e.x;
        sumY += e.y;
        combatCnt++;
        if (e.isFlying) visAir += sup;
        if (e.isArmored || (e.armor || 0) >= 25) visArmored += sup;
        if (LIGHT_SWARM_UNITS.has(e.typeId)) visLight += sup;
        if (SIEGE_GROUND_UNITS.has(e.typeId)) visSiege += sup;
      } else if (e.kind === ENTITY_KINDS.BUILDING) {
        if (AIR_TECH_BUILDINGS.has(e.typeId)) {
          visAir = Math.max(visAir, 4);
        }
        if (GROUND_DEFENSE_BUILDINGS.has(e.typeId)) {
          defenseIdsSeen.add(e.id);
        }
        if (
          (e.isMainBase || MAIN_BASE_BUILDINGS.has(e.typeId)) &&
          distSq(e.x, e.y, enemyStart.x, enemyStart.y) > 135 * 135
        ) {
          intel.enemyExpansionPos = { x: e.x, y: e.y };
          intel.enemyExpansionSeenAt = matchTime;
          sawEnemyExpansion = true;
        }
      }
    }

    const ghosts =
      typeof this.world.getGhostBuildingsForTeam === 'function'
        ? this.world.getGhostBuildingsForTeam(this.team)
        : [];
    for (const g of ghosts || []) {
      if (AIR_TECH_BUILDINGS.has(g.typeId)) {
        visAir = Math.max(visAir, 4);
      }
      if (GROUND_DEFENSE_BUILDINGS.has(g.typeId)) {
        defenseIdsSeen.add(g.id || `${g.x}_${g.y}`);
      }
      if (
        MAIN_BASE_BUILDINGS.has(g.typeId) &&
        distSq(g.x, g.y, enemyStart.x, enemyStart.y) > 135 * 135 &&
        !sawEnemyExpansion
      ) {
        intel.enemyExpansionPos = { x: g.x, y: g.y };
        intel.enemyExpansionSeenAt = matchTime;
      }
    }

    if (defenseIdsSeen.size > 0) {
      intel.enemyStaticDefenseCount = defenseIdsSeen.size;
    } else if (matchTime - intel.enemyArmySeenAt > 45) {
      intel.enemyStaticDefenseCount = 0;
    }

    // Clear enemyExpansionPos if we currently have vision there and no enemy base remains
    if (
      intel.enemyExpansionPos &&
      this.world.isWorldVisibleToTeam(this.team, intel.enemyExpansionPos.x, intel.enemyExpansionPos.y) &&
      !sawEnemyExpansion
    ) {
      const stillThere = visibleEnemies.some(
        (e) =>
          e.kind === ENTITY_KINDS.BUILDING &&
          distSq(e.x, e.y, intel.enemyExpansionPos.x, intel.enemyExpansionPos.y) < 90 * 90
      );
      if (!stillThere) {
        intel.enemyExpansionPos = null;
      }
    }

    if (visAir > 0) {
      intel.enemyAirSupply = Math.max(visAir, intel.enemyAirSupply * 0.8);
      intel.enemyAirSeenAt = matchTime;
    }
    if (visArmored > 0) {
      intel.enemyArmoredSupply = Math.max(visArmored, intel.enemyArmoredSupply * 0.8);
      intel.enemyArmoredSeenAt = matchTime;
    }
    if (visLight > 0) {
      intel.enemyLightSwarmSupply = Math.max(visLight, intel.enemyLightSwarmSupply * 0.8);
      intel.enemyLightSwarmSeenAt = matchTime;
    }
    if (visSiege > 0) {
      intel.enemySiegeSupply = Math.max(visSiege, intel.enemySiegeSupply * 0.8);
      intel.enemySiegeSeenAt = matchTime;
    }
    if (visCombat > 0) {
      intel.enemyArmySupply = Math.max(visCombat, intel.enemyArmySupply * 0.75);
      intel.enemyArmySeenAt = matchTime;
      intel.enemyArmyPos = { x: sumX / combatCnt, y: sumY / combatCnt };
    }

    // Threat detection near own buildings or workers (ignore lone 1-unit scouts for panic triggers!)
    const ownWorkers = ownUnits.filter((u) => u.isWorker && !u.isMule);
    let homeThreatSupply = 0;
    for (const enemy of visibleEnemies) {
      if (enemy.kind !== ENTITY_KINDS.UNIT || enemy.isWorker) continue;
      let nearHome = false;
      for (const b of ownBuildings) {
        if (distSq(enemy.x, enemy.y, b.x, b.y) < 235 * 235) {
          nearHome = true;
          break;
        }
      }
      if (!nearHome) {
        for (const w of ownWorkers) {
          if (distSq(enemy.x, enemy.y, w.x, w.y) < 150 * 150) {
            nearHome = true;
            break;
          }
        }
      }
      if (nearHome) {
        homeThreatSupply += this._unitSupply(enemy);
      }
    }

    if (homeThreatSupply >= 2.5) {
      intel.underAttack = true;
      intel.underAttackAt = matchTime;
      if (matchTime < 75 && homeThreatSupply >= 3) {
        intel.earlyRushed = true;
      }
    }
  }

  _getReactiveNeeds() {
    const react = this.preset.reactivity || 0;
    const intel = this._intel;
    return {
      reactivity: react,
      needAntiAir: react >= 0.4 && intel.enemyAirSupply >= 4,
      needAntiArmor: react >= 0.4 && intel.enemyArmoredSupply >= 6,
      needAntiSwarm: react >= 0.4 && intel.enemyLightSwarmSupply >= 6,
      needSiegeBreaker: react >= 0.5 && intel.enemyStaticDefenseCount >= 2,
      needAntiSiegeAir: react >= 0.5 && intel.enemySiegeSupply >= 6,
      underEarlyPressure: react >= 0.4 && (intel.underAttack || intel.earlyRushed),
    };
  }

  // ==================== MACRO & STRATEGY ====================

  _runMacroAndStrategy() {
    const teamState = this._getTeamState();
    if (!teamState) return;

    const factionId = this._getFactionId();
    const faction = getFaction(factionId);
    if (!faction) return;

    const matchTime = this.world.time || 0;
    const ownEntities = this._getOwnEntities();
    const ownBuildings = ownEntities.filter((e) => e.kind === ENTITY_KINDS.BUILDING);
    const ownUnits = ownEntities.filter((e) => e.kind === ENTITY_KINDS.UNIT);
    const visibleEnemies = this._getVisibleEnemies();

    this._updateIntel(visibleEnemies, ownBuildings, ownUnits, matchTime);

    const workers = ownUnits.filter((u) => u.isWorker && !u.isMule);
    const combatUnits = ownUnits.filter((u) => !u.isWorker);
    const completedTypes = new Set(
      ownBuildings.filter((b) => b.isConstructed).map((b) => b.typeId)
    );
    const countOf = (typeId) => ownBuildings.filter((b) => b.typeId === typeId).length;
    const mainBases = ownBuildings.filter((b) => b.isMainBase);

    // 1. Always keep non-scout workers harvesting (distribute across expansions too)
    this._keepWorkersHarvesting(workers, mainBases);

    // Respect opening delay for weaker difficulties (e.g., Recruit waits 12s before building)
    if (matchTime < (this.preset.openingDelay || 0)) {
      return;
    }

    // Macro action budget per decision tick — creates crisp APM / pacing differences across skill levels
    const budget = { remaining: this.preset.maxMacroActionsPerTick || 4 };

    // 2. Proactive Supply (depot / biopod / shrine)
    const supplyId = faction.supplyBuilding;
    const supplyDef = getBuildingDef(factionId, supplyId);
    const existingSupply = countOf(supplyId);
    const pendingSupply = ownBuildings.filter(
      (b) => b.typeId === supplyId && !b.isConstructed
    ).length;
    const supplyCap = teamState.supplyCap || 0;
    const supplyRoom = supplyCap - (teamState.supplyUsed || 0);
    const maxSupplyCap = this.preset.maxSupplyCap || 120;

    if (
      budget.remaining > 0 &&
      supplyDef &&
      supplyRoom <= 3 &&
      pendingSupply === 0 &&
      supplyCap < maxSupplyCap &&
      teamState.minerals >= supplyDef.mineralCost
    ) {
      let built = false;
      if (factionId === 'lotus' && existingSupply === 0) {
        built =
          this._tryBuildNearHome(factionId, supplyId, completedTypes) ||
          this._tryBuildNearFront(factionId, supplyId, completedTypes);
      } else if (
        factionId === 'lotus' &&
        (this.preset.allowForwardWarp ||
          (this.factionSignature === 'lotus_warp' && this.preset.useAbilities)) &&
        existingSupply >= 1 &&
        (this.factionSignature === 'lotus_warp' ||
          this.personality === 'aggressive' ||
          this.personality === 'balanced' ||
          matchTime >= 55)
      ) {
        built =
          this._tryBuildForwardWarpShrine(factionId, supplyId, completedTypes) ||
          this._tryBuildNearFront(factionId, supplyId, completedTypes) ||
          this._tryBuildNearHome(factionId, supplyId, completedTypes);
      } else if (factionId === 'swarm' && this.factionSignature === 'swarm_overrun' && existingSupply >= 1) {
        // Stretch Bio-Creep toward staging/bridges so Swarm moves faster & heals near mid-map
        built =
          this._tryBuildForwardWarpShrine(factionId, supplyId, completedTypes) ||
          this._tryBuildNearFront(factionId, supplyId, completedTypes) ||
          this._tryBuildNearHome(factionId, supplyId, completedTypes);
      } else {
        built =
          this._tryBuildNearFront(factionId, supplyId, completedTypes) ||
          this._tryBuildNearHome(factionId, supplyId, completedTypes);
      }
      if (built) budget.remaining--;
    }

    // 3. Train workers up to skill & personality cap
    // Don't choke the first production building (125m) by double-queuing workers out of the 200m starting bank!
    const ids = this._getFactionStructureIds(factionId, faction);
    const hasFirstProd = countOf(ids.prod1) > 0;
    const expandedBonus =
      mainBases.length > 1 ? (this.preset.expandedWorkerBonus ?? 3) : 0;
    const persWorkerDelta = this.preset.allowExpansion ? (this.persMod.workerDelta || 0) : 0;
    const targetWorkers = clamp(
      this.preset.workerCap + persWorkerDelta + expandedBonus,
      5,
      16
    );
    const maxQ = this.preset.maxProductionQueue || 2;
    const workerReserve = hasFirstProd ? 50 : 175;
    if (
      budget.remaining > 0 &&
      workers.length < targetWorkers &&
      supplyRoom >= 1 &&
      teamState.minerals >= workerReserve
    ) {
      // Prefer training at the expansion if it's constructed so workers mine gold right away
      const orderedBases = [...mainBases].sort((a, b) => (a.queue?.length || 0) - (b.queue?.length || 0));
      for (const hq of orderedBases) {
        if (!hq.isConstructed) continue;
        if ((hq.queue?.length || 0) < Math.min(hasFirstProd ? 2 : 1, maxQ)) {
          const res = this._applyCmd({
            type: 'train_unit',
            buildingId: hq.id,
            unitTypeId: faction.workerUnit,
          });
          if (res?.ok) {
            budget.remaining--;
            break;
          }
        }
      }
    }

    // 4. Personality-driven & Reactive Tech, Production, Defense & Expansion
    if (budget.remaining > 0) {
      this._manageBuildingsAndExpansion(
        factionId,
        faction,
        teamState,
        completedTypes,
        countOf,
        workers.length,
        mainBases,
        combatUnits,
        ownBuildings,
        matchTime,
        budget
      );
    }

    // 5. Upgrades (gated by difficulty & ordered by personality)
    if (budget.remaining > 0 && this.preset.allowUpgrades) {
      this._manageUpgrades(factionId, teamState, ownBuildings, combatUnits, budget);
    }

    // 6. Army Production (personality composition + reactive counters + army cap)
    if (budget.remaining > 0) {
      this._manageArmyProduction(
        factionId,
        teamState,
        ownBuildings,
        ownUnits,
        completedTypes,
        matchTime,
        budget
      );
    }

    // 7. Early Scout & Periodic Re-Scout
    if (!this._scoutDispatched && matchTime >= this.preset.scoutTime) {
      this._dispatchEarlyScout(ownUnits, matchTime);
    } else if (
      this._scoutDispatched &&
      !this._scoutUnitId &&
      matchTime - this._lastRescoutTime >= (this.preset.rescoutInterval || 999)
    ) {
      this._dispatchRescout(ownUnits, matchTime);
    }
  }

  _keepWorkersHarvesting(workers, mainBases) {
    const idleWorkers = workers.filter(
      (w) => w.id !== this._scoutUnitId && (!w.order || w.order === ORDER_TYPES.IDLE)
    );
    if (idleWorkers.length === 0) return;

    // Assign each idle worker to the nearest mineral/gold near its closest constructed main base
    const readyBases = mainBases.filter((b) => b.isConstructed);
    for (const w of idleWorkers) {
      let anchor = this._getHomeAnchor();
      if (readyBases.length > 1) {
        // Prefer gold base if worker is close to it or if gold has fewer miners
        let bestBase = readyBases[0];
        let bestD = distSq(w.x, w.y, bestBase.x, bestBase.y);
        for (let i = 1; i < readyBases.length; i++) {
          const d = distSq(w.x, w.y, readyBases[i].x, readyBases[i].y);
          if (d < bestD) {
            bestD = d;
            bestBase = readyBases[i];
          }
        }
        anchor = { x: bestBase.x, y: bestBase.y };
      }

      const nearestMineral =
        this._findNearestResource(anchor.x, anchor.y, ['gold_mineral'], 200) ||
        this._findNearestResource(anchor.x, anchor.y, ['mineral', 'gold_mineral']);
      if (nearestMineral) {
        this._applyCmd({
          type: 'command_units',
          unitIds: [w.id],
          order: {
            type: ORDER_TYPES.HARVEST,
            targetResourceId: nearestMineral.id,
            x: nearestMineral.x,
            y: nearestMineral.y,
          },
        });
      }
    }
  }

  _manageBuildingsAndExpansion(
    factionId,
    faction,
    teamState,
    completedTypes,
    countOf,
    workerCount,
    mainBases,
    combatUnits,
    ownBuildings,
    matchTime,
    budget
  ) {
    const ids = this._getFactionStructureIds(factionId, faction);
    const { prod1, tech, prod2, prod2b, prod3, gasId, defId, aaDefId, hqId } = ids;
    const isLotus = factionId === 'lotus';
    const pers = this.persMod;
    const reactive = this._getReactiveNeeds();
    const combatSupply = this._totalSupply(combatUnits);

    const trySpend = (fn) => {
      if (budget.remaining <= 0) return false;
      const ok = fn();
      if (ok) budget.remaining--;
      return ok;
    };

    // 1. First Tier-1 Production (always essential)
    if (countOf(prod1) === 0) {
      trySpend(() => this._tryBuildNearHome(factionId, prod1, completedTypes));
      return;
    }

    // 2. Reactive emergency static defense (ground tower for ground rushes; AA tower for Air!)
    const baseMaxDef = Math.max(0, this.preset.maxDefenseStructures + (pers.defenseDelta || 0));
    const earlyDefCap = countOf(prod2) === 0 ? (this._intel.underAttack ? 2 : 1) : 4;
    const effectiveMaxDef = Math.min(earlyDefCap, baseMaxDef + (reactive.underEarlyPressure ? 1 : 0));

    if (
      completedTypes.has(prod1) &&
      reactive.underEarlyPressure &&
      countOf(defId) < effectiveMaxDef
    ) {
      trySpend(() => this._tryBuildNearFront(factionId, defId, completedTypes));
    }

    const aaPrereq = prod2b || prod2;
    const maxAaDef = Math.min(4, Math.max(2, baseMaxDef + 1));
    if (
      aaDefId &&
      reactive.needAntiAir &&
      completedTypes.has(aaPrereq) &&
      countOf(aaDefId) < maxAaDef
    ) {
      trySpend(
        () =>
          this._tryBuildNearHome(factionId, aaDefId, completedTypes) ||
          this._tryBuildNearFront(factionId, aaDefId, completedTypes)
      );
    }

    // 3. Rusher ("aggressive") opening: drop 2nd Tier-1 production BEFORE Gas/Tech!
    if (
      pers.rushProd1First &&
      countOf(prod1) < (pers.targetProd1 || 2) &&
      matchTime < 55 &&
      !reactive.needAntiAir
    ) {
      if (trySpend(() => this._tryBuildNearHome(factionId, prod1, completedTypes))) {
        return;
      }
    }

    // 4. Expand ("macro" & Swarm Overrun) early Gold Expansion priority!
    const maxExpansions = this.preset.allowExpansion ? (this.preset.maxExpansions ?? 1) : 0;
    const rawExpansionTime = this.preset.expansionTime + (pers.expansionOffset || 0);
    const expansionTime = Math.max(32, rawExpansionTime);
    const wantFastExpand =
      (this.personality === 'macro' || this.factionSignature === 'swarm_overrun') &&
      this.preset.allowExpansion &&
      mainBases.length < 1 + maxExpansions &&
      !reactive.underEarlyPressure &&
      (matchTime >= expansionTime || teamState.minerals >= 310);

    if (wantFastExpand) {
      if (trySpend(() => this._tryBuildGoldExpansion(factionId, hqId, mainBases, completedTypes))) {
        return;
      }
      // Save minerals briefly for fast expansion once close to 300m
      if (matchTime >= expansionTime && teamState.minerals >= 140 && combatSupply >= 3) {
        return;
      }
    }

    // 5. First Gas Extractor (skip if bot cannot use Gas for Tier-2, Tier-3, or Upgrades)
    const needsGas = Boolean(
      this.preset.allowTier2 || this.preset.allowTier3 || this.preset.allowUpgrades
    );
    const gasDelay = !this.preset.allowExpansion ? 42 : (pers.gasDelaySec ?? 10);
    const readyForFirstGas =
      matchTime >= gasDelay ||
      combatSupply >= 4 ||
      reactive.needAntiAir ||
      reactive.needSiegeBreaker ||
      this.personality === 'tech';
    if (needsGas && countOf(gasId) === 0 && workerCount >= 5 && readyForFirstGas) {
      trySpend(() => this._tryBuildGasExtractor(factionId, gasId, mainBases));
    }

    // 6. Upgrade / Science Building (TechLab / Evo / Meditation — cheap 100m/25g, unlocks upgrades)
    const wantTechBuilding =
      this.preset.allowUpgrades &&
      completedTypes.has(prod1) &&
      countOf(tech) === 0 &&
      (this.personality !== 'tech' || countOf(prod2) > 0) &&
      (!pers.rushProd1First || countOf(prod1) >= 2 || matchTime >= 30);
    if (wantTechBuilding) {
      trySpend(() => this._tryBuildNearHome(factionId, tech, completedTypes));
    }

    // 7. Tier-2 Production (Factory / Warren / Astral Hall)
    const allowTier2Now =
      this.preset.allowTier2 &&
      completedTypes.has(prod1) &&
      countOf(prod2) === 0 &&
      (!pers.rushProd1First ||
        countOf(prod1) >= 2 ||
        matchTime >= 35 ||
        reactive.needAntiAir ||
        reactive.needSiegeBreaker);
    if (allowTier2Now) {
      trySpend(() => this._tryBuildNearHome(factionId, prod2, completedTypes));
    }

    // 8. Hydralisk Den (Swarm Tier-2b)
    if (prod2b && this.preset.allowTier2 && completedTypes.has(prod2) && countOf(prod2b) === 0) {
      trySpend(() => this._tryBuildNearHome(factionId, prod2b, completedTypes));
    }

    // 9. Tier-3 Production (Starport / Spire / Sky Pagoda) — disabled on Recruit; rushed by Tech!
    const prod3Prereq = prod2b || prod2;
    if (
      this.preset.allowTier3 &&
      completedTypes.has(prod3Prereq) &&
      countOf(prod3) === 0
    ) {
      trySpend(() => this._tryBuildNearHome(factionId, prod3, completedTypes));
    }

    // 10. Second Gas Extractor — only build when actually gas-hungry & mineral line is saturated!
    const maxGasExtractors = !this.preset.allowExpansion
      ? 1
      : Math.min(
          mainBases.length * 2,
          this.personality === 'tech' ||
            this.personality === 'macro' ||
            this.factionSignature === 'lotus_warp' ||
            this.factionSignature === 'swarm_overrun'
            ? 3
            : 2
        );
    const minWorkersGas2 =
      this.personality === 'tech' || this.factionSignature === 'lotus_warp' ? 7 : 9;
    const gasHungryThresh =
      this.personality === 'tech' || this.factionSignature === 'lotus_warp' ? 95 : 65;
    if (
      countOf(gasId) < maxGasExtractors &&
      teamState.gas < gasHungryThresh &&
      (countOf(prod2) > 0 || (this.personality === 'tech' && completedTypes.has(prod1))) &&
      workerCount >= minWorkersGas2
    ) {
      trySpend(() => this._tryBuildGasExtractor(factionId, gasId, mainBases));
    }

    // 11. Planned Static Defense (staggered so turrets don't choke early tech)
    const stagedBaseDefCap =
      countOf(prod2) === 0
        ? this.personality === 'turtle' || this.personality === 'tech'
          ? 1
          : 0
        : baseMaxDef;
    if (completedTypes.has(prod1) && countOf(defId) < stagedBaseDefCap) {
      const expBase = this._getExpansionBase(ownBuildings);
      if (expBase && countOf(defId) >= 1 && this.personality === 'turtle') {
        trySpend(
          () =>
            this._tryBuildNearPoint(factionId, defId, expBase.x, expBase.y, 7, completedTypes) ||
            this._tryBuildNearFront(factionId, defId, completedTypes)
        );
      } else {
        trySpend(() => this._tryBuildNearFront(factionId, defId, completedTypes));
      }
    }

    // 12. Standard Mid/Late-game Gold Expansion (only expand when safe or floating minerals!)
    const safeToExpand =
      !this._intel.underAttack &&
      (combatSupply >= 9 ||
        reactive.needSiegeBreaker ||
        this.personality === 'macro' ||
        this.personality === 'turtle' ||
        this.factionSignature === 'swarm_overrun' ||
        teamState.minerals >= 400);
    if (
      this.preset.allowExpansion &&
      safeToExpand &&
      mainBases.length < 1 + maxExpansions &&
      (matchTime >= expansionTime ||
        teamState.minerals >= 360 ||
        (reactive.needSiegeBreaker && matchTime >= 35 && teamState.minerals >= 300))
    ) {
      trySpend(() => this._tryBuildGoldExpansion(factionId, hqId, mainBases, completedTypes));
    }

    // 13. Extra Production Scaling when floating minerals/gas (GM scales earlier!)
    const targetP1 = Math.min(pers.targetProd1 || 2, this.preset.maxProd1 || 99);
    const targetP2 = pers.targetProd2 || 2;
    const gmDiscount = this.difficulty === 'grandmaster' ? 40 : 0;
    const prod1MineralThresh = (this.personality === 'aggressive' ? 165 : 230) - gmDiscount;
    if (teamState.minerals >= prod1MineralThresh && countOf(prod1) < targetP1) {
      trySpend(() => this._tryBuildNearHome(factionId, prod1, completedTypes));
    } else if (
      this.preset.allowTier2 &&
      teamState.minerals >= 250 - gmDiscount &&
      teamState.gas >= 100 &&
      completedTypes.has(prod1) &&
      countOf(prod2) < targetP2
    ) {
      trySpend(() => this._tryBuildNearHome(factionId, prod2, completedTypes));
    } else if (
      this.preset.allowTier3 &&
      this.personality === 'tech' &&
      teamState.minerals >= 250 - gmDiscount &&
      teamState.gas >= 135 &&
      completedTypes.has(prod3Prereq) &&
      countOf(prod3) < 2
    ) {
      trySpend(() => this._tryBuildNearHome(factionId, prod3, completedTypes));
    }
  }

  _manageUpgrades(factionId, teamState, ownBuildings, combatUnits, budget) {
    const maxUpgrades = this.preset.maxUpgrades ?? 3;
    const completedUpgrades = new Set(teamState.upgrades || []);
    if (completedUpgrades.size >= maxUpgrades) return;

    // Don't starve core Tier-2 / Tier-3 tech buildings of gas!
    const prod2Id =
      factionId === 'vanguard' ? 'factory' : factionId === 'lotus' ? 'astralhall' : 'warren';
    const prod3Id =
      factionId === 'vanguard' ? 'starport' : factionId === 'lotus' ? 'pagoda' : 'spire';
    const hasProd2 = ownBuildings.some((b) => b.typeId === prod2Id);
    const hasProd3 = ownBuildings.some((b) => b.typeId === prod3Id);
    if (this.personality === 'tech' && this.preset.allowTier3 && !hasProd3 && teamState.gas < 170) {
      return;
    }
    if (!hasProd2 && this.personality !== 'aggressive' && teamState.gas < 120) {
      return;
    }

    const techId =
      factionId === 'vanguard' ? 'techlab' : factionId === 'lotus' ? 'meditation' : 'evo';
    const techBuildings = ownBuildings.filter(
      (b) => b.typeId === techId && b.isConstructed && (b.queue?.length || 0) === 0
    );
    if (techBuildings.length === 0) return;

    const hasTank = combatUnits.some((u) => u.typeId === 'tank');

    let upgrades;
    if (factionId === 'vanguard') {
      if (this.factionSignature === 'vanguard_siege') {
        upgrades = hasTank
          ? ['siege_calibrators', 'combat_shields', 'gauss_weapons']
          : ['combat_shields', 'gauss_weapons', 'siege_calibrators'];
      } else if (this.personality === 'turtle' && hasTank) {
        upgrades = ['siege_calibrators', 'gauss_weapons', 'combat_shields'];
      } else if (this.personality === 'aggressive') {
        upgrades = ['combat_shields', 'gauss_weapons', 'siege_calibrators'];
      } else {
        upgrades = ['gauss_weapons', 'combat_shields', 'siege_calibrators'];
      }
    } else if (factionId === 'lotus') {
      if (
        this.personality === 'turtle' ||
        this.personality === 'tech' ||
        this.factionSignature === 'lotus_warp'
      ) {
        upgrades = ['harmonic_barrier', 'astral_resonance', 'focused_chi'];
      } else {
        upgrades = ['focused_chi', 'harmonic_barrier', 'astral_resonance'];
      }
    } else {
      if (this.factionSignature === 'swarm_overrun') {
        upgrades = ['razor_claws', 'acid_spines', 'carapace_armor'];
      } else if (this.personality === 'turtle' || this.personality === 'tech') {
        upgrades = ['acid_spines', 'carapace_armor', 'razor_claws'];
      } else if (this.personality === 'aggressive') {
        upgrades = ['razor_claws', 'carapace_armor', 'acid_spines'];
      } else {
        upgrades = ['acid_spines', 'razor_claws', 'carapace_armor'];
      }
    }

    for (const upg of upgrades) {
      if (completedUpgrades.has(upg)) continue;
      const alreadyQueued = ownBuildings.some((b) =>
        b.queue?.some((q) => q.kind === 'upgrade' && q.typeId === upg)
      );
      if (alreadyQueued) continue;

      const res = this._applyCmd({
        type: 'research_upgrade',
        buildingId: techBuildings[0].id,
        upgradeId: upg,
      });
      if (res?.ok) {
        budget.remaining--;
        break;
      }
    }
  }

  _manageArmyProduction(
    factionId,
    teamState,
    ownBuildings,
    ownUnits,
    completedTypes,
    matchTime,
    budget
  ) {
    const supplyRoom = (teamState.supplyCap || 0) - (teamState.supplyUsed || 0);
    if (supplyRoom <= 0) return;

    const combatUnits = ownUnits.filter((u) => !u.isWorker);
    const currentArmySupply = this._totalSupply(combatUnits);
    if (currentArmySupply >= (this.preset.maxArmySupply || 90)) return;

    const unitCounts = new Map();
    for (const u of ownUnits) {
      unitCounts.set(u.typeId, (unitCounts.get(u.typeId) || 0) + 1);
    }

    const isVanguard = factionId === 'vanguard';
    const isLotus = factionId === 'lotus';
    const maxQ = this.preset.maxProductionQueue || 2;
    const reactive = this._getReactiveNeeds();
    const pers = this.persMod;

    // Briefly save minerals for first Tech or Tier-2 building when gas is ready & we have a basic guard
    const faction = getFaction(factionId);
    const sIds = faction ? this._getFactionStructureIds(factionId, faction) : null;
    const hasTechBld = sIds ? ownBuildings.some((ob) => ob.typeId === sIds.tech) : true;
    const hasProd2Bld = sIds ? ownBuildings.some((ob) => ob.typeId === sIds.prod2) : true;
    const wantsTechSave =
      !this._intel.underAttack &&
      ((this.preset.allowUpgrades &&
        currentArmySupply >= 2 &&
        !hasTechBld &&
        teamState.gas >= 25 &&
        teamState.minerals < 105) ||
        (this.preset.allowTier2 &&
          currentArmySupply >= 3 &&
          this.personality !== 'aggressive' &&
          !hasProd2Bld &&
          teamState.gas >= 65 &&
          teamState.minerals < 155));

    // Order buildings by priority based on personality (e.g., Tech prioritizes Tier 3 first!)
    const prodBuildings = ownBuildings
      .filter((b) => b.isConstructed && (b.queue?.length || 0) < maxQ)
      .sort((a, b) => this._buildingTrainPriority(b.typeId) - this._buildingTrainPriority(a.typeId));

    for (const b of prodBuildings) {
      if (budget.remaining <= 0) break;
      // Pause tier-1 spam for a moment so TechLab / Evo / Meditation / Factory / Warren can be placed!
      if (wantsTechSave && sIds && b.typeId === sIds.prod1) continue;
      let chosenUnit = null;

      if (isVanguard) {
        if (b.typeId === 'starport') {
          const bcs = unitCounts.get('battlecruiser') || 0;
          const wraiths = unitCounts.get('wraith') || 0;
          const wantMoreWraiths =
            (this.personality === 'tech' && wraiths < 3) ||
            (reactive.needAntiAir && wraiths < 3) ||
            (reactive.needAntiSiegeAir && wraiths < 4);
          const saveForBcSiege = reactive.needSiegeBreaker && !reactive.needAntiAir && bcs < 2;
          if (
            !wantMoreWraiths &&
            teamState.minerals >= 240 &&
            teamState.gas >= 160 &&
            (bcs < 2 ||
              wraiths >= 2 ||
              this.personality === 'turtle' ||
              this.factionSignature === 'vanguard_siege' ||
              reactive.needSiegeBreaker)
          ) {
            chosenUnit = 'battlecruiser';
          } else if (
            !saveForBcSiege &&
            teamState.minerals >= 120 &&
            teamState.gas >= 60 &&
            (this.factionSignature !== 'vanguard_siege' || reactive.needAntiAir || teamState.minerals >= 260)
          ) {
            chosenUnit = 'wraith';
          }
        } else if (b.typeId === 'factory') {
          const tanks = unitCounts.get('tank') || 0;
          const marines = unitCounts.get('marine') || 0;
          // Pause tanks briefly only if desperate for anti-air and almost no marines
          const holdForAntiAir = reactive.needAntiAir && marines < 4 && tanks >= 1;
          const saveForStarport =
            this.personality === 'tech' &&
            !completedTypes.has('starport') &&
            tanks >= 1 &&
            teamState.gas < 140;
          if (!holdForAntiAir && !saveForStarport && teamState.minerals >= 135 && teamState.gas >= 85) {
            chosenUnit = 'tank';
          }
        } else if (b.typeId === 'barracks') {
          const marines = unitCounts.get('marine') || 0;
          const medics = unitCounts.get('medic') || 0;
          const saveForTech =
            this.personality === 'tech' &&
            !reactive.needAntiAir &&
            !reactive.underEarlyPressure &&
            marines >= 3 &&
            !completedTypes.has('starport') &&
            teamState.minerals < 210;
          const saveForExpand =
            this.personality === 'macro' &&
            this.preset.allowExpansion &&
            !reactive.underEarlyPressure &&
            ownBuildings.filter((ob) => ob.isMainBase).length < 2 &&
            marines >= 3 &&
            matchTime >= 35 &&
            teamState.minerals < 310;

          const saveForTank =
            (this.factionSignature === 'vanguard_siege' || reactive.needSiegeBreaker) &&
            completedTypes.has('factory') &&
            (unitCounts.get('tank') || 0) < 2 &&
            marines >= 5 &&
            teamState.gas >= 85 &&
            teamState.minerals < 145;

          if (!saveForTech && !saveForExpand && !saveForTank) {
            const medicRatio = this.personality === 'aggressive' ? 5 : 3;
            if (
              marines >= 3 &&
              medics < Math.max(1, Math.floor(marines / medicRatio)) &&
              teamState.minerals >= 60 &&
              teamState.gas >= 25
            ) {
              chosenUnit = 'medic';
            } else if (teamState.minerals >= 50) {
              chosenUnit = 'marine';
            }
          }
        }
      } else if (isLotus) {
        if (b.typeId === 'pagoda') {
          const avatars = unitCounts.get('avatar') || 0;
          const skymonks = unitCounts.get('skymonk') || 0;
          const wantMoreSkymonks =
            ((this.personality === 'tech' || this.factionSignature === 'lotus_warp') && skymonks < 3) ||
            (reactive.needAntiAir && skymonks < 3) ||
            (reactive.needAntiSiegeAir && skymonks < 4);
          const saveForAvatarSiege = reactive.needSiegeBreaker && !reactive.needAntiAir && avatars < 2;
          if (
            !wantMoreSkymonks &&
            teamState.minerals >= 250 &&
            teamState.gas >= 170 &&
            (avatars < 2 || skymonks >= 2 || this.personality === 'turtle' || reactive.needSiegeBreaker)
          ) {
            chosenUnit = 'avatar';
          } else if (!saveForAvatarSiege && teamState.minerals >= 130 && teamState.gas >= 70) {
            chosenUnit = 'skymonk';
          }
        } else if (b.typeId === 'astralhall') {
          const sages = unitCounts.get('sage') || 0;
          const channelers = unitCounts.get('channeler') || 0;
          const holdForAntiAir = reactive.needAntiAir && channelers < 3 && sages >= 1;
          const saveForPagoda =
            this.personality === 'tech' &&
            !completedTypes.has('pagoda') &&
            sages >= 1 &&
            teamState.gas < 140;
          if (!holdForAntiAir && !saveForPagoda && teamState.minerals >= 135 && teamState.gas >= 80) {
            chosenUnit = 'sage';
          }
        } else if (b.typeId === 'sanctum') {
          const acolytes = unitCounts.get('acolyte') || 0;
          const channelers = unitCounts.get('channeler') || 0;
          const hasTech = ownBuildings.some(
            (ob) => ob.typeId === 'meditation' || ob.typeId === 'astralhall'
          );
          const saveForTech =
            this.personality === 'tech' &&
            !reactive.needAntiAir &&
            !reactive.underEarlyPressure &&
            acolytes + channelers >= 4 &&
            !completedTypes.has('pagoda') &&
            teamState.minerals < 210;

          const hasAstral = ownBuildings.some((ob) => ob.typeId === 'astralhall');
          const saveForAstral =
            this.factionSignature === 'lotus_warp' &&
            !hasAstral &&
            !reactive.underEarlyPressure &&
            acolytes + channelers >= 4 &&
            teamState.gas >= 75 &&
            teamState.minerals < 155;
          const hasIdleAstral = ownBuildings.some(
            (ob) => ob.typeId === 'astralhall' && ob.isConstructed && (ob.queue?.length || 0) === 0
          );
          const hasIdlePagoda = ownBuildings.some(
            (ob) => ob.typeId === 'pagoda' && ob.isConstructed && (ob.queue?.length || 0) === 0
          );
          const saveForHigherTier =
            saveForAstral ||
            (acolytes + channelers >= 3 &&
              ((hasIdlePagoda &&
                ((teamState.gas >= 170 && teamState.minerals < 250) ||
                  (teamState.gas >= 70 && teamState.minerals < 130))) ||
                (hasIdleAstral &&
                  teamState.gas >= 80 &&
                  teamState.minerals < 135 &&
                  ((unitCounts.get('sage') || 0) < 3 ||
                    this.factionSignature === 'lotus_warp' ||
                    reactive.needSiegeBreaker))));

          if (!saveForTech && !saveForHigherTier) {
            const acoCost = BALANCE.lotus.units.acolyte.mineralCost;
            const chanMin = BALANCE.lotus.units.channeler.mineralCost;
            const chanGas = BALANCE.lotus.units.channeler.gasCost;
            const reqGas = hasTech ? chanGas : chanGas + 30;
            const minAcoForChan = this.personality === 'aggressive' ? 4 : 2;
            const wantChanneler =
              reactive.needAntiAir ||
              reactive.needAntiArmor ||
              this.personality === 'turtle' ||
              (acolytes >= minAcoForChan &&
                channelers < Math.max(1, Math.floor(acolytes * (this.personality === 'aggressive' ? 0.5 : 1.0))));
            if (wantChanneler && teamState.gas >= reqGas) {
              if (teamState.minerals >= chanMin) {
                chosenUnit = 'channeler';
              }
              // Hold minerals briefly to afford Channeler instead of draining minerals on an Acolyte
            } else if (
              teamState.minerals >= (this.personality === 'aggressive' || hasTech || acolytes < 3 ? acoCost : acoCost + 90)
            ) {
              chosenUnit = 'acolyte';
            }
          }
        }
      } else {
        // Kryll Swarm
        if (b.typeId === 'spire') {
          const ultras = unitCounts.get('ultralisk') || 0;
          const mutas = unitCounts.get('mutalisk') || 0;
          const wantMoreMutas =
            ((this.personality === 'tech' || this.factionSignature === 'swarm_overrun') && mutas < 4) ||
            (reactive.needAntiAir && mutas < 3) ||
            (reactive.needAntiSiegeAir && mutas < 4);
          const saveForUltraSiege = reactive.needSiegeBreaker && !reactive.needAntiAir && ultras < 2;
          if (
            !wantMoreMutas &&
            teamState.minerals >= 230 &&
            teamState.gas >= 150 &&
            (ultras < 2 || mutas >= 3 || this.personality === 'turtle' || reactive.needSiegeBreaker)
          ) {
            chosenUnit = 'ultralisk';
          } else if (!saveForUltraSiege && teamState.minerals >= 115 && teamState.gas >= 75) {
            chosenUnit = 'mutalisk';
          }
        } else if (b.typeId === 'hydraden') {
          const hydra = BALANCE.swarm.units.hydralisk;
          const hydras = unitCounts.get('hydralisk') || 0;
          const saveForSpire =
            this.personality === 'tech' &&
            !reactive.needAntiAir &&
            !completedTypes.has('spire') &&
            hydras >= 2 &&
            teamState.gas < 130;
          if (!saveForSpire && teamState.minerals >= hydra.mineralCost && teamState.gas >= hydra.gasCost) {
            chosenUnit = 'hydralisk';
          }
        } else if (b.typeId === 'warren') {
          const roach = BALANCE.swarm.units.roach;
          const roaches = unitCounts.get('roach') || 0;
          const hydras = unitCounts.get('hydralisk') || 0;
          const holdForAntiAir = reactive.needAntiAir && completedTypes.has('hydraden') && hydras < 4;
          const saveForSpire =
            this.personality === 'tech' &&
            !reactive.needSiegeBreaker &&
            !completedTypes.has('spire') &&
            roaches >= 2 &&
            teamState.gas < 110;
          if (!holdForAntiAir && !saveForSpire && teamState.minerals >= roach.mineralCost && teamState.gas >= roach.gasCost) {
            chosenUnit = 'roach';
          }
        } else if (b.typeId === 'pool') {
          const buglings = unitCounts.get('bugling') || 0;
          const isRusher = this.personality === 'aggressive';
          const isSwarmSig = this.factionSignature === 'swarm_overrun';
          const mineralDumpThresh = isRusher ? 50 : isSwarmSig ? 120 : pers.preferTier === 't3_air' ? 210 : 155;
          if (
            teamState.minerals >= 50 &&
            ((!completedTypes.has('warren') && (isRusher || buglings < (isSwarmSig ? 8 : 6))) ||
              teamState.minerals >= mineralDumpThresh)
          ) {
            chosenUnit = 'bugling';
          }
        }
      }

      if (chosenUnit) {
        const res = this._applyCmd({
          type: 'train_unit',
          buildingId: b.id,
          unitTypeId: chosenUnit,
        });
        if (res?.ok) {
          budget.remaining--;
        }
      }
    }
  }

  _buildingTrainPriority(typeId) {
    const tier3 = typeId === 'starport' || typeId === 'spire' || typeId === 'pagoda';
    const tier2 =
      typeId === 'factory' ||
      typeId === 'hydraden' ||
      typeId === 'warren' ||
      typeId === 'astralhall';
    if (this.factionSignature === 'vanguard_siege') {
      return typeId === 'factory' ? 4 : tier3 ? 3 : 2;
    }
    if (this.factionSignature === 'lotus_warp') {
      return tier3 ? 4 : tier2 ? 3 : 1;
    }
    if (this.personality === 'aggressive') {
      return tier3 ? 1 : tier2 ? 2 : 3;
    }
    if (this.personality === 'tech') {
      return tier3 ? 4 : tier2 ? 2 : 1;
    }
    if (this.personality === 'turtle') {
      return tier3 ? 3 : tier2 ? 4 : 1;
    }
    return tier3 ? 3 : tier2 ? 2 : 1;
  }

  // ==================== PLACEMENT HELPERS ====================

  _tryBuildGasExtractor(factionId, gasBuildingId, mainBases) {
    const teamState = this._getTeamState();
    const def = getBuildingDef(factionId, gasBuildingId);
    if (!def || !teamState || teamState.minerals < def.mineralCost) return false;

    const candidates = [];
    for (const r of this.world.resources || []) {
      if (!r || r.kind !== 'gas' || r.amount <= 0) continue;
      let minDist = Infinity;
      for (const b of mainBases) {
        const d = distSq(r.x, r.y, b.x, b.y);
        if (d < minDist) minDist = d;
      }
      if (minDist <= 230 * 230) {
        candidates.push({ r, d: minDist });
      }
    }
    candidates.sort((a, b) => a.d - b.d);

    for (const { r } of candidates) {
      const check = this.world.canPlaceBuilding(this.team, gasBuildingId, r.tileX, r.tileY);
      if (check?.ok) {
        const res = this._applyCmd({
          type: 'build_structure',
          buildingTypeId: gasBuildingId,
          tileX: r.tileX,
          tileY: r.tileY,
        });
        if (res?.ok) return true;
      }
    }
    return false;
  }

  _tryBuildNearHome(factionId, buildingTypeId, completedTypes) {
    const home = this._getHomeAnchor();
    return this._tryBuildNearPoint(factionId, buildingTypeId, home.x, home.y, 12, completedTypes);
  }

  _tryBuildNearFront(factionId, buildingTypeId, completedTypes) {
    const home = this._getHomeAnchor();
    const staging = this._getStagingPoint();
    const fx = home.x * 0.45 + staging.x * 0.55;
    const fy = home.y * 0.45 + staging.y * 0.55;
    return this._tryBuildNearPoint(factionId, buildingTypeId, fx, fy, 10, completedTypes);
  }

  _tryBuildForwardWarpShrine(factionId, buildingTypeId, completedTypes) {
    const staging = this._getStagingPoint();
    const wt = this.world.watchtower || { x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.5 };
    const fx = staging.x * 0.75 + wt.x * 0.25;
    const fy = staging.y * 0.75 + wt.y * 0.25;
    return this._tryBuildNearPoint(factionId, buildingTypeId, fx, fy, 8, completedTypes);
  }

  _tryBuildNearPoint(factionId, buildingTypeId, wx, wy, maxRadius, completedTypes) {
    const anchorTx = Math.floor(wx / TILE_SIZE);
    const anchorTy = Math.floor(wy / TILE_SIZE);
    return this._searchAndPlace(factionId, buildingTypeId, anchorTx, anchorTy, maxRadius, completedTypes);
  }

  _tryBuildGoldExpansion(factionId, mainBaseId, existingBases, completedTypes) {
    const teamState = this._getTeamState();
    const def = getBuildingDef(factionId, mainBaseId);
    if (!def || !teamState || teamState.minerals < def.mineralCost) return false;

    const hints = this.world.map?.expansionHints || [];
    if (hints.length === 0) return false;

    const home = this._getHomeAnchor();
    const sortedHints = [...hints].sort((a, b) => {
      const ax = a.x ?? (a.tileX + 1.5) * TILE_SIZE;
      const ay = a.y ?? (a.tileY + 1.5) * TILE_SIZE;
      const bx = b.x ?? (b.tileX + 1.5) * TILE_SIZE;
      const by = b.y ?? (b.tileY + 1.5) * TILE_SIZE;
      return distSq(ax, ay, home.x, home.y) - distSq(bx, by, home.x, home.y);
    });

    for (const hint of sortedHints) {
      const hx = hint.x ?? (hint.tileX + 1.5) * TILE_SIZE;
      const hy = hint.y ?? (hint.tileY + 1.5) * TILE_SIZE;
      // Don't try to expand on the enemy half of the map
      if (this._isInEnemyHalf(hx, hy)) continue;
      const alreadyOwned = existingBases.some((b) => distSq(b.x, b.y, hx, hy) < 120 * 120);
      if (alreadyOwned) continue;

      if (this._searchAndPlace(factionId, mainBaseId, hint.tileX, hint.tileY, 4, completedTypes)) {
        return true;
      }
    }
    return false;
  }

  _searchAndPlace(factionId, buildingTypeId, centerTx, centerTy, maxRadius, completedTypes) {
    const teamState = this._getTeamState();
    const def = getBuildingDef(factionId, buildingTypeId);
    if (!def || !teamState) return false;
    if (teamState.minerals < def.mineralCost || teamState.gas < (def.gasCost || 0)) {
      return false;
    }
    if (def.requires && !def.requires.every((req) => completedTypes.has(req))) {
      return false;
    }

    const w = def.tileW || 2;
    const h = def.tileH || 2;
    const now = this.world.time || 0;
    const failKey = `${buildingTypeId}:${centerTx}:${centerTy}`;
    const blockedUntil = this._placeFailUntil.get(failKey);
    if (blockedUntil != null && now < blockedUntil) {
      return false;
    }

    for (let r = 0; r <= maxRadius; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const tx = centerTx + dx;
          const ty = centerTy + dy;
          if (tx < 0 || ty < 0 || tx + w > GRID_COLS || ty + h > GRID_ROWS) continue;
          const check = this.world.canPlaceBuilding(this.team, buildingTypeId, tx, ty);
          if (check?.ok) {
            const res = this._applyCmd({
              type: 'build_structure',
              buildingTypeId,
              tileX: tx,
              tileY: ty,
            });
            if (res?.ok) {
              this._placeFailUntil.delete(failKey);
              return true;
            }
          }
        }
      }
    }
    this._placeFailUntil.set(failKey, now + 2.5);
    return false;
  }

  _findNearestResource(x, y, kinds, maxDist = Infinity) {
    let best = null;
    let bestD = maxDist * maxDist;
    for (const r of this.world.resources || []) {
      if (!r || r.amount <= 0) continue;
      if (kinds && !kinds.includes(r.kind)) continue;
      const d = distSq(x, y, r.x, r.y);
      if (d < bestD) {
        bestD = d;
        best = r;
      }
    }
    return best;
  }

  // ==================== SCOUTING ====================

  _dispatchEarlyScout(ownUnits, matchTime) {
    const basicCombat = ownUnits.filter(
      (u) => u.typeId === 'bugling' || u.typeId === 'marine' || u.typeId === 'acolyte'
    );
    // Keep at least 1 defender home if we only have 1 combat unit — scout with a worker instead!
    let scout = basicCombat.length >= 2 ? basicCombat[0] : null;
    if (!scout) {
      scout = ownUnits.find((u) => u.isWorker && !u.isMule);
    }
    if (!scout) {
      scout = basicCombat[0] || null;
    }
    if (!scout) return;

    this._scoutDispatched = true;
    this._scoutUnitId = scout.id;
    this._scoutStage = 0;
    this._lastRescoutTime = matchTime;
    this._scoutTarget = this._getEnemyStartAnchor();

    const wt = this.world.watchtower || { x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.5 };
    this._applyCmd({
      type: 'command_units',
      unitIds: [scout.id],
      order: { type: ORDER_TYPES.MOVE, x: wt.x, y: wt.y },
    });
  }

  _dispatchRescout(ownUnits, matchTime) {
    const combatUnits = ownUnits.filter((u) => !u.isWorker && !this._harassUnitIds.has(u.id));
    if (combatUnits.length < 4) return;

    // Only send a spare fast unit (never pull workers or deplete a tiny army for mid-game rescouts)
    const scout = combatUnits.find(
      (u) =>
        u.typeId === 'bugling' ||
        u.typeId === 'wraith' ||
        u.typeId === 'mutalisk' ||
        u.typeId === 'skymonk' ||
        u.typeId === 'marine' ||
        u.typeId === 'acolyte'
    );
    if (!scout) return;

    // Pick an unscouted enemy expansion hint or enemy main base
    const hints = (this.world.map?.expansionHints || []).filter((h) => {
      const hx = h.x ?? (h.tileX + 1.5) * TILE_SIZE;
      const hy = h.y ?? (h.tileY + 1.5) * TILE_SIZE;
      return this._isInEnemyHalf(hx, hy) && !this.world.isWorldVisibleToTeam(this.team, hx, hy);
    });
    const target =
      hints.length > 0
        ? {
            x: hints[0].x ?? (hints[0].tileX + 1.5) * TILE_SIZE,
            y: hints[0].y ?? (hints[0].tileY + 1.5) * TILE_SIZE,
          }
        : this._getEnemyStartAnchor();

    this._scoutUnitId = scout.id;
    this._scoutStage = 1;
    this._scoutTarget = target;
    this._lastRescoutTime = matchTime;
    this._applyCmd({
      type: 'command_units',
      unitIds: [scout.id],
      order: { type: ORDER_TYPES.MOVE, x: target.x, y: target.y },
    });
  }

  _updateScout(ownUnits) {
    if (!this._scoutUnitId) return;
    const scout = ownUnits.find((u) => u.id === this._scoutUnitId);
    if (!scout) {
      this._scoutUnitId = null;
      return;
    }

    const wt = this.world.watchtower || { x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.5 };
    const finalTarget = this._scoutTarget || this._getEnemyStartAnchor();

    if (this._scoutStage === 0 && distSq(scout.x, scout.y, wt.x, wt.y) < 55 * 55) {
      this._scoutStage = 1;
      this._applyCmd({
        type: 'command_units',
        unitIds: [scout.id],
        order: { type: ORDER_TYPES.MOVE, x: finalTarget.x, y: finalTarget.y },
      });
    } else if (
      this._scoutStage === 1 &&
      distSq(scout.x, scout.y, finalTarget.x, finalTarget.y) < 95 * 95
    ) {
      this._scoutStage = 2;
      if (scout.isWorker) {
        const home = this._getHomeAnchor();
        const min = this._findNearestResource(home.x, home.y, ['mineral', 'gold_mineral']);
        if (min) {
          this._applyCmd({
            type: 'command_units',
            unitIds: [scout.id],
            order: { type: ORDER_TYPES.HARVEST, targetResourceId: min.id, x: min.x, y: min.y },
          });
        }
      } else {
        const st = this._getStagingPoint();
        this._applyCmd({
          type: 'command_units',
          unitIds: [scout.id],
          order: { type: ORDER_TYPES.MOVE, x: st.x, y: st.y },
        });
      }
      this._scoutUnitId = null;
    }
  }

  // ==================== TACTICAL STATE MACHINE & MICRO ====================

  _runTacticalAndMicro() {
    const factionId = this._getFactionId();
    const teamState = this._getTeamState();
    const ownEntities = this._getOwnEntities();
    const ownBuildings = ownEntities.filter((e) => e.kind === ENTITY_KINDS.BUILDING);
    const ownUnits = ownEntities.filter((e) => e.kind === ENTITY_KINDS.UNIT);
    const visibleEnemies = this._getVisibleEnemies();
    const matchTime = this.world.time || 0;

    this._updateIntel(visibleEnemies, ownBuildings, ownUnits, matchTime);
    this._updateScout(ownUnits);

    const allCombatUnits = ownUnits.filter((u) => u.id !== this._scoutUnitId && !u.isWorker);

    // 1. Prune dead harass units & run split Flank Harass squad if enabled
    this._manageHarassSquad(allCombatUnits, visibleEnemies, matchTime);
    const mainArmy = allCombatUnits.filter((u) => !this._harassUnitIds.has(u.id));
    const mainSupply = this._totalSupply(mainArmy);

    // 2. Assess immediate threats to own buildings / workers
    const { threatEnemy, threatSupply } = this._assessHomeThreat(
      visibleEnemies,
      ownBuildings,
      ownUnits
    );

    const isOvertime =
      this.world.phase === MATCH_PHASE.OVERTIME ||
      this.world.phase === MATCH_PHASE.TIEBREAKER;
    const isTiebreaker = this.world.phase === MATCH_PHASE.TIEBREAKER;

    const pushSupplyThreshold = this._computePushSupplyThreshold(matchTime, isOvertime);
    const effectiveCooldown =
      (this.preset.attackCooldown || 14) *
      (this.persMod.attackCooldownMult || 1.0) *
      (isOvertime ? 0.55 : 1.0);

    // 3. Tactical State Machine
    if (threatEnemy && mainArmy.length > 0) {
      // Proportional defense: if we are mid-push in enemy half and the threat at home is small,
      // only peel off nearby/home defenders so we don't abort a winning attack over 1 scout!
      const isActivePush = this.posture === 'PUSH' || this.posture === 'COUNTER_ATTACK';
      const homeDefenders = mainArmy.filter((u) => !this._isInEnemyHalf(u.x, u.y));
      const homeDefSupply = this._totalSupply(homeDefenders);

      const defendMoved =
        !this._lastDefendPos ||
        distSq(this._lastDefendPos.x, this._lastDefendPos.y, threatEnemy.x, threatEnemy.y) > 36 * 36;
      const shouldRefreshDefend =
        defendMoved || matchTime - this._lastDefendOrderAt >= 0.85;

      if (isActivePush && threatSupply <= 4 && homeDefSupply >= Math.max(2, threatSupply * 1.25)) {
        const idleHome = homeDefenders.filter((u) => !u.order || u.order === ORDER_TYPES.IDLE);
        if (shouldRefreshDefend || idleHome.length > 0) {
          this._lastDefendOrderAt = matchTime;
          this._lastDefendPos = { x: threatEnemy.x, y: threatEnemy.y };
          const toSend = shouldRefreshDefend ? homeDefenders : idleHome;
          this._applyCmd({
            type: 'command_units',
            unitIds: toSend.map((u) => u.id),
            order: { type: ORDER_TYPES.ATTACK_MOVE, x: threatEnemy.x, y: threatEnemy.y },
          });
        }
        this._updateActivePush(mainArmy.filter((u) => this._isInEnemyHalf(u.x, u.y)), visibleEnemies, matchTime, isOvertime);
      } else {
        const enteringDefend = this.posture !== 'DEFEND';
        this._setPosture('DEFEND', matchTime);
        this._defendPeakThreatSupply = Math.max(this._defendPeakThreatSupply, threatSupply);
        const idleArmy = mainArmy.filter((u) => !u.order || u.order === ORDER_TYPES.IDLE);
        if (enteringDefend || shouldRefreshDefend || idleArmy.length > 0) {
          this._lastDefendOrderAt = matchTime;
          this._lastDefendPos = { x: threatEnemy.x, y: threatEnemy.y };
          const toSend = enteringDefend || shouldRefreshDefend ? mainArmy : idleArmy;
          this._applyCmd({
            type: 'command_units',
            unitIds: toSend.map((u) => u.id),
            order: { type: ORDER_TYPES.ATTACK_MOVE, x: threatEnemy.x, y: threatEnemy.y },
          });
        }
      }
    } else if (mainArmy.length > 0) {
      // Transition out of DEFEND: check for reactive COUNTER_ATTACK!
      if (this.posture === 'DEFEND') {
        const repelledRealAttack = this._defendPeakThreatSupply >= 3;
        this._defendPeakThreatSupply = 0;

        if (
          this.preset.allowCounterAttack &&
          repelledRealAttack &&
          mainSupply >= Math.max(6, pushSupplyThreshold * 0.6) &&
          matchTime - this._lastPushEndTime >= 6
        ) {
          this._launchPush(mainArmy, visibleEnemies, matchTime, isTiebreaker, 'COUNTER_ATTACK');
        } else {
          this._setPosture('STAGE', matchTime);
        }
      }

      if (this.posture === 'PUSH' || this.posture === 'COUNTER_ATTACK') {
        this._updateActivePush(mainArmy, visibleEnemies, matchTime, isOvertime);
      } else if (this.posture === 'RETREAT') {
        this._updateRetreat(mainArmy, ownBuildings, matchTime);
      } else {
        // STAGE or CONTEST_MID: check if ready for a real committed push
        const minPushTime = this._getEffectiveMinPushTime(ownUnits, ownBuildings, isOvertime);
        const cooldownReady =
          matchTime - this._lastPushEndTime >= effectiveCooldown &&
          matchTime - this._lastAttackOrderTime >= effectiveCooldown;

        const reactive = this._getReactiveNeeds();
        const hasSiegeBreaker = mainArmy.some(
          (u) =>
            u.typeId === 'tank' ||
            u.typeId === 'roach' ||
            u.typeId === 'sage' ||
            u.typeId === 'battlecruiser' ||
            u.typeId === 'ultralisk' ||
            u.typeId === 'avatar'
        );
        const waitForSiegeBreaker =
          reactive.needSiegeBreaker &&
          !isOvertime &&
          this.preset.allowTier2 &&
          matchTime < 165 &&
          !hasSiegeBreaker;

        if (
          matchTime >= minPushTime &&
          mainSupply >= pushSupplyThreshold &&
          cooldownReady &&
          !waitForSiegeBreaker
        ) {
          this._launchPush(mainArmy, visibleEnemies, matchTime, isTiebreaker, 'PUSH');
        } else {
          this._runMidMapOrStaging(mainArmy, mainSupply, visibleEnemies, ownBuildings, matchTime);
        }
      }
    }

    // 4. Lotus Forward Warp-In Rally Management
    if (
      factionId === 'lotus' &&
      (this.preset.allowForwardWarp ||
        (this.factionSignature === 'lotus_warp' && this.preset.useAbilities)) &&
      matchTime - this._lastRallyUpdate >= 4
    ) {
      this._updateLotusWarpRally(ownBuildings, matchTime);
    }

    // 5. Unit Micro Abilities, Focus Fire, Injured-Unit Kiting & Commander Powers
    if (this.preset.useAbilities) {
      this._useUnitAbilities(allCombatUnits, visibleEnemies, teamState);
      if (this.preset.allowFocusFire && this.posture !== 'RETREAT') {
        this._focusFireMicro(mainArmy, visibleEnemies);
      }
      if (this.preset.allowKiteInjured) {
        this._microInjuredUnits(allCombatUnits, visibleEnemies);
      }
    }
    if (this.preset.useCommandAbilities) {
      this._useCommandAbilities(factionId, teamState, allCombatUnits, visibleEnemies, ownBuildings, matchTime);
    }
  }

  _assessHomeThreat(visibleEnemies, ownBuildings, ownUnits) {
    let threatEnemy = null;
    let minThreatDist = Infinity;
    let threatSupply = 0;
    const ownWorkers = ownUnits.filter((u) => u.isWorker && !u.isMule);

    for (const enemy of visibleEnemies) {
      let nearOwn = false;
      let closestD = Infinity;
      for (const b of ownBuildings) {
        const d = distSq(enemy.x, enemy.y, b.x, b.y);
        if (d < 235 * 235) {
          nearOwn = true;
          if (d < closestD) closestD = d;
        }
      }
      if (!nearOwn && enemy.kind === ENTITY_KINDS.UNIT) {
        for (const w of ownWorkers) {
          if (w.id === this._scoutUnitId || this._isInEnemyHalf(w.x, w.y)) continue;
          const d = distSq(enemy.x, enemy.y, w.x, w.y);
          if (d < 150 * 150) {
            nearOwn = true;
            if (d < closestD) closestD = d;
          }
        }
      }
      if (nearOwn) {
        if (enemy.kind === ENTITY_KINDS.UNIT && !enemy.isWorker) {
          threatSupply += this._unitSupply(enemy);
        }
        if (closestD < minThreatDist) {
          minThreatDist = closestD;
          threatEnemy = enemy;
        }
      }
    }
    return { threatEnemy, threatSupply };
  }

  _getEffectiveMinPushTime(ownUnits, ownBuildings, isOvertime) {
    if (isOvertime) return 0;
    const baseMin = this.persMod.earlyPushTime ?? 55;
    if (this.personality === 'tech') {
      const hasTechSpike = ownUnits.some(
        (u) =>
          u.typeId === 'wraith' ||
          u.typeId === 'battlecruiser' ||
          u.typeId === 'mutalisk' ||
          u.typeId === 'ultralisk' ||
          u.typeId === 'skymonk' ||
          u.typeId === 'avatar'
      );
      if (hasTechSpike) return Math.min(baseMin, 70);
    }
    if (this.personality === 'macro' || this.factionSignature === 'swarm_overrun') {
      const hasExpansion = ownBuildings.filter((b) => b.isMainBase && b.isConstructed).length >= 2;
      if (hasExpansion) return Math.min(baseMin, 70);
    }
    if (this.factionSignature === 'vanguard_siege') {
      const hasTank = ownUnits.some((u) => u.typeId === 'tank');
      if (hasTank) return Math.min(baseMin, 68);
    }
    return baseMin;
  }

  _computePushSupplyThreshold(matchTime, isOvertime) {
    const pers = this.persMod;
    let base;
    if (matchTime < 85) {
      base = pers.earlyPushSupply ?? 12;
    } else if (matchTime < 165) {
      base = pers.midPushSupply ?? 18;
    } else {
      base = pers.latePushSupply ?? 24;
    }

    let threshold = base * (this.preset.waveSupplyScale || 1.0);
    const react = this.preset.reactivity || 0;
    const intel = this._intel;

    if (react >= 0.5 && !isOvertime) {
      // Don't trickle into heavy enemy static defenses — build up a real siege push
      if (intel.enemyStaticDefenseCount >= 2) {
        threshold += 4;
      }
      // Respect known enemy army size (non-rushers wait to match enemy army rather than feeding)
      if (
        this.personality !== 'aggressive' &&
        intel.enemyArmySupply > threshold &&
        matchTime - intel.enemyArmySeenAt < 35
      ) {
        threshold = Math.min(threshold + 8, Math.ceil(intel.enemyArmySupply * 1.05));
      }
      // Punish exposed enemy Gold expansion slightly sooner!
      if (intel.enemyExpansionPos && this.personality !== 'turtle') {
        threshold = Math.max(6, threshold - 2);
      }
    }

    if (isOvertime) {
      threshold = Math.max(6, threshold * 0.65);
    }

    const minThresh = Math.min(5, Math.max(2, Math.floor((this.preset.maxArmySupply || 60) * 0.75)));
    const maxPossible = Math.max(minThresh, Math.floor((this.preset.maxArmySupply || 60) * 0.85));
    return clamp(Math.round(threshold), minThresh, maxPossible);
  }

  _launchPush(mainArmy, visibleEnemies, matchTime, isTiebreaker, postureName) {
    const target = this._pickAttackTarget(visibleEnemies);
    if (!target) return;

    const garrisonRatio = isTiebreaker ? 0 : (this.persMod.homeGarrisonRatio || 0);
    let attackers = mainArmy;
    if (garrisonRatio > 0 && mainArmy.length >= 4) {
      const home = this._getHomeAnchor();
      const sorted = [...mainArmy].sort(
        (a, b) => distSq(b.x, b.y, home.x, home.y) - distSq(a.x, a.y, home.x, home.y)
      );
      const keepCount = Math.max(1, Math.floor(sorted.length * garrisonRatio));
      attackers = sorted.slice(0, sorted.length - keepCount);
      const garrison = sorted.slice(sorted.length - keepCount);
      const stage = this._getStagingPoint();
      this._applyCmd({
        type: 'command_units',
        unitIds: garrison.map((u) => u.id),
        order: { type: ORDER_TYPES.ATTACK_MOVE, x: stage.x, y: stage.y },
      });
    }

    this._setPosture(postureName, matchTime);
    this._pushTarget = target;
    this._pushUnitIds = new Set(attackers.map((u) => u.id));
    this._pushCommittedSupply = this._totalSupply(attackers);
    this._lastAttackOrderTime = matchTime;
    this._waveCount++;

    this._applyCmd({
      type: 'command_units',
      unitIds: attackers.map((u) => u.id),
      order: { type: ORDER_TYPES.ATTACK_MOVE, x: target.x, y: target.y },
    });
  }

  _updateActivePush(attackingPool, visibleEnemies, matchTime, isOvertime) {
    if (attackingPool.length === 0) {
      this._pushUnitIds.clear();
      this._lastPushEndTime = matchTime;
      this._setPosture('STAGE', matchTime);
      return;
    }

    const poolById = new Map(attackingPool.map((u) => [u.id, u]));
    for (const id of Array.from(this._pushUnitIds)) {
      if (!poolById.has(id)) {
        this._pushUnitIds.delete(id);
      }
    }
    const committedSurvivors = Array.from(this._pushUnitIds)
      .map((id) => poolById.get(id))
      .filter(Boolean);
    const committedSupply = this._totalSupply(committedSurvivors);

    const pushAge = matchTime - this._postureEnteredAt;
    const forwardUnits = attackingPool.filter((u) => this._isInEnemyHalf(u.x, u.y));
    const forwardSupply = this._totalSupply(forwardUnits);

    // Check tactical RETREAT when the committed attacking wave is taking heavy losses or heavily outmatched
    if (this.preset.allowRetreat && !isOvertime && pushAge >= 4) {
      let localEnemySupply = 0;
      if (forwardUnits.length > 0) {
        const cx = forwardUnits.reduce((s, u) => s + u.x, 0) / forwardUnits.length;
        const cy = forwardUnits.reduce((s, u) => s + u.y, 0) / forwardUnits.length;
        for (const e of visibleEnemies) {
          if (distSq(e.x, e.y, cx, cy) <= 210 * 210) {
            if (e.kind === ENTITY_KINDS.UNIT && !e.isWorker) {
              localEnemySupply += this._unitSupply(e);
            } else if (e.kind === ENTITY_KINDS.BUILDING && e.isStaticDefense) {
              localEnemySupply += 3.5;
            }
          }
        }
      }

      const survivalRatio =
        this._pushCommittedSupply > 0 ? committedSupply / this._pushCommittedSupply : 1;
      const lossRatio = 1 - survivalRatio;
      const stillOpposed = localEnemySupply >= Math.max(2, forwardSupply * 0.75);
      const badlyLost =
        stillOpposed &&
        this._pushCommittedSupply >= 5 &&
        lossRatio >= (this.persMod.retreatLossRatio || 0.45);
      const heavilyOutmatched =
        forwardSupply >= 3 && localEnemySupply > forwardSupply * 1.4;

      if (badlyLost || heavilyOutmatched) {
        const retreatPt = this._getStagingPoint();
        const toRetreat = forwardUnits.length > 0 ? forwardUnits : committedSurvivors;
        if (toRetreat.length > 0) {
          this._applyCmd({
            type: 'command_units',
            unitIds: toRetreat.map((u) => u.id),
            order: { type: ORDER_TYPES.MOVE, x: retreatPt.x, y: retreatPt.y },
          });
        }
        this._pushUnitIds.clear();
        this._lastPushEndTime = matchTime;
        this._retreatUntil = matchTime + 8;
        this._setPosture('RETREAT', matchTime);
        return;
      }
    }

    // End push if committed wave is gone or stalled too long with nothing visible
    if (
      (this._pushUnitIds.size === 0 && pushAge >= 5) ||
      committedSupply < 3 ||
      (pushAge > 36 && visibleEnemies.length === 0)
    ) {
      this._pushUnitIds.clear();
      this._lastPushEndTime = matchTime;
      this._setPosture('STAGE', matchTime);
      return;
    }

    // Redirect idle wave units or refresh target gently every ~4.5s
    const activeWave = committedSurvivors.length > 0 ? committedSurvivors : attackingPool;
    const idleAttackers = activeWave.filter((u) => !u.order || u.order === ORDER_TYPES.IDLE);
    if (idleAttackers.length > 0 || matchTime - this._lastAttackOrderTime >= 4.5) {
      const nextTarget = this._pickAttackTarget(visibleEnemies);
      if (nextTarget) {
        this._pushTarget = nextTarget;
        this._lastAttackOrderTime = matchTime;
        const toCommand = idleAttackers.length > 0 ? idleAttackers : activeWave;
        this._applyCmd({
          type: 'command_units',
          unitIds: toCommand.map((u) => u.id),
          order: { type: ORDER_TYPES.ATTACK_MOVE, x: nextTarget.x, y: nextTarget.y },
        });
      }
    }
  }

  _updateRetreat(mainArmy, ownBuildings, matchTime) {
    const safePt = this._getPreferredStagingPoint(ownBuildings, 0);
    const stillInEnemyHalf = mainArmy.filter((u) => this._isInEnemyHalf(u.x, u.y));
    if (stillInEnemyHalf.length > 0) {
      const needRetreatCmd = stillInEnemyHalf.filter((u) => u.order !== ORDER_TYPES.MOVE);
      const periodicRefresh = matchTime - this._lastRetreatOrderAt >= 0.9;
      if (needRetreatCmd.length > 0 || periodicRefresh) {
        this._lastRetreatOrderAt = matchTime;
        const toSend = periodicRefresh ? stillInEnemyHalf : needRetreatCmd;
        if (toSend.length > 0) {
          this._applyCmd({
            type: 'command_units',
            unitIds: toSend.map((u) => u.id),
            order: { type: ORDER_TYPES.MOVE, x: safePt.x, y: safePt.y },
          });
        }
      }
    }
    if (matchTime >= this._retreatUntil || stillInEnemyHalf.length === 0) {
      this._setPosture('STAGE', matchTime);
    }
  }

  _runMidMapOrStaging(mainArmy, mainSupply, visibleEnemies, ownBuildings, matchTime) {
    const wt = this.world.watchtower;
    const wtPriority = this.persMod.watchtowerPriority ?? 0.8;

    // Rusher skips Watchtower before its first rush so it doesn't waste its opening wave!
    // Fortress holds its defensive shell until late-game!
    const allowWtByPersonality =
      this.personality === 'aggressive'
        ? this._waveCount > 0
        : this.personality === 'turtle'
          ? mainSupply >= 14 && matchTime >= 95
          : this.personality === 'tech'
            ? mainSupply >= 10 && matchTime >= 85
            : true;

    let wtEnemySupply = 0;
    if (wt) {
      for (const e of visibleEnemies) {
        if (e.kind === ENTITY_KINDS.UNIT && !e.isWorker && distSq(e.x, e.y, wt.x, wt.y) <= 175 * 175) {
          wtEnemySupply += this._unitSupply(e);
        }
      }
    }

    // Pull back from Watchtower if heavily outnumbered there instead of feeding!
    if (
      this.posture === 'CONTEST_MID' &&
      this.preset.allowRetreat &&
      wt &&
      wtEnemySupply > mainSupply * 1.25
    ) {
      const stagePt = this._getPreferredStagingPoint(ownBuildings, mainSupply);
      const nearWt = mainArmy.filter((u) => distSq(u.x, u.y, wt.x, wt.y) <= 175 * 175);
      if (nearWt.length > 0) {
        this._applyCmd({
          type: 'command_units',
          unitIds: nearWt.map((u) => u.id),
          order: { type: ORDER_TYPES.MOVE, x: stagePt.x, y: stagePt.y },
        });
      }
      this._lastWtContestTime = matchTime + 8;
      this._setPosture('STAGE', matchTime);
      return;
    }

    const shouldContestWt =
      this.preset.contestWatchtower &&
      allowWtByPersonality &&
      wt &&
      wt.ownerTeam !== this.team &&
      mainSupply >= 6 &&
      mainSupply >= wtEnemySupply * 0.9 &&
      matchTime - this._lastWtContestTime >= 10 &&
      (wtPriority >= 0.65 || matchTime >= 85);

    if (shouldContestWt) {
      this._setPosture('CONTEST_MID', matchTime);
      this._lastWtContestTime = matchTime;
      const squadFrac = wtPriority >= 0.85 ? 0.85 : 0.6;
      const count = Math.max(3, Math.ceil(mainArmy.length * squadFrac));
      const squad = mainArmy.slice(0, count);
      this._applyCmd({
        type: 'command_units',
        unitIds: squad.map((u) => u.id),
        order: { type: ORDER_TYPES.ATTACK_MOVE, x: wt.x, y: wt.y },
      });
      return;
    }

    this._setPosture('STAGE', matchTime);
    const stagePt = this._getPreferredStagingPoint(ownBuildings, mainSupply);
    const idleUnits = mainArmy.filter((u) => !u.order || u.order === ORDER_TYPES.IDLE);
    const farFromStage = idleUnits.filter(
      (u) => distSq(u.x, u.y, stagePt.x, stagePt.y) > 78 * 78
    );
    if (farFromStage.length > 0) {
      this._applyCmd({
        type: 'command_units',
        unitIds: farFromStage.map((u) => u.id),
        order: { type: ORDER_TYPES.ATTACK_MOVE, x: stagePt.x, y: stagePt.y },
      });
    }
  }

  _getPreferredStagingPoint(ownBuildings, mainSupply) {
    const wt = this.world.watchtower;
    const defaultStage = this._getStagingPoint();
    // Hold near Watchtower if we control it and have a solid force
    if (
      wt &&
      wt.ownerTeam === this.team &&
      (this.persMod.watchtowerPriority ?? 0.8) >= 0.75 &&
      mainSupply >= 7
    ) {
      return {
        x: wt.x,
        y: wt.y + (this.team === 1 ? -45 : 45),
      };
    }
    // If enemy holds Watchtower while we are still assembling a small force, rally slightly back
    // so newly spawned units don't auto-aggro 1-by-1 into the enemy Watchtower ball.
    if (wt && wt.ownerTeam === this.enemyTeam && mainSupply < 10) {
      return {
        x: defaultStage.x,
        y: clamp(defaultStage.y + (this.team === 0 ? 58 : -58), 90, WORLD_HEIGHT - 90),
      };
    }
    // Guard Gold Expansion if Macro/Fortress/Swarm Overrun owns one
    const expBase = this._getExpansionBase(ownBuildings);
    if (
      expBase &&
      (this.personality === 'macro' ||
        this.personality === 'turtle' ||
        this.factionSignature === 'swarm_overrun')
    ) {
      return {
        x: expBase.x * 0.55 + defaultStage.x * 0.45,
        y: expBase.y * 0.55 + defaultStage.y * 0.45,
      };
    }
    return defaultStage;
  }

  // ==================== FLANK HARASS SQUAD ====================

  _manageHarassSquad(allCombatUnits, visibleEnemies, matchTime) {
    const unitById = new Map(allCombatUnits.map((u) => [u.id, u]));
    for (const id of Array.from(this._harassUnitIds)) {
      if (!unitById.has(id)) {
        this._harassUnitIds.delete(id);
      }
    }

    if (!this.preset.allowFlankHarass) {
      this._harassUnitIds.clear();
      this._harassStage = 'idle';
      return;
    }

    // Abort harass if home is under major attack
    if (this.posture === 'DEFEND' && this._defendPeakThreatSupply >= 8) {
      this._harassUnitIds.clear();
      this._harassStage = 'idle';
      return;
    }

    const activeSquad = Array.from(this._harassUnitIds)
      .map((id) => unitById.get(id))
      .filter(Boolean);

    if (activeSquad.length === 0) {
      this._harassStage = 'idle';
      // Try forming a new air flank harass squad (Wraiths / Mutalisks / Sky Monks)
      const isAirSpecialist =
        this.personality === 'tech' ||
        this.factionSignature === 'swarm_overrun' ||
        this.factionSignature === 'lotus_warp';
      const cooldown = isAirSpecialist ? 18 : 28;
      if (matchTime - this._harassLastLaunchTime < cooldown) return;
      if ((this.persMod.airHarassBias || 0) < 0.35) return;

      const flyers = allCombatUnits.filter((u) => FAST_AIR_RAIDERS.has(u.typeId));
      const minFlyers = isAirSpecialist ? 2 : 3;
      if (flyers.length < minFlyers) return;

      const squadSize = Math.min(4, flyers.length);
      const picked = flyers.slice(0, squadSize);
      this._harassUnitIds = new Set(picked.map((u) => u.id));
      this._harassInitialCount = picked.length;
      this._harassStage = 'flank';
      this._harassSide = -this._harassSide;
      this._harassLastLaunchTime = matchTime;

      const enemyStart = this._getEnemyStartAnchor();
      this._harassTarget =
        this._intel.enemyWorkerPos ||
        this._intel.enemyExpansionPos || {
          x: enemyStart.x,
          y: clamp(enemyStart.y + (this.enemyTeam === 0 ? 55 : -55), 35, WORLD_HEIGHT - 35),
        };

      const flankX = this._harassSide > 0 ? WORLD_WIDTH - 42 : 42;
      const flankY = clamp(this._harassTarget.y, 60, WORLD_HEIGHT - 60);
      this._applyCmd({
        type: 'command_units',
        unitIds: picked.map((u) => u.id),
        order: { type: ORDER_TYPES.MOVE, x: flankX, y: flankY },
      });
      return;
    }

    // Evaluate active harass squad health & threats
    const avgHpFrac =
      activeSquad.reduce(
        (s, u) => s + ((u.hp + (u.shield || 0)) / Math.max(1, (u.maxHp || 100) + (u.maxShield || 0))),
        0
      ) / activeSquad.length;
    const lostTooMany = activeSquad.length < Math.max(1, Math.ceil(this._harassInitialCount * 0.55));
    const cx = activeSquad.reduce((s, u) => s + u.x, 0) / activeSquad.length;
    const cy = activeSquad.reduce((s, u) => s + u.y, 0) / activeSquad.length;

    let nearbyAntiAir = 0;
    for (const e of visibleEnemies) {
      if (distSq(e.x, e.y, cx, cy) <= 185 * 185) {
        if (e.attack?.canTargetAir) {
          nearbyAntiAir += e.kind === ENTITY_KINDS.BUILDING ? 3.5 : this._unitSupply(e);
        }
      }
    }

    if (
      this._harassStage !== 'retreat' &&
      (avgHpFrac < 0.48 || lostTooMany || nearbyAntiAir > this._totalSupply(activeSquad) * 1.35)
    ) {
      this._harassStage = 'retreat';
      const home = this._getHomeAnchor();
      this._applyCmd({
        type: 'command_units',
        unitIds: activeSquad.map((u) => u.id),
        order: { type: ORDER_TYPES.MOVE, x: home.x, y: home.y },
      });
      return;
    }

    if (this._harassStage === 'flank') {
      const flankX = this._harassSide > 0 ? WORLD_WIDTH - 42 : 42;
      const flankY = clamp((this._harassTarget || this._getEnemyStartAnchor()).y, 60, WORLD_HEIGHT - 60);
      if (distSq(cx, cy, flankX, flankY) < 95 * 95) {
        this._harassStage = 'raid';
        const raidTarget = this._intel.enemyWorkerPos || this._harassTarget || this._getEnemyStartAnchor();
        this._applyCmd({
          type: 'command_units',
          unitIds: activeSquad.map((u) => u.id),
          order: { type: ORDER_TYPES.ATTACK_MOVE, x: raidTarget.x, y: raidTarget.y },
        });
      }
    } else if (this._harassStage === 'raid') {
      // Focus visible workers if nearby
      const nearWorker = visibleEnemies.find(
        (e) => e.kind === ENTITY_KINDS.UNIT && e.isWorker && distSq(e.x, e.y, cx, cy) < 220 * 220
      );
      if (nearWorker) {
        this._applyCmd({
          type: 'command_units',
          unitIds: activeSquad.map((u) => u.id),
          order: { type: ORDER_TYPES.ATTACK_TARGET, targetId: nearWorker.id, x: nearWorker.x, y: nearWorker.y },
        });
      }
    } else if (this._harassStage === 'retreat') {
      const home = this._getHomeAnchor();
      if (!this._isInEnemyHalf(cx, cy) || distSq(cx, cy, home.x, home.y) < 160 * 160) {
        this._harassUnitIds.clear();
        this._harassStage = 'idle';
      }
    }
  }

  // ==================== TARGETING & WARP RALLY ====================

  _pickAttackTarget(visibleEnemies) {
    // 1. Prioritize an exposed enemy Gold expansion if spotted!
    if (this._intel.enemyExpansionPos && this.personality !== 'turtle') {
      const exp = this._intel.enemyExpansionPos;
      return { x: exp.x, y: exp.y };
    }

    const visibleBuildings = visibleEnemies.filter((e) => e.kind === ENTITY_KINDS.BUILDING);
    if (visibleBuildings.length > 0) {
      // Prefer main bases / production over random supply depots
      const priority =
        visibleBuildings.find((b) => b.isMainBase) ||
        visibleBuildings.find((b) => !b.isStaticDefense) ||
        visibleBuildings[0];
      return { x: priority.x, y: priority.y };
    }

    if (visibleEnemies.length > 0) {
      return { x: visibleEnemies[0].x, y: visibleEnemies[0].y };
    }

    const ghosts =
      typeof this.world.getGhostBuildingsForTeam === 'function'
        ? this.world.getGhostBuildingsForTeam(this.team)
        : [];
    if (ghosts && ghosts.length > 0) {
      return { x: ghosts[0].x, y: ghosts[0].y };
    }

    const enemyStart = this._getEnemyStartAnchor();
    if (!this.world.isWorldVisibleToTeam(this.team, enemyStart.x, enemyStart.y)) {
      return enemyStart;
    }

    const hints = this.world.map?.expansionHints || [];
    for (const h of hints) {
      const hx = h.x ?? (h.tileX + 1.5) * TILE_SIZE;
      const hy = h.y ?? (h.tileY + 1.5) * TILE_SIZE;
      if (!this.world.isWorldVisibleToTeam(this.team, hx, hy)) {
        return { x: hx, y: hy };
      }
    }

    const wt = this.world.watchtower;
    if (wt && wt.ownerTeam !== this.team) {
      return { x: wt.x, y: wt.y };
    }

    return enemyStart;
  }

  _updateLotusWarpRally(ownBuildings, matchTime) {
    const prodIds = ownBuildings
      .filter(
        (b) =>
          b.isConstructed &&
          (b.typeId === 'sanctum' || b.typeId === 'astralhall' || b.typeId === 'pagoda')
      )
      .map((b) => b.id);
    if (prodIds.length === 0) return;

    const warpAnchors = ownBuildings.filter((b) => b.isConstructed && b.isWarpAnchor);
    if (warpAnchors.length === 0) return;

    this._lastRallyUpdate = matchTime;
    const enemyStart = this._getEnemyStartAnchor();

    let rallyPt;
    if (this.posture === 'DEFEND') {
      rallyPt = this._getHomeAnchor();
    } else {
      // Pick warp anchor closest to enemyStart and offset slightly toward center within warpRadius
      let forward = warpAnchors[0];
      let bestD = distSq(forward.x, forward.y, enemyStart.x, enemyStart.y);
      for (let i = 1; i < warpAnchors.length; i++) {
        const d = distSq(warpAnchors[i].x, warpAnchors[i].y, enemyStart.x, enemyStart.y);
        if (d < bestD) {
          bestD = d;
          forward = warpAnchors[i];
        }
      }
      const dx = enemyStart.x - forward.x;
      const dy = enemyStart.y - forward.y;
      const len = Math.hypot(dx, dy) || 1;
      const offset = Math.min(75, (BALANCE.lotus.warpRadius || 130) * 0.6);
      rallyPt = {
        x: clamp(forward.x + (dx / len) * offset, 24, WORLD_WIDTH - 24),
        y: clamp(forward.y + (dy / len) * offset, 24, WORLD_HEIGHT - 24),
      };
    }

    this._applyCmd({
      type: 'set_rally',
      buildingIds: prodIds,
      x: rallyPt.x,
      y: rallyPt.y,
    });
  }

  // ==================== UNIT MICRO & COMMANDER POWERS ====================

  _useUnitAbilities(combatUnits, visibleEnemies, teamState) {
    const hasSiegeCal = teamState?.upgrades?.includes('siege_calibrators');
    const siegeMaxRange = hasSiegeCal ? 240 : 215;
    const home = this._getHomeAnchor();

    for (const u of combatUnits) {
      if ((u.abilityCooldown || 0) > 0) continue;

      if (u.typeId === 'marine') {
        if (u.hp > 25 && !u.stimTimer) {
          const hasEnemyNear = visibleEnemies.some(
            (e) => distSq(u.x, u.y, e.x, e.y) <= 145 * 145
          );
          if (hasEnemyNear) {
            this._applyCmd({
              type: 'unit_ability',
              unitIds: [u.id],
              abilityId: 'stimpack',
            });
          }
        }
      } else if (u.typeId === 'tank') {
        const nearestDistSq = this._nearestEnemyDistSq(u, visibleEnemies, true);
        const proactiveSiegeRange =
          this.factionSignature === 'vanguard_siege' &&
          (this.posture === 'CONTEST_MID' || this.posture === 'DEFEND')
            ? siegeMaxRange + 20
            : siegeMaxRange;
        if (
          !u.isSieged &&
          nearestDistSq <= proactiveSiegeRange * proactiveSiegeRange &&
          nearestDistSq >= 72 * 72
        ) {
          this._applyCmd({
            type: 'unit_ability',
            unitIds: [u.id],
            abilityId: 'siege_toggle',
          });
        } else if (
          u.isSieged &&
          (nearestDistSq > (proactiveSiegeRange + 25) * (proactiveSiegeRange + 25) ||
            (nearestDistSq < 52 * 52 && (this.preset.reactivity || 0) >= 0.8))
        ) {
          this._applyCmd({
            type: 'unit_ability',
            unitIds: [u.id],
            abilityId: 'siege_toggle',
          });
        }
      } else if (u.typeId === 'battlecruiser') {
        let bestTarget = null;
        let bestHp = 0;
        for (const e of visibleEnemies) {
          if (distSq(u.x, u.y, e.x, e.y) <= 210 * 210 && e.hp > bestHp) {
            bestHp = e.hp;
            bestTarget = e;
          }
        }
        if (bestTarget) {
          this._applyCmd({
            type: 'unit_ability',
            unitIds: [u.id],
            abilityId: 'yamato',
            target: { x: bestTarget.x, y: bestTarget.y },
          });
        }
      } else if (u.typeId === 'roach') {
        if (!u.isBurrowed && u.hp / (u.maxHp || 165) < 0.52) {
          this._applyCmd({
            type: 'unit_ability',
            unitIds: [u.id],
            abilityId: 'tunnel_regen',
          });
        }
      } else if (u.typeId === 'ultralisk') {
        const hasEnemyNear = visibleEnemies.some(
          (e) => distSq(u.x, u.y, e.x, e.y) <= 125 * 125
        );
        if (hasEnemyNear) {
          this._applyCmd({
            type: 'unit_ability',
            unitIds: [u.id],
            abilityId: 'frenzy_roar',
          });
        }
      } else if (u.typeId === 'acolyte') {
        const blinkRange = BALANCE.lotus.units.acolyte.ability.range;
        const shieldFrac = (u.shield || 0) / Math.max(1, u.maxShield || 65);
        const hpFrac = u.hp / Math.max(1, u.maxHp || 85);

        // Defensive blink back to recharge Chi Shields on Commander/GM (and Lotus Ascendant)!
        const allowDefBlink =
          (this.preset.reactivity || 0) >= 0.8 || this.factionSignature === 'lotus_warp';
        if (allowDefBlink && shieldFrac < 0.1 && hpFrac < 0.55) {
          const nearDanger = visibleEnemies.some((e) => distSq(u.x, u.y, e.x, e.y) <= 130 * 130);
          if (nearDanger) {
            const dx = home.x - u.x;
            const dy = home.y - u.y;
            const len = Math.hypot(dx, dy) || 1;
            this._applyCmd({
              type: 'unit_ability',
              unitIds: [u.id],
              abilityId: 'chi_blink',
              target: {
                x: clamp(u.x + (dx / len) * blinkRange, 20, WORLD_WIDTH - 20),
                y: clamp(u.y + (dy / len) * blinkRange, 20, WORLD_HEIGHT - 20),
              },
            });
            continue;
          }
        }

        // Offensive blink onto ranged/high-value ground targets during active engagements
        // (Never suicide-blink out of STAGE/RETREAT or dive solo into a heavily outnumbering enemy ball)
        if (
          shieldFrac >= 0.4 &&
          this.posture !== 'STAGE' &&
          this.posture !== 'RETREAT'
        ) {
          let bestTarget = null;
          let bestScore = Infinity;
          for (const e of visibleEnemies) {
            if (e.isFlying) continue;
            if (e.isWorker && this.posture !== 'PUSH' && this.posture !== 'COUNTER_ATTACK') continue;
            const d2 = distSq(u.x, u.y, e.x, e.y);
            if (d2 >= 55 * 55 && d2 <= blinkRange * blinkRange) {
              const highValBonus =
                e.typeId === 'tank' || e.typeId === 'sage' || e.typeId === 'hydralisk' || e.typeId === 'medic'
                  ? -4500
                  : 0;
              const score = d2 + highValBonus;
              if (score < bestScore) {
                bestScore = score;
                bestTarget = e;
              }
            }
          }
          if (bestTarget) {
            let nearbyAllies = 0;
            for (const ally of combatUnits) {
              if (distSq(ally.x, ally.y, u.x, u.y) <= 135 * 135) nearbyAllies++;
            }
            let nearbyEnemies = 0;
            for (const enemy of visibleEnemies) {
              if (
                enemy.kind === ENTITY_KINDS.UNIT &&
                !enemy.isWorker &&
                distSq(enemy.x, enemy.y, bestTarget.x, bestTarget.y) <= 115 * 115
              ) {
                nearbyEnemies++;
              }
            }
            if (nearbyEnemies <= Math.max(3, nearbyAllies * 2)) {
              this._applyCmd({
                type: 'unit_ability',
                unitIds: [u.id],
                abilityId: 'chi_blink',
                target: { x: bestTarget.x, y: bestTarget.y },
              });
            }
          }
        }
      } else if (u.typeId === 'avatar') {
        let bestTarget = null;
        let bestScore = 0;
        for (const e of visibleEnemies) {
          if (distSq(u.x, u.y, e.x, e.y) > 195 * 195) continue;
          let cluster = 0;
          for (const other of visibleEnemies) {
            if (distSq(e.x, e.y, other.x, other.y) <= 52 * 52) {
              cluster += other.kind === 'unit' ? 2 : 1;
            }
          }
          if (cluster > bestScore) {
            bestScore = cluster;
            bestTarget = e;
          }
        }
        if (bestTarget && bestScore >= 2) {
          this._applyCmd({
            type: 'unit_ability',
            unitIds: [u.id],
            abilityId: 'astral_storm',
            target: { x: bestTarget.x, y: bestTarget.y },
          });
        }
      }
    }
  }

  _focusFireMicro(combatUnits, visibleEnemies) {
    // High-skill focus fire: ranged squads snipe enemy Medics, Siege Tanks, Sages, or low-HP threats in range
    const enemyUnits = visibleEnemies.filter(
      (e) => e.kind === ENTITY_KINDS.UNIT && !e.isWorker
    );
    if (enemyUnits.length === 0 || combatUnits.length < 3) return;

    const ranged = combatUnits.filter(
      (u) => !u.isSieged && !u.isBurrowed && !u.isHealer && u.attack && u.attack.range >= 90
    );
    if (ranged.length < 3) return;

    // Find highest priority target already inside combat cluster range
    const cx = ranged.reduce((s, u) => s + u.x, 0) / ranged.length;
    const cy = ranged.reduce((s, u) => s + u.y, 0) / ranged.length;

    let bestTarget = null;
    let bestScore = -Infinity;
    for (const e of enemyUnits) {
      const d2 = distSq(e.x, e.y, cx, cy);
      if (d2 > 165 * 165) continue;
      let priority = 10;
      if (e.isHealer) priority = 45;
      else if (e.typeId === 'tank' || e.typeId === 'sage') priority = 35;
      else if (e.typeId === 'hydralisk' || e.typeId === 'channeler') priority = 25;
      else if (e.isFlying) priority = 22;
      const hpFrac = (e.hp + (e.shield || 0)) / Math.max(1, (e.maxHp || 100) + (e.maxShield || 0));
      const score = priority + (1 - hpFrac) * 28 - Math.sqrt(d2) * 0.08;
      if (score > bestScore) {
        bestScore = score;
        bestTarget = e;
      }
    }
    if (!bestTarget) return;

    const shooters = ranged.filter((u) => {
      const canHit = bestTarget.isFlying ? u.attack.canTargetAir : u.attack.canTargetGround;
      if (!canHit) return false;
      const effRange = (u.attack.range || 100) + 35;
      return distSq(u.x, u.y, bestTarget.x, bestTarget.y) <= effRange * effRange;
    });
    if (shooters.length >= 2) {
      this._applyCmd({
        type: 'command_units',
        unitIds: shooters.map((u) => u.id),
        order: {
          type: ORDER_TYPES.ATTACK_TARGET,
          targetId: bestTarget.id,
          x: bestTarget.x,
          y: bestTarget.y,
        },
      });
    }
  }

  _microInjuredUnits(combatUnits, visibleEnemies) {
    if (visibleEnemies.length === 0 || combatUnits.length < 4) return;
    const home = this._getHomeAnchor();
    for (const u of combatUnits) {
      // Only pull back high-value flying / shielded ranged units so melee/tanks keep dealing DPS!
      if (!u.isFlying && u.typeId !== 'sage') continue;
      const totalCur = u.hp + (u.shield || 0);
      const totalMax = (u.maxHp || 100) + (u.maxShield || 0);
      if (totalCur / Math.max(1, totalMax) >= 0.28) continue;

      const nearest = this._nearestEnemyDistSq(u, visibleEnemies, false);
      if (nearest <= 135 * 135) {
        const dx = home.x - u.x;
        const dy = home.y - u.y;
        const len = Math.hypot(dx, dy) || 1;
        this._applyCmd({
          type: 'command_units',
          unitIds: [u.id],
          order: {
            type: ORDER_TYPES.MOVE,
            x: clamp(u.x + (dx / len) * 65, 24, WORLD_WIDTH - 24),
            y: clamp(u.y + (dy / len) * 65, 24, WORLD_HEIGHT - 24),
          },
        });
      }
    }
  }

  _nearestEnemyDistSq(unit, visibleEnemies, groundOnly = false) {
    let best = Infinity;
    for (const e of visibleEnemies) {
      if (groundOnly && e.isFlying) continue;
      const d = distSq(unit.x, unit.y, e.x, e.y);
      if (d < best) best = d;
    }
    return best;
  }

  _useCommandAbilities(factionId, teamState, combatUnits, visibleEnemies, ownBuildings, matchTime) {
    const energy = teamState?.energy || 0;
    if (energy < 30) return;

    const cooldowns = teamState?.commandCooldowns || {};
    const scanInterval = 22 * (this.preset.commandAbilityCooldownMult || 1.0);

    if (factionId === 'vanguard') {
      // Prioritize M.U.L.E. Drop first so Radar Scan never starves Vanguard's economy!
      const muleCost = BALANCE.vanguard.commandAbilities.mule_drop.energyCost;
      if ((cooldowns.mule_drop || 0) <= 0 && energy >= muleCost) {
        const completedRefinery =
          (this.preset.reactivity || 0) >= 0.7 &&
          teamState.gas < 45 &&
          teamState.minerals > 175
            ? ownBuildings.find((b) => b.isGasExtractor && b.isConstructed)
            : null;
        if (completedRefinery) {
          const res = this._applyCmd({
            type: 'command_ability',
            abilityId: 'mule_drop',
            target: { x: completedRefinery.x, y: completedRefinery.y },
          });
          if (res?.ok) return;
        } else {
          const expBase = this._getExpansionBase(ownBuildings);
          const anchor = expBase ? { x: expBase.x, y: expBase.y } : this._getHomeAnchor();
          const mineral =
            this._findNearestResource(anchor.x, anchor.y, ['gold_mineral'], 200) ||
            this._findNearestResource(anchor.x, anchor.y, ['mineral', 'gold_mineral']);
          if (mineral) {
            const res = this._applyCmd({
              type: 'command_ability',
              abilityId: 'mule_drop',
              target: { x: mineral.x, y: mineral.y },
            });
            if (res?.ok) return;
          }
        }
      }

      if (
        (cooldowns.scanner_sweep || 0) <= 0 &&
        energy >= ((cooldowns.mule_drop || 0) > 2 ? 35 : 80) &&
        matchTime - this._lastScanTime >= scanInterval
      ) {
        const scanTarget = this._pickScanLocation(combatUnits, matchTime);
        if (scanTarget) {
          const res = this._applyCmd({
            type: 'command_ability',
            abilityId: 'scanner_sweep',
            target: scanTarget,
          });
          if (res?.ok) {
            this._lastScanTime = matchTime;
          }
        }
      }
    } else if (factionId === 'lotus') {
      if ((cooldowns.chrono_meditation || 0) <= 0 && energy >= 45) {
        const activeQueues = ownBuildings.filter(
          (b) => b.isConstructed && (b.queue?.length || 0) > 0
        ).length;
        if (activeQueues >= 1) {
          const res = this._applyCmd({
            type: 'command_ability',
            abilityId: 'chrono_meditation',
          });
          if (res?.ok) return;
        }
      }

      if (
        (cooldowns.third_eye || 0) <= 0 &&
        energy >= ((cooldowns.chrono_meditation || 0) > 2 ? 30 : 75) &&
        matchTime - this._lastScanTime >= scanInterval
      ) {
        const scanTarget = this._pickScanLocation(combatUnits, matchTime);
        if (scanTarget) {
          const res = this._applyCmd({
            type: 'command_ability',
            abilityId: 'third_eye',
            target: scanTarget,
          });
          if (res?.ok) {
            this._lastScanTime = matchTime;
          }
        }
      }
    } else {
      const engagedCount = combatUnits.filter((u) =>
        visibleEnemies.some((e) => distSq(u.x, u.y, e.x, e.y) <= 155 * 155)
      ).length;
      const frenzyMin = this.factionSignature === 'swarm_overrun' ? 3 : 4;
      if ((cooldowns.swarm_frenzy || 0) <= 0 && engagedCount >= frenzyMin && energy >= 55) {
        const res = this._applyCmd({
          type: 'command_ability',
          abilityId: 'swarm_frenzy',
        });
        if (res?.ok) return;
      }

      // Reserve energy for Swarm Frenzy when an army is active; scan freely if Frenzy is on CD or energy is high
      const needEnergyForFrenzy = combatUnits.length >= 4 && (cooldowns.swarm_frenzy || 0) <= 3;
      if (
        (cooldowns.watcher_spore || 0) <= 0 &&
        energy >= (needEnergyForFrenzy ? 85 : 30) &&
        matchTime - this._lastScanTime >= scanInterval
      ) {
        const scanTarget = this._pickScanLocation(combatUnits, matchTime);
        if (scanTarget) {
          const res = this._applyCmd({
            type: 'command_ability',
            abilityId: 'watcher_spore',
            target: scanTarget,
          });
          if (res?.ok) {
            this._lastScanTime = matchTime;
          }
        }
      }
    }
  }

  _pickScanLocation(combatUnits, matchTime) {
    const enemyStart = this._getEnemyStartAnchor();
    if (!this.world.isWorldVisibleToTeam(this.team, enemyStart.x, enemyStart.y)) {
      return enemyStart;
    }

    // Mid-game: scan enemy expansion hints to catch greedy expansions!
    if (matchTime >= 55) {
      const hints = this.world.map?.expansionHints || [];
      for (const h of hints) {
        const hx = h.x ?? (h.tileX + 1.5) * TILE_SIZE;
        const hy = h.y ?? (h.tileY + 1.5) * TILE_SIZE;
        if (this._isInEnemyHalf(hx, hy) && !this.world.isWorldVisibleToTeam(this.team, hx, hy)) {
          return { x: hx, y: hy };
        }
      }
    }

    const wt = this.world.watchtower;
    if (wt && !this.world.isWorldVisibleToTeam(this.team, wt.x, wt.y)) {
      return { x: wt.x, y: wt.y };
    }
    if (combatUnits.length > 0) {
      const lead = combatUnits[0];
      const dx = enemyStart.x - lead.x;
      const dy = enemyStart.y - lead.y;
      const len = Math.hypot(dx, dy) || 1;
      const sx = clamp(lead.x + (dx / len) * 140, 40, WORLD_WIDTH - 40);
      const sy = clamp(lead.y + (dy / len) * 140, 40, WORLD_HEIGHT - 40);
      if (!this.world.isWorldVisibleToTeam(this.team, sx, sy)) {
        return { x: sx, y: sy };
      }
    }
    return null;
  }
}
