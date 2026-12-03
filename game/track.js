/* EMBERLINE GP — track geometry (Stage 8, racing-test-v1).
 * One job: load one of the two Stage 5 track datasets and answer every
 * geometric question about it (nearest centreline point, tangent,
 * arc-length lookups, curvature ahead, checkpoint positions, flag
 * anchors, board names). No rendering, no physics.
 *
 * Centreline samples are NOT uniform in arc length, so distance along
 * the track is always the stored `s` value, never idx/NL*LAP.
 */
import { TRACK as EMBER } from './assets/track_data_ember.js';
import { TRACK as COMET } from './assets/track_data_comet.js';

export const TRACK_NAMES = { ember: 'EMBER CIRCUIT', comet: 'COMET RIDGE' };

export class Track {
  constructor(key) {
    this.key = key;
    const T = key === 'comet' ? COMET : EMBER;
    this.name = TRACK_NAMES[key];
    this.world = T.world;
    this.trackWidth = T.trackWidth;
    this.lapLength = T.lapLength;
    this.finishIndex = T.finishIndex;
    this.centre = T.centre;
    this.NL = T.centre.length;
    this.boards = T.boards;
    this.flags = T.flags;
    this.grandstands = T.grandstands;
    this.finishS = T.centre[T.finishIndex].s;
    // checkpoints as arc distance since the finish line, sorted
    this.cpRel = T.checkpoints
      .map(i => (T.centre[i].s - this.finishS + this.lapLength) % this.lapLength)
      .sort((a, b) => a - b);
    // local curvature: |angle change| over ~5 samples ahead
    this.turn = this.centre.map((_, i) => {
      const a1 = this.tangentAt(i).ang, a2 = this.tangentAt((i + 5) % this.NL).ang;
      let d = a2 - a1;
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      return Math.abs(d);
    });
    // arc position of every board (for the NEXT chip)
    this.boardS = this.boards.map(b => {
      const n = this.nearestIdx(b.x, b.y, null);
      return { ...b, s: this.centre[n.i].s };
    });
  }

  tangentAt(i) {
    const a = this.centre[(i - 1 + this.NL) % this.NL];
    const b = this.centre[(i + 1) % this.NL];
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1;
    return { x: dx / L, y: dy / L, ang: Math.atan2(dy, dx) };
  }

  nearestIdx(x, y, hint) {
    let best = hint ?? 0, bd = 1e18;
    const span = hint == null ? this.NL : 60;
    for (let k = 0; k < span; k++) {
      const i = hint == null ? k : (hint + k - 30 + this.NL * 2) % this.NL;
      const dx = this.centre[i].x - x, dy = this.centre[i].y - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = i; }
    }
    return { i: best, dist: Math.sqrt(bd) };
  }

  idxAtS(s) {
    const t = ((s % this.lapLength) + this.lapLength) % this.lapLength;
    let best = 0, bd = 1e18;
    for (let i = 0; i < this.NL; i++) {
      const d = Math.abs(this.centre[i].s - t);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  sOf(idx) { return this.centre[idx].s; }

  // World position of the centreline at arc position s (V2 boost boxes).
  pointAtS(s) { return this.centre[this.idxAtS(s)]; }

  maxTurnAhead(idx, n) {
    let m = 0;
    for (let k = 0; k < n; k++) m = Math.max(m, this.turn[(idx + k) % this.NL]);
    return m;
  }

  // distance from a world point to the centreline (for Q2-style checks)
  distToCentreline(x, y) {
    let best = 1e18;
    for (let i = 0; i < this.NL; i++) {
      const a = this.centre[i], b = this.centre[(i + 1) % this.NL];
      const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy;
      const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / L2));
      const d = Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
      if (d < best) best = d;
    }
    return best;
  }

  // Name of the next named corner ahead of arc position r (NEXT chip).
  nextCornerName(r) {
    let best = null, bestD = 1e18;
    for (const b of this.boardS) {
      if (b.kind !== 'corner') continue;
      const d = (b.s - this.finishS - r + this.lapLength * 2) % this.lapLength;
      if (d < bestD) { bestD = d; best = b; }
    }
    return best ? { name: best.name, dist: bestD } : null;
  }

  // Wall marker (FIX2, C-15): the invisible wall clamps cars at 160 px
  // from the centreline (V2: was 135 — the wall sits 80 px outside the
  // 160 asphalt edge, same relationship as v1), but nothing in the world
  // showed it — the Critic hit it with no visual warning before the
  // SCRAPE! toast. The wall is drawn as a dashed fence line + posts at
  // 153 px offset (V2: was 128 — 73 px outside the asphalt edge, 7 px
  // inside the clamp, same as v1), in world space under the cars. Runs
  // break where the line would cross a board rect (a line through board
  // text would read as a defect); it passes behind trees/stands, which
  // reads as a fence behind them. Cached per track (geometry never
  // changes). V2 note: the fence now breaks around the DUNE VIEW board
  // (edge 148.7 < 153) — by design, same class as the v1 gaps.
  wallRuns() {
    if (this._wallRuns) return this._wallRuns;
    const OFF = 153, STEP = 2;
    const runs = [];
    for (const side of [1, -1]) {
      let run = [];
      const flush = () => { if (run.length > 1) runs.push(run); run = []; };
      for (let i = 0; i < this.NL; i += STEP) {
        const p = this.centre[i];
        const t = this.tangentAt(i);
        const x = p.x - t.y * OFF * side, y = p.y + t.x * OFF * side;
        const blocked = this.boards.some(b =>
          Math.abs(x - b.x) < b.w / 2 + 15 && Math.abs(y - b.y) < b.h / 2 + 15);
        if (blocked) flush();
        else run.push([x, y]);
      }
      flush();
    }
    this._wallRuns = runs;
    return runs;
  }

  finishPoint() { return this.centre[this.finishIndex]; }
}
