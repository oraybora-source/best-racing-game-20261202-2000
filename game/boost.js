/* EMBERLINE GP — boost boxes (Stage 8-engineering, RACING V2).
 * One job: the two boost cubes per lap per track (LEMBAR_ANGKA_V2 §5).
 * A box is a floating gold cube (44x44 world px) on the racing line
 * (lat 0) at a fixed arc position s. Any car (player or AI, same rules)
 * whose centre comes within 40 px picks it up: +40% top speed for
 * 3.0 s + 0.5 s ease-out (the multiplier itself lives in cars.js —
 * boostMult / tickBoost). The box then respawns after 8.0 s with a
 * 0.5 s fade-in + sparkle. Boost is a multiplier on `top`, never a
 * teleport, so it cannot skip a checkpoint or the finish line
 * (max 13.5 px/frame vs 1050 px smallest checkpoint gap, §4).
 *
 * QV-01 FIX (Stage 08b, Agent 7b): the FIRST box of each track
 * (Ember s 900, Comet s 2370) is reserved for the player during lap 1
 * — AI may not take it until lap 2, or until the player takes it,
 * whichever comes first. Root cause (Critic §6 QV-01, reproduced by
 * this stage's own baseline driver): the front-row AI reach the first
 * box ~1 s before the player and, with an 8 s respawn, take it again
 * before the player ever gets a lap-1 shot — Ember af100 measured
 * 0/7 player pickups, maxMult 1.00. The reservation changes NO other
 * rule: box positions, pickup radius (40), respawn (8.0 s), boost
 * speed/duration, and all AI behaviour are untouched; the second box
 * stays open to everyone from lap 1, and the reserved box goes back
 * to normal rules from lap 2.
 * Second half of the fix (same stage): the reservation ALONE did not
 * deliver the boost — the lap-1 probe measured the autopilot player's
 * closest approach to the reserved box at 41.2 px (Ember) / 43.6 px
 * (Comet), just outside the 40 px circle, because the opening-scrum
 * line runs at lat ±42 (autopilot overtake offset). So on the reserved
 * box in lap 1 the PLAYER picks up at 48 px (BOOST_PICKUP_R_PLAYER_
 * RESERVED). That is the only radius exception: AI never gets it, and
 * from lap 2 the box is 40 px for everyone, as is the second box.
 */
import { C } from './consts.js';
import { BOOST_MULT, BOOST_DURATION, BOOST_EASE } from './cars.js';

export const BOOST_S = {
  ember: [900, 5245],
  comet: [2370, 3415],
};
export const BOOST_SIZE = 44;      // world px (cube edge)
export const BOOST_PICKUP_R = 40;  // centre-to-centre px
// QV-01 (radius): the autopilot's opening-scrum line runs at lat ±42
// (overtake offset, cars.js) — measured closest approach to the
// reserved first box in lap 1 was 41.2 px (Ember) / 43.6 px (Comet),
// just OUTSIDE the 40 px circle, so the reservation alone did not
// deliver the boost. On the reserved box in lap 1 the PLAYER gets a
// 48 px radius, so the reservation is a real guarantee for the line
// the player actually drives; the car still visibly grazes the cube
// (44 px wide + 30 px glow) at that range, and a car hugging the far
// edge (lat ±55) still does NOT take it. AI never gets the wider
// radius, and from lap 2 the box is 40 px for everyone.
export const BOOST_PICKUP_R_PLAYER_RESERVED = 48;
export const BOOST_RESPAWN = 8.0;  // s per box

export class BoostBoxes {
  constructor(track, trackKey) {
    this.boxes = BOOST_S[trackKey].map((s, i) => {
      const p = track.pointAtS(s);
      // QV-01: boxes[0] is the first box of the track — reserved for the
      // player during lap 1 (see update()). boxes[1] is open to everyone.
      return { s, x: p.x, y: p.y, active: true, respawnT: 0, fadeT: 0, reserved: i === 0 };
    });
  }

  // dt: frame time; cars: all cars; fx: FX (moments/toasts/particles/log);
  // onPlayerPickup: called with the box when the PLAYER takes one.
  // playerLap: the player's checkpoint-gated display lap (state.lap in
  // game.js) — 1 while the player is in lap 1. Undefined = reservation
  // off (menu / finish sequence, where the player is not racing).
  update(dt, cars, fx, onPlayerPickup, playerLap) {
    for (const b of this.boxes) {
      if (!b.active) {
        b.respawnT -= dt;
        if (b.respawnT <= 0) {
          b.active = true; b.respawnT = 0; b.fadeT = 0.5;
          fx.spawnBoostBurst(b.x, b.y, 10);
          fx.note('boost-respawn', `s ${b.s}`);
        }
        continue;
      }
      if (b.fadeT > 0) b.fadeT -= dt;
      for (const c of cars) {
        if (c.finished) continue;
        // QV-01: while the player is still in lap 1, the reserved first
        // box is the player's alone — an AI driving over it does NOT
        // take it. The reservation ends the moment the player takes the
        // box (it respawns as a normal box) or the player leaves lap 1
        // (playerLap > 1), whichever comes first. The player is checked
        // first in the cars list, so a same-frame contest goes to them.
        if (b.reserved && playerLap === 1 && !c.isPlayer) continue;
        // QV-01 (radius): on the reserved box in lap 1 the player
        // picks up at 48 px (see BOOST_PICKUP_R_PLAYER_RESERVED);
        // everyone else, everywhere else, stays at 40 px.
        const radius = (b.reserved && playerLap === 1 && c.isPlayer)
          ? BOOST_PICKUP_R_PLAYER_RESERVED : BOOST_PICKUP_R;
        const d = Math.hypot(c.x - b.x, c.y - b.y);
        if (d < radius) {
          b.active = false; b.respawnT = BOOST_RESPAWN;
          if (c.isPlayer) b.reserved = false; // taken by the player: free forever
          c.boostT = BOOST_DURATION; c.boostEase = 0;
          fx.spawnBoostBurst(b.x, b.y, 24);
          fx.note('boost-pickup', `${c.name} s ${b.s} speed ${Math.round(c.speed)}`);
          if (c.isPlayer && onPlayerPickup) onPlayerPickup(b, c);
          break;
        }
      }
    }
  }

  // World-space draw (inside the camera transform, under the cars).
  // Telegraphing (B-06): gold glow pulsing at 2 Hz + bob +-4 px, so the
  // box is visible BEFORE it is reached; respawn fades in over 0.5 s.
  draw(ctx, sprites, time) {
    const img = sprites.boostBox;
    for (const b of this.boxes) {
      if (!b.active) continue;
      const pulse = 0.6 + 0.4 * Math.sin(time * 4 * Math.PI); // 2 Hz
      const bob = Math.sin(time * 4 * Math.PI) * 4;
      const alpha = b.fadeT > 0 ? 1 - b.fadeT / 0.5 : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      // soft shadow on the asphalt (the cube floats ~6 px up)
      ctx.fillStyle = 'rgba(20,21,26,0.25)';
      ctx.beginPath(); ctx.ellipse(b.x, b.y + 16, 20, 7, 0, 0, 7); ctx.fill();
      // gold glow
      ctx.globalAlpha = alpha * (0.25 + 0.25 * pulse);
      ctx.fillStyle = C.gold;
      ctx.beginPath(); ctx.arc(b.x, b.y + bob, 30, 0, 7); ctx.fill();
      ctx.globalAlpha = alpha * (0.35 + 0.25 * pulse);
      ctx.beginPath(); ctx.arc(b.x, b.y + bob, 24, 0, 7); ctx.fill();
      ctx.globalAlpha = alpha;
      if (img) ctx.drawImage(img, b.x - 22, b.y - 22 + bob - 6, 44, 44);
      ctx.restore();
    }
  }

  // Minimap payload: gold square (active) / dim hollow square (respawn).
  minimap() {
    return this.boxes.map(b => ({ x: b.x, y: b.y, active: b.active }));
  }
}
