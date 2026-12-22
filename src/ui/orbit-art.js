export const FACTION_ORDER = Object.freeze(['vanguard', 'swarm', 'lotus', 'random']);
export const OPPONENT_ORDER = Object.freeze(['random', 'vanguard', 'swarm', 'lotus']);
export const MAP_ORDER = Object.freeze(['twin_bridges', 'volcano_basin', 'astro_deck', 'random']);

export const TUTORIAL_ORDER = Object.freeze([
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
    full: 'Terran Vanguard',
    accent: '#38bdf8',
    src: '/assets/lobby/ship-vanguard.png',
    alt: 'Terran Vanguard Battlecruiser',
  }),
  swarm: Object.freeze({
    id: 'swarm',
    short: 'KRYLL',
    full: 'Kryll Swarm',
    accent: '#a3e635',
    src: '/assets/lobby/ship-swarm.png',
    alt: 'Kryll Swarm Bio-Leviathan',
  }),
  lotus: Object.freeze({
    id: 'lotus',
    short: 'LOTUS',
    full: 'Lotus Covenant',
    accent: '#ff2e93',
    src: '/assets/lobby/ship-lotus.png',
    alt: 'Lotus Covenant Astral Carrier',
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
    subtitle: 'Lava Flanks',
    src: '/assets/lobby/planet-volcano_basin.png',
  }),
  astro_deck: Object.freeze({
    id: 'astro_deck',
    name: 'Astro-Deck',
    subtitle: 'Space Station',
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
  part1_building: Object.freeze({
    id: 'part1_building',
    number: 1,
    name: 'CH 1 · BASE & SCVS',
    shortTitle: 'SCVs, Resources & Building',
    summary: 'SCVs, Blue/Gold Crystals, Gas & Barracks',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    enemyTag: 'DRILL',
    src: '/assets/lobby/planet-twin_bridges.png',
  }),
  part2_army: Object.freeze({
    id: 'part2_army',
    number: 2,
    name: 'CH 2 · ARMY & TECH',
    shortTitle: 'Army & Upgrades',
    summary: 'Troop Roles, Capacity 30+, Tech Lab & Tanks',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    enemyTag: 'DRILL',
    src: '/assets/lobby/planet-astro_deck.png',
  }),
  part3_battling: Object.freeze({
    id: 'part3_battling',
    number: 3,
    name: 'CH 3 · BATTLE TACTICS',
    shortTitle: 'Battling & Winning',
    summary: 'Win Rules, Lasso, Watchtower & HQ Push',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    enemyTag: 'DRILL',
    src: '/assets/lobby/planet-tut-3.png',
  }),
  part4_factions: Object.freeze({
    id: 'part4_factions',
    number: 4,
    name: 'CH 4 · KRYLL SWARM',
    shortTitle: 'Kryll Swarm Faction',
    summary: 'Bio-Creep, Twin Buglings, Roaches & Frenzy',
    faction: 'swarm',
    enemyFaction: 'vanguard',
    enemyTag: 'DRILL',
    src: '/assets/lobby/planet-tut-4.png',
  }),
  part5_lotus: Object.freeze({
    id: 'part5_lotus',
    number: 5,
    name: 'CH 5 · LOTUS COVENANT',
    shortTitle: 'Lotus Covenant Faction',
    summary: 'Chi Shields, Warp-In Point, Blink & Chrono',
    faction: 'lotus',
    enemyFaction: 'swarm',
    enemyTag: 'DRILL',
    src: '/assets/lobby/planet-tut-5.png',
  }),
  part6_skirmish: Object.freeze({
    id: 'part6_skirmish',
    number: 6,
    name: 'CH 6 · FIRST BATTLE',
    shortTitle: 'First Real Battle',
    summary: 'Easy Bot: Defend 1-Min Raids & Push Hive',
    faction: 'vanguard',
    enemyFaction: 'swarm',
    enemyTag: 'EASY',
    src: '/assets/lobby/planet-tut-6.png',
  }),
});

export function renderWarshipHtml(key) {
  if (key === 'cloaked') {
    return `
      <div class="ship-cloak-wrap" aria-hidden="true">
        <img class="warship-img warship-img-cloaked" src="/assets/lobby/ship-random.png" alt="Unknown 1v1 Opponent Ship" draggable="false" />
        <span class="cloak-scanline"></span>
        <span class="cloak-reticle">?</span>
      </div>
    `;
  }
  const meta = FACTION_META[key] || FACTION_META.vanguard;
  return `<img class="warship-img" src="${meta.src}" alt="${meta.alt}" draggable="false" />`;
}

export function renderPlanetHtml(key, isPeek = false) {
  const meta = MAP_META[key] || TUTORIAL_META[key] || MAP_META.twin_bridges;
  const cls = isPeek ? 'planet-img planet-img-peek' : 'planet-img';
  return `<img class="${cls}" src="${meta.src}" alt="${meta.name}" draggable="false" />`;
}
