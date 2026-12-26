const CACHE_NAME = 'starfront-pocket-v127';

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/styles/main.css',
  '/styles/orbit-lobby.css',
  '/assets/fonts/russo-one-400.woff2',
  '/assets/fonts/exo-2-var.woff2',
  '/assets/lobby/bg-space-orbit.jpg',
  '/assets/lobby/ship-vanguard.png',
  '/assets/lobby/ship-swarm.png',
  '/assets/lobby/ship-lotus.png',
  '/assets/lobby/ship-random.png',
  '/assets/lobby/ship-1v1.png',
  '/assets/lobby/planet-twin_bridges.png',
  '/assets/lobby/planet-volcano_basin.png',
  '/assets/lobby/planet-astro_deck.png',
  '/assets/lobby/planet-random.png',
  '/assets/lobby/planet-tut-3.png',
  '/assets/lobby/planet-tut-4.png',
  '/assets/lobby/planet-tut-5.png',
  '/assets/lobby/planet-tut-6.png',
  '/manifest.webmanifest',
  '/assets/icon.svg',
  '/assets/bg-space-desktop.svg',
  '/assets/bg-lobby.svg',
  '/assets/sprites/lotus/initiate.png',
  '/assets/sprites/lotus/initiate_cargo.png',
  '/assets/sprites/lotus/acolyte.png',
  '/assets/sprites/lotus/channeler.png',
  '/assets/sprites/lotus/sage.png',
  '/assets/sprites/lotus/skymonk.png',
  '/assets/sprites/lotus/avatar.png',
  '/assets/characters/lotus/monk_lotus_squad_bundle.json',
  '/assets/characters/lotus/monk_lotus_enemy_squad_bundle.json',
  '/assets/characters/lotus/lotus_apex_squad_bundle.json',
  '/assets/characters/vanguard/vanguard_squad_bundle.json',
  '/assets/characters/swarm/swarm_squad_bundle.json',
  '/assets/buildings/vanguard/vanguard_buildings_bundle.json',
  '/assets/buildings/swarm/swarm_buildings_bundle.json',
  '/assets/buildings/lotus/lotus_buildings_bundle.json',
  '/assets/maps/arenas_bundle.json',
  '/balance.js',
  '/src/main.js',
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
  '/src/ui/orbit-lobby.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        PRECACHE_URLS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => null)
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
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const fallback = await caches.match('/index.html');
          if (fallback) return fallback;
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      })
  );
});
