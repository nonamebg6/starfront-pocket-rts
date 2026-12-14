import test from 'node:test';
import assert from 'node:assert/strict';

import {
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
  getBuildingDef,
  getFaction,
  getUnitDef,
} from '../src/data/factions.js';
import { MAP_LIST, MAPS, getMap } from '../src/data/maps.js';
import { GameWorld } from '../src/sim/GameWorld.js';
import { TutorialController } from '../src/ui/TutorialController.js';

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

  // Placing an expansion HQ unlocks expansionRadiusTiles (6) around it for other buildings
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

  // Sudden Death elimination on HQ kill during overtime (210..270s)
  const team1Hq = world.entities.find((e) => e.team === 1 && e.isMainBase);
  team1Hq.hp = 0;
  team1Hq.isDead = true;
  world.update(0.1);
  assert.equal(world.status, MATCH_STATUS.ENDED);
  assert.equal(world.winnerTeam, 0);
  assert.equal(world.winReason, 'sudden_death');

  // 2. Tiebreaker resolution (270..285s): lower-HP HQ dies or higher-HP wins at 285s
  const tbWorld = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'volcano_basin',
  });
  const hq0 = tbWorld.entities.find((e) => e.team === 0 && e.isMainBase);
  const hq1 = tbWorld.entities.find((e) => e.team === 1 && e.isMainBase);
  // Give Team 1 HQ lower HP so Team 0 clearly wins tiebreaker drain
  hq1.hp = 900;

  stepSeconds(tbWorld, 271, 1.0);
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

  // Battlecruiser yamato deals 220 - armor AoE damage
  const bc = world._createUnitEntity(0, 'battlecruiser', 270, 500);
  const targetUltra = world._createUnitEntity(1, 'ultralisk', 270, 420); // armor 3 -> 220 - 3 = 217 dmg
  const ultraStartHp = targetUltra.hp;
  const yamRes = world.useUnitAbility(0, [bc.id], 'yamato', {
    x: targetUltra.x,
    y: targetUltra.y,
  });
  assert.equal(yamRes.ok, true);
  assert.equal(targetUltra.hp, ultraStartHp - (220 - 3));

  // Roach tunnel_regen: burrows for 3s and heals ~85 HP (placed out of tank/bc range)
  const roach = world._createUnitEntity(1, 'roach', 50, 220); // off creep & away from team 0 units
  roach.hp = 50;
  const tunRes = world.useUnitAbility(1, [roach.id], 'tunnel_regen');
  assert.equal(tunRes.ok, true);
  assert.equal(roach.isBurrowed, true);
  stepSeconds(world, 3.1, 0.1);
  assert.equal(roach.isBurrowed, false);
  assert.ok(roach.hp >= 134, `Roach should heal ~85 HP (got ${roach.hp})`);

  // Mutalisk bounce (hits primary + 2 bounced targets within 68px)
  const muta = world._createUnitEntity(1, 'mutalisk', 140, 480);
  const m1 = world._createUnitEntity(0, 'marine', 140, 440);
  const m2 = world._createUnitEntity(0, 'marine', 175, 440);
  const m3 = world._createUnitEntity(0, 'marine', 210, 440);
  world.fog.update(world);
  world.commandUnits(1, [muta.id], { type: ORDER_TYPES.ATTACK_TARGET, targetId: m1.id });
  world.update(0.1);
  assert.ok(m1.hp < m1.maxHp, 'Mutalisk must hit primary target');
  assert.ok(m2.hp < m2.maxHp, 'Mutalisk glaive must bounce to 2nd target');
  assert.ok(m3.hp < m3.maxHp, 'Mutalisk glaive must bounce to 3rd target');

  // Ultralisk frenzy_roar: +45% speed & +2 armor
  const ultra = world._createUnitEntity(1, 'ultralisk', 270, 480);
  const baseUltraSpeed = world.combat.getEffectiveMoveSpeed(world, ultra);
  const baseUltraArmor = world.combat.getEffectiveArmor(world, ultra);
  assert.equal(world.useUnitAbility(1, [ultra.id], 'frenzy_roar').ok, true);
  assert.ok(world.combat.getEffectiveMoveSpeed(world, ultra) > baseUltraSpeed * 1.4);
  assert.equal(world.combat.getEffectiveArmor(world, ultra), baseUltraArmor + 2);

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

test('Interactive Tutorial Mode: progresses through all 9 steps, scales enemy damage, and skips tiebreaker timeout', () => {
  const world = new GameWorld({
    team0Faction: 'vanguard',
    team1Faction: 'swarm',
    mapId: 'twin_bridges',
    tutorialMode: true,
  });
  const tut = new TutorialController(world, 'vanguard');

  assert.equal(world.teams[0].minerals, 350, 'Tutorial starts with 350 minerals');
  assert.equal(tut.getState().stepId, 'build_supply');

  // Step 1: Build Supply Depot
  const depotRes = world.buildStructureOnTile(0, 'depot', 16, 39);
  assert.equal(depotRes.ok, true, depotRes.reason);
  assert.equal(tut.update(world).state.stepId, 'build_gas');

  // Step 2: Build Refinery on Team 0 home gas geyser
  const homeGas = world.resources.find((r) => r.kind === 'gas' && r.y > WORLD_HEIGHT * 0.6);
  assert.ok(homeGas);
  const refRes = world.buildStructureOnTile(0, 'refinery', Math.floor(homeGas.x / TILE_SIZE), Math.floor(homeGas.y / TILE_SIZE));
  assert.equal(refRes.ok, true, refRes.reason);
  assert.equal(tut.update(world).state.stepId, 'build_prod');

  // Step 3: Build Barracks
  const raxRes = world.buildStructureOnTile(0, 'barracks', 12, 34);
  assert.equal(raxRes.ok, true, raxRes.reason);
  assert.equal(tut.update(world).state.stepId, 'train_units');

  // Step 4: Train 3 Marines
  completeAllBuildings(world);
  world.teams[0].minerals = 500;
  for (let i = 0; i < 3; i++) {
    assert.equal(world.trainUnit(0, raxRes.building.id, 'marine').ok, true);
  }
  stepSeconds(world, 12.0, 0.1);
  assert.equal(tut.update(world).state.stepId, 'move_army');

  // Step 5: Move Marines to Watchtower
  const marines = world.entities.filter((e) => e.team === 0 && e.typeId === 'marine' && !e.isDead);
  assert.ok(marines.length >= 3);
  world.commandUnits(0, marines.map((m) => m.id), {
    type: ORDER_TYPES.MOVE,
    x: world.watchtower.x,
    y: world.watchtower.y,
  });
  stepSeconds(world, 5.0, 0.1);
  const stepAfterMove = tut.update(world);
  assert.ok(
    stepAfterMove.state.stepId === 'capture_watchtower' || stepAfterMove.state.stepId === 'use_power',
    `Expected capture_watchtower or use_power (got ${stepAfterMove.state.stepId})`
  );

  // Step 6: Hold Watchtower until captured
  if (tut.getState().stepId === 'capture_watchtower') {
    stepSeconds(world, 2.0, 0.1);
    assert.equal(world.watchtower.ownerTeam, 0);
    assert.equal(tut.update(world).state.stepId, 'use_power');
  }
  assert.ok(world.teams[0].energy >= 50, 'Entering use_power should top up energy >= 50');

  // Step 7: Use Radar Scan -> advances to win_skirmish & spawns enemy patrol
  const enemyHq = world.entities.find((e) => e.team === 1 && e.isMainBase);
  assert.equal(world.useCommandAbility(0, 'scanner_sweep', { x: enemyHq.x, y: enemyHq.y }).ok, true);
  tut.onPlayerCommand({ type: 'command_ability', abilityId: 'scanner_sweep' });
  const stepAfterScan = tut.update(world);
  assert.equal(stepAfterScan.state.stepId, 'win_skirmish');
  assert.ok(tut._patrolIds.length >= 2, 'Entering win_skirmish must spawn enemy patrol');

  // Step 8: Defeat spawned patrol
  for (const pid of tut._patrolIds) {
    const p = world.getEntityById(pid);
    if (p) {
      p.hp = 0;
      p.isDead = true;
    }
  }
  world.update(0.1);
  assert.equal(tut.update(world).state.stepId, 'destroy_hq');

  // Verify no timeout past tiebreaker max time
  world.time = MATCH_TIMING.TIEBREAKER_MAX_SEC + 15;
  world.update(0.1);
  assert.equal(world.status, MATCH_STATUS.PLAYING);
  assert.equal(world.phase, MATCH_PHASE.REGULATION);

  // Step 9: Destroy Enemy HQ -> Tutorial finishes with Victory!
  enemyHq.hp = 0;
  enemyHq.isDead = true;
  world.update(0.1);
  assert.equal(world.status, MATCH_STATUS.ENDED);
  assert.equal(world.winnerTeam, 0);
  const finalRes = tut.update(world);
  assert.equal(finalRes.finished, true);
  assert.equal(finalRes.state.active, false);

  // Verify Swarm skipStep() & dismiss()
  const swarmWorld = new GameWorld({
    team0Faction: 'swarm',
    team1Faction: 'vanguard',
    mapId: 'twin_bridges',
    tutorialMode: true,
  });
  const swarmTut = new TutorialController(swarmWorld, 'swarm');
  assert.ok(swarmTut.getState().title.includes('Bio-Pod'));
  swarmTut.skipStep(swarmWorld);
  assert.equal(swarmTut.getState().stepId, 'build_gas');
  swarmTut.dismiss();
  assert.equal(swarmTut.getState().active, false);
});
