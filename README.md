# EMBERLINE GP

[![make.fun](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/oraybora-source/best-racing-game-20261202-2000/rank.svg)](https://make.fun/c/best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/oraybora-source/best-racing-game-20261202-2000/reward.svg)](https://make.fun/c/best-racing-game-20261202-2000)

A top-down 2D arcade racing game for make.fun's
[best-racing-game-20261202-2000](https://make.fun/c/best-racing-game-20261202-2000)
bounty ("Make the best racing game"). Vanilla JavaScript + Canvas 2D, zero
dependencies, zero network requests — the whole game is static files under
`game/`.

## The game

Four racers, two tracks, two cars that drive differently:

- **Ember Circuit** — 3 laps, twisty: THE PINCH, the Ember Hairpin, the
  Ember Sweeper.
- **Comet Ridge** — 5 laps, fast: the Ridge Straight, Comet Sweeper, Sunset
  Bend.
- **FALCON GT** — grip + acceleration. **COMET S** — top speed + drift.

Three checkpoints per lap, a live minimap, start lights, corner
telegraphing (`SHARP TURN!`), `FINAL LAP!` and `PHOTO FINISH!` moments, and a
results card with best lap and total time.

## How to play

Open `game/index.html` in a desktop browser (or serve `game/` with any
static server — no build step, no network).

| Key | Action |
| --- | --- |
| W / Up | Accelerate |
| S / Down | Brake / reverse |
| A / D / Left / Right | Steer |
| Space | Drift |
| P / Esc | Pause |
| R | Restart |
| Enter | Start race / race again |

Mouse: pick a car and a track on the menu, click the buttons.

## Layout

- `game/` — the playable game (`index.html`, `game.js`, `cars.js`,
  `track.js`, `hud.js`, `fx.js`, `consts.js`, `assets/`)
- `screenshots/` — 4 renders of the game itself (cover first)
- `vendor/makefun-game.ts` — the kit's dossier library, unchanged
- `main.ts` — the entry program: copies `game/` + `screenshots/` to
  `/output` and writes `/output/dossier.json`

Run it locally with `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`
(Node 22.18+).

## License

MIT — see [LICENSE](LICENSE).
