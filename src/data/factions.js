import { BALANCE } from '../../balance.js';

const BV = BALANCE.vanguard;
const BS = BALANCE.swarm;
const BL = BALANCE.lotus;

function makeBuilding(def, bal) {
  const supplyProvided = bal.supplyProvided ?? 0;
  const inferredCategory = def.isStaticDefense
    ? 'defense'
    : def.researches?.length
      ? 'science'
      : def.isMainBase || def.isGasExtractor || supplyProvided > 0
        ? 'base'
        : def.trains?.length
          ? 'military'
          : 'base';

  return Object.freeze({
    isMainBase: false,
    isWarpAnchor: false,
    autoLowersForAllies: false,
    isGasExtractor: false,
    isStaticDefense: false,
    supplyProvided: 0,
    requires: Object.freeze([]),
    trains: Object.freeze([]),
    researches: Object.freeze([]),
    ...def,
    category: def.category || inferredCategory,
    mineralCost: bal.mineralCost,
    gasCost: bal.gasCost,
    buildTime: bal.buildTime,
    hp: bal.hp,
    shield: bal.shield ?? 0,
    armor: bal.armor,
    sightRange: bal.sightRange,
    supplyProvided,
    attack: def.attack
      ? Object.freeze({
          armorPen: 0,
          buildingDamageMultiplier: 1,
          ...def.attack,
          ...(bal.attack || {}),
        })
      : null,
  });
}

function makeUnit(def, bal) {
  return Object.freeze({
    isWorker: false,
    isBiological: false,
    isArmored: false,
    isFlying: false,
    isHealer: false,
    spawnCount: bal.spawnCount ?? 1,
    ...def,
    mineralCost: bal.mineralCost,
    gasCost: bal.gasCost,
    supplyCost: bal.supplyCost,
    buildTime: bal.buildTime,
    hp: bal.hp,
    shield: bal.shield ?? 0,
    armor: bal.armor,
    moveSpeed: bal.moveSpeed,
    sightRange: bal.sightRange,
    attack: def.attack
      ? Object.freeze({
          armorPen: 0,
          buildingDamageMultiplier: 1,
          ...def.attack,
          ...(bal.attack || {}),
        })
      : null,
    siegeAttack: def.siegeAttack
      ? Object.freeze({
          armorPen: 0,
          buildingDamageMultiplier: 1,
          ...def.siegeAttack,
          ...(bal.siegeAttack || {}),
        })
      : null,
    heal: def.heal
      ? Object.freeze({
          ...def.heal,
          ...(bal.heal || {}),
        })
      : null,
    ability: def.ability
      ? Object.freeze({
          ...def.ability,
          ...(bal.ability || {}),
        })
      : null,
  });
}

const vanguard = Object.freeze({
  id: 'vanguard',
  name: 'Vanguard Mechs',
  shortName: 'Vanguard',
  tagline: 'Armored mech legions that fortify the line with steel, shields, and heavy firepower.',
  color: '#38bdf8',
  accentColor: '#facc15',
  hasCreep: false,
  hasShields: false,
  hasWarpIn: false,
  warpRadius: 0,
  creepRadius: 0,
  creepSpeedMultiplier: 1,
  creepRegenPerSec: 0,
  startingBuilding: 'cc',
  workerUnit: 'scv',
  supplyBuilding: 'depot',
  gasBuilding: 'refinery',
  defenseBuilding: 'turret',
  airDefenseBuilding: 'flak',
  buildings: Object.freeze({
    cc: makeBuilding(
      {
        id: 'cc',
        name: 'Citadel Core',
        icon: 'cc',
        role: 'Main Base & Bot Hub',
        tileW: 3,
        tileH: 3,
        isMainBase: true,
        trains: Object.freeze(['scv']),
      },
      BV.buildings.cc
    ),
    depot: makeBuilding(
      {
        id: 'depot',
        name: 'Capacity Vault',
        icon: 'depot',
        role: 'Capacity & Ally Gate',
        tileW: 2,
        tileH: 2,
        autoLowersForAllies: true,
      },
      BV.buildings.depot
    ),
    refinery: makeBuilding(
      {
        id: 'refinery',
        name: 'Gas Rig',
        icon: 'refinery',
        role: 'Gas Extractor',
        tileW: 2,
        tileH: 2,
        isGasExtractor: true,
      },
      BV.buildings.refinery
    ),
    barracks: makeBuilding(
      {
        id: 'barracks',
        name: 'Barracks',
        icon: 'barracks',
        role: 'Infantry Training',
        tileW: 3,
        tileH: 3,
        trains: Object.freeze(['marine', 'medic']),
      },
      BV.buildings.barracks
    ),
    techlab: makeBuilding(
      {
        id: 'techlab',
        name: 'Tech Lab',
        icon: 'techlab',
        role: 'Upgrades & Research',
        tileW: 2,
        tileH: 2,
        requires: Object.freeze(['barracks']),
        researches: Object.freeze(['gauss_weapons', 'combat_shields', 'siege_calibrators']),
      },
      BV.buildings.techlab
    ),
    factory: makeBuilding(
      {
        id: 'factory',
        name: 'Factory',
        icon: 'factory',
        role: 'Heavy Mech Armor',
        tileW: 3,
        tileH: 3,
        requires: Object.freeze(['barracks']),
        trains: Object.freeze(['tank']),
      },
      BV.buildings.factory
    ),
    starport: makeBuilding(
      {
        id: 'starport',
        name: 'Sky Hangar',
        icon: 'starport',
        role: 'Aerospace Fleet',
        tileW: 3,
        tileH: 3,
        requires: Object.freeze(['factory']),
        trains: Object.freeze(['wraith', 'battlecruiser']),
      },
      BV.buildings.starport
    ),
    turret: makeBuilding(
      {
        id: 'turret',
        name: 'Rocket Sentry',
        icon: 'turret',
        role: 'Ground Defense',
        tileW: 2,
        tileH: 2,
        isStaticDefense: true,
        requires: Object.freeze(['barracks']),
        attack: {
          canTargetAir: false,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'missile',
        },
      },
      BV.buildings.turret
    ),
    flak: makeBuilding(
      {
        id: 'flak',
        name: 'Flak Battery',
        icon: 'flak',
        role: 'Anti-Air Defense',
        tileW: 2,
        tileH: 2,
        isStaticDefense: true,
        requires: Object.freeze(['factory']),
        attack: {
          canTargetAir: true,
          canTargetGround: false,
          splashRadius: 0,
          projectileType: 'missile',
        },
      },
      BV.buildings.flak
    ),
  }),
  units: Object.freeze({
    scv: makeUnit(
      {
        id: 'scv',
        name: 'Worker Bot',
        icon: 'scv',
        role: 'Worker / Builder',
        isWorker: true,
        isBiological: true,
        radius: 9,
      },
      BV.units.scv
    ),
    marine: makeUnit(
      {
        id: 'marine',
        name: 'Marine',
        icon: 'marine',
        role: 'All-Purpose Trooper',
        isBiological: true,
        radius: 9,
        attack: {
          canTargetAir: true,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'laser',
        },
        ability: {
          id: 'stimpack',
          name: 'Overdrive',
          icon: 'stimpack',
          targetType: 'instant',
          description: `+${Math.round((BALANCE.combat.stimpackSpeedMultiplier - 1) * 100)}% fire & move speed for ${BV.units.marine.ability.duration}s (-${BV.units.marine.ability.hpCost} HP)`,
        },
      },
      BV.units.marine
    ),
    medic: makeUnit(
      {
        id: 'medic',
        name: 'Medic',
        icon: 'medic',
        role: 'Bio Healer',
        isBiological: true,
        isHealer: true,
        radius: 10,
        attack: null,
        heal: {},
      },
      BV.units.medic
    ),
    tank: makeUnit(
      {
        id: 'tank',
        name: 'Mecha Tank',
        icon: 'tank',
        role: 'Artillery Armor',
        isArmored: true,
        radius: 14,
        attack: {
          canTargetAir: false,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'shell',
        },
        siegeAttack: {
          canTargetAir: false,
          canTargetGround: true,
          projectileType: 'artillery',
        },
        ability: {
          id: 'siege_toggle',
          name: 'Siege Mode',
          icon: 'siege_toggle',
          targetType: 'instant',
          description: 'Toggle stationary long-range AoE artillery',
        },
      },
      BV.units.tank
    ),
    wraith: makeUnit(
      {
        id: 'wraith',
        name: 'Interceptor',
        icon: 'wraith',
        role: 'Fast Air Striker',
        isFlying: true,
        radius: 12,
        attack: {
          canTargetAir: true,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'pulse',
        },
      },
      BV.units.wraith
    ),
    battlecruiser: makeUnit(
      {
        id: 'battlecruiser',
        name: 'Dreadnought',
        icon: 'battlecruiser',
        role: 'Capital Flagship',
        isFlying: true,
        isArmored: true,
        radius: 18,
        attack: {
          canTargetAir: true,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'plasma',
        },
        ability: {
          id: 'yamato',
          name: 'Nova Cannon',
          icon: 'yamato',
          targetType: 'point',
          description:
            BV.units.battlecruiser.ability.armorPen > 0
              ? `Fires a ${BV.units.battlecruiser.ability.damage}-damage mega plasma blast (${Math.round(BV.units.battlecruiser.ability.armorPen * 100)}% Armor Pen)`
              : `Fires a ${BV.units.battlecruiser.ability.damage}-damage mega plasma blast`,
        },
      },
      BV.units.battlecruiser
    ),
  }),
  upgrades: Object.freeze({
    gauss_weapons: Object.freeze({
      id: 'gauss_weapons',
      name: 'Pulse Munitions',
      icon: 'gauss_weapons',
      mineralCost: BV.upgrades.gauss_weapons.mineralCost,
      gasCost: BV.upgrades.gauss_weapons.gasCost,
      researchTime: BV.upgrades.gauss_weapons.researchTime,
      buildTime: BV.upgrades.gauss_weapons.researchTime,
      description: `+${BV.upgrades.gauss_weapons.damageBonus} attack damage to all Vanguard Mechs units`,
      effect: Object.freeze({ type: 'damage_bonus', amount: BV.upgrades.gauss_weapons.damageBonus }),
    }),
    combat_shields: Object.freeze({
      id: 'combat_shields',
      name: 'Exo-Plating',
      icon: 'combat_shields',
      mineralCost: BV.upgrades.combat_shields.mineralCost,
      gasCost: BV.upgrades.combat_shields.gasCost,
      researchTime: BV.upgrades.combat_shields.researchTime,
      buildTime: BV.upgrades.combat_shields.researchTime,
      description: `+${BV.upgrades.combat_shields.hpBonus} max HP to Marines & Medics`,
      effect: Object.freeze({
        type: 'hp_bonus',
        unitIds: Object.freeze(['marine', 'medic']),
        amount: BV.upgrades.combat_shields.hpBonus,
      }),
    }),
    siege_calibrators: Object.freeze({
      id: 'siege_calibrators',
      name: 'Long-Range Optics',
      icon: 'siege_calibrators',
      mineralCost: BV.upgrades.siege_calibrators.mineralCost,
      gasCost: BV.upgrades.siege_calibrators.gasCost,
      researchTime: BV.upgrades.siege_calibrators.researchTime,
      buildTime: BV.upgrades.siege_calibrators.researchTime,
      description: `+${BV.upgrades.siege_calibrators.rangeBonus} siege range & +${BV.upgrades.siege_calibrators.damageBonus} siege damage to Mecha Tanks`,
      effect: Object.freeze({
        type: 'siege_bonus',
        unitIds: Object.freeze(['tank']),
        rangeBonus: BV.upgrades.siege_calibrators.rangeBonus,
        damageBonus: BV.upgrades.siege_calibrators.damageBonus,
      }),
    }),
  }),
  commandAbilities: Object.freeze({
    scanner_sweep: Object.freeze({
      id: 'scanner_sweep',
      name: 'Orbital Recon',
      icon: 'scanner_sweep',
      energyCost: BV.commandAbilities.scanner_sweep.energyCost,
      cooldown: BV.commandAbilities.scanner_sweep.cooldown,
      targetType: 'point',
      radius: BV.commandAbilities.scanner_sweep.radius,
      duration: BV.commandAbilities.scanner_sweep.duration,
      description: `Reveals hidden Fog of War in target area for ${BV.commandAbilities.scanner_sweep.duration}s`,
    }),
    mule_drop: Object.freeze({
      id: 'mule_drop',
      name: 'Mega Worker Drop',
      icon: 'mule_drop',
      energyCost: BV.commandAbilities.mule_drop.energyCost,
      cooldown: BV.commandAbilities.mule_drop.cooldown,
      targetType: 'point',
      radius: BV.commandAbilities.mule_drop.radius,
      duration: BV.commandAbilities.mule_drop.duration,
      description: `Drops an automated Mega Worker bot for ${BV.commandAbilities.mule_drop.duration}s (drop on Gas Rig to extract Gas)`,
    }),
  }),
});

const swarm = Object.freeze({
  id: 'swarm',
  name: 'Verdant Mutants',
  shortName: 'Verdant',
  tagline: 'Wild jungle mutants and glowing plantations that spread living roots and overrun foes.',
  color: '#22c55e',
  accentColor: '#facc15',
  hasCreep: true,
  hasShields: false,
  hasWarpIn: false,
  warpRadius: 0,
  creepRadius: BS.creep.radius,
  creepSpeedMultiplier: BS.creep.speedMultiplier,
  creepRegenPerSec: BS.creep.regenPerSec,
  startingBuilding: 'hatchery',
  workerUnit: 'drone',
  supplyBuilding: 'biopod',
  gasBuilding: 'extractor',
  defenseBuilding: 'spore',
  airDefenseBuilding: 'skyspore',
  buildings: Object.freeze({
    hatchery: makeBuilding(
      {
        id: 'hatchery',
        name: 'Heart-Tree',
        icon: 'hatchery',
        role: 'Base Tree & Bio-Roots Hub',
        tileW: 3,
        tileH: 3,
        isMainBase: true,
        trains: Object.freeze(['drone']),
      },
      BS.buildings.hatchery
    ),
    biopod: makeBuilding(
      {
        id: 'biopod',
        name: 'Amber Lantern',
        icon: 'biopod',
        role: 'Capacity & Bio-Roots Node',
        tileW: 2,
        tileH: 2,
      },
      BS.buildings.biopod
    ),
    extractor: makeBuilding(
      {
        id: 'extractor',
        name: 'Root Siphon',
        icon: 'extractor',
        role: 'Gas Extractor',
        tileW: 2,
        tileH: 2,
        isGasExtractor: true,
      },
      BS.buildings.extractor
    ),
    pool: makeBuilding(
      {
        id: 'pool',
        name: 'Briar Nursery',
        icon: 'pool',
        role: 'Thorn-Hound Pack Den',
        tileW: 3,
        tileH: 3,
        trains: Object.freeze(['bugling']),
      },
      BS.buildings.pool
    ),
    evo: makeBuilding(
      {
        id: 'evo',
        name: 'Mutagen Grove',
        icon: 'evo',
        role: 'Bio-Mutations',
        tileW: 2,
        tileH: 2,
        requires: Object.freeze(['pool']),
        researches: Object.freeze(['razor_claws', 'acid_spines', 'carapace_armor']),
      },
      BS.buildings.evo
    ),
    warren: makeBuilding(
      {
        id: 'warren',
        name: 'Moss Burrow',
        icon: 'warren',
        role: 'Armored Mutant Den',
        tileW: 3,
        tileH: 3,
        requires: Object.freeze(['pool']),
        trains: Object.freeze(['roach']),
      },
      BS.buildings.warren
    ),
    hydraden: makeBuilding(
      {
        id: 'hydraden',
        name: 'Venom Thicket',
        icon: 'hydraden',
        role: 'Quill Striker Grove',
        tileW: 3,
        tileH: 3,
        requires: Object.freeze(['warren']),
        trains: Object.freeze(['hydralisk']),
      },
      BS.buildings.hydraden
    ),
    spire: makeBuilding(
      {
        id: 'spire',
        name: 'Apex Canopy',
        icon: 'spire',
        role: 'Apex Flyers & Titans',
        tileW: 3,
        tileH: 3,
        requires: Object.freeze(['hydraden']),
        trains: Object.freeze(['mutalisk', 'ultralisk']),
      },
      BS.buildings.spire
    ),
    spore: makeBuilding(
      {
        id: 'spore',
        name: 'Snap-Blossom',
        icon: 'spore',
        role: 'Ground Defense',
        tileW: 2,
        tileH: 2,
        isStaticDefense: true,
        requires: Object.freeze(['pool']),
        attack: {
          canTargetAir: false,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'spine',
        },
      },
      BS.buildings.spore
    ),
    skyspore: makeBuilding(
      {
        id: 'skyspore',
        name: 'Sky-Needle',
        icon: 'skyspore',
        role: 'Anti-Air Defense',
        tileW: 2,
        tileH: 2,
        isStaticDefense: true,
        requires: Object.freeze(['hydraden']),
        attack: {
          canTargetAir: true,
          canTargetGround: false,
          splashRadius: 0,
          projectileType: 'spine',
        },
      },
      BS.buildings.skyspore
    ),
  }),
  units: Object.freeze({
    drone: makeUnit(
      {
        id: 'drone',
        name: 'Root-Tender',
        icon: 'drone',
        role: 'Worker / Builder',
        isWorker: true,
        isBiological: true,
        radius: 9,
      },
      BS.units.drone
    ),
    bugling: makeUnit(
      {
        id: 'bugling',
        name: 'Thorn-Hound',
        icon: 'bugling',
        role: 'Twin Pack Rusher',
        isBiological: true,
        radius: 8,
        attack: {
          canTargetAir: false,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'melee',
        },
      },
      BS.units.bugling
    ),
    roach: makeUnit(
      {
        id: 'roach',
        name: 'Turtle-Boar',
        icon: 'roach',
        role: 'Siege Venom Artillery',
        isBiological: true,
        isArmored: true,
        radius: 12,
        attack: {
          canTargetAir: false,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'acid',
        },
        ability: {
          id: 'tunnel_regen',
          name: 'Root Burrow',
          icon: 'tunnel_regen',
          targetType: 'instant',
          description: `Burrows into the soil for ${BS.units.roach.ability.duration}s and rapidly regenerates ${BS.units.roach.ability.healAmount} HP`,
        },
      },
      BS.units.roach
    ),
    hydralisk: makeUnit(
      {
        id: 'hydralisk',
        name: 'Briar-Viper',
        icon: 'hydralisk',
        role: 'Ranged Quill Striker',
        isBiological: true,
        radius: 10,
        attack: {
          canTargetAir: true,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'spine',
        },
      },
      BS.units.hydralisk
    ),
    mutalisk: makeUnit(
      {
        id: 'mutalisk',
        name: 'Canopy-Bat',
        icon: 'mutalisk',
        role: 'Bouncing Air Raider',
        isBiological: true,
        isFlying: true,
        radius: 12,
        attack: {
          canTargetAir: true,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'glaive',
        },
      },
      BS.units.mutalisk
    ),
    ultralisk: makeUnit(
      {
        id: 'ultralisk',
        name: 'Bramble Behemoth',
        icon: 'ultralisk',
        role: 'Colossal Cleave Titan',
        isBiological: true,
        isArmored: true,
        radius: 17,
        attack: {
          canTargetAir: false,
          canTargetGround: true,
          projectileType: 'cleave',
        },
        ability: {
          id: 'frenzy_roar',
          name: 'Wild Stampede',
          icon: 'frenzy_roar',
          targetType: 'instant',
          description: `+${Math.round((BALANCE.combat.ultraliskFrenzySpeedMultiplier - 1) * 100)}% move speed & +${BALANCE.combat.ultraliskFrenzyArmorBonus} armor for ${BS.units.ultralisk.ability.duration}s`,
        },
      },
      BS.units.ultralisk
    ),
  }),
  upgrades: Object.freeze({
    razor_claws: Object.freeze({
      id: 'razor_claws',
      name: 'Thorn Fangs',
      icon: 'razor_claws',
      mineralCost: BS.upgrades.razor_claws.mineralCost,
      gasCost: BS.upgrades.razor_claws.gasCost,
      researchTime: BS.upgrades.razor_claws.researchTime,
      buildTime: BS.upgrades.razor_claws.researchTime,
      description: `+${BS.upgrades.razor_claws.damageBonus} melee damage to Thorn-Hounds & Bramble Behemoths`,
      effect: Object.freeze({
        type: 'damage_bonus',
        unitIds: Object.freeze(['bugling', 'ultralisk']),
        amount: BS.upgrades.razor_claws.damageBonus,
      }),
    }),
    acid_spines: Object.freeze({
      id: 'acid_spines',
      name: 'Venom Quills',
      icon: 'acid_spines',
      mineralCost: BS.upgrades.acid_spines.mineralCost,
      gasCost: BS.upgrades.acid_spines.gasCost,
      researchTime: BS.upgrades.acid_spines.researchTime,
      buildTime: BS.upgrades.acid_spines.researchTime,
      description: `+${BS.upgrades.acid_spines.damageBonus} ranged damage to Turtle-Boars, Briar-Vipers & Canopy-Bats`,
      effect: Object.freeze({
        type: 'damage_bonus',
        unitIds: Object.freeze(['roach', 'hydralisk', 'mutalisk']),
        amount: BS.upgrades.acid_spines.damageBonus,
      }),
    }),
    carapace_armor: Object.freeze({
      id: 'carapace_armor',
      name: 'Bark Hide',
      icon: 'carapace_armor',
      mineralCost: BS.upgrades.carapace_armor.mineralCost,
      gasCost: BS.upgrades.carapace_armor.gasCost,
      researchTime: BS.upgrades.carapace_armor.researchTime,
      buildTime: BS.upgrades.carapace_armor.researchTime,
      description: `+${BS.upgrades.carapace_armor.armorBonus} armor to all Verdant Mutants units`,
      effect: Object.freeze({ type: 'armor_bonus', amount: BS.upgrades.carapace_armor.armorBonus }),
    }),
  }),
  commandAbilities: Object.freeze({
    watcher_spore: Object.freeze({
      id: 'watcher_spore',
      name: 'Spore Owl',
      icon: 'watcher_spore',
      energyCost: BS.commandAbilities.watcher_spore.energyCost,
      cooldown: BS.commandAbilities.watcher_spore.cooldown,
      targetType: 'point',
      radius: BS.commandAbilities.watcher_spore.radius,
      duration: BS.commandAbilities.watcher_spore.duration,
      description: `Summons a glowing Spore Owl to reveal Fog of War for ${BS.commandAbilities.watcher_spore.duration}s`,
    }),
    swarm_frenzy: Object.freeze({
      id: 'swarm_frenzy',
      name: 'Wild Overgrowth',
      icon: 'swarm_frenzy',
      energyCost: BS.commandAbilities.swarm_frenzy.energyCost,
      cooldown: BS.commandAbilities.swarm_frenzy.cooldown,
      targetType: 'instant',
      duration: BS.commandAbilities.swarm_frenzy.duration,
      description: `Supercharges all Verdant units (+${Math.round((BALANCE.combat.swarmFrenzySpeedMultiplier - 1) * 100)}% speed & attack rate) for ${BS.commandAbilities.swarm_frenzy.duration}s`,
    }),
  }),
});

const lotus = Object.freeze({
  id: 'lotus',
  name: 'Lotus Monks',
  shortName: 'Lotus',
  tagline: 'Mystic warrior monks who bend astral chi and warp straight into battle.',
  color: '#f5cba7',
  accentColor: '#ff2e93',
  hasCreep: false,
  hasShields: true,
  hasWarpIn: true,
  warpRadius: BL.warpRadius,
  creepRadius: 0,
  creepSpeedMultiplier: 1,
  creepRegenPerSec: 0,
  startingBuilding: 'monastery',
  workerUnit: 'initiate',
  supplyBuilding: 'shrine',
  gasBuilding: 'chiwell',
  defenseBuilding: 'obelisk',
  airDefenseBuilding: 'skyobelisk',
  buildings: Object.freeze({
    monastery: makeBuilding(
      {
        id: 'monastery',
        name: 'Monastery',
        icon: 'monastery',
        role: 'Sanctuary Core & Warp Field',
        tileW: 3,
        tileH: 3,
        isMainBase: true,
        isWarpAnchor: true,
        trains: Object.freeze(['initiate']),
      },
      BL.buildings.monastery
    ),
    shrine: makeBuilding(
      {
        id: 'shrine',
        name: 'Spirit Shrine',
        icon: 'shrine',
        role: 'Capacity & Warp Field',
        tileW: 2,
        tileH: 2,
        isWarpAnchor: true,
      },
      BL.buildings.shrine
    ),
    chiwell: makeBuilding(
      {
        id: 'chiwell',
        name: 'Chi Well',
        icon: 'chiwell',
        role: 'Gas Extractor',
        tileW: 2,
        tileH: 2,
        isGasExtractor: true,
      },
      BL.buildings.chiwell
    ),
    sanctum: makeBuilding(
      {
        id: 'sanctum',
        name: 'Lotus Dojo',
        icon: 'sanctum',
        role: 'Martial & Energy Adepts',
        tileW: 3,
        tileH: 3,
        trains: Object.freeze(['acolyte', 'channeler']),
      },
      BL.buildings.sanctum
    ),
    meditation: makeBuilding(
      {
        id: 'meditation',
        name: 'Meditation Hall',
        icon: 'meditation',
        role: 'Chi Disciplines & Upgrades',
        tileW: 2,
        tileH: 2,
        requires: Object.freeze(['sanctum']),
        researches: Object.freeze(['focused_chi', 'harmonic_barrier', 'astral_resonance']),
      },
      BL.buildings.meditation
    ),
    astralhall: makeBuilding(
      {
        id: 'astralhall',
        name: 'Astral Hall',
        icon: 'astralhall',
        role: 'Chi-Wave Masters',
        tileW: 3,
        tileH: 3,
        requires: Object.freeze(['sanctum']),
        trains: Object.freeze(['sage']),
      },
      BL.buildings.astralhall
    ),
    pagoda: makeBuilding(
      {
        id: 'pagoda',
        name: 'Sky Pagoda',
        icon: 'pagoda',
        role: 'Levitating Apex Order',
        tileW: 3,
        tileH: 3,
        requires: Object.freeze(['astralhall']),
        trains: Object.freeze(['skymonk', 'avatar']),
      },
      BL.buildings.pagoda
    ),
    obelisk: makeBuilding(
      {
        id: 'obelisk',
        name: 'Lotus Obelisk',
        icon: 'obelisk',
        role: 'Ground Defense',
        tileW: 2,
        tileH: 2,
        isStaticDefense: true,
        requires: Object.freeze(['sanctum']),
        attack: {
          canTargetAir: false,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'chi_orb',
        },
      },
      BL.buildings.obelisk
    ),
    skyobelisk: makeBuilding(
      {
        id: 'skyobelisk',
        name: 'Sky Spire',
        icon: 'skyobelisk',
        role: 'Anti-Air Defense',
        tileW: 2,
        tileH: 2,
        isStaticDefense: true,
        requires: Object.freeze(['astralhall']),
        attack: {
          canTargetAir: true,
          canTargetGround: false,
          splashRadius: 0,
          projectileType: 'chi_orb',
        },
      },
      BL.buildings.skyobelisk
    ),
  }),
  units: Object.freeze({
    initiate: makeUnit(
      {
        id: 'initiate',
        name: 'Initiate',
        icon: 'initiate',
        role: 'Worker / Builder',
        isWorker: true,
        isBiological: false,
        radius: 9,
      },
      BL.units.initiate
    ),
    acolyte: makeUnit(
      {
        id: 'acolyte',
        name: 'Acolyte',
        icon: 'acolyte',
        role: 'Elite Blink Martialist',
        isBiological: false,
        radius: 10,
        attack: {
          canTargetAir: false,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'chi_strike',
        },
        ability: {
          id: 'chi_blink',
          name: 'Chi Blink',
          icon: 'chi_blink',
          targetType: 'point',
          description: `Teleports up to ${BL.units.acolyte.ability.range}px toward target point, crossing chasms & gaps`,
        },
      },
      BL.units.acolyte
    ),
    channeler: makeUnit(
      {
        id: 'channeler',
        name: 'Channeler',
        icon: 'channeler',
        role: 'Ranged Chi Striker',
        isBiological: false,
        radius: 10,
        attack: {
          canTargetAir: true,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'chi_orb',
        },
      },
      BL.units.channeler
    ),
    sage: makeUnit(
      {
        id: 'sage',
        name: 'Lotus Sage',
        icon: 'sage',
        role: 'AoE Chi-Wave Caster',
        isBiological: false,
        radius: 12,
        attack: {
          canTargetAir: false,
          canTargetGround: true,
          projectileType: 'chi_wave',
        },
      },
      BL.units.sage
    ),
    skymonk: makeUnit(
      {
        id: 'skymonk',
        name: 'Sky Monk',
        icon: 'skymonk',
        role: 'Levitating Air Raider',
        isBiological: false,
        isFlying: true,
        radius: 12,
        attack: {
          canTargetAir: true,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'chi_orb',
        },
      },
      BL.units.skymonk
    ),
    avatar: makeUnit(
      {
        id: 'avatar',
        name: 'Astral Avatar',
        icon: 'avatar',
        role: 'Colossal Energy Titan',
        isBiological: false,
        isFlying: true,
        isArmored: true,
        radius: 17,
        attack: {
          canTargetAir: true,
          canTargetGround: true,
          projectileType: 'astral_beam',
        },
        ability: {
          id: 'astral_storm',
          name: 'Astral Storm',
          icon: 'astral_storm',
          targetType: 'point',
          description:
            BL.units.avatar.ability.armorPen > 0
              ? `Summons a ${BL.units.avatar.ability.duration}s storm dealing ${BL.units.avatar.ability.damage} AoE damage to Ground & Air (${Math.round(BL.units.avatar.ability.armorPen * 100)}% Armor Pen)`
              : `Summons a ${BL.units.avatar.ability.duration}s storm dealing ${BL.units.avatar.ability.damage} AoE damage to Ground & Air`,
        },
      },
      BL.units.avatar
    ),
  }),
  upgrades: Object.freeze({
    focused_chi: Object.freeze({
      id: 'focused_chi',
      name: 'Focused Chi',
      icon: 'focused_chi',
      mineralCost: BL.upgrades.focused_chi.mineralCost,
      gasCost: BL.upgrades.focused_chi.gasCost,
      researchTime: BL.upgrades.focused_chi.researchTime,
      buildTime: BL.upgrades.focused_chi.researchTime,
      description: `+${BL.upgrades.focused_chi.damageBonus} attack damage to all Lotus units`,
      effect: Object.freeze({ type: 'damage_bonus', amount: BL.upgrades.focused_chi.damageBonus }),
    }),
    harmonic_barrier: Object.freeze({
      id: 'harmonic_barrier',
      name: 'Harmonic Barrier',
      icon: 'harmonic_barrier',
      mineralCost: BL.upgrades.harmonic_barrier.mineralCost,
      gasCost: BL.upgrades.harmonic_barrier.gasCost,
      researchTime: BL.upgrades.harmonic_barrier.researchTime,
      buildTime: BL.upgrades.harmonic_barrier.researchTime,
      description:
        BL.upgrades.harmonic_barrier.shieldArmorBonus > 0
          ? `+${Math.round((BL.upgrades.harmonic_barrier.shieldMultiplier - 1) * 100)}% max Chi Shields & +${BL.upgrades.harmonic_barrier.shieldArmorBonus} shield armor`
          : `+${Math.round((BL.upgrades.harmonic_barrier.shieldMultiplier - 1) * 100)}% max Chi Shields`,
      effect: Object.freeze({
        type: 'shield_bonus',
        shieldMultiplier: BL.upgrades.harmonic_barrier.shieldMultiplier,
        shieldArmorBonus: BL.upgrades.harmonic_barrier.shieldArmorBonus,
      }),
    }),
    astral_resonance: Object.freeze({
      id: 'astral_resonance',
      name: 'Astral Resonance',
      icon: 'astral_resonance',
      mineralCost: BL.upgrades.astral_resonance.mineralCost,
      gasCost: BL.upgrades.astral_resonance.gasCost,
      researchTime: BL.upgrades.astral_resonance.researchTime,
      buildTime: BL.upgrades.astral_resonance.researchTime,
      description: `-${Math.round((1 - BL.upgrades.astral_resonance.cooldownMultiplier) * 100)}% ability cooldown & +${Math.round((BL.upgrades.astral_resonance.shieldRegenMultiplier - 1) * 100)}% shield recharge`,
      effect: Object.freeze({
        type: 'resonance_bonus',
        cooldownMultiplier: BL.upgrades.astral_resonance.cooldownMultiplier,
        shieldRegenMultiplier: BL.upgrades.astral_resonance.shieldRegenMultiplier,
      }),
    }),
  }),
  commandAbilities: Object.freeze({
    third_eye: Object.freeze({
      id: 'third_eye',
      name: 'Third Eye',
      icon: 'third_eye',
      energyCost: BL.commandAbilities.third_eye.energyCost,
      cooldown: BL.commandAbilities.third_eye.cooldown,
      targetType: 'point',
      radius: BL.commandAbilities.third_eye.radius,
      duration: BL.commandAbilities.third_eye.duration,
      description: `Reveals Fog of War at target point for ${BL.commandAbilities.third_eye.duration}s`,
    }),
    chrono_meditation: Object.freeze({
      id: 'chrono_meditation',
      name: 'Chrono Focus',
      icon: 'chrono_meditation',
      energyCost: BL.commandAbilities.chrono_meditation.energyCost,
      cooldown: BL.commandAbilities.chrono_meditation.cooldown,
      targetType: 'instant',
      duration: BL.commandAbilities.chrono_meditation.duration,
      description: `Boosts all Lotus training & research speed by +${Math.round((BALANCE.combat.chronoMeditationSpeedMultiplier - 1) * 100)}% for ${BL.commandAbilities.chrono_meditation.duration}s`,
    }),
  }),
});

export const FACTIONS = Object.freeze({
  vanguard,
  swarm,
  lotus,
});

export const FACTION_LIST = Object.freeze([vanguard, swarm, lotus]);

export function getFaction(factionId) {
  return typeof factionId === 'string' && Object.hasOwn(FACTIONS, factionId)
    ? FACTIONS[factionId]
    : null;
}

export function getRandomFactionId(rng = Math.random, excludeId = null) {
  const pool =
    excludeId && FACTION_LIST.length > 1
      ? FACTION_LIST.filter((f) => f.id !== excludeId)
      : FACTION_LIST;
  const list = pool.length > 0 ? pool : FACTION_LIST;
  const n = list.length;
  if (n <= 0) return 'vanguard';
  const r = Number(rng());
  const idx = Number.isFinite(r) ? Math.abs(Math.floor(r * n)) % n : 0;
  return list[idx]?.id || 'vanguard';
}

export function resolveFactionId(factionId, rng = Math.random, excludeId = null) {
  if (factionId === 'random') {
    return getRandomFactionId(rng, excludeId);
  }
  return typeof factionId === 'string' && Object.hasOwn(FACTIONS, factionId)
    ? factionId
    : 'vanguard';
}

export function getUnitDef(factionId, unitTypeId) {
  const units = getFaction(factionId)?.units;
  return units && typeof unitTypeId === 'string' && Object.hasOwn(units, unitTypeId)
    ? units[unitTypeId]
    : null;
}

export function getBuildingDef(factionId, buildingTypeId) {
  const buildings = getFaction(factionId)?.buildings;
  return buildings && typeof buildingTypeId === 'string' && Object.hasOwn(buildings, buildingTypeId)
    ? buildings[buildingTypeId]
    : null;
}

export function getUpgradeDef(factionId, upgradeId) {
  const upgrades = getFaction(factionId)?.upgrades;
  return upgrades && typeof upgradeId === 'string' && Object.hasOwn(upgrades, upgradeId)
    ? upgrades[upgradeId]
    : null;
}

export function getCommandAbilityDef(factionId, abilityId) {
  const abilities = getFaction(factionId)?.commandAbilities;
  return abilities && typeof abilityId === 'string' && Object.hasOwn(abilities, abilityId)
    ? abilities[abilityId]
    : null;
}
