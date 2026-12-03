/* EMBERLINE GP — effects: particles, skid, confetti, moments, toasts,
 * flags, speed lines (Stage 8, racing-test-v1).
 * One job: everything that is spawned by a gameplay event and fades with
 * time. Specs: VFX_LIBRARY.md (budgets + lifetimes) and MOMENT_SPECS.md
 * (moment zone, queue, toast geometry). All motion uses dt; pause freezes
 * everything (age does not advance while frozen).
 */
import { C, FONT, LAYOUT } from './consts.js';

// Moment priorities — FEEDBACK_MAPPING §5 (high beats low).
// V2: BOOST 3 sits above OVERTAKE 2 and below LAP 4 (brief V2 §3.4) —
// a boost never cuts a lap announcement; GO stays 3 (equal prio queues).
export const PRIO = { OFFTRACK: 1, OVERTAKE: 2, GO: 3, BOOST: 3, LAP: 4, FINAL_LAP: 5, FINISH: 6, PHOTO: 6 };

export class FX {
  constructor() {
    this.particles = [];   // dust / smoke / sparks / sparkle / burst
    this.skid = [];        // {x1,y1,x2,y2,t} — fades over 3 s
    this.confetti = [];
    this.moment = null;    // {text,color,size,t,dur,prio}
    this.queued = null;    // at most one queued moment {…,delay}
    this.toast = null;     // {text,t,dur,kind}
    this.lastOvertake = -99;
    this.lastOffTrack = -99;
    this.lastScrape = -99;
    this.lastBoost = -99; // V2: BOOST! moment cooldown (2 s, like OVERTAKE)
    this.shake = 0; // camera shake timer (scrape only, max 0.25 s)
    this.momentCy = null; // screen y the active moment is drawn at (Q-06 test hook)
    this.log = [];         // event log for the test driver (window.__EMBER)
    this.time = 0;
  }

  note(kind, detail) {
    this.log.push({ t: +this.time.toFixed(2), kind, detail: detail ?? null });
    if (this.log.length > 400) this.log.shift();
  }

  // ---- moments (MOMENT_SPECS §1c, FEEDBACK_MAPPING §5) ----
  showMoment(text, color, size, dur, prio) {
    const m = { text, color, size, t: 0, dur, prio };
    if (!this.moment) { this.moment = m; this.note('moment', text); return true; }
    if (prio > this.moment.prio) { // higher priority cuts in at once
      this.moment = m; this.queued = null; this.note('moment', text); return true;
    }
    if (!this.queued) { this.queued = { ...m, delay: 0.5 }; this.note('moment-queued', text); return true; }
    this.note('moment-dropped', text); // queue full — dropped, logged not shown
    return false;
  }

  showOvertake(now) {
    if (now - this.lastOvertake < 2) { this.note('overtake-cooldown', null); return false; }
    this.lastOvertake = now;
    return this.showMoment('OVERTAKE!', C.paper, 72, 1.2, PRIO.OVERTAKE);
  }

  // V2: the BOOST! moment — 72 px gold, 1.5 s, prio 3, 2 s cooldown.
  // Called only for the PLAYER's pickup (an AI boost shows flames +
  // speed lines on its car, not a moment).
  // FIX-ROUND (butir 2): 1.2 -> 1.5 s + a gentle 0.15 s camera shake
  // on pickup (same strength as GO!, game.js:615) so the boost lands.
  showBoost(now) {
    if (now - this.lastBoost < 2) { this.note('boost-cooldown', null); return false; }
    this.lastBoost = now;
    this.shake = Math.max(this.shake, 0.15);
    this.showToast('BOOST!  +40% TOP SPEED', 1.5, 'boost');
    return this.showMoment('BOOST!', C.gold, 72, 1.5, PRIO.BOOST);
  }

  showOffTrack(now) {
    if (now - this.lastOffTrack < 2) return false;
    this.lastOffTrack = now;
    return this.showMoment('OFF TRACK!', C.kerbR, 64, 1.2, PRIO.OFFTRACK);
  }

  // ---- toasts (MOMENT_SPECS §3b/§5, UI_KIT §2j) ----
  showToast(text, dur = 2.5, kind = 'warn') {
    this.toast = { text, t: 0, dur, kind };
    this.note('toast', text);
  }

  showScrape(now) {
    if (now - this.lastScrape < 1) return false;
    this.lastScrape = now;
    this.showToast('SCRAPE!', 1.0, 'warn');
    return true;
  }

  // ---- particle spawners (VFX_LIBRARY §1) ----
  spawnDust(x, y, color, n, spread = 30) {
    for (let k = 0; k < n; k++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * spread, y: y + (Math.random() - 0.5) * spread,
        vx: (Math.random() - 0.5) * 40, vy: (Math.random() - 0.5) * 40,
        r: 3 + Math.random() * 5, t: 0, dur: 0.8, color, grow: 18,
      });
    }
  }

  spawnSmoke(x, y, vx, vy) {
    this.particles.push({
      x, y, vx, vy, r: 3 + Math.random() * 3, t: 0, dur: 0.6, color: C.smoke, grow: 14,
    });
  }

  spawnSparks(x, y, n = 14) { // V-04: 14 per contact, once — never per frame
    for (let k = 0; k < n; k++) {
      this.particles.push({
        x, y, vx: (Math.random() - 0.5) * 260, vy: (Math.random() - 0.5) * 260,
        r: 2 + Math.random() * 3, t: 0, dur: 0.3, color: C.yellow, spark: true,
      });
    }
  }

  spawnBoostBurst(x, y, n = 24) { // V2: gold burst when a box is taken
    this.spawnSkillBurst(x, y, null, n);
  }

  // V3: coloured burst (rocket red / ice blue / shield green / generic).
  // colour=null keeps the V2 gold/ember mix.
  spawnSkillBurst(x, y, color, n = 24) {
    for (let k = 0; k < n; k++) {
      this.particles.push({
        x, y, vx: (Math.random() - 0.5) * 300, vy: (Math.random() - 0.5) * 300,
        r: 2 + Math.random() * 4, t: 0, dur: 0.5,
        color: color || (k % 2 ? C.gold : C.ember), spark: true,
      });
    }
  }

  spawnBoostFlame(x, y) { // V2: flame trail behind a boosting car
    // FIX-ROUND (butir 2): bigger, longer-lived flames — r 5-10 px
    // (was 3-7), dur 0.50 s (was 0.35). Spawn rate 30 -> 60/s in
    // game.js, so ~60 flames live at full boost (was ~21): a
    // continuous trail, not sparse dots.
    for (let k = 0; k < 2; k++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 14,
        vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60,
        r: 5 + Math.random() * 5, t: 0, dur: 0.5,
        color: k % 2 ? C.gold : C.ember, grow: 24,
      });
    }
  }

  // FIX-ROUND (butir 2): solid flame tongue behind a boosting car —
  // a flickering orange->yellow triangle ~44 px long, 26 px wide at
  // the base, drawn under the sprite so the trail reads as continuous
  // fire rather than loose particles alone.
  drawBoostFlame(ctx, car) {
    const fl = 0.85 + 0.15 * Math.sin(this.time * 40 + car.x); // flicker
    const len = 44 * fl, wdt = 26;
    const bx = car.x - Math.cos(car.angle) * 24, by = car.y - Math.sin(car.angle) * 24;
    const tx = bx - Math.cos(car.angle) * len, ty = by - Math.sin(car.angle) * len;
    const nx = -Math.sin(car.angle), ny = Math.cos(car.angle);
    const grad = ctx.createLinearGradient(bx, by, tx, ty);
    grad.addColorStop(0, 'rgba(255,196,66,0.95)');
    grad.addColorStop(0.5, 'rgba(255,107,53,0.85)');
    grad.addColorStop(1, 'rgba(255,107,53,0)');
    ctx.save();
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(bx + nx * wdt / 2, by + ny * wdt / 2);
    ctx.lineTo(tx, ty);
    ctx.lineTo(bx - nx * wdt / 2, by - ny * wdt / 2);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  spawnBurst(x, y, n = 10) { // white burst on the car just overtaken
    for (let k = 0; k < n; k++) {
      this.particles.push({
        x, y, vx: (Math.random() - 0.5) * 120, vy: (Math.random() - 0.5) * 120,
        r: 2 + Math.random() * 3, t: 0, dur: 0.5, color: C.paper,
      });
    }
  }

  spawnFinishSparkle(fx, fy, ang) { // V-06: 24 gold stars along the finish line
    for (let k = 0; k < 24; k++) {
      const off = (Math.random() - 0.5) * 110;
      this.particles.push({
        x: fx - Math.sin(ang) * off, y: fy + Math.cos(ang) * off,
        vx: 0, vy: -(30 + Math.random() * 30),
        r: 3 + Math.random() * 4, t: 0, dur: 1.0, color: C.gold, spark: true,
      });
    }
  }

  spawnConfetti(n) { // V-07: P1 120 / P2–P3 60 / P4 0
    const cols = [C.ember, C.gold, C.teal, C.paper, C.kerbR];
    for (let k = 0; k < n; k++) {
      this.confetti.push({
        x: 240 + Math.random() * 800, y: -20 - Math.random() * 120,
        vx: (Math.random() - 0.5) * 60, vy: 90 + Math.random() * 120,
        w: 8, h: 5, rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 6,
        color: cols[k % cols.length], t: 0, dur: 2.2,
      });
    }
  }

  spawnGoBurst(cars) { // V-01 burst at GO!: 10 puffs per car
    for (const c of cars) {
      const bx = c.x - Math.cos(c.angle) * 26, by = c.y - Math.sin(c.angle) * 26;
      for (let k = 0; k < 10; k++) this.spawnSmoke(bx, by, -Math.cos(c.angle) * 90, -Math.sin(c.angle) * 90);
    }
  }

  addSkid(x1, y1, x2, y2) {
    this.skid.push({ x1, y1, x2, y2, t: 0 });
    if (this.skid.length > 360) this.skid.shift(); // V-03: max ~360 live segments
  }

  update(dt) {
    this.time += dt;
    if (this.moment) {
      this.moment.t += dt;
      if (this.moment.t > this.moment.dur) this.moment = null;
    }
    if (!this.moment && this.queued) {
      this.queued.delay -= dt;
      if (this.queued.delay <= 0) {
        const q = this.queued; this.queued = null;
        this.moment = { text: q.text, color: q.color, size: q.size, t: 0, dur: q.dur, prio: q.prio };
        this.note('moment', q.text);
      }
    }
    if (this.toast) { this.toast.t += dt; if (this.toast.t > this.toast.dur) this.toast = null; }
    for (const p of this.particles) { p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.grow) p.r += p.grow * dt; }
    this.particles = this.particles.filter(p => p.t < p.dur);
    if (this.particles.length > 600) this.particles.splice(0, this.particles.length - 600); // VFX budget
    for (const s of this.skid) s.t += dt;
    this.skid = this.skid.filter(s => s.t < 3);
    for (const cf of this.confetti) {
      cf.t += dt; cf.x += cf.vx * dt; cf.y += cf.vy * dt; cf.rot += cf.vr * dt;
    }
    this.confetti = this.confetti.filter(c => c.t < c.dur && c.y < 740);
  }

  // ---- world-space drawing (called inside the camera transform) ----
  drawWorld(ctx, sprites, track) {
    // skid marks (under cars, over the map)
    for (const s of this.skid) {
      ctx.strokeStyle = `rgba(15,15,18,${Math.max(0, 1 - s.t / 3) * 0.85})`;
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(s.x2, s.y2); ctx.stroke();
    }
    // flags (MOMENT_SPECS §6: 8 fps, phase = flag index, sprite sheet)
    if (sprites.flagSheet) {
      const cols = { ember: 0, gold: 1, teal: 2, yellow: 3 };
      for (let i = 0; i < track.flags.length; i++) {
        const f = track.flags[i];
        const frame = Math.floor(this.time * 8 + i) % 4;
        const row = cols[f.color] ?? 0;
        ctx.drawImage(sprites.flagSheet, frame * 40, row * 28, 40, 28, f.x, f.y - 7, 20, 14);
      }
    }
    // particles
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, 1 - p.t / p.dur) * (p.spark ? 1 : 0.6);
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // V2: gold edge pulse while the PLAYER is boosting (brief V2 §3.4 —
  // "denyut gold di tepi layar"). Screen-space, drawn after the world.
  drawBoostGlow(ctx, on) {
    if (!on) return;
    const a = 0.10 + 0.08 * Math.sin(this.time * 4 * Math.PI); // 2 Hz
    ctx.save();
    ctx.strokeStyle = `rgba(255,196,66,${a.toFixed(3)})`;
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 1280 - 14, 720 - 14);
    ctx.restore();
  }

  // speed lines — V-08: only at frame edges, only above 90% top speed
  // FIX-ROUND (butir 2): while BOOSTING the threshold drops to 75%
  // top speed, so speed lines run for the whole boost instead of
  // only at its peak. Outside a boost the 90% rule is unchanged.
  drawSpeedLines(ctx, frac, boosting = false) {
    const thr = boosting ? 0.75 : 0.9;
    if (frac <= thr) return;
    const a = Math.min(0.35, (frac - thr) * 3 + (boosting ? 0.12 : 0));
    ctx.strokeStyle = `rgba(245,245,240,${a})`;
    ctx.lineWidth = 2;
    for (let k = 0; k < 10; k++) {
      const y = ((k * 137 + this.time * 900) % 720);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(60 + (k % 3) * 40, y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(1280, (y + 360) % 720); ctx.lineTo(1220 - (k % 3) * 40, (y + 360) % 720); ctx.stroke();
    }
  }

  drawConfetti(ctx) {
    for (const cf of this.confetti) {
      ctx.save(); ctx.translate(cf.x, cf.y); ctx.rotate(cf.rot);
      ctx.globalAlpha = Math.max(0, 1 - Math.max(0, cf.t - 1.7) / 0.5);
      ctx.fillStyle = cf.color; ctx.fillRect(-4, -2.5, 8, 5);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // big moment text — centre-top (640,200), stroke ink 4 px.
  // F-02: red/gold moments get a wider stroke (6 px) when the caller
  // passes scrim=true (OFF TRACK! over pure grass — see ENGINEERING_REPORT).
  // Q-06 MOMENT-SHIFT rule (Stage 8b): if the player car's screen
  // position (avoid) falls inside the moment rect (640±350, 200±45),
  // draw the moment at cy=470 instead — mid-screen, clear of every HUD
  // panel — so the text never hides the player car. Moments are never
  // delayed; they only move. Default position stays (640,200) per D-10.
  drawMoment(ctx, scrim = false, avoid = null) {
    const m = this.moment;
    if (!m) { this.momentCy = null; return; }
    let cy = LAYOUT.moment.cy;
    if (avoid && avoid.x > LAYOUT.moment.cx - 350 && avoid.x < LAYOUT.moment.cx + 350
      && avoid.y > cy - 45 && avoid.y < cy + 45) cy = 470;
    this.momentCy = cy;
    const a = m.t > m.dur - 0.3 ? Math.max(0, (m.dur - m.t) / 0.3) : 1;
    // FIX-ROUND (butir 2): BOOST! pops in — scale 1.3 -> 1.0 over the
    // first 0.15 s, then holds. Every other moment stays static.
    const scale = (m.text === 'BOOST!' && m.t < 0.15) ? 1.3 - (0.3 / 0.15) * m.t : 1;
    ctx.save(); ctx.globalAlpha = a;
    ctx.translate(LAYOUT.moment.cx, cy); ctx.scale(scale, scale);
    ctx.font = FONT(m.size); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = scrim ? 6 : 4; ctx.strokeStyle = C.ink;
    ctx.lineJoin = 'round';
    ctx.strokeText(m.text, 0, 0);
    ctx.fillStyle = m.color; ctx.fillText(m.text, 0, 0);
    ctx.restore(); ctx.textAlign = 'left';
  }

  // small system toast — panelled, y=280, below the moment zone (C-10/C-18)
  drawToast(ctx) {
    const t = this.toast;
    if (!t) return;
    const a = t.t > t.dur - 0.3 ? Math.max(0, (t.dur - t.t) / 0.3) : 1;
    ctx.save(); ctx.globalAlpha = a;
    ctx.font = FONT(18);
    const w = Math.min(484, Math.ceil(ctx.measureText(t.text).width) + 48);
    const x = 640 - w / 2, y = LAYOUT.toastY;
    ctx.fillStyle = 'rgba(20,21,26,0.92)';
    ctx.strokeStyle = (t.kind === 'warn' || t.kind === 'boost') ? C.gold : C.paper; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(x, y, w, 42, 10); ctx.fill(); ctx.stroke();
    ctx.fillStyle = C.paper; ctx.textAlign = 'center';
    ctx.fillText(t.text, 640, y + 28);
    ctx.restore(); ctx.textAlign = 'left';
  }
}
