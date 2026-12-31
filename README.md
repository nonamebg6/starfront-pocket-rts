# Starfront: Pocket Cartoon RTS

Mobile-first real-time strategy game combining **StarCraft-style macro, free tile-grid building, and 3-state Fog of War** with a **Clash Royale-style single-screen `9:16` portrait arena** and **live 1v1 WebSocket multiplayer**. Zero external npm dependencies.

## Features
- **3 Asymmetric Factions**:
  - **Vanguard Mechs** — armored mech legions with auto-lowering Capacity Vaults, M.U.L.E. extraction, Medics, Siege Tanks, and heavy firepower.
  - **Verdant Mutants** — wild jungle mutants and glowing plantations that spread living Bio-Roots for speed/regen, swarm with twin Thorn-Hounds, and overrun foes with Overgrowth.
  - **Lotus Monks** — mystic warrior monks with regenerating Chi Shields, Spirit Warp-In, Chi Blink, Astral Storm, and Chrono Focus.
- **3 Distinct Arenas** *(plus Random shuffle)*:
  - **Twin Bridges** (*Sky-River Crossings*) — two wide canyon bridges flanking a central Watchtower ford and dual gold plateaus.
  - **Crater Basalt Basin** (*Volcano Ring Arena*) — central volcano ringed by gold crystals splitting the map into two choke passes (Watchtower left, dark flank right).
  - **Astro-Deck Station** (*Orbital Star-Hub*) — twin orbital flight decks linked by one grand octagonal Star-Hub bridge.
- **4 Game Modes**:
  - **vs Bots** — Recruit → Grandmaster AI across 5 distinct personalities, with explicit or random faction/map picks.
  - **1v1 Live** — 4-letter Room Codes, Quick Match via `/ws`, strict server-side Fog of War, and a live online player counter.
  - **Tutorial** — 7-part Starfront Academy covering screen/controls, workers & building, army & tech, combat & expanding, Verdant Mutants, Lotus Monks, and a solo Easy Bot skirmish.
  - **Testing (Sandbox)** — practice mode with passive or bot opponents and live side-switching.
- **Mobile-First Controls & Visuals**:
  - Orbit Lobby UI, responsive portrait & desktop landscape layouts, animated unit/building bundles with mirror-matchup enemy recoloring, single-unit tap & lasso selection, drag-and-drop building, smart Attack-Move, and hold-to-inspect cards.
- **Hybrid 5-Bus Web Audio Engine**:
  - Faction-specific procedural sound synthesis, spatial stereo panning, match-phase adaptive music (`lobby`, `battle`, `overtime`, `tiebreaker`) with drop-in `.ogg`/`.mp3` support, and a built-in dev soundboard.
- **Single-File Balance Config**:
  - Edit [`balance.js`](./balance.js) to tune match timing, economy, combat, unit/building stats, and AI pacing. See [`plan.md`](./plan.md) for the codebase map and roadmap.

---

## Running Locally

Requires Node.js `>= 20` (tested on Node `26`):

```bash
npm start
# or: node server.mjs
```

Open `http://127.0.0.1:8080/` on PC, or open the printed `LAN: http://<your-ip>:8080` URL on phones connected to the same Wi-Fi.

Run automated tests:

```bash
npm test
```

Open the local audio dev soundboard (audition faction SFX, stereo pan, and music phases):

```bash
npm run soundboard
```

---

## Hosting Online for Free (HTTPS + Live 1v1 Multiplayer)

Because the client connects over `wss://<your-domain>/ws` automatically whenever served over HTTPS, any Node/Docker cloud host works out of the box with zero code edits.

### Option A: Render (Recommended Free Cloud Host)
1. Push this folder to a **GitHub** repository (private or public).
2. Sign in to [Render](https://render.com) with GitHub.
3. Click **New + → Blueprint** (or **New + → Web Service**):
   - Select your repository.
   - Render automatically detects [`render.yaml`](./render.yaml) (`node server.mjs`, health check `/health`, free tier).
4. Click **Apply / Create Web Service**. Within ~1 minute you'll get a permanent public URL like `https://starfront-pocket-rts.onrender.com` that anyone can open on phone or PC!

> **Free-tier note:** Render's free web service spins down after ~15 minutes with no visitors, so the first load after sleeping takes ~20–30 seconds to wake up. Once awake, matches and 1v1 WebSockets run smoothly.

### Option B: Railway / Fly.io (Using the Included `Dockerfile`)
This repo includes [`Dockerfile`](./Dockerfile) and [`.dockerignore`](./.dockerignore):
- **Railway**: Connect your GitHub repo -> Railway detects `Dockerfile` (or `npm start`), injects `PORT`, and assigns a public `https://` + `wss://` domain.
- **Fly.io**: Install `flyctl`, run `fly launch` in this folder, and deploy directly using the included `Dockerfile`.

---

## Install as a Mobile App (PWA)
Once live on HTTPS:
- **Android (Chrome)**: Open the URL → Menu (`⋮`) → **Add to Home screen / Install app**.
- **iPhone / iPad (Safari)**: Open the URL → Share (`↑`) → **Add to Home Screen**.

---

## Balance & Feature Analytics (Supabase)

Gameplay telemetry is routed through `server.mjs` (`POST /api/telemetry` for local modes, plus server-authoritative 1v1 match logging in `MultiplayerRooms.js`) so your Supabase secret key never touches the browser and ad-blockers do not interfere.

1. Run [`supabase/schema.sql`](./supabase/schema.sql) in your Supabase project's **SQL Editor** to create `analytics_matches`, `analytics_events`, RLS/grants, indexes, and balance views (`v_faction_winrates`, `v_map_balance`, `v_unit_balance`, `v_upgrade_ability_balance`, `v_tutorial_funnel`, `v_daily_active_players`).
2. Set two environment variables on your server (e.g., in Render → Environment):
   - `SUPABASE_URL=https://<your-project-ref>.supabase.co`
   - `SUPABASE_SECRET_KEY=<sb_secret_... or service_role key>`
   - *(Optional)* `ANALYTICS_ENV=prod` (defaults to `prod` when `NODE_ENV=production`, otherwise `dev`)
   - *(Optional local testing without Supabase)* `ANALYTICS_LOCAL_LOG=./telemetry-dev.jsonl`
3. Use [`supabase/queries.sql`](./supabase/queries.sql) in the Supabase SQL Editor to inspect faction winrates, map pacing, unit/ability balance, AI difficulty curves, tutorial drop-off, queue times, and JS errors.
4. Players can opt out anytime under **Settings → Privacy & Analytics → Anonymous Gameplay Stats**.
