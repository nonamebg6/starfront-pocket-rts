# Starfront Drop-In Audio Assets

Starfront uses a **Hybrid Web Audio engine**:
- All battle SFX, faction UI cues, and Lotus/Vanguard/Swarm weapons & abilities are procedurally synthesized in `src/audio/SynthVoices.js`.
- **Music loops** and **non-vocal musical stingers** support optional drop-in `.ogg` / `.mp3` (or `.m4a` / `.wav`) files placed in the folders below.
- Whenever a file is not present, Starfront seamlessly plays its built-in procedural fallback with **zero console 404s** (auto-discovered via `/api/audio-manifest`).
- **No spoken voices** are used anywhere in the game; stingers should be purely instrumental/synthesized chimes, bells, horns, and fanfares.

---

## Folder Structure & Filenames

### 1. Match Music Loops (`assets/audio/music/`)
*(The Orbit Lobby intentionally has no looping music — only quiet space with occasional random rocket flybys and falling star shimmers.)*

Drop either `.ogg` (preferred for Chrome/Firefox) or `.mp3` (best cross-browser compatibility including iOS Safari — or provide both):

| Slot | Filenames | When It Plays |
| :--- | :--- | :--- |
| Regulation Battle | `battle.ogg` / `battle.mp3` | Match `0:00 – 3:30` |
| 2X Overtime | `overtime.ogg` / `overtime.mp3` | Match `3:30 – 6:00` |
| Tiebreaker *(optional)* | `tiebreaker.ogg` / `tiebreaker.mp3` | Match `6:00+` *(if omitted and `overtime` file exists, reuses `overtime` at `1.035x` speed)* |

### 2. Non-Vocal Musical Stingers (`assets/audio/stingers/`)

| Slot | Filenames | Trigger |
| :--- | :--- | :--- |
| Victory | `victory.ogg` / `victory.mp3` | Match win fanfare |
| Defeat | `defeat.ogg` / `defeat.mp3` | Match loss resolution |
| Overtime | `overtime.ogg` / `overtime.mp3` | 2X Overtime alert horn |
| Tiebreaker | `tiebreaker.ogg` / `tiebreaker.mp3` | Tiebreaker start siren |
| Match Start | `match_start.ogg` / `match_start.mp3` | Deployment start chord |
| Watchtower | `watchtower_captured.ogg` / `watchtower_captured.mp3` | Watchtower captured chime |
| Upgrade Complete | `upgrade_complete.ogg` / `upgrade_complete.mp3` | Research completed fanfare |
| Building Complete | `building_complete.ogg` / `building_complete.mp3` | Structure finished chime |
| Unit Ready | `unit_ready.ogg` / `unit_ready.mp3` | Unit trained chime |
| Lotus Warp-In | `warp_in.ogg` / `warp_in.mp3` | Lotus unit warp-in bell/chime |

---

## Mastering Guidelines

- **Format:** Stereo `44.1 kHz` or `48 kHz`, `96–128 kbps` `.mp3` (universal) + optional `.ogg` (Opus/Vorbis).
- **Key:** Procedural cues and Lotus chimes are tuned around **D minor / D major pentatonic**, so tracks in **D minor / D Dorian / F major** blend naturally with combat audio.
- **Loudness:** Target **-14 LUFS** for music loops and **-12 LUFS** for stingers. Keep music loops cleanly trimmed for seamless looping (`loop = true`).
- **Testing:** Run `npm run soundboard`, open `http://127.0.0.1:3001/tools/soundboard.html`, and click **Reload Drop-In Files** to verify each slot flips from `PROCEDURAL` to `FILE`.
