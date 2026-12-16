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

const PERSONALITY_MODIFIERS = BALANCE.ai.personalities;

function distSq(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class AICommander {
  constructor(world, { team = 1, difficulty = 'veteran', personality = 'balanced' } = {}) {
    this.world = world;
    this.team = team === 1 ? 1 : 0;
    this.enemyTeam = 1 - this.team;
    this.difficulty = DIFFICULTY_PRESETS[difficulty] ? difficulty : 'veteran';
    this.personality = PERSONALITY_MODIFIERS[personality] ? personality : 'balanced';

    this.preset = DIFFICULTY_PRESETS[this.difficulty];
    this.persMod = PERSONALITY_MODIFIERS[this.personality];

    this._decisionTimer = 0.2;
    this._microTimer = 0.3;
    this._scoutDispatched = false;
    this._scoutUnitId = null;
    this._scoutStage = 0;
    this._waveCount = 0;
    this._lastAttackOrderTime = -999;
    this._lastScanTime = -999;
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

  _getTeamState() {
    return this.world.teams?.[this.team] || null;
  }

  _getFactionId() {
    const teamState = this._getTeamState();
    return teamState?.factionId || (this.team === 0 ? 'vanguard' : 'swarm');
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

  _getHomeAnchor() {
    const ownBases = this._getOwnEntities().filter(
      (e) => e.kind === ENTITY_KINDS.BUILDING && e.isMainBase
    );
    if (ownBases.length > 0) {
      return { x: ownBases[0].x, y: ownBases[0].y };
    }
    const hq = this.world.map?.startingHQs?.[this.team];
    if (hq) {
      return {
        x: (hq.tileX + hq.tileW / 2) * TILE_SIZE,
        y: (hq.tileY + hq.tileH / 2) * TILE_SIZE,
      };
    }
    return this.team === 0
      ? { x: WORLD_WIDTH * 0.5, y: 830 }
      : { x: WORLD_WIDTH * 0.5, y: 130 };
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

  _applyCmd(cmd) {
    if (typeof this.world.applyPlayerCommand === 'function') {
      return this.world.applyPlayerCommand(this.team, cmd);
    }
    return { ok: false };
  }

  _runMacroAndStrategy() {
    const teamState = this._getTeamState();
    if (!teamState) return;

    const factionId = this._getFactionId();
    const faction = getFaction(factionId);
    if (!faction) return;

    const ownEntities = this._getOwnEntities();
    const ownBuildings = ownEntities.filter((e) => e.kind === ENTITY_KINDS.BUILDING);
    const ownUnits = ownEntities.filter((e) => e.kind === ENTITY_KINDS.UNIT);
    const workers = ownUnits.filter((u) => u.isWorker && !u.isMule);

    const completedTypes = new Set(
      ownBuildings.filter((b) => b.isConstructed).map((b) => b.typeId)
    );
    const countOf = (typeId) => ownBuildings.filter((b) => b.typeId === typeId).length;
    const mainBases = ownBuildings.filter((b) => b.isMainBase);

    // 1. Keep non-scout workers harvesting if idle
    const idleWorkers = workers.filter(
      (w) => w.id !== this._scoutUnitId && (!w.order || w.order === ORDER_TYPES.IDLE)
    );
    if (idleWorkers.length > 0) {
      const home = this._getHomeAnchor();
      const nearestMineral = this._findNearestResource(home.x, home.y, [
        'mineral',
        'gold_mineral',
      ]);
      if (nearestMineral) {
        this._applyCmd({
          type: 'command_units',
          unitIds: idleWorkers.map((w) => w.id),
          order: {
            type: ORDER_TYPES.HARVEST,
            targetResourceId: nearestMineral.id,
            x: nearestMineral.x,
            y: nearestMineral.y,
          },
        });
      }
    }

    // 2. Proactive Supply (depot / biopod) when supplyCap - supplyUsed <= 3
    const supplyId = faction.supplyBuilding;
    const supplyDef = getBuildingDef(factionId, supplyId);
    const existingSupply = ownBuildings.filter((b) => b.typeId === supplyId).length;
    const pendingSupply = ownBuildings.filter(
      (b) => b.typeId === supplyId && !b.isConstructed
    ).length;
    const supplyRoom = (teamState.supplyCap || 0) - (teamState.supplyUsed || 0);
    if (
      supplyDef &&
      supplyRoom <= 3 &&
      pendingSupply === 0 &&
      (teamState.supplyCap || 0) < 120 &&
      teamState.minerals >= supplyDef.mineralCost
    ) {
      if (factionId === 'lotus' && existingSupply === 0) {
        if (!this._tryBuildNearHome(factionId, supplyId, completedTypes)) {
          this._tryBuildNearFront(factionId, supplyId, completedTypes);
        }
      } else if (!this._tryBuildNearFront(factionId, supplyId, completedTypes)) {
        this._tryBuildNearHome(factionId, supplyId, completedTypes);
      }
    }

    // 3. Train workers up to cap (7-10, +3 with expansion)
    const expandedBonus = mainBases.length > 1 ? 3 : 0;
    const targetWorkers = this.preset.workerCap + expandedBonus;
    if (workers.length < targetWorkers) {
      for (const hq of mainBases) {
        if (!hq.isConstructed) continue;
        if ((hq.queue?.length || 0) < 2 && teamState.minerals >= 50 && supplyRoom >= 1) {
          const res = this._applyCmd({
            type: 'train_unit',
            buildingId: hq.id,
            unitTypeId: faction.workerUnit,
          });
          if (res?.ok) break;
        }
      }
    }

    // 4. Tech, Production, Defense & Expansion
    this._manageBuildingsAndExpansion(
      factionId,
      faction,
      teamState,
      completedTypes,
      countOf,
      workers.length,
      mainBases
    );

    // 5. Upgrades
    this._manageUpgrades(factionId, teamState, ownBuildings);

    // 6. Army Production
    this._manageArmyProduction(factionId, teamState, ownBuildings, ownUnits, completedTypes);

    // 7. Early Scout (t = 20..26s)
    const matchTime = this.world.time || 0;
    if (!this._scoutDispatched && matchTime >= this.preset.scoutTime) {
      this._dispatchEarlyScout(ownUnits);
    }
  }

  _manageBuildingsAndExpansion(
    factionId,
    faction,
    teamState,
    completedTypes,
    countOf,
    workerCount,
    mainBases
  ) {
    const isVanguard = factionId === 'vanguard';
    const isLotus = factionId === 'lotus';
    const prod1 = isVanguard ? 'barracks' : isLotus ? 'sanctum' : 'pool';
    const tech = isVanguard ? 'techlab' : isLotus ? 'meditation' : 'evo';
    const prod2 = isVanguard ? 'factory' : isLotus ? 'astralhall' : 'warren';
    const prod2b = isVanguard || isLotus ? null : 'hydraden';
    const prod3 = isVanguard ? 'starport' : isLotus ? 'pagoda' : 'spire';
    const gasId = faction.gasBuilding;
    const defId = faction.defenseBuilding;

    // First Barracks / Spawning Pool
    if (countOf(prod1) === 0) {
      this._tryBuildNearHome(factionId, prod1, completedTypes);
      return;
    }

    // First Gas Extractor on nearby geyser
    if (countOf(gasId) === 0 && workerCount >= 5) {
      this._tryBuildGasExtractor(factionId, gasId, mainBases);
    }

    // TechLab / Evolution Chamber
    if (completedTypes.has(prod1) && countOf(tech) === 0) {
      this._tryBuildNearHome(factionId, tech, completedTypes);
    }

    // Second Gas Extractor
    if (
      countOf(gasId) < Math.min(2, Math.max(1, mainBases.length) * 2) &&
      (completedTypes.has(prod1) || countOf(prod2) > 0) &&
      (!isLotus || countOf(tech) > 0) &&
      workerCount >= 7
    ) {
      this._tryBuildGasExtractor(factionId, gasId, mainBases);
    }

    // Static defense near base edge / front
    const maxDef = Math.max(0, this.preset.maxDefenseStructures + this.persMod.defenseDelta);
    if (completedTypes.has(prod1) && countOf(defId) < maxDef && countOf(prod2) > 0) {
      this._tryBuildNearFront(factionId, defId, completedTypes);
    }

    // Factory / Roach Warren
    if (completedTypes.has(prod1) && countOf(prod2) === 0) {
      this._tryBuildNearHome(factionId, prod2, completedTypes);
    }

    // Hydralisk Den (Swarm)
    if (prod2b && completedTypes.has(prod2) && countOf(prod2b) === 0) {
      this._tryBuildNearHome(factionId, prod2b, completedTypes);
    }

    // Starport / Sky Pagoda / Spire
    const prod3Prereq = prod2b || prod2;
    if (completedTypes.has(prod3Prereq) && countOf(prod3) === 0) {
      this._tryBuildNearHome(factionId, prod3, completedTypes);
    }

    // Mid-game Gold Expansion (map.expansionHints)
    const matchTime = this.world.time || 0;
    const expansionTime = Math.max(45, this.preset.expansionTime + this.persMod.expansionOffset);
    if (mainBases.length < 2 && (matchTime >= expansionTime || teamState.minerals >= 380)) {
      this._tryBuildGoldExpansion(factionId, faction.startingBuilding, mainBases, completedTypes);
    }

    // Macro extra production if floating minerals
    if (teamState.minerals >= 260 && countOf(prod1) < 2) {
      this._tryBuildNearHome(factionId, prod1, completedTypes);
    } else if (
      teamState.minerals >= 300 &&
      teamState.gas >= 120 &&
      completedTypes.has(prod1) &&
      countOf(prod2) < 2
    ) {
      this._tryBuildNearHome(factionId, prod2, completedTypes);
    }
  }

  _manageUpgrades(factionId, teamState, ownBuildings) {
    const techId =
      factionId === 'vanguard' ? 'techlab' : factionId === 'lotus' ? 'meditation' : 'evo';
    const techBuildings = ownBuildings.filter(
      (b) => b.typeId === techId && b.isConstructed && (b.queue?.length || 0) === 0
    );
    if (techBuildings.length === 0) return;

    const upgrades =
      factionId === 'vanguard'
        ? ['gauss_weapons', 'combat_shields', 'siege_calibrators']
        : factionId === 'lotus'
          ? ['focused_chi', 'harmonic_barrier', 'astral_resonance']
          : ['razor_claws', 'acid_spines', 'carapace_armor'];

    const completedUpgrades = new Set(teamState.upgrades || []);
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
      if (res?.ok) break;
    }
  }

  _manageArmyProduction(factionId, teamState, ownBuildings, ownUnits, completedTypes) {
    const supplyRoom = (teamState.supplyCap || 0) - (teamState.supplyUsed || 0);
    if (supplyRoom <= 0) return;

    const unitCounts = new Map();
    for (const u of ownUnits) {
      unitCounts.set(u.typeId, (unitCounts.get(u.typeId) || 0) + 1);
    }

    const isVanguard = factionId === 'vanguard';
    const isLotus = factionId === 'lotus';
    const prodBuildings = ownBuildings.filter(
      (b) => b.isConstructed && (b.queue?.length || 0) < 2
    );

    for (const b of prodBuildings) {
      let chosenUnit = null;
      if (isVanguard) {
        if (b.typeId === 'starport') {
          const bcs = unitCounts.get('battlecruiser') || 0;
          const wraiths = unitCounts.get('wraith') || 0;
          if (teamState.minerals >= 240 && teamState.gas >= 160 && (bcs < 2 || wraiths >= 2)) {
            chosenUnit = 'battlecruiser';
          } else if (teamState.minerals >= 120 && teamState.gas >= 60) {
            chosenUnit = 'wraith';
          }
        } else if (b.typeId === 'factory') {
          if (teamState.minerals >= 135 && teamState.gas >= 85) {
            chosenUnit = 'tank';
          }
        } else if (b.typeId === 'barracks') {
          const marines = unitCounts.get('marine') || 0;
          const medics = unitCounts.get('medic') || 0;
          if (
            marines >= 3 &&
            medics < Math.max(1, Math.floor(marines / 4)) &&
            teamState.minerals >= 60 &&
            teamState.gas >= 25
          ) {
            chosenUnit = 'medic';
          } else if (teamState.minerals >= 50) {
            chosenUnit = 'marine';
          }
        }
      } else if (isLotus) {
        if (b.typeId === 'pagoda') {
          const avatars = unitCounts.get('avatar') || 0;
          const skymonks = unitCounts.get('skymonk') || 0;
          if (teamState.minerals >= 250 && teamState.gas >= 170 && (avatars < 2 || skymonks >= 2)) {
            chosenUnit = 'avatar';
          } else if (teamState.minerals >= 130 && teamState.gas >= 70) {
            chosenUnit = 'skymonk';
          }
        } else if (b.typeId === 'astralhall') {
          if (teamState.minerals >= 135 && teamState.gas >= 80) {
            chosenUnit = 'sage';
          }
        } else if (b.typeId === 'sanctum') {
          const acolytes = unitCounts.get('acolyte') || 0;
          const channelers = unitCounts.get('channeler') || 0;
          const hasTech = ownBuildings.some((ob) => ob.typeId === 'meditation' || ob.typeId === 'astralhall');
          if (
            acolytes >= 2 &&
            channelers < Math.max(1, Math.floor(acolytes * 0.9)) &&
            teamState.minerals >= 85 &&
            teamState.gas >= (hasTech ? 35 : 65)
          ) {
            chosenUnit = 'channeler';
          } else if (teamState.minerals >= (hasTech || acolytes < 3 ? 75 : 175)) {
            chosenUnit = 'acolyte';
          }
        }
      } else {
        if (b.typeId === 'spire') {
          const ultras = unitCounts.get('ultralisk') || 0;
          const mutas = unitCounts.get('mutalisk') || 0;
          if (teamState.minerals >= 230 && teamState.gas >= 150 && (ultras < 2 || mutas >= 3)) {
            chosenUnit = 'ultralisk';
          } else if (teamState.minerals >= 115 && teamState.gas >= 75) {
            chosenUnit = 'mutalisk';
          }
        } else if (b.typeId === 'hydraden') {
          const hydra = BALANCE.swarm.units.hydralisk;
          if (teamState.minerals >= hydra.mineralCost && teamState.gas >= hydra.gasCost) {
            chosenUnit = 'hydralisk';
          }
        } else if (b.typeId === 'warren') {
          if (teamState.minerals >= 85 && teamState.gas >= 30) {
            chosenUnit = 'roach';
          }
        } else if (b.typeId === 'pool') {
          if (
            teamState.minerals >= 50 &&
            (!completedTypes.has('warren') || teamState.minerals >= 150)
          ) {
            chosenUnit = 'bugling';
          }
        }
      }

      if (chosenUnit) {
        this._applyCmd({
          type: 'train_unit',
          buildingId: b.id,
          unitTypeId: chosenUnit,
        });
      }
    }
  }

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
    const anchorTx = Math.floor(home.x / TILE_SIZE);
    const anchorTy = Math.floor(home.y / TILE_SIZE);
    return this._searchAndPlace(factionId, buildingTypeId, anchorTx, anchorTy, 12, completedTypes);
  }

  _tryBuildNearFront(factionId, buildingTypeId, completedTypes) {
    const home = this._getHomeAnchor();
    const staging = this._getStagingPoint();
    const fx = home.x * 0.45 + staging.x * 0.55;
    const fy = home.y * 0.45 + staging.y * 0.55;
    const anchorTx = Math.floor(fx / TILE_SIZE);
    const anchorTy = Math.floor(fy / TILE_SIZE);
    return this._searchAndPlace(factionId, buildingTypeId, anchorTx, anchorTy, 10, completedTypes);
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

    for (let r = 0; r <= maxRadius; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const tx = clamp(centerTx + dx, 0, GRID_COLS - w);
          const ty = clamp(centerTy + dy, 0, GRID_ROWS - h);
          const check = this.world.canPlaceBuilding(this.team, buildingTypeId, tx, ty);
          if (check?.ok) {
            const res = this._applyCmd({
              type: 'build_structure',
              buildingTypeId,
              tileX: tx,
              tileY: ty,
            });
            if (res?.ok) return true;
          }
        }
      }
    }
    return false;
  }

  _findNearestResource(x, y, kinds) {
    let best = null;
    let bestD = Infinity;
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

  _dispatchEarlyScout(ownUnits) {
    let scout = ownUnits.find(
      (u) => u.typeId === 'bugling' || u.typeId === 'marine' || u.typeId === 'acolyte'
    );
    if (!scout) {
      scout = ownUnits.find((u) => u.isWorker && !u.isMule);
    }
    if (!scout) return;

    this._scoutDispatched = true;
    this._scoutUnitId = scout.id;
    this._scoutStage = 0;

    const wt = this.world.watchtower || { x: WORLD_WIDTH * 0.5, y: WORLD_HEIGHT * 0.5 };
    this._applyCmd({
      type: 'command_units',
      unitIds: [scout.id],
      order: { type: ORDER_TYPES.MOVE, x: wt.x, y: wt.y },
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
    const enemyBase = this._getEnemyStartAnchor();

    if (this._scoutStage === 0 && distSq(scout.x, scout.y, wt.x, wt.y) < 55 * 55) {
      this._scoutStage = 1;
      this._applyCmd({
        type: 'command_units',
        unitIds: [scout.id],
        order: { type: ORDER_TYPES.MOVE, x: enemyBase.x, y: enemyBase.y },
      });
    } else if (
      this._scoutStage === 1 &&
      distSq(scout.x, scout.y, enemyBase.x, enemyBase.y) < 90 * 90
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
          order: { type: ORDER_TYPES.ATTACK_MOVE, x: st.x, y: st.y },
        });
      }
      this._scoutUnitId = null;
    }
  }

  _runTacticalAndMicro() {
    const factionId = this._getFactionId();
    const teamState = this._getTeamState();
    const ownEntities = this._getOwnEntities();
    const ownBuildings = ownEntities.filter((e) => e.kind === ENTITY_KINDS.BUILDING);
    const ownUnits = ownEntities.filter((e) => e.kind === ENTITY_KINDS.UNIT);
    const visibleEnemies = this._getVisibleEnemies();

    this._updateScout(ownUnits);

    const combatUnits = ownUnits.filter((u) => u.id !== this._scoutUnitId && !u.isWorker);

    // 1. Defend home base / expansions if visible enemies approach
    let threatEnemy = null;
    let minThreatDist = Infinity;
    for (const enemy of visibleEnemies) {
      for (const b of ownBuildings) {
        const d = distSq(enemy.x, enemy.y, b.x, b.y);
        if (d < 220 * 220 && d < minThreatDist) {
          minThreatDist = d;
          threatEnemy = enemy;
        }
      }
    }

    const matchTime = this.world.time || 0;
    const isOvertime =
      this.world.phase === MATCH_PHASE.OVERTIME ||
      this.world.phase === MATCH_PHASE.TIEBREAKER;

    if (threatEnemy && combatUnits.length > 0) {
      this._applyCmd({
        type: 'command_units',
        unitIds: combatUnits.map((u) => u.id),
        order: {
          type: ORDER_TYPES.ATTACK_MOVE,
          x: threatEnemy.x,
          y: threatEnemy.y,
        },
      });
    } else if (combatUnits.length > 0) {
      const baseWave = Math.max(3, this.preset.waveSize + this.persMod.waveDelta);
      const waveThreshold = isOvertime ? Math.max(3, baseWave - 2) : baseWave;

      const idleUnits = combatUnits.filter((u) => !u.order || u.order === ORDER_TYPES.IDLE);

      // Contest watchtower early with a small squad
      const wt = this.world.watchtower;
      if (
        wt &&
        wt.ownerTeam !== this.team &&
        combatUnits.length >= 3 &&
        idleUnits.length >= 2 &&
        matchTime - this._lastAttackOrderTime > 8
      ) {
        const squad = idleUnits.slice(0, 3);
        this._applyCmd({
          type: 'command_units',
          unitIds: squad.map((u) => u.id),
          order: { type: ORDER_TYPES.ATTACK_MOVE, x: wt.x, y: wt.y },
        });
      }

      // Launch attack wave when enough combat units are ready
      if (combatUnits.length >= waveThreshold && matchTime - this._lastAttackOrderTime >= 6) {
        const target = this._pickAttackTarget(visibleEnemies);
        if (target) {
          this._lastAttackOrderTime = matchTime;
          this._waveCount++;
          const attackers =
            this.personality === 'turtle' && combatUnits.length > 4
              ? combatUnits.slice(0, combatUnits.length - 1)
              : combatUnits;
          this._applyCmd({
            type: 'command_units',
            unitIds: attackers.map((u) => u.id),
            order: {
              type: ORDER_TYPES.ATTACK_MOVE,
              x: target.x,
              y: target.y,
            },
          });
        }
      } else if (idleUnits.length > 0) {
        // Stage idle units at stagingPoints[team]
        const st = this._getStagingPoint();
        const farFromStage = idleUnits.filter(
          (u) => distSq(u.x, u.y, st.x, st.y) > 75 * 75
        );
        if (farFromStage.length > 0) {
          this._applyCmd({
            type: 'command_units',
            unitIds: farFromStage.map((u) => u.id),
            order: { type: ORDER_TYPES.ATTACK_MOVE, x: st.x, y: st.y },
          });
        }
      }
    }

    // 2. Unit Micro Abilities & Commander Powers
    if (this.preset.useAbilities) {
      this._useUnitAbilities(combatUnits, visibleEnemies, teamState);
      this._useCommandAbilities(factionId, teamState, combatUnits, visibleEnemies, matchTime);
    }
  }

  _pickAttackTarget(visibleEnemies) {
    const visibleBuildings = visibleEnemies.filter((e) => e.kind === ENTITY_KINDS.BUILDING);
    if (visibleBuildings.length > 0) {
      return { x: visibleBuildings[0].x, y: visibleBuildings[0].y };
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

  _useUnitAbilities(combatUnits, visibleEnemies, teamState) {
    const hasSiegeCal = teamState?.upgrades?.includes('siege_calibrators');
    const siegeMaxRange = hasSiegeCal ? 240 : 215;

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
        if (
          !u.isSieged &&
          nearestDistSq <= siegeMaxRange * siegeMaxRange &&
          nearestDistSq >= 75 * 75
        ) {
          this._applyCmd({
            type: 'unit_ability',
            unitIds: [u.id],
            abilityId: 'siege_toggle',
          });
        } else if (u.isSieged && nearestDistSq > (siegeMaxRange + 25) * (siegeMaxRange + 25)) {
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
        if (!u.isBurrowed && u.hp / (u.maxHp || 155) < 0.55) {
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
        if ((u.shield || 0) >= (u.maxShield || 60) * 0.4) {
          const blinkRange = BALANCE.lotus.units.acolyte.ability.range;
          let bestTarget = null;
          let bestDist = Infinity;
          for (const e of visibleEnemies) {
            if (e.isFlying) continue;
            const d2 = distSq(u.x, u.y, e.x, e.y);
            if (d2 >= 55 * 55 && d2 <= blinkRange * blinkRange && d2 < bestDist) {
              bestDist = d2;
              bestTarget = e;
            }
          }
          if (bestTarget) {
            this._applyCmd({
              type: 'unit_ability',
              unitIds: [u.id],
              abilityId: 'chi_blink',
              target: { x: bestTarget.x, y: bestTarget.y },
            });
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

  _nearestEnemyDistSq(unit, visibleEnemies, groundOnly = false) {
    let best = Infinity;
    for (const e of visibleEnemies) {
      if (groundOnly && e.isFlying) continue;
      const d = distSq(unit.x, unit.y, e.x, e.y);
      if (d < best) best = d;
    }
    return best;
  }

  _useCommandAbilities(factionId, teamState, combatUnits, visibleEnemies, matchTime) {
    const energy = teamState?.energy || 0;
    if (energy < 30) return;

    const cooldowns = teamState?.commandCooldowns || {};

    if (factionId === 'vanguard') {
      if ((cooldowns.scanner_sweep || 0) <= 0 && energy >= 35 && matchTime - this._lastScanTime >= 12) {
        const scanTarget = this._pickScanLocation(combatUnits);
        if (scanTarget) {
          const res = this._applyCmd({
            type: 'command_ability',
            abilityId: 'scanner_sweep',
            target: scanTarget,
          });
          if (res?.ok) {
            this._lastScanTime = matchTime;
            return;
          }
        }
      }

      if ((cooldowns.mule_drop || 0) <= 0 && energy >= 45) {
        const home = this._getHomeAnchor();
        const mineral = this._findNearestResource(home.x, home.y, ['mineral', 'gold_mineral']);
        if (mineral) {
          this._applyCmd({
            type: 'command_ability',
            abilityId: 'mule_drop',
            target: { x: mineral.x, y: mineral.y },
          });
        }
      }
    } else if (factionId === 'lotus') {
      if ((cooldowns.chrono_meditation || 0) <= 0 && energy >= 45) {
        const hasActiveQueues = this.world.entities.some(
          (e) =>
            e.kind === 'building' &&
            !e.isDead &&
            e.team === this.team &&
            e.isConstructed &&
            (e.queue?.length || 0) > 0
        );
        if (hasActiveQueues) {
          const res = this._applyCmd({
            type: 'command_ability',
            abilityId: 'chrono_meditation',
          });
          if (res?.ok) return;
        }
      }

      if ((cooldowns.third_eye || 0) <= 0 && energy >= 30 && matchTime - this._lastScanTime >= 12) {
        const scanTarget = this._pickScanLocation(combatUnits);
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
        visibleEnemies.some((e) => distSq(u.x, u.y, e.x, e.y) <= 150 * 150)
      ).length;
      if ((cooldowns.swarm_frenzy || 0) <= 0 && engagedCount >= 4 && energy >= 55) {
        const res = this._applyCmd({
          type: 'command_ability',
          abilityId: 'swarm_frenzy',
        });
        if (res?.ok) return;
      }

      if ((cooldowns.watcher_spore || 0) <= 0 && energy >= 30 && matchTime - this._lastScanTime >= 12) {
        const scanTarget = this._pickScanLocation(combatUnits);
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

  _pickScanLocation(combatUnits) {
    const enemyStart = this._getEnemyStartAnchor();
    if (!this.world.isWorldVisibleToTeam(this.team, enemyStart.x, enemyStart.y)) {
      return enemyStart;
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
