import { BALANCE } from '../../balance.js';
import {
  GRID_COLS,
  GRID_ROWS,
  TILE_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './constants.js';

function mirrorRow(row, h = 1) {
  return GRID_ROWS - (row + h);
}

function makeResource(id, kind, tileX, tileY, tileW, tileH, amount, yieldPerTrip, teamHint = null) {
  return Object.freeze({
    id,
    kind,
    tileX,
    tileY,
    tileW,
    tileH,
    x: (tileX + tileW / 2) * TILE_SIZE,
    y: (tileY + tileH / 2) * TILE_SIZE,
    amount,
    maxAmount: amount,
    yieldPerTrip,
    teamHint,
  });
}

function makeSymmetricPair(prefix, kind, tileX, tileY, tileW, tileH, amount, yieldPerTrip) {
  const mRow = mirrorRow(tileY, tileH);
  return [
    makeResource(`${prefix}_t0`, kind, tileX, tileY, tileW, tileH, amount, yieldPerTrip, 0),
    makeResource(`${prefix}_t1`, kind, tileX, mRow, tileW, tileH, amount, yieldPerTrip, 1),
  ];
}

function makeSymmetricBlocked(rects) {
  const out = [];
  for (const rect of rects) {
    out.push(Object.freeze({ ...rect, allowAir: true }));
    const mRow = mirrorRow(rect.row, rect.h);
    if (mRow !== rect.row) {
      out.push(Object.freeze({ ...rect, row: mRow, allowAir: true }));
    }
  }
  return Object.freeze(out);
}

function makeStandardResources(goldCoords) {
  const list = [];
  const baseMinerals = [
    [9, 44],
    [11, 45],
    [13, 45],
    [15, 45],
    [17, 44],
  ];
  baseMinerals.forEach(([tx, ty], idx) => {
    list.push(
      ...makeSymmetricPair(
        `min_${idx + 1}`,
        'mineral',
        tx,
        ty,
        1,
        1,
        BALANCE.economy.mineralNodeAmount,
        BALANCE.economy.mineralYieldPerTrip
      )
    );
  });

  const baseGases = [
    [7, 40],
    [18, 40],
  ];
  baseGases.forEach(([tx, ty], idx) => {
    list.push(
      ...makeSymmetricPair(
        `gas_base_${idx + 1}`,
        'gas',
        tx,
        ty,
        2,
        2,
        BALANCE.economy.gasNodeAmount,
        BALANCE.economy.gasYieldPerTrip
      )
    );
  });

  goldCoords.minerals.forEach(([tx, ty], idx) => {
    list.push(
      ...makeSymmetricPair(
        `gold_${idx + 1}`,
        'gold_mineral',
        tx,
        ty,
        1,
        1,
        BALANCE.economy.goldNodeAmount,
        BALANCE.economy.goldYieldPerTrip
      )
    );
  });
  goldCoords.gases.forEach(([tx, ty], idx) => {
    list.push(
      ...makeSymmetricPair(
        `gas_exp_${idx + 1}`,
        'gas',
        tx,
        ty,
        2,
        2,
        BALANCE.economy.gasNodeAmount,
        BALANCE.economy.gasYieldPerTrip
      )
    );
  });

  return Object.freeze(list);
}

function makeExpansionHints(team0Spots) {
  const hints = [];
  team0Spots.forEach(([tx, ty], idx) => {
    const mRow = mirrorRow(ty, 3);
    hints.push(
      Object.freeze({
        id: `exp_${idx + 1}_t0`,
        team: 0,
        tileX: tx,
        tileY: ty,
        tileW: 3,
        tileH: 3,
        x: (tx + 1.5) * TILE_SIZE,
        y: (ty + 1.5) * TILE_SIZE,
      }),
      Object.freeze({
        id: `exp_${idx + 1}_t1`,
        team: 1,
        tileX: tx,
        tileY: mRow,
        tileW: 3,
        tileH: 3,
        x: (tx + 1.5) * TILE_SIZE,
        y: (mRow + 1.5) * TILE_SIZE,
      })
    );
  });
  return Object.freeze(hints);
}

function makeBaseMap({
  id,
  name,
  subtitle,
  description,
  blockedRects,
  bridges,
  expansionSpots,
  goldMinerals,
  goldGases,
  theme,
}) {
  return Object.freeze({
    id,
    name,
    subtitle,
    description,
    cols: GRID_COLS,
    rows: GRID_ROWS,
    tileSize: TILE_SIZE,
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
    startingHQs: Object.freeze({
      0: Object.freeze({ tileX: 12, tileY: 40, tileW: 3, tileH: 3 }),
      1: Object.freeze({ tileX: 12, tileY: 5, tileW: 3, tileH: 3 }),
    }),
    buildZones: Object.freeze({
      0: Object.freeze({ minRow: 28, maxRow: GRID_ROWS - 1 }),
      1: Object.freeze({ minRow: 0, maxRow: 19 }),
      expansionRadiusTiles: 6,
    }),
    blockedTiles: makeSymmetricBlocked(blockedRects),
    bridges: Object.freeze(bridges.map((b) => Object.freeze({ ...b }))),
    watchtower: Object.freeze({
      x: 270,
      y: 480,
      radius: BALANCE.match.watchtowerRadius,
      visionRadius: BALANCE.match.watchtowerVisionRadius,
      energyBonusPerSec: BALANCE.match.watchtowerEnergyBonusPerSec,
    }),
    expansionHints: makeExpansionHints(expansionSpots),
    resources: makeStandardResources({
      minerals: goldMinerals,
      gases: goldGases,
    }),
    stagingPoints: Object.freeze({
      0: Object.freeze({ x: 270, y: 605 }),
      1: Object.freeze({ x: 270, y: 355 }),
    }),
    theme: Object.freeze({
      outlineColor: '#14111f',
      ...theme,
    }),
  });
}

const twin_bridges = makeBaseMap({
  id: 'twin_bridges',
  name: 'Twin Bridges',
  subtitle: 'Sky-River Crossings',
  description: 'Two wide canyon bridges flank a central Watchtower ford and dual gold plateaus.',
  blockedRects: [
    { col: 0, row: 23, w: 3, h: 2, kind: 'chasm' },
    { col: 7, row: 23, w: 4, h: 2, kind: 'chasm' },
    { col: 16, row: 23, w: 4, h: 2, kind: 'chasm' },
    { col: 24, row: 23, w: 3, h: 2, kind: 'chasm' },
    { col: 9, row: 32, w: 2, h: 2, kind: 'rock' },
    { col: 16, row: 32, w: 2, h: 2, kind: 'rock' },
  ],
  bridges: [
    { col: 3, row: 23, w: 4, h: 2 },
    { col: 20, row: 23, w: 4, h: 2 },
  ],
  expansionSpots: [
    [2, 25],
    [22, 25],
  ],
  goldMinerals: [
    [0, 25],
    [0, 26],
    [0, 27],
    [26, 25],
    [26, 26],
    [26, 27],
  ],
  goldGases: [
    [5, 27],
    [20, 27],
  ],
  theme: {
    groundBase: '#4ade80',
    groundAlt: '#22c55e',
    groundEdge: '#15803d',
    chasmColor: '#0284c7',
    chasmAccent: '#38bdf8',
    rockColor: '#94a3b8',
    rockHighlight: '#e2e8f0',
    bridgeColor: '#facc15',
    bridgeTrim: '#f97316',
    accentColor: '#38bdf8',
  },
});

const volcano_basin = makeBaseMap({
  id: 'volcano_basin',
  name: 'Crater Basalt Basin',
  subtitle: 'Magma Flank Arena',
  description: 'Bubbling lava trenches and chunky basalt pillars guard outer bridges and rich flank gold.',
  blockedRects: [
    { col: 0, row: 23, w: 1, h: 2, kind: 'chasm' },
    { col: 5, row: 23, w: 5, h: 2, kind: 'chasm' },
    { col: 17, row: 23, w: 5, h: 2, kind: 'chasm' },
    { col: 26, row: 23, w: 1, h: 2, kind: 'chasm' },
    { col: 0, row: 34, w: 3, h: 2, kind: 'rock' },
    { col: 24, row: 34, w: 3, h: 2, kind: 'rock' },
    { col: 7, row: 29, w: 3, h: 2, kind: 'rock' },
    { col: 17, row: 29, w: 3, h: 2, kind: 'rock' },
  ],
  bridges: [
    { col: 1, row: 23, w: 4, h: 2 },
    { col: 22, row: 23, w: 4, h: 2 },
  ],
  expansionSpots: [
    [2, 25],
    [22, 25],
  ],
  goldMinerals: [
    [0, 25],
    [0, 26],
    [0, 27],
    [26, 25],
    [26, 26],
    [26, 27],
  ],
  goldGases: [
    [5, 27],
    [20, 27],
  ],
  theme: {
    groundBase: '#fb923c',
    groundAlt: '#f97316',
    groundEdge: '#9a3412',
    chasmColor: '#ef4444',
    chasmAccent: '#facc15',
    rockColor: '#475569',
    rockHighlight: '#94a3b8',
    bridgeColor: '#eab308',
    bridgeTrim: '#dc2626',
    accentColor: '#facc15',
  },
});

const astro_deck = makeBaseMap({
  id: 'astro_deck',
  name: 'Astro-Deck Station',
  subtitle: 'Orbital Star-Platform',
  description: 'Neon sky-bridges span deep space voids around a glowing orbital command spire.',
  blockedRects: [
    { col: 0, row: 23, w: 2, h: 2, kind: 'chasm' },
    { col: 7, row: 23, w: 4, h: 2, kind: 'chasm' },
    { col: 16, row: 23, w: 4, h: 2, kind: 'chasm' },
    { col: 25, row: 23, w: 2, h: 2, kind: 'chasm' },
    { col: 10, row: 31, w: 2, h: 2, kind: 'rock' },
    { col: 15, row: 31, w: 2, h: 2, kind: 'rock' },
    { col: 2, row: 36, w: 2, h: 2, kind: 'rock' },
    { col: 23, row: 36, w: 2, h: 2, kind: 'rock' },
  ],
  bridges: [
    { col: 2, row: 23, w: 5, h: 2 },
    { col: 20, row: 23, w: 5, h: 2 },
  ],
  expansionSpots: [
    [2, 25],
    [22, 25],
  ],
  goldMinerals: [
    [0, 25],
    [0, 26],
    [0, 27],
    [26, 25],
    [26, 26],
    [26, 27],
  ],
  goldGases: [
    [5, 27],
    [20, 27],
  ],
  theme: {
    groundBase: '#60a5fa',
    groundAlt: '#3b82f6',
    groundEdge: '#1e3a8a',
    chasmColor: '#311042',
    chasmAccent: '#c084fc',
    rockColor: '#a855f7',
    rockHighlight: '#e9d5ff',
    bridgeColor: '#22d3ee',
    bridgeTrim: '#facc15',
    accentColor: '#22d3ee',
  },
});

export const MAPS = Object.freeze({
  twin_bridges,
  volcano_basin,
  astro_deck,
});

export const MAP_LIST = Object.freeze([twin_bridges, volcano_basin, astro_deck]);

export function getMap(mapId) {
  return typeof mapId === 'string' && Object.hasOwn(MAPS, mapId) ? MAPS[mapId] : null;
}

export function getRandomMapId(rng = Math.random) {
  const n = MAP_LIST.length;
  if (n <= 0) return 'twin_bridges';
  const r = Number(rng());
  const idx = Number.isFinite(r) ? Math.abs(Math.floor(r * n)) % n : 0;
  return MAP_LIST[idx]?.id || 'twin_bridges';
}

export function resolveMapId(mapId, rng = Math.random) {
  if (mapId === 'random') {
    return getRandomMapId(rng);
  }
  return typeof mapId === 'string' && Object.hasOwn(MAPS, mapId) ? mapId : 'twin_bridges';
}
