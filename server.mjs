import http from 'node:http';
import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { formatPatternsLiteral, sanitizeMusicPatterns } from './src/audio/MusicPatterns.js';
import { upgradeWebSocket } from './src/net/WsProtocol.js';
import { MultiplayerRooms } from './src/net/MultiplayerRooms.js';

const gzipAsync = promisify(gzip);
const COMPRESSIBLE_EXTS = new Set(['.html', '.css', '.js', '.mjs', '.json', '.webmanifest', '.svg']);

const SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
});

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.webm': 'audio/webm',
});

const AUDIO_EXT_PRIORITY = Object.freeze(['.ogg', '.mp3', '.m4a', '.wav', '.webm']);
const AUDIO_EXT_SET = new Set(AUDIO_EXT_PRIORITY);

const ALLOWED_EXACT_PATHS = new Set([
  '/',
  '/index.html',
  '/old-resources',
  '/old-resources/',
  '/manifest.webmanifest',
  '/sw.js',
  '/balance.js',
]);
const DEV_TOOL_EXACT_PATHS = new Set(['/tools/soundboard.html', '/tools/soundboard.js']);
const ALLOWED_PREFIXES = ['/styles/', '/src/', '/assets/', '/old-resources/'];

function isAllowedStaticPath(pathname, enableDevTools = false) {
  if (ALLOWED_EXACT_PATHS.has(pathname)) return true;
  if (enableDevTools && DEV_TOOL_EXACT_PATHS.has(pathname)) return true;
  return ALLOWED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function resolveSafePath(rootDir, pathname, enableDevTools = false) {
  if (!pathname || pathname.includes('\0') || pathname.includes('\\')) {
    return null;
  }

  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }

  if (decoded.includes('\0') || decoded.includes('\\')) {
    return null;
  }

  const segments = decoded.split('/');
  if (segments.some((seg) => seg === '..' || seg === '.')) {
    return null;
  }

  if (!isAllowedStaticPath(decoded, enableDevTools)) {
    return null;
  }

  const relativePath =
    decoded === '/'
      ? 'index.html'
      : decoded === '/old-resources' || decoded === '/old-resources/'
        ? 'old-resources/index.html'
        : decoded.slice(1);
  const resolvedRoot = path.resolve(rootDir);
  const resolvedFile = path.resolve(resolvedRoot, relativePath);
  const rel = path.relative(resolvedRoot, resolvedFile);

  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }

  return resolvedFile;
}

async function scanAudioDir(rootDir, subDir) {
  const dirPath = path.resolve(rootDir, 'assets', 'audio', subDir);
  const map = {};
  try {
    const entries = await readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!AUDIO_EXT_SET.has(ext)) continue;
      const stem = path.basename(entry.name, path.extname(entry.name)).toLowerCase();
      if (!/^[a-z0-9_-]{1,48}$/.test(stem)) continue;
      if (!map[stem]) map[stem] = [];
      map[stem].push(`/assets/audio/${subDir}/${entry.name}`);
    }
    for (const stem of Object.keys(map)) {
      map[stem].sort((a, b) => {
        const ea = AUDIO_EXT_PRIORITY.indexOf(path.extname(a).toLowerCase());
        const eb = AUDIO_EXT_PRIORITY.indexOf(path.extname(b).toLowerCase());
        return ea - eb;
      });
    }
  } catch {
    // Optional folder doesn't exist yet
  }
  return map;
}

export function createAppServer({ rootDir, allowedOrigins, roomLimits, enableDevTools = false } = {}) {
  const baseDir = rootDir
    ? path.resolve(rootDir)
    : path.dirname(fileURLToPath(import.meta.url));
  const rooms = new MultiplayerRooms(roomLimits);
  const presenceMap = new Map(); // sid -> { exp, gen }
  const staticCache = new Map(); // fileReal -> { etag, raw, gzipped }
  const MAX_STATIC_CACHE_ENTRIES = 64;
  const PRESENCE_TTL_MS = 45000;
  const MAX_PRESENCE_ENTRIES = 2000;
  const SID_RE = /^[A-Za-z0-9_-]{8,40}$/;

  function prunePresence(now) {
    for (const [sid, entry] of presenceMap) {
      if (entry.exp <= now) presenceMap.delete(sid);
    }
  }

  const server = http.createServer(async (req, res) => {
    const method = req.method || 'GET';
    const rawUrl = req.url || '/';
    if (rawUrl.length > 2048) {
      res.writeHead(414, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      res.end('URI Too Long');
      return;
    }
    const qIdx = rawUrl.indexOf('?');
    const rawPathname = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);

    if (enableDevTools && method === 'POST' && rawPathname === '/api/dev/music-patterns') {
      try {
        const chunks = [];
        let total = 0;
        for await (const chunk of req) {
          total += chunk.length;
          if (total > 65536) {
            res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8', ...SECURITY_HEADERS });
            res.end(JSON.stringify({ ok: false, error: 'Payload too large' }));
            return;
          }
          chunks.push(chunk);
        }
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const sanitized = sanitizeMusicPatterns(parsed?.patterns ?? parsed);
        const targetFile = path.resolve(baseDir, 'src', 'audio', 'MusicPatterns.js');
        const currentSrc = await readFile(targetFile, 'utf8');
        const patternBlockRe = /export const DEFAULT_MUSIC_PATTERNS = Object\.freeze\(\{[\s\S]*?\r?\n\}\);/;
        if (!patternBlockRe.test(currentSrc)) {
          throw new Error('Could not locate DEFAULT_MUSIC_PATTERNS block');
        }
        const replacement = formatPatternsLiteral(sanitized);
        const nextSrc = currentSrc.replace(patternBlockRe, replacement);
        await writeFile(targetFile, nextSrc, 'utf8');
        const payload = Buffer.from(JSON.stringify({ ok: true, patterns: sanitized }), 'utf8');
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': payload.length,
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        });
        res.end(payload);
      } catch (err) {
        const payload = Buffer.from(
          JSON.stringify({ ok: false, error: err?.message || 'Failed to save patterns' }),
          'utf8'
        );
        res.writeHead(400, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': payload.length,
          ...SECURITY_HEADERS,
        });
        res.end(payload);
      }
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      res.end('Method Not Allowed');
      return;
    }

    if (rawPathname === '/api/presence') {
      const now = Date.now();
      prunePresence(now);
      const queryStr = qIdx === -1 ? '' : rawUrl.slice(qIdx + 1);
      const params = new URLSearchParams(queryStr);
      const sid = params.get('sid') || '';
      const rawGen = params.get('gen');
      const parsedGen = rawGen !== null ? Number.parseInt(rawGen, 10) : 0;
      const gen = Number.isFinite(parsedGen) && parsedGen > 0 ? parsedGen : 0;
      if (SID_RE.test(sid)) {
        const existing = presenceMap.get(sid);
        if (params.get('leave') === '1') {
          if (!existing || gen === 0 || gen >= existing.gen) {
            presenceMap.delete(sid);
          }
        } else if (existing || presenceMap.size < MAX_PRESENCE_ENTRIES) {
          const nextGen = existing ? Math.max(existing.gen, gen) : gen;
          presenceMap.set(sid, { exp: now + PRESENCE_TTL_MS, gen: nextGen });
        }
      }
      const online = Math.max(presenceMap.size, rooms.clients.size);
      const payload = Buffer.from(JSON.stringify({ ok: true, online }), 'utf8');
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': payload.length,
        'Cache-Control': 'no-store',
        ...SECURITY_HEADERS,
      });
      res.end(method === 'HEAD' ? undefined : payload);
      return;
    }

    if (rawPathname === '/api/audio-manifest') {
      const [music, stingers] = await Promise.all([
        scanAudioDir(baseDir, 'music'),
        scanAudioDir(baseDir, 'stingers'),
      ]);
      const payload = Buffer.from(JSON.stringify({ ok: true, music, stingers }), 'utf8');
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': payload.length,
        'Cache-Control': 'no-store',
        ...SECURITY_HEADERS,
      });
      res.end(method === 'HEAD' ? undefined : payload);
      return;
    }

    if (rawPathname === '/health') {
      const payload = Buffer.from(
        JSON.stringify({
          ok: true,
          rooms: rooms.rooms.size,
          clients: rooms.clients.size,
          uptimeSec: Math.round(process.uptime()),
        }),
        'utf8'
      );
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': payload.length,
        'Cache-Control': 'no-store',
        ...SECURITY_HEADERS,
      });
      res.end(method === 'HEAD' ? undefined : payload);
      return;
    }

    const filePath = resolveSafePath(baseDir, rawPathname, enableDevTools);
    if (!filePath) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      res.end('Not Found');
      return;
    }

    try {
      const [baseReal, fileReal] = await Promise.all([realpath(baseDir), realpath(filePath)]);
      const relReal = path.relative(baseReal, fileReal);
      if (!relReal || relReal.startsWith('..') || path.isAbsolute(relReal)) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
        res.end('Not Found');
        return;
      }

      const info = await stat(fileReal);
      if (!info.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(fileReal).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const etag = `W/"${info.size}-${Math.trunc(info.mtimeMs)}"`;

      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, {
          ETag: etag,
          'Cache-Control': 'no-cache',
          Vary: 'Accept-Encoding',
          ...SECURITY_HEADERS,
        });
        res.end();
        return;
      }

      let cached = staticCache.get(fileReal);
      if (!cached || cached.etag !== etag) {
        const raw = await readFile(fileReal);
        let gzipped = null;
        if (COMPRESSIBLE_EXTS.has(ext) && raw.length >= 1024) {
          const compressed = await gzipAsync(raw, { level: 6 });
          if (compressed.length < raw.length) {
            gzipped = compressed;
          }
        }
        cached = { etag, raw, gzipped };
        if (staticCache.size >= MAX_STATIC_CACHE_ENTRIES) {
          const oldestKey = staticCache.keys().next().value;
          if (oldestKey !== undefined) staticCache.delete(oldestKey);
        }
        staticCache.set(fileReal, cached);
      }

      const acceptEncoding = String(req.headers['accept-encoding'] || '').toLowerCase();
      const useGzip = Boolean(cached.gzipped) && /\bgzip\b/.test(acceptEncoding);
      const body = useGzip ? cached.gzipped : cached.raw;
      const headers = {
        'Content-Type': contentType,
        'Content-Length': body.length,
        ETag: etag,
        'Cache-Control': 'no-cache',
        Vary: 'Accept-Encoding',
        ...SECURITY_HEADERS,
      };
      if (useGzip) {
        headers['Content-Encoding'] = 'gzip';
      }

      res.writeHead(200, headers);
      res.end(method === 'HEAD' ? undefined : body);
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
        res.end('Not Found');
        return;
      }
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      res.end('Internal Server Error');
    }
  });

  server.headersTimeout = 10000;
  server.requestTimeout = 15000;
  server.keepAliveTimeout = 5000;

  server.on('upgrade', (req, socket, head) => {
    const rawUrl = req.url || '/';
    const qIdx = rawUrl.indexOf('?');
    const pathname = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);

    if (pathname !== '/ws') {
      socket.destroy();
      return;
    }

    const remoteIp = req.socket?.remoteAddress || 'unknown';
    if (!rooms.canAcceptConnection(remoteIp)) {
      if (socket.writable) {
        socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
      } else {
        socket.destroy();
      }
      return;
    }

    const ws = upgradeWebSocket(req, socket, head, { allowedOrigins });
    if (ws) {
      rooms.handleConnection(ws, remoteIp);
    }
  });

  server.on('close', () => {
    rooms.closeAll();
  });

  return { server, rooms };
}

function getLanIpv4Addresses() {
  const ifaces = os.networkInterfaces();
  const addresses = [];
  for (const entries of Object.values(ifaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

const thisFile = fileURLToPath(import.meta.url);
const entryFile = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isDirectRun =
  Boolean(entryFile) &&
  (process.platform === 'win32'
    ? entryFile.toLowerCase() === thisFile.toLowerCase()
    : entryFile === thisFile);

if (isDirectRun) {
  const port = Number(process.env.PORT) || 8080;
  const { server, rooms } = createAppServer();
  server.listen(port, '0.0.0.0', () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log(`Starfront server listening on:`);
    console.log(`  Local: http://127.0.0.1:${actualPort}`);
    for (const ip of getLanIpv4Addresses()) {
      console.log(`  LAN:   http://${ip}:${actualPort}`);
    }
  });

  const shutdown = (signal) => {
    console.log(`Received ${signal}, shutting down Starfront server...`);
    rooms.closeAll();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
