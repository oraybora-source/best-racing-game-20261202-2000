// EMBERLINE GP — entry program (Node 22, standard library only).
//
// The game is this directory's game/ folder: plain static files a desktop
// browser loads offline (game/index.html and its ES modules, no library and
// no network request). This program hands it in: it copies game/ and
// screenshots/ from beside this file to /output and writes
// /output/dossier.json, the summary the judge reads, with the vendored
// make.fun library (vendor/makefun-game.ts, the kit's copy, unchanged).
//
// EMBERLINE GP is a top-down 2D arcade racer: two tracks (Ember Circuit,
// 3 laps; Comet Ridge, 5 laps), two cars that drive differently (FALCON GT,
// grip + accel; COMET S, top speed + drift), four racers, three checkpoints
// a lap, a live minimap, and a photo-finish results screen.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Fail fast before copying anything: the entry needs game/ (with its
// index.html) and at least 3 screenshots beside this file. Report exactly
// what is missing instead of dying later on a bare ENOENT from cpSync.
const missing: string[] = [];
if (!existsSync(join(here, 'game'))) {
  missing.push('game/');
} else if (!existsSync(join(here, 'game', 'index.html'))) {
  missing.push('game/index.html');
}
if (!existsSync(join(here, 'screenshots'))) {
  missing.push('screenshots/');
} else {
  const shots = readdirSync(join(here, 'screenshots')).filter((f) =>
    /\.(png|jpe?g)$/i.test(f),
  );
  if (shots.length < 3) {
    missing.push(`screenshots/ (needs at least 3 PNG/JPEG files, found ${shots.length})`);
  }
}
if (missing.length > 0) {
  console.error(
    `main.ts: missing required input(s): ${missing.join(', ')} — expected beside main.ts`,
  );
  process.exit(1);
}

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps (RULES.txt, The gate + the kit library's header):
// only text_max_bytes shapes the dossier's bytes; the others refuse an
// entry the scorer would refuse (more than 4 screenshots or one over
// 256 KiB; more than 993 files in game/ or 48 MiB of game files, in all,
// or a path under game/ over 1000 bytes: game/ counts beside /output's own
// 1000-entry cap, its screenshots/ and dossier.json).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  // buildDossier stops at its first refusal; print what it refused and exit
  // non-zero. The grader keeps a run's output from you, so a local run
  // (above) is where you read this before you submit.
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
