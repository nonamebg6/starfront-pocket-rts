/**
 * Declarative hybrid audio manifest & SFX catalog for Starfront.
 *
 * Music and non-vocal musical stingers check for optional drop-in .ogg/.mp3
 * files under /assets/audio/ and seamlessly fall back to procedural Web Audio
 * synthesis whenever a file is absent. No spoken voices are used anywhere.
 */

export const MUSIC_MANIFEST = Object.freeze({
  battle: Object.freeze({
    id: 'battle',
    label: 'Regulation Battle (0:00–3:30)',
    files: Object.freeze(['/assets/audio/music/battle.ogg', '/assets/audio/music/battle.mp3']),
    gain: 0.85,
    loop: true,
  }),
  overtime: Object.freeze({
    id: 'overtime',
    label: '2X Overtime (3:30–6:00)',
    files: Object.freeze([
      '/assets/audio/music/overtime.ogg',
      '/assets/audio/music/overtime.mp3',
    ]),
    gain: 0.92,
    loop: true,
  }),
  tiebreaker: Object.freeze({
    id: 'tiebreaker',
    label: 'Tiebreaker Climax (6:00+)',
    files: Object.freeze([
      '/assets/audio/music/tiebreaker.ogg',
      '/assets/audio/music/tiebreaker.mp3',
    ]),
    fallbackFileTrack: 'overtime',
    gain: 0.96,
    loop: true,
  }),
});

/**
 * Non-vocal musical stingers & alert chimes (prioritized non-overlapping queue).
 * Priority: 4 = Match End, 3 = Match Phase/Start, 2 = Major Macro, 1 = Routine Macro.
 */
export const STINGER_MANIFEST = Object.freeze({
  victory: Object.freeze({
    id: 'victory',
    label: 'Victory Fanfare',
    files: Object.freeze([
      '/assets/audio/stingers/victory.ogg',
      '/assets/audio/stingers/victory.mp3',
    ]),
    priority: 4,
    cooldownSec: 1.0,
    duckLevel: 0.12,
    durationSec: 1.15,
  }),
  defeat: Object.freeze({
    id: 'defeat',
    label: 'Defeat Resolution',
    files: Object.freeze([
      '/assets/audio/stingers/defeat.ogg',
      '/assets/audio/stingers/defeat.mp3',
    ]),
    priority: 4,
    cooldownSec: 1.0,
    duckLevel: 0.12,
    durationSec: 1.1,
  }),
  tiebreaker: Object.freeze({
    id: 'tiebreaker',
    label: 'Tiebreaker Alert',
    files: Object.freeze([
      '/assets/audio/stingers/tiebreaker.ogg',
      '/assets/audio/stingers/tiebreaker.mp3',
    ]),
    priority: 3,
    cooldownSec: 1.2,
    duckLevel: 0.35,
    durationSec: 0.78,
  }),
  overtime: Object.freeze({
    id: 'overtime',
    label: '2X Overtime Horn',
    files: Object.freeze([
      '/assets/audio/stingers/overtime.ogg',
      '/assets/audio/stingers/overtime.mp3',
    ]),
    priority: 3,
    cooldownSec: 1.2,
    duckLevel: 0.35,
    durationSec: 0.72,
  }),
  match_start: Object.freeze({
    id: 'match_start',
    label: 'Match Start',
    files: Object.freeze([
      '/assets/audio/stingers/match_start.ogg',
      '/assets/audio/stingers/match_start.mp3',
    ]),
    priority: 3,
    cooldownSec: 0.8,
    duckLevel: 0.55,
    durationSec: 0.45,
  }),
  watchtower_captured: Object.freeze({
    id: 'watchtower_captured',
    label: 'Watchtower Captured',
    files: Object.freeze([
      '/assets/audio/stingers/watchtower_captured.ogg',
      '/assets/audio/stingers/watchtower_captured.mp3',
    ]),
    priority: 2,
    cooldownSec: 0.8,
    duckLevel: 0.7,
    durationSec: 0.46,
  }),
  upgrade_complete: Object.freeze({
    id: 'upgrade_complete',
    label: 'Upgrade Complete',
    files: Object.freeze([
      '/assets/audio/stingers/upgrade_complete.ogg',
      '/assets/audio/stingers/upgrade_complete.mp3',
    ]),
    priority: 2,
    cooldownSec: 0.6,
    duckLevel: 0.72,
    durationSec: 0.44,
  }),
  building_complete: Object.freeze({
    id: 'building_complete',
    label: 'Building Complete',
    files: Object.freeze([
      '/assets/audio/stingers/building_complete.ogg',
      '/assets/audio/stingers/building_complete.mp3',
    ]),
    priority: 1,
    cooldownSec: 0.45,
    duckLevel: 0.88,
    durationSec: 0.3,
  }),
  unit_ready: Object.freeze({
    id: 'unit_ready',
    label: 'Unit Ready',
    files: Object.freeze([
      '/assets/audio/stingers/unit_ready.ogg',
      '/assets/audio/stingers/unit_ready.mp3',
    ]),
    priority: 1,
    cooldownSec: 0.35,
    duckLevel: 0.92,
    durationSec: 0.24,
  }),
  warp_in: Object.freeze({
    id: 'warp_in',
    label: 'Lotus Warp-In',
    files: Object.freeze([
      '/assets/audio/stingers/warp_in.ogg',
      '/assets/audio/stingers/warp_in.mp3',
    ]),
    priority: 1,
    cooldownSec: 0.28,
    duckLevel: 0.9,
    durationSec: 0.34,
  }),
});

/**
 * Complete catalog of playable sound IDs, grouped for throttling & the local dev soundboard.
 */
export const SFX_CATALOG = Object.freeze([
  // --- Vanguard Mechs ---
  Object.freeze({ id: 'laser', label: 'Marine Pulse Laser', group: 'vanguard', bus: 'sfx', cooldownSec: 0.045, priority: 1, durationSec: 0.12 }),
  Object.freeze({ id: 'pulse', label: 'Interceptor Twin Pulse', group: 'vanguard', bus: 'sfx', cooldownSec: 0.055, priority: 1, durationSec: 0.14 }),
  Object.freeze({ id: 'plasma', label: 'Dreadnought Plasma', group: 'vanguard', bus: 'sfx', cooldownSec: 0.07, priority: 1, durationSec: 0.2 }),
  Object.freeze({ id: 'shell', label: 'Mecha Tank Shell', group: 'vanguard', bus: 'sfx', cooldownSec: 0.08, priority: 1, durationSec: 0.2 }),
  Object.freeze({ id: 'artillery', label: 'Mecha Tank Siege Artillery', group: 'vanguard', bus: 'sfx', cooldownSec: 0.11, priority: 2, durationSec: 0.34 }),
  Object.freeze({ id: 'missile', label: 'Rocket Sentry Launch', group: 'vanguard', bus: 'sfx', cooldownSec: 0.065, priority: 1, durationSec: 0.18 }),
  Object.freeze({ id: 'yamato', label: 'Nova Cannon Blast', group: 'vanguard', bus: 'sfx', cooldownSec: 0.22, priority: 3, durationSec: 0.56 }),
  Object.freeze({ id: 'stimpack', label: 'Overdrive Surge', group: 'vanguard', bus: 'sfx', cooldownSec: 0.12, priority: 2, durationSec: 0.25 }),
  Object.freeze({ id: 'siege_toggle', label: 'Siege Mode Hydraulics', group: 'vanguard', bus: 'sfx', cooldownSec: 0.1, priority: 2, durationSec: 0.24 }),
  Object.freeze({ id: 'mule_drop', label: 'Mega Worker Drop', group: 'vanguard', bus: 'sfx', cooldownSec: 0.18, priority: 2, durationSec: 0.34 }),
  Object.freeze({ id: 'scanner_sweep', label: 'Orbital Recon', group: 'vanguard', bus: 'sfx', cooldownSec: 0.2, priority: 3, durationSec: 0.45 }),
  Object.freeze({ id: 'medic_heal', label: 'Medic Heal Pulse', group: 'vanguard', bus: 'sfx', cooldownSec: 0.35, priority: 0, durationSec: 0.18 }),
  Object.freeze({ id: 'unit_lost_mech', label: 'Mech Unit Lost', group: 'vanguard', bus: 'sfx', cooldownSec: 0.09, priority: 2, durationSec: 0.26 }),
  Object.freeze({ id: 'enemy_killed_mech', label: 'Enemy Mech Destroyed', group: 'vanguard', bus: 'sfx', cooldownSec: 0.08, priority: 1, durationSec: 0.24 }),
  Object.freeze({ id: 'building_destroyed_mech', label: 'Vanguard Building Collapse', group: 'vanguard', bus: 'sfx', cooldownSec: 0.16, priority: 3, durationSec: 0.5 }),

  // --- Verdant Mutants ---
  Object.freeze({ id: 'melee', label: 'Thorn-Hound Fang Slash', group: 'swarm', bus: 'sfx', cooldownSec: 0.05, priority: 1, durationSec: 0.1 }),
  Object.freeze({ id: 'acid', label: 'Turtle-Boar Venom Glob', group: 'swarm', bus: 'sfx', cooldownSec: 0.065, priority: 1, durationSec: 0.16 }),
  Object.freeze({ id: 'spine', label: 'Briar-Viper Thorn Quill', group: 'swarm', bus: 'sfx', cooldownSec: 0.05, priority: 1, durationSec: 0.11 }),
  Object.freeze({ id: 'glaive', label: 'Canopy-Bat Razor Leaf', group: 'swarm', bus: 'sfx', cooldownSec: 0.065, priority: 1, durationSec: 0.18 }),
  Object.freeze({ id: 'cleave', label: 'Bramble Behemoth Cleave', group: 'swarm', bus: 'sfx', cooldownSec: 0.1, priority: 2, durationSec: 0.25 }),
  Object.freeze({ id: 'burrow', label: 'Turtle-Boar Root Burrow', group: 'swarm', bus: 'sfx', cooldownSec: 0.12, priority: 2, durationSec: 0.26 }),
  Object.freeze({ id: 'frenzy_roar', label: 'Behemoth Wild Stampede', group: 'swarm', bus: 'sfx', cooldownSec: 0.15, priority: 2, durationSec: 0.32 }),
  Object.freeze({ id: 'swarm_frenzy', label: 'Wild Overgrowth Surge', group: 'swarm', bus: 'sfx', cooldownSec: 0.2, priority: 3, durationSec: 0.38 }),
  Object.freeze({ id: 'watcher_spore', label: 'Spore Owl Call', group: 'swarm', bus: 'sfx', cooldownSec: 0.2, priority: 3, durationSec: 0.36 }),
  Object.freeze({ id: 'unit_lost_bio', label: 'Bio Unit Lost', group: 'swarm', bus: 'sfx', cooldownSec: 0.08, priority: 1, durationSec: 0.18 }),
  Object.freeze({ id: 'enemy_killed_bio', label: 'Enemy Bio Defeated', group: 'swarm', bus: 'sfx', cooldownSec: 0.08, priority: 1, durationSec: 0.17 }),
  Object.freeze({ id: 'building_destroyed_bio', label: 'Verdant Plantation Collapse', group: 'swarm', bus: 'sfx', cooldownSec: 0.16, priority: 3, durationSec: 0.48 }),

  // --- Lotus Monks (Mystical, Monkish / Humane, Spiritual) ---
  Object.freeze({ id: 'chi_strike', label: 'Acolyte Martial Strike', group: 'lotus', bus: 'sfx', cooldownSec: 0.055, priority: 1, durationSec: 0.13 }),
  Object.freeze({ id: 'chi_orb', label: 'Chi Orb Singing Bowl', group: 'lotus', bus: 'sfx', cooldownSec: 0.055, priority: 1, durationSec: 0.2 }),
  Object.freeze({ id: 'chi_wave', label: 'Lotus Sage Chi Wave', group: 'lotus', bus: 'sfx', cooldownSec: 0.09, priority: 2, durationSec: 0.28 }),
  Object.freeze({ id: 'astral_beam', label: 'Avatar Meditative Beam', group: 'lotus', bus: 'sfx', cooldownSec: 0.1, priority: 2, durationSec: 0.3 }),
  Object.freeze({ id: 'chi_blink', label: 'Chi Blink Wind-Step', group: 'lotus', bus: 'sfx', cooldownSec: 0.09, priority: 2, durationSec: 0.22 }),
  Object.freeze({ id: 'warp_in', label: 'Sanctuary Warp-In', group: 'lotus', bus: 'alerts', cooldownSec: 0.25, priority: 1, durationSec: 0.34 }),
  Object.freeze({ id: 'astral_storm', label: 'Astral Storm Temple Gong', group: 'lotus', bus: 'sfx', cooldownSec: 0.22, priority: 3, durationSec: 0.56 }),
  Object.freeze({ id: 'chrono_meditation', label: 'Chrono Focus Resonance', group: 'lotus', bus: 'sfx', cooldownSec: 0.2, priority: 3, durationSec: 0.46 }),
  Object.freeze({ id: 'third_eye', label: 'Third Eye Temple Bell', group: 'lotus', bus: 'sfx', cooldownSec: 0.2, priority: 3, durationSec: 0.5 }),
  Object.freeze({ id: 'shield_break', label: 'Chi Shield Dampen', group: 'lotus', bus: 'sfx', cooldownSec: 0.09, priority: 2, durationSec: 0.2 }),
  Object.freeze({ id: 'unit_lost_lotus', label: 'Lotus Monk Fallen', group: 'lotus', bus: 'sfx', cooldownSec: 0.09, priority: 1, durationSec: 0.24 }),
  Object.freeze({ id: 'enemy_killed_lotus', label: 'Enemy Lotus Dispersed', group: 'lotus', bus: 'sfx', cooldownSec: 0.09, priority: 1, durationSec: 0.22 }),
  Object.freeze({ id: 'building_destroyed_lotus', label: 'Lotus Temple Collapse', group: 'lotus', bus: 'sfx', cooldownSec: 0.16, priority: 3, durationSec: 0.5 }),

  // --- Orbit Lobby Space Events (4 Rockets + 4 Falling Stars, Physical Doppler) ---
  Object.freeze({ id: 'lobby_rocket_1', label: 'Rocket 1 · Cruise Shuttle', group: 'lobby', bus: 'sfx', cooldownSec: 0.3, priority: 0, durationSec: 1.7 }),
  Object.freeze({ id: 'lobby_rocket_2', label: 'Rocket 2 · Fast Interceptor', group: 'lobby', bus: 'sfx', cooldownSec: 0.3, priority: 0, durationSec: 1.1 }),
  Object.freeze({ id: 'lobby_rocket_3', label: 'Rocket 3 · Heavy Freighter', group: 'lobby', bus: 'sfx', cooldownSec: 0.3, priority: 0, durationSec: 2.45 }),
  Object.freeze({ id: 'lobby_rocket_4', label: 'Rocket 4 · Ion Skimmer', group: 'lobby', bus: 'sfx', cooldownSec: 0.3, priority: 0, durationSec: 1.55 }),
  Object.freeze({ id: 'lobby_star_1', label: 'Star 1 · Meteor Streak', group: 'lobby', bus: 'sfx', cooldownSec: 0.3, priority: 0, durationSec: 1.2 }),
  Object.freeze({ id: 'lobby_star_2', label: 'Star 2 · Deep Comet', group: 'lobby', bus: 'sfx', cooldownSec: 0.3, priority: 0, durationSec: 1.8 }),
  Object.freeze({ id: 'lobby_star_3', label: 'Star 3 · Burning Bolide', group: 'lobby', bus: 'sfx', cooldownSec: 0.3, priority: 0, durationSec: 1.6 }),
  Object.freeze({ id: 'lobby_star_4', label: 'Star 4 · Twin Fragments', group: 'lobby', bus: 'sfx', cooldownSec: 0.3, priority: 0, durationSec: 1.65 }),

  // --- Shared Macro & Alerts/Stingers (Non-Vocal) ---
  Object.freeze({ id: 'build_start', label: 'Construction Start', group: 'shared', bus: 'sfx', cooldownSec: 0.08, priority: 1, durationSec: 0.2 }),
  Object.freeze({ id: 'salvage', label: 'Building Salvage', group: 'shared', bus: 'sfx', cooldownSec: 0.1, priority: 1, durationSec: 0.18 }),
  Object.freeze({ id: 'countdown_tick', label: 'Countdown Tick', group: 'shared', bus: 'alerts', cooldownSec: 0.2, priority: 2, durationSec: 0.06 }),
  Object.freeze({ id: 'building_complete', label: 'Building Complete', group: 'alerts', bus: 'alerts', cooldownSec: 0.45, priority: 2, durationSec: 0.3 }),
  Object.freeze({ id: 'unit_ready', label: 'Unit Ready', group: 'alerts', bus: 'alerts', cooldownSec: 0.35, priority: 2, durationSec: 0.24 }),
  Object.freeze({ id: 'upgrade_complete', label: 'Upgrade Complete', group: 'alerts', bus: 'alerts', cooldownSec: 0.6, priority: 3, durationSec: 0.44 }),
  Object.freeze({ id: 'watchtower_captured', label: 'Watchtower Captured', group: 'alerts', bus: 'alerts', cooldownSec: 0.8, priority: 3, durationSec: 0.46 }),
  Object.freeze({ id: 'match_start', label: 'Match Start', group: 'alerts', bus: 'alerts', cooldownSec: 0.8, priority: 3, durationSec: 0.45 }),
  Object.freeze({ id: 'overtime', label: '2X Overtime Horn', group: 'alerts', bus: 'alerts', cooldownSec: 1.2, priority: 3, durationSec: 0.72 }),
  Object.freeze({ id: 'tiebreaker', label: 'Tiebreaker Siren', group: 'alerts', bus: 'alerts', cooldownSec: 1.2, priority: 3, durationSec: 0.78 }),
  Object.freeze({ id: 'victory', label: 'Victory Fanfare', group: 'alerts', bus: 'alerts', cooldownSec: 1.0, priority: 4, durationSec: 1.15 }),
  Object.freeze({ id: 'defeat', label: 'Defeat Resolution', group: 'alerts', bus: 'alerts', cooldownSec: 1.0, priority: 4, durationSec: 1.1 }),

  // --- UI & Faction Order Feedback (Non-Vocal) ---
  Object.freeze({ id: 'click', label: 'UI Tap / Click', group: 'ui', bus: 'ui', cooldownSec: 0.035, priority: 1, durationSec: 0.07 }),
  Object.freeze({ id: 'confirm', label: 'UI Confirm', group: 'ui', bus: 'ui', cooldownSec: 0.05, priority: 1, durationSec: 0.14 }),
  Object.freeze({ id: 'place', label: 'Build Placement', group: 'ui', bus: 'ui', cooldownSec: 0.06, priority: 1, durationSec: 0.18 }),
  Object.freeze({ id: 'cancel', label: 'Cancel / Back', group: 'ui', bus: 'ui', cooldownSec: 0.05, priority: 1, durationSec: 0.15 }),
  Object.freeze({ id: 'select', label: 'Unit Select (Faction)', group: 'ui', bus: 'ui', cooldownSec: 0.045, priority: 1, durationSec: 0.09 }),
  Object.freeze({ id: 'move', label: 'Move Order (Faction)', group: 'ui', bus: 'ui', cooldownSec: 0.05, priority: 1, durationSec: 0.11 }),
  Object.freeze({ id: 'attack_move', label: 'Attack-Move (Faction)', group: 'ui', bus: 'ui', cooldownSec: 0.05, priority: 1, durationSec: 0.13 }),
  Object.freeze({ id: 'rally', label: 'Set Rally (Faction)', group: 'ui', bus: 'ui', cooldownSec: 0.06, priority: 1, durationSec: 0.12 }),
  Object.freeze({ id: 'error', label: 'Invalid Action', group: 'ui', bus: 'ui', cooldownSec: 0.08, priority: 1, durationSec: 0.18 }),
  Object.freeze({ id: 'error_resources', label: 'Insufficient Resources', group: 'ui', bus: 'ui', cooldownSec: 0.08, priority: 1, durationSec: 0.2 }),
  Object.freeze({ id: 'error_supply', label: 'Capacity Blocked', group: 'ui', bus: 'ui', cooldownSec: 0.08, priority: 1, durationSec: 0.2 }),
]);

export const SFX_BY_ID = Object.freeze(
  SFX_CATALOG.reduce((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, Object.create(null))
);

const EVENT_ALIASES = Object.freeze({
  shoot_laser: 'laser',
  cannon: 'shell',
  explosion: 'enemy_killed_mech',
  boom: 'enemy_killed_mech',
  bio_pop: 'enemy_killed_bio',
  slime: 'acid',
  heal: 'medic_heal',
  construct: 'build_start',
  build_complete: 'building_complete',
  building_ready: 'building_complete',
  train_complete: 'unit_ready',
  research_complete: 'upgrade_complete',
  scan: 'scanner_sweep',
  radar: 'scanner_sweep',
  ping: 'scanner_sweep',
  watchtower: 'watchtower_captured',
  siege: 'siege_toggle',
  tunnel_regen: 'burrow',
  overtime_start: 'overtime',
  sudden_death: 'overtime',
  tiebreaker_start: 'tiebreaker',
  win: 'victory',
  lose: 'defeat',
  launch: 'match_start',
  order: 'move',
  attack: 'attack_move',
  ui_queue: 'click',
  ui_cancel: 'cancel',
  tap: 'click',
  tab: 'click',
  invalid: 'error',
  locked: 'error',
  unit_death_mech: 'unit_lost_mech',
  unit_death_bio: 'unit_lost_bio',
  unit_lost: 'unit_lost_mech',
  enemy_killed: 'enemy_killed_mech',
  building_destroyed: 'building_destroyed_mech',
});

/**
 * Normalizes raw event strings/objects (including legacy attack_* / proj_* forms)
 * into canonical sound IDs. Explicitly suppresses base-under-attack events.
 */
export function resolveCanonicalKind(raw) {
  if (!raw) return null;
  let kind = String(raw).trim().toLowerCase();
  if (!kind) return null;

  // Explicitly disabled by design: no base-under-attack audio alert
  if (kind === 'under_attack' || kind === 'base_under_attack' || kind === 'alert' || kind === 'warning') {
    return null;
  }

  if (kind.startsWith('attack_')) {
    kind = kind.slice(7);
  } else if (kind.startsWith('proj_')) {
    kind = kind.slice(5);
  }

  if (kind === 'glaive_bounce') return 'glaive';
  if (Object.hasOwn(EVENT_ALIASES, kind)) {
    return EVENT_ALIASES[kind];
  }
  return kind;
}

/**
 * Queries /api/audio-manifest (served by server.mjs) to discover which drop-in
 * .ogg/.mp3/.m4a/.wav/.webm files actually exist under assets/audio/, avoiding
 * browser console 404 noise when optional files haven't been added yet.
 * Returns null if the endpoint is unavailable (e.g., static hosting or offline).
 */
export async function fetchAvailableAudioManifest() {
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch('/api/audio-manifest', { cache: 'no-cache' });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || typeof data !== 'object') return null;
    return {
      music: data.music && typeof data.music === 'object' ? data.music : {},
      stingers: data.stingers && typeof data.stingers === 'object' ? data.stingers : {},
    };
  } catch {
    return null;
  }
}

