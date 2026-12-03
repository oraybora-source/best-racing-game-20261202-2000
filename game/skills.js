/* EMBERLINE GP — skills V3 (SKILL_DESIGN_V3.md, mengikat): inventory
 * (2 slot, Q/E), loot table, 5 skills (rocket/big/ice/shield/boost),
 * AI use. Timers are RACE-time seconds (tickCarSkills, freezes on pause).
 * Numbers are the spec §19 master table; do not retune silently.
 */
import { C } from './consts.js';
import { BOOST_MULT, BOOST_DURATION, BOOST_EASE } from './cars.js';

export const SKILL_COOLDOWN = 4.0;      // §19.7-12: every skill, 4.0 s
export const ROCKET_SPEED = 950;        // px/s, absolute (§6.1)
export const ROCKET_LIFE = 2.0;         // s (§6.1)
export const ROCKET_TURN = 3.5;         // rad/s homing (§6.1)
export const ROCKET_RANGE = 700;        // px progress (§6.1)
export const ROCKET_HIT_R = 30;         // px (§6.1)
export const SPIN_DURATION = 1.2;       // s (§11)
export const SPIN_RATE = 600 * Math.PI / 180; // 600 deg/s (§11)
export const SPIN_IMMUNE = 1.0;         // s (§11)
export const BIG_SCALE = 1.5;           // (§7.1)
export const BIG_DURATION = 5.0;        // s (§7.1)
export const BIG_CONTACT_R = 52;        // px floor (§7.3)
export const ICE_SPEED = 850;           // px/s (§8.1)
export const ICE_RANGE = 720;           // px (§8.1)
export const ICE_HIT_R = 30;            // px (§8.1)
export const ICE_ZONE_R = 72;           // px (dia 144 = 2x Comet 72, §8.2)
export const ICE_ZONE_T = 1.5;          // s zone lasts (§8.3)
export const FROZEN_T = 1.5;            // s frozen (§8.3)
export const SHIELD_DURATION = 5.0;     // s (§9.1)
export const SHIELD_R = 52;             // px bubble (§9.2)
export const AI_FIRE_GAP = 6.0;         // s between AI rocket/ice shots (§12.3)
export const AI_LOCK_T = 0.8;           // s rocket lock-on (§12.3)
export const AI_THINK_T = 0.25;         // s between AI decisions (§12.3)

// Fallback (§12.5): set SKILL_FLAGS.AI_USE_SKILLS=false to stop AI
// *using* skills (they still pick boxes up). Default true; game.js
// may flip it from the ?aiSkills=0 URL param. Coordinator decision
// only — engineering does not flip this on its own.
export const SKILL_FLAGS = { AI_USE_SKILLS: true };

export const SKILL_DEFS = {
  rocket: { name: 'ROCKET', color: '#D63031', label: 'ROCKET' },
  boost: { name: 'BOOST', color: '#FFC442', label: 'BOOST' },
  big: { name: 'BIG CAR', color: '#FF6B35', label: 'BIG CAR' },
  ice: { name: 'ICE', color: '#8FD8FF', label: 'ICE' },
  shield: { name: 'SHIELD', color: '#2ECC71', label: 'SHIELD' },
};
// Loot table §2.2: rocket 25 / boost 25 / big 20 / ice 15 / shield 15.
const LOOT = [
  ['rocket', 25], ['boost', 25], ['big', 20], ['ice', 15], ['shield', 15],
];
export function rollSkill() {
  let r = Math.random() * 100;
  for (const [type, w] of LOOT) { r -= w; if (r <= 0) return type; }
  return 'rocket';
}
export function skillColor(type) { return (SKILL_DEFS[type] || {}).color || C.gold; }

// ---- per-car skill fields (§16) ----
export function ensureSkills(car) {
  if (!car.skills) {
    car.skills = [
      { type: null, acquiredT: 0, cooldownT: 0, activeT: 0, popT: 0, flashT: 0 },
      { type: null, acquiredT: 0, cooldownT: 0, activeT: 0, popT: 0, flashT: 0 },
    ];
  }
  if (car.shieldT == null) car.shieldT = 0;
  if (car.frozenT == null) car.frozenT = 0;
  if (car.spinT == null) car.spinT = 0;
  if (car.spinImmuneT == null) car.spinImmuneT = 0;
  if (car.bigT == null) car.bigT = 0;
  if (car.bigPopT == null) car.bigPopT = 0;
  if (car.bigScale == null) car.bigScale = 1;
  if (car.shieldSlot == null) car.shieldSlot = -1;
  if (car.bigSlot == null) car.bigSlot = -1;
  if (car.boostSlot == null) car.boostSlot = -1;
  if (car.aiLastRocketT == null) car.aiLastRocketT = -99;
  if (car.aiLastIceT == null) car.aiLastIceT = -99;
  if (car.aiLastAnyT == null) car.aiLastAnyT = -99;
  if (car.aiThinkT == null) car.aiThinkT = 0;
  if (car.aiLockT == null) car.aiLockT = 0;
  if (car.aiLockTarget == null) car.aiLockTarget = null;
  return car;
}

// Race-time timers. Called once per car per race frame (game.js, race
// dt). Cooldown starts when an ACTIVE skill ends (shield/big/boost);
// rocket/ice set cooldown directly at fire time.
export function tickCarSkills(car, dt) {
  ensureSkills(car);
  if (car.spinImmuneT > 0) car.spinImmuneT = Math.max(0, car.spinImmuneT - dt);
  if (car.frozenT > 0) car.frozenT = Math.max(0, car.frozenT - dt);
  if (car.spinT > 0) {
    car.spinT = Math.max(0, car.spinT - dt);
    if (car.spinT === 0) car.spinImmuneT = SPIN_IMMUNE;
  }
  if (car.shieldT > 0) {
    car.shieldT = Math.max(0, car.shieldT - dt);
    if (car.shieldT === 0 && car.shieldSlot >= 0) {
      car.skills[car.shieldSlot].cooldownT = SKILL_COOLDOWN;
      car.skills[car.shieldSlot].activeT = 0;
      car.shieldSlot = -1;
    }
  }
  if (car.bigT > 0) {
    car.bigT = Math.max(0, car.bigT - dt);
    if (car.bigT === 0) {
      car.bigPopT = 0.2; // pop 1.5 -> 1.0 over 0.2 s (§7.1)
      if (car.bigSlot >= 0) {
        car.skills[car.bigSlot].cooldownT = SKILL_COOLDOWN;
        car.skills[car.bigSlot].activeT = 0;
        car.bigSlot = -1;
      }
    }
  }
  if (car.bigPopT > 0) car.bigPopT = Math.max(0, car.bigPopT - dt);
  car.bigScale = car.bigT > 0 ? BIG_SCALE
    : car.bigPopT > 0 ? 1 + 0.5 * (car.bigPopT / 0.2) : 1;
  // Boost-as-item: cooldown starts when the boost (3.0 + 0.5 ease)
  // fully ends (§10.2).
  if (car.boostSlot >= 0 && car.boostT <= 0 && car.boostEase <= 0) {
    car.skills[car.boostSlot].cooldownT = SKILL_COOLDOWN;
    car.skills[car.boostSlot].activeT = 0;
    car.boostSlot = -1;
  }
  for (const s of car.skills) {
    if (s.activeT > 0) s.activeT = Math.max(0, s.activeT - dt);
    else if (s.cooldownT > 0) s.cooldownT = Math.max(0, s.cooldownT - dt);
    if (s.popT > 0) s.popT = Math.max(0, s.popT - dt);
    if (s.flashT > 0) s.flashT = Math.max(0, s.flashT - dt);
  }
}

// ---- inventory (§3) ----
// Returns the slot index filled/replaced, or -1. Logs skill-pickup /
// skill-replace with raceTime. Duplicates allowed (§3.3).
export function giveSkill(car, type, raceTime, fx) {
  ensureSkills(car);
  const empty = car.skills.findIndex(s => !s.type);
  let idx = empty;
  if (idx < 0) {
    // Replace the earliest-acquired skill (§3.2, acquiredT smallest).
    idx = car.skills[0].acquiredT <= car.skills[1].acquiredT ? 0 : 1;
    const old = car.skills[idx].type;
    car.skills[idx] = { type, acquiredT: raceTime, cooldownT: 0, activeT: 0, popT: 0.25, flashT: 0.4 };
    if (fx) fx.note('skill-replace', `${car.name} ${old} -> ${type} slot ${idx + 1} t ${raceTime.toFixed(1)}`);
    if (car.isPlayer && fx) fx.showToast(`${SKILL_DEFS[type].name} REPLACED ${SKILL_DEFS[old].name}`, 1.5, 'boost');
  } else {
    car.skills[idx] = { type, acquiredT: raceTime, cooldownT: 0, activeT: 0, popT: 0.25, flashT: 0 };
    if (fx) fx.note('skill-pickup', `${car.name} ${type} slot ${idx + 1} t ${raceTime.toFixed(1)}`);
  }
  return idx;
}

// Progress (lap*lapLength + r) — the only "ahead" that counts (§6.1).
export function progressOf(car, track) {
  return (car.lap - 1) * track.lapLength + (car.r ?? 0);
}
// Target = the car directly ahead of `car` in the ranking (§6.1).
// Returns {target, gap} or null. Finished cars can never be targets.
export function rocketTargetFor(car, ranked, track) {
  const i = ranked.indexOf(car);
  if (i <= 0) return null;
  const target = ranked[i - 1];
  if (!target || target.finished) return null;
  const gap = progressOf(target, track) - progressOf(car, track);
  if (gap <= 0 || gap > ROCKET_RANGE) return null;
  return { target, gap };
}

function slotReady(car, idx) {
  const s = car.skills[idx];
  return s && s.type && s.cooldownT <= 0 && s.activeT <= 0;
}
function canAct(car) {
  return !car.finished && car.frozenT <= 0 && car.spinT <= 0;
}

// ---- shared effects ----
export function applySpin(car, fx, cause) {
  if (car.finished || car.spinT > 0 || car.spinImmuneT > 0) return false;
  car.spinT = SPIN_DURATION;
  car.speed *= 0.5; // §11: speed x0.5 on hit
  if (car.isPlayer && fx) {
    fx.showToast('SPUN OUT!', 1.5, 'warn');
    fx.shake = Math.max(fx.shake, 0.15);
  }
  if (fx) fx.note('spin', `${car.name} cause ${cause}`);
  return true;
}
export function applyFreeze(car, fx) {
  if (car.finished || car.frozenT > 0) return false;
  car.frozenT = FROZEN_T;
  if (car.isPlayer && fx) fx.showToast('FROZEN!', 1.5, 'warn');
  if (fx) fx.note('ice-freeze', `${car.name}`);
  return true;
}
// Shield blocks ONE attack (§9.1). Returns true if blocked.
export function tryShieldBlock(car, fx, kind) {
  if (car.shieldT <= 0) return false;
  car.shieldT = 0;
  if (car.shieldSlot >= 0) {
    car.skills[car.shieldSlot].cooldownT = SKILL_COOLDOWN;
    car.skills[car.shieldSlot].activeT = 0;
    car.shieldSlot = -1;
  }
  if (fx) {
    fx.spawnSkillBurst(car.x, car.y, C.green, 20);
    fx.note('shield-block', `${car.name} vs ${kind}`);
  }
  if (car.isPlayer && fx) {
    fx.showToast('BLOCKED!', 1.5, 'boost');
    fx.shake = Math.max(fx.shake, 0.1);
  }
  return true;
}

// ---- use a skill (§6-§10). ctx = {cars, ranked, track, raceTime, sys}
// sys = the live {rockets, bolts, zones} arrays (owned by game.js).
// Returns 'ok' | 'no-target' | 'ignored'.
export function useSkill(car, idx, ctx, fx) {
  ensureSkills(car);
  const slot = car.skills[idx];
  if (!slot || !slot.type) return 'ignored';
  if (!canAct(car)) return 'ignored';
  if (slot.cooldownT > 0 || slot.activeT > 0) {
    slot.flashT = 0.2; // blink, no toast (avoid spam, §6.5)
    return 'ignored';
  }
  const type = slot.type;
  const { track, raceTime, sys } = ctx;
  if (fx) fx.note('skill-use', `${car.name} ${type} slot ${idx + 1} t ${raceTime.toFixed(1)}`);
  if (type === 'rocket') {
    const found = rocketTargetFor(car, ctx.ranked, track);
    if (!found) {
      slot.flashT = 0.2;
      if (car.isPlayer && fx) fx.showToast('NO TARGET', 0.8, 'warn');
      if (fx) fx.note('rocket-no-target', `${car.name}`);
      return 'no-target'; // no cooldown spent (§6.5)
    }
    sys.rockets.push({
      x: car.x, y: car.y, angle: car.angle, speed: ROCKET_SPEED,
      life: ROCKET_LIFE, target: found.target, owner: car, immuneT: 0.5,
    });
    slot.cooldownT = SKILL_COOLDOWN; // 4.0 s from firing (§6.5)
    if (fx) fx.note('rocket-fire', `${car.name} -> ${found.target.name} gap ${Math.round(found.gap)}`);
    return 'ok';
  }
  if (type === 'big') {
    car.bigT = BIG_DURATION;
    car.bigSlot = idx;
    slot.activeT = BIG_DURATION;
    if (fx) fx.note('big-activate', `${car.name} t ${raceTime.toFixed(1)}`);
    return 'ok';
  }
  if (type === 'ice') {
    sys.bolts.push({
      x: car.x + Math.cos(car.angle) * 40, y: car.y + Math.sin(car.angle) * 40,
      angle: car.angle, speed: ICE_SPEED, life: ICE_RANGE / ICE_SPEED, owner: car,
    });
    slot.cooldownT = SKILL_COOLDOWN; // 4.0 s from firing (§8.3)
    if (fx) fx.note('ice-fire', `${car.name} t ${raceTime.toFixed(1)}`);
    return 'ok';
  }
  if (type === 'shield') {
    car.shieldT = SHIELD_DURATION;
    car.shieldSlot = idx;
    slot.activeT = SHIELD_DURATION;
    if (fx) fx.note('shield-up', `${car.name} t ${raceTime.toFixed(1)}`);
    return 'ok';
  }
  if (type === 'boost') {
    car.boostT = BOOST_DURATION;
    car.boostEase = 0;
    car.boostSlot = idx;
    slot.activeT = BOOST_DURATION + BOOST_EASE; // 3.5 s active display
    if (car.isPlayer && fx) fx.showBoost(raceTime); // boost: shake only, fix-round
    if (fx) fx.note('boost-use', `${car.name} t ${raceTime.toFixed(1)}`);
    return 'ok';
  }
  return 'ignored';
}

// ---- world update: rockets, ice bolts, zones (race dt) ----
function spawnZone(sys, x, y, fx, owner) {
  sys.zones.push({ x, y, r: ICE_ZONE_R, t: ICE_ZONE_T, owner });
  if (fx) {
    fx.spawnSkillBurst(x, y, '#8FD8FF', 16);
    fx.note('ice-zone', `x ${Math.round(x)} y ${Math.round(y)}`);
  }
}
function freezeInZone(zone, cars, fx) {
  for (const c of cars) {
    if (c.finished || c.frozenT > 0) continue;
    const d = Math.hypot(c.x - zone.x, c.y - zone.y);
    if (d > zone.r) continue;
    if (c.shieldT > 0) { tryShieldBlock(c, fx, 'ice'); continue; }
    applyFreeze(c, fx);
  }
}
export function updateSkills(sys, dt, cars, track, fx, raceTime) {
  // Rockets: homing 3.5 rad/s toward the target's CURRENT position.
  for (const r of sys.rockets) {
    r.life -= dt;
    if (r.immuneT > 0) r.immuneT -= dt;
    const tgt = r.target;
    if (tgt && !tgt.finished) {
      const want = Math.atan2(tgt.y - r.y, tgt.x - r.x);
      let diff = want - r.angle;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      const turn = Math.max(-ROCKET_TURN * dt, Math.min(ROCKET_TURN * dt, diff));
      r.angle += turn;
    }
    r.x += Math.cos(r.angle) * r.speed * dt;
    r.y += Math.sin(r.angle) * r.speed * dt;
    if (fx && Math.random() < dt * 30) fx.spawnSkillBurst(r.x, r.y, C.ember, 1);
    let done = false;
    if (r.life <= 0) { done = true; if (fx) fx.note('rocket-fizzle', `${r.owner.name} life`); }
    if (!done) {
      for (const c of cars) {
        if (c.finished) continue;
        if (c === r.owner && r.immuneT > 0) continue;
        if (Math.hypot(c.x - r.x, c.y - r.y) < ROCKET_HIT_R) {
          if (c.shieldT > 0) {
            tryShieldBlock(c, fx, 'rocket');
            if (fx) fx.note('rocket-blocked', `${r.owner.name} -> ${c.name}`);
          } else {
            applySpin(c, fx, 'rocket');
            if (c.isPlayer && fx) fx.showToast('HIT BY ROCKET!', 1.5, 'warn');
            if (fx) fx.note('rocket-hit', `${r.owner.name} -> ${c.name}`);
          }
          if (fx) fx.spawnSkillBurst(r.x, r.y, C.kerbR, 24);
          done = true;
          break;
        }
      }
    }
    r.done = done || (tgt && tgt.finished);
    if (r.done && tgt && tgt.finished && fx) fx.note('rocket-fizzle', `${r.owner.name} target finished`);
  }
  sys.rockets = sys.rockets.filter(r => !r.done);
  // Ice bolts: straight, no homing (§8.1). Hit or range end -> zone.
  for (const b of sys.bolts) {
    b.life -= dt;
    b.x += Math.cos(b.angle) * b.speed * dt;
    b.y += Math.sin(b.angle) * b.speed * dt;
    if (fx && Math.random() < dt * 30) fx.spawnSkillBurst(b.x, b.y, '#8FD8FF', 1);
    let hit = null;
    for (const c of cars) {
      if (c.finished || c === b.owner) continue;
      if (Math.hypot(c.x - b.x, c.y - b.y) < ICE_HIT_R) { hit = c; break; }
    }
    if (hit || b.life <= 0) {
      spawnZone(sys, b.x, b.y, fx, b.owner);
      freezeInZone(sys.zones[sys.zones.length - 1], cars, fx);
      b.done = true;
    }
  }
  sys.bolts = sys.bolts.filter(b => !b.done);
  // Zones: 1.5 s; any unshielded car inside (or entering) freezes (§8.3).
  for (const z of sys.zones) {
    z.t -= dt;
    freezeInZone(z, cars, fx);
  }
  sys.zones = sys.zones.filter(z => z.t > 0);
}

// ---- big-car contacts (§7.3): after collideCars, any car within
// 52 px of a BIG car (not big itself, not finished, not immune)
// spins — or loses its shield instead. Both victims spin if two.
export function checkBigContacts(cars, fx, raceTime) {
  for (const big of cars) {
    if (big.bigT <= 0 || big.finished) continue;
    for (const c of cars) {
      if (c === big || c.finished) continue;
      if (c.bigT > 0) continue; // big vs big: no spin (§7.3)
      if (c.spinT > 0 || c.spinImmuneT > 0) continue;
      if (Math.hypot(c.x - big.x, c.y - big.y) >= BIG_CONTACT_R) continue;
      if (c.shieldT > 0) {
        tryShieldBlock(c, fx, 'big');
        if (fx) fx.note('big-contact', `${big.name} -> ${c.name} blocked`);
        continue;
      }
      if (applySpin(c, fx, 'big')) {
        if (fx) fx.note('big-spin', `${big.name} -> ${c.name} t ${raceTime.toFixed(1)}`);
      }
    }
  }
}

// ---- AI (§12.3). Called every AI_THINK_T per AI from game.js.
// ctx = {cars, ranked, track, raceTime, sys, player}. No box-seeking.
export function aiThink(car, ctx, fx) {
  if (!SKILL_FLAGS.AI_USE_SKILLS) return;
  if (!canAct(car) || car.finished) return;
  const { track, raceTime, sys } = ctx;
  const player = ctx.player;
  const readySlot = (type) => car.skills.findIndex((s, i) => s.type === type && slotReady(car, i));
  // BOOST: used immediately at pickup (§10.3) — nothing to do here.
  // ROCKET lock-on: 0.8 s of TARGET marker first (§6.2/§12.3).
  // Decrement by the ACTUAL think interval (ctx.thinkDt), not the
  // nominal 0.25 s — otherwise the lock runs ~1.0 s (4 thinks).
  if (car.aiLockT > 0) {
    car.aiLockT -= ctx.thinkDt ?? AI_THINK_T;
    const tgt = car.aiLockTarget;
    const still = tgt && !tgt.finished
      && progressOf(tgt, track) - progressOf(car, track) > 0
      && progressOf(tgt, track) - progressOf(car, track) <= ROCKET_RANGE;
    if (!still) { car.aiLockT = 0; car.aiLockTarget = null; return; } // lock lost: cancel, no shot
    if (car.aiLockT <= 0) {
      const idx = readySlot('rocket');
      if (idx >= 0 && useSkill(car, idx, ctx, fx) === 'ok') {
        car.aiLastRocketT = raceTime;
        car.aiLastAnyT = raceTime;
        if (fx) fx.note('ai-skill', `${car.name} rocket t ${raceTime.toFixed(1)}`);
      }
      car.aiLockTarget = null;
    }
    return;
  }
  // SHIELD (reactive): locked by a rocket, or an ice zone <150 px ahead.
  const lockedBy = sys.rockets.some(r => r.target === car)
    || ctx.cars.some(o => o !== car && o.aiLockTarget === car);
  let zoneThreat = false;
  for (const z of sys.zones) {
    // zone "ahead" if it is within 150 px of arc progress in front:
    // approximate via Euclidean distance + heading dot product.
    const dx = z.x - car.x, dy = z.y - car.y;
    const d = Math.hypot(dx, dy);
    if (d < 150 && d > 10) {
      const dot = (dx * Math.cos(car.angle) + dy * Math.sin(car.angle)) / d;
      if (dot > 0.7) zoneThreat = true;
    }
  }
  if ((lockedBy || zoneThreat) && car.shieldT <= 0) {
    const idx = readySlot('shield');
    if (idx >= 0) {
      useSkill(car, idx, ctx, fx);
      if (fx) fx.note('ai-skill', `${car.name} shield t ${raceTime.toFixed(1)}`);
      return;
    }
  }
  // ROCKET: car ahead within 700 px + >=6 s since this AI last fired.
  if (raceTime - car.aiLastRocketT >= AI_FIRE_GAP && raceTime - car.aiLastAnyT >= 1) {
    const found = rocketTargetFor(car, ctx.ranked, track);
    if (found && readySlot('rocket') >= 0) {
      car.aiLockT = AI_LOCK_T;
      car.aiLockTarget = found.target;
      if (found.target.isPlayer && fx) fx.showToast('ROCKET LOCKED!', 0.8, 'warn');
      if (fx) fx.note('ai-lock', `${car.name} -> ${found.target.name}`);
      return;
    }
  }
  // ICE: car ahead within 500 px + roughly straight ahead (<15 deg).
  if (raceTime - car.aiLastIceT >= AI_FIRE_GAP && raceTime - car.aiLastAnyT >= 1) {
    const found = rocketTargetFor(car, ctx.ranked, track);
    if (found && found.gap <= 500 && readySlot('ice') >= 0) {
      const want = Math.atan2(found.target.y - car.y, found.target.x - car.x);
      let diff = Math.abs(want - car.angle);
      while (diff > Math.PI) diff = Math.abs(diff - 2 * Math.PI);
      if (diff < 15 * Math.PI / 180) {
        const idx = readySlot('ice');
        if (idx >= 0 && useSkill(car, idx, ctx, fx) === 'ok') {
          car.aiLastIceT = raceTime;
          car.aiLastAnyT = raceTime;
          if (fx) fx.note('ai-skill', `${car.name} ice t ${raceTime.toFixed(1)}`);
        }
        return;
      }
    }
  }
  // BIG: a car within 120 px ahead, or the opening 4 s scrum (§12.3).
  {
    const idx = readySlot('big');
    if (idx >= 0) {
      let near = raceTime < 4;
      if (!near) {
        for (const o of ctx.cars) {
          if (o === car || o.finished) continue;
          const gap = progressOf(o, track) - progressOf(car, track);
          if (gap > 0 && gap < 120) { near = true; break; }
        }
      }
      if (near) {
        useSkill(car, idx, ctx, fx);
        if (fx) fx.note('ai-skill', `${car.name} big t ${raceTime.toFixed(1)}`);
      }
    }
  }
}

// ---- world drawing (called from game.js drawWorld) ----
// Under cars: ice zones (above asphalt, below cars, §8.4).
export function drawSkillUnder(ctx, sys, time) {
  for (const z of sys.zones) {
    const pulse = 0.2 + 0.1 * Math.sin(time * 2 * Math.PI); // 1 Hz
    ctx.save();
    ctx.globalAlpha = pulse + 0.05;
    ctx.fillStyle = '#8FD8FF';
    ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, 7); ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = '#EAF6FF'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(z.x, z.y, z.r, 0, 7); ctx.stroke();
    // Shards + snowflakes INSIDE the circle (fix-round):
    ctx.strokeStyle = 'rgba(234,246,255,0.85)'; ctx.lineWidth = 2;
    ctx.fillStyle = 'rgba(234,246,255,0.9)';
    for (let k = 0; k < 8; k++) {
      const a = k * 0.9 + 0.4, rr = z.r * (0.28 + 0.36 * ((k * 37) % 10) / 10);
      const sx = z.x + Math.cos(a) * rr, sy = z.y + Math.sin(a) * rr;
      ctx.beginPath();
      ctx.moveTo(sx + 6, sy); ctx.lineTo(sx, sy - 3); ctx.lineTo(sx - 6, sy); ctx.lineTo(sx, sy + 3);
      ctx.closePath(); ctx.fill();
    }
    for (let k = 0; k < 3; k++) {
      const a = k * 2.1 + 1.2, rr = z.r * (0.55 + 0.2 * k);
      const sx = z.x + Math.cos(a) * rr, sy = z.y + Math.sin(a) * rr;
      for (let s = 0; s < 3; s++) {
        const b = s * Math.PI / 3 + k;
        ctx.beginPath();
        ctx.moveTo(sx - Math.cos(b) * 7, sy - Math.sin(b) * 7);
        ctx.lineTo(sx + Math.cos(b) * 7, sy + Math.sin(b) * 7);
        ctx.stroke();
      }
    }
    // 6 crystal branches on the rim (static)
    ctx.strokeStyle = 'rgba(234,246,255,0.8)'; ctx.lineWidth = 2;
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3;
      ctx.beginPath();
      ctx.moveTo(z.x + Math.cos(a) * (z.r - 10), z.y + Math.sin(a) * (z.r - 10));
      ctx.lineTo(z.x + Math.cos(a) * (z.r + 4), z.y + Math.sin(a) * (z.r + 4));
      ctx.stroke();
    }
    ctx.restore();
  }
}
// Over cars: rockets, ice bolts, shield bubbles, big rings, target
// markers, FROZEN / SPUN! labels.
export function drawSkillOver(ctx, sys, cars, ranked, track, time, fx) {
  // Shield bubbles + big rings + frozen overlay (per car).
  for (const c of cars) {
    if (c.finished && c.shieldT <= 0 && c.bigT <= 0 && c.frozenT <= 0) continue;
    if (c.shieldT > 0) {
      const a = 0.12 + 0.06 * Math.sin(time * 4 * Math.PI); // 2 Hz
      ctx.save();
      ctx.fillStyle = `rgba(46,204,113,${a.toFixed(3)})`;
      ctx.strokeStyle = 'rgba(46,204,113,0.7)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c.x, c.y, SHIELD_R, 0, 7); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    if (c.bigT > 0) {
      const a = 0.5 + 0.3 * Math.sin(time * 4 * Math.PI);
      ctx.save();
      ctx.strokeStyle = `rgba(255,107,53,${a.toFixed(3)})`; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(c.x, c.y, 58, 0, 7); ctx.stroke();
      ctx.restore();
    }
    if (c.frozenT > 0) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#8FD8FF';
      ctx.beginPath(); ctx.ellipse(c.x, c.y, c.w / 2 + 4, c.h / 2 + 4, c.angle, 0, 7); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.font = 'bold 11px Arial, "DejaVu Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = C.ink;
      ctx.strokeText('FROZEN', c.x, c.y - c.h / 2 - 14);
      ctx.fillStyle = '#EAF6FF'; ctx.fillText('FROZEN', c.x, c.y - c.h / 2 - 14);
      ctx.restore();
    }
    if (c.spinT > 0 && c.isPlayer) {
      ctx.save();
      ctx.font = 'bold 11px Arial, "DejaVu Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = C.ink;
      ctx.strokeText('SPUN!', c.x, c.y - c.h / 2 - 14);
      ctx.fillStyle = C.paper; ctx.fillText('SPUN!', c.x, c.y - c.h / 2 - 14);
      ctx.restore();
    }
  }
  // Target markers: any car holding a READY rocket marks its target
  // (§6.2) — plus AI lock-on targets (same marker, the toast differs).
  const marked = new Set();
  for (const c of cars) {
    if (c.finished) continue;
    const hasRocket = c.skills && c.skills.some(s => s.type === 'rocket' && s.cooldownT <= 0 && s.activeT <= 0);
    const locking = c.aiLockTarget;
    if (hasRocket || locking) {
      const found = locking ? { target: locking } : rocketTargetFor(c, ranked, track);
      if (found && found.target && !marked.has(found.target)) {
        marked.add(found.target);
        const t = found.target;
        const pulse = 0.6 + 0.4 * Math.sin(time * 4 * Math.PI); // 2 Hz
        ctx.save();
        ctx.globalAlpha = pulse;
        ctx.strokeStyle = C.gold; ctx.lineWidth = 2;
        const w = 46, h = 38;
        for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          ctx.beginPath();
          ctx.moveTo(t.x + sx * w, t.y + sy * (h - 14));
          ctx.lineTo(t.x + sx * w, t.y + sy * h);
          ctx.lineTo(t.x + sx * (w - 14), t.y + sy * h);
          ctx.stroke();
        }
        // red triangle + TARGET label above the car
        ctx.fillStyle = '#D63031';
        ctx.beginPath();
        ctx.moveTo(t.x, t.y - 52); ctx.lineTo(t.x - 9, t.y - 66); ctx.lineTo(t.x + 9, t.y - 66);
        ctx.closePath(); ctx.fill();
        ctx.font = 'bold 11px Arial, "DejaVu Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3; ctx.strokeStyle = C.ink;
        ctx.strokeText('TARGET', t.x, t.y - 70);
        ctx.fillStyle = '#D63031'; ctx.fillText('TARGET', t.x, t.y - 70);
        ctx.restore();
      }
    }
  }
  // Rockets (fix-round: big body + fins + long flame trail).
  for (const r of sys.rockets) {
    ctx.save();
    ctx.translate(r.x, r.y); ctx.rotate(r.angle);
    const fl = 0.85 + 0.15 * Math.sin(time * 30 + r.x * 0.1);
    const grad = ctx.createLinearGradient(-18, 0, -95 * fl, 0);
    grad.addColorStop(0, 'rgba(255,196,66,0.95)');
    grad.addColorStop(0.5, 'rgba(255,107,53,0.8)');
    grad.addColorStop(1, 'rgba(255,107,53,0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.moveTo(-18, -7); ctx.lineTo(-95 * fl, 0); ctx.lineTo(-18, 7); ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.gold;
    ctx.beginPath(); ctx.moveTo(-18, -4); ctx.lineTo(-58, 0); ctx.lineTo(-18, 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#D63031';
    ctx.beginPath(); ctx.moveTo(28, 0); ctx.lineTo(10, -9); ctx.lineTo(-16, -9); ctx.lineTo(-22, 0); ctx.lineTo(-16, 9); ctx.lineTo(10, 9); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-12, -8); ctx.lineTo(-26, -17); ctx.lineTo(-19, -6); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-12, 8); ctx.lineTo(-26, 17); ctx.lineTo(-19, 6); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#7A1F1F'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(28, 0); ctx.lineTo(10, -9); ctx.lineTo(-16, -9); ctx.lineTo(-22, 0); ctx.lineTo(-16, 9); ctx.lineTo(10, 9); ctx.closePath(); ctx.stroke();
    ctx.fillStyle = C.gold; ctx.fillRect(2, -9, 6, 18);
    ctx.fillStyle = '#EAF6FF'; ctx.beginPath(); ctx.arc(12, 0, 3, 0, 7); ctx.fill();
    ctx.restore();
  }
  // Ice bolts (fix-round: crystal cluster, ~44 px).
  for (const b of sys.bolts) {
    ctx.save();
    ctx.translate(b.x, b.y); ctx.rotate(b.angle);
    ctx.fillStyle = 'rgba(143,216,255,0.55)';
    for (const [tx, s] of [[-26, 4], [-36, 3]]) {
      ctx.beginPath(); ctx.moveTo(tx + s, 0); ctx.lineTo(tx, -s / 2); ctx.lineTo(tx - s, 0); ctx.lineTo(tx, s / 2); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#8FD8FF';
    ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(0, -9); ctx.lineTo(-20, 0); ctx.lineTo(0, 9); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#EAF6FF';
    ctx.beginPath(); ctx.moveTo(8, -11); ctx.lineTo(2, -4); ctx.lineTo(12, -4); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(8, 11); ctx.lineTo(2, 4); ctx.lineTo(12, 4); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#FFFFFF'; ctx.beginPath(); ctx.arc(4, 0, 3, 0, 7); ctx.fill();
    ctx.strokeStyle = '#EAF6FF'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(20, 0); ctx.lineTo(0, -9); ctx.lineTo(-20, 0); ctx.lineTo(0, 9); ctx.closePath(); ctx.stroke();
    ctx.restore();
  }
}

// HUD glyph for one skill (vector, §4.3) inside a 40x40 box at (x,y).
export function drawSkillGlyph(ctx, type, x, y, size, color, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x + size / 2, y + size / 2);
  const s = size / 40;
  ctx.scale(s, s);
  ctx.lineWidth = 2.5;
  if (type === 'rocket') {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(14, -12); ctx.lineTo(-12, 2); ctx.lineTo(-12, -14); ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.gold;
    ctx.beginPath(); ctx.moveTo(-12, -2); ctx.lineTo(-18, 8); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill();
  } else if (type === 'boost') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(4, -18); ctx.lineTo(-8, 2); ctx.lineTo(-1, 2); ctx.lineTo(-5, 18);
    ctx.lineTo(9, -2); ctx.lineTo(1, -2); ctx.closePath(); ctx.fill();
  } else if (type === 'big') {
    ctx.strokeStyle = color; ctx.fillStyle = color;
    ctx.fillRect(-7, -7, 14, 14);
    ctx.beginPath();
    ctx.moveTo(0, -18); ctx.lineTo(-4, -11); ctx.lineTo(4, -11); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 18); ctx.lineTo(-4, 11); ctx.lineTo(4, 11); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-18, 0); ctx.lineTo(-11, -4); ctx.lineTo(-11, 4); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(18, 0); ctx.lineTo(11, -4); ctx.lineTo(11, 4); ctx.closePath(); ctx.fill();
  } else if (type === 'ice') {
    ctx.strokeStyle = color; ctx.lineWidth = 3;
    for (let k = 0; k < 3; k++) {
      const a = k * Math.PI / 3;
      ctx.beginPath();
      ctx.moveTo(-Math.cos(a) * 14, -Math.sin(a) * 14);
      ctx.lineTo(Math.cos(a) * 14, Math.sin(a) * 14);
      ctx.stroke();
    }
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(0, 0, 3, 0, 7); ctx.fill();
  } else if (type === 'shield') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -16); ctx.lineTo(13, -10); ctx.lineTo(13, 2);
    ctx.quadraticCurveTo(13, 12, 0, 17);
    ctx.quadraticCurveTo(-13, 12, -13, 2);
    ctx.lineTo(-13, -10); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = C.ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(0, 11); ctx.stroke();
  }
  ctx.restore();
}
