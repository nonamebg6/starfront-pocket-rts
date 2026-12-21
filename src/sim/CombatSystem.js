import { BALANCE } from '../../balance.js';
import { ENTITY_KINDS, ORDER_TYPES, TILE_SIZE } from '../data/constants.js';
import { getFaction, getUnitDef } from '../data/factions.js';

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

    for (const b of world.entities) {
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
    };
  }

  _canHit(effAttack, target) {
    return target.isFlying ? Boolean(effAttack.canTargetAir) : Boolean(effAttack.canTargetGround);
  }

  _findBestTarget(world, attacker, effAttack, maxDist) {
    let best = null;
    let bestScore = Infinity;

    for (const candidate of world.entities) {
      if (candidate.isDead || candidate.hp <= 0) continue;
      if (candidate.team === attacker.team) continue;
      if (!this._canHit(effAttack, candidate)) continue;
      if (!world.fog.isWorldVisibleToTeam(attacker.team, candidate.x, candidate.y)) continue;

      const d = distToEntityEdge(attacker, candidate);
      if (d > maxDist) continue;

      // Prefer enemy units over buildings, then closer / lower HP targets.
      const kindPenalty = candidate.kind === ENTITY_KINDS.BUILDING ? 200 : 0;
      const score = d + kindPenalty + candidate.hp * 0.05;
      if (score < bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    return best;
  }

  _applyDamage(world, attackerTeam, target, dmg, rawDamage = null) {
    if (target.isDead || target.hp <= 0) return;
    target.lastDamagedAt = world.time;

    const tutScale = world.tutorialMode && attackerTeam === 1 ? 0.35 : 1;
    let remainingHpDmg = tutScale < 1 ? Math.max(1, Math.round(dmg * tutScale)) : dmg;
    let totalDealt = 0;

    if (target.maxShield > 0 && target.shield > 0) {
      const baseShieldDmg =
        rawDamage != null
          ? Math.max(1, rawDamage - this.getEffectiveShieldArmor(world, target))
          : dmg;
      const scaledShieldDmg =
        tutScale < 1 ? Math.max(1, Math.round(baseShieldDmg * tutScale)) : baseShieldDmg;
      const absorbed = Math.min(target.shield, scaledShieldDmg);
      target.shield -= absorbed;
      totalDealt += absorbed;
      if (absorbed >= scaledShieldDmg) {
        remainingHpDmg = 0;
      } else {
        const overflowRatio = (scaledShieldDmg - absorbed) / Math.max(1, scaledShieldDmg);
        remainingHpDmg = Math.max(1, Math.round(remainingHpDmg * overflowRatio));
      }
    }

    if (remainingHpDmg > 0) {
      const dealt = Math.min(target.hp, remainingHpDmg);
      target.hp -= dealt;
      totalDealt += dealt;
    }

    if (world.teams[attackerTeam] && totalDealt > 0) {
      world.teams[attackerTeam].stats.damageDealt += totalDealt;
    }
    if (target.hp <= 0) {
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

    const col = Math.max(0, Math.min(world.pathing.cols - 1, Math.floor(desiredX / TILE_SIZE)));
    const row = Math.max(0, Math.min(world.pathing.rows - 1, Math.floor(desiredY / TILE_SIZE)));
    const grid = world.pathing.teamGrids[caster.team === 1 ? 1 : 0];
    const [wc, wr] = world.pathing._findNearestWalkableTile(grid, col, row);
    const destX = (wc + 0.5) * TILE_SIZE;
    const destY = (wr + 0.5) * TILE_SIZE;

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
    caster.order = ORDER_TYPES.ATTACK_MOVE;
    caster.targetX = destX;
    caster.targetY = destY;
    world.pathing._pushOutOfObstacles(world, caster);
    world.fog.update(world);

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
    const totalDamage = ab.damage ?? 140;
    const tickInterval = 0.25;
    const dmgPerTick = Math.max(1, Math.round((totalDamage / duration) * tickInterval));

    facePoint(caster, targetX, targetY);

    world.stormZones.push({
      id: `storm_${world.nextStormZoneId++}`,
      team: caster.team,
      x: targetX,
      y: targetY,
      radius,
      duration,
      remaining: duration,
      tickInterval,
      tickTimer: 0,
      dmgPerTick,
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
    world.pushAudioForAll('astral_storm', targetX, targetY);
  }

  executeYamato(world, caster, targetX, targetY) {
    const def = getUnitDef(caster.factionId, 'battlecruiser');
    const ability = def?.ability;
    const dmgBase = ability?.damage ?? 220;
    const splash = ability?.splashRadius ?? 28;
    const splashSq = splash * splash;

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
    world.pushAudioForAll('yamato', caster.x, caster.y);

    for (const enemy of world.entities) {
      if (enemy.isDead || enemy.hp <= 0 || enemy.team === caster.team) continue;
      const dx = enemy.x - targetX;
      const dy = enemy.y - targetY;
      const hitRadius = splash + (enemy.radius || 0);
      if (dx * dx + dy * dy <= hitRadius * hitRadius) {
        const armor = this.getEffectiveArmor(world, enemy);
        const dmg = Math.max(1, dmgBase - armor);
        this._applyDamage(world, caster.team, enemy, dmg, dmgBase);
      }
    }
  }

  _fireAttack(world, attacker, effAttack, target) {
    facePoint(attacker, target.x, target.y);
    attacker.attackCooldown = effAttack.cooldown;
    attacker.lastAttackAt = world.time;

    const bonus = target.isArmored ? effAttack.bonusVsArmored || 0 : 0;
    const rawDamage = effAttack.damage + bonus;
    const primaryDmg = Math.max(1, rawDamage - this.getEffectiveArmor(world, target));

    this._applyDamage(world, attacker.team, target, primaryDmg, rawDamage);

    const projType = effAttack.projectileType || 'laser';
    world.addProjectile({
      team: attacker.team,
      kind: projType,
      x: attacker.x,
      y: attacker.y,
      startX: attacker.x,
      startY: attacker.y,
      targetX: target.x,
      targetY: target.y,
      duration: projType === 'artillery' ? 0.26 : 0.16,
      remaining: projType === 'artillery' ? 0.26 : 0.16,
    });

    world.addEffect({
      team: attacker.team,
      kind: effAttack.splashRadius > 0 ? 'explosion' : 'hit',
      x: target.x,
      y: target.y,
      radius: effAttack.splashRadius > 0 ? effAttack.splashRadius : 12,
      duration: effAttack.splashRadius > 0 ? 0.35 : 0.18,
      remaining: effAttack.splashRadius > 0 ? 0.35 : 0.18,
    });

    world.pushAudioForTeam(attacker.team, `attack_${projType}`, attacker.x, attacker.y);
    world.pushAudioForTeam(1 - attacker.team, `attack_${projType}`, target.x, target.y, true);

    // Splash AoE damage
    if (effAttack.splashRadius > 0) {
      const splashR = effAttack.splashRadius;
      for (const other of world.entities) {
        if (other.id === target.id || other.isDead || other.hp <= 0) continue;
        if (other.team === attacker.team) continue;
        if (!this._canHit(effAttack, other)) continue;
        const d = Math.hypot(other.x - target.x, other.y - target.y);
        const tol = other.kind === ENTITY_KINDS.UNIT ? (other.radius || 0) * 0.5 : 10;
        if (d <= splashR + tol) {
          const splashRaw = Math.round(rawDamage * BALANCE.combat.splashDamageMultiplier);
          const splashDmg = Math.max(1, splashRaw - this.getEffectiveArmor(world, other));
          this._applyDamage(world, attacker.team, other, splashDmg, splashRaw);
        }
      }
    }

    // Mutalisk glaive bounce
    if (effAttack.bounceCount > 0) {
      const multipliers = BALANCE.combat.mutaliskBounceMultipliers;
      const hitIds = new Set([target.id]);
      let prev = target;
      for (let b = 0; b < effAttack.bounceCount; b++) {
        let nextTarget = null;
        let bestDist = BALANCE.combat.mutaliskBounceRange;
        for (const candidate of world.entities) {
          if (hitIds.has(candidate.id) || candidate.isDead || candidate.hp <= 0) continue;
          if (candidate.team === attacker.team) continue;
          if (!this._canHit(effAttack, candidate)) continue;
          if (!world.fog.isWorldVisibleToTeam(attacker.team, candidate.x, candidate.y)) continue;
          const d = Math.hypot(candidate.x - prev.x, candidate.y - prev.y);
          if (d <= bestDist) {
            bestDist = d;
            nextTarget = candidate;
          }
        }
        if (!nextTarget) break;

        hitIds.add(nextTarget.id);
        const mult = multipliers[b] ?? 0.35;
        const bounceRaw = Math.round(rawDamage * mult);
        const bounceDmg = Math.max(1, bounceRaw - this.getEffectiveArmor(world, nextTarget));
        this._applyDamage(world, attacker.team, nextTarget, bounceDmg, bounceRaw);

        world.addProjectile({
          team: attacker.team,
          kind: 'glaive_bounce',
          x: prev.x,
          y: prev.y,
          startX: prev.x,
          startY: prev.y,
          targetX: nextTarget.x,
          targetY: nextTarget.y,
          duration: 0.14,
          remaining: 0.14,
        });
        prev = nextTarget;
      }
    }
  }

  update(world, dt) {
    // Active Astral Storm AoE zones
    if (world.stormZones && world.stormZones.length > 0) {
      for (let i = world.stormZones.length - 1; i >= 0; i--) {
        const z = world.stormZones[i];
        z.remaining -= dt;
        z.tickTimer -= dt;
        if (z.tickTimer <= 0) {
          z.tickTimer += z.tickInterval;
          for (const enemy of world.entities) {
            if (enemy.isDead || enemy.hp <= 0 || enemy.team === z.team) continue;
            const dx = enemy.x - z.x;
            const dy = enemy.y - z.y;
            const hitR = z.radius + (enemy.radius || 0);
            if (dx * dx + dy * dy <= hitR * hitR) {
              const armor = this.getEffectiveArmor(world, enemy);
              const dmg = Math.max(1, z.dmgPerTick - armor);
              this._applyDamage(world, z.team, enemy, dmg, z.dmgPerTick);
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
      const passiveTeam =
        world.passiveTeam === 0 || world.passiveTeam === 1
          ? world.passiveTeam
          : world.passiveEnemy
            ? 1
            : null;
      if (passiveTeam !== null && entity.team === passiveTeam) {
        if (entity.kind === ENTITY_KINDS.UNIT) {
          entity.healTargetId = null;
          entity.pendingAbility = null;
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

        // Pending Yamato / Astral Storm point cast (walk into range then cast)
        if (entity.pendingAbility && entity.pendingAbility.id === 'yamato') {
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
        } else if (entity.pendingAbility && entity.pendingAbility.id === 'astral_storm') {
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
                const dGoal = Math.hypot(entity.targetX - entity.x, entity.targetY - entity.y);
                if (dGoal > 10) {
                  entity.moveTarget = { x: entity.targetX, y: entity.targetY };
                  entity.wantsMove = true;
                } else {
                  entity.order = ORDER_TYPES.IDLE;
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
        if (target) {
          facePoint(entity, target.x, target.y);
          if (entity.attackCooldown <= 0) {
            this._fireAttack(world, entity, effAttack, target);
          }
        }
        continue;
      }

      // Combat units
      const effAttack = this.getEffectiveAttack(world, entity);
      if (!effAttack) continue;

      if (
        entity.order === ORDER_TYPES.MOVE ||
        entity.order === ORDER_TYPES.RETREAT ||
        entity.order === ORDER_TYPES.HARVEST
      ) {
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
              this._fireAttack(world, entity, effAttack, target);
            }
          } else if (!entity.isSieged) {
            entity.moveTarget = { x: target.x, y: target.y };
            entity.wantsMove = true;
          } else {
            facePoint(entity, target.x, target.y);
          }
        } else {
          // Target died or vanished into Fog of War
          entity.targetEntityId = null;
          entity.order = ORDER_TYPES.ATTACK_MOVE;
        }
        continue;
      }

      // IDLE, HOLD, or ATTACK_MOVE
      const inRangeTarget = this._findBestTarget(world, entity, effAttack, effAttack.range);
      if (inRangeTarget) {
        entity.wantsMove = false;
        facePoint(entity, inRangeTarget.x, inRangeTarget.y);
        if (entity.attackCooldown <= 0) {
          this._fireAttack(world, entity, effAttack, inRangeTarget);
        }
      } else if (entity.order === ORDER_TYPES.HOLD || entity.isSieged) {
        entity.wantsMove = false;
      } else {
        const aggroRadius = Math.max(entity.sightRange || 140, effAttack.range + 25);
        const aggroTarget = this._findBestTarget(world, entity, effAttack, aggroRadius);
        if (aggroTarget) {
          entity.moveTarget = { x: aggroTarget.x, y: aggroTarget.y };
          entity.wantsMove = true;
        } else if (entity.order === ORDER_TYPES.ATTACK_MOVE && entity.targetX != null) {
          const dGoal = Math.hypot(entity.targetX - entity.x, entity.targetY - entity.y);
          if (dGoal > 10) {
            entity.moveTarget = { x: entity.targetX, y: entity.targetY };
            entity.wantsMove = true;
          } else {
            entity.order = ORDER_TYPES.IDLE;
            entity.wantsMove = false;
          }
        } else {
          entity.wantsMove = false;
        }
      }
    }
  }
}
