import { GameWorld } from '../sim/GameWorld.js';
import { FACTIONS } from '../data/factions.js';
import { MAPS } from '../data/maps.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // Excludes O and I to prevent O/0 and I/1 confusion
const TICK_MS = 50; // 20 Hz simulation loop
const TICK_DT = 0.05;
const PING_INTERVAL_MS = 25000; // Keep WebSocket connections alive through cloud reverse proxies

function normalizeFaction(factionId) {
  return factionId && FACTIONS[factionId] ? factionId : 'vanguard';
}

function normalizeMap(mapId) {
  return mapId && MAPS[mapId] ? mapId : 'twin_bridges';
}

function normalizeCode(code) {
  return String(code ?? '').trim().toUpperCase();
}

function generateRoomCode(existingRooms) {
  for (let attempt = 0; attempt < 256; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!existingRooms.has(code)) {
      return code;
    }
  }
  throw new Error('Failed to allocate unique room code');
}

export class MultiplayerRooms {
  constructor() {
    this.rooms = new Map(); // code -> room
    this.clients = new Set(); // active client states
    this.quickMatchQueue = []; // array of clientState

    this._pingInterval = setInterval(() => {
      for (const client of this.clients) {
        if (!client.closed && !client.ws.closed) {
          try {
            client.ws.ping();
          } catch {
            this._handleDisconnect(client);
          }
        }
      }
    }, PING_INTERVAL_MS);
    this._pingInterval.unref?.();
  }

  handleConnection(ws) {
    const client = {
      ws,
      roomCode: null,
      team: null,
      faction: 'vanguard',
      inQueue: false,
      closed: false,
    };
    this.clients.add(client);

    ws.on('message', (raw) => {
      if (client.closed) return;
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        this._send(client, { type: 'error', code: 'BAD_JSON', message: 'Invalid JSON payload' });
        return;
      }
      if (!msg || typeof msg !== 'object') {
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
          message: `Unknown message type: ${String(msg.type)}`,
        });
    }
  }

  _onCreateRoom(client, msg) {
    this._leaveCurrentRoom(client, true);
    this._removeFromQueue(client);

    const faction = normalizeFaction(msg.faction);
    const mapId = normalizeMap(msg.mapId);
    const code = generateRoomCode(this.rooms);

    const room = {
      code,
      mapId,
      clients: [client, null],
      world: null,
      interval: null,
      rematchVotes: new Set(),
      isQuickMatch: false,
    };

    this.rooms.set(code, room);
    client.roomCode = code;
    client.team = 0;
    client.faction = faction;

    this._send(client, {
      type: 'room_created',
      code,
      team: 0,
      faction,
      mapId,
    });
  }

  _onJoinRoom(client, msg) {
    const code = normalizeCode(msg.code);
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

    const faction = normalizeFaction(msg.faction);
    room.clients[1] = client;
    client.roomCode = room.code;
    client.team = 1;
    client.faction = faction;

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
    this._leaveCurrentRoom(client, true);
    this._removeFromQueue(client);

    const faction = normalizeFaction(msg.faction);
    const mapId = normalizeMap(msg.mapId);
    client.faction = faction;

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
      client.inQueue = true;
      client.queuedMapId = mapId;
      this.quickMatchQueue.push(client);
      this._send(client, {
        type: 'quick_match_queued',
        faction,
        mapId,
      });
      return;
    }

    const chosenMapId = opponent.queuedMapId || mapId;
    const code = generateRoomCode(this.rooms);
    const room = {
      code,
      mapId: chosenMapId,
      clients: [opponent, client],
      world: null,
      interval: null,
      rematchVotes: new Set(),
      isQuickMatch: true,
    };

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

  _tickRoom(room) {
    if (!room.world || !room.clients[0] || !room.clients[1]) {
      this._stopRoomLoop(room);
      return;
    }

    room.world.update(TICK_DT);
    this._broadcastTeamSnapshots(room);

    if (room.world.status === 'ended') {
      this._stopRoomLoop(room);
    }
  }

  _broadcastTeamSnapshots(room) {
    if (!room.world) return;
    const c0 = room.clients[0];
    const c1 = room.clients[1];

    if (c0 && !c0.closed && !c0.ws.closed) {
      const snap0 = room.world.serializeForTeam(0);
      this._send(c0, { type: 'state', snapshot: snap0 });
    }
    if (c1 && !c1.closed && !c1.ws.closed) {
      const snap1 = room.world.serializeForTeam(1);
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
  }

  _onRematchVote(client) {
    if (!client.roomCode || (client.team !== 0 && client.team !== 1)) return;
    const room = this.rooms.get(client.roomCode);
    if (!room || !room.clients[0] || !room.clients[1]) return;

    room.rematchVotes.add(client.team);
    const other = room.clients[1 - client.team];
    if (other && !other.closed) {
      this._send(other, { type: 'rematch_voted', team: client.team });
    }

    if (room.rematchVotes.has(0) && room.rematchVotes.has(1)) {
      this._startMatch(room);
    }
  }

  _stopRoomLoop(room) {
    if (room.interval) {
      clearInterval(room.interval);
      room.interval = null;
    }
  }

  _removeFromQueue(client) {
    if (!client.inQueue) return;
    client.inQueue = false;
    this.quickMatchQueue = this.quickMatchQueue.filter((c) => c !== client);
  }

  _leaveCurrentRoom(client, notifyOpponent) {
    if (!client.roomCode) return;
    const room = this.rooms.get(client.roomCode);
    client.roomCode = null;
    const prevTeam = client.team;
    client.team = null;

    if (!room) return;
    this._stopRoomLoop(room);

    if (prevTeam === 0 || prevTeam === 1) {
      if (room.clients[prevTeam] === client) {
        room.clients[prevTeam] = null;
      }
    }

    const other = room.clients[0] || room.clients[1];
    if (other && !other.closed && !other.ws.closed) {
      other.roomCode = null;
      other.team = null;
      if (notifyOpponent) {
        this._send(other, { type: 'opponent_left', code: room.code });
      }
    }

    this.rooms.delete(room.code);
  }

  _handleDisconnect(client) {
    if (client.closed) return;
    client.closed = true;
    this.clients.delete(client);
    this._removeFromQueue(client);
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
