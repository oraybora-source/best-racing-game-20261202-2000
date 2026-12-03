/* EMBERLINE GP — skill boxes V3 (SKILL_DESIGN_V3.md §2).
 * Generalisation of the V2 boost boxes: the same 2 cubes per lap per
 * track, same positions (BOOST_S), same 44x44 size, same 40 px pickup
 * radius (48 px player on the reserved first box in lap 1), same
 * 8.0 s respawn + 0.5 s fade-in — but each box now holds one of 5
 * skills (loot table §2.2) and shows a coloured cube per content
 * (§2.3). Pickup no longer boosts directly: the item goes into the
 * car's 2-slot inventory (skills.js giveSkill); the caller decides
 * immediate use (AI + autopilot use BOOST at once, §10.3).
 *
 * QV-01 (kept): the FIRST box (Ember s 900, Comet s 2370) is reserved
 * for the player during lap 1 AND always contains BOOST on race start
 * (§2.4). After the player takes it (or lap 1 ends) it respawns as a
 * normal box (re-rolled content) and the reservation ends.
 */
import { C } from './consts.js';
import { rollSkill, giveSkill, skillColor } from './skills.js';

export const BOOST_S = {
  ember: [900, 5245],
  comet: [2370, 3415],
};
export const BOOST_SIZE = 44;      // world px (cube edge)
export const BOOST_PICKUP_R = 40;  // centre-to-centre px
export const BOOST_PICKUP_R_PLAYER_RESERVED = 48;
export const BOOST_RESPAWN = 8.0;  // s per box

export class BoostBoxes {
  constructor(track, trackKey, opts = {}) {
    this.boxes = BOOST_S[trackKey].map((s, i) => {
      const p = track.pointAtS(s);
      // §2.4: box 0 starts as BOOST (guaranteed, lap 1). Box 1 rolls.
      // ?skillbox=<type> forces both boxes (staging/QA only, §16).
      const content = opts.forceContent || (i === 0 ? 'boost' : rollSkill());
      return { s, x: p.x, y: p.y, active: true, respawnT: 0, fadeT: 0, reserved: i === 0, content, firstBox: i === 0 };
    });
  }

  // dt: frame time; cars: all cars; fx: FX; onPickup(box, car, content,
  // slotIdx): notification for the caller (toast / immediate AI use);
  // playerLap: player's display lap (1 = reservation live);
  // raceTime: race clock, stamped as the skill's acquiredT (§3.2).
  update(dt, cars, fx, onPickup, playerLap, raceTime = 0) {
    for (const b of this.boxes) {
      if (!b.active) {
        b.respawnT -= dt;
        if (b.respawnT <= 0) {
          b.active = true; b.respawnT = 0; b.fadeT = 0.5;
          // §2.2: content is re-rolled on every respawn.
          b.content = rollSkill();
          fx.spawnBoostBurst(b.x, b.y, 10);
          fx.note('boost-respawn', `s ${b.s} now ${b.content}`);
        }
        continue;
      }
      if (b.fadeT > 0) b.fadeT -= dt;
      // §2.4: lap 1 over and the first box was never taken — its
      // guaranteed BOOST lapses; it becomes a normal rolled box.
      if (b.firstBox && b.reserved && playerLap > 1) {
        b.reserved = false;
        b.content = rollSkill();
        fx.note('boost-reserve-end', `s ${b.s} now ${b.content}`);
      }
      for (const c of cars) {
        if (c.finished) continue;
        if (b.reserved && playerLap === 1 && !c.isPlayer) continue;
        const radius = (b.reserved && playerLap === 1 && c.isPlayer)
          ? BOOST_PICKUP_R_PLAYER_RESERVED : BOOST_PICKUP_R;
        const d = Math.hypot(c.x - b.x, c.y - b.y);
        if (d < radius) {
          b.active = false; b.respawnT = BOOST_RESPAWN;
          if (c.isPlayer) b.reserved = false; // taken by the player: free forever
          const content = b.content;
          const slotIdx = giveSkill(c, content, raceTime, fx);
          fx.spawnBoostBurst(b.x, b.y, 24);
          fx.note('boost-pickup', `${c.name} s ${b.s} ${content} speed ${Math.round(c.speed)}`);
          if (onPickup) onPickup(b, c, content, slotIdx);
          break;
        }
      }
    }
  }

  // World-space draw (inside the camera transform, under the cars).
  // Telegraphing (B-06): glow in the CONTENT colour pulsing at 2 Hz +
  // bob +-4 px, so the box's content is visible BEFORE it is reached.
  draw(ctx, sprites, time) {
    for (const b of this.boxes) {
      if (!b.active) continue;
      const img = sprites['skillBox_' + b.content] || sprites.boostBox;
      const col = skillColor(b.content);
      const pulse = 0.6 + 0.4 * Math.sin(time * 4 * Math.PI); // 2 Hz
      const bob = Math.sin(time * 4 * Math.PI) * 4;
      const alpha = b.fadeT > 0 ? 1 - b.fadeT / 0.5 : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(20,21,26,0.25)';
      ctx.beginPath(); ctx.ellipse(b.x, b.y + 16, 20, 7, 0, 0, 7); ctx.fill();
      ctx.globalAlpha = alpha * (0.25 + 0.25 * pulse);
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(b.x, b.y + bob, 30, 0, 7); ctx.fill();
      ctx.globalAlpha = alpha * (0.35 + 0.25 * pulse);
      ctx.beginPath(); ctx.arc(b.x, b.y + bob, 24, 0, 7); ctx.fill();
      ctx.globalAlpha = alpha;
      if (img) ctx.drawImage(img, b.x - 22, b.y - 22 + bob - 6, 44, 44);
      ctx.restore();
    }
  }

  // Minimap payload: coloured square (active) / dim hollow square
  // (respawn), colour = box content (§14 B-06).
  minimap() {
    return this.boxes.map(b => ({ x: b.x, y: b.y, active: b.active, content: b.content, color: skillColor(b.content) }));
  }
}
// §16: the class may be called SkillBoxes — same behaviour, same rules.
export { BoostBoxes as SkillBoxes };
