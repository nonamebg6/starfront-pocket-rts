/**
 * Shared attack animation <-> balance.js `firstAttackDelay` synchronization.
 *
 * Every unit's `impactPct` identifies the exact keyframe in its Flow character
 * bundle where the physical strike connects (melee) or the projectile / energy
 * blast releases from the weapon/hands (ranged).
 *
 * Each unit's `firstAttackDelay` lives in `balance.js` (on `attack` / `siegeAttack`).
 * `resolveUnitAttackTiming()` derives the exact playback curve so:
 *   - Real simulation damage / projectile launch fires at `elapsed === windupSec`
 *     (`firstAttackDelay`, scaled by fire-rate buffs like Stimpack / Overgrowth).
 *   - The sprite's `attack` animation hits `impactPct` at THAT EXACT SAME `windupSec`
 *     via `sampleAttackAnimProgress()`, regardless of what `firstAttackDelay` you
 *     configure in `balance.js`!
 *   - If `firstAttackDelay === 0` (e.g. instant-trigger firearms), the animation
 *     starts at `instantStartPhase` so the muzzle flash blooms immediately on fire.
 */
export const UNIT_ATTACK_TIMING = Object.freeze({
  // ---- Terran Vanguard ----
  marine: Object.freeze({ animDuration: 0.42, impactPct: 0.25, instantStartPhase: 0.16 }),
  tank: Object.freeze({ animDuration: 0.50, impactPct: 0.22, instantStartPhase: 0.14 }),
  tank_sieged: Object.freeze({ animDuration: 0.65, impactPct: 0.22, instantStartPhase: 0.14 }),
  wraith: Object.freeze({ animDuration: 0.42, impactPct: 0.28, instantStartPhase: 0.18 }),
  battlecruiser: Object.freeze({ animDuration: 0.40, impactPct: 0.26, instantStartPhase: 0.16 }),

  // ---- Verdant Mutants (Swarm) ----
  bugling: Object.freeze({ animDuration: 0.44, impactPct: 0.35, instantStartPhase: 0.26 }),
  roach: Object.freeze({ animDuration: 0.52, impactPct: 0.35, instantStartPhase: 0.26 }),
  hydralisk: Object.freeze({ animDuration: 0.50, impactPct: 0.32, instantStartPhase: 0.24 }),
  mutalisk: Object.freeze({ animDuration: 0.46, impactPct: 0.35, instantStartPhase: 0.26 }),
  ultralisk: Object.freeze({ animDuration: 0.60, impactPct: 0.58, instantStartPhase: 0.48 }),

  // ---- Lotus Covenant ----
  acolyte: Object.freeze({ animDuration: 0.56, impactPct: 0.50, instantStartPhase: 0.42 }),
  channeler: Object.freeze({ animDuration: 0.40, impactPct: 0.50, instantStartPhase: 0.42 }),
  sage: Object.freeze({ animDuration: 0.62, impactPct: 0.72, instantStartPhase: 0.62 }),
  skymonk: Object.freeze({ animDuration: 0.48, impactPct: 0.50, instantStartPhase: 0.42 }),
  avatar: Object.freeze({ animDuration: 0.44, impactPct: 0.50, instantStartPhase: 0.42 }),
});

/**
 * Projectile travel speed (world px/sec) and min/max duration bounds so
 * ranged impact flashes & victim hit animations land right when the shot arrives.
 */
const PROJECTILE_TRAVEL_PROFILES = Object.freeze({
  laser: Object.freeze({ speed: 950, min: 0.06, max: 0.14 }),
  pulse: Object.freeze({ speed: 920, min: 0.06, max: 0.14 }),
  astral_beam: Object.freeze({ speed: 1000, min: 0.06, max: 0.13 }),
  shell: Object.freeze({ speed: 740, min: 0.08, max: 0.17 }),
  plasma: Object.freeze({ speed: 760, min: 0.08, max: 0.17 }),
  missile: Object.freeze({ speed: 700, min: 0.08, max: 0.18 }),
  spine: Object.freeze({ speed: 760, min: 0.08, max: 0.17 }),
  chi_orb: Object.freeze({ speed: 700, min: 0.08, max: 0.18 }),
  chi_wave: Object.freeze({ speed: 640, min: 0.09, max: 0.20 }),
  acid: Object.freeze({ speed: 580, min: 0.09, max: 0.20 }),
  glaive: Object.freeze({ speed: 620, min: 0.09, max: 0.19 }),
  glaive_bounce: Object.freeze({ speed: 520, min: 0.08, max: 0.14 }),
  artillery: Object.freeze({ speed: 520, min: 0.15, max: 0.26 }),
});

export function getUnitAttackTimingKey(unit) {
  if (!unit) return null;
  if (unit.typeId === 'tank' && unit.isSieged) return 'tank_sieged';
  return unit.typeId || null;
}

/**
 * Resolves exact synchronized timing from a unit's bundle `impactPct` and
 * `balance.js` `firstAttackDelay` + effective `cooldownSec`.
 */
export function resolveUnitAttackTiming(unit, cooldownSec = 0.7, firstAttackDelaySec = null) {
  const key = getUnitAttackTimingKey(unit);
  const base = key && Object.hasOwn(UNIT_ATTACK_TIMING, key) ? UNIT_ATTACK_TIMING[key] : null;
  const safeCd = Math.max(0.16, Number(cooldownSec) || 0.7);
  const maxAnimDur = safeCd * 0.94;

  const rawDelay =
    firstAttackDelaySec != null && Number.isFinite(Number(firstAttackDelaySec))
      ? Math.max(0, Number(firstAttackDelaySec))
      : base
        ? 0
        : 0;

  // Clamp windup safely inside weapon cooldown so animation & hit never overlap next shot
  const windupSec = Math.min(rawDelay, safeCd * 0.85);

  if (!base) {
    const animDuration = Math.min(Math.max(0.32, windupSec + 0.18), maxAnimDur);
    return { animDuration, windupSec, impactPct: windupSec > 0 ? 0.5 : 0, startPhase: 0 };
  }

  const impactPct = Math.max(0.1, Math.min(0.9, base.impactPct));

  // Instant-release attacks (`firstAttackDelay === 0`): start right near the strike/muzzle keyframe
  if (windupSec <= 0.001) {
    const startPhase = Math.max(0, Math.min(impactPct, base.instantStartPhase || 0));
    const animDuration = Math.min(base.animDuration, maxAnimDur);
    return {
      animDuration,
      windupSec: 0,
      impactPct,
      startPhase,
    };
  }

  // Windup attacks (`firstAttackDelay > 0`): play 0% -> impactPct over EXACT `windupSec`,
  // then follow-through impactPct -> 100% smoothly without exceeding `maxAnimDur`.
  const startPhase = 0;
  const naturalTotal = windupSec / impactPct;
  const naturalRecover = Math.max(0.08, naturalTotal - windupSec);
  const maxRecover = Math.max(0.06, maxAnimDur - windupSec);
  const recoverSec = Math.min(naturalRecover, maxRecover);
  const animDuration = windupSec + recoverSec;

  return {
    animDuration,
    windupSec,
    impactPct,
    startPhase,
  };
}

/**
 * 2-segment piecewise animation progress curve guaranteed to hit `impactPct`
 * at EXACTLY `elapsedSec === windupSec`, and finish at `1.0` at `animDuration`.
 */
export function sampleAttackAnimProgress(
  elapsedSec,
  animDuration,
  windupSec = 0,
  impactPct = 0.5,
  startPhase = 0
) {
  const dur = Math.max(0.05, Number(animDuration) || 0.4);
  const t = Math.max(0, Math.min(dur, Number(elapsedSec) || 0));
  const p0 = Math.max(0, Math.min(0.9, Number(startPhase) || 0));
  const imp = Math.max(p0, Math.min(0.95, Number(impactPct) || 0.5));
  const w = Math.max(0, Math.min(dur, Number(windupSec) || 0));

  if (w <= 0.001) {
    return p0 + (t / dur) * (1 - p0);
  }
  if (t <= w) {
    return p0 + (t / w) * (imp - p0);
  }
  const rem = Math.max(0.001, dur - w);
  return imp + ((t - w) / rem) * (1 - imp);
}

export function getProjectileTravelDuration(projType, distPx) {
  const profile =
    (projType && Object.hasOwn(PROJECTILE_TRAVEL_PROFILES, projType)
      ? PROJECTILE_TRAVEL_PROFILES[projType]
      : null) || PROJECTILE_TRAVEL_PROFILES.laser;
  const d = Math.max(0, Number(distPx) || 0);
  const raw = d / profile.speed;
  if (raw < profile.min) return profile.min;
  if (raw > profile.max) return profile.max;
  return raw;
}
