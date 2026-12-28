import {
  ENTITY_KINDS,
  FOG_STATE,
  GRID_COLS,
  GRID_ROWS,
  TILE_SIZE,
} from '../data/constants.js';

export class FogOfWar {
  constructor(cols = GRID_COLS, rows = GRID_ROWS) {
    this.cols = cols;
    this.rows = rows;
    this.tileCount = cols * rows;
    this.enabled = true;

    // Terrain is known from the start; enemies are hidden under EXPLORED shroud.
    this.grids = [
      new Uint8Array(this.tileCount).fill(FOG_STATE.EXPLORED),
      new Uint8Array(this.tileCount).fill(FOG_STATE.EXPLORED),
    ];

    // Map<entityId, { id, typeId, factionId, team, tileX, tileY, tileW, tileH, x, y }>
    this.ghostBuildings = [new Map(), new Map()];
    this._aliveEnemyBuildingIds = new Set();
    this.version = 1;
  }

  _revealCircle(grid, wx, wy, radius) {
    if (!Number.isFinite(wx) || !Number.isFinite(wy) || radius <= 0) return;

    const minCol = Math.max(0, Math.floor((wx - radius) / TILE_SIZE));
    const maxCol = Math.min(this.cols - 1, Math.floor((wx + radius) / TILE_SIZE));
    const minRow = Math.max(0, Math.floor((wy - radius) / TILE_SIZE));
    const maxRow = Math.min(this.rows - 1, Math.floor((wy + radius) / TILE_SIZE));
    const rSq = radius * radius;

    for (let row = minRow; row <= maxRow; row++) {
      const y0 = row * TILE_SIZE;
      const y1 = y0 + TILE_SIZE;
      const dy = wy < y0 ? y0 - wy : wy > y1 ? wy - y1 : 0;
      const dySq = dy * dy;
      const rowOffset = row * this.cols;

      for (let col = minCol; col <= maxCol; col++) {
        const x0 = col * TILE_SIZE;
        const x1 = x0 + TILE_SIZE;
        const dx = wx < x0 ? x0 - wx : wx > x1 ? wx - x1 : 0;
        if (dx * dx + dySq <= rSq) {
          grid[rowOffset + col] = FOG_STATE.VISIBLE;
        }
      }
    }
  }

  setEnabled(enabled, world = null) {
    this.enabled = Boolean(enabled);
    this.version += 1;
    if (!this.enabled) {
      for (let team = 0; team < 2; team++) {
        this.grids[team].fill(FOG_STATE.VISIBLE);
        this.ghostBuildings[team].clear();
      }
      return;
    }
    for (let team = 0; team < 2; team++) {
      this.grids[team].fill(FOG_STATE.EXPLORED);
      this.ghostBuildings[team].clear();
    }
    if (world) {
      this.update(world);
    }
  }

  update(world) {
    if (!this.enabled) {
      for (let team = 0; team < 2; team++) {
        this.grids[team].fill(FOG_STATE.VISIBLE);
        this.ghostBuildings[team].clear();
      }
      return;
    }

    // Keep lightweight change detection via version bump whenever fog updates
    this.version += 1;

    for (let team = 0; team < 2; team++) {
      const grid = this.grids[team];
      // Reset previously visible tiles back to EXPLORED.
      for (let i = 0; i < this.tileCount; i++) {
        if (grid[i] === FOG_STATE.VISIBLE) {
          grid[i] = FOG_STATE.EXPLORED;
        }
      }
    }

    // Single pass over world.entities for both teams
    const entities = world.entities;
    for (let i = 0; i < entities.length; i++) {
      const entity = entities[i];
      if (entity.isDead || entity.hp <= 0) continue;
      const sight = entity.sightRange || 0;
      if (sight > 0 && (entity.team === 0 || entity.team === 1)) {
        this._revealCircle(this.grids[entity.team], entity.x, entity.y, sight);
      }
    }

    for (let team = 0; team < 2; team++) {
      const grid = this.grids[team];

      // Captured Watchtower grants vision to its owner.
      if (world.watchtower && world.watchtower.ownerTeam === team) {
        this._revealCircle(
          grid,
          world.watchtower.x,
          world.watchtower.y,
          world.watchtower.visionRadius || 180
        );
      }

      // Active temporary vision zones (scanner_sweep / watcher_spore).
      if (world.visionZones) {
        for (let i = 0; i < world.visionZones.length; i++) {
          const vz = world.visionZones[i];
          if (vz.team === team && vz.remaining > 0) {
            this._revealCircle(grid, vz.x, vz.y, vz.radius);
          }
        }
      }

      // Active brief shooter reveals when units fire from Fog of War.
      if (world.firingReveals) {
        for (let i = 0; i < world.firingReveals.length; i++) {
          const fr = world.firingReveals[i];
          if (fr.team === team && fr.remaining > 0) {
            this._revealCircle(grid, fr.x, fr.y, fr.radius);
          }
        }
      }

      // Update ghost buildings for this team.
      this._updateGhostsForTeam(team, world);
    }
  }

  _isBuildingSeen(team, b) {
    if (this.isWorldVisibleToTeam(team, b.x, b.y)) return true;
    const xEnd = b.tileX + b.tileW;
    const yEnd = b.tileY + b.tileH;
    for (let row = b.tileY; row < yEnd; row++) {
      for (let col = b.tileX; col < xEnd; col++) {
        if (this.isTileVisibleToTeam(team, col, row)) {
          return true;
        }
      }
    }
    return false;
  }

  _updateGhostsForTeam(team, world) {
    const ghosts = this.ghostBuildings[team];
    const aliveIds = this._aliveEnemyBuildingIds;
    aliveIds.clear();

    const list = world._buildings || world.entities;
    for (let i = 0; i < list.length; i++) {
      const entity = list[i];
      if (
        entity.kind === ENTITY_KINDS.BUILDING &&
        !entity.isDead &&
        entity.hp > 0 &&
        entity.team !== team
      ) {
        aliveIds.add(entity.id);
        if (!ghosts.has(entity.id) && this._isBuildingSeen(team, entity)) {
          ghosts.set(entity.id, {
            id: entity.id,
            typeId: entity.typeId,
            factionId: entity.factionId,
            team: entity.team,
            tileX: entity.tileX,
            tileY: entity.tileY,
            tileW: entity.tileW,
            tileH: entity.tileH,
            x: entity.x,
            y: entity.y,
          });
        }
      }
    }

    // Clear ghosts once their center/footprint is VISIBLE and the building no longer exists.
    for (const [id, ghost] of ghosts.entries()) {
      if (!aliveIds.has(id) && this._isBuildingSeen(team, ghost)) {
        ghosts.delete(id);
      }
    }
  }

  getGridForTeam(team) {
    return this.grids[team === 1 ? 1 : 0];
  }

  isTileVisibleToTeam(team, col, row) {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) {
      return false;
    }
    if (!this.enabled) {
      return true;
    }
    const grid = this.grids[team === 1 ? 1 : 0];
    return grid[row * this.cols + col] === FOG_STATE.VISIBLE;
  }

  isWorldVisibleToTeam(team, x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const col = Math.floor(x / TILE_SIZE);
    const row = Math.floor(y / TILE_SIZE);
    return this.isTileVisibleToTeam(team, col, row);
  }

  getGhostBuildingsForTeam(team) {
    return Array.from(this.ghostBuildings[team === 1 ? 1 : 0].values());
  }
}
