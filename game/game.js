/* EMBERLINE GP — final game. Vanilla JS + Canvas 2D, 0 deps, 0 network.
 * States: menu → countdown → racing ⇄ paused → resume → finishing → finished.
 * Test hooks (URL params / window.__EMBER_TEST): scene, place, car, track,
 * autopilot, drift, speed, lap, timescale, shot, fixedCam, aiFactor, pace,
 * idleUntil, shadow, skill, skillbox, aiSkills. State: window.__EMBER.
 */
import { W, H, C, FONT, LAYOUT, fmtTime, kmh } from './consts.js';
import { Track } from './track.js';
import { FX, PRIO } from './fx.js';
import { BoostBoxes } from './boost.js';
import {
  SKILL_DEFS, SKILL_FLAGS, rollSkill, giveSkill, useSkill, ensureSkills,
  tickCarSkills, updateSkills, checkBigContacts, aiThink,
  drawSkillUnder, drawSkillOver,
} from './skills.js';
import {
  CAR_DEFS, AI_DEFS, mkCar, placeOnTrack, resetGrid, autopilotDrive,
  rankCars, updatePlayer, updateAI, collideCars, drawCar, boostMult,
  PARK_SLOTS, parkFinishedCar,
} from './cars.js';
import { panel, drawHUD, drawMinimap, drawStartLights, drawMenu, drawPause, drawResults, menuCards } from './hud.js';

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const Q = new URLSearchParams(location.search);
const PARAMS = {
  scene: Q.get('scene') || 'menu',
  place: Q.get('place') || 'start',
  car: Q.get('car') || 'falcon',
  track: Q.get('track') || 'ember',
  autopilot: Q.get('autopilot') === '1',
  drift: Q.get('drift') === '1',
  speed: Q.has('speed') ? parseFloat(Q.get('speed')) : null,
  lap: Math.max(1, parseInt(Q.get('lap') || '1', 10) || 1), // clamped to totalLaps in buildRace
  timescale: Math.max(0.5, Math.min(6, parseFloat(Q.get('timescale') || '1'))),
  shot: Q.get('shot') === '1',
  fixedCam: Q.get('fixedCam') === '1',
  aiFactor: Q.has('aiFactor') ? parseFloat(Q.get('aiFactor')) : 1,
  pace: Q.has('pace') ? parseFloat(Q.get('pace')) : 1,
  idleUntil: Q.has('idleUntil') ? parseFloat(Q.get('idleUntil')) : 0,
  shadow: Q.get('shadow') === '1',
  skill: Q.get('skill') || null, // V3 §16 staging hook
  skillbox: Q.get('skillbox') || null, // V3 §16 staging hook
  aiSkills: Q.get('aiSkills') !== '0', // V3 §12.5 fallback flag
};
// Laps per track (D-REV-05): Comet Ridge 5 laps, Ember Circuit 3 laps.
// Lap count is a per-track constant (normal in racing games); nothing
// else depends on it except the display/finish checks that read
// state.totalLaps. Physics, track geometry and all other constants
// are untouched.
export const TOTAL_LAPS = { ember: 3, comet: 5 };
// Shot/place staging modes (Q-03): a race that starts from a placed
// shot (place≠start) is staging, not a race — no rank moments fire there.
const SHOT_RACE = (PARAMS.scene === 'race' || PARAMS.shot) && PARAMS.place !== 'start';
window.__EMBER_TEST = {
  autopilot: PARAMS.autopilot, pace: PARAMS.pace, idleUntil: PARAMS.idleUntil,
  aiFactor: PARAMS.aiFactor, shadow: PARAMS.shadow, forceBrake: false,
};

// ---------- assets ----------
const SPRITES = {};
function loadImg(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('failed to load ' + src));
    im.src = src;
  });
}
const ASSET_LIST = [
  ['trackEmber', 'assets/track_ember.png'],
  ['trackComet', 'assets/track_comet.png'],
  ['falcon_straight', 'assets/falcon_straight.png'],
  ['falcon_left', 'assets/falcon_left.png'],
  ['falcon_right', 'assets/falcon_right.png'],
  ['comet_straight', 'assets/comet_straight.png'],
  ['comet_left', 'assets/comet_left.png'],
  ['comet_right', 'assets/comet_right.png'],
  ['comet_alt_straight', 'assets/comet_alt_straight.png'],
  ['vex_straight', 'assets/vex_straight.png'],
  ['ines_straight', 'assets/ines_straight.png'],
  ['rook_straight', 'assets/rook_straight.png'],
  ['flagSheet', 'assets/flag_wave_sheet.png'],
  ['boostBox', 'assets/boost_box.png'], // V2: boost cube sprite (raster)
  // V3 §2.3: one coloured skill-box sprite per content (88x88, same
  // pipeline as boost_box.png; boost reuses boost_box.png byte-identical).
  ['skillBox_rocket', 'assets/skillbox_rocket.png'],
  ['skillBox_boost', 'assets/skillbox_boost.png'],
  ['skillBox_big', 'assets/skillbox_big.png'],
  ['skillBox_ice', 'assets/skillbox_ice.png'],
  ['skillBox_shield', 'assets/skillbox_shield.png'],
  ['iconFlag', 'assets/hud_icon_flag.png'],
  ['iconSpeed', 'assets/hud_icon_speed.png'],
  ['iconPos', 'assets/hud_icon_pos.png'],
  ['iconTime', 'assets/hud_icon_time.png'],
];

// ---------- state ----------
const fx = new FX();
const state = {
  mode: 'loading', // menu | countdown | racing | paused | resume | finishing | finished
  time: 0, raceTime: 0, countdownT: 0, resumeT: 0,
  lap: 1, lapStart: 0, lapTimes: [], bestLap: null, totalLaps: TOTAL_LAPS[PARAMS.track],
  carKey: PARAMS.car, trackKey: PARAMS.track,
  track: null, player: null, ais: [], boostBoxes: null, // V2 boost cubes
  skillsSys: { rockets: [], bolts: [], zones: [] }, // V3 live skill objects
  finishGlow: 0, zoom: 1, zoomTarget: 1,
  cam: { x: 870, y: 300 }, // camera centre (world)
  lastPos: 4, posBlink: 0,
  finishPos: null, totalTime: null, photoFinish: false, finishGap: null,
  finishSeqT: 0, finishStage: 0, // 0 measuring, 1 photo moment, 2 finish moment, 3 panel
  finishClock: 0, parkNext: 0, // FIX2 C11-01: next finish-line parking slot
  raceHover: false, resultsAt: 0, resultsRows: null,
  hadCheckpoint: false, // any checkpoint hit since race start (C-18)
};
const keys = {};
let lastTs = 0, frames = 0, fpsT = 0, fps = 0;

function allCars() { return [state.player, ...state.ais]; }

// V3: the context every skill use needs (ranked cars, track, clock,
// live projectile/zone arrays). Built fresh per call — cheap.
function skillCtx() {
  return {
    cars: allCars(), ranked: rankCars(allCars()), track: state.track,
    raceTime: state.raceTime, sys: state.skillsSys, player: state.player,
  };
}

// V3 §10.3: AI and the autopilot use a BOOST item immediately at
// pickup (v2 parity — the measured boost numbers stay valid). A human
// player keeps the item and presses Q/E. Other skills are held by
// everyone until used (AI via aiThink, human via Q/E).
function onSkillPickup(box, car, content, slotIdx) {
  if (content === 'boost' && (!car.isPlayer || window.__EMBER_TEST.autopilot)) {
    useSkill(car, slotIdx, skillCtx(), fx);
  } else if (car.isPlayer) {
    const key = slotIdx === 0 ? 'Q' : 'E';
    fx.showToast(`${SKILL_DEFS[content].name} READY — PRESS ${key}`, 1.5, 'boost');
  }
}

function buildRace() {
  state.track = new Track(state.trackKey);
  state.totalLaps = TOTAL_LAPS[state.trackKey];
  // V3: skill boxes (same positions/respawn as V2 boost cubes).
  // ?skillbox=<type> forces both boxes' content (staging/QA, §16).
  const forceContent = PARAMS.skillbox && SKILL_DEFS[PARAMS.skillbox] ? PARAMS.skillbox : null;
  state.boostBoxes = new BoostBoxes(state.track, state.trackKey, { forceContent });
  state.skillsSys = { rockets: [], bolts: [], zones: [] }; // fresh race
  SKILL_FLAGS.AI_USE_SKILLS = PARAMS.aiSkills; // §12.5 fallback flag
  const def = CAR_DEFS[state.carKey];
  state.player = mkCar({ ...def, color: state.carKey === 'falcon' ? C.ember : C.teal }, state.track, 0, 0);
  state.player.isPlayer = true;
  state.player.name = 'YOU';
  // AI drive the player's car class (GAME_DESIGN_BRIEF §8: AI base speed
  // is 92–98% of the PLAYER car's top speed) with their own factor.
  state.ais = AI_DEFS.map(d => mkCar(
    { ...d, top: def.top, accel: def.accel, brake: def.brake, turn: def.turn },
    state.track, 0, d.lat));
  resetGrid(state.track, state.player, state.ais);
  // V3 §16 staging hook: ?skill=<type> gives the player that skill
  // in slot 1 at race start (QA/screenshot staging only). AFTER
  // resetGrid — the grid reset clears skill state (§3.1), so granting
  // before it would be wiped (found by v3-verify round 1).
  if (PARAMS.skill) {
    const t = PARAMS.skill === 'random' ? rollSkill() : PARAMS.skill;
    if (SKILL_DEFS[t]) giveSkill(state.player, t, 0, fx);
  }
  // TEST ONLY (photo finish): the shadow car starts 150 px behind the
  // player on the grid so the gap-keeper never has to go backwards.
  if (window.__EMBER_TEST.shadow) {
    placeOnTrack(state.track, state.ais[0], state.player.u - 150, -28, 0);
  }
  state.lap = Math.min(PARAMS.lap, state.totalLaps); state.lapTimes = []; state.bestLap = null;
  state.raceTime = 0; state.lapStart = 0;
  state.finishPos = null; state.totalTime = null;
  state.photoFinish = false; state.finishGap = null; state.finishStage = 0;
  state.parkNext = 0;
  state.lastPos = 4; state.hadCheckpoint = false;
  fx.particles = []; fx.skid = []; fx.confetti = [];
  fx.moment = null; fx.queued = null; fx.toast = null;
  fx.lastOvertake = -99; fx.lastOffTrack = -99; fx.lastScrape = -99;
  state.player.prevR = (state.player.u - state.track.finishS + state.track.lapLength) % state.track.lapLength;
}

function startCountdown() {
  buildRace();
  state.mode = 'countdown'; state.countdownT = 0;
  state.zoomTarget = 1.12;
}
function toMenu() {
  buildRace(); // grid scene for the selected car/track
  state.mode = 'menu';
  state.zoomTarget = 1;
}
function placeForShot() {
  const P = PARAMS.place;
  const frac = { start: 0, straight: 0.08, corner: 0.26, finish: null, pinch: 0.70, grass: 0.45 }[P] ?? 0;
  const T = state.track;
  if (P === 'finish') placeOnTrack(T, state.player, T.finishS - 170, 0, PARAMS.speed ?? 260);
  else if (P === 'grass') placeOnTrack(T, state.player, frac * T.lapLength, 105, PARAMS.speed ?? 120);
  else placeOnTrack(T, state.player, T.finishS + frac * T.lapLength, 0, PARAMS.speed ?? (P === 'start' ? 0 : 300));
  placeOnTrack(T, state.ais[0], state.player.u + 260, -24, 300);
  placeOnTrack(T, state.ais[1], state.player.u + 120, 24, 280);
  placeOnTrack(T, state.ais[2], state.player.u - 160, 0, 300);
  for (const c of allCars()) { c.lap = state.lap; c.lapsDone = Math.max(0, state.lap - 1); c.cp = 3; }
  state.hadCheckpoint = true;
}

// ---------- lap / finish events (called from cars.js) ----------
function onCrossFinish(car, r) {
  const T = state.track;
  if (car !== state.player) {
    // AI crossing: record its final-lap finish time for the results table.
    if (car.lapsDone >= state.totalLaps && !car.finished) {
      car.finished = true;
      car.finishTime = state.raceTime;
      fx.note('ai-finish', `${car.name} P? ${fmtTime(car.finishTime)}`);
    }
    return;
  }
  // Player crossing the finish line.
  if (car.cp >= T.cpRel.length) {
    const lapTime = state.raceTime - state.lapStart;
    state.lapTimes.push(lapTime);
    if (!state.bestLap || lapTime < state.bestLap) state.bestLap = lapTime;
    state.lapStart = state.raceTime;
    if (state.lap >= state.totalLaps) {
      beginFinish();
    } else {
      state.lap++;
      // NOTE: car.lap (ranking lap) is NOT touched here — it counts
      // every line crossing including the start one; state.lap is the
      // checkpoint-gated display lap (1/N, 2/N, …, N/N).
      if (state.lap === state.totalLaps) {
        fx.showMoment('FINAL LAP!', C.gold, 72, 1.2, PRIO.FINAL_LAP);
        state.finishGlow = 1.0;
        const f = T.finishPoint(), t = T.tangentAt(T.finishIndex);
        fx.spawnFinishSparkle(f.x, f.y, t.ang);
      } else {
        fx.showMoment(`LAP ${state.lap}/${state.totalLaps}`, C.paper, 64, 1.2, PRIO.LAP);
      }
    }
  } else {
    // C-18: only a REAL shortcut counts — never at the start, never
    // before any checkpoint, never in the first 5 s of a lap.
    const lapTime = state.raceTime - state.lapStart;
    const progress = r / T.lapLength;
    if (lapTime > 5 && (state.hadCheckpoint || progress > 0.25)) {
      fx.showToast('CHECKPOINT MISSED — LAP NOT COUNTED', 2.5, 'warn');
      fx.note('checkpoint-missed', `lapTime ${lapTime.toFixed(1)} progress ${progress.toFixed(2)}`);
    } else {
      fx.note('checkpoint-missed-suppressed', `lapTime ${lapTime.toFixed(1)} progress ${progress.toFixed(2)}`);
    }
  }
}

function beginFinish() {
  state.mode = 'finishing';
  state.finishSeqT = 0; state.finishStage = 0;
  state.totalTime = state.raceTime;
  state.finishClock = state.raceTime; // keeps running during the sequence
  state.player.finished = true;
  state.player.finishTime = state.raceTime;
  // position now: finished cars by time, the rest by progress
  const rank = rankCars(allCars());
  state.finishPos = rank.indexOf(state.player) + 1;
  fx.note('player-finish', `P${state.finishPos} ${fmtTime(state.totalTime)}`);
  // photo finish: nearest rival finish time within ±0.5 s (MOMENT_SPECS §1b)
  const rivals = state.ais.filter(a => a.finished && a.finishTime != null);
  for (const a of rivals) {
    const gap = Math.abs(a.finishTime - state.totalTime);
    if (state.finishGap == null || gap < state.finishGap) state.finishGap = gap;
  }
  if (state.finishGap != null && state.finishGap < 0.5) {
    state.photoFinish = true;
    fx.note('photo-finish', `gap ${state.finishGap.toFixed(2)}s`);
  }
}

function finishSequence(dt) {
  // Keep the world alive while the finish moments play: AI keep racing
  // at their own pace (NOT shadow mode — the shadow would slow down
  // with the coasting player and never reach the line). The race clock
  // is frozen at the player's finish, so AI times use finishClock.
  state.finishSeqT += dt;
  state.finishClock += dt;
  const T = window.__EMBER_TEST;
  // V2: AI still racing toward the line can take boost boxes here too.
  if (state.boostBoxes) state.boostBoxes.update(dt, state.ais, fx, onSkillPickup, undefined, state.finishClock);
  for (const a of state.ais) {
    if (!a.finished) {
      tickCarSkills(a, dt); // V3: skill timers keep running in the sequence
      updateAI(state.track, a, dt, state.player, { aiFactor: T.aiFactor });
      if (a.lapsDone >= state.totalLaps && !a.finished) {
        a.finished = true; a.finishTime = state.finishClock;
        // FIX2 C11-01: a finished AI pulls into a staggered parking
        // slot at the line instead of stopping where it crossed (the
        // old behaviour parked every finisher at the same arc position,
        // 24 px laterals apart — one merged blob on the results screen).
        parkFinishedCar(state.track, a, PARK_SLOTS[state.parkNext++ % PARK_SLOTS.length]);
        fx.note('ai-finish', `${a.name} ${fmtTime(a.finishTime)}`);
        const gap = Math.abs(a.finishTime - state.totalTime);
        if (state.finishGap == null || gap < state.finishGap) state.finishGap = gap;
        if (gap < 0.5 && !state.photoFinish && state.finishStage === 0) {
          state.photoFinish = true;
          fx.note('photo-finish', `gap ${gap.toFixed(2)}s`);
        }
      }
    } else {
      // Q-05: a finished AI parks where it crossed the line — no more
      // straight-line coasting into the car ahead (the old coast bunched
      // the AI bumper-to-bumper at the line on the results screen).
      a.speed = 0;
    }
  }
  // Q-05 + FIX2 C11-01: keep the AI separated while the finish sequence
  // plays — the 60 px floor (not the racing 34) so parked finishers
  // cannot sit visually overlapped at the line.
  collideCars(allCars(), fx, 60);
  updateSkills(state.skillsSys, dt, state.ais, state.track, fx, state.finishClock);
  // player: brake hard (600/s — stops in ~130 px from ~400 px/s, still
  // on the finish straight) and ease the heading onto the centreline
  // tangent, so the winner parks ON the road instead of coasting
  // straight off into the sand past the corner (Comet).
  const p = state.player;
  p.speed = Math.max(0, p.speed - 600 * dt);
  const near = state.track.nearestIdx(p.x, p.y, p.idx);
  p.idx = near.i; p.dist = near.dist;
  const ta = state.track.tangentAt(near.i).ang;
  let diff = ta - p.angle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  p.angle += diff * Math.min(1, dt * 3);
  p.x += Math.cos(p.angle) * p.speed * dt;
  p.y += Math.sin(p.angle) * p.speed * dt;
  // Stage 0: measure (1.2 s window for a trailing rival to finish).
  if (state.finishStage === 0 && state.finishSeqT >= 1.2) {
    state.finishStage = 1;
    if (state.photoFinish) {
      fx.showMoment('PHOTO FINISH!', C.gold, 72, 2.0, PRIO.PHOTO);
      const f = state.track.finishPoint(), t = state.track.tangentAt(state.track.finishIndex);
      fx.spawnFinishSparkle(f.x, f.y, t.ang);
    }
  }
  // Stage 1: photo moment (2.0 s) or straight to the finish moment.
  if (state.finishStage === 1) {
    const need = state.photoFinish ? 2.0 : 0;
    if (!state.photoFinish || (fx.moment == null && state.finishSeqT >= 1.2 + need)) {
      state.finishStage = 2;
      if (state.finishPos === 1) {
        fx.showMoment('YOU WIN!', C.gold, 84, 1.2, PRIO.FINISH);
        fx.spawnConfetti(120);
      } else {
        fx.showMoment(`FINISH — P${state.finishPos}`, C.paper, 64, 1.2, PRIO.FINISH);
        fx.spawnConfetti(state.finishPos <= 3 ? 60 : 0);
      }
    }
  }
  // Stage 2: finish moment (1.2 s) → results panel.
  if (state.finishStage === 2 && fx.moment == null) {
    state.finishStage = 3;
    state.mode = 'finished';
    state.resultsAt = state.time;
    fx.note('results', `P${state.finishPos}`);
  }
}

// ---------- input ----------
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'Enter' && state.mode === 'menu') startCountdown();
  else if (e.code === 'Enter' && state.mode === 'finished') startCountdown();
  else if (e.code === 'Enter' && state.mode === 'paused') resumeRace();
  else if ((e.code === 'Escape' || e.code === 'KeyP') && state.mode === 'racing') { state.mode = 'paused'; fx.note('pause', null); }
  else if ((e.code === 'Escape' || e.code === 'KeyP') && state.mode === 'paused') resumeRace();
  else if (e.code === 'KeyR' && (state.mode === 'racing' || state.mode === 'paused' || state.mode === 'finished' || state.mode === 'finishing')) startCountdown();
  // V3 §5.1: Q = skill slot 1, E = skill slot 2 (racing only).
  else if ((e.code === 'KeyQ' || e.code === 'KeyE') && state.mode === 'racing') {
    useSkill(state.player, e.code === 'KeyQ' ? 0 : 1, skillCtx(), fx);
  }
  else if (state.mode === 'menu') {
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'KeyA' || e.code === 'KeyD') {
      state.carKey = state.carKey === 'falcon' ? 'comet' : 'falcon';
      buildRace();
    } else if (e.code === 'ArrowUp' || e.code === 'ArrowDown' || e.code === 'KeyW' || e.code === 'KeyS') {
      state.trackKey = state.trackKey === 'ember' ? 'comet' : 'ember';
      buildRace();
    }
  }
});
addEventListener('keyup', e => { keys[e.code] = false; });
cv.addEventListener('click', e => {
  const r = cv.getBoundingClientRect();
  const x = (e.clientX - r.left) * (W / r.width), y = (e.clientY - r.top) * (H / r.height);
  if (state.mode === 'menu') {
    const { cards, race } = menuCards({ car: state.carKey, track: state.trackKey });
    for (const c of cards) {
      if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
        if (c.kind === 'car') state.carKey = c.id; else state.trackKey = c.id;
        buildRace();
        return;
      }
    }
    if (x >= race.x && x <= race.x + race.w && y >= race.y && y <= race.y + race.h) startCountdown();
  } else if (state.mode === 'paused') {
    const btns = drawPause._btns || [];
    for (const b of btns) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        if (b.id === 'resume') resumeRace();
        else if (b.id === 'restart') startCountdown();
        else toMenu();
        return;
      }
    }
  } else if (state.mode === 'finished') {
    const btns = drawResults._btns || [];
    for (const b of btns) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) {
        if (b.id === 'again') startCountdown(); else toMenu();
        return;
      }
    }
  }
});
cv.addEventListener('mousemove', e => {
  const r = cv.getBoundingClientRect();
  const x = (e.clientX - r.left) * (W / r.width), y = (e.clientY - r.top) * (H / r.height);
  state.raceHover = false;
  if (state.mode === 'menu') {
    const { race } = menuCards({ car: state.carKey, track: state.trackKey });
    state.raceHover = x >= race.x && x <= race.x + race.w && y >= race.y && y <= race.y + race.h;
  }
});
const keyDown = (...codes) => codes.some(c => keys[c]);

function resumeRace() { // C-12: mini-countdown 1.2 s, never an instant resume
  state.mode = 'resume'; state.resumeT = 0;
  fx.note('resume', 'mini-countdown 1.2s');
}

// ---------- camera ----------
function updateCamera(dt, target, zoomT) {
  const T = state.track;
  const k = 1 - Math.exp(-8 * dt); // lerp 8/s (CAMERA_LIGHTING §1a)
  state.cam.x += (target.x - state.cam.x) * k;
  state.cam.y += (target.y - state.cam.y) * k;
  state.cam.x = Math.max(640, Math.min(T.world.w - 640, state.cam.x));
  state.cam.y = Math.max(360, Math.min(T.world.h - 360, state.cam.y));
  state.zoom += (zoomT - state.zoom) * Math.min(1, dt * 4);
}

function gridCentre() {
  const T = state.track;
  const f = T.finishPoint(), t = T.tangentAt(T.finishIndex);
  return { x: f.x - t.x * 90, y: f.y - t.y * 90 }; // midway between the two grid rows (-30 / -150)
}

// Fix-round (Kevin): the PIT LANE sign is baked into track_ember.png
// with 3 EMPTY numbered bays and no pit to be seen. No pit mechanic
// exists, so instead of regenerating the whole PNG this draws a real
// pit building IN CODE under the sign (Ember only, world coords): a
// concrete apron + 3 garage bays, each with a car, tyre stack and crew,
// aligned under the sign's 1/2/3 boxes. Decorative only — cars still
// cannot enter — but the pit now looks like a pit, not empty boxes.
function drawPit(ctx) {
  if (state.trackKey !== 'ember') return;
  const cols = [C.teal, C.ember, C.paper];
  ctx.save();
  ctx.fillStyle = '#7A7E85'; ctx.fillRect(1072, 598, 246, 88);
  ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.strokeRect(1072, 598, 246, 88);
  ctx.fillStyle = C.ink; ctx.fillRect(1072, 598, 246, 12);
  ctx.fillStyle = C.gold; ctx.fillRect(1072, 608, 246, 3);
  for (let k = 0; k < 3; k++) {
    const bx = 1078 + k * 81;
    ctx.fillStyle = '#3A3F46'; ctx.fillRect(bx, 616, 75, 62);
    ctx.strokeStyle = C.gold; ctx.lineWidth = 2; ctx.strokeRect(bx, 616, 75, 62);
    ctx.fillStyle = cols[k];
    ctx.beginPath(); ctx.roundRect(bx + 12, 632, 40, 20, 5); ctx.fill();
    ctx.fillStyle = C.ink; ctx.fillRect(bx + 24, 636, 16, 12);
    ctx.fillStyle = '#14151A';
    for (const [tx, ty] of [[bx + 58, 626], [bx + 58, 638], [bx + 58, 650]]) {
      ctx.beginPath(); ctx.arc(tx, ty, 6, 0, 7); ctx.fill();
    }
    ctx.fillStyle = C.paper; ctx.beginPath(); ctx.arc(bx + 8, 668, 3, 0, 7); ctx.fill();
    ctx.fillStyle = C.gold; ctx.beginPath(); ctx.arc(bx + 16, 668, 3, 0, 7); ctx.fill();
  }
  ctx.restore();
}

// ---------- drawing ----------
function drawWorld() {
  const T = state.track;
  const img = state.trackKey === 'comet' ? SPRITES.trackComet : SPRITES.trackEmber;
  ctx.save();
  if (fx.shake > 0) ctx.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
  ctx.translate(W / 2, H / 2);
  ctx.scale(state.zoom, state.zoom);
  ctx.translate(-state.cam.x, -state.cam.y);
  // blit only the visible viewport of the 2400x1600 map (RIG_REPORT R-2)
  const vw = W / state.zoom, vh = H / state.zoom;
  const sx = Math.max(0, Math.min(T.world.w - vw, state.cam.x - vw / 2));
  const sy = Math.max(0, Math.min(T.world.h - vh, state.cam.y - vh / 2));
  if (img) ctx.drawImage(img, sx, sy, vw, vh, sx, sy, vw, vh);
  // FIX2 C-15: the wall (car clamp at 135 px from the centreline) drawn
  // as a dashed fence line + posts at 128 px offset, under the cars.
  // The fence sits 73 px outside the asphalt edge, in the grass — it
  // marks the drivable limit, not the road edge (the kerb already marks
  // that). Runs skip board rects (see Track.wallRuns).
  ctx.save();
  ctx.setLineDash([14, 10]);
  ctx.strokeStyle = 'rgba(245,245,240,0.5)';
  ctx.lineWidth = 3;
  for (const run of T.wallRuns()) {
    ctx.beginPath();
    run.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(245,245,240,0.8)';
  for (const run of T.wallRuns()) {
    for (let k = 0; k < run.length; k += 2) {
      const [x, y] = run[k];
      ctx.fillRect(x - 3, y - 3, 6, 6);
    }
  }
  ctx.restore();
  drawPit(ctx); // fix-round: real pit building under the PIT LANE sign
  // finish-line glow on FINAL LAP (1 s, gold) — V2: 160 wide (was 110)
  if (state.finishGlow > 0) {
    const f = T.finishPoint(), t = T.tangentAt(T.finishIndex);
    ctx.save();
    ctx.globalAlpha = state.finishGlow * (0.5 + 0.5 * Math.sin(state.time * 10));
    ctx.translate(f.x, f.y); ctx.rotate(t.ang);
    ctx.fillStyle = C.gold; ctx.fillRect(-18, -80, 36, 160);
    ctx.restore();
  }
  fx.drawWorld(ctx, SPRITES, T);
  // V3: ice zones sit above the asphalt, below the cars (§8.4).
  drawSkillUnder(ctx, state.skillsSys, state.time);
  // V2 boost cubes (world space, under the cars) — V3: skill boxes.
  if (state.boostBoxes) state.boostBoxes.draw(ctx, SPRITES, state.time);
  for (const c of state.ais) {
    // FIX-ROUND (butir 2): solid flame tongue under a boosting car.
    if (boostMult(c) > 1) fx.drawBoostFlame(ctx, c);
    drawCar(ctx, SPRITES, c);
  }
  if (boostMult(state.player) > 1) fx.drawBoostFlame(ctx, state.player);
  drawCar(ctx, SPRITES, state.player);
  // V3: rockets / bolts / shield bubbles / big rings / TARGET markers /
  // FROZEN labels, drawn over the cars (§4.4, §6.2, §8.5, §9.2).
  drawSkillOver(ctx, state.skillsSys, allCars(), rankCars(allCars()), T, state.time, fx);
  // player ring in the menu (gold, marks "YOU")
  if (state.mode === 'menu') {
    ctx.save();
    ctx.strokeStyle = C.gold; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(state.player.x, state.player.y, 38, 30, state.player.angle, 0, 7); ctx.stroke();
    ctx.restore();
  }
  // Fix-round (Kevin): the gold RING is removed — the floating gold
  // "YOU" arrow above the player car stays, and the player's shadow
  // is now gold-tinted in cars.js, so the player still reads clearly.
  if (state.mode === 'racing' || state.mode === 'finishing' || state.mode === 'countdown' || state.mode === 'finished') {
    const p = state.player;
    const bob = Math.sin(state.time * 4 * Math.PI) * 3; // 2 Hz, ±3 px
    ctx.save();
    const ay = p.y - 52 + bob; // arrow centre ~52 px above the car
    ctx.fillStyle = C.gold; ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x, ay + 10); ctx.lineTo(p.x - 12, ay - 8); ctx.lineTo(p.x + 12, ay - 8); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.font = FONT(13); ctx.textAlign = 'center';
    ctx.lineWidth = 4; ctx.strokeStyle = C.ink;
    ctx.strokeText('YOU', p.x, ay - 14);
    ctx.fillStyle = C.gold; ctx.fillText('YOU', p.x, ay - 14);
    ctx.restore();
  }
  ctx.restore();
  // golden-hour grade (amber 7%) — after the world, before the HUD
  ctx.fillStyle = 'rgba(255,179,71,0.07)';
  ctx.fillRect(0, 0, W, H);
}

// Player car position in screen px (for the Q-06 moment-shift rule).
function playerScreen() {
  const p = state.player;
  if (!p) return null;
  return {
    x: W / 2 + (p.x - state.cam.x) * state.zoom,
    y: H / 2 + (p.y - state.cam.y) * state.zoom,
  };
}

function hudView() {
  const p = state.player, T = state.track;
  const rank = rankCars(allCars());
  const pos = rank.indexOf(p) + 1;
  const leader = rank[0];
  const prog = c => (c.finished ? state.totalLaps * T.lapLength : (c.lap - 1) * T.lapLength + (c.r ?? 0));
  const gapPx = prog(leader) - prog(p);
  const gapS = leader === p
    ? (rank[1] ? (prog(p) - prog(rank[1])) / Math.max(50, p.speed) : 0)
    : gapPx / Math.max(50, p.speed);
  const gapLine = state.mode === 'countdown'
    ? `GRID P${pos}  •  ${state.totalLaps} LAPS`
    : leader === p ? `LEAD  +${gapS.toFixed(2)}s` : `BEHIND P1  +${gapS.toFixed(2)}s`;
  const next = T.nextCornerName(p.r ?? 0);
  return {
    lap: state.lap, totalLaps: state.totalLaps, pos, gapLine, nextCorner: next ? next.name : '—',
    raceTime: state.raceTime, speed: p.speed, top: p.def.top,
    reverse: p.speed < -1, time: state.time,
    behindP1: leader === p ? 0 : gapS,
    centre: T.centre, playerIdx: p.idx, finishIndex: T.finishIndex,
    boxes: state.boostBoxes ? state.boostBoxes.minimap() : [], // V2 minimap dots
    cars: allCars().map(c => ({ x: c.x, y: c.y, color: c.color, isPlayer: c === p })),
    // V3 §4: the player's two skill slots (type / cooldown / active).
    skills: (p.skills || []).map(s => ({
      type: s.type, cooldown: +Math.max(0, s.cooldownT).toFixed(1),
      active: +Math.max(0, s.activeT).toFixed(1),
      popT: +(s.popT || 0).toFixed(2), flashT: +(s.flashT || 0).toFixed(2),
    })),
  };
}

function drawMenuScene() {
  const g = gridCentre();
  const pan = Math.sin(state.time * (2 * Math.PI / 12)) * 40; // ±40 px, 12 s
  // FIX2 C11-03: the Comet menu camera framed the COMET RIDGE board
  // behind the hint bar and the SHARP TURN! board behind the FALCON GT
  // card at EVERY pan phase (probe: 26/26 samples, cam clamped at
  // x=1760 so the pan cannot clear them). Shifting the Comet camera
  // 129 px south lifts both boards clear of the hint bar and the cards
  // (re-probed after the change); Ember is already clean (0 collisions
  // at any phase) and keeps offset 0.
  // V2 (LEMBAR_ANGKA §7 G-2): 129 -> 113 — the 129 shift left the
  // COMET SWEEPER board peeking 24 px at the bottom-left edge (behind
  // the FALCON GT card) and the OASIS label clipped under the hint bar.
  // At 113 (cam y 834.4) SWEEPER clears the cards by 1.6 px and
  // SHARP TURN! clears the hint bar by 1.4 px (window cam y 833-836).
  const MENU_CAM_OFF = { ember: { x: 0, y: 0 }, comet: { x: 0, y: 113 } };
  const off = MENU_CAM_OFF[state.trackKey];
  updateCamera(1 / 60, { x: g.x + pan + off.x, y: g.y + off.y }, 1);
  drawWorld();
  const mini = (() => {
    const T = state.track;
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (const p of T.centre) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    const pts = [];
    for (let k = 0; k < 24; k++) {
      const p = T.centre[Math.floor(k * T.NL / 24)];
      pts.push({ x: (p.x - minX) / (maxX - minX), y: (p.y - minY) / (maxY - minY) });
    }
    // FIX2 C11-03: the old mini passed only the normalised points, so
    // the card stretched the track's true aspect (~1.5:1) into a
    // squiggle. The aspect and the normalised finish point are passed
    // too, so the card can draw the shape undistorted with a marker.
    const f = T.finishPoint();
    return {
      pts,
      aspect: (maxX - minX) / (maxY - minY),
      finish: { x: (f.x - minX) / (maxX - minX), y: (f.y - minY) / (maxY - minY) },
    };
  })();
  drawMenu(ctx, { car: state.carKey, track: state.trackKey, totalLaps: state.totalLaps, raceHover: state.raceHover, mini });
}

function drawResultsScene() {
  drawWorld();
  const rank = rankCars(allCars());
  const leader = rank[0];
  const T = state.track;
  // Q-01: a rival that has not finished shows "—" — no time, no gap.
  // The old code projected a finish time from the ranking lap (c.lap,
  // which over-counts by a lap for cars still racing), producing
  // impossible rows (P2 0:09.55 vs winner 0:49.13, gap +0.00s). A
  // missing time is honest; a projected one was wrong data on the
  // final screen. Finished rivals show their real finishTime and gap.
  // FIX-ROUND (butir 5): an UNFINISHED rival no longer shows a bare
  // "—" — it shows an HONEST estimated gap RANGE, labelled EST, never
  // a fake exact time. Remaining distance = laps still to run x lap
  // length − r; the range spans full effective top speed (optimistic)
  // to 55% of it (corner pace), measured from the frozen finish clock
  // (finishClock keeps the ~2.4 s the panel took to appear, so the
  // gap counts from now, not from the winner's finish). Example:
  // "EST +1.1–1.9s". No DNF is ever shown: no car in this game can
  // fail to finish — every unfinished car is still racing, so an
  // estimate range is the honest row, not a DNF.
  const rows = rank.map((c, i) => {
    if (c.finished && c.finishTime != null) {
      const t = c.finishTime;
      const gap = i === 0 ? '' : `+${Math.max(0, t - (leader.finishTime ?? state.totalTime)).toFixed(2)}s`;
      return { name: c === state.player ? 'YOU' : c.name, time: fmtTime(t), gap };
    }
    const remaining = Math.max(0, (state.totalLaps - c.lapsDone) * T.lapLength - (c.r ?? 0));
    const topEff = c.def.top * (c.baseFactor ?? 1) * (window.__EMBER_TEST.aiFactor ?? 1);
    const lo = Math.max(0, state.finishClock + remaining / topEff - (leader.finishTime ?? state.totalTime));
    const hi = Math.max(lo, state.finishClock + remaining / (0.55 * topEff) - (leader.finishTime ?? state.totalTime));
    return { name: c === state.player ? 'YOU' : c.name, time: `EST +${lo.toFixed(1)}–${hi.toFixed(1)}s`, gap: '' };
  });
  state.resultsRows = rows; // test hook: driver asserts row contents (Q-01)
  const btns = drawResults(ctx, {
    trackName: state.track.name, rows,
    bestLap: state.bestLap, totalTime: state.totalTime,
  });
  drawResults._btns = btns;
}

// ---------- main loop ----------
function frame(ts) {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.05, (ts - lastTs) / 1000 || 0.016);
  lastTs = ts;
  const dt = rawDt * PARAMS.timescale;
  state.time += rawDt;
  frames++; if (state.time - fpsT > 1) { fps = frames; frames = 0; fpsT = state.time; }
  fx.update(rawDt);
  if (fx.shake > 0) fx.shake = Math.max(0, fx.shake - rawDt);
  if (state.finishGlow > 0) state.finishGlow = Math.max(0, state.finishGlow - rawDt);
  if (state.posBlink > 0) state.posBlink = Math.max(0, state.posBlink - rawDt);

  const T = window.__EMBER_TEST;

  if (state.mode === 'menu') {
    drawMenuScene();
  } else if (state.mode === 'countdown') {
    state.countdownT += rawDt;
    updateCamera(rawDt, { x: state.player.x, y: state.player.y }, state.zoomTarget);
    drawWorld();
    const lit = state.countdownT < 0.6 ? 1 : state.countdownT < 1.2 ? 2 : 3;
    drawHUD(ctx, SPRITES, hudView());
    drawStartLights(ctx, lit);
    if (state.countdownT >= 1.8) {
      state.mode = 'racing'; state.lapStart = 0; state.raceTime = 0;
      state.zoomTarget = 1;
      fx.showMoment('GO!', C.green, 72, 1.2, PRIO.GO);
      fx.spawnGoBurst(allCars());
      fx.shake = 0.15;
    }
  } else if (state.mode === 'racing') {
    state.raceTime += dt;
    // player input: manual keys, or the autopilot (test driver)
    const manual = keyDown('ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space');
    let input;
    const p = state.player;
    if ((T.autopilot || PARAMS.autopilot) && !manual && state.raceTime > (T.idleUntil ?? 0)) {
      const a = autopilotDrive(state.track, p, dt, {
        pace: T.pace, forceDrift: PARAMS.drift && state.raceTime < 2.5,
        lookMul: PARAMS.lookMul ?? 0.35,
      }, state.ais);
      input = { throttle: a.throttle, brake: a.brake, drifting: a.drifting };
    } else if (PARAMS.shot && PARAMS.place === 'finish' && !manual) {
      // Q-02: in the finish-line shot the player used to coast from
      // 260 px/s to a stop ON the line while the AI kept driving, so the
      // trailing AI drove into the stopped player and the cover showed
      // two cars merged. The shot player now drives itself (autopilot
      // throttle + steering) and clears the line at speed instead.
      const a = autopilotDrive(state.track, p, dt, { pace: 1, lookMul: 0.35 }, state.ais);
      input = { throttle: a.throttle, brake: a.brake, drifting: a.drifting };
    } else {
      input = {
        throttle: keyDown('ArrowUp', 'KeyW'),
        brake: keyDown('ArrowDown', 'KeyS') || T.forceBrake,
        drifting: false,
      };
      const steerIn = (keyDown('ArrowLeft', 'KeyA') ? -1 : 0) + (keyDown('ArrowRight', 'KeyD') ? 1 : 0);
      p.steer += (steerIn - p.steer) * Math.min(1, dt * 10);
      input.drifting = keyDown('Space') && Math.abs(p.steer) > 0.3 && p.speed > 150;
      if (PARAMS.drift && !manual && state.raceTime < 2.5) { input.drifting = true; p.steer = 0.8; }
    }
    updatePlayer(state.track, p, dt, input, fx, { onCrossFinish });
    // V3: skill timers (race dt — frozen on pause, like boostT).
    for (const c of allCars()) tickCarSkills(c, dt);
    for (const a of state.ais) {
      updateAI(state.track, a, dt, p, { aiFactor: T.aiFactor, shadow: T.shadow && a === state.ais[0], shadowGap: 150 });
      // V3 §12.3: AI decides on skills every 0.25 s.
      a.aiThinkT += dt;
      if (a.aiThinkT >= 0.25) { const thinkDt = a.aiThinkT; a.aiThinkT = 0; aiThink(a, { ...skillCtx(), thinkDt }, fx); }
      if (a.lapsDone >= state.totalLaps && !a.finished) {
        a.finished = true; a.finishTime = state.raceTime;
        fx.note('ai-finish', `${a.name} ${fmtTime(a.finishTime)}`);
      }
    }
    // V3: skill-box pickup for every car (player + AI, same rules).
    // The pickup handler gives the item (§2); using it fires no
    // toast/moment for boost (fix-round: skill banners removed).
    // QV-01: state.lap is passed so the first box stays reserved for
    // the player while they are in lap 1 (see boost.js).
    if (state.boostBoxes) {
      state.boostBoxes.update(dt, allCars(), fx, onSkillPickup, state.lap, state.raceTime);
      // V3: rockets / ice bolts / zones advance on race dt.
      updateSkills(state.skillsSys, dt, allCars(), state.track, fx, state.raceTime);
      for (const c of allCars()) {
        if (boostMult(c) > 1) {
          const bx = c.x - Math.cos(c.angle) * 26, by = c.y - Math.sin(c.angle) * 26;
          // FIX-ROUND (butir 2): spawn 60/s (was 30/s) — ~60 flames
          // live at full boost with the 0.5 s lifetime in fx.js.
          if (Math.random() < dt * 60) fx.spawnBoostFlame(bx, by);
        }
      }
    }
    // FIX2 C11-01: start separation — floor 80 px for the first 4 s
    // (not 60: the car sprite is 72 px long, so a 60 centre gap still
    // overlaps nose-to-tail; 80 leaves 8 px visual clearance in any
    // orientation and simply holds the grid's 80 px lateral spacing).
    // The 4 s window covers both Critic evidence points (2.38 s and
    // 3.22 s) with margin; after that normal racing contact resumes.
    collideCars(allCars(), fx, state.raceTime < 4 ? 80 : 34);
    // V3 §7.3: a BIG car spins the cars it touches (or breaks shields).
    checkBigContacts(allCars(), fx, state.raceTime);
    // OVERTAKE! from the live ranking (MOMENT_SPECS §1a) — Q-03 gate:
    // never in shot/place staging (cars start straddling the line, so
    // the first crossings shuffle the ranking and fire a fake
    // OVERTAKE!), and never in the first 2 s of a real race (the
    // ranking is still settling from the start-line crossing). lastPos
    // is updated every frame regardless, so no stale jump fires when
    // the gate opens.
    const pos = rankCars(allCars()).indexOf(p) + 1;
    if (!SHOT_RACE && state.raceTime > 2 && pos < state.lastPos) {
      const overtaken = rankCars(allCars())[state.lastPos - 1];
      if (fx.showOvertake(state.raceTime)) {
        if (overtaken) fx.spawnBurst(overtaken.x, overtaken.y);
        state.posBlink = 1.0;
        fx.note('overtake', `P${state.lastPos} -> P${pos}`);
      }
    }
    state.lastPos = pos;
    if (p.cp > 0) state.hadCheckpoint = true;
    // camera: follow + 40 px look-ahead along velocity
    // (fixedCam: the fixed finish framing camera, CAMERA_LIGHTING §1c)
    const la = Math.min(40, Math.abs(p.speed) / p.def.top * 40);
    const camTarget = PARAMS.fixedCam
      ? (state.trackKey === 'comet' ? { x: 1760, y: 800 } : { x: 950, y: 360 })
      : { x: p.x + Math.cos(p.angle) * la, y: p.y + Math.sin(p.angle) * la };
    updateCamera(rawDt, camTarget, 1);
    drawWorld();
    drawHUD(ctx, SPRITES, hudView());
    if (state.raceTime < 0.3) drawStartLights(ctx, 3, true); // green flash with GO!
    // FIX-ROUND (butir 2): speed lines also fire during a boost from
    // 75% top speed (see fx.drawSpeedLines) — the player boost always
    // shows them, not only at peak speed.
    fx.drawSpeedLines(ctx, Math.abs(p.speed) / p.def.top, boostMult(p) > 1);
    fx.drawBoostGlow(ctx, boostMult(p) > 1); // V2: gold edge pulse
    fx.drawMoment(ctx, true, playerScreen()); // F-02 stroke; Q-06 shift
    fx.drawToast(ctx);
  } else if (state.mode === 'paused') {
    drawWorld();
    drawHUD(ctx, SPRITES, hudView());
    const btns = drawPause(ctx, {});
    drawPause._btns = btns;
    fx.drawMoment(ctx, true, playerScreen());
    fx.drawToast(ctx);
  } else if (state.mode === 'resume') {
    state.resumeT += rawDt;
    drawWorld();
    drawHUD(ctx, SPRITES, hudView());
    const lit = state.resumeT < 0.3 ? 1 : state.resumeT < 0.6 ? 2 : 3;
    drawStartLights(ctx, lit, false, true); // mini lights, 1.2 s total
    if (state.resumeT >= 1.2) {
      state.mode = 'racing';
      fx.showMoment('GO!', C.green, 72, 1.2, PRIO.GO);
    }
  } else if (state.mode === 'finishing') {
    finishSequence(dt);
    const p = state.player;
    updateCamera(rawDt, { x: p.x, y: p.y }, 1);
    drawWorld();
    drawHUD(ctx, SPRITES, hudView());
    fx.drawMoment(ctx, true, playerScreen());
    fx.drawToast(ctx);
  } else if (state.mode === 'finished') {
    // Q-05 + Q-01: every car is frozen the moment the results panel
    // appears — no more AI racing on behind the panel, no more winner
    // coasting into the sand, no more bunching at the line. Rivals that
    // have not finished keep an honest "—" row (see drawResultsScene)
    // instead of a projected time that can never arrive.
    updateCamera(rawDt, { x: state.player.x, y: state.player.y }, 1);
    drawResultsScene();
    fx.drawConfetti(ctx);
    fx.drawMoment(ctx, true, playerScreen());
  }

  expose();
}

function expose() {
  const p = state.player;
  const rank = p ? rankCars(allCars()) : [];
  window.__EMBER = {
    state: state.mode, lap: state.lap,
    pos: p ? rank.indexOf(p) + 1 : 4,
    speedKmh: p ? kmh(p.speed) : 0, speed: p ? Math.round(p.speed) : 0,
    reverse: p ? p.speed < -1 : false,
    offTrack: p ? p.dist > state.track.trackWidth / 2 : false,
    dist: p ? Math.round(p.dist) : 0,
    x: p ? Math.round(p.x) : 0, y: p ? Math.round(p.y) : 0,
    camX: Math.round(state.cam.x), camY: Math.round(state.cam.y),
    dbgTarget: p ? Math.round(p.dbgTarget ?? 0) : 0,
    dbgTurn: p ? +(p.dbgTurn ?? 0).toFixed(2) : 0,
    dbgDrift: p ? !!p.dbgDrift : false,
    angle: p ? +p.angle.toFixed(3) : 0, r: p ? Math.round(p.r ?? 0) : 0,
    raceTime: +state.raceTime.toFixed(2), fps, ready: true,
    particles: fx.particles.length, skid: fx.skid.length,
    confetti: fx.confetti.length,
    moment: fx.moment ? fx.moment.text : null,
    toast: fx.toast ? fx.toast.text : null,
    // V2 boost (test hook): live multiplier + box states
    boost: p ? {
      mult: +boostMult(p).toFixed(2), t: +Math.max(0, p.boostT).toFixed(2),
      ease: +Math.max(0, p.boostEase).toFixed(2),
      boxes: state.boostBoxes ? state.boostBoxes.boxes.map(b => ({
        s: b.s, x: Math.round(b.x), y: Math.round(b.y),
        active: b.active, respawnT: +b.respawnT.toFixed(1),
        reserved: !!b.reserved, // QV-01: first box reserved for player in lap 1
        content: b.content, // V3: box content (loot table §2.2)
      })) : [],
    } : null,
    // V3 §16: skill state for QA drivers.
    skills: p ? {
      slots: (p.skills || []).map(s => ({
        type: s.type, cooldown: +Math.max(0, s.cooldownT).toFixed(2),
        active: +Math.max(0, s.activeT).toFixed(2),
        acquiredT: +(s.acquiredT || 0).toFixed(2),
      })),
      shieldT: +Math.max(0, p.shieldT || 0).toFixed(2),
      frozenT: +Math.max(0, p.frozenT || 0).toFixed(2),
      spinT: +Math.max(0, p.spinT || 0).toFixed(2),
      bigT: +Math.max(0, p.bigT || 0).toFixed(2),
      bigScale: +(p.bigScale || 1).toFixed(2),
      aiUseSkills: SKILL_FLAGS.AI_USE_SKILLS,
    } : null,
    rockets: state.skillsSys.rockets.map(r => ({
      x: Math.round(r.x), y: Math.round(r.y), life: +r.life.toFixed(2),
      target: r.target ? r.target.name : null, owner: r.owner ? r.owner.name : null,
    })),
    iceZones: state.skillsSys.zones.map(z => ({
      x: Math.round(z.x), y: Math.round(z.y), r: z.r, t: +z.t.toFixed(2),
    })),
    iceBolts: state.skillsSys.bolts.map(b => ({
      x: Math.round(b.x), y: Math.round(b.y), life: +b.life.toFixed(2),
    })),
    car: state.carKey, track: state.trackKey,
    lapTimes: state.lapTimes.map(t => +t.toFixed(2)),
    bestLap: state.bestLap ? +state.bestLap.toFixed(2) : null,
    finishPos: state.finishPos, totalTime: state.totalTime,
    photoFinish: state.photoFinish, finishGap: state.finishGap,
    cars: p ? allCars().map(c => ({
      name: c.name, lap: c.lap, r: Math.round(c.r ?? 0), speed: Math.round(c.speed),
      x: Math.round(c.x), y: Math.round(c.y),
      finished: c.finished, finishTime: c.finishTime,
      dbgTarget: Math.round(c.dbgTarget ?? 0), dbgTurn: +(c.dbgTurn ?? 0).toFixed(2),
      // V3: per-car skill status (QA).
      skills: (c.skills || []).map(s => s.type),
      shieldT: +Math.max(0, c.shieldT || 0).toFixed(2),
      frozenT: +Math.max(0, c.frozenT || 0).toFixed(2),
      spinT: +Math.max(0, c.spinT || 0).toFixed(2),
      bigT: +Math.max(0, c.bigT || 0).toFixed(2),
    })) : [],
    resultsRows: state.resultsRows ?? null,
    eventsFull: fx.log.slice(), // V3: full event log for QA counts (fx.log caps at 400)
    momentCy: fx.momentCy ?? null,
    totalLaps: state.totalLaps ?? null,
    events: fx.log.slice(-40),
    error: null,
  };
}

// ---------- boot ----------
(async () => {
  try {
    for (const [key, src] of ASSET_LIST) SPRITES[key] = await loadImg(src);
  } catch (e) {
    document.getElementById('err').textContent = 'ASSET LOAD FAILED: ' + e.message;
    window.__EMBER = { state: 'error', ready: false, error: String(e) };
    return;
  }
  buildRace();
  if (PARAMS.scene === 'race' || PARAMS.shot) {
    if (PARAMS.place === 'start') {
      state.mode = 'countdown';
    } else {
      placeForShot();
      state.mode = 'racing';
      state.lapStart = 0; state.raceTime = 0;
    }
  } else {
    state.mode = 'menu';
  }
  window.__EMBER = { state: state.mode, ready: true, error: null };
  requestAnimationFrame(frame);
})();
