# Starfront: Pocket Cartoon RTS

Mobile-first real-time strategy game combining **StarCraft macro, free tile-grid building, and 3-state Fog of War** with a **Clash Royale-style single-screen `9:16` portrait arena** and **live 1v1 WebSocket multiplayer**. Zero external npm dependencies.

## Features
- **Modes**:
  - `🤖 vs Bots` (Recruit → Grandmaster across 3 arenas)
  - `⚡ 1v1 Live` (4-letter Room Codes + Quick Match via `/ws`)
  - `🎓 Tutorial` (9-step guided interactive mission)
  - `🧪 Testing` (sandbox mode where enemies never attack)
- **2 Asymmetric Factions**: **Terran Vanguard** and **Kryll Swarm**
- **Single-File Balance Config**: Edit [`balance.js`](./balance.js) to tune match timing, economy, unit/building stats, and AI pacing.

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
