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

  _applyDamage(world, attackerTeam, target, dmg) {
    if (target.isDead || target.hp <= 0) return;
    const scaledDmg =
      world.tutorialMode && attackerTeam === 1 ? Math.max(1, Math.round(dmg * 0.35)) : dmg;
    const dealt = Math.min(target.hp, scaledDmg);
    target.hp -= dealt;
    if (world.teams[attackerTeam]) {
      world.teams[attackerTeam].stats.damageDealt += dealt;
    }
    if (target.hp <= 0) {
      target.hp = 0;
      target.isDead = true;
      world.onEntityDied(target, attackerTeam);
    }
  }

  executeYamato(world, caster, targetX, targetY) {
    const def = getUnitDef(caster.factionId, 'battlecruiser');
    const ability = def?.ability;
    const dmgBase = ability?.damage ?? 220;
    const splash = ability?.splashRadius ?? 28;
    const splashSq = splash * splash;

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
        this._applyDamage(world, caster.team, enemy, dmg);
      }
    }
  }

  _fireAttack(world, attacker, effAttack, target) {
    attacker.attackCooldown = effAttack.cooldown;

    const bonus = target.isArmored ? effAttack.bonusVsArmored || 0 : 0;
    const rawDamage = effAttack.damage + bonus;
    const primaryDmg = Math.max(1, rawDamage - this.getEffectiveArmor(world, target));

    this._applyDamage(world, attacker.team, target, primaryDmg);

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
          this._applyDamage(world, attacker.team, other, splashDmg);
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
        this._applyDamage(world, attacker.team, nextTarget, bounceDmg);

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
    for (const entity of world.entities) {
      if (entity.isDead || entity.hp <= 0) continue;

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

        // Pending Yamato point cast (walk into range then blast)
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

      // Passive enemy testing mode: Team 1 never fires or chases Team 0
      if (world.passiveEnemy && entity.team === 1) {
        entity.wantsMove = false;
        continue;
      }

      // Buildings: only constructed static defenses participate in combat
      if (entity.kind === ENTITY_KINDS.BUILDING) {
        if (!entity.isConstructed || !entity.isStaticDefense) continue;
        const effAttack = this.getEffectiveAttack(world, entity);
        if (!effAttack || entity.attackCooldown > 0) continue;
        const target = this._findBestTarget(world, entity, effAttack, effAttack.range);
        if (target) {
          this._fireAttack(world, entity, effAttack, target);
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
            if (entity.attackCooldown <= 0) {
              this._fireAttack(world, entity, effAttack, target);
            }
          } else if (!entity.isSieged) {
            entity.moveTarget = { x: target.x, y: target.y };
            entity.wantsMove = true;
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
