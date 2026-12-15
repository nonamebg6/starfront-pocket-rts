#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = {
  pkg: path.join(ROOT_DIR, 'package.json'),
  constants: path.join(ROOT_DIR, 'src', 'data', 'constants.js'),
  indexHtml: path.join(ROOT_DIR, 'index.html'),
  sw: path.join(ROOT_DIR, 'sw.js'),
};

const args = new Set(process.argv.slice(2));
const fromHook = args.has('--from-hook');
const shouldStage = args.has('--stage') || fromHook;
const bumpType = args.has('--major')
  ? 'major'
  : args.has('--minor')
    ? 'minor'
    : args.has('--build-only')
      ? 'build-only'
      : 'patch';

function git(gitArgs, allowFail = false) {
  try {
    return execFileSync('git', gitArgs, {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (err) {
    if (allowFail) return '';
    throw err;
  }
}

function parseBuildFromConstants(src) {
  const verMatch = src.match(/export const APP_VERSION = '(\d+\.\d+\.\d+)';/);
  const buildMatch = src.match(/export const APP_BUILD = (\d+);/);
  if (!verMatch || !buildMatch) {
    throw new Error('Could not parse APP_VERSION / APP_BUILD in src/data/constants.js');
  }
  return {
    version: verMatch[1],
    build: Number.parseInt(buildMatch[1], 10),
  };
}

function incrementSemver(version, type) {
  const [maj, min, pat] = version.split('.').map((n) => Number.parseInt(n, 10));
  if (type === 'major') return `${maj + 1}.0.0`;
  if (type === 'minor') return `${maj}.${min + 1}.0`;
  if (type === 'patch') return `${maj}.${min}.${pat + 1}`;
  return version;
}

if (fromHook) {
  // Skip during merge commits
  const gitDir = git(['rev-parse', '--git-dir'], true);
  if (gitDir && existsSync(path.resolve(ROOT_DIR, gitDir, 'MERGE_HEAD'))) {
    process.exit(0);
  }

  // Skip if nothing is staged
  const staged = git(['diff', '--cached', '--name-only'], true);
  if (!staged) {
    process.exit(0);
  }

  // Skip double-bumping if APP_BUILD was already incremented vs HEAD
  const headConstants = git(['show', 'HEAD:src/data/constants.js'], true);
  const currentConstants = readFileSync(FILES.constants, 'utf8');
  if (headConstants) {
    try {
      const headInfo = parseBuildFromConstants(headConstants);
      const curInfo = parseBuildFromConstants(currentConstants);
      if (curInfo.build > headInfo.build) {
        process.exit(0);
      }
    } catch {
      // Fall through and bump normally
    }
  }
}

const constantsSrc = readFileSync(FILES.constants, 'utf8');
const { version: oldVersion, build: oldBuild } = parseBuildFromConstants(constantsSrc);
const nextVersion = incrementSemver(oldVersion, bumpType);
const nextBuild = oldBuild + 1;
const nextLabel = `v${nextVersion} · Build ${nextBuild}`;

// 1. Update src/data/constants.js
const updatedConstants = constantsSrc
  .replace(
    /export const APP_VERSION = '\d+\.\d+\.\d+';/,
    `export const APP_VERSION = '${nextVersion}';`
  )
  .replace(
    /export const APP_BUILD = \d+;/,
    `export const APP_BUILD = ${nextBuild};`
  );
writeFileSync(FILES.constants, updatedConstants, 'utf8');

// 2. Update package.json
const pkgSrc = readFileSync(FILES.pkg, 'utf8');
const updatedPkg = pkgSrc.replace(
  /"version":\s*"\d+\.\d+\.\d+"/,
  `"version": "${nextVersion}"`
);
writeFileSync(FILES.pkg, updatedPkg, 'utf8');

// 3. Update index.html fallback badge
const htmlSrc = readFileSync(FILES.indexHtml, 'utf8');
const updatedHtml = htmlSrc.replace(
  /(<span id="guide-version-badge" class="guide-version-badge">)[^<]*(<\/span>)/,
  `$1${nextLabel}$2`
);
writeFileSync(FILES.indexHtml, updatedHtml, 'utf8');

// 4. Update sw.js CACHE_NAME
const swSrc = readFileSync(FILES.sw, 'utf8');
const swMatch = swSrc.match(/const CACHE_NAME = 'starfront-pocket-v(\d+)';/);
let nextCacheName = null;
if (swMatch) {
  const nextCacheNum = Number.parseInt(swMatch[1], 10) + 1;
  nextCacheName = `starfront-pocket-v${nextCacheNum}`;
  const updatedSw = swSrc.replace(
    /const CACHE_NAME = 'starfront-pocket-v\d+';/,
    `const CACHE_NAME = '${nextCacheName}';`
  );
  writeFileSync(FILES.sw, updatedSw, 'utf8');
}

if (shouldStage) {
  git(['add', 'package.json', 'src/data/constants.js', 'index.html', 'sw.js']);
}

console.log(
  `[version-bump] ${oldVersion} (Build ${oldBuild}) -> ${nextVersion} (Build ${nextBuild})${
    nextCacheName ? ` · SW ${nextCacheName}` : ''
  }`
);
