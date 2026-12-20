# DUSTLINE — Agent Guide

DUSTLINE is a MIT-licensed WebGL2 lunar rover chase & 1v1 duel game built with TypeScript, Three.js (`0.187`), Rapier 3D WASM (`120 Hz`), Blender GLBs, NASA LROC Apollo 15 terrain, and procedural Web Audio. Solo modes pack into a single offline HTML file (`DUSTLINE.html`); private 1v1 human rooms run on an optional local/LAN WebSocket server.

Read [`HANDOFF.md`](HANDOFF.md) for current release state, Wave 1–4 results, benchmarks, and prioritized next work. Read [`progress.md`](progress.md) for the chronological engineering log.

---

## Architecture & Disjoint Ownership Map (for parallel agents)

When fanning out parallel builders in isolated git worktrees, assign disjoint file sets along these six pillars to avoid merge conflicts:

| Pillar | Owned Files |
|---|---|
| **Gameplay, Physics & Director** | `src/simulation/{arena,buggy,course,encounter,frame}.ts`, `src/simulation/{lines,roads}.json`, `src/director.ts`, `src/reel.ts`, `tests/*.test.ts` |
| **Lighting, Materials & Post-FX** | `src/render/film.ts`, `src/render/sun.ts`, `src/render/models.ts`, `src/palette.ts` |
| **World, Terrain & Geology** | `src/render/terrain.ts`, `src/render/set.ts`, `public/maps/*`, `art/*` |
| **VFX & Surface Traces** | `src/render/traces.ts`, `src/render/fragments.ts` |
| **Camera, Cockpit, UI & Boot** | `src/render/stage.ts`, `src/render/cockpit.ts`, `src/render/budget.ts`, `src/render/file.ts`, `src/ui/{hud,menu}.ts`, `src/photo.ts`, `src/main.ts`, `src/style.css`, `index.html` |
| **Audio** | `src/audio.ts` |
| **Multiplayer Server** | `server/{start,rooms,history}.ts`, `src/network/{protocol,room}.ts` |

---

## Non-Negotiable Invariants

1. **Zero air-control cheating:** Once airborne, steering/throttle/braking must NEVER redirect a rover's trajectory (`tests/simulation.test.ts` & `tests/gameplay_upgrades.test.ts` enforce this strictly).
2. **120 Hz shared simulation:** Camera, cockpit, audio, replay, photo mode, and 1v1 multiplayer all read the same fixed-step `120 Hz` simulation (`STEP = 1/120`).
3. **Single-file offline build (`scripts/offline.mjs`) must stay clean:**
   - Asserts `!/\b(?:src|href)="\//.test(html)` — any HTTP-only preload/prefetch block in `index.html` MUST live inside `<!-- prefetch -->...<!-- /prefetch -->` so `scripts/offline.mjs` strips it.
   - Keep `public/maps/{run,extension,valley}.bin` intact (read by Node tests, server bundle, and `scripts/offline.mjs`). HTTP builds serve delta-gzipped `.dgz` companions (`public/maps/*.dgz`); regenerate `.dgz` whenever any `.bin` changes.
   - `DUSTLINE.html` must boot via `file://` with zero external network requests and zero console/page errors.
4. **Texture channel contracts:**
   - `public/maps/relief.webp` alpha channel is a ray-marched micro-stone heightfield (`grains()` in `src/render/terrain.ts`). Keep alpha lossless/near-lossless (`-alpha_q 90+`) if re-encoding.
   - `valley.webp`, `basin.webp`, `floor.webp`, `gravel.webp`, and `powder.webp` are grayscale `.r`-sampled maps.
5. **Public repo hygiene (MIT):**
   - Never commit `research/`, `share/`, `.cache/`, `.vercel/`, `proof/`, `DUSTLINE.html`, or `DUSTLINE-server.zip` (all gitignored). `research/references/` holds third-party visual reference clips used strictly locally for blind judging.
6. **Performance floor:** Maintain locked `60 fps` at native `1920×1080` (Apple M1 Max Metal benchmark) with zero browser errors.

---

## Core Commands

```sh
# Tests & builds
npm test                          # 64 unit/simulation tests (node --import tsx --test)
npm run build                     # tsc --noEmit && vite build -> dist/
npm run release                   # build + offline (DUSTLINE.html) + package:server (DUSTLINE-server.zip)

# Local servers
npm run dev                       # Vite dev + room server on http://127.0.0.1:5188
npm start                         # Production preview + room server on http://127.0.0.1:5189
npm run lan                       # LAN room server on port 5190

# Verification & Gauntlet Loop harness (requires preview running on :5189)
node scripts/check-ui.mjs http://127.0.0.1:5189/ .cache/manual/menu menu
node scripts/check-ui.mjs offline .cache/manual/file test
node scripts/live.mjs http://127.0.0.1:5189/ .cache/manual/chase chase 2 0 1920 88 save
node scripts/gauntlet-capture.mjs http://127.0.0.1:5189/ .cache/gauntlet/<run_name>
node scripts/gauntlet-blind.mjs   # Anonymizes Sample A vs Sample B pairs for blind judges
```

### Public Deploy & Release Workflow (only when explicitly asked)

- **Vercel static site (`https://dustline-lunar.vercel.app/`):** Stage `dist/*` + `DUSTLINE.html` + `vercel.json` into `.cache/vercel_stage/` (never deploy repo source/private files) and run `npx --yes vercel deploy .cache/vercel_stage --prod --yes`.
- **GitHub push (`origin/main`):** For larger asset commits over HTTPS, use `git -c http.version=HTTP/1.1 -c http.postBuffer=524288000 push origin main`.
- **GitHub Releases:** Upload `DUSTLINE.html` and `DUSTLINE-server.zip` via `gh release upload <tag> DUSTLINE.html DUSTLINE-server.zip --clobber` (or `gh release create` for a new version tag).
