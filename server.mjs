import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { upgradeWebSocket } from './src/net/WsProtocol.js';
import { MultiplayerRooms } from './src/net/MultiplayerRooms.js';

const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
});

const ALLOWED_EXACT_PATHS = new Set([
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/sw.js',
  '/balance.js',
]);
const ALLOWED_PREFIXES = ['/styles/', '/src/', '/assets/'];

function isAllowedStaticPath(pathname) {
  if (ALLOWED_EXACT_PATHS.has(pathname)) return true;
  return ALLOWED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function resolveSafePath(rootDir, pathname) {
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

  if (!isAllowedStaticPath(decoded)) {
    return null;
  }

  const relativePath = decoded === '/' ? 'index.html' : decoded.slice(1);
  const resolvedRoot = path.resolve(rootDir);
  const resolvedFile = path.resolve(resolvedRoot, relativePath);
  const rel = path.relative(resolvedRoot, resolvedFile);

  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return null;
  }

  return resolvedFile;
}

export function createAppServer({ rootDir } = {}) {
  const baseDir = rootDir
    ? path.resolve(rootDir)
    : path.dirname(fileURLToPath(import.meta.url));
  const rooms = new MultiplayerRooms();

  const server = http.createServer(async (req, res) => {
    const method = req.method || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    const rawUrl = req.url || '/';
    const qIdx = rawUrl.indexOf('?');
    const rawPathname = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);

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
      });
      res.end(method === 'HEAD' ? undefined : payload);
      return;
    }

    const filePath = resolveSafePath(baseDir, rawPathname);
    if (!filePath) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    try {
      const info = await stat(filePath);
      if (!info.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const body = await readFile(filePath);

      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': body.length,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(method === 'HEAD' ? undefined : body);
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
    }
  });

  server.on('upgrade', (req, socket, head) => {
    const rawUrl = req.url || '/';
    const qIdx = rawUrl.indexOf('?');
    const pathname = qIdx === -1 ? rawUrl : rawUrl.slice(0, qIdx);

    if (pathname !== '/ws') {
      socket.destroy();
      return;
    }

    const ws = upgradeWebSocket(req, socket, head);
    if (ws) {
      rooms.handleConnection(ws);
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
