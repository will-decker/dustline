# DUSTLINE

Carry the last working power cell through the ruins of a lunar radio telescope. Set your line before the crest. Once the wheels leave the ground you have a steady aim and no steering.

**[Play on this Mac](http://127.0.0.1:5189/)** while the local server is running · [Open the standalone game](DUSTLINE.html) · [Watch the new footage](proof/expansion/index.html)

**[Share the player kit](DUSTLINE-showcase.zip)** · [25-second gameplay reel](proof/expansion/showreel.mp4) · [Full-resolution photos](proof/expansion/stills/) · [Compare the same jump](proof/expansion/index.html#stations)

The kit contains the standalone game, the short reel, three in-game photographs, player instructions and credits. Extract it before playing. It works offline for all three solo drives. The link above opens the ZIP on this Mac. For an internet invitation, host the private room server separately.

The single HTML file includes the browser game, original models, terrain, sound, fonts and credits. Open it in a desktop browser with WebGL 2 and hardware acceleration. A mouse and headphones help. For a private match, use the server edition below.

## Choose a drive

| Mode | What to try |
| --- | --- |
| **Chase** | Drive 1,260 m to Relay 06. The first two gates top up the cell and bank a retry. Try the high ridge first. At the fallen dish, slow to about 44 km/h before the rise and turn right on landing to slip behind the rocks. At full speed, stay on the high line. Watch the other rover cross above the road at the last jump. |
| **Quick run** | The original 420 m sprint. Take the right crest to attack or follow the left bank for cover. Both lines can be driven without firing. |
| **1 v 1 duel** | Race the AI or a friend. Collect the loose cell and carry it through the lit blue gate. The active gate switches after every point. First to three wins. |

On a chase, each incoming hit costs 20% charge. A depleted cell, an overturn, leaving the course or missing a required gate ends the attempt. **Retry sector** returns to the last checkpoint. Press **R** for a fresh run.

In a duel, a pulse slows your rival and knocks the cell loose when they are carrying it. You can still steer while slowed. An airborne hit costs more time and the slowdown waits for wheel contact. Watch for the shield after pickups and hits. The former carrier has to wait briefly to reclaim a dropped cell. Driving through a gate empty-handed earns nothing.

## Controls

| Input | Action |
| --- | --- |
| W or ↑ | Start and accelerate |
| A, D or ←, → | Steer. Tap for small corrections at speed |
| S or ↓ | Slow and reverse |
| Space | Brake into a slide |
| Mouse and left button | Aim independently and tap or hold to pulse |
| Hold Q or right mouse | Look behind you |
| V | Switch between chase and cockpit view |
| R | Restart a run or recover in a duel. Recovery gives up the cell |
| P or Esc | Pause solo or open the live duel menu. A private match continues |
| M or F | Toggle sound or fullscreen |

Choose **Signal orange**, **Glacier blue**, **Sulfur yellow** or **Porcelain** on the title screen. The selection is local to the browser when storage is available. The functional colours for the rival, hazards and active gate stay consistent.

The game selects a highlight during play. Watch it in slow motion after the finish or skip with Space. **Save clip** records six seconds of the in-engine camera with game audio, locally, when browser capture is supported. Container and frame rate depend on the browser and device. The operating system's reduced-motion preference cuts camera motion and disables automatic replay and motion blur.

Choose **Photo** on the results screen to pause at the selected moment. Drag to orbit, scroll to change the lens, or use the zoom buttons. **Wide** switches to a tighter camera focused on your rover. Scrub through all six seconds or use the left and right arrow keys to step a frame at a time. WASD moves the camera, R resets it and Esc returns to the result. **Save PNG** renders the shot without the interface. A 16∶9 desktop view at 960 × 540 or above can export 3840 × 2160. Output dimensions follow the window shape and are capped for small displays and touch devices.

## Private rooms

[Download the server bundle](DUSTLINE-server.zip) and extract it. With Node.js 22, run `node server/game.mjs` from the extracted DUSTLINE directory. Dependencies are bundled. On the same computer, open [1 v 1 duel](http://127.0.0.1:5189/?mode=duel), select **Invite a friend** and open the link in another browser window. Join and wait for the countdown. Both players must vote for a rematch, which swaps ends.

For two computers on a trusted network, run `node server/game.mjs --lan --port 5190` and open the **network address printed by the server** before creating the invitation. A loopback address only works on the same computer. The simulation and room state live in memory. Internet play requires a reachable Node host supporting HTTPS and WebSockets. See [server instructions](server/PLAY.md). This project includes no public deployment, accounts or matchmaking.

## Build from source

From this directory with Node.js 22 and npm installed, run the following.

```sh
npm ci
npm test
npm run release
npm start
```

- `npm run dev` serves the Vite development build and room service on 5188.
- `npm run build` type-checks and creates `dist/`. The included baked assets suffice.
- `npm run offline` and `npm run package:server` use the production build. `npm run release` runs all three in order.
- `npm start` and `npm run preview` serve the built game and room service on loopback port 5189. `npm run lan` listens on the network at port 5190.

## Inspect and reproduce

[Playtest notes and limits](proof/expansion/PLAYTEST.md) · [Measurements](proof/expansion/checks/) · [Blender source and rebuild instructions](art/README.md) · [Sources and licenses](public/credits/SOURCES.md) · [First encounter archive](proof/index.html)

The game uses TypeScript, Three.js and a Rapier simulation at 120 Hz. The near terrain is hand-shaped and sampled from the same surface for driving and rendering. The distant hills adapt the [LROC Apollo 15 terrain model](https://data.lroc.im-ldi.com/lroc/view_rdr_product/NAC_DTM_APOLLO15). The original Blender scenes keep the wheel, suspension, pilot and cockpit pivots independent. [Paint settings](src/palette.ts) can be edited without rebuilding those scenes.

Use a local Chrome installation or set `BROWSER_PATH`. These examples write new evidence below `.cache/manual/` while the production server is running.

```sh
node scripts/check-ui.mjs http://127.0.0.1:5189/ .cache/manual/menu menu
node scripts/check-ui.mjs offline .cache/manual/file test
node scripts/live.mjs http://127.0.0.1:5189/ .cache/manual/chase chase 2 0 1920 88 save
node scripts/invite.mjs http://127.0.0.1:5189/ .cache/manual/room 1280 42 compete
node --import tsx scripts/trench-study.ts 12
node --import tsx scripts/duel-grip.ts 24
```

Real-time checks use keyboard and mouse input with `?audit` telemetry. Film captures use `?test` to step the game clock for every recorded frame and rebuild the sound from the matching Web Audio event stream. Movie frame rates measure export cadence. For performance use the real-time reports, captured separately.

### Capture another run

With the local preview running and FFmpeg on the path, capture the duel in Glacier blue. The command writes a continuous 1920 × 1080 movie with stereo sound, the control log and a selection of Photo mode exports to a separate working directory. It can take several minutes.

```sh
node scripts/feature-capture.mjs http://127.0.0.1:5189/ .cache/expansion/another-take duel 1920 60 0 sport 1 10 --photos
```

For the two other recordings, change the final arguments beginning at `duel` to `chase 1920 60 0 runner 0 12 --photos` or `quick 1920 60 0 pilot 0 12 --photos`. The paint index is the penultimate number. The last number is the interval between steering decisions, measured in 120 Hz physics steps. [The edit list](proof/expansion/checks/film/cut.json) records which parts of the complete drives appear in the short reel.

The [review](proof/expansion/index.html) uses the films and full-resolution photos in this project. It opens from disk. Open the **Player kit** ZIP to share the game and highlights without the development files.

