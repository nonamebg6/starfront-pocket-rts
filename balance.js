/**
 * ============================================================================
 * STARFRONT: POCKET CARTOON RTS — MASTER BALANCE CONFIG
 * ============================================================================
 * Edit any number below, save this file, and refresh your browser to test!
 * (For live 1v1 multiplayer rooms, restart `node server.mjs` after editing.)
 * ============================================================================
 */

export const BALANCE = {
  // --------------------------------------------------------------------------
  // 1. MATCH CLOCK, OVERTIME & WATCHTOWER
  // --------------------------------------------------------------------------
  match: {
    regulationSec: 210,            // 0:00 - 3:30: Normal 1x economy
    overtimeEndSec: 360,           // 3:30 - 6:00: 2x Overdrive + Sudden Death
    tiebreakerMaxSec: 375,         // 6:00 - 6:15: Hard cap tiebreaker resolve
    overtimeHarvestMultiplier: 2,  // Mining yield multiplier during Overtime/Tiebreaker
    tiebreakerDrainHpPerSec: 120,  // HP/sec drained from main bases after 6:00
    watchtowerCaptureSec: 1.5,     // Seconds to capture the central Watchtower
    watchtowerRadius: 40,          // Capture circle radius (world px)
    watchtowerVisionRadius: 180,   // Fog-of-War reveal radius when captured
    watchtowerEnergyBonusPerSec: 1.4, // Extra Commander Energy/sec while held
  },

  // --------------------------------------------------------------------------
  // 2. ECONOMY, HARVESTING & QUEUES
  // --------------------------------------------------------------------------
  economy: {
    startingMinerals: 200,
    startingGas: 0,
    startingEnergy: 35,
    maxEnergy: 100,
    startingWorkers: 5,
    energyRegenRegulation: 2.5,    // Commander Energy/sec during Regulation
    energyRegenOvertime: 5.0,      // Commander Energy/sec during Overtime/Tiebreaker
    mineralNodeAmount: 1500,
    mineralYieldPerTrip: 8,
    goldNodeAmount: 1800,
    goldYieldPerTrip: 12,
    gasNodeAmount: 2000,
    gasYieldPerTrip: 8,
    workerMiningTimeSec: 1.6,      // Seconds a normal worker takes to mine 1 trip
    muleMiningTimeSec: 1.4,        // Seconds a M.U.L.E. takes to mine 1 trip
    muleYieldMultiplier: 1.50,     // M.U.L.E. mineral yield multiplier per trip
    muleHp: 90,
    muleMoveSpeed: 92,
    salvageRefundRatio: 0.75,      // Fraction of building cost refunded on Salvage
    maxQueueLength: 5,             // Max items queued per production/research building
    autoGasWorkersOnComplete: 2,   // Workers auto-assigned when a Refinery/Extractor finishes
  },

  // --------------------------------------------------------------------------
  // 3. SHARED COMBAT & ABILITY MODIFIERS
  // --------------------------------------------------------------------------
  combat: {
    splashDamageMultiplier: 0.6,           // Splash damage fraction on secondary targets
    mutaliskBounceMultipliers: [0.6, 0.35],// 1st and 2nd Mutalisk glaive bounce multipliers
    mutaliskBounceRange: 68,               // Max px distance between glaive bounces
    stimpackSpeedMultiplier: 1.45,
    stimpackFireRateMultiplier: 1.45,
    swarmFrenzySpeedMultiplier: 1.35,
    swarmFrenzyFireRateMultiplier: 1.35,
    ultraliskFrenzySpeedMultiplier: 1.45,
    ultraliskFrenzyArmorBonus: 25,
    chronoMeditationSpeedMultiplier: 1.6,
    depotLowerRadius: 28,                  // Distance at which Supply Depots lower for allies
    smartAttackMoveEnemyRadius: 95,        // World px (~4.75 tiles): Attack-Move within this radius of visible enemies attacks; farther acts as Move to disengage cleanly
    callForHelpRadius: 175,                // World px (~8.75 tiles): local squad shout radius when a unit takes damage
    callForHelpBuildingRadius: 200,        // World px (~10 tiles): shout radius when a friendly building takes damage
    callForHelpCooldownSec: 0.75,          // Min seconds between distress shouts from the same entity
    targetPriorityPenalties: {
      combat: 0,                           // Armed combat units & Medics (isWorker === false)
      defense: 400,                        // Constructed static defense structures (isStaticDefense && isConstructed)
      worker: 800,                         // Workers (SCV / Drone / Initiate / MULE: isWorker === true)
      building: 1200,                      // Non-defensive or unconstructed buildings
    },
    targetStickinessBias: 28,              // Score bonus (px-equiv) for current in-range target
    firingRevealRadius: 48,                // World px: brief reveal radius around shooter firing from Fog
    firingRevealDurationSec: 1.5,          // Seconds shooter reveal remains active
    defenderLeashDistance: 230,            // World px: max distance from guard position before defenders return
    defenderGuardArriveRadius: 18,         // World px: arrival threshold to settle back to IDLE at guard post
    formationSpacing: 22,                  // World px: lateral spacing between units in a move formation row
    formationRowSpacing: 22,               // World px: depth spacing between formation rows/ranks
    formationConcaveCurve: 0.25,           // Forward wing curvature factor for concave arc
    formationMaxPerRow: 5,                 // Max units per formation rank before adding a second rank
    meleeWrapMaxRange: 36,                 // Max weapon range (px) using perimeter wrap-around steering
  },

  // --------------------------------------------------------------------------
  // 4. TERRAN VANGUARD
  // --------------------------------------------------------------------------
  vanguard: {
    buildings: {
      cc: {
        mineralCost: 300, gasCost: 0, buildTime: 18,
        hp: 1500, armor: 30, sightRange: 175, supplyProvided: 12,
      },
      depot: {
        mineralCost: 75, gasCost: 0, buildTime: 7,
        hp: 420, armor: 15, sightRange: 120, supplyProvided: 10,
      },
      refinery: {
        mineralCost: 75, gasCost: 0, buildTime: 8,
        hp: 500, armor: 15, sightRange: 115, supplyProvided: 0,
      },
      barracks: {
        mineralCost: 125, gasCost: 0, buildTime: 10,
        hp: 850, armor: 15, sightRange: 140, supplyProvided: 0,
      },
      techlab: {
        mineralCost: 100, gasCost: 25, buildTime: 9,
        hp: 550, armor: 15, sightRange: 120, supplyProvided: 0,
      },
      factory: {
        mineralCost: 150, gasCost: 75, buildTime: 12,
        hp: 1000, armor: 30, sightRange: 140, supplyProvided: 0,
      },
      starport: {
        mineralCost: 150, gasCost: 100, buildTime: 13,
        hp: 1000, armor: 15, sightRange: 150, supplyProvided: 0,
      },
      turret: {
        mineralCost: 120, gasCost: 0, buildTime: 10,
        hp: 460, armor: 30, sightRange: 170, supplyProvided: 0,
        attack: { damage: 10, armorPen: 0, range: 145, cooldown: 0.42, firstAttackDelay: 0, splashRadius: 0 },
      },
      flak: {
        mineralCost: 100, gasCost: 0, buildTime: 8,
        hp: 280, armor: 15, sightRange: 175, supplyProvided: 0,
        attack: { damage: 11, armorPen: 0, range: 155, cooldown: 0.84, firstAttackDelay: 0, splashRadius: 0 },
      },
    },
    units: {
      scv: {
        mineralCost: 50, gasCost: 0, supplyCost: 1, buildTime: 5,
        hp: 60, armor: 0, moveSpeed: 74, sightRange: 125,
      },
      marine: {
        mineralCost: 50, gasCost: 0, supplyCost: 1, buildTime: 5.9,
        hp: 65, armor: 0, moveSpeed: 78, sightRange: 145,
        attack: { damage: 9, armorPen: 0, range: 118, cooldown: 0.73, firstAttackDelay: 0, splashRadius: 0 },
        ability: { cooldown: 12, hpCost: 8, duration: 7 },
      },
      medic: {
        mineralCost: 60, gasCost: 25, supplyCost: 1, buildTime: 6.8,
        hp: 78, armor: 10, moveSpeed: 80, sightRange: 140,
        heal: { rate: 12, range: 85 },
      },
      tank: {
        mineralCost: 135, gasCost: 85, supplyCost: 3, buildTime: 10,
        hp: 190, armor: 30, moveSpeed: 58, sightRange: 180,
        attack: { damage: 23, armorPen: 0.45, range: 130, cooldown: 1.15, firstAttackDelay: 0, splashRadius: 0 },
        siegeAttack: { damage: 42, armorPen: 0.50, buildingDamageMultiplier: 1.35, range: 215, cooldown: 2.0, firstAttackDelay: 0, splashRadius: 38 },
        ability: { cooldown: 1.5 },
      },
      wraith: {
        mineralCost: 120, gasCost: 60, supplyCost: 2, buildTime: 9,
        hp: 135, armor: 0, moveSpeed: 108, sightRange: 165,
        attack: { damage: 16, armorPen: 0.30, range: 125, cooldown: 0.85, firstAttackDelay: 0, splashRadius: 0 },
      },
      battlecruiser: {
        mineralCost: 240, gasCost: 160, supplyCost: 5, buildTime: 15,
        hp: 415, armor: 45, moveSpeed: 56, sightRange: 185,
        attack: { damage: 14, armorPen: 0.35, range: 135, cooldown: 0.46, firstAttackDelay: 0, splashRadius: 0 },
        ability: { range: 210, cooldown: 16, damage: 190, armorPen: 0.50, splashRadius: 28 },
      },
    },
    upgrades: {
      gauss_weapons: { mineralCost: 100, gasCost: 50, researchTime: 14, damageBonus: 2 },
      combat_shields: { mineralCost: 100, gasCost: 50, researchTime: 14, hpBonus: 16 },
      siege_calibrators: { mineralCost: 125, gasCost: 75, researchTime: 16, rangeBonus: 25, damageBonus: 14 },
    },
    commandAbilities: {
      scanner_sweep: { energyCost: 35, cooldown: 10, radius: 135, duration: 10 },
      mule_drop: { energyCost: 45, cooldown: 24, radius: 45, duration: 15 },
    },
  },

  // --------------------------------------------------------------------------
  // 5. KRYLL SWARM
  // --------------------------------------------------------------------------
  swarm: {
    creep: {
      radius: 110,
      speedMultiplier: 1.22,
      regenPerSec: 4,
    },
    buildings: {
      hatchery: {
        mineralCost: 300, gasCost: 0, buildTime: 18,
        hp: 1500, armor: 30, sightRange: 175, supplyProvided: 12,
      },
      biopod: {
        mineralCost: 75, gasCost: 0, buildTime: 7,
        hp: 400, armor: 0, sightRange: 135, supplyProvided: 10,
      },
      extractor: {
        mineralCost: 75, gasCost: 0, buildTime: 8,
        hp: 500, armor: 15, sightRange: 115, supplyProvided: 0,
      },
      pool: {
        mineralCost: 125, gasCost: 0, buildTime: 10,
        hp: 850, armor: 15, sightRange: 140, supplyProvided: 0,
      },
      evo: {
        mineralCost: 100, gasCost: 25, buildTime: 9,
        hp: 550, armor: 15, sightRange: 120, supplyProvided: 0,
      },
      warren: {
        mineralCost: 135, gasCost: 40, buildTime: 11,
        hp: 900, armor: 15, sightRange: 140, supplyProvided: 0,
      },
      hydraden: {
        mineralCost: 140, gasCost: 75, buildTime: 10,
        hp: 920, armor: 15, sightRange: 140, supplyProvided: 0,
      },
      spire: {
        mineralCost: 150, gasCost: 100, buildTime: 11,
        hp: 950, armor: 15, sightRange: 150, supplyProvided: 0,
      },
      spore: {
        mineralCost: 120, gasCost: 0, buildTime: 10,
        hp: 460, armor: 30, sightRange: 170, supplyProvided: 0,
        attack: { damage: 9, armorPen: 0, range: 145, cooldown: 0.39, firstAttackDelay: 0, splashRadius: 0 },
      },
      skyspore: {
        mineralCost: 100, gasCost: 0, buildTime: 8,
        hp: 280, armor: 15, sightRange: 175, supplyProvided: 0,
        attack: { damage: 10, armorPen: 0, range: 152, cooldown: 0.78, firstAttackDelay: 0, splashRadius: 0 },
      },
    },
    units: {
      drone: {
        mineralCost: 50, gasCost: 0, supplyCost: 1, buildTime: 5,
        hp: 60, armor: 0, moveSpeed: 76, sightRange: 125,
      },
      bugling: {
        spawnCount: 2,
        mineralCost: 50, gasCost: 0, supplyCost: 1, buildTime: 5,
        hp: 38, armor: 0, moveSpeed: 104, sightRange: 135,
        attack: { damage: 7, armorPen: 0, range: 22, cooldown: 0.62, firstAttackDelay: 0.15, splashRadius: 0 },
      },
      roach: {
        mineralCost: 115, gasCost: 55, supplyCost: 3, buildTime: 8.5,
        hp: 165, armor: 30, moveSpeed: 64, sightRange: 180,
        attack: { damage: 24, armorPen: 0.45, buildingDamageMultiplier: 1.30, range: 165, cooldown: 1.35, firstAttackDelay: 0.18, splashRadius: 0 },
        ability: { cooldown: 14, duration: 3, healAmount: 85 },
      },
      hydralisk: {
        mineralCost: 90, gasCost: 45, supplyCost: 2, buildTime: 7.2,
        hp: 110, armor: 0, moveSpeed: 78, sightRange: 155,
        attack: { damage: 14, armorPen: 0.30, range: 132, cooldown: 0.68, firstAttackDelay: 0.16, splashRadius: 0 },
      },
      mutalisk: {
        mineralCost: 115, gasCost: 75, supplyCost: 2, buildTime: 9.5,
        hp: 140, armor: 0, moveSpeed: 112, sightRange: 165,
        attack: { damage: 15, armorPen: 0.25, range: 115, cooldown: 0.92, firstAttackDelay: 0.16, splashRadius: 0, bounceCount: 2 },
      },
      ultralisk: {
        mineralCost: 230, gasCost: 150, supplyCost: 5, buildTime: 14.5,
        hp: 500, armor: 50, moveSpeed: 78, sightRange: 165,
        attack: { damage: 40, armorPen: 0.40, range: 30, cooldown: 0.95, firstAttackDelay: 0.35, splashRadius: 40 },
        ability: { cooldown: 14, duration: 6 },
      },
    },
    upgrades: {
      razor_claws: { mineralCost: 100, gasCost: 50, researchTime: 14, damageBonus: 3 },
      acid_spines: { mineralCost: 100, gasCost: 50, researchTime: 14, damageBonus: 3 },
      carapace_armor: { mineralCost: 125, gasCost: 75, researchTime: 16, armorBonus: 20 },
    },
    commandAbilities: {
      watcher_spore: { energyCost: 30, cooldown: 10, radius: 130, duration: 12 },
      swarm_frenzy: { energyCost: 55, cooldown: 20, duration: 8 },
    },
  },

  // --------------------------------------------------------------------------
  // 6. LOTUS COVENANT
  // --------------------------------------------------------------------------
  lotus: {
    warpRadius: 130,
    shields: {
      regenDelaySec: 4.6,
      unitRegenPerSec: 8.8,
      buildingRegenPerSec: 13,
    },
    buildings: {
      monastery: {
        mineralCost: 300, gasCost: 0, buildTime: 18,
        hp: 900, shield: 600, armor: 45, sightRange: 175, supplyProvided: 12,
      },
      shrine: {
        mineralCost: 75, gasCost: 0, buildTime: 7,
        hp: 240, shield: 180, armor: 15, sightRange: 130, supplyProvided: 10,
      },
      chiwell: {
        mineralCost: 75, gasCost: 0, buildTime: 8,
        hp: 300, shield: 200, armor: 15, sightRange: 115, supplyProvided: 0,
      },
      sanctum: {
        mineralCost: 125, gasCost: 0, buildTime: 10,
        hp: 500, shield: 350, armor: 15, sightRange: 140, supplyProvided: 0,
      },
      meditation: {
        mineralCost: 100, gasCost: 25, buildTime: 9,
        hp: 330, shield: 220, armor: 15, sightRange: 120, supplyProvided: 0,
      },
      astralhall: {
        mineralCost: 150, gasCost: 75, buildTime: 12,
        hp: 580, shield: 420, armor: 15, sightRange: 140, supplyProvided: 0,
      },
      pagoda: {
        mineralCost: 150, gasCost: 100, buildTime: 13,
        hp: 580, shield: 420, armor: 15, sightRange: 150, supplyProvided: 0,
      },
      obelisk: {
        mineralCost: 120, gasCost: 0, buildTime: 10,
        hp: 290, shield: 170, armor: 45, sightRange: 170, supplyProvided: 0,
        attack: { damage: 11, armorPen: 0, range: 145, cooldown: 0.46, firstAttackDelay: 0, splashRadius: 0 },
      },
      skyobelisk: {
        mineralCost: 100, gasCost: 0, buildTime: 8,
        hp: 165, shield: 115, armor: 15, sightRange: 175, supplyProvided: 0,
        attack: { damage: 12, armorPen: 0, range: 155, cooldown: 0.90, firstAttackDelay: 0, splashRadius: 0 },
      },
    },
    units: {
      initiate: {
        mineralCost: 50, gasCost: 0, supplyCost: 1, buildTime: 5,
        hp: 35, shield: 25, armor: 0, moveSpeed: 76, sightRange: 125,
      },
      acolyte: {
        mineralCost: 70, gasCost: 0, supplyCost: 1.5, buildTime: 5.8,
        hp: 88, shield: 68, armor: 15, moveSpeed: 88, sightRange: 145,
        attack: { damage: 16, armorPen: 0, range: 24, cooldown: 0.70, firstAttackDelay: 0.20, splashRadius: 0 },
        ability: { range: 125, cooldown: 14 },
      },
      channeler: {
        mineralCost: 80, gasCost: 35, supplyCost: 2, buildTime: 7.5,
        hp: 80, shield: 60, armor: 12, moveSpeed: 78, sightRange: 150,
        attack: { damage: 19, armorPen: 0.45, range: 130, cooldown: 0.82, firstAttackDelay: 0.20, splashRadius: 0 },
      },
      sage: {
        mineralCost: 135, gasCost: 80, supplyCost: 3, buildTime: 9.5,
        hp: 95, shield: 75, armor: 15, moveSpeed: 66, sightRange: 180,
        attack: { damage: 25, armorPen: 0.40, buildingDamageMultiplier: 1.30, range: 165, cooldown: 1.25, firstAttackDelay: 0.38, splashRadius: 36 },
      },
      skymonk: {
        mineralCost: 130, gasCost: 70, supplyCost: 2, buildTime: 9,
        hp: 80, shield: 70, armor: 0, moveSpeed: 114, sightRange: 165,
        attack: { damage: 18, armorPen: 0.30, range: 125, cooldown: 0.85, firstAttackDelay: 0.24, splashRadius: 0 },
      },
      avatar: {
        mineralCost: 250, gasCost: 170, supplyCost: 5, buildTime: 15,
        hp: 250, shield: 220, armor: 45, moveSpeed: 62, sightRange: 180,
        attack: { damage: 33, armorPen: 0.40, range: 135, cooldown: 0.95, firstAttackDelay: 0.22, splashRadius: 26 },
        ability: { range: 195, cooldown: 16, damage: 135, armorPen: 0.40, duration: 3.5, radius: 48 },
      },
    },
    upgrades: {
      focused_chi: { mineralCost: 100, gasCost: 50, researchTime: 14, damageBonus: 3 },
      harmonic_barrier: { mineralCost: 100, gasCost: 50, researchTime: 14, shieldMultiplier: 1.20, shieldArmorBonus: 15 },
      astral_resonance: { mineralCost: 125, gasCost: 75, researchTime: 16, cooldownMultiplier: 0.8, shieldRegenMultiplier: 1.25 },
    },
    commandAbilities: {
      third_eye: { energyCost: 30, cooldown: 10, radius: 135, duration: 11 },
      chrono_meditation: { energyCost: 45, cooldown: 18, duration: 12 },
    },
  },

  // --------------------------------------------------------------------------
  // 7. AI COMMANDER TUNING
  // --------------------------------------------------------------------------
  ai: {
    // Dedicated ultra-easy bot for the unassisted final Tutorial chapter (excluded from Random vs-Bot pool)
    tutorialEasy: {
      label: 'Academy Easy',
      decisionInterval: 6.5,
      microInterval: 4.0,
      openingDelay: 30,
      maxMacroActionsPerTick: 1,
      maxProductionQueue: 1,
      maxProd1: 1,
      workerCap: 4,
      expandedWorkerBonus: 0,
      maxSupplyCap: 22,
      maxArmySupply: 4,
      allowExpansion: false,
      maxExpansions: 0,
      allowTier2: false,
      allowTier3: false,
      allowUpgrades: false,
      maxUpgrades: 0,
      expansionTime: 999,
      waveSize: 4,
      waveSupplyScale: 0.35,
      attackCooldown: 60,
      maxDefenseStructures: 0,
      scoutTime: 95,
      rescoutInterval: 999,
      useAbilities: false,
      useCommandAbilities: false,
      commandAbilityCooldownMult: 3.0,
      reactivity: 0,
      contestWatchtower: false,
      allowFlankHarass: false,
      allowRetreat: false,
      allowCounterAttack: false,
      allowForwardWarp: false,
      allowKiteInjured: false,
      allowFocusFire: false,
    },
    difficulties: {
      recruit: {
        label: 'Recruit',
        decisionInterval: 3.0,
        microInterval: 2.3,
        openingDelay: 15,
        maxMacroActionsPerTick: 1,
        maxProductionQueue: 1,
        workerCap: 5,
        expandedWorkerBonus: 0,
        maxSupplyCap: 28,
        maxArmySupply: 14,
        allowExpansion: false,
        maxExpansions: 0,
        allowTier2: true,
        allowTier3: false,
        allowUpgrades: false,
        maxUpgrades: 0,
        expansionTime: 999,
        waveSize: 8,
        waveSupplyScale: 0.6,
        attackCooldown: 34,
        maxDefenseStructures: 1,
        scoutTime: 50,
        rescoutInterval: 999,
        useAbilities: false,
        useCommandAbilities: false,
        commandAbilityCooldownMult: 2.5,
        reactivity: 0,
        contestWatchtower: false,
        allowFlankHarass: false,
        allowRetreat: false,
        allowCounterAttack: false,
        allowForwardWarp: false,
        allowKiteInjured: false,
        allowFocusFire: false,
      },
      veteran: {
        label: 'Veteran',
        decisionInterval: 1.45,
        microInterval: 1.3,
        openingDelay: 5,
        maxMacroActionsPerTick: 2,
        maxProductionQueue: 1,
        workerCap: 7,
        expandedWorkerBonus: 1,
        maxSupplyCap: 52,
        maxArmySupply: 28,
        allowExpansion: true,
        maxExpansions: 1,
        allowTier2: true,
        allowTier3: true,
        allowUpgrades: true,
        maxUpgrades: 1,
        expansionTime: 135,
        waveSize: 6,
        waveSupplyScale: 0.85,
        attackCooldown: 18,
        maxDefenseStructures: 1,
        scoutTime: 28,
        rescoutInterval: 75,
        useAbilities: true,
        useCommandAbilities: false,
        commandAbilityCooldownMult: 1.6,
        reactivity: 0.4,
        contestWatchtower: true,
        allowFlankHarass: false,
        allowRetreat: true,
        allowCounterAttack: false,
        allowForwardWarp: false,
        allowKiteInjured: false,
        allowFocusFire: false,
      },
      commander: {
        label: 'Commander',
        decisionInterval: 0.65,
        microInterval: 0.55,
        openingDelay: 1,
        maxMacroActionsPerTick: 3,
        maxProductionQueue: 2,
        workerCap: 8,
        expandedWorkerBonus: 3,
        maxSupplyCap: 84,
        maxArmySupply: 52,
        allowExpansion: true,
        maxExpansions: 1,
        allowTier2: true,
        allowTier3: true,
        allowUpgrades: true,
        maxUpgrades: 2,
        expansionTime: 96,
        waveSize: 6,
        waveSupplyScale: 0.92,
        attackCooldown: 11,
        maxDefenseStructures: 2,
        scoutTime: 20,
        rescoutInterval: 45,
        useAbilities: true,
        useCommandAbilities: true,
        commandAbilityCooldownMult: 1.35,
        reactivity: 0.75,
        contestWatchtower: true,
        allowFlankHarass: true,
        allowRetreat: true,
        allowCounterAttack: true,
        allowForwardWarp: false,
        allowKiteInjured: false,
        allowFocusFire: false,
      },
      grandmaster: {
        label: 'GM',
        decisionInterval: 0.22,
        microInterval: 0.2,
        openingDelay: 0,
        maxMacroActionsPerTick: 6,
        maxProductionQueue: 2,
        workerCap: 10,
        expandedWorkerBonus: 4,
        maxSupplyCap: 120,
        maxArmySupply: 100,
        allowExpansion: true,
        maxExpansions: 2,
        allowTier2: true,
        allowTier3: true,
        allowUpgrades: true,
        maxUpgrades: 3,
        expansionTime: 86,
        waveSize: 5,
        waveSupplyScale: 0.9,
        attackCooldown: 7,
        maxDefenseStructures: 2,
        scoutTime: 18,
        rescoutInterval: 34,
        useAbilities: true,
        useCommandAbilities: true,
        commandAbilityCooldownMult: 0.65,
        reactivity: 1.0,
        contestWatchtower: true,
        allowFlankHarass: true,
        allowRetreat: true,
        allowCounterAttack: true,
        allowForwardWarp: true,
        allowKiteInjured: true,
        allowFocusFire: true,
      },
    },
    personalities: {
      aggressive: {
        label: 'Rusher',
        workerDelta: -1,
        waveDelta: -2,
        defenseDelta: -1,
        expansionOffset: 38,
        gasDelaySec: 18,
        targetProd1: 2,
        targetProd2: 1,
        rushProd1First: true,
        earlyPushTime: 32,
        earlyPushSupply: 8,
        midPushSupply: 13,
        latePushSupply: 18,
        attackCooldownMult: 0.78,
        homeGarrisonRatio: 0,
        watchtowerPriority: 0.65,
        retreatLossRatio: 0.58,
        preferTier: 't1',
        airHarassBias: 0.4,
        upgradePriority: 0.5,
      },
      balanced: {
        label: 'Tactician',
        workerDelta: 0,
        waveDelta: 0,
        defenseDelta: 0,
        expansionOffset: 0,
        gasDelaySec: 6,
        targetProd1: 2,
        targetProd2: 2,
        rushProd1First: false,
        earlyPushTime: 60,
        earlyPushSupply: 12,
        midPushSupply: 16,
        latePushSupply: 22,
        attackCooldownMult: 1.0,
        homeGarrisonRatio: 0.08,
        watchtowerPriority: 1.0,
        retreatLossRatio: 0.45,
        preferTier: 'mixed',
        airHarassBias: 0.55,
        upgradePriority: 0.75,
      },
      macro: {
        label: 'Expand',
        workerDelta: 2,
        waveDelta: 1,
        defenseDelta: 0,
        expansionOffset: -42,
        gasDelaySec: 16,
        targetProd1: 2,
        targetProd2: 2,
        rushProd1First: false,
        earlyPushTime: 88,
        earlyPushSupply: 16,
        midPushSupply: 22,
        latePushSupply: 28,
        attackCooldownMult: 1.15,
        homeGarrisonRatio: 0.15,
        watchtowerPriority: 0.85,
        retreatLossRatio: 0.4,
        preferTier: 'mixed',
        airHarassBias: 0.35,
        upgradePriority: 0.85,
      },
      tech: {
        label: 'Tech',
        workerDelta: 0,
        waveDelta: 1,
        defenseDelta: 0,
        expansionOffset: 18,
        gasDelaySec: 3,
        targetProd1: 1,
        targetProd2: 1,
        rushProd1First: false,
        earlyPushTime: 92,
        earlyPushSupply: 13,
        midPushSupply: 18,
        latePushSupply: 24,
        attackCooldownMult: 1.05,
        homeGarrisonRatio: 0.15,
        watchtowerPriority: 0.45,
        retreatLossRatio: 0.38,
        preferTier: 't3_air',
        airHarassBias: 1.0,
        upgradePriority: 0.7,
      },
      turtle: {
        label: 'Fortress',
        workerDelta: 1,
        waveDelta: 2,
        defenseDelta: 2,
        expansionOffset: -18,
        gasDelaySec: 10,
        targetProd1: 1,
        targetProd2: 2,
        rushProd1First: false,
        earlyPushTime: 130,
        earlyPushSupply: 20,
        midPushSupply: 25,
        latePushSupply: 30,
        attackCooldownMult: 1.35,
        homeGarrisonRatio: 0.28,
        watchtowerPriority: 0.4,
        retreatLossRatio: 0.35,
        preferTier: 'siege_heavy',
        airHarassBias: 0.15,
        upgradePriority: 1.0,
      },
      faction: {
        label: 'By Race',
        isFactionBased: true,
        workerDelta: 0,
        waveDelta: 0,
        defenseDelta: 0,
        expansionOffset: 0,
        gasDelaySec: 8,
        targetProd1: 2,
        targetProd2: 2,
        rushProd1First: false,
        earlyPushTime: 65,
        earlyPushSupply: 13,
        midPushSupply: 19,
        latePushSupply: 26,
        attackCooldownMult: 1.0,
        homeGarrisonRatio: 0.1,
        watchtowerPriority: 0.85,
        retreatLossRatio: 0.42,
        preferTier: 'mixed',
        airHarassBias: 0.6,
        upgradePriority: 0.85,
      },
    },
    factionProfiles: {
      // Terran Vanguard: Bio-Mech Siege + Watchtower M.U.L.E. tempo + Battlecruiser finisher
      vanguard: {
        label: 'Vanguard Siege',
        signature: 'vanguard_siege',
        workerDelta: 0,
        waveDelta: 1,
        defenseDelta: 1,
        expansionOffset: -12,
        gasDelaySec: 8,
        targetProd1: 2,
        targetProd2: 2,
        rushProd1First: false,
        earlyPushTime: 76,
        earlyPushSupply: 15,
        midPushSupply: 21,
        latePushSupply: 28,
        attackCooldownMult: 1.05,
        homeGarrisonRatio: 0.14,
        watchtowerPriority: 0.95,
        retreatLossRatio: 0.4,
        preferTier: 'siege_heavy',
        airHarassBias: 0.25,
        upgradePriority: 0.95,
      },
      // Kryll Swarm: Early Bugling pressure -> Fast Gold Expand + Creep flood + Mutalisk raids & Frenzy
      swarm: {
        label: 'Swarm Overrun',
        signature: 'swarm_overrun',
        workerDelta: 2,
        waveDelta: -1,
        defenseDelta: -1,
        expansionOffset: -36,
        gasDelaySec: 12,
        targetProd1: 2,
        targetProd2: 2,
        rushProd1First: false,
        earlyPushTime: 40,
        earlyPushSupply: 9,
        midPushSupply: 17,
        latePushSupply: 26,
        attackCooldownMult: 0.86,
        homeGarrisonRatio: 0.05,
        watchtowerPriority: 0.85,
        retreatLossRatio: 0.48,
        preferTier: 'mixed',
        airHarassBias: 1.0,
        upgradePriority: 0.75,
      },
      // Lotus Covenant: Chrono tech + Forward Spirit Warp-In + Shield-Blink hit-and-run + AoE Sages & Avatars
      lotus: {
        label: 'Lotus Ascendant',
        signature: 'lotus_warp',
        workerDelta: 0,
        waveDelta: 0,
        defenseDelta: 0,
        expansionOffset: 6,
        gasDelaySec: 4,
        targetProd1: 2,
        targetProd2: 2,
        rushProd1First: false,
        earlyPushTime: 96,
        earlyPushSupply: 16,
        midPushSupply: 20,
        latePushSupply: 26,
        attackCooldownMult: 0.9,
        homeGarrisonRatio: 0.12,
        watchtowerPriority: 0.8,
        retreatLossRatio: 0.36,
        preferTier: 't3_air',
        airHarassBias: 0.85,
        upgradePriority: 0.95,
      },
    },
  },
};
