const MAX_INTERP_JUMP_SQ = 90 * 90;
const TICK_INTERVAL_MS = 50;

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function buildEntityLookup(snapshot) {
  const map = new Map();
  if (!snapshot) return map;

  if (Array.isArray(snapshot.entities)) {
    for (const ent of snapshot.entities) {
      if (ent && ent.id !== undefined) {
        map.set(ent.id, ent);
      }
    }
  }
  if (Array.isArray(snapshot.units)) {
    for (const u of snapshot.units) {
      if (u && u.id !== undefined) {
        map.set(u.id, u);
      }
    }
  }
  if (Array.isArray(snapshot.projectiles)) {
    for (const p of snapshot.projectiles) {
      if (p && p.id !== undefined) {
        map.set(`proj:${p.id}`, p);
      }
    }
  }
  return map;
}

function lerpAngle(a, b, alpha) {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + diff * alpha;
}

function interpolateEntityList(list, prevMap, alpha, keyPrefix = '') {
  if (!Array.isArray(list) || list.length === 0 || !prevMap || prevMap.size === 0) {
    return list;
  }
  return list.map((ent) => {
    if (!ent || ent.id === undefined) {
      return ent;
    }
    const prev = prevMap.get(keyPrefix ? `${keyPrefix}${ent.id}` : ent.id);
    if (!prev) {
      return ent;
    }
    if (ent.kind === 'building') {
      if (typeof prev.facing === 'number' && typeof ent.facing === 'number') {
        return {
          ...ent,
          facing: lerpAngle(prev.facing, ent.facing, alpha),
        };
      }
      return ent;
    }
    if (typeof prev.x !== 'number' || typeof prev.y !== 'number') {
      return ent;
    }
    if (typeof ent.x !== 'number' || typeof ent.y !== 'number') {
      return ent;
    }
    const dx = ent.x - prev.x;
    const dy = ent.y - prev.y;
    if (dx * dx + dy * dy > MAX_INTERP_JUMP_SQ) {
      return ent;
    }
    const out = {
      ...ent,
      x: prev.x + dx * alpha,
      y: prev.y + dy * alpha,
    };
    if (typeof prev.facing === 'number' && typeof ent.facing === 'number') {
      out.facing = lerpAngle(prev.facing, ent.facing, alpha);
    }
    return out;
  });
}

function unpackFogGridBase64(b64, expectedLen = 1296) {
  if (typeof b64 !== 'string' || !b64) return null;
  let bytes;
  if (typeof Buffer !== 'undefined' && typeof Buffer.from === 'function') {
    bytes = Buffer.from(b64, 'base64');
  } else if (typeof atob === 'function') {
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    return null;
  }
  const len = Number.isInteger(expectedLen) && expectedLen > 0 ? expectedLen : bytes.length * 4;
  const out = new Uint8Array(len);
  for (let i = 0, b = 0; i < len && b < bytes.length; b++) {
    const v = bytes[b];
    out[i++] = v & 3;
    if (i < len) out[i++] = (v >> 2) & 3;
    if (i < len) out[i++] = (v >> 4) & 3;
    if (i < len) out[i++] = (v >> 6) & 3;
  }
  return out;
}

export class NetClient {
  constructor({ url } = {}) {
    this.url = url || null;
    this.ws = null;
    this.connected = false;
    this.team = null;
    this.roomCode = null;
    this.faction = null;
    this.mapId = null;

    this._listeners = new Map();
    this._connectPromise = null;

    this._prevSnapshot = null;
    this._currSnapshot = null;
    this._prevEntityMap = new Map();
    this._prevRecvMs = 0;
    this._currRecvMs = 0;
    this._pendingAudioEvents = [];
    this._pendingAlerts = [];
  }

  _resolveUrl() {
    if (this.url) return this.url;
    const loc = globalThis.location;
    if (loc && loc.host) {
      const proto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
      return `${proto}//${loc.host}/ws`;
    }
    return 'ws://127.0.0.1:8080/ws';
  }

  connect() {
    if (this.ws && this.ws.readyState === 1) {
      return Promise.resolve(this);
    }
    if (this._connectPromise) {
      return this._connectPromise;
    }

    const WebSocketCtor = globalThis.WebSocket;
    if (!WebSocketCtor) {
      return Promise.reject(new Error('WebSocket is not available in this environment'));
    }

    const targetUrl = this._resolveUrl();
    this._connectPromise = new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocketCtor(targetUrl);
      this.ws = ws;

      ws.addEventListener('open', () => {
        this.connected = true;
        this._connectPromise = null;
        if (!settled) {
          settled = true;
          resolve(this);
        }
        this._emit('open', {});
      });

      ws.addEventListener('message', (event) => {
        let msg;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        if (msg && typeof msg === 'object') {
          this._handleServerMessage(msg);
        }
      });

      ws.addEventListener('error', (err) => {
        this._emit('error', err);
        if (!settled) {
          settled = true;
          this._connectPromise = null;
          reject(err instanceof Error ? err : new Error('WebSocket connection failed'));
        }
      });

      ws.addEventListener('close', (event) => {
        const wasConnected = this.connected;
        this.connected = false;
        this._connectPromise = null;
        if (this.ws === ws) {
          this.ws = null;
        }
        if (!settled && !wasConnected) {
          settled = true;
          reject(new Error(`WebSocket closed before open (${event?.code ?? 1006})`));
        }
        this._emit('close', { code: event?.code ?? 1006, reason: event?.reason ?? '' });
      });
    });

    return this._connectPromise;
  }

  _handleServerMessage(msg) {
    if (msg.type === 'room_created') {
      this.roomCode = msg.code ?? null;
      this.team = msg.team ?? 0;
      this.faction = msg.faction ?? this.faction;
      this.mapId = msg.mapId ?? this.mapId;
    } else if (msg.type === 'room_joined') {
      this.roomCode = msg.code ?? this.roomCode;
      this.team = msg.team ?? this.team;
      this.faction = msg.faction ?? this.faction;
      this.mapId = msg.mapId ?? this.mapId;
    } else if (msg.type === 'match_start') {
      this.roomCode = msg.code ?? this.roomCode;
      this.mapId = msg.mapId ?? this.mapId;
      if (msg.team !== undefined) {
        this.team = msg.team;
      }
      this._resetInterpolation();
    } else if (msg.type === 'state' && msg.snapshot) {
      this._pushSnapshot(msg.snapshot);
      this._emit('state', msg.snapshot);
      this._emit('message', msg);
      return;
    }

    if (msg.type) {
      this._emit(msg.type, msg);
    }
    this._emit('message', msg);
  }

  _resetInterpolation() {
    this._prevSnapshot = null;
    this._currSnapshot = null;
    this._prevEntityMap.clear();
    this._prevRecvMs = 0;
    this._currRecvMs = 0;
    this._pendingAudioEvents = [];
    this._pendingAlerts = [];
  }

  _pushSnapshot(snapshot) {
    if (snapshot && !snapshot.fogGrid && snapshot.fogGridB64) {
      snapshot.fogGrid = unpackFogGridBase64(snapshot.fogGridB64, snapshot.fogGridLen);
    }
    this._prevSnapshot = this._currSnapshot;
    this._prevRecvMs = this._currRecvMs;
    this._prevEntityMap = buildEntityLookup(this._prevSnapshot);

    this._currSnapshot = snapshot;
    this._currRecvMs = nowMs();

    if (Array.isArray(snapshot.audioEvents) && snapshot.audioEvents.length > 0) {
      this._pendingAudioEvents.push(...snapshot.audioEvents);
      if (this._pendingAudioEvents.length > 48) {
        this._pendingAudioEvents.splice(0, this._pendingAudioEvents.length - 48);
      }
    }
    if (Array.isArray(snapshot.alerts) && snapshot.alerts.length > 0) {
      this._pendingAlerts.push(...snapshot.alerts);
      if (this._pendingAlerts.length > 24) {
        this._pendingAlerts.splice(0, this._pendingAlerts.length - 24);
      }
    }
  }

  _send(payload) {
    if (!this.ws || this.ws.readyState !== 1) {
      return false;
    }
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  createRoom({ faction = 'vanguard', mapId = 'random' } = {}) {
    this.faction = faction;
    this.mapId = mapId;
    return this._send({ type: 'create_room', faction, mapId });
  }

  joinRoom(code, { faction = 'vanguard' } = {}) {
    this.faction = faction;
    return this._send({
      type: 'join_room',
      code: String(code || '').trim().toUpperCase(),
      faction,
    });
  }

  quickMatch({ faction = 'vanguard', mapId = 'random' } = {}) {
    this.faction = faction;
    this.mapId = mapId;
    return this._send({ type: 'quick_match', faction, mapId });
  }

  sendCommand(cmd) {
    return this._send({ type: 'cmd', cmd });
  }

  requestRematch() {
    return this._send({ type: 'rematch_vote' });
  }

  leaveRoom() {
    this.roomCode = null;
    this.team = null;
    this._resetInterpolation();
    return this._send({ type: 'leave_room' });
  }

  disconnect() {
    this.connected = false;
    this._connectPromise = null;
    this.roomCode = null;
    this.team = null;
    this._resetInterpolation();
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
  }

  getInterpolatedView() {
    const curr = this._currSnapshot;
    if (!curr) return null;

    const audioEvents = this._pendingAudioEvents;
    const alerts = this._pendingAlerts;
    this._pendingAudioEvents = [];
    this._pendingAlerts = [];

    if (!this._prevSnapshot) {
      return {
        ...curr,
        audioEvents,
        alerts,
      };
    }

    const elapsed = nowMs() - this._currRecvMs;
    const interval = Math.min(100, Math.max(30, this._currRecvMs - this._prevRecvMs || TICK_INTERVAL_MS));
    const alpha = Math.min(1, Math.max(0, elapsed / interval));

    const view = {
      ...curr,
      audioEvents,
      alerts,
    };

    if (Array.isArray(curr.entities)) {
      view.entities = interpolateEntityList(curr.entities, this._prevEntityMap, alpha);
    }
    if (Array.isArray(curr.units)) {
      view.units = interpolateEntityList(curr.units, this._prevEntityMap, alpha);
    }
    if (Array.isArray(curr.projectiles)) {
      view.projectiles = interpolateEntityList(curr.projectiles, this._prevEntityMap, alpha, 'proj:');
    }

    return view;
  }

  on(event, handler) {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, new Set());
    }
    this._listeners.get(event).add(handler);
    return () => this.off(event, handler);
  }

  off(event, handler) {
    this._listeners.get(event)?.delete(handler);
  }

  _emit(event, data) {
    const set = this._listeners.get(event);
    if (!set) return;
    for (const handler of set) {
      try {
        handler(data);
      } catch {
        // Keep other listeners running
      }
    }
  }
}
