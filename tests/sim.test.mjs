import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveUnitAttackTiming, sampleAttackAnimProgress } from '../src/data/attackTiming.js';
import { BALANCE } from '../balance.js';

import {
  APP_VERSION_LABEL,
  ENTITY_KINDS,
  FOG_STATE,
  GRID_COLS,
  GRID_ROWS,
  MATCH_PHASE,
  MATCH_STATUS,
  MATCH_TIMING,
  ORDER_TYPES,
  TILE_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../src/data/constants.js';
import {
  FACTIONS,
  FACTION_LIST,
  getBuildingDef,
  getFaction,
  getRandomFactionId,
  getUnitDef,
  resolveFactionId,
} from '../src/data/factions.js';
import { MAP_LIST, MAPS, getMap, getRandomMapId, resolveMapId } from '../src/data/maps.js';
import { SoundEngine } from '../src/audio/SoundEngine.js';
import { AICommander } from '../src/ai/AICommander.js';
import { computeArmorDamageMultiplier } from '../src/sim/CombatSystem.js';
import { GameWorld } from '../src/sim/GameWorld.js';
import { NetClient } from '../src/net/NetClient.js';
import { ArenaRenderer } from '../src/render/ArenaRenderer.js';
import {
  BUILDING_BUNDLES,
  BuildingBundleManager,
  CHARACTER_BUNDLES,
  CharacterAnimStateTracker,
  CharacterBundleManager,
  MAP_BUNDLES,
  MapBundleManager,
  evalEasing,
  extractCharacterFromBundle,
  facingRotationOffset,
  getFactionBuildingBundleKeys,
  getFactionUnitBundleKeys,
  isCanvasSurfaceValid,
  parseCharacterBundle,
  recolorSvgFill,
  replaceSvgColor,
  resolveBuildingBundleKey,
  resolveUnitBundleKey,
  sampleKeyframeChannel,
  watchCanvasContextLoss,
} from '../src/render/CharacterBundleRenderer.js';
import { InputController, findClosestVisibleEnemyNear } from '../src/input/InputController.js';
import {
  BUILDING_SHORT_DESC,
  HUDController,
  applyTroopCardSelection,
  collectSelectedUnitAbilities,
  computeSyncedArmySelection,
  computeTutorialMapTagLayout,
  getAllArmyTargetTypes,
  getCompactBuildingInfo,
  getCompactUnitInfo,
  getConstructOrderForFaction,
  getIdleWorkerIds,
  resolveInitialLobbyMode,
} from '../src/ui/HUDController.js';
import {
  getNextTutorialPartId,
  setupTutorialWorld,
  TUTORIAL_PARTS,
  TutorialController,
} from '../src/ui/TutorialController.js';

function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function stepSeconds(world, seconds, dt = 0.1) {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) {
    world.update(dt);
  }
}

function findValidBuildTile(world, team, buildingTypeId) {
  for (let ty = 0; ty < GRID_ROWS; ty++) {
    for (let tx = 0; tx < GRID_COLS; tx++) {
      const check = world.canPlaceBuilding(team, buildingTypeId, tx, ty);
      if (check.ok) {
        return { tileX: check.tileX ?? tx, tileY: check.tileY ?? ty, ...check };
      }
    }
  }
  return null;
}

function completeAllBuildings(world) {
  for (const e of world.entities) {
    if (e.kind === ENTITY_KINDS.BUILDING && !e.isConstructed) {
      e.isConstructed = true;
      e.buildProgress = 1;
      e.hp = e.maxHp;
      if (e.isGasExtractor) {
        world._assignWorkersToCompletedExtractor(e);
      }
    }
  }
  world._recomputeTeamSupplyAndStats();
  world.pathing.updateGrid(world);
  world.fog.update(world);
}

test('Map validity: twin_bridges, volcano_basin, astro_deck symmetry, zero overlaps, and connectivity', () => {
  assert.deepEqual(
    MAP_LIST.map((m) => m.id),
    ['twin_bridges', 'volcano_basin', 'astro_deck']
  );

  for (const mapId of ['twin_bridges', 'volcano_basin', 'astro_deck']) {
    const map = getMap(mapId);
    assert.ok(map, `Map ${mapId} must exist`);
    assert.equal(map.cols, GRID_COLS);
    assert.equal(map.rows, GRID_ROWS);
    assert.equal(map.width, WORLD_WIDTH);
    assert.equal(map.height, WORLD_HEIGHT);

    // Starting HQ symmetry
    const hq0 = map.startingHQs[0];
    const hq1 = map.startingHQs[1];
    assert.equal(hq0.tileX, hq1.tileX);
    assert.equal(hq1.tileY, GRID_ROWS - (hq0.tileY + hq0.tileH));

    // Blocked tiles vertical symmetry
    const blockedSet = new Set(
      map.blockedTiles.map((b) => `${b.col},${b.row},${b.w},${b.h},${b.kind}`)
    );
    for (const b of map.blockedTiles) {
      assert.equal(b.allowAir, true, `${mapId}: blockedTile must allowAir`);
      const mRow = GRID_ROWS - (b.row + b.h);
      assert.ok(
        blockedSet.has(`${b.col},${mRow},${b.w},${b.h},${b.kind}`),
        `${mapId}: blockedTile at (${b.col},${b.row}) missing symmetric mirror at (${b.col},${mRow})`
      );
    }

    // Resource vertical symmetry
    const resSet = new Set(
      map.resources.map((r) => `${r.kind},${r.tileX},${r.tileY},${r.tileW},${r.tileH}`)
    );
    for (const r of map.resources) {
      const mRow = GRID_ROWS - (r.tileY + r.tileH);
      assert.ok(
        resSet.has(`${r.kind},${r.tileX},${mRow},${r.tileW},${r.tileH}`),
        `${mapId}: resource ${r.id} missing symmetric mirror`
      );
    }

    // Expansion hints >= 2 per team and symmetric
    const hints0 = map.expansionHints.filter((h) => h.team === 0);
    const hints1 = map.expansionHints.filter((h) => h.team === 1);
    assert.ok(hints0.length >= 2, `${mapId}: needs >=2 team 0 expansionHints`);
    assert.equal(hints0.length, hints1.length);

    // Zero overlaps between blockedTiles and HQs, bridges, resources, expansionHints
    for (const b of map.blockedTiles) {
      for (const team of [0, 1]) {
        const hq = map.startingHQs[team];
        assert.equal(
          rectsOverlap(b.col, b.row, b.w, b.h, hq.tileX, hq.tileY, hq.tileW, hq.tileH),
          false,
          `${mapId}: blockedTile overlaps HQ ${team}`
        );
      }
      for (const br of map.bridges) {
        assert.equal(
          rectsOverlap(b.col, b.row, b.w, b.h, br.col, br.row, br.w, br.h),
          false,
          `${mapId}: blockedTile overlaps bridge`
        );
      }
      for (const r of map.resources) {
        assert.equal(
          rectsOverlap(b.col, b.row, b.w, b.h, r.tileX, r.tileY, r.tileW, r.tileH),
          false,
          `${mapId}: blockedTile overlaps resource ${r.id}`
        );
      }
      for (const h of map.expansionHints) {
        assert.equal(
          rectsOverlap(b.col, b.row, b.w, b.h, h.tileX, h.tileY, h.tileW, h.tileH),
          false,
          `${mapId}: blockedTile overlaps expansionHint ${h.id}`
        );
      }
    }

    // Ground path connectivity between Team 0 and Team 1 staging points via bridges
    const world = new GameWorld({ mapId });
    const path = world.pathing.findPath(
      0,
      map.stagingPoints[0].x,
      map.stagingPoints[0].y,
      map.stagingPoints[1].x,
      map.stagingPoints[1].y
    );
    assert.ok(path.length > 0, `${mapId}: path must connect team 0 and team 1`);
  }

  // Crater Basalt Basin specific redesign invariants:
  // Central volcano blocks center, ringed by gold crystals, dual left/right chokes, Watchtower in left choke only
  const vb = getMap('volcano_basin');
  const vbWorld = new GameWorld({ mapId: 'volcano_basin' });
  assert.equal(vbWorld.pathing.isTileWalkable(0, 13, 23), false, 'volcano_basin center (13,23) must be blocked by volcano');
  assert.equal(vbWorld.pathing.isTileWalkable(0, 13, 24), false, 'volcano_basin center (13,24) must be blocked by volcano');
  assert.equal(vbWorld.pathing.isTileWalkable(0, 6, 23), true, 'volcano_basin left choke must be walkable');
  assert.equal(vbWorld.pathing.isTileWalkable(0, 20, 23), true, 'volcano_basin right choke must be walkable');
  assert.equal(vb.watchtower.x, 130, 'volcano_basin Watchtower must sit in the left choke');
  assert.equal(vb.watchtower.y, 480, 'volcano_basin Watchtower must stay vertically centered at y=480');
  const vbGold = vb.resources.filter((r) => r.kind === 'gold_mineral');
  assert.equal(vbGold.length, 22, 'volcano_basin must have full 22-crystal gold ring around volcano');
  for (const hint of vb.expansionHints.filter((h) => h.team === 0)) {
    const check = vbWorld.canPlaceBuilding(0, 'cc', hint.tileX, hint.tileY);
    assert.equal(check.ok, true, `volcano_basin expansionHint ${hint.id} must be buildable: ${check.reason}`);
  }

  // Astro-Deck Station specific Star-Hub redesign invariants:
  // Wide 160px outer-space gulf on flanks (y=400..560), ONE grand octagonal central Star-Hub bridge, 5 gold per wing
  const ad = getMap('astro_deck');
  const adWorld = new GameWorld({ mapId: 'astro_deck' });
  assert.equal(ad.bridges.length, 1, 'astro_deck must have one big central Star-Hub bridge');
  assert.equal(ad.bridges[0].w, 9, 'astro_deck Star-Hub bridge neck must be 9 tiles wide');
  assert.equal(ad.bridges[0].h, 8, 'astro_deck Star-Hub bridge must span 8 rows (160px)');
  assert.equal(adWorld.pathing.isTileWalkable(0, 13, 23), true, 'astro_deck Star-Hub center must be walkable');
  assert.equal(adWorld.pathing.isTileWalkable(0, 7, 23), true, 'astro_deck flared Star-Hub left wing must be walkable');
  assert.equal(adWorld.pathing.isTileWalkable(0, 19, 23), true, 'astro_deck flared Star-Hub right wing must be walkable');
  assert.equal(adWorld.pathing.isTileWalkable(0, 2, 23), false, 'astro_deck left outer-space gulf must block ground');
  assert.equal(adWorld.pathing.isTileWalkable(0, 24, 23), false, 'astro_deck right outer-space gulf must block ground');
  assert.equal(adWorld.pathing.isTileWalkable(0, 8, 20), false, 'astro_deck chamfer corner (8,20) must block ground');
  assert.equal(adWorld.pathing.isTileWalkable(0, 8, 27), false, 'astro_deck chamfer corner (8,27) must block ground');
  const adGold = ad.resources.filter((r) => r.kind === 'gold_mineral');
  assert.equal(adGold.length, 20, 'astro_deck must have 5 gold crystals per wing bay (20 total)');
  for (const hint of ad.expansionHints.filter((h) => h.team === 0)) {
    const check = adWorld.canPlaceBuilding(0, 'cc', hint.tileX, hint.tileY);
    assert.equal(check.ok, true, `astro_deck expansionHint ${hint.id} must be buildable: ${check.reason}`);
  }
});

test('Free tile-grid placement (27x48), mineral-lane protection, and gold expansion territory unlock', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });

  // Out of bounds
  assert.equal(world.canPlaceBuilding(0, 'depot', -1, 35).ok, false);
  assert.equal(world.canPlaceBuilding(0, 'depot', 26, 35).ok, false);
  assert.equal(world.canPlaceBuilding(0, 'depot', 5, 47).ok, false);

  // Last row placement (row 47 for Team 0, row 0 for Team 1) including corners outside HQ radius
  const lastRowLeftT0 = world.canPlaceBuilding(0, 'depot', 0, GRID_ROWS - 2);
  assert.equal(lastRowLeftT0.ok, true, lastRowLeftT0.reason);
  const lastRowRightT0 = world.canPlaceBuilding(0, 'depot', GRID_COLS - 2, GRID_ROWS - 2);
  assert.equal(lastRowRightT0.ok, true, lastRowRightT0.reason);
  const lastRowLeftT1 = world.canPlaceBuilding(1, 'biopod', 0, 0);
  assert.equal(lastRowLeftT1.ok, true, lastRowLeftT1.reason);
  const lastRowRightT1 = world.canPlaceBuilding(1, 'biopod', GRID_COLS - 2, 0);
  assert.equal(lastRowRightT1.ok, true, lastRowRightT1.reason);

  // Blocked rock tile at (9, 32, 2x2) in twin_bridges
  const rockCheck = world.canPlaceBuilding(0, 'depot', 9, 32);
  assert.equal(rockCheck.ok, false);

  // Overlap with existing starting CC at (12, 40, 3x3)
  assert.equal(world.canPlaceBuilding(0, 'depot', 12, 40).ok, false);

  // Mineral-lane protection: base mineral at (11, 45), adjacent (10, 44) is <= 1 tile Chebyshev
  const mineralLaneCheck = world.canPlaceBuilding(0, 'depot', 10, 44);
  assert.equal(mineralLaneCheck.ok, false);

  // Outside buildZone (row 25 is above team 0 minRow 28)
  const expHint = world.map.expansionHints.find((h) => h.team === 0);
  assert.ok(expHint);
  assert.equal(world.canPlaceBuilding(0, 'depot', expHint.tileX, expHint.tileY).ok, false);

  // Expansion HQ near Gold Minerals IS allowed at expansionHint (2, 25)
  const expHqCheck = world.canPlaceBuilding(0, 'cc', expHint.tileX, expHint.tileY);
  assert.equal(expHqCheck.ok, true, expHqCheck.reason);

  world.teams[0].minerals = 1000;
  const builtExp = world.buildStructureOnTile(0, 'cc', expHint.tileX, expHint.tileY);
  assert.equal(builtExp.ok, true, builtExp.reason);

  // Unfinished expansion HQ starts at 10% HP and must NOT unlock territory yet
  assert.equal(builtExp.building.hp, Math.round(builtExp.building.maxHp * 0.1));
  const lockedBeforeComplete = world.canPlaceBuilding(0, 'depot', expHint.tileX + 4, expHint.tileY);
  assert.equal(lockedBeforeComplete.ok, false, 'Unfinished HQ must not unlock build territory');

  // Once constructed, expansion HQ unlocks expansionRadiusTiles (6) around it (and grants vision)
  completeAllBuildings(world);
  const unlockedTile = world.canPlaceBuilding(0, 'depot', expHint.tileX + 4, expHint.tileY);
  assert.equal(unlockedTile.ok, true, unlockedTile.reason);
});

test('Auto-lowering Supply Depots: friendly ground units path through while enemy ground units are blocked', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  world.teams[0].minerals = 1000;

  // Build depot at (12, 34) in open team 0 zone
  const res = world.buildStructureOnTile(0, 'depot', 12, 34);
  assert.equal(res.ok, true, res.reason);
  completeAllBuildings(world);
  const depot = res.building;
  assert.equal(depot.autoLowersForAllies, true);
  assert.equal(depot.isLowered, false);

  // Team 0 pathing grid treats depot tiles as walkable; Team 1 grid treats them as blocked
  assert.equal(world.pathing.isTileWalkable(0, depot.tileX, depot.tileY), true);
  assert.equal(world.pathing.isTileWalkable(1, depot.tileX, depot.tileY), false);

  // Spawn a friendly marine below depot and order it to move straight through depot center to above depot
  const marine = world._createUnitEntity(0, 'marine', depot.x, depot.y + 45);
  world.commandUnits(0, [marine.id], {
    type: ORDER_TYPES.MOVE,
    x: depot.x,
    y: depot.y - 45,
  });

  let sawLowered = false;
  for (let i = 0; i < 40; i++) {
    world.update(0.1);
    if (depot.isLowered) sawLowered = true;
  }
  assert.equal(sawLowered, true, 'Depot should set isLowered=true when friendly unit approaches');
  assert.ok(marine.y < depot.y, `Friendly marine should cross through depot (y=${marine.y}, depot.y=${depot.y})`);

  // Once marine is far away, depot raises back up
  stepSeconds(world, 0.5, 0.1);
  assert.equal(depot.isLowered, false);

  // Enemy ground unit attempting to move onto depot tile is pushed out / cannot enter depot footprint
  const enemyRoach = world._createUnitEntity(1, 'roach', depot.x, depot.y - 38);
  world.commandUnits(1, [enemyRoach.id], {
    type: ORDER_TYPES.MOVE,
    x: depot.x,
    y: depot.y,
  });
  stepSeconds(world, 1.5, 0.1);

  const bx = depot.tileX * TILE_SIZE;
  const by = depot.tileY * TILE_SIZE;
  const bw = depot.tileW * TILE_SIZE;
  const bh = depot.tileH * TILE_SIZE;
  const insideFootprint =
    enemyRoach.x > bx && enemyRoach.x < bx + bw && enemyRoach.y > by && enemyRoach.y < by + bh;
  assert.equal(insideFootprint, false, 'Enemy ground unit must be blocked from entering depot tiles');
});

test('3-state Fog of War: hidden serialization, combat gating, ghostBuildings lifecycle, scanner_sweep & watcher_spore', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  world.teams[0].minerals = 1000;
  world.teams[1].minerals = 1000;
  world.teams[0].energy = 100;
  world.teams[1].energy = 100;

  // Verify initial Fog state: enemy HQ at row 5 is EXPLORED (1) for team 0, not VISIBLE (2)
  const snap0 = world.serializeForTeam(0);
  const enemyHqCol = world.map.startingHQs[1].tileX + 1;
  const enemyHqRow = world.map.startingHQs[1].tileY + 1;
  assert.equal(snap0.fogGrid[enemyHqRow * GRID_COLS + enemyHqCol], FOG_STATE.EXPLORED);

  // Team 0 snapshot must NOT leak any Team 1 entities initially
  assert.equal(
    snap0.entities.some((e) => e.team === 1),
    false,
    'Unscouted Team 1 entities must be hidden from serializeForTeam(0)'
  );

  // Build an enemy Pool at (12, 12) and test combat cannot target through fog
  const poolRes = world.buildStructureOnTile(1, 'pool', 12, 12);
  assert.equal(poolRes.ok, true, poolRes.reason);
  completeAllBuildings(world);
  const enemyPool = poolRes.building;

  // Place a Team 0 Siege Tank so hiddenBugling is within siege range (215px)
  // but strictly outside tank's sightRange (165px) and tile vision
  const tank = world._createUnitEntity(0, 'tank', enemyPool.x, enemyPool.y + 210);
  world.useUnitAbility(0, [tank.id], 'siege_toggle'); // siege range = 215, sight = 165
  const hiddenBugling = world._createUnitEntity(1, 'bugling', enemyPool.x, enemyPool.y + 15);
  assert.equal(world.isWorldVisibleToTeam(0, hiddenBugling.x, hiddenBugling.y), false);
  const initialBuglingHp = hiddenBugling.hp;
  world.commandUnits(0, [tank.id], { type: ORDER_TYPES.ATTACK_TARGET, targetId: hiddenBugling.id });
  stepSeconds(world, 0.5, 0.1);
  assert.equal(hiddenBugling.hp, initialBuglingHp, 'Units must NOT shoot enemies hidden in Fog of War');

  // Scout enemy Pool with scanner_sweep -> creates ghostBuildings entry
  const scanRes = world.useCommandAbility(0, 'scanner_sweep', { x: enemyPool.x, y: enemyPool.y });
  assert.equal(scanRes.ok, true);
  assert.equal(world.isWorldVisibleToTeam(0, enemyPool.x, enemyPool.y), true);

  let afterScanSnap = world.serializeForTeam(0);
  assert.ok(
    afterScanSnap.entities.some((e) => e.id === enemyPool.id),
    'Visible enemy building should appear in entities'
  );
  assert.ok(
    world.getGhostBuildingsForTeam(0).some((g) => g.id === enemyPool.id),
    'Scouted building should be recorded in ghostBuildings'
  );

  // Let scanner expire (10s) -> building leaves vision -> ghost persists in ghostBuildings
  stepSeconds(world, 10.5, 0.1);
  assert.equal(world.isWorldVisibleToTeam(0, enemyPool.x, enemyPool.y), false);
  const afterExpireSnap = world.serializeForTeam(0);
  assert.equal(
    afterExpireSnap.entities.some((e) => e.id === enemyPool.id),
    false
  );
  assert.ok(
    afterExpireSnap.ghostBuildings.some((g) => g.id === enemyPool.id),
    'Ghost building must persist after vision leaves'
  );

  // Destroy enemy building while unseen -> ghost still persists until re-scouted
  enemyPool.hp = 0;
  enemyPool.isDead = true;
  world.update(0.1);
  assert.ok(
    world.getGhostBuildingsForTeam(0).some((g) => g.id === enemyPool.id),
    'Ghost persists while destroyed building site remains unscouted'
  );

  // Re-scout with a second scanner_sweep -> ghost clears!
  world.teams[0].energy = 100;
  world.teams[0].commandCooldowns.scanner_sweep = 0;
  world.useCommandAbility(0, 'scanner_sweep', { x: enemyPool.x, y: enemyPool.y });
  assert.equal(
    world.getGhostBuildingsForTeam(0).some((g) => g.id === enemyPool.id),
    false,
    'Ghost building must clear once empty site is re-scouted'
  );

  // Swarm watcher_spore reveals hidden area for Team 1
  const team0Center = world.entities.find((e) => e.team === 0 && e.isMainBase);
  assert.equal(world.isWorldVisibleToTeam(1, team0Center.x, team0Center.y), false);
  const sporeRes = world.useCommandAbility(1, 'watcher_spore', {
    x: team0Center.x,
    y: team0Center.y,
  });
  assert.equal(sporeRes.ok, true);
  assert.equal(world.isWorldVisibleToTeam(1, team0Center.x, team0Center.y), true);
});

test('Economy & Clock: 1x regulation, auto-gas assignment (2 workers), 2x overtime, sudden death, tiebreaker', () => {
  // 1. Auto-gas assignment + 1x regulation vs 2x overtime
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  assert.equal(world.phase, MATCH_PHASE.REGULATION);
  assert.equal(world.getHarvestMultiplier(), 1);

  const team0Gas = world.resources.find((r) => r.kind === 'gas' && r.teamHint === 0);
  assert.ok(team0Gas);
  const refRes = world.buildGasExtractor(0, team0Gas.id);
  assert.equal(refRes.ok, true, refRes.reason);

  // Step until refinery finishes (8s)
  stepSeconds(world, 8.5, 0.1);
  assert.equal(refRes.building.isConstructed, true);

  const gasWorkers = world.entities.filter(
    (e) =>
      e.team === 0 &&
      e.isWorker &&
      e.order === ORDER_TYPES.HARVEST &&
      e.targetResourceId === team0Gas.id
  );
  assert.equal(gasWorkers.length, 2, 'Exactly 2 mineral workers should auto-assign to completed refinery');

  // Step to 211s -> Overtime phase & 2x harvestMultiplier
  stepSeconds(world, 203, 0.5);
  assert.ok(world.time >= MATCH_TIMING.REGULATION_SEC);
  assert.equal(world.phase, MATCH_PHASE.OVERTIME);
  assert.equal(world.getHarvestMultiplier(), 2);

  // Sudden Death elimination on HQ kill during overtime (210..360s)
  assert.equal(MATCH_TIMING.OVERTIME_END_SEC, 360, 'Tiebreaker must begin at 6:00 (360s)');
  const team1Hq = world.entities.find((e) => e.team === 1 && e.isMainBase);
  team1Hq.hp = 0;
  team1Hq.isDead = true;
  world.update(0.1);
  assert.equal(world.status, MATCH_STATUS.ENDED);
  assert.equal(world.winnerTeam, 0);
  assert.equal(world.winReason, 'sudden_death');

  // 2. Overtime countdown warnings & Tiebreaker resolution at 6:00 (360..375s)
  const tbWorld = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'volcano_basin',
  });
  const hq0 = tbWorld.entities.find((e) => e.team === 0 && e.isMainBase);
  const hq1 = tbWorld.entities.find((e) => e.team === 1 && e.isMainBase);
  // Give Team 1 HQ lower HP so Team 0 clearly wins tiebreaker drain
  hq1.hp = 900;

  // At 3:01 (181s) -> 30s Overtime reminder fires; at 3:21 (201s) -> 10s Overtime reminder fires
  stepSeconds(tbWorld, 181, 1.0);
  assert.equal(tbWorld.phase, MATCH_PHASE.REGULATION);
  assert.ok(
    tbWorld.teamAlertQueues[0].some((a) => a.kind === 'overtime_warn' && a.message.includes('2X OVERTIME IN 30s')),
    'Expected 30s Overtime reminder alert during Regulation'
  );

  stepSeconds(tbWorld, 20, 1.0);
  assert.equal(tbWorld.phase, MATCH_PHASE.REGULATION);
  assert.ok(
    tbWorld.teamAlertQueues[0].some((a) => a.kind === 'overtime_warn' && a.message.includes('2X OVERTIME IN 10s')),
    'Expected 10s Overtime reminder alert during Regulation'
  );

  // At 4:30 (270s) match is in 2X Overtime (not Tiebreaker yet)
  stepSeconds(tbWorld, 69, 1.0);
  assert.equal(tbWorld.phase, MATCH_PHASE.OVERTIME);
  assert.ok(
    tbWorld.teamAlertQueues[0].some((a) => a.kind === 'overtime' && a.message.includes('2X OVERTIME')),
    'Expected 2X Overtime start alert'
  );

  // Advance to 5:01 (301s) -> 1:00 Tiebreaker reminder fires
  stepSeconds(tbWorld, 31, 1.0);
  assert.equal(tbWorld.phase, MATCH_PHASE.OVERTIME);
  assert.ok(
    tbWorld.teamAlertQueues[0].some((a) => a.kind === 'tiebreaker_warn' && a.message.includes('TIEBREAKER IN 1:00')),
    'Expected 1:00 Tiebreaker reminder alert during Overtime'
  );

  // Advance to 5:31 (331s) -> 30s Tiebreaker reminder fires
  stepSeconds(tbWorld, 30, 1.0);
  assert.equal(tbWorld.phase, MATCH_PHASE.OVERTIME);
  assert.ok(
    tbWorld.teamAlertQueues[0].some((a) => a.kind === 'tiebreaker_warn' && a.message.includes('TIEBREAKER IN 30s')),
    'Expected 30s Tiebreaker reminder alert during Overtime'
  );

  // Advance to 5:50 (350s) -> within final 15s live countdown window before Tiebreaker
  stepSeconds(tbWorld, 19, 1.0);
  assert.equal(tbWorld.phase, MATCH_PHASE.OVERTIME);
  assert.ok(MATCH_TIMING.OVERTIME_END_SEC - tbWorld.time <= 15, 'Should be inside final 15s countdown window');

  // Advance past 6:00 (361s) -> Tiebreaker phase begins & drains HQ HP
  stepSeconds(tbWorld, 11, 1.0);
  assert.equal(tbWorld.phase, MATCH_PHASE.TIEBREAKER);
  assert.equal(tbWorld.status, MATCH_STATUS.PLAYING);
  assert.ok(hq0.hp < hq0.maxHp, 'Tiebreaker must drain HQ HP');

  stepSeconds(tbWorld, 15, 0.5);
  assert.equal(tbWorld.status, MATCH_STATUS.ENDED);
  assert.equal(tbWorld.winnerTeam, 0);
  assert.equal(tbWorld.winReason, 'tiebreaker');
});

test('Both Factions: tech prerequisites, bugling spawnCount=2, medic heal, tank siege, BC yamato, roach tunnel, muta bounce, ultra frenzy, mule_drop, swarm_frenzy, and bio-creep', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'astro_deck',
  });
  world.teams[0].minerals = 5000;
  world.teams[0].gas = 5000;
  world.teams[0].energy = 100;
  world.teams[1].minerals = 5000;
  world.teams[1].gas = 5000;
  world.teams[1].energy = 100;

  // Tech prerequisites: Vanguard cannot build factory/techlab/starport/turret before barracks
  const spot0 = findValidBuildTile(world, 0, 'factory');
  assert.ok(spot0);
  assert.equal(world.buildStructureOnTile(0, 'factory', spot0.tileX, spot0.tileY).ok, false);
  assert.equal(world.buildStructureOnTile(0, 'techlab', spot0.tileX, spot0.tileY).ok, false);

  const raxSpot = findValidBuildTile(world, 0, 'barracks');
  const raxRes = world.buildStructureOnTile(0, 'barracks', raxSpot.tileX, raxSpot.tileY);
  assert.equal(raxRes.ok, true, raxRes.reason);
  // Still locked while barracks is under construction
  const facSpot = findValidBuildTile(world, 0, 'factory');
  assert.equal(world.buildStructureOnTile(0, 'factory', facSpot.tileX, facSpot.tileY).ok, false);
  completeAllBuildings(world);

  // Barracks built -> factory & techlab unlock, starport still locked until factory completes
  const preStarSpot = findValidBuildTile(world, 0, 'starport');
  assert.equal(world.buildStructureOnTile(0, 'starport', preStarSpot.tileX, preStarSpot.tileY).ok, false);
  const facRes = world.buildStructureOnTile(0, 'factory', facSpot.tileX, facSpot.tileY);
  assert.equal(facRes.ok, true, facRes.reason);
  completeAllBuildings(world);
  const starSpot = findValidBuildTile(world, 0, 'starport');
  assert.ok(starSpot);
  assert.equal(world.buildStructureOnTile(0, 'starport', starSpot.tileX, starSpot.tileY).ok, true);

  // Tech prerequisites: Swarm pool -> warren -> hydraden -> spire
  const warrenSpot = findValidBuildTile(world, 1, 'warren');
  assert.equal(world.buildStructureOnTile(1, 'warren', warrenSpot.tileX, warrenSpot.tileY).ok, false);
  const poolSpot = findValidBuildTile(world, 1, 'pool');
  const poolRes = world.buildStructureOnTile(1, 'pool', poolSpot.tileX, poolSpot.tileY);
  assert.equal(poolRes.ok, true, poolRes.reason);
  completeAllBuildings(world);

  // Build supply biopod so Team 1 has supply room
  const podSpot = findValidBuildTile(world, 1, 'biopod');
  assert.equal(world.buildStructureOnTile(1, 'biopod', podSpot.tileX, podSpot.tileY).ok, true);
  completeAllBuildings(world);

  // Bugling spawnCount: 2
  const preBuglings = world.entities.filter((e) => e.team === 1 && e.typeId === 'bugling').length;
  const trainBug = world.trainUnit(1, poolRes.building.id, 'bugling');
  assert.equal(trainBug.ok, true, trainBug.reason);
  stepSeconds(world, 5.5, 0.1);
  const postBuglings = world.entities.filter((e) => e.team === 1 && e.typeId === 'bugling').length;
  assert.equal(postBuglings - preBuglings, 2, 'Bugling training must spawn 2 units');

  // Medic heal on injured biological ally
  const medic = world._createUnitEntity(0, 'medic', 270, 620);
  const injuredMarine = world._createUnitEntity(0, 'marine', 290, 620);
  injuredMarine.hp = 20;
  stepSeconds(world, 1.0, 0.1);
  assert.ok(injuredMarine.hp > 20, 'Medic must heal nearby injured biological ally');

  // Tank siege_toggle: moveSpeed becomes 0 & uses siegeAttack
  const tank = world._createUnitEntity(0, 'tank', 270, 560);
  assert.ok(world.combat.getEffectiveMoveSpeed(world, tank) > 0);
  const siegeRes = world.useUnitAbility(0, [tank.id], 'siege_toggle');
  assert.equal(siegeRes.ok, true);
  assert.equal(tank.isSieged, true);
  assert.equal(world.combat.getEffectiveMoveSpeed(world, tank), 0);
  assert.equal(world.combat.getEffectiveAttack(world, tank).range, 215);

  // Battlecruiser yamato deals hyperbolic armor-mitigated AoE damage with armorPen
  const bc = world._createUnitEntity(0, 'battlecruiser', 270, 500);
  const targetUltra = world._createUnitEntity(1, 'ultralisk', 270, 420);
  const ultraStartHp = targetUltra.hp;
  const yamatoAb = getUnitDef('vanguard', 'battlecruiser').ability;
  const yamRes = world.useUnitAbility(0, [bc.id], 'yamato', {
    x: targetUltra.x,
    y: targetUltra.y,
  });
  assert.equal(yamRes.ok, true);
  const expectedYamatoDmg =
    yamatoAb.damage * computeArmorDamageMultiplier(targetUltra.armor, yamatoAb.armorPen);
  assert.ok(
    Math.abs(targetUltra.hp - (ultraStartHp - expectedYamatoDmg)) < 1e-6,
    `Expected Yamato HP=${ultraStartHp - expectedYamatoDmg}, got ${targetUltra.hp}`
  );

  // Roach tunnel_regen: burrows for 3s and heals ~85 HP (placed out of tank/bc range)
  const roach = world._createUnitEntity(1, 'roach', 50, 220); // off creep & away from team 0 units
  roach.hp = 50;
  const tunRes = world.useUnitAbility(1, [roach.id], 'tunnel_regen');
  assert.equal(tunRes.ok, true);
  assert.equal(roach.isBurrowed, true);
  stepSeconds(world, 3.1, 0.1);
  assert.equal(roach.isBurrowed, false);
  assert.ok(roach.hp >= 134, `Roach should heal ~85 HP (got ${roach.hp})`);

  // Mutalisk bounce (hits primary + 2 bounced targets within 68px sequentially on glaive arrival)
  const muta = world._createUnitEntity(1, 'mutalisk', 140, 480);
  const m1 = world._createUnitEntity(0, 'marine', 140, 440);
  const m2 = world._createUnitEntity(0, 'marine', 175, 440);
  const m3 = world._createUnitEntity(0, 'marine', 210, 440);
  world.fog.update(world);
  world.commandUnits(1, [muta.id], { type: ORDER_TYPES.ATTACK_TARGET, targetId: m1.id });
  stepSeconds(world, 0.55, 0.05);
  assert.ok(m1.hp < m1.maxHp, 'Mutalisk must hit primary target');
  assert.ok(m2.hp < m2.maxHp, 'Mutalisk glaive must bounce to 2nd target');
  assert.ok(m3.hp < m3.maxHp, 'Mutalisk glaive must bounce to 3rd target');

  // Ultralisk frenzy_roar: +45% speed & +ultraliskFrenzyArmorBonus armor
  const ultra = world._createUnitEntity(1, 'ultralisk', 270, 480);
  const baseUltraSpeed = world.combat.getEffectiveMoveSpeed(world, ultra);
  const baseUltraArmor = world.combat.getEffectiveArmor(world, ultra);
  assert.equal(world.useUnitAbility(1, [ultra.id], 'frenzy_roar').ok, true);
  assert.ok(world.combat.getEffectiveMoveSpeed(world, ultra) > baseUltraSpeed * 1.4);
  assert.equal(
    world.combat.getEffectiveArmor(world, ultra),
    baseUltraArmor + BALANCE.combat.ultraliskFrenzyArmorBonus
  );

  // Vanguard mule_drop
  const muleRes = world.useCommandAbility(0, 'mule_drop', { x: 270, y: 800 });
  assert.equal(muleRes.ok, true);
  assert.ok(world.entities.some((e) => e.team === 0 && e.isMule), 'MULE must spawn');

  // Swarm Bio-Creep speed & regen + swarm_frenzy
  const hatch = world.entities.find((e) => e.team === 1 && e.isMainBase);
  const hydraOnCreep = world._createUnitEntity(1, 'hydralisk', hatch.x + 20, hatch.y + 20);
  const hydraOffCreep = world._createUnitEntity(1, 'hydralisk', 270, 480);
  const speedOn = world.combat.getEffectiveMoveSpeed(world, hydraOnCreep);
  const speedOff = world.combat.getEffectiveMoveSpeed(world, hydraOffCreep);
  assert.ok(
    Math.abs(speedOn / speedOff - 1.22) < 0.02,
    `Swarm unit on creep should gain +22% speed (ratio=${speedOn / speedOff})`
  );

  hydraOnCreep.hp = 50;
  stepSeconds(world, 2.0, 0.1);
  assert.ok(
    hydraOnCreep.hp >= 57.5,
    `Swarm unit on creep should regen +4 HP/s (got ${hydraOnCreep.hp})`
  );

  const frenzyRes = world.useCommandAbility(1, 'swarm_frenzy');
  assert.equal(frenzyRes.ok, true);
  assert.ok(world.teams[1].buffs.swarmFrenzyTimer > 0);
  assert.ok(world.combat.getEffectiveMoveSpeed(world, hydraOffCreep) > speedOff * 1.3);
});

test('Worker return-to-mining: SCV moved away resumes harvesting targeted mineral and gas geyser', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  world.teams[0].minerals = 1000;

  const scv = world.entities.find((e) => e.team === 0 && e.isWorker);
  assert.ok(scv, 'Team 0 should start with an SCV');

  // Order SCV away from mineral line
  world.commandUnits(0, [scv.id], { type: ORDER_TYPES.MOVE, x: 270, y: 740 });
  stepSeconds(world, 1.5, 0.1);
  assert.notEqual(scv.order, ORDER_TYPES.HARVEST, 'Moved SCV should stop harvesting');

  // Target a specific home mineral crystal for Team 0
  const homeMineral = world.resources
    .filter((r) => (r.kind === 'mineral' || r.kind === 'gold_mineral') && r.y > WORLD_HEIGHT * 0.6)
    .sort((a, b) => Math.hypot(a.x - scv.x, a.y - scv.y) - Math.hypot(b.x - scv.x, b.y - scv.y))[0];
  assert.ok(homeMineral, 'Team 0 should have a home mineral node');

  const mineralsBefore = world.teams[0].minerals;
  const harvestCmd = world.commandUnits(0, [scv.id], {
    type: ORDER_TYPES.HARVEST,
    targetResourceId: homeMineral.id,
    x: homeMineral.x,
    y: homeMineral.y,
  });
  assert.equal(harvestCmd.ok, true);
  assert.equal(scv.order, ORDER_TYPES.HARVEST);
  assert.equal(scv.targetResourceId, homeMineral.id);
  assert.equal(scv.wantsMove, true);

  stepSeconds(world, 8.0, 0.1);
  assert.ok(
    world.teams[0].minerals > mineralsBefore,
    `SCV should mine and deposit minerals after returning (before=${mineralsBefore}, after=${world.teams[0].minerals})`
  );

  // Build & complete a Refinery on Team 0's gas geyser, move SCV away, then return it to gas
  const homeGas = world.resources
    .filter((r) => r.kind === 'gas' && r.y > WORLD_HEIGHT * 0.6)
    .sort((a, b) => Math.hypot(a.x - scv.x, a.y - scv.y) - Math.hypot(b.x - scv.x, b.y - scv.y))[0];
  assert.ok(homeGas, 'Team 0 should have a home gas geyser');

  const refRes = world.buildStructureOnTile(0, 'refinery', Math.floor(homeGas.x / TILE_SIZE), Math.floor(homeGas.y / TILE_SIZE));
  assert.equal(refRes.ok, true, refRes.reason);
  completeAllBuildings(world);

  world.commandUnits(0, [scv.id], { type: ORDER_TYPES.MOVE, x: 270, y: 740 });
  stepSeconds(world, 1.5, 0.1);
  assert.notEqual(scv.order, ORDER_TYPES.HARVEST);

  const gasBefore = world.teams[0].gas;
  world.commandUnits(0, [scv.id], {
    type: ORDER_TYPES.HARVEST,
    targetResourceId: homeGas.id,
    x: homeGas.x,
    y: homeGas.y,
  });
  stepSeconds(world, 8.0, 0.1);
  assert.ok(
    world.teams[0].gas > gasBefore,
    `SCV should mine and deposit gas after returning (before=${gasBefore}, after=${world.teams[0].gas})`
  );
});

test('Smart Attack-Move disengagement: MOVE breaks active combat immediately and returns to IDLE on arrival', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });

  // Put Marine and Bugling in mid-field (far from enemy HQ) within Marine weapon range (115px)
  const marine = world._createUnitEntity(0, 'marine', 270, 480);
  const bugling = world._createUnitEntity(1, 'bugling', 270, 410);
  bugling.order = ORDER_TYPES.HOLD;
  bugling.hp = 500;
  bugling.maxHp = 500;
  world.fog.update(world);

  // Confirm active combat stalls movement (wantsMove === false)
  stepSeconds(world, 0.2, 0.1);
  assert.equal(marine.wantsMove, false, 'Marine in weapon range should stop to fire');
  assert.ok(bugling.hp < 500, 'Marine should be actively shooting enemy Bugling');

  // Issue MOVE (Smart Attack-Move far from enemies) south away from combat
  const retreatX = 270;
  const retreatY = 660;
  const cmd = world.commandUnits(0, [marine.id], {
    type: ORDER_TYPES.MOVE,
    x: retreatX,
    y: retreatY,
  });
  assert.equal(cmd.ok, true);

  world.update(0.1);
  assert.equal(marine.order, ORDER_TYPES.MOVE);
  assert.equal(marine.wantsMove, true, 'MOVE order must keep wantsMove=true despite nearby enemies');
  assert.ok(marine.y > 480, `Marine must start moving south immediately (y=${marine.y})`);

  stepSeconds(world, 3.5, 0.1);
  const distToGoal = Math.hypot(marine.x - retreatX, marine.y - retreatY);
  assert.ok(distToGoal < 20, `Marine should reach retreat destination cleanly (dist=${distToGoal})`);
  assert.equal(marine.order, ORDER_TYPES.IDLE, 'Marine should transition back to IDLE upon arrival');
});

test('Testing Mode (passiveEnemy): enemy never attacks, spawns passive dummies, and skips tiebreaker timeout', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
    passiveEnemy: true,
  });

  const dummies = world.entities.filter(
    (e) => e.team === 1 && e.kind === ENTITY_KINDS.UNIT && !e.isWorker
  );
  assert.ok(dummies.length >= 4, `Testing mode should spawn passive target dummies (got ${dummies.length})`);

  // Place a Team 1 static defense (pool + spore) and a Team 0 Marine inside range of both the spore & a dummy
  world.teams[1].minerals = 1000;
  const poolRes = world.buildStructureOnTile(1, 'pool', 6, 12);
  assert.equal(poolRes.ok, true, poolRes.reason);
  completeAllBuildings(world);
  const sporeRes = world.buildStructureOnTile(1, 'spore', 10, 12);
  assert.equal(sporeRes.ok, true, sporeRes.reason);
  completeAllBuildings(world);
  const spore = sporeRes.building;

  const targetDummy = dummies[0];
  targetDummy.hp = 300;
  targetDummy.maxHp = 300;
  const marine = world._createUnitEntity(0, 'marine', targetDummy.x, targetDummy.y + 45);
  marine.order = ORDER_TYPES.ATTACK_TARGET;
  marine.targetEntityId = targetDummy.id;
  // Also place another dummy next to spore so spore definitely sees marine
  const marineNearSpore = world._createUnitEntity(0, 'marine', spore.x, spore.y + 60);
  world.fog.update(world);

  stepSeconds(world, 2.0, 0.1);
  assert.equal(marine.hp, marine.maxHp, 'Passive enemy units must deal 0 damage');
  assert.equal(marineNearSpore.hp, marineNearSpore.maxHp, 'Passive enemy static defense must deal 0 damage');
  assert.ok(targetDummy.hp < 300, 'Player unit should still be able to attack passive enemy dummies');

  // Verify no match timeout / base HP drain even past tiebreaker max time
  const hq0 = world.entities.find((e) => e.team === 0 && e.isMainBase);
  const hq1 = world.entities.find((e) => e.team === 1 && e.isMainBase);
  const hq0HpBefore = hq0.hp;
  const hq1HpBefore = hq1.hp;
  world.time = MATCH_TIMING.TIEBREAKER_MAX_SEC + 10;
  world.update(0.1);
  assert.equal(world.status, MATCH_STATUS.PLAYING, 'Testing mode must not end on tiebreaker timer');
  assert.equal(world.phase, MATCH_PHASE.REGULATION, 'Testing mode must stay in Regulation phase');
  assert.equal(hq0.hp, hq0HpBefore, 'Testing mode must not drain HQ HP');
  assert.equal(hq1.hp, hq1HpBefore, 'Testing mode must not drain enemy HQ HP');
});

test('Testing Game Settings: switching controlled side (Team 0 <-> Team 1) and toggling Bot vs Static opponent', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
    testingMode: true,
    passiveTeam: 1,
  });

  // Switch controlled side to Enemy (Team 1) while Opponent (Team 0) is Static
  world.setPassiveTeam(0);
  assert.equal(world.passiveTeam, 0, 'Team 0 should now be the static opponent');

  // Create a Team 0 Marine and a Team 1 Hydralisk facing each other
  const t0Marine = world._createUnitEntity(0, 'marine', 270, 500);
  t0Marine.hp = 200;
  t0Marine.maxHp = 200;
  const t1Hydra = world._createUnitEntity(1, 'hydralisk', 270, 440);
  t1Hydra.hp = 200;
  t1Hydra.maxHp = 200;
  t1Hydra.order = ORDER_TYPES.ATTACK_TARGET;
  t1Hydra.targetEntityId = t0Marine.id;
  world.fog.update(world);

  stepSeconds(world, 1.5, 0.1);
  assert.equal(t1Hydra.hp, 200, 'Static Team 0 opponent must deal 0 damage to player-controlled Team 1');
  assert.ok(t0Marine.hp < 200, 'Player-controlled Team 1 unit should attack and damage static Team 0');

  // Toggle Opponent Control to Bot (passiveTeam = null): Team 0 fights back and Bot can command Team 0
  world.setPassiveTeam(null);
  assert.equal(world.passiveTeam, null, 'Neither team should be static when Bot controls opponent');
  assert.equal(world.testingMode, true, 'Testing mode flag must stay active so match timer stays disabled');

  const bot = new AICommander(world, { team: 0, difficulty: 'veteran', personality: 'aggressive' });
  world.teams[0].minerals = 500;
  const hydraHpBefore = t1Hydra.hp;
  for (let i = 0; i < 20; i++) {
    world.update(0.1);
    bot.update(0.1);
  }
  assert.ok(t1Hydra.hp < hydraHpBefore, 'Once switched to Bot control, Team 0 opponent must fight back');

  // Verify no tiebreaker timeout in Testing mode even while Bot is active
  world.time = MATCH_TIMING.TIEBREAKER_MAX_SEC + 15;
  world.update(0.1);
  assert.equal(world.status, MATCH_STATUS.PLAYING, 'Testing mode with Bot must still skip tiebreaker timeout');
  assert.equal(world.phase, MATCH_PHASE.REGULATION, 'Testing mode with Bot must stay in Regulation phase');

  // Toggle Fog of War OFF and verify whole map & enemy HQ are visible in serialized snapshot
  const enemyHq = world.entities.find((e) => e.team === 1 && e.isMainBase);
  assert.ok(enemyHq, 'Enemy main base should exist');
  const snapWithFog = world.serializeForTeam(0);
  assert.equal(snapWithFog.fogEnabled, true, 'Fog of War should be enabled by default');
  assert.equal(
    snapWithFog.entities.some((e) => e.id === enemyHq.id),
    false,
    'Unscouted enemy HQ should be hidden while Fog of War is ON'
  );

  world.setFogEnabled(false);
  const snapNoFog = world.serializeForTeam(0);
  assert.equal(snapNoFog.fogEnabled, false, 'Snapshot should report fogEnabled=false when toggled OFF');
  assert.ok(
    snapNoFog.fogGrid.every((s) => s === FOG_STATE.VISIBLE),
    'All fog tiles must be VISIBLE when Fog of War is OFF'
  );
  assert.equal(
    snapNoFog.entities.some((e) => e.id === enemyHq.id),
    true,
    'Enemy HQ should be visible across the map when Fog of War is OFF'
  );

  // Toggle Fog of War back ON and verify unscouted enemy HQ hides again
  world.setFogEnabled(true);
  const snapFogRestored = world.serializeForTeam(0);
  assert.equal(snapFogRestored.fogEnabled, true, 'Snapshot should report fogEnabled=true after restoring Fog');
  assert.equal(
    snapFogRestored.entities.some((e) => e.id === enemyHq.id),
    false,
    'Unscouted enemy HQ should be hidden again when Fog of War is turned back ON'
  );

  // Toggle Immediate Build ON for Team 0 (while Team 1 Bot builds at normal speed)
  world.teams[0].minerals = 1500;
  world.teams[0].gas = 500;
  world.teams[1].minerals = 1500;
  world.setInstantBuild(true, 0);

  const raxRes = world.buildStructureOnTile(0, 'barracks', 6, 36);
  assert.equal(raxRes.ok, true, raxRes.reason);
  assert.equal(raxRes.building.isConstructed, true, 'Immediate Build must construct player building instantly');
  assert.equal(raxRes.building.hp, raxRes.building.maxHp, 'Instant building must spawn at full HP');

  const marinesBefore = world.entities.filter((e) => e.team === 0 && e.typeId === 'marine').length;
  const trainRes = world.trainUnit(0, raxRes.building.id, 'marine');
  assert.equal(trainRes.ok, true, trainRes.reason);
  const marinesAfter = world.entities.filter((e) => e.team === 0 && e.typeId === 'marine').length;
  assert.equal(marinesAfter, marinesBefore + 1, 'Immediate Build must train queued unit instantly');

  const labRes = world.buildStructureOnTile(0, 'techlab', 10, 36);
  assert.equal(labRes.ok, true, labRes.reason);
  assert.equal(labRes.building.isConstructed, true, 'Immediate Build must construct Tech Lab instantly');
  const resUpg = world.researchUpgrade(0, labRes.building.id, 'gauss_weapons');
  assert.equal(resUpg.ok, true, resUpg.reason);
  assert.equal(world.hasUpgrade(0, 'gauss_weapons'), true, 'Immediate Build must finish research instantly');

  // Verify Team 1 still constructs at normal speed when scoped to Team 0
  const poolRes = world.buildStructureOnTile(1, 'pool', 6, 10);
  assert.equal(poolRes.ok, true, poolRes.reason);
  assert.equal(poolRes.building.isConstructed, false, 'Team 1 Bot should still build normally when scoped to Team 0');

  // Enabling Immediate Build globally (team=null) finishes Team 1 in-progress Pool immediately too
  world.setInstantBuild(true, null);
  assert.equal(poolRes.building.isConstructed, true, 'Toggling global Immediate Build must finish in-progress buildings immediately');

  // Toggle Cost 0 ON for Team 0 with 0 minerals, 0 gas, and 0 energy
  world.teams[0].minerals = 0;
  world.teams[0].gas = 0;
  world.teams[0].energy = 0;
  world.setZeroCost(true, 0);
  world.setInstantBuild(true, 0);

  const depotRes = world.buildStructureOnTile(0, 'depot', 20, 36);
  assert.equal(depotRes.ok, true, depotRes.reason);
  assert.equal(world.teams[0].minerals, 0, 'Cost 0 should deduct 0 minerals when building');

  const ghostRes = world.buildStructureOnTile(0, 'factory', 14, 36);
  assert.equal(ghostRes.ok, true, ghostRes.reason);
  assert.equal(world.teams[0].minerals, 0, 'Cost 0 must allow gas/mineral structures at 0/0 resources');
  assert.equal(world.teams[0].gas, 0, 'Cost 0 must deduct 0 gas');

  const tankTrain = world.trainUnit(0, ghostRes.building.id, 'tank');
  assert.equal(tankTrain.ok, true, tankTrain.reason);
  assert.equal(world.teams[0].minerals, 0, 'Cost 0 must train Gas units at 0 resources');

  const techRes = world.researchUpgrade(0, labRes.building.id, 'combat_shields');
  assert.equal(techRes.ok, true, techRes.reason);
  assert.equal(world.hasUpgrade(0, 'combat_shields'), true, 'Cost 0 must allow free research');

  const scanRes = world.useCommandAbility(0, 'scanner_sweep', { x: 270, y: 200 });
  assert.equal(scanRes.ok, true, scanRes.reason);
  assert.equal(world.teams[0].energy, 0, 'Cost 0 must allow Commander Powers at 0 energy');

  // Salvaging a Cost 0 building must refund 0 resources
  const salvageRes = world.salvageStructure(0, depotRes.building.id);
  assert.equal(salvageRes.ok, true, salvageRes.reason);
  assert.equal(world.teams[0].minerals, 0, 'Salvaging a Cost 0 structure should not grant free minerals');

  // Verify snapshot zeroCost flag and Team 1 Bot isolation
  assert.equal(world.serializeForTeam(0).zeroCost, true, 'Team 0 snapshot should report zeroCost=true');
  assert.equal(world.serializeForTeam(1).zeroCost, false, 'Team 1 Bot snapshot should still pay normal costs');
  world.teams[1].minerals = 0;
  const botBlocked = world.buildStructureOnTile(1, 'biopod', 20, 10);
  assert.equal(botBlocked.ok, false, 'Team 1 Bot should still require resources when Cost 0 is scoped to Team 0');
});

test('7-Part Starfront Academy Tutorial: covers Screen & Controls, SCVs/Building, Army/Upgrades, Battling, Kryll Swarm, Lotus Covenant, and Unassisted Easy Bot Battle', () => {
  assert.equal(TUTORIAL_PARTS.length, 7);
  assert.equal(getNextTutorialPartId('part0_orientation'), 'part1_building');
  assert.equal(getNextTutorialPartId('part1_building'), 'part2_army');
  assert.equal(getNextTutorialPartId('part4_factions'), 'part5_lotus');
  assert.equal(getNextTutorialPartId('part5_lotus'), 'part6_skirmish');
  assert.equal(getNextTutorialPartId('part6_skirmish'), null);

  function buildOnFirstOpen(world, team, typeId) {
    const hq = world.entities.find((e) => e.team === team && e.isMainBase && !e.isDead);
    const htx = Math.floor((hq?.x ?? 270) / TILE_SIZE);
    const hty = Math.floor((hq?.y ?? 840) / TILE_SIZE);
    for (let r = 2; r <= 12; r++) {
      for (let dy = -r; dy <= Math.min(r, 4); dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const chk = world.canPlaceBuilding(team, typeId, htx + dx, hty + dy);
          if (chk.ok) {
            return world.buildStructureOnTile(team, typeId, chk.tileX ?? htx + dx, chk.tileY ?? hty + dy);
          }
        }
      }
    }
    return { ok: false, reason: `No open tile found for ${typeId}` };
  }

  // ---- PART 1: Screen & Controls (Orientation Tour) ----
  const w0 = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
    tutorialMode: true,
  });
  setupTutorialWorld(w0, 'part0_orientation');
  const starterMarines0 = w0.entities.filter(
    (e) => e.team === 0 && e.typeId === 'marine' && !e.isDead
  );
  assert.equal(starterMarines0.length, 2, 'Part 1 spawns 2 starter Marines near HQ for controls practice');

  const tut0 = new TutorialController(w0, 'vanguard', 'part0_orientation');
  const s0BaseUi = { activeTab: 'base', baseSubMode: 'construct', buildFilter: 'all' };

  // Step 1: HUD Bar & Hold for Info (banner docked at bottom so top HUD & HOLD tag stay unobstructed)
  const t0Step1 = tut0.getState(s0BaseUi);
  assert.equal(t0Step1.stepId, 'tour_top_hud');
  assert.equal(t0Step1.bannerPos, 'bottom');
  assert.equal(t0Step1.uiTarget?.selector, '[data-hud-info="minerals"]');
  tut0.onHudInfoOpened('minerals');

  // Step 2: Powers, Clock & Fog of War
  const t0Step2 = tut0.update(w0, s0BaseUi).state;
  assert.equal(t0Step2.stepId, 'tour_powers_and_clock');
  assert.equal(t0Step2.bannerPos, 'bottom');
  assert.equal(t0Step2.uiTarget?.selector, '#btn-power-0');
  tut0.onHudInfoOpened('power_0');

  // Step 3: Tap Command Center on Map
  const t0Step3 = tut0.update(w0, s0BaseUi).state;
  assert.equal(t0Step3.stepId, 'tour_inspect_building');
  assert.equal(t0Step3.beacon?.label, 'Tap Your HQ');
  const cc0 = w0.entities.find((e) => e.team === 0 && e.isMainBase && !e.isDead);
  assert.ok(cc0);
  tut0.onBuildingSelected(cc0.id);

  // Step 4: Base & Build Deck + Category Filter
  const s0BuildingUi = { activeTab: 'base', baseSubMode: 'building', selectedBuildingId: cc0.id, buildFilter: 'all' };
  const t0Step4 = tut0.update(w0, s0BuildingUi).state;
  assert.equal(t0Step4.stepId, 'tour_build_panel');
  assert.equal(t0Step4.uiTarget?.selector, '#tab-base');
  assert.equal(tut0.getState(s0BaseUi).uiTarget?.selector, '[data-build-filter="military"]');

  // Step 5: Preview & Cancel Refinery (guides Base filter if on Military, then highlights Refinery card!)
  const s0MilitaryUi = { activeTab: 'base', baseSubMode: 'construct', buildFilter: 'military', placementMode: null };
  const t0Step5 = tut0.update(w0, s0MilitaryUi).state;
  assert.equal(t0Step5.stepId, 'tour_place_preview');
  assert.equal(t0Step5.uiTarget?.selector, '[data-build-filter="base"]');
  const s0BaseFilterUi = { activeTab: 'base', baseSubMode: 'construct', buildFilter: 'base', placementMode: null };
  assert.equal(
    tut0.getState(s0BaseFilterUi).uiTarget?.selector,
    '[data-build-type="refinery"]',
    'Part 1 Step 5/7 must highlight the Refinery build card'
  );
  const s0PlacingUi = {
    activeTab: 'base',
    baseSubMode: 'construct',
    buildFilter: 'base',
    placementMode: { buildingTypeId: 'refinery', tileW: 2, tileH: 2 },
  };
  assert.equal(tut0.update(w0, s0PlacingUi).state.stepId, 'tour_place_preview');
  assert.equal(tut0.getState(s0PlacingUi).uiTarget?.selector, '#btn-place-cancel');
  assert.equal(tut0.getState(s0PlacingUi).beacon?.label, 'Green = OK to Build');
  assert.ok(
    tut0.getState(s0PlacingUi).instruction.includes('Green = OK to build'),
    'Part 1 Step 5/7 must clarify that Green = OK to build (not Gas Geyser)'
  );
  // Canceling placement after previewing advances to Army tab step
  const t0Step6 = tut0.update(w0, s0BaseFilterUi).state;
  assert.equal(t0Step6.stepId, 'tour_army_tab');
  assert.equal(t0Step6.uiTarget?.selector, '#tab-army');

  // Step 6: Army Panel & Moving Troops
  const s0ArmyUi = {
    activeTab: 'army',
    hasSelectedArmy: true,
    selectedUnitIds: new Set(starterMarines0.map((m) => m.id)),
  };
  const moveMarineCmd = {
    type: 'command_units',
    unitIds: starterMarines0.map((m) => m.id),
    order: { type: ORDER_TYPES.MOVE, x: cc0.x + 60, y: cc0.y - 100 },
  };
  assert.equal(w0.applyPlayerCommand(0, moveMarineCmd).ok, true);
  tut0.onPlayerCommand(moveMarineCmd);

  // Step 7: Deselect & Direct Map Selection
  const t0Step7 = tut0.update(w0, s0ArmyUi).state;
  assert.equal(t0Step7.stepId, 'tour_select_deselect');
  assert.equal(t0Step7.uiTarget?.selector, '#btn-army-deselect');
  tut0.onArmyDeselected();
  assert.equal(tut0.update(w0, { activeTab: 'army', hasSelectedArmy: false }).state.stepId, 'tour_select_deselect');
  tut0.onUnitSelectedOnMap([starterMarines0[0].id], false);
  const p0End = tut0.update(w0, s0ArmyUi);
  assert.equal(p0End.finished, true);
  assert.equal(p0End.partCompleted, true);
  assert.equal(p0End.nextPartId, 'part1_building');

  // ---- PART 2: SCVs, Resources & Building ----
  const w1 = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
    tutorialMode: true,
  });
  setupTutorialWorld(w1, 'part1_building');
  const tut1 = new TutorialController(w1, 'vanguard', 'part1_building');
  const s1Ui = { activeTab: 'base', baseSubMode: 'construct', buildFilter: 'all' };
  const scvTrainState = tut1.getState(s1Ui);
  assert.equal(scvTrainState.stepId, 'train_scv');
  assert.equal(scvTrainState.bannerPos, 'top', 'Home base tasks must place tutorial panel at top');

  const cc1 = w1.entities.find((e) => e.team === 0 && e.isMainBase && !e.isDead);
  assert.ok(cc1);
  assert.equal(w1.trainUnit(0, cc1.id, 'scv').ok, true);
  // Must wait for the SCV to actually finish training & spawn (not jump on queue click)
  assert.equal(tut1.update(w1, s1Ui).state.stepId, 'train_scv');
  stepSeconds(w1, 6.0, 0.1);
  assert.equal(tut1.update(w1, s1Ui).state.stepId, 'move_scv');

  const scv1 = w1.entities.find((e) => e.team === 0 && e.isWorker && !e.isDead);
  assert.ok(scv1);
  const moveScvCmd = {
    type: 'command_units',
    unitIds: [scv1.id],
    order: { type: ORDER_TYPES.MOVE, x: cc1.x + 60, y: cc1.y - 80 },
  };
  assert.equal(w1.applyPlayerCommand(0, moveScvCmd).ok, true);
  tut1.onPlayerCommand(moveScvCmd);
  // Must wait for the SCV to actually travel and arrive before advancing
  assert.equal(tut1.update(w1, s1Ui).state.stepId, 'move_scv');
  stepSeconds(w1, 4.0, 0.1);
  // Step 3: Deselect SCV -> Tap Idle SCV button -> Mine Blue Crystal
  const scvSelectedUi = { activeTab: 'army', hasSelectedArmy: true, selectedUnitIds: new Set([scv1.id]) };
  const idleDeselectState = tut1.update(w1, scvSelectedUi).state;
  assert.equal(idleDeselectState.stepId, 'mine_crystals_scv');
  assert.equal(
    idleDeselectState.uiTarget?.selector,
    '#btn-army-deselect',
    'mine_crystals_scv must first ask player to DESELECT the SCV'
  );
  tut1.onArmyDeselected();
  const idleBtnState = tut1.update(w1, { activeTab: 'army', hasSelectedArmy: false, selectedUnitIds: new Set() }).state;
  assert.equal(
    idleBtnState.uiTarget?.selector,
    '#btn-idle-workers:not(.hidden)',
    'After deselecting, mine_crystals_scv must highlight the Idle SCV button'
  );
  tut1.onIdleWorkerButtonClicked([scv1.id]);

  const blueCrystal = w1.resources.find((r) => r.kind === 'mineral' && r.y > WORLD_HEIGHT * 0.6);
  assert.ok(blueCrystal);
  const mineScvCmd = {
    type: 'command_units',
    unitIds: [scv1.id],
    order: { type: ORDER_TYPES.HARVEST, targetResourceId: blueCrystal.id },
  };
  assert.equal(w1.applyPlayerCommand(0, mineScvCmd).ok, true);
  tut1.onPlayerCommand(mineScvCmd);
  // Must wait for the SCV to reach the Blue Crystal and start mining
  assert.equal(tut1.update(w1, s1Ui).state.stepId, 'mine_crystals_scv');
  for (let i = 0; i < 100 && tut1.currentStep?.id === 'mine_crystals_scv'; i++) {
    w1.update(0.1);
    tut1.update(w1, s1Ui);
  }

  // Step 4: Fill Capacity to 12/12 by training SCVs -> demonstrates why Capacity Depots are needed!
  const capLimitState = tut1.getState(s1Ui);
  assert.equal(capLimitState.stepId, 'reach_capacity_limit');
  assert.equal(w1.teams[0].supplyUsed, 10, 'Part 2 starts at 9/12 + 1 trained SCV = 10/12');
  assert.equal(w1.trainUnit(0, cc1.id, 'scv').ok, true);
  assert.equal(w1.trainUnit(0, cc1.id, 'scv').ok, true);
  stepSeconds(w1, 8.0, 0.1);
  assert.equal(w1.teams[0].supplyUsed, 12, 'Training 2 more SCVs fills Capacity to 12/12');

  const s2State = tut1.update(w1, s1Ui).state;
  assert.equal(s2State.stepId, 'build_supply');
  assert.equal(s2State.uiTarget?.selector, '[data-build-type="depot"]');

  assert.equal(w1.buildStructureOnTile(0, 'depot', 16, 39).ok, true);
  // Building Depot alone is not enough — Depot must finish and player must create another unit!
  assert.equal(tut1.update(w1, s1Ui).state.stepId, 'build_supply');
  completeAllBuildings(w1);
  w1.update(0.1);
  assert.ok(w1.teams[0].supplyCap >= 22, 'Completed Depot must raise Capacity to 22');
  const postDepotState = tut1.update(w1, {
    activeTab: 'base',
    baseSubMode: 'building',
    selectedBuildingId: cc1.id,
  }).state;
  assert.equal(postDepotState.stepId, 'build_supply', 'Player must train a unit after Capacity rises');
  assert.equal(postDepotState.uiTarget?.selector, '[data-train-unit="scv"]');
  assert.equal(w1.trainUnit(0, cc1.id, 'scv').ok, true);
  stepSeconds(w1, 6.0, 0.1);
  assert.equal(tut1.update(w1).state.stepId, 'build_gas');

  const homeGas = w1.resources.find((r) => r.kind === 'gas' && r.y > WORLD_HEIGHT * 0.6);
  assert.ok(homeGas);
  assert.equal(
    w1.buildStructureOnTile(0, 'refinery', Math.floor(homeGas.x / TILE_SIZE), Math.floor(homeGas.y / TILE_SIZE)).ok,
    true
  );
  assert.equal(tut1.update(w1).state.stepId, 'gather_gold');

  const worker1 = w1.entities.find((e) => e.team === 0 && e.isWorker && !e.isDead);
  const goldNode = w1.resources.find((r) => r.kind === 'gold_mineral' && r.y > WORLD_HEIGHT * 0.45);
  assert.ok(worker1 && goldNode, 'Map must provide mid-map gold_mineral node');

  // Even if stale SCV IDs remain in selectedUnitIds while on Base tab, gather_gold must still guide OPEN ARMY -> SELECT SCV
  const goldOnBaseUi = {
    activeTab: 'base',
    baseSubMode: 'construct',
    selectedUnitIds: new Set([worker1.id]),
  };
  assert.equal(
    tut1.getState(goldOnBaseUi).uiTarget?.selector,
    '#tab-army',
    'P1 7/8 gather_gold must guide OPEN ARMY when on Base tab'
  );
  const goldOnArmyNoScv = {
    activeTab: 'army',
    selectedUnitIds: new Set(),
  };
  assert.equal(
    tut1.getState(goldOnArmyNoScv).uiTarget?.selector,
    '[data-troop-type="scv"]',
    'P1 7/8 gather_gold must guide SELECT SCV when on Army tab without an SCV selected'
  );
  const goldOnArmyWithScv = {
    activeTab: 'army',
    selectedUnitIds: new Set([worker1.id]),
  };
  assert.equal(
    tut1.getState(goldOnArmyWithScv).uiTarget,
    null,
    'P1 7/8 gather_gold clears UI pointer once an SCV is actively selected on Army tab'
  );

  const goldBeacon = tut1.getState().beacon;
  assert.ok(goldBeacon && goldBeacon.y < 600, `Part 1 gather_gold beacon must point at mid-map Gold (y=${goldBeacon?.y})`);
  const harvestCmd = {
    type: 'command_units',
    unitIds: [worker1.id],
    order: { type: ORDER_TYPES.HARVEST, targetResourceId: goldNode.id },
  };
  assert.equal(w1.applyPlayerCommand(0, harvestCmd).ok, true);
  tut1.onPlayerCommand(harvestCmd);
  // Completes immediately once ordered to mine Gold (eliminating long passive walk wait)
  const s5State = tut1.update(w1, { activeTab: 'base', baseSubMode: 'construct', buildFilter: 'all' }).state;
  assert.equal(s5State.stepId, 'build_barracks');
  assert.equal(s5State.uiTarget?.selector, '[data-build-filter="military"]');
  assert.equal(
    tut1.getState({ activeTab: 'base', baseSubMode: 'construct', buildFilter: 'military' }).uiTarget?.selector,
    '[data-build-type="barracks"]'
  );

  assert.equal(w1.buildStructureOnTile(0, 'barracks', 12, 34).ok, true);
  const p1End = tut1.update(w1);
  assert.equal(p1End.finished, true);
  assert.equal(p1End.partCompleted, true);
  assert.equal(p1End.nextPartId, 'part2_army');
  assert.equal(p1End.state.active, true);

  // ---- PART 3: Army, Air & Defense ----
  const w2 = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
    tutorialMode: true,
  });
  setupTutorialWorld(w2, 'part2_army');
  const tut2 = new TutorialController(w2, 'vanguard', 'part2_army');
  const rax2 = w2.entities.find((e) => e.team === 0 && e.typeId === 'barracks' && e.isConstructed);
  assert.ok(rax2, 'Part 3 pre-builds a constructed Barracks');
  assert.ok(w2.teams[0].supplyCap >= 30, 'Part 3 pre-builds enough Capacity so no busywork Depot step is needed');
  assert.equal(tut2.getState().stepId, 'train_squad');

  assert.equal(w2.trainUnit(0, rax2.id, 'marine').ok, true);
  assert.equal(w2.trainUnit(0, rax2.id, 'marine').ok, true);
  assert.equal(w2.trainUnit(0, rax2.id, 'medic').ok, true);
  stepSeconds(w2, 14.0, 0.1);
  assert.equal(tut2.update(w2).state.stepId, 'build_techlab', 'Part 3 advances directly to Tech Lab without Expand Capacity busywork');

  const labRes = buildOnFirstOpen(w2, 0, 'techlab');
  assert.equal(labRes.ok, true, labRes.reason);
  assert.equal(tut2.update(w2).state.stepId, 'research_upgrade');

  completeAllBuildings(w2);
  assert.equal(w2.researchUpgrade(0, labRes.building.id, 'gauss_weapons').ok, true);
  stepSeconds(w2, 22.0, 0.1);
  assert.equal(tut2.update(w2).state.stepId, 'build_factory_tank');

  const facRes = buildOnFirstOpen(w2, 0, 'factory');
  assert.equal(facRes.ok, true, facRes.reason);
  completeAllBuildings(w2);
  assert.equal(w2.trainUnit(0, facRes.building.id, 'tank').ok, true);
  stepSeconds(w2, 12.0, 0.1);
  assert.equal(tut2.update(w2).state.stepId, 'build_starport_wraith');

  const portRes = buildOnFirstOpen(w2, 0, 'starport');
  assert.equal(portRes.ok, true, portRes.reason);
  completeAllBuildings(w2);
  assert.equal(w2.trainUnit(0, portRes.building.id, 'wraith').ok, true);
  stepSeconds(w2, 12.0, 0.1);
  assert.equal(tut2.update(w2).state.stepId, 'build_defense_salvage');

  const turRes = buildOnFirstOpen(w2, 0, 'turret');
  assert.equal(turRes.ok, true, turRes.reason);
  const preSalvageState = tut2.update(w2, {
    activeTab: 'base',
    baseSubMode: 'building',
    selectedBuildingId: turRes.building.id,
  }).state;
  assert.equal(preSalvageState.stepId, 'build_defense_salvage');
  assert.equal(preSalvageState.uiTarget?.selector, '[data-action="salvage"]');

  assert.equal(w2.applyPlayerCommand(0, { type: 'salvage', buildingId: turRes.building.id }).ok, true);
  tut2.onPlayerCommand({ type: 'salvage', buildingId: turRes.building.id });
  const p2End = tut2.update(w2);
  assert.equal(p2End.finished, true);
  assert.equal(p2End.nextPartId, 'part3_battling');

  // ---- PART 4: Battling, Micro, Gold Expansion, Stimpack & Air Counter ----
  const clockInfo = HUDController.prototype._getHudInfoContent.call(
    { _latestSnapshot: null, lobbyConfig: { playerFaction: 'vanguard' } },
    'clock'
  );
  assert.ok(clockInfo?.bodyHtml?.includes('Match Phases'), 'Clock hold-info must have Match Phases section');
  assert.ok(clockInfo?.bodyHtml?.includes('Win Conditions'), 'Clock hold-info must have Win Conditions section');
  assert.ok(
    clockInfo?.bodyHtml?.includes('Tiebreaker') && clockInfo?.bodyHtml?.includes('Main Base HP'),
    'Clock hold-info must explain how a player wins in Tiebreaker'
  );

  const w3 = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
    tutorialMode: true,
  });
  setupTutorialWorld(w3, 'part3_battling');
  const tut3 = new TutorialController(w3, 'vanguard', 'part3_battling');
  assert.equal(tut3.getState().stepId, 'learn_win_conditions');
  assert.equal(tut3.getState().uiTarget?.selector, '[data-hud-info="clock"]');

  tut3.onHudInfoOpened('clock');
  const microState1 = tut3.update(w3, { activeTab: 'army', hasSelectedArmy: true }).state;
  assert.equal(microState1.stepId, 'army_micro_tools');
  assert.equal(
    microState1.uiTarget?.selector,
    '[data-subset="half"]',
    'Part 4 Step 2 must require pressing 50% Split first before assigning Squad A'
  );

  const army3 = w3.entities.filter(
    (e) => e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isWorker && !e.isDead && e.typeId
  );
  assert.equal(army3.length, 6, 'Part 4 starts with 6 Marines only');
  assert.ok(
    army3.every((u) => u.typeId === 'marine'),
    'Part 4 starter combat army must be Marines only'
  );

  // Pressing Sq A before 50% Split must NOT advance past 50%
  tut3.onArmyMicroUsed('squad_a');
  assert.equal(
    tut3.update(w3, { activeTab: 'army', hasSelectedArmy: true }).state.uiTarget?.selector,
    '[data-subset="half"]'
  );

  tut3.onArmyMicroUsed('half');
  const microState1b = tut3.update(w3, { activeTab: 'army', hasSelectedArmy: true, subsetMode: 'half' }).state;
  assert.equal(microState1b.stepId, 'army_micro_tools');
  assert.equal(microState1b.uiTarget?.selector, '#btn-assign-squad-a');

  tut3.onArmyMicroUsed('squad_a');
  const microState2 = tut3.update(w3, { activeTab: 'army', hasSelectedArmy: true, subsetMode: 'half' }).state;
  assert.equal(microState2.stepId, 'army_micro_tools');
  assert.equal(microState2.uiTarget?.selector, '[data-order="move"]');

  tut3.onArmyMicroUsed('move');
  const microState3 = tut3.update(w3, { activeTab: 'army', hasSelectedArmy: true }).state;
  assert.equal(microState3.stepId, 'army_micro_tools', 'Must require returning back to A-Move after trying Move');
  assert.equal(microState3.uiTarget?.selector, '[data-order="attack_move"]');

  tut3.onArmyMicroUsed('attack_move');
  assert.equal(tut3.update(w3).state.stepId, 'capture_watchtower');
  w3.commandUnits(0, army3.map((u) => u.id), {
    type: ORDER_TYPES.MOVE,
    x: w3.watchtower.x,
    y: w3.watchtower.y,
  });
  stepSeconds(w3, 6.0, 0.1);
  assert.equal(w3.watchtower.ownerTeam, 0);
  const midGoldState = tut3.update(w3).state;
  assert.equal(midGoldState.stepId, 'contest_mid_gold');
  assert.ok(midGoldState.beacon && midGoldState.beacon.label.includes('Gold'));
  assert.equal(tut3._goldGuardIds.length, 4, 'Part 4 contest_mid_gold must spawn 2 enemy Drones + 2 guards on mid-map Gold');

  // Verify spawned enemy units stay at Gold (HOLD) and NEVER walk back to the base!
  const goldGuardStartPos = tut3._goldGuardIds.map((id) => {
    const ent = w3.getEntityById(id);
    assert.equal(ent.order, ORDER_TYPES.HOLD, 'Tutorial Gold enemies must hold position');
    return { id, x: ent.x, y: ent.y };
  });
  stepSeconds(w3, 4.0, 0.1);
  for (const gp of goldGuardStartPos) {
    const ent = w3.getEntityById(gp.id);
    assert.ok(ent && !ent.isDead);
    assert.ok(
      Math.hypot(ent.x - gp.x, ent.y - gp.y) < 12,
      `Enemy Gold unit ${ent.typeId} must not walk away toward a base (drifted ${Math.hypot(ent.x - gp.x, ent.y - gp.y).toFixed(1)}px)`
    );
  }

  w3.commandUnits(0, army3.map((u) => u.id), {
    type: ORDER_TYPES.ATTACK_MOVE,
    x: midGoldState.beacon.x,
    y: midGoldState.beacon.y,
  });
  stepSeconds(w3, 12.0, 0.1);
  for (let follow = 0; follow < 4; follow++) {
    const curState = tut3.update(w3).state;
    if (curState.stepId !== 'contest_mid_gold' || !curState.beacon) break;
    w3.commandUnits(0, army3.map((u) => u.id), {
      type: ORDER_TYPES.ATTACK_MOVE,
      x: curState.beacon.x,
      y: curState.beacon.y,
    });
    stepSeconds(w3, 8.0, 0.1);
  }
  const expandState = tut3.update(w3).state;
  assert.equal(expandState.stepId, 'expand_gold_base');
  assert.ok(expandState.beacon?.label?.includes('2nd HQ'));

  const expHint0 = w3.map.expansionHints.find((h) => h.team === 0);
  assert.ok(expHint0);
  const expCcRes = w3.buildStructureOnTile(0, 'cc', expHint0.tileX, expHint0.tileY);
  assert.equal(expCcRes.ok, true, expCcRes.reason);
  // Building 2nd HQ alone is not enough — player must train 1 SCV from the 2nd HQ!
  assert.equal(tut3.update(w3).state.stepId, 'expand_gold_base');
  completeAllBuildings(w3);
  const expTrainState = tut3.update(w3, {
    activeTab: 'base',
    baseSubMode: 'building',
    selectedBuildingId: expCcRes.building.id,
  }).state;
  assert.equal(expTrainState.stepId, 'expand_gold_base');
  assert.equal(expTrainState.uiTarget?.selector, '[data-train-unit="scv"]');
  assert.equal(w3.trainUnit(0, expCcRes.building.id, 'scv').ok, true);
  tut3.onPlayerCommand({ type: 'train_unit', buildingId: expCcRes.building.id, unitTypeId: 'scv' });
  stepSeconds(w3, 4.0, 0.1);
  assert.equal(tut3.update(w3).state.stepId, 'use_commander_power');

  const enemyHq3 = w3.entities.find((e) => e.team === 1 && e.isMainBase);
  assert.equal(w3.useCommandAbility(0, 'scanner_sweep', { x: enemyHq3.x, y: enemyHq3.y }).ok, true);
  tut3.onPlayerCommand({ type: 'command_ability', abilityId: 'scanner_sweep' });

  // Step 7: Stimpack Combat Drill — Marines ONLY; lose without Stimpack (auto-retry), win WITH Stimpack!
  const stimState0 = tut3.update(w3, { activeTab: 'army', hasSelectedArmy: true }).state;
  assert.equal(stimState0.stepId, 'use_unit_ability');
  assert.equal(stimState0.uiTarget?.selector, '[data-unit-ability-id="stimpack"]');
  assert.equal(tut3._stimChallengeIds.length, 3, 'Stimpack drill spawns 3 enemy Hydralisks');
  const stimMarinesAttempt1 = w3.entities.filter(
    (e) => e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isWorker && !e.isDead && e.hp > 0
  );
  assert.equal(stimMarinesAttempt1.length, 6, 'Stimpack drill provides exactly 6 Marines');
  assert.ok(stimMarinesAttempt1.every((u) => u.typeId === 'marine'), 'Stimpack drill must use Marines only');

  // Attempt 1: Attack WITHOUT Stimpack -> Marines must LOSE and trigger automatic retry!
  w3.commandUnits(0, stimMarinesAttempt1.map((u) => u.id), {
    type: ORDER_TYPES.ATTACK_MOVE,
    x: stimState0.beacon.x,
    y: stimState0.beacon.y,
  });
  for (let i = 0; i < 180 && tut3._stimAttemptCount === 0; i++) {
    w3.update(0.1);
    tut3.update(w3);
  }
  assert.equal(tut3.currentStep?.id, 'use_unit_ability', 'Must stay on Stimpack step after losing without Stimpack');
  assert.equal(tut3._stimAttemptCount, 1, 'Losing without Stimpack must trigger automatic retry');
  assert.equal(tut3._stimRetryReason, 'lost');

  // Attempt 2: Attack WITH Stimpack -> Marines must WIN and advance to Ground vs Air Tank drill!
  const stimMarinesAttempt2 = w3.entities.filter(
    (e) => e.team === 0 && e.typeId === 'marine' && !e.isDead && e.hp > 0
  );
  assert.equal(stimMarinesAttempt2.length, 6, 'Retry must deploy 6 fresh Marines');
  const stimBeacon2 = tut3.getState().beacon;
  w3.commandUnits(0, stimMarinesAttempt2.map((u) => u.id), {
    type: ORDER_TYPES.ATTACK_MOVE,
    x: stimBeacon2.x,
    y: stimBeacon2.y,
  });
  let stimActivated = false;
  for (let i = 0; i < 180 && tut3.currentStep?.id === 'use_unit_ability'; i++) {
    w3.update(0.1);
    if (!stimActivated && stimMarinesAttempt2.some((m) => m.hp < m.maxHp)) {
      const aliveIds = stimMarinesAttempt2.filter((m) => !m.isDead && m.hp > 0).map((m) => m.id);
      assert.equal(w3.useUnitAbility(0, aliveIds, 'stimpack').ok, true);
      tut3.onPlayerCommand({ type: 'unit_ability', abilityId: 'stimpack', unitIds: aliveIds });
      stimActivated = true;
    }
    tut3.update(w3);
  }
  assert.equal(stimActivated, true, 'Stimpack should activate upon engaging Hydralisks');

  // Step 8: Ground vs Air Study — ONLY ground-targeting Siege Tanks fight Air Mutalisks and lose!
  const tankAirState = tut3.update(w3).state;
  assert.equal(tankAirState.stepId, 'air_lesson_tanks');
  assert.equal(tut3._lessonTankIds.length, 2, 'Ground vs Air study deploys 2 ground-only Siege Tanks');
  assert.equal(tut3._airSquadIds.length, 2, 'Ground vs Air study spawns 2 flying Mutalisks');
  const combatInStep8 = w3.entities.filter(
    (e) => e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isWorker && !e.isDead && e.hp > 0
  );
  assert.ok(
    combatInStep8.every((u) => u.typeId === 'tank'),
    'air_lesson_tanks must give player ONLY ground-targeting units (no leftover Marines)'
  );

  w3.commandUnits(0, tut3._lessonTankIds, {
    type: ORDER_TYPES.ATTACK_MOVE,
    x: tankAirState.beacon.x,
    y: tankAirState.beacon.y,
  });
  stepSeconds(w3, 14.0, 0.1);
  const counterAirState = tut3.update(w3, {
    activeTab: 'base',
    baseSubMode: 'construct',
    buildFilter: 'military',
  }).state;
  assert.equal(
    counterAirState.stepId,
    'air_lesson_counter',
    'Enemy Air units must destroy the 2 ground-only Tanks and advance to Starport + Air counter step'
  );
  assert.equal(
    counterAirState.uiTarget?.selector,
    '[data-build-type="starport"]',
    'air_lesson_counter must guide player to build a Starport'
  );
  const freeAirOrMarines = w3.entities.filter(
    (e) => e.team === 0 && !e.isDead && (e.typeId === 'marine' || e.typeId === 'wraith')
  );
  assert.equal(
    freeAirOrMarines.length,
    0,
    'air_lesson_counter must NOT spawn free Marines or Wraiths — player builds Starport & trains Air units!'
  );

  // Step 9: Build Starport, train 2 flying Wraiths, and shoot down the Air Mutalisks!
  const starportRes3 = buildOnFirstOpen(w3, 0, 'starport');
  assert.equal(starportRes3.ok, true, starportRes3.reason);
  completeAllBuildings(w3);
  w3.update(0.1);
  const trainWraithState = tut3.update(w3, {
    activeTab: 'base',
    baseSubMode: 'building',
    selectedBuildingId: starportRes3.building.id,
  }).state;
  assert.equal(trainWraithState.stepId, 'air_lesson_counter');
  assert.equal(trainWraithState.uiTarget?.selector, '[data-train-unit="wraith"]');

  assert.equal(w3.trainUnit(0, starportRes3.building.id, 'wraith').ok, true);
  assert.equal(w3.trainUnit(0, starportRes3.building.id, 'wraith').ok, true);
  stepSeconds(w3, 14.0, 0.1);

  const wraiths3 = w3.entities.filter(
    (e) => e.team === 0 && e.typeId === 'wraith' && !e.isDead && e.hp > 0
  );
  assert.equal(wraiths3.length, 2, 'Player trained 2 flying Wraiths from Starport');
  const airAttackBeacon = tut3.getState().beacon;
  w3.commandUnits(0, wraiths3.map((u) => u.id), {
    type: ORDER_TYPES.ATTACK_MOVE,
    x: airAttackBeacon.x,
    y: airAttackBeacon.y,
  });
  stepSeconds(w3, 14.0, 0.1);
  assert.equal(tut3.update(w3).state.stepId, 'destroy_hq');

  // Verify no timeout past tiebreaker max time
  w3.time = MATCH_TIMING.TIEBREAKER_MAX_SEC + 15;
  w3.update(0.1);
  assert.equal(w3.status, MATCH_STATUS.PLAYING);

  enemyHq3.hp = 0;
  enemyHq3.isDead = true;
  w3.update(0.1);
  assert.equal(w3.status, MATCH_STATUS.ENDED);
  assert.equal(w3.winnerTeam, 0);
  const p3End = tut3.update(w3);
  assert.equal(p3End.finished, true);
  assert.equal(p3End.nextPartId, 'part4_factions');

  // ---- PART 4: Kryll Swarm Faction ----
  const w4 = new GameWorld({
    team0Faction: 'swarm',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
    tutorialMode: true,
  });
  setupTutorialWorld(w4, 'part4_factions');
  const tut4 = new TutorialController(w4, 'swarm', 'part4_factions');
  assert.equal(tut4.getState().stepId, 'swarm_creep');

  const biopodRes = buildOnFirstOpen(w4, 0, 'biopod');
  assert.equal(biopodRes.ok, true, biopodRes.reason);
  assert.equal(tut4.update(w4).state.stepId, 'swarm_pool_buglings');

  const poolRes = buildOnFirstOpen(w4, 0, 'pool');
  assert.equal(poolRes.ok, true, poolRes.reason);
  completeAllBuildings(w4);
  assert.equal(w4.trainUnit(0, poolRes.building.id, 'bugling').ok, true);
  assert.equal(w4.trainUnit(0, poolRes.building.id, 'bugling').ok, true);
  stepSeconds(w4, 10.0, 0.1);
  assert.equal(tut4.update(w4).state.stepId, 'swarm_warren_roach');

  const warrenRes = buildOnFirstOpen(w4, 0, 'warren');
  assert.equal(warrenRes.ok, true, warrenRes.reason);
  completeAllBuildings(w4);
  assert.equal(w4.trainUnit(0, warrenRes.building.id, 'roach').ok, true);
  stepSeconds(w4, 12.0, 0.1);
  assert.equal(tut4.update(w4).state.stepId, 'swarm_evo_mutation');

  const evoRes = buildOnFirstOpen(w4, 0, 'evo');
  assert.equal(evoRes.ok, true, evoRes.reason);
  completeAllBuildings(w4);
  assert.equal(w4.researchUpgrade(0, evoRes.building.id, 'razor_claws').ok, true);
  stepSeconds(w4, 22.0, 0.1);
  assert.equal(tut4.update(w4).state.stepId, 'swarm_powers');

  assert.equal(w4.useCommandAbility(0, 'swarm_frenzy').ok, true);
  tut4.onPlayerCommand({ type: 'command_ability', abilityId: 'swarm_frenzy' });
  assert.equal(tut4.update(w4).state.stepId, 'swarm_skirmish');

  for (const pid of tut4._patrolIds) {
    const p = w4.getEntityById(pid);
    if (p) {
      p.hp = 0;
      p.isDead = true;
    }
  }
  w4.update(0.1);
  const p4End = tut4.update(w4);
  assert.equal(p4End.finished, true);
  assert.equal(p4End.nextPartId, 'part5_lotus');

  // ---- PART 5: Lotus Covenant Faction ----
  const w5 = new GameWorld({
    team0Faction: 'lotus',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
    tutorialMode: true,
  });
  setupTutorialWorld(w5, 'part5_lotus');
  const tut5 = new TutorialController(w5, 'lotus', 'part5_lotus');
  assert.equal(tut5.getState().stepId, 'lotus_shrine');

  const shrineRes = buildOnFirstOpen(w5, 0, 'shrine');
  assert.equal(shrineRes.ok, true, shrineRes.reason);
  assert.equal(tut5.update(w5).state.stepId, 'lotus_set_warp');

  const sanctumRes = buildOnFirstOpen(w5, 0, 'sanctum');
  assert.equal(sanctumRes.ok, true, sanctumRes.reason);
  completeAllBuildings(w5);
  assert.equal(tut5.update(w5).state.stepId, 'lotus_set_warp');

  // Setting rally outside the Magenta Warp Field should NOT complete lotus_set_warp
  assert.equal(w5.setRallyPoint(0, [sanctumRes.building.id], 30, 30).ok, true);
  assert.equal(tut5.update(w5).state.stepId, 'lotus_set_warp');

  // Setting rally inside the Spirit Shrine's Magenta Warp Field completes lotus_set_warp
  assert.equal(
    w5.setRallyPoint(0, [sanctumRes.building.id], shrineRes.building.x, shrineRes.building.y - 40).ok,
    true
  );
  assert.equal(tut5.update(w5).state.stepId, 'lotus_sanctum_monks');

  assert.equal(w5.trainUnit(0, sanctumRes.building.id, 'acolyte').ok, true);
  assert.equal(w5.trainUnit(0, sanctumRes.building.id, 'channeler').ok, true);
  stepSeconds(w5, 16.0, 0.1);
  assert.equal(tut5.update(w5).state.stepId, 'lotus_chrono_focus');

  assert.equal(w5.useCommandAbility(0, 'chrono_meditation').ok, true);
  tut5.onPlayerCommand({ type: 'command_ability', abilityId: 'chrono_meditation' });
  assert.equal(tut5.update(w5).state.stepId, 'lotus_meditation_upgrade');

  const medRes = buildOnFirstOpen(w5, 0, 'meditation');
  assert.equal(medRes.ok, true, medRes.reason);
  completeAllBuildings(w5);
  assert.equal(w5.researchUpgrade(0, medRes.building.id, 'focused_chi').ok, true);
  stepSeconds(w5, 22.0, 0.1);
  assert.equal(tut5.update(w5).state.stepId, 'lotus_chi_blink');

  const aco5 = w5.entities.find((e) => e.team === 0 && e.typeId === 'acolyte' && !e.isDead);
  assert.ok(aco5);
  assert.equal(w5.useUnitAbility(0, [aco5.id], 'chi_blink', { x: aco5.x, y: aco5.y - 60 }).ok, true);
  tut5.onPlayerCommand({ type: 'unit_ability', abilityId: 'chi_blink' });
  assert.equal(tut5.update(w5).state.stepId, 'lotus_skirmish');

  for (const pid of tut5._patrolIds) {
    const p = w5.getEntityById(pid);
    if (p) {
      p.hp = 0;
      p.isDead = true;
    }
  }
  w5.update(0.1);
  const p5End = tut5.update(w5);
  assert.equal(p5End.finished, true);
  assert.equal(p5End.nextPartId, 'part6_skirmish');

  // ---- PART 7: Solo Battle vs Easy Bot (Unassisted Real Match + Player Race Choice) ----
  const part7Def = TUTORIAL_PARTS.find((p) => p.id === 'part6_skirmish');
  assert.equal(part7Def?.noAssistance, true, 'Final chapter must have noAssistance=true');
  assert.equal(part7Def?.allowPlayerFactionSelect, true, 'Final chapter must let player pick their own faction in lobby');
  assert.equal(part7Def?.botDifficulty, 'tutorial_easy', 'Final chapter must use tutorial_easy bot');

  const w6 = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
    tutorialMode: false,
  });
  setupTutorialWorld(w6, 'part6_skirmish');
  // Zero free assistance: standard resources, zero free upgrades, only starting HQ, zero starter combat units
  assert.equal(w6.teams[0].minerals, BALANCE.economy.startingMinerals);
  assert.equal(w6.teams[0].gas, BALANCE.economy.startingGas);
  assert.equal(w6.teams[0].upgrades.length, 0, 'Final chapter must not pre-grant free upgrades');
  assert.equal(
    w6.entities.filter((e) => e.team === 0 && e.kind === ENTITY_KINDS.BUILDING && !e.isDead).length,
    1,
    'Final chapter must start with only the standard HQ'
  );
  assert.equal(
    w6.entities.filter((e) => e.team === 0 && e.kind === ENTITY_KINDS.UNIT && !e.isWorker && !e.isDead).length,
    0,
    'Final chapter must not spawn free starter combat units'
  );

  const tut6 = new TutorialController(w6, 'vanguard', 'part6_skirmish');
  const soloState = tut6.getState();
  assert.equal(soloState.active, false, 'Final chapter must hide tutorial banner (no assistance)');
  assert.equal(soloState.noAssistance, true);
  assert.equal(soloState.beacon, null, 'Final chapter must not show map beacons');
  assert.equal(soloState.uiTarget, null, 'Final chapter must not show UI click pointers');

  // Run the real tutorial_easy AI for 45s and verify it plays smoothly as a real opponent
  const easyBot = new AICommander(w6, {
    team: 1,
    difficulty: part7Def.botDifficulty,
    personality: part7Def.botPersonality,
  });
  for (let i = 0; i < 450; i++) {
    w6.update(0.1);
    easyBot.update(0.1);
    tut6.update(w6);
  }
  assert.equal(w6.status, MATCH_STATUS.PLAYING, 'Easy bot should not rush-kill the player in 45s');
  assert.equal(tut6.finished, false);

  // Destroy Enemy Hive -> Part 7 & Academy complete!
  const hive6 = w6.entities.find((e) => e.team === 1 && e.isMainBase && !e.isDead);
  assert.ok(hive6);
  hive6.hp = 0;
  hive6.isDead = true;
  w6.update(0.1);
  const p6End = tut6.update(w6);
  assert.equal(p6End.finished, true);
  assert.equal(p6End.partCompleted, true);
  assert.equal(p6End.nextPartId, null);
  assert.equal(p6End.state.active, false);

  // Verify skipStep, prevStep (Back), dismiss, and restore on guided chapter
  const skipTut = new TutorialController(w1, 'vanguard', 'part1_building');
  assert.equal(skipTut.getState().canGoBack, false);
  skipTut.skipStep(w1);
  assert.equal(skipTut.getState().stepId, 'move_scv');
  assert.equal(skipTut.getState().canGoBack, true);
  skipTut.prevStep(w1);
  assert.equal(skipTut.getState().stepId, 'train_scv');
  skipTut.dismiss();
  assert.equal(skipTut.getState().active, false);
  skipTut.restore();
  assert.equal(skipTut.getState().active, true);
});

test('Army Selection & ALL ARMY: dynamically tracks new workers, new unit types, big armies, and prunes dead lasso IDs', () => {
  const vanguard = getFaction('vanguard');

  // 1. Workers-only early game -> new worker created stays selected both in allArmyMode and explicit scv selection
  const earlyUnits = [
    { id: 'u_1', typeId: 'scv', isWorker: true, squad: null },
    { id: 'u_2', typeId: 'scv', isWorker: true, squad: null },
    { id: 'u_3', typeId: 'scv', isWorker: true, squad: null },
    { id: 'u_4', typeId: 'scv', isWorker: true, squad: null },
  ];
  assert.deepEqual(getAllArmyTargetTypes(earlyUnits, vanguard), ['scv']);

  const newScvAdded = [...earlyUnits, { id: 'u_5', typeId: 'scv', isWorker: true, squad: null }];
  const allWorkersRes = computeSyncedArmySelection(newScvAdded, vanguard, {
    allArmyMode: true,
    subsetMode: 'all',
    lassoUnitIds: null,
    selectedUnitTypes: new Set(['scv']),
  });
  assert.equal(allWorkersRes.selectedUnitIds.size, 5, 'allArmyMode must include newly trained worker');
  assert.equal(allWorkersRes.selectedUnitIds.has('u_5'), true);

  const manualWorkerRes = computeSyncedArmySelection(newScvAdded, vanguard, {
    allArmyMode: false,
    subsetMode: 'all',
    lassoUnitIds: null,
    selectedUnitTypes: new Set(['scv']),
  });
  assert.equal(manualWorkerRes.selectedUnitIds.size, 5, 'SCV type selection must include newly trained worker');

  // 2. First combat unit trained -> ALL ARMY target switches from workers to combat types cleanly
  const withMarines = [
    ...newScvAdded,
    { id: 'u_6', typeId: 'marine', isWorker: false, squad: null },
    { id: 'u_7', typeId: 'marine', isWorker: false, squad: null },
  ];
  assert.deepEqual(getAllArmyTargetTypes(withMarines, vanguard), ['marine']);
  const firstCombatRes = computeSyncedArmySelection(withMarines, vanguard, {
    allArmyMode: true,
    subsetMode: 'all',
    lassoUnitIds: null,
    selectedUnitTypes: new Set(['scv']),
  });
  assert.deepEqual(Array.from(firstCombatRes.selectedUnitTypes), ['marine']);
  assert.deepEqual(Array.from(firstCombatRes.selectedUnitIds), ['u_6', 'u_7']);

  // 3. Growing mixed / big army (35+ units across marine, medic, tank, wraith + extra SCV)
  const bigUnits = [...withMarines, { id: 'u_8', typeId: 'scv', isWorker: true, squad: null }];
  for (let i = 0; i < 18; i++) bigUnits.push({ id: `m_${i}`, typeId: 'marine', isWorker: false, squad: null });
  for (let i = 0; i < 6; i++) bigUnits.push({ id: `md_${i}`, typeId: 'medic', isWorker: false, squad: null });
  for (let i = 0; i < 5; i++) bigUnits.push({ id: `t_${i}`, typeId: 'tank', isWorker: false, squad: null });
  for (let i = 0; i < 4; i++) bigUnits.push({ id: `w_${i}`, typeId: 'wraith', isWorker: false, squad: null });

  const targets = getAllArmyTargetTypes(bigUnits, vanguard);
  assert.deepEqual(targets, ['marine', 'medic', 'tank', 'wraith']);

  // Simulated stale state where only 'marine' was initially selected under allArmyMode:
  const bigAllRes = computeSyncedArmySelection(bigUnits, vanguard, {
    allArmyMode: true,
    subsetMode: 'all',
    lassoUnitIds: null,
    selectedUnitTypes: new Set(['marine']),
  });
  assert.deepEqual(Array.from(bigAllRes.selectedUnitTypes), ['marine', 'medic', 'tank', 'wraith']);
  assert.equal(bigAllRes.selectedUnitIds.size, 35, 'Every single combat unit in big army must be selected');
  assert.equal(bigAllRes.selectedUnitIds.has('u_8'), false, 'Workers stay excluded from combat All Army');

  // 4. Dead lasso IDs prune cleanly and clear lassoUnitIds when all lassoed units die
  const deadLassoRes = computeSyncedArmySelection(bigUnits, vanguard, {
    allArmyMode: false,
    subsetMode: 'all',
    lassoUnitIds: new Set(['dead_99']),
    selectedUnitTypes: new Set(),
  });
  assert.equal(deadLassoRes.lassoUnitIds, null);
  assert.equal(deadLassoRes.selectedUnitIds.size, 0);

  // 5. Real GameWorld command execution on all 35+ selected units moves every single unit
  const gw = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  const spawnIds = [];
  for (let i = 0; i < 24; i++) {
    const u = gw._createUnitEntity(0, i % 3 === 0 ? 'tank' : 'marine', 120 + (i % 6) * 28, 740 + Math.floor(i / 6) * 22);
    spawnIds.push(u.id);
  }
  const cmdRes = gw.commandUnits(0, spawnIds, { type: ORDER_TYPES.ATTACK_MOVE, x: 270, y: 480 });
  assert.equal(cmdRes.ok, true);
  assert.equal(cmdRes.count, 24, 'All 24 ordered combat units must receive attack_move command');
  for (const id of spawnIds) {
    const ent = gw.getEntityById(id);
    assert.equal(ent.order, ORDER_TYPES.ATTACK_MOVE);
    assert.equal(ent.wantsMove, true);
  }
});

test('Refinery / Gas Extractor worker re-assignment: serialized snapshot includes resourceId and tapping Refinery with workers resumes gas mining', () => {
  const gw = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  const homeGas = gw.resources.find((r) => r.kind === 'gas' && r.y > WORLD_HEIGHT * 0.6);
  assert.ok(homeGas);

  const refRes = gw.buildStructureOnTile(0, 'refinery', homeGas.tileX, homeGas.tileY);
  assert.equal(refRes.ok, true, refRes.reason);
  completeAllBuildings(gw);
  gw.update(0.1);

  const worker = gw.entities.find((e) => e.team === 0 && e.isWorker && !e.isDead);
  assert.ok(worker);

  // Pull worker away from the Refinery onto open ground (simulating player moving workers away)
  gw.commandUnits(0, [worker.id], { type: ORDER_TYPES.MOVE, x: worker.x, y: worker.y - 45 });
  stepSeconds(gw, 1.5, 0.1);
  assert.notEqual(worker.order, ORDER_TYPES.HARVEST);

  const snap = gw.serializeForTeam(0);
  const snapRefinery = snap.entities.find((e) => e.id === refRes.building.id);
  assert.ok(snapRefinery, 'Serialized snapshot must contain Refinery');
  assert.equal(snapRefinery.resourceId, homeGas.id, 'Serialized Refinery must include resourceId');

  // Tap directly on the Refinery in ARMY tab with worker selected
  let selectedBuilding = null;
  let armyTapArgs = null;
  const input = new InputController(
    {},
    { screenToWorld: (cx, cy) => ({ wx: cx, wy: cy }) },
    {
      getViewerTeam: () => 0,
      getUiState: () => ({
        activeTab: 'army',
        hasSelectedArmy: true,
        selectedUnitIds: new Set([worker.id]),
      }),
      getSnapshot: () => snap,
      onSelectBuilding: (bid) => {
        selectedBuilding = bid;
      },
      onArmyMapTap: (wx, wy, hitEnemyId, hitResource) => {
        armyTapArgs = { wx, wy, hitEnemyId, hitResource };
      },
    }
  );

  input._handlePointerDown({ pointerId: 1, pointerType: 'touch', clientX: refRes.building.x, clientY: refRes.building.y });
  input._handlePointerUp({ pointerId: 1, pointerType: 'touch', clientX: refRes.building.x, clientY: refRes.building.y });

  assert.equal(selectedBuilding, null, 'Tapping Refinery with selected worker must not select building menu');
  assert.ok(armyTapArgs?.hitResource, 'Tap must resolve gas resource on Refinery');
  assert.equal(armyTapArgs.hitResource.kind, 'gas');
  assert.equal(armyTapArgs.hitResource.resourceId, homeGas.id);
  assert.equal(armyTapArgs.hitResource.hasFriendlyExtractor, true);

  // Also test fallback when snapshot entity lacks resourceId (e.g. older server snapshot)
  const legacySnap = {
    ...snap,
    entities: snap.entities.map((e) => (e.id === refRes.building.id ? { ...e, resourceId: undefined } : e)),
  };
  const fallbackRes = input._resolveExtractorResourceId(
    legacySnap.entities.find((e) => e.id === refRes.building.id),
    legacySnap
  );
  assert.equal(fallbackRes, homeGas.id, 'Fallback must resolve gas geyser resourceId by position');

  // Execute HARVEST command and confirm gas actually increases
  const gasBefore = gw.teams[0].gas;
  const harvestRes = gw.commandUnits(0, [worker.id], {
    type: ORDER_TYPES.HARVEST,
    targetResourceId: armyTapArgs.hitResource.resourceId,
    x: refRes.building.x,
    y: refRes.building.y,
  });
  assert.equal(harvestRes.ok, true);
  assert.equal(worker.order, ORDER_TYPES.HARVEST);
  assert.equal(worker.targetResourceId, homeGas.id);

  stepSeconds(gw, 8.0, 0.1);
  assert.ok(gw.teams[0].gas > gasBefore, 'Gas must increase after re-assigning worker to Refinery');
});

test('Multi-ability army bar & double-tap troop isolation: shows all selected abilities, activates independently, and isolates double-tapped troop type', () => {
  // 1. Mixed Vanguard army with Marine (Stimpack), Medic (no ability), Siege Tank (Siege Mode), and Battlecruiser (Yamato Blast)
  const vUnits = [
    { id: 'v_m1', typeId: 'marine', factionId: 'vanguard', abilityCooldown: 0 },
    { id: 'v_m2', typeId: 'marine', factionId: 'vanguard', abilityCooldown: 4 },
    { id: 'v_med', typeId: 'medic', factionId: 'vanguard', abilityCooldown: 0 },
    { id: 'v_t1', typeId: 'tank', factionId: 'vanguard', abilityCooldown: 0, isSieged: false },
    { id: 'v_bc1', typeId: 'battlecruiser', factionId: 'vanguard', abilityCooldown: 0 },
  ];
  const allSel = new Set(vUnits.map((u) => u.id));
  const vEntries = collectSelectedUnitAbilities(vUnits, allSel, 'vanguard');
  assert.deepEqual(
    vEntries.map((e) => e.ability.id),
    ['stimpack', 'siege_toggle', 'yamato'],
    'All 3 distinct abilities in mixed Vanguard army must appear simultaneously'
  );
  assert.equal(vEntries[0].readyUnits.length, 1);
  assert.equal(vEntries[0].eligibleUnits.length, 2);
  assert.equal(vEntries[1].readyUnits.length, 1);
  assert.equal(vEntries[2].readyUnits.length, 1);

  // Cooldown computation when all units of an ability are cooling down
  const cooling = [
    { id: 'v_m1', typeId: 'marine', factionId: 'vanguard', abilityCooldown: 6.2 },
    { id: 'v_t1', typeId: 'tank', factionId: 'vanguard', abilityCooldown: 0, isSieged: true },
  ];
  const coolingEntries = collectSelectedUnitAbilities(cooling, new Set(['v_m1', 'v_t1']), 'vanguard');
  assert.equal(coolingEntries[0].readyUnits.length, 0);
  assert.equal(coolingEntries[0].minCd, 7);
  assert.equal(coolingEntries[1].allSieged, true);

  // 2. Mixed Kryll Swarm army with Bugling, Roach (Tunnel Heal), and Ultralisk (Mega Charge)
  const sUnits = [
    { id: 's_b1', typeId: 'bugling', factionId: 'swarm', abilityCooldown: 0 },
    { id: 's_r1', typeId: 'roach', factionId: 'swarm', abilityCooldown: 0 },
    { id: 's_u1', typeId: 'ultralisk', factionId: 'swarm', abilityCooldown: 0 },
  ];
  const sEntries = collectSelectedUnitAbilities(sUnits, new Set(['s_b1', 's_r1', 's_u1']), 'swarm');
  assert.deepEqual(
    sEntries.map((e) => e.ability.id),
    ['tunnel_regen', 'frenzy_roar'],
    'All distinct Swarm unit abilities must appear simultaneously'
  );

  // 3. Fire both Stimpack and Siege Mode independently in GameWorld while whole army is selected
  const gw = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  const m = gw._createUnitEntity(0, 'marine', 220, 740);
  const t = gw._createUnitEntity(0, 'tank', 250, 740);
  const simEntries = collectSelectedUnitAbilities([m, t], new Set([m.id, t.id]), 'vanguard');
  assert.equal(simEntries.length, 2);
  assert.equal(gw.useUnitAbility(0, simEntries[0].readyUnits.map((u) => u.id), 'stimpack').ok, true);
  assert.equal(gw.useUnitAbility(0, simEntries[1].readyUnits.map((u) => u.id), 'siege_toggle').ok, true);
  assert.ok(m.stimTimer > 0, 'Stimpack activated for Marines');
  assert.equal(t.isSieged, true, 'Siege Mode activated for Tanks');

  // 4. Double-tap on troop card isolates ONLY that unit type and deselects everything else
  const afterSingleToggleOff = applyTroopCardSelection(
    { selectedUnitTypes: new Set(['marine', 'medic', 'tank']), subsetMode: 'all' },
    'marine',
    { isDoubleTap: false }
  );
  assert.deepEqual(Array.from(afterSingleToggleOff.selectedUnitTypes), ['medic', 'tank']);

  const afterDoubleTap = applyTroopCardSelection(
    {
      allArmyMode: true,
      selectedUnitTypes: new Set(['marine', 'medic', 'tank']),
      subsetMode: 'half',
      lassoUnitIds: new Set(['v_m1']),
    },
    'marine',
    { isDoubleTap: true }
  );
  assert.equal(afterDoubleTap.allArmyMode, false);
  assert.equal(afterDoubleTap.lassoUnitIds, null);
  assert.equal(afterDoubleTap.subsetMode, 'all');
  assert.equal(afterDoubleTap.userDeselected, false);
  assert.deepEqual(Array.from(afterDoubleTap.selectedUnitTypes), ['marine']);
});

test('Lotus Covenant: Chi Shields, Spirit Warp-In, Chi Blink, Astral Storm, Third Eye & Chrono Focus', () => {
  const world = new GameWorld({
    team0Faction: 'lotus',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
  });

  world.teams[0].minerals = 2000;
  world.teams[0].gas = 2000;
  world.teams[0].energy = 100;

  // Build Spirit Shrine forward (row 29) and Lotus Sanctum in back (row 40)
  const shrineRes = world.buildStructureOnTile(0, 'shrine', 12, 29);
  assert.equal(shrineRes.ok, true, `Shrine should place cleanly: ${shrineRes.reason}`);
  const sanctumRes = world.buildStructureOnTile(0, 'sanctum', 4, 38);
  assert.equal(sanctumRes.ok, true, `Sanctum should place cleanly: ${sanctumRes.reason}`);

  // Fast-forward construction
  for (let i = 0; i < 120; i++) world.update(0.1);
  assert.equal(shrineRes.building.isConstructed, true);
  assert.equal(sanctumRes.building.isConstructed, true);

  // Set rally point near forward Shrine and train an Acolyte with Chrono Focus active
  sanctumRes.building.rallyPoint = { x: shrineRes.building.x, y: shrineRes.building.y - 20 };
  const chronoRes = world.useCommandAbility(0, 'chrono_meditation');
  assert.equal(chronoRes.ok, true, 'Chrono Focus should activate');
  assert.ok(world.teams[0].buffs.chronoMeditationTimer > 0);

  const trainRes = world.trainUnit(0, sanctumRes.building.id, 'acolyte');
  assert.equal(trainRes.ok, true, 'Acolyte should queue');

  // With +60% Chrono Focus speed, 6.5s buildTime finishes in ~4.1s (45 ticks of 0.1s)
  for (let i = 0; i < 45; i++) world.update(0.1);
  const acolyte = world.entities.find((e) => e.team === 0 && e.typeId === 'acolyte');
  assert.ok(acolyte, 'Acolyte should finish training faster under Chrono Focus');
  assert.ok(acolyte.maxShield > 0 && acolyte.shield === acolyte.maxShield, 'Acolyte spawns with full Chi Shields');

  // Verify Spirit Warp-In: Acolyte spawned near forward Shrine, not back Sanctum
  const distToShrine = Math.hypot(acolyte.x - shrineRes.building.x, acolyte.y - shrineRes.building.y);
  const distToSanctum = Math.hypot(acolyte.x - sanctumRes.building.x, acolyte.y - sanctumRes.building.y);
  assert.ok(
    distToShrine < distToSanctum,
    `Spirit Warp-In must spawn Acolyte near Shrine (${distToShrine.toFixed(1)}px) rather than Sanctum (${distToSanctum.toFixed(1)}px)`
  );

  // Chi Blink teleport
  const startY = acolyte.y;
  const blinkRes = world.useUnitAbility(0, [acolyte.id], 'chi_blink', {
    x: acolyte.x,
    y: acolyte.y - 100,
  });
  assert.equal(blinkRes.ok, true, 'Chi Blink should activate');
  assert.ok(acolyte.y < startY - 40, 'Chi Blink should teleport Acolyte forward');

  // Chi Shield absorption & out-of-combat regeneration
  const initHp = acolyte.hp;
  world.combat._applyDamage(world, 1, acolyte, 25, 25);
  assert.equal(acolyte.hp, initHp, 'Chi Shield should absorb damage before HP');
  assert.ok(acolyte.shield < acolyte.maxShield, 'Chi Shield should drop after taking damage');
  const damagedShield = acolyte.shield;

  // Advance 5.5s out of combat (> 4.0s regen delay)
  for (let i = 0; i < 55; i++) world.update(0.1);
  assert.ok(acolyte.shield > damagedShield, 'Chi Shield should regenerate out of combat');

  // Third Eye Fog-of-War reveal
  const eyeRes = world.useCommandAbility(0, 'third_eye', { x: 270, y: 120 });
  assert.equal(eyeRes.ok, true, 'Third Eye should activate');
  assert.equal(world.isWorldVisibleToTeam(0, 270, 120), true, 'Third Eye should reveal Fog of War');

  // Astral Avatar + Astral Storm persistent AoE
  const avatar = world._createUnitEntity(0, 'avatar', 270, 500);
  const targetMarine = world._createUnitEntity(1, 'marine', 270, 420);
  const marineStartHp = targetMarine.hp;
  const stormRes = world.useUnitAbility(0, [avatar.id], 'astral_storm', { x: 270, y: 420 });
  assert.equal(stormRes.ok, true, 'Astral Storm should activate');
  for (let i = 0; i < 20; i++) world.update(0.1);
  assert.ok(
    targetMarine.isDead || targetMarine.hp < marineStartHp,
    'Astral Storm should deal persistent AoE damage to enemies in zone'
  );
});

test('Construct build menu ordering covers every building and category for all factions', () => {
  assert.equal(typeof APP_VERSION_LABEL, 'string');
  assert.ok(APP_VERSION_LABEL.length > 0 && APP_VERSION_LABEL.includes('v'));
  for (const faction of FACTION_LIST) {
    const order = getConstructOrderForFaction(faction);
    const buildingIds = Object.keys(faction.buildings);
    assert.equal(
      order.length,
      buildingIds.length,
      `${faction.id} construct order length must match faction.buildings`
    );
    for (const id of buildingIds) {
      assert.equal(order.includes(id), true, `${faction.id} construct order missing "${id}"`);
    }
    for (const id of order) {
      assert.ok(faction.buildings[id], `${faction.id} construct order has unknown "${id}"`);
    }
    for (const cat of ['base', 'military', 'science', 'defense']) {
      const hasCat = order.some((id) => faction.buildings[id]?.category === cat);
      assert.equal(hasCat, true, `${faction.id} construct order missing category "${cat}"`);
    }
  }
});

test('Lotus Covenant: Default vs Custom Rally Spirit Warp-In, Upgrades & Tiebreaker Shield Fairness', () => {
  const world = new GameWorld({
    team0Faction: 'lotus',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
  });

  world.teams[0].minerals = 3000;
  world.teams[0].gas = 3000;
  world.teams[0].energy = 100;

  // Build home Shrine (row 40), forward Shrine (row 29), Sanctum (row 36), and Meditation Hall (row 40)
  const homeShrine = world.buildStructureOnTile(0, 'shrine', 4, 40);
  const fwdShrine = world.buildStructureOnTile(0, 'shrine', 12, 29);
  const sanctum = world.buildStructureOnTile(0, 'sanctum', 4, 36);
  assert.equal(homeShrine.ok, true);
  assert.equal(fwdShrine.ok, true);
  assert.equal(sanctum.ok, true);
  for (let i = 0; i < 120; i++) world.update(0.1);

  const medHall = world.buildStructureOnTile(0, 'meditation', 21, 40);
  assert.equal(medHall.ok, true);
  for (let i = 0; i < 100; i++) world.update(0.1);

  // 1. Default Spirit Warp-In (no custom rally): spawns near forward Shrine & does NOT march back home
  const q1 = world.trainUnit(0, sanctum.building.id, 'acolyte');
  assert.equal(q1.ok, true);
  for (let i = 0; i < 75; i++) world.update(0.1);
  const firstAcolyte = world.entities.find((e) => e.team === 0 && e.typeId === 'acolyte');
  assert.ok(firstAcolyte, 'First Acolyte should finish training');
  const distFwd = Math.hypot(firstAcolyte.x - fwdShrine.building.x, firstAcolyte.y - fwdShrine.building.y);
  const distHome = Math.hypot(firstAcolyte.x - homeShrine.building.x, firstAcolyte.y - homeShrine.building.y);
  assert.ok(distFwd < distHome, 'Default Spirit Warp-In must pick forward Shrine closest to map center');
  assert.equal(
    firstAcolyte.order,
    ORDER_TYPES.IDLE,
    'Default Spirit Warp-In should stay at forward Shrine instead of marching back to Sanctum rally'
  );

  // 2a. Direct Warp-In at Set Point inside Spirit Shrine 130px aura
  const shrineSetPt = { x: fwdShrine.building.x + 70, y: fwdShrine.building.y - 45 }; // ~83px from Shrine
  const rallyInsideRes = world.setRallyPoint(0, [sanctum.building.id], shrineSetPt.x, shrineSetPt.y);
  assert.equal(rallyInsideRes.ok, true);
  assert.equal(world.trainUnit(0, sanctum.building.id, 'acolyte').ok, true);
  for (let i = 0; i < 70; i++) world.update(0.1);
  const acolyteDirectShrine = world.entities
    .filter((e) => e.team === 0 && e.typeId === 'acolyte')
    .find((a) => a.id !== firstAcolyte.id);
  assert.ok(acolyteDirectShrine, 'Second Acolyte should finish training');
  const distToSetPt = Math.hypot(acolyteDirectShrine.x - shrineSetPt.x, acolyteDirectShrine.y - shrineSetPt.y);
  assert.ok(
    distToSetPt <= 24,
    `Spirit Warp-In inside Shrine aura must spawn directly at Set Point (${distToSetPt.toFixed(1)}px away)`
  );
  assert.equal(
    acolyteDirectShrine.order,
    ORDER_TYPES.IDLE,
    'Unit warped directly onto Set Point should stay IDLE at Set Point'
  );

  // 2b. Set Point OUTSIDE all Warp Fields -> spawns at nearest Warp Field edge & attack-moves toward Set Point
  const outsidePt = { x: 470, y: 600 }; // 210px east of fwdShrine (> 130px)
  assert.equal(world.setRallyPoint(0, [sanctum.building.id], outsidePt.x, outsidePt.y).ok, true);
  assert.equal(world.trainUnit(0, sanctum.building.id, 'acolyte').ok, true);
  const edgeTicks = Math.ceil((getUnitDef('lotus', 'acolyte').buildTime + 0.2) * 10);
  for (let i = 0; i < edgeTicks; i++) world.update(0.1);
  const acolyteEdge = world.entities
    .filter((e) => e.team === 0 && e.typeId === 'acolyte')
    .find((a) => a.id !== firstAcolyte.id && a.id !== acolyteDirectShrine.id);
  assert.ok(acolyteEdge, 'Third Acolyte should finish training');
  assert.ok(
    Math.hypot(acolyteEdge.x - outsidePt.x, acolyteEdge.y - outsidePt.y) <
      Math.hypot(fwdShrine.building.x - outsidePt.x, fwdShrine.building.y - outsidePt.y),
    'Outside-aura Set Point must warp at Warp Field edge closer to Set Point than Shrine center'
  );
  assert.equal(acolyteEdge.order, ORDER_TYPES.ATTACK_MOVE);

  // 2c. Direct Warp-In inside Monastery 130px aura (with NO Spirit Shrines built)
  const monWorld = new GameWorld({ team0Faction: 'lotus', team1Faction: 'vanguard', mapId: 'twin_bridges' });
  monWorld.teams[0].minerals = 2000;
  const monSanctum = monWorld.buildStructureOnTile(0, 'sanctum', 4, 38);
  assert.equal(monSanctum.ok, true);
  for (let i = 0; i < 110; i++) monWorld.update(0.1);
  const monastery0 = monWorld.entities.find((e) => e.team === 0 && e.isMainBase);
  const monSetPt = { x: monastery0.x, y: monastery0.y - 80 }; // inside 130px Monastery warp field
  assert.equal(monWorld.setRallyPoint(0, [monSanctum.building.id], monSetPt.x, monSetPt.y).ok, true);
  assert.equal(monWorld.trainUnit(0, monSanctum.building.id, 'acolyte').ok, true);
  for (let i = 0; i < 70; i++) monWorld.update(0.1);
  const monAcolyte = monWorld.entities.find((e) => e.team === 0 && e.typeId === 'acolyte');
  assert.ok(monAcolyte, 'Monastery-aura Acolyte should finish training');
  assert.ok(
    Math.hypot(monAcolyte.x - monSetPt.x, monAcolyte.y - monSetPt.y) <= 24,
    'Monastery 130px Warp Field must allow direct Set Point warp-in even without Shrines'
  );

  // 3. Harmonic Barrier & Astral Resonance upgrades
  const preMaxShield = firstAcolyte.maxShield;
  assert.equal(world.researchUpgrade(0, medHall.building.id, 'harmonic_barrier').ok, true);
  for (let i = 0; i < 150; i++) world.update(0.1);
  assert.ok(firstAcolyte.maxShield > preMaxShield, 'Harmonic Barrier increases existing Lotus unit maxShield');
  assert.equal(
    world.combat.getEffectiveShieldArmor(world, firstAcolyte),
    BALANCE.lotus.upgrades.harmonic_barrier.shieldArmorBonus,
    'Harmonic Barrier grants expected shield armor bonus'
  );

  assert.equal(world.researchUpgrade(0, medHall.building.id, 'astral_resonance').ok, true);
  for (let i = 0; i < 170; i++) world.update(0.1);
  assert.equal(
    world.useUnitAbility(0, [firstAcolyte.id], 'chi_blink', { x: firstAcolyte.x, y: firstAcolyte.y - 60 }).ok,
    true
  );
  assert.ok(
    firstAcolyte.abilityCooldown <= 11.3,
    `Astral Resonance should reduce Chi Blink cooldown by 20% (got ${firstAcolyte.abilityCooldown})`
  );

  // 4. Tiebreaker shield fairness: Monastery drains shield before HP and matches CC total durability
  const monastery = world.entities.find((e) => e.team === 0 && e.isMainBase);
  const enemyCC = world.entities.find((e) => e.team === 1 && e.isMainBase);
  assert.ok(monastery && enemyCC);
  const startTotalMonastery = monastery.hp + monastery.shield;
  const startHpCC = enemyCC.hp;
  assert.equal(startTotalMonastery, startHpCC, 'Monastery HP+Shield should equal CC HP');

  world.time = MATCH_TIMING.OVERTIME_END_SEC + 0.1;
  world.update(1.0);
  assert.ok(monastery.shield < 600, 'Tiebreaker must drain Monastery Chi Shield first');
  assert.equal(
    Math.round(monastery.hp + monastery.shield),
    Math.round(enemyCC.hp),
    'Monastery and CC must drain at identical total rate during Tiebreaker'
  );
});

test('Security hardening: GameWorld rejects prototype keys, NaN coordinates, invalid orders, and hidden Fog targets', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  const startMinerals = world.teams[0].minerals;

  // 1. Prototype-chain lookup safety on data helpers & GameWorld commands
  assert.equal(getFaction('constructor'), null);
  assert.equal(getFaction('toString'), null);
  assert.equal(world.applyPlayerCommand(0, { type: 'build', buildingTypeId: 'toString', tileX: 10, tileY: 36 }).ok, false);
  const cc0 = world.entities.find((e) => e.team === 0 && e.isMainBase);
  assert.equal(world.applyPlayerCommand(0, { type: 'train', buildingId: cc0.id, unitTypeId: 'constructor' }).ok, false);
  assert.equal(world.applyPlayerCommand(0, { type: 'research', buildingId: cc0.id, upgradeId: '__proto__' }).ok, false);
  assert.equal(world.applyPlayerCommand(0, { type: 'command_ability', abilityId: 'valueOf' }).ok, false);
  assert.equal(Number.isFinite(world.teams[0].minerals), true);
  assert.equal(world.teams[0].minerals, startMinerals);

  // 2. NaN / Infinity coordinates & invalid order types never corrupt unit state
  const marine = world._createUnitEntity(0, 'marine', 220, 740);
  const badOrder = world.applyPlayerCommand(0, {
    type: 'command_units',
    unitIds: [marine.id],
    order: { type: 'teleport_hack', x: 10, y: 10 },
  });
  assert.equal(badOrder.ok, false);

  const nanMove = world.applyPlayerCommand(0, {
    type: 'command_units',
    unitIds: [marine.id],
    order: { type: ORDER_TYPES.MOVE, x: Number.NaN, y: Infinity },
  });
  assert.equal(nanMove.ok, true);
  assert.equal(Number.isFinite(marine.targetX), true);
  assert.equal(Number.isFinite(marine.targetY), true);

  const nanRally = world.applyPlayerCommand(0, {
    type: 'set_rally',
    buildingId: cc0.id,
    x: 'not-a-number',
    y: Number.NaN,
  });
  assert.equal(nanRally.ok, true);
  assert.equal(Number.isFinite(cc0.rallyPoint.x), true);
  assert.equal(Number.isFinite(cc0.rallyPoint.y), true);

  // 3. ATTACK_TARGET against an enemy hidden in Fog of War must be ignored and must not leak coordinates
  const enemyHq = world.entities.find((e) => e.team === 1 && e.isMainBase);
  assert.equal(world.isWorldVisibleToTeam(0, enemyHq.x, enemyHq.y), false);
  const hiddenAttack = world.applyPlayerCommand(0, {
    type: 'command_units',
    unitIds: [marine.id],
    order: { type: ORDER_TYPES.ATTACK_TARGET, targetId: enemyHq.id },
  });
  assert.equal(hiddenAttack.ok, false);
  assert.notEqual(marine.targetEntityId, enemyHq.id);
});

test('M.U.L.E. Drop extracts Gas when deployed on top of a completed Refinery and Minerals otherwise', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  world.teams[0].minerals = 400;
  world.teams[0].gas = 0;
  world.teams[0].energy = 100;

  // Remove starter SCVs so only the M.U.L.E. harvests gas/minerals
  for (const e of world.entities) {
    if (e.team === 0 && e.isWorker) {
      e.hp = 0;
      e.isDead = true;
    }
  }
  world.entities = world.entities.filter((e) => !e.isDead);

  const cc0 = world.entities.find((e) => e.team === 0 && e.isMainBase);
  const geyser = world.resources
    .filter((r) => r.kind === 'gas')
    .sort((a, b) => Math.hypot(a.x - cc0.x, a.y - cc0.y) - Math.hypot(b.x - cc0.x, b.y - cc0.y))[0];
  assert.ok(geyser, 'Expected gas geyser near Terran HQ');

  const refRes = world.buildStructureOnTile(0, 'refinery', geyser.tileX, geyser.tileY);
  assert.equal(refRes.ok, true, refRes.reason);
  completeAllBuildings(world);

  // Deploy M.U.L.E. right on top of the completed Refinery
  const dropGasRes = world.useCommandAbility(0, 'mule_drop', { x: refRes.building.x, y: refRes.building.y });
  assert.equal(dropGasRes.ok, true, dropGasRes.reason);

  const gasMule = world.entities.find((e) => e.team === 0 && e.isMule);
  assert.ok(gasMule, 'Expected M.U.L.E. entity');
  assert.equal(gasMule.targetResourceId, geyser.id, 'M.U.L.E. dropped on Refinery must target its gas geyser');

  stepSeconds(world, 6.0, 0.1);
  assert.ok(world.teams[0].gas > 0, `Expected M.U.L.E. to deposit Gas (got ${world.teams[0].gas})`);
  assert.ok(world.teams[0].stats.gasHarvested > 0, 'Expected gasHarvested stat to increase');

  // Deploying M.U.L.E. away from the Refinery still harvests Minerals
  world.teams[0].commandCooldowns.mule_drop = 0;
  world.teams[0].energy = 100;
  const nearMin = world.resources
    .filter((r) => r.kind === 'mineral')
    .sort((a, b) => Math.hypot(a.x - cc0.x, a.y - cc0.y) - Math.hypot(b.x - cc0.x, b.y - cc0.y))[0];
  const dropMinRes = world.useCommandAbility(0, 'mule_drop', { x: nearMin.x, y: nearMin.y });
  assert.equal(dropMinRes.ok, true, dropMinRes.reason);

  const minMule = world.entities.find((e) => e.team === 0 && e.isMule && e.id !== gasMule.id);
  assert.ok(minMule, 'Expected second M.U.L.E. entity');
  const assignedRes = world.getResourceById(minMule.targetResourceId);
  assert.equal(assignedRes?.kind, 'mineral', 'M.U.L.E. dropped on minerals must target minerals');
});

test('Tutorial: destroying enemy HQ before patrol completes chapter and advances to next part', () => {
  const cases = [
    { partId: 'part3_battling', faction: 'vanguard', enemyFaction: 'swarm', stepId: 'air_lesson_counter', expectedNext: 'part4_factions' },
    { partId: 'part4_factions', faction: 'swarm', enemyFaction: 'vanguard', stepId: 'swarm_skirmish', expectedNext: 'part5_lotus' },
    { partId: 'part5_lotus', faction: 'lotus', enemyFaction: 'vanguard', stepId: 'lotus_skirmish', expectedNext: 'part6_skirmish' },
    { partId: 'part6_skirmish', faction: 'vanguard', enemyFaction: 'swarm', stepId: 'solo_bot_victory', expectedNext: null },
  ];

  for (const tc of cases) {
    const world = new GameWorld({
      team0Faction: tc.faction,
      team1Faction: tc.enemyFaction,
      mapId: 'twin_bridges',
      tutorialMode: true,
    });
    setupTutorialWorld(world, tc.partId);
    const tut = new TutorialController(world, tc.faction, tc.partId);

    // Advance straight to the patrol skirmish step (which spawns the enemy patrol)
    while (tut.currentStep && tut.currentStep.id !== tc.stepId) {
      tut.skipStep(world);
    }
    assert.equal(tut.currentStep?.id, tc.stepId, `Expected step ${tc.stepId} in ${tc.partId}`);

    // Confirm patrol is alive and step is not done yet
    const preCheck = tut.update(world);
    assert.equal(preCheck.finished, false, `${tc.partId} should not be finished while enemy HQ and patrol live`);

    // Destroy the enemy HQ while leaving the patrol alive
    const enemyHq = world.entities.find((e) => e.team === 1 && e.isMainBase && !e.isDead);
    assert.ok(enemyHq, `Expected enemy HQ in ${tc.partId}`);
    enemyHq.hp = 0;
    enemyHq.isDead = true;
    world.update(0.1);
    assert.equal(world.status, MATCH_STATUS.ENDED, 'Match should end when enemy HQ dies');
    assert.equal(world.winnerTeam, 0, 'Team 0 should win when enemy HQ dies');

    // TutorialController.update() must immediately complete the part and report nextPartId instead of freezing
    const res = tut.update(world);
    assert.equal(res.advanced, true, `${tc.partId}: expected advanced=true on early HQ kill`);
    assert.equal(res.finished, true, `${tc.partId}: expected finished=true on early HQ kill`);
    assert.equal(res.partCompleted, true, `${tc.partId}: expected partCompleted=true on early HQ kill`);
    assert.equal(res.partId, tc.partId);
    assert.equal(res.nextPartId, tc.expectedNext, `${tc.partId}: expected nextPartId=${tc.expectedNext}`);

    // Subsequent frames while transitioning must not re-fire advanced=true
    const nextTick = tut.update(world);
    assert.equal(nextTick.advanced, false, `${tc.partId}: subsequent update should not re-trigger advance`);
    assert.equal(nextTick.finished, true);
  }
});

test('SoundEngine: master, SFX, and UI volume controls clamp to [0, 1] and sync with mute state', () => {
  const sfx = new SoundEngine();
  assert.equal(sfx.isMuted(), false);
  assert.equal(sfx.getMasterVolume(), 0.8);
  assert.equal(sfx.getSfxVolume(), 1.0);
  assert.equal(sfx.getUiVolume(), 1.0);

  sfx.setMasterVolume(0.5);
  sfx.setSfxVolume(0.65);
  sfx.setUiVolume(0.35);
  assert.equal(sfx.getMasterVolume(), 0.5);
  assert.equal(sfx.getSfxVolume(), 0.65);
  assert.equal(sfx.getUiVolume(), 0.35);

  // Out-of-bounds and NaN values must clamp safely
  sfx.setMasterVolume(2.5);
  sfx.setSfxVolume(-0.4);
  sfx.setUiVolume(Number.NaN);
  assert.equal(sfx.getMasterVolume(), 1);
  assert.equal(sfx.getSfxVolume(), 0);
  assert.equal(sfx.getUiVolume(), 0);

  sfx.setMuted(true);
  assert.equal(sfx.isMuted(), true);
  sfx.setMuted(false);
  assert.equal(sfx.isMuted(), false);
});

test('Map shuffle: resolveMapId supports explicit maps, random shuffle, and rejects prototype keys', () => {
  assert.equal(resolveMapId('twin_bridges'), 'twin_bridges');
  assert.equal(resolveMapId('volcano_basin'), 'volcano_basin');
  assert.equal(resolveMapId('astro_deck'), 'astro_deck');

  // Deterministic RNG verifies every map in MAP_LIST can be shuffled
  assert.equal(resolveMapId('random', () => 0.0), MAP_LIST[0].id);
  assert.equal(resolveMapId('random', () => 0.5), MAP_LIST[1].id);
  assert.equal(resolveMapId('random', () => 0.99), MAP_LIST[2].id);
  assert.ok(Object.hasOwn(MAPS, getRandomMapId()));

  // Invalid / prototype keys fall back safely
  assert.equal(resolveMapId('__proto__'), 'twin_bridges');
  assert.equal(resolveMapId('toString'), 'twin_bridges');
  assert.equal(resolveMapId(null), 'twin_bridges');
});

test('Faction shuffle: resolveFactionId supports explicit factions, random shuffle, and rejects prototype keys', () => {
  assert.equal(resolveFactionId('vanguard'), 'vanguard');
  assert.equal(resolveFactionId('swarm'), 'swarm');
  assert.equal(resolveFactionId('lotus'), 'lotus');

  assert.equal(resolveFactionId('random', () => 0.0), FACTION_LIST[0].id);
  assert.equal(resolveFactionId('random', () => 0.5), FACTION_LIST[1].id);
  assert.equal(resolveFactionId('random', () => 0.99), FACTION_LIST[2].id);
  assert.ok(Object.hasOwn(FACTIONS, getRandomFactionId()));

  assert.equal(resolveFactionId('__proto__'), 'vanguard');
  assert.equal(resolveFactionId('toString'), 'vanguard');
  assert.equal(resolveFactionId(null), 'vanguard');
});

test('Hold-for-info compact cards: all buildings have <= 4 word descriptions and all troops have main stats', () => {
  for (const faction of FACTION_LIST) {
    for (const [bId, bDef] of Object.entries(faction.buildings || {})) {
      const desc = BUILDING_SHORT_DESC[bId];
      assert.ok(desc, `Missing short description for ${faction.id}.${bId}`);
      const wordCount = desc.trim().split(/\s+/).length;
      assert.ok(wordCount <= 4, `Description for ${faction.id}.${bId} exceeds 4 words: "${desc}" (${wordCount})`);
      const info = getCompactBuildingInfo(faction.id, bId);
      assert.ok(info && info.statsLine.includes(`HP ${bDef.hp}`), `Expected HP in compact building stats for ${bId}`);
    }
    for (const [uId, uDef] of Object.entries(faction.units || {})) {
      const info = getCompactUnitInfo(faction.id, uId);
      assert.ok(info && info.statsLine.includes(`HP ${uDef.hp}`), `Expected HP in compact unit stats for ${uId}`);
      assert.ok(info.detailLine.length > 0, `Expected combat/role detail line for ${faction.id}.${uId}`);
    }
  }
});

test('Surrender: ends match immediately with opponent winning and winReason="surrender"', () => {
  const world = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  assert.equal(world.status, MATCH_STATUS.PLAYING);

  const res = world.applyPlayerCommand(0, { type: 'surrender' });
  assert.equal(res.ok, true);
  assert.equal(world.status, MATCH_STATUS.ENDED);
  assert.equal(world.winnerTeam, 1);
  assert.equal(world.winReason, 'surrender');

  const snap0 = world.serializeForTeam(0);
  const snap1 = world.serializeForTeam(1);
  assert.equal(snap0.status, MATCH_STATUS.ENDED);
  assert.equal(snap0.winnerTeam, 1);
  assert.equal(snap0.winReason, 'surrender');
  assert.ok(snap0.endStats, 'Surrender snapshot must include endStats for post-match screen');
  assert.equal(snap1.winnerTeam, 1);

  const dup = world.applyPlayerCommand(1, { type: 'surrender' });
  assert.equal(dup.ok, false, 'Cannot surrender after match already ended');
});

function angleDiff(a, b) {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

test('Facing direction: troops face walk direction, combat targets, heal targets, and minerals; towers track targets and serialize facing', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  world.teams[0].minerals = 2000;
  world.teams[1].minerals = 2000;

  // 1. Default facing points toward enemy side
  const walker = world._createUnitEntity(0, 'marine', 270, 520);
  const enemyDummy = world._createUnitEntity(1, 'bugling', 270, 200);
  assert.ok(angleDiff(walker.facing, -Math.PI / 2) < 1e-4, 'Team 0 unit should start facing up');
  assert.ok(angleDiff(enemyDummy.facing, Math.PI / 2) < 1e-4, 'Team 1 unit should start facing down');

  // 2. Walking updates facing to actual movement direction and preserves it on arrival
  world.commandUnits(0, [walker.id], { type: ORDER_TYPES.MOVE, x: 380, y: 520 });
  world.update(0.1);
  assert.ok(angleDiff(walker.facing, 0) < 0.05, `Walker moving right should face 0 rad (got ${walker.facing})`);

  stepSeconds(world, 2.5, 0.1);
  assert.equal(walker.order, ORDER_TYPES.IDLE);
  assert.ok(angleDiff(walker.facing, 0) < 0.15, `Walker should keep facing right after stopping (got ${walker.facing})`);

  // 3. Fighting updates facing toward enemy even between shots (on cooldown), and idle separation does not spin it
  const shooter = world._createUnitEntity(0, 'marine', 270, 500);
  const target = world._createUnitEntity(1, 'roach', 210, 500);
  target.order = ORDER_TYPES.HOLD;
  target.hp = 500;
  target.maxHp = 500;
  world.fog.update(world);

  world.update(0.05);
  assert.ok(angleDiff(shooter.facing, Math.PI) < 0.05, `Shooter should face left toward target (got ${shooter.facing})`);
  assert.ok(shooter.attackCooldown > 0, 'Shooter should now be on attack cooldown');

  // Move target downward while shooter is still on cooldown + place overlapping ally to trigger idle separation
  const bumper = world._createUnitEntity(0, 'marine', 268, 496);
  bumper.order = ORDER_TYPES.HOLD;
  target.x = 270;
  target.y = 560;
  world.update(0.05);
  assert.ok(
    angleDiff(shooter.facing, Math.PI / 2) < 0.05,
    `Shooter should keep tracking target downward during cooldown despite separation (got ${shooter.facing})`
  );

  // Verify facing is serialized for BOTH friendly and visible enemy units
  const snap0 = world.serializeForTeam(0);
  const sShooter = snap0.entities.find((e) => e.id === shooter.id);
  const sTarget = snap0.entities.find((e) => e.id === target.id);
  assert.ok(sShooter && Math.abs(sShooter.facing - shooter.facing) < 1e-6);
  assert.ok(sTarget && Math.abs(sTarget.facing - target.facing) < 1e-6);

  // 4. Medic faces injured ally while healing
  const medic = world._createUnitEntity(0, 'medic', 420, 620);
  const injured = world._createUnitEntity(0, 'marine', 420, 645);
  injured.hp = 15;
  world.update(0.1);
  assert.equal(medic.healTargetId, injured.id);
  assert.ok(angleDiff(medic.facing, Math.PI / 2) < 0.05, `Medic should face healed ally (got ${medic.facing})`);

  // 5. Worker faces resource node while mining
  const mineral = world.resources.find((r) => r.kind === 'mineral' && r.teamHint === 0);
  const worker = world._createUnitEntity(0, 'scv', mineral.x - 18, mineral.y);
  worker.order = ORDER_TYPES.HARVEST;
  worker.targetResourceId = mineral.id;
  worker.harvestState = 'to_resource';
  world.update(0.1);
  assert.equal(worker.harvestState, 'mining');
  assert.ok(angleDiff(worker.facing, 0) < 0.05, `Worker mining mineral to its right should face 0 rad (got ${worker.facing})`);

  // 6. Towers (turret & spore) default toward enemy side, track targets during cooldown, and serialize facing
  const raxSpot = findValidBuildTile(world, 0, 'barracks');
  assert.equal(world.buildStructureOnTile(0, 'barracks', raxSpot.tileX, raxSpot.tileY).ok, true);
  completeAllBuildings(world);
  const turretSpot = findValidBuildTile(world, 0, 'turret');
  const turretRes = world.buildStructureOnTile(0, 'turret', turretSpot.tileX, turretSpot.tileY);
  assert.equal(turretRes.ok, true, turretRes.reason);
  const poolSpot = findValidBuildTile(world, 1, 'pool');
  assert.equal(world.buildStructureOnTile(1, 'pool', poolSpot.tileX, poolSpot.tileY).ok, true);
  completeAllBuildings(world);
  const sporeSpot = findValidBuildTile(world, 1, 'spore');
  const sporeRes = world.buildStructureOnTile(1, 'spore', sporeSpot.tileX, sporeSpot.tileY);
  assert.equal(sporeRes.ok, true, sporeRes.reason);
  completeAllBuildings(world);

  world.teams[0].gas = 500;
  const facSpot = findValidBuildTile(world, 0, 'factory');
  assert.equal(world.buildStructureOnTile(0, 'factory', facSpot.tileX, facSpot.tileY).ok, true);
  completeAllBuildings(world);
  const flakSpot = findValidBuildTile(world, 0, 'flak');
  const flakRes = world.buildStructureOnTile(0, 'flak', flakSpot.tileX, flakSpot.tileY);
  assert.equal(flakRes.ok, true, flakRes.reason);
  completeAllBuildings(world);

  const turret = turretRes.building;
  const flak = flakRes.building;
  const spore = sporeRes.building;
  assert.ok(angleDiff(turret.facing, -Math.PI / 2) < 1e-4, 'Team 0 turret should start facing up');
  assert.ok(angleDiff(flak.facing, -Math.PI / 2) < 1e-4, 'Team 0 flak should start facing up');
  assert.ok(angleDiff(spore.facing, Math.PI / 2) < 1e-4, 'Team 1 spore should start facing down');

  const flyTarget = world._createUnitEntity(1, 'mutalisk', flak.x + 80, flak.y);
  flyTarget.order = ORDER_TYPES.HOLD;
  flyTarget.hp = 500;
  flyTarget.maxHp = 500;
  world.fog.update(world);
  world.update(0.05);
  assert.ok(angleDiff(flak.facing, 0) < 0.05, `Flak Battery should aim right at air target (got ${flak.facing})`);
  assert.ok(flak.attackCooldown > 0);

  // Move target to bottom-left while flak is on cooldown -> flak still tracks it
  flyTarget.x = flak.x - 60;
  flyTarget.y = flak.y + 60;
  world.update(0.05);
  assert.ok(
    angleDiff(flak.facing, (3 * Math.PI) / 4) < 0.05,
    `Flak Battery should track moving air target while on cooldown (got ${flak.facing})`
  );

  const snapAfterTower = world.serializeForTeam(0);
  const sFlak = snapAfterTower.entities.find((e) => e.id === flak.id);
  assert.ok(sFlak && Math.abs(sFlak.facing - flak.facing) < 1e-6);

  // Ground turret tracks ground target to its right
  const groundTurretBait = world._createUnitEntity(1, 'bugling', turret.x + 70, turret.y);
  groundTurretBait.order = ORDER_TYPES.HOLD;
  groundTurretBait.hp = 500;
  groundTurretBait.maxHp = 500;
  world.fog.update(world);
  world.update(0.05);
  assert.ok(angleDiff(turret.facing, 0) < 0.05, `Ground turret should aim right at ground target (got ${turret.facing})`);

  // Spore tracks ground target to its left
  const groundBait = world._createUnitEntity(0, 'marine', spore.x - 70, spore.y);
  groundBait.order = ORDER_TYPES.HOLD;
  groundBait.hp = 500;
  groundBait.maxHp = 500;
  world.fog.update(world);
  world.update(0.05);
  assert.ok(angleDiff(spore.facing, Math.PI) < 0.05, `Spore should aim left at target (got ${spore.facing})`);

  // 7. Battlecruiser yamato faces target point
  const bc = world._createUnitEntity(0, 'battlecruiser', 270, 500);
  world.useUnitAbility(0, [bc.id], 'yamato', { x: 350, y: 500 });
  assert.ok(angleDiff(bc.facing, 0) < 0.05, `Battlecruiser should face Yamato target (got ${bc.facing})`);

  // 8. Lotus abilities (chi_blink, astral_storm) and obelisk facing
  const lotusWorld = new GameWorld({
    team0Faction: 'lotus',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
  });
  lotusWorld.teams[0].minerals = 2000;
  const acolyte = lotusWorld._createUnitEntity(0, 'acolyte', 270, 510);
  lotusWorld.useUnitAbility(0, [acolyte.id], 'chi_blink', { x: 350, y: 510 });
  assert.ok(angleDiff(acolyte.facing, 0) < 0.05, `Acolyte should face blink destination (got ${acolyte.facing})`);

  const avatar = lotusWorld._createUnitEntity(0, 'avatar', 270, 520);
  lotusWorld.useUnitAbility(0, [avatar.id], 'astral_storm', { x: 200, y: 520 });
  assert.ok(angleDiff(avatar.facing, Math.PI) < 0.05, `Avatar should face Astral Storm target (got ${avatar.facing})`);

  const sanctumSpot = findValidBuildTile(lotusWorld, 0, 'sanctum');
  assert.equal(lotusWorld.buildStructureOnTile(0, 'sanctum', sanctumSpot.tileX, sanctumSpot.tileY).ok, true);
  completeAllBuildings(lotusWorld);
  const obeliskSpot = findValidBuildTile(lotusWorld, 0, 'obelisk');
  const obeliskRes = lotusWorld.buildStructureOnTile(0, 'obelisk', obeliskSpot.tileX, obeliskSpot.tileY);
  assert.equal(obeliskRes.ok, true, obeliskRes.reason);
  completeAllBuildings(lotusWorld);
  const obelisk = obeliskRes.building;
  const bait = lotusWorld._createUnitEntity(1, 'marine', obelisk.x + 65, obelisk.y);
  bait.order = ORDER_TYPES.HOLD;
  bait.hp = 500;
  bait.maxHp = 500;
  lotusWorld.fog.update(lotusWorld);
  lotusWorld.update(0.05);
  assert.ok(angleDiff(obelisk.facing, 0) < 0.05, `Obelisk should aim right at target (got ${obelisk.facing})`);
});

test('Facing interpolation & Lotus sprite rotation: NetClient wraps ±PI and ArenaRenderer rotates Lotus PNGs from down (+PI/2)', () => {
  // NetClient shortest-arc interpolation for units and buildings
  const net = new NetClient();
  net._pushSnapshot({
    entities: [
      { id: 'u_1', kind: 'unit', x: 100, y: 100, facing: Math.PI - 0.1 },
      { id: 'b_1', kind: 'building', x: 200, y: 200, facing: -Math.PI + 0.1 },
    ],
  });
  net._pushSnapshot({
    entities: [
      { id: 'u_1', kind: 'unit', x: 100, y: 100, facing: -Math.PI + 0.1 },
      { id: 'b_1', kind: 'building', x: 200, y: 200, facing: Math.PI - 0.1 },
    ],
  });
  net._prevRecvMs = 0;
  net._currRecvMs = 50;
  const view = net.getInterpolatedView();
  // At any alpha in [0, 1], shortest-arc interpolation stays near +/-PI, never crossing 0!
  const uInterp = view.entities.find((e) => e.id === 'u_1');
  const bInterp = view.entities.find((e) => e.id === 'b_1');
  assert.ok(Math.abs(uInterp.facing) > 2.5, `Expected unit facing wrap near +/-PI (got ${uInterp.facing})`);
  assert.ok(Math.abs(bInterp.facing) > 2.5, `Expected building facing wrap near +/-PI (got ${bInterp.facing})`);

  // ArenaRenderer rotates Lotus PNG sprite by (angle - Math.PI / 2)
  const rotations = [];
  const fakeCtx = {
    save() {},
    restore() {},
    setTransform() {},
    translate() {},
    scale() {},
    rotate(a) { rotations.push(a); },
    beginPath() {},
    arc() {},
    stroke() {},
    drawImage() {},
    imageSmoothingEnabled: true,
  };
  const renderer = new ArenaRenderer({ getContext: () => fakeCtx });
  renderer._lotusSprites.set('acolyte', {
    img: { complete: true, naturalWidth: 101 },
    meta: { src: '', w: 101, h: 88, anchorX: 50.5, anchorY: 40.5, scale: 0.26, bob: false },
  });
  assert.equal(renderer._drawLotusUnitSprite(fakeCtx, { id: 'u_1', typeId: 'acolyte', radius: 10 }, true, 0, 1), true);
  assert.ok(angleDiff(rotations[0], -Math.PI / 2) < 1e-6, 'Facing right (0) should rotate down-facing PNG by -PI/2');
  rotations.length = 0;
  renderer._drawLotusUnitSprite(fakeCtx, { id: 'u_1', typeId: 'acolyte', radius: 10 }, true, -Math.PI / 2, 1);
  assert.ok(angleDiff(rotations[0], -Math.PI) < 1e-6, 'Facing up (-PI/2) should rotate down-facing PNG by PI');
});

test('Animated character bundles: parses Monk Lotus squad bundle (all 8 rigs), evaluates keyframes/tints/shapeColors, resolves worker cargo variants, and renders via single atlas drawImage', () => {
  // 1. Load real Monk Lotus squad bundle and extract all 8 Lotus Covenant characters
  const squadJson = JSON.parse(
    readFileSync(new URL('../assets/characters/lotus/monk_lotus_squad_bundle.json', import.meta.url), 'utf8')
  );
  assert.equal(squadJson.bundleType, 'squad');
  assert.equal(squadJson.characters.length, 8);

  const channelerRaw = extractCharacterFromBundle(squadJson, CHARACTER_BUNDLES.channeler);
  const acolyteRaw = extractCharacterFromBundle(squadJson, CHARACTER_BUNDLES.acolyte);
  const initEmptyRaw = extractCharacterFromBundle(squadJson, CHARACTER_BUNDLES.initiate);
  const initCrystalRaw = extractCharacterFromBundle(squadJson, CHARACTER_BUNDLES.initiate_crystal);
  const initGasRaw = extractCharacterFromBundle(squadJson, CHARACTER_BUNDLES.initiate_gas);
  const sageRaw = extractCharacterFromBundle(squadJson, CHARACTER_BUNDLES.sage);
  const skymonkRaw = extractCharacterFromBundle(squadJson, CHARACTER_BUNDLES.skymonk);
  const avatarRaw = extractCharacterFromBundle(squadJson, CHARACTER_BUNDLES.avatar);

  const sage = parseCharacterBundle(sageRaw, { frameSize: 96 });
  const skymonk = parseCharacterBundle(skymonkRaw, { frameSize: 96 });
  const avatar = parseCharacterBundle(avatarRaw, { frameSize: 96 });
  assert.equal(sageRaw.meta.id, 'ai-mxwh8juv');
  assert.equal(skymonkRaw.meta.id, 'ai-mxwitdu7');
  assert.equal(avatarRaw.meta.id, 'ai-mxwkck6d');
  assert.equal(sage.parts.length, 6);
  assert.equal(skymonk.parts.length, 7);
  assert.equal(avatar.parts.length, 6);

  const channeler = parseCharacterBundle(channelerRaw, { frameSize: 96 });
  assert.equal(channeler.parts.length, 7);
  assert.equal(channeler.animationList.length, 4);
  assert.ok(Math.abs(channeler.rotationOffset - Math.PI / 2) < 1e-6);
  assert.ok(Math.abs(channeler.anchorRatioX - 0.5) < 1e-6);
  assert.ok(Math.abs(channeler.anchorRatioY - 0.5) < 1e-6);

  // Verify transform-origin = pivot + offset (left-arm: pivot 8.5,11.5 + offset -0.5,2 -> 8.0,13.5)
  const leftArm = channeler.parts.find((p) => p.id === 'left-arm-ipat0d');
  assert.ok(leftArm);
  assert.ok(Math.abs(leftArm.originX - 8.0) < 1e-6);
  assert.ok(Math.abs(leftArm.originY - 13.5) < 1e-6);
  assert.ok(leftArm.svg.includes('width="96"'), 'Part SVG should resize root width to baked frameSize');

  // Verify part.id overrides slot:<rigSlot> in hit keyframe 40 (body scale 1.2 + #ef4444)
  const bodyPart = channeler.parts.find((p) => p.id === 'body-arx657');
  assert.ok(bodyPart.tintColors.has('#ef4444'));
  const hitBodyMid = sampleKeyframeChannel(channeler.animations.hit.keyframes, bodyPart.targetKeys, 40, 'ease-out');
  assert.ok(Math.abs(hitBodyMid.scale - 1.2) < 1e-6);
  assert.equal(hitBodyMid.tintColor, '#ef4444');
  assert.ok(Math.abs(hitBodyMid.tintAlpha - 1) < 1e-6);

  const hitBodyRamp = sampleKeyframeChannel(channeler.animations.hit.keyframes, bodyPart.targetKeys, 20, 'ease-out');
  assert.equal(hitBodyRamp.tintColor, '#ef4444');
  assert.ok(hitBodyRamp.tintAlpha > 0.5 && hitBodyRamp.tintAlpha < 1, 'ease-out midpoint should exceed 0.5');

  // Verify Monk Acolyte extracts shapeColors hit flash #f4735d on keyframe 40
  const acolyte = parseCharacterBundle(acolyteRaw, { frameSize: 96 });
  assert.equal(acolyte.parts.length, 6);
  const acoBody = acolyte.parts.find((p) => p.id === 'body-pmhpdp');
  assert.ok(acoBody.tintColors.has('#f4735d'), 'Acolyte body should extract hit tint #f4735d from shapeColors');
  const acoHit = sampleKeyframeChannel(acolyte.animations.hit.keyframes, acoBody.targetKeys, 40, 'ease-out');
  assert.equal(acoHit.tintColor, '#f4735d');
  assert.ok(Math.abs(acoHit.tintAlpha - 1) < 1e-6);

  // Verify all 3 Worker Monk variants (empty, full crystals, full gas) with 5 parts & preserved IDs
  assert.equal(initEmptyRaw.meta.id, 'unit-mxw4ei09-iuf');
  assert.equal(initCrystalRaw.meta.id, 'ai-mxutd6jp');
  assert.equal(initGasRaw.meta.id, 'unit-mxw671e6-oe0');
  const initiate = parseCharacterBundle(initEmptyRaw, { frameSize: 96 });
  const initCrystal = parseCharacterBundle(initCrystalRaw, { frameSize: 96 });
  const initGas = parseCharacterBundle(initGasRaw, { frameSize: 96 });
  assert.equal(initiate.parts.length, 5);
  assert.equal(initCrystal.parts.length, 5);
  assert.equal(initGas.parts.length, 5);
  assert.ok(initiate.parts.some((p) => p.id === 'body-1h6x0o'));
  assert.ok(initCrystal.parts.some((p) => p.id === 'body-w03qh9'));
  assert.ok(initGas.parts.some((p) => p.id === 'body-68f9xd'));
  assert.ok(Math.abs(initiate.animations.walk.duration - 0.55) < 1e-6);

  // Verify worker cargo variant resolution
  assert.equal(resolveUnitBundleKey({ typeId: 'initiate', cargoAmount: 0, cargoKind: null }), 'initiate');
  assert.equal(resolveUnitBundleKey({ typeId: 'initiate', cargoAmount: 8, cargoKind: 'mineral' }), 'initiate_crystal');
  assert.equal(resolveUnitBundleKey({ typeId: 'initiate', cargoAmount: 8, cargoKind: 'gas' }), 'initiate_gas');
  assert.equal(resolveUnitBundleKey({ typeId: 'acolyte' }), 'acolyte');
  assert.equal(resolveUnitBundleKey({ typeId: 'channeler' }), 'channeler');

  // Verify dedicated Lotus enemy recolor squad bundle mirrors & extracts all 8 enemy rigs cleanly
  const enemyLiveBuf = readFileSync(new URL('../assets/characters/lotus/monk_lotus_enemy_squad_bundle.json', import.meta.url));
  const enemyMirrorBuf = readFileSync(new URL('../exported-assets/new/monk_lotus_enemy_squad_bundle.json', import.meta.url));
  assert.equal(Buffer.compare(enemyLiveBuf, enemyMirrorBuf), 0, 'Lotus enemy bundle mirror must match byte-for-byte');
  const enemySquadJson = JSON.parse(enemyLiveBuf.toString('utf8'));
  assert.equal(enemySquadJson.bundleType, 'squad');
  assert.equal(enemySquadJson.characters.length, 8);
  for (const lotusKey of ['initiate', 'initiate_crystal', 'initiate_gas', 'acolyte', 'channeler', 'sage', 'skymonk', 'avatar']) {
    const meta = CHARACTER_BUNDLES[lotusKey];
    assert.equal(meta.enemySrc, '/assets/characters/lotus/monk_lotus_enemy_squad_bundle.json', `${lotusKey} enemySrc`);
    const enemyCharRaw = extractCharacterFromBundle(enemySquadJson, {
      characterId: meta.enemyCharacterId,
      characterName: meta.characterName,
      typeId: meta.typeId,
    });
    const enemyParsed = parseCharacterBundle(enemyCharRaw, { frameSize: meta.frameSize });
    assert.ok(enemyParsed.parts.length >= 5, `${lotusKey} enemy rig should parse parts`);
    assert.equal(enemyParsed.animationList.length, 4, `${lotusKey} enemy rig should have 4 animations`);
  }

  assert.equal(facingRotationOffset('north (-Y)'), Math.PI / 2);
  assert.equal(facingRotationOffset('south (+Y)'), -Math.PI / 2);
  assert.ok(evalEasing('ease-in-out', 0.5) > 0.49 && evalEasing('ease-in-out', 0.5) < 0.51);

  // Verify SVG fill recoloring preserves fill="none" strokes and rejects invalid colors
  const acoHead = acolyte.parts.find((p) => p.id === 'head-cezrk9');
  const recolored = recolorSvgFill(acoHead.svg, '#ef4444');
  assert.ok(recolored.includes('fill="#ef4444"'));
  assert.equal(recolorSvgFill(acoHead.svg, 'javascript:alert(1)'), acoHead.svg);

  // 2. Animation state tracker transitions (idle -> walk -> attack -> hit -> mining -> prune)
  const tracker = new CharacterAnimStateTracker();
  const anims = channeler.animations;
  tracker.beginFrame();
  let s = tracker.sample({ id: 'u_1', typeId: 'channeler', x: 100, y: 100, vx: 0, vy: 0, hp: 50, shield: 30, lastAttackAt: -999, lastDamagedAt: -999 }, anims, 1.0, 0.016);
  assert.equal(s.anim.id, 'idle');

  s = tracker.sample({ id: 'u_1', typeId: 'channeler', x: 105, y: 100, vx: 60, vy: 0, hp: 50, shield: 30, lastAttackAt: -999, lastDamagedAt: -999 }, anims, 1.05, 0.05);
  assert.equal(s.anim.id, 'walk');

  s = tracker.sample({ id: 'u_1', typeId: 'channeler', x: 105, y: 100, vx: 0, vy: 0, hp: 50, shield: 30, lastAttackAt: 5.0, lastDamagedAt: -999 }, anims, 1.1, 0.05);
  assert.equal(s.anim.id, 'attack');

  // Hit while mid-attack does NOT cut off the attack animation
  s = tracker.sample({ id: 'u_1', typeId: 'channeler', x: 105, y: 100, vx: 0, vy: 0, hp: 40, shield: 30, lastAttackAt: 5.0, lastDamagedAt: 5.05 }, anims, 1.2, 0.05);
  assert.equal(s.anim.id, 'attack');

  // After attack finishes, a new damage event plays hit
  s = tracker.sample({ id: 'u_1', typeId: 'channeler', x: 105, y: 100, vx: 0, vy: 0, hp: 30, shield: 30, lastAttackAt: 5.0, lastDamagedAt: 5.6 }, anims, 1.7, 0.05);
  assert.equal(s.anim.id, 'hit');

  // Worker mining loops attack animation
  const wSample = tracker.sample({ id: 'u_2', typeId: 'initiate', x: 50, y: 50, vx: 0, vy: 0, hp: 45, shield: 20, harvestState: 'mining', lastAttackAt: -999, lastDamagedAt: -999 }, initiate.animations, 2.0, 0.05);
  assert.equal(wSample.anim.id, 'attack');
  tracker.endFrame();

  // Prune dead units on next frame
  tracker.beginFrame();
  tracker.endFrame();
  assert.equal(tracker._states.size, 0);

  // 3. Simulation serializes lastAttackAt, lastDamagedAt, and worker harvestState
  const world = new GameWorld({ team0Faction: 'lotus', team1Faction: 'vanguard', mapId: 'twin_bridges' });
  const ch = world._createUnitEntity(0, 'channeler', 270, 500);
  const foe = world._createUnitEntity(1, 'marine', 270, 440);
  foe.order = ORDER_TYPES.HOLD;
  foe.hp = 500;
  foe.maxHp = 500;
  world.fog.update(world);
  stepSeconds(world, 0.4, 0.05);
  assert.ok(ch.lastAttackAt >= 0, 'Channeler attack should record lastAttackAt');
  assert.ok(foe.lastDamagedAt >= 0, 'Target hit should record lastDamagedAt');
  const snap = world.serializeForTeam(0);
  const sCh = snap.entities.find((e) => e.id === ch.id);
  const sFoe = snap.entities.find((e) => e.id === foe.id);
  const sInit = snap.entities.find((e) => e.typeId === 'initiate');
  assert.ok(sCh && sCh.lastAttackAt === ch.lastAttackAt);
  assert.ok(sFoe && sFoe.lastDamagedAt === foe.lastDamagedAt);
  assert.ok(sInit && typeof sInit.harvestState === 'string');

  // 4. ArenaRenderer draws registered animated bundle with +PI/2 rotation, shadow pass, and worker cargo
  const rotations = [];
  const drawCalls = [];
  let shadowEllipses = 0;
  const fakeCtx = {
    save() {},
    restore() {},
    setTransform() {},
    translate() {},
    scale() {},
    rotate(a) { rotations.push(a); },
    beginPath() {},
    arc() {},
    ellipse() { shadowEllipses += 1; },
    fill() {},
    stroke() {},
    drawImage(...args) { drawCalls.push(args); },
    imageSmoothingEnabled: true,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
  };
  const renderer = new ArenaRenderer({ getContext: () => fakeCtx });
  renderer._charBundles.registerBakedAtlas(
    'channeler',
    {
      canvas: { width: 1536, height: 384 },
      frameSize: 96,
      framesPerAnim: 16,
      animations: channeler.animations,
      viewBox: channeler.viewBox,
      center: channeler.center,
      anchorRatioX: channeler.anchorRatioX,
      anchorRatioY: channeler.anchorRatioY,
      rotationOffset: channeler.rotationOffset,
    },
    CHARACTER_BUNDLES.channeler
  );

  // Ground shadow IS drawn for animated bundles even if static PNG entry exists
  renderer._lotusSprites.set('channeler', {
    img: { complete: true, naturalWidth: 111 },
    meta: { src: '', w: 111, h: 113, anchorX: 55.5, anchorY: 53.5, scale: 0.26, bob: false },
  });
  renderer._drawUnitShadow(fakeCtx, { id: 'u_ch', typeId: 'channeler', x: 100, y: 100, radius: 10 }, 0, false);
  assert.equal(shadowEllipses, 1, 'Animated bundle should draw unified ground shadow');

  // Facing up (-PI/2) rotates north-facing bundle by 0; facing right (0) rotates by +PI/2
  assert.equal(
    renderer._drawAnimatedCharacter(fakeCtx, { id: 'u_ch', typeId: 'channeler', x: 100, y: 100, radius: 10 }, true, -Math.PI / 2, 1),
    true
  );
  assert.ok(angleDiff(rotations[0], 0) < 1e-6, 'Facing up (-PI/2) should rotate north-facing bundle by 0');
  assert.equal(drawCalls.length, 1, 'Animated unit should render in a single drawImage call');
  rotations.length = 0;
  renderer._drawAnimatedCharacter(fakeCtx, { id: 'u_ch', typeId: 'channeler', x: 100, y: 100, radius: 10 }, true, 0, 1.05);
  assert.ok(angleDiff(rotations[0], Math.PI / 2) < 1e-6, 'Facing right (0) should rotate north-facing bundle by +PI/2');
});

test('CharacterBundleRenderer normalizePartState parses shapeColors overrides when color is empty', () => {
  const syntheticBundle = {
    schemaVersion: '1.0',
    bundleType: 'character',
    meta: {
      id: 'synthetic-shapecolors',
      name: 'Synthetic ShapeColors',
      coordinateSpace: { viewBox: '-6 -6 36 36', coreBodySize: 24, paddedCanvasSize: 36, center: { x: 12, y: 12 }, facing: 'north (-Y)' },
    },
    visuals: { palette: { teamAccent: '#38bdf8', ink: '#334155' }, strokeWidth: 0.65 },
    parts: [
      {
        drawOrder: 0,
        id: 'body-synth',
        rigSlot: 'body',
        visible: true,
        pivot: { x: 12, y: 12 },
        transform: { offsetX: 0, offsetY: 0, rotation: 0, scale: 1 },
        svgMarkup: '<circle cx="12" cy="12" r="5" fill="#38bdf8" stroke="#334155" stroke-width="0.65"/>',
      },
      {
        drawOrder: 1,
        id: 'head-synth',
        rigSlot: 'head',
        visible: true,
        pivot: { x: 12, y: 10 },
        transform: { offsetX: 0, offsetY: 0, rotation: 0, scale: 1 },
        svgMarkup: '<circle cx="12" cy="10" r="3" fill="#f8fafc" stroke="#334155" stroke-width="0.60"/>',
      },
    ],
    animations: [
      {
        id: 'hit',
        duration: 0.45,
        easing: 'ease-out',
        keyframes: [
          { time: 0, partStates: {} },
          {
            time: 40,
            partStates: {
              'body-synth': { dx: 0, dy: 0, rotate: 0, scale: 1.08, opacity: 1, color: '', shapeColors: { shape0: ' #f4735d ' } },
              'slot:head': { dx: 0, dy: 0.4, rotate: 10, scale: 1, opacity: 1, shapeColors: { bad: 'not-a-hex', good: '#ef4444' } },
            },
          },
          { time: 100, partStates: {} },
        ],
      },
    ],
  };

  const parsed = parseCharacterBundle(syntheticBundle, { frameSize: 80 });
  assert.equal(parsed.coreBodySize, 24);
  const body = parsed.parts.find((p) => p.id === 'body-synth');
  const head = parsed.parts.find((p) => p.id === 'head-synth');
  assert.ok(body.tintColors.has('#f4735d'), 'shapeColors hex should populate tintColors');
  assert.ok(head.tintColors.has('#ef4444'), 'slot:head fallback should extract valid hex from shapeColors');

  const bodySample = sampleKeyframeChannel(parsed.animations.hit.keyframes, body.targetKeys, 40, 'ease-out');
  assert.equal(bodySample.tintColor, '#f4735d');
  assert.ok(Math.abs(bodySample.tintAlpha - 1) < 1e-6);

  const headSample = sampleKeyframeChannel(parsed.animations.hit.keyframes, head.targetKeys, 40, 'ease-out');
  assert.equal(headSample.tintColor, '#ef4444');
  assert.ok(Math.abs(headSample.rotate - 10) < 1e-6);
});

function validateBalancedSvg(svgStr, label, { requireRootSvg = false } = {}) {
  assert.equal(typeof svgStr, 'string', `${label} must be a string`);
  assert.ok(svgStr.trim().length > 0, `${label} must be non-empty`);
  if (requireRootSvg) {
    assert.ok(svgStr.includes('<svg') && svgStr.includes('</svg>'), `${label} must include <svg>...</svg>`);
  }
  assert.equal(/<image\b/i.test(svgStr), false, `${label} must not embed <image> elements`);
  assert.equal(/stop-color/i.test(svgStr), false, `${label} must not use <stop stop-color> gradients`);
  assert.equal(/style=["'][^"']*\b(?:fill|stroke)\s*:/i.test(svgStr), false, `${label} must not use inline style="fill/stroke:..."`);

  const stack = [];
  const tagRe = /<\/?([a-zA-Z0-9:-]+)(?:\s[^>]*)?\/?>/g;
  let m;
  let count = 0;
  while ((m = tagRe.exec(svgStr)) !== null) {
    count += 1;
    const full = m[0];
    const tag = m[1];
    if (full.startsWith('</')) {
      assert.ok(stack.length > 0 && stack[stack.length - 1] === tag, `${label} has mismatched closing tag </${tag}>`);
      stack.pop();
    } else if (!full.endsWith('/>')) {
      stack.push(tag);
    }
  }
  assert.ok(count > 0, `${label} must contain SVG tags`);
  assert.equal(stack.length, 0, `${label} has unclosed tags: ${stack.join(', ')}`);
}

test('All 8 JSON bundles: dual mirrors, schema, SVG/XML/CSP compliance, roster/map coverage, style, hit safety, and renderer helpers', () => {
  const BUNDLE_MIRRORS = [
    ['../assets/characters/lotus/monk_lotus_squad_bundle.json', '../exported-assets/new/monk_lotus_squad_bundle.json'],
    ['../assets/characters/lotus/lotus_apex_squad_bundle.json', '../exported-assets/new/lotus_apex_squad_bundle.json'],
    ['../assets/characters/vanguard/vanguard_squad_bundle.json', '../exported-assets/new/vanguard_squad_bundle.json'],
    ['../assets/characters/swarm/swarm_squad_bundle.json', '../exported-assets/new/swarm_squad_bundle.json'],
    ['../assets/buildings/vanguard/vanguard_buildings_bundle.json', '../exported-assets/new/vanguard_buildings_bundle.json'],
    ['../assets/buildings/swarm/swarm_buildings_bundle.json', '../exported-assets/new/swarm_buildings_bundle.json'],
    ['../assets/buildings/lotus/lotus_buildings_bundle.json', '../exported-assets/new/lotus_buildings_bundle.json'],
    ['../assets/maps/arenas_bundle.json', '../exported-assets/new/arenas_bundle.json'],
  ];

  // 1. Standalone reference bundles remain untouched & valid
  for (const [rel, expectedId] of [
    ['../exported-assets/new/monk_channeler_character_bundle.json', 'ai-mxw9p8on'],
    ['../exported-assets/new/worker_monk_character_bundle.json', 'ai-mxutd6jp'],
  ]) {
    const refJson = JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
    assert.equal(refJson.schemaVersion, '1.0', `${rel} schemaVersion`);
    assert.equal(refJson.bundleType, 'character', `${rel} bundleType`);
    assert.equal(refJson.meta?.id, expectedId, `${rel} meta.id`);
    assert.ok(Array.isArray(refJson.parts) && refJson.parts.length >= 5, `${rel} parts`);
  }

  // 2. Byte-for-byte mirror + schema + SVG + style + animation verification across all 8 bundles
  const parsedByType = new Map();
  let buildingCount = 0;
  let mapCount = 0;

  // Lookup helper for direct Flow exports (e.g. monk_lotus_squad_bundle.json) that omit meta.typeId
  const flowIdToTypeId = new Map();
  for (const [k, meta] of Object.entries(CHARACTER_BUNDLES)) {
    if (meta.characterId) flowIdToTypeId.set(meta.characterId, k);
  }

  for (const [liveRel, exportRel] of BUNDLE_MIRRORS) {
    const liveBuf = readFileSync(new URL(liveRel, import.meta.url));
    const exportBuf = readFileSync(new URL(exportRel, import.meta.url));
    assert.equal(Buffer.compare(liveBuf, exportBuf), 0, `Byte-for-byte mismatch between ${liveRel} and ${exportRel}`);

    const bundle = JSON.parse(liveBuf.toString('utf8'));
    assert.equal(bundle.schemaVersion, '1.0', `${liveRel} schemaVersion`);
    assert.equal(bundle.bundleType, 'squad', `${liveRel} bundleType`);
    assert.ok(Array.isArray(bundle.characters), `${liveRel} characters array`);
    assert.equal(bundle.unitCount, bundle.characters.length, `${liveRel} unitCount === characters.length`);

    const isDirectFlowExport =
      liveRel.endsWith('monk_lotus_squad_bundle.json') ||
      liveRel.endsWith('swarm_squad_bundle.json');

    for (const entry of bundle.characters) {
      const typeId = entry?.meta?.typeId || flowIdToTypeId.get(entry?.meta?.id);
      assert.ok(typeof typeId === 'string' && typeId.length > 0, `${liveRel} entry missing resolvable typeId`);
      assert.ok(entry.meta?.id && entry.meta?.name && entry.meta?.coordinateSpace, `${typeId} missing meta fields`);
      assert.ok(Array.isArray(entry.parts) && entry.parts.length > 0, `${typeId} must have non-empty parts`);
      validateBalancedSvg(entry.assets?.staticSvg, `${typeId}.assets.staticSvg`, { requireRootSvg: true });

      const cat = entry.meta.category;
      const isBuilding = cat === 'building';
      const isMap = cat === 'map';
      const isChar = !isBuilding && !isMap;

      if (isBuilding) buildingCount += 1;
      else if (isMap) mapCount += 1;

      if (!isDirectFlowExport) {
        assert.equal(entry.visuals?.palette?.teamAccent, '#38bdf8', `${typeId} teamAccent must be #38bdf8`);
        assert.ok(
          !/^(#000000|#000|#111111|#111|black)$/i.test(String(entry.visuals?.palette?.ink || '')),
          `${typeId} palette.ink must not be #000000/#111111/black`
        );
        assert.equal(/\bstroke=["'](?:#000000|#000|#111111|#111|black)["']/i.test(entry.assets.staticSvg), false, `${typeId} staticSvg has forbidden black stroke`);

        if (isChar) {
          assert.ok(
            entry.visuals.strokeWidth >= 0.45 && entry.visuals.strokeWidth <= 0.85,
            `${typeId} visuals.strokeWidth (${entry.visuals.strokeWidth}) must be in [0.45, 0.85]`
          );
        }
      }

      for (const part of entry.parts) {
        validateBalancedSvg(part.svgMarkup, `${typeId}.parts[${part.id}].svgMarkup`);
        validateBalancedSvg(part.standaloneSvg, `${typeId}.parts[${part.id}].standaloneSvg`, { requireRootSvg: true });

        if (!isDirectFlowExport) {
          assert.equal(
            /\bstroke=["'](?:#000000|#000|#111111|#111|black)["']/i.test(part.svgMarkup),
            false,
            `${typeId}.parts[${part.id}] uses forbidden black/#000000/#111111 stroke`
          );

          if (isChar) {
            const tags = [...part.svgMarkup.matchAll(/<([a-zA-Z0-9:-]+)\b[^>]*>/g)];
            let primaryChecked = false;
            for (const tag of tags) {
              const swM = tag[0].match(/\bstroke-width=["']([^"']+)["']/i);
              if (!swM) continue;
              const sw = Number(swM[1]);
              const fillM = tag[0].match(/\bfill=["']([^"']+)["']/i);
              const isTrim = fillM && fillM[1].toLowerCase() === 'none';
              if (isTrim) {
                assert.ok(sw <= 1.45, `${typeId}.parts[${part.id}] fill="none" trim stroke-width ${sw} > 1.45`);
              } else if (!primaryChecked) {
                primaryChecked = true;
                assert.ok(sw >= 0.45 && sw <= 0.85, `${typeId}.parts[${part.id}] primary stroke-width ${sw} not in [0.45, 0.85]`);
              }
            }
          }
        }
      }

      // Required animations & animatedSvg validation
      assert.ok(Array.isArray(entry.animations), `${typeId} animations array`);
      const animById = new Map(entry.animations.map((a) => [a.id, a]));
      const reqAnims = isChar ? ['idle', 'walk', 'attack', 'hit'] : ['idle'];
      for (const animId of reqAnims) {
        const anim = animById.get(animId);
        assert.ok(anim, `${typeId} missing required animation "${animId}"`);
        assert.ok(Array.isArray(anim.keyframes) && anim.keyframes.length >= 2, `${typeId}.${animId} must have >= 2 keyframes`);
        validateBalancedSvg(anim.animatedSvg, `${typeId}.${animId}.animatedSvg`, { requireRootSvg: true });
      }

      // Hit animation safety rules on non-Flow-export characters
      if (isChar && !isDirectFlowExport) {
        const hitAnim = animById.get('hit');
        for (const kf of hitAnim.keyframes) {
          assert.ok(kf.time >= 0 && kf.time <= 100, `${typeId}.hit keyframe time out of [0,100]`);
          for (const [targetKey, st] of Object.entries(kf.partStates || {})) {
            assert.ok(
              Math.abs(Number(st?.rotate) || 0) < 90,
              `${typeId}.hit ${targetKey} has forbidden spin rotate=${st?.rotate}`
            );
            const isFoot = /foot|\blf$|\brf$/i.test(targetKey);
            if (isFoot) {
              assert.ok((Number(st?.dy) || 0) > -3, `${typeId}.hit foot ${targetKey} has forbidden jump dy=${st?.dy}`);
            }
          }
        }
      }

      // Rotating turret contract
      if (
        typeId === 'turret' ||
        typeId === 'spore' ||
        typeId === 'obelisk' ||
        typeId === 'flak' ||
        typeId === 'skyspore' ||
        typeId === 'skyobelisk'
      ) {
        const turretParts = entry.parts.filter((p) => p.rigSlot === 'turret');
        assert.ok(turretParts.length >= 1, `${typeId} must have a rigSlot === "turret" part`);
        const idleKfList = animById.get('idle')?.keyframes || [];
        for (const kf of idleKfList) {
          const states = kf.partStates || {};
          assert.equal(Boolean(states['slot:turret']), false, `${typeId}.idle must not animate slot:turret`);
          for (const tp of turretParts) {
            assert.equal(Boolean(states[tp.id]), false, `${typeId}.idle must not animate turret part ${tp.id}`);
          }
        }
      }

      if (!parsedByType.has(typeId) || isDirectFlowExport) {
        parsedByType.set(typeId, entry);
      }
    }
  }

  assert.equal(buildingCount, 29, 'Expected 29 building bundle entries');
  assert.equal(mapCount, 3, 'Expected 3 map bundle entries');

  // 3. Full roster & map coverage against src/data/factions.js & src/data/maps.js + registry wiring
  const expectedUnitKeys = [];
  for (const faction of Object.values(FACTIONS)) {
    for (const unitId of Object.keys(faction.units)) {
      expectedUnitKeys.push(unitId);
    }
  }
  expectedUnitKeys.push('mule', 'scv_crystal', 'scv_gas', 'mule_crystal', 'mule_gas', 'drone_crystal', 'drone_gas', 'initiate_crystal', 'initiate_gas', 'tank_sieged', 'roach_burrowed');
  assert.equal(expectedUnitKeys.length, 29);

  for (const uKey of expectedUnitKeys) {
    assert.ok(CHARACTER_BUNDLES[uKey], `CHARACTER_BUNDLES missing "${uKey}"`);
    assert.ok(parsedByType.has(uKey), `Squad bundles missing unit "${uKey}"`);
    const meta = CHARACTER_BUNDLES[uKey];
    const raw = JSON.parse(readFileSync(new URL(`..${meta.src}`, import.meta.url), 'utf8'));
    const extracted = extractCharacterFromBundle(raw, meta);
    const parsed = parseCharacterBundle(extracted, { frameSize: meta.frameSize });
    assert.equal(parsed.coreBodySize, 24, `${uKey} parsed coreBodySize should be 24`);
    if (meta.src !== '/assets/characters/lotus/monk_lotus_squad_bundle.json') {
      assert.ok(
        parsed.parts.some((p) => replaceSvgColor(p.svg, '#38bdf8', '#fb7185') !== p.svg),
        `${uKey} replaceSvgColor(#38bdf8 -> #fb7185) must produce changed Enemy SVG`
      );
    }
  }

  const expectedBuildingKeys = [];
  for (const faction of Object.values(FACTIONS)) {
    for (const bId of Object.keys(faction.buildings)) {
      expectedBuildingKeys.push(bId);
    }
  }
  expectedBuildingKeys.push('depot_lowered');
  assert.equal(expectedBuildingKeys.length, 29);

  for (const bKey of expectedBuildingKeys) {
    assert.ok(BUILDING_BUNDLES[bKey], `BUILDING_BUNDLES missing "${bKey}"`);
    assert.ok(parsedByType.has(bKey), `Building bundles missing "${bKey}"`);
    const meta = BUILDING_BUNDLES[bKey];
    const raw = JSON.parse(readFileSync(new URL(`..${meta.src}`, import.meta.url), 'utf8'));
    const extracted = extractCharacterFromBundle(raw, meta);
    const parsed = parseCharacterBundle(extracted, { frameSize: meta.frameSize });
    const expectedCore = extracted.meta.tileW === 3 ? 60 : 40;
    assert.equal(parsed.coreBodySize, expectedCore, `${bKey} parsed coreBodySize should be ${expectedCore}`);
    assert.ok(
      parsed.parts.some((p) => replaceSvgColor(p.svg, '#38bdf8', '#fb7185') !== p.svg),
      `${bKey} replaceSvgColor(#38bdf8 -> #fb7185) must produce changed Enemy SVG`
    );
  }

  for (const mapId of Object.keys(MAPS)) {
    assert.ok(MAP_BUNDLES[mapId], `MAP_BUNDLES missing "${mapId}"`);
    assert.ok(parsedByType.has(mapId), `arenas_bundle.json missing map "${mapId}"`);
    const meta = MAP_BUNDLES[mapId];
    const raw = JSON.parse(readFileSync(new URL(`..${meta.src}`, import.meta.url), 'utf8'));
    const extracted = extractCharacterFromBundle(raw, meta);
    assert.equal(extracted.meta.coordinateSpace.viewBox, '0 0 540 960');
  }

  // 4. CharacterBundleRenderer helpers: resolveUnitBundleKey, resolveBuildingBundleKey, medic heal loop, parseCharacterBundle fallback
  assert.equal(resolveUnitBundleKey(null), null);
  assert.equal(resolveUnitBundleKey({ typeId: 'scv', cargoAmount: 0 }), 'scv');
  assert.equal(resolveUnitBundleKey({ typeId: 'scv', cargoAmount: 8, cargoKind: 'mineral' }), 'scv_crystal');
  assert.equal(resolveUnitBundleKey({ typeId: 'scv', carryAmount: 6, cargoKind: 'gas' }), 'scv_gas');
  assert.equal(resolveUnitBundleKey({ typeId: 'drone', carryingAmount: 5 }), 'drone_crystal');
  assert.equal(resolveUnitBundleKey({ typeId: 'drone', carryingResource: true, cargoKind: 'gas' }), 'drone_gas');
  assert.equal(resolveUnitBundleKey({ typeId: 'mule', cargoAmount: 0 }), 'mule');
  assert.equal(resolveUnitBundleKey({ typeId: 'scv', isMule: true, cargoAmount: 10, cargoKind: 'mineral' }), 'mule_crystal');
  assert.equal(resolveUnitBundleKey({ typeId: 'scv', isMule: true, cargoAmount: 10, cargoKind: 'gas' }), 'mule_gas');
  assert.equal(resolveUnitBundleKey({ typeId: 'tank', isSieged: false }), 'tank');
  assert.equal(resolveUnitBundleKey({ typeId: 'tank', isSieged: true }), 'tank_sieged');
  assert.equal(resolveUnitBundleKey({ typeId: 'roach', isBurrowed: false }), 'roach');
  assert.equal(resolveUnitBundleKey({ typeId: 'roach', isBurrowed: true }), 'roach_burrowed');

  assert.equal(resolveBuildingBundleKey(null), null);
  assert.equal(resolveBuildingBundleKey({ typeId: 'depot', isLowered: false }), 'depot');
  assert.equal(resolveBuildingBundleKey({ typeId: 'depot', isLowered: true }), 'depot_lowered');
  assert.equal(resolveBuildingBundleKey({ typeId: 'turret' }), 'turret');

  // Fallback coreBodySize to viewBox.w when omitted
  const fallbackParsed = parseCharacterBundle({
    meta: { id: 'fb', coordinateSpace: { viewBox: '-6 -6 52 52' } },
    parts: [],
    animations: [],
  });
  assert.equal(fallbackParsed.coreBodySize, 52);

  // Medic heal loops `attack` animation cleanly
  const medicRaw = extractCharacterFromBundle(
    JSON.parse(readFileSync(new URL('../assets/characters/vanguard/vanguard_squad_bundle.json', import.meta.url), 'utf8')),
    CHARACTER_BUNDLES.medic
  );
  const medicParsed = parseCharacterBundle(medicRaw, { frameSize: 80 });
  const medicTracker = new CharacterAnimStateTracker();
  medicTracker.beginFrame();
  const healSample1 = medicTracker.sample(
    { id: 'u_med', typeId: 'medic', x: 100, y: 100, vx: 0, vy: 0, hp: 60, healTargetId: 'u_mar', lastAttackAt: -999, lastDamagedAt: -999 },
    medicParsed.animations,
    1.0,
    0.05
  );
  assert.equal(healSample1.anim.id, 'attack');
  const healSample2 = medicTracker.sample(
    { id: 'u_med', typeId: 'medic', x: 100, y: 100, vx: 0, vy: 0, hp: 60, healingTargetId: 'u_mar', lastAttackAt: -999, lastDamagedAt: -999 },
    medicParsed.animations,
    1.0 + medicParsed.animations.attack.duration + 0.1,
    0.05
  );
  assert.equal(healSample2.anim.id, 'attack');
  medicTracker.endFrame();
});

test('Depth shading, exterior silhouette shadows, and map cast shadows: peek is non-mutating, unit/building shadow passes draw layered depth, and map SVGs inject pure-vector shadow groups', () => {
  const mkCtx = () => {
    const calls = { drawImage: [], ellipse: 0, fill: 0, alphas: [], translates: [], scales: [], rotates: [] };
    return {
      calls,
      ctx: {
        save() {},
        restore() {},
        translate(x, y) { calls.translates.push([x, y]); },
        scale(sx, sy) { calls.scales.push([sx, sy]); },
        rotate(a) { calls.rotates.push(a); },
        beginPath() {},
        ellipse() { calls.ellipse += 1; },
        fill() { calls.fill += 1; },
        drawImage(...args) { calls.drawImage.push(args); calls.alphas.push(this.globalAlpha); },
        globalAlpha: 1,
        fillStyle: '',
        imageSmoothingEnabled: true,
      },
    };
  };

  // 1. CharacterAnimStateTracker.peek() does not mutate walkPhase or consume lastAttackAt
  const anims = {
    idle: { id: 'idle', row: 0, duration: 1.0, loop: true },
    walk: { id: 'walk', row: 1, duration: 0.5, loop: true },
    attack: { id: 'attack', row: 2, duration: 0.4, loop: false },
  };
  const tracker = new CharacterAnimStateTracker();
  tracker.beginFrame();
  const uMove = { id: 'u_p', typeId: 'channeler', x: 10, y: 10, vx: 40, vy: 0, hp: 50, lastAttackAt: -999, lastDamagedAt: -999 };
  const s1 = tracker.sample(uMove, anims, 1.0, 0.05);
  assert.equal(s1.anim.id, 'walk');
  const savedPhase = tracker._states.get('u_p').walkPhase;
  const peeked = tracker.peek({ ...uMove, lastAttackAt: 2.0 }, anims, 1.05);
  assert.equal(peeked.anim.id, 'walk');
  assert.equal(tracker._states.get('u_p').walkPhase, savedPhase, 'peek must not advance walkPhase');
  assert.equal(tracker._states.get('u_p').lastAttackAt, -999, 'peek must not consume lastAttackAt');
  const s2 = tracker.sample({ ...uMove, lastAttackAt: 2.0 }, anims, 1.05, 0.05);
  assert.equal(s2.anim.id, 'attack', 'subsequent sample must still trigger attack');

  // 2. CharacterBundleManager.drawUnitShadow() draws contact ellipse + cast silhouette (ground) and aerial silhouette (flying)
  const mgr = new CharacterBundleManager({});
  const mockUnitAtlas = {
    canvas: { width: 800, height: 320 },
    shadowCanvas: { width: 400, height: 160 },
    shadowFrameSize: 40,
    frameSize: 80,
    framesPerAnim: 10,
    animations: anims,
    viewBox: { x: -6, y: -6, w: 36, h: 36 },
    center: { x: 12, y: 12 },
    anchorRatioX: 0.5,
    anchorRatioY: 0.5,
    rotationOffset: Math.PI / 2,
  };
  mgr.registerBakedAtlas('channeler', mockUnitAtlas, { worldSize: 56 });

  const groundDraw = mkCtx();
  assert.equal(mgr.drawUnitShadow(groundDraw.ctx, { id: 'u_p', typeId: 'channeler', radius: 10 }, 0, 1.05, false), true);
  assert.equal(groundDraw.calls.ellipse, 1, 'Ground unit shadow should include contact AO ellipse');
  assert.equal(groundDraw.calls.drawImage.length, 1, 'Ground unit shadow should draw silhouette cast shadow');

  const flyDraw = mkCtx();
  assert.equal(mgr.drawUnitShadow(flyDraw.ctx, { id: 'u_f', typeId: 'channeler', radius: 12 }, 0, 1.05, true), true);
  assert.equal(flyDraw.calls.ellipse, 0, 'Flying unit shadow should project silhouette without foot ellipse');
  assert.equal(flyDraw.calls.drawImage.length, 1, 'Flying unit shadow should draw projected aerial silhouette');

  // 3. BuildingBundleManager.drawBuildingShadow(): AO + cast + turret shadow, and lowered depot recessed AO
  const bMgr = new BuildingBundleManager({});
  const mockBldgAtlas = {
    canvas: { width: 576, height: 96 },
    shadowCanvas: { width: 288, height: 48 },
    shadowFrameSize: 48,
    frameSize: 96,
    framesPerAnim: 6,
    animations: { idle: { id: 'idle', row: 0, duration: 1.0, loop: true } },
    viewBox: { x: -6, y: -6, w: 52, h: 52 },
    coreBodySize: 40,
    paddedCanvasSize: 52,
    center: { x: 20, y: 20 },
    anchorRatioX: 0.5,
    anchorRatioY: 0.5,
    rotationOffset: Math.PI / 2,
  };
  bMgr.registerBakedBuilding('turret', {
    atlas: mockBldgAtlas,
    turretShadowCanvas: { width: 48, height: 48 },
  });
  bMgr.registerBakedBuilding('depot_lowered', { atlas: mockBldgAtlas });

  const turretDraw = mkCtx();
  assert.equal(
    bMgr.drawBuildingShadow(turretDraw.ctx, { id: 'b_1', typeId: 'turret' }, { cx: 100, cy: 100, w: 40, h: 40 }, 0.3, 1.0),
    true
  );
  assert.equal(turretDraw.calls.drawImage.length, 3, 'Turret building should draw AO + base cast + turret cast shadows');

  const loweredDraw = mkCtx();
  assert.equal(
    bMgr.drawBuildingShadow(loweredDraw.ctx, { id: 'b_2', typeId: 'depot', isLowered: true }, { cx: 100, cy: 100, w: 40, h: 40 }, 0, 1.0),
    true
  );
  assert.equal(loweredDraw.calls.drawImage.length, 1, 'Lowered depot should draw recessed contact AO shadow only');

  // 4. MapBundleManager.buildMapSvg() injects pure-vector directional shadows for plateau, bridges, and obstacles
  const mapMgr = new MapBundleManager({ registry: {} });
  const arenasRaw = JSON.parse(readFileSync(new URL('../assets/maps/arenas_bundle.json', import.meta.url), 'utf8'));
  for (const mapEntry of arenasRaw.characters) {
    const svg = mapMgr.buildMapSvg(mapEntry, { width: 540, height: 960, scale: 1 });
    assert.ok(svg.includes('<g transform="translate(0 4)" opacity="0.18">'), `${mapEntry.meta.id} missing plateau lip shadow`);
    assert.ok(svg.includes('<g transform="translate(3 6)" opacity="0.34">'), `${mapEntry.meta.id} missing bridge cast shadow`);
    assert.ok(svg.includes('<g transform="translate(4 6)" opacity="0.32">'), `${mapEntry.meta.id} missing obstacle cast shadow`);
    assert.ok(!/<filter\b/i.test(svg), `${mapEntry.meta.id} must not use SVG <filter>`);
    assert.ok(!/<image\b/i.test(svg), `${mapEntry.meta.id} must not embed raster <image>`);
  }
});

test('Startup lobby mode: first visit opens Tutorial, returning visit opens 1v1 if >1 online else Bots', () => {
  assert.equal(resolveInitialLobbyMode({ isFirstVisit: true, onlineCount: 1 }), 'tutorial');
  assert.equal(resolveInitialLobbyMode({ isFirstVisit: true, onlineCount: 5 }), 'tutorial');
  assert.equal(resolveInitialLobbyMode({ isFirstVisit: false, onlineCount: 2 }), 'mp');
  assert.equal(resolveInitialLobbyMode({ isFirstVisit: false, onlineCount: 10 }), 'mp');
  assert.equal(resolveInitialLobbyMode({ isFirstVisit: false, onlineCount: 1 }), 'ai');
  assert.equal(resolveInitialLobbyMode({ isFirstVisit: false, onlineCount: 0 }), 'ai');
});

test('Asset preloading pipeline: faction bundle key maps cover all rosters and ArenaRenderer prepares startup & match assets with progress', async () => {
  const allUnitKeys = new Set([
    ...getFactionUnitBundleKeys('vanguard'),
    ...getFactionUnitBundleKeys('swarm'),
    ...getFactionUnitBundleKeys('lotus'),
  ]);
  const allBuildingKeys = new Set([
    ...getFactionBuildingBundleKeys('vanguard'),
    ...getFactionBuildingBundleKeys('swarm'),
    ...getFactionBuildingBundleKeys('lotus'),
  ]);

  assert.equal(allUnitKeys.size, Object.keys(CHARACTER_BUNDLES).length, 'Faction unit bundle keys must cover every character bundle');
  assert.equal(allBuildingKeys.size, Object.keys(BUILDING_BUNDLES).length, 'Faction building bundle keys must cover every building bundle');
  assert.deepEqual(getFactionUnitBundleKeys('constructor'), [], 'Prototype keys must return empty unit key list');
  assert.deepEqual(getFactionBuildingBundleKeys('__proto__'), [], 'Prototype keys must return empty building key list');

  const fakeCtx = {
    save() {},
    restore() {},
    setTransform() {},
    translate() {},
    scale() {},
    rotate() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    arc() {},
    ellipse() {},
    fill() {},
    stroke() {},
    fillRect() {},
    strokeRect() {},
    rect() {},
    clip() {},
    clearRect() {},
    setLineDash() {},
    drawImage() {},
    fillText() {},
    createLinearGradient() {
      return { addColorStop() {} };
    },
    createRadialGradient() {
      return { addColorStop() {} };
    },
    imageSmoothingEnabled: true,
    lineJoin: 'round',
    lineCap: 'round',
  };
  const renderer = new ArenaRenderer({ getContext: () => fakeCtx });
  renderer._createOffscreenCanvas = (w, h) => ({
    width: w,
    height: h,
    getContext: () => fakeCtx,
  });

  const startupUpdates = [];
  await renderer.prepareStartupAssets({
    onProgress: (pct, label) => startupUpdates.push({ pct, label }),
  });
  assert.ok(startupUpdates.length >= 2, 'prepareStartupAssets must report progress');
  assert.equal(startupUpdates[startupUpdates.length - 1].pct, 100);

  const matchUpdates = [];
  await renderer.prepareMatchAssets({
    factions: ['vanguard', 'swarm'],
    mapId: 'volcano_basin',
    viewerTeam: 0,
    bothViews: true,
    onProgress: (pct, label) => matchUpdates.push({ pct, label }),
  });
  assert.ok(matchUpdates.length >= 2, 'prepareMatchAssets must report progress');
  assert.equal(matchUpdates[matchUpdates.length - 1].pct, 100);
  assert.ok(renderer._terrainCache.has('volcano_basin_0'), 'prepareMatchAssets must pre-warm Team 0 terrain cache');
  assert.ok(renderer._terrainCache.has('volcano_basin_1'), 'prepareMatchAssets with bothViews must pre-warm Team 1 terrain cache');
  assert.equal(
    renderer.isMatchReady({ factions: ['vanguard', 'swarm'], mapId: 'volcano_basin', viewerTeam: 0, bothViews: true }),
    true
  );

  // Verify Clash Royale map continuation backdrop renders cleanly across all 3 maps on wide viewports
  renderer.cssWidth = 900;
  renderer.cssHeight = 960;
  renderer.scale = 1;
  renderer.offsetX = 180;
  renderer.offsetY = 0;
  for (const mapId of ['twin_bridges', 'volcano_basin', 'astro_deck']) {
    const mapObj = getMap(mapId);
    assert.doesNotThrow(
      () => renderer._drawAmbientBackdrop(fakeCtx, mapObj, 1.5),
      `_drawAmbientBackdrop must render without errors on ${mapId}`
    );
  }

  // Verify Team 1 (Enemy) keeps map artwork upright (no negative-Y scale flip) while mirroring gameplay Y
  const scaleCalls = [];
  const origScale = fakeCtx.scale;
  fakeCtx.scale = (sx, sy) => {
    scaleCalls.push([sx, sy]);
    return origScale.call(fakeCtx, sx, sy);
  };
  renderer._mapBundles.getReadyCanvas = () => ({ width: 540, height: 960 });
  renderer._terrainCache.delete('twin_bridges_1');
  renderer._getTerrainCanvas(getMap('twin_bridges'), 1);
  assert.equal(
    scaleCalls.some(([, sy]) => sy < 0),
    false,
    'Team 1 terrain canvas must not vertically flip symmetrical map artwork'
  );
  assert.equal(
    renderer._mapY(100, 1),
    860,
    'Team 1 gameplay Y coordinates must still mirror so Team 1 plays from the bottom'
  );
});

test('Unit tap selection while army selected: clicking a friendly unit selects only that unit (and double-tap isolates type)', () => {
  const gw = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  const m1 = gw._createUnitEntity(0, 'marine', 200, 620);
  const m2 = gw._createUnitEntity(0, 'marine', 250, 620);
  const tank = gw._createUnitEntity(0, 'tank', 310, 620);
  gw.fog.update(gw);
  const snap = gw.serializeForTeam(0);

  let selectedIds = new Set([m1.id, m2.id, tank.id]);
  let armyTapCalled = false;
  let isolatedType = null;

  const input = new InputController(
    {},
    { screenToWorld: (cx, cy) => ({ wx: cx, wy: cy }) },
    {
      getViewerTeam: () => 0,
      getUiState: () => ({
        activeTab: 'army',
        hasSelectedArmy: selectedIds.size > 0,
        selectedUnitIds: selectedIds,
      }),
      getSnapshot: () => snap,
      onLassoSelect: (ids) => {
        selectedIds = new Set(ids);
      },
      onSelectUnitTypeOnly: (typeId) => {
        isolatedType = typeId;
      },
      onArmyMapTap: () => {
        armyTapCalled = true;
      },
    }
  );

  // Single click on tank while m1, m2, tank are all selected -> selects ONLY tank, deselects m1 & m2
  input._handlePointerDown({ pointerId: 1, pointerType: 'mouse', clientX: tank.x, clientY: tank.y });
  input._handlePointerUp({ pointerId: 1, pointerType: 'mouse', clientX: tank.x, clientY: tank.y });
  assert.equal(armyTapCalled, false, 'Clicking a friendly unit must select it instead of issuing a move command');
  assert.deepEqual(Array.from(selectedIds), [tank.id], 'Only the clicked friendly unit should remain selected');

  // Single click on m1 -> switches selection to ONLY m1
  input._handlePointerDown({ pointerId: 2, pointerType: 'mouse', clientX: m1.x, clientY: m1.y });
  input._handlePointerUp({ pointerId: 2, pointerType: 'mouse', clientX: m1.x, clientY: m1.y });
  assert.deepEqual(Array.from(selectedIds), [m1.id], 'Clicking another friendly unit should replace selection with it');

  // Immediate second click on m1 (double-tap) -> isolates all units of type 'marine'
  input._handlePointerDown({ pointerId: 3, pointerType: 'mouse', clientX: m1.x, clientY: m1.y });
  input._handlePointerUp({ pointerId: 3, pointerType: 'mouse', clientX: m1.x, clientY: m1.y });
  assert.equal(isolatedType, 'marine', 'Quick double-tap on a friendly unit should isolate its unit type');
});

test('Smart Attack-Move targeting: picks closest visible enemy within range and respects air/ground capability', () => {
  const entities = [
    { id: 'ally_1', team: 0, kind: ENTITY_KINDS.UNIT, x: 260, y: 500, radius: 10, hp: 50 },
    { id: 'enemy_far', team: 1, kind: ENTITY_KINDS.UNIT, x: 350, y: 500, radius: 10, hp: 60 },
    { id: 'enemy_near', team: 1, kind: ENTITY_KINDS.UNIT, x: 295, y: 510, radius: 10, hp: 60 },
    { id: 'enemy_air', team: 1, kind: ENTITY_KINDS.UNIT, isFlying: true, x: 280, y: 500, radius: 10, hp: 100 },
    { id: 'enemy_out', team: 1, kind: ENTITY_KINDS.UNIT, x: 460, y: 500, radius: 10, hp: 60 },
  ];

  // Click at (275, 500) with radius 95:
  // - Ground+Air army picks enemy_air (closest: 5px center dist)
  const hitAny = findClosestVisibleEnemyNear(entities, 0, 275, 500, 95, {
    canHitAir: true,
    canHitGround: true,
  });
  assert.equal(hitAny?.id, 'enemy_air', 'Should pick closest enemy to the click point');

  // - Ground-only army skips air and picks enemy_near (22px center dist vs enemy_far 75px)
  const hitGroundOnly = findClosestVisibleEnemyNear(entities, 0, 275, 500, 95, {
    canHitAir: false,
    canHitGround: true,
  });
  assert.equal(hitGroundOnly?.id, 'enemy_near', 'Ground-only army should pick closest targetable ground enemy');

  // - Click far from all enemies -> returns null (acts as Move to disengage)
  const hitNone = findClosestVisibleEnemyNear(entities, 0, 50, 50, 95, {
    canHitAir: true,
    canHitGround: true,
  });
  assert.equal(hitNone, null, 'Clicks outside smart attack radius must return null so army moves cleanly');
});

test('Landscape / desktop building placement: confirms on canvas when command-deck has display:contents and cancels outside canvas or on mobile deck', () => {
  const prevDoc = globalThis.document;
  try {
    let mockDeckRect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    let mockCancelRect = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    globalThis.document = {
      getElementById(id) {
        if (id === 'command-deck') return { getBoundingClientRect: () => mockDeckRect };
        if (id === 'deck-drag-cancel') return { getBoundingClientRect: () => mockCancelRect };
        return null;
      },
    };

    const canvasRect = { left: 260, top: 0, right: 860, bottom: 720, width: 600, height: 720 };
    const confirmed = [];
    let cancelled = 0;

    const input = new InputController(
      { getBoundingClientRect: () => canvasRect },
      { screenToWorld: (cx, cy) => ({ wx: cx - canvasRect.left, wy: cy - canvasRect.top }) },
      {
        getViewerTeam: () => 0,
        getUiState: () => ({
          activeTab: 'base',
          placementMode: { buildingTypeId: 'depot', tileW: 2, tileH: 2 },
        }),
        onPlaceConfirm: (tx, ty) => confirmed.push({ tx, ty }),
        onCancelMode: () => {
          cancelled += 1;
        },
      }
    );

    // 1. Desktop / landscape dual-panel: #command-deck is display:contents (0x0 rect at top=0) -> tap inside canvas MUST place
    input._handlePointerDown({ pointerId: 1, pointerType: 'touch', clientX: 500, clientY: 500 });
    input._handlePointerUp({ pointerId: 1, pointerType: 'touch', clientX: 500, clientY: 500 });
    assert.equal(confirmed.length, 1, 'Landscape tap inside canvas must confirm building placement');
    assert.deepEqual(confirmed[0], { tx: 11, ty: 24 }, 'Touch placement must center directly on the finger coordinates with zero vertical offset');
    assert.equal(cancelled, 0, 'Zero-sized display:contents command-deck must never cancel placement');

    // 2. Dragged back onto left sidebar (outside canvas) -> MUST cancel cleanly
    input._handlePointerDown({ pointerId: 2, pointerType: 'touch', clientX: 500, clientY: 500 });
    input._handlePointerUp({ pointerId: 2, pointerType: 'touch', clientX: 120, clientY: 400 });
    assert.equal(confirmed.length, 1);
    assert.equal(cancelled, 1, 'Releasing pointer outside canvas bounds must cancel placement');

    // 3. Mobile portrait bottom deck (positive rect at bottom) -> dropping on deck MUST cancel
    mockDeckRect = { left: 0, top: 540, right: 390, bottom: 720, width: 390, height: 180 };
    input._handlePointerDown({ pointerId: 3, pointerType: 'touch', clientX: 400, clientY: 300 });
    input._handlePointerUp({ pointerId: 3, pointerType: 'touch', clientX: 400, clientY: 600 });
    assert.equal(confirmed.length, 1);
    assert.equal(cancelled, 2, 'Dropping onto visible mobile bottom command-deck must cancel placement');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('Buildings under construction allow setting Rally / Warp-In points before completion and apply them when troops spawn', () => {
  // 1. Terran Barracks under construction -> Set Rally -> complete -> train Marine -> marches to preset rally
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  world.teams[0].minerals = 1000;
  world.teams[0].gas = 500;

  const raxSpot = findValidBuildTile(world, 0, 'barracks');
  assert.ok(raxSpot, 'Should find valid tile for Barracks');
  const raxRes = world.buildStructureOnTile(0, 'barracks', raxSpot.tileX, raxSpot.tileY);
  assert.equal(raxRes.ok, true, raxRes.reason);
  const rax = raxRes.building;
  assert.equal(rax.isConstructed, false, 'Newly placed Barracks must start under construction');

  const targetRally = { x: 260, y: 420 };
  const setRes = world.applyPlayerCommand(0, {
    type: 'set_rally',
    buildingId: rax.id,
    x: targetRally.x,
    y: targetRally.y,
  });
  assert.equal(setRes.ok, true, 'Setting rally while under construction must succeed');
  assert.equal(rax.hasCustomRally, true);
  assert.equal(rax.rallyPoint.x, targetRally.x);
  assert.equal(rax.rallyPoint.y, targetRally.y);

  // Snapshot exposes the preset rally point immediately while still constructing
  const snapConstructing = world.serializeForTeam(0);
  const sRax = snapConstructing.entities.find((e) => e.id === rax.id);
  assert.ok(sRax && sRax.isConstructed === false);
  assert.deepEqual(sRax.rallyPoint, targetRally);

  // Finish construction -> rally point must persist untouched
  completeAllBuildings(world);
  assert.equal(rax.isConstructed, true);
  assert.equal(rax.hasCustomRally, true);
  assert.deepEqual(rax.rallyPoint, targetRally);

  // Train Marine -> must spawn with attack-move to the pre-set rally point
  const trainRes = world.applyPlayerCommand(0, {
    type: 'train_unit',
    buildingId: rax.id,
    unitTypeId: 'marine',
  });
  assert.equal(trainRes.ok, true, trainRes.reason);
  const beforeIds = new Set(world.entities.map((e) => e.id));
  let spawnedMarine = null;
  for (let i = 0; i < 120; i++) {
    world.update(0.1);
    spawnedMarine = world.entities.find(
      (e) => !beforeIds.has(e.id) && e.team === 0 && e.typeId === 'marine'
    );
    if (spawnedMarine) break;
  }
  assert.ok(spawnedMarine, 'Marine should spawn after Barracks finishes');
  assert.equal(spawnedMarine.order, ORDER_TYPES.ATTACK_MOVE);
  assert.deepEqual(spawnedMarine.moveTarget, targetRally);

  // 2. Lotus Sanctum under construction -> Set Warp inside Shrine aura -> complete -> train Acolyte -> warps to preset point
  const lotusWorld = new GameWorld({
    team0Faction: 'lotus',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  lotusWorld.teams[0].minerals = 1200;
  lotusWorld.teams[0].gas = 500;

  const shrineSpot = findValidBuildTile(lotusWorld, 0, 'shrine');
  assert.ok(shrineSpot);
  const shrineRes = lotusWorld.buildStructureOnTile(0, 'shrine', shrineSpot.tileX, shrineSpot.tileY);
  assert.equal(shrineRes.ok, true, shrineRes.reason);
  completeAllBuildings(lotusWorld);

  const sanctumSpot = findValidBuildTile(lotusWorld, 0, 'sanctum');
  assert.ok(sanctumSpot);
  const sanctumRes = lotusWorld.buildStructureOnTile(0, 'sanctum', sanctumSpot.tileX, sanctumSpot.tileY);
  assert.equal(sanctumRes.ok, true, sanctumRes.reason);
  const sanctum = sanctumRes.building;
  assert.equal(sanctum.isConstructed, false, 'Lotus Sanctum starts under construction');

  // Part 5 tutorial lotus_set_warp should guide SET WARP while Sanctum is still under construction
  const tut = new TutorialController(lotusWorld, 'lotus', 'part5_lotus');
  assert.equal(tut.update(lotusWorld).state.stepId, 'lotus_set_warp');
  const uiTargetWhileBuilding = tut.update(lotusWorld, {
    activeTab: 'base',
    baseSubMode: 'building',
    selectedBuildingId: sanctum.id,
    settingRally: false,
  }).state.uiTarget;
  assert.equal(
    uiTargetWhileBuilding?.selector,
    '[data-action="set-rally"]',
    'Tutorial should highlight SET WARP immediately even while Sanctum is constructing'
  );

  const warpPt = { x: shrineRes.building.x + 25, y: shrineRes.building.y - 35 };
  const warpSetRes = lotusWorld.applyPlayerCommand(0, {
    type: 'set_rally',
    buildingId: sanctum.id,
    x: warpPt.x,
    y: warpPt.y,
  });
  assert.equal(warpSetRes.ok, true, 'Setting Lotus Warp-In point during construction must succeed');
  assert.equal(sanctum.hasCustomRally, true);
  assert.deepEqual(sanctum.rallyPoint, warpPt);
  assert.equal(
    tut.update(lotusWorld).state.stepId,
    'lotus_sanctum_monks',
    'Tutorial lotus_set_warp completes immediately when warp point is set during construction'
  );

  // Complete Sanctum construction and train an Acolyte -> warps directly at preset warpPt
  completeAllBuildings(lotusWorld);
  const trainAcolyte = lotusWorld.applyPlayerCommand(0, {
    type: 'train_unit',
    buildingId: sanctum.id,
    unitTypeId: 'acolyte',
  });
  assert.equal(trainAcolyte.ok, true, trainAcolyte.reason);
  const beforeLotusIds = new Set(lotusWorld.entities.map((e) => e.id));
  for (let i = 0; i < 120; i++) lotusWorld.update(0.1);
  const warpedAcolyte = lotusWorld.entities.find(
    (e) => !beforeLotusIds.has(e.id) && e.team === 0 && e.typeId === 'acolyte'
  );
  assert.ok(warpedAcolyte, 'Acolyte should spawn from completed Sanctum');
  assert.ok(
    Math.hypot(warpedAcolyte.x - warpPt.x, warpedAcolyte.y - warpPt.y) <= 45,
    `Acolyte should warp directly near preset warp point (got ${warpedAcolyte.x},${warpedAcolyte.y} vs ${warpPt.x},${warpPt.y})`
  );
});

test('Call-for-Help (Shouting): attacked units and buildings alert nearby idle defenders without overriding player orders or leaking Fog of War', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  world.teams[0].minerals = 1000;

  // 1. Frontline Marine attacked -> backline idle Marine (outside own sightRange of attacker, inside shout radius) joins fight
  const frontMarine = world._createUnitEntity(0, 'marine', 270, 500);
  const backIdleMarine = world._createUnitEntity(0, 'marine', 270, 620); // 120px behind frontMarine, 210px from attacker (>145 sightRange)
  const farIdleMarine = world._createUnitEntity(0, 'marine', 270, 740); // 240px behind frontMarine (>175 shout radius)
  const holdMarine = world._createUnitEntity(0, 'marine', 250, 540);
  holdMarine.order = ORDER_TYPES.HOLD;
  const retreatingMarine = world._createUnitEntity(0, 'marine', 290, 540);
  retreatingMarine.order = ORDER_TYPES.MOVE;
  retreatingMarine.targetX = 290;
  retreatingMarine.targetY = 760;
  retreatingMarine.moveTarget = { x: 290, y: 760 };
  retreatingMarine.wantsMove = true;
  const nearbyScv = world._createUnitEntity(0, 'scv', 240, 520);
  nearbyScv.order = ORDER_TYPES.IDLE;
  const backIdleMedic = world._createUnitEntity(0, 'medic', 270, 655); // 155px behind frontMarine (>140 sightRange, <=175 shout radius)

  const enemyHydra = world._createUnitEntity(1, 'hydralisk', 270, 410); // 90px above frontMarine (visible to frontMarine, 210px from backIdleMarine)
  enemyHydra.order = ORDER_TYPES.HOLD;
  world.fog.update(world);

  // Trigger a single attack tick from enemyHydra onto frontMarine
  world.combat._fireAttack(world, enemyHydra, world.combat.getEffectiveAttack(world, enemyHydra), frontMarine);

  assert.equal(
    backIdleMarine.order,
    ORDER_TYPES.ATTACK_MOVE,
    'Backline idle defender within shout radius must join the fight'
  );
  assert.equal(backIdleMarine.targetX, enemyHydra.x);
  assert.equal(backIdleMarine.targetY, enemyHydra.y);
  assert.equal(
    backIdleMedic.order,
    ORDER_TYPES.ATTACK_MOVE,
    'Backline idle Medic within shout radius must rally toward the injured biological ally'
  );
  assert.equal(backIdleMedic.targetX, frontMarine.x);
  assert.equal(backIdleMedic.targetY, frontMarine.y);
  assert.equal(
    farIdleMarine.order,
    ORDER_TYPES.IDLE,
    'Distant idle unit outside shout radius must not be pulled across the map'
  );
  assert.equal(holdMarine.order, ORDER_TYPES.HOLD, 'HOLD order must never be overridden by shout');
  assert.equal(retreatingMarine.order, ORDER_TYPES.MOVE, 'MOVE/retreat order must never be overridden by shout');
  assert.equal(nearbyScv.order, ORDER_TYPES.IDLE, 'Workers must not be pulled into combat by shout');

  // 2. Building under attack shouts for nearby idle defenders
  const raxSpot = findValidBuildTile(world, 0, 'barracks');
  const raxRes = world.buildStructureOnTile(0, 'barracks', raxSpot.tileX, raxSpot.tileY);
  assert.equal(raxRes.ok, true);
  completeAllBuildings(world);
  const rax = raxRes.building;

  const baseDefender = world._createUnitEntity(0, 'marine', rax.x, Math.min(930, rax.y + 150));
  const raider = world._createUnitEntity(1, 'roach', rax.x, Math.max(30, rax.y - 45));
  raider.order = ORDER_TYPES.HOLD;
  world.fog.update(world);

  world.combat._fireAttack(world, raider, world.combat.getEffectiveAttack(world, raider), rax);
  assert.equal(
    baseDefender.order,
    ORDER_TYPES.ATTACK_MOVE,
    'Idle defender near an attacked building must rally to defend it'
  );

  // 3. Ground-only defenders do not chase pure-air attackers they cannot hit
  const groundVictim = world._createUnitEntity(0, 'marine', 120, 480);
  const buglingAlly = world._createUnitEntity(0, 'marine', 120, 560);
  // Swap faction/unit to test ground-only melee (bugling) vs flying mutalisk
  const airWorld = new GameWorld({
    team0Faction: 'swarm',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
  });
  const droneVictim = airWorld._createUnitEntity(0, 'drone', 270, 500);
  const idleBugling = airWorld._createUnitEntity(0, 'bugling', 270, 580);
  const idleHydra = airWorld._createUnitEntity(0, 'hydralisk', 290, 580);
  const enemyWraith = airWorld._createUnitEntity(1, 'wraith', 270, 420);
  airWorld.fog.update(airWorld);
  airWorld.combat._fireAttack(airWorld, enemyWraith, airWorld.combat.getEffectiveAttack(airWorld, enemyWraith), droneVictim);
  assert.equal(idleBugling.order, ORDER_TYPES.IDLE, 'Ground-only Bugling must not rally against a flying Wraith it cannot hit');
  assert.equal(idleHydra.order, ORDER_TYPES.ATTACK_MOVE, 'Anti-air Hydralisk must respond to the shout against Wraith');

  // 4. Fog-of-War fairness: attacker hidden in Fog never leaks its true coordinates
  const fogWorld = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
  });
  const victimTank = fogWorld._createUnitEntity(0, 'marine', 270, 500);
  const allyMarine = fogWorld._createUnitEntity(0, 'marine', 270, 610);
  const hiddenSiegeTank = fogWorld._createUnitEntity(1, 'tank', 270, 260); // 240px away -> outside team 0 sight
  hiddenSiegeTank.isSieged = true;
  fogWorld.fog.update(fogWorld);
  assert.equal(
    fogWorld.fog.isWorldVisibleToTeam(0, hiddenSiegeTank.x, hiddenSiegeTank.y),
    false,
    'Siege Tank must be hidden in Fog of War'
  );
  fogWorld.combat._fireAttack(
    fogWorld,
    hiddenSiegeTank,
    fogWorld.combat.getEffectiveAttack(fogWorld, hiddenSiegeTank),
    victimTank
  );
  assert.equal(allyMarine.order, ORDER_TYPES.ATTACK_MOVE, 'Ally still rallies to help victim under fog fire');
  assert.equal(allyMarine.targetX, victimTank.x, 'Shout must rally to victim position, never leaking hidden attacker X');
  assert.equal(allyMarine.targetY, victimTank.y, 'Shout must rally to victim position, never leaking hidden attacker Y');

  // 5. Passive team in Testing Mode never shouts
  const testWorld = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
    passiveEnemy: true,
  });
  const dummyFront = testWorld._createUnitEntity(1, 'roach', 270, 460);
  const dummyBack = testWorld._createUnitEntity(1, 'roach', 270, 360);
  const playerMarine = testWorld._createUnitEntity(0, 'marine', 270, 540);
  testWorld.fog.update(testWorld);
  testWorld.combat._fireAttack(
    testWorld,
    playerMarine,
    testWorld.combat.getEffectiveAttack(testWorld, playerMarine),
    dummyFront
  );
  assert.equal(dummyBack.order, ORDER_TYPES.IDLE, 'Passive testing team must never react to shouts');

  void groundVictim;
  void buglingAlly;
});

test('R1 Target Priority: auto-acquisition prioritizes combat & Medics > constructed static defenses > workers > non-defense buildings, while explicit ATTACK_TARGET is honored', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
  });
  world.passiveTeam = 1;
  world.teams[1].minerals = 2000;

  // Attacker on HOLD so it evaluates in-range targets strictly by priority
  const marine = world._createUnitEntity(0, 'marine', 270, 420);
  marine.order = ORDER_TYPES.HOLD;

  // Non-defense building inside Team 1 buildZone (cols 12-13, rows 16-17 -> center 260,340; edge dist ~60px)
  const depotRes = world.buildStructureOnTile(1, 'depot', 12, 16);
  assert.equal(depotRes.ok, true, depotRes.reason);
  const enemyDepot = depotRes.building;
  enemyDepot.isConstructed = true;
  enemyDepot.buildProgress = 1;

  // Satisfy tech prerequisite (Barracks) for Turret placement in Team 1 base
  const raxRes = world.buildStructureOnTile(1, 'barracks', 2, 2);
  assert.equal(raxRes.ok, true, raxRes.reason);
  raxRes.building.isConstructed = true;
  raxRes.building.buildProgress = 1;

  // Unconstructed static defense inside Team 1 buildZone (cols 10-11, rows 17-18 -> center 220,360; edge dist ~50px)
  const unbuiltTurretRes = world.buildStructureOnTile(1, 'turret', 10, 17);
  assert.equal(unbuiltTurretRes.ok, true, unbuiltTurretRes.reason);
  const unbuiltTurret = unbuiltTurretRes.building;
  assert.equal(unbuiltTurret.isConstructed, false);

  // Constructed static defense inside Team 1 buildZone (cols 14-15, rows 16-17 -> center 300,340; edge dist ~61px)
  const turretRes = world.buildStructureOnTile(1, 'turret', 14, 16);
  assert.equal(turretRes.ok, true, turretRes.reason);
  const enemyTurret = turretRes.building;
  enemyTurret.isConstructed = true;
  enemyTurret.buildProgress = 1;

  // Worker closer than combat units (45px from Marine)
  const enemyScv = world._createUnitEntity(1, 'scv', 270, 375);
  // Armed combat unit & Medic farther than worker/buildings, still within Marine range (118)
  const enemyMarine = world._createUnitEntity(1, 'marine', 270, 315);
  const enemyMedic = world._createUnitEntity(1, 'medic', 255, 315);

  world.fog.update(world);
  world.update(0.05);
  assert.equal(
    marine.autoTargetId,
    enemyMarine.id,
    'Armed combat unit must take priority over closer turret, worker, and buildings'
  );

  // Eliminate armed combat unit -> Medic (combat/healer tier) must beat closer turret & worker
  enemyMarine.hp = 0;
  enemyMarine.isDead = true;
  world.update(0.05);
  assert.equal(
    marine.autoTargetId,
    enemyMedic.id,
    'Medic must share top priority tier above static defenses and workers'
  );

  // Eliminate Medic -> constructed static defense must beat closer worker & non-defense buildings
  enemyMedic.hp = 0;
  enemyMedic.isDead = true;
  world.update(0.05);
  assert.equal(
    marine.autoTargetId,
    enemyTurret.id,
    'Constructed static defense must out-prioritize closer worker and non-defense buildings'
  );

  // Eliminate constructed turret -> worker must beat closer depot & unconstructed turret
  enemyTurret.hp = 0;
  enemyTurret.isDead = true;
  world.update(0.05);
  assert.equal(
    marine.autoTargetId,
    enemyScv.id,
    'Worker must out-prioritize closer non-defense and unconstructed buildings'
  );

  // Eliminate worker -> falls back to non-defense buildings
  enemyScv.hp = 0;
  enemyScv.isDead = true;
  world.update(0.05);
  assert.ok(
    marine.autoTargetId === enemyDepot.id || marine.autoTargetId === unbuiltTurret.id,
    'Falls back to non-defense buildings once higher-priority threats are cleared'
  );

  // Explicit player target tap (ATTACK_TARGET) on a worker must be honored despite adjacent combat unit
  const explicitMarine = world._createUnitEntity(0, 'marine', 140, 520);
  const nearbyCombat = world._createUnitEntity(1, 'marine', 140, 480);
  const tappedWorker = world._createUnitEntity(1, 'scv', 140, 430);
  world.fog.update(world);

  const cmdRes = world.commandUnits(0, [explicitMarine.id], {
    type: ORDER_TYPES.ATTACK_TARGET,
    targetId: tappedWorker.id,
  });
  assert.equal(cmdRes.ok, true);
  stepSeconds(world, 0.8, 0.1);
  assert.ok(
    tappedWorker.hp < tappedWorker.maxHp,
    'Explicit ATTACK_TARGET on worker must damage the tapped worker'
  );
  assert.equal(
    nearbyCombat.hp,
    nearbyCombat.maxHp,
    'Explicit ATTACK_TARGET must not auto-switch onto nearby combat unit'
  );
});

test('R1 Target Stickiness: unit sticks to current in-range target within bias, resets out of range, and switches on higher-priority threat', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
  });
  world.passiveTeam = 1;

  const shooter = world._createUnitEntity(0, 'marine', 270, 520);
  shooter.order = ORDER_TYPES.HOLD;

  // Target A starts slightly closer than Target B so shooter locks onto A
  const targetA = world._createUnitEntity(1, 'marine', 270, 430); // 90px
  const targetB = world._createUnitEntity(1, 'marine', 270, 422); // 98px
  world.fog.update(world);
  world.update(0.05);
  assert.equal(shooter.autoTargetId, targetA.id);

  // Move Target B closer (78px vs 90px = 12px closer, strictly within targetStickinessBias=28)
  targetB.y = 442;
  world.update(0.05);
  assert.equal(
    shooter.autoTargetId,
    targetA.id,
    'Shooter must stick to current in-range target when equal-priority target sits within stickiness bias'
  );

  // Move Target A out of weapon range (range=118) -> stickiness resets and shooter switches to Target B
  targetA.y = 350; // 170px away
  world.update(0.05);
  assert.equal(
    shooter.autoTargetId,
    targetB.id,
    'Stickiness must reset once current target leaves weapon range'
  );

  // Higher-priority threat override: shooter attacking a worker immediately switches to incoming combat unit
  const guard = world._createUnitEntity(0, 'marine', 150, 520);
  guard.order = ORDER_TYPES.HOLD;
  const enemyScv = world._createUnitEntity(1, 'scv', 150, 460); // 60px away
  world.fog.update(world);
  world.update(0.05);
  assert.equal(guard.autoTargetId, enemyScv.id);

  const threatMarine = world._createUnitEntity(1, 'marine', 150, 425); // 95px away (in range, lower tier penalty)
  world.fog.update(world);
  world.update(0.05);
  assert.equal(
    guard.autoTargetId,
    threatMarine.id,
    'Higher-priority combat threat must override stickiness on a lower-priority worker'
  );
});

test('R2 Fog Fairness: firing from Fog of War briefly reveals shooter to attacked side without using visionZones and expires cleanly', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
  });

  // Team 0 Marine at (100, 560) away from Watchtower (270, 480), sightRange=145
  const victim = world._createUnitEntity(0, 'marine', 100, 560);
  victim.order = ORDER_TYPES.HOLD;
  // Team 1 Siege Tank at (100, 355) (205px north -> hidden in Fog, within 215 siege range)
  const shooterTank = world._createUnitEntity(1, 'tank', 100, 355);
  shooterTank.isSieged = true;
  // Team 1 Wraith spotter at (100, 405) (155px north: > 145 victim sight, <= 165 wraith sight)
  const spotter = world._createUnitEntity(1, 'wraith', 100, 405);
  spotter.order = ORDER_TYPES.HOLD;
  // Uninvolved distant Team 1 Marine deep in Fog (must never be revealed)
  const deepFogUnit = world._createUnitEntity(1, 'marine', 100, 230);
  deepFogUnit.order = ORDER_TYPES.HOLD;

  world.fog.update(world);
  assert.equal(world.isWorldVisibleToTeam(0, shooterTank.x, shooterTank.y), false);
  assert.equal(world.visionZones.length, 0);

  // Trigger combat tick: Siege Tank fires from Fog of War
  world.update(0.1);

  assert.equal(world.visionZones.length, 0, 'Gunfire reveal must NOT write into world.visionZones');
  const tankReveal = world.firingReveals.find(
    (fr) => fr.team === 0 && fr.shooterId === shooterTank.id
  );
  assert.ok(tankReveal, 'Firing from Fog must create a firingReveals entry for victim team');
  assert.equal(tankReveal.radius, BALANCE.combat.firingRevealRadius);
  assert.ok(
    tankReveal.remaining > 0 && tankReveal.remaining <= BALANCE.combat.firingRevealDurationSec
  );
  assert.equal(
    world.isWorldVisibleToTeam(0, shooterTank.x, shooterTank.y),
    true,
    'Shooter coordinates must be revealed to victim team immediately after shot'
  );

  const snapDuring = world.serializeForTeam(0);
  assert.ok(snapDuring.firingReveals.some((fr) => fr.shooterId === shooterTank.id));
  assert.ok(
    snapDuring.entities.some((e) => e.id === shooterTank.id),
    'Shooter must appear in attacked team serialized snapshot during reveal window'
  );
  assert.equal(
    snapDuring.entities.some((e) => e.id === deepFogUnit.id),
    false,
    'Distant unscouted enemy outside reveal radius must remain hidden'
  );
  assert.equal(
    world.serializeForTeam(1).firingReveals.length,
    0,
    'Shooter team snapshot must not receive victim-side firingReveals'
  );

  // Prevent a second shot and let firingRevealDurationSec expire
  shooterTank.attackCooldown = 99;
  stepSeconds(world, BALANCE.combat.firingRevealDurationSec + 0.1, 0.1);

  assert.equal(
    world.firingReveals.some((fr) => fr.shooterId === shooterTank.id),
    false,
    'Firing reveal must expire after firingRevealDurationSec'
  );
  assert.equal(
    world.isWorldVisibleToTeam(0, shooterTank.x, shooterTank.y),
    false,
    'Shooter position must return to Fog of War after reveal expires'
  );
  assert.equal(
    world.serializeForTeam(0).entities.some((e) => e.id === shooterTank.id),
    false,
    'Shooter must disappear from attacked team snapshot after reveal expires'
  );

  // Yamato & Astral Storm reveal only on actual enemy hit (never on blind empty casts)
  const bc = world._createUnitEntity(1, 'battlecruiser', 120, 250);
  bc.order = ORDER_TYPES.HOLD;
  world.fog.update(world);
  world.combat.executeYamato(world, bc, 120, 440);
  assert.equal(
    world.firingReveals.some((fr) => fr.shooterId === bc.id),
    false,
    'Empty Yamato cast must not reveal caster'
  );
  const yamatoVictim = world._createUnitEntity(0, 'marine', 120, 440);
  yamatoVictim.order = ORDER_TYPES.HOLD;
  world.fog.update(world);
  world.combat.executeYamato(world, bc, 120, 440);
  assert.equal(
    world.firingReveals.some((fr) => fr.team === 0 && fr.shooterId === bc.id),
    true,
    'Yamato hitting an enemy from Fog must briefly reveal Battlecruiser'
  );

  const lotusWorld = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'lotus',
    mapId: 'twin_bridges',
  });
  const avatar = lotusWorld._createUnitEntity(1, 'avatar', 270, 240);
  avatar.order = ORDER_TYPES.HOLD;
  lotusWorld.fog.update(lotusWorld);
  lotusWorld.combat.executeAstralStorm(lotusWorld, avatar, 270, 430);
  lotusWorld.update(0.1);
  assert.equal(
    lotusWorld.firingReveals.some((fr) => fr.shooterId === avatar.id),
    false,
    'Empty Astral Storm must not reveal Avatar'
  );
  const stormVictim = lotusWorld._createUnitEntity(0, 'marine', 270, 430);
  stormVictim.order = ORDER_TYPES.HOLD;
  lotusWorld.fog.update(lotusWorld);
  stepSeconds(lotusWorld, 0.35, 0.1);
  assert.equal(
    lotusWorld.firingReveals.some((fr) => fr.team === 0 && fr.shooterId === avatar.id),
    true,
    'Astral Storm dealing tick damage must briefly reveal Avatar to victim team'
  );
});

test('R3 Defender Leash: IDLE defenders record guardPos, return when kited past leash distance, settle back to IDLE, and cancel on explicit order', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
  });

  const frontVictim = world._createUnitEntity(0, 'marine', 180, 700);
  frontVictim.order = ORDER_TYPES.HOLD;
  const guardMarine = world._createUnitEntity(0, 'marine', 100, 700); // 80px from victim (<=175 shout), 131px edge from kiter (>118 range)
  const guardMedic = world._createUnitEntity(0, 'medic', 85, 710); // 95.5px from victim (>85 heal range, <=175 shout)
  assert.equal(guardMarine.order, ORDER_TYPES.IDLE);
  assert.equal(guardMedic.order, ORDER_TYPES.IDLE);

  const kiter = world._createUnitEntity(1, 'marine', 240, 700);
  kiter.order = ORDER_TYPES.HOLD;
  kiter.hp = 800;
  kiter.maxHp = 800;
  world.fog.update(world);

  // Trigger Call for Help
  world.combat._fireAttack(world, kiter, world.combat.getEffectiveAttack(world, kiter), frontVictim);
  assert.ok(guardMarine.guardPos, 'IDLE defender must record guardPos when answering Call for Help');
  assert.ok(guardMedic.guardPos, 'IDLE Medic must record guardPos when answering Call for Help');
  const postX = guardMarine.guardPos.x;
  const postY = guardMarine.guardPos.y;

  // Kite defender east across open grass while keeping kiter just inside sight (145) & outside weapon range (118)
  let sawRetreat = false;
  for (let step = 0; step < 50; step++) {
    kiter.x = Math.min(490, guardMarine.x + 128);
    kiter.y = 700;
    kiter.hp = 800;
    world.commandUnits(0, [frontVictim.id], { type: ORDER_TYPES.HOLD });
    world.update(0.1);
    if (guardMarine.order === ORDER_TYPES.RETREAT) {
      sawRetreat = true;
      break;
    }
  }
  assert.equal(
    sawRetreat,
    true,
    'Defender drawn beyond defenderLeashDistance must trigger RETREAT back to guardPos'
  );

  // Stop chasing and let defender march back to post and settle to IDLE
  kiter.hp = 0;
  kiter.isDead = true;
  stepSeconds(world, 6.0, 0.1);
  assert.equal(guardMarine.order, ORDER_TYPES.IDLE, 'Returned defender must settle back to IDLE');
  assert.equal(guardMarine.guardPos, null, 'Returned defender must clear guardPos on arrival');
  assert.ok(
    Math.hypot(guardMarine.x - postX, guardMarine.y - postY) <=
      BALANCE.combat.defenderGuardArriveRadius + 6,
    'Defender must settle near its original guardPos'
  );

  // Explicit player/AI order must cancel leash immediately
  const freshVictim = world._createUnitEntity(0, 'marine', 180, 700);
  freshVictim.order = ORDER_TYPES.HOLD;
  const raider = world._createUnitEntity(1, 'marine', 270, 700);
  raider.order = ORDER_TYPES.HOLD;
  world.fog.update(world);
  world.combat._fireAttack(world, raider, world.combat.getEffectiveAttack(world, raider), freshVictim);
  assert.ok(guardMarine.guardPos, 'Defender records guardPos again');

  world.commandUnits(0, [guardMarine.id], { type: ORDER_TYPES.MOVE, x: 460, y: 700 });
  assert.equal(guardMarine.guardPos, null, 'Explicit MOVE order must cancel guardPos leash');
  stepSeconds(world, 4.5, 0.1);
  assert.notEqual(guardMarine.order, ORDER_TYPES.RETREAT, 'Canceled leash must not pull unit back');
});

test('R3 Formation Spread & Melee Wrap-Around: multi-unit orders spread positions with Medics behind, single-unit keeps exact coords, and melee wraps targets', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });

  // 1. Single-unit move keeps exact coordinates
  const solo = world._createUnitEntity(0, 'marine', 200, 760);
  world.commandUnits(0, [solo.id], { type: ORDER_TYPES.MOVE, x: 273, y: 541 });
  assert.equal(solo.targetX, 273);
  assert.equal(solo.targetY, 541);

  // 2. Multi-unit MOVE / ATTACK_MOVE spreads targets & sorts Medics behind Marines
  const squad = [];
  for (let i = 0; i < 6; i++) {
    squad.push(world._createUnitEntity(0, 'marine', 220 + (i % 3) * 20, 780 + Math.floor(i / 3) * 18));
  }
  const medics = [
    world._createUnitEntity(0, 'medic', 230, 810),
    world._createUnitEntity(0, 'medic', 260, 810),
  ];
  const allIds = [...squad, ...medics].map((u) => u.id);

  const dest = { x: 270, y: 540 };
  const cmd = world.commandUnits(0, allIds, { type: ORDER_TYPES.ATTACK_MOVE, ...dest });
  assert.equal(cmd.ok, true);
  assert.equal(cmd.count, 8);

  const uniqueTargets = new Set(
    [...squad, ...medics].map((u) => `${u.targetX.toFixed(1)},${u.targetY.toFixed(1)}`)
  );
  assert.equal(
    uniqueTargets.size,
    8,
    'Multi-unit ATTACK_MOVE must assign 8 distinct formation coordinates'
  );

  const maxMarineTargetY = Math.max(...squad.map((u) => u.targetY));
  const minMedicTargetY = Math.min(...medics.map((u) => u.targetY));
  assert.ok(
    minMedicTargetY > maxMarineTargetY,
    `Medics must form behind combat Marines when marching north (minMedicY=${minMedicTargetY}, maxMarineY=${maxMarineTargetY})`
  );

  // 3. Shared AI path (applyPlayerCommand) also receives formation spread & respects chasm walkability
  const aiBugs = [
    world._createUnitEntity(1, 'bugling', 125, 360),
    world._createUnitEntity(1, 'bugling', 140, 360),
    world._createUnitEntity(1, 'roach', 132, 345),
    world._createUnitEntity(1, 'hydralisk', 148, 345),
  ];
  const aiCmd = world.applyPlayerCommand(1, {
    type: 'command_units',
    unitIds: aiBugs.map((u) => u.id),
    order: { type: ORDER_TYPES.MOVE, x: 135, y: 430 },
  });
  assert.equal(aiCmd.ok, true);
  const aiUnique = new Set(aiBugs.map((u) => `${u.targetX.toFixed(1)},${u.targetY.toFixed(1)}`));
  assert.equal(aiUnique.size, 4, 'AI multi-unit MOVE via applyPlayerCommand must spread targets');
  for (const u of aiBugs) {
    const col = Math.floor(u.targetX / TILE_SIZE);
    const row = Math.floor(u.targetY / TILE_SIZE);
    assert.equal(
      world.pathing.isTileWalkable(1, col, row),
      true,
      `Ground formation slot (${u.targetX},${u.targetY}) must land on walkable tile`
    );
  }

  // 4. Melee perimeter wrap-around steering around target
  const targetTank = world._createUnitEntity(0, 'tank', 270, 560);
  targetTank.order = ORDER_TYPES.HOLD;
  const buglings = [
    world._createUnitEntity(1, 'bugling', 268, 460),
    world._createUnitEntity(1, 'bugling', 270, 462),
    world._createUnitEntity(1, 'bugling', 272, 464),
    world._createUnitEntity(1, 'bugling', 274, 466),
  ];
  const approachPts = buglings.map((b) =>
    world.combat._getMeleeApproachPoint(
      world,
      b,
      world.combat.getEffectiveAttack(world, b),
      targetTank
    )
  );
  const uniqueApproach = new Set(approachPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`));
  assert.ok(
    uniqueApproach.size >= 3,
    `Melee wrap-around must spread approach points around target (got ${uniqueApproach.size} unique points)`
  );
});

test('R4 Idle Worker Button: getIdleWorkerIds and HUDController render, hide, and select all IDLE workers', () => {
  // 1. Pure selector contract across factions & exclusions
  const mixedEntities = [
    { id: 'scv_idle_1', team: 0, kind: ENTITY_KINDS.UNIT, isWorker: true, isMule: false, order: ORDER_TYPES.IDLE, hp: 60 },
    { id: 'scv_idle_2', team: 0, kind: ENTITY_KINDS.UNIT, isWorker: true, isMule: false, order: ORDER_TYPES.IDLE, hp: 60 },
    { id: 'scv_mining', team: 0, kind: ENTITY_KINDS.UNIT, isWorker: true, isMule: false, order: ORDER_TYPES.HARVEST, hp: 60 },
    { id: 'mule_idle', team: 0, kind: ENTITY_KINDS.UNIT, isWorker: true, isMule: true, order: ORDER_TYPES.IDLE, hp: 90 },
    { id: 'marine_idle', team: 0, kind: ENTITY_KINDS.UNIT, isWorker: false, isMule: false, order: ORDER_TYPES.IDLE, hp: 68 },
    { id: 'scv_dead', team: 0, kind: ENTITY_KINDS.UNIT, isWorker: true, isMule: false, order: ORDER_TYPES.IDLE, hp: 0, isDead: true },
    { id: 'cc_bld', team: 0, kind: ENTITY_KINDS.BUILDING, tileW: 3, isWorker: true, order: ORDER_TYPES.IDLE, hp: 1500 },
    { id: 'enemy_drone', team: 1, kind: ENTITY_KINDS.UNIT, isWorker: true, isMule: false, order: ORDER_TYPES.IDLE, hp: 60 },
  ];
  assert.deepEqual(getIdleWorkerIds(mixedEntities, 0), ['scv_idle_1', 'scv_idle_2']);
  assert.deepEqual(getIdleWorkerIds(mixedEntities, 1), ['enemy_drone']);

  // 2. HUDController DOM integration with lightweight mocks
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  function makeClassList(initial = []) {
    const set = new Set(initial);
    return {
      add: (...cls) => cls.forEach((c) => set.add(c)),
      remove: (...cls) => cls.forEach((c) => set.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c);
        else set.delete(c);
        return Boolean(force);
      },
      contains: (c) => set.has(c),
    };
  }

  function makeEl(id = '', initialClasses = []) {
    const listeners = new Map();
    const attrs = new Map();
    const el = {
      id,
      classList: makeClassList(initialClasses),
      dataset: {},
      style: {},
      textContent: '',
      innerHTML: '',
      title: '',
      disabled: false,
      children: [],
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      click() {
        for (const fn of listeners.get('click') || []) {
          fn({ stopPropagation() {}, preventDefault() {}, target: el });
        }
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
      querySelector: () => null,
      querySelectorAll: () => [],
      appendChild(ch) { this.children.push(ch); return ch; },
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
    };
    return el;
  }

  try {
    const elements = new Map([
      ['btn-idle-workers', makeEl('btn-idle-workers', ['idle-worker-btn', 'hidden'])],
      ['idle-worker-ico', makeEl('idle-worker-ico')],
      ['idle-worker-count', makeEl('idle-worker-count')],
      ['arena-wrap', makeEl('arena-wrap', ['arena-wrap'])],
      ['arena-prompt-chip', makeEl('arena-prompt-chip', ['arena-prompt-chip', 'hidden'])],
      ['lobby-screen', makeEl('lobby-screen')],
      ['game-screen', makeEl('game-screen', ['hidden'])],
      ['panel-base', makeEl('panel-base')],
      ['panel-army', makeEl('panel-army', ['hidden'])],
      ['tab-base', makeEl('tab-base', ['active'])],
      ['tab-army', makeEl('tab-army')],
      ['army-tab-count', makeEl('army-tab-count')],
      ['base-content', makeEl('base-content')],
      ['army-row-2', makeEl('army-row-2')],
    ]);

    globalThis.document = {
      documentElement: {},
      getElementById: (id) => elements.get(id) || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: (tag) => makeEl(tag),
      addEventListener: () => {},
    };
    globalThis.window = {
      innerWidth: 390,
      innerHeight: 844,
      addEventListener: () => {},
      matchMedia: () => ({ matches: false }),
    };

    const sounds = [];
    const hud = new HUDController({ onUiSound: (s) => sounds.push(s) });
    hud.showGameScreen();

    const btn = elements.get('btn-idle-workers');
    const cntEl = elements.get('idle-worker-count');
    const icoEl = elements.get('idle-worker-ico');
    assert.equal(btn.classList.contains('hidden'), true, 'Button starts hidden before idle workers exist');

    // Snapshot with 0 idle workers (only mining SCV + idle MULE) -> stays hidden
    hud.updateFromSnapshot({
      viewerTeam: 0,
      factionId: 'vanguard',
      status: MATCH_STATUS.PLAYING,
      time: 10,
      teamState: { minerals: 200, gas: 0, supplyUsed: 5, supplyCap: 12, energy: 35, upgrades: [] },
      entities: [
        { id: 'cc1', team: 0, kind: ENTITY_KINDS.BUILDING, typeId: 'cc', tileW: 3, isConstructed: true, hp: 1500, maxHp: 1500, queue: [] },
        { id: 'scv1', team: 0, kind: ENTITY_KINDS.UNIT, typeId: 'scv', isWorker: true, isMule: false, order: ORDER_TYPES.HARVEST, hp: 60 },
        { id: 'mule1', team: 0, kind: ENTITY_KINDS.UNIT, typeId: 'mule', isWorker: true, isMule: true, order: ORDER_TYPES.IDLE, hp: 90 },
      ],
    });
    assert.equal(btn.classList.contains('hidden'), true, 'Button stays hidden when only MULE or harvesting SCV exist');

    // Snapshot with 2 idle SCVs -> visible with count=2 and scv icon
    hud.updateFromSnapshot({
      viewerTeam: 0,
      factionId: 'vanguard',
      status: MATCH_STATUS.PLAYING,
      time: 12,
      teamState: { minerals: 200, gas: 0, supplyUsed: 6, supplyCap: 12, energy: 40, upgrades: [] },
      entities: [
        { id: 'cc1', team: 0, kind: ENTITY_KINDS.BUILDING, typeId: 'cc', tileW: 3, isConstructed: true, hp: 1500, maxHp: 1500, queue: [] },
        { id: 'scv1', team: 0, kind: ENTITY_KINDS.UNIT, typeId: 'scv', isWorker: true, isMule: false, order: ORDER_TYPES.IDLE, hp: 60 },
        { id: 'scv2', team: 0, kind: ENTITY_KINDS.UNIT, typeId: 'scv', isWorker: true, isMule: false, order: ORDER_TYPES.IDLE, hp: 60 },
        { id: 'scv3', team: 0, kind: ENTITY_KINDS.UNIT, typeId: 'scv', isWorker: true, isMule: false, order: ORDER_TYPES.HARVEST, hp: 60 },
        { id: 'mule1', team: 0, kind: ENTITY_KINDS.UNIT, typeId: 'mule', isWorker: true, isMule: true, order: ORDER_TYPES.IDLE, hp: 90 },
      ],
    });
    assert.equal(btn.classList.contains('hidden'), false, 'Button must show when >=1 worker is IDLE');
    assert.equal(cntEl.textContent, '2');
    assert.equal(icoEl.dataset.icoKey, 'scv');

    // Tapping button selects all IDLE workers immediately
    btn.click();
    assert.deepEqual(Array.from(hud.uiState.selectedUnitIds).sort(), ['scv1', 'scv2']);
    assert.equal(hud.uiState.activeTab, 'army');
    assert.ok(sounds.includes('select'));

    // Switching factions updates icon key ('drone' / 'initiate')
    hud.updateFromSnapshot({
      viewerTeam: 0,
      factionId: 'swarm',
      status: MATCH_STATUS.PLAYING,
      time: 14,
      teamState: { minerals: 200, gas: 0, supplyUsed: 2, supplyCap: 12, energy: 40, upgrades: [] },
      entities: [
        { id: 'd1', team: 0, kind: ENTITY_KINDS.UNIT, typeId: 'drone', isWorker: true, isMule: false, order: ORDER_TYPES.IDLE, hp: 60 },
      ],
    });
    assert.equal(icoEl.dataset.icoKey, 'drone');

    hud.updateFromSnapshot({
      viewerTeam: 0,
      factionId: 'lotus',
      status: MATCH_STATUS.PLAYING,
      time: 15,
      teamState: { minerals: 200, gas: 0, supplyUsed: 2, supplyCap: 12, energy: 40, upgrades: [] },
      entities: [
        { id: 'i1', team: 0, kind: ENTITY_KINDS.UNIT, typeId: 'initiate', isWorker: true, isMule: false, order: ORDER_TYPES.IDLE, hp: 35 },
      ],
    });
    assert.equal(icoEl.dataset.icoKey, 'initiate');

    // Match end or team switch hides button cleanly
    hud.updateFromSnapshot({
      viewerTeam: 0,
      factionId: 'lotus',
      status: MATCH_STATUS.ENDED,
      winnerTeam: 0,
      winReason: 'elimination',
      time: 16,
      teamState: { minerals: 200, gas: 0, supplyUsed: 2, supplyCap: 12, energy: 40, upgrades: [] },
      entities: [
        { id: 'i1', team: 0, kind: ENTITY_KINDS.UNIT, typeId: 'initiate', isWorker: true, isMule: false, order: ORDER_TYPES.IDLE, hp: 35 },
      ],
    });
    assert.equal(btn.classList.contains('hidden'), true, 'Button must hide when match has ended');

    hud.resetForTeamSwitch();
    assert.equal(btn.classList.contains('hidden'), true, 'Button must hide on resetForTeamSwitch');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test('R5 Project Standards Audit: balance.js params, sw.js CACHE_NAME bump, zero emojis, font-weight 400/500, Capacity wording', () => {
  const rootDir = fileURLToPath(new URL('..', import.meta.url));

  // 1. All new tunable parameters reside in BALANCE.combat
  assert.ok(BALANCE.combat.targetPriorityPenalties);
  assert.equal(typeof BALANCE.combat.targetPriorityPenalties.combat, 'number');
  assert.equal(typeof BALANCE.combat.targetPriorityPenalties.defense, 'number');
  assert.equal(typeof BALANCE.combat.targetPriorityPenalties.worker, 'number');
  assert.equal(typeof BALANCE.combat.targetPriorityPenalties.building, 'number');
  for (const key of [
    'targetStickinessBias',
    'firingRevealRadius',
    'firingRevealDurationSec',
    'defenderLeashDistance',
    'defenderGuardArriveRadius',
    'formationSpacing',
    'formationRowSpacing',
    'formationConcaveCurve',
    'formationMaxPerRow',
    'meleeWrapMaxRange',
  ]) {
    assert.equal(typeof BALANCE.combat[key], 'number', `Missing numeric BALANCE.combat.${key}`);
  }

  // 2. sw.js CACHE_NAME bumped past starfront-pocket-v98
  const swSrc = readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
  const cacheMatch = /CACHE_NAME\s*=\s*['"]starfront-pocket-v(\d+)['"]/.exec(swSrc);
  assert.ok(cacheMatch, 'sw.js must define CACHE_NAME = starfront-pocket-v<N>');
  assert.ok(Number(cacheMatch[1]) > 98, `Expected CACHE_NAME > v98, got v${cacheMatch[1]}`);

  // 3. Zero emojis across active .html/.css/.js/.mjs source files
  const sourceFiles = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'old-resources') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(html|css|js|mjs)$/i.test(entry.name)) sourceFiles.push(full);
    }
  };
  walk(rootDir);
  const pictographicRe = /\p{Extended_Pictographic}/u;
  for (const file of sourceFiles) {
    const content = readFileSync(file, 'utf8');
    assert.equal(
      pictographicRe.test(content),
      false,
      `Emoji found in ${path.relative(rootDir, file)}`
    );
  }

  // 4. New idle-worker-* CSS rules use font-weight 400 or 500 with --font-main
  for (const cssRel of ['styles/main.css', 'styles/orbit-lobby.css']) {
    const css = readFileSync(path.join(rootDir, cssRel), 'utf8');
    const ruleRe = /([^{}]*idle-worker[^{}]*)\{([^}]*)\}/g;
    let m;
    let matchedAny = false;
    while ((m = ruleRe.exec(css)) !== null) {
      matchedAny = true;
      const body = m[2];
      const fwMatch = /font-weight\s*:\s*([^;]+);/i.exec(body);
      if (fwMatch) {
        const val = fwMatch[1].trim();
        assert.ok(
          val === '400' || val === '500',
          `${cssRel} rule "${m[1].trim()}" must use font-weight 400 or 500, got "${val}"`
        );
      }
      const ffMatch = /font-family\s*:\s*([^;]+);/i.exec(body);
      if (ffMatch) {
        assert.ok(
          ffMatch[1].includes('--font-main'),
          `${cssRel} rule "${m[1].trim()}" must use --font-main`
        );
      }
    }
    assert.equal(matchedAny, true, `${cssRel} should define idle-worker-* CSS rules`);
  }

  // 5. No player-facing text uses "Supply" instead of "Capacity"
  const uiFiles = [
    path.join(rootDir, 'index.html'),
    ...sourceFiles.filter((f) => f.includes(`${path.sep}src${path.sep}ui${path.sep}`) || f.includes(`${path.sep}src${path.sep}data${path.sep}`)),
  ];
  for (const file of uiFiles) {
    const lines = readFileSync(file, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (
        /\bSupply\b/.test(line) &&
        !/supplyUsed|supplyCap|supplyCost|supplyProvided|supplyBuilding|supply-blocked|hud-supply|Supply Depot/i.test(line)
      ) {
        assert.fail(`Player-facing "Supply" found in ${path.relative(rootDir, file)}:${i + 1}: ${line.trim()}`);
      }
    }
  }
});

test('Anti-tower-cheese rules: 10% starting HP, HP-scaled salvage, FoW vision outside home zone, and anti-rush turret profile', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  world.teams[0].minerals = 2000;

  // 1. Ground static defenses across all 3 factions use rapid-light anti-rush profile (ground-only, 0% armorPen, no bonusVsArmored)
  for (const [fid, bid] of [
    ['vanguard', 'turret'],
    ['swarm', 'spore'],
    ['lotus', 'obelisk'],
  ]) {
    const def = getBuildingDef(fid, bid);
    assert.equal(def.mineralCost, 120, `${fid}.${bid} should cost 120m`);
    assert.equal(def.buildTime, 10, `${fid}.${bid} should take 10s to build`);
    assert.equal(def.attack.armorPen, 0, `${fid}.${bid} must have 0 armorPen`);
    assert.equal(def.attack.bonusVsArmored, undefined, `${fid}.${bid} must not define legacy bonusVsArmored`);
    assert.equal(def.attack.canTargetGround, true, `${fid}.${bid} targets ground`);
    assert.equal(def.attack.canTargetAir, false, `${fid}.${bid} must be ground-only`);
    assert.ok(def.attack.range <= 145, `${fid}.${bid} range (${def.attack.range}) must be outranged by mid-tier siege`);
  }

  // 2. Starting build HP is 10% and reaches 100% upon completion
  const rax = world.buildStructureOnTile(0, 'barracks', 8, 35);
  assert.equal(rax.ok, true, rax.reason);
  assert.equal(rax.building.hp, Math.round(rax.building.maxHp * 0.1));
  stepSeconds(world, rax.building.buildTime + 0.5, 0.1);
  assert.equal(rax.building.isConstructed, true);
  assert.equal(rax.building.hp, rax.building.maxHp);

  // 3. Salvage refund scales with remaining HP ratio (75% at full HP, ~7.5% at 10% HP)
  const turFull = world.buildStructureOnTile(0, 'turret', 16, 35);
  assert.equal(turFull.ok, true, turFull.reason);
  completeAllBuildings(world);
  const minsBeforeFull = world.teams[0].minerals;
  assert.equal(world.salvageStructure(0, turFull.building.id).ok, true);
  assert.equal(world.teams[0].minerals - minsBeforeFull, Math.round(120 * 0.75));

  const turDamaged = world.buildStructureOnTile(0, 'turret', 16, 35);
  assert.equal(turDamaged.ok, true, turDamaged.reason);
  completeAllBuildings(world);
  const damagedHp = Math.round(turDamaged.building.maxHp * 0.1);
  turDamaged.building.hp = damagedHp;
  const minsBeforeDmg = world.teams[0].minerals;
  assert.equal(world.salvageStructure(0, turDamaged.building.id).ok, true);
  assert.equal(
    world.teams[0].minerals - minsBeforeDmg,
    Math.round(120 * 0.75 * (damagedHp / turDamaged.building.maxHp))
  );

  // 4. Forward placement outside home zone (e.g. enemy gold expansion) requires Fog-of-War vision
  const enemyExpHint = world.map.expansionHints.find((h) => h.team === 1);
  assert.ok(enemyExpHint);
  const blindCheck = world.canPlaceBuilding(0, 'cc', enemyExpHint.tileX, enemyExpHint.tileY);
  assert.equal(blindCheck.ok, false, 'Cannot drop proxy HQ blindly into unexplored Fog of War');
  assert.match(blindCheck.reason, /vision/i);

  // Once a friendly scout reveals the spot, meme proxy placement IS allowed
  world._createUnitEntity(0, 'marine', enemyExpHint.x, enemyExpHint.y + 40);
  world.fog.update(world);
  const visibleCheck = world.canPlaceBuilding(0, 'cc', enemyExpHint.tileX, enemyExpHint.tileY);
  assert.equal(visibleCheck.ok, true, `Proxy HQ should be allowed with vision: ${visibleCheck.reason}`);
});

test('Counter triangle: Mid-Tier Siege outranges Ground Towers, Air counters Siege, AA Towers unlock with Air Hangar and scale vs Air', () => {
  // 1. Dedicated AA towers exist for every faction, share exact unlock prerequisite with air production building, and are Air-Only
  const triangleSpec = [
    ['vanguard', 'turret', 'flak', 'starport', 'tank', 'wraith'],
    ['swarm', 'spore', 'skyspore', 'spire', 'roach', 'mutalisk'],
    ['lotus', 'obelisk', 'skyobelisk', 'pagoda', 'sage', 'skymonk'],
  ];

  for (const [fid, gTowerId, aaTowerId, airProdId, siegeId, airUnitId] of triangleSpec) {
    const gTower = getBuildingDef(fid, gTowerId);
    const aaTower = getBuildingDef(fid, aaTowerId);
    const airProd = getBuildingDef(fid, airProdId);
    const siege = getUnitDef(fid, siegeId);
    const airUnit = getUnitDef(fid, airUnitId);

    assert.ok(aaTower && aaTower.isStaticDefense, `${fid}.${aaTowerId} must be a static defense`);
    assert.deepEqual(
      [...aaTower.requires],
      [...airProd.requires],
      `${fid}.${aaTowerId} must unlock together with ${airProdId}`
    );
    assert.equal(aaTower.attack.canTargetAir, true, `${fid}.${aaTowerId} must target air`);
    assert.equal(aaTower.attack.canTargetGround, false, `${fid}.${aaTowerId} must be air-only`);

    // Mid-tier ground siege is ground-only and strictly outranges ground tower (accounting for 20px tower half-width vs unit radius)
    const siegeRange = siege.siegeAttack ? siege.siegeAttack.range : siege.attack.range;
    const siegeCanAir = siege.siegeAttack ? siege.siegeAttack.canTargetAir : siege.attack.canTargetAir;
    assert.equal(siegeCanAir, false, `${fid}.${siegeId} must be ground-only so Air counters it`);
    assert.ok(
      siegeRange + 20 > gTower.attack.range + siege.radius,
      `${fid}.${siegeId} (${siegeRange + 20}px) must outrange ${gTowerId} (${gTower.attack.range + siege.radius}px)`
    );

    // AA tower outranges air raiders
    assert.ok(
      aaTower.attack.range + airUnit.radius > airUnit.attack.range + 20,
      `${fid}.${aaTowerId} must outrange ${airUnitId}`
    );
  }

  // 2. Runtime targeting verification: Ground Tower ignores flying Interceptor; AA Tower ignores ground Marine & shoots Interceptor
  const w = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'vanguard', mapId: 'twin_bridges' });
  const aaTurret = w._createBuildingEntity(0, 'flak', 16, 30, true);
  const enemyWraith = w._createUnitEntity(1, 'wraith', aaTurret.x, aaTurret.y - 90);
  const enemyMarine = w._createUnitEntity(1, 'marine', aaTurret.x + 60, aaTurret.y - 60);
  enemyWraith.order = ORDER_TYPES.HOLD;
  enemyMarine.order = ORDER_TYPES.HOLD;
  w.pathing.updateGrid(w);
  w.fog.update(w);

  const wStartHp = enemyWraith.hp;
  const mStartHp = enemyMarine.hp;
  stepSeconds(w, 1.5, 0.1);
  assert.ok(enemyWraith.hp < wStartHp, 'Flak Battery must damage flying Interceptor');
  assert.equal(enemyMarine.hp, mStartHp, 'Flak Battery must NOT target ground Marines');

  // Verify Ground Turret ignores flying Interceptor when alone
  const w2 = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'vanguard', mapId: 'twin_bridges' });
  const soloGroundTurret = w2._createBuildingEntity(0, 'turret', 12, 30, true);
  const soloWraith = w2._createUnitEntity(1, 'wraith', soloGroundTurret.x, soloGroundTurret.y - 90);
  soloWraith.order = ORDER_TYPES.HOLD;
  w2.pathing.updateGrid(w2);
  w2.fog.update(w2);
  stepSeconds(w2, 1.5, 0.1);
  assert.equal(soloWraith.hp, soloWraith.maxHp, 'Ground-only Rocket Sentry must not hit flying units');
});

test('Melee attacks emit zero projectiles, sync strike & ranged projectile hits to animation keyframes, and drive lunge + recoil', () => {
  // 1. All 3 melee units (Thorn-Hound, Bramble Behemoth, Lotus Acolyte) wind up, then strike at exact impactPct without projectiles
  const meleeCases = [
    { faction: 'swarm', unitType: 'bugling', expectedStyle: 'melee', expectHeavy: false, windupWait: 0.25 },
    { faction: 'swarm', unitType: 'ultralisk', expectedStyle: 'cleave', expectHeavy: true, windupWait: 0.45 },
    { faction: 'lotus', unitType: 'acolyte', expectedStyle: 'chi_strike', expectHeavy: false, windupWait: 0.35 },
  ];

  for (const tc of meleeCases) {
    const w = new GameWorld({ team0Faction: tc.faction, team1Faction: 'vanguard', mapId: 'twin_bridges' });
    w.passiveEnemy = true;
    const attacker = w._createUnitEntity(0, tc.unitType, 270, 500);
    const dummy = w._createUnitEntity(1, 'marine', 270, 484);
    dummy.hp = 500;
    dummy.maxHp = 500;
    w.projectiles.length = 0;
    w.effects.length = 0;
    w.fog.update(w);

    const hpBefore = dummy.hp;
    // Tick 1 (0.05s): animation starts winding up, no premature damage or slash yet
    w.update(0.05);
    assert.ok(attacker.lastAttackAt >= 0, `${tc.unitType} should start attack animation immediately`);
    assert.ok(attacker.attackAnimDuration > 0, `${tc.unitType} should record synced attackAnimDuration`);
    assert.equal(dummy.hp, hpBefore, `${tc.unitType} should not deal damage before strike keyframe`);
    assert.equal(w.projectiles.length, 0, `${tc.unitType} must NOT spawn any projectile`);

    // Step through strike impact keyframe
    stepSeconds(w, tc.windupWait, 0.05);

    assert.ok(dummy.hp < hpBefore, `${tc.unitType} should deal melee damage at strike keyframe`);
    assert.equal(w.projectiles.length, 0, `${tc.unitType} must NOT spawn any projectile`);
    const slashFx = w.effects.find((ef) => ef.kind === 'melee_slash');
    assert.ok(slashFx, `${tc.unitType} should spawn a directional melee_slash effect`);
    assert.equal(slashFx.style, tc.expectedStyle, `${tc.unitType} slash style`);
    assert.ok(Number.isFinite(slashFx.angle), `${tc.unitType} slash should carry strike angle`);
    assert.ok(slashFx.flip === 1 || slashFx.flip === -1, `${tc.unitType} slash should carry swing flip`);
    assert.ok(dummy.lastMeleeHitAt >= 0, `${tc.unitType} victim should record lastMeleeHitAt`);
    assert.equal(Boolean(dummy.lastMeleeHitHeavy), tc.expectHeavy, `${tc.unitType} heavy hit flag`);

    // Serialized snapshot preserves melee_slash effect, synced anim duration, and victim recoil fields
    const snap = w.serializeForTeam(0);
    assert.equal(snap.projectiles.length, 0);
    assert.ok(snap.effects.some((ef) => ef.kind === 'melee_slash' && ef.style === tc.expectedStyle));
    const sDummy = snap.entities.find((e) => e.id === dummy.id);
    assert.ok(sDummy && sDummy.lastMeleeHitAt >= 0);
  }

  // 2. Ranged units (e.g. Marine) fire projectile first, then deal damage + hit flash ONLY on projectile arrival
  const wRanged = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'lotus', mapId: 'twin_bridges' });
  wRanged.passiveEnemy = true;
  wRanged._createUnitEntity(0, 'marine', 270, 560);
  const foe = wRanged._createUnitEntity(1, 'channeler', 270, 460);
  foe.hp = 500;
  foe.maxHp = 500;
  foe.shield = 0;
  wRanged.projectiles.length = 0;
  wRanged.effects.length = 0;
  wRanged.fog.update(wRanged);

  wRanged.update(0.05);
  assert.ok(wRanged.projectiles.length >= 1, 'Ranged Marine must spawn a projectile immediately');
  assert.equal(foe.hp, 500, 'Ranged target must not take damage before projectile arrives');
  assert.equal(wRanged.effects.some((ef) => ef.kind === 'hit'), false, 'Hit flash must wait for projectile arrival');

  stepSeconds(wRanged, 0.15, 0.05);
  assert.ok(foe.hp < 500, 'Ranged target must take damage once projectile arrives');
  assert.ok(foe.lastDamagedAt > 0, 'Target hit animation timestamp must trigger on projectile arrival');
  assert.ok(wRanged.effects.some((ef) => ef.kind === 'hit'), 'Hit flash must spawn on projectile arrival');

  // 3. ArenaRenderer lunge peaks at exact impactPct (after coil-back), recoil decays cleanly, and all 3 slash styles draw
  let strokeCalls = 0;
  let fillCalls = 0;
  const fakeCtx = {
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    scale() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    ellipse() {},
    fill() { fillCalls += 1; },
    stroke() { strokeCalls += 1; },
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
  };
  const renderer = new ArenaRenderer({ getContext: () => fakeCtx });
  const acoMock = { typeId: 'acolyte', lastAttackAt: 10.0, attackAnimDuration: 0.56, attackImpactPct: 0.5 };

  // During windup (t=0.20), Acolyte coils back slightly before striking
  renderer._simTime = 10.11;
  const windupLunge = renderer._getMeleeLunge(acoMock, -Math.PI / 2);
  assert.ok(windupLunge.dy > 0, 'Acolyte should coil back during windup before punch');

  // At exact impactPct (t=0.50 -> +0.28s), Acolyte reaches peak forward lunge!
  renderer._simTime = 10.28;
  const lunge = renderer._getMeleeLunge(acoMock, -Math.PI / 2);
  assert.ok(lunge.punch > 0.85 && lunge.dy < -4, 'Acolyte should peak forward lunge at impactPct');

  renderer._simTime = 10.32;
  const recoil = renderer._getMeleeRecoil({ lastMeleeHitAt: 10.28, lastMeleeHitAngle: -Math.PI / 2, lastMeleeHitHeavy: true }, 0, false);
  assert.ok(recoil.jolt > 0.3 && recoil.dy < -1, 'Victim should visibly recoil along melee strike angle');

  renderer._simTime = 11.0;
  assert.equal(renderer._getMeleeLunge(acoMock, 0).punch, 0);
  assert.equal(renderer._getMeleeRecoil({ lastMeleeHitAt: 10.28, lastMeleeHitAngle: 0 }, 0, false).jolt, 0);

  renderer._drawEffects(
    fakeCtx,
    [
      { kind: 'melee_slash', style: 'melee', team: 0, x: 200, y: 300, angle: -Math.PI / 2, flip: 1, radius: 16, duration: 0.2, remaining: 0.14 },
      { kind: 'melee_slash', style: 'cleave', team: 0, x: 240, y: 300, angle: 0, flip: -1, radius: 40, duration: 0.28, remaining: 0.2 },
      { kind: 'melee_slash', style: 'chi_strike', team: 1, x: 280, y: 300, angle: Math.PI / 2, flip: 1, radius: 18, duration: 0.22, remaining: 0.15 },
    ],
    0,
    10.28
  );
  // 4. balance.js `firstAttackDelay` exists on every armed unit & defense tower and locks animation impactPct 1:1 with real hit time
  for (const [fid, fac] of Object.entries({ vanguard: BALANCE.vanguard, swarm: BALANCE.swarm, lotus: BALANCE.lotus })) {
    for (const [uid, u] of Object.entries(fac.units)) {
      if (u.attack) {
        assert.equal(typeof u.attack.firstAttackDelay, 'number', `${fid}.units.${uid}.attack.firstAttackDelay must be a number`);
        assert.ok(u.attack.firstAttackDelay >= 0, `${fid}.units.${uid}.attack.firstAttackDelay must be >= 0`);
      }
      if (u.siegeAttack) {
        assert.equal(typeof u.siegeAttack.firstAttackDelay, 'number', `${fid}.units.${uid}.siegeAttack.firstAttackDelay must be a number`);
        assert.ok(u.siegeAttack.firstAttackDelay >= 0);
      }
    }
    for (const [bid, b] of Object.entries(fac.buildings)) {
      if (b.attack) {
        assert.equal(typeof b.attack.firstAttackDelay, 'number', `${fid}.buildings.${bid}.attack.firstAttackDelay must be a number`);
        assert.ok(b.attack.firstAttackDelay >= 0);
      }
    }
  }

  for (const customDelay of [0.12, 0.28, 0.45]) {
    const t = resolveUnitAttackTiming({ typeId: 'acolyte' }, 0.70, customDelay);
    assert.ok(Math.abs(t.windupSec - customDelay) < 1e-6, `windupSec should equal firstAttackDelay (${customDelay})`);
    const animAtHit = sampleAttackAnimProgress(t.windupSec, t.animDuration, t.windupSec, t.impactPct, t.startPhase);
    assert.ok(
      Math.abs(animAtHit - t.impactPct) < 1e-6,
      `At elapsed === firstAttackDelay (${customDelay}s), animation must hit exact impactPct (${t.impactPct}), got ${animAtHit}`
    );
  }
  const instantT = resolveUnitAttackTiming({ typeId: 'marine' }, 0.70, 0);
  assert.equal(instantT.windupSec, 0);
  assert.ok(instantT.startPhase > 0, 'firstAttackDelay === 0 should jump straight to instant muzzle-flash startPhase');
});

test('Security regressions: double-cast cooldown bypass, FoW placement oracle, resource/watchtower redaction, MULE restrictions, and malformed payloads', () => {
  // 1. Yamato & Astral Storm double-cast cooldown bypass blocked (cannot queue or fire while on cooldown)
  const wCap = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'lotus', mapId: 'twin_bridges' });
  wCap.passiveEnemy = true;
  wCap.fog.enabled = false;
  const bc = wCap._createUnitEntity(0, 'battlecruiser', 270, 560);
  const victim = wCap._createUnitEntity(1, 'avatar', 270, 460);
  victim.hp = 2000;
  victim.maxHp = 2000;

  assert.equal(wCap.useUnitAbility(0, [bc.id], 'yamato', victim.x, victim.y).ok, true);
  assert.ok(bc.abilityCooldown > 0, 'Yamato must put Battlecruiser on cooldown');
  assert.equal(bc.pendingAbility, null, 'In-range Yamato cast must clear pendingAbility');
  const projCountAfterFirst = wCap.projectiles.length;

  const secondCast = wCap.useUnitAbility(0, [bc.id], 'yamato', 270, 120);
  assert.equal(secondCast.ok, false, 'Second Yamato during cooldown must fail');
  assert.equal(bc.pendingAbility, null, 'Out-of-range Yamato during cooldown must not queue pendingAbility');

  // Even if pendingAbility was pre-queued before cooldown, CombatSystem must refuse firing on cooldown
  bc.attackCooldown = 99;
  bc.pendingAbility = { id: 'yamato', x: victim.x, y: victim.y };
  wCap.update(0.05);
  assert.equal(bc.pendingAbility, null, 'Pending Yamato while on cooldown must be cleared');
  assert.equal(wCap.projectiles.length, projCountAfterFirst, 'No extra Yamato projectile may fire during cooldown');

  // Astral Storm cooldown bypass & tick cap (must not run an extra 15th tick)
  const av = wCap._createUnitEntity(1, 'avatar', 270, 380);
  assert.equal(wCap.useUnitAbility(1, [av.id], 'astral_storm', 270, 440).ok, true);
  assert.ok(av.abilityCooldown > 0);
  assert.equal(av.pendingAbility, null);
  assert.equal(wCap.useUnitAbility(1, [av.id], 'astral_storm', 270, 700).ok, false);
  assert.equal(av.pendingAbility, null);

  const storm = wCap.stormZones[wCap.stormZones.length - 1];
  assert.ok(storm, 'Expected active astral_storm stormZone');
  assert.ok(storm.ticksRemaining <= 14, `Astral storm ticksRemaining should be capped at 14, got ${storm.ticksRemaining}`);

  // 2. FoW placement oracle: canPlaceBuilding rejects territory/vision before dynamic building occupancy
  const wFog = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  wFog.teams[0].minerals = 2000;
  wFog.teams[1].minerals = 2000;
  wFog.fog.update(wFog);

  const enemyExp = wFog.map.expansionHints.find((h) => h.team === 1);
  assert.ok(enemyExp);
  const enemyHatch = wFog.buildStructureOnTile(1, 'hatchery', enemyExp.tileX, enemyExp.tileY);
  assert.equal(enemyHatch.ok, true, enemyHatch.reason);
  wFog.fog.update(wFog);

  const blindProbe = wFog.canPlaceBuilding(0, 'cc', enemyExp.tileX, enemyExp.tileY);
  assert.equal(blindProbe.ok, false);
  assert.match(
    blindProbe.reason,
    /vision/i,
    `Blind probe over hidden enemy building must report vision denial, not occupancy: "${blindProbe.reason}"`
  );

  // 3. Fogged resource amount & Watchtower capture progress redaction
  const enemyMineral = wFog.resources.find(
    (r) => r.kind === 'mineral' && !wFog.fog.isWorldVisibleToTeam(0, r.x, r.y)
  );
  assert.ok(enemyMineral, 'Expected an enemy mineral node hidden in Team 0 fog');
  const initialAmount = enemyMineral.amount;
  wFog.serializeForTeam(0); // prime last-known resource map
  enemyMineral.amount = 42;
  const fogSnap0 = wFog.serializeForTeam(0);
  const seenMineralHidden = fogSnap0.resources.find((r) => r.id === enemyMineral.id);
  assert.equal(
    seenMineralHidden.amount,
    initialAmount,
    'Depletion of fogged enemy mineral must not leak through serializeForTeam'
  );

  wFog.watchtower.captureTeam = 1;
  wFog.watchtower.captureProgress = 0.65;
  const wtHiddenSnap = wFog.serializeForTeam(0);
  assert.equal(wtHiddenSnap.watchtower.captureTeam, null, 'Fogged watchtower must redact captureTeam');
  assert.equal(wtHiddenSnap.watchtower.captureProgress, 0, 'Fogged watchtower must redact captureProgress');

  // Once Team 0 scouts the mineral node, real depleted amount becomes visible
  wFog._createUnitEntity(0, 'wraith', enemyMineral.x, enemyMineral.y);
  wFog.fog.update(wFog);
  const revealedSnap0 = wFog.serializeForTeam(0);
  assert.equal(revealedSnap0.resources.find((r) => r.id === enemyMineral.id).amount, 42);

  // 4. Opponent Yamato audio event is visibility-gated when cast & target are inside Fog of War
  const wAud = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'vanguard', mapId: 'twin_bridges' });
  wAud.fog.update(wAud);
  wAud.serializeForTeam(0);
  wAud.serializeForTeam(1);
  const enemyBc = wAud._createUnitEntity(1, 'battlecruiser', 270, 140);
  wAud.fog.update(wAud);
  assert.equal(wAud.useUnitAbility(1, [enemyBc.id], 'yamato', 270, 210).ok, true);
  const audSnap0 = wAud.serializeForTeam(0);
  const audSnap1 = wAud.serializeForTeam(1);
  assert.equal(
    audSnap0.audioEvents.some((ev) => ev.kind === 'yamato'),
    false,
    'Hidden opponent Yamato cast must not leak audio event to Team 0'
  );
  assert.equal(
    audSnap1.audioEvents.some((ev) => ev.kind === 'yamato'),
    true,
    'Casting team must still hear its own Yamato audio event'
  );

  // 5. M.U.L.E. Drop requires home zone or vision, rejects MOVE orders, and cannot capture Watchtower
  wAud.teams[0].energy = 100;
  const blindMule = wAud.useCommandAbility(0, 'mule_drop', { x: 270, y: 140 });
  assert.equal(blindMule.ok, false, 'M.U.L.E. Drop must be rejected in unseen Fog of War');

  const homeMuleRes = wAud.useCommandAbility(0, 'mule_drop', { x: 270, y: 820 });
  assert.equal(homeMuleRes.ok, true, homeMuleRes.reason);
  const mule = wAud.entities.find((e) => e.team === 0 && e.isMule);
  assert.ok(mule, 'Expected spawned M.U.L.E.');
  const muleMove = wAud.commandUnits(0, [mule.id], ORDER_TYPES.MOVE, 270, 480);
  assert.equal(muleMove.ok, false, 'M.U.L.E. must not accept MOVE orders');

  mule.x = wAud.watchtower.x;
  mule.y = wAud.watchtower.y;
  wAud.watchtower.captureTeam = null;
  wAud.watchtower.captureProgress = 0;
  wAud.update(0.5);
  assert.equal(wAud.watchtower.captureProgress, 0, 'M.U.L.E. must not capture the Watchtower');

  // 6. Malformed payloads: Object.create(null) coords don't throw, HARVEST blocked on combat unit,
  //    ATTACK_TARGET without targetId does not fall through, and Chi Blink clears pendingAttack
  const marine = wAud._createUnitEntity(0, 'marine', 220, 740);
  const nullProto = Object.create(null);
  assert.doesNotThrow(() => {
    wAud.applyPlayerCommand(0, {
      type: 'command_units',
      unitIds: [marine.id],
      order: ORDER_TYPES.MOVE,
      x: nullProto,
      y: nullProto,
    });
  });
  assert.equal(wAud.commandUnits(0, [marine.id], ORDER_TYPES.HARVEST, 270, 860).ok, false);
  marine.order = ORDER_TYPES.HOLD;
  assert.equal(wAud.commandUnits(0, [marine.id], ORDER_TYPES.ATTACK_TARGET, 270, 480).ok, false);
  assert.equal(marine.order, ORDER_TYPES.HOLD, 'Missing targetId on ATTACK_TARGET must not mutate order');
  assert.equal(wAud.applyPlayerCommand(2, { type: 'surrender' }).ok, false);
  assert.equal(wAud.applyPlayerCommand(0, { type: 12345 }).ok, false);

  const wBlink = new GameWorld({ team0Faction: 'lotus', team1Faction: 'vanguard', mapId: 'twin_bridges' });
  const aco = wBlink._createUnitEntity(0, 'acolyte', 240, 740);
  aco.pendingAttack = { targetId: 999, remaining: 0.25 };
  assert.equal(wBlink.useUnitAbility(0, [aco.id], 'chi_blink', 240, 680).ok, true);
  assert.equal(aco.pendingAttack, null, 'Chi Blink must cancel stale pendingAttack windup');

  // 7. Capacity cap clamps at 200
  const wCapMax = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'vanguard', mapId: 'twin_bridges' });
  for (let i = 0; i < 30; i++) {
    wCapMax.entities.push({
      id: `fake_depot_${i}`,
      kind: ENTITY_KINDS.BUILDING,
      team: 0,
      factionId: 'vanguard',
      typeId: 'depot',
      isConstructed: true,
      isDead: false,
      hp: 300,
    });
  }
  wCapMax._recomputeTeamSupplyAndStats();
  assert.equal(wCapMax.teams[0].supplyCap, 200, 'Team capacity cap must be clamped to 200');
});

test('Bundle manager & NetClient regressions: rejected JSON fetch clears cache, fogGridB64 unpacks cleanly, and fogVersion increments', async () => {
  // 1. CharacterBundleManager clears rejected fetch promises so transient failures can recover
  const origFetch = globalThis.fetch;
  let attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('Simulated transient offline error');
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  try {
    const mgr = new CharacterBundleManager({}, { autoPreload: false });
    await assert.rejects(() => mgr._fetchBundleJson('/assets/test_transient.json'), /transient/i);
    assert.equal(mgr._bundleJsonCache.has('/assets/test_transient.json'), false, 'Failed fetch must be evicted from cache');
    const recovered = await mgr._fetchBundleJson('/assets/test_transient.json');
    assert.deepEqual(recovered, { ok: true });
    assert.equal(attempts, 2);
  } finally {
    globalThis.fetch = origFetch;
  }

  // 2. NetClient unpacks 2-bit base64 fogGridB64 back into exact Uint8Array(GRID_COLS * GRID_ROWS)
  const totalTiles = GRID_COLS * GRID_ROWS;
  const rawFog = new Uint8Array(totalTiles);
  for (let i = 0; i < totalTiles; i++) {
    rawFog[i] = i % 3;
  }
  const packed = Buffer.allocUnsafe(Math.ceil(totalTiles / 4));
  for (let i = 0, b = 0; i < totalTiles; i += 4, b++) {
    packed[b] =
      (rawFog[i] & 3) |
      ((rawFog[i + 1] & 3) << 2) |
      ((rawFog[i + 2] & 3) << 4) |
      ((rawFog[i + 3] & 3) << 6);
  }
  const client = new NetClient();
  client._pushSnapshot({
    time: 1.0,
    viewerTeam: 0,
    fogGridB64: packed.toString('base64'),
    fogGridLen: totalTiles,
    entities: [],
  });
  const unpacked = client.getInterpolatedView();
  assert.ok(unpacked.fogGrid instanceof Uint8Array, 'Unpacked fogGrid must be a Uint8Array');
  assert.equal(unpacked.fogGrid.length, totalTiles);
  for (let i = 0; i < totalTiles; i++) {
    assert.equal(unpacked.fogGrid[i], rawFog[i], `Fog tile mismatch at index ${i}`);
  }

  // 3. GameWorld fogVersion increments on fog update and is present on serialized snapshots
  const w = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  const v0 = w.fog.version;
  w.fog.update(w);
  assert.ok(w.fog.version > v0, 'fog.version must increment when fog updates');
  const snap = w.serializeForTeam(0);
  assert.equal(snap.fogVersion, w.fog.version);
  assert.ok(snap.fogGrid instanceof Uint8Array, 'serializeForTeam should return Uint8Array fogGrid');
});

test('LoL-style hyperbolic armor & Armor Pen: attack-speed neutrality, strict monotonicity, upgrades, and buildingDamageMultiplier', () => {
  // 1. Exact hyperbolic damage multiplier formula: 100 / (100 + armor * (1 - armorPen))
  assert.equal(computeArmorDamageMultiplier(0, 0), 1);
  assert.equal(computeArmorDamageMultiplier(100, 0), 0.5);
  assert.ok(Math.abs(computeArmorDamageMultiplier(50, 0) - 2 / 3) < 1e-9);
  assert.ok(Math.abs(computeArmorDamageMultiplier(50, 0.5) - 100 / 125) < 1e-9);
  assert.ok(Math.abs(computeArmorDamageMultiplier(60, 0.4) - 100 / 136) < 1e-9);
  assert.equal(computeArmorDamageMultiplier(50, 1.0), 1);
  assert.ok(Math.abs(computeArmorDamageMultiplier(-25, 0) - (2 - 100 / 125)) < 1e-9);

  // 2. Attack-speed neutrality: fast light hits & slow heavy hits lose the exact same % DPS to armor
  const world = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  const target = world._createUnitEntity(1, 'ultralisk', 270, 480); // armor 50
  const fastDps = world.combat.calculateMitigatedDamage(world, 5, target, 0) / 0.5;   // 10 raw DPS
  const slowDps = world.combat.calculateMitigatedDamage(world, 20, target, 0) / 2.0;  // 10 raw DPS
  assert.ok(Math.abs(fastDps - slowDps) < 1e-9, `Fast DPS (${fastDps}) must equal slow DPS (${slowDps})`);
  assert.ok(Math.abs(fastDps - 10 * (100 / (100 + target.armor))) < 1e-9);

  // 3. Strict monotonicity across every attack in all 3 factions: armor > 0 ALWAYS reduces damage vs armor = 0
  for (const faction of FACTION_LIST) {
    for (const [id, def] of [
      ...Object.entries(faction.units || {}),
      ...Object.entries(faction.buildings || {}),
    ]) {
      for (const atk of [def.attack, def.siegeAttack].filter(Boolean)) {
        assert.equal(
          atk.bonusVsArmored,
          undefined,
          `${faction.id}.${id} must not have legacy bonusVsArmored`
        );
        const pen = atk.armorPen || 0;
        assert.ok(pen >= 0 && pen < 1, `${faction.id}.${id} armorPen (${pen}) must be in [0, 1)`);
        const dmgUnarmored = atk.damage * computeArmorDamageMultiplier(0, pen);
        const dmgArmored15 = atk.damage * computeArmorDamageMultiplier(15, pen);
        const dmgArmored50 = atk.damage * computeArmorDamageMultiplier(50, pen);
        assert.ok(
          dmgArmored50 < dmgArmored15 && dmgArmored15 < dmgUnarmored,
          `${faction.id}.${id} must deal strictly less damage to higher armor (${dmgArmored50} < ${dmgArmored15} < ${dmgUnarmored})`
        );
      }
    }
  }

  // 4. Swarm Carapace Armor & Lotus Harmonic Barrier shield armor apply on the LoL scale
  const swarmWorld = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  const roach = swarmWorld._createUnitEntity(1, 'roach', 270, 480);
  const preCarapace = swarmWorld.combat.calculateMitigatedDamage(swarmWorld, 100, roach, 0);
  swarmWorld.teams[1].upgrades.push('carapace_armor');
  const postCarapace = swarmWorld.combat.calculateMitigatedDamage(swarmWorld, 100, roach, 0);
  assert.ok(postCarapace < preCarapace, 'Carapace Armor must reduce incoming damage');
  assert.ok(
    Math.abs(
      postCarapace -
        100 * computeArmorDamageMultiplier(roach.armor + BALANCE.swarm.upgrades.carapace_armor.armorBonus, 0)
    ) < 1e-9
  );

  const lotusWorld = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'lotus', mapId: 'twin_bridges' });
  const acolyte = lotusWorld._createUnitEntity(1, 'acolyte', 270, 480);
  acolyte.shield = 10;
  acolyte.hp = acolyte.maxHp;
  lotusWorld.teams[1].upgrades.push('harmonic_barrier');
  const shdArm = BALANCE.lotus.upgrades.harmonic_barrier.shieldArmorBonus;
  const rawHit = 40;
  const hpHit = lotusWorld.combat.calculateMitigatedDamage(lotusWorld, rawHit, acolyte, 0);
  const expectedShdDmg = rawHit * computeArmorDamageMultiplier(shdArm, 0);
  const overflowRatio = (expectedShdDmg - 10) / expectedShdDmg;
  const expectedHpAfter = acolyte.maxHp - hpHit * overflowRatio;
  lotusWorld.combat._applyDamage(lotusWorld, 0, acolyte, hpHit, rawHit, null, null, null, 0);
  assert.equal(acolyte.shield, 0, 'Shield should break on overflow hit');
  assert.ok(
    Math.abs(acolyte.hp - expectedHpAfter) < 1e-6,
    `Overflow HP (${acolyte.hp}) must match proportional armor-mitigated overflow (${expectedHpAfter})`
  );

  // 5. buildingDamageMultiplier applies ONLY to buildings, never to armored combat units
  const siegeWorld = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  const tankDef = getUnitDef('vanguard', 'tank');
  const enemyUnit = siegeWorld._createUnitEntity(1, 'ultralisk', 270, 480);
  const enemyBldg = siegeWorld.entities.find((e) => e.team === 1 && e.isMainBase);
  const rawVsUnit = siegeWorld.combat._computeAttackRawDamage(tankDef.siegeAttack, enemyUnit);
  const rawVsBldg = siegeWorld.combat._computeAttackRawDamage(tankDef.siegeAttack, enemyBldg);
  assert.equal(rawVsUnit, tankDef.siegeAttack.damage, 'Siege bonus must not apply to armored units');
  assert.ok(
    Math.abs(rawVsBldg - tankDef.siegeAttack.damage * tankDef.siegeAttack.buildingDamageMultiplier) < 1e-9,
    'Siege buildingDamageMultiplier must apply to buildings'
  );
});

test('App background/resume asset recovery: detects GPU context loss, silent pixel eviction, failed bundles, and restores caches in ArenaRenderer', async () => {
  // Helper to build synthetic canvases with optional pixel opacity & contextlost support
  const mkMockCanvas = (w, h, { opaque = true, contextLost = false, throwOnRead = false } = {}) => {
    const listeners = new Map();
    const ctx = {
      isContextLost: () => contextLost,
      getImageData: (_x, _y, sw, sh) => {
        if (throwOnRead) throw new Error('SecurityError');
        const data = new Uint8ClampedArray(sw * sh * 4);
        if (opaque && data.length >= 4) {
          data[3] = 255;
        }
        return { data };
      },
      save() {},
      restore() {},
      translate() {},
      scale() {},
      rotate() {},
      beginPath() {},
      closePath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      arc() {},
      ellipse() {},
      fill() {},
      stroke() {},
      fillRect() {},
      strokeRect() {},
      rect() {},
      clip() {},
      clearRect() {},
      setLineDash() {},
      drawImage() {},
      fillText() {},
      createLinearGradient() {
        return { addColorStop() {} };
      },
      createRadialGradient() {
        return { addColorStop() {} };
      },
      imageSmoothingEnabled: true,
      lineJoin: 'round',
      lineCap: 'round',
    };
    const canvas = {
      width: w,
      height: h,
      getContext: () => ctx,
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, ev = {}) {
        for (const fn of listeners.get(type) || []) fn(ev);
      },
    };
    return canvas;
  };

  // 1. isCanvasSurfaceValid checks dimensions, contextlost flag, ctx.isContextLost(), and silent blank pixels
  const healthyAtlas = watchCanvasContextLoss(mkMockCanvas(800, 320, { opaque: true }));
  const purgedAtlas = watchCanvasContextLoss(mkMockCanvas(800, 320, { opaque: false }));
  const lostCtxAtlas = mkMockCanvas(800, 320, { opaque: true, contextLost: true });
  const taintedAtlas = mkMockCanvas(800, 320, { opaque: false, throwOnRead: true });

  assert.equal(isCanvasSurfaceValid(healthyAtlas, { probePixels: true, frameSize: 80 }), true);
  assert.equal(isCanvasSurfaceValid(purgedAtlas, { probePixels: true, frameSize: 80 }), false, 'Silently blanked atlas must fail pixel probe');
  assert.equal(isCanvasSurfaceValid(lostCtxAtlas, { probePixels: true, frameSize: 80 }), false, 'Context-lost canvas must fail validation');
  assert.equal(isCanvasSurfaceValid(taintedAtlas, { probePixels: true, frameSize: 80 }), true, 'Tainted canvas read error must not false-positive');
  assert.equal(isCanvasSurfaceValid(mkMockCanvas(0, 0)), false, 'Zero-size canvas must fail validation');

  // Dispatching contextlost marks canvas invalid immediately (O(1) without pixel readback)
  let prevented = false;
  healthyAtlas.dispatch('contextlost', { preventDefault() { prevented = true; } });
  assert.equal(prevented, true, 'contextlost listener must call preventDefault()');
  assert.equal(isCanvasSurfaceValid(healthyAtlas), false);

  // 2. CharacterBundleManager, BuildingBundleManager, MapBundleManager audit & invalidate purged/failed assets
  const charMgr = new CharacterBundleManager(CHARACTER_BUNDLES, { autoPreload: false });
  const goodUnitCanvas = mkMockCanvas(800, 320, { opaque: true });
  const goodShadowCanvas = mkMockCanvas(400, 160, { opaque: true });
  const blankUnitCanvas = mkMockCanvas(800, 320, { opaque: false });
  charMgr.registerBakedAtlas('marine', { canvas: goodUnitCanvas, shadowCanvas: goodShadowCanvas, frameSize: 80, shadowFrameSize: 40 }, CHARACTER_BUNDLES.marine);
  charMgr.registerBakedAtlas('scv', { canvas: blankUnitCanvas, shadowCanvas: mkMockCanvas(400, 160, { opaque: true }), frameSize: 80, shadowFrameSize: 40 }, CHARACTER_BUNDLES.scv);
  // Lotus unit with enemySrc configured but missing enemyAtlas (e.g. failed while backgrounded)
  charMgr.registerBakedAtlas('acolyte', { canvas: mkMockCanvas(1536, 384, { opaque: true }), frameSize: 96 }, CHARACTER_BUNDLES.acolyte, null);
  charMgr._entries.set('medic', { status: 'error', meta: CHARACTER_BUNDLES.medic, atlas: null, enemyAtlas: null });

  const invUnits = charMgr.auditAndInvalidateLostAssets({ probePixels: true });
  assert.equal(charMgr.hasReadyBundle('marine'), true, 'Healthy unit atlas must be kept');
  assert.equal(charMgr.hasReadyBundle('scv'), false, 'Silently purged unit atlas must be invalidated');
  assert.equal(blankUnitCanvas.width, 0, 'Invalidated canvas dimensions should be released');
  assert.equal(charMgr.hasReadyBundle('acolyte'), false, 'Unit missing required enemySrc atlas must be invalidated');
  assert.equal(charMgr.hasFailedBundle('medic'), false, 'Previous error entry must be cleared so it can retry');
  assert.ok(invUnits.includes('scv') && invUnits.includes('acolyte') && invUnits.includes('medic'));

  const bldgMgr = new BuildingBundleManager(BUILDING_BUNDLES, { autoPreload: false });
  bldgMgr.registerBakedBuilding('cc', {
    meta: BUILDING_BUNDLES.cc,
    atlas: { canvas: mkMockCanvas(768, 128, { opaque: true }), frameSize: 128 },
  });
  bldgMgr.registerBakedBuilding('turret', {
    meta: BUILDING_BUNDLES.turret,
    atlas: { canvas: mkMockCanvas(576, 96, { opaque: true }), frameSize: 96 },
    turretCanvas: mkMockCanvas(96, 96, { opaque: false }), // purged turret layer!
  });
  const invBldgs = bldgMgr.auditAndInvalidateLostAssets({ probePixels: true });
  assert.equal(bldgMgr.hasReadyBundle('cc'), true);
  assert.equal(bldgMgr.hasReadyBundle('turret'), false, 'Building with purged turret canvas must be invalidated');
  assert.deepEqual(invBldgs, ['turret']);

  const mapMgr = new MapBundleManager({ autoPreload: false });
  mapMgr.registerMapCanvas('twin_bridges', mkMockCanvas(1080, 1920, { opaque: true }));
  mapMgr.registerMapCanvas('volcano_basin', mkMockCanvas(1080, 1920, { opaque: false }));
  const invMaps = mapMgr.auditAndInvalidateLostAssets({ probePixels: true });
  assert.equal(mapMgr.hasReadyMap('twin_bridges'), true);
  assert.equal(mapMgr.hasReadyMap('volcano_basin'), false, 'Silently purged map canvas must be invalidated');
  assert.deepEqual(invMaps, ['volcano_basin']);

  // 3. ArenaRenderer.recoverAfterResume clears volatile caches, resets fog version, and restores context
  const mainCanvas = mkMockCanvas(540, 960, { opaque: true });
  const renderer = new ArenaRenderer(mainCanvas);
  renderer._createOffscreenCanvas = (w, h) => mkMockCanvas(w, h, { opaque: true });
  renderer._backdropCache.set('k', mkMockCanvas(100, 100, { opaque: true }));
  renderer._bioCreepStampCache.set('f_0', mkMockCanvas(256, 256, { opaque: true }));
  renderer._volcanoGlowCanvas = mkMockCanvas(128, 128, { opaque: true });
  renderer._lastFogVersion = 42;
  renderer._mapBundles.registerMapCanvas('volcano_basin', mkMockCanvas(1080, 1920, { opaque: false }));

  let restoredFired = false;
  renderer.setContextRestoredHandler(() => { restoredFired = true; });
  mainCanvas.dispatch('contextlost', { preventDefault() {} });
  assert.equal(renderer._mainContextLost, true);
  mainCanvas.dispatch('contextrestored');
  assert.equal(renderer._mainContextLost, false);
  assert.equal(restoredFired, true);

  const summary = await renderer.recoverAfterResume({
    factions: ['vanguard', 'swarm'],
    mapId: 'volcano_basin',
    viewerTeam: 0,
    bothViews: true,
  });
  assert.equal(renderer._backdropCache.size, 0, 'Backdrop cache must clear on resume');
  assert.equal(renderer._bioCreepStampCache.size, 0, 'Bio-creep stamp cache must clear on resume');
  assert.equal(renderer._volcanoGlowCanvas, null, 'Volcano glow cache must clear on resume');
  assert.equal(renderer._lastFogVersion, -1, 'Fog cache version must reset on resume');
  assert.ok(summary.invalidatedMaps.includes('volcano_basin'), 'Purged map must be reported in recovery summary');
});

test('Lotus Astral Hall & Sky Pagoda warp-in: accurate AUTO WARP indicator, independent per-building custom warps, and adjacent building selection', () => {
  const world = new GameWorld({
    team0Faction: 'lotus',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
  });
  world.teams[0].minerals = 6000;
  world.teams[0].gas = 6000;

  // Build forward Shrine, home Shrine (capacity), Dojo, Astral Hall, and Sky Pagoda
  const fwdShrine = world.buildStructureOnTile(0, 'shrine', 12, 28);
  const homeShrine = world.buildStructureOnTile(0, 'shrine', 2, 42);
  const dojo = world.buildStructureOnTile(0, 'sanctum', 4, 36);
  assert.equal(fwdShrine.ok, true, fwdShrine.reason);
  assert.equal(homeShrine.ok, true, homeShrine.reason);
  assert.equal(dojo.ok, true, dojo.reason);
  for (let i = 0; i < 150; i++) world.update(0.1);

  const hall = world.buildStructureOnTile(0, 'astralhall', 7, 36);
  assert.equal(hall.ok, true, hall.reason);
  for (let i = 0; i < 150; i++) world.update(0.1);

  const pagoda = world.buildStructureOnTile(0, 'pagoda', 10, 36);
  assert.equal(pagoda.ok, true, pagoda.reason);
  for (let i = 0; i < 150; i++) world.update(0.1);

  const monastery = world.entities.find((e) => e.team === 0 && e.isMainBase);
  assert.ok(monastery);

  // Set Dojo's custom warp inside forward Shrine aura
  const dojoWarp = { x: fwdShrine.building.x - 40, y: fwdShrine.building.y - 35 };
  assert.equal(
    world.applyPlayerCommand(0, { type: 'set_rally', buildingId: dojo.building.id, x: dojoWarp.x, y: dojoWarp.y }).ok,
    true
  );

  // 1. Snapshot serializes hasCustomRally accurately
  const snapDefault = world.serializeForTeam(0);
  const sDojo = snapDefault.entities.find((e) => e.id === dojo.building.id);
  const sHall = snapDefault.entities.find((e) => e.id === hall.building.id);
  const sPagoda = snapDefault.entities.find((e) => e.id === pagoda.building.id);
  assert.equal(sDojo.hasCustomRally, true);
  assert.equal(sHall.hasCustomRally, false);
  assert.equal(sPagoda.hasCustomRally, false);

  // 2. ArenaRenderer._drawSelectedBuildingRally shows AUTO WARP at forward Shrine for unset Hall/Pagoda,
  //    not a misleading WARP diamond in front of Hall/Pagoda
  const captureRallyDraw = (buildings, selectedBuildingId) => {
    const pills = [];
    const fakeCtx = {
      save() {},
      restore() {},
      setLineDash() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      closePath() {},
      arc() {},
      fill() {},
      stroke() {},
      fillText(text, x, y) {
        pills.push({ text, x, y });
      },
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: '',
      textBaseline: '',
    };
    const r = new ArenaRenderer({ getContext: () => fakeCtx });
    const adapted = buildings.map((b) =>
      b.rallyPoint ? { ...b, rallyX: b.rallyPoint.x, rallyY: b.rallyPoint.y } : b
    );
    r._drawSelectedBuildingRally(fakeCtx, adapted, { selectedBuildingId }, 0, 1.0);
    return pills;
  };

  const hallDefaultPills = captureRallyDraw(snapDefault.entities, hall.building.id);
  assert.equal(hallDefaultPills.length, 1);
  assert.equal(hallDefaultPills[0].text, 'AUTO WARP');
  assert.ok(
    Math.hypot(hallDefaultPills[0].x - fwdShrine.building.x, hallDefaultPills[0].y - (fwdShrine.building.y - 34)) < 30,
    'Default unset Astral Hall must show AUTO WARP at forward Spirit Shrine'
  );

  // Without any Spirit Shrine, unset Astral Hall must NOT show a fake WARP pill
  const noShrineEntities = snapDefault.entities.filter((e) => e.typeId !== 'shrine');
  const hallNoShrinePills = captureRallyDraw(noShrineEntities, hall.building.id);
  assert.equal(
    hallNoShrinePills.some((p) => p.text === 'WARP' || p.text === 'AUTO WARP'),
    false,
    'Without a Spirit Shrine, unset Astral Hall must draw walk rally rather than a fake WARP pill'
  );

  // Default auto-warp from Astral Hall spawns on the FORWARD (north) side of fwdShrine for Team 0
  assert.equal(world.trainUnit(0, hall.building.id, 'sage').ok, true);
  for (let i = 0; i < 160; i++) world.update(0.1);
  const autoSage = world.entities.find((e) => e.team === 0 && e.typeId === 'sage');
  assert.ok(autoSage, 'Auto-warped Sage should spawn');
  assert.ok(
    autoSage.y < fwdShrine.building.y,
    `Auto-warped Team 0 Sage should spawn on forward (north) side of forward Shrine (sage.y=${autoSage.y}, shrine.y=${fwdShrine.building.y})`
  );

  // 3. Setting distinct custom warps on Astral Hall and Sky Pagoda spawns each unit at ITS OWN warp point
  const hallWarp = { x: monastery.x - 65, y: monastery.y - 55 };
  const pagodaWarp = { x: monastery.x + 65, y: monastery.y - 55 };
  assert.equal(
    world.applyPlayerCommand(0, { type: 'set_rally', buildingId: hall.building.id, x: hallWarp.x, y: hallWarp.y }).ok,
    true
  );
  assert.equal(
    world.applyPlayerCommand(0, { type: 'set_rally', buildingId: pagoda.building.id, x: pagodaWarp.x, y: pagodaWarp.y }).ok,
    true
  );

  const snapCustom = world.serializeForTeam(0);
  const hallCustomPills = captureRallyDraw(snapCustom.entities, hall.building.id);
  assert.equal(hallCustomPills[0]?.text, 'WARP');
  assert.ok(Math.hypot(hallCustomPills[0].x - hallWarp.x, hallCustomPills[0].y - (hallWarp.y - 20)) < 5);

  const pagodaCustomPills = captureRallyDraw(snapCustom.entities, pagoda.building.id);
  assert.equal(pagodaCustomPills[0]?.text, 'WARP');
  assert.ok(Math.hypot(pagodaCustomPills[0].x - pagodaWarp.x, pagodaCustomPills[0].y - (pagodaWarp.y - 20)) < 5);

  assert.equal(world.trainUnit(0, dojo.building.id, 'acolyte').ok, true);
  assert.equal(world.trainUnit(0, hall.building.id, 'sage').ok, true);
  assert.equal(world.trainUnit(0, pagoda.building.id, 'skymonk').ok, true);
  assert.equal(world.trainUnit(0, pagoda.building.id, 'avatar').ok, true);
  for (let i = 0; i < 360; i++) world.update(0.1);

  const acolyte = world.entities.find((e) => e.team === 0 && e.typeId === 'acolyte');
  const customSage = world.entities.find((e) => e.team === 0 && e.typeId === 'sage' && e.id !== autoSage.id);
  const skymonk = world.entities.find((e) => e.team === 0 && e.typeId === 'skymonk');
  const avatar = world.entities.find((e) => e.team === 0 && e.typeId === 'avatar');
  assert.ok(acolyte && customSage && skymonk && avatar, 'All 4 Lotus units must finish training');

  assert.ok(Math.hypot(acolyte.x - dojoWarp.x, acolyte.y - dojoWarp.y) <= 24, 'Dojo Acolyte must warp to Dojo warp');
  assert.ok(Math.hypot(customSage.x - hallWarp.x, customSage.y - hallWarp.y) <= 24, 'Astral Hall Sage must warp to Astral Hall warp, not Dojo warp');
  assert.ok(Math.hypot(skymonk.x - pagodaWarp.x, skymonk.y - pagodaWarp.y) <= 24, 'Sky Pagoda Sky Monk must warp to Sky Pagoda warp, not Dojo warp');
  assert.ok(Math.hypot(avatar.x - pagodaWarp.x, avatar.y - pagodaWarp.y) <= 24, 'Sky Pagoda Avatar must warp to Sky Pagoda warp, not Dojo warp');

  // 4. InputController._findFriendlyBuildingAt selects exact adjacent Astral Hall / Sky Pagoda instead of earlier Dojo
  const inputCtrl = new InputController(null, null, {
    getViewerTeam: () => 0,
    getSnapshot: () => snapCustom,
  });
  const hallLeftEdgeX = hall.building.tileX * TILE_SIZE + 2;
  const hallMidY = (hall.building.tileY + 1.5) * TILE_SIZE;
  assert.equal(
    inputCtrl._findFriendlyBuildingAt(hallLeftEdgeX, hallMidY),
    hall.building.id,
    'Clicking 2px inside Astral Hall next to Dojo must select Astral Hall, not Dojo'
  );
  const pagodaLeftEdgeX = pagoda.building.tileX * TILE_SIZE + 2;
  const pagodaMidY = (pagoda.building.tileY + 1.5) * TILE_SIZE;
  assert.equal(
    inputCtrl._findFriendlyBuildingAt(pagodaLeftEdgeX, pagodaMidY),
    pagoda.building.id,
    'Clicking 2px inside Sky Pagoda next to Astral Hall must select Sky Pagoda, not Astral Hall'
  );
});

test('Size-aware pathing: large units avoid 1-tile building gaps, traverse 2-tile gaps smoothly, and never get stuck', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  world.teams[0].minerals = 5000;
  world.teams[0].gas = 5000;

  // Build two Barracks in open Team 0 area (rows 34..36) with a 1-tile (20px) gap at col 13 (x=260..280)
  // Left Barracks: cols 10..12 (x=200..260), Right Barracks: cols 14..16 (x=280..340)
  const bLeft = world.buildStructureOnTile(0, 'barracks', 10, 34);
  const bRight = world.buildStructureOnTile(0, 'barracks', 14, 34);
  assert.equal(bLeft.ok, true, bLeft.reason);
  assert.equal(bRight.ok, true, bRight.reason);
  completeAllBuildings(world);

  // 1. Tank (r=14) ordered straight across the 1-tile gap must route around and arrive cleanly
  const tank = world._createUnitEntity(0, 'tank', 270, 770);
  const tankPath = world.pathing.findPath(0, tank.x, tank.y, 270, 620, tank.radius);
  assert.ok(tankPath.length > 1, 'Tank path must detour around the 1-tile gap rather than going straight through');
  for (const wp of tankPath) {
    assert.ok(
      world.pathing.isPointWalkable(0, wp.x, wp.y, tank.radius),
      `Tank waypoint (${wp.x.toFixed(1)}, ${wp.y.toFixed(1)}) must have full Tank radius clearance`
    );
  }
  world.commandUnits(0, [tank.id], { type: ORDER_TYPES.MOVE, x: 270, y: 620 });
  stepSeconds(world, 6.0, 0.1);
  assert.ok(
    Math.hypot(tank.x - 270, tank.y - 620) < 16,
    `Tank must route around 1-tile gap and reach destination (pos=${tank.x.toFixed(1)},${tank.y.toFixed(1)})`
  );
  assert.equal(tank.order, ORDER_TYPES.IDLE, 'Tank should settle cleanly to IDLE after arrival');

  // 2. Ultralisk (r=17) and Roach (r=12) also route around the 1-tile gap without getting stuck
  const ultra = world._createUnitEntity(0, 'tank', 270, 770);
  ultra.radius = 17;
  ultra.moveSpeed = 78;
  world.commandUnits(0, [ultra.id], { type: ORDER_TYPES.MOVE, x: 270, y: 620 });
  stepSeconds(world, 5.5, 0.1);
  assert.ok(
    Math.hypot(ultra.x - 270, ultra.y - 620) < 18,
    `Ultralisk-sized unit (r=17) must route around 1-tile gap and arrive (pos=${ultra.x.toFixed(1)},${ultra.y.toFixed(1)})`
  );

  // 3. Small unit (Marine, r=9) CAN still walk directly through the 1-tile gap
  const marine = world._createUnitEntity(0, 'marine', 270, 760);
  const marinePath = world.pathing.findPath(0, marine.x, marine.y, 270, 620, marine.radius);
  assert.equal(marinePath.length, 1, 'Marine (r=9) should still take straight line through a 1-tile gap');
  world.commandUnits(0, [marine.id], { type: ORDER_TYPES.MOVE, x: 270, y: 620 });
  stepSeconds(world, 3.0, 0.1);
  assert.ok(
    Math.hypot(marine.x - 270, marine.y - 620) < 14,
    `Marine must pass straight through 1-tile gap (pos=${marine.x.toFixed(1)},${marine.y.toFixed(1)})`
  );

  // 4. 2-tile (40px) gap between buildings: Ultralisk (r=17) passes straight through along the centerline
  const world2 = new GameWorld({
    team0Faction: 'swarm',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
  });
  world2.teams[0].minerals = 5000;
  world2.teams[0].gas = 5000;
  // Pool (3x3) at cols 9..11 (x=180..240) and Pool (3x3) at cols 14..16 (x=280..340) -> 2-tile gap cols 12..13 (x=240..280)
  assert.equal(world2.buildStructureOnTile(0, 'pool', 9, 34).ok, true);
  assert.equal(world2.buildStructureOnTile(0, 'pool', 14, 34).ok, true);
  completeAllBuildings(world2);

  const realUltra = world2._createUnitEntity(0, 'ultralisk', 260, 770);
  const ultraGapPath = world2.pathing.findPath(0, realUltra.x, realUltra.y, 260, 620, realUltra.radius);
  assert.equal(ultraGapPath.length, 1, 'Ultralisk (r=17) should go straight through a 2-tile (40px) gap');
  world2.commandUnits(0, [realUltra.id], { type: ORDER_TYPES.MOVE, x: 260, y: 620 });
  stepSeconds(world2, 3.0, 0.1);
  assert.ok(
    Math.hypot(realUltra.x - 260, realUltra.y - 620) < 14,
    `Ultralisk must pass cleanly through 2-tile gap (pos=${realUltra.x.toFixed(1)},${realUltra.y.toFixed(1)})`
  );
  assert.ok(
    realUltra.x > 245 && realUltra.x < 275,
    `Ultralisk should travel through the 2-tile corridor instead of detouring (x=${realUltra.x.toFixed(1)})`
  );

  // 5. Building placed 1 tile from map border blocks Tank from squeezing along col 0
  const edgeRes = world2.buildStructureOnTile(0, 'biopod', 1, 35);
  assert.equal(edgeRes.ok, true, edgeRes.reason);
  completeAllBuildings(world2);
  const edgeTank = world2._createUnitEntity(0, 'roach', 22, 780);
  const edgePath = world2.pathing.findPath(0, edgeTank.x, edgeTank.y, 22, 660, edgeTank.radius);
  assert.ok(
    edgePath.some((wp) => wp.x >= 60),
    'Roach (r=12) must route around the right side of a building placed 1 tile from left map border'
  );

  // 6. Placing a new building next to an existing building pushes a pinched large unit out to clear space
  const world3 = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
  });
  world3.teams[0].minerals = 5000;
  world3.teams[0].gas = 5000;
  assert.equal(world3.buildStructureOnTile(0, 'barracks', 10, 34).ok, true);
  completeAllBuildings(world3);
  const pinchedTank = world3._createUnitEntity(0, 'tank', 274, 710);
  assert.equal(world3.pathing.isPointWalkable(0, pinchedTank.x, pinchedTank.y, pinchedTank.radius), true);
  // Build second Barracks at col 14 -> creates a 1-tile gap right where pinchedTank was standing
  assert.equal(world3.buildStructureOnTile(0, 'barracks', 14, 34).ok, true);
  assert.equal(
    world3.pathing.isPointWalkable(0, pinchedTank.x, pinchedTank.y, pinchedTank.radius),
    true,
    `Pinched tank must be popped out of the newly created 1-tile gap (pos=${pinchedTank.x.toFixed(1)},${pinchedTank.y.toFixed(1)})`
  );

  // 7. Ordering a Tank directly into a 1-tile gap walks cleanly to the nearest clear spot and stops IDLE
  const gapGoalTank = world3._createUnitEntity(0, 'tank', 270, 780);
  world3.commandUnits(0, [gapGoalTank.id], { type: ORDER_TYPES.MOVE, x: 270, y: 710 });
  stepSeconds(world3, 3.0, 0.1);
  assert.equal(gapGoalTank.order, ORDER_TYPES.IDLE, 'Tank ordered into unreachable 1-tile gap must settle cleanly to IDLE');
  assert.equal(
    world3.pathing.isPointWalkable(0, gapGoalTank.x, gapGoalTank.y, gapGoalTank.radius),
    true,
    'Tank must stop at a clearance-valid spot outside the 1-tile gap'
  );

  // 8. Large unit approaching a 3x3 building from the north targets the north edge (not far south edge)
  const cc0 = world3.entities.find((e) => e.team === 0 && e.isMainBase);
  const northPath = world3.pathing.findPath(0, cc0.x, cc0.y - 80, cc0.x, cc0.y, 14);
  assert.ok(northPath.length >= 1);
  assert.ok(
    northPath[northPath.length - 1].y < cc0.y,
    `Large unit north of 3x3 HQ must target north edge, not route around to south (got y=${northPath[northPath.length - 1].y}, hq.y=${cc0.y})`
  );

  // 9. Large unit manually spawned inside a 1-tile gap escapes smoothly into open space and reaches goal
  const trappedTank = world3._createUnitEntity(0, 'tank', 270, 710);
  world3.commandUnits(0, [trappedTank.id], { type: ORDER_TYPES.MOVE, x: 270, y: 620 });
  stepSeconds(world3, 4.0, 0.1);
  assert.ok(
    Math.hypot(trappedTank.x - 270, trappedTank.y - 620) < 16,
    `Tank starting inside a 1-tile gap must escape cleanly and reach destination (pos=${trappedTank.x.toFixed(1)},${trappedTank.y.toFixed(1)})`
  );
});

test('Landscape dual-panel: clicking Set Warp child span keeps settingRally active and does not exit inspector', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  class MockEl {
    constructor(tagName = 'div', id = '') {
      this.tagName = tagName.toUpperCase();
      this.id = id;
      this.parentNode = null;
      this.children = [];
      this.dataset = {};
      this.style = { cssText: '' };
      this._listeners = new Map();
      this._classes = new Set();
      this._innerHTML = '';
      this.textContent = '';
      this.title = '';
      this.disabled = false;
      this.isConnected = false;
      this.classList = {
        add: (...cls) => cls.forEach((c) => this._classes.add(c)),
        remove: (...cls) => cls.forEach((c) => this._classes.delete(c)),
        toggle: (c, force) => {
          if (force === undefined) {
            if (this._classes.has(c)) this._classes.delete(c);
            else this._classes.add(c);
          } else if (force) {
            this._classes.add(c);
          } else {
            this._classes.delete(c);
          }
        },
        contains: (c) => this._classes.has(c),
      };
    }
    set className(val) {
      this._classes = new Set(String(val || '').split(/\s+/).filter(Boolean));
    }
    get className() {
      return Array.from(this._classes).join(' ');
    }
    set innerHTML(val) {
      for (const ch of this.children) {
        ch.parentNode = null;
        ch._setConnected(false);
      }
      this.children = [];
      this._innerHTML = String(val || '');
      // Create a representative child <span> so clicking inner text simulates real browser event target detachment
      if (this._innerHTML.includes('<span')) {
        const span = new MockEl('span');
        this.appendChild(span);
      }
    }
    get innerHTML() {
      return this._innerHTML;
    }
    _setConnected(flag) {
      this.isConnected = flag;
      for (const ch of this.children) ch._setConnected(flag);
    }
    appendChild(child) {
      child.parentNode = this;
      child._setConnected(this.isConnected);
      this.children.push(child);
      return child;
    }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    matches(selector) {
      const parts = selector.split(',').map((s) => s.trim());
      for (const p of parts) {
        if (p.startsWith('.') && this._classes.has(p.slice(1))) return true;
        if (p.toUpperCase() === this.tagName) return true;
      }
      return false;
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.matches(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelector(selector) {
      for (const ch of this.children) {
        if (ch.matches(selector)) return ch;
        const found = ch.querySelector(selector);
        if (found) return found;
      }
      return null;
    }
    querySelectorAll() {
      return [];
    }
    setAttribute() {}
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    dispatchClick() {
      const path = [];
      let cur = this;
      while (cur) {
        path.push(cur);
        cur = cur.parentNode;
      }
      let stopped = false;
      const evt = {
        target: this,
        composedPath: () => path,
        stopPropagation: () => {
          stopped = true;
        },
      };
      for (const node of path) {
        for (const fn of node._listeners.get('click') || []) {
          fn(evt);
        }
        if (stopped) break;
      }
    }
  }

  try {
    const byId = new Map();
    const reg = (tag, id) => {
      const el = new MockEl(tag, id);
      el._setConnected(true);
      byId.set(id, el);
      return el;
    };
    const panelBase = reg('div', 'panel-base');
    const baseContent = reg('div', 'base-content');
    panelBase.appendChild(baseContent);
    reg('div', 'panel-army');
    reg('button', 'tab-base');
    reg('button', 'tab-army');
    reg('div', 'arena-prompt-chip');
    reg('span', 'arena-prompt-text');
    reg('button', 'btn-prompt-cancel');

    globalThis.document = {
      getElementById: (id) => byId.get(id) || null,
      createElement: (tag) => new MockEl(tag),
      querySelectorAll: () => [],
      addEventListener: () => {},
    };
    globalThis.window = {
      matchMedia: () => ({ matches: true }),
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    const hud = new HUDController({});
    const sanctum = {
      id: 'b_sanctum_1',
      kind: ENTITY_KINDS.BUILDING,
      team: 0,
      factionId: 'lotus',
      typeId: 'sanctum',
      isMainBase: false,
      isConstructed: true,
      hp: 500,
      maxHp: 500,
      shield: 350,
      maxShield: 350,
      tileW: 3,
      tileH: 3,
      queue: [],
    };
    const snapshot = {
      viewerTeam: 0,
      factionId: 'lotus',
      status: MATCH_STATUS.PLAYING,
      teamState: { minerals: 300, gas: 100, supplyUsed: 5, supplyCap: 22, upgrades: [] },
      entities: [sanctum],
    };
    hud._latestSnapshot = snapshot;
    hud.selectBuilding(sanctum.id);

    // Simulate landscape workflow: user focused Army tab and armed an ability, then clicks Set Warp on left panel
    hud.setActiveTab('army', true);
    hud.uiState.targetingAbility = { kind: 'command', abilityId: 'chrono', name: 'Chrono' };
    hud._updateBasePanel(snapshot);

    const rallyBtn = hud._inspectorRefs?.rallyBtn;
    assert.ok(rallyBtn, 'Lotus Dojo inspector must render Set Warp button');
    const innerSpan = rallyBtn.children[0];
    assert.ok(innerSpan, 'Set Warp button must contain inner span element');

    // Click the inner <span> (which gets detached when rallyBtn.innerHTML updates to "Tap Aura...")
    innerSpan.dispatchClick();
    assert.equal(innerSpan.isConnected, false, 'Old span was detached by innerHTML update');
    assert.equal(hud.uiState.settingRally, true, 'Set Warp must stay active in landscape mode');
    assert.equal(hud.uiState.selectedBuildingId, sanctum.id, 'Inspector must remain on Lotus Dojo');
    assert.equal(hud.uiState.baseSubMode, 'building', 'Must not jump back to construct menu');
    assert.equal(hud.uiState.activeTab, 'base', 'Clicking Set Warp in landscape must focus Base tab');
    assert.equal(hud.uiState.targetingAbility, null, 'Clicking Set Warp must clear stale ability targeting');

    // Clicking Set Warp a second time cancels settingRally without leaving the inspector
    rallyBtn.children[0].dispatchClick();
    assert.equal(hud.uiState.settingRally, false, 'Second click on Set Warp toggles off cleanly');
    assert.equal(hud.uiState.selectedBuildingId, sanctum.id, 'Inspector stays open after cancelling Set Warp');

    // Clicking empty background of panelBase still exits inspector back to Construction
    panelBase.dispatchClick();
    assert.equal(hud.uiState.selectedBuildingId, null, 'Empty sidebar background click exits inspector');
    assert.equal(hud.uiState.baseSubMode, 'construct', 'Empty sidebar background click returns to Construction');
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('Tutorial edge popups: beacon stays on board-edge targets and map tag arrow tracks target accurately', () => {
  // 1. Wide/desktop viewport with ambient margins: edge-of-board pills center directly over target
  const wideLeft = computeTutorialMapTagLayout(
    {
      x: 187,
      y: 320,
      ringRadiusPx: 20,
      arenaLeft: 180,
      arenaRight: 540,
      arenaTop: 0,
      arenaBottom: 640,
      viewportWidth: 720,
      viewportHeight: 640,
    },
    { w: 140, h: 34 },
    null
  );
  assert.equal(wideLeft.left, 117, 'Desktop viewport should center pill using ambient left margin');
  assert.equal(wideLeft.left + wideLeft.arrowX, 187, 'Arrow tip must point straight at left-edge target');
  assert.equal(wideLeft.placeBelow, false);

  const wideRight = computeTutorialMapTagLayout(
    {
      x: 533,
      y: 320,
      ringRadiusPx: 20,
      arenaLeft: 180,
      arenaRight: 540,
      arenaTop: 0,
      arenaBottom: 640,
      viewportWidth: 720,
      viewportHeight: 640,
    },
    { w: 140, h: 34 },
    null
  );
  assert.equal(wideRight.left, 463, 'Desktop viewport should center pill using ambient right margin');
  assert.equal(wideRight.left + wideRight.arrowX, 533, 'Arrow tip must point straight at right-edge target');

  // 2. Narrow mobile viewport: pill clamps inside viewport and arrow slides to the target edge
  const narrowLeft = computeTutorialMapTagLayout(
    {
      x: 7,
      y: 320,
      ringRadiusPx: 20,
      arenaLeft: 0,
      arenaRight: 360,
      arenaTop: 0,
      arenaBottom: 640,
      viewportWidth: 360,
      viewportHeight: 640,
    },
    { w: 140, h: 34 },
    null
  );
  assert.equal(narrowLeft.left, 6, 'Narrow viewport clamps pill inside left padding');
  assert.equal(narrowLeft.arrowX, 12, 'Arrow slides to left edge of pill instead of staying centered 70px away');

  const narrowRight = computeTutorialMapTagLayout(
    {
      x: 353,
      y: 320,
      ringRadiusPx: 20,
      arenaLeft: 0,
      arenaRight: 360,
      arenaTop: 0,
      arenaBottom: 640,
      viewportWidth: 360,
      viewportHeight: 640,
    },
    { w: 140, h: 34 },
    null
  );
  assert.equal(narrowRight.left, 214, 'Narrow viewport clamps pill inside right padding');
  assert.equal(narrowRight.arrowX, 128, 'Arrow slides to right edge of pill toward right-edge target');

  // 3. Top-edge & banner avoidance: flips below when top edge or top banner blocks space above
  const topEdge = computeTutorialMapTagLayout(
    {
      x: 180,
      y: 12,
      ringRadiusPx: 20,
      arenaLeft: 0,
      arenaRight: 360,
      arenaTop: 0,
      arenaBottom: 640,
      viewportWidth: 360,
      viewportHeight: 640,
    },
    { w: 140, h: 34 },
    { pos: 'bottom', top: 550, bottom: 632 }
  );
  assert.equal(topEdge.placeBelow, true, 'Top-edge target must flip popup below beacon');
  assert.equal(topEdge.top, 36, 'Flipped popup sits directly below beacon ring');

  const nearTopBanner = computeTutorialMapTagLayout(
    {
      x: 180,
      y: 110,
      ringRadiusPx: 20,
      arenaLeft: 0,
      arenaRight: 360,
      arenaTop: 0,
      arenaBottom: 640,
      viewportWidth: 360,
      viewportHeight: 640,
    },
    { w: 140, h: 34 },
    { pos: 'top', top: 8, bottom: 92 }
  );
  assert.equal(nearTopBanner.placeBelow, true, 'Target right below top tutorial banner must flip below');
  assert.ok(nearTopBanner.top >= 96, `Popup top (${nearTopBanner.top}) must not overlap top banner`);

  const nearBottomBanner = computeTutorialMapTagLayout(
    {
      x: 180,
      y: 590,
      ringRadiusPx: 20,
      arenaLeft: 0,
      arenaRight: 360,
      arenaTop: 0,
      arenaBottom: 640,
      viewportWidth: 360,
      viewportHeight: 640,
    },
    { w: 140, h: 34 },
    { pos: 'bottom', top: 540, bottom: 632 }
  );
  assert.equal(nearBottomBanner.placeBelow, false, 'Target near bottom banner stays above');
  assert.ok(
    nearBottomBanner.top + 34 <= 536,
    `Popup bottom (${nearBottomBanner.top + 34}) must stay above bottom banner`
  );

  // 4. ArenaRenderer._drawTutorialBeacon must not push edge coordinates inward (e.g. flank Gold at x=10 or x=530)
  const noop = () => {};
  const mockCtx = {
    save: noop,
    restore: noop,
    beginPath: noop,
    arc: noop,
    stroke: noop,
  };
  const mockCanvas = {
    width: 720,
    height: 640,
    clientWidth: 720,
    clientHeight: 640,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 720, height: 640 }),
    getContext: () => mockCtx,
  };
  const renderer = new ArenaRenderer(mockCanvas);
  renderer.resize();
  renderer._drawTutorialBeacon(mockCtx, { x: 10, y: 480, label: 'Mid Gold (+12)' }, 0, 1.0);
  const leftScreen = renderer.getTutorialBeaconScreenPos();
  assert.ok(leftScreen, 'Renderer must publish beacon screen position');
  assert.ok(
    Math.abs(leftScreen.x - (renderer.offsetX + 10 * renderer.scale)) < 0.01,
    `Left-edge beacon screen x (${leftScreen.x}) must match exact world x=10 without 22px clamping`
  );
  assert.equal(leftScreen.viewportWidth, 720);
  assert.equal(leftScreen.viewportHeight, 640);

  renderer._beaconSmooth = null;
  renderer._drawTutorialBeacon(mockCtx, { x: WORLD_WIDTH - 10, y: 480, label: 'Mid Gold (+12)' }, 0, 2.0);
  const rightScreen = renderer.getTutorialBeaconScreenPos();
  assert.ok(
    Math.abs(rightScreen.x - (renderer.offsetX + (WORLD_WIDTH - 10) * renderer.scale)) < 0.01,
    `Right-edge beacon screen x (${rightScreen.x}) must match exact world x=${WORLD_WIDTH - 10}`
  );

  // 5. TutorialController gather_gold beacon points directly at edge Gold crystal (not clamped 20px inward)
  const w1 = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
    tutorialMode: true,
  });
  setupTutorialWorld(w1, 'part1_building');
  const tut1 = new TutorialController(w1, 'vanguard', 'part1_building');
  while (tut1.currentStep && tut1.currentStep.id !== 'gather_gold') {
    tut1.skipStep(w1);
  }
  const goldBeacon = tut1.getState({ activeTab: 'army', selectedUnitIds: new Set() }).beacon;
  assert.ok(goldBeacon, 'gather_gold must emit a beacon');
  assert.ok(
    goldBeacon.x <= 12 || goldBeacon.x >= WORLD_WIDTH - 12,
    `gather_gold beacon x (${goldBeacon.x}) must sit directly on flank edge Gold crystal, not clamped to 30`
  );
});

test('Tutorial early enemy HQ kill: every chapter completes cleanly and main loop never freezes on throttled frame', () => {
  // 1. Destroying enemy HQ on step 1 of every chapter must immediately complete that chapter without throwing
  for (const part of TUTORIAL_PARTS) {
    const world = new GameWorld({
      team0Faction: part.faction,
      team1Faction: part.enemyFaction,
      mapId: 'twin_bridges',
      tutorialMode: !part.noAssistance,
    });
    if (!part.noAssistance) {
      setupTutorialWorld(world, part.id);
    }
    const tut = new TutorialController(world, part.faction, part.id);
    const enemyHq = world.entities.find((e) => e.team === 1 && e.isMainBase && !e.isDead);
    assert.ok(enemyHq, `Expected enemy HQ in ${part.id}`);
    enemyHq.hp = 0;
    enemyHq.isDead = true;
    world.update(0.1);
    assert.equal(world.status, MATCH_STATUS.ENDED);
    assert.equal(world.winnerTeam, 0);

    const res = tut.update(world, {});
    assert.equal(res.advanced, true, `${part.id}: must advance immediately on early HQ kill`);
    assert.equal(res.finished, true, `${part.id}: must finish immediately on early HQ kill`);
    assert.equal(res.partCompleted, true, `${part.id}: must mark partCompleted on early HQ kill`);
    assert.equal(res.nextPartId, getNextTutorialPartId(part.id));
  }

  // 2. Regression check on src/main.js: match-end must bypass 100ms tutorial poll throttle and never freeze loop
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const mainSrc = readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(
    mainSrc,
    /const matchEndedNow = this\.world\.status === MATCH_STATUS\.ENDED;\s*if \(this\.tutorial && \(matchEndedNow \|\| nowMs - this\._lastTutorialPollMs >= 100\)\)/,
    'main.js must poll tutorial.update() immediately on the exact frame the match ends (bypassing 100ms throttle)'
  );
  assert.match(
    mainSrc,
    /this\._endedFramePainted && !tutorialPendingEnd/,
    'main.js must not short-circuit _startLoop before tutorial finishes handling MATCH_STATUS.ENDED'
  );
  assert.match(
    mainSrc,
    /if \(matchEnded && this\.currentSnapshot\)\s*\{\s*this\._endedFramePainted = false;\s*this\.hud\.updateFromSnapshot\(this\.currentSnapshot\);\s*\}/,
    'Dismissing tutorial after match end must unfreeze and reveal post-match summary'
  );
});
