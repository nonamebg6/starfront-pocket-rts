import { UNIT_ATTACK_TIMING } from '../data/attackTiming.js';
import {
  ENTITY_KINDS,
  FOG_STATE,
  GRID_COLS,
  GRID_ROWS,
  TILE_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../data/constants.js';
import { getBuildingDef, getFaction } from '../data/factions.js';
import { getMap } from '../data/maps.js';
import {
  BuildingBundleManager,
  CharacterBundleManager,
  CHARACTER_BUNDLES,
  BUILDING_BUNDLES,
  MAP_BUNDLES,
  MapBundleManager,
  getFactionBuildingBundleKeys,
  getFactionUnitBundleKeys,
  isCanvasSurfaceValid,
  releaseCanvas,
  watchCanvasContextLoss,
} from './CharacterBundleRenderer.js';

const INK = '#14111f';
const SHADOW_COLOR = 'rgba(20, 17, 31, 0.34)';
const FONT_FAMILY =
  "'Exo 2', 'Russo One', system-ui, -apple-system, sans-serif";

const LOTUS_UNIT_SPRITES = Object.freeze({
  initiate: Object.freeze({
    src: '/assets/sprites/lotus/initiate.png',
    w: 106,
    h: 117,
    anchorX: 53.0,
    anchorY: 59.5,
    scale: 0.24,
    bob: false,
  }),
  initiate_cargo: Object.freeze({
    src: '/assets/sprites/lotus/initiate_cargo.png',
    w: 110,
    h: 125,
    anchorX: 55.0,
    anchorY: 63.5,
    scale: 0.24,
    bob: false,
  }),
  acolyte: Object.freeze({
    src: '/assets/sprites/lotus/acolyte.png',
    w: 101,
    h: 88,
    anchorX: 50.5,
    anchorY: 40.5,
    scale: 0.26,
    bob: false,
  }),
  channeler: Object.freeze({
    src: '/assets/sprites/lotus/channeler.png',
    w: 111,
    h: 113,
    anchorX: 55.5,
    anchorY: 53.5,
    scale: 0.26,
    bob: false,
  }),
  sage: Object.freeze({
    src: '/assets/sprites/lotus/sage.png',
    w: 125,
    h: 122,
    anchorX: 62.5,
    anchorY: 61.0,
    scale: 0.26,
    bob: false,
  }),
  skymonk: Object.freeze({
    src: '/assets/sprites/lotus/skymonk.png',
    w: 144,
    h: 140,
    anchorX: 72.5,
    anchorY: 52.5,
    scale: 0.26,
    bob: true,
  }),
  avatar: Object.freeze({
    src: '/assets/sprites/lotus/avatar.png',
    w: 186,
    h: 195,
    anchorX: 92.0,
    anchorY: 87.5,
    scale: 0.26,
    bob: true,
  }),
});

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function hash2d(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function idSeed(id) {
  if (typeof id === 'number') return Number.isFinite(id) ? id : 0;
  if (!id) return 0;
  const str = String(id);
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) | 0;
  }
  return h * 0.13;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawStarPolygonPath(ctx, cx, cy, outerR, innerR, points, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = rot + (i * Math.PI) / points;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawPolygonPath(ctx, cx, cy, radius, sides, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rot + (i * Math.PI * 2) / sides;
    const px = cx + Math.cos(a) * radius;
    const py = cy + Math.sin(a) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export class ArenaRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
    this.dpr = 1;
    this.cssWidth = WORLD_WIDTH;
    this.cssHeight = WORLD_HEIGHT;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    this._terrainCache = new Map();
    this._backdropCache = new Map();
    this._bioCreepStampCache = new Map();
    this._volcanoGlowCanvas = null;
    this._fogCanvas = this._createOffscreenCanvas(270, 480);
    this._fogCtx = this._fogCanvas.getContext('2d');
    this._lastFogVersion = -1;
    this._lastFogViewerTeam = -1;
    this._lastFogBytes = null;
    this._localTapMarkers = [];
    this._lastTime = 0;
    this._simTime = 0;
    this._frameDt = 0;
    this._renderAngles = new Map();
    this._renderViewerTeam = null;
    this._seenAngleIds = new Set();
    this._beaconSmooth = null;
    this._beaconLastNow = 0;
    this._beaconScreenPos = null;
    this._lotusSprites = new Map();
    this._lotusSpritesLoaded = false;
    this._charBundles = new CharacterBundleManager(CHARACTER_BUNDLES, { autoPreload: false });
    this._buildingBundles = new BuildingBundleManager(BUILDING_BUNDLES, { autoPreload: false });
    this._mapBundles = new MapBundleManager({
      autoPreload: false,
      onMapReady: (mapId) => {
        for (const k of [`${mapId}_0`, `${mapId}_1`]) {
          const old = this._terrainCache.get(k);
          if (old) {
            old.width = 0;
            old.height = 0;
            this._terrainCache.delete(k);
          }
        }
      },
    });
    this._idleWarmupActive = false;
    this._idleWarmupTimer = null;
    this._idleWarmupToken = 0;
    this._idlePriorityFactions = ['vanguard', 'swarm', 'lotus'];
    this._idlePriorityMapId = 'twin_bridges';
    this._mainContextLost = false;
    this._recoverySeq = 0;
    this._onContextRestored = null;
    this._needsResize = false;
    this._resizeObserver = null;
    if (typeof ResizeObserver === 'function' && canvas && typeof canvas === 'object' && 'nodeType' in canvas) {
      try {
        this._resizeObserver = new ResizeObserver(() => {
          this._needsResize = true;
        });
        this._resizeObserver.observe(canvas);
      } catch {
        this._resizeObserver = null;
      }
    }
    if (canvas && typeof canvas.addEventListener === 'function') {
      canvas.addEventListener('contextlost', (e) => {
        e?.preventDefault?.();
        this._mainContextLost = true;
      });
      canvas.addEventListener('contextrestored', () => {
        this._mainContextLost = false;
        this.ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
        this.resize();
        if (typeof this._onContextRestored === 'function') {
          this._onContextRestored();
        }
      });
    }

    this.resize();
  }

  setContextRestoredHandler(fn) {
    this._onContextRestored = typeof fn === 'function' ? fn : null;
  }

  _clearBackdropCache() {
    if (!this._backdropCache) return;
    for (const c of this._backdropCache.values()) {
      releaseCanvas(c);
    }
    this._backdropCache.clear();
  }

  _clearTerrainCache() {
    if (!this._terrainCache) return;
    for (const c of this._terrainCache.values()) {
      releaseCanvas(c);
    }
    this._terrainCache.clear();
  }

  _clearBioCreepStampCache() {
    if (!this._bioCreepStampCache) return;
    for (const c of this._bioCreepStampCache.values()) {
      releaseCanvas(c);
    }
    this._bioCreepStampCache.clear();
  }

  _clearVolcanoGlowCanvas() {
    if (this._volcanoGlowCanvas) {
      releaseCanvas(this._volcanoGlowCanvas);
      this._volcanoGlowCanvas = null;
    }
  }

  _resetFogCanvas() {
    this._lastFogVersion = -1;
    this._lastFogViewerTeam = -1;
    this._lastFogBytes = null;
    if (!this._fogCanvas || !this._fogCtx || !isCanvasSurfaceValid(this._fogCanvas)) {
      releaseCanvas(this._fogCanvas);
      this._fogCanvas = this._createOffscreenCanvas(270, 480);
      this._fogCtx = this._fogCanvas.getContext('2d');
    }
  }

  _retryBrokenLotusSprites() {
    if (typeof Image === 'undefined' || !this._lotusSpritesLoaded) return;
    for (const [key, entry] of this._lotusSprites.entries()) {
      if (entry?.img?.complete && !entry.img.naturalWidth && entry.meta?.src) {
        const img = new Image();
        img.decoding = 'async';
        img.src = entry.meta.src;
        this._lotusSprites.set(key, { img, meta: entry.meta });
      }
    }
  }

  /**
   * Called when returning from another app / background tab or after a GPU context restore.
   * Rebuilds volatile offscreen caches, audits baked sprite/map atlases for silent mobile GPU
   * purges or previously background-aborted fetches, and re-bakes any missing match assets.
   */
  async recoverAfterResume({
    factions = null,
    mapId = null,
    viewerTeam = 0,
    bothViews = false,
    forceAll = false,
    resumeIdleWarmup = false,
    onRebaked = null,
  } = {}) {
    const seq = ++this._recoverySeq;

    // 1. Invalidate all cheap derived offscreen canvases so they repaint fresh
    this._clearBackdropCache();
    this._clearTerrainCache();
    this._clearBioCreepStampCache();
    this._clearVolcanoGlowCanvas();
    this._resetFogCanvas();
    this._retryBrokenLotusSprites();

    if (this.canvas && typeof this.canvas.getContext === 'function') {
      if (!this.ctx || (typeof this.ctx.isContextLost === 'function' && this.ctx.isContextLost())) {
        this.ctx = this.canvas.getContext('2d', { alpha: false }) || this.canvas.getContext('2d');
      }
    }
    this._mainContextLost = false;
    this.resize();

    // 2. Audit baked vector atlases & maps for GPU eviction, context loss, or prior error state
    const invalidatedMaps = this._mapBundles.auditAndInvalidateLostAssets({ forceAll, probePixels: true });
    const invalidatedBuildings = this._buildingBundles.auditAndInvalidateLostAssets({ forceAll, probePixels: true });
    const invalidatedUnits = this._charBundles.auditAndInvalidateLostAssets({ forceAll, probePixels: true });

    const resolvedFactions = this._resolveMatchFactions(factions || []);
    const hasMatchContext = Boolean(mapId || resolvedFactions.length > 0);
    let needsMatchRebake = false;

    if (hasMatchContext) {
      const targetMapId = mapId || 'twin_bridges';
      needsMatchRebake = !this.isMatchReady({
        factions: resolvedFactions,
        mapId: targetMapId,
        viewerTeam,
        bothViews,
      });
      if (needsMatchRebake) {
        await this.prepareMatchAssets({
          factions: resolvedFactions,
          mapId: targetMapId,
          viewerTeam,
          bothViews,
        });
        if (seq === this._recoverySeq && typeof onRebaked === 'function') {
          onRebaked();
        }
      }
    } else if (resumeIdleWarmup) {
      this.pauseIdleWarmup();
      this.startIdleWarmup();
    }

    return {
      invalidatedMaps,
      invalidatedBuildings,
      invalidatedUnits,
      needsMatchRebake,
    };
  }

  _initLotusSprites() {
    if (typeof Image === 'undefined' || this._lotusSpritesLoaded) return;
    this._lotusSpritesLoaded = true;
    for (const [key, meta] of Object.entries(LOTUS_UNIT_SPRITES)) {
      if (this._lotusSprites.has(key)) continue;
      const img = new Image();
      img.decoding = 'async';
      img.src = meta.src;
      this._lotusSprites.set(key, { img, meta });
    }
  }

  _preloadImageUrl(src) {
    return new Promise((resolve) => {
      if (typeof Image === 'undefined' || !src) {
        resolve();
        return;
      }
      const img = new Image();
      img.decoding = 'async';
      const done = () => resolve();
      img.onload = done;
      img.onerror = done;
      img.src = src;
      if (img.complete) done();
    });
  }

  _resolveMatchFactions(factions = []) {
    const out = [];
    const seen = new Set();
    for (const f of Array.isArray(factions) ? factions : []) {
      if (typeof f === 'string' && !seen.has(f) && (f === 'vanguard' || f === 'swarm' || f === 'lotus')) {
        seen.add(f);
        out.push(f);
      }
    }
    return out;
  }

  _getMatchAssetPlan({ factions = [], mapId = 'twin_bridges', viewerTeam = 0, bothViews = false } = {}) {
    const resolvedFactions = this._resolveMatchFactions(factions);
    const unitKeys = [];
    const buildingKeys = [];
    for (const fac of resolvedFactions) {
      unitKeys.push(...getFactionUnitBundleKeys(fac));
      buildingKeys.push(...getFactionBuildingBundleKeys(fac));
    }
    const mapKeys = mapId && Object.hasOwn(MAP_BUNDLES, mapId) ? [mapId] : [];
    const views = bothViews ? [0, 1] : [viewerTeam === 1 ? 1 : 0];
    return { factions: resolvedFactions, unitKeys, buildingKeys, mapKeys, mapId, views };
  }

  isMatchReady({ factions = [], mapId = 'twin_bridges', viewerTeam = 0, bothViews = false } = {}) {
    if (typeof Image === 'undefined') return true;
    const plan = this._getMatchAssetPlan({ factions, mapId, viewerTeam, bothViews });
    if (!this._mapBundles.isAllReady(plan.mapKeys)) return false;
    if (!this._buildingBundles.isAllReady(plan.buildingKeys)) return false;
    if (!this._charBundles.isAllReady(plan.unitKeys)) return false;
    for (const vt of plan.views) {
      if (!this._terrainCache.has(`${plan.mapId}_${vt}`)) return false;
    }
    return true;
  }

  async prepareStartupAssets({ onProgress } = {}) {
    const report = (pct, label) => {
      if (typeof onProgress === 'function') {
        onProgress(clamp(Math.round(pct), 0, 100), label);
      }
    };

    const shellImages = [
      '/assets/logo.png',
      '/assets/bg-space-desktop.svg',
      '/assets/lobby/bg-space-orbit.jpg',
    ];

    const totalSteps = shellImages.length + 1;
    let completed = 0;
    const bump = (label) => {
      completed += 1;
      report((completed / totalSteps) * 100, label);
    };

    report(8, 'Initializing Starfront...');

    const imgPromises = shellImages.map((src) =>
      this._preloadImageUrl(src).then(() => bump('Loading Interface...'))
    );

    const fontsReady =
      typeof document !== 'undefined' && document.fonts?.ready
        ? Promise.race([
            document.fonts.ready.catch(() => null),
            new Promise((r) => setTimeout(r, 450)),
          ]).then(() => bump('Syncing HUD Fonts...'))
        : Promise.resolve().then(() => bump('Syncing HUD Fonts...'));

    await Promise.all([...imgPromises, fontsReady]);
    report(100, 'Ready for Command!');
  }

  async prepareMatchAssets({
    factions = [],
    mapId = 'twin_bridges',
    viewerTeam = 0,
    bothViews = false,
    onProgress,
  } = {}) {
    this.pauseIdleWarmup();

    const plan = this._getMatchAssetPlan({ factions, mapId, viewerTeam, bothViews });
    const report = (pct, label) => {
      if (typeof onProgress === 'function') {
        onProgress(clamp(Math.round(pct), 0, 100), label);
      }
    };

    const totalUnits =
      plan.mapKeys.length * 4 +
      plan.buildingKeys.length +
      plan.unitKeys.length +
      plan.views.length * 2;
    const safeTotal = Math.max(1, totalUnits);
    let doneUnits = 0;

    const advance = (weight, label) => {
      doneUnits = Math.min(safeTotal, doneUnits + weight);
      report((doneUnits / safeTotal) * 100, label);
    };

    // Kick off all needed JSON fetches in parallel upfront
    this._mapBundles.prefetchJsonForKeys(plan.mapKeys);
    this._buildingBundles.prefetchJsonForKeys(plan.buildingKeys);
    this._charBundles.prefetchJsonForKeys(plan.unitKeys);

    report(4, 'Preparing Battlefield...');

    // 1. Vector arena map canvas
    if (plan.mapKeys.length > 0) {
      await this._mapBundles.ensureLoaded(plan.mapKeys, {
        shouldYield: true,
        onItemComplete: () => advance(4, 'Rendering Arena Terrain...'),
      });
    }

    // 2. Faction structures
    if (plan.buildingKeys.length > 0) {
      await this._buildingBundles.ensureLoaded(plan.buildingKeys, {
        shouldYield: true,
        onItemComplete: () => advance(1, 'Constructing Base Sprites...'),
      });
    }

    // 3. Faction units
    if (plan.unitKeys.length > 0) {
      await this._charBundles.ensureLoaded(plan.unitKeys, {
        shouldYield: true,
        onItemComplete: () => advance(1, 'Deploying Squads...'),
      });
    }

    // 4. Pre-warm offscreen terrain cache(s) so battle Frame 1 has zero baking hitch
    const mapObj = getMap(plan.mapId);
    if (mapObj) {
      for (const vt of plan.views) {
        this._getTerrainCanvas(mapObj, vt);
        advance(2, 'Locking Tactical Grid...');
      }
    }

    report(100, 'Battle Ready!');
  }

  setIdlePriority({ factions = [], mapId = null } = {}) {
    const orderedFactions = [];
    const seen = new Set();
    for (const f of [...factions, 'vanguard', 'swarm', 'lotus']) {
      if (typeof f === 'string' && !seen.has(f) && (f === 'vanguard' || f === 'swarm' || f === 'lotus')) {
        seen.add(f);
        orderedFactions.push(f);
      }
    }
    this._idlePriorityFactions = orderedFactions;
    if (mapId && Object.hasOwn(MAP_BUNDLES, mapId)) {
      this._idlePriorityMapId = mapId;
    }
  }

  pauseIdleWarmup() {
    this._idleWarmupActive = false;
    this._idleWarmupToken += 1;
    if (this._idleWarmupTimer != null) {
      clearTimeout(this._idleWarmupTimer);
      this._idleWarmupTimer = null;
    }
  }

  startIdleWarmup() {
    if (typeof fetch !== 'function' || typeof Image === 'undefined') return;
    if (this._idleWarmupActive) return;
    this._idleWarmupActive = true;
    const token = ++this._idleWarmupToken;

    const scheduleStep = (fn) => {
      if (!this._idleWarmupActive || token !== this._idleWarmupToken) return;
      this._idleWarmupTimer = setTimeout(() => {
        this._idleWarmupTimer = null;
        if (!this._idleWarmupActive || token !== this._idleWarmupToken) return;
        if (typeof requestIdleCallback === 'function') {
          requestIdleCallback(() => fn(), { timeout: 120 });
        } else {
          fn();
        }
      }, 45);
    };

    const runNext = async () => {
      if (!this._idleWarmupActive || token !== this._idleWarmupToken) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        scheduleStep(runNext);
        return;
      }

      // Warm only the active priority map and top 2 priority factions (player + opponent)
      // to keep mobile VRAM bounded while keeping match entry instant; skip failed bundles.
      const mapOrder =
        this._idlePriorityMapId && Object.hasOwn(MAP_BUNDLES, this._idlePriorityMapId)
          ? [this._idlePriorityMapId]
          : [];

      for (const mapId of mapOrder) {
        if (!this._mapBundles.hasReadyMap(mapId) && !this._mapBundles.hasFailedMap(mapId)) {
          await this._mapBundles.ensureLoaded([mapId], { shouldYield: false });
          scheduleStep(runNext);
          return;
        }
      }

      const priorityFactions = this._idlePriorityFactions.slice(0, 2);
      for (const fac of priorityFactions) {
        const bKeys = getFactionBuildingBundleKeys(fac);
        for (const key of bKeys) {
          if (!this._buildingBundles.hasReadyBundle(key) && !this._buildingBundles.hasFailedBundle(key)) {
            await this._buildingBundles.ensureLoaded([key], { shouldYield: false });
            scheduleStep(runNext);
            return;
          }
        }
        const uKeys = getFactionUnitBundleKeys(fac);
        for (const key of uKeys) {
          if (!this._charBundles.hasReadyBundle(key) && !this._charBundles.hasFailedBundle(key)) {
            await this._charBundles.ensureLoaded([key], { shouldYield: false });
            scheduleStep(runNext);
            return;
          }
        }
      }

      // Priority assets warmed up!
      this._idleWarmupActive = false;
    };

    scheduleStep(runNext);
  }

  _getLotusUnitSpriteKey(u) {
    if (u.typeId === 'initiate') {
      const carry = u.cargoAmount ?? u.carryAmount ?? u.carryingAmount ?? (u.carryingResource ? 8 : 0);
      return carry > 0 ? 'initiate_cargo' : 'initiate';
    }
    return Object.hasOwn(LOTUS_UNIT_SPRITES, u.typeId) ? u.typeId : null;
  }

  _getLoadedLotusSprite(u) {
    const key = this._getLotusUnitSpriteKey(u);
    if (!key) return null;
    if (!this._lotusSpritesLoaded && this._charBundles.hasFailedBundle(u)) {
      this._initLotusSprites();
    }
    const entry = this._lotusSprites.get(key);
    if (!entry?.img?.complete || !entry.img.naturalWidth) return null;
    return entry;
  }

  _createOffscreenCanvas(width, height) {
    if (typeof document !== 'undefined' && document.createElement) {
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      return watchCanvasContextLoss(c);
    }
    if (typeof OffscreenCanvas !== 'undefined') {
      return new OffscreenCanvas(width, height);
    }
    return {
      width,
      height,
      getContext: () => null,
    };
  }

  resize() {
    if (!this.canvas) return;
    this._needsResize = false;
    const rect = this.canvas.getBoundingClientRect
      ? this.canvas.getBoundingClientRect()
      : { width: this.canvas.clientWidth || WORLD_WIDTH, height: this.canvas.clientHeight || WORLD_HEIGHT };

    const cssW = Math.max(1, rect.width || this.canvas.clientWidth || WORLD_WIDTH);
    const cssH = Math.max(1, rect.height || this.canvas.clientHeight || WORLD_HEIGHT);
    const dpr = typeof window !== 'undefined' ? clamp(window.devicePixelRatio || 1, 1, 2) : 1;

    this.dpr = dpr;
    this.cssWidth = cssW;
    this.cssHeight = cssH;

    const targetW = Math.max(1, Math.round(cssW * dpr));
    const targetH = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const nextScale = Math.min(cssW / WORLD_WIDTH, cssH / WORLD_HEIGHT);
    const nextOffsetX = (cssW - WORLD_WIDTH * nextScale) / 2;
    const nextOffsetY = (cssH - WORLD_HEIGHT * nextScale) / 2;
    if (
      Math.abs(nextScale - this.scale) > 0.0001 ||
      Math.abs(nextOffsetX - this.offsetX) > 0.5 ||
      Math.abs(nextOffsetY - this.offsetY) > 0.5
    ) {
      this._clearBackdropCache();
    }
    this.scale = nextScale;
    this.offsetX = nextOffsetX;
    this.offsetY = nextOffsetY;
  }

  getLayout() {
    return {
      offsetX: this.offsetX,
      offsetY: this.offsetY,
      scale: this.scale,
      cssWidth: this.cssWidth,
      cssHeight: this.cssHeight,
      dpr: this.dpr,
    };
  }

  screenToWorld(clientX, clientY, viewerTeam = 0) {
    const rect = this.canvas.getBoundingClientRect
      ? this.canvas.getBoundingClientRect()
      : { left: 0, top: 0, width: this.cssWidth, height: this.cssHeight };
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const rawWx = (sx - this.offsetX) / this.scale;
    const rawDy = (sy - this.offsetY) / this.scale;
    const inBounds =
      rawWx >= 0 && rawWx <= WORLD_WIDTH && rawDy >= 0 && rawDy <= WORLD_HEIGHT;
    const wx = clamp(rawWx, 0, WORLD_WIDTH);
    const dy = clamp(rawDy, 0, WORLD_HEIGHT);
    const wy = viewerTeam === 1 ? WORLD_HEIGHT - dy : dy;
    return { x: wx, y: wy, wx, wy, displayY: dy, inBounds };
  }

  worldToScreen(wx, wy, viewerTeam = 0) {
    const rect = this.canvas.getBoundingClientRect
      ? this.canvas.getBoundingClientRect()
      : { left: 0, top: 0 };
    const dy = viewerTeam === 1 ? WORLD_HEIGHT - wy : wy;
    const sx = this.offsetX + wx * this.scale;
    const sy = this.offsetY + dy * this.scale;
    return {
      x: sx,
      y: sy,
      clientX: rect.left + sx,
      clientY: rect.top + sy,
    };
  }

  addTapMarker(wx, wy, kind = 'move') {
    const now = typeof performance !== 'undefined' ? performance.now() * 0.001 : Date.now() * 0.001;
    this._localTapMarkers.push({
      x: wx,
      y: wy,
      kind,
      createdAt: now,
      duration: 0.75,
    });
    if (this._localTapMarkers.length > 16) {
      this._localTapMarkers.shift();
    }
  }

  _mapY(wy, viewerTeam) {
    return viewerTeam === 1 ? WORLD_HEIGHT - wy : wy;
  }

  _mapRectY(wy, wh, viewerTeam) {
    return viewerTeam === 1 ? WORLD_HEIGHT - (wy + wh) : wy;
  }

  _mapAngle(angle, viewerTeam) {
    if (angle == null) return 0;
    return viewerTeam === 1 ? -angle : angle;
  }

  _smoothAngle(id, targetAngle, dt) {
    if (id == null || !Number.isFinite(targetAngle)) return targetAngle || 0;
    if (this._seenAngleIds) this._seenAngleIds.add(id);
    const prev = this._renderAngles.get(id);
    if (prev == null || !Number.isFinite(prev) || dt <= 0) {
      this._renderAngles.set(id, targetAngle);
      return targetAngle;
    }
    const diff = Math.atan2(Math.sin(targetAngle - prev), Math.cos(targetAngle - prev));
    if (Math.abs(diff) < 0.002) {
      this._renderAngles.set(id, targetAngle);
      return targetAngle;
    }
    const alpha = 1 - Math.exp(-20 * dt);
    const next = prev + diff * alpha;
    this._renderAngles.set(id, next);
    return next;
  }

  _getNowSec(viewSnapshot) {
    if (typeof performance !== 'undefined') return performance.now() * 0.001;
    return viewSnapshot?.time ?? 0;
  }

  render(viewSnapshot, uiState = {}) {
    const ctx = this.ctx;
    if (!ctx) return;

    if (this._needsResize) {
      this.resize();
    }

    const viewerTeam = viewSnapshot?.viewerTeam === 1 ? 1 : 0;
    const mapId = viewSnapshot?.mapId || viewSnapshot?.map?.id || 'twin_bridges';
    const map = getMap(mapId) || getMap('twin_bridges');
    const now = this._getNowSec(viewSnapshot);
    this._simTime = Number.isFinite(viewSnapshot?.time) ? viewSnapshot.time : now;
    const prevNow = this._lastTime;
    this._frameDt = prevNow > 0 ? clamp(now - prevNow, 0, 0.05) : 0;
    this._lastTime = now;
    if (this._renderViewerTeam !== viewerTeam) {
      this._renderAngles.clear();
      this._charBundles.tracker.clear();
      this._renderViewerTeam = viewerTeam;
    }
    this._seenAngleIds.clear();
    this._charBundles.beginFrame();

    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 1. Ambient cartoon edge fill (skip when 9:16 arena fills the entire viewport)
    if (this.offsetX > 0.5 || this.offsetY > 0.5) {
      this._drawAmbientBackdrop(ctx, map, now);
    }

    // Transform into canonical 540x960 world space
    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(this.scale, this.scale);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    ctx.clip();

    // 2. Cached static map terrain
    const terrainCanvas = this._getTerrainCanvas(map, viewerTeam);
    ctx.drawImage(terrainCanvas, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // 3. Live chasm ripples / lava glow & Swarm Bio-Creep
    this._drawAnimatedMapDetails(ctx, map, viewerTeam, now);

    const entities = this._extractEntities(viewSnapshot);
    const buildings = [];
    const units = [];
    for (const ent of entities) {
      if (ent.kind === ENTITY_KINDS.BUILDING || ent.tileW != null) {
        buildings.push(ent);
      } else {
        units.push(ent);
      }
    }

    this._drawBioCreep(ctx, buildings, viewerTeam, now);
    this._drawLotusWarpFields(ctx, buildings, viewerTeam, uiState, now);

    // 4. Watchtower dais & capture ring
    this._drawWatchtower(ctx, viewSnapshot?.watchtower || map.watchtower, viewerTeam, now);

    // 5. Resources (minerals, gold minerals, vespene geysers)
    const resources = viewSnapshot?.resources || map.resources || [];
    this._drawResources(ctx, resources, buildings, viewerTeam, now);

    // 6. Ghost buildings in explored Fog of War
    if (viewSnapshot?.ghostBuildings?.length) {
      this._drawGhostBuildings(ctx, viewSnapshot.ghostBuildings, viewerTeam);
    }

    // 7. Ground target bounce rings (under units so units walk over them)
    this._drawTapMarkers(ctx, uiState?.tapMarkers, viewerTeam, now);

    // 8. Selected building rally line
    this._drawSelectedBuildingRally(ctx, buildings, uiState, viewerTeam, now);

    // 9. Ground layer: buildings & ground units sorted by display Y
    const groundDrawables = [];
    const airDrawables = [];
    for (const b of buildings) {
      const cy = b.y ?? (b.tileY + (b.tileH || 2) / 2) * TILE_SIZE;
      groundDrawables.push({ kind: 'building', entity: b, sortY: this._mapY(cy, viewerTeam) });
    }
    for (const u of units) {
      const def = getFaction(u.factionId)?.units?.[u.typeId];
      const isFlying = u.isFlying ?? def?.isFlying ?? false;
      const sortY = this._mapY(u.y, viewerTeam);
      if (isFlying) {
        airDrawables.push({ kind: 'unit', entity: u, sortY });
      } else {
        groundDrawables.push({ kind: 'unit', entity: u, sortY });
      }
    }

    groundDrawables.sort((a, b) => a.sortY - b.sortY);
    airDrawables.sort((a, b) => a.sortY - b.sortY);

    // Ground shadows pass
    for (const item of groundDrawables) {
      if (item.kind === 'building') {
        this._drawBuildingShadow(ctx, item.entity, viewerTeam, now);
      } else {
        this._drawUnitShadow(ctx, item.entity, viewerTeam, false, now);
      }
    }
    for (const item of airDrawables) {
      this._drawUnitShadow(ctx, item.entity, viewerTeam, true, now);
    }

    // Ground entities pass
    const selectedUnitIds = this._toIdSet(uiState?.selectedUnitIds);
    for (const item of groundDrawables) {
      if (item.kind === 'building') {
        this._drawBuilding(ctx, item.entity, viewerTeam, uiState, now);
      } else {
        this._drawUnit(ctx, item.entity, viewerTeam, selectedUnitIds, uiState, now);
      }
    }

    // 10. Medic heal beams & ground projectiles
    this._drawMedicBeams(ctx, units, entities, viewerTeam, now);
    this._drawProjectiles(ctx, viewSnapshot?.projectiles, viewerTeam, now);

    // 11. Flying units pass
    for (const item of airDrawables) {
      this._drawUnit(ctx, item.entity, viewerTeam, selectedUnitIds, uiState, now);
    }

    // Prune angle cache entries for entities no longer rendered
    if (this._renderAngles.size > this._seenAngleIds.size) {
      for (const id of this._renderAngles.keys()) {
        if (!this._seenAngleIds.has(id)) {
          this._renderAngles.delete(id);
        }
      }
    }
    this._charBundles.endFrame();

    // 12. Vision Zones (Scanner Sweep / Watcher Eye spores) & brief gunfire reveals
    this._drawVisionZones(ctx, viewSnapshot?.visionZones, viewerTeam, now);
    this._drawFiringReveals(ctx, viewSnapshot?.firingReveals, viewerTeam);

    // 13. Comic starburst hit flashes & effects
    this._drawEffects(ctx, viewSnapshot?.effects, viewerTeam, now);

    // 14. 3-State Cartoon Fog of War Layer
    if (viewSnapshot?.fogGrid && viewSnapshot?.fogEnabled !== false) {
      this._drawFogOfWar(ctx, viewSnapshot.fogGrid, viewerTeam, viewSnapshot.fogVersion);
    }

    // 15. Re-draw crisp selection rings / HP bars / squad badges / placement / targeting / lasso above fog
    this._drawUnitOverlays(ctx, units, viewerTeam, selectedUnitIds, uiState);
    this._drawBuildingOverlays(ctx, buildings, viewerTeam, uiState);

    if (uiState?.placementMode) {
      this._drawPlacementOverlay(ctx, map, buildings, uiState.placementMode, viewerTeam, now);
    }
    if (uiState?.targetingAbility) {
      this._drawTargetingOverlay(ctx, uiState.targetingAbility, viewerTeam, now);
    }
    if (uiState?.lassoRect) {
      this._drawLassoRect(ctx, uiState.lassoRect, viewerTeam);
    }

    ctx.restore();

    // Crisp hue-matched arena rim (broken at chasm opening so river/lava/outer space continues seamlessly)
    const rimGapTop = map.id === 'astro_deck' ? 380 : 460;
    const rimGapBot = map.id === 'astro_deck' ? 580 : 500;
    ctx.strokeStyle =
      map.id === 'volcano_basin' ? '#451a03' : map.id === 'astro_deck' ? '#1e3a8a' : '#14532d';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    // Top & bottom edges
    ctx.moveTo(0, 0);
    ctx.lineTo(WORLD_WIDTH, 0);
    ctx.moveTo(0, WORLD_HEIGHT);
    ctx.lineTo(WORLD_WIDTH, WORLD_HEIGHT);
    // Left edge (skip chasm / outer-space opening)
    ctx.moveTo(0, 0);
    ctx.lineTo(0, rimGapTop);
    ctx.moveTo(0, rimGapBot);
    ctx.lineTo(0, WORLD_HEIGHT);
    // Right edge (skip chasm / outer-space opening)
    ctx.moveTo(WORLD_WIDTH, 0);
    ctx.lineTo(WORLD_WIDTH, rimGapTop);
    ctx.moveTo(WORLD_WIDTH, rimGapBot);
    ctx.lineTo(WORLD_WIDTH, WORLD_HEIGHT);
    ctx.stroke();

    // Draw tutorial beacon outside the arena clip rect so edge targets (e.g. flank Gold Crystals) stay centered on-target
    if (uiState?.tutorialBeacon) {
      this._drawTutorialBeacon(ctx, uiState.tutorialBeacon, viewerTeam, now);
    } else {
      this._beaconSmooth = null;
      this._beaconScreenPos = null;
    }

    ctx.restore();
  }

  _extractEntities(viewSnapshot) {
    if (!viewSnapshot) return [];
    if (Array.isArray(viewSnapshot.entities)) return viewSnapshot.entities;
    const out = [];
    if (Array.isArray(viewSnapshot.buildings)) out.push(...viewSnapshot.buildings);
    if (Array.isArray(viewSnapshot.units)) out.push(...viewSnapshot.units);
    return out;
  }

  _toIdSet(val) {
    if (!val) return new Set();
    if (val instanceof Set) return val;
    if (Array.isArray(val)) return new Set(val);
    return new Set();
  }

  _drawAmbientBackdrop(ctx, map, now) {
    const cw = this.cssWidth;
    const ch = this.cssHeight;
    const scale = this.scale || 1;
    const dpr = this.dpr || 1;
    const key = `${map.id}_${Math.round(cw * dpr)}x${Math.round(ch * dpr)}_${Math.round(this.offsetX)}_${Math.round(this.offsetY)}`;

    let cached = this._backdropCache.get(key);
    if (cached && !isCanvasSurfaceValid(cached)) {
      this._clearBackdropCache();
      cached = null;
    }
    if (!cached) {
      const c = this._createOffscreenCanvas(
        Math.max(1, Math.round(cw * dpr)),
        Math.max(1, Math.round(ch * dpr))
      );
      const bctx = c.getContext('2d');
      if (bctx) {
        bctx.save();
        bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        bctx.lineJoin = 'round';
        bctx.lineCap = 'round';
        bctx.translate(this.offsetX, this.offsetY);
        bctx.scale(scale, scale);
        this._paintMapContinuation(bctx, map);
        bctx.restore();
        this._clearBackdropCache();
        this._backdropCache.set(key, c);
        cached = c;
      }
    }

    if (cached && cached.width > 0 && cached.height > 0) {
      ctx.drawImage(cached, 0, 0, cw, ch);
    } else {
      ctx.save();
      ctx.translate(this.offsetX, this.offsetY);
      ctx.scale(scale, scale);
      this._paintMapContinuation(ctx, map);
      ctx.restore();
    }

    // Lightweight live animation in the outer river / lava / space chasm & flank beacons
    ctx.save();
    ctx.translate(this.offsetX, this.offsetY);
    ctx.scale(scale, scale);
    this._paintMapContinuationAnimated(ctx, map, now);
    ctx.restore();
  }

  _getContinuationBounds() {
    const scale = this.scale || 1;
    const minX = Math.floor(-this.offsetX / scale) - 24;
    const maxX = Math.ceil((this.cssWidth - this.offsetX) / scale) + 24;
    const minY = Math.floor(-this.offsetY / scale) - 24;
    const maxY = Math.ceil((this.cssHeight - this.offsetY) / scale) + 24;
    return { minX, maxX, minY, maxY };
  }

  _paintMapContinuation(bctx, map) {
    const { minX, maxX, minY, maxY } = this._getContinuationBounds();
    const fullW = maxX - minX;
    const fullH = maxY - minY;
    const chasmY = 460;
    const chasmH = 40;

    const isVolcano = map.id === 'volcano_basin';
    const isAstro = map.id === 'astro_deck';

    // Astro-Deck Station floats in seamless starry outer space matching the inner #050816 gulf!
    if (isAstro) {
      bctx.fillStyle = '#050816';
      bctx.fillRect(minX, minY, fullW, fullH);

      // Soft distant cosmic nebula clouds kept clear of x=0 & x=540 so outer space transitions with zero vertical seam
      const nebulae = [
        [-145, 480, 125, 'rgba(99, 102, 241, 0.16)', 'rgba(139, 92, 246, 0.07)'],
        [WORLD_WIDTH + 145, 480, 125, 'rgba(14, 165, 233, 0.15)', 'rgba(168, 85, 247, 0.06)'],
        [-125, 190, 105, 'rgba(56, 189, 248, 0.11)', 'rgba(30, 58, 138, 0.05)'],
        [WORLD_WIDTH + 125, 770, 105, 'rgba(192, 132, 252, 0.11)', 'rgba(76, 29, 149, 0.05)'],
      ];
      for (const [nx, ny, nr, c0, c1] of nebulae) {
        if (nx + nr < minX || nx - nr > maxX) continue;
        const ng = bctx.createRadialGradient(nx, ny, nr * 0.08, nx, ny, nr);
        ng.addColorStop(0, c0);
        ng.addColorStop(0.55, c1);
        ng.addColorStop(1, 'rgba(5, 8, 22, 0)');
        bctx.fillStyle = ng;
        bctx.beginPath();
        bctx.arc(nx, ny, nr, 0, Math.PI * 2);
        bctx.fill();
      }

      // Crisp deterministic deep-space starfield across outer margins
      const starStep = 34;
      const sx0 = Math.floor(minX / starStep);
      const sx1 = Math.ceil(maxX / starStep);
      const sy0 = Math.floor(minY / starStep);
      const sy1 = Math.ceil(maxY / starStep);
      for (let gy = sy0; gy <= sy1; gy++) {
        for (let gx = sx0; gx <= sx1; gx++) {
          const sx = gx * starStep + hash2d(gx * 7 + 3, gy * 13 + 5) * starStep;
          const sy = gy * starStep + hash2d(gx * 17 + 11, gy * 5 + 19) * starStep;
          if (sx > 2 && sx < WORLD_WIDTH - 2 && sy > 2 && sy < WORLD_HEIGHT - 2) continue;
          const h = hash2d(gx * 29 + 1, gy * 31 + 7);
          if (h < 0.34) continue;
          const r = h > 0.93 ? 1.8 : h > 0.76 ? 1.2 : 0.75;
          bctx.fillStyle =
            h > 0.92 ? '#bae6fd' : h > 0.84 ? '#fef08a' : h > 0.74 ? '#e9d5ff' : '#ffffff';
          bctx.globalAlpha = 0.35 + h * 0.55;
          bctx.beginPath();
          bctx.arc(sx, sy, r, 0, Math.PI * 2);
          bctx.fill();
        }
      }
      bctx.globalAlpha = 1;

      // Subtle distant ringed gas giant in deep space on wide desktop viewports
      if (minX < -105) {
        const px = -118;
        const py = 275;
        bctx.save();
        bctx.globalAlpha = 0.55;
        bctx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
        bctx.lineWidth = 4.5;
        bctx.beginPath();
        bctx.ellipse(px, py, 56, 13, -0.28, Math.PI * 0.95, Math.PI * 2.05);
        bctx.stroke();
        const pg = bctx.createRadialGradient(px - 10, py - 10, 4, px, py, 30);
        pg.addColorStop(0, '#38bdf8');
        pg.addColorStop(0.55, '#1e3a8a');
        pg.addColorStop(1, '#090d22');
        bctx.fillStyle = pg;
        bctx.beginPath();
        bctx.arc(px, py, 28, 0, Math.PI * 2);
        bctx.fill();
        bctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
        bctx.lineWidth = 4.2;
        bctx.beginPath();
        bctx.ellipse(px, py, 56, 13, -0.28, -0.05, Math.PI * 1.05);
        bctx.stroke();
        bctx.restore();
      }

      // Armored orbital hull curbs strictly along solid station decks (open across y=380..580 for chamfered wingtips)
      this._paintArenaBorderCurbs(bctx, map, 380, 200);
      return;
    }

    // 1. Seamless outer biome ground plane (slightly deeper than playable court so court stays crisp)
    const groundBase = isVolcano ? '#3a1d15' : isAstro ? '#3a64b0' : '#28844b';
    const groundAlt = isVolcano ? '#2d150f' : isAstro ? '#31579e' : '#217341';
    const groundHi = isVolcano ? 'rgba(251, 146, 60, 0.08)' : isAstro ? 'rgba(191, 219, 254, 0.14)' : 'rgba(134, 239, 172, 0.12)';
    const groundSeam = isVolcano ? 'rgba(15, 6, 4, 0.35)' : isAstro ? 'rgba(30, 27, 75, 0.22)' : 'rgba(15, 58, 32, 0.14)';

    bctx.fillStyle = groundBase;
    bctx.fillRect(minX, minY, fullW, fullH);

    // Soft outer biome tiling/plating (larger 40px rhythm outside the 20px playable grid)
    const tileStep = isAstro ? 40 : 40;
    const startCol = Math.floor(minX / tileStep);
    const endCol = Math.ceil(maxX / tileStep);
    const startRow = Math.floor(minY / tileStep);
    const endRow = Math.ceil(maxY / tileStep);

    bctx.fillStyle = groundAlt;
    for (let r = startRow; r <= endRow; r++) {
      const py = r * tileStep;
      if (py + tileStep <= chasmY || py >= chasmY + chasmH) {
        for (let c = startCol; c <= endCol; c++) {
          const px = c * tileStep;
          // Skip interior of playable court
          if (px >= 0 && px + tileStep <= WORLD_WIDTH && py >= 0 && py + tileStep <= WORLD_HEIGHT) continue;
          if (((c + r) & 1) === 0) {
            bctx.fillRect(px, py, tileStep, tileStep);
          }
        }
      }
    }

    // Dappled organic ground variation in outer margins
    for (let r = startRow; r <= endRow; r++) {
      const py = r * tileStep;
      if (py + tileStep > chasmY && py < chasmY + chasmH) continue;
      for (let c = startCol; c <= endCol; c++) {
        const px = c * tileStep;
        if (px >= -2 && px + tileStep <= WORLD_WIDTH + 2 && py >= -2 && py + tileStep <= WORLD_HEIGHT + 2) continue;
        const h = hash2d(c + 31, r + 17);
        if (h > 0.78) {
          bctx.fillStyle = groundHi;
          bctx.fillRect(px + 2, py + 2, tileStep - 4, tileStep - 4);
        }
      }
    }

    // Subtle outer deck seams / meadow turf joints
    bctx.strokeStyle = groundSeam;
    bctx.lineWidth = isAstro ? 1.1 : 0.9;
    bctx.beginPath();
    for (let c = startCol; c <= endCol; c++) {
      const x = c * tileStep;
      if (x > 0 && x < WORLD_WIDTH) continue;
      bctx.moveTo(x, minY);
      bctx.lineTo(x, chasmY);
      bctx.moveTo(x, chasmY + chasmH);
      bctx.lineTo(x, maxY);
    }
    for (let r = startRow; r <= endRow; r++) {
      const y = r * tileStep;
      if (y > chasmY && y < chasmY + chasmH) continue;
      bctx.moveTo(minX, y);
      bctx.lineTo(0, y);
      bctx.moveTo(WORLD_WIDTH, y);
      bctx.lineTo(maxX, y);
    }
    bctx.stroke();

    // 2. Seamless horizontal continuation of the central chasm (y=460..500) to both viewport edges
    const chasmSpans = [
      [minX, 0 - minX + 2],
      [WORLD_WIDTH - 2, maxX - WORLD_WIDTH + 2],
    ];
    for (const [cx, cwSpan] of chasmSpans) {
      if (cwSpan <= 0) continue;
      if (map.id === 'twin_bridges') {
        // Sky-river bank, stone cliff drop wall, layered blue water & sunlit current ribbon
        bctx.fillStyle = '#15803d';
        bctx.fillRect(cx, chasmY, cwSpan, chasmH);
        bctx.fillStyle = '#574c41';
        bctx.fillRect(cx, chasmY + 2, cwSpan, 10);
        bctx.fillStyle = 'rgba(30, 58, 95, 0.65)';
        bctx.fillRect(cx, chasmY + 9, cwSpan, 4);
        bctx.fillStyle = '#0369a1';
        bctx.fillRect(cx, chasmY + 11, cwSpan, chasmH - 14);
        bctx.fillStyle = '#0284c7';
        bctx.fillRect(cx, chasmY + 15, cwSpan, chasmH - 20);
        bctx.fillStyle = 'rgba(56, 189, 248, 0.82)';
        bctx.fillRect(cx, chasmY + 20, cwSpan, 9);
        bctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
        bctx.fillRect(cx, chasmY + 22.5, cwSpan, 3.5);
        // Cliff vertical rock joints
        bctx.strokeStyle = 'rgba(41, 34, 29, 0.55)';
        bctx.lineWidth = 1.0;
        bctx.beginPath();
        for (let jx = Math.floor(cx / 18) * 18; jx < cx + cwSpan; jx += 18) {
          bctx.moveTo(jx, chasmY + 2.5);
          bctx.lineTo(jx, chasmY + 11);
        }
        bctx.stroke();
        // Top overhang shadow
        const topSh = bctx.createLinearGradient(0, chasmY, 0, chasmY + 14);
        topSh.addColorStop(0, 'rgba(10, 8, 22, 0.56)');
        topSh.addColorStop(0.55, 'rgba(10, 8, 22, 0.22)');
        topSh.addColorStop(1, 'rgba(10, 8, 22, 0)');
        bctx.fillStyle = topSh;
        bctx.fillRect(cx, chasmY + 1, cwSpan, 14);
        // Grass bank edge highlights
        bctx.strokeStyle = '#14532d';
        bctx.lineWidth = 1.7;
        bctx.beginPath();
        bctx.moveTo(cx, chasmY + 0.5);
        bctx.lineTo(cx + cwSpan, chasmY + 0.5);
        bctx.moveTo(cx, chasmY + chasmH - 0.5);
        bctx.lineTo(cx + cwSpan, chasmY + chasmH - 0.5);
        bctx.stroke();
        bctx.strokeStyle = 'rgba(134, 239, 172, 0.82)';
        bctx.lineWidth = 1.4;
        bctx.beginPath();
        bctx.moveTo(cx, chasmY + 2);
        bctx.lineTo(cx + cwSpan, chasmY + 2);
        bctx.stroke();
        bctx.strokeStyle = 'rgba(74, 222, 128, 0.72)';
        bctx.lineWidth = 1.2;
        bctx.beginPath();
        bctx.moveTo(cx, chasmY + chasmH - 2);
        bctx.lineTo(cx + cwSpan, chasmY + chasmH - 2);
        bctx.stroke();
      } else if (isVolcano) {
        // Charred lava canyon trench, glowing molten river & floating basalt crust slabs
        bctx.fillStyle = '#29150c';
        bctx.fillRect(cx, chasmY, cwSpan, chasmH);
        bctx.fillStyle = '#3b2218';
        bctx.fillRect(cx, chasmY + 2, cwSpan, 9);
        bctx.fillStyle = '#b91c1c';
        bctx.fillRect(cx, chasmY + 10, cwSpan, chasmH - 13);
        bctx.fillStyle = '#ea580c';
        bctx.fillRect(cx, chasmY + 14, cwSpan, chasmH - 19);
        bctx.fillStyle = 'rgba(250, 204, 21, 0.88)';
        bctx.fillRect(cx, chasmY + 19, cwSpan, 9);
        bctx.fillStyle = 'rgba(254, 249, 195, 0.78)';
        bctx.fillRect(cx, chasmY + 21.5, cwSpan, 3.5);
        // Floating dark basalt crust chunks in outer lava
        bctx.fillStyle = '#29150c';
        bctx.strokeStyle = '#7c2d12';
        bctx.lineWidth = 0.9;
        for (let sx = Math.floor(cx / 56) * 56 + 18; sx < cx + cwSpan - 16; sx += 56) {
          bctx.beginPath();
          bctx.moveTo(sx, chasmY + 19);
          bctx.lineTo(sx + 14, chasmY + 17);
          bctx.lineTo(sx + 19, chasmY + 24);
          bctx.lineTo(sx + 4, chasmY + 26);
          bctx.closePath();
          bctx.fill();
          bctx.stroke();
        }
        // Top overhang shadow
        const topSh = bctx.createLinearGradient(0, chasmY, 0, chasmY + 14);
        topSh.addColorStop(0, 'rgba(10, 8, 22, 0.56)');
        topSh.addColorStop(1, 'rgba(10, 8, 22, 0)');
        bctx.fillStyle = topSh;
        bctx.fillRect(cx, chasmY + 1, cwSpan, 14);
        bctx.strokeStyle = '#451a03';
        bctx.lineWidth = 1.7;
        bctx.beginPath();
        bctx.moveTo(cx, chasmY + 0.5);
        bctx.lineTo(cx + cwSpan, chasmY + 0.5);
        bctx.moveTo(cx, chasmY + chasmH - 0.5);
        bctx.lineTo(cx + cwSpan, chasmY + chasmH - 0.5);
        bctx.stroke();
        bctx.strokeStyle = 'rgba(251, 146, 60, 0.75)';
        bctx.lineWidth = 1.1;
        bctx.beginPath();
        bctx.moveTo(cx, chasmY + 10);
        bctx.lineTo(cx + cwSpan, chasmY + 10);
        bctx.stroke();
      } else {
        // Astro-Deck: cosmic space void trench, purple nebula, steel trusses & cyan safety rim LEDs
        bctx.fillStyle = '#172554';
        bctx.fillRect(cx, chasmY, cwSpan, chasmH);
        bctx.fillStyle = '#1e293b';
        bctx.fillRect(cx, chasmY + 1.5, cwSpan, 8);
        bctx.fillStyle = '#140b2e';
        bctx.fillRect(cx, chasmY + 9, cwSpan, chasmH - 12);
        bctx.fillStyle = 'rgba(76, 29, 149, 0.58)';
        bctx.fillRect(cx, chasmY + 14, cwSpan, 15);
        bctx.fillStyle = 'rgba(168, 85, 247, 0.48)';
        bctx.fillRect(cx, chasmY + 18, cwSpan, 7);
        // Under-deck steel truss girders
        bctx.strokeStyle = 'rgba(49, 46, 129, 0.72)';
        bctx.lineWidth = 1.8;
        bctx.beginPath();
        for (let tx = Math.floor(cx / 24) * 24 + 12; tx < cx + cwSpan; tx += 24) {
          bctx.moveTo(tx, chasmY + 9);
          bctx.lineTo(tx + 8, chasmY + chasmH - 3);
        }
        bctx.stroke();
        // Top overhang shadow
        const topSh = bctx.createLinearGradient(0, chasmY, 0, chasmY + 14);
        topSh.addColorStop(0, 'rgba(10, 8, 22, 0.56)');
        topSh.addColorStop(1, 'rgba(10, 8, 22, 0)');
        bctx.fillStyle = topSh;
        bctx.fillRect(cx, chasmY + 1, cwSpan, 14);
        bctx.strokeStyle = '#1e1b4b';
        bctx.lineWidth = 1.7;
        bctx.beginPath();
        bctx.moveTo(cx, chasmY + 0.5);
        bctx.lineTo(cx + cwSpan, chasmY + 0.5);
        bctx.moveTo(cx, chasmY + chasmH - 0.5);
        bctx.lineTo(cx + cwSpan, chasmY + chasmH - 0.5);
        bctx.stroke();
        bctx.strokeStyle = 'rgba(56, 189, 248, 0.8)';
        bctx.lineWidth = 1.2;
        bctx.beginPath();
        bctx.moveTo(cx, chasmY + 2);
        bctx.lineTo(cx + cwSpan, chasmY + 2);
        bctx.moveTo(cx, chasmY + chasmH - 2);
        bctx.lineTo(cx + cwSpan, chasmY + chasmH - 2);
        bctx.stroke();
      }
    }

    // 3. Biome-rich outer flank scenery (drawn before curbs so nothing crosses onto the arena rim)
    this._paintOuterBiomeScenery(bctx, map, minX, maxX, minY, maxY, chasmY, chasmH);

    // 4. Soft atmospheric recess veil on outer margins only (keeps playable 540x960 arena as the clear focus)
    const veilColor = isVolcano
      ? 'rgba(34, 15, 11, 0.36)'
      : isAstro
        ? 'rgba(18, 28, 62, 0.34)'
        : 'rgba(14, 52, 28, 0.24)';
    bctx.fillStyle = veilColor;
    if (minX < 0) bctx.fillRect(minX, minY, -minX, fullH);
    if (maxX > WORLD_WIDTH) bctx.fillRect(WORLD_WIDTH, minY, maxX - WORLD_WIDTH, fullH);
    if (minY < 0) bctx.fillRect(0, minY, WORLD_WIDTH, -minY);
    if (maxY > WORLD_HEIGHT) bctx.fillRect(0, WORLD_HEIGHT, WORLD_WIDTH, maxY - WORLD_HEIGHT);

    // Gentle outward edge gradient fading contrast softly away from the arena border
    if (minX < -12) {
      const lg = bctx.createLinearGradient(0, 0, Math.max(minX, -150), 0);
      lg.addColorStop(0, 'rgba(12, 10, 22, 0.04)');
      lg.addColorStop(1, 'rgba(12, 10, 22, 0.24)');
      bctx.fillStyle = lg;
      bctx.fillRect(minX, minY, -minX, fullH);
    }
    if (maxX > WORLD_WIDTH + 12) {
      const rg = bctx.createLinearGradient(WORLD_WIDTH, 0, Math.min(maxX, WORLD_WIDTH + 150), 0);
      rg.addColorStop(0, 'rgba(12, 10, 22, 0.04)');
      rg.addColorStop(1, 'rgba(12, 10, 22, 0.24)');
      bctx.fillStyle = rg;
      bctx.fillRect(WORLD_WIDTH, minY, maxX - WORLD_WIDTH, fullH);
    }

    // 5. Clash Royale-style physical arena border walls / curbs flanking the playable court (split at chasm)
    this._paintArenaBorderCurbs(bctx, map, chasmY, chasmH);
  }

  _paintArenaBorderCurbs(bctx, map, chasmY, chasmH) {
    const isVolcano = map.id === 'volcano_basin';
    const isAstro = map.id === 'astro_deck';
    const curbW = 10;
    const segments = [
      [0, chasmY],
      [chasmY + chasmH, WORLD_HEIGHT],
    ];

    const curbMain = isVolcano ? '#3f4756' : isAstro ? '#233b75' : '#9eb0a5';
    const curbHi = isVolcano ? '#64748b' : isAstro ? '#60a5fa' : '#cbd5e1';
    const curbShade = isVolcano ? '#1e2430' : isAstro ? '#132044' : '#5b6e64';
    const curbInk = isVolcano ? '#33160a' : isAstro ? '#1a1f4a' : '#254233';

    for (const side of [-1, 1]) {
      const x = side < 0 ? -curbW : WORLD_WIDTH;
      for (const [y0, y1] of segments) {
        const h = y1 - y0;
        // Soft outer cast shadow onto outer terrain
        bctx.fillStyle = 'rgba(12, 10, 24, 0.24)';
        bctx.fillRect(side < 0 ? x - 4 : x + curbW, y0 + 2, 4, h);

        // Main stone/steel curb block
        bctx.fillStyle = curbMain;
        bctx.strokeStyle = curbInk;
        bctx.lineWidth = 1.5;
        bctx.fillRect(x, y0, curbW, h);
        bctx.strokeRect(x, y0, curbW, h);

        // Inner highlight strip along playable edge
        bctx.fillStyle = curbHi;
        bctx.globalAlpha = isAstro ? 0.34 : 0.48;
        bctx.fillRect(side < 0 ? x + curbW - 2.6 : x + 0.8, y0 + 1, 1.8, h - 2);
        bctx.globalAlpha = 1;

        // Outer shaded bevel
        bctx.fillStyle = curbShade;
        bctx.globalAlpha = 0.55;
        bctx.fillRect(side < 0 ? x + 0.8 : x + curbW - 2.6, y0 + 1, 1.8, h - 2);
        bctx.globalAlpha = 1;

        // Masonry / armor plate joints every 40px
        bctx.strokeStyle = curbInk;
        bctx.globalAlpha = 0.45;
        bctx.lineWidth = 1.0;
        bctx.beginPath();
        for (let jy = y0 + 40; jy < y1; jy += 40) {
          bctx.moveTo(x + 1, jy);
          bctx.lineTo(x + curbW - 1, jy);
        }
        bctx.stroke();
        bctx.globalAlpha = 1;

        // Astro-Deck: muted cyan rail nodes; Volcano: dull bronze rivets
        if (isAstro) {
          bctx.fillStyle = 'rgba(56, 189, 248, 0.52)';
          for (let py = y0 + 20; py < y1 - 10; py += 60) {
            bctx.fillRect(x + 3.5, py - 5, 3, 10);
          }
        } else if (isVolcano) {
          bctx.fillStyle = 'rgba(202, 138, 4, 0.65)';
          for (let py = y0 + 20; py < y1 - 10; py += 60) {
            bctx.beginPath();
            bctx.arc(x + curbW * 0.5, py, 1.8, 0, Math.PI * 2);
            bctx.fill();
          }
        }
      }

      // Riverbank / chasm-mouth anchor pillars framing where the chasm exits the arena
      // (Omitted on astro_deck so its 45-degree chamfered wingtips stay sleek and flush with outer space)
      if (!isAstro) {
        const pillarX = side < 0 ? -curbW - 2 : WORLD_WIDTH - 1;
        for (const py of [chasmY - 12, chasmY + chasmH]) {
          bctx.fillStyle = 'rgba(12, 10, 24, 0.26)';
          bctx.fillRect(pillarX + 2, py + 2, curbW + 3, 12);
          bctx.fillStyle = isVolcano ? '#333b4a' : '#7b8f83';
          bctx.strokeStyle = curbInk;
          bctx.lineWidth = 1.4;
          drawRoundedRectPath(bctx, pillarX, py, curbW + 3, 12, 3);
          bctx.fill();
          bctx.stroke();
          bctx.fillStyle = isVolcano ? 'rgba(217, 119, 6, 0.72)' : 'rgba(226, 232, 240, 0.72)';
          bctx.beginPath();
          bctx.arc(pillarX + (curbW + 3) * 0.5, py + 6, 2.2, 0, Math.PI * 2);
          bctx.fill();
        }
      }
    }
  }

  _paintOuterBiomeScenery(bctx, map, minX, maxX, minY, maxY, chasmY, chasmH) {
    const isVolcano = map.id === 'volcano_basin';
    const isAstro = map.id === 'astro_deck';
    const leftEdge = Math.max(-240, minX);
    const rightEdge = Math.min(WORLD_WIDTH + 240, maxX);

    // Helper: draw symmetric pair (top & bottom around y=480) on both left & right flanks
    const drawFlankSym = (dxFromWall, yTop, drawFn) => {
      const xs = [-dxFromWall, WORLD_WIDTH + dxFromWall];
      const ys = [yTop, WORLD_HEIGHT - yTop];
      for (const x of xs) {
        if (x < leftEdge - 36 || x > rightEdge + 36) continue;
        for (const y of ys) {
          if (y < minY - 36 || y > maxY + 36) continue;
          if (y > chasmY - 18 && y < chasmY + chasmH + 18) continue;
          drawFn(x, y, x < 0 ? -1 : 1, y < 480 ? -1 : 1);
        }
      }
    };

    if (map.id === 'twin_bridges') {
      // Dense, low-contrast darker-green forest canopy filling the outer backdrop (recedes behind the playable arena)
      const drawForestTree = (x, y, r, variant) => {
        // Soft forest cast shadow
        bctx.fillStyle = 'rgba(10, 40, 22, 0.28)';
        bctx.beginPath();
        bctx.ellipse(x + 3.5, y + 5, r * 0.96, r * 0.84, 0, 0, Math.PI * 2);
        bctx.fill();

        if (variant === 0) {
          // Muted dark conifer crown
          bctx.fillStyle = '#155931';
          bctx.strokeStyle = 'rgba(10, 44, 24, 0.62)';
          bctx.lineWidth = 1.3;
          drawStarPolygonPath(bctx, x, y, r * 1.04, r * 0.72, 7, -Math.PI / 2);
          bctx.fill();
          bctx.stroke();

          bctx.fillStyle = '#1c6d3d';
          drawStarPolygonPath(bctx, x - r * 0.08, y - r * 0.1, r * 0.74, r * 0.5, 7, -Math.PI / 2 + 0.22);
          bctx.fill();

          bctx.fillStyle = '#26844b';
          bctx.beginPath();
          bctx.arc(x - r * 0.16, y - r * 0.2, r * 0.32, 0, Math.PI * 2);
          bctx.fill();
        } else {
          // Soft rounded forest oak crown
          bctx.fillStyle = variant === 1 ? '#186336' : '#1b6e3c';
          bctx.strokeStyle = 'rgba(10, 44, 24, 0.62)';
          bctx.lineWidth = 1.3;
          bctx.beginPath();
          bctx.arc(x, y, r, 0, Math.PI * 2);
          bctx.fill();
          bctx.stroke();

          bctx.fillStyle = variant === 1 ? '#207a44' : '#25854b';
          bctx.beginPath();
          bctx.arc(x - r * 0.2, y - r * 0.18, r * 0.64, 0, Math.PI * 2);
          bctx.arc(x + r * 0.24, y - r * 0.06, r * 0.46, 0, Math.PI * 2);
          bctx.fill();

          bctx.fillStyle = '#2f9658';
          bctx.beginPath();
          bctx.arc(x - r * 0.26, y - r * 0.28, r * 0.34, 0, Math.PI * 2);
          bctx.fill();
        }
      };

      // Dense, darker-green Clash Royale forest canopy filling the entire outer backdrop (strictly outside arena curb & river)
      const maxOutX = Math.max(Math.abs(minX), maxX - WORLD_WIDTH) + 40;
      const stepX = 28;
      const stepY = 30;
      const colCount = Math.max(2, Math.ceil(maxOutX / stepX) + 1);
      const rowMinY = Math.floor(minY / stepY) - 1;
      const rowMaxY = Math.ceil(maxY / stepY) + 1;
      const curbClear = 12;

      const treeNodes = [];
      for (const side of [-1, 1]) {
        for (let row = rowMinY; row <= rowMaxY; row++) {
          const baseY = row * stepY + 14;
          for (let ci = 0; ci < colCount; ci++) {
            const stagger = (row & 1) ? 13 : 0;
            const r = ci === 0 ? (17 + hash2d(ci + 5, row + 9) * 5) : (19 + hash2d(ci + 5, row + 9) * 8);
            const minDx = curbClear + r * 1.06;
            const rawDx = 34 + ci * stepX + stagger;
            const jx = (hash2d(ci * 13 + (side > 0 ? 7 : 0), row * 17) - 0.5) * 10;
            const jy = (hash2d(ci * 29, row * 23 + (side > 0 ? 11 : 0)) - 0.5) * 10;
            const dx = Math.max(minDx, rawDx + jx);
            const x = side < 0 ? -dx : WORLD_WIDTH + dx;
            const y = baseY + jy;
            if (x < minX - 32 || x > maxX + 32 || y < minY - 32 || y > maxY + 32) continue;
            // Never overlap the central sky-river (y=460..500)
            if (y + r * 1.05 > chasmY - 3 && y - r * 1.05 < chasmY + chasmH + 3) continue;
            const variant = Math.floor(hash2d(ci * 3 + 1, row * 7 + 2) * 3) % 3;
            treeNodes.push({ x, y, r, variant });
          }
        }
      }

      // Also populate top/bottom outer strips if viewport is taller than 9:16 (strictly outside map border)
      for (const bandY of [minY, WORLD_HEIGHT]) {
        const yStart = bandY === minY ? Math.floor(minY / stepY) : Math.floor(WORLD_HEIGHT / stepY);
        const yEnd = bandY === minY ? -1 : Math.ceil(maxY / stepY) + 1;
        for (let row = yStart; row <= yEnd; row++) {
          const baseY = row * stepY + 14;
          for (let cx = 14; cx < WORLD_WIDTH - 10; cx += stepX) {
            const jx = (hash2d(cx, row * 19) - 0.5) * 10;
            const jy = (hash2d(cx * 3, row * 11) - 0.5) * 8;
            const r = 18 + hash2d(cx + 2, row + 4) * 7;
            const y = baseY + jy;
            if (y + r * 1.06 > -2 && y - r * 1.06 < WORLD_HEIGHT + 2) continue;
            const variant = Math.floor(hash2d(cx + 7, row + 3) * 3) % 3;
            treeNodes.push({ x: cx + jx, y, r, variant });
          }
        }
      }

      // Low mossy curb-hugging shrubs tucked cleanly in the narrow strip right behind the stone wall
      for (const side of [-1, 1]) {
        const bx = side < 0 ? -18 : WORLD_WIDTH + 18;
        if (bx < minX - 12 || bx > maxX + 12) continue;
        for (let by = 18; by < WORLD_HEIGHT - 12; by += 24) {
          if (by > chasmY - 12 && by < chasmY + chasmH + 12) continue;
          const sr = 6.2 + hash2d(side + 3, by) * 2.2;
          bctx.fillStyle = '#0f5c2e';
          bctx.strokeStyle = '#0a3d1f';
          bctx.lineWidth = 1.1;
          bctx.beginPath();
          bctx.arc(bx, by, sr, 0, Math.PI * 2);
          bctx.fill();
          bctx.stroke();
          bctx.fillStyle = '#1ca34d';
          bctx.beginPath();
          bctx.arc(bx - sr * 0.22, by - sr * 0.22, sr * 0.52, 0, Math.PI * 2);
          bctx.fill();
        }
      }

      // Sort north-to-south so overlapping treetops layer naturally with 3D depth
      treeNodes.sort((a, b) => a.y - b.y);
      for (const t of treeNodes) {
        drawForestTree(t.x, t.y, t.r, t.variant);
      }

      // Riverbank mossy rocks peeking cleanly along the outer river mouth
      const rocks = [
        [24, 446, 8], [52, 445, 9], [86, 445, 10],
      ];
      for (const [dx, yt, r] of rocks) {
        drawFlankSym(dx, yt, (x, y) => {
          bctx.fillStyle = 'rgba(12, 48, 26, 0.36)';
          bctx.beginPath();
          bctx.ellipse(x + 2, y + 3, r, r * 0.72, 0, 0, Math.PI * 2);
          bctx.fill();
          bctx.fillStyle = '#64748b';
          bctx.strokeStyle = '#1e293b';
          bctx.lineWidth = 1.3;
          bctx.beginPath();
          bctx.ellipse(x, y, r, r * 0.76, 0, 0, Math.PI * 2);
          bctx.fill();
          bctx.stroke();
          bctx.fillStyle = '#cbd5e1';
          bctx.beginPath();
          bctx.ellipse(x - r * 0.22, y - r * 0.2, r * 0.5, r * 0.34, -0.2, 0, Math.PI * 2);
          bctx.fill();
        });
      }
    } else if (isVolcano) {
      // Dramatic Volcanic Caldera: glowing molten lava moats carving around rugged obsidian cliffs!
      const drawWindingLavaChannel = (side, baseOffset, width, amp, phase) => {
        const pts = [];
        for (let y = minY - 20; y <= maxY + 20; y += 22) {
          const wave = Math.sin(y * 0.014 + phase) * amp + Math.cos(y * 0.031 - phase) * (amp * 0.35);
          const dx = baseOffset + wave;
          pts.push([side < 0 ? -dx : WORLD_WIDTH + dx, y]);
        }
        const strokeRiver = (col, lw, alpha = 1) => {
          bctx.save();
          bctx.globalAlpha = alpha;
          bctx.strokeStyle = col;
          bctx.lineWidth = lw;
          bctx.lineCap = 'round';
          bctx.lineJoin = 'round';
          bctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            if (i === 0) bctx.moveTo(pts[i][0], pts[i][1]);
            else bctx.lineTo(pts[i][0], pts[i][1]);
          }
          bctx.stroke();
          bctx.restore();
        };
        // Muted charred bank rim -> deep ember crimson -> soft volcanic orange (no blinding yellow-white core)
        strokeRiver('#24100b', width + 8, 0.85);
        strokeRiver('#6b1f16', width + 2, 0.9);
        strokeRiver('#9c2f1b', width - 2, 0.92);
        strokeRiver('#c44d1e', width * 0.56, 0.85);
        strokeRiver('#de792a', width * 0.26, 0.68);
      };

      for (const side of [-1, 1]) {
        const outerLimit = side < 0 ? Math.abs(minX) : maxX - WORLD_WIDTH;
        if (outerLimit < 18) continue;
        // Primary glowing molten river running vertically parallel to the cliff shelf & merging into central chasm
        drawWindingLavaChannel(side, 68, 36, 11, side < 0 ? 0.4 : 2.1);
        if (outerLimit > 115) {
          drawWindingLavaChannel(side, 152, 46, 15, side < 0 ? 2.6 : 0.9);
        }

        // Subtle warm magma fissures cracking across the dark cliff ledge toward the arena wall
        const fissureYs = [82, 214, 340, 422, 538, 620, 746, 878];
        for (let i = 0; i < fissureYs.length; i++) {
          const fy = fissureYs[i];
          const xStart = side < 0 ? -15 : WORLD_WIDTH + 15;
          const xMid = side < 0 ? -36 : WORLD_WIDTH + 36;
          const xEnd = side < 0 ? -64 : WORLD_WIDTH + 64;
          const my = fy + (i % 2 === 0 ? -11 : 11);
          bctx.strokeStyle = 'rgba(26, 12, 8, 0.78)';
          bctx.lineWidth = 4.0;
          bctx.beginPath();
          bctx.moveTo(xStart, fy);
          bctx.lineTo(xMid, my);
          bctx.lineTo(xEnd, fy + (i % 2 === 0 ? 4 : -4));
          bctx.stroke();

          bctx.strokeStyle = 'rgba(184, 72, 28, 0.75)';
          bctx.lineWidth = 1.6;
          bctx.stroke();
        }
      }

      // Floating cooled basalt crust islands inside the outer lava streams
      const islands = [
        [68, 128, 12], [64, 296, 13], [70, 412, 11], [148, 186, 16], [154, 358, 15],
      ];
      for (const [dx, yt, r] of islands) {
        drawFlankSym(dx, yt, (x, y) => {
          bctx.fillStyle = '#29150c';
          bctx.strokeStyle = '#7c2d12';
          bctx.lineWidth = 1.4;
          drawPolygonPath(bctx, x, y, r, 6, 0.35);
          bctx.fill();
          bctx.stroke();
          bctx.fillStyle = '#451a03';
          drawPolygonPath(bctx, x - 1, y - 1, r * 0.65, 6, 0.35);
          bctx.fill();
        });
      }

      // Towering 3D jagged obsidian basalt spires framing the rocky cliff bank (strictly outside arena curb!)
      const spires = [
        [34, 48, 17], [36, 148, 18], [35, 258, 17], [36, 398, 18],
        [108, 92, 22], [112, 228, 24], [108, 366, 21],
      ];
      for (const [dx, yt, r] of spires) {
        drawFlankSym(dx, yt, (x, y) => {
          // Grounded volcanic shadow
          bctx.fillStyle = 'rgba(12, 5, 4, 0.5)';
          bctx.beginPath();
          bctx.ellipse(x + 4, y + 5, r * 1.02, r * 0.82, 0, 0, Math.PI * 2);
          bctx.fill();
          // Outer obsidian cliff body
          bctx.fillStyle = '#1e293b';
          bctx.strokeStyle = '#090d16';
          bctx.lineWidth = 1.7;
          drawPolygonPath(bctx, x, y, r, 6, Math.PI / 6);
          bctx.fill();
          bctx.stroke();
          // Warm subtle lava under-glow reflected on lower facets
          bctx.strokeStyle = 'rgba(184, 76, 30, 0.35)';
          bctx.lineWidth = 1.0;
          bctx.stroke();
          // Mid dark basalt tier
          bctx.fillStyle = '#363b47';
          drawPolygonPath(bctx, x - 1, y - 2, r * 0.72, 6, Math.PI / 6);
          bctx.fill();
          // Subtle top ridge plane
          bctx.fillStyle = '#4e5563';
          bctx.beginPath();
          bctx.moveTo(x - r * 0.44, y - r * 0.24);
          bctx.lineTo(x, y - r * 0.62);
          bctx.lineTo(x + r * 0.34, y - r * 0.24);
          bctx.lineTo(x - r * 0.08, y + r * 0.06);
          bctx.closePath();
          bctx.fill();
          // Soft molten ember vein splitting the basalt crown
          bctx.strokeStyle = 'rgba(217, 94, 34, 0.72)';
          bctx.lineWidth = 1.5;
          bctx.beginPath();
          bctx.moveTo(x - r * 0.36, y + r * 0.14);
          bctx.lineTo(x, y - r * 0.06);
          bctx.lineTo(x + r * 0.38, y + r * 0.16);
          bctx.stroke();
        });
      }

      // Iron forge brazier plinths mounted cleanly on the cliff shelf
      for (const yt of [102, 206, 314, 424]) {
        drawFlankSym(24, yt, (x, y) => {
          bctx.fillStyle = 'rgba(12, 5, 4, 0.46)';
          bctx.beginPath();
          bctx.arc(x + 2, y + 3, 9.5, 0, Math.PI * 2);
          bctx.fill();
          bctx.fillStyle = '#334155';
          bctx.strokeStyle = '#0f172a';
          bctx.lineWidth = 1.5;
          bctx.beginPath();
          bctx.arc(x, y, 8.8, 0, Math.PI * 2);
          bctx.fill();
          bctx.stroke();
          bctx.fillStyle = '#7c2d12';
          bctx.beginPath();
          bctx.arc(x, y, 5.4, 0, Math.PI * 2);
          bctx.fill();
        });
      }
    } else if (isAstro) {
      // Parallel cyan fiber-optic power conduits flanking the orbital hull
      for (const side of [-1, 1]) {
        const cx = side < 0 ? -26 : WORLD_WIDTH + 26;
        if (cx < leftEdge - 10 || cx > rightEdge + 10) continue;
        bctx.strokeStyle = '#172554';
        bctx.lineWidth = 5.5;
        bctx.beginPath();
        bctx.moveTo(cx, minY);
        bctx.lineTo(cx, chasmY - 4);
        bctx.moveTo(cx, chasmY + chasmH + 4);
        bctx.lineTo(cx, maxY);
        bctx.stroke();

        bctx.strokeStyle = 'rgba(56, 189, 248, 0.32)';
        bctx.lineWidth = 1.5;
        bctx.beginPath();
        bctx.moveTo(cx, minY);
        bctx.lineTo(cx, chasmY - 4);
        bctx.moveTo(cx, chasmY + chasmH + 4);
        bctx.lineTo(cx, maxY);
        bctx.stroke();
      }

      // Recessed orbital thruster / exhaust vents on outer hull plates
      const vents = [
        [58, 92], [58, 232], [58, 372], [116, 162], [116, 312],
      ];
      for (const [dx, yt] of vents) {
        drawFlankSym(dx, yt, (x, y) => {
          bctx.fillStyle = '#1e293b';
          bctx.strokeStyle = '#0f172a';
          bctx.lineWidth = 1.4;
          drawRoundedRectPath(bctx, x - 14, y - 14, 28, 28, 4);
          bctx.fill();
          bctx.stroke();
          bctx.strokeStyle = '#64748b';
          bctx.lineWidth = 1.8;
          bctx.beginPath();
          for (let ly = y - 8; ly <= y + 8; ly += 5.3) {
            bctx.moveTo(x - 10, ly);
            bctx.lineTo(x + 10, ly);
          }
          bctx.stroke();
        });
      }

      // Armored octagonal amethyst relay pylons along the outer orbital deck
      const pylons = [
        [62, 162, 16], [62, 304, 16], [62, 424, 15], [118, 68, 17], [118, 404, 16],
      ];
      for (const [dx, yt, r] of pylons) {
        drawFlankSym(dx, yt, (x, y) => {
          bctx.fillStyle = 'rgba(15, 23, 66, 0.42)';
          bctx.beginPath();
          bctx.arc(x + 3, y + 4, r, 0, Math.PI * 2);
          bctx.fill();
          bctx.fillStyle = '#1e293b';
          bctx.strokeStyle = '#1e1b4b';
          bctx.lineWidth = 1.6;
          drawPolygonPath(bctx, x, y, r, 8, Math.PI / 8);
          bctx.fill();
          bctx.stroke();
          bctx.fillStyle = '#312e81';
          drawPolygonPath(bctx, x, y, r * 0.74, 8, Math.PI / 8);
          bctx.fill();
          // Soft muted amethyst diamond core
          bctx.fillStyle = '#7e4bb8';
          bctx.strokeStyle = '#4c1d95';
          bctx.lineWidth = 1.0;
          bctx.beginPath();
          bctx.moveTo(x, y - r * 0.48);
          bctx.lineTo(x + r * 0.36, y);
          bctx.lineTo(x, y + r * 0.48);
          bctx.lineTo(x - r * 0.36, y);
          bctx.closePath();
          bctx.fill();
          bctx.stroke();
          bctx.fillStyle = 'rgba(216, 180, 254, 0.55)';
          bctx.beginPath();
          bctx.arc(x - 1.5, y - 2, 1.8, 0, Math.PI * 2);
          bctx.fill();
        });
      }
    }
  }

  _paintMapContinuationAnimated(ctx, map, now) {
    const { minX, maxX, minY, maxY } = this._getContinuationBounds();
    if (map.id === 'astro_deck') {
      // Gentle twinkling outer-space stars across the cosmic margins
      const spans = [
        [minX, Math.max(0, 0 - minX)],
        [WORLD_WIDTH, Math.max(0, maxX - WORLD_WIDTH)],
      ];
      for (const [sx0, sw] of spans) {
        if (sw <= 8) continue;
        const count = Math.min(28, Math.max(6, Math.floor(sw / 18) * 3));
        for (let i = 0; i < count; i++) {
          const sx = sx0 + hash2d(i * 19 + (sx0 < 0 ? 3 : 11), 41) * sw;
          const sy = minY + hash2d(i * 23 + 7, (sx0 < 0 ? 13 : 29)) * (maxY - minY);
          const pulse = 0.25 + 0.75 * Math.abs(Math.sin(now * (1.2 + (i % 4) * 0.4) + i * 2.1));
          const r = (1.1 + (i % 3) * 0.55) * pulse;
          ctx.fillStyle = i % 3 === 0 ? '#e0f2fe' : i % 3 === 1 ? '#fef08a' : '#c084fc';
          ctx.globalAlpha = 0.35 + 0.55 * pulse;
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      return;
    }

    const chasmY = 460;
    const chasmH = 40;
    const spans = [
      [minX, Math.max(0, 0 - minX)],
      [WORLD_WIDTH, Math.max(0, maxX - WORLD_WIDTH)],
    ];

    for (const [sx0, sw] of spans) {
      if (sw <= 1) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(sx0, chasmY + 6, sw, chasmH - 8);
      ctx.clip();

      if (map.id === 'twin_bridges') {
        const count = Math.max(2, Math.floor(sw / 26));
        ctx.strokeStyle = '#e0f2fe';
        ctx.lineCap = 'round';
        for (let i = 0; i < count; i++) {
          const speed = 12 + (i % 2) * 5;
          const x = sx0 + (((i * 29 + now * speed) % (sw + 18)) - 9);
          const y = chasmY + 16 + (i % 3) * 6 + Math.sin(now * 2.2 + i) * 1.4;
          const len = 8 + (i % 3) * 4;
          ctx.globalAlpha = 0.42 + 0.18 * Math.sin(now * 3 + i);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + len, y);
          ctx.stroke();
        }
      } else if (map.id === 'volcano_basin') {
        const count = Math.max(2, Math.floor(sw / 24));
        for (let i = 0; i < count; i++) {
          const x = sx0 + (((i * 27 + now * 8) % (sw + 14)) - 7);
          const y = chasmY + 17 + (i % 3) * 5.5;
          ctx.fillStyle = i % 2 === 0 ? '#fef08a' : '#fb923c';
          ctx.globalAlpha = 0.48 + 0.25 * Math.sin(now * 2.6 + i * 1.4);
          ctx.beginPath();
          ctx.ellipse(x, y, 6 + (i % 2) * 3, 2.2, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const count = Math.max(2, Math.floor(sw / 20));
        for (let i = 0; i < count; i++) {
          const x = sx0 + ((i + 0.5) / count) * sw + Math.sin(now * 0.9 + i) * 1.8;
          const y = chasmY + 15 + ((i * 7) % 16);
          const pulse = 0.45 + 0.55 * Math.abs(Math.sin(now * 2.1 + i * 1.7));
          const s = (1.6 + (i % 3) * 0.8) * pulse;
          ctx.fillStyle = i % 3 === 0 ? '#fef08a' : i % 3 === 1 ? '#22d3ee' : '#f472b6';
          ctx.globalAlpha = 0.45 + 0.45 * pulse;
          ctx.beginPath();
          ctx.arc(x, y, s, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Subtle, low-contrast animated accents on flank props so they never distract from combat
    if (map.id === 'volcano_basin') {
      for (const side of [-1, 1]) {
        const bx = side < 0 ? -24 : WORLD_WIDTH + 24;
        if (bx < minX - 12 || bx > maxX + 12) continue;
        // Soft warm forge brazier embers mounted along the dark cliff edge
        for (const by of [102, 206, 314, 424, WORLD_HEIGHT - 424, WORLD_HEIGHT - 314, WORLD_HEIGHT - 206, WORLD_HEIGHT - 102]) {
          const flick = 0.88 + 0.12 * Math.sin(now * 6.5 + by * 0.1 + side);
          ctx.fillStyle = 'rgba(217, 94, 34, 0.22)';
          ctx.beginPath();
          ctx.arc(bx, by, 9.2 * flick, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(234, 88, 12, 0.72)';
          ctx.beginPath();
          ctx.arc(bx, by, 4.6 * flick, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(251, 191, 36, 0.65)';
          ctx.beginPath();
          ctx.arc(bx, by - 0.6, 2.2 * flick, 0, Math.PI * 2);
          ctx.fill();
        }
        // Gentle drifting magma ripples in the outer vertical lava river (dx ~ 68)
        const lxBase = side < 0 ? -68 : WORLD_WIDTH + 68;
        if (lxBase >= minX - 18 && lxBase <= maxX + 18) {
          const phase = side < 0 ? 0.4 : 2.1;
          for (let i = 0; i < 8; i++) {
            const ly = ((i * 124 + now * 11) % WORLD_HEIGHT);
            if (ly > chasmY - 6 && ly < chasmY + chasmH + 6) continue;
            const wave = Math.sin(ly * 0.014 + phase) * 11 + Math.cos(ly * 0.031 - phase) * 3.85;
            const lx = side < 0 ? -(68 + wave) : WORLD_WIDTH + (68 + wave);
            const pulse = 0.55 + 0.45 * Math.sin(now * 2.4 + i * 1.9);
            ctx.fillStyle = i % 2 === 0 ? '#f59e0b' : '#ea580c';
            ctx.globalAlpha = 0.24 + 0.18 * pulse;
            ctx.beginPath();
            ctx.ellipse(lx, ly, 2.4 + pulse * 1.8, 5 + pulse * 2, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }
    } else if (map.id === 'astro_deck') {
      // Subtle low-contrast energy pulses traveling along the outer cyan fiber-optic conduits
      for (const side of [-1, 1]) {
        const cx = side < 0 ? -26 : WORLD_WIDTH + 26;
        if (cx < minX - 10 || cx > maxX + 10) continue;
        const pTop = (now * 56) % 440;
        const pBot = WORLD_HEIGHT - ((now * 56) % 440);
        ctx.fillStyle = '#7dd3fc';
        ctx.globalAlpha = 0.34;
        ctx.fillRect(cx - 1.5, pTop, 3, 12);
        ctx.fillRect(cx - 1.5, pBot - 12, 3, 12);
        ctx.globalAlpha = 1;
      }
    }
  }

  _drawTerrainTileGridAndDepth(tctx, map, viewerTeam) {
    const chasmSet = new Set();
    const rockSet = new Set();
    for (const rect of map.blockedTiles || []) {
      const target =
        rect.kind === 'chasm'
          ? chasmSet
          : rect.kind === 'rock' || rect.kind === 'volcano'
            ? rockSet
            : null;
      if (!target) continue;
      for (let r = rect.row; r < rect.row + rect.h; r++) {
        for (let c = rect.col; c < rect.col + rect.w; c++) {
          target.add(r * GRID_COLS + c);
        }
      }
    }

    const isVolcano = map.id === 'volcano_basin';
    const isAstro = map.id === 'astro_deck';
    const seamColor = isVolcano
      ? 'rgba(54, 22, 8, 0.22)'
      : isAstro
        ? 'rgba(15, 23, 66, 0.26)'
        : 'rgba(16, 66, 36, 0.18)';
    const hiColor = isAstro
      ? 'rgba(186, 230, 253, 0.16)'
      : isVolcano
        ? 'rgba(254, 215, 170, 0.15)'
        : 'rgba(220, 252, 231, 0.16)';
    const loColor = isVolcano
      ? 'rgba(40, 14, 5, 0.16)'
      : isAstro
        ? 'rgba(15, 23, 56, 0.18)'
        : 'rgba(14, 56, 30, 0.14)';
    const checkerDark = isVolcano
      ? 'rgba(42, 16, 6, 0.065)'
      : isAstro
        ? 'rgba(15, 23, 58, 0.075)'
        : 'rgba(15, 62, 34, 0.055)';
    const checkerLight = isAstro
      ? 'rgba(219, 234, 254, 0.045)'
      : 'rgba(255, 255, 255, 0.04)';

    // 1. Always-visible tactile 2D tile grid (checker + bevel rims + crisp 20x20 seams on walkable tiles)
    tctx.save();
    // For Astro-Deck's Twin Orbital Decks + Chamfered Wingtips + Octagonal Star-Hub Bridge, clip the 20x20 grid cleanly
    if (isAstro) {
      tctx.beginPath();
      tctx.moveTo(0, 0);
      tctx.lineTo(WORLD_WIDTH, 0);
      tctx.lineTo(WORLD_WIDTH, 380);
      tctx.lineTo(WORLD_WIDTH - 20, 400);
      tctx.lineTo(360, 400);
      tctx.lineTo(400, 440);
      tctx.lineTo(400, 520);
      tctx.lineTo(360, 560);
      tctx.lineTo(WORLD_WIDTH - 20, 560);
      tctx.lineTo(WORLD_WIDTH, 580);
      tctx.lineTo(WORLD_WIDTH, WORLD_HEIGHT);
      tctx.lineTo(0, WORLD_HEIGHT);
      tctx.lineTo(0, 580);
      tctx.lineTo(20, 560);
      tctx.lineTo(180, 560);
      tctx.lineTo(140, 520);
      tctx.lineTo(140, 440);
      tctx.lineTo(180, 400);
      tctx.lineTo(20, 400);
      tctx.lineTo(0, 380);
      tctx.closePath();
      tctx.clip();
    }
    for (let row = 0; row < GRID_ROWS; row++) {
      const dr = viewerTeam === 1 ? GRID_ROWS - 1 - row : row;
      const py = dr * TILE_SIZE;
      for (let col = 0; col < GRID_COLS; col++) {
        const key = row * GRID_COLS + col;
        if (chasmSet.has(key) || rockSet.has(key)) continue;
        const px = col * TILE_SIZE;
        tctx.fillStyle = (col + dr) % 2 === 1 ? checkerDark : checkerLight;
        tctx.fillRect(px, py, TILE_SIZE, TILE_SIZE);
      }
    }

    // Crisp beveled inner highlight (top/left) & shade (bottom/right) per tile
    tctx.lineWidth = 0.9;
    tctx.strokeStyle = hiColor;
    tctx.beginPath();
    for (let row = 0; row < GRID_ROWS; row++) {
      const dr = viewerTeam === 1 ? GRID_ROWS - 1 - row : row;
      const py = dr * TILE_SIZE;
      for (let col = 0; col < GRID_COLS; col++) {
        const key = row * GRID_COLS + col;
        if (chasmSet.has(key) || rockSet.has(key)) continue;
        const px = col * TILE_SIZE;
        tctx.moveTo(px + 1, py + TILE_SIZE - 1);
        tctx.lineTo(px + 1, py + 1);
        tctx.lineTo(px + TILE_SIZE - 1, py + 1);
      }
    }
    tctx.stroke();

    tctx.strokeStyle = loColor;
    tctx.beginPath();
    for (let row = 0; row < GRID_ROWS; row++) {
      const dr = viewerTeam === 1 ? GRID_ROWS - 1 - row : row;
      const py = dr * TILE_SIZE;
      for (let col = 0; col < GRID_COLS; col++) {
        const key = row * GRID_COLS + col;
        if (chasmSet.has(key) || rockSet.has(key)) continue;
        const px = col * TILE_SIZE;
        tctx.moveTo(px + 1, py + TILE_SIZE - 1);
        tctx.lineTo(px + TILE_SIZE - 1, py + TILE_SIZE - 1);
        tctx.lineTo(px + TILE_SIZE - 1, py + 1);
      }
    }
    tctx.stroke();

    // Fine 20x20 grid seams
    tctx.strokeStyle = seamColor;
    tctx.lineWidth = 0.85;
    tctx.beginPath();
    for (let row = 0; row < GRID_ROWS; row++) {
      const dr = viewerTeam === 1 ? GRID_ROWS - 1 - row : row;
      const py = dr * TILE_SIZE;
      for (let col = 0; col < GRID_COLS; col++) {
        const key = row * GRID_COLS + col;
        if (chasmSet.has(key) || rockSet.has(key)) continue;
        const px = col * TILE_SIZE;
        tctx.rect(px + 0.25, py + 0.25, TILE_SIZE - 0.5, TILE_SIZE - 0.5);
      }
    }
    tctx.stroke();

    // Micro tactical grid corner ticks at every 3rd tile intersection
    tctx.fillStyle = isAstro ? 'rgba(125, 211, 252, 0.34)' : 'rgba(20, 17, 31, 0.22)';
    for (let row = 3; row < GRID_ROWS; row += 3) {
      if (row >= 23 && row <= 25) continue;
      const dr = viewerTeam === 1 ? GRID_ROWS - 1 - row : row;
      const py = dr * TILE_SIZE;
      for (let col = 3; col < GRID_COLS; col += 3) {
        const key = row * GRID_COLS + col;
        if (chasmSet.has(key) || rockSet.has(key)) continue;
        const px = col * TILE_SIZE;
        tctx.fillRect(px - 1, py - 1, 2, 2);
      }
    }
    tctx.restore();

    // 2. Viewer-space 3D depth shadows (always top-left light -> bottom-right cast for both teams!)
    tctx.save();

    // Chasm deep overhang drop-shadow along top edge + subtle rim bounce on bottom edge
    // (Skip for astro_deck: its wide stepped outer-space void renders clean hull edges directly in SVG)
    if (map.id !== 'astro_deck') {
      for (const rect of map.blockedTiles || []) {
        if (rect.kind !== 'chasm') continue;
        const x = rect.col * TILE_SIZE;
        const w = rect.w * TILE_SIZE;
        const h = rect.h * TILE_SIZE;
        const y = this._mapRectY(rect.row * TILE_SIZE, h, viewerTeam);

        const topShadow = tctx.createLinearGradient(0, y, 0, y + 14);
        topShadow.addColorStop(0, 'rgba(10, 8, 22, 0.58)');
        topShadow.addColorStop(0.55, 'rgba(10, 8, 22, 0.24)');
        topShadow.addColorStop(1, 'rgba(10, 8, 22, 0)');
        tctx.fillStyle = topShadow;
        tctx.fillRect(x + 1, y + 1, w - 2, 14);

        // Subtle side-wall contact shadows (left bank)
        const leftShadow = tctx.createLinearGradient(x, 0, x + 7, 0);
        leftShadow.addColorStop(0, 'rgba(10, 8, 22, 0.36)');
        leftShadow.addColorStop(1, 'rgba(10, 8, 22, 0)');
        tctx.fillStyle = leftShadow;
        tctx.fillRect(x + 1, y + 1, 7, h - 2);
      }
    }

    // Bridge elevation drop-shadow onto chasm edges (skip rectangular shadow for astro_deck's octagonal Star-Hub)
    if (map.id !== 'astro_deck') {
      for (const br of map.bridges || []) {
        const x = br.col * TILE_SIZE;
        const w = br.w * TILE_SIZE;
        const h = br.h * TILE_SIZE;
        const y = this._mapRectY(br.row * TILE_SIZE, h, viewerTeam);

        tctx.fillStyle = 'rgba(10, 8, 22, 0.36)';
        tctx.fillRect(x + w, y + 5, 6, h - 4);
        const bGrad = tctx.createLinearGradient(0, y + h, 0, y + h + 8);
        bGrad.addColorStop(0, 'rgba(10, 8, 22, 0.32)');
        bGrad.addColorStop(1, 'rgba(10, 8, 22, 0)');
        tctx.fillStyle = bGrad;
        tctx.fillRect(x + 4, y + h, w - 4, 8);
      }
    }

    // Obstacle bottom-right directional ground cast shadow (drawn cleanly outside rock footprint)
    for (const rect of map.blockedTiles || []) {
      if (rect.kind !== 'rock') continue;
      const x = rect.col * TILE_SIZE;
      const w = rect.w * TILE_SIZE;
      const h = rect.h * TILE_SIZE;
      const y = this._mapRectY(rect.row * TILE_SIZE, h, viewerTeam);

      tctx.fillStyle = 'rgba(12, 10, 24, 0.28)';
      tctx.beginPath();
      tctx.moveTo(x + w * 0.22, y + h - 1);
      tctx.lineTo(x + w - 2, y + h - 2);
      tctx.lineTo(x + w - 1, y + h * 0.28);
      tctx.lineTo(x + w + 6, y + h * 0.42);
      tctx.lineTo(x + w + 5, y + h + 5);
      tctx.lineTo(x + w * 0.32, y + h + 6);
      tctx.closePath();
      tctx.fill();
    }

    // Subtle outer battlefield depth frame vignette (gives recessed tabletop arena depth)
    const vigSize = 18;
    const topV = tctx.createLinearGradient(0, 0, 0, vigSize);
    topV.addColorStop(0, 'rgba(12, 10, 24, 0.24)');
    topV.addColorStop(1, 'rgba(12, 10, 24, 0)');
    tctx.fillStyle = topV;
    tctx.fillRect(0, 0, WORLD_WIDTH, vigSize);

    const botV = tctx.createLinearGradient(0, WORLD_HEIGHT, 0, WORLD_HEIGHT - vigSize);
    botV.addColorStop(0, 'rgba(12, 10, 24, 0.26)');
    botV.addColorStop(1, 'rgba(12, 10, 24, 0)');
    tctx.fillStyle = botV;
    tctx.fillRect(0, WORLD_HEIGHT - vigSize, WORLD_WIDTH, vigSize);

    const leftV = tctx.createLinearGradient(0, 0, vigSize, 0);
    leftV.addColorStop(0, 'rgba(12, 10, 24, 0.2)');
    leftV.addColorStop(1, 'rgba(12, 10, 24, 0)');
    tctx.fillStyle = leftV;
    if (isAstro) {
      // Keep outer-space gulf (y=380..580) completely seam-free into the outer space backdrop
      tctx.fillRect(0, 0, vigSize, 380);
      tctx.fillRect(0, 580, vigSize, WORLD_HEIGHT - 580);
    } else {
      tctx.fillRect(0, 0, vigSize, WORLD_HEIGHT);
    }

    const rightV = tctx.createLinearGradient(WORLD_WIDTH, 0, WORLD_WIDTH - vigSize, 0);
    rightV.addColorStop(0, 'rgba(12, 10, 24, 0.22)');
    rightV.addColorStop(1, 'rgba(12, 10, 24, 0)');
    tctx.fillStyle = rightV;
    if (isAstro) {
      tctx.fillRect(WORLD_WIDTH - vigSize, 0, vigSize, 380);
      tctx.fillRect(WORLD_WIDTH - vigSize, 580, vigSize, WORLD_HEIGHT - 580);
    } else {
      tctx.fillRect(WORLD_WIDTH - vigSize, 0, vigSize, WORLD_HEIGHT);
    }

    tctx.restore();
  }

  _drawTerrainZoneOverlays(tctx, map, viewerTeam) {
    const theme = map.theme;

    // Subtle buildable zone boundary ticks
    const zoneInsetX = map.id === 'astro_deck' ? 24 : 8;
    for (const team of [0, 1]) {
      const bz = map.buildZones?.[team];
      if (!bz) continue;
      const boundaryRow = team === 0 ? bz.minRow : bz.maxRow + 1;
      const yWorld = boundaryRow * TILE_SIZE;
      const dy = this._mapY(yWorld, viewerTeam);
      tctx.save();
      tctx.strokeStyle = team === viewerTeam ? '#22c55e' : '#f43f5e';
      tctx.globalAlpha = 0.28;
      tctx.lineWidth = 1.8;
      tctx.setLineDash([6, 6]);
      tctx.beginPath();
      tctx.moveTo(zoneInsetX, dy);
      tctx.lineTo(WORLD_WIDTH - zoneInsetX, dy);
      tctx.stroke();
      tctx.restore();
    }

    // Subtle expansion hint markers
    for (const hint of map.expansionHints || []) {
      const x = hint.tileX * TILE_SIZE;
      const y = this._mapRectY(hint.tileY * TILE_SIZE, hint.tileH * TILE_SIZE, viewerTeam);
      const w = hint.tileW * TILE_SIZE;
      const h = hint.tileH * TILE_SIZE;
      tctx.save();
      tctx.strokeStyle = theme.groundEdge;
      tctx.globalAlpha = 0.3;
      tctx.lineWidth = 1.6;
      tctx.setLineDash([5, 5]);
      drawRoundedRectPath(tctx, x + 3, y + 3, w - 6, h - 6, 8);
      tctx.stroke();
      tctx.restore();
    }
  }

  _putTerrainCache(key, canvas) {
    if (this._terrainCache.has(key)) {
      this._terrainCache.delete(key);
    }
    while (this._terrainCache.size >= 2) {
      const oldestKey = this._terrainCache.keys().next().value;
      const oldCanvas = this._terrainCache.get(oldestKey);
      if (oldCanvas && typeof oldCanvas === 'object') {
        oldCanvas.width = 0;
        oldCanvas.height = 0;
      }
      this._terrainCache.delete(oldestKey);
    }
    this._terrainCache.set(key, canvas);
  }

  _getTerrainCanvas(map, viewerTeam) {
    const key = `${map.id}_${viewerTeam}`;
    const existing = this._terrainCache.get(key);
    if (existing && isCanvasSurfaceValid(existing)) return existing;
    if (existing) {
      releaseCanvas(existing);
      this._terrainCache.delete(key);
    }

    const mapBundleCanvas = this._mapBundles.getReadyCanvas(map.id);
    if (mapBundleCanvas) {
      const cw = mapBundleCanvas.width || WORLD_WIDTH;
      const ch = mapBundleCanvas.height || WORLD_HEIGHT;
      const c = this._createOffscreenCanvas(cw, ch);
      const tctx = c.getContext('2d');
      if (!tctx) return c;

      tctx.save();
      tctx.imageSmoothingEnabled = true;
      // All arena layouts are vertically symmetrical; keep map artwork upright for both teams
      // so 2.5D cliffs, rocks, trees, and shadows preserve perspective for Team 1.
      tctx.drawImage(mapBundleCanvas, 0, 0, cw, ch);
      tctx.restore();

      tctx.save();
      tctx.scale(cw / WORLD_WIDTH, ch / WORLD_HEIGHT);
      tctx.lineJoin = 'round';
      tctx.lineCap = 'round';
      this._drawTerrainTileGridAndDepth(tctx, map, viewerTeam);
      this._drawTerrainZoneOverlays(tctx, map, viewerTeam);
      tctx.restore();

      this._putTerrainCache(key, c);
      return c;
    }

    const c = this._createOffscreenCanvas(WORLD_WIDTH, WORLD_HEIGHT);
    const tctx = c.getContext('2d');
    if (!tctx) return c;

    tctx.lineJoin = 'round';
    tctx.lineCap = 'round';
    const theme = map.theme;

    // Base ground
    tctx.fillStyle = theme.groundBase;
    tctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Cartoon stepped terrain patches & cel-shaded lane accents
    tctx.fillStyle = theme.groundAlt;
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let col = 0; col < GRID_COLS; col++) {
        const h = hash2d(col, r);
        const dr = viewerTeam === 1 ? GRID_ROWS - 1 - r : r;
        const px = col * TILE_SIZE;
        const py = dr * TILE_SIZE;
        if (h > 0.72) {
          drawRoundedRectPath(tctx, px + 2, py + 2, TILE_SIZE - 4, TILE_SIZE - 4, 6);
          tctx.fill();
        } else if (h < 0.14) {
          tctx.beginPath();
          tctx.arc(px + 10, py + 10, 4.5, 0, Math.PI * 2);
          tctx.fill();
        }
      }
    }

    // Subtle centerline & lane guide markings
    tctx.save();
    tctx.globalAlpha = 0.2;
    tctx.strokeStyle = theme.groundEdge;
    tctx.lineWidth = 2;
    tctx.setLineDash([8, 8]);
    tctx.beginPath();
    tctx.moveTo(0, WORLD_HEIGHT / 2);
    tctx.lineTo(WORLD_WIDTH, WORLD_HEIGHT / 2);
    tctx.stroke();
    tctx.restore();

    this._drawTerrainZoneOverlays(tctx, map, viewerTeam);

    const chasmStroke =
      map.id === 'volcano_basin' ? '#7c2d12' : map.id === 'astro_deck' ? '#1e1b4b' : '#14532d';
    const bridgeStroke =
      map.id === 'volcano_basin' ? '#7c2d12' : map.id === 'astro_deck' ? '#0c4a6e' : '#713f12';
    const rockStroke =
      map.id === 'volcano_basin' ? '#334155' : map.id === 'astro_deck' ? '#4c1d95' : '#334155';

    // Chasms
    for (const rect of map.blockedTiles || []) {
      if (rect.kind !== 'chasm') continue;
      const x = rect.col * TILE_SIZE;
      const w = rect.w * TILE_SIZE;
      const h = rect.h * TILE_SIZE;
      const y = this._mapRectY(rect.row * TILE_SIZE, h, viewerTeam);

      // Cliff lip
      tctx.fillStyle = theme.groundEdge;
      tctx.fillRect(x, y, w, h);
      // Inner chasm fill
      tctx.fillStyle = theme.chasmColor;
      tctx.fillRect(x + 2, y + 4, w - 4, h - 6);
      // Highlight rim
      tctx.fillStyle = theme.chasmAccent;
      tctx.globalAlpha = 0.35;
      tctx.fillRect(x + 4, y + 6, w - 8, 6);
      tctx.globalAlpha = 1;

      tctx.strokeStyle = chasmStroke;
      tctx.lineWidth = 1.6;
      tctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    }

    // Bridges
    for (const br of map.bridges || []) {
      const x = br.col * TILE_SIZE;
      const w = br.w * TILE_SIZE;
      const h = br.h * TILE_SIZE;
      const y = this._mapRectY(br.row * TILE_SIZE, h, viewerTeam);

      // Drop shadow onto chasm
      tctx.fillStyle = SHADOW_COLOR;
      tctx.fillRect(x + 2, y + 5, w - 4, h);

      // Bridge deck
      tctx.fillStyle = theme.bridgeColor;
      drawRoundedRectPath(tctx, x + 1, y - 2, w - 2, h + 4, 5);
      tctx.fill();

      // Trim bands top & bottom
      tctx.fillStyle = theme.bridgeTrim;
      tctx.fillRect(x + 2, y - 1, w - 4, 6);
      tctx.fillRect(x + 2, y + h - 4, w - 4, 5);

      // Plank seams
      tctx.strokeStyle = bridgeStroke;
      tctx.lineWidth = 1.2;
      for (let px = x + 14; px < x + w - 4; px += 14) {
        tctx.beginPath();
        tctx.moveTo(px, y + 5);
        tctx.lineTo(px, y + h - 4);
        tctx.stroke();
      }

      // Thin hue-matched outline
      tctx.lineWidth = 1.8;
      drawRoundedRectPath(tctx, x + 1, y - 2, w - 2, h + 4, 5);
      tctx.stroke();

      // Corner rivets
      tctx.fillStyle = '#ffffff';
      for (const [rx, ry] of [
        [x + 6, y + 2],
        [x + w - 6, y + 2],
        [x + 6, y + h - 1],
        [x + w - 6, y + h - 1],
      ]) {
        tctx.beginPath();
        tctx.arc(rx, ry, 2, 0, Math.PI * 2);
        tctx.fill();
      }
    }

    // Rocks (cel-shaded boulders)
    for (const rect of map.blockedTiles || []) {
      if (rect.kind !== 'rock') continue;
      const x = rect.col * TILE_SIZE;
      const w = rect.w * TILE_SIZE;
      const h = rect.h * TILE_SIZE;
      const y = this._mapRectY(rect.row * TILE_SIZE, h, viewerTeam);

      // Ground drop shadow
      tctx.fillStyle = SHADOW_COLOR;
      tctx.beginPath();
      tctx.ellipse(x + w / 2 + 3, y + h - 2, w * 0.48, h * 0.34, 0, 0, Math.PI * 2);
      tctx.fill();

      // Rock body polygon
      tctx.fillStyle = theme.rockColor;
      tctx.beginPath();
      tctx.moveTo(x + 5, y + h * 0.72);
      tctx.lineTo(x + w * 0.16, y + h * 0.22);
      tctx.lineTo(x + w * 0.54, y + 4);
      tctx.lineTo(x + w * 0.88, y + h * 0.26);
      tctx.lineTo(x + w - 4, y + h * 0.76);
      tctx.lineTo(x + w * 0.65, y + h - 3);
      tctx.lineTo(x + w * 0.24, y + h - 4);
      tctx.closePath();
      tctx.fill();

      // Top-left cel highlight facet
      tctx.fillStyle = theme.rockHighlight;
      tctx.beginPath();
      tctx.moveTo(x + w * 0.18, y + h * 0.26);
      tctx.lineTo(x + w * 0.54, y + 6);
      tctx.lineTo(x + w * 0.64, y + h * 0.42);
      tctx.lineTo(x + w * 0.28, y + h * 0.5);
      tctx.closePath();
      tctx.fill();

      // Bottom-right cel shadow crescent
      tctx.fillStyle = 'rgba(20, 17, 31, 0.22)';
      tctx.beginPath();
      tctx.moveTo(x + w * 0.64, y + h * 0.42);
      tctx.lineTo(x + w * 0.86, y + h * 0.28);
      tctx.lineTo(x + w - 5, y + h * 0.75);
      tctx.lineTo(x + w * 0.64, y + h - 4);
      tctx.lineTo(x + w * 0.26, y + h - 5);
      tctx.lineTo(x + w * 0.55, y + h * 0.65);
      tctx.closePath();
      tctx.fill();

      // Thin hue-matched outline
      tctx.strokeStyle = rockStroke;
      tctx.lineWidth = 1.8;
      tctx.beginPath();
      tctx.moveTo(x + 5, y + h * 0.72);
      tctx.lineTo(x + w * 0.16, y + h * 0.22);
      tctx.lineTo(x + w * 0.54, y + 4);
      tctx.lineTo(x + w * 0.88, y + h * 0.26);
      tctx.lineTo(x + w - 4, y + h * 0.76);
      tctx.lineTo(x + w * 0.65, y + h - 3);
      tctx.lineTo(x + w * 0.24, y + h - 4);
      tctx.closePath();
      tctx.stroke();
    }

    // Central volcano cone (procedural fallback when vector map bundle is not yet baked)
    const volcanoRects = (map.blockedTiles || []).filter((r) => r.kind === 'volcano');
    if (volcanoRects.length > 0) {
      const vcx = WORLD_WIDTH * 0.5;
      const vcy = this._mapY(WORLD_HEIGHT * 0.5, viewerTeam);
      tctx.save();
      tctx.fillStyle = SHADOW_COLOR;
      tctx.beginPath();
      tctx.ellipse(vcx + 6, vcy + 9, 72, 76, 0, 0, Math.PI * 2);
      tctx.fill();

      tctx.fillStyle = '#334155';
      tctx.strokeStyle = '#1e293b';
      tctx.lineWidth = 2;
      drawPolygonPath(tctx, vcx, vcy, 72, 10, Math.PI / 10);
      tctx.fill();
      tctx.stroke();

      tctx.fillStyle = '#475569';
      drawPolygonPath(tctx, vcx - 2, vcy - 2, 58, 10, Math.PI / 10);
      tctx.fill();

      tctx.fillStyle = '#3b2218';
      tctx.strokeStyle = '#7c2d12';
      tctx.lineWidth = 2;
      tctx.beginPath();
      tctx.arc(vcx, vcy, 51, 0, Math.PI * 2);
      tctx.fill();
      tctx.stroke();

      tctx.fillStyle = '#ea580c';
      tctx.beginPath();
      tctx.arc(vcx, vcy, 43, 0, Math.PI * 2);
      tctx.fill();

      tctx.fillStyle = '#facc15';
      tctx.beginPath();
      tctx.arc(vcx, vcy, 29, 0, Math.PI * 2);
      tctx.fill();

      tctx.fillStyle = '#fef08a';
      tctx.beginPath();
      tctx.arc(vcx - 3, vcy - 2, 15, 0, Math.PI * 2);
      tctx.fill();
      tctx.restore();
    }

    this._drawTerrainTileGridAndDepth(tctx, map, viewerTeam);
    this._putTerrainCache(key, c);
    return c;
  }

  _getVolcanoGlowCanvas() {
    if (this._volcanoGlowCanvas && isCanvasSurfaceValid(this._volcanoGlowCanvas)) {
      return this._volcanoGlowCanvas;
    }
    this._clearVolcanoGlowCanvas();
    const size = 128;
    const c = this._createOffscreenCanvas(size, size);
    const gctx = c.getContext('2d');
    if (gctx && typeof gctx.createRadialGradient === 'function') {
      const half = size * 0.5;
      const glow = gctx.createRadialGradient(half, half, 14, half, half, 60);
      glow.addColorStop(0, 'rgba(254, 249, 195, 0.50)');
      glow.addColorStop(0.55, 'rgba(249, 115, 22, 0.36)');
      glow.addColorStop(1, 'rgba(234, 88, 12, 0)');
      gctx.fillStyle = glow;
      gctx.beginPath();
      gctx.arc(half, half, 60, 0, Math.PI * 2);
      gctx.fill();
      this._volcanoGlowCanvas = c;
      return c;
    }
    return null;
  }

  _drawAnimatedMapDetails(ctx, map, viewerTeam, now) {
    const theme = map.theme;
    ctx.save();
    if (map.id === 'astro_deck') {
      // Twinkling deep-space stars clipped cleanly inside the left & right 160px outer-space bays
      const drawSpaceBayStars = (isRight) => {
        ctx.save();
        ctx.beginPath();
        if (!isRight) {
          ctx.moveTo(0, 380);
          ctx.lineTo(20, 400);
          ctx.lineTo(180, 400);
          ctx.lineTo(140, 440);
          ctx.lineTo(140, 520);
          ctx.lineTo(180, 560);
          ctx.lineTo(20, 560);
          ctx.lineTo(0, 580);
        } else {
          ctx.moveTo(WORLD_WIDTH, 380);
          ctx.lineTo(WORLD_WIDTH - 20, 400);
          ctx.lineTo(360, 400);
          ctx.lineTo(400, 440);
          ctx.lineTo(400, 520);
          ctx.lineTo(360, 560);
          ctx.lineTo(WORLD_WIDTH - 20, 560);
          ctx.lineTo(WORLD_WIDTH, 580);
        }
        ctx.closePath();
        ctx.clip();

        const xBase = isRight ? 366 : 6;
        const seedBase = isRight ? 97 : 29;
        for (let i = 0; i < 18; i++) {
          const sx = xBase + hash2d(seedBase + i * 7, 13) * 168;
          const sy = 408 + hash2d(seedBase + i * 11, 29) * 144;
          const pulse = 0.35 + 0.65 * Math.abs(Math.sin(now * (1.4 + (i % 3) * 0.5) + i * 1.9 + seedBase));
          const s = (1.1 + (i % 3) * 0.55) * pulse;
          ctx.fillStyle = i % 4 === 0 ? '#fef08a' : i % 4 === 1 ? '#bae6fd' : i % 4 === 2 ? '#e9d5ff' : '#ffffff';
          ctx.globalAlpha = 0.36 + 0.56 * pulse;
          ctx.beginPath();
          ctx.arc(sx, sy, s, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      };
      drawSpaceBayStars(false);
      drawSpaceBayStars(true);
    } else {
      for (const rect of map.blockedTiles || []) {
        if (rect.kind !== 'chasm') continue;
        const x = rect.col * TILE_SIZE;
        const w = rect.w * TILE_SIZE;
        const h = rect.h * TILE_SIZE;
        const y = this._mapRectY(rect.row * TILE_SIZE, h, viewerTeam);

        ctx.save();
        ctx.beginPath();
        ctx.rect(x + 2, y + 6, w - 4, h - 8);
        ctx.clip();

        if (map.id === 'twin_bridges') {
          // Flowing sky-river current ribbons & whitewater foam arcs
          const streakCount = Math.max(2, Math.floor(w / 24));
          ctx.strokeStyle = '#e0f2fe';
          ctx.lineCap = 'round';
          for (let i = 0; i < streakCount; i++) {
            const speed = 12 + (i % 2) * 5;
            const sx = x + (((i * 29 + now * speed) % (w + 18)) - 9);
            const sy = y + 16 + (i % 3) * 6 + Math.sin(now * 2.2 + i) * 1.4;
            const len = 8 + (i % 3) * 4;
            ctx.globalAlpha = 0.42 + 0.18 * Math.sin(now * 3 + i);
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx + len, sy);
            ctx.stroke();
          }
          // Gentle edge foam ripples
          ctx.fillStyle = '#bae6fd';
          ctx.globalAlpha = 0.45 + 0.2 * Math.sin(now * 2.8 + x);
          ctx.beginPath();
          ctx.ellipse(x + 5, y + h * 0.56, 3.5, 6, 0, 0, Math.PI * 2);
          ctx.ellipse(x + w - 5, y + h * 0.56, 3.5, 6, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (map.id === 'volcano_basin') {
          // Slowly drifting glowing magma streams & swelling lava bubbles
          const count = Math.max(2, Math.floor(w / 22));
          for (let i = 0; i < count; i++) {
            const sx = x + (((i * 27 + now * 8) % (w + 14)) - 7);
            const sy = y + 17 + (i % 3) * 5.5;
            ctx.fillStyle = i % 2 === 0 ? '#fef08a' : '#fb923c';
            ctx.globalAlpha = 0.48 + 0.25 * Math.sin(now * 2.6 + i * 1.4);
            ctx.beginPath();
            ctx.ellipse(sx, sy, 6 + (i % 2) * 3, 2.2, 0, 0, Math.PI * 2);
            ctx.fill();

            // Rising ember spark
            const ex = x + ((i + 0.5) / count) * w + Math.sin(now * 2.1 + i * 2) * 3;
            const ey = y + h - 6 - ((now * 10 + i * 11) % (h - 10));
            ctx.fillStyle = '#fef9c3';
            ctx.globalAlpha = 0.72;
            ctx.beginPath();
            ctx.arc(ex, ey, 1.3, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        ctx.restore();
      }
    }

    // Crater Basalt: live natural molten caldera glow, bubbles & rising embers
    if (map.id === 'volcano_basin') {
      const vcx = WORLD_WIDTH * 0.5;
      const vcy = this._mapY(WORLD_HEIGHT * 0.5, viewerTeam);
      const heatPulse = 0.5 + 0.5 * Math.sin(now * 2.2);

      ctx.save();
      // Smooth pulsing radial caldera glow (pre-baked offscreen sprite modulated by alpha)
      const glowCanvas = this._getVolcanoGlowCanvas();
      if (glowCanvas) {
        ctx.globalAlpha = 0.68 + heatPulse * 0.32;
        ctx.drawImage(glowCanvas, vcx - 64, vcy - 64, 128, 128);
        ctx.globalAlpha = 1;
      }

      // Natural swelling lava bubbles inside the enlarged molten crater
      for (let i = 0; i < 6; i++) {
        const phase = (now * 0.6 + i * 0.17) % 1;
        const ang = i * 1.05 + now * 0.18;
        const dist = 9 + (i % 3) * 11;
        const bx = vcx + Math.cos(ang) * dist;
        const by = vcy + Math.sin(ang) * dist * 0.92;
        const br = 2.6 + Math.sin(phase * Math.PI) * 4.6;
        ctx.fillStyle = i % 2 === 0 ? '#fef08a' : '#fb923c';
        ctx.globalAlpha = Math.sin(phase * Math.PI) * 0.76;
        ctx.beginPath();
        ctx.arc(bx, by, Math.max(1.4, br), 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft rising embers drifting up from the molten mouth
      for (let i = 0; i < 7; i++) {
        const phase = (now * 0.5 + i * 0.14) % 1;
        const sx = vcx + Math.sin(i * 2.1 + now * 1.4) * 32;
        const sy = vcy + 12 - phase * 52;
        ctx.fillStyle = i % 2 === 0 ? '#fef9c3' : '#facc15';
        ctx.globalAlpha = (1 - phase) * 0.78;
        ctx.beginPath();
        ctx.arc(sx, sy, 1.3 + (1 - phase) * 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Astro-Deck: subtle pulsing cyan energy conduits along the octagonal Star-Hub bridge
    if (map.id === 'astro_deck') {
      const pulseY1 = 446 + ((now * 38) % 62);
      const pulseY2 = 508 - ((now * 38) % 62);
      ctx.fillStyle = '#ecfeff';
      ctx.globalAlpha = 0.62;
      ctx.fillRect(143, pulseY1, 3.5, 10);
      ctx.fillRect(393.5, pulseY2, 3.5, 10);
    }

    ctx.restore();
  }

  _getBioCreepStamp(isFriendly, variant) {
    const key = `${isFriendly ? 'f' : 'e'}_${variant}`;
    const cached = this._bioCreepStampCache.get(key);
    if (cached && isCanvasSurfaceValid(cached)) return cached;
    if (cached) {
      releaseCanvas(cached);
      this._bioCreepStampCache.delete(key);
    }

    const size = 256;
    const c = this._createOffscreenCanvas(size, size);
    const sctx = c.getContext('2d');
    if (!sctx) return null;

    const cx = size * 0.5;
    const cy = size * 0.5;
    const r = 110;
    const seed = variant * 1.93;

    const drawVineLeaf = (x, y, ang, len, wid, fill) => {
      sctx.save();
      sctx.translate(x, y);
      sctx.rotate(ang);
      sctx.fillStyle = fill;
      sctx.strokeStyle = 'rgba(20, 32, 28, 0.72)';
      sctx.lineWidth = 1.0;
      sctx.beginPath();
      sctx.moveTo(0, 0);
      sctx.quadraticCurveTo(len * 0.45, -wid, len, 0);
      sctx.quadraticCurveTo(len * 0.45, wid, 0, 0);
      sctx.fill();
      sctx.stroke();
      sctx.restore();
    };

    sctx.lineJoin = 'round';
    sctx.lineCap = 'round';

    // Outer mossy canopy bed
    sctx.beginPath();
    const lobes = 24;
    for (let i = 0; i <= lobes; i++) {
      const a = (i / lobes) * Math.PI * 2;
      const wob = 1 + 0.065 * Math.sin(a * 5 + seed) + 0.035 * Math.cos(a * 9 - seed * 1.7);
      const px = cx + Math.cos(a) * r * wob;
      const py = cy + Math.sin(a) * r * wob;
      if (i === 0) sctx.moveTo(px, py);
      else sctx.lineTo(px, py);
    }
    sctx.closePath();
    sctx.fillStyle = 'rgba(15, 56, 36, 0.42)';
    sctx.fill();
    sctx.strokeStyle = isFriendly ? 'rgba(56, 189, 248, 0.46)' : 'rgba(251, 113, 133, 0.50)';
    sctx.lineWidth = 1.5;
    sctx.stroke();

    // Inner rich mossy mat
    sctx.fillStyle = 'rgba(22, 83, 52, 0.28)';
    sctx.beginPath();
    sctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
    sctx.fill();

    // Tangled outer creeping vine loop
    sctx.strokeStyle = 'rgba(22, 74, 42, 0.65)';
    sctx.lineWidth = 2.2;
    sctx.beginPath();
    const ringPts = 20;
    for (let i = 0; i <= ringPts; i++) {
      const a = (i / ringPts) * Math.PI * 2;
      const rr = r * (0.64 + 0.11 * Math.sin(a * 4 + seed));
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (i === 0) sctx.moveTo(px, py);
      else sctx.lineTo(px, py);
    }
    sctx.stroke();

    // 8 sinuous S-curved creeping vine runners + ivy leaves
    const runners = 8;
    const blossoms = [];
    for (let i = 0; i < runners; i++) {
      const baseAng = (i * Math.PI * 2) / runners + seed * 0.55;
      const dir = i % 2 === 0 ? 1 : -1;
      const rStart = r * 0.14;
      const rEnd = r * (0.88 + (i % 3) * 0.045);

      const sx = cx + Math.cos(baseAng) * rStart;
      const sy = cy + Math.sin(baseAng) * rStart;
      const c1a = baseAng + dir * 0.34;
      const c2a = baseAng - dir * 0.28;
      const c1x = cx + Math.cos(c1a) * (r * 0.44);
      const c1y = cy + Math.sin(c1a) * (r * 0.44);
      const c2x = cx + Math.cos(c2a) * (r * 0.72);
      const c2y = cy + Math.sin(c2a) * (r * 0.72);
      const ex = cx + Math.cos(baseAng) * rEnd;
      const ey = cy + Math.sin(baseAng) * rEnd;

      sctx.strokeStyle = 'rgba(34, 24, 28, 0.72)';
      sctx.lineWidth = 3.8;
      sctx.beginPath();
      sctx.moveTo(sx, sy);
      sctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
      sctx.stroke();

      sctx.strokeStyle = i % 2 === 0 ? 'rgba(34, 128, 66, 0.85)' : 'rgba(77, 124, 15, 0.82)';
      sctx.lineWidth = 2.1;
      sctx.beginPath();
      sctx.moveTo(sx, sy);
      sctx.bezierCurveTo(c1x, c1y, c2x, c2y, ex, ey);
      sctx.stroke();

      const tipAng = baseAng + dir * 0.7;
      const curlX = ex + Math.cos(tipAng) * 5.2;
      const curlY = ey + Math.sin(tipAng) * 5.2;
      sctx.strokeStyle = 'rgba(74, 222, 128, 0.75)';
      sctx.lineWidth = 1.3;
      sctx.beginPath();
      sctx.moveTo(ex, ey);
      sctx.quadraticCurveTo(
        curlX,
        curlY,
        ex + Math.cos(tipAng + dir * 1.4) * 3.8,
        ey + Math.sin(tipAng + dir * 1.4) * 3.8
      );
      sctx.stroke();

      const lx1 = 0.2 * sx + 0.44 * c1x + 0.3 * c2x + 0.06 * ex;
      const ly1 = 0.2 * sy + 0.44 * c1y + 0.3 * c2y + 0.06 * ey;
      const lx2 = 0.03 * sx + 0.19 * c1x + 0.44 * c2x + 0.34 * ex;
      const ly2 = 0.03 * sy + 0.19 * c1y + 0.44 * c2y + 0.34 * ey;
      drawVineLeaf(lx1, ly1, baseAng + dir * 0.95, 8.2, 3.6, 'rgba(22, 101, 52, 0.88)');
      drawVineLeaf(lx2, ly2, baseAng - dir * 0.85, 7.2, 3.2, 'rgba(34, 150, 74, 0.86)');

      blossoms.push({
        dx: (i % 2 === 0 ? lx2 : lx1) - cx,
        dy: (i % 2 === 0 ? ly2 : ly1) - cy,
        isTeam: i % 2 === 0,
      });
    }

    const entry = { canvas: c, size, baseRadius: r, blossoms };
    this._bioCreepStampCache.set(key, entry);
    return entry;
  }

  _drawBioCreep(ctx, buildings, viewerTeam, now) {
    let hasSwarm = false;
    for (let i = 0; i < buildings.length; i++) {
      if (buildings[i].factionId === 'swarm') {
        hasSwarm = true;
        break;
      }
    }
    if (!hasSwarm) return;

    const creepRadius = getFaction('swarm')?.creepRadius || 110;

    ctx.save();
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi];
      if (b.factionId !== 'swarm') continue;
      const cx = b.x ?? (b.tileX + (b.tileW || 2) / 2) * TILE_SIZE;
      const cy = this._mapY(b.y ?? (b.tileY + (b.tileH || 2) / 2) * TILE_SIZE, viewerTeam);
      const prog = b.buildProgress != null ? clamp(b.buildProgress, 0.35, 1) : 1;
      const r = creepRadius * prog;
      const isFriendly = b.team === viewerTeam;
      const seed = idSeed(b.id);
      const variant = Math.abs(Math.floor(seed * 17)) & 1;
      const stamp = this._getBioCreepStamp(isFriendly, variant);
      if (!stamp) continue;

      const scale = r / stamp.baseRadius;
      const drawSize = stamp.size * scale;
      const rot = seed * 6.283 + Math.sin(now * 0.9 + seed * 6.283) * 0.025;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.drawImage(stamp.canvas, -drawSize * 0.5, -drawSize * 0.5, drawSize, drawSize);

      // Lightweight pulsing blossom buds over the cached creep stamp
      const teamBloom = isFriendly ? 'rgba(56, 189, 248, 0.85)' : 'rgba(251, 113, 133, 0.88)';
      const teamCore = isFriendly ? 'rgba(224, 242, 254, 0.92)' : 'rgba(255, 228, 230, 0.92)';
      for (let i = 0; i < stamp.blossoms.length; i++) {
        const bl = stamp.blossoms[i];
        const bx = bl.dx * scale;
        const by = bl.dy * scale;
        const pulse = 1 + Math.sin(now * 2.8 + i * 1.7 + seed * 6.283) * 0.18;
        if (bl.isTeam) {
          ctx.fillStyle = teamBloom;
          ctx.beginPath();
          ctx.arc(bx, by, 3.3 * pulse, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = teamCore;
          ctx.beginPath();
          ctx.arc(bx, by, 1.3 * pulse, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = 'rgba(250, 204, 21, 0.82)';
          ctx.beginPath();
          ctx.arc(bx, by, 2.5 * pulse, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
    ctx.restore();
  }

  _drawLotusWarpFields(ctx, buildings, viewerTeam, uiState, now) {
    const anchors = buildings.filter(
      (b) =>
        b.team === viewerTeam &&
        b.factionId === 'lotus' &&
        b.isConstructed &&
        (b.isWarpAnchor || b.typeId === 'shrine' || b.typeId === 'monastery')
    );
    if (anchors.length === 0) return;

    const warpR = getFaction('lotus')?.warpRadius || 130;
    const highlight = Boolean(
      uiState?.settingRally ||
        (uiState?.selectedBuildingId &&
          buildings.some(
            (b) => b.id === uiState.selectedBuildingId && b.factionId === 'lotus'
          ))
    );

    ctx.save();
    for (const b of anchors) {
      const cx = b.x ?? (b.tileX + (b.tileW || 2) / 2) * TILE_SIZE;
      const cy = this._mapY(b.y ?? (b.tileY + (b.tileH || 2) / 2) * TILE_SIZE, viewerTeam);

      ctx.fillStyle = `rgba(255, 46, 147, ${highlight ? 0.12 : 0.05})`;
      ctx.beginPath();
      ctx.arc(cx, cy, warpR, 0, Math.PI * 2);
      ctx.fill();

      ctx.save();
      ctx.globalAlpha = highlight ? 0.85 : 0.45;
      ctx.strokeStyle = '#ff2e93';
      ctx.lineWidth = highlight ? 2.5 : 1.5;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -now * 16;
      ctx.beginPath();
      ctx.arc(cx, cy, warpR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  _drawWatchtower(ctx, wt, viewerTeam, now) {
    if (!wt) return;
    const x = wt.x;
    const y = this._mapY(wt.y, viewerTeam);
    const r = wt.radius || 40;
    const owner = wt.ownerTeam ?? wt.team ?? wt.capturedBy ?? -1;

    const ringColor =
      owner === -1
        ? '#cbd5e1'
        : owner === viewerTeam
          ? '#38bdf8'
          : '#fb7185';

    ctx.save();
    // Pulsing capture ring
    const pulse = 1 + Math.sin(now * 4) * 0.04;
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 3.5;
    ctx.setLineDash([10, 6]);
    ctx.beginPath();
    ctx.arc(x, y, r * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Capture progress arc if contested
    if (wt.captureProgress > 0 && wt.captureProgress < 1) {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(x, y, r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * wt.captureProgress);
      ctx.stroke();
    }

    // Shadow
    ctx.fillStyle = SHADOW_COLOR;
    ctx.beginPath();
    ctx.ellipse(x + 2, y + 6, 19, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Stone dais
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(x, y, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Inner beacon ring
    ctx.fillStyle = ringColor;
    ctx.strokeStyle =
      owner === -1 ? '#334155' : owner === viewerTeam ? '#0c4a6e' : '#881337';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Spinning beacon core
    const rot = now * 2.2;
    ctx.fillStyle = '#fef08a';
    ctx.strokeStyle = '#713f12';
    drawStarPolygonPath(ctx, x, y, 7, 3.2, 4, rot);
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.restore();
  }

  _drawResources(ctx, resources, buildings, viewerTeam, now) {
    const extractorCoords = new Set();
    for (const b of buildings) {
      if (b.isGasExtractor || b.typeId === 'refinery' || b.typeId === 'extractor' || b.typeId === 'chiwell') {
        extractorCoords.add(`${b.tileX}_${b.tileY}`);
      }
    }

    for (const res of resources) {
      if (res.amount != null && res.amount <= 0) continue;
      if (res.kind === 'gas') {
        if (extractorCoords.has(`${res.tileX}_${res.tileY}`) || res.hasExtractor) continue;
        this._drawGasGeyser(ctx, res, viewerTeam, now);
      } else {
        this._drawMineralCluster(ctx, res, viewerTeam, now);
      }
    }
  }

  _drawMineralCluster(ctx, res, viewerTeam, now) {
    const x = res.x ?? (res.tileX + 0.5) * TILE_SIZE;
    const y = this._mapY(res.y ?? (res.tileY + 0.5) * TILE_SIZE, viewerTeam);
    const isGold = res.kind === 'gold_mineral';
    const ratio = res.maxAmount ? clamp(res.amount / res.maxAmount, 0.35, 1) : 1;
    const s = 0.72 + ratio * 0.28;

    const mainCol = isGold ? '#facc15' : '#38bdf8';
    const darkCol = isGold ? '#ea580c' : '#0284c7';
    const shineCol = isGold ? '#fef9c3' : '#e0f2fe';

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);

    // Shadow
    ctx.fillStyle = SHADOW_COLOR;
    ctx.beginPath();
    ctx.ellipse(2, 6, 11, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3 chunky crystals
    const shards = [
      { ox: -5, oy: 1, w: 7, h: 12, ang: -0.32 },
      { ox: 5, oy: 2, w: 7, h: 11, ang: 0.35 },
      { ox: 0, oy: -1, w: 8, h: 15, ang: 0.05 },
    ];

    for (const sh of shards) {
      ctx.save();
      ctx.translate(sh.ox, sh.oy);
      ctx.rotate(sh.ang);

      ctx.fillStyle = mainCol;
      ctx.beginPath();
      ctx.moveTo(0, -sh.h);
      ctx.lineTo(sh.w * 0.65, -sh.h * 0.3);
      ctx.lineTo(sh.w * 0.5, sh.h * 0.35);
      ctx.lineTo(-sh.w * 0.5, sh.h * 0.35);
      ctx.lineTo(-sh.w * 0.65, -sh.h * 0.3);
      ctx.closePath();
      ctx.fill();

      // Cel shadow right side
      ctx.fillStyle = darkCol;
      ctx.beginPath();
      ctx.moveTo(0, -sh.h);
      ctx.lineTo(sh.w * 0.65, -sh.h * 0.3);
      ctx.lineTo(sh.w * 0.5, sh.h * 0.35);
      ctx.lineTo(0, sh.h * 0.35);
      ctx.closePath();
      ctx.fill();

      // Glossy edge highlight
      ctx.fillStyle = shineCol;
      ctx.beginPath();
      ctx.moveTo(-1, -sh.h + 2);
      ctx.lineTo(-sh.w * 0.45, -sh.h * 0.28);
      ctx.lineTo(-1, -sh.h * 0.1);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = isGold ? '#7c2d12' : '#0c4a6e';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, -sh.h);
      ctx.lineTo(sh.w * 0.65, -sh.h * 0.3);
      ctx.lineTo(sh.w * 0.5, sh.h * 0.35);
      ctx.lineTo(-sh.w * 0.5, sh.h * 0.35);
      ctx.lineTo(-sh.w * 0.65, -sh.h * 0.3);
      ctx.closePath();
      ctx.stroke();

      ctx.restore();
    }

    // Sparkle
    const twinkle = Math.sin(now * 5 + x * 0.1);
    if (twinkle > 0.3) {
      ctx.fillStyle = '#ffffff';
      drawStarPolygonPath(ctx, -3, -9, 3.5 * twinkle, 1.2, 4, now);
      ctx.fill();
    }

    ctx.restore();
  }

  _drawGasGeyser(ctx, res, viewerTeam, now) {
    const x = res.x ?? (res.tileX + 1) * TILE_SIZE;
    const y = this._mapY(res.y ?? (res.tileY + 1) * TILE_SIZE, viewerTeam);

    ctx.save();
    ctx.translate(x, y);

    // Shadow / outer rim
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(0, 1, 17, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glowing green pool
    ctx.fillStyle = '#84cc16';
    ctx.strokeStyle = '#365314';
    ctx.beginPath();
    ctx.ellipse(0, 0, 11, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Rising cartoon gas bubbles
    for (let i = 0; i < 3; i++) {
      const phase = (now * 1.1 + i * 0.33) % 1;
      const bx = Math.sin(i * 2.1 + now * 2) * 5;
      const by = -phase * 16;
      const br = (1 - phase * 0.5) * 4;
      ctx.fillStyle = '#bef264';
      ctx.globalAlpha = 1 - phase;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#365314';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawGhostBuildings(ctx, ghosts, viewerTeam) {
    for (const g of ghosts) {
      const tw = g.tileW || getBuildingDef(g.factionId, g.typeId)?.tileW || 2;
      const th = g.tileH || getBuildingDef(g.factionId, g.typeId)?.tileH || 2;
      const wx = g.tileX != null ? g.tileX * TILE_SIZE : (g.x - (tw * TILE_SIZE) / 2);
      const wy = g.tileY != null ? g.tileY * TILE_SIZE : (g.y - (th * TILE_SIZE) / 2);
      const w = tw * TILE_SIZE;
      const h = th * TILE_SIZE;
      const dy = this._mapRectY(wy, h, viewerTeam);

      ctx.save();
      ctx.globalAlpha = 0.65;
      ctx.fillStyle = '#475569';
      drawRoundedRectPath(ctx, wx + 3, dy + 3, w - 6, h - 6, 8);
      ctx.fill();

      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Blueprint crosshair + ? mark
      ctx.fillStyle = '#cbd5e1';
      ctx.font = `700 14px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('?', wx + w / 2, dy + h / 2);
      ctx.restore();
    }
  }

  _getBuildingRect(b, viewerTeam) {
    const def = getBuildingDef(b.factionId, b.typeId);
    const tw = b.tileW || def?.tileW || 2;
    const th = b.tileH || def?.tileH || 2;
    const w = tw * TILE_SIZE;
    const h = th * TILE_SIZE;
    const wx = b.tileX != null ? b.tileX * TILE_SIZE : b.x - w / 2;
    const wy = b.tileY != null ? b.tileY * TILE_SIZE : b.y - h / 2;
    const dy = this._mapRectY(wy, h, viewerTeam);
    return { x: wx, y: dy, w, h, cx: wx + w / 2, cy: dy + h / 2 };
  }

  _peekUnitDisplayAngle(u, viewerTeam) {
    if (u?.id != null && this._renderAngles.has(u.id)) {
      return this._renderAngles.get(u.id);
    }
    let worldAngle = u?.facing ?? u?.angle;
    if (worldAngle == null) {
      if (Math.hypot(u?.vx || 0, u?.vy || 0) > 1) {
        worldAngle = Math.atan2(u.vy, u.vx);
      } else if (
        u?.targetX != null &&
        u?.targetY != null &&
        Math.hypot(u.targetX - u.x, u.targetY - u.y) > 4
      ) {
        worldAngle = Math.atan2(u.targetY - u.y, u.targetX - u.x);
      } else {
        worldAngle = u?.team === 0 ? -Math.PI / 2 : Math.PI / 2;
      }
    }
    return this._mapAngle(worldAngle, viewerTeam);
  }

  _peekBuildingTurretAngle(b, viewerTeam) {
    if (b?.id != null && this._renderAngles.has(b.id)) {
      return this._renderAngles.get(b.id);
    }
    const towerDefaultFacing = b?.team === 0 ? -Math.PI / 2 : Math.PI / 2;
    return this._mapAngle(b?.facing ?? b?.angle ?? towerDefaultFacing, viewerTeam);
  }

  _drawBuildingShadow(ctx, b, viewerTeam, now = 0) {
    const r = this._getBuildingRect(b, viewerTeam);
    const turretAngle = this._peekBuildingTurretAngle(b, viewerTeam);
    if (this._buildingBundles.drawBuildingShadow(ctx, b, r, turretAngle, now)) {
      return;
    }
    if (b.typeId === 'depot' && b.isLowered) return;
    ctx.save();
    ctx.fillStyle = SHADOW_COLOR;
    drawRoundedRectPath(ctx, r.x + 5, r.y + 7, r.w - 4, r.h - 4, 10);
    ctx.fill();
    ctx.restore();
  }

  _drawBuilding(ctx, b, viewerTeam, uiState, now) {
    const r = this._getBuildingRect(b, viewerTeam);
    const isFriendly = b.team === viewerTeam;
    const teamAccent = isFriendly ? '#38bdf8' : '#fb7185';
    const progress = b.buildProgress != null ? clamp(b.buildProgress, 0, 1) : 1;
    const isConstructing = b.isConstructing ?? (b.isConstructed === false ? true : progress < 1);
    const towerDefaultFacing = b.team === 0 ? -Math.PI / 2 : Math.PI / 2;
    const getTowerAngle = () =>
      this._smoothAngle(
        b.id,
        this._mapAngle(b.facing ?? b.angle ?? towerDefaultFacing, viewerTeam),
        this._frameDt
      );

    ctx.save();
    const bRecoil = this._getMeleeRecoil(b, viewerTeam, true);
    if (bRecoil.dx || bRecoil.dy) {
      ctx.translate(bRecoil.dx, bRecoil.dy);
    }
    if (isConstructing) {
      ctx.globalAlpha = 0.55 + progress * 0.45;
    }

    const drewBundle = this._buildingBundles.drawBuilding(
      ctx,
      b,
      r,
      isFriendly,
      getTowerAngle(),
      now
    );

    if (!drewBundle) {
      switch (b.typeId) {
      case 'cc':
        this._spriteCC(ctx, r, teamAccent, now);
        break;
      case 'depot':
        this._spriteDepot(ctx, r, teamAccent, !!b.isLowered);
        break;
      case 'refinery':
        this._spriteRefinery(ctx, r, teamAccent, now);
        break;
      case 'barracks':
        this._spriteBarracks(ctx, r, teamAccent);
        break;
      case 'techlab':
        this._spriteTechLab(ctx, r, teamAccent, now);
        break;
      case 'factory':
        this._spriteFactory(ctx, r, teamAccent, now);
        break;
      case 'starport':
        this._spriteStarport(ctx, r, teamAccent, now);
        break;
      case 'turret':
      case 'flak':
        this._spriteTurret(ctx, r, teamAccent, getTowerAngle());
        break;
      case 'hatchery':
        this._spriteHatchery(ctx, r, teamAccent, now);
        break;
      case 'biopod':
        this._spriteBiopod(ctx, r, teamAccent, now);
        break;
      case 'extractor':
        this._spriteExtractor(ctx, r, teamAccent, now);
        break;
      case 'pool':
        this._spritePool(ctx, r, teamAccent, now);
        break;
      case 'evo':
        this._spriteEvo(ctx, r, teamAccent, now);
        break;
      case 'warren':
        this._spriteWarren(ctx, r, teamAccent, now);
        break;
      case 'hydraden':
        this._spriteHydraden(ctx, r, teamAccent, now);
        break;
      case 'spire':
        this._spriteSpire(ctx, r, teamAccent, now);
        break;
      case 'spore':
      case 'skyspore':
        this._spriteSpore(ctx, r, teamAccent, now, getTowerAngle());
        break;
      case 'monastery':
        this._spriteMonastery(ctx, r, teamAccent, now);
        break;
      case 'shrine':
        this._spriteShrine(ctx, r, teamAccent, now);
        break;
      case 'chiwell':
        this._spriteChiWell(ctx, r, teamAccent, now);
        break;
      case 'sanctum':
        this._spriteSanctum(ctx, r, teamAccent, now);
        break;
      case 'meditation':
        this._spriteMeditation(ctx, r, teamAccent, now);
        break;
      case 'astralhall':
        this._spriteAstralHall(ctx, r, teamAccent, now);
        break;
      case 'pagoda':
        this._spritePagoda(ctx, r, teamAccent, now);
        break;
      case 'obelisk':
      case 'skyobelisk':
        this._spriteObelisk(ctx, r, teamAccent, now, getTowerAngle());
        break;
      default:
        ctx.fillStyle = teamAccent;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        drawRoundedRectPath(ctx, r.x + 3, r.y + 3, r.w - 6, r.h - 6, 8);
        ctx.fill();
        ctx.stroke();
        break;
      }
    }

    if (isConstructing) {
      // Cartoon construction scaffold / egg aura
      ctx.globalAlpha = 1;
      ctx.strokeStyle =
        b.factionId === 'swarm' ? '#a3e635' : b.factionId === 'lotus' ? '#ff2e93' : '#facc15';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      drawRoundedRectPath(ctx, r.x + 2, r.y + 2, r.w - 4, r.h - 4, 8);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  _drawBuildingOverlays(ctx, buildings, viewerTeam, uiState) {
    const selectedId = uiState?.selectedBuildingId;
    for (const b of buildings) {
      const r = this._getBuildingRect(b, viewerTeam);
      const isSelected = selectedId != null && b.id === selectedId;
      const isFriendly = b.team === viewerTeam;

      if (isSelected) {
        ctx.save();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 3;
        drawRoundedRectPath(ctx, r.x - 2, r.y - 2, r.w + 4, r.h + 4, 10);
        ctx.stroke();
        ctx.restore();
      }

      const maxHp = b.maxHp || getBuildingDef(b.factionId, b.typeId)?.hp || 500;
      const maxShield = b.maxShield || 0;
      const showHp =
        isSelected ||
        b.hp < maxHp ||
        (maxShield > 0 && (b.shield || 0) < maxShield) ||
        (b.buildProgress != null && b.buildProgress < 1);
      if (showHp) {
        const barW = Math.max(28, r.w - 10);
        this._drawHealthBar(
          ctx,
          r.cx,
          r.y - 7,
          barW,
          b.hp,
          maxHp,
          isFriendly ? '#22c55e' : '#ef4444'
        );
        if (maxShield > 0) {
          this._drawHealthBar(ctx, r.cx, r.y - 12, barW, b.shield || 0, maxShield, '#ff2e93');
        }
      }

      if (b.buildProgress != null && b.buildProgress < 1) {
        this._drawProgressBar(ctx, r.cx, r.y + r.h + 5, r.w - 12, b.buildProgress, '#facc15');
      } else if (isFriendly && Array.isArray(b.queue) && b.queue.length > 0) {
        const qItem = b.queue[0];
        const p = qItem.progress != null ? qItem.progress : qItem.totalTime ? 1 - qItem.remaining / qItem.totalTime : 0.5;
        this._drawProgressBar(ctx, r.cx, r.y + r.h + 5, r.w - 14, clamp(p, 0, 1), '#38bdf8');
      }
    }
  }

  // ---- LOTUS COVENANT BUILDING SPRITES ----
  _spriteMonastery(ctx, r, teamAccent, now) {
    const pad = 4;
    ctx.fillStyle = '#f5cba7';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    drawRoundedRectPath(ctx, r.x + pad, r.y + pad, r.w - pad * 2, r.h - pad * 2, 12);
    ctx.fill();
    ctx.stroke();

    // Inner pagoda roof
    ctx.fillStyle = '#ff2e93';
    drawRoundedRectPath(ctx, r.x + 11, r.y + 11, r.w - 22, r.h - 22, 9);
    ctx.fill();
    ctx.stroke();

    // Glowing lotus core
    const pulse = 1 + Math.sin(now * 4) * 0.12;
    ctx.fillStyle = '#fde68a';
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, 8 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  _spriteShrine(ctx, r, teamAccent, now) {
    // Subtle pulsing warp-in aura ring
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 46, 147, 0.45)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, r.w * 0.56 + Math.sin(now * 4) * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Base stone pedestal
    ctx.fillStyle = '#f5cba7';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, r.w * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Floating Hot Magenta warp diamond
    const bob = Math.sin(now * 5) * 2;
    ctx.fillStyle = '#ff2e93';
    ctx.beginPath();
    ctx.moveTo(r.cx, r.cy - 11 + bob);
    ctx.lineTo(r.cx + 9, r.cy + bob);
    ctx.lineTo(r.cx, r.cy + 11 + bob);
    ctx.lineTo(r.cx - 9, r.cy + bob);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy + bob, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  _spriteChiWell(ctx, r, teamAccent, now) {
    ctx.fillStyle = '#f5cba7';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, r.w * 0.44, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ff2e93';
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, r.w * 0.25 + Math.sin(now * 6) * 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(r.cx - 2, r.cy - 2, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  _spriteSanctum(ctx, r, teamAccent, now) {
    ctx.fillStyle = '#f5cba7';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    drawRoundedRectPath(ctx, r.x + 5, r.y + 5, r.w - 10, r.h - 10, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ec4899';
    drawRoundedRectPath(ctx, r.x + 12, r.y + 10, r.w - 24, r.h - 24, 6);
    ctx.fill();
    ctx.stroke();

    // Dojo threshold emblem
    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, 6 + Math.sin(now * 3) * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  _spriteMeditation(ctx, r, teamAccent, now) {
    ctx.fillStyle = '#f5cba7';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, r.w * 0.44, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Orbiting chi beads
    for (let i = 0; i < 3; i++) {
      const a = now * 2.5 + (i * Math.PI * 2) / 3;
      const bx = r.cx + Math.cos(a) * 10;
      const by = r.cy + Math.sin(a) * 10;
      ctx.fillStyle = '#ff2e93';
      ctx.beginPath();
      ctx.arc(bx, by, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  _spriteAstralHall(ctx, r, teamAccent, now) {
    ctx.fillStyle = '#f5cba7';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    drawStarPolygonPath(ctx, r.cx, r.cy, r.w * 0.46, r.w * 0.36, 8, Math.PI / 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ff2e93';
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, 12 + Math.sin(now * 5) * 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  _spritePagoda(ctx, r, teamAccent, now) {
    ctx.fillStyle = '#f5cba7';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    drawRoundedRectPath(ctx, r.x + 5, r.y + 5, r.w - 10, r.h - 10, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ff2e93';
    drawRoundedRectPath(ctx, r.x + 12, r.y + 12, r.w - 24, r.h - 24, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#f5cba7';
    drawStarPolygonPath(ctx, r.cx, r.cy, 11, 6, 6, now * 0.8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  _spriteObelisk(ctx, r, teamAccent, now, angle) {
    ctx.fillStyle = '#f5cba7';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, r.w * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.translate(r.cx, r.cy);
    ctx.rotate(angle);
    const pulse = Math.sin(now * 6) * 1.2;
    ctx.fillStyle = '#ff2e93';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(14 + pulse, 0);
    ctx.lineTo(4, -5);
    ctx.lineTo(0, -10 - pulse * 0.4);
    ctx.lineTo(-4, -5);
    ctx.lineTo(-10 - pulse * 0.4, 0);
    ctx.lineTo(-4, 5);
    ctx.lineTo(0, 10 + pulse * 0.4);
    ctx.lineTo(4, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Forward emitter lens showing aim direction
    ctx.fillStyle = '#fde68a';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(8.5 + pulse * 0.5, 0, 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(1.5, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ---- VANGUARD BUILDING SPRITES ----
  _spriteCC(ctx, r, teamAccent, now) {
    const pad = 4;
    // Main armored hull
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    drawRoundedRectPath(ctx, r.x + pad, r.y + pad, r.w - pad * 2, r.h - pad * 2, 12);
    ctx.fill();

    // Bottom-right cel shadow
    ctx.fillStyle = '#64748b';
    drawRoundedRectPath(ctx, r.x + pad + 6, r.y + r.h * 0.58, r.w - pad * 2 - 6, r.h * 0.34, 8);
    ctx.fill();

    // Re-stroke outer hull
    drawRoundedRectPath(ctx, r.x + pad, r.y + pad, r.w - pad * 2, r.h - pad * 2, 12);
    ctx.stroke();

    // Side thruster pods
    ctx.fillStyle = teamAccent;
    for (const sx of [r.x + 2, r.x + r.w - 12]) {
      drawRoundedRectPath(ctx, sx, r.cy - 10, 10, 20, 4);
      ctx.fill();
      ctx.stroke();
    }

    // Center dome
    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, r.w * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glossy dome highlight
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.ellipse(r.cx - 5, r.cy - 6, 5, 3, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Yellow command visor
    ctx.fillStyle = '#facc15';
    drawRoundedRectPath(ctx, r.cx - 12, r.cy + 10, 24, 7, 3);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Spinning radar dish
    ctx.save();
    ctx.translate(r.cx + 9, r.cy - 11);
    ctx.rotate(now * 2.6);
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, 7, Math.PI * 0.15, Math.PI * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -6);
    ctx.stroke();
    ctx.restore();
  }

  _spriteDepot(ctx, r, teamAccent, isLowered) {
    if (isLowered) {
      // Flat lowered floor plate!
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.5;
      drawRoundedRectPath(ctx, r.x + 2, r.y + 2, r.w - 4, r.h - 4, 5);
      ctx.fill();
      ctx.stroke();

      // Inner recessed hatch + yellow safety chevrons
      ctx.fillStyle = '#334155';
      drawRoundedRectPath(ctx, r.x + 6, r.y + 6, r.w - 12, r.h - 12, 3);
      ctx.fill();

      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(r.x + 10, r.cy - 4);
      ctx.lineTo(r.cx, r.cy + 3);
      ctx.lineTo(r.x + r.w - 10, r.cy - 4);
      ctx.stroke();
      return;
    }

    // Raised bright-blue/yellow bunker!
    ctx.fillStyle = teamAccent;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    drawRoundedRectPath(ctx, r.x + 3, r.y + 2, r.w - 6, r.h - 5, 7);
    ctx.fill();

    // Cel shadow lower lip
    ctx.fillStyle = 'rgba(20, 17, 31, 0.25)';
    ctx.fillRect(r.x + 4, r.y + r.h * 0.62, r.w - 8, r.h * 0.26);

    drawRoundedRectPath(ctx, r.x + 3, r.y + 2, r.w - 6, r.h - 5, 7);
    ctx.stroke();

    // Top yellow bunker dome
    ctx.fillStyle = '#facc15';
    drawRoundedRectPath(ctx, r.x + 8, r.y + 6, r.w - 16, r.h - 16, 5);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Gloss highlight
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(r.x + 10, r.y + 8, r.w - 22, 4);
  }

  _spriteRefinery(ctx, r, teamAccent, now) {
    // Base cylinder over geyser
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    drawRoundedRectPath(ctx, r.x + 3, r.y + 6, r.w - 6, r.h - 9, 9);
    ctx.fill();
    ctx.stroke();

    // Green glowing gas tank
    ctx.fillStyle = '#84cc16';
    drawRoundedRectPath(ctx, r.x + 7, r.y + 13, 14, 16, 5);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Team stripe
    ctx.fillStyle = teamAccent;
    ctx.fillRect(r.x + 23, r.y + 16, 10, 10);
    ctx.strokeRect(r.x + 23, r.y + 16, 10, 10);

    // Smokestack + puffing cartoon smoke
    ctx.fillStyle = '#475569';
    drawRoundedRectPath(ctx, r.x + r.w - 14, r.y + 2, 8, 14, 2);
    ctx.fill();
    ctx.stroke();

    for (let i = 0; i < 3; i++) {
      const p = (now * 0.9 + i * 0.33) % 1;
      const sx = r.x + r.w - 10 + Math.sin(now * 3 + i) * 3;
      const sy = r.y - p * 14;
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.fillStyle = '#e2e8f0';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.5 + p * 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  _spriteBarracks(ctx, r, teamAccent) {
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    drawRoundedRectPath(ctx, r.x + 4, r.y + 5, r.w - 8, r.h - 9, 9);
    ctx.fill();
    ctx.stroke();

    // Roof plate
    ctx.fillStyle = teamAccent;
    drawRoundedRectPath(ctx, r.x + 9, r.y + 9, r.w - 18, r.h * 0.45, 6);
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Bay door
    ctx.fillStyle = '#1e293b';
    drawRoundedRectPath(ctx, r.cx - 12, r.y + r.h - 22, 24, 16, 4);
    ctx.fill();
    ctx.stroke();

    // Yellow hazard bar
    ctx.fillStyle = '#facc15';
    ctx.fillRect(r.cx - 10, r.y + 13, 20, 5);
  }

  _spriteTechLab(ctx, r, teamAccent, now) {
    ctx.fillStyle = '#cbd5e1';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    drawRoundedRectPath(ctx, r.x + 4, r.y + 5, r.w - 8, r.h - 8, 8);
    ctx.fill();
    ctx.stroke();

    // Glowing plasma tube
    const glow = 0.75 + Math.sin(now * 6) * 0.25;
    ctx.fillStyle = `rgba(34, 211, 238, ${glow})`;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy - 2, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = teamAccent;
    ctx.fillRect(r.x + 7, r.y + r.h - 11, r.w - 14, 5);
  }

  _spriteFactory(ctx, r, teamAccent, now) {
    ctx.fillStyle = '#64748b';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    drawRoundedRectPath(ctx, r.x + 4, r.y + 6, r.w - 8, r.h - 10, 8);
    ctx.fill();
    ctx.stroke();

    // Sloped yellow/team roof
    ctx.fillStyle = '#facc15';
    drawRoundedRectPath(ctx, r.x + 8, r.y + 10, r.w - 16, 18, 5);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Giant spinning gear emblem
    ctx.save();
    ctx.translate(r.cx, r.cy + 8);
    ctx.rotate(now * 1.2);
    ctx.fillStyle = teamAccent;
    drawStarPolygonPath(ctx, 0, 0, 12, 8, 6, 0);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _spriteStarport(ctx, r, teamAccent, now) {
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    drawRoundedRectPath(ctx, r.x + 3, r.y + 3, r.w - 6, r.h - 6, 10);
    ctx.fill();
    ctx.stroke();

    // Landing pad circle
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(r.cx, r.cy + 2, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Glowing H pad
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(r.cx - 6, r.cy - 4);
    ctx.lineTo(r.cx - 6, r.cy + 8);
    ctx.moveTo(r.cx + 6, r.cy - 4);
    ctx.lineTo(r.cx + 6, r.cy + 8);
    ctx.moveTo(r.cx - 6, r.cy + 2);
    ctx.lineTo(r.cx + 6, r.cy + 2);
    ctx.stroke();

    // Blinking beacon lights
    ctx.fillStyle = Math.sin(now * 6) > 0 ? teamAccent : '#fef08a';
    ctx.beginPath();
    ctx.arc(r.x + 9, r.y + 9, 3, 0, Math.PI * 2);
    ctx.arc(r.x + r.w - 9, r.y + 9, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  _spriteTurret(ctx, r, teamAccent, angle) {
    // Pedestal
    ctx.fillStyle = '#64748b';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy + 2, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rotating missile head
    ctx.save();
    ctx.translate(r.cx, r.cy);
    ctx.rotate(angle);
    ctx.fillStyle = teamAccent;
    drawRoundedRectPath(ctx, -10, -9, 18, 18, 5);
    ctx.fill();
    ctx.stroke();

    // Twin missile tubes
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(5, -7, 8, 5);
    ctx.strokeRect(5, -7, 8, 5);
    ctx.fillRect(5, 2, 8, 5);
    ctx.strokeRect(5, 2, 8, 5);
    ctx.restore();
  }

  // ---- VERDANT MUTANTS BUILDING SPRITES (FALLBACK) ----
  _spriteHatchery(ctx, r, teamAccent, now) {
    const pulse = 1 + Math.sin(now * 3.2) * 0.04;
    ctx.save();
    ctx.translate(r.cx, r.cy);
    ctx.scale(pulse, 2 - pulse);

    // Ancient mossy bark base
    ctx.fillStyle = '#1f6e3f';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.ellipse(0, 0, 26, 24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Large team-colored bioluminescent canopy blooms
    ctx.fillStyle = teamAccent;
    ctx.lineWidth = 2.2;
    drawStarPolygonPath(ctx, 0, 0, 23, 13, 6, 0.3);
    ctx.fill();
    ctx.stroke();

    // Glowing golden-amber vine-wrapped heart lantern
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.ellipse(0, 0, 10, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#362724';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-8, -2);
    ctx.quadraticCurveTo(0, 4, 8, -2);
    ctx.stroke();

    ctx.restore();
  }

  _spriteBiopod(ctx, r, teamAccent, now) {
    const wob = Math.sin(now * 3.8 + r.cx) * 1.2;
    ctx.fillStyle = '#1f6e3f';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(r.cx, r.cy + 1, 15, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 4 prominent team-colored bioluminescent mushroom buds
    ctx.fillStyle = teamAccent;
    ctx.lineWidth = 1.8;
    for (const [ox, oy] of [[-9, -8], [9, -8], [-9, 8], [9, 8]]) {
      ctx.beginPath();
      ctx.arc(r.cx + ox, r.cy + oy, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Glowing golden-amber seed lantern pod
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.ellipse(r.cx, r.cy, 7.5 + wob * 0.3, 8.5 - wob * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  _spriteExtractor(ctx, r, teamAccent, now) {
    ctx.fillStyle = '#523b31';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.ellipse(r.cx, r.cy + 1, 16, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Team-colored siphon petals
    ctx.fillStyle = teamAccent;
    ctx.lineWidth = 2;
    drawStarPolygonPath(ctx, r.cx, r.cy, 15, 8, 3, -Math.PI / 2);
    ctx.fill();
    ctx.stroke();

    // Pulsing emerald sap bulb
    const p = 1 + Math.sin(now * 4.8) * 0.1;
    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, 7.5 * p, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  _spritePool(ctx, r, teamAccent, now) {
    // Thorny mossy briar hedge
    ctx.fillStyle = '#14472c';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    drawStarPolygonPath(ctx, r.cx, r.cy, 27, 20, 8, 0);
    ctx.fill();
    ctx.stroke();

    // Team-colored bioluminescent briar blooms
    ctx.fillStyle = teamAccent;
    ctx.lineWidth = 2;
    for (const [ox, oy] of [[-14, -14], [14, -14], [-14, 14], [14, 14]]) {
      ctx.beginPath();
      ctx.arc(r.cx + ox, r.cy + oy, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Golden-lime mutagen nectar basin
    ctx.fillStyle = '#a3e635';
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Twin golden seed pods
    ctx.fillStyle = '#facc15';
    const bob = Math.sin(now * 2.5) * 1.2;
    ctx.beginPath();
    ctx.arc(r.cx - 4.5, r.cy + bob, 4, 0, Math.PI * 2);
    ctx.arc(r.cx + 4.5, r.cy - bob, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  _spriteEvo(ctx, r, teamAccent, now) {
    ctx.fillStyle = '#14472c';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, 15.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Triad of glowing team-colored mushrooms
    ctx.fillStyle = teamAccent;
    ctx.lineWidth = 2;
    for (const [ox, oy] of [[-6, -4], [6, -4], [0, 6]]) {
      ctx.beginPath();
      ctx.arc(r.cx + ox, r.cy + oy, 6.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Central golden mutagen spore core
    ctx.fillStyle = Math.sin(now * 4) > -0.5 ? '#facc15' : '#a3e635';
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  _spriteWarren(ctx, r, teamAccent, now) {
    ctx.fillStyle = '#523b31';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    drawRoundedRectPath(ctx, r.x + 5, r.y + 7, r.w - 10, r.h - 12, 14);
    ctx.fill();
    ctx.stroke();

    // Layered team-colored shelf mushroom armor roof
    ctx.fillStyle = teamAccent;
    drawRoundedRectPath(ctx, r.x + 10, r.y + 10, r.w - 20, r.h - 28, 10);
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Glowing golden-amber burrow entrance
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.ellipse(r.cx, r.y + r.h - 14, 9, 5 + Math.sin(now * 3.5) * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  _spriteHydraden(ctx, r, teamAccent, now) {
    ctx.fillStyle = '#1f6e3f';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.ellipse(r.cx, r.cy + 1, 24, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Radiating team-colored serrated fronds
    ctx.fillStyle = teamAccent;
    ctx.lineWidth = 2;
    drawStarPolygonPath(ctx, r.cx, r.cy, 24, 11, 6, 0);
    ctx.fill();
    ctx.stroke();

    // Glowing venom-amber pitcher core
    ctx.fillStyle = '#a3e635';
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, 8 + Math.sin(now * 4) * 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(r.cx, r.cy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  _spriteSpire(ctx, r, teamAccent, now) {
    ctx.fillStyle = '#14472c';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(r.cx, r.cy + 4, 23, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Wide team-colored orchid canopy petals
    ctx.fillStyle = teamAccent;
    ctx.lineWidth = 2;
    drawStarPolygonPath(ctx, r.cx, r.cy + 2, 26, 12, 5, -Math.PI / 2);
    ctx.fill();
    ctx.stroke();

    // Towering bark-vine spire & golden apex lantern
    const sway = Math.sin(now * 2.5) * 1.8;
    ctx.fillStyle = '#523b31';
    ctx.beginPath();
    ctx.moveTo(r.cx - 10, r.cy + 9);
    ctx.quadraticCurveTo(r.cx - 3, r.y + 6, r.cx + sway, r.y + 3);
    ctx.quadraticCurveTo(r.cx + 7, r.y + 8, r.cx + 10, r.cy + 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(r.cx + sway, r.y + 9, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  _spriteSpore(ctx, r, teamAccent, now, angle) {
    ctx.fillStyle = '#1f6e3f';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    drawStarPolygonPath(ctx, r.cx, r.cy + 1, 17, 11, 5, 0.2);
    ctx.fill();
    ctx.stroke();

    // Rotating Snap-Blossom predator head
    ctx.save();
    ctx.translate(r.cx, r.cy);
    ctx.rotate(angle);
    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(0, 0, 9.5 + Math.sin(now * 4.5) * 0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(3.5, 0, 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _getMeleeLunge(u, displayAngle) {
    if (!u || (u.typeId !== 'bugling' && u.typeId !== 'ultralisk' && u.typeId !== 'acolyte')) {
      return { dx: 0, dy: 0, punch: 0 };
    }
    const lastAtk = u.lastAttackAt;
    if (!Number.isFinite(lastAtk) || lastAtk < 0) return { dx: 0, dy: 0, punch: 0 };
    const age = this._simTime - lastAtk;
    const baseTiming = UNIT_ATTACK_TIMING[u.typeId];
    const dur =
      Number(u.attackAnimDuration) > 0.05
        ? Number(u.attackAnimDuration)
        : (baseTiming?.animDuration ?? 0.48);
    if (age < 0 || age >= dur) return { dx: 0, dy: 0, punch: 0 };

    const impactPct =
      Number(u.attackImpactPct) > 0.05
        ? Number(u.attackImpactPct)
        : (baseTiming?.impactPct ?? 0.45);
    const windupSec =
      u.attackWindupSec != null && Number.isFinite(Number(u.attackWindupSec))
        ? Math.max(0, Math.min(dur, Number(u.attackWindupSec)))
        : dur * impactPct;

    const maxDist = u.typeId === 'ultralisk' ? 8.0 : u.typeId === 'acolyte' ? 6.4 : 5.2;
    const windupBack = u.typeId === 'bugling' ? 1.2 : 2.0;

    let dist = 0;
    let punch = 0;
    if (windupSec <= 0.005) {
      // Instant strike (`firstAttackDelay === 0`): snap forward immediately, then recover
      const peakSec = Math.min(0.05, dur * 0.2);
      if (age < peakSec) {
        const ease = 1 - Math.pow(1 - age / Math.max(0.001, peakSec), 3);
        dist = maxDist * ease;
        punch = ease;
      } else {
        const decay = Math.pow(1 - (age - peakSec) / Math.max(0.001, dur - peakSec), 2);
        dist = maxDist * decay;
        punch = decay;
      }
    } else {
      const snapStart = windupSec * 0.68;
      if (age < snapStart) {
        // Anticipation coil-back during windup before the strike snaps forward
        const p = snapStart > 0.001 ? age / snapStart : 1;
        dist = -windupBack * Math.sin(p * Math.PI * 0.5);
      } else if (age < windupSec) {
        // Explosive strike lunge peaking at EXACTLY age = windupSec (synced with balance.js firstAttackDelay!)
        const p = (age - snapStart) / Math.max(0.001, windupSec - snapStart);
        const ease = 1 - Math.pow(1 - p, 3);
        dist = -windupBack * (1 - ease) + maxDist * ease;
        punch = ease;
      } else {
        // Follow-through elastic recovery back to stance
        const p = (age - windupSec) / Math.max(0.001, dur - windupSec);
        const decay = Math.pow(1 - p, 2);
        dist = maxDist * decay;
        punch = decay;
      }
    }

    return {
      dx: Math.cos(displayAngle) * dist,
      dy: Math.sin(displayAngle) * dist,
      punch,
    };
  }

  _getMeleeRecoil(entity, viewerTeam, isBuilding = false) {
    const lastHit = entity?.lastMeleeHitAt;
    if (!Number.isFinite(lastHit) || lastHit < 0) return { dx: 0, dy: 0, jolt: 0 };
    const age = this._simTime - lastHit;
    const heavy = Boolean(entity.lastMeleeHitHeavy);
    const dur = heavy ? 0.16 : 0.12;
    if (age < 0 || age >= dur) return { dx: 0, dy: 0, jolt: 0 };

    const t = age / dur;
    const jolt = Math.sin(Math.min(1, t * 2.4) * Math.PI * 0.5) * Math.pow(1 - t, 1.8);
    const hitAngle = this._mapAngle(entity.lastMeleeHitAngle ?? 0, viewerTeam);
    const maxDist = isBuilding ? (heavy ? 2.2 : 1.3) : (heavy ? 4.8 : 3.2);
    const dist = maxDist * jolt;
    return {
      dx: Math.cos(hitAngle) * dist,
      dy: Math.sin(hitAngle) * dist,
      jolt,
    };
  }

  // ---- UNIT SHADOWS & SPRITES ----
  _drawUnitShadow(ctx, u, viewerTeam, isFlying, now = 0) {
    // Extracted static Lotus PNG sprites already include baked drop shadows;
    // animated Flow character bundles omit baked shadows and use this unified pass.
    if (!this._charBundles.hasReadyBundle(u) && this._getLoadedLotusSprite(u)) return;
    const dispAngle = this._peekUnitDisplayAngle(u, viewerTeam);
    const lunge = this._getMeleeLunge(u, dispAngle);
    const recoil = this._getMeleeRecoil(u, viewerTeam, false);
    const x = u.x + lunge.dx + recoil.dx;
    const y = this._mapY(u.y, viewerTeam) + lunge.dy + recoil.dy;
    const rad = u.radius || 10;

    if (this._charBundles.hasReadyBundle(u)) {
      ctx.save();
      ctx.translate(x, y);
      const drewShadow = this._charBundles.drawUnitShadow(
        ctx,
        u,
        dispAngle,
        now,
        isFlying
      );
      ctx.restore();
      if (drewShadow) return;
    }

    ctx.save();
    ctx.fillStyle = SHADOW_COLOR;
    ctx.beginPath();
    ctx.ellipse(
      x + (isFlying ? 6 : 2),
      y + (isFlying ? 18 : rad * 0.55),
      rad * (isFlying ? 0.85 : 0.95),
      rad * 0.52,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.restore();
  }

  _drawUnit(ctx, u, viewerTeam, selectedUnitIds, uiState, now) {
    const x = u.x;
    const y = this._mapY(u.y, viewerTeam);
    const isFriendly = u.team === viewerTeam;
    const teamAccent = isFriendly ? '#38bdf8' : '#fb7185';
    let worldAngle = u.facing ?? u.angle;
    if (worldAngle == null) {
      if (Math.hypot(u.vx || 0, u.vy || 0) > 1) {
        worldAngle = Math.atan2(u.vy, u.vx);
      } else if (u.targetX != null && u.targetY != null && Math.hypot(u.targetX - u.x, u.targetY - u.y) > 4) {
        worldAngle = Math.atan2(u.targetY - u.y, u.targetX - u.x);
      } else {
        worldAngle = u.team === 0 ? -Math.PI / 2 : Math.PI / 2;
      }
    }
    const angle = this._smoothAngle(u.id, this._mapAngle(worldAngle, viewerTeam), this._frameDt);
    const lunge = this._getMeleeLunge(u, angle);
    const recoil = this._getMeleeRecoil(u, viewerTeam, false);

    ctx.save();
    ctx.translate(x + lunge.dx + recoil.dx, y + lunge.dy + recoil.dy);
    if (lunge.punch > 0.01) {
      ctx.rotate(angle);
      ctx.scale(1 + 0.13 * lunge.punch, 1 - 0.08 * lunge.punch);
      ctx.rotate(-angle);
    } else if (recoil.jolt > 0.01) {
      const s = 1 - (u.lastMeleeHitHeavy ? 0.09 : 0.06) * recoil.jolt;
      ctx.scale(s, 2 - s);
    }

    // Stimpack or Frenzy aura
    if (
      u.isStimpack ||
      u.stimmed ||
      (u.stimTimer && u.stimTimer > 0) ||
      (u.stimRemaining && u.stimRemaining > 0) ||
      u.isFrenzied ||
      (u.frenzyTimer && u.frenzyTimer > 0) ||
      (u.frenzyRemaining && u.frenzyRemaining > 0)
    ) {
      ctx.save();
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.7 + Math.sin(now * 16) * 0.25;
      ctx.beginPath();
      ctx.arc(0, 0, (u.radius || 10) + 4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (this._drawAnimatedCharacter(ctx, u, isFriendly, angle, now)) {
      ctx.restore();
      return;
    }

    switch (u.typeId) {
      case 'scv':
      case 'mule':
        this._spriteSCV(ctx, u, teamAccent, angle, now, u.typeId === 'mule' || !!u.isMule);
        break;
      case 'marine':
        this._spriteMarine(ctx, teamAccent, angle);
        break;
      case 'medic':
        this._spriteMedic(ctx, teamAccent, angle);
        break;
      case 'tank':
        this._spriteTank(ctx, u, teamAccent, angle);
        break;
      case 'wraith':
        this._spriteWraith(ctx, teamAccent, angle, now);
        break;
      case 'battlecruiser':
        this._spriteBattlecruiser(ctx, teamAccent, angle, now);
        break;
      case 'drone':
        this._spriteDrone(ctx, u, teamAccent, angle, now);
        break;
      case 'bugling':
        this._spriteBugling(ctx, teamAccent, angle, now);
        break;
      case 'roach':
        this._spriteRoach(ctx, u, teamAccent, angle, now);
        break;
      case 'hydralisk':
        this._spriteHydralisk(ctx, teamAccent, angle);
        break;
      case 'mutalisk':
        this._spriteMutalisk(ctx, u, teamAccent, angle, now);
        break;
      case 'ultralisk':
        this._spriteUltralisk(ctx, teamAccent, angle, now);
        break;
      case 'initiate':
        if (!this._drawLotusUnitSprite(ctx, u, isFriendly, angle, now)) {
          this._spriteInitiate(ctx, u, teamAccent, angle, now);
        }
        break;
      case 'acolyte':
        if (!this._drawLotusUnitSprite(ctx, u, isFriendly, angle, now)) {
          this._spriteAcolyte(ctx, teamAccent, angle, now);
        }
        break;
      case 'channeler':
        if (!this._drawLotusUnitSprite(ctx, u, isFriendly, angle, now)) {
          this._spriteChanneler(ctx, teamAccent, angle, now);
        }
        break;
      case 'sage':
        if (!this._drawLotusUnitSprite(ctx, u, isFriendly, angle, now)) {
          this._spriteSage(ctx, teamAccent, angle, now);
        }
        break;
      case 'skymonk':
        if (!this._drawLotusUnitSprite(ctx, u, isFriendly, angle, now)) {
          this._spriteSkyMonk(ctx, teamAccent, angle, now);
        }
        break;
      case 'avatar':
        if (!this._drawLotusUnitSprite(ctx, u, isFriendly, angle, now)) {
          this._spriteAvatar(ctx, teamAccent, angle, now);
        }
        break;
      default:
        ctx.fillStyle = teamAccent;
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, u.radius || 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        break;
    }

    ctx.restore();
  }

  // ---- VANGUARD UNIT SPRITES ----
  _spriteSCV(ctx, u, teamAccent, angle, now, isMule) {
    ctx.save();
    ctx.rotate(angle);
    if (isMule) {
      ctx.scale(1.18, 1.18);
    }

    // Claw arms
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(4, -7);
    ctx.lineTo(13, -5);
    ctx.lineTo(11, -2);
    ctx.moveTo(4, 7);
    ctx.lineTo(13, 5);
    ctx.lineTo(11, 2);
    ctx.stroke();

    // Chunky yellow SCV vs vibrant orange M.U.L.E. body
    ctx.fillStyle = isMule ? '#fb923c' : '#facc15';
    drawRoundedRectPath(ctx, -9, -8, 16, 16, 5);
    ctx.fill();
    ctx.stroke();

    // Cockpit visor
    ctx.fillStyle = isMule ? '#38bdf8' : teamAccent;
    ctx.beginPath();
    ctx.arc(1, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.stroke();
    if (isMule) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(2.5, -1.5, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Oversized glowing crystal/gas if carrying resource
    const carry = u.cargoAmount ?? u.carryAmount ?? u.carryingAmount ?? (u.carryingResource ? 8 : 0);
    if (carry > 0) {
      const carryKind = u.cargoKind || u.carryKind || u.carryingKind || 'mineral';
      ctx.fillStyle = carryKind === 'gas' ? '#84cc16' : carryKind === 'gold_mineral' ? '#fef08a' : '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(10, -5);
      ctx.lineTo(7, 0);
      ctx.lineTo(10, 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    if (isMule && Math.sin(now * 16) > 0) {
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(-11, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _spriteMarine(ctx, teamAccent, angle) {
    ctx.save();
    ctx.rotate(angle);

    // Chunky Gauss blaster
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    drawRoundedRectPath(ctx, 2, 2, 12, 5, 2);
    ctx.fill();
    ctx.stroke();

    // Armored shoulder pads + body
    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Bubble visor helmet
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(2, 0, 4.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Gloss dot
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(3.5, -1.5, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _spriteMedic(ctx, teamAccent, angle) {
    ctx.save();
    ctx.rotate(angle);

    // White & team armor
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Shoulder trim
    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(-3, -6, 3.5, 0, Math.PI * 2);
    ctx.arc(-3, 6, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Visor
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath();
    ctx.arc(2.5, 0, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();

    // Upright bright red cross badge on top!
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(-1.5, -4, 3, 8);
    ctx.fillRect(-4, -1.5, 8, 3);
  }

  _spriteTank(ctx, u, teamAccent, angle) {
    const sieged = !!u.isSieged;
    ctx.save();
    ctx.rotate(angle);

    // Popped-out oversized stabilizer legs in Siege Mode!
    if (sieged) {
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      for (const [lx, ly] of [
        [-14, -14],
        [10, -14],
        [-14, 14],
        [10, 14],
      ]) {
        drawRoundedRectPath(ctx, lx, ly - 2.5, 7, 5, 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    // Treads
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    drawRoundedRectPath(ctx, -12, -11, 24, 6, 2);
    ctx.fill();
    ctx.stroke();
    drawRoundedRectPath(ctx, -12, 5, 24, 6, 2);
    ctx.fill();
    ctx.stroke();

    // Tank hull
    ctx.fillStyle = teamAccent;
    drawRoundedRectPath(ctx, -10, -8, 20, 16, 4);
    ctx.fill();
    ctx.stroke();

    // Cannon barrel (huge in Siege Mode!)
    ctx.fillStyle = sieged ? '#facc15' : '#94a3b8';
    const barrelLen = sieged ? 21 : 14;
    const barrelW = sieged ? 6 : 4;
    drawRoundedRectPath(ctx, 2, -barrelW / 2, barrelLen, barrelW, 2);
    ctx.fill();
    ctx.stroke();

    // Turret cap
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(0, 0, sieged ? 7.5 : 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  _spriteWraith(ctx, teamAccent, angle, now) {
    ctx.save();
    ctx.rotate(angle);

    // Jet flame
    ctx.fillStyle = Math.sin(now * 24) > 0 ? '#facc15' : '#f97316';
    ctx.beginPath();
    ctx.moveTo(-10, -3);
    ctx.lineTo(-17, 0);
    ctx.lineTo(-10, 3);
    ctx.closePath();
    ctx.fill();

    // Forward-swept wings
    ctx.fillStyle = teamAccent;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-2, -13);
    ctx.lineTo(-10, -11);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-10, 11);
    ctx.lineTo(-2, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Cockpit bubble
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.ellipse(3, 0, 5, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.restore();
  }

  _spriteBattlecruiser(ctx, teamAccent, angle, now) {
    ctx.save();
    ctx.rotate(angle);

    // Twin engine plumes
    ctx.fillStyle = Math.sin(now * 20) > 0 ? '#38bdf8' : '#fef08a';
    ctx.beginPath();
    ctx.ellipse(-18, -7, 6, 3, 0, 0, Math.PI * 2);
    ctx.ellipse(-18, 7, 6, 3, 0, 0, Math.PI * 2);
    ctx.fill();

    // Hammerhead cruiser body
    ctx.fillStyle = '#94a3b8';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(19, -8);
    ctx.lineTo(19, 8);
    ctx.lineTo(9, 12);
    ctx.lineTo(4, 7);
    ctx.lineTo(-16, 11);
    ctx.lineTo(-16, -11);
    ctx.lineTo(4, -7);
    ctx.lineTo(9, -12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Team armor plates
    ctx.fillStyle = teamAccent;
    drawRoundedRectPath(ctx, -10, -5, 18, 10, 3);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.stroke();

    // Glowing Yamato reactor nose
    ctx.fillStyle = '#22d3ee';
    ctx.beginPath();
    ctx.arc(13, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  // ---- SWARM UNIT SPRITES ----
  _spriteDrone(ctx, u, teamAccent, angle, now) {
    ctx.save();
    ctx.rotate(angle);

    const sway = Math.sin(now * 9 + idSeed(u.id)) * 1.6;

    // Winding sinuous creeping vine stem (bark + lush green intertwined)
    ctx.lineCap = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5.4;
    ctx.beginPath();
    ctx.moveTo(-12, sway * 0.4);
    ctx.bezierCurveTo(-5, -4 + sway, 2, 4 - sway, 9, 0);
    ctx.stroke();

    ctx.strokeStyle = '#1f6e3f';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-12, sway * 0.4);
    ctx.bezierCurveTo(-5, -4 + sway, 2, 4 - sway, 9, 0);
    ctx.stroke();

    // Curling side tendrils & reaching front shoots
    ctx.strokeStyle = '#3ca355';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-1, -2);
    ctx.quadraticCurveTo(-5, -10 + sway, -9, -8);
    ctx.moveTo(-2, 2);
    ctx.quadraticCurveTo(-6, 10 - sway, -10, 8);
    ctx.moveTo(5, -1);
    ctx.quadraticCurveTo(9, -5, 11, -2);
    ctx.moveTo(5, 1);
    ctx.quadraticCurveTo(9, 5, 11, 2);
    ctx.stroke();

    // Alternating ivy leaves along the vine
    ctx.fillStyle = '#22c55e';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    for (const [lx, ly, rot] of [[2, -5.5, -0.7], [2, 5.5, 0.7], [-5.5, -5.5, -2.1], [-5.5, 5.5, 2.1]]) {
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.6, 2.0, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Prominent glowing team-colored vine blossoms
    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(0, 0, 3.8, 0, Math.PI * 2);
    ctx.arc(-5, -7, 2.2, 0, Math.PI * 2);
    ctx.arc(-5, 7, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Carried resource wrapped in front tendrils
    const carry = u.cargoAmount ?? u.carryAmount ?? u.carryingAmount ?? (u.carryingResource ? 8 : 0);
    if (carry > 0) {
      const carryKind = u.cargoKind || u.carryKind || u.carryingKind || 'mineral';
      ctx.fillStyle = carryKind === 'gas' ? '#4ade80' : carryKind === 'gold_mineral' ? '#fef08a' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(11, 0, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  _spriteBugling(ctx, teamAccent, angle, now) {
    ctx.save();
    ctx.rotate(angle);

    // Thorn fangs & claws
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    const chomp = Math.sin(now * 16) * 1.3;
    ctx.beginPath();
    ctx.moveTo(4, -5);
    ctx.lineTo(11, -4 + chomp);
    ctx.moveTo(4, 5);
    ctx.lineTo(11, 4 - chomp);
    ctx.stroke();

    // Sleek mossy wolf-hound body
    ctx.fillStyle = '#445247';
    ctx.beginPath();
    ctx.ellipse(0, 0, 8.2, 6.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Prominent team-colored glowing dorsal mane
    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.moveTo(-6, 0);
    ctx.lineTo(2, -5.2);
    ctx.lineTo(2, 5.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Glowing amber hound eyes
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(4.2, -2.6, 2.0, 0, Math.PI * 2);
    ctx.arc(4.2, 2.6, 2.0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _spriteRoach(ctx, u, teamAccent, angle, now) {
    if (u.isBurrowed) {
      // Burrowed mossy root mound with team mushroom buds + healing spore rings
      ctx.fillStyle = '#523b31';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, 2, 12, 8.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = teamAccent;
      ctx.beginPath();
      ctx.arc(-3.5, 0, 3.6, 0, Math.PI * 2);
      ctx.arc(3.5, 1, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = '#a3e635';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 12 + Math.sin(now * 8) * 2, 0, Math.PI * 2);
      ctx.stroke();
      return;
    }

    ctx.save();
    ctx.rotate(angle);

    // Wide armored turtle boar hull
    ctx.fillStyle = '#523b31';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.ellipse(0, 0, 12, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Large team-colored mushroom-cap armor shell
    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.ellipse(-2, 0, 7.6, 7.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.stroke();

    // Ivory boar tusks & glowing venom cheeks
    ctx.fillStyle = '#f5e9c9';
    ctx.beginPath();
    ctx.moveTo(8, -5);
    ctx.lineTo(14, -7);
    ctx.lineTo(10, -2);
    ctx.closePath();
    ctx.moveTo(8, 5);
    ctx.lineTo(14, 7);
    ctx.lineTo(10, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#a3e635';
    ctx.beginPath();
    ctx.arc(7, -3.5, 2.2, 0, Math.PI * 2);
    ctx.arc(7, 3.5, 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _spriteHydralisk(ctx, teamAccent, angle) {
    ctx.save();
    ctx.rotate(angle);

    // Wide flared team-colored petal cobra hood
    ctx.fillStyle = teamAccent;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.ellipse(-1, 0, 10.5, 9.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Mossy viper body core
    ctx.fillStyle = '#1f6e3f';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 7.5, 5.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Barbed vine forelimbs
    ctx.fillStyle = '#3ca355';
    ctx.beginPath();
    ctx.moveTo(4, -7);
    ctx.lineTo(13, -5);
    ctx.lineTo(7, -2);
    ctx.closePath();
    ctx.moveTo(4, 7);
    ctx.lineTo(13, 5);
    ctx.lineTo(7, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Amber viper eyes
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(5, -2.5, 2, 0, Math.PI * 2);
    ctx.arc(5, 2.5, 2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _spriteMutalisk(ctx, u, teamAccent, angle, now) {
    ctx.save();
    ctx.rotate(angle);

    const flap = Math.sin(now * 16 + idSeed(u.id)) * 5;

    // Enormous glowing team-colored bioluminescent leaf-bat wings
    ctx.fillStyle = teamAccent;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(2, -3);
    ctx.quadraticCurveTo(-4, -18 + flap, -14, -12 + flap);
    ctx.lineTo(-6, -2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(2, 3);
    ctx.quadraticCurveTo(-4, 18 - flap, -14, 12 - flap);
    ctx.lineTo(-6, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Furred dark bat body & glowing amber belly
    ctx.fillStyle = '#362724';
    ctx.beginPath();
    ctx.ellipse(2, 0, 8, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _spriteUltralisk(ctx, teamAccent, angle, now) {
    ctx.save();
    ctx.rotate(angle);

    // Colossal curved ivory-bark cleaver tusks/antlers
    ctx.fillStyle = '#f5e9c9';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    const chop = Math.sin(now * 8) * 1.5;

    ctx.beginPath();
    ctx.moveTo(6, -10);
    ctx.quadraticCurveTo(22, -18 + chop, 21, -5 + chop);
    ctx.lineTo(10, -5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(6, 10);
    ctx.quadraticCurveTo(22, 18 - chop, 21, 5 - chop);
    ctx.lineTo(10, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Massive mossy bark hull
    ctx.fillStyle = '#523b31';
    ctx.lineWidth = 3.2;
    drawRoundedRectPath(ctx, -16, -14, 28, 28, 11);
    ctx.fill();
    ctx.stroke();

    // Huge team-colored bioluminescent fungal-bloom dorsal crest & shoulders
    ctx.fillStyle = teamAccent;
    ctx.lineWidth = 2;
    drawRoundedRectPath(ctx, -12, -10, 18, 20, 8);
    ctx.fill();
    ctx.stroke();

    // Glowing amber heart lantern & fierce eyes
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(-2, 0, 3.8, 0, Math.PI * 2);
    ctx.arc(9, -4, 2.5, 0, Math.PI * 2);
    ctx.arc(9, 4, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  // ---- ANIMATED CHARACTER BUNDLES (GEMINI FLOW RIGS -> BAKED ATLAS) ----
  _drawAnimatedCharacter(ctx, u, isFriendly, angle, now) {
    return this._charBundles.drawUnit(ctx, u, isFriendly, angle, now, this._frameDt);
  }

  // ---- OVERLAYS: SELECTION, HP, SQUADS, HEAL BEAMS, PROJECTILES, VFX ----
  // ---- LOTUS COVENANT UNIT SPRITES ----
  _drawLotusUnitSprite(ctx, u, isFriendly, angle, now) {
    const entry = this._getLoadedLotusSprite(u);
    if (!entry) return false;
    const { img, meta } = entry;
    const seed = idSeed(u.id);
    const rad = u.radius || 10;

    // Subtle enemy ring so Ally vs Enemy Lotus units stay unmistakably readable
    if (!isFriendly) {
      ctx.save();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, rad + 1.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }

    const dw = meta.w * meta.scale;
    const dh = meta.h * meta.scale;
    const dx = -meta.anchorX * meta.scale;
    const dy = -meta.anchorY * meta.scale;
    const bobY = meta.bob ? Math.sin(now * 3.8 + seed) * 1.4 : 0;

    ctx.save();
    if (bobY) ctx.translate(0, bobY);
    // Extracted Lotus sprites are drawn facing down (+PI/2) in image space
    ctx.rotate(angle - Math.PI / 2);
    if (!meta.bob) {
      const breathe = 1 + Math.sin(now * 3.2 + seed) * 0.025;
      ctx.scale(breathe, 2 - breathe);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
    return true;
  }

  _spriteInitiate(ctx, u, teamAccent, angle, now) {
    ctx.save();
    ctx.rotate(angle);
    ctx.fillStyle = '#ff2e93';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Peach-ivory monk head
    ctx.fillStyle = '#f5cba7';
    ctx.beginPath();
    ctx.arc(1.5, 0, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Floating chi orb in front
    ctx.fillStyle = u.cargoAmount > 0 ? '#facc15' : teamAccent;
    ctx.beginPath();
    ctx.arc(9, Math.sin(now * 8) * 1.5, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _spriteAcolyte(ctx, teamAccent, angle, now) {
    ctx.save();
    ctx.rotate(angle);
    // Magenta robe shoulders
    ctx.fillStyle = '#ff2e93';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(-1, 0, 8, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Glowing chi fists
    const punch = Math.sin(now * 10) * 1.5;
    ctx.fillStyle = '#f9a8d4';
    ctx.beginPath();
    ctx.arc(7 + punch, -6, 3.4, 0, Math.PI * 2);
    ctx.arc(7 - punch, 6, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Peach-ivory monk head + headband
    ctx.fillStyle = '#f5cba7';
    ctx.beginPath();
    ctx.arc(1, 0, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = teamAccent;
    ctx.fillRect(-1, -5, 2.5, 10);
    ctx.restore();
  }

  _spriteChanneler(ctx, teamAccent, angle, now) {
    ctx.save();
    ctx.rotate(angle);
    ctx.fillStyle = '#ec4899';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-7, -8);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Peach-ivory head
    ctx.fillStyle = '#f5cba7';
    ctx.beginPath();
    ctx.arc(0, 0, 5.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Orbiting energy orb
    const ox = 8 + Math.cos(now * 7) * 2;
    const oy = Math.sin(now * 7) * 5;
    ctx.fillStyle = '#ff2e93';
    ctx.beginPath();
    ctx.arc(ox, oy, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _spriteSage(ctx, teamAccent, angle, now) {
    ctx.save();
    ctx.rotate(angle);
    // Floating chi aura ring
    ctx.strokeStyle = '#ff2e93';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 12 + Math.sin(now * 6) * 1.2, 0, Math.PI * 2);
    ctx.stroke();

    // Robes
    ctx.fillStyle = '#ff2e93';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Peach-ivory head & team crown
    ctx.fillStyle = '#f5cba7';
    ctx.beginPath();
    ctx.arc(1.5, 0, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(3.5, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _spriteSkyMonk(ctx, teamAccent, angle, now) {
    ctx.save();
    ctx.rotate(angle);
    const flap = Math.sin(now * 12) * 3;
    // Sweeping Hot Magenta energy wings
    ctx.fillStyle = '#ff2e93';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(4, 0);
    ctx.lineTo(-9, -13 - flap);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-9, 13 + flap);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Peach-ivory levitating monk core
    ctx.fillStyle = '#f5cba7';
    ctx.beginPath();
    ctx.arc(2, 0, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(4, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _spriteAvatar(ctx, teamAccent, angle, now) {
    ctx.save();
    ctx.rotate(angle);
    // Spinning outer lotus energy halo
    ctx.save();
    ctx.rotate(now * 2.2);
    ctx.fillStyle = 'rgba(255, 46, 147, 0.35)';
    ctx.strokeStyle = '#ff2e93';
    ctx.lineWidth = 2.2;
    drawStarPolygonPath(ctx, 0, 0, 20, 12, 6, 0);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Colossal radiant body
    ctx.fillStyle = '#ff2e93';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    drawStarPolygonPath(ctx, 0, 0, 15, 9, 4, Math.PI / 4);
    ctx.fill();
    ctx.stroke();

    // Peach-ivory celestial head & glowing third eye
    ctx.fillStyle = '#f5cba7';
    ctx.beginPath();
    ctx.arc(2, 0, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(4.5, 0, 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = teamAccent;
    ctx.beginPath();
    ctx.arc(4.5, 0, 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawUnitOverlays(ctx, units, viewerTeam, selectedUnitIds, uiState) {
    const squadASet = this._toIdSet(uiState?.squads?.A);
    const squadBSet = this._toIdSet(uiState?.squads?.B);

    for (const u of units) {
      const x = u.x;
      const y = this._mapY(u.y, viewerTeam);
      const rad = u.radius || 10;
      const isFriendly = u.team === viewerTeam;
      const isSelected = selectedUnitIds.has(u.id);

      if (isSelected) {
        ctx.save();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, y, rad + 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const maxHp = u.maxHp || 65;
      const maxShield = u.maxShield || 0;
      if (isSelected || u.hp < maxHp || (maxShield > 0 && (u.shield || 0) < maxShield)) {
        const barW = Math.max(18, rad * 2);
        this._drawHealthBar(
          ctx,
          x,
          y - rad - 7,
          barW,
          u.hp,
          maxHp,
          isFriendly ? '#22c55e' : '#ef4444'
        );
        if (maxShield > 0) {
          this._drawHealthBar(ctx, x, y - rad - 12, barW, u.shield || 0, maxShield, '#ff2e93');
        }
      }

      const squadLabel = u.squad || (squadASet.has(u.id) ? 'A' : squadBSet.has(u.id) ? 'B' : null);
      if (isFriendly && squadLabel) {
        ctx.save();
        ctx.fillStyle = squadLabel === 'A' ? '#38bdf8' : '#f472b6';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(x + rad + 2, y - rad, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = INK;
        ctx.font = `700 8px ${FONT_FAMILY}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(squadLabel, x + rad + 2, y - rad + 0.5);
        ctx.restore();
      }
    }
  }

  _drawHealthBar(ctx, cx, y, width, hp, maxHp, fillColor) {
    const ratio = clamp((hp || 0) / Math.max(1, maxHp), 0, 1);
    const x = cx - width / 2;
    ctx.save();
    ctx.fillStyle = INK;
    ctx.fillRect(x - 1, y - 1, width + 2, 5);
    ctx.fillStyle = '#334155';
    ctx.fillRect(x, y, width, 3);
    ctx.fillStyle = fillColor;
    ctx.fillRect(x, y, width * ratio, 3);
    ctx.restore();
  }

  _drawProgressBar(ctx, cx, y, width, progress, fillColor) {
    const x = cx - width / 2;
    ctx.save();
    ctx.fillStyle = INK;
    ctx.fillRect(x - 1, y - 1, width + 2, 5);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x, y, width, 3);
    ctx.fillStyle = fillColor;
    ctx.fillRect(x, y, width * clamp(progress, 0, 1), 3);
    ctx.restore();
  }

  _drawMedicBeams(ctx, units, allEntities, viewerTeam, now) {
    let hasHealingMedic = false;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.typeId === 'medic' && (u.healTargetId ?? u.healingTargetId) != null) {
        hasHealingMedic = true;
        break;
      }
    }
    if (!hasHealingMedic) return;

    const byId = new Map();
    for (let i = 0; i < allEntities.length; i++) {
      byId.set(allEntities[i].id, allEntities[i]);
    }
    for (const u of units) {
      if (u.typeId !== 'medic') continue;
      const targetId = u.healTargetId ?? u.healingTargetId;
      if (targetId == null) continue;
      const target = byId.get(targetId);
      if (!target) continue;

      const x1 = u.x;
      const y1 = this._mapY(u.y, viewerTeam);
      const x2 = target.x;
      const y2 = this._mapY(target.y, viewerTeam);

      ctx.save();
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 4 + Math.sin(now * 20) * 1;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = '#dcfce7';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Little + heal pulse at target
      ctx.fillStyle = '#4ade80';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.fillRect(x2 - 2, y2 - 12 - Math.abs(Math.sin(now * 6)) * 4, 4, 10);
      ctx.fillRect(x2 - 5, y2 - 9 - Math.abs(Math.sin(now * 6)) * 4, 10, 4);
      ctx.restore();
    }
  }

  _drawProjectiles(ctx, projectiles, viewerTeam, now) {
    if (!projectiles?.length) return;
    for (const p of projectiles) {
      const px = p.x;
      const py = this._mapY(p.y, viewerTeam);
      const tx = p.targetX ?? p.x;
      const ty = this._mapY(p.targetY ?? p.y, viewerTeam);
      const sx = p.startX ?? p.x;
      const sy = this._mapY(p.startY ?? p.y, viewerTeam);
      const ang = Math.atan2(ty - sy, tx - sx);
      const kind = p.projectileType || p.kind || p.type || 'laser';

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);

      if (kind === 'laser' || kind === 'pulse') {
        ctx.strokeStyle = INK;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(-7, 0);
        ctx.lineTo(7, 0);
        ctx.stroke();
        ctx.strokeStyle = p.team === 0 ? '#38bdf8' : '#fb7185';
        ctx.lineWidth = 3;
        ctx.stroke();
      } else if (kind === 'missile') {
        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        drawRoundedRectPath(ctx, -6, -2.5, 12, 5, 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(2, -2, 4, 4);
      } else if (kind === 'artillery' || kind === 'shell') {
        ctx.fillStyle = kind === 'artillery' ? '#f97316' : '#facc15';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, kind === 'artillery' ? 5.5 : 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (kind === 'glaive' || kind === 'glaive_bounce') {
        // Spinning bioluminescent razor leaf-glaive
        ctx.rotate(now * 20);
        ctx.fillStyle = p.team === viewerTeam ? '#38bdf8' : '#fb7185';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        drawStarPolygonPath(ctx, 0, 0, 7.2, 2.6, 3, 0);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.arc(0, 0, 2.3, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'acid') {
        // Glowing amber-lime bio-venom glob
        ctx.fillStyle = '#a3e635';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 4.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(-1, -1, 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'spine') {
        // Sharp glowing venom-amber thorn quill
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4.2;
        ctx.beginPath();
        ctx.moveTo(-6.5, 0);
        ctx.lineTo(6.5, 0);
        ctx.stroke();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.fillStyle = p.team === viewerTeam ? '#38bdf8' : '#fb7185';
        ctx.beginPath();
        ctx.arc(5, 0, 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'chi_orb') {
        ctx.fillStyle = '#ff2e93';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f5cba7';
        ctx.beginPath();
        ctx.arc(0, 0, 2, 0, Math.PI * 2);
        ctx.fill();
      } else if (kind === 'chi_wave') {
        ctx.strokeStyle = INK;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(0, 0, 8, -0.9, 0.9);
        ctx.stroke();
        ctx.strokeStyle = '#ff2e93';
        ctx.lineWidth = 3.5;
        ctx.stroke();
      } else if (kind === 'astral_beam') {
        ctx.strokeStyle = INK;
        ctx.lineWidth = 6.5;
        ctx.beginPath();
        ctx.moveTo(-10, 0);
        ctx.lineTo(10, 0);
        ctx.stroke();
        ctx.strokeStyle = '#ff2e93';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.strokeStyle = '#fde68a';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color || '#22d3ee';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      ctx.restore();
    }
  }

  _drawVisionZones(ctx, visionZones, viewerTeam, now) {
    if (!visionZones?.length) return;
    for (const vz of visionZones) {
      if (vz.team !== viewerTeam) continue;
      const x = vz.x;
      const y = this._mapY(vz.y, viewerTeam);
      const r = vz.radius || 130;
      const kind = vz.kind || vz.type || 'scanner_sweep';

      ctx.save();
      if (kind === 'watcher_spore') {
        // Bioluminescent Spore Owl vision ring
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Hovering bioluminescent Spore Owl!
        const bob = Math.sin(now * 4.5) * 3.5;
        const flap = Math.sin(now * 10) * 3.5;
        const oy = y + bob;

        // Glowing cyan owl wings
        ctx.fillStyle = '#38bdf8';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(x - 6, oy);
        ctx.quadraticCurveTo(x - 18, oy - 7 + flap, x - 20, oy + 4 + flap);
        ctx.lineTo(x - 8, oy + 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(x + 6, oy);
        ctx.quadraticCurveTo(x + 18, oy - 7 + flap, x + 20, oy + 4 + flap);
        ctx.lineTo(x + 8, oy + 5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Mossy bark owl body + tufted leafy ears
        ctx.fillStyle = '#1f6e3f';
        ctx.beginPath();
        ctx.ellipse(x, oy + 1, 9.5, 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#523b31';
        ctx.beginPath();
        ctx.moveTo(x - 7, oy - 6);
        ctx.lineTo(x - 10, oy - 13);
        ctx.lineTo(x - 3, oy - 9);
        ctx.closePath();
        ctx.moveTo(x + 7, oy - 6);
        ctx.lineTo(x + 10, oy - 13);
        ctx.lineTo(x + 3, oy - 9);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Big glowing golden-amber owl eyes & beak
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(x - 3.6, oy - 2, 3.2, 0, Math.PI * 2);
        ctx.arc(x + 3.6, oy - 2, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.fillStyle = INK;
        ctx.beginPath();
        ctx.arc(x - 3.6, oy - 2, 1.3, 0, Math.PI * 2);
        ctx.arc(x + 3.6, oy - 2, 1.3, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.moveTo(x - 2, oy + 1.5);
        ctx.lineTo(x + 2, oy + 1.5);
        ctx.lineTo(x, oy + 4.8);
        ctx.closePath();
        ctx.fill();
      } else if (kind === 'third_eye') {
        ctx.strokeStyle = '#ff2e93';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([8, 5]);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        const bob = Math.sin(now * 4) * 3;
        ctx.fillStyle = '#f5cba7';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.ellipse(x, y + bob, 13, 8, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ff2e93';
        ctx.beginPath();
        ctx.arc(x, y + bob, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Radar Scanner Sweep reticle
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([10, 6]);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);

        // Sweeping beam wedge
        const ang = now * 3.5;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, r, ang, ang + 0.8);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _drawFiringReveals(ctx, firingReveals, viewerTeam) {
    if (!Array.isArray(firingReveals) || firingReveals.length === 0) return;
    for (const fr of firingReveals) {
      if (!fr || fr.team !== viewerTeam || !(fr.remaining > 0)) continue;
      if (!Number.isFinite(fr.x) || !Number.isFinite(fr.y)) continue;
      const dur = Math.max(0.1, Number(fr.duration) || 1.5);
      const frac = clamp(fr.remaining / dur, 0, 1);
      const x = fr.x;
      const y = this._mapY(fr.y, viewerTeam);
      const baseR = Math.max(12, Number(fr.radius) || 48);
      const r = baseR * (0.82 + 0.18 * (1 - frac));

      ctx.save();
      ctx.globalAlpha = 0.5 * frac;
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawEffects(ctx, effects, viewerTeam, now) {
    if (!effects?.length) return;
    const pulseColors = {
      scanner_sweep: '#38bdf8',
      mule_drop: '#38bdf8',
      watcher_spore: '#38bdf8',
      swarm_frenzy: '#facc15',
      frenzy_roar: '#a3e635',
      frenzy: '#facc15',
      stimpack: '#22c55e',
      siege_toggle: '#facc15',
      burrow: '#22c55e',
      third_eye: '#ff2e93',
      chrono_meditation: '#f5cba7',
      chi_blink: '#ff2e93',
      warp_in: '#ff2e93',
    };

    for (const fx of effects) {
      const x = fx.x;
      const y = this._mapY(fx.y, viewerTeam);
      const dur = fx.duration || fx.maxDuration;
      const prog = clamp(
        fx.progress ?? (dur ? 1 - (fx.remaining ?? 0) / dur : 0.4),
        0,
        1
      );
      const kind = fx.kind || fx.type || 'hit';

      ctx.save();
      ctx.globalAlpha = 1 - prog;

      if (kind === 'melee_slash') {
        this._drawMeleeSlashEffect(ctx, fx, x, y, viewerTeam, prog);
      } else if (kind === 'heal_beam' && fx.targetX != null) {
        const tx = fx.targetX;
        const ty = this._mapY(fx.targetY, viewerTeam);
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(tx, ty);
        ctx.stroke();
      } else if (kind === 'yamato' || kind === 'yamato_blast' || kind === 'explosion' || kind === 'splash') {
        const radius = (fx.radius || 28) * (0.45 + prog * 0.75);
        ctx.fillStyle = kind === 'yamato' || kind === 'yamato_blast' ? '#38bdf8' : '#facc15';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2.8;
        drawStarPolygonPath(ctx, x, y, radius, radius * 0.52, 9, prog * 0.8);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        drawStarPolygonPath(ctx, x, y, radius * 0.5, radius * 0.25, 7, -prog);
        ctx.fill();
      } else if (kind === 'astral_storm') {
        const radius = fx.radius || 48;
        ctx.globalAlpha = 0.85 * (1 - prog * 0.35);
        ctx.fillStyle = 'rgba(255, 46, 147, 0.22)';
        ctx.strokeStyle = '#ff2e93';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.strokeStyle = '#f5cba7';
        ctx.lineWidth = 2.2;
        drawStarPolygonPath(ctx, x, y, radius * 0.78, radius * 0.42, 6, now * 5);
        ctx.stroke();
      } else if (kind === 'warp_in') {
        const radius = (fx.radius || 28) * (0.4 + prog * 0.85);
        const beamW = Math.max(4, 18 * (1 - prog * 0.7));
        const beamH = 52 * (1 - prog * 0.4);

        ctx.fillStyle = 'rgba(255, 46, 147, 0.45)';
        ctx.fillRect(x - beamW * 0.5, y - beamH, beamW, beamH);
        ctx.fillStyle = 'rgba(253, 230, 138, 0.75)';
        ctx.fillRect(x - beamW * 0.22, y - beamH * 0.9, beamW * 0.44, beamH * 0.9);

        ctx.strokeStyle = INK;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#ff2e93';
        ctx.lineWidth = 3;
        ctx.stroke();

        ctx.strokeStyle = '#f5cba7';
        ctx.lineWidth = 2;
        drawStarPolygonPath(ctx, x, y, radius * 0.65, radius * 0.3, 6, prog * 4);
        ctx.stroke();
      } else if (kind === 'ring' || pulseColors[kind]) {
        const ringColor = fx.color || pulseColors[kind] || '#a3e635';
        const r = (fx.radius || 26) * (0.35 + prog * 0.65);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 3;
        ctx.stroke();
      } else {
        // Comic starburst hit flash
        const baseR = Math.min(fx.radius || 14, 28);
        const r = baseR * (0.65 + prog * 0.55);
        ctx.fillStyle = fx.color || (Math.floor(now * 20) % 2 === 0 ? '#fef08a' : '#fb923c');
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        drawStarPolygonPath(ctx, x, y, r, r * 0.45, 7, x * 0.1);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawMeleeSlashEffect(ctx, fx, x, y, viewerTeam, prog) {
    const style = fx.style || 'melee';
    const ang = this._mapAngle(fx.angle ?? 0, viewerTeam);
    const flip = (fx.flip || 1) * (viewerTeam === 1 ? -1 : 1);
    const sweep = clamp(prog / 0.42, 0, 1);
    const fade = prog < 0.35 ? 1 : clamp(1 - (prog - 0.35) / 0.65, 0, 1);
    const isFriendly = fx.team === viewerTeam;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.scale(1, flip);
    ctx.globalAlpha = fade;

    if (style === 'cleave') {
      // Bramble Behemoth heavy wide tusk-cleave + ground shockwave + flying clods
      const r = Math.min(44, Math.max(24, (fx.radius || 40) * 0.88));
      const arcStart = -1.25;
      const arcEnd = arcStart + 2.5 * sweep;
      const trailStart = Math.max(arcStart, arcEnd - 2.05 * (1 - prog * 0.45));

      // Ground dust/impact shockwave arc
      ctx.save();
      ctx.globalAlpha = fade * 0.65;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 6 * (1 - prog * 0.5);
      ctx.beginPath();
      ctx.arc(-6, 0, r * (0.72 + prog * 0.36), -1.05, 1.05);
      ctx.stroke();
      ctx.strokeStyle = '#a3e635';
      ctx.lineWidth = 3 * (1 - prog * 0.5);
      ctx.stroke();
      ctx.restore();

      // Main sweeping cleave blade crescent
      const outerR = r * (0.86 + prog * 0.16);
      const innerR = outerR - (10.5 * (1 - prog * 0.55));
      ctx.beginPath();
      ctx.arc(-8, 0, outerR, trailStart, arcEnd, false);
      ctx.arc(-8, 0, Math.max(4, innerR), arcEnd, trailStart, true);
      ctx.closePath();
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.fill();
      ctx.stroke();

      // Bright white razor leading edge
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.8 * (1 - prog * 0.6);
      ctx.beginPath();
      ctx.arc(-8, 0, outerR - 1.5, Math.max(trailStart, arcEnd - 1.1), arcEnd, false);
      ctx.stroke();

      // Impact flash at contact center
      if (prog < 0.38) {
        const fScale = 1 - prog / 0.38;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.8;
        drawStarPolygonPath(ctx, 2, 0, 12 * fScale, 4.5 * fScale, 6, prog * 2);
        ctx.fill();
        ctx.stroke();
      }

      // 4 directional earth/thorn splinters bursting outward
      for (let i = 0; i < 4; i++) {
        const spread = -0.85 + i * 0.56;
        const dist = 6 + prog * (22 + (i % 2) * 8);
        const sx = Math.cos(spread) * dist;
        const sy = Math.sin(spread) * dist;
        const sz = Math.max(1.4, (3.4 - (i % 2) * 0.8) * (1 - prog * 0.7));
        ctx.fillStyle = i % 2 === 0 ? '#fef08a' : '#84cc16';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(sx, sy, sz, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    } else if (style === 'chi_strike') {
      // Lotus Acolyte crisp martial palm/chi impact arc + kinetic shock crescent + speed lines
      const chiCore = isFriendly ? '#38bdf8' : '#fb7185';
      const r = Math.min(24, Math.max(15, fx.radius || 17));
      const arcStart = -1.05;
      const arcEnd = arcStart + 2.1 * sweep;
      const trailStart = Math.max(arcStart, arcEnd - 1.65 * (1 - prog * 0.45));

      // Tight martial strike crescent
      const outerR = r * (0.82 + prog * 0.22);
      const innerR = outerR - 6.5 * (1 - prog * 0.55);
      ctx.beginPath();
      ctx.arc(-5, 0, outerR, trailStart, arcEnd, false);
      ctx.arc(-5, 0, Math.max(3, innerR), arcEnd, trailStart, true);
      ctx.closePath();
      ctx.fillStyle = '#fde68a';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.fill();
      ctx.stroke();

      // Forward kinetic chi shock-crescent pushing through the target
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4.6 * (1 - prog * 0.55);
      ctx.beginPath();
      ctx.arc(2 + prog * 5, 0, 7 + prog * 10, -0.95, 0.95);
      ctx.stroke();
      ctx.strokeStyle = chiCore;
      ctx.lineWidth = 2.4 * (1 - prog * 0.55);
      ctx.stroke();

      // Sharp comic impact flash + radial punch lines
      if (prog < 0.42) {
        const f = 1 - prog / 0.42;
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.6;
        drawStarPolygonPath(ctx, 1, 0, 9.5 * f, 3.4 * f, 5, 0.3);
        ctx.fill();
        ctx.stroke();
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8 * (1 - prog * 0.7);
      for (let i = -1; i <= 1; i++) {
        const la = i * 0.48;
        const r0 = 5 + prog * 6;
        const r1 = 10 + prog * 12;
        ctx.beginPath();
        ctx.moveTo(Math.cos(la) * r0, Math.sin(la) * r0);
        ctx.lineTo(Math.cos(la) * r1, Math.sin(la) * r1);
        ctx.stroke();
      }
    } else {
      // Thorn-Hound ferocious 3-claw rake across the contact point + impact sparks
      const r = Math.min(22, Math.max(14, fx.radius || 16));
      const arcStart = -1.0;
      const arcEnd = arcStart + 2.0 * sweep;
      const trailStart = Math.max(arcStart, arcEnd - 1.55 * (1 - prog * 0.45));

      const clawOffsets = [-4.2, 0, 4.2];
      for (let i = 0; i < clawOffsets.length; i++) {
        const oy = clawOffsets[i];
        const cr = r * (i === 1 ? 0.96 : 0.80);
        const w = (i === 1 ? 3.8 : 2.6) * (1 - prog * 0.55);

        ctx.strokeStyle = INK;
        ctx.lineWidth = w + 2.4;
        ctx.beginPath();
        ctx.arc(-6, oy, cr, trailStart, arcEnd, false);
        ctx.stroke();

        ctx.strokeStyle = i === 1 ? '#fef08a' : '#a3e635';
        ctx.lineWidth = w;
        ctx.stroke();

        if (i === 1) {
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = Math.max(1, w * 0.45);
          ctx.beginPath();
          ctx.arc(-6, oy, cr, Math.max(trailStart, arcEnd - 0.9), arcEnd, false);
          ctx.stroke();
        }
      }

      // Snappy white contact spark + 3 directional claw splinters
      if (prog < 0.35) {
        const f = 1 - prog / 0.35;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(2, 0, 4.2 * f, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = -1; i <= 1; i++) {
        const sa = i * 0.52;
        const dist = 4 + prog * 13;
        ctx.fillStyle = i === 0 ? '#ffffff' : '#fef08a';
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(Math.cos(sa) * dist, Math.sin(sa) * dist, Math.max(1, 2.2 * (1 - prog * 0.7)), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  _drawTapMarkers(ctx, externalMarkers, viewerTeam, now) {
    this._localTapMarkers = this._localTapMarkers.filter((m) => now - m.createdAt < m.duration);
    const all = [...this._localTapMarkers, ...(externalMarkers || [])];
    for (const m of all) {
      const age = m.age != null ? m.age : now - (m.createdAt || now);
      const dur = m.duration || 0.75;
      const p = clamp(age / dur, 0, 1);
      if (p >= 1) continue;

      const x = m.x;
      const y = this._mapY(m.y, viewerTeam);
      const color =
        m.kind === 'attack'
          ? '#ef4444'
          : m.kind === 'harvest'
            ? '#38bdf8'
            : m.kind === 'ability'
              ? '#facc15'
              : m.kind === 'rally'
                ? '#fbbf24'
                : '#22c55e';

      const bounceR = 16 * (1 - p * 0.35) + Math.sin(p * Math.PI * 2) * 3;
      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(4, bounceR), 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Center bounce chevron
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, 4 * (1 - p), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawSelectedBuildingRally(ctx, buildings, uiState, viewerTeam, now) {
    const selId = uiState?.selectedBuildingId;
    if (selId == null) return;
    const b = buildings.find((item) => item.id === selId);
    if (!b || b.team !== viewerTeam || b.rallyX == null || b.rallyY == null) return;
    const bDef = getBuildingDef(b.factionId, b.typeId);
    if (!bDef?.trains?.length) return;

    const r = this._getBuildingRect(b, viewerTeam);
    const rx = b.rallyX;
    const ry = this._mapY(b.rallyY, viewerTeam);

    const drawPill = (px, py, label, bgColor, textColor) => {
      const w = Math.max(36, Math.ceil(String(label || '').length * 5.6) + 10);
      const h = 14;
      const cx = clamp(px, w * 0.5 + 4, WORLD_WIDTH - w * 0.5 - 4);
      const cy = clamp(py, h * 0.5 + 4, WORLD_HEIGHT - h * 0.5 - 4);
      ctx.fillStyle = bgColor;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      drawRoundedRectPath(ctx, cx - w * 0.5, cy - h * 0.5, w, h, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = textColor;
      ctx.font = `700 8.5px ${FONT_FAMILY}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cx, cy + 0.5);
    };

    const drawWarpBeacon = (bx, by) => {
      const pulse = 1 + Math.sin(now * 6) * 0.14;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(bx, by, 10 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#ff2e93';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.fillStyle = '#ff2e93';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx, by - 8);
      ctx.lineTo(bx + 6, by);
      ctx.lineTo(bx, by + 8);
      ctx.lineTo(bx - 6, by);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };

    const drawWalkFlag = (fx, fy) => {
      const wave = Math.sin(now * 7) * 1.5;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx, fy - 18);
      ctx.stroke();

      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(fx, fy - 18);
      ctx.lineTo(fx + 12, fy - 14 + wave);
      ctx.lineTo(fx, fy - 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };

    ctx.save();
    if (b.factionId === 'lotus' && !b.isMainBase) {
      const warpR = getFaction('lotus')?.warpRadius || 130;
      const anchors = buildings.filter(
        (cand) =>
          cand.team === viewerTeam &&
          cand.factionId === 'lotus' &&
          cand.isConstructed &&
          (cand.isWarpAnchor || cand.typeId === 'shrine' || cand.typeId === 'monastery')
      );

      // Default Spirit Warp-In (no custom warp set yet): match GameWorld's exact forward-Shrine rule
      // instead of falsely showing a WARP beacon at the building's unused default rallyPoint.
      if (b.hasCustomRally === false) {
        const refX = WORLD_WIDTH / 2;
        const refY = WORLD_HEIGHT / 2;
        let bestShrine = null;
        let bestDistSq = Infinity;
        for (const cand of anchors) {
          if (cand.typeId !== 'shrine') continue;
          const ax = cand.x ?? (cand.tileX + (cand.tileW || 2) / 2) * TILE_SIZE;
          const ay = cand.y ?? (cand.tileY + (cand.tileH || 2) / 2) * TILE_SIZE;
          const dSq = (ax - refX) ** 2 + (ay - refY) ** 2;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestShrine = cand;
          }
        }
        if (bestShrine) {
          const sx0 = bestShrine.x ?? (bestShrine.tileX + (bestShrine.tileW || 2) / 2) * TILE_SIZE;
          const sy0 = bestShrine.y ?? (bestShrine.tileY + (bestShrine.tileH || 2) / 2) * TILE_SIZE;
          const spawnDist =
            Math.max(bestShrine.tileW || 2, bestShrine.tileH || 2) * TILE_SIZE * 0.5 + 14;
          const fwdAngle = b.team === 0 ? -Math.PI / 2 : Math.PI / 2;
          const wx = clamp(sx0 + Math.cos(fwdAngle) * spawnDist, 14, WORLD_WIDTH - 14);
          const wy = clamp(sy0 + Math.sin(fwdAngle) * spawnDist, 14, WORLD_HEIGHT - 14);
          const tx = wx;
          const ty = this._mapY(wy, viewerTeam);

          ctx.strokeStyle = '#ff2e93';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([6, 5]);
          ctx.beginPath();
          ctx.moveTo(r.cx, r.cy);
          ctx.lineTo(tx, ty);
          ctx.stroke();
          ctx.setLineDash([]);

          drawWarpBeacon(tx, ty);
          drawPill(tx, ty - 20, 'AUTO WARP', '#ff2e93', '#ffffff');
          ctx.restore();
          return;
        }
      } else if (anchors.length > 0) {
        const insideAnchor = anchors.find((cand) => {
          const ax = cand.x ?? (cand.tileX + (cand.tileW || 2) / 2) * TILE_SIZE;
          const ay = cand.y ?? (cand.tileY + (cand.tileH || 2) / 2) * TILE_SIZE;
          return Math.hypot(b.rallyX - ax, b.rallyY - ay) <= warpR;
        });

        if (insideAnchor) {
          ctx.strokeStyle = '#ff2e93';
          ctx.lineWidth = 2.5;
          ctx.setLineDash([6, 5]);
          ctx.beginPath();
          ctx.moveTo(r.cx, r.cy);
          ctx.lineTo(rx, ry);
          ctx.stroke();
          ctx.setLineDash([]);

          drawWarpBeacon(rx, ry);
          drawPill(rx, ry - 20, 'WARP', '#ff2e93', '#ffffff');
          ctx.restore();
          return;
        }

        // Outside all Warp Fields -> edge-warp at closest anchor edge, then walk to rally
        let bestAnchor = anchors[0];
        let bestDistSq = Infinity;
        for (const cand of anchors) {
          const ax = cand.x ?? (cand.tileX + (cand.tileW || 2) / 2) * TILE_SIZE;
          const ay = cand.y ?? (cand.tileY + (cand.tileH || 2) / 2) * TILE_SIZE;
          const dSq = (ax - b.rallyX) ** 2 + (ay - b.rallyY) ** 2;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestAnchor = cand;
          }
        }
        const ax = bestAnchor.x ?? (bestAnchor.tileX + (bestAnchor.tileW || 2) / 2) * TILE_SIZE;
        const ay = bestAnchor.y ?? (bestAnchor.tileY + (bestAnchor.tileH || 2) / 2) * TILE_SIZE;
        const dxA = b.rallyX - ax;
        const dyA = b.rallyY - ay;
        const distA = Math.hypot(dxA, dyA) || 1;
        const ux = dxA / distA;
        const uy = dyA / distA;
        const minOut = Math.max(bestAnchor.tileW || 2, bestAnchor.tileH || 2) * TILE_SIZE * 0.5 + 14;
        const edgeDist = Math.max(minOut, Math.min(warpR - 10, distA));
        const edgeWorldX = clamp(ax + ux * edgeDist, 14, WORLD_WIDTH - 14);
        const edgeWorldY = clamp(ay + uy * edgeDist, 14, WORLD_HEIGHT - 14);
        const ex = edgeWorldX;
        const ey = this._mapY(edgeWorldY, viewerTeam);

        // 1. Warp segment (magenta)
        ctx.strokeStyle = '#ff2e93';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(r.cx, r.cy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        ctx.setLineDash([]);

        // 2. Walk segment (yellow)
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2.5;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(ex, ey);
        ctx.lineTo(rx, ry);
        ctx.stroke();
        ctx.setLineDash([]);

        drawWarpBeacon(ex, ey);
        drawPill(ex, ey - 20, 'WARP', '#ff2e93', '#ffffff');
        drawWalkFlag(rx, ry);
        drawPill(rx, ry - 26, 'WALK', '#facc15', INK);
        ctx.restore();
        return;
      }
    }

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(r.cx, r.cy);
    ctx.lineTo(rx, ry);
    ctx.stroke();
    ctx.setLineDash([]);

    drawWalkFlag(rx, ry);
    ctx.restore();
  }

  getTutorialBeaconScreenPos() {
    return this._beaconScreenPos;
  }

  _drawTutorialBeacon(ctx, beacon, viewerTeam, now) {
    if (!beacon || beacon.x == null || beacon.y == null) {
      this._beaconScreenPos = null;
      return;
    }
    const rawX = clamp(beacon.x, 0, WORLD_WIDTH);
    const rawY = clamp(this._mapY(beacon.y, viewerTeam), 0, WORLD_HEIGHT);

    const dt = clamp(now - (this._beaconLastNow || now), 0.001, 0.05);
    this._beaconLastNow = now;
    const dist = this._beaconSmooth
      ? Math.hypot(rawX - this._beaconSmooth.x, rawY - this._beaconSmooth.y)
      : Infinity;
    if (!this._beaconSmooth || dist > 140 || dist < 0.5) {
      this._beaconSmooth = { x: rawX, y: rawY };
    } else {
      const alpha = 1 - Math.exp(-12 * dt);
      this._beaconSmooth.x += (rawX - this._beaconSmooth.x) * alpha;
      this._beaconSmooth.y += (rawY - this._beaconSmooth.y) * alpha;
    }

    const x = this._beaconSmooth.x;
    const y = this._beaconSmooth.y;
    const pulse = 0.5 + 0.5 * Math.sin(now * 3.0);
    const outerR = 23 + pulse * 6;
    const innerR = 12 + pulse * 2.5;

    ctx.save();

    // Pulsing outer & inner rings on map (callout dialog is rendered as crisp synced DOM overlay)
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.arc(x, y, outerR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, outerR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, innerR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();

    this._beaconScreenPos = {
      x: this.offsetX + x * this.scale,
      y: this.offsetY + y * this.scale,
      ringRadiusPx: Math.round(30 * this.scale),
      arenaLeft: this.offsetX,
      arenaRight: this.offsetX + WORLD_WIDTH * this.scale,
      arenaTop: this.offsetY,
      arenaBottom: this.offsetY + WORLD_HEIGHT * this.scale,
      viewportWidth: this.cssWidth,
      viewportHeight: this.cssHeight,
    };
  }

  _drawFogOfWar(ctx, fogGrid, viewerTeam, fogVersion = null) {
    if (!this._fogCanvas || !this._fogCtx || !isCanvasSurfaceValid(this._fogCanvas)) {
      this._resetFogCanvas();
    }
    const fctx = this._fogCtx;
    const total = GRID_COLS * GRID_ROWS;
    if (!fctx || !fogGrid || fogGrid.length < total) return;

    let dirty = this._lastFogViewerTeam !== viewerTeam;
    if (!dirty) {
      if (Number.isFinite(fogVersion)) {
        dirty = this._lastFogVersion !== fogVersion;
      } else {
        if (!this._lastFogBytes || this._lastFogBytes.length !== total) {
          dirty = true;
        } else {
          for (let i = 0; i < total; i++) {
            if (this._lastFogBytes[i] !== fogGrid[i]) {
              dirty = true;
              break;
            }
          }
        }
      }
    }

    if (dirty) {
      this._lastFogViewerTeam = viewerTeam;
      this._lastFogVersion = Number.isFinite(fogVersion) ? fogVersion : -1;
      if (!Number.isFinite(fogVersion)) {
        if (!this._lastFogBytes || this._lastFogBytes.length !== total) {
          this._lastFogBytes = new Uint8Array(total);
        }
        for (let i = 0; i < total; i++) {
          this._lastFogBytes[i] = fogGrid[i];
        }
      }

      const cell = 10; // fogCanvas is 270x480
      fctx.clearRect(0, 0, this._fogCanvas.width, this._fogCanvas.height);

      // Draw each fog state in a single batched path using merged horizontal spans
      // so there are no overlapping alpha seams or repeating tile patterns.
      let hasUnexplored = false;
      fctx.fillStyle = 'rgba(20, 17, 43, 0.46)';
      fctx.beginPath();
      for (let row = 0; row < GRID_ROWS; row++) {
        const dr = viewerTeam === 1 ? GRID_ROWS - 1 - row : row;
        const py = dr * cell;
        const rowOffset = row * GRID_COLS;
        let runStart = -1;
        for (let col = 0; col <= GRID_COLS; col++) {
          const val = col < GRID_COLS ? fogGrid[rowOffset + col] : -1;
          if (val === FOG_STATE.UNEXPLORED) hasUnexplored = true;
          const matches = val === FOG_STATE.EXPLORED;
          if (matches && runStart === -1) {
            runStart = col;
          } else if (!matches && runStart !== -1) {
            fctx.rect(runStart * cell, py, (col - runStart) * cell, cell);
            runStart = -1;
          }
        }
      }
      fctx.fill();

      if (hasUnexplored) {
        fctx.fillStyle = '#14112b';
        fctx.beginPath();
        for (let row = 0; row < GRID_ROWS; row++) {
          const dr = viewerTeam === 1 ? GRID_ROWS - 1 - row : row;
          const py = dr * cell;
          const rowOffset = row * GRID_COLS;
          let runStart = -1;
          for (let col = 0; col <= GRID_COLS; col++) {
            const matches = col < GRID_COLS && fogGrid[rowOffset + col] === FOG_STATE.UNEXPLORED;
            if (matches && runStart === -1) {
              runStart = col;
            } else if (!matches && runStart !== -1) {
              fctx.rect(runStart * cell, py, (col - runStart) * cell, cell);
              runStart = -1;
            }
          }
        }
        fctx.fill();
      }
    }

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._fogCanvas, 0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    ctx.restore();
  }

  _drawPlacementOverlay(ctx, map, buildings, placement, viewerTeam, now) {
    const bz = map.buildZones?.[viewerTeam];
    const expRadius = map.buildZones?.expansionRadiusTiles ?? 6;
    const mainBases = buildings.filter(
      (b) =>
        b.team === viewerTeam &&
        b.isConstructed !== false &&
        (b.isMainBase || b.typeId === 'cc' || b.typeId === 'hatchery' || b.typeId === 'monastery')
    );

    // Subtle tile grid lines in buildable rows/radii (single batched stroke)
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let row = 0; row < GRID_ROWS; row++) {
      const inHomeZone = bz && row >= bz.minRow && row <= bz.maxRow;
      for (let col = 0; col < GRID_COLS; col++) {
        let inZone = inHomeZone;
        if (!inZone) {
          for (const hq of mainBases) {
            const hx = hq.tileX ?? Math.floor(hq.x / TILE_SIZE - 1);
            const hy = hq.tileY ?? Math.floor(hq.y / TILE_SIZE - 1);
            if (Math.max(Math.abs(col - (hx + 1)), Math.abs(row - (hy + 1))) <= expRadius) {
              inZone = true;
              break;
            }
          }
        }
        if (!inZone) continue;
        const dr = viewerTeam === 1 ? GRID_ROWS - 1 - row : row;
        ctx.rect(col * TILE_SIZE, dr * TILE_SIZE, TILE_SIZE, TILE_SIZE);
      }
    }
    ctx.stroke();

    // Snapped tileW x tileH footprint preview
    if (placement.tileX != null && placement.tileY != null) {
      const tw = placement.tileW || 2;
      const th = placement.tileH || 2;
      const x = placement.tileX * TILE_SIZE;
      const w = tw * TILE_SIZE;
      const h = th * TILE_SIZE;
      const y = this._mapRectY(placement.tileY * TILE_SIZE, h, viewerTeam);
      const valid = placement.valid ?? placement.canPlace ?? true;

      const fill = valid ? 'rgba(34, 197, 94, 0.35)' : 'rgba(239, 68, 68, 0.38)';
      const stroke = valid ? '#4ade80' : '#f87171';

      ctx.fillStyle = fill;
      drawRoundedRectPath(ctx, x + 1, y + 1, w - 2, h - 2, 6);
      ctx.fill();

      ctx.strokeStyle = INK;
      ctx.lineWidth = 4.5;
      ctx.stroke();

      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([6, 4]);
      ctx.lineDashOffset = -now * 16;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  _drawTargetingOverlay(ctx, targeting, viewerTeam, now) {
    if (!targeting || targeting.x == null || targeting.y == null) return;
    const x = targeting.x;
    const y = this._mapY(targeting.y, viewerTeam);
    const r = targeting.radius || 40;

    ctx.save();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 3;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -now * 20;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  _drawLassoRect(ctx, rect, viewerTeam) {
    const x = Math.min(rect.x, rect.x + rect.w);
    const yWorld = Math.min(rect.y, rect.y + rect.h);
    const w = Math.abs(rect.w);
    const h = Math.abs(rect.h);
    const dy = this._mapRectY(yWorld, h, viewerTeam);

    ctx.save();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.fillRect(x, dy, w, h);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.strokeRect(x, dy, w, h);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(x, dy, w, h);
    ctx.restore();
  }
}
