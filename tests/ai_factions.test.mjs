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
} from '../src/data/constants.js';
import { getFaction } from '../src/data/factions.js';
import { GameWorld } from '../src/sim/GameWorld.js';
import { AICommander } from '../src/ai/AICommander.js';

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
