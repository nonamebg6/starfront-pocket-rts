import { BALANCE } from '../../balance.js';

const BV = BALANCE.vanguard;
const BS = BALANCE.swarm;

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
    armor: bal.armor,
    sightRange: bal.sightRange,
    supplyProvided,
    attack: def.attack
      ? Object.freeze({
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
    armor: bal.armor,
    moveSpeed: bal.moveSpeed,
    sightRange: bal.sightRange,
    attack: def.attack
      ? Object.freeze({
          ...def.attack,
          ...(bal.attack || {}),
        })
      : null,
    siegeAttack: def.siegeAttack
      ? Object.freeze({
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
  name: 'Terran Vanguard',
  shortName: 'Vanguard',
  tagline: 'Armored mechs, lowering bunker gates, and heavy artillery.',
  color: '#38bdf8',
  accentColor: '#facc15',
  hasCreep: false,
  creepRadius: 0,
  creepSpeedMultiplier: 1,
  creepRegenPerSec: 0,
  startingBuilding: 'cc',
  workerUnit: 'scv',
  supplyBuilding: 'depot',
  gasBuilding: 'refinery',
  defenseBuilding: 'turret',
  buildings: Object.freeze({
    cc: makeBuilding(
      {
        id: 'cc',
        name: 'Command Center',
        icon: 'cc',
        role: 'Main Base & Worker Hub',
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
        name: 'Capacity Depot',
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
        name: 'Refinery',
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
        role: 'Heavy Armor',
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
        name: 'Starport',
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
        name: 'Missile Turret',
        icon: 'turret',
        role: 'Static Defense',
        tileW: 2,
        tileH: 2,
        isStaticDefense: true,
        requires: Object.freeze(['barracks']),
        attack: {
          canTargetAir: true,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'missile',
        },
      },
      BV.buildings.turret
    ),
  }),
  units: Object.freeze({
    scv: makeUnit(
      {
        id: 'scv',
        name: 'SCV',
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
          name: 'Stimpack',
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
        name: 'Siege Tank',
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
        name: 'Wraith',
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
        name: 'Battlecruiser',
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
          name: 'Yamato Blast',
          icon: 'yamato',
          targetType: 'point',
          description: `Fires a ${BV.units.battlecruiser.ability.damage}-damage mega plasma blast`,
        },
      },
      BV.units.battlecruiser
    ),
  }),
  upgrades: Object.freeze({
    gauss_weapons: Object.freeze({
      id: 'gauss_weapons',
      name: 'Gauss Weapons',
      icon: 'gauss_weapons',
      mineralCost: BV.upgrades.gauss_weapons.mineralCost,
      gasCost: BV.upgrades.gauss_weapons.gasCost,
      researchTime: BV.upgrades.gauss_weapons.researchTime,
      buildTime: BV.upgrades.gauss_weapons.researchTime,
      description: `+${BV.upgrades.gauss_weapons.damageBonus} attack damage to all Vanguard units`,
      effect: Object.freeze({ type: 'damage_bonus', amount: BV.upgrades.gauss_weapons.damageBonus }),
    }),
    combat_shields: Object.freeze({
      id: 'combat_shields',
      name: 'Combat Shields',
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
      name: 'Siege Calibrators',
      icon: 'siege_calibrators',
      mineralCost: BV.upgrades.siege_calibrators.mineralCost,
      gasCost: BV.upgrades.siege_calibrators.gasCost,
      researchTime: BV.upgrades.siege_calibrators.researchTime,
      buildTime: BV.upgrades.siege_calibrators.researchTime,
      description: `+${BV.upgrades.siege_calibrators.rangeBonus} siege range & +${BV.upgrades.siege_calibrators.damageBonus} siege damage to Siege Tanks`,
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
      name: 'Radar Scan',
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
      name: 'M.U.L.E. Drop',
      icon: 'mule_drop',
      energyCost: BV.commandAbilities.mule_drop.energyCost,
      cooldown: BV.commandAbilities.mule_drop.cooldown,
      targetType: 'point',
      radius: BV.commandAbilities.mule_drop.radius,
      duration: BV.commandAbilities.mule_drop.duration,
      description: `Drops an automated super-miner bot for ${BV.commandAbilities.mule_drop.duration}s`,
    }),
  }),
});

const swarm = Object.freeze({
  id: 'swarm',
  name: 'Kryll Swarm',
  shortName: 'Swarm',
  tagline: 'Fast bio-creep broods, burrowing bruisers, and sky glaives.',
  color: '#a855f7',
  accentColor: '#84cc16',
  hasCreep: true,
  creepRadius: BS.creep.radius,
  creepSpeedMultiplier: BS.creep.speedMultiplier,
  creepRegenPerSec: BS.creep.regenPerSec,
  startingBuilding: 'hatchery',
  workerUnit: 'drone',
  supplyBuilding: 'biopod',
  gasBuilding: 'extractor',
  defenseBuilding: 'spore',
  buildings: Object.freeze({
    hatchery: makeBuilding(
      {
        id: 'hatchery',
        name: 'Hatchery',
        icon: 'hatchery',
        role: 'Hive Core & Creep Hub',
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
        name: 'Bio-Pod',
        icon: 'biopod',
        role: 'Capacity & Creep Node',
        tileW: 2,
        tileH: 2,
      },
      BS.buildings.biopod
    ),
    extractor: makeBuilding(
      {
        id: 'extractor',
        name: 'Extractor',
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
        name: 'Spawning Pool',
        icon: 'pool',
        role: 'Swarmling Brood',
        tileW: 3,
        tileH: 3,
        trains: Object.freeze(['bugling']),
      },
      BS.buildings.pool
    ),
    evo: makeBuilding(
      {
        id: 'evo',
        name: 'Evolution Chamber',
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
        name: 'Roach Warren',
        icon: 'warren',
        role: 'Armored Bio-Breeder',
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
        name: 'Hydralisk Den',
        icon: 'hydraden',
        role: 'Spine Striker Hive',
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
        name: 'Greater Spire',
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
        name: 'Spore Colony',
        icon: 'spore',
        role: 'Static Defense',
        tileW: 2,
        tileH: 2,
        isStaticDefense: true,
        requires: Object.freeze(['pool']),
        attack: {
          canTargetAir: true,
          canTargetGround: true,
          splashRadius: 0,
          projectileType: 'spine',
        },
      },
      BS.buildings.spore
    ),
  }),
  units: Object.freeze({
    drone: makeUnit(
      {
        id: 'drone',
        name: 'Drone',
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
        name: 'Bugling',
        icon: 'bugling',
        role: 'Twin Rush Swarmer',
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
        name: 'Roach',
        icon: 'roach',
        role: 'Armored Acid Bruiser',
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
          name: 'Tunnel Heal',
          icon: 'tunnel_regen',
          targetType: 'instant',
          description: `Burrows for ${BS.units.roach.ability.duration}s and rapidly regenerates ${BS.units.roach.ability.healAmount} HP`,
        },
      },
      BS.units.roach
    ),
    hydralisk: makeUnit(
      {
        id: 'hydralisk',
        name: 'Hydralisk',
        icon: 'hydralisk',
        role: 'Ranged Spine Striker',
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
        name: 'Mutalisk',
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
        name: 'Ultralisk',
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
          name: 'Mega Charge',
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
      name: 'Razor Claws',
      icon: 'razor_claws',
      mineralCost: BS.upgrades.razor_claws.mineralCost,
      gasCost: BS.upgrades.razor_claws.gasCost,
      researchTime: BS.upgrades.razor_claws.researchTime,
      buildTime: BS.upgrades.razor_claws.researchTime,
      description: `+${BS.upgrades.razor_claws.damageBonus} melee damage to Buglings & Ultralisks`,
      effect: Object.freeze({
        type: 'damage_bonus',
        unitIds: Object.freeze(['bugling', 'ultralisk']),
        amount: BS.upgrades.razor_claws.damageBonus,
      }),
    }),
    acid_spines: Object.freeze({
      id: 'acid_spines',
      name: 'Acid Spines',
      icon: 'acid_spines',
      mineralCost: BS.upgrades.acid_spines.mineralCost,
      gasCost: BS.upgrades.acid_spines.gasCost,
      researchTime: BS.upgrades.acid_spines.researchTime,
      buildTime: BS.upgrades.acid_spines.researchTime,
      description: `+${BS.upgrades.acid_spines.damageBonus} ranged damage to Roaches, Hydralisks & Mutalisks`,
      effect: Object.freeze({
        type: 'damage_bonus',
        unitIds: Object.freeze(['roach', 'hydralisk', 'mutalisk']),
        amount: BS.upgrades.acid_spines.damageBonus,
      }),
    }),
    carapace_armor: Object.freeze({
      id: 'carapace_armor',
      name: 'Carapace Armor',
      icon: 'carapace_armor',
      mineralCost: BS.upgrades.carapace_armor.mineralCost,
      gasCost: BS.upgrades.carapace_armor.gasCost,
      researchTime: BS.upgrades.carapace_armor.researchTime,
      buildTime: BS.upgrades.carapace_armor.researchTime,
      description: `+${BS.upgrades.carapace_armor.armorBonus} armor to all Kryll Swarm units`,
      effect: Object.freeze({ type: 'armor_bonus', amount: BS.upgrades.carapace_armor.armorBonus }),
    }),
  }),
  commandAbilities: Object.freeze({
    watcher_spore: Object.freeze({
      id: 'watcher_spore',
      name: 'Watcher Eye',
      icon: 'watcher_spore',
      energyCost: BS.commandAbilities.watcher_spore.energyCost,
      cooldown: BS.commandAbilities.watcher_spore.cooldown,
      targetType: 'point',
      radius: BS.commandAbilities.watcher_spore.radius,
      duration: BS.commandAbilities.watcher_spore.duration,
      description: `Reveals Fog of War at target point for ${BS.commandAbilities.watcher_spore.duration}s`,
    }),
    swarm_frenzy: Object.freeze({
      id: 'swarm_frenzy',
      name: 'Swarm Frenzy',
      icon: 'swarm_frenzy',
      energyCost: BS.commandAbilities.swarm_frenzy.energyCost,
      cooldown: BS.commandAbilities.swarm_frenzy.cooldown,
      targetType: 'instant',
      duration: BS.commandAbilities.swarm_frenzy.duration,
      description: `Supercharges all Swarm units (+${Math.round((BALANCE.combat.swarmFrenzySpeedMultiplier - 1) * 100)}% speed & attack rate) for ${BS.commandAbilities.swarm_frenzy.duration}s`,
    }),
  }),
});

export const FACTIONS = Object.freeze({
  vanguard,
  swarm,
});

export const FACTION_LIST = Object.freeze([vanguard, swarm]);

export function getFaction(factionId) {
  return FACTIONS[factionId] ?? null;
}

export function getUnitDef(factionId, unitTypeId) {
  return FACTIONS[factionId]?.units?.[unitTypeId] ?? null;
}

export function getBuildingDef(factionId, buildingTypeId) {
  return FACTIONS[factionId]?.buildings?.[buildingTypeId] ?? null;
}

export function getUpgradeDef(factionId, upgradeId) {
  return FACTIONS[factionId]?.upgrades?.[upgradeId] ?? null;
}

export function getCommandAbilityDef(factionId, abilityId) {
  return FACTIONS[factionId]?.commandAbilities?.[abilityId] ?? null;
}
