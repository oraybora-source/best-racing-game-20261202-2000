/* EMBERLINE GP — HUD, menu, pause, results (Stage 8, racing-test-v1).
 * One job: everything drawn in screen space. Geometry is HUD_LAYOUT §1
 * and UI_KIT §2, verbatim; panels fully opaque (Q-04 fix, Stage 8b —
 * was alpha 235, D-09), hint bar 170. No gameplay logic — the caller
 * passes a plain view object.
 */
import { C, FONT, LAYOUT, PANEL_ALPHA, HINT_ALPHA, fmtTime, kmh } from './consts.js';
import { SKILL_DEFS, drawSkillGlyph } from './skills.js';

// V3 §4: the two skill slots (bottom-left, above the hint bar).
// v.skills = [{type, cooldown, active, popT, flashT}, x2] (player).
export function drawSkillSlots(ctx, v) {
  const S = LAYOUT.skillSlot;
  const keys = ['Q', 'E'];
  const slots = v.skills || [{ type: null }, { type: null }];
  for (let i = 0; i < 2; i++) {
    const s = slots[i] || { type: null };
    const x = S.x + i * (S.w + S.gap), y = S.y;
    const cx = x + S.w / 2, cy = y + S.h / 2;
    const pop = s.popT > 0 ? 1 + 0.15 * (s.popT / 0.25) : 1;
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(pop, pop); ctx.translate(-cx, -cy);
    const ready = s.type && (s.cooldown || 0) <= 0 && (s.active || 0) <= 0;
    const active = s.type && (s.active || 0) > 0;
    const cooling = s.type && (s.cooldown || 0) > 0;
    // Panel (ink opaque, like every HUD panel).
    ctx.fillStyle = `rgba(20,21,26,${PANEL_ALPHA / 255})`;
    ctx.beginPath(); ctx.roundRect(x, y, S.w, S.h, 10); ctx.fill();
    if (!s.type) {
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = C.grey; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(x, y, S.w, S.h, 10); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = C.grey; ctx.font = FONT(12); ctx.textAlign = 'center';
      ctx.fillText('EMPTY', cx - 10, cy + 4);
      ctx.textAlign = 'left';
    } else {
      const col = SKILL_DEFS[s.type].color;
      // Flash (replace / denied use): red-white blink 2x in 0.4 s.
      if (s.flashT > 0) {
        ctx.strokeStyle = Math.floor(s.flashT / 0.1) % 2 ? C.kerbR : C.paper;
        ctx.lineWidth = 3;
      } else if (active) {
        const a = 0.7 + 0.3 * Math.sin(v.time * 4 * Math.PI); // 2 Hz pulse
        ctx.strokeStyle = `rgba(255,196,66,${a.toFixed(2)})`; ctx.lineWidth = 3;
      } else if (ready) {
        ctx.strokeStyle = C.gold; ctx.lineWidth = 2;
      } else {
        ctx.strokeStyle = C.grey; ctx.lineWidth = 2;
      }
      ctx.beginPath(); ctx.roundRect(x, y, S.w, S.h, 10); ctx.stroke();
      drawSkillGlyph(ctx, s.type, x + 10, y + 12, 40, col, cooling ? 0.5 : 1);
      // V3-ENG deviation (reported): the 22 px cooldown number sits in
      // the middle of the slot (spec §4.1) and collides with the 14 px
      // name at the same x-band — Lampiran A shows the cooldown slot
      // with the number only. While cooling, the name is hidden (the
      // icon + big number + "3.2s" status still identify the skill).
      if (!cooling) {
        ctx.fillStyle = C.paper; ctx.font = FONT(14); ctx.textAlign = 'left';
        ctx.fillText(SKILL_DEFS[s.type].name, x + 58, y + 28);
      }
      if (active) {
        ctx.fillStyle = C.gold; ctx.font = FONT(12);
        ctx.fillText(`ACTIVE ${(s.active).toFixed(1)}s`, x + 58, y + 48);
        // Duration bar, 5 px, in the skill's colour (§4.1/§9.2).
        const frac = Math.max(0, Math.min(1, s.active / (s.type === 'shield' || s.type === 'big' ? 5 : 3.5)));
        ctx.fillStyle = col;
        ctx.fillRect(x + 8, y + S.h - 8, Math.round((S.w - 16) * frac), 5);
      } else if (cooling) {
        ctx.fillStyle = C.paper; ctx.font = FONT(12);
        ctx.fillText(`${(s.cooldown).toFixed(1)}s`, x + 58, y + 48);
        // Cooldown wipe from the TOP, height = remaining fraction (§4.1).
        const frac = Math.max(0, Math.min(1, s.cooldown / 4));
        ctx.fillStyle = 'rgba(10,10,14,0.65)';
        ctx.fillRect(x, y, S.w, S.h * frac);
        ctx.fillStyle = C.white; ctx.font = FONT(22); ctx.textAlign = 'center';
        ctx.fillText(`${(s.cooldown).toFixed(1)}`, cx, cy + 8);
        ctx.textAlign = 'left';
      } else {
        ctx.fillStyle = C.gold; ctx.font = FONT(12);
        ctx.fillText('READY', x + 58, y + 48);
      }
    }
    // Key badge, 22x22 top-right of the slot.
    const bx = x + 136, by = y + 8;
    ctx.fillStyle = ready || active ? C.gold : '#3E414A';
    ctx.beginPath(); ctx.roundRect(bx, by, 22, 22, 5); ctx.fill();
    ctx.fillStyle = ready || active ? C.ink : C.grey;
    ctx.font = FONT(16); ctx.textAlign = 'center';
    ctx.fillText(keys[i], bx + 11, by + 17);
    ctx.textAlign = 'left';
    ctx.restore();
  }
}

export function panel(ctx, x, y, w, h, alpha = PANEL_ALPHA, stroke = C.gold) {
  ctx.fillStyle = `rgba(20,21,26,${alpha / 255})`;
  ctx.strokeStyle = stroke; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill(); ctx.stroke();
}

function icon(ctx, sprites, key, x, y, s = 24) {
  const im = sprites[key];
  if (im) ctx.drawImage(im, x, y, s, s);
}

// ---------- racing HUD ----------
export function drawHUD(ctx, sprites, v) {
  const L = LAYOUT;
  // LAP + POS (top-left) — pulses red on the final lap when >5 s behind P1 (C-20)
  const pulse = v.lap === v.totalLaps && v.behindP1 > 5;
  const pulseA = pulse ? 200 + 60 * Math.sin(v.time * 4 * Math.PI) : PANEL_ALPHA;
  panel(ctx, L.lapPos.x, L.lapPos.y, L.lapPos.w, L.lapPos.h, pulseA, pulse ? C.kerbR : C.gold);
  icon(ctx, sprites, 'iconFlag', 28, 30);
  ctx.fillStyle = C.gold; ctx.font = FONT(18); ctx.textAlign = 'left';
  ctx.fillText('LAP', 58, 48);
  ctx.fillStyle = C.paper; ctx.font = FONT(30);
  ctx.fillText(`${v.lap}/${v.totalLaps}`, 118, 48);
  icon(ctx, sprites, 'iconPos', 28, 66);
  ctx.fillStyle = C.gold; ctx.font = FONT(18);
  ctx.fillText('POS', 58, 84);
  ctx.fillStyle = C.paper; ctx.font = FONT(30);
  ctx.fillText(`${v.pos}/4`, 118, 84);
  ctx.fillStyle = C.paper; ctx.font = FONT(14);
  ctx.fillText(v.gapLine, 28, 122);
  // NEXT chip (under LAP panel)
  panel(ctx, L.nextChip.x, L.nextChip.y, L.nextChip.w, L.nextChip.h, PANEL_ALPHA, C.teal);
  ctx.fillStyle = C.gold; ctx.font = FONT(14);
  ctx.fillText(`NEXT  ▸  ${v.nextCorner}`, 28, 178);
  // minimap + time (top-right)
  panel(ctx, L.minimap.x, L.minimap.y, L.minimap.w, L.minimap.h);
  drawMinimap(ctx, v, 1049, 28, 180, 120);
  ctx.fillStyle = C.paper; ctx.font = FONT(18); ctx.textAlign = 'center';
  ctx.fillText(`TIME  ${fmtTime(v.raceTime)}`, 1139, 176);
  ctx.textAlign = 'left';
  // speed (bottom-right) — number 46 px; reverse shows 0 + REVERSE + R (C-07)
  panel(ctx, L.speed.x, L.speed.y, L.speed.w, L.speed.h);
  icon(ctx, sprites, 'iconSpeed', 1026, 572);
  if (v.reverse) {
    ctx.fillStyle = C.kerbR; ctx.font = FONT(18);
    ctx.fillText('REVERSE', 1056, 592);
    ctx.fillStyle = C.paper; ctx.font = FONT(46);
    ctx.fillText('0', 1026, 644);
    ctx.fillStyle = C.kerbR;
    ctx.beginPath(); ctx.roundRect(1180, 574, 68, 24, 6); ctx.fill();
    ctx.fillStyle = C.paper; ctx.font = FONT(18); ctx.textAlign = 'center';
    ctx.fillText('R', 1214, 592); ctx.textAlign = 'left';
  } else {
    ctx.fillStyle = C.gold; ctx.font = FONT(18);
    ctx.fillText('SPEED', 1056, 592);
    ctx.fillStyle = C.paper; ctx.font = FONT(46);
    const numW = ctx.measureText(`${kmh(v.speed)}`).width;
    ctx.fillText(`${kmh(v.speed)}`, 1026, 644);
    ctx.font = FONT(18); ctx.fillStyle = C.gold;
    ctx.fillText('km/h', 1026 + numW + 8, 644);
  }
  const frac = Math.min(1, Math.abs(v.speed) / v.top);
  ctx.fillStyle = '#3E414A';
  ctx.fillRect(1030, 662, 218, 20);
  ctx.fillStyle = frac > 0.9 ? C.kerbR : frac > 0.7 ? C.yellow : C.teal;
  ctx.fillRect(1030, 662, Math.round(218 * frac), 20);
  // V3 §4: skill slots above the hint bar (bottom-left).
  drawSkillSlots(ctx, v);
  // hint bar (bottom-left, alpha 170 — not a reading panel)
  // V3 §5.2 (N1): 'belok' -> 'turn', 'rem' -> 'brake' + Q/E skills.
  // Width is measured, not fixed: bar.w = textW + 24 (§5.2).
  const hintText = 'W gas   S brake   A/D turn   SPACE drift   Q skill 1   E skill 2   P pause   R restart';
  ctx.fillStyle = C.paper; ctx.font = FONT(14);
  const hintW = Math.ceil(ctx.measureText(hintText).width) + 24;
  ctx.fillStyle = `rgba(20,21,26,${HINT_ALPHA / 255})`;
  ctx.fillRect(L.hint.x, L.hint.y, hintW, L.hint.h);
  ctx.fillStyle = C.paper;
  ctx.fillText(hintText, 28, 696);
}

export function drawMinimap(ctx, v, x, y, w, h) {
  const ctr = v.centre;
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const p of ctr) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  const sc = Math.min(w / (maxX - minX), h / (maxY - minY)) * 0.92;
  const ox = x + (w - (maxX - minX) * sc) / 2, oy = y + (h - (maxY - minY) * sc) / 2;
  const mp = p => [ox + (p.x - minX) * sc, oy + (p.y - minY) * sc];
  ctx.save();
  ctx.lineWidth = 8; ctx.lineJoin = 'round'; ctx.strokeStyle = C.teal;
  ctx.beginPath();
  ctr.forEach((p, i) => { const [px, py] = mp(p); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
  ctx.closePath(); ctx.stroke();
  // next segment glows gold, pulsing 2 Hz (B-06)
  const pulse = 0.6 + 0.4 * Math.sin(v.time * 4 * Math.PI);
  ctx.strokeStyle = `rgba(255,196,66,${pulse})`; ctx.lineWidth = 8;
  ctx.beginPath();
  for (let k = 0; k < 22; k++) {
    const [px, py] = mp(ctr[(v.playerIdx + k) % ctr.length]);
    k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.stroke();
  // finish marker (paper square at the finish index)
  const [fxp, fyp] = mp(ctr[v.finishIndex]);
  ctx.fillStyle = C.paper; ctx.fillRect(fxp - 5, fyp - 3, 10, 6);
  // V3 skill boxes: square in the box's CONTENT colour (active) /
  // dim hollow square (respawning). V2 behaviour was gold always.
  if (v.boxes) {
    for (const b of v.boxes) {
      const [bx, by] = mp({ x: b.x, y: b.y });
      const col = b.color || C.gold;
      if (b.active) {
        ctx.fillStyle = col; ctx.fillRect(bx - 4, by - 4, 8, 8);
        ctx.strokeStyle = C.ink; ctx.lineWidth = 1; ctx.strokeRect(bx - 4, by - 4, 8, 8);
      } else {
        ctx.strokeStyle = col; ctx.globalAlpha = 0.45; ctx.lineWidth = 1;
        ctx.strokeRect(bx - 4, by - 4, 8, 8);
        ctx.globalAlpha = 1;
      }
    }
  }
  for (const c of v.cars) {
    const [px, py] = mp({ x: c.x, y: c.y });
    ctx.beginPath(); ctx.arc(px, py, 6, 0, 7);
    ctx.fillStyle = c.color; ctx.fill();
    if (c.isPlayer) { ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 2; ctx.stroke(); }
  }
  ctx.restore();
}

// ---------- start lights ----------
// lit = number of red lights on (1..3); green = all three green (GO).
export function drawStartLights(ctx, lit, green = false, mini = false) {
  const L = LAYOUT.lights;
  const r = mini ? 14 : L.r;
  const ys = mini ? 104 : L.cy;
  const xs = mini ? [612, 640, 668] : L.centres;
  if (mini) panel(ctx, 580, 78, 120, 52);
  else {
    panel(ctx, L.x, L.y, L.w, L.h);
    ctx.fillStyle = C.paper; ctx.font = FONT(16); ctx.textAlign = 'center';
    ctx.fillText('GET READY…', 640, 152); ctx.textAlign = 'left';
  }
  for (let k = 0; k < 3; k++) {
    const on = green || k < lit;
    ctx.beginPath(); ctx.arc(xs[k], ys, r, 0, 7);
    ctx.fillStyle = green ? C.green : on ? C.kerbR : '#3E414A'; ctx.fill();
    if (on) {
      ctx.fillStyle = green ? 'rgba(46,204,113,0.35)' : 'rgba(214,48,49,0.35)';
      ctx.beginPath(); ctx.arc(xs[k], ys, r + 6, 0, 7); ctx.fill();
    }
    ctx.strokeStyle = C.ink; ctx.lineWidth = 3; ctx.stroke();
  }
}

// ---------- menu (scene, B-01) ----------
export function menuCards(v) {
  // 4 cards + RACE! — UI_KIT §2g geometry (y 610–702)
  const y = LAYOUT.cardsY, h = LAYOUT.cardH, gap = LAYOUT.gap, m = LAYOUT.margin;
  const cars = [
    { id: 'falcon', title: 'FALCON GT', sub: 'GRIP + ACCEL', color: C.ember, stat: 0.9 },
    { id: 'comet', title: 'COMET S', sub: 'TOP SPEED • DRIFT', color: C.teal, stat: 0.75 },
  ];
  const tracks = [
    { id: 'ember', title: 'EMBER CIRCUIT', sub: 'TECHNICAL • 2 HAIRPINS', color: C.gold },
    { id: 'comet', title: 'COMET RIDGE', sub: 'FAST • LONG STRAIGHT', color: C.gold },
  ];
  const list = [
    { ...cars[0], x: m, sel: v.car === 'falcon', kind: 'car' },
    { ...cars[1], x: m + LAYOUT.cardW + gap, sel: v.car === 'comet', kind: 'car' },
    { ...tracks[0], x: m + (LAYOUT.cardW + gap) * 2, sel: v.track === 'ember', kind: 'track' },
    { ...tracks[1], x: m + (LAYOUT.cardW + gap) * 3, sel: v.track === 'comet', kind: 'track' },
  ];
  const race = { x: m + (LAYOUT.cardW + gap) * 4, y, w: LAYOUT.raceW, h };
  return { cards: list.map(c => ({ ...c, y, w: LAYOUT.cardW, h })), race };
}

export function drawMenu(ctx, v) {
  const L = LAYOUT;
  // title panel (ink, opaque — never bare text on grass)
  panel(ctx, L.title.x, L.title.y, L.title.w, L.title.h);
  ctx.fillStyle = C.paper; ctx.font = FONT(54);
  ctx.fillText('EMBERLINE GP', 40, 84);
  ctx.fillStyle = C.gold; ctx.font = FONT(18);
  ctx.fillText(`2 CARS • 2 TRACKS • ${v.totalLaps} LAPS`, 42, 108);
  // menu hint bar
  ctx.fillStyle = `rgba(20,21,26,${HINT_ALPHA / 255})`;
  ctx.fillRect(L.menuHint.x, L.menuHint.y, L.menuHint.w, L.menuHint.h);
  ctx.fillStyle = C.paper; ctx.font = FONT(14);
  ctx.fillText('LEFT/RIGHT CAR  •  UP/DOWN TRACK  •  ENTER RACE', 36, 590);
  // cards + RACE!
  const { cards, race } = menuCards(v);
  for (const c of cards) {
    panel(ctx, c.x, c.y, c.w, c.h, c.sel ? PANEL_ALPHA : 200);
    if (c.sel) { ctx.strokeStyle = C.gold; ctx.lineWidth = 3; ctx.strokeRect(c.x, c.y, c.w, c.h); }
    ctx.fillStyle = c.color; ctx.font = FONT(22);
    ctx.fillText(c.title, c.x + 16, c.y + 36);
    if (c.kind === 'car') {
      ctx.fillStyle = C.paper; ctx.font = FONT(14);
      ctx.fillText(c.sub, c.x + 16, c.y + 62);
      ctx.fillStyle = '#3E414A'; ctx.fillRect(c.x + 16, c.y + 76, 188, 8);
      ctx.fillStyle = c.color; ctx.fillRect(c.x + 16, c.y + 76, Math.round(188 * c.stat), 8);
    } else {
      // Track miniature (FIX2, C11-03): the old 84x20 strip stretched
      // the track's true aspect (~1.5:1) into a 4.2:1 squiggle — a tiny
      // teal worm, unreadable. Now aspect-fit in an 84x46 box (4 px
      // line) with a gold finish marker, and the sub split into two
      // lines in the right column so the map has room to read.
      const bx = c.x + 12, by = c.y + 42, bw = 84, bh = 46;
      const asp = v.mini.aspect;
      const w = Math.min(bw, bh * asp), h = w / asp;
      const ox = bx + (bw - w) / 2, oy = by + (bh - h) / 2;
      ctx.strokeStyle = C.teal; ctx.lineWidth = 4; ctx.lineJoin = 'round';
      ctx.beginPath();
      v.mini.pts.forEach((p, i) => {
        const px = ox + p.x * w, py = oy + p.y * h;
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      });
      ctx.closePath(); ctx.stroke();
      const fx = ox + v.mini.finish.x * w, fy = oy + v.mini.finish.y * h;
      ctx.fillStyle = C.gold; ctx.fillRect(fx - 3, fy - 3, 6, 6);
      const parts = c.sub.split(' • ');
      ctx.fillStyle = C.paper; ctx.font = FONT(12);
      ctx.fillText(parts[0], c.x + 104, c.y + 56);
      if (parts[1]) ctx.fillText(parts[1], c.x + 104, c.y + 74);
    }
    if (c.sel) {
      // "★ SELECTED" as a gold tab on the card's top edge (never over text)
      ctx.fillStyle = C.gold;
      ctx.beginPath(); ctx.roundRect(c.x + c.w - 100, c.y - 9, 92, 18, 9); ctx.fill();
      ctx.fillStyle = C.ink; ctx.font = FONT(12); ctx.textAlign = 'center';
      ctx.fillText('★ SELECTED', c.x + c.w - 54, c.y + 4);
      ctx.textAlign = 'left';
    }
  }
  // RACE! — the one gold button on this screen
  ctx.fillStyle = v.raceHover ? '#FFCE6E' : C.gold;
  ctx.beginPath(); ctx.roundRect(race.x, race.y, race.w, race.h, 10); ctx.fill();
  ctx.fillStyle = C.ink; ctx.font = FONT(34); ctx.textAlign = 'center';
  ctx.fillText('RACE! ▶', race.x + race.w / 2, race.y + 58); ctx.textAlign = 'left';
  return { cards, race };
}

// ---------- pause ----------
export function drawPause(ctx, v) {
  const L = LAYOUT;
  ctx.fillStyle = 'rgba(20,21,26,0.31)'; // scrim, top band only (0–240)
  ctx.fillRect(0, 0, 1280, 240);
  panel(ctx, L.pause.x, L.pause.y, L.pause.w, L.pause.h);
  ctx.fillStyle = C.gold; ctx.font = FONT(36); ctx.textAlign = 'center';
  ctx.fillText('PAUSED', 640, 106);
  const btns = [
    { id: 'resume', label: 'RESUME', x: 400, gold: true },
    { id: 'restart', label: 'RESTART', x: 560, gold: false },
    { id: 'quit', label: 'QUIT', x: 720, gold: false },
  ].map(b => ({ ...b, y: 122, w: 140, h: 40 }));
  for (const b of btns) {
    if (b.gold) {
      ctx.fillStyle = C.gold;
      ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 8); ctx.fill();
      ctx.fillStyle = C.ink;
    } else {
      ctx.fillStyle = `rgba(20,21,26,${PANEL_ALPHA / 255})`;
      ctx.strokeStyle = C.paper; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.paper;
    }
    ctx.font = FONT(20); ctx.textAlign = 'center';
    ctx.fillText(b.label, b.x + b.w / 2, b.y + 27);
  }
  ctx.fillStyle = C.paper; ctx.font = FONT(14); ctx.textAlign = 'center';
  ctx.fillText('RESUME  →  1.2s MINI-COUNTDOWN', 640, 188);
  ctx.textAlign = 'left';
  return btns;
}

// ---------- results ----------
export function drawResults(ctx, v) {
  const L = LAYOUT;
  panel(ctx, L.results.x, L.results.y, L.results.w, L.results.h);
  const x0 = L.results.x + 16, x1 = L.results.x + L.results.w - 16;
  ctx.fillStyle = C.gold; ctx.font = FONT(20);
  ctx.fillText(`RESULTS — ${v.trackName}`, x0, 156);
  ctx.strokeStyle = C.gold; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x0, 166); ctx.lineTo(x1, 166); ctx.stroke();
  ctx.font = FONT(19);
  v.rows.forEach((r, i) => {
    const y = 200 + i * 30;
    ctx.fillStyle = i === 0 ? C.gold : C.paper;
    ctx.textAlign = 'left';
    ctx.fillText(`${i + 1}. ${r.name}`, x0, y);
    ctx.textAlign = 'right';
    ctx.fillText(`${r.time} ${r.gap}`, x1, y);
    ctx.textAlign = 'left';
  });
  ctx.strokeStyle = C.gold; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x0, 302); ctx.lineTo(x1, 302); ctx.stroke();
  ctx.fillStyle = C.teal; ctx.font = FONT(18);
  ctx.fillText('BEST LAP', x0, 330);
  ctx.fillText(`${fmtTime(v.bestLap)}  ★`, x0 + 140, 330);
  ctx.fillStyle = C.paper;
  ctx.fillText('TOTAL TIME', x0, 358);
  ctx.fillText(fmtTime(v.totalTime), x0 + 140, 358);
  const btns = [
    { id: 'again', label: 'RACE AGAIN', x: x0, y: 380, w: 352, h: 48, gold: true },
    { id: 'change', label: 'CHANGE CAR / TRACK', x: x0, y: 440, w: 352, h: 48, gold: false },
  ];
  for (const b of btns) {
    if (b.gold) {
      ctx.fillStyle = C.gold;
      ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 8); ctx.fill();
      ctx.fillStyle = C.ink;
    } else {
      ctx.fillStyle = `rgba(20,21,26,${PANEL_ALPHA / 255})`;
      ctx.strokeStyle = C.paper; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 8); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.paper;
    }
    ctx.font = FONT(20); ctx.textAlign = 'center';
    ctx.fillText(b.label, b.x + b.w / 2, b.y + 31);
    ctx.textAlign = 'left';
  }
  // finish pill, bottom-left
  panel(ctx, L.finishPill.x, L.finishPill.y, L.finishPill.w, L.finishPill.h);
  ctx.fillStyle = C.gold; ctx.font = FONT(18); ctx.textAlign = 'center';
  ctx.fillText(`FINISH — ${v.trackName}`, 184, 680);
  ctx.textAlign = 'left';
  return btns;
}
