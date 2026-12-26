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
  watchtower,
  stagingPoints,
  theme,
}) {
  const wt = watchtower || { x: 270, y: 480 };
  const stages = stagingPoints || {
    0: { x: 270, y: 605 },
    1: { x: 270, y: 355 },
  };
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
      x: wt.x,
      y: wt.y,
      radius: wt.radius ?? BALANCE.match.watchtowerRadius,
      visionRadius: wt.visionRadius ?? BALANCE.match.watchtowerVisionRadius,
      energyBonusPerSec: wt.energyBonusPerSec ?? BALANCE.match.watchtowerEnergyBonusPerSec,
    }),
    expansionHints: makeExpansionHints(expansionSpots),
    resources: makeStandardResources({
      minerals: goldMinerals,
      gases: goldGases,
    }),
    stagingPoints: Object.freeze({
      0: Object.freeze({ x: stages[0].x, y: stages[0].y }),
      1: Object.freeze({ x: stages[1].x, y: stages[1].y }),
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
  subtitle: 'Volcano Ring Arena',
  description: 'A central volcano ringed by gold crystals splits the arena into two choke passes — a Watchtower on the left and a dark flank on the right.',
  blockedRects: [
    // Central ~7x7 rounded volcano (7 cols wide x 8 rows tall with shaved corners for exact vertical symmetry)
    { col: 12, row: 20, w: 3, h: 1, kind: 'volcano' },
    { col: 11, row: 21, w: 5, h: 1, kind: 'volcano' },
    { col: 10, row: 22, w: 7, h: 4, kind: 'volcano' },
    // Outer left & right magma moats + basalt cliff abutments carving two 5-tile choke passes
    { col: 0, row: 23, w: 3, h: 2, kind: 'chasm' },
    { col: 24, row: 23, w: 3, h: 2, kind: 'chasm' },
    { col: 3, row: 23, w: 1, h: 2, kind: 'rock' },
    { col: 23, row: 23, w: 1, h: 2, kind: 'rock' },
    { col: 0, row: 21, w: 3, h: 2, kind: 'rock' },
    { col: 24, row: 21, w: 3, h: 2, kind: 'rock' },
  ],
  bridges: [
    { col: 4, row: 23, w: 5, h: 2 },
    { col: 18, row: 23, w: 5, h: 2 },
  ],
  watchtower: {
    x: 130,
    y: 480,
  },
  stagingPoints: {
    0: { x: 270, y: 630 },
    1: { x: 270, y: 330 },
  },
  expansionSpots: [
    [7, 29],
    [17, 29],
  ],
  // Full 22-crystal gold circle hugging the central volcano (11 south nodes mirrored to 11 north nodes)
  goldMinerals: [
    [9, 24],
    [9, 25],
    [10, 26],
    [11, 27],
    [12, 28],
    [13, 28],
    [14, 28],
    [15, 27],
    [16, 26],
    [17, 25],
    [17, 24],
  ],
  goldGases: [
    [3, 30],
    [22, 30],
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
  subtitle: 'Orbital Star-Hub',
  description: 'Twin orbital flight decks span a wide outer-space gulf linked by one grand octagonal Star-Hub bridge.',
  blockedRects: [
    // Wide outer-space gulf (y=400..560) with sleek 45-degree chamfered outer deck corners (col 0 & 26 at row 19 & 28)
    { col: 0, row: 19, w: 1, h: 1, kind: 'chasm' },
    { col: 26, row: 19, w: 1, h: 1, kind: 'chasm' },
    { col: 0, row: 20, w: 9, h: 1, kind: 'chasm' },
    { col: 18, row: 20, w: 9, h: 1, kind: 'chasm' },
    { col: 0, row: 21, w: 8, h: 1, kind: 'chasm' },
    { col: 19, row: 21, w: 8, h: 1, kind: 'chasm' },
    { col: 0, row: 22, w: 7, h: 4, kind: 'chasm' },
    { col: 20, row: 22, w: 7, h: 4, kind: 'chasm' },
    // Orbital crystal cover pylons flanking the central Star-Hub approaches
    { col: 9, row: 31, w: 2, h: 2, kind: 'rock' },
    { col: 16, row: 31, w: 2, h: 2, kind: 'rock' },
  ],
  bridges: [
    // One grand octagonal central Star-Hub bridge (9-tile necks flaring to 13-tile center hub across y=400..560)
    { col: 9, row: 20, w: 9, h: 8 },
  ],
  watchtower: {
    x: 270,
    y: 480,
  },
  stagingPoints: {
    0: { x: 270, y: 590 },
    1: { x: 270, y: 370 },
  },
  expansionSpots: [
    [2, 30],
    [22, 30],
  ],
  goldMinerals: [
    [0, 29],
    [0, 30],
    [0, 31],
    [0, 32],
    [0, 33],
    [26, 29],
    [26, 30],
    [26, 31],
    [26, 32],
    [26, 33],
  ],
  goldGases: [
    [5, 33],
    [20, 33],
  ],
  theme: {
    groundBase: '#60a5fa',
    groundAlt: '#3b82f6',
    groundEdge: '#1e3a8a',
    chasmColor: '#050816',
    chasmAccent: '#6366f1',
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

export function getRandomMapId(rng = Math.random, excludeId = null) {
  const pool =
    excludeId && MAP_LIST.length > 1
      ? MAP_LIST.filter((m) => m.id !== excludeId)
      : MAP_LIST;
  const list = pool.length > 0 ? pool : MAP_LIST;
  const n = list.length;
  if (n <= 0) return 'twin_bridges';
  const r = Number(rng());
  const idx = Number.isFinite(r) ? Math.abs(Math.floor(r * n)) % n : 0;
  return list[idx]?.id || 'twin_bridges';
}

export function resolveMapId(mapId, rng = Math.random, excludeId = null) {
  if (mapId === 'random') {
    return getRandomMapId(rng, excludeId);
  }
  return typeof mapId === 'string' && Object.hasOwn(MAPS, mapId) ? mapId : 'twin_bridges';
}
