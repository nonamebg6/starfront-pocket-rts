import { ENTITY_KINDS, GRID_COLS, GRID_ROWS, TILE_SIZE } from '../data/constants.js';

const TAP_THRESHOLD_PX = 14;
const ARMY_TOUCH_TAP_THRESHOLD_PX = 20;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function findClosestVisibleEnemyNear(
  entities,
  viewerTeam,
  wx,
  wy,
  radius,
  { canHitAir = true, canHitGround = true } = {}
) {
  if (!Array.isArray(entities) || entities.length === 0) return null;
  const team = viewerTeam === 1 ? 1 : 0;
  let bestTarget = null;
  let bestEdgeDist = Infinity;
  let bestCenterDist = Infinity;

  for (const ent of entities) {
    if (!ent || ent.team === team || ent.team < 0) continue;
    if (ent.isDead || (ent.hp != null && ent.hp <= 0)) continue;
    const isAir = Boolean(ent.isFlying);
    if (isAir && !canHitAir) continue;
    if (!isAir && !canHitGround) continue;

    const isBuilding = ent.kind === ENTITY_KINDS.BUILDING || ent.tileW != null;
    let edgeDist;
    let centerDist;
    if (isBuilding) {
      const w = (ent.tileW || 2) * TILE_SIZE;
      const h = (ent.tileH || 2) * TILE_SIZE;
      const x0 = ent.tileX != null ? ent.tileX * TILE_SIZE : ent.x - w / 2;
      const y0 = ent.tileY != null ? ent.tileY * TILE_SIZE : ent.y - h / 2;
      const cx = Math.max(x0, Math.min(wx, x0 + w));
      const cy = Math.max(y0, Math.min(wy, y0 + h));
      edgeDist = Math.hypot(wx - cx, wy - cy);
      centerDist = Math.hypot(wx - (x0 + w / 2), wy - (y0 + h / 2));
    } else {
      centerDist = Math.hypot(wx - ent.x, wy - ent.y);
      edgeDist = Math.max(0, centerDist - (ent.radius || 10));
    }

    if (edgeDist > radius) continue;
    if (
      edgeDist < bestEdgeDist - 0.001 ||
      (Math.abs(edgeDist - bestEdgeDist) <= 0.001 && centerDist < bestCenterDist)
    ) {
      bestEdgeDist = edgeDist;
      bestCenterDist = centerDist;
      bestTarget = ent;
    }
  }

  return bestTarget;
}

export class InputController {
  constructor(canvas, renderer, callbacks = {}) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.callbacks = callbacks;

    this._attached = false;
    this._activePointerId = null;
    this._pointerType = 'mouse';
    this._downClientX = 0;
    this._downClientY = 0;
    this._downWorld = null;
    this._isLassoing = false;
    this._isDraggingPlacement = false;
    this._lastUnitTap = null;

    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
    this._onPointerCancel = this._handlePointerCancel.bind(this);
    this._onKeyDown = this._handleKeyDown.bind(this);
  }

  attach() {
    if (this._attached || !this.canvas) return;
    this._attached = true;
    this.canvas.addEventListener('pointerdown', this._onPointerDown, { passive: true });
    this.canvas.addEventListener('pointermove', this._onPointerMove, { passive: true });
    window.addEventListener('pointerup', this._onPointerUp, { passive: true });
    window.addEventListener('pointercancel', this._onPointerCancel, { passive: true });
    window.addEventListener('keydown', this._onKeyDown);
  }

  detach() {
    if (!this._attached || !this.canvas) return;
    this._attached = false;
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerCancel);
    window.removeEventListener('keydown', this._onKeyDown);
    this._lastUnitTap = null;
    this._resetPointer();
  }

  _getViewerTeam() {
    return this.callbacks.getViewerTeam ? (this.callbacks.getViewerTeam() === 1 ? 1 : 0) : 0;
  }

  _getUiState() {
    return this.callbacks.getUiState ? this.callbacks.getUiState() || {} : {};
  }

  _getSnapshot() {
    return this.callbacks.getSnapshot ? this.callbacks.getSnapshot() : null;
  }

  _hasSelectedArmy(uiState) {
    if (uiState.hasSelectedArmy) return true;
    const sel = uiState.selectedUnitIds;
    if (!sel) return false;
    if (sel instanceof Set) return sel.size > 0;
    if (Array.isArray(sel)) return sel.length > 0;
    return false;
  }

  _clientToWorld(clientX, clientY) {
    const viewerTeam = this._getViewerTeam();
    return this.renderer.screenToWorld(clientX, clientY, viewerTeam);
  }

  _snapTile(wx, wy, placementMode) {
    const tileW = placementMode?.tileW || 2;
    const tileH = placementMode?.tileH || 2;
    const tileX = clamp(Math.round(wx / TILE_SIZE - tileW / 2), 0, GRID_COLS - tileW);
    const tileY = clamp(Math.round(wy / TILE_SIZE - tileH / 2), 0, GRID_ROWS - tileH);
    return { tileX, tileY };
  }

  _extractEntities(snapshot) {
    if (!snapshot) return [];
    if (Array.isArray(snapshot.entities)) return snapshot.entities;
    return [...(snapshot.buildings || []), ...(snapshot.units || [])];
  }

  _findEnemyAt(wx, wy) {
    if (this.callbacks.findEnemyAt) {
      return this.callbacks.findEnemyAt(wx, wy);
    }
    const snapshot = this._getSnapshot();
    const viewerTeam = this._getViewerTeam();
    const entities = this._extractEntities(snapshot);

    let bestId = null;
    let bestDist = Infinity;

    for (const ent of entities) {
      if (ent.team === viewerTeam || ent.team < 0) continue;
      const isBuilding = ent.kind === ENTITY_KINDS.BUILDING || ent.tileW != null;
      if (isBuilding) {
        const w = (ent.tileW || 2) * TILE_SIZE;
        const h = (ent.tileH || 2) * TILE_SIZE;
        const x0 = ent.tileX != null ? ent.tileX * TILE_SIZE : ent.x - w / 2;
        const y0 = ent.tileY != null ? ent.tileY * TILE_SIZE : ent.y - h / 2;
        if (wx >= x0 - 8 && wx <= x0 + w + 8 && wy >= y0 - 8 && wy <= y0 + h + 8) {
          const d = Math.hypot(wx - (x0 + w / 2), wy - (y0 + h / 2));
          if (d < bestDist) {
            bestDist = d;
            bestId = ent.id;
          }
        }
      } else {
        const hitR = (ent.radius || 10) + 14;
        const d = Math.hypot(wx - ent.x, wy - ent.y);
        if (d <= hitR && d < bestDist) {
          bestDist = d;
          bestId = ent.id;
        }
      }
    }
    return bestId;
  }

  _findFriendlyBuildingAt(wx, wy) {
    if (this.callbacks.findBuildingAt) {
      return this.callbacks.findBuildingAt(wx, wy);
    }
    const snapshot = this._getSnapshot();
    const viewerTeam = this._getViewerTeam();
    const entities = this._extractEntities(snapshot);

    let bestPaddedId = null;
    let bestPaddedDistSq = Infinity;
    for (const ent of entities) {
      if (ent.team !== viewerTeam) continue;
      if (ent.kind !== ENTITY_KINDS.BUILDING && ent.tileW == null) continue;
      const w = (ent.tileW || 2) * TILE_SIZE;
      const h = (ent.tileH || 2) * TILE_SIZE;
      const x0 = ent.tileX != null ? ent.tileX * TILE_SIZE : ent.x - w / 2;
      const y0 = ent.tileY != null ? ent.tileY * TILE_SIZE : ent.y - h / 2;
      // Prefer exact interior hit so adjacent buildings never get shadowed by an earlier building's +6px border
      if (wx >= x0 && wx <= x0 + w && wy >= y0 && wy <= y0 + h) {
        return ent.id;
      }
      if (wx >= x0 - 6 && wx <= x0 + w + 6 && wy >= y0 - 6 && wy <= y0 + h + 6) {
        const cx = x0 + w * 0.5;
        const cy = y0 + h * 0.5;
        const dSq = (wx - cx) * (wx - cx) + (wy - cy) * (wy - cy);
        if (dSq < bestPaddedDistSq) {
          bestPaddedDistSq = dSq;
          bestPaddedId = ent.id;
        }
      }
    }
    return bestPaddedId;
  }

  _findFriendlyUnitsInRect(rect) {
    const snapshot = this._getSnapshot();
    const viewerTeam = this._getViewerTeam();
    const entities = this._extractEntities(snapshot);
    const minX = Math.min(rect.x, rect.x + rect.w);
    const maxX = Math.max(rect.x, rect.x + rect.w);
    const minY = Math.min(rect.y, rect.y + rect.h);
    const maxY = Math.max(rect.y, rect.y + rect.h);

    const ids = [];
    for (const ent of entities) {
      if (ent.team !== viewerTeam) continue;
      if (ent.kind === ENTITY_KINDS.BUILDING || ent.tileW != null) continue;
      const r = ent.radius || 10;
      if (ent.x + r >= minX && ent.x - r <= maxX && ent.y + r >= minY && ent.y - r <= maxY) {
        ids.push(ent.id);
      }
    }
    return ids;
  }

  _findFriendlyUnitAt(wx, wy) {
    return this._findFriendlyUnitEntityAt(wx, wy)?.id ?? null;
  }

  _findFriendlyUnitEntityAt(wx, wy) {
    const snapshot = this._getSnapshot();
    const viewerTeam = this._getViewerTeam();
    const entities = this._extractEntities(snapshot);
    let bestEnt = null;
    let bestDist = Infinity;
    for (const ent of entities) {
      if (ent.team !== viewerTeam) continue;
      if (ent.kind === ENTITY_KINDS.BUILDING || ent.tileW != null) continue;
      if (ent.isMule) continue;
      const d = Math.hypot(wx - ent.x, wy - ent.y);
      if (d <= (ent.radius || 10) + 12 && d < bestDist) {
        bestDist = d;
        bestEnt = ent;
      }
    }
    return bestEnt;
  }

  _resolveExtractorResourceId(ent, snapshot) {
    if (!ent || !ent.isGasExtractor) return null;
    if (ent.resourceId != null) return ent.resourceId;
    for (const r of snapshot?.resources || []) {
      if (r.kind === 'gas' && Math.hypot(r.x - ent.x, r.y - ent.y) <= 28) {
        return r.id;
      }
    }
    return null;
  }

  _findResourceAt(wx, wy) {
    const snapshot = this._getSnapshot();
    if (!snapshot) return null;
    const viewerTeam = this._getViewerTeam();
    const entities = this._extractEntities(snapshot);

    // 1. Check friendly gas extractors sitting over gas geysers
    for (const ent of entities) {
      if (ent.team !== viewerTeam) continue;
      if (ent.kind !== ENTITY_KINDS.BUILDING && ent.tileW == null) continue;
      const resolvedResId = this._resolveExtractorResourceId(ent, snapshot);
      if (resolvedResId == null) continue;
      const w = (ent.tileW || 2) * TILE_SIZE;
      const h = (ent.tileH || 2) * TILE_SIZE;
      const x0 = ent.tileX != null ? ent.tileX * TILE_SIZE : ent.x - w / 2;
      const y0 = ent.tileY != null ? ent.tileY * TILE_SIZE : ent.y - h / 2;
      if (wx >= x0 - 8 && wx <= x0 + w + 8 && wy >= y0 - 8 && wy <= y0 + h + 8) {
        return {
          resourceId: resolvedResId,
          kind: 'gas',
          hasFriendlyExtractor: Boolean(ent.isConstructed),
          dist: Math.hypot(wx - (x0 + w / 2), wy - (y0 + h / 2)),
        };
      }
    }

    // 2. Check raw mineral crystals & gas geysers
    let bestRes = null;
    let bestDist = Infinity;
    for (const r of snapshot.resources || []) {
      if (r.amount != null && r.amount <= 0) continue;
      const hitRadius = r.kind === 'gas' ? 32 : 28;
      const d = Math.hypot(wx - r.x, wy - r.y);
      if (d <= hitRadius && d < bestDist) {
        bestDist = d;
        bestRes = r;
      }
    }
    if (!bestRes) return null;

    let hasFriendlyExtractor = false;
    if (bestRes.kind === 'gas') {
      hasFriendlyExtractor = entities.some(
        (ent) =>
          ent.team === viewerTeam &&
          (ent.kind === ENTITY_KINDS.BUILDING || ent.tileW != null) &&
          ent.isGasExtractor &&
          ent.isConstructed &&
          this._resolveExtractorResourceId(ent, snapshot) === bestRes.id
      );
    }

    return {
      resourceId: bestRes.id,
      kind: bestRes.kind,
      hasFriendlyExtractor,
      dist: bestDist,
    };
  }

  _hasSelectedWorkers(uiState) {
    const snapshot = this._getSnapshot();
    const entities = this._extractEntities(snapshot);
    const sel = uiState?.selectedUnitIds;
    const selectedIds = sel instanceof Set ? sel : new Set(Array.isArray(sel) ? sel : []);
    if (selectedIds.size === 0) return false;
    return entities.some((ent) => selectedIds.has(ent.id) && Boolean(ent.isWorker));
  }

  _isWorkerGasExtractorTap(buildingId, uiState) {
    const snapshot = this._getSnapshot();
    const entities = this._extractEntities(snapshot);
    const building = entities.find((ent) => ent.id === buildingId);
    if (
      !building ||
      !building.isGasExtractor ||
      !building.isConstructed ||
      this._resolveExtractorResourceId(building, snapshot) == null
    ) {
      return false;
    }

    const sel = uiState.selectedUnitIds;
    const selectedIds = sel instanceof Set ? sel : new Set(Array.isArray(sel) ? sel : []);
    if (selectedIds.size === 0) return false;

    return entities.some((ent) => selectedIds.has(ent.id) && Boolean(ent.isWorker));
  }

  previewPlacementAtClientPoint(clientX, clientY) {
    const uiState = this._getUiState();
    const pm = uiState.placementMode;
    if (!pm) return;
    const pt = this._clientToWorld(clientX, clientY);
    const { tileX, tileY } = this._snapTile(pt.wx, pt.wy, pm);
    if (pm.tileX === tileX && pm.tileY === tileY) return;
    this.callbacks.onPlacePreview?.(tileX, tileY, pt.wx, pt.wy);
  }

  confirmPlacementAtClientPoint(clientX, clientY) {
    const uiState = this._getUiState();
    if (!uiState.placementMode) return;
    const pt = this._clientToWorld(clientX, clientY);
    const { tileX, tileY } = this._snapTile(pt.wx, pt.wy, uiState.placementMode);
    this.callbacks.onPlaceConfirm?.(tileX, tileY, pt.wx, pt.wy);
  }

  _handlePointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    if (this._activePointerId !== null) return;

    this._activePointerId = e.pointerId ?? 1;
    this._pointerType = e.pointerType || 'mouse';
    this._downClientX = e.clientX;
    this._downClientY = e.clientY;
    this._isLassoing = false;

    try {
      this.canvas.setPointerCapture?.(this._activePointerId);
    } catch {
      // Ignore synthetic event errors in test/non-DOM environments
    }

    const uiState = this._getUiState();
    if (uiState.placementMode) {
      this._isDraggingPlacement = true;
      this.callbacks.onPlacementDragChange?.(true);
      this._downWorld = this._clientToWorld(e.clientX, e.clientY);
      this.previewPlacementAtClientPoint(e.clientX, e.clientY);
      return;
    }

    this._downWorld = this._clientToWorld(e.clientX, e.clientY);
  }

  _handlePointerMove(e) {
    const uiState = this._getUiState();
    const pointerType = e.pointerType || this._pointerType || 'mouse';

    // Hover or drag during placement mode
    if (uiState.placementMode) {
      if (this._activePointerId === null && pointerType === 'touch') return;
      if (this._isDraggingPlacement) {
        const cancelRect =
          typeof document !== 'undefined'
            ? document.getElementById('deck-drag-cancel')?.getBoundingClientRect?.()
            : null;
        const overCancel = Boolean(
          cancelRect &&
            cancelRect.width > 0 &&
            cancelRect.height > 0 &&
            e.clientX >= cancelRect.left &&
            e.clientX <= cancelRect.right &&
            e.clientY >= cancelRect.top &&
            e.clientY <= cancelRect.bottom
        );
        this.callbacks.onPlacementCancelHover?.(overCancel);
      }
      this.previewPlacementAtClientPoint(e.clientX, e.clientY, pointerType);
      return;
    }

    if (uiState.targetingAbility) {
      const pt = this._clientToWorld(e.clientX, e.clientY);
      this.callbacks.onTargetPreview?.(pt.wx, pt.wy);
      return;
    }

    if (uiState.settingRally || uiState.rallyMode) {
      return;
    }

    if (this._activePointerId === null || (e.pointerId ?? 1) !== this._activePointerId) return;

    const dist = Math.hypot(e.clientX - this._downClientX, e.clientY - this._downClientY);
    const tapThreshold =
      pointerType === 'touch' && uiState.activeTab === 'army' && this._hasSelectedArmy(uiState)
        ? ARMY_TOUCH_TAP_THRESHOLD_PX
        : TAP_THRESHOLD_PX;
    if (dist > tapThreshold) {
      this._isLassoing = true;
      const cur = this._clientToWorld(e.clientX, e.clientY);
      const start = this._downWorld || cur;
      const rect = {
        x: Math.min(start.wx, cur.wx),
        y: Math.min(start.wy, cur.wy),
        w: Math.abs(cur.wx - start.wx),
        h: Math.abs(cur.wy - start.wy),
      };
      this.callbacks.onLassoChange?.(rect);
    }
  }

  _handlePointerUp(e) {
    if (this._activePointerId === null || (e.pointerId ?? 1) !== this._activePointerId) return;

    const uiState = this._getUiState();
    const pointerType = e.pointerType || this._pointerType || 'mouse';

    // 1. Building Placement Mode
    if (uiState.placementMode) {
      const cancelRect =
        typeof document !== 'undefined'
          ? document.getElementById('deck-drag-cancel')?.getBoundingClientRect?.()
          : null;
      const deckRect =
        typeof document !== 'undefined'
          ? document.getElementById('command-deck')?.getBoundingClientRect?.()
          : null;
      const canvasRect = this.canvas?.getBoundingClientRect?.() || null;
      const droppedOnCancel = Boolean(
        cancelRect &&
          cancelRect.width > 0 &&
          cancelRect.height > 0 &&
          e.clientX >= cancelRect.left &&
          e.clientX <= cancelRect.right &&
          e.clientY >= cancelRect.top &&
          e.clientY <= cancelRect.bottom
      );
      const droppedOnDeck = Boolean(
        deckRect &&
          deckRect.width > 0 &&
          deckRect.height > 0 &&
          e.clientY >= deckRect.top
      );
      const droppedOutsideCanvas = Boolean(
        canvasRect &&
          canvasRect.width > 0 &&
          canvasRect.height > 0 &&
          (e.clientX < canvasRect.left ||
            e.clientX > canvasRect.right ||
            e.clientY < canvasRect.top ||
            e.clientY > canvasRect.bottom)
      );
      if (droppedOnCancel || droppedOnDeck || droppedOutsideCanvas) {
        this.callbacks.onCancelMode?.();
        this._resetPointer();
        return;
      }
      this.confirmPlacementAtClientPoint(e.clientX, e.clientY, pointerType);
      this._resetPointer();
      return;
    }

    const pt = this._clientToWorld(e.clientX, e.clientY);

    // 2. Targeted Ability Mode
    if (uiState.targetingAbility) {
      this.renderer.addTapMarker?.(pt.wx, pt.wy, 'ability');
      this.callbacks.onTargetAbility?.(pt.wx, pt.wy);
      this._resetPointer();
      return;
    }

    // 3. Rally Point Setting Mode
    if (uiState.settingRally || uiState.rallyMode) {
      this.renderer.addTapMarker?.(pt.wx, pt.wy, 'rally');
      this.callbacks.onSetRally?.(pt.wx, pt.wy);
      this._resetPointer();
      return;
    }

    // 4. Lasso drag selection
    if (this._isLassoing) {
      this._lastUnitTap = null;
      const start = this._downWorld || pt;
      const rect = {
        x: Math.min(start.wx, pt.wx),
        y: Math.min(start.wy, pt.wy),
        w: Math.abs(pt.wx - start.wx),
        h: Math.abs(pt.wy - start.wy),
      };
      const unitIds = this._findFriendlyUnitsInRect(rect);
      this.callbacks.onLassoChange?.(null);
      this.callbacks.onLassoSelect?.(unitIds, true);
      this._resetPointer();
      return;
    }

    // Tapping outside the playable arena (e.g. wide landscape backdrop margins) treats as empty tap
    if (pt.inBounds === false) {
      this._lastUnitTap = null;
      this.callbacks.onMapEmptyTap?.(pt.wx, pt.wy, null);
      this._resetPointer();
      return;
    }

    // Double-tap a friendly unit on map -> isolate only that troop type
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const tappedFriendlyUnit = this._findFriendlyUnitEntityAt(pt.wx, pt.wy);
    if (
      tappedFriendlyUnit &&
      this._lastUnitTap &&
      this._lastUnitTap.typeId === tappedFriendlyUnit.typeId &&
      nowMs - this._lastUnitTap.time <= 380 &&
      Math.hypot(pt.wx - this._lastUnitTap.x, pt.wy - this._lastUnitTap.y) <= 28
    ) {
      this._lastUnitTap = null;
      this.callbacks.onSelectUnitTypeOnly?.(tappedFriendlyUnit.typeId);
      this._resetPointer();
      return;
    }

    // 5. [ARMY] Tab Active with selected troops -> tap enemy / friendly unit / building / map!
    if (uiState.activeTab === 'army' && this._hasSelectedArmy(uiState)) {
      const hitEnemyId = this._findEnemyAt(pt.wx, pt.wy);
      const hitResource = this._findResourceAt(pt.wx, pt.wy);
      if (hitEnemyId == null) {
        if (tappedFriendlyUnit) {
          let preferResourceHarvest = false;
          if (hitResource != null && this._hasSelectedWorkers(uiState) && tappedFriendlyUnit.isWorker) {
            const unitDist = Math.hypot(pt.wx - tappedFriendlyUnit.x, pt.wy - tappedFriendlyUnit.y);
            const resDist = hitResource.dist ?? Infinity;
            if (resDist <= unitDist) {
              preferResourceHarvest = true;
            }
          }
          if (!preferResourceHarvest) {
            this._lastUnitTap = {
              id: tappedFriendlyUnit.id,
              typeId: tappedFriendlyUnit.typeId,
              x: pt.wx,
              y: pt.wy,
              time: nowMs,
            };
            this.callbacks.onLassoSelect?.([tappedFriendlyUnit.id], false);
            this._resetPointer();
            return;
          }
        }
        const friendlyBuildingId = this._findFriendlyBuildingAt(pt.wx, pt.wy);
        if (friendlyBuildingId != null && !this._isWorkerGasExtractorTap(friendlyBuildingId, uiState)) {
          this._lastUnitTap = null;
          this.callbacks.onSelectBuilding?.(friendlyBuildingId);
          this._resetPointer();
          return;
        }
      }
      this._lastUnitTap = null;
      this.callbacks.onArmyMapTap?.(pt.wx, pt.wy, hitEnemyId, hitResource);
      this._resetPointer();
      return;
    }

    // 6. [BASE & BUILD] Tab (or Army tab with no selection) -> select building or unit
    const buildingId = this._findFriendlyBuildingAt(pt.wx, pt.wy);
    if (buildingId != null) {
      this._lastUnitTap = null;
      this.callbacks.onSelectBuilding?.(buildingId);
      this._resetPointer();
      return;
    }

    if (tappedFriendlyUnit) {
      this._lastUnitTap = {
        id: tappedFriendlyUnit.id,
        typeId: tappedFriendlyUnit.typeId,
        x: pt.wx,
        y: pt.wy,
        time: nowMs,
      };
      this.callbacks.onLassoSelect?.([tappedFriendlyUnit.id], false);
      this._resetPointer();
      return;
    }

    this._lastUnitTap = null;
    const hitEnemyId = this._findEnemyAt(pt.wx, pt.wy);
    this.callbacks.onMapEmptyTap?.(pt.wx, pt.wy, hitEnemyId);
    this._resetPointer();
  }

  _handlePointerCancel(e) {
    if (this._activePointerId !== null && (e.pointerId ?? 1) === this._activePointerId) {
      this.callbacks.onLassoChange?.(null);
      this._resetPointer();
    }
  }

  _handleKeyDown(e) {
    if (typeof document !== 'undefined') {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const modalOpen =
        !document.getElementById('guide-modal')?.classList.contains('hidden') ||
        !document.getElementById('test-settings-modal')?.classList.contains('hidden') ||
        !document.getElementById('postmatch-modal')?.classList.contains('hidden');
      if (modalOpen) return;
    }
    if (e.key === 'Escape') {
      this.callbacks.onCancelMode?.();
    } else if (e.key === '1') {
      this.callbacks.onShortcut?.('tab_base');
    } else if (e.key === '2') {
      this.callbacks.onShortcut?.('tab_army');
    } else if (e.key === 'a' || e.key === 'A') {
      this.callbacks.onShortcut?.('order_attack_move');
    } else if (e.key === 'm' || e.key === 'M') {
      this.callbacks.onShortcut?.('order_move');
    } else if (e.key === 'h' || e.key === 'H') {
      this.callbacks.onShortcut?.('order_hold');
    }
  }

  _resetPointer() {
    if (this._isDraggingPlacement) {
      this._isDraggingPlacement = false;
      this.callbacks.onPlacementDragChange?.(false);
    }
    this._activePointerId = null;
    this._downWorld = null;
    this._isLassoing = false;
  }
}
