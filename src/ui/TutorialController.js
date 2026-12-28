import {
  ENTITY_KINDS,
  MATCH_STATUS,
  ORDER_TYPES,
  TILE_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../data/constants.js';
import { getFaction } from '../data/factions.js';

export const TUTORIAL_PARTS = Object.freeze([
  Object.freeze({
    id: 'part0_orientation',
    number: 1,
    shortTitle: 'Screen & Controls',
    title: 'Part 1: Screen & Controls',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    icon: 'settings',
    summary: 'HUD Bar, Map, Hold-Info, Tabs & Unit Controls',
  }),
  Object.freeze({
    id: 'part1_building',
    number: 2,
    shortTitle: 'Worker Bots, Resources & Building',
    title: 'Part 2: Worker Bots, Resources & Building',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    icon: 'cat_base',
    summary: 'Worker Bots, Blue/Gold Crystals, Gas & Barracks',
  }),
  Object.freeze({
    id: 'part2_army',
    number: 3,
    shortTitle: 'Army, Air & Defense',
    title: 'Part 3: Army, Air & Defense',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    icon: 'cat_science',
    summary: 'Troops, Tech Upgrades, Tanks, Air & Salvage',
  }),
  Object.freeze({
    id: 'part3_battling',
    number: 4,
    shortTitle: 'Battling & Expanding',
    title: 'Part 4: Battling & Expanding',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    icon: 'tab_army',
    summary: 'Win Rules, Squads, Watchtower, Overdrive & Air Counter',
  }),
  Object.freeze({
    id: 'part4_factions',
    number: 5,
    shortTitle: 'Verdant Mutants Faction',
    title: 'Part 5: Verdant Mutants Faction',
    faction: 'swarm',
    enemyFaction: 'vanguard',
    icon: 'swarm',
    summary: 'Bio-Roots, Twin Thorn-Hounds, Turtle-Boars & Overgrowth',
  }),
  Object.freeze({
    id: 'part5_lotus',
    number: 6,
    shortTitle: 'Lotus Monks Faction',
    title: 'Part 6: Lotus Monks Faction',
    faction: 'lotus',
    enemyFaction: 'swarm',
    icon: 'lotus',
    summary: 'Chi Shields, Spirit Warp-In, Blink & Chrono',
  }),
  Object.freeze({
    id: 'part6_skirmish',
    number: 7,
    shortTitle: 'Solo Battle vs Easy Bot',
    title: 'Part 7: Solo Battle vs Easy Bot',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    icon: 'trophy',
    summary: 'Choose your race above (swipe/arrows), then beat the Easy Bot solo!',
    noAssistance: true,
    allowPlayerFactionSelect: true,
    botDifficulty: 'tutorial_easy',
    botPersonality: 'balanced',
  }),
]);

export const TUTORIAL_STEP_IDS = Object.freeze([
  'tour_top_hud',
  'tour_powers_and_clock',
  'tour_inspect_building',
  'tour_build_panel',
  'tour_place_preview',
  'tour_army_tab',
  'tour_select_deselect',
  'train_scv',
  'move_scv',
  'mine_crystals_scv',
  'reach_capacity_limit',
  'build_supply',
  'build_gas',
  'gather_gold',
  'build_barracks',
  'train_squad',
  'build_techlab',
  'research_upgrade',
  'build_factory_tank',
  'build_starport_wraith',
  'build_defense_salvage',
  'learn_win_conditions',
  'army_micro_tools',
  'capture_watchtower',
  'contest_mid_gold',
  'expand_gold_base',
  'use_commander_power',
  'use_unit_ability',
  'air_lesson_tanks',
  'air_lesson_counter',
  'destroy_hq',
  'swarm_creep',
  'swarm_pool_buglings',
  'swarm_warren_roach',
  'swarm_evo_mutation',
  'swarm_powers',
  'swarm_skirmish',
  'lotus_shrine',
  'lotus_set_warp',
  'lotus_sanctum_monks',
  'lotus_chrono_focus',
  'lotus_meditation_upgrade',
  'lotus_chi_blink',
  'lotus_skirmish',
  'solo_bot_victory',
]);

export function getTutorialPart(partId) {
  return TUTORIAL_PARTS.find((p) => p.id === partId) || TUTORIAL_PARTS[0];
}

export function getNextTutorialPartId(partId) {
  const idx = TUTORIAL_PARTS.findIndex((p) => p.id === partId);
  if (idx < 0 || idx >= TUTORIAL_PARTS.length - 1) return null;
  return TUTORIAL_PARTS[idx + 1].id;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function getTeamHq(world, team) {
  return (world?.entities || []).find(
    (e) => e.team === team && e.kind === ENTITY_KINDS.BUILDING && e.isMainBase && !e.isDead
  );
}

function getNearestResource(world, kind, nearX, nearY) {
  const resources = world?.resources;
  if (!resources || resources.length === 0) return null;
  let best = null;
  let bestDistSq = Infinity;
  for (let i = 0; i < resources.length; i++) {
    const r = resources[i];
    if (r.kind !== kind || (r.amount != null && r.amount <= 0)) continue;
    const dx = r.x - nearX;
    const dy = r.y - nearY;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = r;
    }
  }
  return best;
}

function findTeamBuilding(world, team, typeId) {
  return (world?.entities || []).find(
    (e) => e.team === team && e.kind === ENTITY_KINDS.BUILDING && !e.isDead && e.typeId === typeId
  );
}

function countTeamUnits(world, team, predicate = null) {
  return (world?.entities || []).filter(
    (e) =>
      e.team === team &&
      e.kind === ENTITY_KINDS.UNIT &&
      !e.isDead &&
      e.hp > 0 &&
      (!predicate || predicate(e))
  ).length;
}

function countQueuedUnits(building, unitTypeId) {
  if (!building?.queue?.length) return 0;
  return building.queue.filter((item) => item.kind === 'unit' && item.typeId === unitTypeId).length;
}

function findOpenTileNearHq(world, team, typeId, offsets = []) {
  const hq = getTeamHq(world, team);
  const htx = Math.floor((hq?.x ?? WORLD_WIDTH * 0.5) / TILE_SIZE);
  const hty = Math.floor((hq?.y ?? WORLD_HEIGHT * 0.85) / TILE_SIZE);

  for (const [dx, dy] of offsets) {
    const tx = htx + dx;
    const ty = hty + dy;
    const chk = world.canPlaceBuilding(team, typeId, tx, ty);
    if (chk?.ok) {
      return { tileX: chk.tileX ?? tx, tileY: chk.tileY ?? ty };
    }
  }

  for (let r = 2; r <= 10; r++) {
    for (let dy = -r; dy <= Math.min(r, 4); dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = htx + dx;
        const ty = hty + dy;
        const chk = world.canPlaceBuilding(team, typeId, tx, ty);
        if (chk?.ok) {
          return { tileX: chk.tileX ?? tx, tileY: chk.tileY ?? ty };
        }
      }
    }
  }
  return null;
}

function placeCompletedBuilding(world, team, typeId, offsets = []) {
  const f = getFaction(world.teamFactions?.[team]);
  const bDef = f?.buildings?.[typeId];
  if (!bDef) return null;

  let res = null;
  if (bDef.isGasExtractor) {
    const hq = getTeamHq(world, team);
    const gas = getNearestResource(world, 'gas', hq?.x ?? WORLD_WIDTH * 0.5, hq?.y ?? WORLD_HEIGHT * 0.85);
    if (gas) {
      const tx = Math.floor(gas.x / TILE_SIZE);
      const ty = Math.floor(gas.y / TILE_SIZE);
      res = world.buildStructureOnTile(team, typeId, tx, ty);
    }
  } else {
    const spot = findOpenTileNearHq(world, team, typeId, offsets);
    if (spot) {
      res = world.buildStructureOnTile(team, typeId, spot.tileX, spot.tileY);
    }
  }

  if (res?.ok && res.building) {
    const b = res.building;
    b.isConstructed = true;
    b.buildProgress = 1;
    b.hp = b.maxHp;
    if (b.isGasExtractor && typeof world._assignWorkersToCompletedExtractor === 'function') {
      world._assignWorkersToCompletedExtractor(b);
    }
    return b;
  }
  return null;
}

function spawnUnitsNearHq(world, team, unitTypeId, count) {
  const hq = getTeamHq(world, team);
  const dir = team === 1 ? 1 : -1;
  const fallbackY = team === 1 ? WORLD_HEIGHT * 0.15 : WORLD_HEIGHT * 0.85;
  const baseX = hq?.x ?? WORLD_WIDTH * 0.5;
  const baseY = clamp((hq?.y ?? fallbackY) + dir * 88, 70, WORLD_HEIGHT - 70);
  const spawned = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / Math.max(1, count)) * Math.PI - Math.PI * 0.5;
    const x = clamp(baseX + Math.sin(angle) * 28 + (i % 3) * 14 - 14, 40, WORLD_WIDTH - 40);
    const y = clamp(baseY + dir * Math.floor(i / 3) * 22, 60, WORLD_HEIGHT - 60);
    if (typeof world._createUnitEntity === 'function') {
      spawned.push(world._createUnitEntity(team, unitTypeId, x, y));
    }
  }
  return spawned;
}

function spawnUnitsNearBuilding(world, team, building, unitTypeId, count) {
  const anchor = building || getTeamHq(world, team);
  const dir = team === 1 ? 1 : -1;
  const fallbackY = team === 1 ? WORLD_HEIGHT * 0.15 : WORLD_HEIGHT * 0.85;
  const baseX = anchor?.x ?? WORLD_WIDTH * 0.5;
  const offsetDist = building && !building.isMainBase ? 48 : 88;
  const baseY = clamp((anchor?.y ?? fallbackY) + dir * offsetDist, 70, WORLD_HEIGHT - 70);
  const spawned = [];
  for (let i = 0; i < count; i++) {
    const col = (i % 3) - Math.min(count - 1, 2) * 0.5;
    const row = Math.floor(i / 3);
    const x = clamp(baseX + col * 20, 40, WORLD_WIDTH - 40);
    const y = clamp(baseY + dir * row * 22, 60, WORLD_HEIGHT - 60);
    if (typeof world._createUnitEntity === 'function') {
      spawned.push(world._createUnitEntity(team, unitTypeId, x, y));
    }
  }
  return spawned;
}

function finalizeWorldSetup(world) {
  world.pathing?.updateGrid?.(world);
  world.fog?.update?.(world);
  world._recomputeTeamSupplyAndStats?.();
}

/**
 * Configures pre-built bases, resources, and starter armies for multi-part tutorial chapters.
 */
export function setupTutorialWorld(world, partId = 'part0_orientation') {
  if (!world || !world.teams?.[0]) return;
  const part = getTutorialPart(partId);
  const t0 = world.teams[0];

  if (part.id === 'part0_orientation') {
    t0.minerals = Math.max(t0.minerals, 350);
    t0.gas = Math.max(t0.gas, 0);
    t0.energy = Math.max(t0.energy, 50);
    spawnUnitsNearHq(world, 0, 'marine', 2);
    finalizeWorldSetup(world);
    return;
  }

  if (part.id === 'part1_building') {
    t0.minerals = Math.max(t0.minerals, 300);
    t0.gas = Math.max(t0.gas, 0);
    t0.energy = Math.max(t0.energy, 35);
    // Start at 9/12 Capacity (5 SCVs + 4 Marines) so training SCVs hits 12/12 fast and teaches Capacity Depots!
    spawnUnitsNearHq(world, 0, 'marine', 4);
    finalizeWorldSetup(world);
    return;
  }

  if (part.id === 'part2_army') {
    t0.minerals = Math.max(t0.minerals, 520);
    t0.gas = Math.max(t0.gas, 280);
    t0.energy = Math.max(t0.energy, 40);
    placeCompletedBuilding(world, 0, 'depot', [[4, -2], [6, -2], [-5, -2]]);
    placeCompletedBuilding(world, 0, 'depot', [[6, -2], [-5, -2], [4, -4]]);
    placeCompletedBuilding(world, 0, 'refinery');
    placeCompletedBuilding(world, 0, 'barracks', [[-5, -5], [4, -5], [0, -6]]);
    finalizeWorldSetup(world);
    return;
  }

  if (part.id === 'part3_battling') {
    t0.minerals = Math.max(t0.minerals, 500);
    t0.gas = Math.max(t0.gas, 260);
    t0.energy = Math.max(t0.energy, 85);
    placeCompletedBuilding(world, 0, 'depot', [[4, -2], [6, -2]]);
    placeCompletedBuilding(world, 0, 'depot', [[6, -2], [-5, -2]]);
    placeCompletedBuilding(world, 0, 'refinery');
    placeCompletedBuilding(world, 0, 'barracks', [[-5, -5], [4, -5]]);
    placeCompletedBuilding(world, 0, 'factory', [[3, -6], [-6, -7]]);
    placeCompletedBuilding(world, 0, 'techlab', [[5, -3], [-4, -3]]);
    spawnUnitsNearHq(world, 0, 'marine', 6);
    finalizeWorldSetup(world);
    return;
  }

  if (part.id === 'part4_factions') {
    t0.minerals = Math.max(t0.minerals, 420);
    t0.gas = Math.max(t0.gas, 180);
    t0.energy = Math.max(t0.energy, 80);
    placeCompletedBuilding(world, 0, 'extractor');
    finalizeWorldSetup(world);
    return;
  }

  if (part.id === 'part5_lotus') {
    t0.minerals = Math.max(t0.minerals, 460);
    t0.gas = Math.max(t0.gas, 200);
    t0.energy = Math.max(t0.energy, 85);
    placeCompletedBuilding(world, 0, 'chiwell');
    finalizeWorldSetup(world);
    return;
  }

  if (part.id === 'part6_skirmish') {
    // Unassisted solo battle against a really easy Bot: standard fair starting base, resources, and tech.
    finalizeWorldSetup(world);
  }
}

export class TutorialController {
  constructor(world, playerFaction = 'vanguard', partId = 'part0_orientation') {
    this.world = world;
    this.part = getTutorialPart(partId);
    this.partId = this.part.id;
    this.noAssistance = Boolean(this.part.noAssistance);
    this.playerFaction = this.part.faction || playerFaction || world?.teamFactions?.[0] || 'vanguard';

    this.stepIndex = 0;
    this.finished = false;
    this.dismissed = false;
    this._inspectedHud = false;
    this._inspectedClock = false;
    this._inspectedPowerOrClock = false;
    this._buildingInspected = false;
    this._usedBuildFilter = false;
    this._enteredPlacementPreview = false;
    this._placedBuildingCountStart = 0;
    this._combatMoved = false;
    this._tourDeselected = false;
    this._tourMapSelected = false;
    this._builtTurretInStep = false;
    this._salvagedBuilding = false;
    this._usedSquadOrSubset = false;
    this._usedHalfSplit = false;
    this._assignedSplitSquadA = false;
    this._usedOrderChip = false;
    this._triedMoveOrder = false;
    this._returnedToAttackMove = false;
    this._deselectedForIdle = false;
    this._usedIdleWorkerBtn = false;
    this._depotUnitCountBefore = 0;
    this._depotTrainOrdered = false;
    this._expBaseId = null;
    this._expScvQueuedAtBase = false;
    this._expScvTrained = false;
    this._expWorkerCountAtBuild = null;
    this._stimChallengeIds = [];
    this._stimpackUsedInFight = false;
    this._stimAttemptCount = 0;
    this._stimRetryReason = null;
    this._lessonTankIds = [];
    this._airSquadIds = [];
    this._tanksSentAtAir = false;
    this._airCounterStarportBuilt = false;
    this._airCounterWraithTrained = false;
    this._harvestOrdered = false;
    this._goldHarvestOrdered = false;
    this._usedCommandAbility = false;
    this._usedSwarmFrenzy = false;
    this._usedChronoFocus = false;
    this._usedChiBlink = false;
    this._usedUnitAbility = false;
    this._lassoSelected = false;
    this._armyDeselected = false;
    this._patrolIds = [];
    this._goldGuardIds = [];
    this._scvStartCount = 0;
    this._scvMoved = false;
    this._movedScvId = null;
    this._movedScvIds = [];
    this._scvMoveTarget = null;
    this._scvMoveCmdTime = 0;
    this._mineralHarvestOrdered = false;
    this._mineralHarvestWorkerIds = [];
    this._mineralHarvestCmdTime = 0;
    this._goldHarvestWorkerIds = [];
    this._lastUiState = null;
    this._beaconCache = null;

    this.steps = this._buildStepsForPart(this.part.id);
    if (typeof this.steps[0]?.onEnter === 'function') {
      this.steps[0].onEnter(this.world, this._lastUiState);
    }
  }

  _beaconNearHq(w, buildingTypeId, dxPx, dyPx, label) {
    let bldgCount = 0;
    const entities = w?.entities || [];
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (e.kind === ENTITY_KINDS.BUILDING && !e.isDead) bldgCount++;
    }
    const cacheKey = `${buildingTypeId}:${bldgCount}:${label}`;
    if (this._beaconCache && this._beaconCache.key === cacheKey) {
      return this._beaconCache.value;
    }
    const spot = findOpenTileNearHq(w, 0, buildingTypeId, []);
    let result;
    if (spot) {
      const f = getFaction(this.playerFaction);
      const bDef = f?.buildings?.[buildingTypeId];
      result = {
        x: (spot.tileX + (bDef?.tileW || 2) * 0.5) * TILE_SIZE,
        y: (spot.tileY + (bDef?.tileH || 2) * 0.5) * TILE_SIZE,
        label,
      };
    } else {
      const hq = getTeamHq(w, 0);
      result = {
        x: clamp((hq?.x ?? 270) + dxPx, 40, WORLD_WIDTH - 40),
        y: clamp((hq?.y ?? 840) + dyPx, 40, WORLD_HEIGHT - 40),
        label,
      };
    }
    this._beaconCache = { key: cacheKey, value: result };
    return result;
  }

  _guideBuild(uiState, buildingTypeId, requiredFilter = null) {
    if (uiState?.placementMode?.buildingTypeId === buildingTypeId) {
      return null;
    }
    if (uiState?.activeTab !== 'base' || uiState?.baseSubMode !== 'construct') {
      return { selector: '#tab-base', label: 'OPEN BUILD' };
    }
    if (requiredFilter && uiState?.buildFilter !== requiredFilter) {
      return {
        selector: `[data-build-filter="${requiredFilter}"]`,
        label: `TAP ${requiredFilter.toUpperCase()}`,
      };
    }
    return { selector: `[data-build-type="${buildingTypeId}"]`, label: 'TAP / DRAG' };
  }

  _guideBuildingTrain(w, uiState, buildingTypeId, unitTypeId, trainLabel, requiredFilter = 'military') {
    const b = findTeamBuilding(w, 0, buildingTypeId);
    if (!b) return this._guideBuild(uiState, buildingTypeId, requiredFilter);
    if (!b.isConstructed) return null;
    if (
      uiState?.activeTab === 'base' &&
      uiState?.baseSubMode === 'building' &&
      uiState?.selectedBuildingId === b.id
    ) {
      if (!unitTypeId) return null;
      return { selector: `[data-train-unit="${unitTypeId}"]`, label: trainLabel || 'TRAIN UNIT' };
    }
    return null;
  }

  _guideBuildingResearch(w, uiState, buildingTypeId) {
    const b = findTeamBuilding(w, 0, buildingTypeId);
    if (!b) return this._guideBuild(uiState, buildingTypeId, 'science');
    if (!b.isConstructed) return null;
    if (
      uiState?.activeTab === 'base' &&
      uiState?.baseSubMode === 'building' &&
      uiState?.selectedBuildingId === b.id
    ) {
      if ((b.queue || []).some((item) => item.kind === 'upgrade')) return null;
      return { selector: '.train-card[data-research-id]:not([disabled])', label: 'TAP UPGRADE' };
    }
    return null;
  }

  _guideArmyTab(uiState) {
    if (uiState?.activeTab !== 'army') {
      return { selector: '#tab-army', label: 'OPEN ARMY' };
    }
    if (!uiState?.hasSelectedArmy) {
      return { selector: '[data-troop-type="__all__"]', label: 'ALL ARMY' };
    }
    return null;
  }

  _hasSelectedWorker(w, uiState) {
    if (uiState?.activeTab !== 'army') return false;
    const sel = uiState?.selectedUnitIds;
    if (!sel || (typeof sel.size === 'number' && sel.size === 0)) return false;
    const selSet = sel instanceof Set ? sel : new Set(Array.isArray(sel) ? sel : []);
    return (w?.entities || []).some(
      (e) => e.team === 0 && !e.isDead && e.hp > 0 && e.isWorker && selSet.has(e.id)
    );
  }

  _hasOnlyTanksSelected(w, uiState) {
    if (uiState?.activeTab !== 'army') return false;
    const sel = uiState?.selectedUnitIds;
    const selSet = sel instanceof Set ? sel : new Set(Array.isArray(sel) ? sel : []);
    if (selSet.size === 0) return false;
    let foundAny = false;
    for (const e of w?.entities || []) {
      if (e.team !== 0 || e.isDead || e.hp <= 0 || !selSet.has(e.id)) continue;
      foundAny = true;
      if (e.typeId !== 'tank') return false;
    }
    return foundAny;
  }

  _findExpansionBase(w) {
    const bases = (w?.entities || []).filter(
      (e) => e.team === 0 && e.kind === ENTITY_KINDS.BUILDING && e.isMainBase && !e.isDead && e.hp > 0
    );
    if (bases.length < 2) return null;
    const startHq = w?.map?.startingHQs?.[0];
    const sx = startHq ? (startHq.tileX + startHq.tileW * 0.5) * TILE_SIZE : WORLD_WIDTH * 0.5;
    const sy = startHq ? (startHq.tileY + startHq.tileH * 0.5) * TILE_SIZE : WORLD_HEIGHT * 0.85;
    return bases.sort((a, b) => Math.hypot(b.x - sx, b.y - sy) - Math.hypot(a.x - sx, a.y - sy))[0] || null;
  }

  _spawnStimChallengeHydralisks(w) {
    for (const id of this._stimChallengeIds) {
      const old = w.getEntityById ? w.getEntityById(id) : (w.entities || []).find((e) => e.id === id);
      if (old && !old.isDead) {
        old.hp = 0;
        old.isDead = true;
      }
    }
    this._stimChallengeIds = [];
    if (typeof w._createUnitEntity !== 'function') return;
    const offsets = [
      [0, -8],
      [-11, 8],
      [11, 8],
    ];
    for (const [dx, dy] of offsets) {
      const h = w._createUnitEntity(1, 'hydralisk', WORLD_WIDTH * 0.5 + dx, 310 + dy);
      if (h) {
        h.hp = 155;
        h.maxHp = 155;
        h.tutorialFullDamage = true;
        h.order = ORDER_TYPES.HOLD;
        h.wantsMove = false;
        this._stimChallengeIds.push(h.id);
      }
    }
    w.pathing?.updateGrid?.(w);
    w.fog?.update?.(w);
    w._recomputeTeamSupplyAndStats?.();
  }

  _ensureStimMarineSquad(w, forceRespawn = false) {
    // Keep only Marines for the Stimpack drill without teleporting living Marines
    const livingMarines = [];
    for (const e of w?.entities || []) {
      if (e.team !== 0 || e.kind !== ENTITY_KINDS.UNIT || e.isDead || e.hp <= 0 || e.isWorker) continue;
      if (e.typeId !== 'marine' || forceRespawn) {
        e.hp = 0;
        e.isDead = true;
      } else {
        livingMarines.push(e);
      }
    }
    while (livingMarines.length > 6) {
      const extra = livingMarines.pop();
      extra.hp = 0;
      extra.isDead = true;
    }
    for (const m of livingMarines) {
      m.hp = m.maxHp;
      m.stimTimer = 0;
      m.abilityCooldown = 0;
    }
    const missing = Math.max(0, 6 - livingMarines.length);
    if (missing > 0) {
      const rax = findTeamBuilding(w, 0, 'barracks');
      spawnUnitsNearBuilding(w, 0, rax, 'marine', missing);
    }
    w.pathing?.updateGrid?.(w);
    w.fog?.update?.(w);
    w._recomputeTeamSupplyAndStats?.();
  }

  _spawnAirLessonMutalisks(w, { hp = 125, tutorialFullDamage = true } = {}) {
    const alive = [];
    for (const id of this._airSquadIds) {
      const ent = w.getEntityById ? w.getEntityById(id) : (w.entities || []).find((e) => e.id === id);
      if (ent && !ent.isDead && ent.hp > 0) {
        ent.hp = Math.min(ent.hp, hp);
        ent.maxHp = hp;
        ent.tutorialFullDamage = tutorialFullDamage;
        ent.order = ORDER_TYPES.HOLD;
        ent.wantsMove = false;
        alive.push(ent.id);
      }
    }
    if (alive.length < 2 && typeof w._createUnitEntity === 'function') {
      for (const dx of [-22, 22]) {
        if (alive.length >= 2) break;
        const air = w._createUnitEntity(1, 'mutalisk', WORLD_WIDTH * 0.5 + dx, 345);
        if (air) {
          air.hp = hp;
          air.maxHp = hp;
          air.tutorialFullDamage = tutorialFullDamage;
          air.order = ORDER_TYPES.HOLD;
          air.wantsMove = false;
          alive.push(air.id);
        }
      }
    }
    this._airSquadIds = alive;
    w.pathing?.updateGrid?.(w);
    w.fog?.update?.(w);
    w._recomputeTeamSupplyAndStats?.();
  }

  _buildStepsForPart(partId) {
    if (partId === 'part0_orientation') {
      return this._buildPart0Steps();
    }
    if (partId === 'part1_building') {
      return this._buildPart1Steps();
    }
    if (partId === 'part2_army') {
      return this._buildPart2Steps();
    }
    if (partId === 'part3_battling') {
      return this._buildPart3Steps();
    }
    if (partId === 'part4_factions') {
      return this._buildPart4Steps();
    }
    if (partId === 'part5_lotus') {
      return this._buildPart5Steps();
    }
    if (partId === 'part6_skirmish') {
      return this._buildPart6Steps();
    }
    return this._buildPart0Steps();
  }

  _buildPart0Steps() {
    return [
      {
        id: 'tour_top_hud',
        title: 'HUD Bar & Hold for Info',
        bannerPos: 'bottom',
        instruction:
          'Top HUD shows Minerals, Gas, Capacity & Energy. Hold ANY button briefly to inspect it — hold Minerals now!',
        onEnter: () => {
          this._inspectedHud = false;
        },
        getUiTarget: () => ({ selector: '[data-hud-info="minerals"]', label: 'HOLD' }),
        getBeacon: (w) => {
          const hq = getTeamHq(w, 0);
          const min = getNearestResource(w, 'mineral', hq?.x ?? 270, hq?.y ?? 840);
          return min ? { x: min.x, y: min.y, label: 'Blue Crystals (+8)' } : null;
        },
        isDone: () => this._inspectedHud,
      },
      {
        id: 'tour_powers_and_clock',
        title: 'Powers, Clock & Fog of War',
        bannerPos: 'bottom',
        instruction:
          'Energy Powers, Match Clock & Pause live in the HUD. Fog hides the enemy north — hold a Power or Clock!',
        onEnter: () => {
          this._inspectedPowerOrClock = false;
        },
        getUiTarget: () => ({ selector: '#btn-power-0', label: 'HOLD POWER' }),
        getBeacon: (w) =>
          w?.watchtower
            ? { x: w.watchtower.x, y: w.watchtower.y, label: 'Watchtower & Fog' }
            : null,
        isDone: () => this._inspectedPowerOrClock,
      },
      {
        id: 'tour_inspect_building',
        title: 'Tap Buildings on the Map',
        bannerPos: 'top',
        instruction:
          'Your Citadel Core sits south while Worker Bots mine Crystals. Tap your Citadel Core on the map to inspect it!',
        onEnter: () => {
          this._buildingInspected = false;
        },
        getUiTarget: () => null,
        getBeacon: (w) => {
          const hq = getTeamHq(w, 0);
          return hq ? { x: hq.x, y: hq.y, label: 'Tap Your HQ' } : null;
        },
        isDone: (_w, ui) =>
          this._buildingInspected ||
          (ui?.activeTab === 'base' &&
            ui?.baseSubMode === 'building' &&
            ui?.selectedBuildingId != null),
      },
      {
        id: 'tour_build_panel',
        title: 'Base & Build Deck + Filters',
        bannerPos: 'top',
        instruction: (_w, ui) =>
          ui?.activeTab !== 'base' || ui?.baseSubMode !== 'construct'
            ? 'Building Inspector shows HP, Train & Rally. Tap BASE & BUILD (or empty grass) to return to Construct!'
            : 'Filter buildings by role (Base, Military, Science, Defense) — tap the Military filter pill!',
        onEnter: () => {
          this._usedBuildFilter = false;
        },
        getUiTarget: (_w, ui) => {
          if (ui?.activeTab !== 'base' || ui?.baseSubMode !== 'construct') {
            return { selector: '#tab-base', label: 'BUILD MENU' };
          }
          return { selector: '[data-build-filter="military"]', label: 'TAP FILTER' };
        },
        getBeacon: () => null,
        isDone: (_w, ui) =>
          this._usedBuildFilter ||
          (ui?.activeTab === 'base' &&
            ui?.baseSubMode === 'construct' &&
            Boolean(ui?.buildFilter) &&
            ui.buildFilter !== 'all'),
      },
      {
        id: 'tour_place_preview',
        title: 'Preview & Cancel Gas Rig',
        bannerPos: 'top',
        instruction: (_w, ui) => {
          if (ui?.placementMode) {
            return 'Green = OK to build, Red = blocked (Gas Rigs only build on Gas Geysers). Place it OR tap Cancel!';
          }
          if (ui?.activeTab === 'base' && ui?.baseSubMode === 'construct' && ui?.buildFilter !== 'all' && ui?.buildFilter !== 'base') {
            return 'Tap the Base filter pill to find the Gas Rig card!';
          }
          return 'Tap the highlighted Gas Rig card (or drag it) to preview its placement grid!';
        },
        onEnter: (w) => {
          this._enteredPlacementPreview = false;
          this._placedBuildingCountStart = (w?.entities || []).filter(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.BUILDING && !e.isDead
          ).length;
        },
        getUiTarget: (_w, ui) => {
          if (ui?.activeTab !== 'base' || ui?.baseSubMode !== 'construct') {
            return { selector: '#tab-base', label: 'OPEN BUILD' };
          }
          if (ui?.placementMode) {
            return { selector: '#btn-place-cancel', label: 'OR CANCEL' };
          }
          if (ui?.buildFilter && ui.buildFilter !== 'all' && ui.buildFilter !== 'base') {
            return { selector: '[data-build-filter="base"]', label: 'TAP BASE' };
          }
          return { selector: '[data-build-type="refinery"]', label: 'TAP GAS RIG' };
        },
        getBeacon: (w, ui) => {
          if (!ui?.placementMode) return null;
          const hq = getTeamHq(w, 0);
          const gas = getNearestResource(w, 'gas', hq?.x ?? 270, hq?.y ?? 840);
          if (gas) {
            return { x: gas.x, y: gas.y, label: 'Green = OK to Build' };
          }
          return this._beaconNearHq(w, 'depot', 86, -54, 'Green = OK to Build');
        },
        isDone: (w, ui) => {
          const curBuildings = (w?.entities || []).filter(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.BUILDING && !e.isDead
          ).length;
          if (curBuildings > this._placedBuildingCountStart) return true;
          if (ui?.placementMode) {
            this._enteredPlacementPreview = true;
            return false;
          }
          return this._enteredPlacementPreview;
        },
      },
      {
        id: 'tour_army_tab',
        title: 'Army Panel & Moving Troops',
        bannerPos: 'top',
        instruction: (_w, ui) => {
          if (ui?.activeTab !== 'army') {
            return 'Open ARMY to view troop cards, order modes (A-Move, Move, Hold), squads & unit skills!';
          }
          if (!ui?.hasSelectedArmy) {
            return 'Tap ALL ARMY to select your Marines, then tap open grass to march them!';
          }
          return 'Selected troops glow with rings! Tap open grass near your base to march your Marines there.';
        },
        onEnter: (w) => {
          this._combatMoved = false;
          if (countTeamUnits(w, 0, (e) => !e.isWorker) < 1) {
            spawnUnitsNearHq(w, 0, 'marine', 2);
          }
        },
        getUiTarget: (_w, ui) => this._guideArmyTab(ui),
        getBeacon: (w, ui) => {
          if (ui?.activeTab === 'army' && ui?.hasSelectedArmy) {
            const hq = getTeamHq(w, 0);
            return {
              x: clamp((hq?.x ?? 270) + 64, 48, WORLD_WIDTH - 48),
              y: clamp((hq?.y ?? 840) - 110, 80, WORLD_HEIGHT - 60),
              label: 'Tap to Move Troops',
            };
          }
          const m = (w?.entities || []).find(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isDead && !e.isWorker
          );
          return m ? { x: m.x, y: m.y, label: 'Your Marines' } : null;
        },
        isDone: () => this._combatMoved,
      },
      {
        id: 'tour_select_deselect',
        title: 'Deselect & Map Selection',
        bannerPos: 'top',
        instruction: () =>
          this._tourDeselected
            ? 'Tap a Marine directly on the map (or drag a Lasso box around them) to finish Part 1!'
            : 'Tap DESELECT in the Army panel to clear your selection whenever you want to stop issuing orders.',
        onEnter: (_w, ui) => {
          this._tourDeselected = !ui?.hasSelectedArmy;
          this._tourMapSelected = false;
        },
        getUiTarget: (_w, ui) => {
          if (!this._tourDeselected) {
            if (ui?.activeTab !== 'army') {
              return { selector: '#tab-army', label: 'OPEN ARMY' };
            }
            if (ui?.hasSelectedArmy) {
              return { selector: '#btn-army-deselect', label: 'DESELECT' };
            }
          }
          return null;
        },
        getBeacon: (w) => {
          if (!this._tourDeselected) return null;
          const m = (w?.entities || []).find(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isDead && !e.isWorker
          );
          return m ? { x: m.x, y: m.y, label: 'Tap or Lasso Marine' } : null;
        },
        isDone: () => this._tourDeselected && this._tourMapSelected,
      },
    ];
  }

  _buildPart1Steps() {
    return [
      {
        id: 'train_scv',
        title: 'Meet & Build a Worker Bot',
        bannerPos: 'top',
        instruction: (w) => {
          const cc = getTeamHq(w, 0);
          if (countQueuedUnits(cc, 'scv') > 0) {
            return 'Building your new Worker Bot — it rolls straight to the crystals when ready!';
          }
          return 'Worker Bots mine Crystals & Gas to fund your army. Tap your Citadel Core, then tap Train Worker Bot!';
        },
        onEnter: (w) => {
          this._scvStartCount = countTeamUnits(w, 0, (e) => e.isWorker);
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 150);
          }
        },
        getUiTarget: (w, ui) => {
          const cc = getTeamHq(w, 0);
          if (countQueuedUnits(cc, 'scv') > 0) return null;
          if (
            cc &&
            ui?.activeTab === 'base' &&
            ui?.baseSubMode === 'building' &&
            ui?.selectedBuildingId === cc.id
          ) {
            return { selector: '[data-train-unit="scv"]', label: 'BUILD WORKER' };
          }
          return null;
        },
        getBeacon: (w) => {
          const cc = getTeamHq(w, 0);
          if (!cc) return null;
          return {
            x: cc.x,
            y: cc.y,
            label: countQueuedUnits(cc, 'scv') > 0 ? 'Building Worker...' : 'Tap HQ -> Worker Bot',
          };
        },
        isDone: (w) => countTeamUnits(w, 0, (e) => e.isWorker) > this._scvStartCount,
      },
      {
        id: 'move_scv',
        title: 'Select & Move a Worker Bot',
        bannerPos: 'top',
        instruction: () => {
          if (this._movedScvIds.length > 0) {
            return 'Worker Bot rolling out — wait for it to reach your tap spot...';
          }
          return 'Tap a Worker Bot on the map (or select Worker Bot in ARMY), then tap open grass near your base.';
        },
        onEnter: () => {
          this._scvMoved = false;
          this._movedScvId = null;
          this._movedScvIds = [];
          this._scvMoveTarget = null;
          this._scvMoveCmdTime = 0;
        },
        getUiTarget: (w, ui) => {
          if (this._movedScvIds.length > 0) return null;
          if (this._hasSelectedWorker(w, ui)) return null;
          if (ui?.activeTab !== 'army') {
            return { selector: '#tab-army', label: 'OR OPEN ARMY' };
          }
          return { selector: '[data-troop-type="scv"]', label: 'SELECT WORKER' };
        },
        getBeacon: (w) => {
          if (this._movedScvIds.length > 0 && this._scvMoveTarget) {
            return {
              x: clamp(this._scvMoveTarget.x, 36, WORLD_WIDTH - 36),
              y: clamp(this._scvMoveTarget.y, 48, WORLD_HEIGHT - 48),
              label: 'Worker Moving Here',
            };
          }
          const hq = getTeamHq(w, 0);
          if (this._hasSelectedWorker(w, this._lastUiState)) {
            return {
              x: clamp((hq?.x ?? 270) + 64, 48, WORLD_WIDTH - 48),
              y: clamp((hq?.y ?? 840) - 86, 80, WORLD_HEIGHT - 60),
              label: 'Tap Here to Move Bot',
            };
          }
          const scv = (w?.entities || []).find(
            (e) => e.team === 0 && e.isWorker && !e.isDead && e.hp > 0
          );
          if (scv) {
            return { x: scv.x, y: scv.y, label: 'Tap Worker Bot' };
          }
          return hq ? { x: hq.x, y: hq.y - 40, label: 'Select Worker Bot' } : null;
        },
        isDone: (w) => {
          if (this._movedScvIds.length === 0) return false;
          if ((w?.time || 0) < this._scvMoveCmdTime + 0.15) return false;
          return this._movedScvIds.some((id) => {
            const u = w.getEntityById
              ? w.getEntityById(id)
              : (w.entities || []).find((e) => e.id === id);
            if (!u || u.isDead || u.hp <= 0) return false;
            if (u.order === ORDER_TYPES.IDLE || !u.wantsMove) return true;
            if (
              this._scvMoveTarget &&
              Math.hypot(u.x - this._scvMoveTarget.x, u.y - this._scvMoveTarget.y) <= 26
            ) {
              return true;
            }
            return false;
          });
        },
      },
      {
        id: 'mine_crystals_scv',
        title: 'Deselect & Idle Worker Button',
        bannerPos: 'top',
        instruction: (w, ui) => {
          if (this._mineralHarvestWorkerIds.length > 0) {
            return 'Worker Bot heading back to Blue Crystals to resume mining!';
          }
          if (!this._deselectedForIdle && ui?.hasSelectedArmy) {
            return 'First tap DESELECT in ARMY so you can practice the quick Idle Worker button!';
          }
          if (!this._usedIdleWorkerBtn && !this._hasSelectedWorker(w, ui)) {
            return 'Now tap the bottom-left IDLE WORKER button to grab your idle Worker Bot instantly!';
          }
          return 'Idle Worker Bot selected! Tap any glowing Blue Crystal to send it back to mining.';
        },
        onEnter: (_w, ui) => {
          this._deselectedForIdle = !ui?.hasSelectedArmy;
          this._usedIdleWorkerBtn = false;
          this._mineralHarvestOrdered = false;
          this._mineralHarvestWorkerIds = [];
        },
        getUiTarget: (w, ui) => {
          if (this._mineralHarvestWorkerIds.length > 0) return null;
          if (!this._deselectedForIdle && ui?.hasSelectedArmy) {
            if (ui?.activeTab !== 'army') {
              return { selector: '#tab-army', label: 'OPEN ARMY' };
            }
            return { selector: '#btn-army-deselect', label: 'DESELECT' };
          }
          if (!this._usedIdleWorkerBtn && !this._hasSelectedWorker(w, ui)) {
            const hasIdle = (w?.entities || []).some(
              (e) => e.team === 0 && e.isWorker && !e.isMule && !e.isDead && e.order === ORDER_TYPES.IDLE
            );
            if (hasIdle) {
              return { selector: '#btn-idle-workers:not(.hidden)', label: 'IDLE BOT' };
            }
            if (ui?.activeTab !== 'army') {
              return { selector: '#tab-army', label: 'OPEN ARMY' };
            }
            return { selector: '[data-troop-type="scv"]', label: 'SELECT WORKER' };
          }
          return null;
        },
        getBeacon: (w, ui) => {
          if (!this._deselectedForIdle && ui?.hasSelectedArmy) return null;
          if (!this._usedIdleWorkerBtn && !this._hasSelectedWorker(w, ui)) return null;
          const hq = getTeamHq(w, 0);
          const min = getNearestResource(w, 'mineral', hq?.x ?? 270, hq?.y ?? 840);
          return min
            ? {
                x: min.x,
                y: min.y,
                label: this._mineralHarvestWorkerIds.length > 0 ? 'Mining Soon...' : 'Tap Blue Crystal',
              }
            : null;
        },
        isDone: (w) => {
          const idsToCheck =
            this._mineralHarvestWorkerIds.length > 0
              ? this._mineralHarvestWorkerIds
              : this._movedScvId != null
                ? [this._movedScvId]
                : [];
          return idsToCheck.some((id) => {
            const u = w.getEntityById
              ? w.getEntityById(id)
              : (w.entities || []).find((e) => e.id === id);
            if (!u || u.isDead || u.order !== ORDER_TYPES.HARVEST) return false;
            const res = w.getResourceById
              ? w.getResourceById(u.targetResourceId)
              : (w.resources || []).find((r) => r.id === u.targetResourceId);
            if (res?.kind !== 'mineral' && res?.kind !== 'gold_mineral') return false;
            if (u.harvestState === 'mining') return true;
            if (
              u.harvestState === 'returning' &&
              (u.cargoAmount || 0) > 0 &&
              (w?.time || 0) >= this._mineralHarvestCmdTime + 1.0
            ) {
              return true;
            }
            return false;
          });
        },
      },
      {
        id: 'reach_capacity_limit',
        title: 'Fill Capacity to 12/12',
        bannerPos: 'top',
        instruction: (w) => {
          const used = Math.floor(w?.teams?.[0]?.supplyUsed || 0);
          const cap = Math.floor(w?.teams?.[0]?.supplyCap || 12);
          return `Tap your Citadel Core and build Worker Bots to fill Capacity (${used}/${cap}) — see what happens when full!`;
        },
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 220);
          }
        },
        getUiTarget: (w, ui) => {
          const cc = getTeamHq(w, 0);
          const used = w?.teams?.[0]?.supplyUsed || 0;
          const cap = w?.teams?.[0]?.supplyCap || 12;
          const queued = countQueuedUnits(cc, 'scv');
          if (used + queued >= cap) return null;
          if (
            cc &&
            ui?.activeTab === 'base' &&
            ui?.baseSubMode === 'building' &&
            ui?.selectedBuildingId === cc.id
          ) {
            return { selector: '[data-train-unit="scv"]', label: 'BUILD WORKER' };
          }
          return null;
        },
        getBeacon: (w) => {
          const cc = getTeamHq(w, 0);
          if (!cc) return null;
          const used = Math.floor(w?.teams?.[0]?.supplyUsed || 0);
          const cap = Math.floor(w?.teams?.[0]?.supplyCap || 12);
          return { x: cc.x, y: cc.y, label: `Build Workers (${used}/${cap})` };
        },
        isDone: (w) => {
          const used = w?.teams?.[0]?.supplyUsed || 0;
          const cap = w?.teams?.[0]?.supplyCap || 12;
          return used >= cap || used >= 12;
        },
      },
      {
        id: 'build_supply',
        title: 'Build Capacity Vault & Train Again',
        bannerPos: 'top',
        instruction: (w) => {
          const depot = findTeamBuilding(w, 0, 'depot');
          if (!depot) {
            return 'Capacity is FULL (12/12)! Build a Capacity Vault (+10) on open grass so you can build units again.';
          }
          if (!depot.isConstructed) {
            return 'Building Capacity Vault... watch your max Capacity grow from 12 to 22!';
          }
          const cc = getTeamHq(w, 0);
          const anyQueued = (w?.entities || []).some(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.BUILDING && !e.isDead && (e.queue || []).some((q) => q.kind === 'unit')
          );
          if (anyQueued || countQueuedUnits(cc, 'scv') > 0) {
            return 'Building your new unit! Extra Capacity lets your army keep growing.';
          }
          const used = Math.floor(w?.teams?.[0]?.supplyUsed || 12);
          const cap = Math.floor(w?.teams?.[0]?.supplyCap || 22);
          return `Capacity is now ${used}/${cap}! Tap your Citadel Core and build 1 Worker Bot to see you can produce units again!`;
        },
        onEnter: (w) => {
          this._depotUnitCountBefore = countTeamUnits(w, 0);
          this._depotTrainOrdered = false;
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 175);
          }
        },
        getUiTarget: (w, ui) => {
          const depot = findTeamBuilding(w, 0, 'depot');
          if (!depot) return this._guideBuild(ui, 'depot');
          if (!depot.isConstructed) return null;
          const cc = getTeamHq(w, 0);
          if (countQueuedUnits(cc, 'scv') > 0) return null;
          if (
            cc &&
            ui?.activeTab === 'base' &&
            ui?.baseSubMode === 'building' &&
            ui?.selectedBuildingId === cc.id
          ) {
            return { selector: '[data-train-unit="scv"]', label: 'BUILD WORKER' };
          }
          return null;
        },
        getBeacon: (w) => {
          const depot = findTeamBuilding(w, 0, 'depot');
          if (!depot) {
            return this._beaconNearHq(w, 'depot', 86, -54, 'Build Capacity Vault');
          }
          if (!depot.isConstructed) {
            return { x: depot.x, y: depot.y, label: 'Building Vault...' };
          }
          const cc = getTeamHq(w, 0);
          if (!cc) return null;
          return {
            x: cc.x,
            y: cc.y,
            label: countQueuedUnits(cc, 'scv') > 0 ? 'Building Worker...' : 'Tap HQ -> Worker Bot',
          };
        },
        isDone: (w) => {
          const depot = findTeamBuilding(w, 0, 'depot');
          if (!depot || !depot.isConstructed) return false;
          const cap = w?.teams?.[0]?.supplyCap || 12;
          return cap >= 22 && countTeamUnits(w, 0) > this._depotUnitCountBefore;
        },
      },
      {
        id: 'build_gas',
        title: 'Build Gas Rig on Gas',
        instruction:
          'Tech units cost Gas! Place a Gas Rig on the green Gas Geyser (auto-assigns 2 Worker Bots).',
        getUiTarget: (_w, ui) => this._guideBuild(ui, 'refinery'),
        getBeacon: (w) => {
          const hq = getTeamHq(w, 0);
          const gas = getNearestResource(w, 'gas', hq?.x ?? 270, hq?.y ?? 840);
          return gas ? { x: gas.x, y: gas.y, label: 'Place Gas Rig' } : null;
        },
        isDone: (w) =>
          (w.entities || []).some(
            (e) =>
              e.team === 0 &&
              e.kind === ENTITY_KINDS.BUILDING &&
              !e.isDead &&
              (e.typeId === 'refinery' || e.isGasExtractor)
          ),
      },
      {
        id: 'gather_gold',
        title: 'Mine Mid-Map Gold (+12)',
        bannerPos: 'top',
        instruction: (w) => {
          if (!this._hasSelectedWorker(w, this._lastUiState)) {
            return 'Gold Crystals (+12/trip vs +8) sit on mid-map flanks! Select a Worker Bot first (ARMY -> Worker Bot).';
          }
          return 'Worker Bot selected! Tap the glowing Gold Crystal on the mid-map flank to send it mining!';
        },
        onEnter: () => {
          this._harvestOrdered = false;
          this._goldHarvestOrdered = false;
          this._goldHarvestWorkerIds = [];
        },
        getUiTarget: (w, ui) => {
          if (this._hasSelectedWorker(w, ui)) return null;
          if (ui?.activeTab !== 'army') {
            return { selector: '#tab-army', label: 'OPEN ARMY' };
          }
          return { selector: '[data-troop-type="scv"]', label: 'SELECT WORKER' };
        },
        getBeacon: (w) => {
          const hq = getTeamHq(w, 0);
          const gold =
            getNearestResource(w, 'gold_mineral', hq?.x ?? 270, hq?.y ?? 840) ||
            getNearestResource(w, 'mineral', hq?.x ?? 270, hq?.y ?? 840);
          if (!gold) return null;
          return {
            x: clamp(gold.x, 30, WORLD_WIDTH - 30),
            y: clamp(gold.y, 30, WORLD_HEIGHT - 30),
            label: 'Mid Gold (+12)',
          };
        },
        isDone: (w) =>
          this._goldHarvestOrdered ||
          (w?.entities || []).some((e) => {
            if (e.team !== 0 || !e.isWorker || e.isDead || e.order !== ORDER_TYPES.HARVEST) {
              return false;
            }
            const res = w.getResourceById
              ? w.getResourceById(e.targetResourceId)
              : (w.resources || []).find((r) => r.id === e.targetResourceId);
            return res?.kind === 'gold_mineral';
          }),
      },
      {
        id: 'build_barracks',
        title: 'Filter & Build Barracks',
        instruction:
          'Tap the Military filter pill, then place a Barracks on open grass to finish Part 2!',
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 175);
          }
        },
        getUiTarget: (_w, ui) => this._guideBuild(ui, 'barracks', 'military'),
        getBeacon: (w) => this._beaconNearHq(w, 'barracks', -86, -62, 'Build Barracks'),
        isDone: (w) => Boolean(findTeamBuilding(w, 0, 'barracks')),
      },
    ];
  }

  _buildPart2Steps() {
    return [
      {
        id: 'train_squad',
        title: 'Train Marines & Medic',
        instruction:
          'Tap Barracks and train 2 Marines (hits Air + Ground) and 1 Medic (heals bio allies).',
        getUiTarget: (w, ui) => {
          const rax = findTeamBuilding(w, 0, 'barracks');
          const marinesTotal =
            countTeamUnits(w, 0, (e) => e.typeId === 'marine') + countQueuedUnits(rax, 'marine');
          const medicsTotal =
            countTeamUnits(w, 0, (e) => e.typeId === 'medic') + countQueuedUnits(rax, 'medic');
          if (marinesTotal < 2) {
            return this._guideBuildingTrain(w, ui, 'barracks', 'marine', 'TRAIN MARINE', 'military');
          }
          if (medicsTotal < 1) {
            return this._guideBuildingTrain(w, ui, 'barracks', 'medic', 'TRAIN MEDIC', 'military');
          }
          return null;
        },
        getBeacon: (w) => {
          const rax = findTeamBuilding(w, 0, 'barracks');
          return rax ? { x: rax.x, y: rax.y, label: 'Tap Barracks' } : null;
        },
        isDone: (w) =>
          countTeamUnits(w, 0, (e) => e.typeId === 'marine') >= 2 &&
          countTeamUnits(w, 0, (e) => e.typeId === 'medic') >= 1,
      },
      {
        id: 'build_techlab',
        title: 'Filter & Build Tech Lab',
        instruction:
          'Tap the Science filter in Base & Build, then place a Tech Lab for permanent upgrades.',
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 150);
            w.teams[0].gas = Math.max(w.teams[0].gas, 100);
          }
        },
        getUiTarget: (_w, ui) => this._guideBuild(ui, 'techlab', 'science'),
        getBeacon: (w) => this._beaconNearHq(w, 'techlab', 60, -80, 'Build Tech Lab'),
        isDone: (w) => Boolean(findTeamBuilding(w, 0, 'techlab')),
      },
      {
        id: 'research_upgrade',
        title: 'Research an Upgrade',
        instruction:
          'Tap your Tech Lab and research any permanent mech upgrade (Pulse Munitions, Exo-Plating, or Optics).',
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 200);
            w.teams[0].gas = Math.max(w.teams[0].gas, 150);
          }
        },
        getUiTarget: (w, ui) => this._guideBuildingResearch(w, ui, 'techlab'),
        getBeacon: (w) => {
          const lab = findTeamBuilding(w, 0, 'techlab');
          return lab
            ? { x: lab.x, y: lab.y, label: lab.isConstructed ? 'Research Tech' : 'Building Tech Lab...' }
            : null;
        },
        isDone: (w) => (w?.teams?.[0]?.upgrades || []).length >= 1,
      },
      {
        id: 'build_factory_tank',
        title: 'Build Factory & Mecha Tank',
        instruction:
          'Military filter -> build a Factory -> tap it to build a heavy Mecha Tank (ground splash)!',
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 360);
            w.teams[0].gas = Math.max(w.teams[0].gas, 220);
          }
        },
        getUiTarget: (w, ui) => {
          const fac = findTeamBuilding(w, 0, 'factory');
          const tanksTotal =
            countTeamUnits(w, 0, (e) => e.typeId === 'tank') + countQueuedUnits(fac, 'tank');
          return tanksTotal < 1
            ? this._guideBuildingTrain(w, ui, 'factory', 'tank', 'BUILD TANK', 'military')
            : null;
        },
        getBeacon: (w) => {
          const fac = findTeamBuilding(w, 0, 'factory');
          if (fac) {
            return { x: fac.x, y: fac.y, label: fac.isConstructed ? 'Build Mecha Tank' : 'Building Factory...' };
          }
          return this._beaconNearHq(w, 'factory', -75, -100, 'Build Factory');
        },
        isDone: (w) => countTeamUnits(w, 0, (e) => e.typeId === 'tank') >= 1,
      },
      {
        id: 'build_starport_wraith',
        title: 'Build Sky Hangar & Interceptor',
        instruction:
          'Military filter -> build a Sky Hangar -> build a flying Interceptor! Air units fly over cliffs.',
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 360);
            w.teams[0].gas = Math.max(w.teams[0].gas, 220);
          }
        },
        getUiTarget: (w, ui) => {
          const port = findTeamBuilding(w, 0, 'starport');
          const wraithsTotal =
            countTeamUnits(w, 0, (e) => e.typeId === 'wraith') + countQueuedUnits(port, 'wraith');
          return wraithsTotal < 1
            ? this._guideBuildingTrain(w, ui, 'starport', 'wraith', 'BUILD INTERCEPTOR', 'military')
            : null;
        },
        getBeacon: (w) => {
          const port = findTeamBuilding(w, 0, 'starport');
          if (port) {
            return { x: port.x, y: port.y, label: port.isConstructed ? 'Build Interceptor' : 'Building Hangar...' };
          }
          return this._beaconNearHq(w, 'starport', 72, -108, 'Build Sky Hangar');
        },
        isDone: (w) => countTeamUnits(w, 0, (e) => e.typeId === 'wraith') >= 1,
      },
      {
        id: 'build_defense_salvage',
        title: 'Static Defense & Salvage',
        instruction: (w) => {
          if (this._builtTurretInStep || findTeamBuilding(w, 0, 'turret')) {
            return 'Sentry placed! Tap your Rocket Sentry and press Salvage for a 75% refund.';
          }
          return 'Open Defense filter and place a Rocket Sentry (auto-fires at Ground + Air enemies).';
        },
        onEnter: (w) => {
          this._builtTurretInStep = Boolean(findTeamBuilding(w, 0, 'turret'));
          this._salvagedBuilding = false;
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 150);
          }
        },
        getUiTarget: (w, ui) => {
          const turret = findTeamBuilding(w, 0, 'turret');
          if (!turret && !this._builtTurretInStep) {
            return this._guideBuild(ui, 'turret', 'defense');
          }
          if (
            turret &&
            ui?.activeTab === 'base' &&
            ui?.baseSubMode === 'building' &&
            ui?.selectedBuildingId === turret.id
          ) {
            return { selector: '[data-action="salvage"]', label: 'SALVAGE 75%' };
          }
          return null;
        },
        getBeacon: (w) => {
          const turret = findTeamBuilding(w, 0, 'turret');
          if (turret) {
            return { x: turret.x, y: turret.y, label: 'Tap -> Salvage' };
          }
          if (this._builtTurretInStep) return null;
          return this._beaconNearHq(w, 'turret', 0, -110, 'Build Rocket Sentry');
        },
        isDone: (w) => {
          if (findTeamBuilding(w, 0, 'turret')) {
            this._builtTurretInStep = true;
          }
          return this._builtTurretInStep && this._salvagedBuilding;
        },
      },
    ];
  }

  _buildPart3Steps() {
    return [
      {
        id: 'learn_win_conditions',
        title: 'Match Phases & Win Rules',
        instruction:
          'Hold the Match Clock to inspect Match Phases (Overtime & Tiebreaker) and Win Conditions!',
        onEnter: () => {
          this._inspectedClock = false;
        },
        getUiTarget: () => ({ selector: '[data-hud-info="clock"]', label: 'HOLD' }),
        getBeacon: (w) => {
          const enemyHq = getTeamHq(w, 1);
          return enemyHq ? { x: enemyHq.x, y: enemyHq.y, label: 'Win: Destroy HQ' } : null;
        },
        isDone: () => this._inspectedClock,
      },
      {
        id: 'army_micro_tools',
        title: 'Split 50%, Squad A & Move',
        instruction: () => {
          if (!this._usedHalfSplit) {
            return 'Open ARMY and tap 50% to split half your troops into a separate flanking squad!';
          }
          if (!this._assignedSplitSquadA) {
            return 'Half selected! Now tap Sq A to save this split half as Squad A.';
          }
          if (!this._triedMoveOrder) {
            return 'Squad A saved! Now tap Move to try clean retreat mode (units disengage without stopping).';
          }
          return 'Important: tap A-Move to switch back so your troops fight enemies automatically!';
        },
        onEnter: (w) => {
          this._usedSquadOrSubset = false;
          this._usedHalfSplit = false;
          this._assignedSplitSquadA = false;
          this._usedOrderChip = false;
          this._triedMoveOrder = false;
          this._returnedToAttackMove = false;
          if (countTeamUnits(w, 0, (e) => !e.isWorker) < 4) {
            spawnUnitsNearHq(w, 0, 'marine', 4);
          }
        },
        getUiTarget: (_w, ui) => {
          if (ui?.activeTab !== 'army') {
            return { selector: '#tab-army', label: 'OPEN ARMY' };
          }
          if (!ui?.hasSelectedArmy) {
            return { selector: '[data-troop-type="__all__"]', label: 'ALL ARMY' };
          }
          if (!this._usedHalfSplit) {
            return { selector: '[data-subset="half"]', label: 'TAP 50%' };
          }
          if (!this._assignedSplitSquadA) {
            return { selector: '#btn-assign-squad-a', label: 'SAVE SQ A' };
          }
          if (!this._triedMoveOrder) {
            return { selector: '[data-order="move"]', label: 'TRY MOVE' };
          }
          return { selector: '[data-order="attack_move"]', label: 'BACK TO A-MOVE' };
        },
        getBeacon: () => null,
        isDone: () =>
          this._usedHalfSplit &&
          this._assignedSplitSquadA &&
          this._triedMoveOrder &&
          this._returnedToAttackMove,
      },
      {
        id: 'capture_watchtower',
        title: 'Capture Center Watchtower',
        instruction:
          'Send your army to hold the central Watchtower (1.5s) — clears Fog & adds +1.4 Energy/s!',
        getUiTarget: (_w, ui) => this._guideArmyTab(ui),
        getBeacon: (w) =>
          w.watchtower ? { x: w.watchtower.x, y: w.watchtower.y, label: 'Hold Watchtower' } : null,
        isDone: (w) => w?.watchtower?.ownerTeam === 0,
      },
      {
        id: 'contest_mid_gold',
        title: 'Clear Enemy Gold Miners (+12)',
        instruction:
          'Enemy Root-Tenders & guards are holding mid-map Gold (+12)! March your army there and clear them out!',
        onEnter: (w) => {
          this._goldGuardIds = [];
          const hq = getTeamHq(w, 0);
          const gold = getNearestResource(w, 'gold_mineral', hq?.x ?? 270, hq?.y ?? 840);
          if (!gold || typeof w._createUnitEntity !== 'function') return;
          const inward = gold.x < WORLD_WIDTH * 0.5 ? 1 : -1;
          const droneOffsets = [
            [inward * 18, -12],
            [inward * 18, 14],
          ];
          for (const [dx, dy] of droneOffsets) {
            const d = w._createUnitEntity(
              1,
              'drone',
              clamp(gold.x + dx, 24, WORLD_WIDTH - 24),
              clamp(gold.y + dy, 40, WORLD_HEIGHT - 40)
            );
            if (d) {
              d.order = ORDER_TYPES.HOLD;
              d.wantsMove = false;
              d.facing = Math.atan2(gold.y - d.y, gold.x - d.x);
              this._goldGuardIds.push(d.id);
            }
          }
          const guardOffsets = [
            [inward * 36, -16],
            [inward * 36, 18],
          ];
          for (const [dx, dy] of guardOffsets) {
            const g = w._createUnitEntity(
              1,
              'bugling',
              clamp(gold.x + dx, 24, WORLD_WIDTH - 24),
              clamp(gold.y + dy, 40, WORLD_HEIGHT - 40)
            );
            if (g) {
              g.order = ORDER_TYPES.HOLD;
              g.wantsMove = false;
              this._goldGuardIds.push(g.id);
            }
          }
        },
        getUiTarget: (_w, ui) => this._guideArmyTab(ui),
        getBeacon: (w) => {
          const alive = (w?.entities || []).filter(
            (e) => this._goldGuardIds.includes(e.id) && !e.isDead && e.hp > 0
          );
          if (alive.length > 0) {
            const cx = alive.reduce((s, e) => s + e.x, 0) / alive.length;
            const cy = alive.reduce((s, e) => s + e.y, 0) / alive.length;
            return { x: cx, y: cy, label: `Clear Gold Enemies (${alive.length})` };
          }
          const hq = getTeamHq(w, 0);
          const gold = getNearestResource(w, 'gold_mineral', hq?.x ?? 270, hq?.y ?? 840);
          if (!gold) return null;
          const bx = clamp(gold.x < WORLD_WIDTH * 0.5 ? gold.x + 28 : gold.x - 28, 30, WORLD_WIDTH - 30);
          return { x: bx, y: clamp(gold.y, 30, WORLD_HEIGHT - 30), label: 'Secure Mid Gold (+12)' };
        },
        isDone: (w) => {
          if (this._goldGuardIds.length > 0) {
            return !this._goldGuardIds.some((id) => {
              const ent = w.getEntityById ? w.getEntityById(id) : (w.entities || []).find((e) => e.id === id);
              return ent && !ent.isDead && ent.hp > 0;
            });
          }
          const goldNodes = (w?.resources || []).filter(
            (r) => r.kind === 'gold_mineral' && (r.amount == null || r.amount > 0)
          );
          const playerUnits = (w?.entities || []).filter(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isDead && e.hp > 0
          );
          return goldNodes.some((g) => playerUnits.some((u) => Math.hypot(u.x - g.x, u.y - g.y) <= 95));
        },
      },
      {
        id: 'expand_gold_base',
        title: 'Expand & Build Gold Worker',
        instruction: (w) => {
          const expBase = this._findExpansionBase(w);
          if (!expBase) {
            return 'Gold flank is clear! Build a 2nd Citadel Core beside the Gold Crystals!';
          }
          if (!expBase.isConstructed) {
            return 'Building your 2nd Citadel Core by the Gold Crystals...';
          }
          if (countQueuedUnits(expBase, 'scv') > 0) {
            return 'Building a Worker Bot at your Gold Base — watch it auto-mine +12 Gold!';
          }
          return '2nd Base ready! Tap your new Citadel Core and build 1 Worker Bot to mine +12 Gold!';
        },
        onEnter: (w) => {
          this._expBaseId = null;
          this._expScvQueuedAtBase = false;
          this._expScvTrained = false;
          this._expWorkerCountAtBuild = null;
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 420);
          }
        },
        getUiTarget: (w, ui) => {
          const expBase = this._findExpansionBase(w);
          if (!expBase) return this._guideBuild(ui, 'cc', 'base');
          if (!expBase.isConstructed || countQueuedUnits(expBase, 'scv') > 0) return null;
          if (
            ui?.activeTab === 'base' &&
            ui?.baseSubMode === 'building' &&
            ui?.selectedBuildingId === expBase.id
          ) {
            return { selector: '[data-train-unit="scv"]', label: 'BUILD WORKER' };
          }
          return null;
        },
        getBeacon: (w) => {
          const expBase = this._findExpansionBase(w);
          if (expBase) {
            return {
              x: expBase.x,
              y: expBase.y,
              label: !expBase.isConstructed
                ? 'Building 2nd HQ...'
                : countQueuedUnits(expBase, 'scv') > 0
                  ? 'Building Gold Worker...'
                  : 'Tap 2nd HQ -> Worker Bot',
            };
          }
          const hints = (w?.map?.expansionHints || []).filter((h) => h.team === 0);
          for (const h of hints) {
            const chk = w.canPlaceBuilding?.(0, 'cc', h.tileX, h.tileY);
            if (chk?.ok) {
              return {
                x: (h.tileX + 1.5) * TILE_SIZE,
                y: (h.tileY + 1.5) * TILE_SIZE,
                label: 'Build 2nd HQ Here',
              };
            }
          }
          if (hints[0]) {
            return {
              x: (hints[0].tileX + 1.5) * TILE_SIZE,
              y: (hints[0].tileY + 1.5) * TILE_SIZE,
              label: 'Build 2nd HQ Here',
            };
          }
          return null;
        },
        isDone: (w) => {
          const expBase = this._findExpansionBase(w);
          if (!expBase) return false;
          if (this._expBaseId !== expBase.id) {
            this._expBaseId = expBase.id;
            this._expWorkerCountAtBuild = countTeamUnits(w, 0, (e) => e.isWorker);
          }
          if (!expBase.isConstructed) return false;
          if (countQueuedUnits(expBase, 'scv') > 0) {
            this._expScvQueuedAtBase = true;
          }
          const curWorkers = countTeamUnits(w, 0, (e) => e.isWorker);
          if (
            this._expScvQueuedAtBase &&
            countQueuedUnits(expBase, 'scv') === 0 &&
            curWorkers > (this._expWorkerCountAtBuild ?? 0)
          ) {
            this._expScvTrained = true;
          }
          return this._expScvTrained;
        },
      },
      {
        id: 'use_commander_power',
        title: 'Spend Watchtower Energy',
        instruction:
          'Tap Orbital Recon (reveals Fog) or Mega Worker Drop (super-miner) in the HUD, then tap the map!',
        onEnter: (w) => {
          this._usedCommandAbility = false;
          if (w?.teams?.[0]) {
            w.teams[0].energy = Math.max(w.teams[0].energy, 65);
            if (w.teams[0].commandCooldowns) {
              w.teams[0].commandCooldowns.scanner_sweep = 0;
              w.teams[0].commandCooldowns.mule_drop = 0;
            }
          }
        },
        getUiTarget: (_w, ui) =>
          !ui?.targetingAbility ? { selector: '#btn-power-0', label: 'TAP POWER' } : null,
        getBeacon: (w) => {
          const enemyHq = getTeamHq(w, 1);
          return enemyHq ? { x: enemyHq.x, y: enemyHq.y, label: 'Recon or Mega Worker' } : null;
        },
        isDone: (w) =>
          this._usedCommandAbility || (w.visionZones || []).some((z) => z.team === 0),
      },
      {
        id: 'use_unit_ability',
        title: 'Combat Drill: Win With Overdrive',
        instruction: () => {
          if (this._stimRetryReason === 'lost') {
            return 'Your Marines lost without Overdrive! 6 fresh Marines deployed at base — attack again and press OVERDRIVE during combat!';
          }
          if (this._stimRetryReason === 'no_stim') {
            return 'Try again using OVERDRIVE! Attack the 3 Briar-Vipers and tap OVERDRIVE in ARMY to feel its burst power.';
          }
          if (this._stimpackUsedInFight) {
            return 'Overdrive active! Watch your boosted Marines shred the 3 Briar-Vipers!';
          }
          return 'Attack the 3 Briar-Vipers north with your 6 Marines! Without Overdrive you lose — tap OVERDRIVE in ARMY to win!';
        },
        onEnter: (w) => {
          this._usedUnitAbility = false;
          this._stimpackUsedInFight = false;
          this._stimAttemptCount = 0;
          this._stimRetryReason = null;
          this._ensureStimMarineSquad(w, false);
          this._spawnStimChallengeHydralisks(w);
        },
        getUiTarget: (_w, ui) => {
          if (ui?.activeTab !== 'army') {
            return { selector: '#tab-army', label: 'OPEN ARMY' };
          }
          const isPartialSubset =
            ui?.subsetMode === 'half' ||
            ui?.subsetMode === 'scout' ||
            ui?.subsetMode === 'squadA' ||
            ui?.subsetMode === 'squadB';
          if (!ui?.hasSelectedArmy || isPartialSubset) {
            return { selector: '[data-troop-type="__all__"]', label: 'ALL ARMY' };
          }
          if (!this._stimpackUsedInFight) {
            return { selector: '[data-unit-ability-id="stimpack"]', label: 'USE OVERDRIVE' };
          }
          return null;
        },
        getBeacon: (w) => {
          const alive = (w?.entities || []).filter(
            (e) => this._stimChallengeIds.includes(e.id) && !e.isDead && e.hp > 0
          );
          if (alive.length === 0) return null;
          const cx = alive.reduce((s, e) => s + e.x, 0) / alive.length;
          const cy = alive.reduce((s, e) => s + e.y, 0) / alive.length;
          return {
            x: cx,
            y: cy,
            label: this._stimpackUsedInFight
              ? `Finish Briar-Vipers (${alive.length})`
              : `Attack + Overdrive (${alive.length})`,
          };
        },
        isDone: (w) => {
          const aliveMarines = (w?.entities || []).filter(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isDead && e.hp > 0 && e.typeId === 'marine'
          );
          if (aliveMarines.some((m) => (m.stimTimer || 0) > 0)) {
            this._stimpackUsedInFight = true;
          }
          const aliveHydras = (w?.entities || []).filter(
            (e) => this._stimChallengeIds.includes(e.id) && !e.isDead && e.hp > 0
          );

          if (aliveHydras.length === 0) {
            if (this._stimpackUsedInFight) {
              return true;
            }
            // Player must repeat until they beat the Hydralisks WITH Stimpack
            this._stimAttemptCount += 1;
            this._stimRetryReason = 'no_stim';
            this._ensureStimMarineSquad(w, false);
            this._spawnStimChallengeHydralisks(w);
            return false;
          }

          if (aliveMarines.length === 0) {
            // Marines lost -> auto-deploy 6 fresh Marines at Barracks/HQ and reset Hydralisks
            this._stimAttemptCount += 1;
            this._stimRetryReason = 'lost';
            this._stimpackUsedInFight = false;
            this._ensureStimMarineSquad(w, true);
            this._spawnStimChallengeHydralisks(w);
            return false;
          }

          // Guard against sending a split squad (e.g., 3 died, 3 sitting idle far away)
          if (aliveMarines.length < 4) {
            const hx = aliveHydras.reduce((s, e) => s + e.x, 0) / aliveHydras.length;
            const hy = aliveHydras.reduce((s, e) => s + e.y, 0) / aliveHydras.length;
            const allIdleFar = aliveMarines.every(
              (m) => !m.wantsMove && Math.hypot(m.x - hx, m.y - hy) > 210
            );
            if (allIdleFar) {
              this._stimAttemptCount += 1;
              this._stimRetryReason = 'lost';
              this._stimpackUsedInFight = false;
              this._ensureStimMarineSquad(w, true);
              this._spawnStimChallengeHydralisks(w);
            }
          }
          return false;
        },
      },
      {
        id: 'air_lesson_tanks',
        title: 'Ground vs Air: Tank Drill',
        instruction: () =>
          this._tanksSentAtAir
            ? 'Watch! Mecha Tanks only shoot Ground — they CANNOT hit flying Air units!'
            : 'New drill: your Factory rolled out 2 ground-only Mecha Tanks. Attack the flying Air squad north — see what happens!',
        onEnter: (w) => {
          // Clear leftover Step 7 Marines and challenge enemies so player has ONLY a ground-targeting army
          for (const id of this._stimChallengeIds) {
            const old = w.getEntityById ? w.getEntityById(id) : (w.entities || []).find((e) => e.id === id);
            if (old && !old.isDead) {
              old.hp = 0;
              old.isDead = true;
            }
          }
          this._stimChallengeIds = [];
          for (const e of w?.entities || []) {
            if (e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isDead && !e.isWorker) {
              e.hp = 0;
              e.isDead = true;
            }
          }

          this._lessonTankIds = [];
          this._airSquadIds = [];
          this._tanksSentAtAir = false;

          const fac = findTeamBuilding(w, 0, 'factory');
          const tanks = spawnUnitsNearBuilding(w, 0, fac, 'tank', 2);
          for (const t of tanks) {
            if (t) {
              t.hp = 80;
              t.order = ORDER_TYPES.IDLE;
              this._lessonTankIds.push(t.id);
            }
          }
          this._spawnAirLessonMutalisks(w, { hp: 125, tutorialFullDamage: true });
        },
        getUiTarget: (_w, ui) => {
          if (this._tanksSentAtAir) return null;
          return this._guideArmyTab(ui);
        },
        getBeacon: (w) => {
          const aliveAir = (w?.entities || []).filter(
            (e) => this._airSquadIds.includes(e.id) && !e.isDead && e.hp > 0
          );
          if (aliveAir.length === 0) return null;
          const cx = aliveAir.reduce((s, e) => s + e.x, 0) / aliveAir.length;
          const cy = aliveAir.reduce((s, e) => s + e.y, 0) / aliveAir.length;
          return { x: cx, y: cy, label: 'Attack Air w/ Tanks' };
        },
        isDone: (w) => {
          const aliveTanks = this._lessonTankIds.filter((id) => {
            const ent = w.getEntityById ? w.getEntityById(id) : (w.entities || []).find((e) => e.id === id);
            return ent && !ent.isDead && ent.hp > 0;
          });
          const aliveAir = this._airSquadIds.filter((id) => {
            const ent = w.getEntityById ? w.getEntityById(id) : (w.entities || []).find((e) => e.id === id);
            return ent && !ent.isDead && ent.hp > 0;
          });
          if (aliveTanks.length < this._lessonTankIds.length) {
            this._tanksSentAtAir = true;
          }
          return aliveTanks.length === 0 || aliveAir.length === 0;
        },
      },
      {
        id: 'air_lesson_counter',
        title: 'Build Sky Hangar & Air Counter',
        instruction: (w) => {
          const port = findTeamBuilding(w, 0, 'starport');
          if (!port) {
            return 'Ground-only Tanks cannot hit Air! Open Military in Build and build a Sky Hangar to build Air units.';
          }
          if (!port.isConstructed) {
            return 'Building your Sky Hangar... once ready, build 2 flying Interceptors to counter the enemy Air squad!';
          }
          const aliveWraiths = countTeamUnits(w, 0, (e) => e.typeId === 'wraith');
          const queuedWraiths = countQueuedUnits(port, 'wraith');
          if (aliveWraiths + queuedWraiths < 2) {
            return 'Sky Hangar ready! Tap your Sky Hangar and build 2 flying Interceptors (air-to-air fighters)!';
          }
          if (aliveWraiths < 2) {
            return 'Building your Interceptors at the Sky Hangar... get ready to intercept the Air squad!';
          }
          return 'Interceptors ready! Open ARMY, select your Air squad, and shoot down the enemy Canopy-Bats!';
        },
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 520);
            w.teams[0].gas = Math.max(w.teams[0].gas, 300);
          }
          this._airCounterStarportBuilt = Boolean(findTeamBuilding(w, 0, 'starport'));
          this._airCounterWraithTrained = countTeamUnits(w, 0, (e) => e.typeId === 'wraith') >= 1;
          this._spawnAirLessonMutalisks(w, { hp: 115, tutorialFullDamage: false });
          this._patrolIds = [...this._airSquadIds];
        },
        getUiTarget: (w, ui) => {
          const port = findTeamBuilding(w, 0, 'starport');
          if (!port) {
            return this._guideBuild(ui, 'starport', 'military');
          }
          if (!port.isConstructed) {
            return null;
          }
          const aliveWraiths = countTeamUnits(w, 0, (e) => e.typeId === 'wraith');
          const queuedWraiths = countQueuedUnits(port, 'wraith');
          if (aliveWraiths + queuedWraiths < 2) {
            return this._guideBuildingTrain(w, ui, 'starport', 'wraith', 'BUILD INTERCEPTOR', 'military');
          }
          if (aliveWraiths < 1) {
            return null;
          }
          return this._guideArmyTab(ui);
        },
        getBeacon: (w) => {
          const port = findTeamBuilding(w, 0, 'starport');
          if (!port) {
            return this._beaconNearHq(w, 'starport', 72, -108, 'Build Sky Hangar');
          }
          if (!port.isConstructed) {
            return { x: port.x, y: port.y, label: 'Building Hangar...' };
          }
          const aliveWraiths = countTeamUnits(w, 0, (e) => e.typeId === 'wraith');
          const queuedWraiths = countQueuedUnits(port, 'wraith');
          if (aliveWraiths < 2) {
            return {
              x: port.x,
              y: port.y,
              label:
                aliveWraiths + queuedWraiths < 2
                  ? `Build Interceptors (${aliveWraiths + queuedWraiths}/2)`
                  : `Building Interceptors (${aliveWraiths}/2)`,
            };
          }
          const alive = (w.entities || []).filter(
            (e) => this._airSquadIds.includes(e.id) && !e.isDead && e.hp > 0
          );
          if (alive.length === 0) return null;
          const cx = alive.reduce((s, e) => s + e.x, 0) / alive.length;
          const cy = alive.reduce((s, e) => s + e.y, 0) / alive.length;
          return { x: cx, y: cy, label: `Shoot Down Air (${alive.length})` };
        },
        isDone: (w) => {
          if (findTeamBuilding(w, 0, 'starport')) {
            this._airCounterStarportBuilt = true;
          }
          if (countTeamUnits(w, 0, (e) => e.typeId === 'wraith') >= 1) {
            this._airCounterWraithTrained = true;
          }
          const aliveAir = this._airSquadIds.filter((id) => {
            const ent = w.getEntityById ? w.getEntityById(id) : (w.entities || []).find((e) => e.id === id);
            return ent && !ent.isDead && ent.hp > 0;
          });
          if (aliveAir.length === 0) {
            if (this._airCounterStarportBuilt && this._airCounterWraithTrained) {
              return true;
            }
            // Keep the air encounter active until the player builds a Starport & Air units
            this._spawnAirLessonMutalisks(w, { hp: 115, tutorialFullDamage: false });
            this._patrolIds = [...this._airSquadIds];
          }
          return false;
        },
      },
      {
        id: 'destroy_hq',
        title: 'Destroy Enemy HQ to Win!',
        instruction:
          'March north and destroy the Enemy Main Base for instant Victory!',
        onEnter: (w) => {
          const enemyHq = getTeamHq(w, 1);
          if (enemyHq && enemyHq.hp > 360) {
            enemyHq.hp = 360;
          }
        },
        getUiTarget: (_w, ui) => this._guideArmyTab(ui),
        getBeacon: (w) => {
          const enemyHq = getTeamHq(w, 1);
          return enemyHq ? { x: enemyHq.x, y: enemyHq.y, label: 'Destroy Enemy HQ' } : null;
        },
        isDone: (w) => w.status === MATCH_STATUS.ENDED && w.winnerTeam === 0,
      },
    ];
  }

  _buildPart4Steps() {
    return [
      {
        id: 'swarm_creep',
        title: 'Spread Glowing Bio-Roots',
        instruction:
          'Verdant Bio-Roots grant +22% speed and +4 HP/s regen! Build an Amber Lantern (+10 Capacity).',
        getUiTarget: (_w, ui) => this._guideBuild(ui, 'biopod'),
        getBeacon: (w) => this._beaconNearHq(w, 'biopod', 86, -54, 'Build Amber Lantern'),
        isDone: (w) => Boolean(findTeamBuilding(w, 0, 'biopod')),
      },
      {
        id: 'swarm_pool_buglings',
        title: 'Spawn Twin Thorn-Hounds',
        instruction:
          'Build a Briar Nursery and grow 4 Thorn-Hounds — every order spawns 2 fast melee Thorn-Hounds!',
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 300);
          }
        },
        getUiTarget: (w, ui) => {
          const pool = findTeamBuilding(w, 0, 'pool');
          const buglingsTotal =
            countTeamUnits(w, 0, (e) => e.typeId === 'bugling') +
            countQueuedUnits(pool, 'bugling') * 2;
          return buglingsTotal < 4
            ? this._guideBuildingTrain(w, ui, 'pool', 'bugling', 'SPAWN x2', 'military')
            : null;
        },
        getBeacon: (w) => {
          const pool = findTeamBuilding(w, 0, 'pool');
          if (pool) {
            return { x: pool.x, y: pool.y, label: pool.isConstructed ? 'Train Thorn-Hounds (x2)' : 'Growing Nursery...' };
          }
          return this._beaconNearHq(w, 'pool', -86, -62, 'Build Briar Nursery');
        },
        isDone: (w) => countTeamUnits(w, 0, (e) => e.typeId === 'bugling') >= 4,
      },
      {
        id: 'swarm_warren_roach',
        title: 'Grow Armored Turtle-Boars',
        instruction:
          'Build a Moss Burrow and grow a Turtle-Boar — tough ranged bruisers with Root Burrow!',
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 320);
            w.teams[0].gas = Math.max(w.teams[0].gas, 120);
          }
        },
        getUiTarget: (w, ui) => {
          const warren = findTeamBuilding(w, 0, 'warren');
          const roachesTotal =
            countTeamUnits(w, 0, (e) => e.typeId === 'roach') + countQueuedUnits(warren, 'roach');
          return roachesTotal < 1
            ? this._guideBuildingTrain(w, ui, 'warren', 'roach', 'GROW BOAR', 'military')
            : null;
        },
        getBeacon: (w) => {
          const warren = findTeamBuilding(w, 0, 'warren');
          if (warren) {
            return { x: warren.x, y: warren.y, label: warren.isConstructed ? 'Grow Turtle-Boar' : 'Growing Burrow...' };
          }
          return this._beaconNearHq(w, 'warren', 78, -96, 'Build Moss Burrow');
        },
        isDone: (w) => countTeamUnits(w, 0, (e) => e.typeId === 'roach') >= 1,
      },
      {
        id: 'swarm_evo_mutation',
        title: 'Mutate at Mutagen Grove',
        instruction:
          'Science filter -> build Mutagen Grove -> research any Verdant mutation upgrade!',
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 260);
            w.teams[0].gas = Math.max(w.teams[0].gas, 160);
          }
        },
        getUiTarget: (w, ui) => this._guideBuildingResearch(w, ui, 'evo'),
        getBeacon: (w) => {
          const evo = findTeamBuilding(w, 0, 'evo');
          if (evo) {
            return { x: evo.x, y: evo.y, label: evo.isConstructed ? 'Mutate Upgrade' : 'Growing Grove...' };
          }
          return this._beaconNearHq(w, 'evo', 24, -104, 'Build Mutagen Grove');
        },
        isDone: (w) => (w?.teams?.[0]?.upgrades || []).length >= 1,
      },
      {
        id: 'swarm_powers',
        title: 'Trigger Overgrowth / Spore Owl',
        instruction:
          'Tap Wild Overgrowth (army-wide speed & attack burst) or Spore Owl (scout Fog) in the HUD!',
        onEnter: (w) => {
          this._usedCommandAbility = false;
          this._usedSwarmFrenzy = false;
          if (w?.teams?.[0]) {
            w.teams[0].energy = Math.max(w.teams[0].energy, 65);
            if (w.teams[0].commandCooldowns) {
              w.teams[0].commandCooldowns.watcher_spore = 0;
              w.teams[0].commandCooldowns.swarm_frenzy = 0;
            }
          }
        },
        getUiTarget: () => ({ selector: '#btn-power-1', label: 'TAP OVERGROWTH' }),
        getBeacon: (w) => {
          if (this._lastUiState?.targetingAbility?.kind !== 'command') return null;
          const enemyHq = getTeamHq(w, 1);
          return enemyHq ? { x: enemyHq.x, y: enemyHq.y, label: 'Cast Verdant Power' } : null;
        },
        isDone: (w) =>
          this._usedSwarmFrenzy ||
          this._usedCommandAbility ||
          (w?.teams?.[0]?.frenzyTimer || 0) > 0 ||
          (w?.visionZones || []).some((z) => z.team === 0),
      },
      {
        id: 'swarm_skirmish',
        title: 'Overrun the Vanguard Patrol!',
        instruction:
          'March your Thorn-Hounds & Turtle-Boars north and wipe out the Vanguard patrol!',
        onEnter: (w) => {
          if (countTeamUnits(w, 0, (e) => !e.isWorker) < 4) {
            spawnUnitsNearHq(w, 0, 'bugling', 4);
            spawnUnitsNearHq(w, 0, 'roach', 1);
          }
          this._patrolIds = typeof w.spawnTutorialPatrol === 'function' ? w.spawnTutorialPatrol() : [];
        },
        getUiTarget: (_w, ui) => this._guideArmyTab(ui),
        getBeacon: (w) => {
          const alive = (w.entities || []).filter(
            (e) => this._patrolIds.includes(e.id) && !e.isDead && e.hp > 0
          );
          if (alive.length === 0) return null;
          const cx = alive.reduce((s, e) => s + e.x, 0) / alive.length;
          const cy = alive.reduce((s, e) => s + e.y, 0) / alive.length;
          return { x: cx, y: cy, label: `Overrun Patrol (${alive.length})` };
        },
        isDone: (w) => {
          if (this._patrolIds.length === 0) return true;
          return !this._patrolIds.some((id) => {
            const ent = w.getEntityById ? w.getEntityById(id) : (w.entities || []).find((e) => e.id === id);
            return ent && !ent.isDead && ent.hp > 0;
          });
        },
      },
    ];
  }

  _buildPart5Steps() {
    return [
      {
        id: 'lotus_shrine',
        title: 'Build Forward Spirit Shrine',
        instruction:
          'Lotus units have regenerating Chi Shields! Build a Spirit Shrine (+10 Capacity & Warp beacon).',
        getUiTarget: (_w, ui) => this._guideBuild(ui, 'shrine'),
        getBeacon: (w) => this._beaconNearHq(w, 'shrine', 86, -54, 'Build Spirit Shrine'),
        isDone: (w) => Boolean(findTeamBuilding(w, 0, 'shrine')),
      },
      {
        id: 'lotus_set_warp',
        title: 'Set Up Spirit Warp-In',
        instruction:
          "Build a Lotus Sanctum, tap Set Warp, then tap inside your Spirit Shrine's Magenta Aura!",
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 360);
            w.teams[0].gas = Math.max(w.teams[0].gas, 120);
          }
        },
        getUiTarget: (w, ui) => {
          const sanctum = findTeamBuilding(w, 0, 'sanctum');
          if (!sanctum) return this._guideBuild(ui, 'sanctum', 'military');
          const selB =
            ui?.activeTab === 'base' && ui?.baseSubMode === 'building' && ui?.selectedBuildingId
              ? (w?.entities || []).find(
                  (e) =>
                    e.id === ui.selectedBuildingId &&
                    e.team === 0 &&
                    e.kind === ENTITY_KINDS.BUILDING &&
                    !e.isDead &&
                    !e.isMainBase
                )
              : null;
          if (
            selB &&
            (selB.typeId === 'sanctum' || selB.typeId === 'astral_hall' || selB.typeId === 'pagoda')
          ) {
            if (!ui?.settingRally) {
              return { selector: '[data-action="set-rally"]', label: 'SET WARP' };
            }
            return null;
          }
          return null;
        },
        getBeacon: (w) => {
          const sanctum = findTeamBuilding(w, 0, 'sanctum');
          if (!sanctum) {
            return this._beaconNearHq(w, 'sanctum', -86, -62, 'Build Lotus Sanctum');
          }
          if (this._lastUiState?.settingRally) {
            const shrines = (w?.entities || []).filter(
              (e) =>
                e.team === 0 &&
                e.kind === ENTITY_KINDS.BUILDING &&
                !e.isDead &&
                e.hp > 0 &&
                e.isConstructed &&
                e.typeId === 'shrine'
            );
            let anchor = null;
            let bestDistSq = Infinity;
            for (const s of shrines) {
              const dSq = (s.x - WORLD_WIDTH / 2) ** 2 + (s.y - WORLD_HEIGHT / 2) ** 2;
              if (dSq < bestDistSq) {
                bestDistSq = dSq;
                anchor = s;
              }
            }
            if (!anchor) anchor = getTeamHq(w, 0);
            if (anchor) {
              return {
                x: clamp(anchor.x, 40, WORLD_WIDTH - 40),
                y: clamp(anchor.y - 45, 45, WORLD_HEIGHT - 45),
                label: 'Tap Warp Point',
              };
            }
          }
          const selSanctum =
            this._lastUiState?.activeTab === 'base' &&
            this._lastUiState?.baseSubMode === 'building' &&
            this._lastUiState?.selectedBuildingId === sanctum.id;
          if (selSanctum) return null;
          return { x: sanctum.x, y: sanctum.y, label: 'Select Sanctum' };
        },
        isDone: (w) => {
          const warpRadius = getFaction('lotus')?.warpRadius || 130;
          const anchors = (w?.entities || []).filter(
            (e) =>
              e.team === 0 &&
              e.kind === ENTITY_KINDS.BUILDING &&
              !e.isDead &&
              e.hp > 0 &&
              e.isConstructed &&
              (e.isWarpAnchor || e.typeId === 'shrine' || e.typeId === 'monastery')
          );
          if (anchors.length === 0) return false;
          return (w?.entities || []).some(
            (b) =>
              b.team === 0 &&
              b.kind === ENTITY_KINDS.BUILDING &&
              !b.isDead &&
              b.hp > 0 &&
              !b.isMainBase &&
              b.hasCustomRally &&
              b.rallyPoint &&
              anchors.some((a) => Math.hypot(b.rallyPoint.x - a.x, b.rallyPoint.y - a.y) <= warpRadius)
          );
        },
      },
      {
        id: 'lotus_sanctum_monks',
        title: 'Warp In Monks at Set Point',
        instruction:
          'Train 1 Acolyte (melee) and 1 Channeler (air + ground) — watch them warp straight to your beacon!',
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 360);
            w.teams[0].gas = Math.max(w.teams[0].gas, 120);
          }
        },
        getUiTarget: (w, ui) => {
          const sanctum = findTeamBuilding(w, 0, 'sanctum');
          const acoTotal =
            countTeamUnits(w, 0, (e) => e.typeId === 'acolyte') + countQueuedUnits(sanctum, 'acolyte');
          const chanTotal =
            countTeamUnits(w, 0, (e) => e.typeId === 'channeler') + countQueuedUnits(sanctum, 'channeler');
          if (acoTotal < 1) {
            return this._guideBuildingTrain(w, ui, 'sanctum', 'acolyte', 'TRAIN ACOLYTE', 'military');
          }
          if (chanTotal < 1) {
            return this._guideBuildingTrain(w, ui, 'sanctum', 'channeler', 'TRAIN CHANNELER', 'military');
          }
          return null;
        },
        getBeacon: (w) => {
          const sanctum = findTeamBuilding(w, 0, 'sanctum');
          if (sanctum) {
            return { x: sanctum.x, y: sanctum.y, label: sanctum.isConstructed ? 'Train Monks' : 'Warping Sanctum...' };
          }
          return this._beaconNearHq(w, 'sanctum', -86, -62, 'Build Lotus Sanctum');
        },
        isDone: (w) =>
          countTeamUnits(w, 0, (e) => e.typeId === 'acolyte') >= 1 &&
          countTeamUnits(w, 0, (e) => e.typeId === 'channeler') >= 1,
      },
      {
        id: 'lotus_chrono_focus',
        title: 'Cast Chrono Focus / Eye',
        instruction:
          'Tap Chrono Focus (boosts all Lotus training & research for 12s) or Third Eye in the HUD!',
        onEnter: (w) => {
          this._usedCommandAbility = false;
          this._usedChronoFocus = false;
          if (w?.teams?.[0]) {
            w.teams[0].energy = Math.max(w.teams[0].energy, 65);
            if (w.teams[0].commandCooldowns) {
              w.teams[0].commandCooldowns.third_eye = 0;
              w.teams[0].commandCooldowns.chrono_meditation = 0;
            }
          }
        },
        getUiTarget: () => ({ selector: '#btn-power-1', label: 'TAP CHRONO' }),
        getBeacon: (w) => {
          if (this._lastUiState?.targetingAbility?.kind !== 'command') return null;
          const enemyHq = getTeamHq(w, 1);
          return enemyHq ? { x: enemyHq.x, y: enemyHq.y, label: 'Tap Map for Eye' } : null;
        },
        isDone: (w) =>
          this._usedChronoFocus ||
          this._usedCommandAbility ||
          (w?.teams?.[0]?.buffs?.chronoMeditationTimer || 0) > 0 ||
          (w?.visionZones || []).some((z) => z.team === 0),
      },
      {
        id: 'lotus_meditation_upgrade',
        title: 'Meditate on Chi Upgrades',
        instruction:
          'Science filter -> build a Meditation Hall -> research any Lotus Chi upgrade!',
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 280);
            w.teams[0].gas = Math.max(w.teams[0].gas, 180);
          }
        },
        getUiTarget: (w, ui) => this._guideBuildingResearch(w, ui, 'meditation'),
        getBeacon: (w) => {
          const med = findTeamBuilding(w, 0, 'meditation');
          if (med) {
            return { x: med.x, y: med.y, label: med.isConstructed ? 'Research Chi' : 'Warping Hall...' };
          }
          return this._beaconNearHq(w, 'meditation', 56, -98, 'Build Meditation Hall');
        },
        isDone: (w) => (w?.teams?.[0]?.upgrades || []).length >= 1,
      },
      {
        id: 'lotus_chi_blink',
        title: 'Teleport with Chi Blink',
        instruction:
          'Open ARMY -> select Acolytes -> tap Chi Blink -> tap the beacon to warp!',
        onEnter: (w) => {
          this._usedChiBlink = false;
          if (countTeamUnits(w, 0, (e) => e.typeId === 'acolyte') < 2) {
            spawnUnitsNearHq(w, 0, 'acolyte', 2);
          }
          for (const e of w?.entities || []) {
            if (e.team === 0 && e.typeId === 'acolyte' && !e.isDead) {
              e.abilityCooldown = 0;
            }
          }
        },
        getUiTarget: (_w, ui) => {
          if (ui?.activeTab !== 'army') {
            return { selector: '#tab-army', label: 'OPEN ARMY' };
          }
          if (!ui?.hasSelectedArmy) {
            return { selector: '[data-troop-type="acolyte"]', label: 'SELECT ACOLYTE' };
          }
          if (ui?.targetingAbility?.abilityId !== 'chi_blink') {
            return { selector: '[data-unit-ability-id="chi_blink"]', label: 'TAP CHI BLINK' };
          }
          return null;
        },
        getBeacon: (w) => {
          const aco = (w?.entities || []).find(
            (e) => e.team === 0 && !e.isDead && e.typeId === 'acolyte'
          );
          const bx = clamp(aco?.x ?? 270, 40, WORLD_WIDTH - 40);
          const by = clamp((aco?.y ?? 700) - 75, 45, WORLD_HEIGHT - 45);
          return { x: bx, y: by, label: 'Blink Here' };
        },
        isDone: (w) =>
          this._usedChiBlink ||
          (w?.effects || []).some((fx) => fx.kind === 'chi_blink'),
      },
      {
        id: 'lotus_skirmish',
        title: 'Test Chi Shields in Combat!',
        instruction:
          'March your Lotus monks into the patrol — watch magenta Chi Shields absorb hits and recharge!',
        onEnter: (w) => {
          if (countTeamUnits(w, 0, (e) => !e.isWorker) < 4) {
            spawnUnitsNearHq(w, 0, 'acolyte', 2);
            spawnUnitsNearHq(w, 0, 'channeler', 2);
            spawnUnitsNearHq(w, 0, 'sage', 1);
          }
          this._patrolIds = typeof w.spawnTutorialPatrol === 'function' ? w.spawnTutorialPatrol() : [];
        },
        getUiTarget: (_w, ui) => this._guideArmyTab(ui),
        getBeacon: (w) => {
          const alive = (w.entities || []).filter(
            (e) => this._patrolIds.includes(e.id) && !e.isDead && e.hp > 0
          );
          if (alive.length === 0) return null;
          const cx = alive.reduce((s, e) => s + e.x, 0) / alive.length;
          const cy = alive.reduce((s, e) => s + e.y, 0) / alive.length;
          return { x: cx, y: cy, label: `Overcome Patrol (${alive.length})` };
        },
        isDone: (w) => {
          if (this._patrolIds.length === 0) return true;
          return !this._patrolIds.some((id) => {
            const ent = w.getEntityById ? w.getEntityById(id) : (w.entities || []).find((e) => e.id === id);
            return ent && !ent.isDead && ent.hp > 0;
          });
        },
      },
    ];
  }

  _buildPart6Steps() {
    // Unassisted live match vs Academy Easy Bot: no hints, no UI pointers, no map beacons.
    return [
      {
        id: 'solo_bot_victory',
        title: 'Solo Battle vs Easy Bot',
        instruction: '',
        getUiTarget: () => null,
        getBeacon: () => null,
        isDone: (w) => w?.status === MATCH_STATUS.ENDED && w?.winnerTeam === 0,
      },
    ];
  }

  get currentStep() {
    if (this.finished || this.stepIndex >= this.steps.length) return null;
    return this.steps[this.stepIndex];
  }

  onHudInfoOpened(key) {
    this._inspectedHud = true;
    if (key === 'clock') {
      this._inspectedClock = true;
      this._inspectedPowerOrClock = true;
    }
    if (key === 'power_0' || key === 'power_1') {
      this._inspectedPowerOrClock = true;
    }
  }

  onBuildingSelected(buildingId) {
    if (buildingId != null) {
      this._buildingInspected = true;
    }
  }

  onUnitSelectedOnMap(unitIds, isDrag = false) {
    if (Array.isArray(unitIds) && unitIds.length > 0) {
      if (this._tourDeselected) {
        this._tourMapSelected = true;
      }
      if (isDrag) {
        this._lassoSelected = true;
      }
    }
  }

  onLassoSelected(unitIds) {
    if (Array.isArray(unitIds) && unitIds.length > 0) {
      this._lassoSelected = true;
      if (this._tourDeselected) {
        this._tourMapSelected = true;
      }
    }
  }

  onArmyDeselected() {
    this._tourDeselected = true;
    this._deselectedForIdle = true;
    if (this._lassoSelected) {
      this._armyDeselected = true;
    }
  }

  onIdleWorkerButtonClicked(unitIds) {
    if (!Array.isArray(unitIds) || unitIds.length > 0) {
      this._deselectedForIdle = true;
      this._usedIdleWorkerBtn = true;
    }
  }

  onArmyMicroUsed(kind) {
    if (kind === 'half') {
      this._usedHalfSplit = true;
      this._usedSquadOrSubset = true;
    } else if (kind === 'subset_clear') {
      if (!this._assignedSplitSquadA) {
        this._usedHalfSplit = false;
      }
    } else if (kind === 'squad_a' || kind === 'squad') {
      this._usedSquadOrSubset = true;
      if (this._usedHalfSplit || this._lastUiState?.subsetMode === 'half') {
        this._usedHalfSplit = true;
        this._assignedSplitSquadA = true;
      }
    } else if (kind === 'subset' || kind === 'isolate') {
      this._usedSquadOrSubset = true;
    }
    if (kind === 'move' || kind === 'hold') {
      this._usedOrderChip = true;
      if (kind === 'move' && this._assignedSplitSquadA) {
        this._triedMoveOrder = true;
      }
    }
    if (kind === 'attack_move') {
      this._usedOrderChip = true;
      if (this._triedMoveOrder) {
        this._returnedToAttackMove = true;
      }
    }
  }

  onPlayerCommand(cmd) {
    if (!cmd) return;
    if (cmd.type === 'salvage') {
      this._salvagedBuilding = true;
    }
    if (cmd.type === 'assign_squad') {
      this._usedSquadOrSubset = true;
      if (
        cmd.squadName === 'A' &&
        (this._usedHalfSplit || this._lastUiState?.subsetMode === 'half')
      ) {
        this._usedHalfSplit = true;
        this._assignedSplitSquadA = true;
      }
    }
    if (
      cmd.type === 'train_unit' &&
      cmd.unitTypeId === 'scv' &&
      this._expBaseId &&
      cmd.buildingId === this._expBaseId
    ) {
      this._expScvQueuedAtBase = true;
    }
    if (cmd.type === 'command_ability') {
      this._usedCommandAbility = true;
      if (cmd.abilityId === 'swarm_frenzy') {
        this._usedSwarmFrenzy = true;
      }
      if (cmd.abilityId === 'chrono_meditation') {
        this._usedChronoFocus = true;
      }
    }
    if (cmd.type === 'unit_ability') {
      this._usedUnitAbility = true;
      if (cmd.abilityId === 'stimpack') {
        this._stimpackUsedInFight = true;
      }
      if (cmd.abilityId === 'chi_blink') {
        this._usedChiBlink = true;
      }
    }
    if (cmd.type === 'command_units' || cmd.type === 'order') {
      const ordType = cmd.order?.type ?? cmd.orderType;
      const unitIds = Array.isArray(cmd.unitIds) ? cmd.unitIds : [];
      const commandedUnits = unitIds
        .map((id) =>
          this.world?.getEntityById
            ? this.world.getEntityById(id)
            : (this.world?.entities || []).find((e) => e.id === id)
        )
        .filter((e) => e && e.team === 0 && !e.isDead);
      const commandedWorkers = commandedUnits.filter((e) => e.isWorker);
      const commandedCombat = commandedUnits.filter((e) => !e.isWorker);

      if (
        (ordType === ORDER_TYPES.MOVE ||
          ordType === ORDER_TYPES.ATTACK_MOVE ||
          ordType === ORDER_TYPES.ATTACK_TARGET) &&
        commandedCombat.length > 0
      ) {
        this._combatMoved = true;
        if (
          this._lessonTankIds.length > 0 &&
          commandedCombat.some((u) => this._lessonTankIds.includes(u.id))
        ) {
          this._tanksSentAtAir = true;
        }
      }
      if (ordType === ORDER_TYPES.HOLD || ordType === ORDER_TYPES.MOVE) {
        this._usedOrderChip = true;
      }

      if (
        (ordType === ORDER_TYPES.MOVE || ordType === ORDER_TYPES.ATTACK_MOVE) &&
        commandedWorkers.length > 0
      ) {
        this._scvMoved = true;
        this._movedScvId = commandedWorkers[0].id;
        this._movedScvIds = commandedWorkers.map((e) => e.id);
        const tx = cmd.order?.x ?? cmd.x;
        const ty = cmd.order?.y ?? cmd.y;
        this._scvMoveTarget =
          Number.isFinite(tx) && Number.isFinite(ty) ? { x: tx, y: ty } : null;
        this._scvMoveCmdTime = this.world?.time || 0;
      }

      if (ordType === ORDER_TYPES.HARVEST) {
        this._harvestOrdered = true;
        const resId = cmd.order?.targetResourceId ?? cmd.targetResourceId;
        const res =
          resId != null
            ? this.world?.getResourceById?.(resId) ||
              (this.world?.resources || []).find((r) => r.id === resId)
            : null;
        if (res?.kind === 'mineral' || res?.kind === 'gold_mineral') {
          this._mineralHarvestOrdered = true;
          this._mineralHarvestCmdTime = this.world?.time || 0;
          if (commandedWorkers.length > 0) {
            this._mineralHarvestWorkerIds = commandedWorkers.map((e) => e.id);
          }
        }
        if (res?.kind === 'gold_mineral') {
          this._goldHarvestOrdered = true;
          if (commandedWorkers.length > 0) {
            this._goldHarvestWorkerIds = commandedWorkers.map((e) => e.id);
          }
        }
      }
    }
  }

  getState(uiState = this._lastUiState) {
    if (uiState !== undefined && uiState !== null) {
      this._lastUiState = uiState;
    }
    const step = this.currentStep;
    const total = this.steps.length;
    const nextPartId = getNextTutorialPartId(this.partId);
    const active = !this.noAssistance && !this.dismissed && (this.finished || Boolean(step));
    const stepInstruction =
      typeof step?.instruction === 'function'
        ? step.instruction(this.world, this._lastUiState)
        : step?.instruction || '';
    const beacon =
      !this.finished && active && step?.getBeacon
        ? step.getBeacon(this.world, this._lastUiState)
        : null;
    let bannerPos = 'top';
    if (!this.finished && active) {
      if (typeof step?.getBannerPos === 'function') {
        bannerPos = step.getBannerPos(this.world, beacon) === 'bottom' ? 'bottom' : 'top';
      } else if (step?.bannerPos === 'bottom' || step?.bannerPos === 'top') {
        bannerPos = step.bannerPos;
      } else if (beacon && typeof beacon.y === 'number' && beacon.y < WORLD_HEIGHT * 0.48) {
        // Target is in upper/northern half -> dock tutorial panel at bottom so northern map stays clear
        bannerPos = 'bottom';
      } else {
        bannerPos = 'top';
      }
    }
    return {
      active,
      noAssistance: this.noAssistance,
      dismissed: this.dismissed,
      finished: this.finished,
      canGoBack: !this.finished && !this.noAssistance && !this.dismissed && this.stepIndex > 0,
      bannerPos,
      partId: this.partId,
      partNumber: this.part.number,
      totalParts: TUTORIAL_PARTS.length,
      partShortTitle: this.part.shortTitle,
      nextPartId,
      stepIndex: this.finished ? total - 1 : Math.min(this.stepIndex, total - 1),
      totalSteps: total,
      stepId: this.finished ? 'part_complete' : step?.id || 'complete',
      title: this.finished ? `Part ${this.part.number} Mastered!` : step?.title || 'Tutorial',
      instruction: this.finished
        ? nextPartId === 'part6_skirmish'
          ? 'Great work! Returning to Tutorial Menu so you can pick your race for Part 7...'
          : nextPartId
            ? `Great work! Starting ${getTutorialPart(nextPartId).title} in a moment...`
            : 'You completed the entire Starfront Academy! Launch a Bot or Online match!'
        : stepInstruction,
      beacon,
      uiTarget:
        !this.finished && active && step?.getUiTarget
          ? step.getUiTarget(this.world, this._lastUiState)
          : null,
    };
  }

  _advanceToNextStep(world, uiState = this._lastUiState) {
    if (uiState !== undefined && uiState !== null) {
      this._lastUiState = uiState;
    }
    const completedStep = this.currentStep;
    this.stepIndex += 1;
    if (this.stepIndex >= this.steps.length) {
      this.finished = true;
      return {
        advanced: true,
        finished: true,
        partCompleted: true,
        partId: this.partId,
        nextPartId: getNextTutorialPartId(this.partId),
        completedTitle: completedStep?.title || this.part.shortTitle,
        state: this.getState(this._lastUiState),
      };
    }

    const nextStep = this.steps[this.stepIndex];
    if (typeof nextStep?.onEnter === 'function') {
      nextStep.onEnter(world, this._lastUiState);
    }

    return {
      advanced: true,
      finished: false,
      partCompleted: false,
      partId: this.partId,
      nextPartId: getNextTutorialPartId(this.partId),
      completedTitle: completedStep?.title || 'Step',
      state: this.getState(this._lastUiState),
    };
  }

  update(world = this.world, uiState = this._lastUiState) {
    if (uiState !== undefined && uiState !== null) {
      this._lastUiState = uiState;
    }
    if (!world || this.finished) {
      return {
        advanced: false,
        finished: this.finished,
        partCompleted: false,
        state: this.getState(this._lastUiState),
      };
    }

    const step = this.currentStep;
    if (!step) {
      this.finished = true;
      return {
        advanced: false,
        finished: true,
        partCompleted: true,
        partId: this.partId,
        nextPartId: getNextTutorialPartId(this.partId),
        state: this.getState(this._lastUiState),
      };
    }

    if (!this.dismissed && world.status === MATCH_STATUS.ENDED && world.winnerTeam === 0) {
      this.stepIndex = this.steps.length;
      this.finished = true;
      return {
        advanced: true,
        finished: true,
        partCompleted: true,
        partId: this.partId,
        nextPartId: getNextTutorialPartId(this.partId),
        completedTitle: step.title || this.part.shortTitle,
        state: this.getState(this._lastUiState),
      };
    }

    if (step.isDone(world, this._lastUiState)) {
      return this._advanceToNextStep(world, this._lastUiState);
    }

    return {
      advanced: false,
      finished: false,
      partCompleted: false,
      state: this.getState(this._lastUiState),
    };
  }

  skipStep(world = this.world, uiState = this._lastUiState) {
    if (uiState !== undefined && uiState !== null) {
      this._lastUiState = uiState;
    }
    if (this.finished || this.dismissed) {
      return {
        advanced: false,
        finished: this.finished,
        partCompleted: false,
        state: this.getState(this._lastUiState),
      };
    }
    return this._advanceToNextStep(world, this._lastUiState);
  }

  prevStep(world = this.world, uiState = this._lastUiState) {
    if (uiState !== undefined && uiState !== null) {
      this._lastUiState = uiState;
    }
    if (this.finished || this.dismissed || this.noAssistance || this.stepIndex <= 0) {
      return {
        steppedBack: false,
        state: this.getState(this._lastUiState),
      };
    }
    this.stepIndex -= 1;
    const prev = this.steps[this.stepIndex];
    if (typeof prev?.onEnter === 'function') {
      prev.onEnter(world, this._lastUiState);
    }
    return {
      steppedBack: true,
      state: this.getState(this._lastUiState),
    };
  }

  dismiss() {
    this.dismissed = true;
    return this.getState();
  }

  restore(uiState = this._lastUiState) {
    if (uiState !== undefined && uiState !== null) {
      this._lastUiState = uiState;
    }
    this.dismissed = false;
    return this.getState(this._lastUiState);
  }
}
