import {
  ENTITY_KINDS,
  GRID_COLS,
  GRID_ROWS,
  TILE_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../data/constants.js';
import { getBuildingDef } from '../data/factions.js';

class MinHeap {
  constructor() {
    this.nodes = [];
    this.priorities = [];
  }

  get size() {
    return this.nodes.length;
  }

  clear() {
    this.nodes.length = 0;
    this.priorities.length = 0;
  }

  push(node, priority) {
    const idx = this.nodes.length;
    this.nodes.push(node);
    this.priorities.push(priority);
    this._siftUp(idx);
  }

  pop() {
    const top = this.nodes[0];
    const lastNode = this.nodes.pop();
    const lastPri = this.priorities.pop();
    if (this.nodes.length > 0) {
      this.nodes[0] = lastNode;
      this.priorities[0] = lastPri;
      this._siftDown(0);
    }
    return top;
  }

  _siftUp(idx) {
    const node = this.nodes[idx];
    const pri = this.priorities[idx];
    while (idx > 0) {
      const parentIdx = (idx - 1) >> 1;
      if (this.priorities[parentIdx] <= pri) break;
      this.nodes[idx] = this.nodes[parentIdx];
      this.priorities[idx] = this.priorities[parentIdx];
      idx = parentIdx;
    }
    this.nodes[idx] = node;
    this.priorities[idx] = pri;
  }

  _siftDown(idx) {
    const len = this.nodes.length;
    const node = this.nodes[idx];
    const pri = this.priorities[idx];
    const half = len >> 1;
    while (idx < half) {
      let left = (idx << 1) + 1;
      const right = left + 1;
      let best = left;
      let bestPri = this.priorities[left];
      if (right < len && this.priorities[right] < bestPri) {
        best = right;
        bestPri = this.priorities[right];
      }
      if (pri <= bestPri) break;
      this.nodes[idx] = this.nodes[best];
      this.priorities[idx] = bestPri;
      idx = best;
    }
    this.nodes[idx] = node;
    this.priorities[idx] = pri;
  }
}

function rectsOverlap(ax, ay, aw, ah, bx, by, bw, bh) {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function rectChebyshevDist(ax, ay, aw, ah, bx, by, bw, bh) {
  const dx = Math.max(bx - (ax + aw - 1), ax - (bx + bw - 1), 0);
  const dy = Math.max(by - (ay + ah - 1), ay - (by + bh - 1), 0);
  return Math.max(dx, dy);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

const DIRS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

const LOS_OFFSETS = new Int8Array([0, 0, 4, 0, -4, 0, 0, 4, 0, -4]);
const OCTILE_DIAG_MINUS_1 = Math.SQRT2 - 1;
const SPATIAL_CELL_SIZE = 60;
const SPATIAL_COLS = Math.ceil(WORLD_WIDTH / SPATIAL_CELL_SIZE);
const SPATIAL_ROWS = Math.ceil(WORLD_HEIGHT / SPATIAL_CELL_SIZE);

function octileDist(dc, dr) {
  const ac = dc < 0 ? -dc : dc;
  const ar = dr < 0 ? -dr : dr;
  return ac > ar ? ac + OCTILE_DIAG_MINUS_1 * ar : ar + OCTILE_DIAG_MINUS_1 * ac;
}

function hashEntityId(id) {
  const s = String(id || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) | 0;
  }
  return h < 0 ? -h : h;
}

export class Pathing {
  constructor(map) {
    this.map = map;
    this.cols = map?.cols || GRID_COLS;
    this.rows = map?.rows || GRID_ROWS;
    this.tileCount = this.cols * this.rows;

    this.staticBlocked = new Uint8Array(this.tileCount);
    if (map?.blockedTiles) {
      for (const rect of map.blockedTiles) {
        const cEnd = Math.min(this.cols, rect.col + rect.w);
        const rEnd = Math.min(this.rows, rect.row + rect.h);
        for (let r = Math.max(0, rect.row); r < rEnd; r++) {
          for (let c = Math.max(0, rect.col); c < cEnd; c++) {
            this.staticBlocked[r * this.cols + c] = 1;
          }
        }
      }
    }

    this.teamGrids = [
      new Uint8Array(this.staticBlocked),
      new Uint8Array(this.staticBlocked),
    ];

    // Reusable A* scratch buffers
    this._heap = new MinHeap();
    this._gScore = new Float32Array(this.tileCount);
    this._parent = new Int32Array(this.tileCount);
    this._closed = new Uint8Array(this.tileCount);
    this._bfsVisited = new Uint8Array(this.tileCount);
    this._spatialBuckets = Array.from({ length: SPATIAL_COLS * SPATIAL_ROWS }, () => []);
  }

  updateGrid(world) {
    this.teamGrids[0].set(this.staticBlocked);
    this.teamGrids[1].set(this.staticBlocked);

    for (const entity of world.entities) {
      if (entity.kind !== ENTITY_KINDS.BUILDING || entity.isDead || entity.hp <= 0) {
        continue;
      }
      const cStart = Math.max(0, entity.tileX);
      const cEnd = Math.min(this.cols, entity.tileX + entity.tileW);
      const rStart = Math.max(0, entity.tileY);
      const rEnd = Math.min(this.rows, entity.tileY + entity.tileH);

      const blocksOwnTeam = !entity.autoLowersForAllies;
      const ownGrid = this.teamGrids[entity.team];
      const enemyGrid = this.teamGrids[1 - entity.team];

      for (let r = rStart; r < rEnd; r++) {
        const rowOff = r * this.cols;
        for (let c = cStart; c < cEnd; c++) {
          enemyGrid[rowOff + c] = 1;
          if (blocksOwnTeam) {
            ownGrid[rowOff + c] = 1;
          }
        }
      }
    }
  }

  isTileWalkable(team, col, row) {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) return false;
    const grid = this.teamGrids[team === 1 ? 1 : 0];
    return grid[row * this.cols + col] === 0;
  }

  _findNearestWalkableTile(grid, startCol, startRow) {
    const startIdx = startRow * this.cols + startCol;
    if (grid[startIdx] === 0) return [startCol, startRow];

    this._bfsVisited.fill(0);
    const queue = [startIdx];
    this._bfsVisited[startIdx] = 1;
    let head = 0;

    while (head < queue.length) {
      const idx = queue[head++];
      const c = idx % this.cols;
      const r = (idx / this.cols) | 0;
      for (let i = 0; i < 4; i++) {
        const nc = c + DIRS[i][0];
        const nr = r + DIRS[i][1];
        if (nc < 0 || nc >= this.cols || nr < 0 || nr >= this.rows) continue;
        const nIdx = nr * this.cols + nc;
        if (this._bfsVisited[nIdx]) continue;
        if (grid[nIdx] === 0) return [nc, nr];
        this._bfsVisited[nIdx] = 1;
        queue.push(nIdx);
      }
    }
    return [startCol, startRow];
  }

  _hasLineOfSight(grid, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const dist = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(dist / (TILE_SIZE * 0.35)));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = ax + dx * t;
      const py = ay + dy * t;
      // Check center and a small lateral safety band so units don't clip corners (zero allocations)
      for (let o = 0; o < LOS_OFFSETS.length; o += 2) {
        const col = Math.floor((px + LOS_OFFSETS[o]) / TILE_SIZE);
        const row = Math.floor((py + LOS_OFFSETS[o + 1]) / TILE_SIZE);
        if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) return false;
        if (grid[row * this.cols + col] !== 0) return false;
      }
    }
    return true;
  }

  _smoothPath(grid, points) {
    if (points.length <= 2) return points;
    const smoothed = [points[0]];
    let anchor = 0;
    while (anchor < points.length - 1) {
      let furthest = anchor + 1;
      for (let probe = points.length - 1; probe > anchor + 1; probe--) {
        if (
          this._hasLineOfSight(
            grid,
            points[anchor].x,
            points[anchor].y,
            points[probe].x,
            points[probe].y
          )
        ) {
          furthest = probe;
          break;
        }
      }
      smoothed.push(points[furthest]);
      anchor = furthest;
    }
    return smoothed;
  }

  findPath(team, startX, startY, goalX, goalY) {
    const grid = this.teamGrids[team === 1 ? 1 : 0];
    const startCol = clamp(Math.floor(startX / TILE_SIZE), 0, this.cols - 1);
    const startRow = clamp(Math.floor(startY / TILE_SIZE), 0, this.rows - 1);
    const rawGoalCol = clamp(Math.floor(goalX / TILE_SIZE), 0, this.cols - 1);
    const rawGoalRow = clamp(Math.floor(goalY / TILE_SIZE), 0, this.rows - 1);

    const goalWasWalkable = grid[rawGoalRow * this.cols + rawGoalCol] === 0;
    const [goalCol, goalRow] = goalWasWalkable
      ? [rawGoalCol, rawGoalRow]
      : this._findNearestWalkableTile(grid, rawGoalCol, rawGoalRow);

    const finalGoalX = goalWasWalkable ? clamp(goalX, 8, WORLD_WIDTH - 8) : (goalCol + 0.5) * TILE_SIZE;
    const finalGoalY = goalWasWalkable ? clamp(goalY, 8, WORLD_HEIGHT - 8) : (goalRow + 0.5) * TILE_SIZE;

    if (startCol === goalCol && startRow === goalRow) {
      return [{ x: finalGoalX, y: finalGoalY }];
    }

    // Fast straight-line path shortcut when unobstructed
    if (
      grid[startRow * this.cols + startCol] === 0 &&
      this._hasLineOfSight(grid, startX, startY, finalGoalX, finalGoalY)
    ) {
      return [{ x: finalGoalX, y: finalGoalY }];
    }

    const startIdx = startRow * this.cols + startCol;
    const goalIdx = goalRow * this.cols + goalCol;

    this._heap.clear();
    this._gScore.fill(Infinity);
    this._parent.fill(-1);
    this._closed.fill(0);

    this._gScore[startIdx] = 0;
    const hStart = octileDist(goalCol - startCol, goalRow - startRow);
    this._heap.push(startIdx, hStart);

    let found = false;
    while (this._heap.size > 0) {
      const curr = this._heap.pop();
      if (curr === goalIdx) {
        found = true;
        break;
      }
      if (this._closed[curr]) continue;
      this._closed[curr] = 1;

      const c = curr % this.cols;
      const r = (curr / this.cols) | 0;
      const currG = this._gScore[curr];
      const currBlocked = grid[curr] !== 0;

      for (let i = 0; i < DIRS.length; i++) {
        const dc = DIRS[i][0];
        const dr = DIRS[i][1];
        const stepCost = DIRS[i][2];
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nc >= this.cols || nr < 0 || nr >= this.rows) continue;

        const nIdx = nr * this.cols + nc;
        if (this._closed[nIdx] || grid[nIdx] !== 0) continue;

        // Prevent diagonal corner cutting unless stepping out of an already-blocked start tile.
        if (dc !== 0 && dr !== 0 && !currBlocked) {
          if (grid[r * this.cols + nc] !== 0 || grid[nr * this.cols + c] !== 0) {
            continue;
          }
        }

        const tentativeG = currG + stepCost;
        if (tentativeG < this._gScore[nIdx]) {
          this._gScore[nIdx] = tentativeG;
          this._parent[nIdx] = curr;
          const h = octileDist(goalCol - nc, goalRow - nr);
          this._heap.push(nIdx, tentativeG + h);
        }
      }
    }

    if (!found) {
      return [
        {
          x: goalWasWalkable ? clamp(goalX, 8, WORLD_WIDTH - 8) : (goalCol + 0.5) * TILE_SIZE,
          y: goalWasWalkable ? clamp(goalY, 8, WORLD_HEIGHT - 8) : (goalRow + 0.5) * TILE_SIZE,
        },
      ];
    }

    const rawWaypoints = [];
    let trace = goalIdx;
    while (trace !== -1 && trace !== startIdx) {
      const tc = trace % this.cols;
      const tr = (trace / this.cols) | 0;
      rawWaypoints.push({
        x: (tc + 0.5) * TILE_SIZE,
        y: (tr + 0.5) * TILE_SIZE,
      });
      trace = this._parent[trace];
    }
    rawWaypoints.reverse();

    // Replace final center with exact goal position if goal tile is walkable.
    if (goalWasWalkable && rawWaypoints.length > 0) {
      rawWaypoints[rawWaypoints.length - 1] = {
        x: clamp(goalX, 8, WORLD_WIDTH - 8),
        y: clamp(goalY, 8, WORLD_HEIGHT - 8),
      };
    }

    const withStart = [{ x: startX, y: startY }, ...rawWaypoints];
    const smoothed = this._smoothPath(grid, withStart);
    smoothed.shift(); // Drop start point
    return smoothed.length > 0 ? smoothed : rawWaypoints;
  }

  _pushOutOfObstacles(world, unit) {
    if (unit.isFlying) {
      unit.x = clamp(unit.x, unit.radius, WORLD_WIDTH - unit.radius);
      unit.y = clamp(unit.y, unit.radius, WORLD_HEIGHT - unit.radius);
      return;
    }

    const r = unit.radius || 9;
    // Resolve overlap against blockedTiles
    if (this.map?.blockedTiles) {
      for (const rect of this.map.blockedTiles) {
        const rx = rect.col * TILE_SIZE;
        const ry = rect.row * TILE_SIZE;
        const rw = rect.w * TILE_SIZE;
        const rh = rect.h * TILE_SIZE;
        const cx = clamp(unit.x, rx, rx + rw);
        const cy = clamp(unit.y, ry, ry + rh);
        const dx = unit.x - cx;
        const dy = unit.y - cy;
        const dSq = dx * dx + dy * dy;
        if (dSq < r * r) {
          if (dSq > 1e-6) {
            const d = Math.sqrt(dSq);
            const push = r - d;
            unit.x += (dx / d) * push;
            unit.y += (dy / d) * push;
          } else {
            // Center inside blocked rect: push out along nearest edge
            const leftD = unit.x - rx;
            const rightD = rx + rw - unit.x;
            const topD = unit.y - ry;
            const botD = ry + rh - unit.y;
            const m = Math.min(leftD, rightD, topD, botD);
            if (m === leftD) unit.x = rx - r;
            else if (m === rightD) unit.x = rx + rw + r;
            else if (m === topD) unit.y = ry - r;
            else unit.y = ry + rh + r;
          }
        }
      }
    }

    // Resolve overlap against blocking buildings (ignoring friendly auto-lowering depots)
    const buildings = world._buildings || world.entities;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (b.kind !== ENTITY_KINDS.BUILDING || b.isDead || b.hp <= 0) continue;
      if (b.autoLowersForAllies && b.team === unit.team) continue;

      const bx = b.tileX * TILE_SIZE;
      const by = b.tileY * TILE_SIZE;
      const bw = b.tileW * TILE_SIZE;
      const bh = b.tileH * TILE_SIZE;
      const cx = clamp(unit.x, bx, bx + bw);
      const cy = clamp(unit.y, by, by + bh);
      const dx = unit.x - cx;
      const dy = unit.y - cy;
      const dSq = dx * dx + dy * dy;
      if (dSq < r * r) {
        if (dSq > 1e-6) {
          const d = Math.sqrt(dSq);
          const push = r - d;
          unit.x += (dx / d) * push;
          unit.y += (dy / d) * push;
        } else {
          const leftD = unit.x - bx;
          const rightD = bx + bw - unit.x;
          const topD = unit.y - by;
          const botD = by + bh - unit.y;
          const m = Math.min(leftD, rightD, topD, botD);
          if (m === leftD) unit.x = bx - r;
          else if (m === rightD) unit.x = bx + bw + r;
          else if (m === topD) unit.y = by - r;
          else unit.y = by + bh + r;
        }
      }
    }

    unit.x = clamp(unit.x, r, WORLD_WIDTH - r);
    unit.y = clamp(unit.y, r, WORLD_HEIGHT - r);
  }

  stepMovement(world, dt, getEffectiveSpeed) {
    const units = world._units || [];
    if (!world._units) {
      for (const e of world.entities) {
        if (e.kind === ENTITY_KINDS.UNIT && !e.isDead && e.hp > 0) {
          units.push(e);
        }
      }
    }

    // Build spatial hash buckets once per tick for O(1) neighbor boids queries
    const buckets = this._spatialBuckets;
    for (let b = 0; b < buckets.length; b++) {
      buckets[b].length = 0;
    }
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const cx = clamp((u.x / SPATIAL_CELL_SIZE) | 0, 0, SPATIAL_COLS - 1);
      const cy = clamp((u.y / SPATIAL_CELL_SIZE) | 0, 0, SPATIAL_ROWS - 1);
      buckets[cy * SPATIAL_COLS + cx].push(i);
    }

    // 1. Desired velocity along path + boids local separation steering
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const speed = getEffectiveSpeed(world, u);

      let moveDirX = 0;
      let moveDirY = 0;
      let wantsMove = false;

      if (speed > 0 && u.wantsMove && u.moveTarget) {
        if (u.isFlying) {
          const dx = u.moveTarget.x - u.x;
          const dy = u.moveTarget.y - u.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 4) {
            moveDirX = dx / dist;
            moveDirY = dy / dist;
            wantsMove = true;
          } else {
            u.wantsMove = false;
            u.path = [];
          }
        } else {
          // Ground unit uses A* waypoint path
          const target = u.moveTarget;
          const needReplan =
            !u.path ||
            u.path.length === 0 ||
            u._repathTimer <= 0 ||
            !u._pathGoal ||
            Math.hypot(u._pathGoal.x - target.x, u._pathGoal.y - target.y) > 14;

          if (needReplan) {
            u.path = this.findPath(u.team, u.x, u.y, target.x, target.y);
            u._pathGoal = { x: target.x, y: target.y };
            u._repathTimer = 0.42 + (hashEntityId(u.id) % 6) * 0.04;
          }
          u._repathTimer -= dt;

          while (u.path.length > 0) {
            const wp = u.path[0];
            const dist = Math.hypot(wp.x - u.x, wp.y - u.y);
            const reachTol = u.path.length === 1 ? 6 : 10;
            if (dist <= reachTol) {
              u.path.shift();
            } else {
              moveDirX = (wp.x - u.x) / dist;
              moveDirY = (wp.y - u.y) / dist;
              wantsMove = true;
              break;
            }
          }

          if (u.path.length === 0 && !wantsMove) {
            u.wantsMove = false;
          }
        }
      }

      // Local boids separation from nearby units via 3x3 spatial cell neighborhood
      let sepX = 0;
      let sepY = 0;
      if (speed > 0) {
        const uRad = u.radius || 9;
        const uFly = Boolean(u.isFlying);
        const cx = clamp((u.x / SPATIAL_CELL_SIZE) | 0, 0, SPATIAL_COLS - 1);
        const cy = clamp((u.y / SPATIAL_CELL_SIZE) | 0, 0, SPATIAL_ROWS - 1);
        const minCx = cx > 0 ? cx - 1 : 0;
        const maxCx = cx < SPATIAL_COLS - 1 ? cx + 1 : SPATIAL_COLS - 1;
        const minCy = cy > 0 ? cy - 1 : 0;
        const maxCy = cy < SPATIAL_ROWS - 1 ? cy + 1 : SPATIAL_ROWS - 1;

        for (let ny = minCy; ny <= maxCy; ny++) {
          const rowOff = ny * SPATIAL_COLS;
          for (let nx = minCx; nx <= maxCx; nx++) {
            const cell = buckets[rowOff + nx];
            for (let k = 0; k < cell.length; k++) {
              const j = cell[k];
              if (i === j) continue;
              const other = units[j];
              if (Boolean(other.isFlying) !== uFly) continue;
              const minSep = uRad + (other.radius || 9) + 2;
              const dx = u.x - other.x;
              const dy = u.y - other.y;
              const dSq = dx * dx + dy * dy;
              if (dSq < minSep * minSep) {
                if (dSq > 0.001) {
                  const d = Math.sqrt(dSq);
                  const strength = (minSep - d) / minSep;
                  sepX += (dx / d) * strength;
                  sepY += (dy / d) * strength;
                } else {
                  const baseAngle =
                    i < j ? (i * 1.618 + j) % 6.283 : ((j * 1.618 + i) % 6.283) + Math.PI;
                  sepX += Math.cos(baseAngle) * 0.5;
                  sepY += Math.sin(baseAngle) * 0.5;
                }
              }
            }
          }
        }
      }

      let vx = 0;
      let vy = 0;
      if (wantsMove && speed > 0) {
        const combX = moveDirX + sepX * 0.75;
        const combY = moveDirY + sepY * 0.75;
        const mag = Math.hypot(combX, combY);
        if (mag > 0.001) {
          vx = (combX / mag) * speed;
          vy = (combY / mag) * speed;
          u.facing = Math.atan2(vy, vx);
        } else if (moveDirX !== 0 || moveDirY !== 0) {
          u.facing = Math.atan2(moveDirY, moveDirX);
        }
      } else if (speed > 0 && (sepX !== 0 || sepY !== 0)) {
        // Gentle idle separation so units don't stack identically
        const sepMag = Math.hypot(sepX, sepY);
        const pushSpeed = Math.min(speed * 0.55, sepMag * 35);
        if (sepMag > 0.001) {
          vx = (sepX / sepMag) * pushSpeed;
          vy = (sepY / sepMag) * pushSpeed;
        }
      }

      u.vx = vx;
      u.vy = vy;
      if (vx !== 0 || vy !== 0) {
        u.x += vx * dt;
        u.y += vy * dt;
        this._pushOutOfObstacles(world, u);
      }
    }
  }

  canPlaceBuilding(world, team, buildingTypeId, tileX, tileY) {
    if (!Number.isInteger(tileX) || !Number.isInteger(tileY)) {
      return { ok: false, reason: 'Invalid tile coordinates' };
    }
    const factionId = world.teamFactions[team];
    const buildingDef = getBuildingDef(factionId, buildingTypeId);
    if (!buildingDef) {
      return { ok: false, reason: 'Unknown building type' };
    }

    const bz = this.map.buildZones[team];
    const expR = this.map.buildZones.expansionRadiusTiles ?? 6;
    const allBuildings = world._buildings || world.entities;
    const friendlyMainBases = [];
    for (let i = 0; i < allBuildings.length; i++) {
      const e = allBuildings[i];
      if (
        e.kind === ENTITY_KINDS.BUILDING &&
        !e.isDead &&
        e.hp > 0 &&
        e.team === team &&
        e.isMainBase &&
        e.isConstructed
      ) {
        friendlyMainBases.push(e);
      }
    }

    if (buildingDef.isGasExtractor) {
      const geyser = world.resources.find(
        (r) =>
          r.kind === 'gas' &&
          r.amount > 0 &&
          tileX >= r.tileX &&
          tileX < r.tileX + r.tileW &&
          tileY >= r.tileY &&
          tileY < r.tileY + r.tileH
      );
      if (!geyser) {
        return { ok: false, reason: 'Must place on an open gas geyser' };
      }

      // Check territory & Fog of War BEFORE checking dynamic geyser occupancy (prevents FoW scouting oracle)
      const inBuildZone =
        geyser.tileY >= bz.minRow && geyser.tileY + geyser.tileH - 1 <= bz.maxRow;
      const nearBase = friendlyMainBases.some((base) => {
        const cheb = rectChebyshevDist(
          geyser.tileX,
          geyser.tileY,
          geyser.tileW,
          geyser.tileH,
          base.tileX,
          base.tileY,
          base.tileW,
          base.tileH
        );
        const pxDist = Math.hypot(geyser.x - base.x, geyser.y - base.y);
        return cheb <= expR || pxDist <= 220;
      });

      if (!inBuildZone && !nearBase) {
        return { ok: false, reason: 'Geyser is outside buildable territory' };
      }
      if (!inBuildZone && world.fog && !world.fog.isWorldVisibleToTeam(team, geyser.x, geyser.y)) {
        return { ok: false, reason: 'Requires vision to build outside home zone' };
      }

      const occupied = allBuildings.some(
        (e) =>
          e.kind === ENTITY_KINDS.BUILDING &&
          !e.isDead &&
          e.hp > 0 &&
          rectsOverlap(
            e.tileX,
            e.tileY,
            e.tileW,
            e.tileH,
            geyser.tileX,
            geyser.tileY,
            geyser.tileW,
            geyser.tileH
          )
      );
      if (occupied) {
        return { ok: false, reason: 'Geyser already has an extractor' };
      }

      return { ok: true, geyser, tileX: geyser.tileX, tileY: geyser.tileY };
    }

    const w = buildingDef.tileW;
    const h = buildingDef.tileH;

    // 1. Static checks first (bounds, blocked terrain, static resources)
    if (tileX < 0 || tileY < 0 || tileX + w > this.cols || tileY + h > this.rows) {
      return { ok: false, reason: 'Out of map bounds' };
    }

    if (this.map.blockedTiles) {
      for (const rect of this.map.blockedTiles) {
        if (rectsOverlap(tileX, tileY, w, h, rect.col, rect.row, rect.w, rect.h)) {
          return { ok: false, reason: 'Blocked terrain' };
        }
      }
    }

    for (const r of world.resources) {
      if (rectsOverlap(tileX, tileY, w, h, r.tileX, r.tileY, r.tileW, r.tileH)) {
        return { ok: false, reason: 'Overlaps resource node' };
      }
      if (r.kind === 'mineral' || r.kind === 'gold_mineral') {
        const cheb = rectChebyshevDist(tileX, tileY, w, h, r.tileX, r.tileY, r.tileW, r.tileH);
        if (cheb <= 1) {
          return { ok: false, reason: 'Too close to mineral lane' };
        }
      }
    }

    // 2. Territory & Fog-of-War vision checks BEFORE dynamic entity overlap (prevents FoW scouting oracle)
    const inBuildZone = tileY >= bz.minRow && tileY + h - 1 <= bz.maxRow;
    const cx = (tileX + w / 2) * TILE_SIZE;
    const cy = (tileY + h / 2) * TILE_SIZE;
    const nearFriendlyBase = friendlyMainBases.some(
      (base) =>
        rectChebyshevDist(tileX, tileY, w, h, base.tileX, base.tileY, base.tileW, base.tileH) <=
        expR
    );

    const isOwnNaturalExpansion =
      buildingDef.isMainBase &&
      (this.map.expansionHints || []).some(
        (hint) =>
          hint.team === team &&
          rectChebyshevDist(tileX, tileY, w, h, hint.tileX, hint.tileY, hint.tileW, hint.tileH) <= 2
      );

    if (!inBuildZone && !isOwnNaturalExpansion && world.fog && !world.fog.isWorldVisibleToTeam(team, cx, cy)) {
      return { ok: false, reason: 'Requires vision to build outside home zone' };
    }

    const isGoldExpansionSpot =
      !inBuildZone &&
      !nearFriendlyBase &&
      buildingDef.isMainBase &&
      world.resources.some(
        (r) =>
          r.kind === 'gold_mineral' &&
          rectChebyshevDist(tileX, tileY, w, h, r.tileX, r.tileY, r.tileW, r.tileH) <= 7
      );

    if (!inBuildZone && !nearFriendlyBase && !isGoldExpansionSpot) {
      return {
        ok: false,
        reason: buildingDef.isMainBase
          ? 'Expansion HQ must be within 7 tiles of gold minerals'
          : 'Outside buildable territory',
      };
    }

    // 3. Dynamic checks: existing buildings & enemy unit obstruction (only checked after territory/vision pass)
    for (let i = 0; i < allBuildings.length; i++) {
      const e = allBuildings[i];
      if (e.kind !== ENTITY_KINDS.BUILDING || e.isDead || e.hp <= 0) continue;
      if (rectsOverlap(tileX, tileY, w, h, e.tileX, e.tileY, e.tileW, e.tileH)) {
        return { ok: false, reason: 'Overlaps existing structure' };
      }
    }

    // Prevent dropping buildings directly onto visible enemy ground units (stops Sieged/Burrowed displacement exploit)
    const rx = tileX * TILE_SIZE;
    const ry = tileY * TILE_SIZE;
    const rw = w * TILE_SIZE;
    const rh = h * TILE_SIZE;
    const allUnits = world._units || world.entities;
    for (let i = 0; i < allUnits.length; i++) {
      const u = allUnits[i];
      if (u.kind !== ENTITY_KINDS.UNIT || u.isDead || u.hp <= 0 || u.team === team || u.isFlying) {
        continue;
      }
      const r = u.radius || 9;
      if (u.x + r > rx && u.x - r < rx + rw && u.y + r > ry && u.y - r < ry + rh) {
        if (!world.fog || world.fog.isWorldVisibleToTeam(team, u.x, u.y)) {
          return { ok: false, reason: 'Blocked by enemy units' };
        }
      }
    }

    if (inBuildZone || nearFriendlyBase) {
      return { ok: true, tileX, tileY };
    }

    // Main base expansion rule: no visible enemy combat unit within 90px
    const enemyThreat = allUnits.some(
      (e) =>
        e.kind === ENTITY_KINDS.UNIT &&
        !e.isDead &&
        e.hp > 0 &&
        e.team !== team &&
        !e.isWorker &&
        (!world.fog || world.fog.isWorldVisibleToTeam(team, e.x, e.y)) &&
        Math.hypot(e.x - cx, e.y - cy) <= 90
    );
    if (enemyThreat) {
      return { ok: false, reason: 'Enemy combat units contesting expansion' };
    }

    return { ok: true, tileX, tileY };
  }
}
