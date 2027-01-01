import { BALANCE } from '../../balance.js';
import {
  getProjectileTravelDuration,
  resolveUnitAttackTiming,
} from '../data/attackTiming.js';
import {
  ENTITY_KINDS,
  ORDER_TYPES,
  TILE_SIZE,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from '../data/constants.js';
import { getFaction, getUnitDef } from '../data/factions.js';

const MELEE_ATTACK_TYPES = new Set(['melee', 'cleave', 'chi_strike']);

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * League-of-Legends-style hyperbolic armor damage multiplier.
 * - Armor Penetration reduces positive armor by a percentage: EffectiveArmor = Armor * (1 - ArmorPen)
 * - Every +1 effective armor adds +1% effective HP (attack-speed neutral, strictly monotonic).
 */
export function computeArmorDamageMultiplier(armor, armorPen = 0) {
  const pen = clamp(Number(armorPen) || 0, 0, 1);
  const rawArmor = Number(armor) || 0;
  const effectiveArmor = rawArmor >= 0 ? rawArmor * (1 - pen) : rawArmor;
  if (effectiveArmor >= 0) {
    return 100 / (100 + effectiveArmor);
  }
  return 2 - 100 / (100 - effectiveArmor);
}

function getMeleeContactPoint(attacker, target, angle) {
  if (target.kind === ENTITY_KINDS.BUILDING) {
    const bx = target.tileX * TILE_SIZE;
    const by = target.tileY * TILE_SIZE;
    const bw = target.tileW * TILE_SIZE;
    const bh = target.tileH * TILE_SIZE;
    const cx = Math.max(bx, Math.min(attacker.x, bx + bw));
    const cy = Math.max(by, Math.min(attacker.y, by + bh));
    return {
      x: cx + Math.cos(angle) * 2.5,
      y: cy + Math.sin(angle) * 2.5,
    };
  }
  const inset = Math.min(target.radius || 10, 10) * 0.52;
  return {
    x: target.x - Math.cos(angle) * inset,
    y: target.y - Math.sin(angle) * inset,
  };
}

function hashIdUnitOffset(id) {
  const str = String(id || '');
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const unit = ((h >>> 0) / 4294967295) * 2 - 1;
  return unit * 0.85;
}

function distToEntityEdge(attacker, target) {
  if (target.kind === ENTITY_KINDS.BUILDING) {
    const bx = target.tileX * TILE_SIZE;
    const by = target.tileY * TILE_SIZE;
    const bw = target.tileW * TILE_SIZE;
    const bh = target.tileH * TILE_SIZE;
    const cx = Math.max(bx, Math.min(attacker.x, bx + bw));
    const cy = Math.max(by, Math.min(attacker.y, by + bh));
    return Math.hypot(attacker.x - cx, attacker.y - cy);
  }
  const d = Math.hypot(target.x - attacker.x, target.y - attacker.y);
  return Math.max(0, d - (target.radius || 0));
}

function facePoint(entity, tx, ty) {
  const dx = tx - entity.x;
  const dy = ty - entity.y;
  if (dx * dx + dy * dy > 1e-4) {
    entity.facing = Math.atan2(dy, dx);
  }
}

export class CombatSystem {
  isOnCreep(world, entity) {
    const faction = getFaction(entity.factionId);
    if (!faction || !faction.hasCreep) return false;
    const creepR = faction.creepRadius || 110;
    const creepRSq = creepR * creepR;

    const buildings = world._buildings || world.entities;
    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (
        b.kind === ENTITY_KINDS.BUILDING &&
        !b.isDead &&
        b.hp > 0 &&
        b.team === entity.team &&
        b.factionId === entity.factionId &&
        b.isConstructed
      ) {
        const dx = entity.x - b.x;
        const dy = entity.y - b.y;
        if (dx * dx + dy * dy <= creepRSq) {
          return true;
        }
      }
    }
    return false;
  }

  getEffectiveShieldArmor(world, entity) {
    if (
      entity.kind === ENTITY_KINDS.UNIT &&
      entity.factionId === 'lotus' &&
      world.hasUpgrade(entity.team, 'harmonic_barrier')
    ) {
      return BALANCE.lotus.upgrades.harmonic_barrier.shieldArmorBonus;
    }
    return 0;
  }

  getEffectiveArmor(world, entity) {
    let armor = entity.armor || 0;
    if (entity.kind === ENTITY_KINDS.UNIT) {
      if (entity.factionId === 'swarm' && world.hasUpgrade(entity.team, 'carapace_armor')) {
        armor += BALANCE.swarm.upgrades.carapace_armor.armorBonus;
      }
      if (entity.frenzyTimer > 0) {
        armor += BALANCE.combat.ultraliskFrenzyArmorBonus;
      }
    }
    return armor;
  }

  calculateMitigatedDamage(world, rawDamage, target, armorPen = 0) {
    if (!(rawDamage > 0)) return 0;
    const armor = this.getEffectiveArmor(world, target);
    return rawDamage * computeArmorDamageMultiplier(armor, armorPen);
  }

  _computeAttackRawDamage(effAttack, target, baseDamage = null) {
    let raw = baseDamage != null ? Number(baseDamage) || 0 : Number(effAttack?.damage) || 0;
    if (
      target?.kind === ENTITY_KINDS.BUILDING &&
      effAttack?.buildingDamageMultiplier > 0 &&
      effAttack.buildingDamageMultiplier !== 1
    ) {
      raw *= effAttack.buildingDamageMultiplier;
    }
    return raw;
  }

  getEffectiveMoveSpeed(world, entity) {
    if (entity.isSieged || entity.isBurrowed) return 0;
    let speed = entity.moveSpeed || 0;
    if (speed <= 0) return 0;

    if (entity.factionId === 'swarm') {
      const faction = getFaction('swarm');
      if (this.isOnCreep(world, entity)) {
        speed *= faction.creepSpeedMultiplier || 1.22;
      }
      if (world.teams[entity.team]?.buffs?.swarmFrenzyTimer > 0) {
        speed *= BALANCE.combat.swarmFrenzySpeedMultiplier;
      }
    }

    if (entity.stimTimer > 0) {
      speed *= BALANCE.combat.stimpackSpeedMultiplier;
    }
    if (entity.frenzyTimer > 0) {
      speed *= BALANCE.combat.ultraliskFrenzySpeedMultiplier;
    }
    return speed;
  }

  getEffectiveAttack(world, entity) {
    if (entity.isBurrowed) return null;

    let baseAttack = entity.attack || null;
    let isSiege = false;
    if (entity.typeId === 'tank' && entity.isSieged) {
      const def = getUnitDef(entity.factionId, 'tank');
      baseAttack = def?.siegeAttack || baseAttack;
      isSiege = true;
    }
    if (!baseAttack) return null;

    let damage = baseAttack.damage;
    let range = baseAttack.range;
    let rateMult = 1;

    if (entity.kind === ENTITY_KINDS.UNIT) {
      if (entity.factionId === 'vanguard' && world.hasUpgrade(entity.team, 'gauss_weapons')) {
        damage += BALANCE.vanguard.upgrades.gauss_weapons.damageBonus;
      }
      if (entity.factionId === 'lotus' && world.hasUpgrade(entity.team, 'focused_chi')) {
        damage += BALANCE.lotus.upgrades.focused_chi.damageBonus;
      }
      if (
        isSiege &&
        entity.typeId === 'tank' &&
        world.hasUpgrade(entity.team, 'siege_calibrators')
      ) {
        damage += BALANCE.vanguard.upgrades.siege_calibrators.damageBonus;
        range += BALANCE.vanguard.upgrades.siege_calibrators.rangeBonus;
      }
      if (
        (entity.typeId === 'bugling' || entity.typeId === 'ultralisk') &&
        world.hasUpgrade(entity.team, 'razor_claws')
      ) {
        damage += BALANCE.swarm.upgrades.razor_claws.damageBonus;
      }
      if (
        (entity.typeId === 'roach' ||
          entity.typeId === 'hydralisk' ||
          entity.typeId === 'mutalisk') &&
        world.hasUpgrade(entity.team, 'acid_spines')
      ) {
        damage += BALANCE.swarm.upgrades.acid_spines.damageBonus;
      }

      if (entity.stimTimer > 0) {
        rateMult *= BALANCE.combat.stimpackFireRateMultiplier;
      }
      if (
        entity.factionId === 'swarm' &&
        world.teams[entity.team]?.buffs?.swarmFrenzyTimer > 0
      ) {
        rateMult *= BALANCE.combat.swarmFrenzyFireRateMultiplier;
      }
    }

    return {
      ...baseAttack,
      damage,
      range,
      cooldown: baseAttack.cooldown / rateMult,
      firstAttackDelay: Math.max(0, Number(baseAttack.firstAttackDelay) || 0) / rateMult,
    };
  }

  _canHit(effAttack, target) {
    return target.isFlying ? Boolean(effAttack.canTargetAir) : Boolean(effAttack.canTargetGround);
  }

  _getTargetPriorityPenalty(candidate) {
    const penalties = BALANCE.combat.targetPriorityPenalties || {};
    if (candidate.kind === ENTITY_KINDS.BUILDING) {
      return candidate.isStaticDefense && candidate.isConstructed
        ? (penalties.defense ?? 400)
        : (penalties.building ?? 1200);
    }
    if (candidate.isWorker) {
      return penalties.worker ?? 800;
    }
    return penalties.combat ?? 0;
  }

  _findBestTarget(world, attacker, effAttack, maxDist, currentTargetId = attacker.autoTargetId) {
    let best = null;
    let bestScore = Infinity;
    const stickinessBias = BALANCE.combat.targetStickinessBias ?? 28;

    for (const candidate of world.entities) {
      if (candidate.isDead || candidate.hp <= 0) continue;
      if (candidate.team === attacker.team) continue;
      if (!this._canHit(effAttack, candidate)) continue;
      if (!world.fog.isWorldVisibleToTeam(attacker.team, candidate.x, candidate.y)) continue;

      const d = distToEntityEdge(attacker, candidate);
      if (d > maxDist) continue;

      const penalty = this._getTargetPriorityPenalty(candidate);
      const stickiness =
        currentTargetId && candidate.id === currentTargetId && d <= effAttack.range
          ? stickinessBias
          : 0;
      const hpTerm = (candidate.hp + (candidate.shield || 0)) * 0.05;
      const score = d + penalty + hpTerm - stickiness;
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    return best;
  }

  _revealShooterFromFog(world, shooter, revealToTeam) {
    if (!shooter || shooter.isDead || shooter.hp <= 0) return;
    if (revealToTeam !== 0 && revealToTeam !== 1) return;
    if (shooter.team === revealToTeam) return;

    const radius = BALANCE.combat.firingRevealRadius ?? 48;
    const duration = BALANCE.combat.firingRevealDurationSec ?? 1.5;
    if (radius <= 0 || duration <= 0) return;

    const existing = world.firingReveals.find(
      (fr) => fr.team === revealToTeam && fr.shooterId === shooter.id
    );
    if (existing) {
      existing.x = shooter.x;
      existing.y = shooter.y;
      existing.radius = radius;
      existing.duration = duration;
      existing.remaining = duration;
    } else if (!world.fog.isWorldVisibleToTeam(revealToTeam, shooter.x, shooter.y)) {
      world.firingReveals.push({
        team: revealToTeam,
        shooterId: shooter.id,
        x: shooter.x,
        y: shooter.y,
        radius,
        duration,
        remaining: duration,
      });
    } else {
      return;
    }

    if (world.fog.enabled) {
      world.fog._revealCircle(
        world.fog.getGridForTeam(revealToTeam),
        shooter.x,
        shooter.y,
        radius
      );
      if (shooter.kind === ENTITY_KINDS.BUILDING) {
        world.fog._updateGhostsForTeam(revealToTeam, world);
      }
    }
  }

  _getMeleeApproachPoint(world, entity, effAttack, target) {
    const maxMeleeRange = BALANCE.combat.meleeWrapMaxRange ?? 36;
    if (effAttack.range > maxMeleeRange || entity.isSieged) {
      return { x: target.x, y: target.y };
    }

    const baseAngle = Math.atan2(entity.y - target.y, entity.x - target.x);
    const angle = baseAngle + hashIdUnitOffset(entity.id);
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const outDist = Math.min((entity.radius || 8) + effAttack.range * 0.45, effAttack.range * 0.78);

    let wx;
    let wy;
    if (target.kind === ENTITY_KINDS.BUILDING) {
      const halfW = (target.tileW * TILE_SIZE) * 0.5;
      const halfH = (target.tileH * TILE_SIZE) * 0.5;
      const tx = Math.abs(dx) > 1e-6 ? halfW / Math.abs(dx) : Infinity;
      const ty = Math.abs(dy) > 1e-6 ? halfH / Math.abs(dy) : Infinity;
      const tEdge = Math.min(tx, ty);
      wx = clamp(target.x + dx * (tEdge + outDist), 12, WORLD_WIDTH - 12);
      wy = clamp(target.y + dy * (tEdge + outDist), 12, WORLD_HEIGHT - 12);
    } else {
      const ringR = (target.radius || 10) + outDist;
      wx = clamp(target.x + dx * ringR, 12, WORLD_WIDTH - 12);
      wy = clamp(target.y + dy * ringR, 12, WORLD_HEIGHT - 12);
    }

    if (!entity.isFlying) {
      const eRad = entity.radius || 9;
      if (eRad > TILE_SIZE * 0.5) {
        if (!world.pathing.isPointWalkable(entity.team, wx, wy, eRad)) {
          return { x: target.x, y: target.y };
        }
      } else {
        const col = Math.floor(wx / TILE_SIZE);
        const row = Math.floor(wy / TILE_SIZE);
        if (!world.pathing.isTileWalkable(entity.team, col, row)) {
          return { x: target.x, y: target.y };
        }
      }
    }
    return { x: wx, y: wy };
  }

  _getPassiveTeam(world) {
    return world.passiveTeam === 0 || world.passiveTeam === 1
      ? world.passiveTeam
      : world.passiveEnemy
        ? 1
        : null;
  }

  _broadcastCallForHelp(world, victim, attackerTeam, attackerEntity = null, threatX = null, threatY = null) {
    if (!victim || (victim.team !== 0 && victim.team !== 1)) return;
    if (victim.team === attackerTeam) return;
    if (this._getPassiveTeam(world) === victim.team) return;

    const cooldown = BALANCE.combat.callForHelpCooldownSec ?? 0.75;
    if (world.time - (victim._lastShoutAt ?? -999) < cooldown) return;
    victim._lastShoutAt = world.time;

    const baseRadius =
      victim.kind === ENTITY_KINDS.BUILDING
        ? (BALANCE.combat.callForHelpBuildingRadius ?? 200)
        : (BALANCE.combat.callForHelpRadius ?? 175);
    if (baseRadius <= 0) return;

    const hasVisibleAttacker = Boolean(
      attackerEntity &&
        !attackerEntity.isDead &&
        attackerEntity.hp > 0 &&
        world.fog.isWorldVisibleToTeam(victim.team, attackerEntity.x, attackerEntity.y)
    );

    let rx = victim.x;
    let ry = victim.y;
    if (hasVisibleAttacker) {
      rx = attackerEntity.x;
      ry = attackerEntity.y;
    } else if (
      threatX != null &&
      threatY != null &&
      world.fog.isWorldVisibleToTeam(victim.team, threatX, threatY)
    ) {
      rx = threatX;
      ry = threatY;
    }

    const shoutReach = baseRadius + (victim.radius || 0);
    const shoutReachSq = shoutReach * shoutReach;

    for (const ally of world.entities) {
      if (
        ally.kind !== ENTITY_KINDS.UNIT ||
        ally.isDead ||
        ally.hp <= 0 ||
        ally.team !== victim.team
      ) {
        continue;
      }
      if (
        ally.order !== ORDER_TYPES.IDLE ||
        ally.isWorker ||
        ally.isMule ||
        ally.isBurrowed ||
        ally.isSieged ||
        ally.pendingAbility
      ) {
        continue;
      }

      const dx = ally.x - victim.x;
      const dy = ally.y - victim.y;
      if (dx * dx + dy * dy > shoutReachSq) continue;

      if (ally.isHealer && ally.heal) {
        // Idle Medics rally toward injured biological allies (not the enemy) to start healing
        if (
          ally.id === victim.id ||
          ally.healTargetId != null ||
          victim.kind !== ENTITY_KINDS.UNIT ||
          !victim.isBiological ||
          dx * dx + dy * dy <= ally.heal.range * ally.heal.range
        ) {
          continue;
        }
        ally.guardPos = { x: ally.x, y: ally.y };
        ally.order = ORDER_TYPES.ATTACK_MOVE;
        ally.targetX = victim.x;
        ally.targetY = victim.y;
        ally.moveTarget = { x: victim.x, y: victim.y };
        ally.wantsMove = true;
        ally._pathGoal = null;
        ally._repathTimer = 0;
        continue;
      }

      const effAttack = this.getEffectiveAttack(world, ally);
      if (!effAttack) continue;
      if (hasVisibleAttacker && !this._canHit(effAttack, attackerEntity)) continue;

      // Avoid pointless self-rally when the attacker is hidden in Fog of War
      if (ally.id === victim.id && Math.hypot(rx - ally.x, ry - ally.y) <= 12) continue;

      // Never pull or stutter-step an ally that already has a valid target in weapon range
      if (this._findBestTarget(world, ally, effAttack, effAttack.range)) continue;

      ally.guardPos = { x: ally.x, y: ally.y };
      ally.order = ORDER_TYPES.ATTACK_MOVE;
      ally.targetX = rx;
      ally.targetY = ry;
      ally.moveTarget = { x: rx, y: ry };
      ally.wantsMove = true;
      ally._pathGoal = null;
      ally._repathTimer = 0;
    }
  }

  _applyDamage(
    world,
    attackerTeam,
    target,
    dmg,
    rawDamage = null,
    attackerEntity = null,
    threatX = null,
    threatY = null,
    armorPen = 0,
    sourceTypeId = null
  ) {
    if (target.isDead || target.hp <= 0 || !(dmg > 0)) return;
    target.lastDamagedAt = world.time;

    const tutScale =
      world.tutorialMode && attackerTeam === 1 && !attackerEntity?.tutorialFullDamage ? 0.35 : 1;
    let remainingHpDmg = dmg * tutScale;
    let totalDealt = 0;

    const hadShield = target.maxShield > 0 && target.shield > 0;
    if (hadShield) {
      const baseShieldDmg =
        rawDamage != null
          ? rawDamage *
            computeArmorDamageMultiplier(this.getEffectiveShieldArmor(world, target), armorPen)
          : dmg;
      const scaledShieldDmg = baseShieldDmg * tutScale;
      const absorbed = Math.min(target.shield, scaledShieldDmg);
      target.shield -= absorbed;
      totalDealt += absorbed;
      if (absorbed >= scaledShieldDmg || scaledShieldDmg <= 0) {
        remainingHpDmg = 0;
      } else {
        const overflowRatio = (scaledShieldDmg - absorbed) / scaledShieldDmg;
        remainingHpDmg = remainingHpDmg * overflowRatio;
      }
      if (target.shield <= 1e-6) {
        target.shield = 0;
        world.pushAudioForTeam(target.team, 'shield_break', target.x, target.y, false);
        if (attackerTeam !== undefined && attackerTeam !== target.team) {
          world.pushAudioForTeam(attackerTeam, 'shield_break', target.x, target.y, true);
        }
      }
    }

    if (remainingHpDmg > 0) {
      const dealt = Math.min(target.hp, remainingHpDmg);
      target.hp -= dealt;
      totalDealt += dealt;
    }

    if (world.teams[attackerTeam] && totalDealt > 0) {
      world.teams[attackerTeam].stats.damageDealt += totalDealt;
      const dmgSource = attackerEntity?.typeId || sourceTypeId;
      if (dmgSource && typeof world._incTelemetryCount === 'function') {
        world._incTelemetryCount(attackerTeam, 'damageDealtByUnitType', dmgSource, totalDealt);
      }
    }
    if (totalDealt > 0) {
      this._broadcastCallForHelp(world, target, attackerTeam, attackerEntity, threatX, threatY);
    }
    if (target.hp <= 1e-6) {
      target.hp = 0;
      target.shield = 0;
      target.isDead = true;
      world.onEntityDied(target, attackerTeam);
    }
  }

  executeChiBlink(world, caster, targetX, targetY) {
    const def = getUnitDef(caster.factionId, 'acolyte');
    const maxRange = def?.ability?.range ?? BALANCE.lotus.units.acolyte.ability.range;
    const dx = targetX - caster.x;
    const dy = targetY - caster.y;
    const dist = Math.hypot(dx, dy);
    const step = Math.min(dist, maxRange);
    const desiredX = dist > 0.01 ? caster.x + (dx / dist) * step : caster.x;
    const desiredY = dist > 0.01 ? caster.y + (dy / dist) * step : caster.y;

    const safeDest = world.pathing.findNearestWalkablePoint(
      caster.team,
      desiredX,
      desiredY,
      caster.radius || 10
    );
    const destX = safeDest.x;
    const destY = safeDest.y;

    world.addEffect({
      team: caster.team,
      kind: 'chi_blink',
      x: caster.x,
      y: caster.y,
      radius: 18,
      duration: 0.35,
      remaining: 0.35,
    });

    facePoint(caster, destX, destY);

    caster.x = destX;
    caster.y = destY;
    caster.path = [];
    caster._repathTimer = 0;
    caster.wantsMove = false;
    caster.pendingAttack = null;
    caster.order = ORDER_TYPES.ATTACK_MOVE;
    caster.targetX = destX;
    caster.targetY = destY;
    world.pathing._pushOutOfObstacles(world, caster);
    world._fogDirty = true;

    world.addEffect({
      team: caster.team,
      kind: 'chi_blink',
      x: caster.x,
      y: caster.y,
      radius: 22,
      duration: 0.4,
      remaining: 0.4,
    });
    world.pushAudioForTeam(caster.team, 'chi_blink', caster.x, caster.y);
    world.pushAudioForTeam(1 - caster.team, 'chi_blink', caster.x, caster.y, true);
  }

  executeAstralStorm(world, caster, targetX, targetY) {
    const def = getUnitDef(caster.factionId, 'avatar');
    const ab = def?.ability ?? BALANCE.lotus.units.avatar.ability;
    const radius = ab.radius ?? 48;
    const duration = ab.duration ?? 3.5;
    const totalDamage = ab.damage ?? 125;
    const armorPen = ab.armorPen ?? 0;
    const tickInterval = 0.25;
    const ticksTotal = Math.max(1, Math.round(duration / tickInterval));
    const dmgPerTick = totalDamage / ticksTotal;

    facePoint(caster, targetX, targetY);

    world.stormZones.push({
      id: `storm_${world.nextStormZoneId++}`,
      team: caster.team,
      casterId: caster.id,
      x: targetX,
      y: targetY,
      radius,
      duration,
      remaining: duration,
      tickInterval,
      tickTimer: 0,
      ticksRemaining: ticksTotal,
      dmgPerTick,
      armorPen,
    });

    world.addEffect({
      team: caster.team,
      kind: 'astral_storm',
      x: targetX,
      y: targetY,
      radius,
      duration,
      remaining: duration,
    });
    world.pushAudioForTeam(caster.team, 'astral_storm', targetX, targetY, false);
    world.pushAudioForTeam(1 - caster.team, 'astral_storm', targetX, targetY, true);
  }

  executeYamato(world, caster, targetX, targetY) {
    const def = getUnitDef(caster.factionId, 'battlecruiser');
    const ability = def?.ability;
    const dmgBase = ability?.damage ?? 200;
    const armorPen = ability?.armorPen ?? 0;
    const splash = ability?.splashRadius ?? 28;

    facePoint(caster, targetX, targetY);

    world.addProjectile({
      team: caster.team,
      kind: 'yamato',
      x: caster.x,
      y: caster.y,
      startX: caster.x,
      startY: caster.y,
      targetX,
      targetY,
      duration: 0.28,
      remaining: 0.28,
    });
    world.addEffect({
      team: caster.team,
      kind: 'yamato_blast',
      x: targetX,
      y: targetY,
      radius: splash,
      duration: 0.55,
      remaining: 0.55,
    });
    world.pushAudioForTeam(caster.team, 'yamato', caster.x, caster.y, false);
    world.pushAudioForTeam(1 - caster.team, 'yamato', caster.x, caster.y, true);

    let hitTeam = null;
    for (const enemy of world.entities) {
      if (enemy.isDead || enemy.hp <= 0 || enemy.team === caster.team) continue;
      const dx = enemy.x - targetX;
      const dy = enemy.y - targetY;
      const hitRadius = splash + (enemy.radius || 0);
      if (dx * dx + dy * dy <= hitRadius * hitRadius) {
        const dmg = this.calculateMitigatedDamage(world, dmgBase, enemy, armorPen);
        this._applyDamage(world, caster.team, enemy, dmg, dmgBase, caster, null, null, armorPen);
        hitTeam = enemy.team;
      }
    }
    if (hitTeam !== null) {
      this._revealShooterFromFog(world, caster, hitTeam);
    }
  }

  _beginAttack(world, attacker, effAttack, target) {
    facePoint(attacker, target.x, target.y);
    attacker.attackCooldown = effAttack.cooldown;
    attacker.lastAttackAt = world.time;

    const timing = resolveUnitAttackTiming(
      attacker,
      effAttack.cooldown,
      effAttack.firstAttackDelay
    );
    attacker.attackAnimDuration = timing.animDuration;
    attacker.attackWindupSec = timing.windupSec;
    attacker.attackImpactPct = timing.impactPct;
    attacker.attackStartPhase = timing.startPhase;

    if (timing.windupSec <= 0.001) {
      attacker.pendingAttack = null;
      this._executeAttackRelease(world, attacker, effAttack, target, { immediateImpact: false });
      return;
    }

    attacker.pendingAttack = {
      targetId: target.id,
      targetX: target.x,
      targetY: target.y,
      remaining: timing.windupSec,
      effAttack,
    };
  }

  _fireAttack(world, attacker, effAttack, target) {
    facePoint(attacker, target.x, target.y);
    attacker.attackCooldown = effAttack.cooldown;
    attacker.lastAttackAt = world.time;
    const timing = resolveUnitAttackTiming(
      attacker,
      effAttack.cooldown,
      effAttack.firstAttackDelay
    );
    attacker.attackAnimDuration = timing.animDuration;
    attacker.attackWindupSec = timing.windupSec;
    attacker.attackImpactPct = timing.impactPct;
    attacker.attackStartPhase = timing.startPhase;
    attacker.pendingAttack = null;
    this._executeAttackRelease(world, attacker, effAttack, target, { immediateImpact: true });
  }

  _executeAttackRelease(world, attacker, effAttack, target, { immediateImpact = false } = {}) {
    facePoint(attacker, target.x, target.y);

    const baseDamage = effAttack.damage;
    const armorPen = effAttack.armorPen || 0;
    const projType = effAttack.projectileType || 'laser';
    const isMelee = MELEE_ATTACK_TYPES.has(projType);

    if (isMelee) {
      const rawDamage = this._computeAttackRawDamage(effAttack, target, baseDamage);
      const primaryDmg = this.calculateMitigatedDamage(world, rawDamage, target, armorPen);
      const dx = target.x - attacker.x;
      const dy = target.y - attacker.y;
      const strikeAngle =
        dx * dx + dy * dy > 1e-4 ? Math.atan2(dy, dx) : (attacker.facing ?? 0);
      attacker._meleeSwingFlip = !attacker._meleeSwingFlip;

      target.lastMeleeHitAt = world.time;
      target.lastMeleeHitAngle = strikeAngle;
      target.lastMeleeHitHeavy = projType === 'cleave';

      this._applyDamage(world, attacker.team, target, primaryDmg, rawDamage, attacker, null, null, armorPen);

      const contact = getMeleeContactPoint(attacker, target, strikeAngle);
      const dur = projType === 'cleave' ? 0.28 : projType === 'chi_strike' ? 0.22 : 0.20;
      const fxRadius =
        effAttack.splashRadius > 0
          ? effAttack.splashRadius
          : Math.max(15, (attacker.radius || 9) * 1.75);

      world.addEffect({
        team: attacker.team,
        kind: 'melee_slash',
        style: projType,
        x: contact.x,
        y: contact.y,
        fromX: attacker.x,
        fromY: attacker.y,
        angle: strikeAngle,
        flip: attacker._meleeSwingFlip ? 1 : -1,
        radius: fxRadius,
        duration: dur,
        remaining: dur,
      });

      world.pushAudioForTeam(attacker.team, `attack_${projType}`, attacker.x, attacker.y);
      world.pushAudioForTeam(1 - attacker.team, `attack_${projType}`, target.x, target.y, true);

      if (effAttack.splashRadius > 0) {
        this._applySplashDamage(world, attacker, attacker.team, effAttack, target.id, target.x, target.y, baseDamage, true, projType);
      }

      this._revealShooterFromFog(world, attacker, target.team);
      return;
    }

    // Ranged attack release (muzzle flash / orb launch / spit / quill / glaive)
    const dist = Math.hypot(target.x - attacker.x, target.y - attacker.y);
    const travelDur = getProjectileTravelDuration(projType, dist);
    const impactPayload = immediateImpact
      ? null
      : {
          attackerId: attacker.id,
          attackerTypeId: attacker.typeId || null,
          attackerTeam: attacker.team,
          targetId: target.id,
          rawDamage: baseDamage,
          effAttack,
          projType,
          bounceIndex: 0,
          bounceLeft: effAttack.bounceCount || 0,
          hitIds: [target.id],
        };

    world.addProjectile({
      team: attacker.team,
      kind: projType,
      x: attacker.x,
      y: attacker.y,
      startX: attacker.x,
      startY: attacker.y,
      targetX: target.x,
      targetY: target.y,
      targetId: target.id,
      duration: travelDur,
      remaining: travelDur,
      impact: impactPayload,
    });

    world.pushAudioForTeam(attacker.team, `attack_${projType}`, attacker.x, attacker.y);
    world.pushAudioForTeam(1 - attacker.team, `attack_${projType}`, target.x, target.y, true);

    if (immediateImpact) {
      this._resolveRangedImpact(world, {
        attacker,
        attackerTypeId: attacker.typeId || null,
        attackerTeam: attacker.team,
        target,
        impactX: target.x,
        impactY: target.y,
        rawDamage: baseDamage,
        effAttack,
        bounceIndex: 0,
        bounceLeft: effAttack.bounceCount || 0,
        hitIds: [target.id],
        immediateBounce: true,
      });
    }

    this._revealShooterFromFog(world, attacker, target.team);
  }

  _applySplashDamage(
    world,
    attacker,
    attackerTeam,
    effAttack,
    primaryTargetId,
    impactX,
    impactY,
    baseDamage,
    isMelee = false,
    projType = 'laser',
    attackerTypeId = null
  ) {
    const splashR = effAttack.splashRadius || 0;
    if (splashR <= 0) return;
    const armorPen = effAttack.armorPen || 0;
    const splashBase = baseDamage * BALANCE.combat.splashDamageMultiplier;
    for (const other of world.entities) {
      if (other.id === primaryTargetId || other.isDead || other.hp <= 0) continue;
      if (other.team === attackerTeam) continue;
      if (!this._canHit(effAttack, other)) continue;
      const d = Math.hypot(other.x - impactX, other.y - impactY);
      const tol = other.kind === ENTITY_KINDS.UNIT ? (other.radius || 0) * 0.5 : 10;
      if (d <= splashR + tol) {
        const splashRaw = this._computeAttackRawDamage(effAttack, other, splashBase);
        const splashDmg = this.calculateMitigatedDamage(world, splashRaw, other, armorPen);
        if (isMelee && attacker) {
          other.lastMeleeHitAt = world.time;
          other.lastMeleeHitAngle = Math.atan2(other.y - attacker.y, other.x - attacker.x);
          other.lastMeleeHitHeavy = projType === 'cleave';
        }
        this._applyDamage(
          world,
          attackerTeam,
          other,
          splashDmg,
          splashRaw,
          attacker,
          impactX,
          impactY,
          armorPen,
          attackerTypeId
        );
      }
    }
  }

  _resolveRangedImpact(world, opts) {
    const {
      attacker,
      attackerTypeId = null,
      attackerTeam,
      target,
      impactX,
      impactY,
      rawDamage,
      effAttack,
      bounceIndex = 0,
      bounceLeft = 0,
      hitIds = [],
      immediateBounce = false,
    } = opts;
    const resolvedAttackerTypeId = attacker?.typeId || attackerTypeId || null;

    const armorPen = effAttack?.armorPen || 0;
    if (target && !target.isDead && target.hp > 0) {
      const targetRaw = this._computeAttackRawDamage(effAttack, target, rawDamage);
      const dmg = this.calculateMitigatedDamage(world, targetRaw, target, armorPen);
      this._applyDamage(
        world,
        attackerTeam,
        target,
        dmg,
        targetRaw,
        attacker,
        impactX,
        impactY,
        armorPen,
        resolvedAttackerTypeId
      );
    }

    const isSplash = (effAttack?.splashRadius || 0) > 0 && bounceIndex === 0;
    world.addEffect({
      team: attackerTeam,
      kind: isSplash ? 'explosion' : 'hit',
      x: impactX,
      y: impactY,
      radius: isSplash ? effAttack.splashRadius : bounceIndex > 0 ? 10 : 12,
      duration: isSplash ? 0.35 : 0.18,
      remaining: isSplash ? 0.35 : 0.18,
    });

    if (isSplash) {
      this._applySplashDamage(
        world,
        attacker,
        attackerTeam,
        effAttack,
        target?.id || null,
        impactX,
        impactY,
        rawDamage,
        false,
        effAttack.projectileType,
        resolvedAttackerTypeId
      );
    }

    // Mutalisk / Canopy-Bat glaive bounce (chains on projectile arrival!)
    if (bounceLeft > 0) {
      const multipliers = BALANCE.combat.mutaliskBounceMultipliers;
      const visited = new Set(hitIds);
      let nextTarget = null;
      let bestDist = BALANCE.combat.mutaliskBounceRange;
      for (const candidate of world.entities) {
        if (visited.has(candidate.id) || candidate.isDead || candidate.hp <= 0) continue;
        if (candidate.team === attackerTeam) continue;
        if (!this._canHit(effAttack, candidate)) continue;
        if (!world.fog.isWorldVisibleToTeam(attackerTeam, candidate.x, candidate.y)) continue;
        const d = Math.hypot(candidate.x - impactX, candidate.y - impactY);
        if (d <= bestDist) {
          bestDist = d;
          nextTarget = candidate;
        }
      }

      if (nextTarget) {
        visited.add(nextTarget.id);
        const mult = multipliers[bounceIndex] ?? 0.35;
        const bounceRaw = effAttack.damage * mult;
        const bounceDur = getProjectileTravelDuration('glaive_bounce', bestDist);

        world.addProjectile({
          team: attackerTeam,
          kind: 'glaive_bounce',
          x: impactX,
          y: impactY,
          startX: impactX,
          startY: impactY,
          targetX: nextTarget.x,
          targetY: nextTarget.y,
          targetId: nextTarget.id,
          duration: bounceDur,
          remaining: bounceDur,
          impact: immediateBounce
            ? null
            : {
                attackerId: attacker?.id || null,
                attackerTypeId: resolvedAttackerTypeId,
                attackerTeam,
                targetId: nextTarget.id,
                rawDamage: bounceRaw,
                effAttack,
                projType: 'glaive_bounce',
                bounceIndex: bounceIndex + 1,
                bounceLeft: bounceLeft - 1,
                hitIds: Array.from(visited),
              },
        });

        if (immediateBounce) {
          this._resolveRangedImpact(world, {
            attacker,
            attackerTypeId: resolvedAttackerTypeId,
            attackerTeam,
            target: nextTarget,
            impactX: nextTarget.x,
            impactY: nextTarget.y,
            rawDamage: bounceRaw,
            effAttack,
            bounceIndex: bounceIndex + 1,
            bounceLeft: bounceLeft - 1,
            hitIds: Array.from(visited),
            immediateBounce: true,
          });
        }
      }
    }
  }

  onProjectileImpact(world, proj) {
    const imp = proj?.impact;
    if (!imp) return;
    proj.impact = null;

    const attacker = imp.attackerId ? world.getEntityById(imp.attackerId) : null;
    const liveAttacker = attacker && !attacker.isDead && attacker.hp > 0 ? attacker : null;
    const target = imp.targetId ? world.getEntityById(imp.targetId) : null;
    const liveTarget = target && !target.isDead && target.hp > 0 ? target : null;
    const impactX = liveTarget ? liveTarget.x : proj.targetX;
    const impactY = liveTarget ? liveTarget.y : proj.targetY;

    this._resolveRangedImpact(world, {
      attacker: liveAttacker,
      attackerTypeId: imp.attackerTypeId || attacker?.typeId || null,
      attackerTeam: imp.attackerTeam,
      target: liveTarget,
      impactX,
      impactY,
      rawDamage: imp.rawDamage,
      effAttack: imp.effAttack,
      bounceIndex: imp.bounceIndex || 0,
      bounceLeft: imp.bounceLeft || 0,
      hitIds: imp.hitIds || [],
      immediateBounce: false,
    });
  }

  update(world, dt) {
    // Active Astral Storm AoE zones
    if (world.stormZones && world.stormZones.length > 0) {
      for (let i = world.stormZones.length - 1; i >= 0; i--) {
        const z = world.stormZones[i];
        z.remaining -= dt;
        z.tickTimer -= dt;
        if (z.tickTimer <= 0 && (z.ticksRemaining == null || z.ticksRemaining > 0)) {
          z.tickTimer += z.tickInterval;
          if (z.ticksRemaining != null) z.ticksRemaining -= 1;
          let hitTeam = null;
          for (const enemy of world.entities) {
            if (enemy.isDead || enemy.hp <= 0 || enemy.team === z.team) continue;
            const dx = enemy.x - z.x;
            const dy = enemy.y - z.y;
            const hitR = z.radius + (enemy.radius || 0);
            if (dx * dx + dy * dy <= hitR * hitR) {
              const stormPen = z.armorPen || 0;
              const dmg = this.calculateMitigatedDamage(world, z.dmgPerTick, enemy, stormPen);
              this._applyDamage(
                world,
                z.team,
                enemy,
                dmg,
                z.dmgPerTick,
                null,
                z.x,
                z.y,
                stormPen,
                'astral_storm'
              );
              hitTeam = enemy.team;
            }
          }
          if (hitTeam !== null && z.casterId) {
            const caster = world.getEntityById(z.casterId);
            if (caster && !caster.isDead && caster.hp > 0) {
              this._revealShooterFromFog(world, caster, hitTeam);
            }
          }
        }
        if (z.remaining <= 0) {
          world.stormZones.splice(i, 1);
        }
      }
    }

    for (const entity of world.entities) {
      if (entity.isDead || entity.hp <= 0) continue;

      // Lotus Chi Shield regeneration (after regenDelaySec out of combat)
      if (
        entity.maxShield > 0 &&
        entity.shield < entity.maxShield &&
        (entity.kind === ENTITY_KINDS.UNIT || entity.isConstructed)
      ) {
        const delay = BALANCE.lotus.shields.regenDelaySec;
        if (world.time - (entity.lastDamagedAt ?? -999) >= delay) {
          let rate =
            entity.kind === ENTITY_KINDS.BUILDING
              ? BALANCE.lotus.shields.buildingRegenPerSec
              : BALANCE.lotus.shields.unitRegenPerSec;
          if (
            entity.factionId === 'lotus' &&
            world.hasUpgrade(entity.team, 'astral_resonance')
          ) {
            rate *= BALANCE.lotus.upgrades.astral_resonance.shieldRegenMultiplier;
          }
          entity.shield = Math.min(entity.maxShield, entity.shield + rate * dt);
        }
      }

      if (entity.attackCooldown > 0) {
        entity.attackCooldown = Math.max(0, entity.attackCooldown - dt);
      }
      if (entity.abilityCooldown > 0) {
        entity.abilityCooldown = Math.max(0, entity.abilityCooldown - dt);
      }
      if (entity.stimTimer > 0) {
        entity.stimTimer = Math.max(0, entity.stimTimer - dt);
      }
      if (entity.frenzyTimer > 0) {
        entity.frenzyTimer = Math.max(0, entity.frenzyTimer - dt);
      }

      // Passive team in Testing mode: static team never fires, heals, casts, or chases
      const passiveTeam = this._getPassiveTeam(world);
      if (passiveTeam !== null && entity.team === passiveTeam) {
        if (entity.kind === ENTITY_KINDS.UNIT) {
          entity.healTargetId = null;
          entity.pendingAbility = null;
          entity.pendingAttack = null;
          if (!entity.isWorker || entity.order !== ORDER_TYPES.HARVEST) {
            entity.wantsMove = false;
            entity.moveTarget = null;
          }
        }
        continue;
      }

      if (entity.kind === ENTITY_KINDS.UNIT) {
        // Roach tunnel_regen
        if (entity.burrowTimer > 0) {
          const rAb = BALANCE.swarm.units.roach.ability;
          const healRate = rAb.healAmount / Math.max(0.1, rAb.duration);
          entity.burrowTimer = Math.max(0, entity.burrowTimer - dt);
          entity.isBurrowed = entity.burrowTimer > 0;
          entity.hp = Math.min(entity.maxHp, entity.hp + healRate * dt);
          entity.pendingAttack = null;
          entity.wantsMove = false;
          continue;
        } else {
          entity.isBurrowed = false;
        }

        // Swarm Bio-Creep regeneration
        if (entity.factionId === 'swarm' && this.isOnCreep(world, entity)) {
          const faction = getFaction('swarm');
          entity.hp = Math.min(
            entity.maxHp,
            entity.hp + (faction?.creepRegenPerSec || 4) * dt
          );
        }

        // Pending Yamato / Astral Storm point cast (walk into range then cast; enforce cooldown!)
        if (entity.pendingAbility && entity.pendingAbility.id === 'yamato') {
          if (entity.abilityCooldown > 0) {
            entity.pendingAbility = null;
          } else {
            const { x: tx, y: ty } = entity.pendingAbility;
            const yAb = BALANCE.vanguard.units.battlecruiser.ability;
            const dist = Math.hypot(tx - entity.x, ty - entity.y);
            if (dist <= yAb.range) {
              entity.abilityCooldown = yAb.cooldown;
              entity.pendingAbility = null;
              entity.wantsMove = false;
              this.executeYamato(world, entity, tx, ty);
              continue;
            } else {
              entity.moveTarget = { x: tx, y: ty };
              entity.wantsMove = true;
            }
          }
        } else if (entity.pendingAbility && entity.pendingAbility.id === 'astral_storm') {
          if (entity.abilityCooldown > 0) {
            entity.pendingAbility = null;
          } else {
            const { x: tx, y: ty } = entity.pendingAbility;
            const sAb = BALANCE.lotus.units.avatar.ability;
            const dist = Math.hypot(tx - entity.x, ty - entity.y);
            if (dist <= sAb.range) {
              const cdMult = world.hasUpgrade(entity.team, 'astral_resonance')
                ? BALANCE.lotus.upgrades.astral_resonance.cooldownMultiplier
                : 1;
              entity.abilityCooldown = sAb.cooldown * cdMult;
              entity.pendingAbility = null;
              entity.wantsMove = false;
              this.executeAstralStorm(world, entity, tx, ty);
              continue;
            } else {
              entity.moveTarget = { x: tx, y: ty };
              entity.wantsMove = true;
            }
          }
        }

        // Defender Leash check (placed before Medic branch so idle Medics are also leashed)
        if (entity.guardPos && !entity.pendingAbility) {
          const leashDist = BALANCE.combat.defenderLeashDistance ?? 230;
          const arriveRadius = BALANCE.combat.defenderGuardArriveRadius ?? 18;
          const dGuard = Math.hypot(entity.x - entity.guardPos.x, entity.y - entity.guardPos.y);

          if (entity.order === ORDER_TYPES.RETREAT) {
            if (dGuard <= arriveRadius || !entity.wantsMove) {
              entity.guardPos = null;
              entity.order = ORDER_TYPES.IDLE;
              entity.wantsMove = false;
              entity.moveTarget = null;
              entity.targetX = null;
              entity.targetY = null;
            } else {
              entity.moveTarget = { x: entity.guardPos.x, y: entity.guardPos.y };
              entity.wantsMove = true;
            }
            continue;
          }

          if (!entity.isSieged && !entity.isBurrowed && dGuard > leashDist) {
            entity.order = ORDER_TYPES.RETREAT;
            entity.targetEntityId = null;
            entity.autoTargetId = null;
            entity.healTargetId = null;
            entity.targetX = entity.guardPos.x;
            entity.targetY = entity.guardPos.y;
            entity.moveTarget = { x: entity.guardPos.x, y: entity.guardPos.y };
            entity.wantsMove = true;
            entity.path = [];
            entity._pathGoal = null;
            entity._repathTimer = 0;
            continue;
          }
        }

        // Medic healing beam
        if (entity.isHealer && entity.heal) {
          entity.healTargetId = null;
          if (
            entity.order !== ORDER_TYPES.MOVE &&
            entity.order !== ORDER_TYPES.RETREAT
          ) {
            let bestAlly = null;
            let bestScore = Infinity;
            for (const ally of world.entities) {
              if (
                ally.kind !== ENTITY_KINDS.UNIT ||
                ally.isDead ||
                ally.hp <= 0 ||
                ally.team !== entity.team ||
                ally.id === entity.id ||
                !ally.isBiological ||
                ally.hp >= ally.maxHp
              ) {
                continue;
              }
              const d = Math.hypot(ally.x - entity.x, ally.y - entity.y);
              if (d <= entity.heal.range) {
                const ratio = ally.hp / ally.maxHp;
                if (ratio < bestScore) {
                  bestScore = ratio;
                  bestAlly = ally;
                }
              }
            }
            if (bestAlly) {
              bestAlly.hp = Math.min(bestAlly.maxHp, bestAlly.hp + entity.heal.rate * dt);
              entity.healTargetId = bestAlly.id;
              entity.wantsMove = false;
              facePoint(entity, bestAlly.x, bestAlly.y);
              if (world.time - (entity._lastHealAudioAt ?? -999) >= 0.7) {
                entity._lastHealAudioAt = world.time;
                world.pushAudioForTeam(entity.team, 'medic_heal', bestAlly.x, bestAlly.y, false);
              }
            } else if (
              entity.order === ORDER_TYPES.IDLE ||
              entity.order === ORDER_TYPES.ATTACK_MOVE
            ) {
              // Seek injured ally in sightRange
              let injured = null;
              let minDist = entity.sightRange || 140;
              for (const ally of world.entities) {
                if (
                  ally.kind !== ENTITY_KINDS.UNIT ||
                  ally.isDead ||
                  ally.hp <= 0 ||
                  ally.team !== entity.team ||
                  ally.id === entity.id ||
                  !ally.isBiological ||
                  ally.hp >= ally.maxHp
                ) {
                  continue;
                }
                const d = Math.hypot(ally.x - entity.x, ally.y - entity.y);
                if (d < minDist) {
                  minDist = d;
                  injured = ally;
                }
              }
              if (injured) {
                entity.moveTarget = { x: injured.x, y: injured.y };
                entity.wantsMove = true;
              } else if (entity.order === ORDER_TYPES.ATTACK_MOVE && entity.targetX != null) {
                const arriveRadius = BALANCE.combat.defenderGuardArriveRadius ?? 18;
                const dGoal = Math.hypot(entity.targetX - entity.x, entity.targetY - entity.y);
                const returningToGuard =
                  entity.guardPos &&
                  entity.targetX === entity.guardPos.x &&
                  entity.targetY === entity.guardPos.y;
                const dGuard = entity.guardPos
                  ? Math.hypot(entity.x - entity.guardPos.x, entity.y - entity.guardPos.y)
                  : 0;
                if (dGoal > 10 && !(returningToGuard && dGuard <= arriveRadius)) {
                  entity.moveTarget = { x: entity.targetX, y: entity.targetY };
                  entity.wantsMove = true;
                } else if (entity.guardPos && dGuard > arriveRadius) {
                  entity.order = ORDER_TYPES.ATTACK_MOVE;
                  entity.targetX = entity.guardPos.x;
                  entity.targetY = entity.guardPos.y;
                  entity.moveTarget = { x: entity.guardPos.x, y: entity.guardPos.y };
                  entity.wantsMove = true;
                } else {
                  entity.guardPos = null;
                  entity.order = ORDER_TYPES.IDLE;
                  entity.wantsMove = false;
                }
              } else if (entity.guardPos) {
                const arriveRadius = BALANCE.combat.defenderGuardArriveRadius ?? 18;
                const dGuard = Math.hypot(entity.x - entity.guardPos.x, entity.y - entity.guardPos.y);
                if (dGuard > arriveRadius) {
                  entity.order = ORDER_TYPES.ATTACK_MOVE;
                  entity.targetX = entity.guardPos.x;
                  entity.targetY = entity.guardPos.y;
                  entity.moveTarget = { x: entity.guardPos.x, y: entity.guardPos.y };
                  entity.wantsMove = true;
                } else {
                  entity.guardPos = null;
                  entity.wantsMove = false;
                }
              }
            }
          }
          continue;
        }
      }

      // Buildings: only constructed static defenses participate in combat
      if (entity.kind === ENTITY_KINDS.BUILDING) {
        if (!entity.isConstructed || !entity.isStaticDefense) continue;
        const effAttack = this.getEffectiveAttack(world, entity);
        if (!effAttack) continue;
        const target = this._findBestTarget(world, entity, effAttack, effAttack.range);
        entity.autoTargetId = target ? target.id : null;
        if (target) {
          facePoint(entity, target.x, target.y);
          if (entity.attackCooldown <= 0) {
            this._beginAttack(world, entity, effAttack, target);
          }
        }
        continue;
      }

      // Combat units
      const effAttack = this.getEffectiveAttack(world, entity);
      if (!effAttack) {
        entity.pendingAttack = null;
        continue;
      }

      if (
        entity.order === ORDER_TYPES.MOVE ||
        entity.order === ORDER_TYPES.RETREAT ||
        entity.order === ORDER_TYPES.HARVEST
      ) {
        entity.pendingAttack = null;
        continue;
      }

      // Advance active attack windup so strike/projectile releases at exact impact keyframe
      if (entity.pendingAttack) {
        const pa = entity.pendingAttack;
        const liveTarget = pa.targetId ? world.getEntityById(pa.targetId) : null;
        const targetValid =
          liveTarget &&
          !liveTarget.isDead &&
          liveTarget.hp > 0 &&
          liveTarget.team !== entity.team &&
          this._canHit(pa.effAttack, liveTarget) &&
          world.fog.isWorldVisibleToTeam(entity.team, liveTarget.x, liveTarget.y);

        if (targetValid) {
          pa.targetX = liveTarget.x;
          pa.targetY = liveTarget.y;
          facePoint(entity, liveTarget.x, liveTarget.y);
        } else if (entity.order !== ORDER_TYPES.ATTACK_TARGET) {
          const freshTarget = this._findBestTarget(world, entity, effAttack, effAttack.range);
          entity.autoTargetId = freshTarget ? freshTarget.id : null;
        }

        entity.wantsMove = false;
        pa.remaining -= dt;
        if (pa.remaining <= 0) {
          entity.pendingAttack = null;
          let resolvedTarget = null;
          if (targetValid && distToEntityEdge(entity, liveTarget) <= pa.effAttack.range + 28) {
            resolvedTarget = liveTarget;
          } else {
            resolvedTarget = this._findBestTarget(
              world,
              entity,
              pa.effAttack,
              pa.effAttack.range + 16
            );
          }
          if (resolvedTarget) {
            this._executeAttackRelease(world, entity, pa.effAttack, resolvedTarget, {
              immediateImpact: false,
            });
          }
        }
        continue;
      }

      if (entity.order === ORDER_TYPES.ATTACK_TARGET) {
        const target = world.getEntityById(entity.targetEntityId);
        if (
          target &&
          !target.isDead &&
          target.hp > 0 &&
          target.team !== entity.team &&
          this._canHit(effAttack, target) &&
          world.fog.isWorldVisibleToTeam(entity.team, target.x, target.y)
        ) {
          const d = distToEntityEdge(entity, target);
          if (d <= effAttack.range) {
            entity.wantsMove = false;
            facePoint(entity, target.x, target.y);
            if (entity.attackCooldown <= 0) {
              this._beginAttack(world, entity, effAttack, target);
            }
          } else if (!entity.isSieged) {
            entity.moveTarget = this._getMeleeApproachPoint(world, entity, effAttack, target);
            entity.wantsMove = true;
          } else {
            facePoint(entity, target.x, target.y);
          }
        } else {
          // Target died or vanished into Fog of War
          entity.targetEntityId = null;
          entity.autoTargetId = null;
          entity.order = ORDER_TYPES.ATTACK_MOVE;
        }
        continue;
      }

      // IDLE, HOLD, or ATTACK_MOVE
      const inRangeTarget = this._findBestTarget(world, entity, effAttack, effAttack.range);
      if (inRangeTarget) {
        entity.autoTargetId = inRangeTarget.id;
        entity.wantsMove = false;
        facePoint(entity, inRangeTarget.x, inRangeTarget.y);
        if (entity.attackCooldown <= 0) {
          this._beginAttack(world, entity, effAttack, inRangeTarget);
        }
      } else {
        entity.autoTargetId = null;
        if (entity.order === ORDER_TYPES.HOLD || entity.isSieged) {
          entity.wantsMove = false;
        } else {
          const aggroRadius = Math.max(entity.sightRange || 140, effAttack.range + 25);
          const aggroTarget = this._findBestTarget(world, entity, effAttack, aggroRadius);
          if (aggroTarget) {
            if (entity.order === ORDER_TYPES.IDLE && !entity.guardPos && !entity.isWorker) {
              entity.guardPos = { x: entity.x, y: entity.y };
            }
            entity.moveTarget = this._getMeleeApproachPoint(world, entity, effAttack, aggroTarget);
            entity.wantsMove = true;
          } else if (entity.order === ORDER_TYPES.ATTACK_MOVE && entity.targetX != null) {
            const arriveRadius = BALANCE.combat.defenderGuardArriveRadius ?? 18;
            const dGoal = Math.hypot(entity.targetX - entity.x, entity.targetY - entity.y);
            const returningToGuard =
              entity.guardPos &&
              entity.targetX === entity.guardPos.x &&
              entity.targetY === entity.guardPos.y;
            const dGuard = entity.guardPos
              ? Math.hypot(entity.x - entity.guardPos.x, entity.y - entity.guardPos.y)
              : 0;
            if (dGoal > 10 && !(returningToGuard && dGuard <= arriveRadius)) {
              entity.moveTarget = { x: entity.targetX, y: entity.targetY };
              entity.wantsMove = true;
            } else if (entity.guardPos && dGuard > arriveRadius) {
              entity.order = ORDER_TYPES.ATTACK_MOVE;
              entity.targetX = entity.guardPos.x;
              entity.targetY = entity.guardPos.y;
              entity.moveTarget = { x: entity.guardPos.x, y: entity.guardPos.y };
              entity.wantsMove = true;
            } else {
              entity.guardPos = null;
              entity.order = ORDER_TYPES.IDLE;
              entity.wantsMove = false;
            }
          } else if (entity.guardPos) {
            const arriveRadius = BALANCE.combat.defenderGuardArriveRadius ?? 18;
            const dGuard = Math.hypot(entity.x - entity.guardPos.x, entity.y - entity.guardPos.y);
            if (dGuard > arriveRadius) {
              entity.order = ORDER_TYPES.ATTACK_MOVE;
              entity.targetX = entity.guardPos.x;
              entity.targetY = entity.guardPos.y;
              entity.moveTarget = { x: entity.guardPos.x, y: entity.guardPos.y };
              entity.wantsMove = true;
            } else {
              entity.guardPos = null;
              entity.wantsMove = false;
            }
          } else {
            entity.wantsMove = false;
          }
        }
      }
    }
  }
}
