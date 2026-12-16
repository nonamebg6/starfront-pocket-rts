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
    id: 'part1_building',
    number: 1,
    shortTitle: 'Resources & Building',
    title: 'Part 1: Resources & Building',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    icon: 'cat_base',
    summary: 'Minerals, Gold, Gas, Capacity & Barracks',
  }),
  Object.freeze({
    id: 'part2_army',
    number: 2,
    shortTitle: 'Army & Upgrades',
    title: 'Part 2: Army, Capacity & Upgrades',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    icon: 'cat_science',
    summary: 'Troop Roles, Capacity 30+, Tech Lab & Tanks',
  }),
  Object.freeze({
    id: 'part3_battling',
    number: 3,
    shortTitle: 'Battling & Winning',
    title: 'Part 3: Battling & Winning',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    icon: 'tab_army',
    summary: 'Win Rules, Lasso, Watchtower & HQ Push',
  }),
  Object.freeze({
    id: 'part4_factions',
    number: 4,
    shortTitle: 'Kryll Swarm Faction',
    title: 'Part 4: Kryll Swarm Faction',
    faction: 'swarm',
    enemyFaction: 'vanguard',
    icon: 'swarm',
    summary: 'Bio-Creep, Twin Buglings, Roaches & Frenzy',
  }),
  Object.freeze({
    id: 'part5_lotus',
    number: 5,
    shortTitle: 'Lotus Covenant Faction',
    title: 'Part 5: Lotus Covenant Faction',
    faction: 'lotus',
    enemyFaction: 'swarm',
    icon: 'lotus',
    summary: 'Chi Shields, Spirit Warp-In, Blink & Chrono',
  }),
]);

export const TUTORIAL_STEP_IDS = Object.freeze([
  'inspect_resources',
  'build_supply',
  'build_gas',
  'gather_gold',
  'build_barracks',
  'train_squad',
  'expand_supply',
  'build_techlab',
  'research_upgrade',
  'build_factory_tank',
  'learn_win_conditions',
  'lasso_select_deselect',
  'capture_watchtower',
  'contest_mid_gold',
  'use_commander_power',
  'use_unit_ability',
  'win_skirmish',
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
  return (
    (world?.resources || [])
      .filter((r) => r.kind === kind && (r.amount == null || r.amount > 0))
      .sort((a, b) => Math.hypot(a.x - nearX, a.y - nearY) - Math.hypot(b.x - nearX, b.y - nearY))[0] || null
  );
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
  const baseX = hq?.x ?? WORLD_WIDTH * 0.5;
  const baseY = clamp((hq?.y ?? WORLD_HEIGHT * 0.85) - 96, 80, WORLD_HEIGHT - 80);
  const spawned = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / Math.max(1, count)) * Math.PI - Math.PI * 0.5;
    const x = clamp(baseX + Math.sin(angle) * 28 + (i % 3) * 14 - 14, 40, WORLD_WIDTH - 40);
    const y = clamp(baseY - Math.floor(i / 3) * 22, 60, WORLD_HEIGHT - 60);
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
export function setupTutorialWorld(world, partId = 'part1_building') {
  if (!world || !world.teams?.[0]) return;
  const part = getTutorialPart(partId);
  const t0 = world.teams[0];

  if (part.id === 'part1_building') {
    t0.minerals = Math.max(t0.minerals, 220);
    t0.gas = Math.max(t0.gas, 0);
    t0.energy = Math.max(t0.energy, 35);
    finalizeWorldSetup(world);
    return;
  }

  if (part.id === 'part2_army') {
    t0.minerals = Math.max(t0.minerals, 520);
    t0.gas = Math.max(t0.gas, 280);
    t0.energy = Math.max(t0.energy, 40);
    placeCompletedBuilding(world, 0, 'depot', [[4, -2], [6, -2], [-5, -2]]);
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
    spawnUnitsNearHq(world, 0, 'marine', 4);
    spawnUnitsNearHq(world, 0, 'medic', 1);
    spawnUnitsNearHq(world, 0, 'tank', 1);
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
  }
}

export class TutorialController {
  constructor(world, playerFaction = 'vanguard', partId = 'part1_building') {
    this.world = world;
    this.part = getTutorialPart(partId);
    this.partId = this.part.id;
    this.playerFaction = this.part.faction || playerFaction || world?.teamFactions?.[0] || 'vanguard';

    this.stepIndex = 0;
    this.finished = false;
    this.dismissed = false;
    this._inspectedHud = false;
    this._inspectedClock = false;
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
    this._lastUiState = null;

    this.steps = this._buildStepsForPart(this.part.id);
    if (typeof this.steps[0]?.onEnter === 'function') {
      this.steps[0].onEnter(this.world);
    }
  }

  _beaconNearHq(w, buildingTypeId, dxPx, dyPx, label) {
    const spot = findOpenTileNearHq(w, 0, buildingTypeId, []);
    if (spot) {
      const f = getFaction(this.playerFaction);
      const bDef = f?.buildings?.[buildingTypeId];
      return {
        x: (spot.tileX + (bDef?.tileW || 2) * 0.5) * TILE_SIZE,
        y: (spot.tileY + (bDef?.tileH || 2) * 0.5) * TILE_SIZE,
        label,
      };
    }
    const hq = getTeamHq(w, 0);
    return {
      x: clamp((hq?.x ?? 270) + dxPx, 40, WORLD_WIDTH - 40),
      y: clamp((hq?.y ?? 840) + dyPx, 40, WORLD_HEIGHT - 40),
      label,
    };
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
    const sel = uiState?.selectedUnitIds;
    if (!sel || (typeof sel.size === 'number' && sel.size === 0)) return false;
    const selSet = sel instanceof Set ? sel : new Set(Array.isArray(sel) ? sel : []);
    return (w?.entities || []).some(
      (e) => e.team === 0 && !e.isDead && e.hp > 0 && e.isWorker && selSet.has(e.id)
    );
  }

  _buildStepsForPart(partId) {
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
    return this._buildPart1Steps();
  }

  _buildPart1Steps() {
    return [
      {
        id: 'inspect_resources',
        title: 'Inspect Resources',
        instruction:
          'Tap Minerals, Gas, Capacity, or Energy in the top bar to see what each does. Blue Crystals give +8 Minerals per SCV trip!',
        getUiTarget: () => ({ selector: '[data-hud-info="minerals"]', label: 'TAP HERE' }),
        getBeacon: (w) => {
          const hq = getTeamHq(w, 0);
          const min = getNearestResource(w, 'mineral', hq?.x ?? 270, hq?.y ?? 840);
          return min ? { x: min.x, y: min.y, label: 'Minerals (+8)' } : null;
        },
        isDone: () => this._inspectedHud,
      },
      {
        id: 'build_supply',
        title: 'Build Capacity Depot',
        instruction:
          'Tap or drag Capacity Depot onto open grass near your HQ to raise Troop Capacity and keep training units.',
        getUiTarget: (_w, ui) => this._guideBuild(ui, 'depot'),
        getBeacon: (w) => this._beaconNearHq(w, 'depot', 86, -54, 'Build Capacity Depot'),
        isDone: (w) => Boolean(findTeamBuilding(w, 0, 'depot')),
      },
      {
        id: 'build_gas',
        title: 'Build Refinery on Gas',
        instruction:
          'Advanced gear costs green Gas! Tap or drag Refinery onto the glowing Gas Geyser (auto-assigns 2 SCVs).',
        getUiTarget: (_w, ui) => this._guideBuild(ui, 'refinery'),
        getBeacon: (w) => {
          const hq = getTeamHq(w, 0);
          const gas = getNearestResource(w, 'gas', hq?.x ?? 270, hq?.y ?? 840);
          return gas ? { x: gas.x, y: gas.y, label: 'Place Refinery' } : null;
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
        instruction:
          'Rich Gold Crystals (+12/trip vs +8 blue) sit in mid-map flanks to draw players into contested territory! Select an SCV and tap a Gold Crystal.',
        onEnter: () => {
          this._harvestOrdered = false;
          this._goldHarvestOrdered = false;
        },
        getUiTarget: (w, ui) => {
          if (this._hasSelectedWorker(w, ui)) return null;
          if (ui?.activeTab !== 'army') {
            return { selector: '#tab-army', label: 'OPEN ARMY' };
          }
          return { selector: '[data-troop-type="scv"]', label: 'SELECT SCV' };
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
          'Tap the Military filter pill above the build strip, then tap or drag Barracks onto open grass to finish Part 1!',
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
          'Tap your Barracks, then train 2 Marines (1 Capacity, air + ground) and 1 Medic (2 Capacity, heals biological allies).',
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
        id: 'expand_supply',
        title: 'Expand Capacity to 30+',
        instruction:
          'Heavy units need high Troop Capacity! Build another Capacity Depot so your Capacity reaches at least 30.',
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 120);
          }
        },
        getUiTarget: (_w, ui) => this._guideBuild(ui, 'depot'),
        getBeacon: (w) => this._beaconNearHq(w, 'depot', 90, -70, 'Reach 30+ Capacity'),
        isDone: (w) => (w?.teams?.[0]?.supplyCap || 0) >= 30,
      },
      {
        id: 'build_techlab',
        title: 'Filter & Build Tech Lab',
        instruction:
          'Tap the Science filter pill in Base & Build, then place a Tech Lab to unlock permanent army upgrades.',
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
          'Tap your Tech Lab: Gauss Weapons (+2 dmg), Combat Shields (+15 bio HP), or Siege Calibrators (+range/dmg for Tanks)!',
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
        title: 'Build Factory & Siege Tank',
        instruction:
          'Open Military filter -> build a Factory -> tap it to train a heavy Siege Tank (4 Capacity, massive ground splash)!',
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
            ? this._guideBuildingTrain(w, ui, 'factory', 'tank', 'TRAIN TANK', 'military')
            : null;
        },
        getBeacon: (w) => {
          const fac = findTeamBuilding(w, 0, 'factory');
          if (fac) {
            return { x: fac.x, y: fac.y, label: fac.isConstructed ? 'Train Siege Tank' : 'Building Factory...' };
          }
          return this._beaconNearHq(w, 'factory', -75, -100, 'Build Factory');
        },
        isDone: (w) => countTeamUnits(w, 0, (e) => e.typeId === 'tank') >= 1,
      },
    ];
  }

  _buildPart3Steps() {
    return [
      {
        id: 'learn_win_conditions',
        title: 'Learn the Win Conditions',
        instruction:
          'Win by destroying ALL Enemy Main Bases! Tap the Match Clock above to see 3:30 2X Overtime & 4:30 Tiebreaker HQ-HP rules.',
        onEnter: () => {
          this._inspectedClock = false;
        },
        getUiTarget: () => ({ selector: '[data-hud-info="clock"]', label: 'TAP CLOCK' }),
        getBeacon: (w) => {
          const enemyHq = getTeamHq(w, 1);
          return enemyHq ? { x: enemyHq.x, y: enemyHq.y, label: 'Win: Destroy HQ' } : null;
        },
        isDone: () => this._inspectedClock,
      },
      {
        id: 'lasso_select_deselect',
        title: 'Lasso Select & Deselect',
        instruction: () =>
          this._lassoSelected
            ? 'Nice lasso! Now tap DESELECT below (or drag a box over empty ground) to clear your selection.'
            : 'Drag a box across your troops on the map to Lasso-Select them! (Works from any tab.)',
        onEnter: (w) => {
          this._lassoSelected = false;
          this._armyDeselected = false;
          if (countTeamUnits(w, 0, (e) => !e.isWorker) < 3) {
            spawnUnitsNearHq(w, 0, 'marine', 3);
          }
        },
        getUiTarget: (_w, ui) => {
          if (!this._lassoSelected) return null;
          if (ui?.activeTab !== 'army') {
            return { selector: '#tab-army', label: 'OPEN ARMY' };
          }
          if (ui?.hasSelectedArmy) {
            return { selector: '#btn-army-deselect', label: 'TAP DESELECT' };
          }
          return null;
        },
        getBeacon: (w) => {
          if (this._lassoSelected) return null;
          const combat = (w?.entities || []).filter(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isDead && e.hp > 0 && !e.isWorker
          );
          const pool =
            combat.length > 0
              ? combat
              : (w?.entities || []).filter(
                  (e) => e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isDead && e.hp > 0
                );
          if (pool.length === 0) return null;
          const cx = pool.reduce((s, e) => s + e.x, 0) / pool.length;
          const cy = pool.reduce((s, e) => s + e.y, 0) / pool.length;
          return { x: cx, y: cy, label: 'Drag Box Over Troops' };
        },
        isDone: () => this._lassoSelected && this._armyDeselected,
      },
      {
        id: 'capture_watchtower',
        title: 'Capture Center Watchtower',
        instruction:
          'The central Watchtower sparks mid-map fights! Open ARMY and hold its ring (1.5s) to clear 180px Fog & earn +1.4 Energy/s.',
        getUiTarget: (_w, ui) => this._guideArmyTab(ui),
        getBeacon: (w) =>
          w.watchtower ? { x: w.watchtower.x, y: w.watchtower.y, label: 'Hold Watchtower' } : null,
        isDone: (w) => w?.watchtower?.ownerTeam === 0,
      },
      {
        id: 'contest_mid_gold',
        title: 'Secure Mid-Map Gold (+12)',
        instruction:
          'Mid Gold flanks (+12/trip, 50% richer) make players engage! March your army to the Gold plateau (you can expand a 2nd HQ here too!).',
        getUiTarget: (_w, ui) => this._guideArmyTab(ui),
        getBeacon: (w) => {
          const hq = getTeamHq(w, 0);
          const gold = getNearestResource(w, 'gold_mineral', hq?.x ?? 270, hq?.y ?? 840);
          if (!gold) return null;
          const bx = clamp(gold.x < WORLD_WIDTH * 0.5 ? gold.x + 28 : gold.x - 28, 30, WORLD_WIDTH - 30);
          return { x: bx, y: clamp(gold.y, 30, WORLD_HEIGHT - 30), label: 'Secure Mid Gold (+12)' };
        },
        isDone: (w) => {
          const goldNodes = (w?.resources || []).filter(
            (r) => r.kind === 'gold_mineral' && (r.amount == null || r.amount > 0)
          );
          const playerUnits = (w?.entities || []).filter(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isDead && e.hp > 0
          );
          if (
            goldNodes.some((g) => playerUnits.some((u) => Math.hypot(u.x - g.x, u.y - g.y) <= 95))
          ) {
            return true;
          }
          const hqCount = (w?.entities || []).filter(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.BUILDING && e.isMainBase && !e.isDead
          ).length;
          return hqCount >= 2;
        },
      },
      {
        id: 'use_commander_power',
        title: 'Spend Watchtower Energy',
        instruction:
          'Holding Watchtowers charges Energy fast! Tap Radar Scan (reveals Fog) or M.U.L.E. Drop (orange super-miner) above, then tap the map.',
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
          return enemyHq ? { x: enemyHq.x, y: enemyHq.y, label: 'Scan or M.U.L.E.' } : null;
        },
        isDone: (w) =>
          this._usedCommandAbility || (w.visionZones || []).some((z) => z.team === 0),
      },
      {
        id: 'use_unit_ability',
        title: 'Trigger Army Skill',
        instruction:
          'Select your Marines (Stimpack: burst speed & fire) or Siege Tank (Siege Mode: artillery range) in ARMY and tap its skill!',
        onEnter: (w) => {
          this._usedUnitAbility = false;
          if (countTeamUnits(w, 0, (e) => e.typeId === 'marine' || e.typeId === 'tank') === 0) {
            spawnUnitsNearHq(w, 0, 'marine', 3);
            spawnUnitsNearHq(w, 0, 'tank', 1);
          }
        },
        getUiTarget: (_w, ui) => {
          if (ui?.activeTab !== 'army') {
            return { selector: '#tab-army', label: 'OPEN ARMY' };
          }
          if (!ui?.hasSelectedArmy) {
            return { selector: '[data-troop-type="__all__"]', label: 'ALL ARMY' };
          }
          return { selector: '.chip-ability:not(.hidden)', label: 'TAP SKILL' };
        },
        getBeacon: (w) => {
          const army = (w?.entities || []).filter(
            (e) => e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isDead && !e.isWorker
          );
          if (army.length === 0) return null;
          const cx = army.reduce((s, e) => s + e.x, 0) / army.length;
          const cy = army.reduce((s, e) => s + e.y, 0) / army.length;
          return { x: cx, y: cy, label: 'Tap Army Skill' };
        },
        isDone: (w) =>
          this._usedUnitAbility ||
          (w?.entities || []).some(
            (e) =>
              e.team === 0 &&
              e.kind === ENTITY_KINDS.UNIT &&
              !e.isDead &&
              (Boolean(e.isSieged) || (e.stimTimer || 0) > 0)
          ),
      },
      {
        id: 'win_skirmish',
        title: 'Crush the Patrol (A-Move)',
        instruction:
          'In A-Move: tap near enemies to focus fire (red ring) or tap far away to move/kite (green ring). Defeat the patrol!',
        onEnter: (w) => {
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
          return { x: cx, y: cy, label: `Patrol (${alive.length})` };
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
        title: 'Destroy Enemy HQ to Win!',
        instruction:
          'Primary Win Condition: destroy ALL Enemy Main Bases for instant Victory! (If tied past 3:30 Overtime, 4:30 Tiebreaker drains base HP.)',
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
        title: 'Spread Purple Bio-Creep',
        instruction:
          'Swarm buildings project purple Bio-Creep (110px): granting Swarm units +22% speed and +4 HP/s regen! Build a Bio-Pod.',
        getUiTarget: (_w, ui) => this._guideBuild(ui, 'biopod'),
        getBeacon: (w) => this._beaconNearHq(w, 'biopod', 86, -54, 'Build Bio-Pod'),
        isDone: (w) => Boolean(findTeamBuilding(w, 0, 'biopod')),
      },
      {
        id: 'swarm_pool_buglings',
        title: 'Hatch Twin Buglings',
        instruction:
          'Build a Spawning Pool and train Buglings — Swarm broods hatch 2 fast melee Buglings per order! Hatch 4 Buglings.',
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
            ? this._guideBuildingTrain(w, ui, 'pool', 'bugling', 'HATCH x2', 'military')
            : null;
        },
        getBeacon: (w) => {
          const pool = findTeamBuilding(w, 0, 'pool');
          if (pool) {
            return { x: pool.x, y: pool.y, label: pool.isConstructed ? 'Train Buglings (x2)' : 'Growing Pool...' };
          }
          return this._beaconNearHq(w, 'pool', -86, -62, 'Build Spawning Pool');
        },
        isDone: (w) => countTeamUnits(w, 0, (e) => e.typeId === 'bugling') >= 4,
      },
      {
        id: 'swarm_warren_roach',
        title: 'Breed Armored Roaches',
        instruction:
          'Build a Roach Warren and breed an armored Roach — tough ranged bruisers whose Tunnel Heal restores HP fast!',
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
            ? this._guideBuildingTrain(w, ui, 'warren', 'roach', 'BREED ROACH', 'military')
            : null;
        },
        getBeacon: (w) => {
          const warren = findTeamBuilding(w, 0, 'warren');
          if (warren) {
            return { x: warren.x, y: warren.y, label: warren.isConstructed ? 'Breed Roach' : 'Growing Warren...' };
          }
          return this._beaconNearHq(w, 'warren', 78, -96, 'Build Roach Warren');
        },
        isDone: (w) => countTeamUnits(w, 0, (e) => e.typeId === 'roach') >= 1,
      },
      {
        id: 'swarm_evo_mutation',
        title: 'Mutate at Evolution Chamber',
        instruction:
          'Use the Science filter -> build Evolution Chamber -> research Razor Claws, Acid Spines, or Carapace Armor!',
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
            return { x: evo.x, y: evo.y, label: evo.isConstructed ? 'Mutate Upgrade' : 'Growing Chamber...' };
          }
          return this._beaconNearHq(w, 'evo', 24, -104, 'Build Evolution Chamber');
        },
        isDone: (w) => (w?.teams?.[0]?.upgrades || []).length >= 1,
      },
      {
        id: 'swarm_powers',
        title: 'Trigger Swarm Frenzy / Eye',
        instruction:
          'Tap Swarm Frenzy (instant hive-wide speed & attack burst!) or Watcher Eye (reveals Fog) in the top bar!',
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
        getUiTarget: () => ({ selector: '#btn-power-1', label: 'TAP FRENZY' }),
        getBeacon: (w) => {
          if (this._lastUiState?.targetingAbility?.kind !== 'command') return null;
          const enemyHq = getTeamHq(w, 1);
          return enemyHq ? { x: enemyHq.x, y: enemyHq.y, label: 'Cast Swarm Power' } : null;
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
          'March your Buglings & Roaches north and wipe out the Vanguard patrol — see Swarm speed & Bio-Creep sustain in action!',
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
          'Lotus units have regenerating Chi Shields! Spirit Shrines add +10 Capacity AND serve as forward Warp-In beacons for monks.',
        getUiTarget: (_w, ui) => this._guideBuild(ui, 'shrine'),
        getBeacon: (w) => this._beaconNearHq(w, 'shrine', 86, -54, 'Build Spirit Shrine'),
        isDone: (w) => Boolean(findTeamBuilding(w, 0, 'shrine')),
      },
      {
        id: 'lotus_set_warp',
        title: 'Set Up Spirit Warp-In',
        instruction:
          "Build a Lotus Sanctum, tap it, press Set Warp, then tap inside your Spirit Shrine's Magenta Aura so monks warp straight there!",
        onEnter: (w) => {
          if (w?.teams?.[0]) {
            w.teams[0].minerals = Math.max(w.teams[0].minerals, 360);
            w.teams[0].gas = Math.max(w.teams[0].gas, 120);
          }
        },
        getUiTarget: (w, ui) => {
          const sanctum = findTeamBuilding(w, 0, 'sanctum');
          if (!sanctum) return this._guideBuild(ui, 'sanctum', 'military');
          if (!sanctum.isConstructed) return null;
          const selB =
            ui?.activeTab === 'base' && ui?.baseSubMode === 'building' && ui?.selectedBuildingId
              ? (w?.entities || []).find(
                  (e) =>
                    e.id === ui.selectedBuildingId &&
                    e.team === 0 &&
                    e.kind === ENTITY_KINDS.BUILDING &&
                    !e.isDead &&
                    !e.isMainBase &&
                    e.isConstructed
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
          if (!sanctum.isConstructed) {
            return { x: sanctum.x, y: sanctum.y, label: 'Warping Sanctum...' };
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
          'Train 1 Acolyte (blink melee) and 1 Channeler (air + ground ranged) from your Lotus Sanctum — watch them warp straight to your Warp-In point!',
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
          'Tap Chrono Focus above to boost ALL Lotus training & research speed for 12s, or tap Third Eye to scout through Fog!',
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
          'Select Science filter -> build a Meditation Hall -> research Focused Chi, Harmonic Barrier, or Astral Resonance!',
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
          'Open ARMY -> select Acolytes -> tap Chi Blink skill -> tap the map beacon to warp across obstacles!',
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
          'March your Lotus Covenant monks into the Swarm patrol — watch magenta Chi Shields absorb hits and recharge afterward!',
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

  get currentStep() {
    if (this.finished || this.stepIndex >= this.steps.length) return null;
    return this.steps[this.stepIndex];
  }

  onHudInfoOpened(key) {
    this._inspectedHud = true;
    if (key === 'clock') {
      this._inspectedClock = true;
    }
  }

  onLassoSelected(unitIds) {
    if (Array.isArray(unitIds) && unitIds.length > 0) {
      this._lassoSelected = true;
    }
  }

  onArmyDeselected() {
    if (this._lassoSelected) {
      this._armyDeselected = true;
    }
  }

  onPlayerCommand(cmd) {
    if (!cmd) return;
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
      if (cmd.abilityId === 'chi_blink') {
        this._usedChiBlink = true;
      }
    }
    if (
      (cmd.type === 'command_units' || cmd.type === 'order') &&
      (cmd.order?.type === ORDER_TYPES.HARVEST || cmd.orderType === ORDER_TYPES.HARVEST)
    ) {
      this._harvestOrdered = true;
      const resId = cmd.order?.targetResourceId ?? cmd.targetResourceId;
      const res =
        resId != null
          ? this.world?.getResourceById?.(resId) ||
            (this.world?.resources || []).find((r) => r.id === resId)
          : null;
      if (res?.kind === 'gold_mineral') {
        this._goldHarvestOrdered = true;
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
    const active = !this.dismissed && (this.finished || Boolean(step));
    const stepInstruction =
      typeof step?.instruction === 'function' ? step.instruction(this.world) : step?.instruction || '';
    return {
      active,
      dismissed: this.dismissed,
      finished: this.finished,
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
        ? nextPartId
          ? `Great work! Starting ${getTutorialPart(nextPartId).title} automatically...`
          : 'You completed the entire Starfront Academy! Launch an AI or Online match!'
        : stepInstruction,
      beacon: !this.finished && active && step?.getBeacon ? step.getBeacon(this.world) : null,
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
      nextStep.onEnter(world);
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

    if (step.isDone(world)) {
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

  dismiss() {
    this.dismissed = true;
    return this.getState();
  }
}
