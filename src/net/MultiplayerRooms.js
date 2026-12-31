import { randomInt, randomUUID } from 'node:crypto';
import { GameWorld } from '../sim/GameWorld.js';
import { getRandomFactionId, resolveFactionId } from '../data/factions.js';
import { getRandomMapId, resolveMapId } from '../data/maps.js';

import { MAX_SEND_BUFFER } from './WsProtocol.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // Excludes O and I to prevent O/0 and I/1 confusion
const TICK_MS = 50; // 20 Hz simulation loop
const TICK_DT = 0.05;
const PING_INTERVAL_MS = 25000; // Keep WebSocket connections alive through cloud reverse proxies

function packFogGridBase64(fogGrid) {
  if (!fogGrid || !fogGrid.length) return '';
  const byteLen = Math.ceil(fogGrid.length / 4);
  const packed = Buffer.allocUnsafe(byteLen);
  for (let i = 0, b = 0; i < fogGrid.length; i += 4, b++) {
    const v0 = (fogGrid[i] || 0) & 3;
    const v1 = (fogGrid[i + 1] || 0) & 3;
    const v2 = (fogGrid[i + 2] || 0) & 3;
    const v3 = (fogGrid[i + 3] || 0) & 3;
    packed[b] = v0 | (v1 << 2) | (v2 << 4) | (v3 << 6);
  }
  return packed.toString('base64');
}

function normalizeFaction(factionId) {
  return resolveFactionId(factionId);
}

function normalizeMap(mapId) {
  return resolveMapId(mapId);
}

function normalizeCode(code) {
  return String(code ?? '').trim().toUpperCase().slice(0, 12);
}

function generateRoomCode(existingRooms) {
  for (let attempt = 0; attempt < 256; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    }
    if (!existingRooms.has(code)) {
      return code;
    }
  }
  throw new Error('Failed to allocate unique room code');
}

export class MultiplayerRooms {
  constructor(opts = {}) {
    this.rooms = new Map(); // code -> room
    this.clients = new Set(); // active client states
    this.quickMatchQueue = []; // array of clientState
    this._ipCounts = new Map();
    this.analytics = opts.analytics ?? null;

    this.maxClients = opts.maxClients ?? 200;
    this.maxRooms = opts.maxRooms ?? 100;
    this.maxClientsPerIp = opts.maxClientsPerIp ?? 16;
    this.maxQueueSize = opts.maxQueueSize ?? 100;
    this.maxMessagesPerSec = opts.maxMessagesPerSec ?? 60;
    this.maxRoomActionsPer10s = opts.maxRoomActionsPer10s ?? 12;
    this.idleRoomTimeoutMs = opts.idleRoomTimeoutMs ?? 15 * 60 * 1000;
    this.endedRoomTimeoutMs = opts.endedRoomTimeoutMs ?? 5 * 60 * 1000;
    this.pongTimeoutMs = opts.pongTimeoutMs ?? 60 * 1000;

    this._pingInterval = setInterval(() => {
      const now = Date.now();
      for (const client of Array.from(this.clients)) {
        if (client.closed || client.ws.closed) continue;
        if (client.awaitingPong && now - client.lastPongAt > this.pongTimeoutMs) {
          this._handleDisconnect(client);
          try {
            client.ws.close(1001, 'Ping timeout');
          } catch {
            // ignore
          }
          continue;
        }
        try {
          client.awaitingPong = true;
          client.ws.ping();
        } catch {
          this._handleDisconnect(client);
        }
      }

      for (const room of Array.from(this.rooms.values())) {
        if (!room.world && now - room.createdAt > this.idleRoomTimeoutMs) {
          const waiter = room.clients[0];
          if (waiter) {
            this._send(waiter, {
              type: 'error',
              code: 'ROOM_EXPIRED',
              message: 'Waiting room timed out due to inactivity',
            });
            this._leaveCurrentRoom(waiter, false);
          } else {
            this.rooms.delete(room.code);
          }
        } else if (room.endedAt && now - room.endedAt > this.endedRoomTimeoutMs) {
          this._stopRoomLoop(room);
          for (const c of room.clients) {
            if (c) {
              c.roomCode = null;
              c.team = null;
              this._send(c, {
                type: 'error',
                code: 'ROOM_EXPIRED',
                message: 'Finished match room expired',
              });
            }
          }
          this.rooms.delete(room.code);
        }
      }
    }, PING_INTERVAL_MS);
    this._pingInterval.unref?.();
  }

  canAcceptConnection(remoteIp = 'unknown') {
    if (this.clients.size >= this.maxClients) return false;
    const ipCount = this._ipCounts.get(remoteIp) || 0;
    return ipCount < this.maxClientsPerIp;
  }

  handleConnection(ws, remoteIp = 'unknown') {
    if (!this.canAcceptConnection(remoteIp)) {
      try {
        ws.close(1008, 'Server capacity limit reached');
      } catch {
        // ignore
      }
      return null;
    }

    const now = Date.now();
    this._ipCounts.set(remoteIp, (this._ipCounts.get(remoteIp) || 0) + 1);

    const client = {
      ws,
      remoteIp,
      roomCode: null,
      team: null,
      faction: 'vanguard',
      randomFaction: false,
      inQueue: false,
      queuedAt: 0,
      closed: false,
      msgWindowStart: now,
      msgCount: 0,
      roomActionWindowStart: now,
      roomActionCount: 0,
      lastPongAt: now,
      awaitingPong: false,
    };
    this.clients.add(client);

    ws.on('pong', () => {
      client.lastPongAt = Date.now();
      client.awaitingPong = false;
    });

    ws.on('message', (raw) => {
      if (client.closed) return;
      const msgNow = Date.now();
      if (msgNow - client.msgWindowStart >= 1000) {
        client.msgWindowStart = msgNow;
        client.msgCount = 0;
      }
      client.msgCount += 1;
      if (client.msgCount > this.maxMessagesPerSec) {
        if (client.msgCount === this.maxMessagesPerSec + 1) {
          this._send(client, { type: 'error', code: 'RATE_LIMITED', message: 'Too many messages' });
        }
        if (client.msgCount > this.maxMessagesPerSec * 2) {
          this._handleDisconnect(client);
          ws.close(1008, 'Rate limit exceeded');
        }
        return;
      }

      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        this._send(client, { type: 'error', code: 'BAD_JSON', message: 'Invalid JSON payload' });
        return;
      }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
        this._send(client, { type: 'error', code: 'BAD_MESSAGE', message: 'Message must be a JSON object' });
        return;
      }
      this._handleMessage(client, msg);
    });

    ws.on('close', () => {
      this._handleDisconnect(client);
    });

    ws.on('error', () => {
      this._handleDisconnect(client);
    });

    return client;
  }

  _send(client, payload) {
    if (!client || client.closed || client.ws.closed) return;
    client.ws.sendJson(payload);
  }

  _handleMessage(client, msg) {
    if (typeof msg.type !== 'string') {
      this._send(client, {
        type: 'error',
        code: 'UNKNOWN_TYPE',
        message: 'Invalid message type',
      });
      return;
    }
    switch (msg.type) {
      case 'create_room':
        this._onCreateRoom(client, msg);
        break;
      case 'join_room':
        this._onJoinRoom(client, msg);
        break;
      case 'quick_match':
        this._onQuickMatch(client, msg);
        break;
      case 'cmd':
        this._onCommand(client, msg);
        break;
      case 'rematch_vote':
        this._onRematchVote(client);
        break;
      case 'leave_room':
        this._leaveCurrentRoom(client, true);
        break;
      case 'ping':
        this._send(client, { type: 'pong', t: msg.t ?? Date.now() });
        break;
      default:
        this._send(client, {
          type: 'error',
          code: 'UNKNOWN_TYPE',
          message: `Unknown message type: ${String(msg.type).slice(0, 32)}`,
        });
    }
  }

  _checkRoomActionLimit(client) {
    const now = Date.now();
    if (now - client.roomActionWindowStart >= 10000) {
      client.roomActionWindowStart = now;
      client.roomActionCount = 0;
    }
    client.roomActionCount += 1;
    if (client.roomActionCount > this.maxRoomActionsPer10s) {
      this._send(client, {
        type: 'error',
        code: 'RATE_LIMITED',
        message: 'Too many room requests; please wait a few seconds',
      });
      return false;
    }
    return true;
  }

  _onCreateRoom(client, msg) {
    if (!this._checkRoomActionLimit(client)) return;
    this._leaveCurrentRoom(client, true);
    this._removeFromQueue(client);

    if (this.rooms.size >= this.maxRooms) {
      this._send(client, {
        type: 'error',
        code: 'SERVER_BUSY',
        message: 'Server room capacity reached; try again shortly',
      });
      return;
    }

    const randomFaction = msg.faction === 'random';
    const faction = normalizeFaction(msg.faction);
    const randomMap = msg.mapId === 'random';
    const mapId = normalizeMap(msg.mapId);
    let code;
    try {
      code = generateRoomCode(this.rooms);
    } catch {
      this._send(client, {
        type: 'error',
        code: 'SERVER_BUSY',
        message: 'Server room capacity reached; try again shortly',
      });
      return;
    }

    const room = {
      code,
      mapId,
      randomMap,
      clients: [client, null],
      world: null,
      interval: null,
      rematchVotes: new Set(),
      isQuickMatch: false,
      createdAt: Date.now(),
    };

    this.rooms.set(code, room);
    client.roomCode = code;
    client.team = 0;
    client.faction = faction;
    client.randomFaction = randomFaction;

    this._send(client, {
      type: 'room_created',
      code,
      team: 0,
      faction,
      mapId,
    });
  }

  _onJoinRoom(client, msg) {
    if (!this._checkRoomActionLimit(client)) return;
    const code = normalizeCode(msg.code);
    if (!/^[A-Z]{4}$/.test(code)) {
      this._send(client, {
        type: 'error',
        code: 'ROOM_NOT_FOUND',
        message: 'Invalid room code',
      });
      return;
    }
    const room = this.rooms.get(code);
    if (!room) {
      this._send(client, {
        type: 'error',
        code: 'ROOM_NOT_FOUND',
        message: `Room "${code}" was not found`,
      });
      return;
    }
    if (room.clients[0] === client || room.clients[1] === client) {
      return;
    }
    if (room.clients[1] !== null || !room.clients[0]) {
      this._send(client, {
        type: 'error',
        code: 'ROOM_FULL',
        message: `Room "${code}" is already full`,
      });
      return;
    }

    this._leaveCurrentRoom(client, true);
    this._removeFromQueue(client);

    const randomFaction = msg.faction === 'random';
    const faction = normalizeFaction(msg.faction);
    room.clients[1] = client;
    client.roomCode = room.code;
    client.team = 1;
    client.faction = faction;
    client.randomFaction = randomFaction;

    this._send(client, {
      type: 'room_joined',
      code: room.code,
      team: 1,
      faction,
      mapId: room.mapId,
    });

    this._startMatch(room);
  }

  _onQuickMatch(client, msg) {
    if (!this._checkRoomActionLimit(client)) return;
    this._leaveCurrentRoom(client, true);
    this._removeFromQueue(client);

    const randomFaction = msg.faction === 'random';
    const faction = normalizeFaction(msg.faction);
    client.faction = faction;
    client.randomFaction = randomFaction;

    // Check room capacity BEFORE popping opponent so a queued player is never silently dropped
    if (this.rooms.size >= this.maxRooms) {
      this._send(client, {
        type: 'error',
        code: 'SERVER_BUSY',
        message: 'Server room capacity reached; try again shortly',
      });
      return;
    }

    // Pop first still-connected waiting opponent
    let opponent = null;
    while (this.quickMatchQueue.length > 0) {
      const candidate = this.quickMatchQueue.shift();
      if (candidate && candidate !== client && !candidate.closed && !candidate.ws.closed) {
        candidate.inQueue = false;
        opponent = candidate;
        break;
      }
    }

    if (!opponent) {
      if (this.quickMatchQueue.length >= this.maxQueueSize) {
        this._send(client, {
          type: 'error',
          code: 'SERVER_BUSY',
          message: 'Matchmaking queue is full; try again shortly',
        });
        return;
      }
      client.inQueue = true;
      client.queuedAt = Date.now();
      this.quickMatchQueue.push(client);
      this._send(client, {
        type: 'quick_match_queued',
        faction,
        mapId: 'random',
      });
      return;
    }

    // Quick Match always picks a random arena map
    const chosenMapId = getRandomMapId();
    const waitMs = opponent.queuedAt ? Math.max(0, Date.now() - opponent.queuedAt) : 0;
    opponent.queuedAt = 0;
    let code;
    try {
      code = generateRoomCode(this.rooms);
    } catch {
      opponent.inQueue = true;
      opponent.queuedAt = Date.now() - waitMs;
      this.quickMatchQueue.unshift(opponent);
      this._send(client, {
        type: 'error',
        code: 'SERVER_BUSY',
        message: 'Server room capacity reached; try again shortly',
      });
      return;
    }
    const room = {
      code,
      mapId: chosenMapId,
      clients: [opponent, client],
      world: null,
      interval: null,
      rematchVotes: new Set(),
      isQuickMatch: true,
      createdAt: Date.now(),
    };

    this.analytics?.recordEvent?.({
      clientId: `room_${code}`,
      eventName: 'mp_quick_match_matched',
      props: {
        waitMs,
        mapId: chosenMapId,
      },
    });

    this.rooms.set(code, room);
    opponent.roomCode = code;
    opponent.team = 0;
    client.roomCode = code;
    client.team = 1;

    this._send(opponent, {
      type: 'room_joined',
      code,
      team: 0,
      faction: opponent.faction,
      mapId: room.mapId,
    });
    this._send(client, {
      type: 'room_joined',
      code,
      team: 1,
      faction: client.faction,
      mapId: room.mapId,
    });

    this._startMatch(room);
  }

  _startMatch(room) {
    this._stopRoomLoop(room);

    const c0 = room.clients[0];
    const c1 = room.clients[1];
    if (!c0 || !c1) return;

    const team0Faction = normalizeFaction(c0.faction);
    const team1Faction = normalizeFaction(c1.faction);

    room.world = new GameWorld({
      team0Faction,
      team1Faction,
      mapId: room.mapId,
    });
    room.matchUid = randomUUID();
    room.analyticsRecorded = false;
    room.endedAt = null;
    room.rematchVotes.clear();

    const startBase = {
      type: 'match_start',
      code: room.code,
      mapId: room.mapId,
      team0Faction,
      team1Faction,
    };

    this._send(c0, { ...startBase, team: 0 });
    this._send(c1, { ...startBase, team: 1 });

    // Send initial team-filtered snapshots immediately
    this._broadcastTeamSnapshots(room);

    room.interval = setInterval(() => {
      this._tickRoom(room);
    }, TICK_MS);
    room.interval.unref?.();
  }

  _recordRoomMatchEnd(room, override = null) {
    if (!this.analytics || !room || !room.world || room.analyticsRecorded) return;
    room.analyticsRecorded = true;
    const summary = room.world.getMatchTelemetry();
    const c0 = room.clients[0];
    const c1 = room.clients[1];
    this.analytics.recordMatch(
      {
        matchUid: room.matchUid || randomUUID(),
        mode: room.isQuickMatch ? '1v1_quick' : '1v1_room',
        mapRandom: Boolean(room.isQuickMatch || room.randomMap),
        team0Random: Boolean(c0?.randomFaction),
        team1Random: Boolean(c1?.randomFaction),
        ...summary,
        ...(override || {}),
      },
      { source: 'server' }
    );
  }

  _tickRoom(room) {
    if (!room.world || !room.clients[0] || !room.clients[1]) {
      this._stopRoomLoop(room);
      return;
    }

    room.world.update(TICK_DT);
    this._broadcastTeamSnapshots(room);

    if (room.world.status === 'ended') {
      room.endedAt = Date.now();
      this._recordRoomMatchEnd(room);
      this._stopRoomLoop(room);
    }
  }

  _prepareWireSnapshot(snap) {
    if (!snap || !snap.fogGrid) return snap;
    const { fogGrid, ...rest } = snap;
    return {
      ...rest,
      fogGridLen: fogGrid.length,
      fogGridB64: packFogGridBase64(fogGrid),
    };
  }

  _broadcastTeamSnapshots(room) {
    if (!room.world) return;
    const c0 = room.clients[0];
    const c1 = room.clients[1];
    const isEnded = room.world.status === 'ended';

    if (
      c0 &&
      !c0.closed &&
      !c0.ws.closed &&
      (isEnded || (c0.ws.socket?.writableLength || 0) < MAX_SEND_BUFFER * 0.5)
    ) {
      const snap0 = this._prepareWireSnapshot(room.world.serializeForTeam(0));
      this._send(c0, { type: 'state', snapshot: snap0 });
    }
    if (
      c1 &&
      !c1.closed &&
      !c1.ws.closed &&
      (isEnded || (c1.ws.socket?.writableLength || 0) < MAX_SEND_BUFFER * 0.5)
    ) {
      const snap1 = this._prepareWireSnapshot(room.world.serializeForTeam(1));
      this._send(c1, { type: 'state', snapshot: snap1 });
    }
  }

  _onCommand(client, msg) {
    if (!client.roomCode || (client.team !== 0 && client.team !== 1)) {
      this._send(client, { type: 'cmd_ack', ok: false, reason: 'not_in_match' });
      return;
    }
    const room = this.rooms.get(client.roomCode);
    if (!room || !room.world) {
      this._send(client, { type: 'cmd_ack', ok: false, reason: 'match_not_started' });
      return;
    }
    if (room.world.status === 'ended') {
      this._send(client, { type: 'cmd_ack', ok: false, reason: 'match_ended' });
      return;
    }
    if (room.clients[client.team] !== client) {
      this._send(client, { type: 'cmd_ack', ok: false, reason: 'invalid_team_ownership' });
      return;
    }
    if (!msg.cmd || typeof msg.cmd !== 'object') {
      this._send(client, { type: 'cmd_ack', ok: false, reason: 'invalid_command' });
      return;
    }

    const result = room.world.applyPlayerCommand(client.team, msg.cmd);
    let ok = true;
    let reason = null;
    if (typeof result === 'boolean') {
      ok = result;
      reason = ok ? null : 'rejected';
    } else if (result && typeof result === 'object' && 'ok' in result) {
      ok = Boolean(result.ok);
      reason = result.reason ?? null;
    }

    this._send(client, { type: 'cmd_ack', ok, reason });

    if (room.world.status === 'ended') {
      room.endedAt = Date.now();
      this._recordRoomMatchEnd(room);
      this._broadcastTeamSnapshots(room);
      this._stopRoomLoop(room);
    }
  }

  _onRematchVote(client) {
    if (!client.roomCode || (client.team !== 0 && client.team !== 1)) return;
    const room = this.rooms.get(client.roomCode);
    if (!room || !room.clients[0] || !room.clients[1]) return;
    if (!room.world || room.world.status !== 'ended') return;
    if (room.rematchVotes.has(client.team)) return;

    room.rematchVotes.add(client.team);
    const other = room.clients[1 - client.team];
    if (other && !other.closed) {
      this._send(other, { type: 'rematch_voted', team: client.team });
    }

    if (room.rematchVotes.has(0) && room.rematchVotes.has(1)) {
      if (room.isQuickMatch || room.randomMap) {
        room.mapId = getRandomMapId(Math.random, room.mapId);
      }
      for (const c of room.clients) {
        if (c?.randomFaction) {
          c.faction = getRandomFactionId(Math.random, c.faction);
        }
      }
      this._startMatch(room);
    }
  }

  _stopRoomLoop(room) {
    if (room.interval) {
      clearInterval(room.interval);
      room.interval = null;
    }
  }

  _removeFromQueue(client, recordCancel = false) {
    if (!client.inQueue) return;
    const waitMs = client.queuedAt ? Math.max(0, Date.now() - client.queuedAt) : 0;
    client.inQueue = false;
    client.queuedAt = 0;
    this.quickMatchQueue = this.quickMatchQueue.filter((c) => c !== client);
    if (recordCancel) {
      this.analytics?.recordEvent?.({
        clientId: 'server_queue',
        eventName: 'mp_quick_match_cancelled',
        props: { waitMs },
      });
    }
  }

  _leaveCurrentRoom(client, notifyOpponent) {
    if (!client.roomCode) return;
    const room = this.rooms.get(client.roomCode);
    client.roomCode = null;
    const prevTeam = client.team;
    client.team = null;

    if (!room) return;
    this._stopRoomLoop(room);

    const matchWasPlaying = Boolean(room.world && room.world.status === 'playing');
    if (matchWasPlaying && (prevTeam === 0 || prevTeam === 1)) {
      this._recordRoomMatchEnd(room, {
        winnerTeam: 1 - prevTeam,
        winReason: 'disconnect',
      });
    }

    if (prevTeam === 0 || prevTeam === 1) {
      if (room.clients[prevTeam] === client) {
        room.clients[prevTeam] = null;
      }
    }

    const other = room.clients[0] || room.clients[1];
    if (other && !other.closed && !other.ws.closed) {
      const otherTeam = other.team;
      other.roomCode = null;
      other.team = null;
      if (notifyOpponent) {
        this._send(other, {
          type: 'opponent_left',
          code: room.code,
          ...(matchWasPlaying ? { winnerTeam: otherTeam, winReason: 'disconnect' } : {}),
        });
      }
    }

    this.rooms.delete(room.code);
  }

  _handleDisconnect(client) {
    if (client.closed) return;
    client.closed = true;
    this.clients.delete(client);
    const ip = client.remoteIp || 'unknown';
    const nextIpCount = (this._ipCounts.get(ip) || 1) - 1;
    if (nextIpCount <= 0) {
      this._ipCounts.delete(ip);
    } else {
      this._ipCounts.set(ip, nextIpCount);
    }
    this._removeFromQueue(client, true);
    this._leaveCurrentRoom(client, true);
  }

  closeAll() {
    if (this._pingInterval) {
      clearInterval(this._pingInterval);
      this._pingInterval = null;
    }
    for (const room of this.rooms.values()) {
      this._stopRoomLoop(room);
    }
    this.rooms.clear();
    this.quickMatchQueue = [];
    this._ipCounts.clear();

    for (const client of Array.from(this.clients)) {
      client.closed = true;
      client.roomCode = null;
      client.team = null;
      try {
        client.ws.close(1001, 'Server shutting down');
      } catch {
        // Ignore close errors during shutdown
      }
    }
    this.clients.clear();
  }
}
