# DUSTLINE — Project Handoff

*Last updated: 2026-12-20 · `main` HEAD: `4955f7d` (synced with `origin/main`)*

---

## Current Live State

- **Public MIT GitHub repo:** https://github.com/will-decker/dustline
- **Live playable web build:** https://dustline-lunar.vercel.app/
- **Direct single offline HTML file (`16.77 MiB`):** https://dustline-lunar.vercel.app/DUSTLINE.html
- **GitHub Release (`v0.3.0-gauntlet`):** https://github.com/will-decker/dustline/releases/tag/v0.3.0-gauntlet (`DUSTLINE.html` `16.77 MiB` + `DUSTLINE-server.zip` `15.98 MiB`)

### Verified Quality & Performance Baseline (`4955f7d`)

- **Tests:** `64 / 64` passing (`npm test`, ~6 s).
- **Gameplay performance (1080p native, M1 Max Metal):**
  - Production web Chase (4,690 frames): **60.00 fps** (`16.7 ms` median, `17.4 ms` p95, `26.3 ms` max, zero downscaling, 0 errors).
  - Standalone offline `DUSTLINE.html` via `file://` (1920×1080): **60.86 fps** (`16.7 ms` median, `16.8 ms` p95, 0 errors, 0 external network requests).
- **Cold & warm load performance (`https://dustline-lunar.vercel.app/`):**
  - Warm CDN (fresh browser context, no cache): **1.45 s** to interactive `START CHASE` (down from `3.13 s`, **2.16× faster**).
  - Cold CDN first hit: **2.83 s** (down from `8.25 s`, **2.91× faster**).
  - Phone touch (`390×844`): **1.45 s**, 0 errors.
  - Live `/DUSTLINE.html`: **1.84 s** (`file://` local: **1.78 s**), 0 errors.
  - Wire transfer: **11.55 MB** (down from `17.39 MB`, **−33.6%** via WebP optimization + delta-gzipped `.dgz` heightmaps + `<head>` prefetch + direct Int16 `surveyMap` / `highlands` CPU optimization + deferred cockpit warmup).

---

## What Was Done So Far

### 1. Four-Wave Gauntlet Loop (`Waves 1–4`, ~4h 24m)
- Orchestrated **21 disjoint Codex (`gpt-6.3-astra`, `persistent`) worktree builders** + **9 anonymized blind A/B judges** (frames + 48 kHz stereo audio) comparing live captures against *Ad Astra*, *Deliver Us The Moon*, *Forza Horizon 5*, NASA Apollo 15/17 photos, and prior builds.
- **Blind scoreboard progression (`v0.2.0 → Wave 4`):**
  - vs `v0.2.0` baseline: `59.5 → 76.8` (**+17.3 pts**); swept every prior wave (Wave 4 beat Wave 3 `76.8 vs 68.5`, 6/6 categories).
  - Dish Crater vs *Forza Horizon 5*: `50.0 → 76.2` (**+26.2 pts**, blind Audio win `7.9 vs 7.4`).
  - Cockpit vs *Forza Horizon 5*: **`65.0 vs 59.7`** (blind win).
  - Chase vs *Deliver Us The Moon*: `57.0 → 69.5` (W3) / `68.7` (W4) (blind wins on Lunar Terrain `7.0 vs 6.9` & Vehicle Craft `7.7 vs 7.2`).
  - Dish still vs NASA Apollo 15 photo: `56.0 → 68.2` (**+12.2 pts**; Hardware Craft `7.8 vs 7.4` in W3).
- **Key features added across the 6 pillars:** Overdrive Boost (`Shift`) capacitor & surges, clean 4-wheel landings, near-misses, combos, air-hit hitstop, living per-wheel suspension & `+15.6° → -10.2°` ballistic flight pitch, 1.86–2.6 s multi-stage rival recovery, 4-level Dual-Kawase HDR bloom + AgX + Vogel PCF shadows, hard-vacuum lighting (twin 28 m headlamps, zero sky cones), persistent rival lamp blackouts & scorch, highland/mare geology + fractured talus + full-rim DS-04 Dish, 49k GPU particles + organic 3D sunlit tire berms + camera-safe 3D basalt clods, wheel-height launch sweep + embodied cockpit + OLED telemetry, and torque-driven vacuum audio (`-30 dBFS` airborne freewheel/breath continuity → 19 dB touchdown slam).

### 2. Boot & Payload Optimization (`4955f7d`)
- Compressed WebP ground maps (`9.28 MB → 4.59 MB`, keeping `relief.webp` alpha bit-exact `MAE = 0.00`) and converted `earth.jpg` → `earth.webp`.
- Added bit-verified delta-gzipped `.dgz` heightmaps (`public/maps/{run,extension,valley}.dgz`) decoded via `DecompressionStream('gzip')` for HTTP while retaining `.bin` for Node tests and `scripts/offline.mjs`.
- Added early `<head>` prefetching (stripped automatically for `DUSTLINE.html`), direct integer-grid `surveyMap()` lookup, hoisted `strataCorner` / `highlands()` inner loop, pre-allocated `tileIndex()` `Uint16Array`, real boot progress bar, and deferred `stage.warmDeferred()` cockpit warmup.

### 3. Open-Source Release & Media Artifacts
- Added MIT [`LICENSE`](LICENSE), cleaned `.gitignore`, removed `research/` from tracking, deployed to Vercel, published public GitHub repo + `v0.3.0-gauntlet` release.
- Local gitignored media artifacts available on disk (not pushed to git):
  - `share/DUSTLINE-gauntlet-before-after-X.mp4` (`28.4 s`, 1080p30, `-14.03 LUFS`)
  - `share/DUSTLINE-wave4-showcase-X.mp4` (`26.0 s`, 1080p30, `-14.05 LUFS`)
  - `share/threads-reply-blurred.png`
  - `.cache/gauntlet/before_after_v0_vs_w4.png` and `.cache/gauntlet/wave4_unified/*`
  - `research/references/*` (third-party visual references — keep local/gitignored)

---

## Known Gaps & High-Leverage Next Priorities

If picking up DUSTLINE for **Wave 5** or turning this vertical slice into a deeper game, start here:

1. **Wave 4 Blind Judge A diagnostic fix (quick surgical audio win):**
   - In `src/audio.ts`, airborne pulse shots fired during the quiet mid-flight vacuum window (`13.8 s` / `15.9 s` in Wave 4 capture) sounded too bright/external, pulling Judge A's Audio score down (`7.2 → 6.2`) while every visual dimension climbed. Muffling airborne weapon discharges into internal chassis/suit-conducted low-pass thumps should immediately lift our Chase score into **71–75+** territory (within striking distance of beating *Deliver Us The Moon* `75.5` blind outright).
2. **Deeper game loop (addressing "vertical slice / prototype" feedback):**
   - Add a second/third lunar course or loopable time-trial / sector-medal progression (Bronze/Silver/Gold + local ghost replay or shareable best-time challenge URL, similar to FOLD).
   - Add escalating Chase difficulty / endless relay sectors or rival AI archetypes.
3. **Public multiplayer hosting:**
   - Currently static hosting (Vercel) supports all solo modes; private 1v1 human rooms require running `DUSTLINE-server.zip` (`server/game.mjs`) on a WebSocket-capable Node host (Fly.io / Railway / Render) and wiring the client room endpoint.
4. **Mobile touch ergonomics & arcade distribution:**
   - Real-device phone playtest of steering/aim/boost touch controls (only Chromium touch emulation has been tested so far).
   - Optional clean `dist/` ZIP export for **SpawnPad (`spawnpad.gg`)** or **itch.io** discovery.

---

## How to Run Another Gauntlet Wave

1. Confirm `npm test` passes and start preview server: `npm start` (`http://127.0.0.1:5189/`).
2. Fan out parallel builders in isolated git worktrees using the disjoint file ownership table in [`AGENTS.md`](AGENTS.md).
3. Merge each finished branch to `main`, run `npm test && npm run build` after each merge.
4. Capture fresh showcase footage: `node scripts/gauntlet-capture.mjs http://127.0.0.1:5189/ .cache/gauntlet/wave5_unified`.
5. Run native 1080p live FPS check (`scripts/live.mjs`) and UI check (`scripts/check-ui.mjs`).
6. Anonymize blind A/B pairs with `scripts/gauntlet-blind.mjs` and score with fresh blind judge agents (frames + audio) before committing/deploying.
