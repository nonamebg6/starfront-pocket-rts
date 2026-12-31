import { randomUUID } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { APP_BUILD, APP_VERSION } from '../data/constants.js';

export const ALLOWED_MATCH_MODES = Object.freeze([
  '1v1_quick',
  '1v1_room',
  'bot',
  'tutorial',
  'sandbox',
]);
const ALLOWED_MATCH_MODE_SET = new Set(ALLOWED_MATCH_MODES);

export const CLIENT_MATCH_MODES = Object.freeze(['bot', 'tutorial', 'sandbox']);
const CLIENT_MATCH_MODE_SET = new Set(CLIENT_MATCH_MODES);

export const ALLOWED_END_PHASES = Object.freeze(['regulation', 'overtime', 'tiebreaker']);
const ALLOWED_END_PHASE_SET = new Set(ALLOWED_END_PHASES);

export const ALLOWED_FACTIONS = Object.freeze(['vanguard', 'swarm', 'lotus']);
const ALLOWED_FACTION_SET = new Set(ALLOWED_FACTIONS);

export const ALLOWED_EVENT_NAMES = Object.freeze([
  'session_start',
  'match_started',
  'tutorial_part_started',
  'tutorial_step_completed',
  'tutorial_step_skipped',
  'tutorial_part_completed',
  'tutorial_dismissed',
  'mp_room_created',
  'mp_room_joined',
  'mp_quick_match_queued',
  'mp_quick_match_matched',
  'mp_quick_match_cancelled',
  'rematch_clicked',
  'client_error',
]);
const ALLOWED_EVENT_NAME_SET = new Set(ALLOWED_EVENT_NAMES);

const SAFE_ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const MAX_BATCH_EVENTS_PER_REQUEST = 20;
const MAX_MAP_KEYS = 32;
const MAX_UPGRADES = 24;
const MAX_PROPS_KEYS = 20;

function cleanString(val, maxLen = 64, fallback = null) {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function cleanId(val, maxLen = 64, fallback = null) {
  const s = cleanString(val, maxLen, null);
  if (!s || !SAFE_ID_RE.test(s)) return fallback;
  return s;
}

function cleanInt(val, min = 0, max = 10_000_000, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  const r = Math.round(n);
  if (r < min) return min;
  if (r > max) return max;
  return r;
}

function cleanCountMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= MAX_MAP_KEYS) break;
    const key = cleanId(k, 40, null);
    if (!key) continue;
    const num = cleanInt(v, 0, 10_000_000, 0);
    if (num > 0) {
      out[key] = num;
      count += 1;
    }
  }
  return out;
}

function cleanUpgradeList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (let i = 0; i < raw.length && out.length < MAX_UPGRADES; i++) {
    const id = cleanId(raw[i], 40, null);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function sanitizeTeamStats(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    mineralsHarvested: cleanInt(src.mineralsHarvested, 0, 10_000_000, 0),
    gasHarvested: cleanInt(src.gasHarvested, 0, 10_000_000, 0),
    unitsTrained: cleanInt(src.unitsTrained, 0, 100_000, 0),
    unitsLost: cleanInt(src.unitsLost, 0, 100_000, 0),
    buildingsBuilt: cleanInt(src.buildingsBuilt, 0, 10_000, 0),
    damageDealt: cleanInt(src.damageDealt, 0, 100_000_000, 0),
    finalArmyValue: cleanInt(src.finalArmyValue, 0, 10_000_000, 0),
    peakArmyValue: cleanInt(src.peakArmyValue, 0, 10_000_000, 0),
    watchtowerSec: cleanInt(src.watchtowerSec, 0, 7200, 0),
    upgrades: cleanUpgradeList(src.upgrades),
    unitsTrainedByType: cleanCountMap(src.unitsTrainedByType),
    unitsLostByType: cleanCountMap(src.unitsLostByType),
    buildingsBuiltByType: cleanCountMap(src.buildingsBuiltByType),
    abilitiesUsedByType: cleanCountMap(src.abilitiesUsedByType),
    damageDealtByUnitType: cleanCountMap(src.damageDealtByUnitType),
  };
}

function sanitizeEventProps(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= MAX_PROPS_KEYS) break;
    const key = cleanId(k, 40, null);
    if (!key) continue;
    if (typeof v === 'boolean') {
      out[key] = v;
      count += 1;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[key] = Math.round(v * 100) / 100;
      count += 1;
    } else if (typeof v === 'string') {
      const s = cleanString(v, 240, null);
      if (s !== null) {
        out[key] = s;
        count += 1;
      }
    }
  }
  return out;
}

export function sanitizeMatchRecord(
  raw,
  { source = 'server', env = 'prod', gameVersion = APP_VERSION, gameBuild = APP_BUILD } = {}
) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const src = source === 'client' ? 'client' : 'server';
  const mode = cleanId(raw.mode, 24, null);
  if (!mode || !ALLOWED_MATCH_MODE_SET.has(mode)) return null;
  if (src === 'client' && !CLIENT_MATCH_MODE_SET.has(mode)) return null;

  const team0Faction = cleanId(raw.team0Faction, 24, null);
  const team1Faction = cleanId(raw.team1Faction, 24, null);
  if (
    !team0Faction ||
    !team1Faction ||
    !ALLOWED_FACTION_SET.has(team0Faction) ||
    !ALLOWED_FACTION_SET.has(team1Faction)
  ) {
    return null;
  }

  const mapId = cleanId(raw.mapId, 40, null);
  if (!mapId) return null;

  const endPhase = cleanId(raw.endPhase, 24, 'regulation');
  const safePhase = ALLOWED_END_PHASE_SET.has(endPhase) ? endPhase : 'regulation';

  let winnerTeam = null;
  if (raw.winnerTeam === 0 || raw.winnerTeam === 1) {
    winnerTeam = raw.winnerTeam;
  }

  const matchUid = cleanId(raw.matchUid, 64, null) || randomUUID();

  return {
    match_uid: matchUid,
    source: src,
    game_version: cleanId(raw.gameVersion, 24, gameVersion) || gameVersion,
    game_build: cleanInt(raw.gameBuild ?? gameBuild, 0, 1_000_000, gameBuild),
    env: env === 'dev' ? 'dev' : 'prod',
    mode,
    client_id: cleanId(raw.clientId, 64, null),
    map_id: mapId,
    map_random: Boolean(raw.mapRandom),
    duration_sec: cleanInt(raw.durationSec, 0, 7200, 0),
    end_phase: safePhase,
    winner_team: winnerTeam,
    win_reason: cleanId(raw.winReason, 32, 'unknown') || 'unknown',
    ai_difficulty: cleanId(raw.aiDifficulty, 32, null),
    ai_personality: cleanId(raw.aiPersonality, 32, null),
    tutorial_part_id: cleanId(raw.tutorialPartId, 40, null),
    team0_faction: team0Faction,
    team1_faction: team1Faction,
    team0_random: Boolean(raw.team0Random),
    team1_random: Boolean(raw.team1Random),
    team0_stats: sanitizeTeamStats(raw.team0Stats),
    team1_stats: sanitizeTeamStats(raw.team1Stats),
  };
}

export function sanitizeEventRecord(
  raw,
  { env = 'prod', gameVersion = APP_VERSION, gameBuild = APP_BUILD } = {}
) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const eventName = cleanId(raw.eventName ?? raw.event_name, 48, null);
  if (!eventName || !ALLOWED_EVENT_NAME_SET.has(eventName)) return null;

  const clientId = cleanId(raw.clientId ?? raw.client_id, 64, null);
  if (!clientId) return null;

  return {
    game_version: cleanId(raw.gameVersion ?? raw.game_version, 24, gameVersion) || gameVersion,
    game_build: cleanInt(raw.gameBuild ?? raw.game_build ?? gameBuild, 0, 1_000_000, gameBuild),
    env: env === 'dev' ? 'dev' : 'prod',
    client_id: clientId,
    session_id: cleanId(raw.sessionId ?? raw.session_id, 64, null),
    event_name: eventName,
    props: sanitizeEventProps(raw.props),
  };
}

function normalizeBaseUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export class SupabaseAnalytics {
  constructor(opts = {}) {
    const rawUrl = opts.supabaseUrl ?? process.env.SUPABASE_URL ?? '';
    const rawKey =
      opts.supabaseSecretKey ??
      process.env.SUPABASE_SECRET_KEY ??
      process.env.SUPABASE_SERVICE_ROLE_KEY ??
      '';
    const envDisabled =
      process.env.ANALYTICS_ENABLED === '0' || process.env.ANALYTICS_ENABLED === 'false';

    this.supabaseUrl = normalizeBaseUrl(rawUrl);
    this.supabaseSecretKey = typeof rawKey === 'string' ? rawKey.trim() : '';
    this.localLogPath =
      typeof (opts.localLogPath ?? process.env.ANALYTICS_LOCAL_LOG) === 'string'
        ? (opts.localLogPath ?? process.env.ANALYTICS_LOCAL_LOG).trim()
        : '';

    this.enabled =
      opts.enabled !== undefined
        ? Boolean(opts.enabled)
        : !envDisabled && Boolean(this.supabaseUrl && this.supabaseSecretKey);
    this.env =
      opts.env ??
      process.env.ANALYTICS_ENV ??
      (process.env.NODE_ENV === 'production' ? 'prod' : 'dev');
    this.gameVersion = opts.gameVersion ?? APP_VERSION;
    this.gameBuild = opts.gameBuild ?? APP_BUILD;
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch;
    this.flushIntervalMs = Math.max(250, Number(opts.flushIntervalMs) || 10000);
    this.batchSize = Math.max(1, Math.min(200, Number(opts.batchSize) || 25));
    this.maxMatchQueue = Math.max(10, Number(opts.maxMatchQueue) || 200);
    this.maxEventQueue = Math.max(20, Number(opts.maxEventQueue) || 1000);
    this.requestTimeoutMs = Math.max(1000, Number(opts.requestTimeoutMs) || 8000);
    this.onError = typeof opts.onError === 'function' ? opts.onError : null;

    this._matchQueue = []; // array of { row, retries }
    this._eventQueue = []; // array of { row, retries }
    this._flushing = false;
    this._flushPromise = null;
    this._closed = false;
    this._lastWarnAt = 0;

    this.stats = {
      matchesQueued: 0,
      eventsQueued: 0,
      matchesSent: 0,
      eventsSent: 0,
      matchesDropped: 0,
      eventsDropped: 0,
      flushErrors: 0,
    };

    if (this.isActive()) {
      this._timer = setInterval(() => {
        this.flush().catch(() => {});
      }, this.flushIntervalMs);
      this._timer.unref?.();
    } else {
      this._timer = null;
    }
  }

  isRemoteConfigured() {
    return Boolean(this.enabled && this.supabaseUrl && this.supabaseSecretKey);
  }

  isActive() {
    return this.isRemoteConfigured() || Boolean(this.localLogPath);
  }

  _reportError(message, detail = '') {
    this.stats.flushErrors += 1;
    if (this.onError) {
      try {
        this.onError(new Error(detail ? `${message}: ${detail}` : message));
      } catch {
        // ignore listener errors
      }
      return;
    }
    const now = Date.now();
    if (now - this._lastWarnAt >= 60000) {
      this._lastWarnAt = now;
      console.warn(`[analytics] ${message}${detail ? ` (${detail})` : ''}`);
    }
  }

  recordMatch(raw, { source = 'server' } = {}) {
    if (this._closed) return false;
    const row = sanitizeMatchRecord(raw, {
      source,
      env: this.env,
      gameVersion: this.gameVersion,
      gameBuild: this.gameBuild,
    });
    if (!row) return false;
    if (!this.isActive()) return true;

    if (this._matchQueue.length >= this.maxMatchQueue) {
      this._matchQueue.shift();
      this.stats.matchesDropped += 1;
    }
    this._matchQueue.push({ row, retries: 0 });
    this.stats.matchesQueued += 1;

    if (this._matchQueue.length >= this.batchSize) {
      this.flush().catch(() => {});
    }
    return true;
  }

  recordEvent(raw) {
    if (this._closed) return false;
    const row = sanitizeEventRecord(raw, {
      env: this.env,
      gameVersion: this.gameVersion,
      gameBuild: this.gameBuild,
    });
    if (!row) return false;
    if (!this.isActive()) return true;

    if (this._eventQueue.length >= this.maxEventQueue) {
      this._eventQueue.shift();
      this.stats.eventsDropped += 1;
    }
    this._eventQueue.push({ row, retries: 0 });
    this.stats.eventsQueued += 1;

    if (this._eventQueue.length >= this.batchSize) {
      this.flush().catch(() => {});
    }
    return true;
  }

  ingestClientBatch(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, acceptedMatches: 0, acceptedEvents: 0 };
    }

    let acceptedMatches = 0;
    let acceptedEvents = 0;

    const topClientId = cleanId(payload.clientId, 64, null);
    const topSessionId = cleanId(payload.sessionId, 64, null);
    const topVersion = cleanId(payload.gameVersion, 24, null);
    const topBuild = payload.gameBuild;

    if (payload.match && typeof payload.match === 'object') {
      const matchInput = {
        clientId: topClientId,
        gameVersion: topVersion,
        gameBuild: topBuild,
        ...payload.match,
      };
      if (this.recordMatch(matchInput, { source: 'client' })) {
        acceptedMatches += 1;
      }
    }

    if (Array.isArray(payload.events)) {
      const limit = Math.min(payload.events.length, MAX_BATCH_EVENTS_PER_REQUEST);
      for (let i = 0; i < limit; i++) {
        const ev = payload.events[i];
        if (!ev || typeof ev !== 'object') continue;
        const evInput = {
          clientId: topClientId,
          sessionId: topSessionId,
          gameVersion: topVersion,
          gameBuild: topBuild,
          ...ev,
        };
        if (this.recordEvent(evInput)) {
          acceptedEvents += 1;
        }
      }
    }

    return { ok: true, acceptedMatches, acceptedEvents };
  }

  async _postSupabaseTable(tableName, rows, { onConflict = null } = {}) {
    if (!rows.length || !this.isRemoteConfigured()) return { ok: true, retryable: false };
    if (typeof this.fetchImpl !== 'function') {
      this._reportError('fetch unavailable in runtime');
      return { ok: false, retryable: false };
    }

    const qs = onConflict ? `?on_conflict=${encodeURIComponent(onConflict)}` : '';
    const url = `${this.supabaseUrl}/rest/v1/${tableName}${qs}`;
    const prefer = onConflict
      ? 'return=minimal,resolution=ignore-duplicates'
      : 'return=minimal';

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.requestTimeoutMs);
    timeoutId.unref?.();

    try {
      const res = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: this.supabaseSecretKey,
          Authorization: `Bearer ${this.supabaseSecretKey}`,
          Prefer: prefer,
        },
        body: JSON.stringify(rows),
        signal: controller.signal,
      });

      if (res.ok) {
        return { ok: true, retryable: false };
      }

      let errText = '';
      try {
        errText = (await res.text()).slice(0, 200);
      } catch {
        // ignore body read errors
      }
      const retryable = res.status === 429 || res.status >= 500;
      this._reportError(`Supabase insert failed for ${tableName} (HTTP ${res.status})`, errText);
      return { ok: false, retryable };
    } catch (err) {
      this._reportError(`Supabase network error for ${tableName}`, err?.message || String(err));
      return { ok: false, retryable: true };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async _writeLocalLog(tableName, rows) {
    if (!this.localLogPath || !rows.length) return;
    const lines = rows.map((row) =>
      JSON.stringify({ table: tableName, loggedAt: new Date().toISOString(), row })
    );
    try {
      await appendFile(this.localLogPath, `${lines.join('\n')}\n`, 'utf8');
    } catch (err) {
      this._reportError('Failed writing local analytics log', err?.message || String(err));
    }
  }

  async _flushQueue(queue, tableName, { onConflict = null, maxQueue = 200, statKey = 'events' } = {}) {
    if (queue.length === 0) return;
    const batch = queue.splice(0, this.batchSize);
    const rows = batch.map((item) => item.row);

    if (this.localLogPath) {
      await this._writeLocalLog(tableName, rows);
    }

    if (this.isRemoteConfigured()) {
      const res = await this._postSupabaseTable(tableName, rows, { onConflict });
      if (res.ok) {
        this.stats[`${statKey}Sent`] += rows.length;
      } else if (res.retryable) {
        const retryItems = [];
        for (const item of batch) {
          if (item.retries < 1) {
            retryItems.push({ row: item.row, retries: item.retries + 1 });
          } else {
            this.stats[`${statKey}Dropped`] += 1;
          }
        }
        const roomLeft = Math.max(0, maxQueue - queue.length);
        const kept = retryItems.slice(0, roomLeft);
        this.stats[`${statKey}Dropped`] += retryItems.length - kept.length;
        if (kept.length > 0) {
          queue.unshift(...kept);
        }
      } else {
        this.stats[`${statKey}Dropped`] += rows.length;
      }
    } else if (this.localLogPath) {
      this.stats[`${statKey}Sent`] += rows.length;
    }
  }

  async flush() {
    if (!this.isActive()) return;
    if (this._flushing) return this._flushPromise;
    if (this._matchQueue.length === 0 && this._eventQueue.length === 0) return;

    this._flushing = true;
    this._flushPromise = (async () => {
      try {
        while (this._matchQueue.length > 0) {
          const prevLen = this._matchQueue.length;
          await this._flushQueue(this._matchQueue, 'analytics_matches', {
            onConflict: 'match_uid',
            maxQueue: this.maxMatchQueue,
            statKey: 'matches',
          });
          // Stop looping if retryable failure re-queued items
          if (this._matchQueue.length >= prevLen) break;
        }

        while (this._eventQueue.length > 0) {
          const prevLen = this._eventQueue.length;
          await this._flushQueue(this._eventQueue, 'analytics_events', {
            onConflict: null,
            maxQueue: this.maxEventQueue,
            statKey: 'events',
          });
          if (this._eventQueue.length >= prevLen) break;
        }
      } finally {
        this._flushing = false;
        this._flushPromise = null;
      }
    })();

    return this._flushPromise;
  }

  async close() {
    this._closed = true;
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
    await this.flush();
  }
}
