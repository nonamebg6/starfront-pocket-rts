import http from 'node:http';
import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants as zlibConstants, gzip } from 'node:zlib';
import { formatPatternsLiteral, sanitizeMusicPatterns } from './src/audio/MusicPatterns.js';
import { upgradeWebSocket } from './src/net/WsProtocol.js';
import { MultiplayerRooms } from './src/net/MultiplayerRooms.js';
import { SupabaseAnalytics } from './src/net/SupabaseAnalytics.js';

const gzipAsync = promisify(gzip);
const brotliAsync = promisify(brotliCompress);
const COMPRESSIBLE_EXTS = new Set(['.html', '.css', '.js', '.mjs', '.json', '.webmanifest', '.svg']);
const LONG_CACHE_EXTS = new Set(['.woff2', '.png', '.jpg', '.jpeg', '.webp', '.ico']);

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
  '.webp': 'image/webp',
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
const BLOCKED_EXACT_PATHS = new Set([
  '/src/net/MultiplayerRooms.js',
  '/src/net/WsProtocol.js',
  '/src/net/SupabaseAnalytics.js',
]);
const ALLOWED_PREFIXES = ['/styles/', '/src/', '/assets/', '/old-resources/'];

function isAllowedStaticPath(pathname, enableDevTools = false) {
  if (BLOCKED_EXACT_PATHS.has(pathname)) return false;
  if (ALLOWED_EXACT_PATHS.has(pathname)) return true;
  if (enableDevTools && DEV_TOOL_EXACT_PATHS.has(pathname)) return true;
  return ALLOWED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function getClientIp(req, trustProxy = false) {
  if (trustProxy) {
    const cfIp = req.headers['cf-connecting-ip'] || req.headers['true-client-ip'];
    if (typeof cfIp === 'string' && cfIp.trim()) {
      return cfIp.trim().slice(0, 64);
    }
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      const first = xff.split(',')[0].trim();
      if (first) return first.slice(0, 64);
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}

function isLocalDevRequest(req) {
  const host = String(req.headers?.host || '').trim();
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host)) {
    return false;
  }
  const ctype = String(req.headers?.['content-type'] || '').toLowerCase();
  if (!ctype.startsWith('application/json')) {
    return false;
  }
  const secFetchSite = String(req.headers?.['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }
  const origin = req.headers?.origin;
  if (origin) {
    let parsed;
    try {
      parsed = new URL(String(origin));
    } catch {
      return false;
    }
    if (parsed.protocol !== 'http:' || parsed.host.toLowerCase() !== host.toLowerCase()) {
      return false;
    }
  }
  return true;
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

function isSameOriginTelemetryRequest(req, allowedOrigins = null) {
  const secFetchSite = String(req.headers?.['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
    return false;
  }
  const origin = req.headers?.origin;
  if (origin) {
    let parsed;
    try {
      parsed = new URL(String(origin));
    } catch {
      return false;
    }
    if (Array.isArray(allowedOrigins) && allowedOrigins.includes(parsed.origin)) {
      return true;
    }
    const host = String(req.headers?.host || '').trim().toLowerCase();
    if (!host || parsed.host.toLowerCase() !== host) {
      return false;
    }
  }
  return true;
}

export function createAppServer({
  rootDir,
  allowedOrigins,
  roomLimits,
  analytics = null,
  analyticsOptions = undefined,
  enableDevTools = false,
  trustProxy = process.env.TRUST_PROXY === '1' || process.env.RENDER === 'true',
} = {}) {
  const baseDir = rootDir
    ? path.resolve(rootDir)
    : path.dirname(fileURLToPath(import.meta.url));
  const analyticsClient = analytics ?? new SupabaseAnalytics(analyticsOptions);
  const rooms = new MultiplayerRooms({ ...(roomLimits || {}), analytics: analyticsClient });
  const presenceMap = new Map(); // sid -> { exp, gen, ip }
  const presenceIpRate = new Map(); // ip -> { start, count }
  const telemetryIpRate = new Map(); // ip -> { start, count }
  const staticCache = new Map(); // fileReal -> { etag, raw, gzipped, brotli, bytes }
  let staticCacheBytes = 0;
  const MAX_STATIC_CACHE_ENTRIES = 160;
  const MAX_STATIC_CACHE_BYTES = 48 * 1024 * 1024;
  const PRESENCE_TTL_MS = 45000;
  const MAX_PRESENCE_ENTRIES = 2000;
  const MAX_PRESENCE_PER_IP = 12;
  const MAX_PRESENCE_REQ_PER_10S = 40;
  const MAX_TELEMETRY_REQ_PER_10S = 30;
  const MAX_TELEMETRY_BODY_BYTES = 16384;
  const SID_RE = /^[A-Za-z0-9_-]{8,40}$/;
  let audioManifestCache = null; // { at, payload }

  function prunePresence(now) {
    for (const [sid, entry] of presenceMap) {
      if (entry.exp <= now) presenceMap.delete(sid);
    }
    for (const [ip, rate] of presenceIpRate) {
      if (now - rate.start >= 10000) presenceIpRate.delete(ip);
    }
    for (const [ip, rate] of telemetryIpRate) {
      if (now - rate.start >= 10000) telemetryIpRate.delete(ip);
    }
  }

  function countPresenceForIp(ip) {
    let n = 0;
    for (const entry of presenceMap.values()) {
      if (entry.ip === ip) n++;
    }
    return n;
  }

  function putStaticCache(key, entry) {
    const prev = staticCache.get(key);
    if (prev) {
      staticCacheBytes -= prev.bytes;
      staticCache.delete(key);
    }
    while (
      staticCache.size >= MAX_STATIC_CACHE_ENTRIES ||
      (staticCacheBytes + entry.bytes > MAX_STATIC_CACHE_BYTES && staticCache.size > 0)
    ) {
      const oldestKey = staticCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = staticCache.get(oldestKey);
      staticCacheBytes -= oldest?.bytes || 0;
      staticCache.delete(oldestKey);
    }
    staticCache.set(key, entry);
    staticCacheBytes += entry.bytes;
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
      if (!isLocalDevRequest(req)) {
        const payload = Buffer.from(
          JSON.stringify({ ok: false, error: 'Forbidden: local JSON same-origin request required' }),
          'utf8'
        );
        res.writeHead(403, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': payload.length,
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        });
        res.end(payload);
        return;
      }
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
        const nextSrc = currentSrc.replace(patternBlockRe, () => replacement);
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

    if (method === 'POST' && rawPathname === '/api/telemetry') {
      if (!isSameOriginTelemetryRequest(req, allowedOrigins)) {
        const payload = Buffer.from(JSON.stringify({ ok: false, error: 'Forbidden' }), 'utf8');
        res.writeHead(403, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': payload.length,
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        });
        res.end(payload);
        return;
      }

      const now = Date.now();
      prunePresence(now);
      const clientIp = getClientIp(req, trustProxy);
      let ipRate = telemetryIpRate.get(clientIp);
      if (!ipRate || now - ipRate.start >= 10000) {
        ipRate = { start: now, count: 0 };
        telemetryIpRate.set(clientIp, ipRate);
      }
      ipRate.count += 1;
      if (ipRate.count > MAX_TELEMETRY_REQ_PER_10S) {
        const payload = Buffer.from(JSON.stringify({ ok: false, error: 'Rate limited' }), 'utf8');
        res.writeHead(429, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': payload.length,
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        });
        res.end(payload);
        return;
      }

      const ctype = String(req.headers?.['content-type'] || '').toLowerCase();
      if (ctype && !ctype.startsWith('application/json') && !ctype.startsWith('text/plain')) {
        const payload = Buffer.from(
          JSON.stringify({ ok: false, error: 'Unsupported content type' }),
          'utf8'
        );
        res.writeHead(415, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': payload.length,
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        });
        res.end(payload);
        return;
      }

      try {
        const chunks = [];
        let total = 0;
        for await (const chunk of req) {
          total += chunk.length;
          if (total > MAX_TELEMETRY_BODY_BYTES) {
            const payload = Buffer.from(
              JSON.stringify({ ok: false, error: 'Payload too large' }),
              'utf8'
            );
            res.writeHead(413, {
              'Content-Type': 'application/json; charset=utf-8',
              'Content-Length': payload.length,
              'Cache-Control': 'no-store',
              ...SECURITY_HEADERS,
            });
            res.end(payload);
            return;
          }
          chunks.push(chunk);
        }
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const result = analyticsClient.ingestClientBatch(parsed);
        if (!result.ok) {
          const payload = Buffer.from(
            JSON.stringify({ ok: false, error: 'Invalid telemetry payload' }),
            'utf8'
          );
          res.writeHead(400, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': payload.length,
            'Cache-Control': 'no-store',
            ...SECURITY_HEADERS,
          });
          res.end(payload);
          return;
        }
        const payload = Buffer.from(JSON.stringify(result), 'utf8');
        res.writeHead(202, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': payload.length,
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        });
        res.end(payload);
      } catch {
        const payload = Buffer.from(
          JSON.stringify({ ok: false, error: 'Malformed JSON payload' }),
          'utf8'
        );
        res.writeHead(400, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': payload.length,
          'Cache-Control': 'no-store',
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
      const clientIp = getClientIp(req, trustProxy);
      let ipRate = presenceIpRate.get(clientIp);
      if (!ipRate || now - ipRate.start >= 10000) {
        ipRate = { start: now, count: 0 };
        presenceIpRate.set(clientIp, ipRate);
      }
      ipRate.count += 1;
      if (ipRate.count > MAX_PRESENCE_REQ_PER_10S) {
        res.writeHead(429, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        });
        res.end(JSON.stringify({ ok: false, error: 'Rate limited' }));
        return;
      }

      const queryStr = qIdx === -1 ? '' : rawUrl.slice(qIdx + 1);
      const params = new URLSearchParams(queryStr);
      const sid = params.get('sid') || '';
      const rawGen = params.get('gen');
      const parsedGen = rawGen !== null ? Number.parseInt(rawGen, 10) : 0;
      const gen = Number.isFinite(parsedGen) && parsedGen > 0 ? parsedGen : 0;
      if (SID_RE.test(sid)) {
        const existing = presenceMap.get(sid);
        if (params.get('leave') === '1') {
          if (existing && existing.ip === clientIp && (gen === 0 || gen >= existing.gen)) {
            presenceMap.delete(sid);
          }
        } else if (existing) {
          if (existing.ip === clientIp) {
            const nextGen = Math.max(existing.gen, gen);
            presenceMap.set(sid, { exp: now + PRESENCE_TTL_MS, gen: nextGen, ip: clientIp });
          }
        } else if (
          presenceMap.size < MAX_PRESENCE_ENTRIES &&
          countPresenceForIp(clientIp) < MAX_PRESENCE_PER_IP
        ) {
          presenceMap.set(sid, { exp: now + PRESENCE_TTL_MS, gen, ip: clientIp });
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
      const now = Date.now();
      let payload;
      if (!enableDevTools && audioManifestCache && now - audioManifestCache.at < 5000) {
        payload = audioManifestCache.payload;
      } else {
        const [music, stingers] = await Promise.all([
          scanAudioDir(baseDir, 'music'),
          scanAudioDir(baseDir, 'stingers'),
        ]);
        payload = Buffer.from(JSON.stringify({ ok: true, music, stingers }), 'utf8');
        audioManifestCache = { at: now, payload };
      }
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
      const cacheControl = LONG_CACHE_EXTS.has(ext)
        ? 'public, max-age=604800, stale-while-revalidate=86400'
        : 'no-cache';

      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, {
          ETag: etag,
          'Cache-Control': cacheControl,
          Vary: 'Accept-Encoding',
          ...SECURITY_HEADERS,
        });
        res.end();
        return;
      }

      let cached = staticCache.get(fileReal);
      if (cached && cached.etag === etag) {
        // LRU refresh
        staticCache.delete(fileReal);
        staticCache.set(fileReal, cached);
      } else {
        const raw = await readFile(fileReal);
        let gzipped = null;
        let brotli = null;
        if (COMPRESSIBLE_EXTS.has(ext) && raw.length >= 1024) {
          const [gz, br] = await Promise.all([
            gzipAsync(raw, { level: 6 }),
            brotliAsync(raw, {
              params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 },
            }),
          ]);
          if (gz.length < raw.length) gzipped = gz;
          if (br.length < raw.length) brotli = br;
        }
        const bytes = raw.length + (gzipped?.length || 0) + (brotli?.length || 0);
        cached = { etag, raw, gzipped, brotli, bytes };
        putStaticCache(fileReal, cached);
      }

      const acceptEncoding = String(req.headers['accept-encoding'] || '').toLowerCase();
      const useBrotli = Boolean(cached.brotli) && /\bbr\b/.test(acceptEncoding);
      const useGzip = !useBrotli && Boolean(cached.gzipped) && /\bgzip\b/.test(acceptEncoding);
      const body = useBrotli ? cached.brotli : useGzip ? cached.gzipped : cached.raw;
      const headers = {
        'Content-Type': contentType,
        'Content-Length': body.length,
        ETag: etag,
        'Cache-Control': cacheControl,
        Vary: 'Accept-Encoding',
        ...SECURITY_HEADERS,
      };
      if (useBrotli) {
        headers['Content-Encoding'] = 'br';
      } else if (useGzip) {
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

    const remoteIp = getClientIp(req, trustProxy);
    if (!rooms.canAcceptConnection(remoteIp)) {
      if (socket.writable) {
        socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
      } else {
        socket.destroy();
      }
      return;
    }

    const ws = upgradeWebSocket(req, socket, head, { allowedOrigins, trustProxy });
    if (ws) {
      rooms.handleConnection(ws, remoteIp);
    }
  });

  server.on('close', () => {
    rooms.closeAll();
    analyticsClient.close().catch(() => {});
  });

  return { server, rooms, analytics: analyticsClient };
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

function loadDotEnvIfPresent(envPath) {
  if (!existsSync(envPath)) return;
  try {
    const content = readFileSync(envPath, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || process.env[key] !== undefined) continue;
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      process.env[key] = val;
    }
  } catch {
    // Ignore optional .env read errors
  }
}

if (isDirectRun) {
  loadDotEnvIfPresent(path.resolve(path.dirname(thisFile), '.env'));
  const port = Number(process.env.PORT) || 8080;
  const { server, rooms, analytics } = createAppServer();
  server.listen(port, '0.0.0.0', () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log(`Starfront server listening on:`);
    console.log(`  Local: http://127.0.0.1:${actualPort}`);
    for (const ip of getLanIpv4Addresses()) {
      console.log(`  LAN:   http://${ip}:${actualPort}`);
    }
    if (analytics.isRemoteConfigured()) {
      console.log(`  Analytics: Supabase enabled (env=${analytics.env})`);
    } else if (analytics.localLogPath) {
      console.log(`  Analytics: local log (${analytics.localLogPath})`);
    }
  });

  const shutdown = (signal) => {
    console.log(`Received ${signal}, shutting down Starfront server...`);
    rooms.closeAll();
    analytics.close().finally(() => {
      server.close(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
