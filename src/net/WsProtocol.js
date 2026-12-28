import { createHash } from 'node:crypto';

export const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const MAX_FRAME_PAYLOAD = 64 * 1024; // 64 KiB safety cap
export const MAX_FRAGMENTS = 32;
export const MAX_SEND_BUFFER = 512 * 1024;

export const OPCODE = Object.freeze({
  CONTINUATION: 0x0,
  TEXT: 0x1,
  BINARY: 0x2,
  CLOSE: 0x8,
  PING: 0x9,
  PONG: 0xa,
});

/**
 * Computes the RFC-6455 Sec-WebSocket-Accept header value.
 */
export function computeAcceptKey(secWebSocketKey) {
  return createHash('sha1')
    .update(String(secWebSocketKey).trim() + WS_GUID, 'utf8')
    .digest('base64');
}

/**
 * Encodes an unmasked server-to-client WebSocket frame.
 */
export function encodeFrame(opcode, payload = Buffer.alloc(0), fin = true) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const len = buf.length;
  const firstByte = (fin ? 0x80 : 0x00) | (opcode & 0x0f);

  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = firstByte;
    header[1] = len;
  } else if (len <= 0xffff) {
    header = Buffer.allocUnsafe(4);
    header[0] = firstByte;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = firstByte;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  return Buffer.concat([header, buf]);
}

/**
 * Encodes a UTF-8 WebSocket text frame (opcode 0x1).
 */
export function encodeTextFrame(str) {
  return encodeFrame(OPCODE.TEXT, Buffer.from(String(str), 'utf8'), true);
}

/**
 * Encodes a WebSocket close frame (opcode 0x8).
 */
export function encodeCloseFrame(code = 1000, reason = '') {
  const reasonBuf = reason ? Buffer.from(String(reason), 'utf8').subarray(0, 123) : Buffer.alloc(0);
  if (code == null) {
    return encodeFrame(OPCODE.CLOSE, Buffer.alloc(0), true);
  }
  const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
  payload.writeUInt16BE(code, 0);
  if (reasonBuf.length > 0) {
    reasonBuf.copy(payload, 2);
  }
  return encodeFrame(OPCODE.CLOSE, payload, true);
}

/**
 * Encodes a WebSocket pong frame (opcode 0xA).
 */
export function encodePongFrame(payload = Buffer.alloc(0)) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  return encodeFrame(OPCODE.PONG, buf.subarray(0, 125), true);
}

/**
 * Encodes a WebSocket ping frame (opcode 0x9).
 */
export function encodePingFrame(payload = Buffer.alloc(0)) {
  const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  return encodeFrame(OPCODE.PING, buf.subarray(0, 125), true);
}

/**
 * Incremental RFC-6455 WebSocket frame parser supporting masked frames,
 * 126/127 extended payload lengths, fragmented messages, and control frames.
 */
export class WsFrameParser {
  constructor({
    maxPayload = MAX_FRAME_PAYLOAD,
    maxFragments = MAX_FRAGMENTS,
    requireMasked = true,
    onText,
    onBinary,
    onClose,
    onPing,
    onPong,
    onError,
  } = {}) {
    this.maxPayload = maxPayload;
    this.maxFragments = maxFragments;
    this.requireMasked = Boolean(requireMasked);
    this.onText = onText || (() => {});
    this.onBinary = onBinary || (() => {});
    this.onClose = onClose || (() => {});
    this.onPing = onPing || (() => {});
    this.onPong = onPong || (() => {});
    this.onError = onError || (() => {});

    this._buffer = Buffer.alloc(0);
    this._fragmentOpcode = null;
    this._fragments = [];
    this._fragmentTotalLen = 0;
  }

  push(chunk) {
    if (!chunk || chunk.length === 0) return;
    const incoming = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    if (this._buffer.length + incoming.length > this.maxPayload * 2 + 64) {
      this._fail(new Error('WebSocket buffer exceeds maxPayload'));
      return;
    }
    this._buffer = this._buffer.length === 0 ? incoming : Buffer.concat([this._buffer, incoming]);

    while (this._buffer.length >= 2) {
      const b0 = this._buffer[0];
      const b1 = this._buffer[1];
      if ((b0 & 0x70) !== 0) {
        this._fail(new Error('Non-zero RSV bits without negotiated extension'));
        return;
      }
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this._buffer.length < offset + 2) return;
        payloadLen = this._buffer.readUInt16BE(offset);
        offset += 2;
      } else if (payloadLen === 127) {
        if (this._buffer.length < offset + 8) return;
        const bigLen = this._buffer.readBigUInt64BE(offset);
        if (bigLen > BigInt(this.maxPayload)) {
          this._fail(new Error(`WebSocket frame exceeds maxPayload (${bigLen})`));
          return;
        }
        payloadLen = Number(bigLen);
        offset += 8;
      }

      if (payloadLen > this.maxPayload) {
        this._fail(new Error(`WebSocket frame exceeds maxPayload (${payloadLen})`));
        return;
      }

      // Control frames (0x8..0xF) must not be fragmented and have payload <= 125
      if (opcode >= 0x8 && (!fin || payloadLen > 125)) {
        this._fail(new Error('Invalid WebSocket control frame'));
        return;
      }

      if (this.requireMasked && !masked) {
        this._fail(new Error('Client WebSocket frames must be masked'));
        return;
      }

      const maskLen = masked ? 4 : 0;
      const frameTotalLen = offset + maskLen + payloadLen;
      if (this._buffer.length < frameTotalLen) return;

      let payload;
      if (masked) {
        const maskKey = this._buffer.subarray(offset, offset + 4);
        const maskedData = this._buffer.subarray(offset + 4, frameTotalLen);
        payload = Buffer.allocUnsafe(payloadLen);
        for (let i = 0; i < payloadLen; i++) {
          payload[i] = maskedData[i] ^ maskKey[i & 3];
        }
      } else {
        payload = Buffer.from(this._buffer.subarray(offset, frameTotalLen));
      }

      this._buffer = this._buffer.subarray(frameTotalLen);
      this._handleFrame(fin, opcode, payload);
    }
  }

  _handleFrame(fin, opcode, payload) {
    if (opcode === OPCODE.PING) {
      this.onPing(payload);
      return;
    }
    if (opcode === OPCODE.PONG) {
      this.onPong(payload);
      return;
    }
    if (opcode === OPCODE.CLOSE) {
      let code = 1005;
      let reason = '';
      if (payload.length >= 2) {
        code = payload.readUInt16BE(0);
        reason = payload.subarray(2).toString('utf8');
      }
      this.onClose(code, reason);
      return;
    }

    if (opcode === OPCODE.TEXT || opcode === OPCODE.BINARY) {
      if (this._fragmentOpcode !== null) {
        this._fail(new Error('Received new data frame while fragmented message is incomplete'));
        return;
      }
      if (fin) {
        if (opcode === OPCODE.TEXT) {
          this.onText(payload.toString('utf8'));
        } else {
          this.onBinary(payload);
        }
      } else {
        this._fragmentOpcode = opcode;
        this._fragments = [payload];
        this._fragmentTotalLen = payload.length;
      }
      return;
    }

    if (opcode === OPCODE.CONTINUATION) {
      if (this._fragmentOpcode === null) {
        this._fail(new Error('Unexpected continuation frame'));
        return;
      }
      if (this._fragments.length >= this.maxFragments) {
        this._fail(new Error('Too many fragmented WebSocket frames'));
        return;
      }
      this._fragmentTotalLen += payload.length;
      if (this._fragmentTotalLen > this.maxPayload) {
        this._fail(new Error('Fragmented WebSocket message exceeds maxPayload'));
        return;
      }
      this._fragments.push(payload);
      if (fin) {
        const full = Buffer.concat(this._fragments, this._fragmentTotalLen);
        const origOpcode = this._fragmentOpcode;
        this._fragmentOpcode = null;
        this._fragments = [];
        this._fragmentTotalLen = 0;
        if (origOpcode === OPCODE.TEXT) {
          this.onText(full.toString('utf8'));
        } else {
          this.onBinary(full);
        }
      }
      return;
    }

    this._fail(new Error(`Unsupported WebSocket opcode: 0x${opcode.toString(16)}`));
  }

  _fail(err) {
    this._buffer = Buffer.alloc(0);
    this._fragments = [];
    this._fragmentOpcode = null;
    this._fragmentTotalLen = 0;
    this.onError(err);
  }
}

/**
 * Lightweight WebSocket connection wrapper around a Node.js net.Socket.
 */
export class WsConnection {
  constructor(socket, head = Buffer.alloc(0)) {
    this.socket = socket;
    this.closed = false;
    this._closeSent = false;
    this._pingWindowStart = Date.now();
    this._pingCount = 0;
    this._listeners = {
      message: new Set(),
      close: new Set(),
      error: new Set(),
      pong: new Set(),
    };

    this.parser = new WsFrameParser({
      maxPayload: MAX_FRAME_PAYLOAD,
      maxFragments: MAX_FRAGMENTS,
      requireMasked: true,
      onText: (text) => this._emit('message', text),
      onBinary: () => {
        this.close(1003, 'Binary frames not supported');
      },
      onPing: (payload) => {
        if (this.closed || !this.socket.writable) return;
        const now = Date.now();
        if (now - this._pingWindowStart >= 1000) {
          this._pingWindowStart = now;
          this._pingCount = 0;
        }
        this._pingCount += 1;
        if (this._pingCount > 10) {
          this.close(1008, 'Ping rate limit exceeded');
          return;
        }
        if ((this.socket.writableLength || 0) > MAX_SEND_BUFFER) {
          this.close(1008, 'Backpressure limit exceeded');
          return;
        }
        this.socket.write(encodePongFrame(payload));
      },
      onPong: (payload) => this._emit('pong', payload),
      onClose: (code, reason) => {
        if (!this._closeSent && this.socket.writable) {
          this._closeSent = true;
          this.socket.end(encodeCloseFrame(code === 1005 ? 1000 : code, reason));
        }
        this._markClosed(code, reason);
      },
      onError: (err) => {
        this._emit('error', err);
        this.close(1002, 'Protocol error');
      },
    });

    socket.on('data', (chunk) => {
      if (!this.closed) {
        this.parser.push(chunk);
      }
    });

    socket.on('error', (err) => {
      this._emit('error', err);
    });

    socket.on('close', () => {
      this._markClosed(1006, '');
    });

    if (head && head.length > 0) {
      this.parser.push(head);
    }
  }

  on(event, fn) {
    if (this._listeners[event]) {
      this._listeners[event].add(fn);
    }
    return () => this.off(event, fn);
  }

  off(event, fn) {
    this._listeners[event]?.delete(fn);
  }

  _emit(event, ...args) {
    const set = this._listeners[event];
    if (!set) return;
    for (const fn of set) {
      try {
        fn(...args);
      } catch (err) {
        if (event !== 'error') {
          this._emit('error', err);
        }
      }
    }
  }

  send(text) {
    if (this.closed || !this.socket.writable) return false;
    if ((this.socket.writableLength || 0) > MAX_SEND_BUFFER) {
      this.close(1008, 'Backpressure limit exceeded');
      return false;
    }
    this.socket.write(encodeTextFrame(text));
    return true;
  }

  sendJson(obj) {
    return this.send(JSON.stringify(obj));
  }

  ping(payload = Buffer.alloc(0)) {
    if (this.closed || !this.socket.writable) return false;
    if ((this.socket.writableLength || 0) > MAX_SEND_BUFFER) {
      this.close(1008, 'Backpressure limit exceeded');
      return false;
    }
    this.socket.write(encodePingFrame(payload));
    return true;
  }

  close(code = 1000, reason = '') {
    if (this.closed) return;
    if (!this._closeSent && this.socket.writable) {
      this._closeSent = true;
      try {
        this.socket.end(encodeCloseFrame(code, reason));
      } catch {
        this.socket.destroy();
      }
    } else if (!this.socket.destroyed) {
      this.socket.destroy();
    }
    this._markClosed(code, reason);
  }

  _markClosed(code, reason) {
    if (this.closed) return;
    this.closed = true;
    this._emit('close', code, reason);
  }
}

/**
 * Checks whether a WebSocket Origin header matches the server Host or an explicit allowlist.
 */
function isAllowedWsOrigin(req, allowedOrigins = null, trustProxy = false) {
  const rawOrigin = req.headers?.origin;
  if (!rawOrigin) return true; // Non-browser clients / same-host CLI tests omit Origin

  let originUrl;
  try {
    originUrl = new URL(String(rawOrigin));
  } catch {
    return false;
  }

  const normalizedOrigin = originUrl.origin;
  const hostHeader = String(req.headers?.host || '').trim().toLowerCase();
  const isSecure =
    Boolean(req.socket?.encrypted) ||
    (trustProxy && String(req.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase() === 'https');
  const expectedProto = isSecure ? 'https:' : 'http:';
  if (
    hostHeader &&
    originUrl.host.toLowerCase() === hostHeader &&
    (originUrl.protocol === expectedProto || (!isSecure && originUrl.protocol === 'https:'))
  ) {
    return true;
  }

  const allowList = [];
  if (Array.isArray(allowedOrigins)) {
    allowList.push(...allowedOrigins);
  }
  if (typeof process !== 'undefined' && process.env?.ALLOWED_ORIGINS) {
    allowList.push(...process.env.ALLOWED_ORIGINS.split(','));
  }

  return allowList.some((entry) => String(entry).trim() === normalizedOrigin);
}

/**
 * Performs the RFC-6455 HTTP 101 Switching Protocols handshake and returns a WsConnection,
 * or null if the upgrade request is invalid or fails Origin checks.
 */
export function upgradeWebSocket(req, socket, head = Buffer.alloc(0), { allowedOrigins, trustProxy = false } = {}) {
  const upgrade = String(req.headers?.upgrade || '').toLowerCase();
  const connection = String(req.headers?.connection || '').toLowerCase();
  const version = String(req.headers?.['sec-websocket-version'] || '').trim();
  const key = String(req.headers?.['sec-websocket-key'] || '').trim();

  if (
    upgrade !== 'websocket' ||
    !connection.includes('upgrade') ||
    version !== '13' ||
    !/^[A-Za-z0-9+/]{22}==$/.test(key)
  ) {
    if (socket.writable) {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    } else {
      socket.destroy();
    }
    return null;
  }

  if (!isAllowedWsOrigin(req, allowedOrigins, trustProxy)) {
    if (socket.writable) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    } else {
      socket.destroy();
    }
    return null;
  }

  const acceptKey = computeAcceptKey(key);
  const responseHeaders = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${acceptKey}`,
    '\r\n',
  ].join('\r\n');

  socket.setNoDelay?.(true);
  socket.write(responseHeaders);
  return new WsConnection(socket, head);
}
