export const FACTION_ORDER = Object.freeze(['vanguard', 'swarm', 'lotus', 'random']);
export const OPPONENT_ORDER = Object.freeze(['random', 'vanguard', 'swarm', 'lotus']);
export const MAP_ORDER = Object.freeze(['twin_bridges', 'volcano_basin', 'astro_deck', 'random']);

export const TUTORIAL_ORDER = Object.freeze([
  'part0_orientation',
  'part1_building',
  'part2_army',
  'part3_battling',
  'part4_factions',
  'part5_lotus',
  'part6_skirmish',
]);

export const FACTION_META = Object.freeze({
  vanguard: Object.freeze({
    id: 'vanguard',
    short: 'VANGUARD',
    full: 'Vanguard Mechs',
    accent: '#38bdf8',
    src: '/assets/lobby/ship-vanguard.png',
    alt: 'Vanguard Mechs Dreadnought',
  }),
  swarm: Object.freeze({
    id: 'swarm',
    short: 'VERDANT',
    full: 'Verdant Mutants',
    accent: '#22c55e',
    src: '/assets/lobby/ship-swarm.png?v=2',
    alt: 'Verdant Mutants Bio-Arboretum Vessel',
  }),
  lotus: Object.freeze({
    id: 'lotus',
    short: 'LOTUS',
    full: 'Lotus Monks',
    accent: '#ff2e93',
    src: '/assets/lobby/ship-lotus.png',
    alt: 'Lotus Monks Astral Carrier',
  }),
  random: Object.freeze({
    id: 'random',
    short: 'RANDOM',
    full: 'Random Faction',
    accent: '#facc15',
    src: '/assets/lobby/ship-random.png',
    alt: 'Random Mystery Cruiser',
  }),
});

export const MAP_META = Object.freeze({
  twin_bridges: Object.freeze({
    id: 'twin_bridges',
    name: 'Twin Bridges',
    subtitle: 'Choke Bridges',
    src: '/assets/lobby/planet-twin_bridges.png',
  }),
  volcano_basin: Object.freeze({
    id: 'volcano_basin',
    name: 'Crater Basalt',
    subtitle: 'Volcano Chokes',
    src: '/assets/lobby/planet-volcano_basin.png',
  }),
  astro_deck: Object.freeze({
    id: 'astro_deck',
    name: 'Astro-Deck',
    subtitle: 'Orbital Star-Hub',
    src: '/assets/lobby/planet-astro_deck.png',
  }),
  random: Object.freeze({
    id: 'random',
    name: 'Random',
    subtitle: 'Shuffle Arena',
    src: '/assets/lobby/planet-random.png',
  }),
});

export const TUTORIAL_META = Object.freeze({
  part0_orientation: Object.freeze({
    id: 'part0_orientation',
    number: 1,
    name: 'CH 1 · SCREEN & CONTROLS',
    shortTitle: 'Screen & Controls',
    summary: 'HUD Bar, Map, Hold-Info, Tabs & Unit Controls',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    enemyTag: 'TOUR',
    src: '/assets/lobby/planet-twin_bridges.png',
  }),
  part1_building: Object.freeze({
    id: 'part1_building',
    number: 2,
    name: 'CH 2 · BASE & WORKER BOTS',
    shortTitle: 'Worker Bots, Resources & Building',
    summary: 'Worker Bots, Blue/Gold Crystals, Gas & Barracks',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    enemyTag: 'DRILL',
    src: '/assets/lobby/planet-volcano_basin.png',
  }),
  part2_army: Object.freeze({
    id: 'part2_army',
    number: 3,
    name: 'CH 3 · ARMY, AIR & DEF',
    shortTitle: 'Army, Air & Defense',
    summary: 'Troops, Capacity 30+, Tech, Tanks, Air & Salvage',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    enemyTag: 'DRILL',
    src: '/assets/lobby/planet-astro_deck.png',
  }),
  part3_battling: Object.freeze({
    id: 'part3_battling',
    number: 4,
    name: 'CH 4 · BATTLE & EXPAND',
    shortTitle: 'Battling & Expanding',
    summary: 'Win Rules, Squads, Watchtower, Gold Base & HQ Push',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    enemyTag: 'DRILL',
    src: '/assets/lobby/planet-tut-3.png',
  }),
  part4_factions: Object.freeze({
    id: 'part4_factions',
    number: 5,
    name: 'CH 5 · VERDANT MUTANTS',
    shortTitle: 'Verdant Mutants Faction',
    summary: 'Bio-Roots, Twin Thorn-Hounds, Turtle-Boars & Overgrowth',
    faction: 'swarm',
    enemyFaction: 'vanguard',
    enemyTag: 'DRILL',
    src: '/assets/lobby/planet-tut-4.png?v=2',
  }),
  part5_lotus: Object.freeze({
    id: 'part5_lotus',
    number: 6,
    name: 'CH 6 · LOTUS MONKS',
    shortTitle: 'Lotus Monks Faction',
    summary: 'Chi Shields, Warp-In Point, Blink & Chrono',
    faction: 'lotus',
    enemyFaction: 'swarm',
    enemyTag: 'DRILL',
    src: '/assets/lobby/planet-tut-5.png?v=2',
  }),
  part6_skirmish: Object.freeze({
    id: 'part6_skirmish',
    number: 7,
    name: 'CH 7 · SOLO BOT BATTLE',
    shortTitle: 'Solo Battle vs Easy Bot',
    summary: 'Choose your race above (swipe or arrows), then fight the Easy Bot solo!',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    enemyTag: 'EASY',
    allowPlayerFactionSelect: true,
    src: '/assets/lobby/planet-tut-6.png',
  }),
});

export function renderWarshipHtml(key) {
  if (key === 'cloaked') {
    return `<img class="warship-img warship-img-1v1" data-ship="cloaked" src="/assets/lobby/ship-1v1.png" alt="Unknown 1v1 Opponent Ship" draggable="false" />`;
  }
  const meta = FACTION_META[key] || FACTION_META.vanguard;
  return `<img class="warship-img" data-ship="${meta.id}" src="${meta.src}" alt="${meta.alt}" draggable="false" />`;
}

export function renderPlanetHtml(key, isPeek = false) {
  const meta = MAP_META[key] || TUTORIAL_META[key] || MAP_META.twin_bridges;
  const cls = isPeek ? 'planet-img planet-img-peek' : 'planet-img';
  return `<img class="${cls}" src="${meta.src}" alt="${meta.name}" draggable="false" />`;
}
