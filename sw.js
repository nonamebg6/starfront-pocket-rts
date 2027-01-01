const CACHE_NAME = 'starfront-pocket-v148';

// Keep initial SW install light: precache only the core app shell & lobby essentials.
// Battle JSON bundles, faction maps, and tutorial chapter art are cached on-demand with stale-while-revalidate.
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/styles/main.css',
  '/styles/orbit-lobby.css',
  '/assets/fonts/russo-one-400.woff2',
  '/assets/fonts/exo-2-var.woff2',
  '/assets/lobby/bg-space-orbit.jpg',
  '/assets/lobby/ship-vanguard.png',
  '/assets/lobby/ship-swarm.png?v=2',
  '/assets/lobby/ship-lotus.png',
  '/assets/lobby/ship-random.png',
  '/assets/lobby/ship-1v1.png',
  '/assets/lobby/planet-twin_bridges.png',
  '/assets/lobby/planet-volcano_basin.png',
  '/assets/lobby/planet-astro_deck.png',
  '/assets/lobby/planet-random.png',
  '/manifest.webmanifest',
  '/assets/logo.png',
  '/assets/favicon.png',
  '/assets/icon-512.png',
  '/assets/icon-192.png',
  '/assets/apple-touch-icon.png',
  '/assets/icon.svg',
  '/assets/bg-space-desktop.svg',
  '/balance.js',
  '/src/main.js',
  '/src/telemetry.js',
  '/src/data/constants.js',
  '/src/data/attackTiming.js',
  '/src/data/factions.js',
  '/src/data/maps.js',
  '/src/sim/FogOfWar.js',
  '/src/sim/Pathing.js',
  '/src/sim/CombatSystem.js',
  '/src/sim/GameWorld.js',
  '/src/ai/AICommander.js',
  '/src/audio/AudioManifest.js',
  '/src/audio/MusicPatterns.js',
  '/src/audio/SynthVoices.js',
  '/src/audio/MusicEngine.js',
  '/src/audio/SoundEngine.js',
  '/src/net/NetClient.js',
  '/src/render/ArenaRenderer.js',
  '/src/render/CharacterBundleRenderer.js',
  '/src/input/InputController.js',
  '/src/ui/HUDController.js',
  '/src/ui/loading-tips.js',
  '/src/ui/Icons.js',
  '/src/ui/TutorialController.js',
  '/src/ui/orbit-art.js',
  '/src/ui/qr-code.js',
  '/src/ui/orbit-lobby.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        PRECACHE_URLS.map((url) =>
          cache.add(new Request(url, { cache: 'default' })).catch(() => null)
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/ws' || url.pathname === '/health' || url.pathname.startsWith('/api/')) return;

  // Stale-while-revalidate for static assets (/assets/) so repeat loads & battle assets are instant on mobile
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request, { ignoreVary: true });
        const netPromise = fetch(request)
          .then((netRes) => {
            if (netRes && netRes.ok) {
              cache.put(request, netRes.clone());
            }
            return netRes;
          })
          .catch(() => null);
        if (cached) {
          event.waitUntil(netPromise);
          return cached;
        }
        const netRes = await netPromise;
        return netRes || new Response('Offline', { status: 503, statusText: 'Offline' });
      })
    );
    return;
  }

  const netReq =
    request.mode === 'navigate'
      ? fetch(request.url, { cache: 'no-cache' })
      : fetch(request, { cache: 'no-cache' });

  event.respondWith(
    netReq
      .then((networkResponse) => {
        if (networkResponse && networkResponse.ok) {
          const copy = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return networkResponse;
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreVary: true });
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const fallback = await caches.match('/index.html', { ignoreVary: true });
          if (fallback) return fallback;
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      })
  );
});
