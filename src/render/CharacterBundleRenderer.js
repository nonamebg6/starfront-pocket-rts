import { sampleAttackAnimProgress } from '../data/attackTiming.js';

const DEFAULT_VIEWBOX = Object.freeze({ x: -6, y: -6, w: 36, h: 36 });
const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const FILL_ATTR_RE = /\bfill=(["'])(?!none\b|transparent\b)[^"']*\1/gi;

const CUBIC_PRESETS = Object.freeze({
  ease: Object.freeze([0.25, 0.1, 0.25, 1.0]),
  'ease-in': Object.freeze([0.42, 0.0, 1.0, 1.0]),
  'ease-out': Object.freeze([0.0, 0.0, 0.58, 1.0]),
  'ease-in-out': Object.freeze([0.42, 0.0, 0.58, 1.0]),
});

const NEUTRAL_STATE = Object.freeze({
  dx: 0,
  dy: 0,
  rotate: 0,
  scale: 1,
  opacity: 1,
  color: '',
});

const SQUAD_BUNDLE_PATH = '/assets/characters/lotus/monk_lotus_squad_bundle.json';
const LOTUS_ENEMY_BUNDLE_PATH = '/assets/characters/lotus/monk_lotus_enemy_squad_bundle.json';
const LOTUS_APEX_BUNDLE_PATH = '/assets/characters/lotus/lotus_apex_squad_bundle.json';
const VANGUARD_BUNDLE_PATH = '/assets/characters/vanguard/vanguard_squad_bundle.json';
const SWARM_BUNDLE_PATH = '/assets/characters/swarm/swarm_squad_bundle.json';

const VANGUARD_BUILDINGS_PATH = '/assets/buildings/vanguard/vanguard_buildings_bundle.json';
const SWARM_BUILDINGS_PATH = '/assets/buildings/swarm/swarm_buildings_bundle.json';
const LOTUS_BUILDINGS_PATH = '/assets/buildings/lotus/lotus_buildings_bundle.json';
const ARENAS_BUNDLE_PATH = '/assets/maps/arenas_bundle.json';

const OUTLINE_OUTER_DIRS = Object.freeze(
  Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI * 2) / 8;
    return Object.freeze([Math.cos(a), Math.sin(a)]);
  })
);
const OUTLINE_INNER_DIRS = Object.freeze(
  Array.from({ length: 4 }, (_, i) => {
    const a = (i * Math.PI * 2) / 4 + Math.PI / 4;
    return Object.freeze([Math.cos(a), Math.sin(a)]);
  })
);

function yieldToMainThread() {
  return new Promise((resolve) => {
    if (
      typeof requestAnimationFrame === 'function' &&
      (typeof document === 'undefined' || document.visibilityState !== 'hidden')
    ) {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/**
 * Registry of animated Gemini Flow character bundles across all 3 factions.
 * Supports both standalone `bundleType: "character"` JSONs and shared
 * `bundleType: "squad"` JSONs (matching by `characterId`, `typeId`, or `characterName`).
 */
export const CHARACTER_BUNDLES = Object.freeze({
  // ---- Lotus Monks Baseline (preserved 96px / 16 frames) ----
  initiate: Object.freeze({
    src: SQUAD_BUNDLE_PATH,
    enemySrc: LOTUS_ENEMY_BUNDLE_PATH,
    typeId: 'initiate',
    characterId: 'unit-mxw4ei09-iuf',
    enemyCharacterId: 'unit-my3kxoxj-7-ab9',
    characterName: 'Worker Monk Empty',
    worldSize: 52,
    frameSize: 96,
    framesPerAnim: 16,
    bob: false,
  }),
  initiate_crystal: Object.freeze({
    src: SQUAD_BUNDLE_PATH,
    enemySrc: LOTUS_ENEMY_BUNDLE_PATH,
    typeId: 'initiate_crystal',
    characterId: 'ai-mxutd6jp',
    enemyCharacterId: 'unit-my3kxoxj-5-c8g',
    characterName: 'Worker Monk Full Crystals',
    worldSize: 52,
    frameSize: 96,
    framesPerAnim: 16,
    bob: false,
  }),
  initiate_gas: Object.freeze({
    src: SQUAD_BUNDLE_PATH,
    enemySrc: LOTUS_ENEMY_BUNDLE_PATH,
    typeId: 'initiate_gas',
    characterId: 'unit-mxw671e6-oe0',
    enemyCharacterId: 'unit-my3kxoxj-6-e3o',
    characterName: 'Worker Monk Full Gas',
    worldSize: 52,
    frameSize: 96,
    framesPerAnim: 16,
    bob: false,
  }),
  acolyte: Object.freeze({
    src: SQUAD_BUNDLE_PATH,
    enemySrc: LOTUS_ENEMY_BUNDLE_PATH,
    typeId: 'acolyte',
    characterId: 'ai-mxw6pbs7',
    enemyCharacterId: 'unit-my3kxoxj-4-5ri',
    characterName: 'Monk Acolyte',
    worldSize: 52,
    frameSize: 96,
    framesPerAnim: 16,
    bob: false,
  }),
  channeler: Object.freeze({
    src: SQUAD_BUNDLE_PATH,
    enemySrc: LOTUS_ENEMY_BUNDLE_PATH,
    typeId: 'channeler',
    characterId: 'ai-mxw9p8on',
    enemyCharacterId: 'unit-my3kxoxj-3-yug',
    characterName: 'Monk Channeler',
    worldSize: 56,
    frameSize: 96,
    framesPerAnim: 16,
    bob: false,
  }),

  // ---- Lotus Monks Apex (from unified 8-unit Monk Lotus squad bundle) ----
  sage: Object.freeze({
    src: SQUAD_BUNDLE_PATH,
    enemySrc: LOTUS_ENEMY_BUNDLE_PATH,
    typeId: 'sage',
    characterId: 'ai-mxwh8juv',
    enemyCharacterId: 'unit-my3kxoxj-2-v4g',
    characterName: 'Lotus Monk',
    worldSize: 60,
    frameSize: 96,
    framesPerAnim: 16,
    bob: false,
  }),
  skymonk: Object.freeze({
    src: SQUAD_BUNDLE_PATH,
    enemySrc: LOTUS_ENEMY_BUNDLE_PATH,
    typeId: 'skymonk',
    characterId: 'ai-mxwitdu7',
    enemyCharacterId: 'unit-my3kxoxj-1-qz1',
    characterName: 'Sky Monk',
    worldSize: 60,
    frameSize: 96,
    framesPerAnim: 16,
    bob: true,
  }),
  avatar: Object.freeze({
    src: SQUAD_BUNDLE_PATH,
    enemySrc: LOTUS_ENEMY_BUNDLE_PATH,
    typeId: 'avatar',
    characterId: 'ai-mxwkck6d',
    enemyCharacterId: 'unit-my3kxoxj-0-p8o',
    characterName: 'Astral Avatar',
    worldSize: 78,
    frameSize: 96,
    framesPerAnim: 16,
    bob: true,
  }),

  // ---- Vanguard Mechs (80px / 10 frames) ----
  scv: Object.freeze({
    src: VANGUARD_BUNDLE_PATH,
    typeId: 'scv',
    characterName: 'Worker Bot',
    worldSize: 50,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  scv_crystal: Object.freeze({
    src: VANGUARD_BUNDLE_PATH,
    typeId: 'scv_crystal',
    characterName: 'Worker Bot (Crystals)',
    worldSize: 50,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  scv_gas: Object.freeze({
    src: VANGUARD_BUNDLE_PATH,
    typeId: 'scv_gas',
    characterName: 'Worker Bot (Gas)',
    worldSize: 50,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  mule: Object.freeze({
    src: VANGUARD_BUNDLE_PATH,
    typeId: 'mule',
    characterName: 'Mega Worker',
    worldSize: 52,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  mule_crystal: Object.freeze({
    src: VANGUARD_BUNDLE_PATH,
    typeId: 'mule_crystal',
    characterName: 'Mega Worker (Crystals)',
    worldSize: 52,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  mule_gas: Object.freeze({
    src: VANGUARD_BUNDLE_PATH,
    typeId: 'mule_gas',
    characterName: 'Mega Worker (Gas)',
    worldSize: 52,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  marine: Object.freeze({
    src: VANGUARD_BUNDLE_PATH,
    typeId: 'marine',
    characterName: 'Marine',
    worldSize: 50,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  medic: Object.freeze({
    src: VANGUARD_BUNDLE_PATH,
    typeId: 'medic',
    characterName: 'Medic',
    worldSize: 52,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  tank: Object.freeze({
    src: VANGUARD_BUNDLE_PATH,
    typeId: 'tank',
    characterName: 'Mecha Tank',
    worldSize: 62,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  tank_sieged: Object.freeze({
    src: VANGUARD_BUNDLE_PATH,
    typeId: 'tank_sieged',
    characterName: 'Mecha Tank (Sieged)',
    worldSize: 62,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  wraith: Object.freeze({
    src: VANGUARD_BUNDLE_PATH,
    typeId: 'wraith',
    characterName: 'Interceptor',
    worldSize: 56,
    frameSize: 80,
    framesPerAnim: 10,
    bob: true,
  }),
  battlecruiser: Object.freeze({
    src: VANGUARD_BUNDLE_PATH,
    typeId: 'battlecruiser',
    characterName: 'Dreadnought',
    worldSize: 76,
    frameSize: 80,
    framesPerAnim: 10,
    bob: true,
  }),

  // ---- Verdant Mutants (80px / 10 frames) ----
  drone: Object.freeze({
    src: SWARM_BUNDLE_PATH,
    typeId: 'drone',
    characterName: 'Root-Tender',
    worldSize: 50,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  drone_crystal: Object.freeze({
    src: SWARM_BUNDLE_PATH,
    typeId: 'drone_crystal',
    characterName: 'Root-Tender (Crystals)',
    worldSize: 50,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  drone_gas: Object.freeze({
    src: SWARM_BUNDLE_PATH,
    typeId: 'drone_gas',
    characterName: 'Root-Tender (Gas)',
    worldSize: 50,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  bugling: Object.freeze({
    src: SWARM_BUNDLE_PATH,
    typeId: 'bugling',
    characterName: 'Thorn-Hound',
    worldSize: 46,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  roach: Object.freeze({
    src: SWARM_BUNDLE_PATH,
    typeId: 'roach',
    characterName: 'Turtle-Boar',
    worldSize: 56,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  roach_burrowed: Object.freeze({
    src: SWARM_BUNDLE_PATH,
    typeId: 'roach_burrowed',
    characterName: 'Turtle-Boar (Burrowed)',
    worldSize: 56,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  hydralisk: Object.freeze({
    src: SWARM_BUNDLE_PATH,
    typeId: 'hydralisk',
    characterName: 'Briar-Viper',
    worldSize: 54,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
  mutalisk: Object.freeze({
    src: SWARM_BUNDLE_PATH,
    typeId: 'mutalisk',
    characterName: 'Canopy-Bat',
    worldSize: 58,
    frameSize: 80,
    framesPerAnim: 10,
    bob: true,
  }),
  ultralisk: Object.freeze({
    src: SWARM_BUNDLE_PATH,
    typeId: 'ultralisk',
    characterName: 'Bramble Behemoth',
    worldSize: 76,
    frameSize: 80,
    framesPerAnim: 10,
    bob: false,
  }),
});

/**
 * Registry of all 29 building bundle entries across Vanguard, Swarm, and Lotus.
 */
export const BUILDING_BUNDLES = Object.freeze({
  // ---- Vanguard Mechs Buildings (10) ----
  cc: Object.freeze({ src: VANGUARD_BUILDINGS_PATH, typeId: 'cc', characterName: 'Citadel Core', frameSize: 128, framesPerAnim: 6 }),
  depot: Object.freeze({ src: VANGUARD_BUILDINGS_PATH, typeId: 'depot', characterName: 'Capacity Vault', frameSize: 96, framesPerAnim: 6 }),
  depot_lowered: Object.freeze({ src: VANGUARD_BUILDINGS_PATH, typeId: 'depot_lowered', characterName: 'Capacity Vault (Lowered)', frameSize: 96, framesPerAnim: 6 }),
  refinery: Object.freeze({ src: VANGUARD_BUILDINGS_PATH, typeId: 'refinery', characterName: 'Gas Rig', frameSize: 96, framesPerAnim: 6 }),
  barracks: Object.freeze({ src: VANGUARD_BUILDINGS_PATH, typeId: 'barracks', characterName: 'Barracks', frameSize: 128, framesPerAnim: 6 }),
  techlab: Object.freeze({ src: VANGUARD_BUILDINGS_PATH, typeId: 'techlab', characterName: 'Tech Lab', frameSize: 96, framesPerAnim: 6 }),
  factory: Object.freeze({ src: VANGUARD_BUILDINGS_PATH, typeId: 'factory', characterName: 'Factory', frameSize: 128, framesPerAnim: 6 }),
  starport: Object.freeze({ src: VANGUARD_BUILDINGS_PATH, typeId: 'starport', characterName: 'Sky Hangar', frameSize: 128, framesPerAnim: 6 }),
  turret: Object.freeze({ src: VANGUARD_BUILDINGS_PATH, typeId: 'turret', characterName: 'Rocket Sentry', frameSize: 96, framesPerAnim: 6, turretFrameSize: 96 }),
  flak: Object.freeze({ src: VANGUARD_BUILDINGS_PATH, typeId: 'flak', characterName: 'Flak Battery', frameSize: 96, framesPerAnim: 6, turretFrameSize: 96 }),

  // ---- Verdant Mutants Buildings (10) ----
  hatchery: Object.freeze({ src: SWARM_BUILDINGS_PATH, typeId: 'hatchery', characterName: 'Heart-Tree', frameSize: 128, framesPerAnim: 6 }),
  biopod: Object.freeze({ src: SWARM_BUILDINGS_PATH, typeId: 'biopod', characterName: 'Amber Lantern', frameSize: 96, framesPerAnim: 6 }),
  extractor: Object.freeze({ src: SWARM_BUILDINGS_PATH, typeId: 'extractor', characterName: 'Root Siphon', frameSize: 96, framesPerAnim: 6 }),
  pool: Object.freeze({ src: SWARM_BUILDINGS_PATH, typeId: 'pool', characterName: 'Briar Nursery', frameSize: 128, framesPerAnim: 6 }),
  evo: Object.freeze({ src: SWARM_BUILDINGS_PATH, typeId: 'evo', characterName: 'Mutagen Grove', frameSize: 96, framesPerAnim: 6 }),
  warren: Object.freeze({ src: SWARM_BUILDINGS_PATH, typeId: 'warren', characterName: 'Moss Burrow', frameSize: 128, framesPerAnim: 6 }),
  hydraden: Object.freeze({ src: SWARM_BUILDINGS_PATH, typeId: 'hydraden', characterName: 'Venom Thicket', frameSize: 128, framesPerAnim: 6 }),
  spire: Object.freeze({ src: SWARM_BUILDINGS_PATH, typeId: 'spire', characterName: 'Apex Canopy', frameSize: 128, framesPerAnim: 6 }),
  spore: Object.freeze({ src: SWARM_BUILDINGS_PATH, typeId: 'spore', characterName: 'Snap-Blossom', frameSize: 96, framesPerAnim: 6, turretFrameSize: 96 }),
  skyspore: Object.freeze({ src: SWARM_BUILDINGS_PATH, typeId: 'skyspore', characterName: 'Sky-Needle', frameSize: 96, framesPerAnim: 6, turretFrameSize: 96 }),

  // ---- Lotus Monks Buildings (9) ----
  monastery: Object.freeze({ src: LOTUS_BUILDINGS_PATH, typeId: 'monastery', characterName: 'Monastery', frameSize: 128, framesPerAnim: 6 }),
  shrine: Object.freeze({ src: LOTUS_BUILDINGS_PATH, typeId: 'shrine', characterName: 'Spirit Shrine', frameSize: 96, framesPerAnim: 6 }),
  chiwell: Object.freeze({ src: LOTUS_BUILDINGS_PATH, typeId: 'chiwell', characterName: 'Chi Well', frameSize: 96, framesPerAnim: 6 }),
  sanctum: Object.freeze({ src: LOTUS_BUILDINGS_PATH, typeId: 'sanctum', characterName: 'Lotus Dojo', frameSize: 128, framesPerAnim: 6 }),
  meditation: Object.freeze({ src: LOTUS_BUILDINGS_PATH, typeId: 'meditation', characterName: 'Meditation Hall', frameSize: 96, framesPerAnim: 6 }),
  astralhall: Object.freeze({ src: LOTUS_BUILDINGS_PATH, typeId: 'astralhall', characterName: 'Astral Hall', frameSize: 128, framesPerAnim: 6 }),
  pagoda: Object.freeze({ src: LOTUS_BUILDINGS_PATH, typeId: 'pagoda', characterName: 'Sky Pagoda', frameSize: 128, framesPerAnim: 6 }),
  obelisk: Object.freeze({ src: LOTUS_BUILDINGS_PATH, typeId: 'obelisk', characterName: 'Lotus Obelisk', frameSize: 96, framesPerAnim: 6, turretFrameSize: 96 }),
  skyobelisk: Object.freeze({ src: LOTUS_BUILDINGS_PATH, typeId: 'skyobelisk', characterName: 'Sky Spire', frameSize: 96, framesPerAnim: 6, turretFrameSize: 96 }),
});

/**
 * Registry of all 3 non-square 540x960 arena map vector bundles.
 */
export const MAP_BUNDLES = Object.freeze({
  twin_bridges: Object.freeze({
    src: ARENAS_BUNDLE_PATH,
    typeId: 'twin_bridges',
    characterName: 'Twin Bridges',
    width: 540,
    height: 960,
  }),
  volcano_basin: Object.freeze({
    src: ARENAS_BUNDLE_PATH,
    typeId: 'volcano_basin',
    characterName: 'Crater Basalt Basin',
    width: 540,
    height: 960,
  }),
  astro_deck: Object.freeze({
    src: ARENAS_BUNDLE_PATH,
    typeId: 'astro_deck',
    characterName: 'Astro-Deck Station',
    width: 540,
    height: 960,
  }),
});

const FACTION_UNIT_BUNDLE_SRC = Object.freeze({
  vanguard: VANGUARD_BUNDLE_PATH,
  swarm: SWARM_BUNDLE_PATH,
  lotus: SQUAD_BUNDLE_PATH,
});

const FACTION_BUILDING_BUNDLE_SRC = Object.freeze({
  vanguard: VANGUARD_BUILDINGS_PATH,
  swarm: SWARM_BUILDINGS_PATH,
  lotus: LOTUS_BUILDINGS_PATH,
});

export function getFactionUnitBundleKeys(factionId) {
  const src = Object.hasOwn(FACTION_UNIT_BUNDLE_SRC, factionId)
    ? FACTION_UNIT_BUNDLE_SRC[factionId]
    : null;
  if (!src) return [];
  return Object.entries(CHARACTER_BUNDLES)
    .filter(([, meta]) => meta.src === src)
    .map(([key]) => key);
}

export function getFactionBuildingBundleKeys(factionId) {
  const src = Object.hasOwn(FACTION_BUILDING_BUNDLE_SRC, factionId)
    ? FACTION_BUILDING_BUNDLE_SRC[factionId]
    : null;
  if (!src) return [];
  return Object.entries(BUILDING_BUNDLES)
    .filter(([, meta]) => meta.src === src)
    .map(([key]) => key);
}

export function resolveUnitBundleKey(u) {
  if (!u || typeof u.typeId !== 'string') return null;
  const base = u.isMule || u.typeId === 'mule' ? 'mule' : u.typeId;
  if (base === 'initiate' || base === 'scv' || base === 'drone' || base === 'mule') {
    const carry =
      u.cargoAmount ?? u.carryAmount ?? u.carryingAmount ?? (u.carryingResource ? 8 : 0);
    if (carry > 0) {
      return u.cargoKind === 'gas' ? `${base}_gas` : `${base}_crystal`;
    }
    return base;
  }
  if (base === 'tank') {
    return u.isSieged ? 'tank_sieged' : 'tank';
  }
  if (base === 'roach') {
    return u.isBurrowed ? 'roach_burrowed' : 'roach';
  }
  return u.typeId;
}

export function resolveBuildingBundleKey(b) {
  if (!b || typeof b.typeId !== 'string') return null;
  if (b.typeId === 'depot' && b.isLowered) return 'depot_lowered';
  return b.typeId;
}

export function extractCharacterFromBundle(raw, meta = {}) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid character or squad bundle: expected JSON object');
  }
  if (raw.bundleType === 'squad' || Array.isArray(raw.characters)) {
    const list = Array.isArray(raw.characters) ? raw.characters : [];
    const targetId = meta.characterId;
    const targetTypeId = meta.typeId;
    const targetName = typeof meta.characterName === 'string'
      ? meta.characterName.trim().toLowerCase()
      : '';
    const match =
      (targetId && list.find((c) => c?.meta?.id === targetId)) ||
      (targetTypeId && list.find((c) => c?.meta?.typeId === targetTypeId)) ||
      (targetName && list.find((c) => String(c?.meta?.name || '').trim().toLowerCase() === targetName)) ||
      (targetTypeId && list.find((c) => c?.meta?.id === targetTypeId)) ||
      null;
    if (!match) {
      throw new Error(`Character "${targetId || targetTypeId || targetName}" not found in squad bundle`);
    }
    return match;
  }
  return raw;
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function cubicBezierSample(p1, p2, u) {
  const inv = 1 - u;
  return 3 * inv * inv * u * p1 + 3 * inv * u * u * p2 + u * u * u;
}

function cubicBezierDeriv(p1, p2, u) {
  const inv = 1 - u;
  return 3 * inv * inv * p1 + 6 * inv * u * (p2 - p1) + 3 * u * u * (1 - p2);
}

function solveCubicBezier(x1, y1, x2, y2, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let u = x;
  for (let i = 0; i < 6; i++) {
    const err = cubicBezierSample(x1, x2, u) - x;
    if (Math.abs(err) < 1e-6) return cubicBezierSample(y1, y2, u);
    const d = cubicBezierDeriv(x1, x2, u);
    if (Math.abs(d) < 1e-6) break;
    u = clamp(u - err / d, 0, 1);
  }
  let lo = 0;
  let hi = 1;
  u = x;
  for (let i = 0; i < 12; i++) {
    const val = cubicBezierSample(x1, x2, u);
    if (Math.abs(val - x) < 1e-5) break;
    if (val < x) lo = u;
    else hi = u;
    u = (lo + hi) * 0.5;
  }
  return cubicBezierSample(y1, y2, u);
}

export function evalEasing(easing, t) {
  const x = clamp(Number(t) || 0, 0, 1);
  if (!easing || easing === 'linear') return x;
  const preset = CUBIC_PRESETS[easing];
  if (preset) {
    return solveCubicBezier(preset[0], preset[1], preset[2], preset[3], x);
  }
  if (typeof easing === 'string' && easing.startsWith('cubic-bezier(')) {
    const nums = easing
      .slice(13, -1)
      .split(',')
      .map((s) => Number(s.trim()));
    if (nums.length === 4 && nums.every(Number.isFinite)) {
      return solveCubicBezier(nums[0], nums[1], nums[2], nums[3], x);
    }
  }
  return x;
}

export function parseViewBox(viewBoxStr) {
  if (typeof viewBoxStr === 'string') {
    const parts = viewBoxStr
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      return { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
    }
  }
  return { ...DEFAULT_VIEWBOX };
}

export function facingRotationOffset(facing) {
  const f = String(facing || 'north').toLowerCase();
  if (f.includes('south') || f.includes('+y')) return -Math.PI / 2;
  if (f.includes('west') || f.includes('-x')) return Math.PI;
  if (f.includes('east') || f.includes('+x')) return 0;
  // Default: Flow character bundles face north (-Y), whereas world angle 0 is east (+X)
  return Math.PI / 2;
}

function buildPartTransformGroup(part, defaultCenter = { x: 12, y: 12 }) {
  const markup = part.svgMarkup || '';
  const tf = part.transform || {};
  const ox = Number(tf.offsetX) || 0;
  const oy = Number(tf.offsetY) || 0;
  const rot = Number(tf.rotation) || 0;
  const sc = Number.isFinite(tf.scale) ? tf.scale : 1;
  const px = Number.isFinite(part.pivot?.x) ? part.pivot.x : defaultCenter.x;
  const py = Number.isFinite(part.pivot?.y) ? part.pivot.y : defaultCenter.y;

  const ops = [];
  if (ox !== 0 || oy !== 0) ops.push(`translate(${ox.toFixed(2)} ${oy.toFixed(2)})`);
  if (rot !== 0) ops.push(`rotate(${rot.toFixed(1)} ${px.toFixed(2)} ${py.toFixed(2)})`);
  if (sc !== 1 || tf.flipX || tf.flipY) {
    const sx = tf.flipX ? -sc : sc;
    const sy = tf.flipY ? -sc : sc;
    ops.push(
      `translate(${px.toFixed(2)} ${py.toFixed(2)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)}) translate(${(-px).toFixed(2)} ${(-py).toFixed(2)})`
    );
  }
  return ops.length > 0 ? `<g transform="${ops.join(' ')}">${markup}</g>` : markup;
}

export function buildStandalonePartSvg(part, viewBoxStr, pixelSize = 96) {
  const raw = part.standaloneSvg;
  if (typeof raw === 'string' && raw.includes('<svg')) {
    return resizeRootSvg(raw, pixelSize);
  }
  const inner = buildPartTransformGroup(part, { x: 12, y: 12 });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelSize}" height="${pixelSize}" viewBox="${viewBoxStr}" overflow="visible" shape-rendering="geometricPrecision">${inner}</svg>`;
}

export function resizeRootSvg(svgStr, pixelSize) {
  const size = Math.max(16, Math.round(Number(pixelSize) || 96));
  return String(svgStr).replace(/<svg\b([^>]*)>/i, (full, attrs) => {
    let next = attrs;
    if (/\bwidth=(["'])[^"']*\1/i.test(next)) {
      next = next.replace(/\bwidth=(["'])[^"']*\1/i, `width="${size}"`);
    } else {
      next += ` width="${size}"`;
    }
    if (/\bheight=(["'])[^"']*\1/i.test(next)) {
      next = next.replace(/\bheight=(["'])[^"']*\1/i, `height="${size}"`);
    } else {
      next += ` height="${size}"`;
    }
    return `<svg${next}>`;
  });
}

export function recolorSvgFill(svgStr, color) {
  if (typeof color !== 'string' || !HEX_COLOR_RE.test(color.trim())) {
    return svgStr;
  }
  const safe = color.trim();
  return String(svgStr).replace(FILL_ATTR_RE, `fill="${safe}"`);
}

export function replaceSvgColor(svgStr, fromHex, toHex) {
  if (
    typeof fromHex !== 'string' ||
    typeof toHex !== 'string' ||
    !HEX_COLOR_RE.test(fromHex.trim()) ||
    !HEX_COLOR_RE.test(toHex.trim())
  ) {
    return svgStr;
  }
  const escaped = fromHex.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\b(fill|stroke)=(["'])${escaped}\\2`, 'gi');
  return String(svgStr).replace(re, `$1=$2${toHex.trim()}$2`);
}

function normalizePartState(raw) {
  if (!raw || typeof raw !== 'object') return NEUTRAL_STATE;
  let color =
    typeof raw.color === 'string' && HEX_COLOR_RE.test(raw.color.trim())
      ? raw.color.trim()
      : '';
  // Flow's per-shape overrides (e.g., Monk Acolyte hit keyframes) store colors in shapeColors
  if (!color && raw.shapeColors && typeof raw.shapeColors === 'object') {
    const vals = Object.values(raw.shapeColors);
    for (let i = 0; i < vals.length; i++) {
      if (typeof vals[i] === 'string' && HEX_COLOR_RE.test(vals[i].trim())) {
        color = vals[i].trim();
        break;
      }
    }
  }
  return {
    dx: Number.isFinite(raw.dx) ? raw.dx : 0,
    dy: Number.isFinite(raw.dy) ? raw.dy : 0,
    rotate: Number.isFinite(raw.rotate) ? raw.rotate : 0,
    scale: Number.isFinite(raw.scale) ? raw.scale : 1,
    opacity: Number.isFinite(raw.opacity) ? clamp(raw.opacity, 0, 1) : 1,
    color,
  };
}

function resolveKeyframeTargetState(kf, targetKeys) {
  const map = kf?.partStates;
  if (!map || typeof map !== 'object') return NEUTRAL_STATE;
  for (let i = 0; i < targetKeys.length; i++) {
    const key = targetKeys[i];
    if (Object.hasOwn(map, key) && map[key] && typeof map[key] === 'object') {
      return normalizePartState(map[key]);
    }
  }
  return NEUTRAL_STATE;
}

export function sampleKeyframeChannel(keyframes, targetKeys, timePct, easing = 'linear') {
  if (!Array.isArray(keyframes) || keyframes.length === 0) {
    return {
      dx: 0,
      dy: 0,
      rotate: 0,
      scale: 1,
      opacity: 1,
      tintColor: null,
      tintAlpha: 0,
    };
  }
  const pct = clamp(Number(timePct) || 0, 0, 100);
  let kfA = keyframes[0];
  let kfB = keyframes[keyframes.length - 1];

  if (pct <= kfA.time) {
    kfB = kfA;
  } else if (pct >= kfB.time) {
    kfA = kfB;
  } else {
    for (let i = 0; i < keyframes.length - 1; i++) {
      const a = keyframes[i];
      const b = keyframes[i + 1];
      if (pct >= a.time && pct <= b.time) {
        kfA = a;
        kfB = b;
        break;
      }
    }
  }

  const stA = resolveKeyframeTargetState(kfA, targetKeys);
  if (kfA === kfB || kfB.time <= kfA.time) {
    return {
      dx: stA.dx,
      dy: stA.dy,
      rotate: stA.rotate,
      scale: stA.scale,
      opacity: stA.opacity,
      tintColor: stA.color || null,
      tintAlpha: stA.color ? 1 : 0,
    };
  }

  const stB = resolveKeyframeTargetState(kfB, targetKeys);
  const localT = (pct - kfA.time) / (kfB.time - kfA.time);
  const t = evalEasing(easing, localT);

  let tintColor = null;
  let tintAlpha = 0;
  if (stA.color && stB.color) {
    tintColor = stA.color === stB.color ? stA.color : t < 0.5 ? stA.color : stB.color;
    tintAlpha = 1;
  } else if (stB.color) {
    tintColor = stB.color;
    tintAlpha = t;
  } else if (stA.color) {
    tintColor = stA.color;
    tintAlpha = 1 - t;
  }

  return {
    dx: stA.dx + (stB.dx - stA.dx) * t,
    dy: stA.dy + (stB.dy - stA.dy) * t,
    rotate: stA.rotate + (stB.rotate - stA.rotate) * t,
    scale: stA.scale + (stB.scale - stA.scale) * t,
    opacity: stA.opacity + (stB.opacity - stA.opacity) * t,
    tintColor,
    tintAlpha,
  };
}

export function parseCharacterBundle(raw, opts = {}) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid character bundle: expected JSON object');
  }

  const coord = raw.meta?.coordinateSpace || {};
  const viewBoxStr = typeof coord.viewBox === 'string' ? coord.viewBox : '-6 -6 36 36';
  const viewBox = parseViewBox(viewBoxStr);
  const coreBodySize = Number.isFinite(coord.coreBodySize) ? coord.coreBodySize : viewBox.w;
  const paddedCanvasSize = Number.isFinite(coord.paddedCanvasSize) ? coord.paddedCanvasSize : viewBox.w;
  const center = {
    x: Number.isFinite(coord.center?.x) ? coord.center.x : viewBox.x + viewBox.w * 0.5,
    y: Number.isFinite(coord.center?.y) ? coord.center.y : viewBox.y + viewBox.h * 0.5,
  };
  const facing = coord.facing || 'north (-Y)';
  const rotationOffset = facingRotationOffset(facing);
  const frameSize = Math.max(32, Math.round(Number(opts.frameSize) || 96));

  const rawParts = Array.isArray(raw.parts) ? raw.parts : [];
  const parts = rawParts
    .filter((p) => p && p.visible !== false && (p.standaloneSvg || p.svgMarkup))
    .slice()
    .sort((a, b) => (a.drawOrder ?? 0) - (b.drawOrder ?? 0))
    .map((p) => {
      const offsetX = Number(p.transform?.offsetX) || 0;
      const offsetY = Number(p.transform?.offsetY) || 0;
      const pivotX = Number.isFinite(p.pivot?.x) ? p.pivot.x : center.x;
      const pivotY = Number.isFinite(p.pivot?.y) ? p.pivot.y : center.y;
      const targetKeys = [];
      if (typeof p.id === 'string' && p.id) targetKeys.push(p.id);
      if (typeof p.rigSlot === 'string' && p.rigSlot) targetKeys.push(`slot:${p.rigSlot}`);
      return {
        id: p.id || p.rigSlot || 'part',
        rigSlot: p.rigSlot || '',
        drawOrder: p.drawOrder ?? 0,
        originX: pivotX + offsetX,
        originY: pivotY + offsetY,
        targetKeys,
        svg: buildStandalonePartSvg(p, viewBoxStr, frameSize),
        tintColors: new Set(),
      };
    });

  const rawAnims = Array.isArray(raw.animations) ? raw.animations : [];
  const animations = Object.create(null);
  const animationList = [];

  for (let i = 0; i < rawAnims.length; i++) {
    const a = rawAnims[i];
    if (!a || typeof a.id !== 'string' || !a.id) continue;
    const keyframes = (Array.isArray(a.keyframes) ? a.keyframes : [])
      .map((kf) => ({
        time: clamp(Number(kf?.time) || 0, 0, 100),
        partStates: kf?.partStates && typeof kf.partStates === 'object' ? kf.partStates : {},
      }))
      .sort((k1, k2) => k1.time - k2.time);

    // Discover any keyframe tint colors needed for each part so we can pre-rasterize them once
    for (let k = 0; k < keyframes.length; k++) {
      const kf = keyframes[k];
      for (let pIdx = 0; pIdx < parts.length; pIdx++) {
        const st = resolveKeyframeTargetState(kf, parts[pIdx].targetKeys);
        if (st.color) {
          parts[pIdx].tintColors.add(st.color);
        }
      }
    }

    const animEntry = {
      id: a.id,
      name: a.name || a.id,
      row: animationList.length,
      duration: Math.max(0.08, Number(a.duration) || 1),
      easing: a.easing || 'linear',
      loop: a.id !== 'attack' && a.id !== 'hit',
      keyframes,
    };
    animations[a.id] = animEntry;
    animationList.push(animEntry);
  }

  const rawTeamAccent = raw.visuals?.palette?.teamAccent;
  const teamAccent =
    typeof rawTeamAccent === 'string' && HEX_COLOR_RE.test(rawTeamAccent.trim())
      ? rawTeamAccent.trim()
      : null;

  return {
    id: raw.meta?.id || raw.meta?.name || 'character',
    name: raw.meta?.name || 'Character',
    viewBox,
    viewBoxStr,
    coreBodySize,
    paddedCanvasSize,
    center,
    anchorRatioX: (center.x - viewBox.x) / viewBox.w,
    anchorRatioY: (center.y - viewBox.y) / viewBox.h,
    facing,
    rotationOffset,
    teamAccent,
    parts,
    animations,
    animationList,
  };
}

function idSeed(id) {
  if (typeof id === 'number') return Number.isFinite(id) ? id : 0;
  if (!id) return 0;
  const str = String(id);
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h % 997) / 997;
}

/**
 * Tracks per-unit animation state (`idle`, `walk`, `attack`, `hit`) with zero
 * per-frame allocations after initial sight and automatic dead-unit pruning.
 */
export class CharacterAnimStateTracker {
  constructor() {
    this._states = new Map();
    this._seen = new Set();
  }

  beginFrame() {
    this._seen.clear();
  }

  endFrame() {
    if (this._states.size > this._seen.size) {
      for (const id of this._states.keys()) {
        if (!this._seen.has(id)) {
          this._states.delete(id);
        }
      }
    }
  }

  clear() {
    this._states.clear();
    this._seen.clear();
  }

  sample(u, animations, now, dt = 0) {
    const uid = u?.id;
    const safeNow = Number.isFinite(now) ? now : 0;
    const safeDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.2);

    const idleAnim = animations.idle || animations.walk || Object.values(animations)[0];
    if (!idleAnim) return null;

    const walkAnim = animations.walk || null;
    const attackAnim = animations.attack || null;
    const hitAnim = animations.hit || null;

    if (uid == null) {
      const norm = (safeNow / idleAnim.duration) % 1;
      return { anim: idleAnim, normTime: norm < 0 ? norm + 1 : norm };
    }

    this._seen.add(uid);
    let st = this._states.get(uid);
    const hpSum = (Number(u.hp) || 0) + (Number(u.shield) || 0);
    const ux = Number(u.x) || 0;
    const uy = Number(u.y) || 0;
    const uLastAttack = typeof u.lastAttackAt === 'number' ? u.lastAttackAt : -999;
    const uLastDamaged = typeof u.lastDamagedAt === 'number' ? u.lastDamagedAt : -999;

    if (!st || st.typeId !== u.typeId) {
      const seed = idSeed(uid);
      st = {
        typeId: u.typeId,
        x: ux,
        y: uy,
        hpSum,
        lastAttackAt: uLastAttack,
        lastDamagedAt: uLastDamaged,
        seed,
        walkPhase: seed,
        moveHold: 0,
        oneShot: null,
        oneShotStart: 0,
        oneShotDuration: 0,
        oneShotWindup: 0,
        oneShotImpactPct: 0.5,
        oneShotStartPhase: 0,
        lastHitTriggerAt: -999,
      };
      this._states.set(uid, st);
    }

    // 1. Movement detection (velocity or position delta, ignoring teleports like Chi Blink)
    const vSpeed = Math.hypot(Number(u.vx) || 0, Number(u.vy) || 0);
    const posSpeed = safeDt > 0.001 ? Math.hypot(ux - st.x, uy - st.y) / safeDt : 0;
    const isMoving = vSpeed > 5 || (posSpeed > 6 && posSpeed <= 420);
    st.moveHold = isMoving ? 0.12 : Math.max(0, st.moveHold - safeDt);
    st.x = ux;
    st.y = uy;

    // 2. Attack detection (simulation timestamp; guard against match restart resetting time)
    if (uLastAttack < st.lastAttackAt - 0.5) {
      st.lastAttackAt = uLastAttack;
    }
    if (attackAnim && uLastAttack > st.lastAttackAt + 1e-4 && uLastAttack > -100) {
      const simDur = Number(u.attackAnimDuration);
      const startPhase = clamp(Number(u.attackStartPhase) || 0, 0, 0.9);
      st.oneShot = 'attack';
      st.oneShotStart = safeNow;
      st.oneShotDuration = simDur > 0.05 ? simDur : attackAnim.duration;
      st.oneShotWindup = Math.max(0, Number(u.attackWindupSec) || 0);
      st.oneShotImpactPct = clamp(Number(u.attackImpactPct) || 0.5, 0.1, 0.95);
      st.oneShotStartPhase = startPhase;
    }
    st.lastAttackAt = uLastAttack;

    // 3. Hit detection (damage timestamp or HP+shield drop) with anti-thrash cooldown
    if (uLastDamaged < st.lastDamagedAt - 0.5) {
      st.lastDamagedAt = uLastDamaged;
    }
    if (safeNow < st.lastHitTriggerAt) {
      st.lastHitTriggerAt = -999;
    }
    if (hitAnim) {
      const damagedByTime = uLastDamaged > st.lastDamagedAt + 1e-4 && uLastDamaged > -100;
      const damagedByDrop = hpSum < st.hpSum - 0.01;
      if (damagedByTime || damagedByDrop) {
        const hitCooldown = Math.max(hitAnim.duration * 0.55, 0.24);
        const playingAttack =
          st.oneShot === 'attack' && safeNow - st.oneShotStart < st.oneShotDuration;
        if (!playingAttack && safeNow - st.lastHitTriggerAt >= hitCooldown) {
          // Fast-forward start to 0.26 so the 35-40% red flash & flinch hit immediately on impact
          const hitStartPhase = 0.26;
          st.oneShot = 'hit';
          st.oneShotStart = safeNow;
          st.oneShotDuration = Math.max(0.14, hitAnim.duration * (1 - hitStartPhase));
          st.oneShotWindup = 0;
          st.oneShotImpactPct = 0.5;
          st.oneShotStartPhase = hitStartPhase;
          st.lastHitTriggerAt = safeNow;
        }
      }
    }
    st.lastDamagedAt = uLastDamaged;
    st.hpSum = hpSum;

    // 4. Resolve active animation + normalized progress [0, 1)
    if (st.oneShot) {
      const elapsed = safeNow - st.oneShotStart;
      if (elapsed >= 0 && elapsed < st.oneShotDuration) {
        const anim = animations[st.oneShot] || idleAnim;
        const normTime =
          st.oneShot === 'attack'
            ? sampleAttackAnimProgress(
                elapsed,
                st.oneShotDuration,
                st.oneShotWindup,
                st.oneShotImpactPct,
                st.oneShotStartPhase
              )
            : clamp(
                (st.oneShotStartPhase || 0) +
                  clamp(elapsed / Math.max(0.05, st.oneShotDuration), 0, 1) *
                    (1 - (st.oneShotStartPhase || 0)),
                0,
                1
              );
        return { anim, normTime };
      }
      st.oneShot = null;
    }

    // Workers actively mining and medics/healers actively healing loop their attack/cast animation
    const isHealing =
      (u.healTargetId != null || u.healingTargetId != null) &&
      (u.typeId === 'medic' || u.isHealer || u.healTargetId != null || u.healingTargetId != null);
    if (attackAnim && (u.harvestState === 'mining' || isHealing)) {
      const norm = ((safeNow / attackAnim.duration) + st.seed) % 1;
      return { anim: attackAnim, normTime: norm < 0 ? norm + 1 : norm };
    }

    if (walkAnim && st.moveHold > 0) {
      st.walkPhase = (st.walkPhase + safeDt / walkAnim.duration) % 1;
      return { anim: walkAnim, normTime: st.walkPhase < 0 ? st.walkPhase + 1 : st.walkPhase };
    }

    const idleNorm = ((safeNow / idleAnim.duration) + st.seed) % 1;
    return { anim: idleAnim, normTime: idleNorm < 0 ? idleNorm + 1 : idleNorm };
  }

  peek(u, animations, now) {
    const uid = u?.id;
    const safeNow = Number.isFinite(now) ? now : 0;
    const idleAnim = animations.idle || animations.walk || Object.values(animations)[0];
    if (!idleAnim) return null;

    const walkAnim = animations.walk || null;
    const attackAnim = animations.attack || null;

    if (uid == null) {
      const norm = (safeNow / idleAnim.duration) % 1;
      return { anim: idleAnim, normTime: norm < 0 ? norm + 1 : norm };
    }

    const st = this._states.get(uid);
    const seed = st ? st.seed : idSeed(uid);

    if (st && st.oneShot) {
      const elapsed = safeNow - st.oneShotStart;
      if (elapsed >= 0 && elapsed < st.oneShotDuration) {
        const anim = animations[st.oneShot] || idleAnim;
        const normTime =
          st.oneShot === 'attack'
            ? sampleAttackAnimProgress(
                elapsed,
                st.oneShotDuration,
                st.oneShotWindup,
                st.oneShotImpactPct,
                st.oneShotStartPhase
              )
            : clamp(
                (st.oneShotStartPhase || 0) +
                  clamp(elapsed / Math.max(0.05, st.oneShotDuration), 0, 1) *
                    (1 - (st.oneShotStartPhase || 0)),
                0,
                1
              );
        return { anim, normTime };
      }
    }

    const isHealing =
      (u.healTargetId != null || u.healingTargetId != null) &&
      (u.typeId === 'medic' || u.isHealer || u.healTargetId != null || u.healingTargetId != null);
    if (attackAnim && (u.harvestState === 'mining' || isHealing)) {
      const norm = ((safeNow / attackAnim.duration) + seed) % 1;
      return { anim: attackAnim, normTime: norm < 0 ? norm + 1 : norm };
    }

    if (walkAnim && st && st.moveHold > 0) {
      return { anim: walkAnim, normTime: st.walkPhase < 0 ? st.walkPhase + 1 : st.walkPhase };
    }

    const idleNorm = ((safeNow / idleAnim.duration) + seed) % 1;
    return { anim: idleAnim, normTime: idleNorm < 0 ? idleNorm + 1 : idleNorm };
  }
}

function loadSvgDataImage(svgStr, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined') {
      reject(new Error('Image API unavailable'));
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    let settled = false;
    let mainTimer = null;
    let resumeTimer = null;

    const cleanup = () => {
      if (mainTimer != null) {
        clearTimeout(mainTimer);
        mainTimer = null;
      }
      if (resumeTimer != null) {
        clearTimeout(resumeTimer);
        resumeTimer = null;
      }
      if (typeof document !== 'undefined' && document.removeEventListener) {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      img.onload = null;
      img.onerror = null;
    };

    const finishResolve = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(img);
    };

    const finishReject = (msg) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(msg));
    };

    const onVisibility = () => {
      if (settled || typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      if (img.complete) {
        if ((img.naturalWidth || img.width) > 0) finishResolve();
        else finishReject('SVG image failed while backgrounded');
        return;
      }
      // Mobile browsers can drop in-flight SVG decode callbacks when backgrounded;
      // give a brief foreground grace window, then fail fast so caller retries cleanly.
      if (resumeTimer == null) {
        resumeTimer = setTimeout(() => {
          resumeTimer = null;
          if (settled) return;
          if (img.complete && (img.naturalWidth || img.width) > 0) {
            finishResolve();
          } else {
            finishReject('SVG decode stalled after background resume');
          }
        }, 2500);
      }
    };

    img.onload = () => {
      if ((img.naturalWidth || img.width) > 0) {
        finishResolve();
      } else {
        finishReject('SVG rasterized with empty dimensions');
      }
    };
    img.onerror = () => finishReject('Failed to rasterize SVG part');

    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', onVisibility);
    }
    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      mainTimer = setTimeout(() => finishReject('SVG rasterization timed out'), timeoutMs);
    }

    // Uses data: URI to remain 100% compliant with strict CSP `img-src 'self' data:`
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgStr)}`;
  });
}

export function watchCanvasContextLoss(canvas, onLost = null) {
  if (!canvas || typeof canvas.addEventListener !== 'function') return canvas;
  if (!canvas.__starfrontContextWatched) {
    canvas.__starfrontContextWatched = true;
    canvas.__starfrontContextLost = false;
    canvas.addEventListener('contextlost', (e) => {
      e?.preventDefault?.();
      canvas.__starfrontContextLost = true;
      if (typeof onLost === 'function') onLost(canvas);
    });
  }
  return canvas;
}

export function releaseCanvas(canvas) {
  if (!canvas || typeof canvas !== 'object') return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Ignore read-only mock canvases
  }
}

function hasOpaquePixel(imageData) {
  const data = imageData?.data;
  if (!data || data.length < 4) return false;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] > 0) return true;
  }
  return false;
}

/**
 * Verifies whether a baked offscreen canvas still holds a valid GPU/bitmap backing store.
 * Mobile browsers (iOS Safari / Android Chrome) can evict offscreen canvas surfaces when
 * another app takes the foreground, either via `contextlost` or silently clearing pixels to 0.
 */
export function isCanvasSurfaceValid(canvas, opts = {}) {
  if (!canvas || !(canvas.width > 0) || !(canvas.height > 0)) return false;
  if (canvas.__starfrontContextLost) return false;

  let ctx = null;
  try {
    ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  } catch {
    ctx = null;
  }
  if (ctx && typeof ctx.isContextLost === 'function' && ctx.isContextLost()) {
    return false;
  }

  if (opts.probePixels && ctx && typeof ctx.getImageData === 'function') {
    try {
      const w = canvas.width;
      const h = canvas.height;
      if (opts.kind === 'map') {
        const pts = [
          [w >> 1, h >> 1],
          [w >> 2, h >> 2],
          [(w * 3) >> 2, h >> 2],
          [w >> 2, (h * 3) >> 2],
          [(w * 3) >> 2, (h * 3) >> 2],
        ];
        for (let i = 0; i < pts.length; i++) {
          const px = clamp(pts[i][0], 0, w - 1);
          const py = clamp(pts[i][1], 0, h - 1);
          if (hasOpaquePixel(ctx.getImageData(px, py, 1, 1))) return true;
        }
        return false;
      }

      const fw = clamp(Math.round(Number(opts.frameSize) || w), 1, w);
      const fh = clamp(Math.round(Number(opts.frameSize) || h), 1, h);
      if (hasOpaquePixel(ctx.getImageData(0, fh >> 1, fw, 1))) return true;
      if (hasOpaquePixel(ctx.getImageData(fw >> 1, 0, 1, fh))) return true;
      if (hasOpaquePixel(ctx.getImageData(0, Math.floor(fh * 0.33), fw, 1))) return true;
      if (hasOpaquePixel(ctx.getImageData(0, Math.floor(fh * 0.67), fw, 1))) return true;
      return false;
    } catch {
      // SecurityError / mock context: treat as valid unless explicitly context-lost
      return true;
    }
  }

  return true;
}

function createCanvas(width, height) {
  if (typeof document !== 'undefined' && document.createElement) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(width, height);
  }
  return null;
}

/**
 * Adds directional top-left-to-bottom-right cel shading (source-atop) and a crisp
 * exterior-only cartoon silhouette outline (destination-over) so interior seams stay
 * thin and bright while every unit/building pops with depth against the map.
 */
export function applySpriteDepthAndOutline(cellCanvas, opts = {}) {
  const w = cellCanvas?.width || 0;
  const h = cellCanvas?.height || 0;
  const ctx = cellCanvas?.getContext?.('2d');
  if (!cellCanvas || !ctx || w <= 0 || h <= 0) return cellCanvas;

  // Step 1: Soft directional top-left highlight -> bottom-right shade (opaque pixels only)
  if (opts.shade !== false && (opts.shadeGrad || typeof ctx.createLinearGradient === 'function')) {
    let grad = opts.shadeGrad;
    if (!grad) {
      grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0.0, 'rgba(255, 250, 236, 0.12)');
      grad.addColorStop(0.48, 'rgba(255, 255, 255, 0)');
      grad.addColorStop(1.0, 'rgba(18, 12, 36, 0.24)');
    }
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // Step 2: Exterior-only silhouette outline stamped behind the sprite (zero interior darkening)
  const outlinePx = Number.isFinite(opts.outlinePx) ? opts.outlinePx : 0;
  if (outlinePx > 0) {
    const ownsMask = !(opts.maskCanvas && opts.maskCanvas.width === w && opts.maskCanvas.height === h);
    const maskCanvas = ownsMask ? createCanvas(w, h) : opts.maskCanvas;
    const mctx = maskCanvas?.getContext?.('2d');
    if (maskCanvas && mctx) {
      mctx.globalCompositeOperation = 'source-over';
      mctx.clearRect(0, 0, w, h);
      mctx.drawImage(cellCanvas, 0, 0, w, h);
      mctx.globalCompositeOperation = 'source-in';
      mctx.fillStyle = opts.outlineColor || '#14111f';
      mctx.fillRect(0, 0, w, h);
      mctx.globalCompositeOperation = 'source-over';

      ctx.save();
      ctx.globalCompositeOperation = 'destination-over';
      ctx.globalAlpha = Number.isFinite(opts.outlineAlpha) ? opts.outlineAlpha : 0.90;

      for (let i = 0; i < OUTLINE_OUTER_DIRS.length; i++) {
        const dir = OUTLINE_OUTER_DIRS[i];
        ctx.drawImage(maskCanvas, dir[0] * outlinePx, dir[1] * outlinePx);
      }
      if (outlinePx >= 2.8) {
        const innerR = outlinePx * 0.55;
        for (let i = 0; i < OUTLINE_INNER_DIRS.length; i++) {
          const dir = OUTLINE_INNER_DIRS[i];
          ctx.drawImage(maskCanvas, dir[0] * innerR, dir[1] * innerR);
        }
      }
      ctx.restore();
      if (ownsMask) {
        maskCanvas.width = 0;
        maskCanvas.height = 0;
      }
    }
  }

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  return cellCanvas;
}

/**
 * Generates a half-resolution solid silhouette shadow atlas from a baked sprite
 * sheet/canvas. Scaling down 2x cuts VRAM by 4x and produces naturally soft edges.
 */
export function bakeSilhouetteShadowAtlas(srcCanvas, opts = {}) {
  const sw = Math.max(1, Math.round((srcCanvas?.width || 0) / 2));
  const sh = Math.max(1, Math.round((srcCanvas?.height || 0) / 2));
  if (!srcCanvas || !srcCanvas.width || !srcCanvas.height) return null;
  const shadowCanvas = createCanvas(sw, sh);
  const sctx = shadowCanvas?.getContext?.('2d');
  if (!shadowCanvas || !sctx) return null;

  sctx.imageSmoothingEnabled = true;
  sctx.clearRect(0, 0, sw, sh);
  sctx.drawImage(srcCanvas, 0, 0, sw, sh);
  sctx.globalCompositeOperation = 'source-in';
  sctx.fillStyle = opts.shadowColor || '#14111f';
  sctx.fillRect(0, 0, sw, sh);
  sctx.globalCompositeOperation = 'source-over';
  return watchCanvasContextLoss(shadowCanvas);
}

/**
 * Compiles a parsed character bundle + rasterized part bitmaps into a single
 * high-DPI sprite sheet canvas (`framesPerAnim` cols × `animationList.length` rows).
 */
export function bakeCharacterAtlas(parsed, partBitmaps, opts = {}) {
  const frameSize = Math.max(32, Math.round(Number(opts.frameSize) || 96));
  const framesPerAnim = Math.max(2, Math.round(Number(opts.framesPerAnim) || 16));
  const rows = Math.max(1, parsed.animationList.length);
  const canvas = createCanvas(framesPerAnim * frameSize, rows * frameSize);
  const ctx = canvas?.getContext?.('2d');
  if (!canvas || !ctx) return null;

  const cellCanvas = createCanvas(frameSize, frameSize);
  const cctx = cellCanvas?.getContext?.('2d');
  if (!cellCanvas || !cctx) return null;
  const maskCanvas = createCanvas(frameSize, frameSize);

  const { viewBox, center, parts, animationList } = parsed;
  const scaleX = frameSize / viewBox.w;
  const scaleY = frameSize / viewBox.h;
  const rootKeys = ['root'];
  const outlinePx = Number.isFinite(opts.outlinePx)
    ? opts.outlinePx
    : Math.max(1.6, frameSize * 0.025);
  const outlineAlpha = Number.isFinite(opts.outlineAlpha) ? opts.outlineAlpha : 0.90;
  const shade = opts.shade !== false;
  let shadeGrad = null;
  if (shade && typeof cctx.createLinearGradient === 'function') {
    shadeGrad = cctx.createLinearGradient(0, 0, frameSize, frameSize);
    shadeGrad.addColorStop(0.0, 'rgba(255, 250, 236, 0.12)');
    shadeGrad.addColorStop(0.48, 'rgba(255, 255, 255, 0)');
    shadeGrad.addColorStop(1.0, 'rgba(18, 12, 36, 0.24)');
  }

  ctx.imageSmoothingEnabled = true;
  cctx.imageSmoothingEnabled = true;

  for (let rowIdx = 0; rowIdx < animationList.length; rowIdx++) {
    const anim = animationList[rowIdx];
    const cellY = rowIdx * frameSize;

    for (let colIdx = 0; colIdx < framesPerAnim; colIdx++) {
      const cellX = colIdx * frameSize;
      const timePct = anim.loop
        ? (colIdx / framesPerAnim) * 100
        : (colIdx / (framesPerAnim - 1)) * 100;

      cctx.clearRect(0, 0, frameSize, frameSize);
      cctx.save();
      cctx.scale(scaleX, scaleY);
      cctx.translate(-viewBox.x, -viewBox.y);

      const rootState = sampleKeyframeChannel(anim.keyframes, rootKeys, timePct, anim.easing);
      if (rootState.opacity <= 0.001) {
        cctx.restore();
        continue;
      }

      if (rootState.opacity < 0.999) {
        cctx.globalAlpha *= rootState.opacity;
      }
      if (rootState.dx || rootState.dy || rootState.rotate || rootState.scale !== 1) {
        cctx.translate(center.x + rootState.dx, center.y + rootState.dy);
        if (rootState.rotate) cctx.rotate((rootState.rotate * Math.PI) / 180);
        if (rootState.scale !== 1) cctx.scale(rootState.scale, rootState.scale);
        cctx.translate(-center.x, -center.y);
      }

      const rootAlpha = cctx.globalAlpha;

      for (let pIdx = 0; pIdx < parts.length; pIdx++) {
        const part = parts[pIdx];
        const bitmaps = partBitmaps[pIdx];
        if (!bitmaps?.base) continue;

        const pst = sampleKeyframeChannel(anim.keyframes, part.targetKeys, timePct, anim.easing);
        if (pst.opacity <= 0.001) continue;

        cctx.save();
        const partAlpha = rootAlpha * pst.opacity;
        cctx.globalAlpha = partAlpha;

        if (pst.dx || pst.dy || pst.rotate || pst.scale !== 1) {
          cctx.translate(part.originX + pst.dx, part.originY + pst.dy);
          if (pst.rotate) cctx.rotate((pst.rotate * Math.PI) / 180);
          if (pst.scale !== 1) cctx.scale(pst.scale, pst.scale);
          cctx.translate(-part.originX, -part.originY);
        }

        cctx.drawImage(bitmaps.base, viewBox.x, viewBox.y, viewBox.w, viewBox.h);

        if (pst.tintColor && pst.tintAlpha > 0.01) {
          const tinted = bitmaps.tints.get(pst.tintColor);
          if (tinted) {
            cctx.globalAlpha = partAlpha * clamp(pst.tintAlpha, 0, 1);
            cctx.drawImage(tinted, viewBox.x, viewBox.y, viewBox.w, viewBox.h);
          }
        }

        cctx.restore();
      }

      cctx.restore();
      applySpriteDepthAndOutline(cellCanvas, {
        outlinePx,
        outlineAlpha,
        shade,
        maskCanvas,
        shadeGrad,
      });
      ctx.drawImage(cellCanvas, cellX, cellY, frameSize, frameSize);
    }
  }

  cellCanvas.width = 0;
  cellCanvas.height = 0;
  if (maskCanvas) {
    maskCanvas.width = 0;
    maskCanvas.height = 0;
  }

  const shadowCanvas = opts.bakeShadow !== false ? bakeSilhouetteShadowAtlas(canvas) : null;
  const shadowFrameSize = shadowCanvas ? frameSize / 2 : 0;
  watchCanvasContextLoss(canvas);

  return {
    canvas,
    shadowCanvas,
    shadowFrameSize,
    frameSize,
    framesPerAnim,
    animations: parsed.animations,
    viewBox: parsed.viewBox,
    coreBodySize: parsed.coreBodySize,
    paddedCanvasSize: parsed.paddedCanvasSize,
    center: parsed.center,
    anchorRatioX: parsed.anchorRatioX,
    anchorRatioY: parsed.anchorRatioY,
    rotationOffset: parsed.rotationOffset,
  };
}

function bakeStaticLayerCanvas(parsed, partBitmaps, frameSize = 96, opts = {}) {
  const size = Math.max(32, Math.round(Number(frameSize) || 96));
  const canvas = createCanvas(size, size);
  const ctx = canvas?.getContext?.('2d');
  if (!canvas || !ctx) return null;

  const { viewBox } = parsed;
  ctx.imageSmoothingEnabled = true;
  ctx.save();
  ctx.scale(size / viewBox.w, size / viewBox.h);
  ctx.translate(-viewBox.x, -viewBox.y);

  for (let i = 0; i < partBitmaps.length; i++) {
    const bm = partBitmaps[i]?.base;
    if (bm) {
      ctx.drawImage(bm, viewBox.x, viewBox.y, viewBox.w, viewBox.h);
    }
  }
  ctx.restore();

  applySpriteDepthAndOutline(canvas, {
    outlinePx: Number.isFinite(opts.outlinePx) ? opts.outlinePx : Math.max(1.8, size * 0.026),
    outlineAlpha: Number.isFinite(opts.outlineAlpha) ? opts.outlineAlpha : 0.90,
    shade: opts.shade !== false,
  });
  return watchCanvasContextLoss(canvas);
}

/**
 * Loads registered Gemini Flow character bundles asynchronously and bakes each
 * into a single GPU-friendly offscreen sprite sheet atlas at startup.
 */
export class CharacterBundleManager {
  constructor(registry = CHARACTER_BUNDLES, opts = {}) {
    this._registry = registry;
    this._entries = new Map(); // bundleKey -> { status, meta, atlas, enemyAtlas }
    this._pending = new Map(); // bundleKey -> Promise<boolean>
    this._bundleJsonCache = new Map(); // src -> Promise<object>
    this.tracker = new CharacterAnimStateTracker();
    if (opts.autoPreload !== false) {
      this._preloadAll();
    }
  }

  _fetchBundleJson(src) {
    let p = this._bundleJsonCache.get(src);
    if (!p) {
      p = fetch(src, { cache: 'default' })
        .then((resp) => {
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          return resp.json();
        })
        .catch((err) => {
          if (this._bundleJsonCache.get(src) === p) {
            this._bundleJsonCache.delete(src);
          }
          throw err;
        });
      this._bundleJsonCache.set(src, p);
    }
    return p;
  }

  _maybeReleaseBundleJson(src) {
    if (!src || !this._bundleJsonCache.has(src)) return;
    for (const [k, meta] of Object.entries(this._registry)) {
      if (meta?.src !== src && meta?.enemySrc !== src) continue;
      const entry = this._entries.get(k);
      if (!entry || (entry.status !== 'ready' && entry.status !== 'error')) {
        return;
      }
    }
    this._bundleJsonCache.delete(src);
  }

  getAllKeys() {
    return Object.keys(this._registry);
  }

  isAllReady(keys = this.getAllKeys()) {
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!Object.hasOwn(this._registry, k)) continue;
      if (!this.hasReadyBundle(k)) return false;
    }
    return true;
  }

  prefetchJsonForKeys(keys = this.getAllKeys()) {
    if (typeof fetch !== 'function') return Promise.resolve();
    const urls = new Set();
    for (let i = 0; i < keys.length; i++) {
      const meta = this._registry[keys[i]];
      if (meta?.src) urls.add(meta.src);
      if (meta?.enemySrc) urls.add(meta.enemySrc);
    }
    return Promise.allSettled(Array.from(urls, (src) => this._fetchBundleJson(src)));
  }

  async ensureLoaded(keys = this.getAllKeys(), opts = {}) {
    const validKeys = keys.filter((k) => Object.hasOwn(this._registry, k));
    if (validKeys.length === 0) return;

    const onItemComplete = typeof opts.onItemComplete === 'function' ? opts.onItemComplete : null;
    const shouldYield = opts.shouldYield !== false;
    const shouldContinue = typeof opts.shouldContinue === 'function' ? opts.shouldContinue : null;

    if (typeof fetch !== 'function' || typeof Image === 'undefined') {
      if (onItemComplete) {
        for (let i = 0; i < validKeys.length; i++) {
          onItemComplete(validKeys[i], true);
        }
      }
      return;
    }

    // Kick off all required JSON downloads in parallel before baking sequentially
    this.prefetchJsonForKeys(validKeys);

    for (let i = 0; i < validKeys.length; i++) {
      if (shouldContinue && !shouldContinue()) return;
      const key = validKeys[i];
      if (this.hasReadyBundle(key)) {
        if (onItemComplete) onItemComplete(key, true);
        continue;
      }
      await this._loadBundle(key, this._registry[key]);
      if (onItemComplete) onItemComplete(key, false);
      if (shouldYield && i < validKeys.length - 1) {
        await yieldToMainThread();
      }
    }
  }

  _preloadAll() {
    if (typeof fetch !== 'function' || typeof Image === 'undefined') return;
    this.ensureLoaded(this.getAllKeys(), { shouldYield: true });
  }

  _loadBundle(bundleKey, meta) {
    const existing = this._entries.get(bundleKey);
    if (existing?.status === 'ready' && existing.atlas && isCanvasSurfaceValid(existing.atlas.canvas)) {
      return Promise.resolve(true);
    }
    const inflight = this._pending.get(bundleKey);
    if (inflight) return inflight;

    const task = this._loadBundleInternal(bundleKey, meta).finally(() => {
      this._pending.delete(bundleKey);
    });
    this._pending.set(bundleKey, task);
    return task;
  }

  async _loadBundleInternal(bundleKey, meta) {
    const record = { status: 'loading', meta, atlas: null, enemyAtlas: null };
    this._entries.set(bundleKey, record);

    try {
      const raw = await this._fetchBundleJson(meta.src);
      const charJson = extractCharacterFromBundle(raw, meta);
      const parsed = parseCharacterBundle(charJson, { frameSize: meta.frameSize });

      // Rasterize each part's base SVG + any unique keyframe color-override SVG once
      const partBitmaps = await Promise.all(
        parsed.parts.map(async (part) => {
          const base = await loadSvgDataImage(part.svg);
          const tints = new Map();
          for (const color of part.tintColors) {
            try {
              const tintedSvg = recolorSvgFill(part.svg, color);
              const tintImg = await loadSvgDataImage(tintedSvg);
              tints.set(color, tintImg);
            } catch {
              // Non-fatal: skip tint variant if rasterization fails
            }
          }
          return { base, tints };
        })
      );

      const atlas = bakeCharacterAtlas(parsed, partBitmaps, {
        frameSize: meta.frameSize,
        framesPerAnim: meta.framesPerAnim,
      });

      if (!atlas) throw new Error('Failed to allocate sprite sheet canvas');
      record.atlas = atlas;

      // Dedicated enemy bundle (e.g. Lotus Covenant custom enemy recolor) takes priority
      if (meta.enemySrc) {
        try {
          const enemyRaw = await this._fetchBundleJson(meta.enemySrc);
          const enemyCharJson = extractCharacterFromBundle(enemyRaw, {
            characterId: meta.enemyCharacterId,
            characterName: meta.enemyCharacterName || meta.characterName,
            typeId: meta.typeId,
          });
          const enemyParsed = parseCharacterBundle(enemyCharJson, { frameSize: meta.frameSize });
          const enemyPartBitmaps = await Promise.all(
            enemyParsed.parts.map(async (part) => {
              const base = await loadSvgDataImage(part.svg);
              const tints = new Map();
              for (const color of part.tintColors) {
                try {
                  const tintedSvg = recolorSvgFill(part.svg, color);
                  const tintImg = await loadSvgDataImage(tintedSvg);
                  tints.set(color, tintImg);
                } catch {
                  // Non-fatal: skip tint variant if rasterization fails
                }
              }
              return { base, tints };
            })
          );
          await yieldToMainThread();
          record.enemyAtlas = bakeCharacterAtlas(enemyParsed, enemyPartBitmaps, {
            frameSize: meta.frameSize,
            framesPerAnim: meta.framesPerAnim,
            bakeShadow: false,
          });
          if (record.enemyAtlas) {
            record.enemyAtlas.shadowCanvas = atlas.shadowCanvas;
            record.enemyAtlas.shadowFrameSize = atlas.shadowFrameSize;
          }
        } catch {
          // Non-fatal: fall back to ally atlas + enemy ring if enemy bundle fails
        }
      } else if (parsed.teamAccent && parsed.teamAccent.toLowerCase() !== '#fb7185') {
        // Otherwise, if bundle declares a teamAccent color, bake an Enemy (#fb7185) atlas reusing unchanged parts
        const enemyPartBitmaps = await Promise.all(
          parsed.parts.map(async (part, idx) => {
            const swapped = replaceSvgColor(part.svg, parsed.teamAccent, '#fb7185');
            if (swapped === part.svg) {
              return partBitmaps[idx];
            }
            const base = await loadSvgDataImage(swapped);
            return { base, tints: partBitmaps[idx].tints };
          })
        );
        await yieldToMainThread();
        record.enemyAtlas = bakeCharacterAtlas(parsed, enemyPartBitmaps, {
          frameSize: meta.frameSize,
          framesPerAnim: meta.framesPerAnim,
          bakeShadow: false,
        });
        if (record.enemyAtlas) {
          record.enemyAtlas.shadowCanvas = atlas.shadowCanvas;
          record.enemyAtlas.shadowFrameSize = atlas.shadowFrameSize;
        }
      }

      record.status = 'ready';
      return true;
    } catch {
      record.status = 'error';
      return false;
    } finally {
      this._maybeReleaseBundleJson(meta.src);
      if (meta.enemySrc) this._maybeReleaseBundleJson(meta.enemySrc);
    }
  }

  registerBakedAtlas(typeId, atlas, meta, enemyAtlas = null) {
    this._entries.set(typeId, { status: 'ready', meta, atlas, enemyAtlas });
  }

  auditAndInvalidateLostAssets({ forceAll = false, probePixels = true } = {}) {
    const invalidated = [];
    for (const [key, entry] of Array.from(this._entries.entries())) {
      if (!entry) {
        this._entries.delete(key);
        invalidated.push(key);
        continue;
      }
      if (entry.status === 'error') {
        this._entries.delete(key);
        invalidated.push(key);
        continue;
      }
      if (entry.status !== 'ready') continue;

      const atlasValid =
        !forceAll &&
        Boolean(entry.atlas) &&
        isCanvasSurfaceValid(entry.atlas.canvas, { probePixels, frameSize: entry.atlas.frameSize }) &&
        (!entry.atlas.shadowCanvas ||
          isCanvasSurfaceValid(entry.atlas.shadowCanvas, {
            probePixels,
            frameSize: entry.atlas.shadowFrameSize,
          }));

      const enemyRequiredMissing = Boolean(entry.meta?.enemySrc && !entry.enemyAtlas);
      const enemyValid =
        !forceAll &&
        !enemyRequiredMissing &&
        (!entry.enemyAtlas ||
          isCanvasSurfaceValid(entry.enemyAtlas.canvas, {
            probePixels,
            frameSize: entry.enemyAtlas.frameSize,
          }));

      if (!atlasValid || !enemyValid) {
        releaseCanvas(entry.atlas?.canvas);
        releaseCanvas(entry.atlas?.shadowCanvas);
        releaseCanvas(entry.enemyAtlas?.canvas);
        this._entries.delete(key);
        invalidated.push(key);
      }
    }
    if (invalidated.length > 0) {
      this._bundleJsonCache.clear();
    }
    return invalidated;
  }

  hasFailedBundle(typeIdOrUnit) {
    const key =
      typeof typeIdOrUnit === 'string' ? typeIdOrUnit : resolveUnitBundleKey(typeIdOrUnit);
    if (!key) return false;
    return this._entries.get(key)?.status === 'error';
  }

  hasReadyBundle(typeIdOrUnit) {
    const key =
      typeof typeIdOrUnit === 'string' ? typeIdOrUnit : resolveUnitBundleKey(typeIdOrUnit);
    if (!key) return false;
    const entry = this._entries.get(key);
    return Boolean(entry && entry.status === 'ready' && entry.atlas && isCanvasSurfaceValid(entry.atlas.canvas));
  }

  getReadyEntry(typeIdOrUnit) {
    const key =
      typeof typeIdOrUnit === 'string' ? typeIdOrUnit : resolveUnitBundleKey(typeIdOrUnit);
    if (!key) return null;
    let entry = this._entries.get(key);
    if ((!entry || entry.status !== 'ready' || !entry.atlas || !isCanvasSurfaceValid(entry.atlas.canvas)) && typeof typeIdOrUnit !== 'string' && typeIdOrUnit?.typeId && typeIdOrUnit.typeId !== key) {
      entry = this._entries.get(typeIdOrUnit.typeId);
    }
    if (!entry || entry.status !== 'ready' || !entry.atlas || !isCanvasSurfaceValid(entry.atlas.canvas)) return null;
    return entry;
  }

  beginFrame() {
    this.tracker.beginFrame();
  }

  endFrame() {
    this.tracker.endFrame();
  }

  /**
   * Draws a grounded contact occlusion ellipse + directional silhouette cast shadow
   * (or projected aerial silhouette shadow for flying units) using the shared half-res
   * shadow atlas. Returns true if drawn, false if fallback needed.
   */
  drawUnitShadow(ctx, u, angle, now, isFlying = false) {
    const entry = this.getReadyEntry(u);
    const atlas = entry?.atlas;
    if (!entry || !atlas?.shadowCanvas || !atlas.shadowFrameSize || !isCanvasSurfaceValid(atlas.shadowCanvas)) return false;

    const sampled = this.tracker.peek(u, atlas.animations, now);
    if (!sampled) return false;

    const { anim, normTime } = sampled;
    const frameIdx = anim.loop
      ? Math.floor(normTime * atlas.framesPerAnim) % atlas.framesPerAnim
      : clamp(Math.round(normTime * (atlas.framesPerAnim - 1)), 0, atlas.framesPerAnim - 1);

    const sSize = atlas.shadowFrameSize;
    const sx = frameIdx * sSize;
    const sy = (anim.row || 0) * sSize;
    const worldSize = entry.meta?.worldSize || 52;
    const dx = -atlas.anchorRatioX * worldSize;
    const dy = -atlas.anchorRatioY * worldSize;
    const rad = u.radius || 10;
    const rot = (Number.isFinite(angle) ? angle : 0) + (atlas.rotationOffset || 0);

    if (isFlying) {
      ctx.save();
      ctx.translate(7.5, 17.5);
      ctx.scale(0.86, 0.82);
      ctx.rotate(rot);
      ctx.globalAlpha = 0.30;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(atlas.shadowCanvas, sx, sy, sSize, sSize, dx, dy, worldSize, worldSize);
      ctx.restore();
      return true;
    }

    // Ground contact occlusion directly under the unit's feet
    ctx.save();
    ctx.fillStyle = 'rgba(20, 17, 31, 0.34)';
    ctx.beginPath();
    ctx.ellipse(0, rad * 0.28, rad * 0.92, rad * 0.54, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Directional cast silhouette shadow (bottom-right, matching top-left key light)
    ctx.save();
    ctx.translate(3.0, 4.5);
    ctx.scale(1.0, 0.94);
    ctx.rotate(rot);
    ctx.globalAlpha = 0.28;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(atlas.shadowCanvas, sx, sy, sSize, sSize, dx, dy, worldSize, worldSize);
    ctx.restore();
    return true;
  }

  /**
   * Draws an animated character unit with a SINGLE `ctx.drawImage` call from its
   * pre-baked high-DPI sprite sheet atlas. Returns true if drawn, false if fallback needed.
   */
  drawUnit(ctx, u, isFriendly, angle, now, dt) {
    const entry = this.getReadyEntry(u);
    if (!entry) return false;

    const { meta } = entry;
    const useEnemyAtlas =
      !isFriendly && entry.enemyAtlas && isCanvasSurfaceValid(entry.enemyAtlas.canvas);
    const atlas = useEnemyAtlas ? entry.enemyAtlas : entry.atlas;
    const sampled = this.tracker.sample(u, atlas.animations, now, dt);
    if (!sampled) return false;

    const { anim, normTime } = sampled;
    const rad = u.radius || 10;

    // Crisp enemy ring so Ally vs Enemy units remain unmistakably readable even in mirror matches
    if (!isFriendly) {
      ctx.save();
      ctx.strokeStyle = '#881337';
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.arc(0, 0, rad + 1.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    }

    const frameIdx = anim.loop
      ? Math.floor(normTime * atlas.framesPerAnim) % atlas.framesPerAnim
      : clamp(Math.round(normTime * (atlas.framesPerAnim - 1)), 0, atlas.framesPerAnim - 1);

    const sx = frameIdx * atlas.frameSize;
    const sy = anim.row * atlas.frameSize;
    const worldSize = meta.worldSize || 52;
    const dx = -atlas.anchorRatioX * worldSize;
    const dy = -atlas.anchorRatioY * worldSize;
    const bobY = meta.bob ? Math.sin(now * 3.8 + idSeed(u.id) * 6.283) * 1.4 : 0;

    ctx.save();
    if (bobY) ctx.translate(0, bobY);
    ctx.rotate(angle + atlas.rotationOffset);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      atlas.canvas,
      sx,
      sy,
      atlas.frameSize,
      atlas.frameSize,
      dx,
      dy,
      worldSize,
      worldSize
    );

    // Worker cargo overlay: draw glowing mineral crystals or gas orb tucked inside open monk sack
    if (meta.cargoSack) {
      const carry =
        u.cargoAmount ?? u.carryAmount ?? u.carryingAmount ?? (u.carryingResource ? 8 : 0);
      if (carry > 0) {
        const vb = atlas.viewBox;
        const unitScale = worldSize / vb.w;
        const sackX = (meta.cargoSack.x - atlas.center.x) * unitScale;
        const sackY = (meta.cargoSack.y - atlas.center.y) * unitScale;
        const isGas = u.cargoKind === 'gas';
        ctx.fillStyle = isGas ? '#34d399' : '#facc15';
        ctx.strokeStyle = isGas ? '#14532d' : '#713f12';
        ctx.lineWidth = 1.1;
        const nuggets = [
          [sackX - 1.8, sackY + 0.1, 2.2],
          [sackX + 1.8, sackY + 0.2, 2.1],
          [sackX, sackY - 1.1, 2.2],
        ];
        for (let i = 0; i < nuggets.length; i++) {
          const [nx, ny, nr] = nuggets[i];
          ctx.beginPath();
          ctx.arc(nx, ny, nr, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        ctx.fillStyle = isGas ? '#d1fae5' : '#fef9c3';
        ctx.beginPath();
        ctx.arc(sackX - 0.5, sackY - 1.4, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
    return true;
  }
}

/**
 * Loads building vector bundles asynchronously and bakes animated/static base atlases
 * plus optional rotating `rigSlot === 'turret'` canvases for defense towers.
 */
export class BuildingBundleManager {
  constructor(registry = BUILDING_BUNDLES, opts = {}) {
    this._registry = registry;
    this._entries = new Map();
    this._pending = new Map();
    this._bundleJsonCache = new Map();
    if (opts.autoPreload !== false) {
      this._preloadAll();
    }
  }

  _fetchBundleJson(src) {
    let p = this._bundleJsonCache.get(src);
    if (!p) {
      p = fetch(src, { cache: 'default' })
        .then((resp) => {
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          return resp.json();
        })
        .catch((err) => {
          if (this._bundleJsonCache.get(src) === p) {
            this._bundleJsonCache.delete(src);
          }
          throw err;
        });
      this._bundleJsonCache.set(src, p);
    }
    return p;
  }

  _maybeReleaseBundleJson(src) {
    if (!src || !this._bundleJsonCache.has(src)) return;
    for (const [k, meta] of Object.entries(this._registry)) {
      if (meta?.src !== src && meta?.enemySrc !== src) continue;
      const entry = this._entries.get(k);
      if (!entry || (entry.status !== 'ready' && entry.status !== 'error')) {
        return;
      }
    }
    this._bundleJsonCache.delete(src);
  }

  getAllKeys() {
    return Object.keys(this._registry);
  }

  isAllReady(keys = this.getAllKeys()) {
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!Object.hasOwn(this._registry, k)) continue;
      if (!this.hasReadyBundle(k)) return false;
    }
    return true;
  }

  prefetchJsonForKeys(keys = this.getAllKeys()) {
    if (typeof fetch !== 'function') return Promise.resolve();
    const urls = new Set();
    for (let i = 0; i < keys.length; i++) {
      const meta = this._registry[keys[i]];
      if (meta?.src) urls.add(meta.src);
      if (meta?.enemySrc) urls.add(meta.enemySrc);
    }
    return Promise.allSettled(Array.from(urls, (src) => this._fetchBundleJson(src)));
  }

  async ensureLoaded(keys = this.getAllKeys(), opts = {}) {
    const validKeys = keys.filter((k) => Object.hasOwn(this._registry, k));
    if (validKeys.length === 0) return;

    const onItemComplete = typeof opts.onItemComplete === 'function' ? opts.onItemComplete : null;
    const shouldYield = opts.shouldYield !== false;
    const shouldContinue = typeof opts.shouldContinue === 'function' ? opts.shouldContinue : null;

    if (typeof fetch !== 'function' || typeof Image === 'undefined') {
      if (onItemComplete) {
        for (let i = 0; i < validKeys.length; i++) {
          onItemComplete(validKeys[i], true);
        }
      }
      return;
    }

    this.prefetchJsonForKeys(validKeys);

    for (let i = 0; i < validKeys.length; i++) {
      if (shouldContinue && !shouldContinue()) return;
      const key = validKeys[i];
      if (this.hasReadyBundle(key)) {
        if (onItemComplete) onItemComplete(key, true);
        continue;
      }
      await this._loadBundle(key, this._registry[key]);
      if (onItemComplete) onItemComplete(key, false);
      if (shouldYield && i < validKeys.length - 1) {
        await yieldToMainThread();
      }
    }
  }

  _preloadAll() {
    if (typeof fetch !== 'function' || typeof Image === 'undefined') return;
    this.ensureLoaded(this.getAllKeys(), { shouldYield: true });
  }

  _loadBundle(bundleKey, meta) {
    const existing = this._entries.get(bundleKey);
    if (existing?.status === 'ready' && existing.atlas && isCanvasSurfaceValid(existing.atlas.canvas)) {
      return Promise.resolve(true);
    }
    const inflight = this._pending.get(bundleKey);
    if (inflight) return inflight;

    const task = this._loadBundleInternal(bundleKey, meta).finally(() => {
      this._pending.delete(bundleKey);
    });
    this._pending.set(bundleKey, task);
    return task;
  }

  async _loadBundleInternal(bundleKey, meta) {
    const record = {
      status: 'loading',
      meta,
      atlas: null,
      enemyAtlas: null,
      turretCanvas: null,
      enemyTurretCanvas: null,
      turretShadowCanvas: null,
    };
    this._entries.set(bundleKey, record);

    try {
      const raw = await this._fetchBundleJson(meta.src);
      const bJson = extractCharacterFromBundle(raw, meta);
      const frameSize = Math.max(32, Math.round(Number(meta.frameSize) || 96));
      const framesPerAnim = Math.max(2, Math.round(Number(meta.framesPerAnim) || 6));
      const turretFrameSize = Math.max(32, Math.round(Number(meta.turretFrameSize) || 96));

      const parsed = parseCharacterBundle(bJson, { frameSize });
      const baseParts = [];
      const turretParts = [];
      for (const p of parsed.parts) {
        if (p.rigSlot === 'turret') {
          turretParts.push({
            ...p,
            svg: resizeRootSvg(p.svg, turretFrameSize),
          });
        } else {
          baseParts.push(p);
        }
      }

      const idleAnim = parsed.animations.idle ||
        parsed.animationList[0] || {
          id: 'idle',
          name: 'idle',
          row: 0,
          duration: 1,
          easing: 'linear',
          loop: true,
          keyframes: [],
        };
      const baseIdleAnim = { ...idleAnim, row: 0 };
      const baseParsed = {
        ...parsed,
        parts: baseParts,
        animations: { idle: baseIdleAnim },
        animationList: [baseIdleAnim],
      };

      const baseBitmaps = await Promise.all(
        baseParts.map(async (part) => {
          const base = await loadSvgDataImage(part.svg);
          const tints = new Map();
          for (const color of part.tintColors) {
            try {
              const tintedSvg = recolorSvgFill(part.svg, color);
              const tintImg = await loadSvgDataImage(tintedSvg);
              tints.set(color, tintImg);
            } catch {
              // Non-fatal
            }
          }
          return { base, tints };
        })
      );

      const bOutlinePx = Math.max(2.2, frameSize * 0.028);
      const atlas = bakeCharacterAtlas(baseParsed, baseBitmaps, {
        frameSize,
        framesPerAnim,
        outlinePx: bOutlinePx,
      });
      if (!atlas) throw new Error('Failed to bake building base atlas');
      record.atlas = atlas;

      const turretBitmaps = await Promise.all(
        turretParts.map(async (part) => ({
          base: await loadSvgDataImage(part.svg),
        }))
      );
      if (turretParts.length > 0) {
        record.turretCanvas = bakeStaticLayerCanvas(parsed, turretBitmaps, turretFrameSize, {
          outlinePx: Math.max(2.0, turretFrameSize * 0.028),
        });
        record.turretShadowCanvas = record.turretCanvas
          ? bakeSilhouetteShadowAtlas(record.turretCanvas)
          : null;
      }

      const accentFrom = parsed.teamAccent || '#38bdf8';
      if (accentFrom.toLowerCase() !== '#fb7185') {
        const enemyBaseBitmaps = await Promise.all(
          baseParts.map(async (part, idx) => {
            const swapped = replaceSvgColor(part.svg, accentFrom, '#fb7185');
            if (swapped === part.svg) return baseBitmaps[idx];
            const base = await loadSvgDataImage(swapped);
            return { base, tints: baseBitmaps[idx].tints };
          })
        );
        await yieldToMainThread();
        record.enemyAtlas = bakeCharacterAtlas(baseParsed, enemyBaseBitmaps, {
          frameSize,
          framesPerAnim,
          outlinePx: bOutlinePx,
          bakeShadow: false,
        });
        if (record.enemyAtlas) {
          record.enemyAtlas.shadowCanvas = atlas.shadowCanvas;
          record.enemyAtlas.shadowFrameSize = atlas.shadowFrameSize;
        }

        if (turretParts.length > 0) {
          const enemyTurretBitmaps = await Promise.all(
            turretParts.map(async (part, idx) => {
              const swapped = replaceSvgColor(part.svg, accentFrom, '#fb7185');
              if (swapped === part.svg) return turretBitmaps[idx];
              return { base: await loadSvgDataImage(swapped) };
            })
          );
          record.enemyTurretCanvas = bakeStaticLayerCanvas(
            parsed,
            enemyTurretBitmaps,
            turretFrameSize,
            { outlinePx: Math.max(2.0, turretFrameSize * 0.028) }
          );
        }
      }

      record.status = 'ready';
      return true;
    } catch {
      record.status = 'error';
      return false;
    } finally {
      this._maybeReleaseBundleJson(meta.src);
      if (meta.enemySrc) this._maybeReleaseBundleJson(meta.enemySrc);
    }
  }

  registerBakedBuilding(key, entry) {
    this._entries.set(key, { status: 'ready', ...entry });
  }

  auditAndInvalidateLostAssets({ forceAll = false, probePixels = true } = {}) {
    const invalidated = [];
    for (const [key, entry] of Array.from(this._entries.entries())) {
      if (!entry) {
        this._entries.delete(key);
        invalidated.push(key);
        continue;
      }
      if (entry.status === 'error') {
        this._entries.delete(key);
        invalidated.push(key);
        continue;
      }
      if (entry.status !== 'ready') continue;

      const turretFrameSize = entry.meta?.turretFrameSize || 96;
      const valid =
        !forceAll &&
        Boolean(entry.atlas) &&
        isCanvasSurfaceValid(entry.atlas.canvas, { probePixels, frameSize: entry.atlas.frameSize }) &&
        (!entry.atlas.shadowCanvas ||
          isCanvasSurfaceValid(entry.atlas.shadowCanvas, {
            probePixels,
            frameSize: entry.atlas.shadowFrameSize,
          })) &&
        (!entry.enemyAtlas ||
          isCanvasSurfaceValid(entry.enemyAtlas.canvas, {
            probePixels,
            frameSize: entry.enemyAtlas.frameSize,
          })) &&
        (!entry.turretCanvas ||
          isCanvasSurfaceValid(entry.turretCanvas, { probePixels, frameSize: turretFrameSize })) &&
        (!entry.enemyTurretCanvas ||
          isCanvasSurfaceValid(entry.enemyTurretCanvas, {
            probePixels,
            frameSize: turretFrameSize,
          })) &&
        (!entry.turretShadowCanvas ||
          isCanvasSurfaceValid(entry.turretShadowCanvas, {
            probePixels,
            frameSize: Math.max(1, turretFrameSize >> 1),
          }));

      if (!valid) {
        releaseCanvas(entry.atlas?.canvas);
        releaseCanvas(entry.atlas?.shadowCanvas);
        releaseCanvas(entry.enemyAtlas?.canvas);
        releaseCanvas(entry.turretCanvas);
        releaseCanvas(entry.enemyTurretCanvas);
        releaseCanvas(entry.turretShadowCanvas);
        this._entries.delete(key);
        invalidated.push(key);
      }
    }
    if (invalidated.length > 0) {
      this._bundleJsonCache.clear();
    }
    return invalidated;
  }

  hasFailedBundle(bOrKey) {
    const key = typeof bOrKey === 'string' ? bOrKey : resolveBuildingBundleKey(bOrKey);
    if (!key) return false;
    return this._entries.get(key)?.status === 'error';
  }

  hasReadyBundle(bOrKey) {
    const key = typeof bOrKey === 'string' ? bOrKey : resolveBuildingBundleKey(bOrKey);
    if (!key) return false;
    const entry = this._entries.get(key);
    return Boolean(entry && entry.status === 'ready' && entry.atlas && isCanvasSurfaceValid(entry.atlas.canvas));
  }

  getReadyEntry(bOrKey) {
    const key = typeof bOrKey === 'string' ? bOrKey : resolveBuildingBundleKey(bOrKey);
    if (!key) return null;
    const entry = this._entries.get(key);
    if (!entry || entry.status !== 'ready' || !entry.atlas || !isCanvasSurfaceValid(entry.atlas.canvas)) return null;
    return entry;
  }

  drawBuildingShadow(ctx, b, r, turretAngle = -Math.PI / 2, now = 0) {
    const entry = this.getReadyEntry(b);
    const atlas = entry?.atlas;
    if (!entry || !atlas?.shadowCanvas || !atlas.shadowFrameSize || !isCanvasSurfaceValid(atlas.shadowCanvas)) return false;

    const coreBodySize = atlas.coreBodySize || atlas.viewBox.w || 40;
    const paddedSize = atlas.paddedCanvasSize || atlas.viewBox.w || coreBodySize;
    const drawW = paddedSize * (r.w / coreBodySize);
    const drawH = (atlas.viewBox.h / atlas.viewBox.w) * drawW;
    const dx = -atlas.anchorRatioX * drawW;
    const dy = -atlas.anchorRatioY * drawH;

    const idleAnim = atlas.animations?.idle || Object.values(atlas.animations || {})[0];
    const sSize = atlas.shadowFrameSize;
    let sx = 0;
    let sy = 0;
    if (idleAnim) {
      const seed = idSeed(b?.id);
      const safeNow = Number.isFinite(now) ? now : 0;
      const norm = ((safeNow / Math.max(0.08, idleAnim.duration || 1)) + seed) % 1;
      const normTime = norm < 0 ? norm + 1 : norm;
      const frameIdx = idleAnim.loop
        ? Math.floor(normTime * atlas.framesPerAnim) % atlas.framesPerAnim
        : clamp(Math.round(normTime * (atlas.framesPerAnim - 1)), 0, atlas.framesPerAnim - 1);
      sx = frameIdx * sSize;
      sy = (idleAnim.row || 0) * sSize;
    }

    ctx.imageSmoothingEnabled = true;

    if (b?.typeId === 'depot' && b?.isLowered) {
      ctx.save();
      ctx.translate(r.cx + 0.8, r.cy + 1.5);
      ctx.globalAlpha = 0.20;
      ctx.drawImage(atlas.shadowCanvas, sx, sy, sSize, sSize, dx, dy, drawW, drawH);
      ctx.restore();
      return true;
    }

    const isTall = r.w >= 50;
    const castX = isTall ? 6.5 : 4.8;
    const castY = isTall ? 8.5 : 6.5;

    // 1. Foundation contact occlusion
    ctx.save();
    ctx.translate(r.cx + 0.6, r.cy + 2.0);
    ctx.scale(1.035, 1.035);
    ctx.globalAlpha = 0.30;
    ctx.drawImage(atlas.shadowCanvas, sx, sy, sSize, sSize, dx, dy, drawW, drawH);
    ctx.restore();

    // 2. Directional cast silhouette shadow
    ctx.save();
    ctx.translate(r.cx + castX, r.cy + castY);
    ctx.globalAlpha = 0.34;
    ctx.drawImage(atlas.shadowCanvas, sx, sy, sSize, sSize, dx, dy, drawW, drawH);
    ctx.restore();

    // 3. Rotating turret cast shadow
    if (entry.turretShadowCanvas && isCanvasSurfaceValid(entry.turretShadowCanvas)) {
      const rotOffset = Number.isFinite(atlas.rotationOffset) ? atlas.rotationOffset : Math.PI / 2;
      ctx.save();
      ctx.translate(r.cx + castX + 1.5, r.cy + castY + 1.5);
      ctx.rotate((Number.isFinite(turretAngle) ? turretAngle : -Math.PI / 2) + rotOffset);
      ctx.globalAlpha = 0.28;
      ctx.drawImage(entry.turretShadowCanvas, dx, dy, drawW, drawH);
      ctx.restore();
    }

    return true;
  }

  drawBuilding(ctx, b, r, isFriendly, turretAngle = -Math.PI / 2, now = 0) {
    const entry = this.getReadyEntry(b);
    if (!entry) return false;

    const atlas =
      !isFriendly && entry.enemyAtlas && isCanvasSurfaceValid(entry.enemyAtlas.canvas)
        ? entry.enemyAtlas
        : entry.atlas;
    const coreBodySize = atlas.coreBodySize || atlas.viewBox.w || 40;
    const paddedSize = atlas.paddedCanvasSize || atlas.viewBox.w || coreBodySize;
    const drawW = paddedSize * (r.w / coreBodySize);
    const drawH = (atlas.viewBox.h / atlas.viewBox.w) * drawW;
    const dx = -atlas.anchorRatioX * drawW;
    const dy = -atlas.anchorRatioY * drawH;

    const idleAnim = atlas.animations?.idle || Object.values(atlas.animations || {})[0];
    let sx = 0;
    let sy = 0;
    if (idleAnim) {
      const seed = idSeed(b?.id);
      const safeNow = Number.isFinite(now) ? now : 0;
      const norm = ((safeNow / Math.max(0.08, idleAnim.duration || 1)) + seed) % 1;
      const normTime = norm < 0 ? norm + 1 : norm;
      const frameIdx = idleAnim.loop
        ? Math.floor(normTime * atlas.framesPerAnim) % atlas.framesPerAnim
        : clamp(Math.round(normTime * (atlas.framesPerAnim - 1)), 0, atlas.framesPerAnim - 1);
      sx = frameIdx * atlas.frameSize;
      sy = (idleAnim.row || 0) * atlas.frameSize;
    }

    ctx.save();
    ctx.translate(r.cx, r.cy);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(
      atlas.canvas,
      sx,
      sy,
      atlas.frameSize,
      atlas.frameSize,
      dx,
      dy,
      drawW,
      drawH
    );

    const turretCanvas =
      !isFriendly && entry.enemyTurretCanvas && isCanvasSurfaceValid(entry.enemyTurretCanvas)
        ? entry.enemyTurretCanvas
        : entry.turretCanvas && isCanvasSurfaceValid(entry.turretCanvas)
          ? entry.turretCanvas
          : null;
    if (turretCanvas) {
      const rotOffset = Number.isFinite(atlas.rotationOffset) ? atlas.rotationOffset : Math.PI / 2;
      ctx.save();
      ctx.rotate((Number.isFinite(turretAngle) ? turretAngle : -Math.PI / 2) + rotOffset);
      ctx.drawImage(turretCanvas, dx, dy, drawW, drawH);
      ctx.restore();
    }

    ctx.restore();
    return true;
  }
}

function extractSvgInner(svgStr) {
  const s = String(svgStr || '');
  const openEnd = s.indexOf('>');
  const closeStart = s.lastIndexOf('</svg>');
  if (openEnd !== -1 && closeStart > openEnd) {
    return s.slice(openEnd + 1, closeStart);
  }
  return s;
}

function recolorSvgToShadow(markup, color = '#14111f') {
  return String(markup || '')
    .replace(/\bfill=(["'])(?!none\b|transparent\b)[^"']*\1/gi, `fill="${color}"`)
    .replace(/\bstroke=(["'])(?!none\b|transparent\b)[^"']*\1/gi, `stroke="${color}"`);
}

/**
 * Loads non-square 540x960 vector arena map bundles directly via explicit-dimension
 * pure vector SVGs (bypassing square-only character atlas utilities) and notifies
 * ArenaRenderer via `onMapReady(mapId)` when ready.
 */
export class MapBundleManager {
  constructor(opts = {}) {
    this._registry = opts.registry || MAP_BUNDLES;
    this._onMapReady = typeof opts.onMapReady === 'function' ? opts.onMapReady : null;
    this._entries = new Map();
    this._pending = new Map();
    this._bundleJsonCache = new Map();
    if (opts.autoPreload !== false) {
      this._preloadAll();
    }
  }

  _fetchBundleJson(src) {
    let p = this._bundleJsonCache.get(src);
    if (!p) {
      p = fetch(src, { cache: 'default' })
        .then((resp) => {
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          return resp.json();
        })
        .catch((err) => {
          if (this._bundleJsonCache.get(src) === p) {
            this._bundleJsonCache.delete(src);
          }
          throw err;
        });
      this._bundleJsonCache.set(src, p);
    }
    return p;
  }

  _maybeReleaseBundleJson(src) {
    if (!src || !this._bundleJsonCache.has(src)) return;
    for (const [k, meta] of Object.entries(this._registry)) {
      if (meta?.src !== src) continue;
      const entry = this._entries.get(k);
      if (!entry || (entry.status !== 'ready' && entry.status !== 'error')) {
        return;
      }
    }
    this._bundleJsonCache.delete(src);
  }

  getAllKeys() {
    return Object.keys(this._registry);
  }

  isAllReady(keys = this.getAllKeys()) {
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!Object.hasOwn(this._registry, k)) continue;
      if (!this.hasReadyMap(k)) return false;
    }
    return true;
  }

  prefetchJsonForKeys(keys = this.getAllKeys()) {
    if (typeof fetch !== 'function') return Promise.resolve();
    const urls = new Set();
    for (let i = 0; i < keys.length; i++) {
      const meta = this._registry[keys[i]];
      if (meta?.src) urls.add(meta.src);
      if (meta?.enemySrc) urls.add(meta.enemySrc);
    }
    return Promise.allSettled(Array.from(urls, (src) => this._fetchBundleJson(src)));
  }

  async ensureLoaded(keys = this.getAllKeys(), opts = {}) {
    const validKeys = keys.filter((k) => Object.hasOwn(this._registry, k));
    if (validKeys.length === 0) return;

    const onItemComplete = typeof opts.onItemComplete === 'function' ? opts.onItemComplete : null;
    const shouldYield = opts.shouldYield !== false;
    const shouldContinue = typeof opts.shouldContinue === 'function' ? opts.shouldContinue : null;

    if (typeof fetch !== 'function' || typeof Image === 'undefined') {
      if (onItemComplete) {
        for (let i = 0; i < validKeys.length; i++) {
          onItemComplete(validKeys[i], true);
        }
      }
      return;
    }

    this.prefetchJsonForKeys(validKeys);

    for (let i = 0; i < validKeys.length; i++) {
      if (shouldContinue && !shouldContinue()) return;
      const mapId = validKeys[i];
      if (this.hasReadyMap(mapId)) {
        if (onItemComplete) onItemComplete(mapId, true);
        continue;
      }
      await this._loadMap(mapId, this._registry[mapId]);
      if (onItemComplete) onItemComplete(mapId, false);
      if (shouldYield && i < validKeys.length - 1) {
        await yieldToMainThread();
      }
    }
  }

  _preloadAll() {
    if (typeof fetch !== 'function' || typeof Image === 'undefined') return;
    this.ensureLoaded(this.getAllKeys(), { shouldYield: true });
  }

  buildMapSvg(mapEntry, opts = {}) {
    const coord = mapEntry?.meta?.coordinateSpace || {};
    const viewBoxStr = typeof coord.viewBox === 'string' ? coord.viewBox : '0 0 540 960';
    const vb = parseViewBox(viewBoxStr);
    const scale = Number.isFinite(opts.scale) && opts.scale > 0 ? opts.scale : 2;
    const width = Math.round((Number(opts.width) || vb.w) * scale);
    const height = Math.round((Number(opts.height) || vb.h) * scale);
    const center = {
      x: Number.isFinite(coord.center?.x) ? coord.center.x : vb.x + vb.w * 0.5,
      y: Number.isFinite(coord.center?.y) ? coord.center.y : vb.y + vb.h * 0.5,
    };

    const rawParts = Array.isArray(mapEntry?.parts) ? mapEntry.parts : [];
    const parts = rawParts
      .filter((p) => p && p.visible !== false && (p.svgMarkup || p.standaloneSvg))
      .slice()
      .sort((a, b) => (a.drawOrder ?? 0) - (b.drawOrder ?? 0));

    let body = '';
    if (parts.length > 0) {
      const out = [];
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        const layerMarkup = p.svgMarkup
          ? buildPartTransformGroup(p, center)
          : extractSvgInner(p.standaloneSvg);
        const pid = String(p.id || '');
        if (pid.endsWith('-plateau')) {
          out.push(`<g transform="translate(0 4)" opacity="0.18">${recolorSvgToShadow(layerMarkup)}</g>`);
        } else if (pid.endsWith('-bridges')) {
          out.push(`<g transform="translate(3 6)" opacity="0.34">${recolorSvgToShadow(layerMarkup)}</g>`);
        } else if (pid.endsWith('-obstacles')) {
          out.push(`<g transform="translate(4 6)" opacity="0.32">${recolorSvgToShadow(layerMarkup)}</g>`);
        }
        out.push(layerMarkup);
      }
      body = out.join('');
    } else if (typeof mapEntry?.assets?.staticSvg === 'string') {
      body = extractSvgInner(mapEntry.assets.staticSvg);
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBoxStr}" shape-rendering="geometricPrecision">${body}</svg>`;
  }

  _loadMap(mapId, meta) {
    const existing = this._entries.get(mapId);
    if (existing?.status === 'ready' && existing.canvas && isCanvasSurfaceValid(existing.canvas)) {
      return Promise.resolve(true);
    }
    const inflight = this._pending.get(mapId);
    if (inflight) return inflight;

    const task = this._loadMapInternal(mapId, meta).finally(() => {
      this._pending.delete(mapId);
    });
    this._pending.set(mapId, task);
    return task;
  }

  async _loadMapInternal(mapId, meta) {
    const record = { status: 'loading', meta, canvas: null };
    this._entries.set(mapId, record);

    try {
      const raw = await this._fetchBundleJson(meta.src);
      const mapEntry = extractCharacterFromBundle(raw, meta);
      const svg = this.buildMapSvg(mapEntry, { width: meta.width || 540, height: meta.height || 960, scale: 2 });
      const img = await loadSvgDataImage(svg);

      const cw = img.naturalWidth || img.width || 1080;
      const ch = img.naturalHeight || img.height || 1920;
      const canvas = createCanvas(cw, ch);
      const ctx = canvas?.getContext?.('2d');
      if (!canvas || !ctx) throw new Error('Failed to allocate map canvas');

      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(img, 0, 0, cw, ch);
      watchCanvasContextLoss(canvas);

      record.canvas = canvas;
      record.status = 'ready';
      if (this._onMapReady) {
        this._onMapReady(mapId);
      }
      return true;
    } catch {
      record.status = 'error';
      return false;
    } finally {
      this._maybeReleaseBundleJson(meta.src);
    }
  }

  registerMapCanvas(mapId, canvas) {
    this._entries.set(mapId, { status: 'ready', meta: this._registry[mapId] || null, canvas });
    if (this._onMapReady) {
      this._onMapReady(mapId);
    }
  }

  auditAndInvalidateLostAssets({ forceAll = false, probePixels = true } = {}) {
    const invalidated = [];
    for (const [mapId, entry] of Array.from(this._entries.entries())) {
      if (!entry) {
        this._entries.delete(mapId);
        invalidated.push(mapId);
        continue;
      }
      if (entry.status === 'error') {
        this._entries.delete(mapId);
        invalidated.push(mapId);
        continue;
      }
      if (entry.status !== 'ready') continue;

      if (forceAll || !isCanvasSurfaceValid(entry.canvas, { probePixels, kind: 'map' })) {
        releaseCanvas(entry.canvas);
        this._entries.delete(mapId);
        invalidated.push(mapId);
      }
    }
    if (invalidated.length > 0) {
      this._bundleJsonCache.clear();
    }
    return invalidated;
  }

  hasFailedMap(mapId) {
    return this._entries.get(mapId)?.status === 'error';
  }

  hasReadyMap(mapId) {
    const entry = this._entries.get(mapId);
    return Boolean(entry && entry.status === 'ready' && entry.canvas && isCanvasSurfaceValid(entry.canvas));
  }

  getReadyCanvas(mapId) {
    const entry = this._entries.get(mapId);
    if (!entry || entry.status !== 'ready' || !entry.canvas || !isCanvasSurfaceValid(entry.canvas)) return null;
    return entry.canvas;
  }
}
