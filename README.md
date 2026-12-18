# DUSTLINE

Carry the last working power cell through the ruins of a lunar radio telescope. Set your line before the crest. Once the wheels leave the ground you have a steady aim and no steering.

- **Play in the browser:** [dustline-lunar.vercel.app](https://dustline-lunar.vercel.app/)
- **Run or save the single offline HTML file (16.77 MiB):** [DUSTLINE.html](https://dustline-lunar.vercel.app/DUSTLINE.html) · [GitHub Releases](https://github.com/will-decker/dustline/releases/latest)

`DUSTLINE.html` packs the entire game — Three.js renderer, Rapier 3D physics WASM, Blender GLB models, NASA LROC lunar terrain, procedural vacuum audio, fonts, and licenses — into one standalone file via [`scripts/offline.mjs`](scripts/offline.mjs). Save it locally and double-click it (`file://`): zero server, zero CDN, zero external network requests. Solo modes (Chase, Quick Run, AI Duel) run completely offline; private 1v1 online rooms require the optional Node WebSocket server below.

*Personal experiment — MIT licensed, feel free to fork, study, or build on it (not actively reviewing PRs right now).*

## Choose a drive

| Mode | What to try |
| --- | --- |
| **Chase** | Drive 1,260 m to Relay 06. The first two gates top up the cell and bank a retry. Try the high ridge first. At the fallen dish, slow to about 44 km/h before the rise and turn right on landing to slip behind the rocks, or hold full speed on the high line. Watch the other rover cross above the road at the last jump. |
| **Quick run** | The original 420 m sprint. Take the right crest to attack or follow the left bank for cover. Both lines can be driven without firing. |
| **1 v 1 duel** | Race the AI or a friend. Collect the loose cell and carry it through the lit blue gate. The active gate switches after every point. First to three wins. |

On a chase, each incoming hit costs 20% charge. A depleted cell, an overturn, leaving the course or missing a required gate ends the attempt. **Retry sector** returns to the last checkpoint. Press **R** for a fresh run.

In a duel, a pulse slows your rival and knocks the cell loose when they are carrying it. You can still steer while slowed. An airborne hit costs more time and the slowdown waits for wheel contact. Watch for the shield after pickups and hits.

## Controls

| Input | Action |
| --- | --- |
| `W` or `↑` | Start and accelerate |
| `A`, `D` or `←`, `→` | Steer (tap for small corrections at speed) |
| `S` or `↓` | Slow and reverse |
| `Space` | Brake into a slide |
| `Shift` | Overdrive Boost (charges from grounded drift, clean 4-wheel landings, and hits) |
| Mouse + left button | Aim independently and tap or hold to fire pulse |
| Hold `Q` or right mouse | Look behind you |
| `V` | Switch between chase and embodied cockpit view |
| `R` | Restart a run or recover in a duel (recovery gives up the cell) |
| `P` or `Esc` | Pause solo or open the live duel menu |
| `M` or `F` | Toggle sound or fullscreen |

Choose **Signal orange**, **Glacier blue**, **Sulfur yellow** or **Porcelain** on the title screen. After a run, watch the slow-motion highlight replay, save a local clip, or open **Photo** mode to orbit the camera, scrub frames, and export a 4K PNG.

*Desktop browser with WebGL 2 and hardware acceleration recommended (a mouse and headphones help).*

## How the 4.5-hour Gauntlet Loop worked

Inspired by Matt Shumer's `"1000x your game"` Gauntlet Loop prompt, DUSTLINE was iterated across **4 parallel waves** (4h 24m wall-clock) with **Gemini 4 Neon** orchestrating **21 persistent Codex 6.3 Astra builders** across disjoint worktrees and **9 anonymized blind A/B judge agents** scoring live gameplay captures and 48 kHz stereo audio against NASA Apollo 15/17 photography, *Forza Horizon 5*, *Deliver Us The Moon*, *Ad Astra*, and prior builds.

- Harness scripts: [`scripts/gauntlet-capture.mjs`](scripts/gauntlet-capture.mjs), [`scripts/gauntlet-blind.mjs`](scripts/gauntlet-blind.mjs)
- Full wave-by-wave engineering log & blind scoreboard: [`progress.md`](progress.md)

## Build from source & pack `DUSTLINE.html`

Requires Node.js 22+ and npm:

```sh
npm ci
npm test
npm run release
npm start
```

- `npm run dev` — Vite dev server + room service on `http://127.0.0.1:5188`
- `npm run build` — Type-check and build `dist/`
- `npm run offline` — Pack `dist/`, terrain `.bin` files, textures, Blender `.glb` meshes, fonts, and credits into standalone `DUSTLINE.html` (`scripts/offline.mjs`)
- `npm run package:server` — Build `DUSTLINE-server.zip` for private 1v1 rooms
- `npm run release` — Run `build`, `offline`, and `package:server` in order
- `npm start` — Serve the production build and local room server on `http://127.0.0.1:5189`

## Private 1v1 rooms

Static hosting supports all solo modes (Chase, Quick Run, AI Duel). For a private 1v1 human match, run `npm start` (or extract `DUSTLINE-server.zip` from Releases and run `node server/game.mjs`), open `http://127.0.0.1:5189/?mode=duel`, and choose **Invite a friend**. For LAN play, run `npm run lan` (`--lan --port 5190`). See [`server/PLAY.md`](server/PLAY.md).

## Sources & license

- Original code, Blender scenes (`art/`), shaders, and procedural Web Audio are licensed under the [MIT License](LICENSE).
- Distant lunar hills adapt the public-domain [NASA LROC Apollo 15 NAC DTM](https://data.lroc.im-ldi.com/lroc/view_rdr_product/NAC_DTM_APOLLO15); Earth uses NASA's Apollo 17 Blue Marble (`AS17-148-22727`).
- Full third-party runtime & font attributions live in [`public/credits/SOURCES.md`](public/credits/SOURCES.md) and are embedded directly inside `DUSTLINE.html`.
