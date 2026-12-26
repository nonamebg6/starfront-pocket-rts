import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  ENTITY_KINDS,
  GRID_COLS,
  GRID_ROWS,
  MATCH_STATUS,
  ORDER_TYPES,
} from '../src/data/constants.js';
import { FACTION_LIST, getFaction, resolveFactionId } from '../src/data/factions.js';
import { MAP_LIST, resolveMapId } from '../src/data/maps.js';
import { GameWorld } from '../src/sim/GameWorld.js';
import {
  AICommander,
  AI_DIFFICULTY_IDS,
  AI_PERSONALITY_IDS,
  resolveDifficulty,
  resolvePersonality,
} from '../src/ai/AICommander.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');

function collectJsFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectJsFiles(full));
    } else if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.mjs'))) {
      out.push(full);
    }
  }
  return out.sort();
}

function stripCommentsAndStrings(src) {
  // Replace comments and template/string literals with spaces while preserving import specifiers via separate regex
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ');
}

function parseExports(source) {
  const clean = stripCommentsAndStrings(source);
  const exports = new Set();

  // export function foo / export async function foo / export class Bar / export const|let|var baz
  const declRe = /\bexport\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g;
  let m;
  while ((m = declRe.exec(clean)) !== null) {
    exports.add(m[1]);
  }

  // export default ...
  if (/\bexport\s+default\b/.test(clean)) {
    exports.add('default');
  }

  // export { a, b as c }
  const braceRe = /\bexport\s*\{([^}]+)\}/g;
  while ((m = braceRe.exec(clean)) !== null) {
    const parts = m[1].split(',');
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const asMatch = /^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/.exec(trimmed);
      exports.add(asMatch ? asMatch[2] : trimmed);
    }
  }

  return exports;
}

function parseImports(source) {
  const clean = stripCommentsAndStrings(source);
  const imports = [];

  // Match static import statements: import <clause> from '<specifier>';
  const importRe = /(?:^|[;\n])\s*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g;
  let m;
  while ((m = importRe.exec(clean)) !== null) {
    const clause = m[1].trim();
    const specifier = m[2].trim();
    const symbols = [];
    let isNamespace = false;

    if (clause.startsWith('*')) {
      isNamespace = true;
    } else {
      // Check named block { ... }
      const braceMatch = /\{([^}]*)\}/.exec(clause);
      if (braceMatch) {
        for (const item of braceMatch[1].split(',')) {
          const t = item.trim();
          if (!t) continue;
          const asMatch = /^([A-Za-z_$][\w$]*)\s+as\s+[A-Za-z_$][\w$]*$/.exec(t);
          symbols.push(asMatch ? asMatch[1] : t);
        }
      }
      // Check default import before comma or brace
      const withoutBrace = clause.replace(/\{[^}]*\}/, '').replace(/,/g, '').trim();
      if (withoutBrace && !withoutBrace.startsWith('*')) {
        symbols.push('default');
      }
    }

    imports.push({ specifier, symbols, isNamespace });
  }

  // Side-effect imports: import './foo.js'
  const sideEffectRe = /(?:^|[;\n])\s*import\s+['"]([^'"]+)['"]/g;
  while ((m = sideEffectRe.exec(clean)) !== null) {
    imports.push({ specifier: m[1].trim(), symbols: [], isNamespace: false });
  }

  return imports;
}

const MATCHUPS = [
  ['twin_bridges', 'vanguard', 'swarm'],
  ['twin_bridges', 'swarm', 'vanguard'],
  ['twin_bridges', 'lotus', 'vanguard'],
  ['volcano_basin', 'vanguard', 'swarm'],
  ['volcano_basin', 'swarm', 'vanguard'],
  ['volcano_basin', 'lotus', 'swarm'],
  ['astro_deck', 'vanguard', 'swarm'],
  ['astro_deck', 'swarm', 'vanguard'],
  ['astro_deck', 'swarm', 'lotus'],
];

for (const [mapId, f0, f1] of MATCHUPS) {
  test(`AICommander 280s simulation on ${mapId}: ${f0} vs ${f1}`, () => {
    const world = new GameWorld({
      team0Faction: f0,
      team1Faction: f1,
      mapId,
    });
    const ai0 = new AICommander(world, {
      team: 0,
      difficulty: 'commander',
      personality: 'balanced',
    });
    const ai1 = new AICommander(world, {
      team: 1,
      difficulty: 'commander',
      personality: 'aggressive',
    });

    const fac0 = getFaction(f0);
    const fac1 = getFaction(f1);

    const tracker = [0, 1].map(() => ({
      scoutedBeyondHome: false,
      builtSupply: false,
      builtGas: false,
      builtProduction: false,
      builtTech: false,
    }));

    const getProdSet = (fid) =>
      new Set(
        fid === 'vanguard'
          ? ['barracks', 'factory', 'starport']
          : fid === 'lotus'
            ? ['sanctum', 'astralhall', 'pagoda']
            : ['pool', 'warren', 'hydraden', 'spire']
      );
    const getTechSet = (fid) =>
      new Set(
        fid === 'vanguard'
          ? ['techlab', 'factory', 'starport']
          : fid === 'lotus'
            ? ['meditation', 'astralhall', 'pagoda']
            : ['evo', 'warren', 'hydraden', 'spire']
      );
    const prodSet0 = getProdSet(f0);
    const techSet0 = getTechSet(f0);
    const prodSet1 = getProdSet(f1);
    const techSet1 = getTechSet(f1);

    const prodSets = [prodSet0, prodSet1];
    const techSets = [techSet0, techSet1];
    const factions = [fac0, fac1];

    const dt = 0.1;
    const maxSteps = 2800; // 280s

    for (let step = 0; step < maxSteps; step++) {
      if (world.status === MATCH_STATUS.ENDED) break;

      ai0.update(dt);
      ai1.update(dt);
      world.update(dt);

      for (const e of world.entities) {
        assert.ok(
          Number.isFinite(e.x) && Number.isFinite(e.y) && Number.isFinite(e.hp),
          `Invalid entity state (${e.id} ${e.typeId}): x=${e.x}, y=${e.y}, hp=${e.hp}`
        );
        if (e.kind === ENTITY_KINDS.BUILDING) {
          assert.ok(
            e.tileX >= 0 &&
              e.tileY >= 0 &&
              e.tileX + e.tileW <= GRID_COLS &&
              e.tileY + e.tileH <= GRID_ROWS,
            `Building ${e.typeId} out of bounds at (${e.tileX},${e.tileY})`
          );
          const tr = tracker[e.team];
          const fac = factions[e.team];
          if (e.typeId === fac.supplyBuilding) tr.builtSupply = true;
          if (e.typeId === fac.gasBuilding) tr.builtGas = true;
          if (prodSets[e.team].has(e.typeId)) tr.builtProduction = true;
          if (techSets[e.team].has(e.typeId)) tr.builtTech = true;
        }
      }

      // Check scouting Fog of War: team reveals watchtower or opponent half of map
      const wt = world.watchtower;
      if (world.isWorldVisibleToTeam(0, wt.x, wt.y) || world.isWorldVisibleToTeam(0, 270, 200)) {
        tracker[0].scoutedBeyondHome = true;
      }
      if (world.isWorldVisibleToTeam(1, wt.x, wt.y) || world.isWorldVisibleToTeam(1, 270, 760)) {
        tracker[1].scoutedBeyondHome = true;
      }
    }

    for (const team of [0, 1]) {
      const tr = tracker[team];
      const stats = world.teams[team].stats;
      assert.equal(tr.scoutedBeyondHome, true, `Team ${team} (${world.teamFactions[team]}) on ${mapId} must scout FoW`);
      assert.equal(tr.builtSupply, true, `Team ${team} on ${mapId} must build supply`);
      assert.equal(tr.builtGas, true, `Team ${team} on ${mapId} must build gas extractor`);
      assert.equal(tr.builtProduction, true, `Team ${team} on ${mapId} must build production`);
      assert.equal(tr.builtTech, true, `Team ${team} on ${mapId} must build tech`);
      assert.ok(stats.unitsTrained > 0, `Team ${team} on ${mapId} must train units`);
    }

    const totalDamage = world.teams[0].stats.damageDealt + world.teams[1].stats.damageDealt;
    assert.ok(totalDamage > 0, `${mapId} (${f0} vs ${f1}): AI armies must battle (damageDealt=${totalDamage})`);
  });
}

test('AICommander resolvePersonality handles random, explicit styles, and unsafe keys', () => {
  assert.deepEqual(
    [...AI_PERSONALITY_IDS].sort(),
    ['aggressive', 'balanced', 'faction', 'macro', 'tech', 'turtle']
  );
  assert.equal(resolvePersonality('aggressive'), 'aggressive');
  assert.equal(resolvePersonality('faction'), 'faction');
  assert.equal(resolvePersonality('macro'), 'macro');
  assert.equal(resolvePersonality('tech'), 'tech');
  assert.equal(resolvePersonality('turtle'), 'turtle');
  assert.equal(resolvePersonality('random', () => 0.0), AI_PERSONALITY_IDS[0]);
  assert.equal(
    resolvePersonality('random', () => 0.99),
    AI_PERSONALITY_IDS[AI_PERSONALITY_IDS.length - 1]
  );
  assert.equal(resolvePersonality('__proto__'), 'balanced');
  assert.equal(resolvePersonality('nonexistent'), 'balanced');

  const world = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  const randomAi = new AICommander(world, { team: 1, difficulty: 'veteran', personality: 'random', rng: () => 0.65 });
  assert.equal(randomAi.requestedPersonality, 'random');
  assert.ok(AI_PERSONALITY_IDS.includes(randomAi.personality));
  assert.ok(randomAi.getPersonalityLabel().length > 0);
  assert.equal(randomAi.getDifficultyLabel(), 'Veteran');
});

test('Rematch random resolution keeps random requests and excludes previous picks', () => {
  const samples = [0, 0.01, 0.25, 0.5, 0.75, 0.999];

  for (const prev of FACTION_LIST.map((f) => f.id)) {
    for (const r of samples) {
      const next = resolveFactionId('random', () => r, prev);
      assert.notEqual(next, prev, `Random faction rematch must differ from ${prev}`);
    }
  }

  for (const prev of MAP_LIST.map((m) => m.id)) {
    for (const r of samples) {
      const next = resolveMapId('random', () => r, prev);
      assert.notEqual(next, prev, `Random map rematch must differ from ${prev}`);
    }
  }

  for (const prev of AI_PERSONALITY_IDS) {
    for (const r of samples) {
      const next = resolvePersonality('random', () => r, prev);
      assert.notEqual(next, prev, `Random personality rematch must differ from ${prev}`);
    }
  }

  for (const prev of AI_DIFFICULTY_IDS) {
    for (const r of samples) {
      const next = resolveDifficulty('random', () => r, prev);
      assert.notEqual(next, prev, `Random difficulty rematch must differ from ${prev}`);
    }
  }

  // AICommander retains requested random settings while rolling distinct rematch picks
  const world = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  const firstAi = new AICommander(world, {
    team: 1,
    difficulty: 'random',
    personality: 'random',
    rng: () => 0.0,
  });
  assert.equal(firstAi.requestedDifficulty, 'random');
  assert.equal(firstAi.requestedPersonality, 'random');

  const rematchAi = new AICommander(world, {
    team: 1,
    difficulty: firstAi.requestedDifficulty,
    personality: firstAi.requestedPersonality,
    rng: () => 0.0,
    excludeDifficulty: firstAi.difficulty,
    excludePersonality: firstAi.personality,
  });
  assert.equal(rematchAi.requestedDifficulty, 'random');
  assert.equal(rematchAi.requestedPersonality, 'random');
  assert.notEqual(rematchAi.difficulty, firstAi.difficulty);
  assert.notEqual(rematchAi.personality, firstAi.personality);
});

test('AICommander 5 personalities exhibit genuinely distinct openings and playstyles', () => {
  function runProfile(personality, maxSec = 170) {
    const world = new GameWorld({
      team0Faction: 'vanguard',
      team1Faction: 'vanguard',
      mapId: 'twin_bridges',
    });
    const ai = new AICommander(world, { team: 1, difficulty: 'commander', personality });
    let firstPushTime = null;
    let firstExpandTime = null;
    let firstTier3Time = null;
    let maxDef = 0;
    let maxWorkers = 0;
    let maxArmySupply = 0;

    for (let s = 0; s < maxSec * 10; s++) {
      if (world.status === MATCH_STATUS.ENDED) break;
      ai.update(0.1);
      world.update(0.1);

      const own = world.entities.filter((e) => !e.isDead && e.hp > 0 && e.team === 1);
      const blds = own.filter((e) => e.kind === ENTITY_KINDS.BUILDING);
      const units = own.filter((e) => e.kind === ENTITY_KINDS.UNIT);
      const workers = units.filter((u) => u.isWorker && !u.isMule);
      const combat = units.filter((u) => !u.isWorker);
      const armySup = combat.reduce((sum, u) => sum + (u.supplyCost || 1), 0);

      maxWorkers = Math.max(maxWorkers, workers.length);
      maxArmySupply = Math.max(maxArmySupply, armySup);
      maxDef = Math.max(maxDef, blds.filter((b) => b.isStaticDefense).length);

      if (firstPushTime === null && (ai.posture === 'PUSH' || ai.posture === 'COUNTER_ATTACK')) {
        firstPushTime = world.time;
      }
      if (firstExpandTime === null && blds.filter((b) => b.isMainBase).length >= 2) {
        firstExpandTime = world.time;
      }
      if (firstTier3Time === null && blds.some((b) => b.typeId === 'starport')) {
        firstTier3Time = world.time;
      }
    }
    return {
      firstPushTime,
      firstExpandTime,
      firstTier3Time,
      maxDef,
      maxWorkers,
      maxArmySupply,
      mineralsHarvested: world.teams[1].stats.mineralsHarvested,
    };
  }

  const rusher = runProfile('aggressive');
  const macro = runProfile('macro');
  const tech = runProfile('tech');
  const fortress = runProfile('turtle');

  // Rusher attacks much earlier than Macro, Tech, and Fortress
  assert.ok(rusher.firstPushTime !== null && rusher.firstPushTime < 85, `Rusher must push early (got ${rusher.firstPushTime})`);
  assert.ok(macro.firstPushTime === null || rusher.firstPushTime < macro.firstPushTime - 25, 'Rusher pushes much earlier than Macro');
  assert.ok(fortress.firstPushTime === null || rusher.firstPushTime < fortress.firstPushTime - 35, 'Rusher pushes much earlier than Fortress');

  // Macro takes an early Gold Expansion and out-mines Rusher
  assert.ok(macro.firstExpandTime !== null && macro.firstExpandTime < 85, `Macro must fast-expand (got ${macro.firstExpandTime})`);
  assert.ok(macro.maxWorkers >= 11, `Macro trains extra workers (got ${macro.maxWorkers})`);
  assert.ok(macro.mineralsHarvested > rusher.mineralsHarvested * 1.5, 'Macro harvests far more minerals than Rusher');

  // Tech rushes Tier-3 (Starport) promptly
  assert.ok(tech.firstTier3Time !== null && tech.firstTier3Time < 115, `Tech must reach Starport quickly (got ${tech.firstTier3Time})`);

  // Fortress builds heavier static defenses and amasses a much larger army before pushing
  assert.ok(fortress.maxDef >= 3, `Fortress must build heavy static defense (got ${fortress.maxDef})`);
  assert.ok(fortress.maxDef > rusher.maxDef, 'Fortress builds more static defense than Rusher');
  assert.ok(fortress.maxArmySupply > rusher.maxArmySupply, 'Fortress builds a larger late-game army than Rusher');
});

test('AICommander skill ladder: Recruit is beginner-friendly and higher tiers defeat lower tiers', () => {
  // 1. Recruit respects weak/beginner caps (5 workers, no Tier-3, no upgrades, no expansion, capped army)
  const soloWorld = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'vanguard', mapId: 'twin_bridges' });
  const recruitAi = new AICommander(soloWorld, { team: 1, difficulty: 'recruit', personality: 'macro' });
  let maxRecruitWorkers = 0;
  let builtTier3 = false;
  let builtExpansion = false;
  for (let s = 0; s < 1600; s++) {
    if (soloWorld.status === MATCH_STATUS.ENDED) break;
    recruitAi.update(0.1);
    soloWorld.update(0.1);
    const own = soloWorld.entities.filter((e) => !e.isDead && e.hp > 0 && e.team === 1);
    const workers = own.filter((e) => e.kind === ENTITY_KINDS.UNIT && e.isWorker && !e.isMule);
    const blds = own.filter((e) => e.kind === ENTITY_KINDS.BUILDING);
    maxRecruitWorkers = Math.max(maxRecruitWorkers, workers.length);
    if (blds.some((b) => b.typeId === 'starport')) builtTier3 = true;
    if (blds.filter((b) => b.isMainBase).length >= 2) builtExpansion = true;
  }
  assert.equal(maxRecruitWorkers, 5, 'Recruit stays capped at 5 workers');
  assert.equal(builtTier3, false, 'Recruit never builds Tier-3');
  assert.equal(builtExpansion, false, 'Recruit never takes Gold expansions');
  assert.equal(soloWorld.teams[1].upgrades.length, 0, 'Recruit never researches upgrades');

  // 2. Monotonic mirror duels across skill tiers
  function duel(d0, d1, faction) {
    const w = new GameWorld({ team0Faction: faction, team1Faction: faction, mapId: 'twin_bridges' });
    const a0 = new AICommander(w, { team: 0, difficulty: d0, personality: 'balanced' });
    const a1 = new AICommander(w, { team: 1, difficulty: d1, personality: 'balanced' });
    for (let s = 0; s < 3850; s++) {
      if (w.status === MATCH_STATUS.ENDED) break;
      a0.update(0.1);
      a1.update(0.1);
      w.update(0.1);
    }
    return w.winnerTeam;
  }

  assert.equal(duel('recruit', 'veteran', 'vanguard'), 1, 'Veteran must beat Recruit');
  assert.equal(duel('veteran', 'commander', 'vanguard'), 1, 'Commander must beat Veteran');
  assert.equal(duel('commander', 'grandmaster', 'lotus'), 1, 'Grandmaster must beat Commander');

  // 3. tutorial_easy is excluded from normal random difficulty pool, stays ultra-easy, and loses to Recruit
  assert.equal(AI_DIFFICULTY_IDS.includes('tutorial_easy'), false, 'tutorial_easy must not pollute normal Random difficulty pool');
  assert.equal(resolveDifficulty('tutorial_easy'), 'tutorial_easy');

  const tutWorld = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  const tutAi = new AICommander(tutWorld, { team: 1, difficulty: 'tutorial_easy', personality: 'balanced' });
  assert.equal(tutAi.getDifficultyLabel(), 'Academy Easy');
  let maxPools = 0;
  let builtTier2OrDef = false;
  let trainedCombat = false;
  for (let s = 0; s < 1400; s++) {
    if (tutWorld.status === MATCH_STATUS.ENDED) break;
    tutAi.update(0.1);
    tutWorld.update(0.1);
    const own = tutWorld.entities.filter((e) => !e.isDead && e.hp > 0 && e.team === 1);
    const blds = own.filter((e) => e.kind === ENTITY_KINDS.BUILDING);
    const combat = own.filter((e) => e.kind === ENTITY_KINDS.UNIT && !e.isWorker);
    maxPools = Math.max(maxPools, blds.filter((b) => b.typeId === 'pool').length);
    if (combat.length > 0) trainedCombat = true;
    if (blds.some((b) => b.typeId === 'warren' || b.typeId === 'spire' || b.isStaticDefense)) {
      builtTier2OrDef = true;
    }
  }
  assert.equal(trainedCombat, true, 'tutorial_easy must still build a pool and train units');
  assert.equal(maxPools, 1, 'tutorial_easy must build at most 1 Spawning Pool');
  assert.equal(builtTier2OrDef, false, 'tutorial_easy must never build Tier-2, Tier-3, or static defenses');
  assert.equal(tutWorld.teams[1].upgrades.length, 0, 'tutorial_easy must never research upgrades');

  // Even a Recruit bot beats tutorial_easy cleanly in Vanguard vs Swarm
  const easyDuelWorld = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'swarm', mapId: 'twin_bridges' });
  const recruitPlayer = new AICommander(easyDuelWorld, { team: 0, difficulty: 'recruit', personality: 'balanced' });
  const easyBotEnemy = new AICommander(easyDuelWorld, { team: 1, difficulty: 'tutorial_easy', personality: 'balanced' });
  for (let s = 0; s < 3850; s++) {
    if (easyDuelWorld.status === MATCH_STATUS.ENDED) break;
    recruitPlayer.update(0.1);
    easyBotEnemy.update(0.1);
    easyDuelWorld.update(0.1);
  }
  assert.equal(easyDuelWorld.winnerTeam, 0, 'Recruit-level Vanguard must defeat tutorial_easy Swarm');
});

test('AICommander reactivity is strictly Fog-of-War fair and responds to air threats, losing fights, and repelled attacks', () => {
  // 1. FoW fairness + Air reaction
  const world = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'vanguard', mapId: 'twin_bridges' });
  const ai = new AICommander(world, { team: 1, difficulty: 'commander', personality: 'balanced' });

  // Spawn 3 enemy Wraiths hidden in Team 0 base (outside Team 1 Fog of War)
  world._createUnitEntity(0, 'wraith', 270, 820);
  world._createUnitEntity(0, 'wraith', 290, 820);
  world._createUnitEntity(0, 'wraith', 250, 820);
  world.fog.update(world);
  ai._runTacticalAndMicro();
  assert.equal(ai._intel.enemyAirSupply, 0, 'AI must NOT detect hidden air units in Fog of War');
  assert.equal(ai._getReactiveNeeds().needAntiAir, false);

  // Move enemy Wraiths into Team 1 vision near Team 1 base
  for (const e of world.entities) {
    if (e.team === 0 && e.typeId === 'wraith') {
      e.x = 270;
      e.y = 180;
    }
  }
  world.fog.update(world);
  ai._runTacticalAndMicro();
  assert.ok(ai._intel.enemyAirSupply >= 6, 'AI detects visible enemy air supply');
  assert.equal(ai._getReactiveNeeds().needAntiAir, true, 'AI activates anti-air reaction on seeing flyers');

  // 2. Tactical Retreat when outmatched during a PUSH
  const world2 = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'vanguard', mapId: 'twin_bridges' });
  const ai2 = new AICommander(world2, { team: 1, difficulty: 'commander', personality: 'balanced' });
  world2.time = 80;
  const attackers = [
    world2._createUnitEntity(1, 'marine', 270, 620),
    world2._createUnitEntity(1, 'marine', 285, 620),
    world2._createUnitEntity(1, 'marine', 255, 620),
    world2._createUnitEntity(1, 'marine', 270, 635),
  ];
  // Overwhelming visible enemy force right in front of attackers
  for (let i = 0; i < 4; i++) {
    world2._createUnitEntity(0, 'tank', 240 + i * 20, 690);
  }
  world2.fog.update(world2);
  ai2.posture = 'PUSH';
  ai2._postureEnteredAt = 70;
  ai2._pushUnitIds = new Set(attackers.map((u) => u.id));
  ai2._pushCommittedSupply = 4;
  ai2._runTacticalAndMicro();
  assert.equal(ai2.posture, 'RETREAT', 'AI must tactically retreat when heavily outmatched in enemy half');
  assert.equal(attackers[0].order, ORDER_TYPES.MOVE, 'Retreating units must disengage with MOVE order');

  // 3. Reactive Counter-Attack after cleanly repelling an attack
  const world3 = new GameWorld({ team0Faction: 'vanguard', team1Faction: 'vanguard', mapId: 'twin_bridges' });
  const ai3 = new AICommander(world3, { team: 1, difficulty: 'commander', personality: 'balanced' });
  world3.time = 90;
  for (let i = 0; i < 12; i++) {
    world3._createUnitEntity(1, 'marine', 220 + (i % 6) * 18, 220 + Math.floor(i / 6) * 18);
  }
  ai3.posture = 'DEFEND';
  ai3._defendPeakThreatSupply = 6;
  ai3._lastPushEndTime = 0;
  world3.fog.update(world3);
  ai3._runTacticalAndMicro();
  assert.equal(ai3.posture, 'COUNTER_ATTACK', 'AI must launch a counter-attack after repelling a real assault');
});

test('AICommander By Race (faction) style adapts strategy to each race signature strengths', () => {
  function runRace(factionId, maxSec = 165) {
    const world = new GameWorld({
      team0Faction: 'vanguard',
      team1Faction: factionId,
      mapId: 'twin_bridges',
    });
    const ai = new AICommander(world, { team: 1, difficulty: 'commander', personality: 'faction' });
    let firstPushTime = null;
    const peakUnits = {};

    for (let s = 0; s < maxSec * 10; s++) {
      if (world.status === MATCH_STATUS.ENDED) break;
      ai.update(0.1);
      world.update(0.1);

      const units = world.entities.filter(
        (e) => !e.isDead && e.hp > 0 && e.team === 1 && e.kind === ENTITY_KINDS.UNIT && !e.isWorker
      );
      for (const u of units) {
        const cnt = units.filter((x) => x.typeId === u.typeId).length;
        peakUnits[u.typeId] = Math.max(peakUnits[u.typeId] || 0, cnt);
      }
      if (firstPushTime === null && (ai.posture === 'PUSH' || ai.posture === 'COUNTER_ATTACK')) {
        firstPushTime = world.time;
      }
    }

    return {
      label: ai.getPersonalityLabel(),
      signature: ai.factionSignature,
      firstPushTime,
      peakUnits,
      upgrades: [...world.teams[1].upgrades],
    };
  }

  const van = runRace('vanguard');
  const swm = runRace('swarm');
  const lot = runRace('lotus');

  assert.equal(van.label, 'Vanguard Siege');
  assert.equal(van.signature, 'vanguard_siege');
  assert.equal(swm.label, 'Swarm Overrun');
  assert.equal(swm.signature, 'swarm_overrun');
  assert.equal(lot.label, 'Lotus Ascendant');
  assert.equal(lot.signature, 'lotus_warp');

  // Swarm Overrun applies earliest pressure with Buglings
  assert.ok(swm.firstPushTime !== null && swm.firstPushTime < van.firstPushTime, 'Swarm Overrun pushes earlier than Vanguard Siege');
  assert.ok((swm.peakUnits.bugling || 0) >= 6, 'Swarm Overrun opens with Bugling flood');

  // Vanguard Siege fields Bio-Mech (Marines + Medics + Siege Tanks)
  assert.ok((van.peakUnits.marine || 0) >= 6 && (van.peakUnits.medic || 0) >= 2, 'Vanguard Siege builds Marine+Medic core');
  assert.ok((van.peakUnits.tank || 0) >= 1, 'Vanguard Siege fields Siege Tanks');

  // Lotus Ascendant fields AoE Lotus Sages and prioritizes Chi Shield upgrades
  assert.ok((lot.peakUnits.sage || 0) >= 1, 'Lotus Ascendant fields Lotus Sages');
  assert.ok(lot.upgrades.includes('harmonic_barrier'), 'Lotus Ascendant prioritizes Harmonic Barrier shields');
});

test('Static ES-module import audit across every file in src/', async () => {
  const requiredDirs = ['data', 'sim', 'ai', 'audio', 'net', 'render', 'input', 'ui'];
  for (const dir of requiredDirs) {
    assert.equal(
      fs.existsSync(path.join(SRC_DIR, dir)),
      true,
      `Missing expected src/${dir} directory`
    );
  }
  assert.equal(fs.existsSync(path.join(SRC_DIR, 'main.js')), true, 'Missing src/main.js');

  const files = collectJsFiles(SRC_DIR);
  assert.ok(files.length >= 12, `Expected all src modules to exist, found ${files.length}`);

  const exportsByFile = new Map();
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    exportsByFile.set(file, parseExports(src));
  }

  for (const file of files) {
    const rel = path.relative(ROOT_DIR, file);

    // 1. V8 ES-module syntax check via `node --check`
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });

    // 2. Static relative import resolution + exported symbol verification
    const src = fs.readFileSync(file, 'utf8');
    const imports = parseImports(src);
    for (const imp of imports) {
      if (!imp.specifier.startsWith('.')) continue; // built-in or external
      const resolved = path.resolve(path.dirname(file), imp.specifier);
      assert.equal(
        fs.existsSync(resolved),
        true,
        `${rel}: broken import "${imp.specifier}" -> ${resolved} does not exist`
      );

      const targetExports = exportsByFile.get(resolved) || parseExports(fs.readFileSync(resolved, 'utf8'));
      for (const sym of imp.symbols) {
        assert.equal(
          targetExports.has(sym),
          true,
          `${rel}: imports missing symbol "${sym}" from "${imp.specifier}"`
        );
      }
    }

    // 3. Runtime Node ESM import check for all non-DOM modules (and SoundEngine/NetClient/ArenaRenderer/InputController)
    if (!rel.endsWith('main.js') && !rel.endsWith('HUDController.js')) {
      const mod = await import(pathToFileURL(file).href);
      assert.ok(mod && typeof mod === 'object', `${rel} failed dynamic ESM import`);
    }
  }
});
