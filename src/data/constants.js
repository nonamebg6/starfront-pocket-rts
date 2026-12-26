import { BALANCE } from '../../balance.js';

export const APP_VERSION = '1.1.17';
export const APP_BUILD = 40;
export const APP_VERSION_LABEL = `v${APP_VERSION} · Build ${APP_BUILD}`;

export const WORLD_WIDTH = 540;
export const WORLD_HEIGHT = 960;
export const TILE_SIZE = 20;
export const GRID_COLS = 27;
export const GRID_ROWS = 48;

export const TEAMS = Object.freeze({
  PLAYER: 0,
  ENEMY: 1,
  NEUTRAL: -1,
});

export const ENTITY_KINDS = Object.freeze({
  UNIT: 'unit',
  BUILDING: 'building',
});

export const FOG_STATE = Object.freeze({
  UNEXPLORED: 0,
  EXPLORED: 1,
  VISIBLE: 2,
});

export const ORDER_TYPES = Object.freeze({
  IDLE: 'idle',
  MOVE: 'move',
  ATTACK_MOVE: 'attack_move',
  ATTACK_TARGET: 'attack_target',
  HARVEST: 'harvest',
  HOLD: 'hold',
  RETREAT: 'retreat',
});

export const MATCH_PHASE = Object.freeze({
  REGULATION: 'regulation',
  OVERTIME: 'overtime',
  TIEBREAKER: 'tiebreaker',
});

export const MATCH_TIMING = Object.freeze({
  REGULATION_SEC: BALANCE.match.regulationSec,
  OVERTIME_END_SEC: BALANCE.match.overtimeEndSec,
  TIEBREAKER_MAX_SEC: BALANCE.match.tiebreakerMaxSec,
});

export const MATCH_STATUS = Object.freeze({
  PLAYING: 'playing',
  ENDED: 'ended',
});
