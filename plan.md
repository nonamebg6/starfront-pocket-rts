# Starfront: Pocket Cartoon RTS — Project Plan

> **Version:** `1.1.17`  
> **Stack:** Vanilla ES Modules, HTML5 Canvas, CSS, Node.js (`>= 20`), native WebSockets (`/ws`), zero external npm dependencies  
> **Target:** Mobile-first `9:16` portrait single-screen RTS (PWA + Web)

---

## 1. Vision & Core Pillars

- **StarCraft-style Macro & Micro:** Free tile-grid base building, mineral/gas economy, tech trees, unit abilities, and 3-state Fog of War.
- **Mobile-First Portrait Arena:** Fast, readable single-screen `9:16` matches with touch-friendly controls (tap select, lasso select, drag-and-drop building, hold-to-inspect).
- **Zero-Friction Play:** Instant browser launch, installable PWA, live 1v1 WebSocket multiplayer (room codes + quick match), bot skirmishes, sandbox mode, and guided tutorial.

---

## 2. Current State (Completed Milestones)

- **3 Asymmetric Factions** (`src/data/factions.js`, `balance.js`):
  - **Vanguard Mechs** — fortified line, M.U.L.E. extraction, heavy fire.
  - **Verdant Mutants** — Bio-Roots spread, regeneration, swarm pressure, Overgrowth.
  - **Lotus Monks** — Chi Shields, Spirit Warp-In, Chi Blink, Chrono Focus.
- **Game Modes:**
  - `vs Bots` (Recruit → Grandmaster AI across 3 distinct arenas + random map shuffle)
  - `1v1 Live` (WebSocket room codes, quick match, live player counter)
  - `Tutorial` (7-part interactive academy flow)
  - `Testing / Sandbox` (non-hostile sandbox with configurable options)
- **Simulation & Combat** (`src/sim/`, `src/ai/`):
  - Deterministic tile-grid simulation, pathing, combat system, 3-state Fog of War, 6-minute tiebreaker & overtime countdowns, surrender flow.
- **Visuals & UI** (`src/render/`, `src/ui/`, `styles/`):
  - Animated character/unit renderer, uniform pale map tiles, seamless Fog of War, Orbit Lobby UI, SVG icons, multi-ability bar, pause settings, Field Guide stats.
- **Audio System** (`src/audio/`, `assets/audio/`, `tools/soundboard.html`):
  - Hybrid 5-bus Web Audio engine (Master, Music, Battle SFX, Alerts & Stingers, UI) with dynamics compressor, spatial stereo panning, distinct non-vocal faction palettes (metallic Vanguard, organic Swarm, mystical/monkish Lotus), match-phase adaptive music with drop-in `.ogg`/`.mp3` auto-discovery + procedural fallback, and standalone local dev soundboard (`npm run soundboard`).
- **Infrastructure & Security** (`server.mjs`, `sw.js`, `scripts/`):
  - Hardened server/WebSocket/simulation checks, Service Worker asset preloading & caching, version bump scripts, `Dockerfile` & `render.yaml` deployment configs.
- **Automated Tests** (`tests/`):
  - `tests/sim.test.mjs`, `tests/ai_factions.test.mjs`, `tests/multiplayer.test.mjs`.

---

## 3. Codebase Map (File → Contains)

### Entry, Server & PWA
- `index.html` — Full DOM shell for the Orbit Lobby, in-match HUD, settings/Field Guide/post-match modals, and loading overlay.
- `src/main.js` — `StarfrontApp` orchestrator: app lifecycle, game loop, mode switching (Bots / 1v1 Live / Tutorial / Sandbox), wiring between `GameWorld`, `ArenaRenderer`, `HUDController`, `InputController`, `NetClient`, `SoundEngine`, and `TutorialController`.
- `server.mjs` — Zero-dependency HTTP static server, `/health` endpoint, WebSocket `/ws` upgrade, origin validation, and room wiring (`createAppServer`).
- `sw.js` — Service Worker for PWA offline/asset caching and cache-version invalidation.
- `scripts/bump-version.mjs` — Automated version/build bumper across `package.json`, `src/data/constants.js`, and `sw.js`.

### Balance & Game Data
- `balance.js` — Single-file tuning config (`BALANCE`): `match` timing, `economy`, `combat`, `vanguard`, `swarm`, `lotus` unit/building/upgrade stats, and `ai` pacing.
- `src/data/constants.js` — `APP_VERSION`/`APP_BUILD`, world/grid dimensions (`540×960`, `27×48` tiles @ `20px`), `TEAMS`, `ENTITY_KINDS`, `FOG_STATE`, `ORDER_TYPES`, `MATCH_PHASE`, `MATCH_TIMING`, `MATCH_STATUS`.
- `src/data/factions.js` — Full definitions for `vanguard` (Terran Vanguard), `swarm` (Kryll Swarm), and `lotus` (Lotus Covenant): buildings, units, upgrades, command abilities, and lookup helpers (`getFaction`, `getUnitDef`, `getBuildingDef`, `getUpgradeDef`, `getCommandAbilityDef`).
- `src/data/maps.js` — Arena definitions (`twin_bridges`, `volcano_basin`, `astro_deck`), symmetric resource nodes, blocked terrain, and random map resolution.

### Simulation & AI
- `src/sim/GameWorld.js` — Core deterministic RTS simulation (`GameWorld`): entities, economy/harvesting, construction, training queues, upgrades, abilities, creep/warp-in/shields, tiebreaker/overtime timers, victory/surrender.
- `src/sim/CombatSystem.js` — Targeting, attack cooldowns, projectiles/splash, healing, armor/shield damage math, and combat abilities (`CombatSystem`).
- `src/sim/Pathing.js` — Grid A* pathfinding (`MinHeap`, `Pathing`), building footprint blocking, and unit movement/steering around obstacles.
- `src/sim/FogOfWar.js` — 3-state Fog of War (`FogOfWar`): unexplored, explored/shrouded, and active vision grid per team.
- `src/ai/AICommander.js` — Bot AI (`AICommander`), difficulty presets (`AI_DIFFICULTY_IDS`), personality modifiers (`AI_PERSONALITY_IDS`), build orders, macro/micro decisions, and faction-specific logic.

### Rendering & Audio
- `src/render/ArenaRenderer.js` — Main HTML5 Canvas renderer (`ArenaRenderer`): map tiles, resources, buildings, units, selection/lasso visuals, build placement previews, projectiles, VFX, and seamless Fog of War overlay.
- `src/render/CharacterBundleRenderer.js` — Animated character/building/map sprite bundle loader (`CHARACTER_BUNDLES`, `BUILDING_BUNDLES`, `MAP_BUNDLES`), keyframe animation tracker (`CharacterAnimStateTracker`), SVG recoloring, sprite depth/outline, and shadow atlas baking.
- `src/audio/SoundEngine.js` — Hybrid 5-bus Web Audio mixer (`SoundEngine`): dynamics compressor, spatial stereo panning, priority voice budgeting, non-overlapping Alerts & Stingers queue (non-vocal), and mobile background suspend/resume.
- `src/audio/SynthVoices.js` — Punchy arcade sci-fi procedural synthesizer with distinct non-vocal palettes for Vanguard (metallic/percussive), Kryll Swarm (organic/visceral), and Lotus Covenant (mystical, monkish/spiritual).
- `src/audio/MusicEngine.js` — Match-phase adaptive music (`lobby`, `battle`, `overtime`, `tiebreaker`) with drop-in `.ogg`/`.mp3` playback, procedural Web Audio fallback, crossfading, pause low-pass, and stinger ducking.
- `src/audio/AudioManifest.js` — Declarative drop-in manifest, `/api/audio-manifest` auto-discovery, and full SFX catalog.
- `tools/soundboard.html` / `tools/soundboard.js` / `scripts/soundboard-server.mjs` — Local dev soundboard (`npm run soundboard`) for auditioning all faction SFX, stereo panning, music phases, and drop-in audio files.

### UI, Lobby & Input
- `src/ui/HUDController.js` — In-match HUD & modal controller (`HUDController`): top resource/timer bar, build/train/upgrade/ability decks, troop card selection (`applyTroopCardSelection`), idle worker finder, Field Guide, pause/settings, and post-match screens.
- `src/ui/orbit-lobby.js` — Solar System Orbit Lobby controller: faction/opponent/map/mode/difficulty steppers, tutorial chapter selector, live online counter, and launch actions.
- `src/ui/orbit-art.js` — Orbit Lobby metadata & artwork helpers (`FACTION_META`, `MAP_META`, `TUTORIAL_META`, `renderWarshipHtml`, `renderPlanetHtml`).
- `src/ui/TutorialController.js` — 6-part interactive Academy tutorial (`TUTORIAL_PARTS`, `TUTORIAL_STEP_IDS`, `setupTutorialWorld`, `TutorialController`).
- `src/ui/Icons.js` — Inline SVG icon registry (`ICONS`, `renderIcon`, `renderCostHtml`, `hydrateStaticIcons`).
- `src/ui/loading-tips.js` — Rotating tips displayed on the startup/battle loading overlay.
- `src/input/InputController.js` — Touch & mouse input handling (`InputController`): tap select, lasso drag, drag-to-build/drop-to-cancel, hold-to-inspect, and closest-enemy A-Move (`findClosestVisibleEnemyNear`).

### Styles
- `styles/main.css` — Core app shell, shared cartoon UI components, base pre-match lobby, in-match screen layout, modals (Field Guide & post-match), and startup/battle loading overlay.
- `styles/orbit-lobby.css` — Solar System Orbit Lobby theme & layout: compact top header, center orbital stage, warship docks, planet orbit, unified bottom command console, dark cosmic HUD/modals, short-phone tuning, wide-screen (`>= 760px`), and desktop landscape (`>= 960px`) overrides.

### Networking (1v1 Live Multiplayer)
- `src/net/WsProtocol.js` — Native RFC 6455 WebSocket framing, handshake (`upgradeWebSocket`), parser (`WsFrameParser`), and connection wrapper (`WsConnection`) with payload/buffer caps.
- `src/net/MultiplayerRooms.js` — Server-side 4-letter room codes, Quick Match queue, player presence/counter, and match message relay (`MultiplayerRooms`).
- `src/net/NetClient.js` — Browser-side WebSocket client (`NetClient`) handling connect/reconnect, room join/create, matchmaking, and command sync.

### Tests
- `tests/sim.test.mjs` — Simulation, economy, building, combat, fog, pathing, tutorial, and HUD helper tests.
- `tests/ai_factions.test.mjs` — 3-faction parity/mechanics, static/runtime ESM import audit, and AI Commander behavior tests.
- `tests/multiplayer.test.mjs` — WebSocket protocol, room lifecycle, matchmaking, and server security tests.
- `tests/audio.test.mjs` — Hybrid audio engine, 5-bus mixer, stereo panning, voice cap, alert queue, enriched simulation audio events, and audio server/manifest tests.

---

## 4. In Progress

*Nothing active right now — move an item here from Section 5 when starting work.*

---

## 5. Planned Next Steps & Backlog

### Visuals, Audio & Docs
- [ ] Redesign building models (`src/render/CharacterBundleRenderer.js`, `src/render/ArenaRenderer.js`).
- [ ] Create icons for the HUD menu (`src/ui/Icons.js`, `src/ui/HUDController.js`).

### Hosting & Release
- [ ] Research hosting opportunities for public release (WebSocket support, cold starts, latency, cost, and scaling options).

---

## 6. Verification & Release Checklist

1. Run automated test suite:
   ```bash
   npm test
   ```
2. Smoke-test locally (`npm start`) across:
   - Orbit Lobby → vs Bots, 1v1 Live, Tutorial, Sandbox
   - All 3 factions (Vanguard, Swarm, Lotus)
   - Mobile portrait viewport & touch controls
3. Bump version & verify Service Worker cache key (`npm run bump` / `bump:minor` / `bump:major`).
4. Commit and deploy.
