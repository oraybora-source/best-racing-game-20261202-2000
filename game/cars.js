/* EMBERLINE GP — cars: physics, AI, autopilot, collisions, lap logic
 * (Stage 8, racing-test-v1).
 * One job: move the four cars. Handling numbers are GAME_DESIGN_BRIEF §8
 * (FALCON grip/accel, COMET top speed); AI base factors + rubber-band
 * ±6% are §8 too. Lap detection is checkpoint-ordered (3/lap) and the
 * finish line only counts a lap when all three checkpoints were hit.
 */
import { C, kmh } from './consts.js';

export const CAR_DEFS = {
  falcon: { name: 'FALCON GT', top: 520, accel: 340, brake: 720, turn: 3.4, img: 'falcon', w: 66, h: 46, sub: 'GRIP + ACCEL', stat: 0.9 },
  comet: { name: 'COMET S', top: 580, accel: 280, brake: 640, turn: 3.0, img: 'comet', w: 72, h: 44, sub: 'TOP SPEED • DRIFT', stat: 0.75 },
};

export const AI_DEFS = [
  { name: 'VEX', color: '#A02028', img: 'vex', factor: 0.98, lat: -24, w: 68, h: 46 },
  { name: 'INES', color: '#3460D6', img: 'ines', factor: 0.97, lat: 0, w: 66, h: 46 },
  { name: 'ROOK', color: '#FFD640', img: 'rook', factor: 0.95, lat: 24, w: 64, h: 48 },
]; // FIX-ROUND 3 Des 2026 (butir 6): INES 0.95->0.97, ROOK 0.92->0.95 —
// tetap dalam 92-98% GAME_DESIGN_BRIEF §8; VEX tetap 0.98. Tanpa
// menyentuh top speed / akselerasi / boost pemain.

export function mkCar(def, track, u, lateral) {
  const i = track.idxAtS(u);
  const t = track.tangentAt(i);
  return {
    name: def.name, color: def.color ?? C.ember, imgKey: def.img, def,
    u, lateral, baseFactor: def.factor ?? 1,
    x: track.centre[i].x - t.y * lateral, y: track.centre[i].y + t.x * lateral,
    angle: t.ang, speed: 0, steer: 0, slip: 0, roll: 0,
    idx: i, dist: 0, lap: 1, lapsDone: 0, cp: 0, prevR: 0, r: 0,
    finished: false, finishTime: null, braking: false, w: def.w, h: def.h,
    boostT: 0, boostEase: 0, // V2 boost: seconds left at x1.40 / ease-out
    // V3 skill fields (§16): inventory + status timers (race seconds).
    // skills.js owns the logic; cars.js only stores + ticks nothing here
    // (tickCarSkills runs from game.js). Safe defaults if absent.
    skills: [
      { type: null, acquiredT: 0, cooldownT: 0, activeT: 0, popT: 0, flashT: 0 },
      { type: null, acquiredT: 0, cooldownT: 0, activeT: 0, popT: 0, flashT: 0 },
    ],
    shieldT: 0, frozenT: 0, spinT: 0, spinImmuneT: 0,
    bigT: 0, bigPopT: 0, bigScale: 1,
    shieldSlot: -1, bigSlot: -1, boostSlot: -1,
    aiLastRocketT: -99, aiLastIceT: -99, aiLastAnyT: -99,
    aiThinkT: 0, aiLockT: 0, aiLockTarget: null,
  };
}

// V3: clear a car's skill state on a fresh grid (§3.1: inventory is
// emptied when a new race is built — no skill carries over).
export function resetSkillFields(car) {
  car.skills = [
    { type: null, acquiredT: 0, cooldownT: 0, activeT: 0, popT: 0, flashT: 0 },
    { type: null, acquiredT: 0, cooldownT: 0, activeT: 0, popT: 0, flashT: 0 },
  ];
  car.shieldT = 0; car.frozenT = 0; car.spinT = 0; car.spinImmuneT = 0;
  car.bigT = 0; car.bigPopT = 0; car.bigScale = 1;
  car.shieldSlot = -1; car.bigSlot = -1; car.boostSlot = -1;
  car.aiLastRocketT = -99; car.aiLastIceT = -99; car.aiLastAnyT = -99;
  car.aiThinkT = 0; car.aiLockT = 0; car.aiLockTarget = null;
}
// V3 §11: spin rate 600 deg/s (2 turns in 1.2 s), clockwise from above.
export const SPIN_RATE = 600 * Math.PI / 180;

export function placeOnTrack(track, car, sAbs, lateral, speed = 0) {
  const i = track.idxAtS(sAbs);
  const t = track.tangentAt(i);
  car.u = sAbs; car.idx = i;
  car.x = track.centre[i].x - t.y * lateral;
  car.y = track.centre[i].y + t.x * lateral;
  car.angle = t.ang; car.speed = speed; car.lateral = lateral;
  car.prevR = (sAbs - track.finishS + track.lapLength) % track.lapLength;
  car.r = car.prevR;
}

// Grid (FIX2, C11-01): staggered 2x2 — front row VEX/INES at FIN_S-30,
// back row ROOK + player at FIN_S-150, lateral +-40. The old grid
// (rows -30/-115, lateral +-28) left only 13 px between the rows and
// 8 px between the cars sideways, so all four cars converged onto one
// racing line in the first seconds and sat pinned at the collideCars
// floor (min gap 33-34 px in every 0.5 s bucket, 0-3 s — the Critic's
// c11-08/c11-17 evidence). The new grid gives 120 px between rows
// (38 px clear of the 72 px cars) and 80 px sideways (32 px clear of
// the 48 px width); the minimum slot-to-slot distance is 144 px.
// Player still starts P4, back row (GATE 7 decision).
export function resetGrid(track, player, ais) {
  placeOnTrack(track, ais[0], track.finishS - 30, -40, 0);
  placeOnTrack(track, ais[1], track.finishS - 30, 40, 0);
  placeOnTrack(track, ais[2], track.finishS - 150, -40, 0);
  placeOnTrack(track, player, track.finishS - 150, 40, 0);
  for (const c of [player, ...ais]) {
    c.lap = 1; c.lapsDone = 0; c.cp = 0; c.finished = false; c.finishTime = null;
    c.speed = 0; c.slip = 0; c.roll = 0;
    resetSkillFields(c); // V3 §3.1: fresh race, empty inventory
  }
  player.prevR = (player.u - track.finishS + track.lapLength) % track.lapLength;
}

// Finish-line parking slots (FIX2, C11-01): AI that finished during the
// finish sequence used to park exactly where they crossed the line —
// all at the same arc position, laterals only -24/0/+24 apart, so three
// AI finishing together parked as one merged blob (Critic c11-11:
// VEX/INES/ROOK within 34 px at the line). A finished AI now pulls into
// a staggered slot beside the line: lateral -44/0/+44 with a -40/+30
// arc stagger, so neighbouring slots are 83+ px apart and every slot
// stays on the road (lat <= 44 < trackWidth/2 = 80, V2: was 55). Slots are handed
// out in finish order; the caller owns the counter.
export const PARK_SLOTS = [
  { lat: -44, ds: -40 },
  { lat: 0, ds: 30 },
  { lat: 44, ds: -40 },
]; // slots handed out in finish order (see comment above)
export function parkFinishedCar(track, car, slot) {
  const f = track.finishPoint();
  const t = track.tangentAt(track.finishIndex);
  const nx = -t.y, ny = t.x;
  car.x = f.x + t.x * slot.ds + nx * slot.lat;
  car.y = f.y + t.y * slot.ds + ny * slot.lat;
  car.angle = t.ang;
  car.speed = 0;
}

// V2 boost (LEMBAR_ANGKA_V2 §4): +40% top speed for 3.0 s, then a
// 0.5 s linear ease-out 1.40 -> 1.00 so the speed never snaps down in
// one frame (728 -> 520 in a frame would feel like hitting a wall).
// The multiplier applies to `top` only — never a teleport — so a boost
// cannot skip a checkpoint or the finish line (max 13.5 px/frame vs
// 1050 px smallest checkpoint gap and the 400 px finish window).
export const BOOST_MULT = 1.40, BOOST_DURATION = 3.0, BOOST_EASE = 0.5;
export function boostMult(car) {
  if (car.boostT > 0) return BOOST_MULT;
  if (car.boostEase > 0) return 1 + 0.4 * (car.boostEase / BOOST_EASE);
  return 1;
}
export function tickBoost(car, dt) {
  if (car.boostT > 0) {
    car.boostT -= dt;
    if (car.boostT <= 0) { car.boostT = 0; car.boostEase = BOOST_EASE; }
  } else if (car.boostEase > 0) {
    car.boostEase = Math.max(0, car.boostEase - dt);
  }
}
export function effectiveTop(car) { return car.def.top * boostMult(car); }

// Pure-pursuit steering toward a look-ahead point on the centreline.
// `latOff` shifts the target point sideways (overtaking offset).
function steerTo(track, car, lookMul = 0.28, gain = 2.4, latOff = 0) {
  const look = 60 + car.speed * lookMul;
  const aheadIdx = track.idxAtS(track.sOf(car.idx) + look);
  const t = track.tangentAt(aheadIdx);
  const tx = track.centre[aheadIdx].x - t.y * latOff - car.x;
  const ty = track.centre[aheadIdx].y + t.x * latOff - car.y;
  const want = Math.atan2(ty, tx);
  let diff = want - car.angle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  return Math.max(-1, Math.min(1, diff * gain));
}

// Autopilot: brakes early for corners (target speed from curvature ahead),
// drifts on sharp turns, and steers around traffic (overtaking offset).
// `pace` scales the target speed (test hook). `others` = the other cars.
// Corner-speed model matches the AI's (260/px of curvature) so the
// driver is a fair stand-in for a skilled human, not a slow one.
export function autopilotDrive(track, car, dt, opts = {}, others = []) {
  const def = car.def;
  // V2: the autopilot also uses the boosted top — otherwise it would
  // brake back to the normal top the moment it picks up a box.
  const turnAhead = track.maxTurnAhead(car.idx, 20);
  const targetSpeed = Math.max(190, effectiveTop(car) - turnAhead * 260) * (opts.pace ?? 1);
  const drifting = opts.forceDrift || (turnAhead > 0.9 && car.speed > 260);
  car.dbgTarget = targetSpeed; car.dbgTurn = turnAhead; car.dbgDrift = drifting;
  // Overtake: if a car is 10–160 px ahead on (near) the centreline,
  // aim 42 px to its other side; ease the offset in/out.
  let wantOff = 0;
  const LAP = track.lapLength;
  for (const o of others) {
    if (o === car) continue;
    let d = (o.r ?? 0) - (car.r ?? 0);
    d = ((d % LAP) + LAP * 1.5) % LAP - LAP / 2;
    if (d > 10 && d < 160) {
      const t = track.tangentAt(o.idx);
      const lat = (o.x - track.centre[o.idx].x) * (-t.y) + (o.y - track.centre[o.idx].y) * t.x;
      if (Math.abs(lat) < 45) wantOff = lat >= 0 ? -42 : 42;
    }
  }
  car.overtakeOffset = (car.overtakeOffset ?? 0) + (wantOff - (car.overtakeOffset ?? 0)) * Math.min(1, dt * 4);
  car.steer = steerTo(track, car, opts.lookMul ?? 0.35, 2.4, car.overtakeOffset);
  return {
    throttle: car.speed < targetSpeed,
    brake: car.speed > targetSpeed + 10,
    drifting,
  };
}

// Rank by (lap, r) — live ranking, same order the POS board shows.
// Finished cars rank by finishTime first.
export function rankCars(cars) {
  return [...cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return (b.lap - a.lap) || ((b.r ?? 0) - (a.r ?? 0));
  });
}

// Shared step: move a car along its heading, clamp to the 160 px wall
// (V2: was 135 — the wall sits 80 px outside the 160 asphalt edge,
// same relationship as v1: 160 = 80 + 80).
function integrate(track, car, dt, fx) {
  car.x += Math.cos(car.angle) * car.speed * dt;
  car.y += Math.sin(car.angle) * car.speed * dt;
  const near = track.nearestIdx(car.x, car.y, car.idx);
  car.idx = near.i; car.dist = near.dist;
  if (near.dist > 160) { // invisible wall (C-15: no visual marker — noted)
    const nx = (car.x - track.centre[near.i].x) / near.dist;
    const ny = (car.y - track.centre[near.i].y) / near.dist;
    car.x = track.centre[near.i].x + nx * 160;
    car.y = track.centre[near.i].y + ny * 160;
    const ta = track.tangentAt(near.i).ang;
    const norm = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
    const want = Math.abs(norm(ta + Math.PI - car.angle)) < Math.abs(norm(ta - car.angle)) ? ta + Math.PI : ta;
    car.angle += norm(want - car.angle) * 0.6;
    if (Math.abs(car.speed) > 120 && car === fx._playerRef) {
      car.speed *= 0.85;
      fx.spawnSparks(car.x, car.y);
      fx.showScrape(fx.time);
      fx.shake = 0.25;
    } else if (Math.abs(car.speed) > 120) {
      car.speed *= 0.9;
    }
    return true;
  }
  return false;
}

// Player update. `input` = {throttle, brake, steer, drift} or null when the
// driver is the autopilot. `ev` receives lap/finish events.
export function updatePlayer(track, p, dt, input, fx, ev) {
  const def = p.def;
  tickBoost(p, dt); // V2: advance the boost timer (3.0 s + 0.5 s ease-out)
  // V3 §8/§11: frozen or spinning — no throttle/steer. Frozen decays
  // to 0 in ~0.3 s (§8.3); spinning rotates 600 deg/s with no control.
  // Boost timer keeps running (tickBoost above, §16).
  const locked = (p.frozenT > 0 || p.spinT > 0);
  if (locked) {
    input = { throttle: false, brake: false, drifting: false };
    p.steer = 0;
    if (p.frozenT > 0) p.speed *= Math.max(0, 1 - dt * 10);
    if (p.spinT > 0) p.angle += SPIN_RATE * dt;
  }
  const near = track.nearestIdx(p.x, p.y, p.idx);
  p.idx = near.i; p.dist = near.dist;
  const offTrack = p.dist > track.trackWidth / 2;
  // V2: boost multiplies the top speed (off-track penalty applies first).
  const top = (offTrack ? def.top * 0.55 : def.top) * boostMult(p);
  const accel = offTrack ? def.accel * 0.45 : def.accel;
  if (input.throttle) p.speed += accel * dt;
  if (input.brake) p.speed -= def.brake * dt;
  if (!input.throttle && !input.brake) p.speed -= Math.sign(p.speed) * Math.min(Math.abs(p.speed), 140 * dt);
  if (input.drifting) p.speed -= 40 * dt;
  p.speed = Math.max(-120, Math.min(top, p.speed));
  const spdF = Math.min(1, Math.abs(p.speed) / 150) * (1 - Math.abs(p.speed) / def.top * 0.35);
  p.angle += p.steer * def.turn * spdF * dt * (input.drifting ? 1.25 : 1) * (p.speed < 0 ? -1 : 1);
  const slipTarget = input.drifting ? p.steer * 0.45 : 0;
  p.slip += (slipTarget - p.slip) * Math.min(1, dt * 8);
  p.roll += ((input.drifting ? p.steer * 0.08 : p.steer * 0.06) - p.roll) * Math.min(1, dt * 6);
  fx._playerRef = p;
  integrate(track, p, dt, fx);
  p.braking = input.brake;
  // off-track feedback (V-05 + OFF TRACK! moment, cooldown in FX)
  if (offTrack) {
    fx._offTimer = (fx._offTimer ?? 0) + dt;
    if (Math.random() < dt * 22) fx.spawnDust(p.x, p.y, '#7AB87A', 1, 40);
    if (fx._offTimer > 0.5) fx.showOffTrack(fx.time);
  } else { fx._offTimer = 0; }
  // drift VFX: dust + skid at the rear wheels
  if (input.drifting && Math.abs(p.speed) > 120) {
    const bx = p.x - Math.cos(p.angle) * 20, by = p.y - Math.sin(p.angle) * 20;
    fx.spawnDust(bx, by, C.dust, 2, 26);
    fx.addSkid(bx, by, bx, by);
  }
  // exhaust puffs while accelerating (V-01, throttle-driven)
  if (input.throttle && p.speed > 60 && Math.random() < dt * 12) {
    const bx = p.x - Math.cos(p.angle) * 26, by = p.y - Math.sin(p.angle) * 26;
    fx.spawnSmoke(bx, by, -Math.cos(p.angle) * 30, -Math.sin(p.angle) * 30);
  }
  // progress + lap logic
  const r = (track.sOf(track.nearestIdx(p.x, p.y, p.idx).i) - track.finishS + track.lapLength) % track.lapLength;
  const prevR = p.prevR;
  if (prevR > track.lapLength - 400 && r < 400) { // wrapped past the finish line
    p.lap++; // ranking lap: every crossing counts (incl. the start one)
    ev.onCrossFinish(p, r);
    p.cp = 0;
  }
  for (let k = p.cp; k < track.cpRel.length; k++) {
    if (prevR < track.cpRel[k] && r >= track.cpRel[k]) p.cp = k + 1;
  }
  p.prevR = r;
  p.r = r;
}

// AI update. `opts`: {aiFactor, shadow} — shadow forces one AI to hold a
// fixed arc gap behind the player (photo-finish test hook only).
export function updateAI(track, car, dt, player, opts = {}) {
  const def = car.def;
  tickBoost(car, dt); // V2: AI boost ticks exactly like the player's
  // V3 §8/§11: frozen or spinning AI — no steering/throttle (same
  // lock as the player). Frozen decays fast; spinning rotates.
  const locked = (car.frozenT > 0 || car.spinT > 0);
  if (locked) {
    if (car.frozenT > 0) car.speed *= Math.max(0, 1 - dt * 10);
    if (car.spinT > 0) car.angle += SPIN_RATE * dt;
    car.steer = 0;
  }
  if (opts.shadow && !locked) {
    // TEST ONLY (photo finish): hold a fixed arc gap behind the player
    // on total progress (lap*LAP + r), so the two finish ~gap/speed
    // apart. Steers normally; only the target speed is gap-driven.
    const gap = opts.shadowGap ?? 150;
    const progP = (player.lap - 1) * track.lapLength + (player.r ?? 0);
    const progA = (car.lap - 1) * track.lapLength + (car.r ?? 0);
    const actualGap = progP - progA;
    car.steer = steerTo(track, car, 0.25, 2.2);
    const targetSpeed = Math.max(120, Math.min(def.top, player.speed + (actualGap - gap) * 0.6));
    if (car.speed < targetSpeed) car.speed += 300 * dt;
    else car.speed -= 500 * dt;
  } else if (!locked) {
    car.steer = steerTo(track, car, 0.25, 2.2);
    const turnAhead = track.maxTurnAhead(car.idx, 12);
    // V2: AI target also uses the boosted top (AI may take boxes, same
    // rules as the player — brief V2 §3.3).
    let target = def.top * car.baseFactor * (opts.aiFactor ?? 1) * boostMult(car) - turnAhead * 260;
    if (!isFinite(target)) target = def.top * 0.9; // never trust a NaN target
    const gap = (player.r ?? 0) - (car.r ?? 0); // rubber-band ±9%
    // FIX-ROUND 3 Des 2026 (butir 6): 6% -> 9% HANYA saat tertinggal
    // (>400 px di belakang pemain). Pemimpin yang jauh tetap -6%
    // (menyimpang dari brief §8 — keputusan desain eksplisit per
    // perintah fix-round; mengecilkan spread finis Ember tanpa
    // memperlambat pemain).
    if (gap > 400) target *= 1.09; else if (gap < -400) target *= 0.94;
    target = Math.max(160, Math.min(effectiveTop(car), target));
    car.dbgTarget = target; car.dbgTurn = turnAhead;
    if (car.speed < target) car.speed += 300 * dt;
    else car.speed -= 500 * dt;
  }
  car.speed = Math.max(-120, Math.min(effectiveTop(car), car.speed));
  const spdF = Math.min(1, Math.abs(car.speed) / 150);
  car.angle += car.steer * 3.0 * spdF * dt;
  // glue AI near its racing line (prototype simplification, kept)
  integrate(track, car, dt, { spawnSparks() {}, showScrape() {}, time: 0 });
  const t = track.tangentAt(car.idx);
  const wantX = track.centre[car.idx].x - t.y * car.lateral;
  const wantY = track.centre[car.idx].y + t.x * car.lateral;
  if (car.spinT <= 0) { // V3: a spinning car stays where it spins
    car.x += (wantX - car.x) * Math.min(1, dt * 2.5);
    car.y += (wantY - car.y) * Math.min(1, dt * 2.5);
  }
  const prevR = car.prevR ?? 0;
  car.r = (track.sOf(car.idx) - track.finishS + track.lapLength) % track.lapLength;
  // Two lap counts: `lap` ranks the car (every line crossing counts,
  // including the start one — otherwise a car that has not crossed yet
  // outranks one that has, since r is measured from the line);
  // `lapsDone` is the checkpoint-gated race count (the start crossing
  // has cp=0 and must NOT count toward the race (per-track laps).
  if (prevR > track.lapLength - 400 && car.r < 400) {
    car.lap++;
    if ((car.cp ?? 0) >= track.cpRel.length) car.lapsDone++;
    car.cp = 0;
  }
  for (let k = car.cp ?? 0; k < track.cpRel.length; k++) {
    if (prevR < track.cpRel[k] && car.r >= track.cpRel[k]) car.cp = k + 1;
  }
  // NOTE: lapsDone>=totalLaps finish recording is owned by game.js (finishTime
  // needs the race clock); updateAI only counts laps.
  car.prevR = car.r;
}

// Car–car contact (C-19): soft push apart + ~10% speed loss + dust.
// `minDist` is the separation floor: 34 px in normal racing (the old
// value — cars may touch but not merge), 80 px for the first 4 s of the
// race and 60 px during the finish sequence (FIX2, C11-01), where 34 px
// let cars sit visually overlapped (sprites are 64-72 px long; a 60 px
// centre gap still overlaps nose-to-tail, and a single pass pinned the
// measured gap at 58-59 under a 60 floor — hence the two-pass resolve
// below). The larger floors are start/finish-only separation forces,
// not a physics change: after raceTime 4 s the floor is back to 34.
export function collideCars(cars, fx, minDist = 34) {
  // Two passes (FIX2, C11-01): a single pass leaves earlier pairs
  // re-violated when a later pair pushes a shared car — the measured
  // start gap pinned at 58-59 px under a 60 floor. The second pass is a
  // pure position correction (no extra speed cut / dust) and converges
  // the cluster to the floor. The speed cut and dust fire on pass 0
  // only, so the per-frame contact cost is unchanged.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        const a = cars[i], b = cars[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        // V3 §7.3: a pair involving a BIG car uses the 52 px floor
        // (≈34 x 1.5) instead of 34 — the big sprite is 96-108 px long.
        const min = Math.max(minDist, (a.bigScale > 1 || b.bigScale > 1) ? 52 : minDist);
        if (d > 0.01 && d < min) {
          const nx = dx / d, ny = dy / d, push = (min - d) / 2;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
          if (pass === 0) {
            // V3 §7.3: the BIG car loses NO speed on a big contact —
            // the victim pays via the spin (checkBigContacts).
            if (a.bigScale > 1 && b.bigScale <= 1) b.speed *= 0.95;
            else if (b.bigScale > 1 && a.bigScale <= 1) a.speed *= 0.95;
            else { a.speed *= 0.95; b.speed *= 0.95; }
            if (Math.random() < 0.3) fx.spawnDust((a.x + b.x) / 2, (a.y + b.y) / 2, C.dust, 2, 20);
          }
        }
      }
    }
  }
}

// Draw one car: shadow (SE 4 px), sprite by steer, brake glow r=6 (D-12),
// gold rim on the west edge (CAMERA_LIGHTING §2d.1).
export function drawCar(ctx, sprites, car) {
  const key = car.imgKey;
  const imgKey = key === 'falcon' || key === 'comet'
    ? (car.steer > 0.25 ? `${key}_right` : car.steer < -0.25 ? `${key}_left` : `${key}_straight`)
    : `${key}_straight`;
  const img = sprites[imgKey];
  // V3 §7.2: a BIG car draws its sprite 1.5x (uniform scale).
  const sc = car.bigScale || 1;
  const w = car.w * sc, h = car.h * sc;
  // Fix-round (Kevin): the PLAYER's shadow is gold-tinted and bigger
  // (w/2+12, gold 0.40) than every other car's plain dark shadow, so
  // the player still reads after the gold ring was removed.
  if (car.isPlayer) {
    ctx.save();
    ctx.translate(car.x + 4, car.y + 4);
    ctx.rotate(car.angle + (car.slip || 0));
    ctx.fillStyle = 'rgba(255,196,66,0.40)';
    ctx.beginPath(); ctx.ellipse(0, 0, w / 2 + 12, h / 2 + 10, 0, 0, 7); ctx.fill();
    ctx.restore();
  }
  ctx.save();
  ctx.translate(car.x + 4, car.y + 4); // shadow, SE offset
  ctx.rotate(car.angle + (car.slip || 0));
  ctx.fillStyle = 'rgba(20,21,26,0.25)';
  ctx.beginPath(); ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, 7); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.angle + (car.slip || 0) + (car.roll || 0) * 0.4);
  if (img) ctx.drawImage(img, -w / 2, -h / 2, w, h);
  // gold rim, west edge (sun from the west)
  ctx.strokeStyle = 'rgba(255,196,66,0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-w / 2 + 3, -h / 2 + 6); ctx.lineTo(-w / 2 + 3, h / 2 - 6); ctx.stroke();
  ctx.restore();
  if (car.braking) { // brake glow r=6 + halo (D-12: was r=4)
    ctx.save();
    ctx.translate(car.x, car.y); ctx.rotate(car.angle);
    ctx.fillStyle = 'rgba(214,48,49,0.25)';
    ctx.beginPath(); ctx.arc(-20, -9, 12, 0, 7); ctx.arc(-20, 9, 12, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(214,48,49,0.9)';
    ctx.beginPath(); ctx.arc(-20, -9, 6, 0, 7); ctx.arc(-20, 9, 6, 0, 7); ctx.fill();
    ctx.restore();
  }
}
