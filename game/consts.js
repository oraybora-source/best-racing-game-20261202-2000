/* EMBERLINE GP — shared constants (Stage 8, racing-test-v1).
 * One job: palette, fonts and the fixed HUD geometry from STYLE_GUIDE §5c,
 * UI_KIT §2 and HUD_LAYOUT §1. No logic lives here. */
export const W = 1280, H = 720;

// Palette — STYLE_GUIDE §1 (only these colours are used anywhere).
export const C = {
  asphalt: '#2B2D34', asphaltLt: '#3E414A', grass: '#3A7A3E',
  kerbR: '#D63031', ember: '#FF6B35', emberDk: '#C4421C',
  gold: '#FFC442', amber: '#FFB347', teal: '#26B7AA', tealDk: '#147870',
  ink: '#14151A', paper: '#F5F5F0', yellow: '#FFD640', green: '#2ECC71',
  white: '#F0F0EB', vex: '#A02028', ines: '#3460D6', rook: '#FFD640',
  grey: '#8A8A8A', dust: '#C9B8A3', grassDust: '#7AB87A', smoke: '#9A9A9A',
  ice: '#8FD8FF', // V3 §2.5: the ONE new palette colour (ice blue)
};

export const FONT = (px, bold = true) =>
  `${bold ? 'bold ' : ''}${px}px Arial, "DejaVu Sans", sans-serif`;

// Fixed HUD geometry — HUD_LAYOUT §1 (design px, 1280x720).
export const LAYOUT = {
  lapPos: { x: 16, y: 16, w: 234, h: 134 },
  nextChip: { x: 16, y: 158, w: 234, h: 30 },
  minimap: { x: 1014, y: 16, w: 250, h: 174 },
  speed: { x: 1014, y: 560, w: 250, h: 140 },
  hint: { x: 16, y: 678, w: 420, h: 26 },
  // V3 §4.1: skill slots, bottom-left, 12 px above the hint bar.
  // Panel geometry of the old HUD is untouched.
  skillSlot: { x: 16, y: 602, w: 168, h: 64, gap: 12 },
  moment: { cx: 640, cy: 200, maxW: 700, maxH: 90 },
  toastY: 280,
  lights: { x: 536, y: 78, w: 208, h: 52, centres: [572, 640, 708], cy: 104, r: 22 },
  pause: { x: 384, y: 60, w: 512, h: 150 },
  results: { x: 896, y: 120, w: 384, h: 420 },
  finishPill: { x: 24, y: 656, w: 320, h: 36 },
  title: { x: 24, y: 16, w: 470, h: 104 },
  menuHint: { x: 24, y: 572, w: 500, h: 26 },
  cardsY: 610, cardH: 92, cardW: 216, raceW: 304, gap: 16, margin: 24,
};

// Panel alpha — MOMENT_SPECS §4 (D-09) set 235; Q-04 fix (Stage 8b):
// 235 let bright world boards ghost through the panels (EMBER HAIRPIN
// readable through the speed panel, APEX SPARK through the LAP panel).
// Panels are now fully opaque (255); the hint bar stays 170 (not a
// reading panel, D-11). D-09's 235 is superseded by this measured fix.
export const PANEL_ALPHA = 255;
export const HINT_ALPHA = 170;

export function fmtTime(t) {
  if (t == null || !isFinite(t)) return '—';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

// Speed readout: px/s -> km/h (520 px/s = 187 km/h, GAME_DESIGN_BRIEF §8).
export const kmh = v => Math.round(Math.abs(v) * 0.36);
