# Dish Crater expansion · ready for review

Original playable and its sources archived in ../.backups/dustline-first-encounter-20261214.tgz. Prior evidence under proof/ refers to that build.

The human review singled out taking the ridge and landing an air hit. Protect that 420 m run. The proposed new solo run passes through a collapsed deep-space dish site in about 80 seconds. The same crater hosts an AI duel and a private human duel. Deliver three cells to win. Pulses slow the other rover briefly, dislodge cargo and leave control with the driver. The arena needs clear returns, a behind-camera option, fair protection after a hit and an instant rematch. Make orange replaceable. Capture a short cinematic highlight and let the player save it.

Art targets include the dark side of the dish, wheel contact at landing, a weathered rival, surface variation and a strong introduction. Compare the same driving camera and the same light before and after. Test steering, route choice, timing, networking, export and frame pacing in the browser. Run real-time measurements separately from fixed-clock capture. Keep everything local pending a separate decision on public hosting.


## First integrated pass

The original playable is backed up outside the project. Source contains the 1,260 m chase, restored 420 m quick run, AI mode and an authoritative private WebSocket room. The server is part of both npm run dev and npm run preview. The local-only preview is the default. The optional LAN command needs a separate launch. A file:// build supports solo modes. No publishing.

The camera, suit audio, two clients and slow-motion replay all use the same 120 Hz simulation. src/simulation/frame.ts records presentation samples with the local player first. src/reel.ts keeps several seconds, prioritises air hits, offers alternative angles and records the WebGL canvas plus stereo mix. Paint choices use the reserved surface byte in art/export.py. src/ui/menu.ts and src/ui/hud.ts handle the score, radar and current task. Art lives in art/DeepSpace.blend, Interceptor.blend, Meridian.blend and Hadley.blend. The deep-space dish is turned .42 rad to keep the trench open. LROC far heights and lighting were rebaked around the enlarged course.

Readback of all four Blender files and compressed mesh nodes passed. Browser stills in .cache/expansion/v1, v2c and v2d exposed and addressed missing progression after 420 m, the interceptor leaving the view, and the dish crossing the passage. scripts/room-study.ts connected two real sockets on one Mac with a scripted driver against a passive guest. The game finished 3-0 with 1,199 updates each, reversed score, a rematch, alternate starts and a blocked third guest. The real two-browser invite flow and saving the clip still need review. Performance and continuous capture are separate tasks. Dailies are visual iteration evidence, not performance measurements.


## Expansion review one

Read back four rigs in Blender. Two new active receiver models have separate meshes, physically solid poles and inset ground lights. The dual camera picks angles by projecting the whole action path, with a low cut to the suspension. The replay recorder stops capturing before the result camera is restored. The chase coasts 1.74 seconds to light the receiver before cutting to the replay. Paint works in the title via four live enamel choices. A new suit build has folded fabric, independent elbow pivots and separate gauntlets.

Tests now cover 24 cases including alternating scores, protection from repeated hits, cargo ejection, preserving an airborne target’s trajectory and applying drag at landing. Checkpoint retries restore the score and transient state correctly. The online browser test exposed a lost fragment on load. Fixed by reading the invite before resetting the home page. A two-context run scored 3–0 and reset both clients for a rematch. Captured two six-second local browser downloads with stereo audio. Additional tests and fresh video are in progress.

Geology pass compared to NASA Apollo 15 rover and Apollo 17 EVA photography. Reworked basalt using uneven fracture planes, added fine debris near the rover with a recycling 3D grid, compared with prior shots. The course study exposed a skewed landing that could send the rival into a gantry leg. Capped the approach speed and adjusted the angle, then tested 20 runs with pulse timing, route and input cadence changes. No extended stalls there.

Development builds and first cuts are in .cache/expansion. Keep the first encounter's proof directory intact, write new deliverables in proof/expansion.


## Expansion review two

The first full duel exposed a stall with both rovers near Gate B. scripts/duel-grip.ts varied the steering interval and direction of approach. After the change close hits send the cell skipping sideways toward an open patch, the rival backs out of bumper locks, and the rounded contact corners slide past one another. Receiver posts also count as cover. All 24 latest matches completed. The slowest close contact in this set lasted 4.5 seconds, down from 62.35 in the first run.

Optional V view. The helmet camera looks through the actual Blender roll cage. The instrument panel, illuminated switches, gloves, yoke and mirror housings are modelled parts. Speed, horizon, suspension contact, charge and the active receiver update on an in-world display. A low-resolution rear pass feeds both mirrors. The driver head keeps casting a shadow. Q and replays use the exterior camera. New material tags in the Blender bake distinguish tread contact, pressure fabric and the visor. Both front and rear suspension now leave pressure-sensitive tyre prints on touchdown.

The 731 m crest now has a measurable second exit. With a right turn at contact, 44.46 km/h yielded a 759.45 m landing and 1.55 s of cover, while 59.8 km/h yielded 776.33 m and no cover. The separate high takeoff in the third sector sends the interceptor across the racing line. Widening the merge fixed a new issue where a low run could bounce off a slope and miss the gate. 54 checkpoint approaches across target speeds, routes and pulse timing resulted in 46 deliveries and 8 depleted cells. No off-course failures, rolls or stalls in that set. The camera now eases back as the rival crosses behind. scripts/overpass.mjs checks the shot.

Baked the new terrain with art/crater.py followed by art/valley.py --outer. The unchanged GDAL no-data metadata triggered a tifffile warning, so verified the actual sampled source area. The 5,631 by 1,654 values were finite from -2002.576 to 1076.1991. No voids were used.


## Expansion review three

The cover bank near the north receiver was fine along the chase line and too steep when crossed from the side. Across 198 oblique approaches, 133 launches exceeded six seconds. Replaced the tall lip with broken, collidable basalt and two markers, re-baked the affected grid and distant relief and repeated the 198 approaches. None exceeded six seconds. The longest was 5.81 s. Three high-energy impacts still rolled a vehicle. The measured short landing at 44.46 km/h now gives 1.55 s of cover behind the rocks. At 59.8 km/h the high exit remains clear. Turning right at the last instant at intermediate speeds can put the rover into the barrier. Keep this risk visible in the player notes.

Two other cases came from reviewing actual driving. A second rover could serve as a moving platform, and the AI sometimes aimed between the trusses. The contact correction now applies only to a physical stack. The navigator exits beside the support and will reverse out of a bumper lock. A stranded player can recover with R. It costs the cell. The moving camera shortens behind obstacles. Where a brace intersects the view, the near material fades in a narrow region between the eye and the player.

The light and shutter now use the rendered depth. Terrain blocks direct glints. Wheel blur uses the old and new transform of each tyre. The low sun still casts one direction of shadow. The player can change the tagged paint and interface colour on the title screen, independently of the lights for charge, danger and each active receiver.

## Private rooms and pacing

The invitation URL reserves an open seat in a two-person, in-memory room. Both players use a common 120 Hz simulation with 30 Hz state samples. The server keeps a limited pose history for pulse timing. A delayed view may contribute a target position from at most 200 ms ago. A recovery, shield or intervening cover still takes precedence. Vehicles swap ends and the first gate switches when both vote to rematch.

A stress test with two continuously driving clients and 42 ms of delay in both directions took 209 s on one point and was still at 1–2 when the original six-minute test ended. Changing the pickup window helped both sides break repeated steals. The first three pickups in a rally last 1.62 s each. Pickups four to six add 0.21 s each. The seventh through thirteenth add 0.5 s each up to 5.75 s. Scoring resets the count and extended protection cannot survive the next spawn. The remaining time shows over the other rover as well as next to the player's own charge. With the new rule the same browser test completed 3–1 in 141.98 s and a side-swapping rematch started correctly. These are local automated clients with artificial delay.

scripts/rally-study.ts exercises both drivers under the same rules. All 24 mixed and 24 high-accuracy trials completed, with 12 wins from each side in each set. Against the game AI, scripts/duel-grip.ts completed 24/24 regular and 48/48 varied digital drives. The driving scripts have access to an ideal line and target. Their win rates are not estimates of how often a new player will win.

## Replay camera and photograph

The best action is retained in a short history of poses, contact, cell and pulse events. Replay samples the clip at a variable speed, with the slowest part around impact. Save clip uses the graded canvas before the HUD. Photo mode scrubs the same history, reconstructs particles on rewind and lets the user drag around the rovers, adjust the lens, or set the player as the subject. The display reads from the selected frame. Export captures an environment map from inside the gold visor, then renders overlapping off-axis views at the resolution of the output. The sun test stays in the full view and the vignette is continuous across the joins. Only saving a photograph pays for the extra renders. Photo tests check camera reset, frame stepping, recovery of the score and finish, and return to replay and driving. A 16∶9 desktop view exported 3840 × 2160 PNGs.

An earlier movie rehearsal passed keys into the browser but advanced the manual clock with the default reference driver. Corrected the capture call to request keyboard input explicitly. The comparison stills intentionally use the original reference line to compare the two builds at identical world coordinates. The film export now records the keys used for every featured drive. Frame pacing is measured separately with a real clock and the same desktop browser input path.

## Final drive and camera checks

In the first cockpit recording the right cage post obscured the rival on the jump. Tested 14 eye positions, then added a smooth head movement when another driver draws alongside. The posts and mirrors covered at least five of 15 test points in 39/53 airborne views before the change and 9/53 after it. The impact view improved from ten covered points to zero. The test uses approximate geometry. See proof/expansion/checks/camera/seat.json and the paired sightlines.jpg. Two live 1080p cockpit repeats delivered in 26.8 s with a median interval of 16.7 ms. Both still ran with the same steering and hit count.

The last build passed 35 tests, room checks from the extracted ZIP, three browser interaction suites and an offline photo test. Of the two room trials, the competitive one finished 3–2 at 186.25 s for both drivers. This used separate local browsers with added latency. The second trial let one player win in 56.37 s to check the visible score and the joint rematch. The production preview remains on 127.0.0.1 port 5189. No external host was configured.

Real-time traces and known limits are in proof/expansion/PLAYTEST.md. Across twelve automated runs on this Mac, the median interval was 16.7 ms and the 95th percentile varied from 17.8 to 21.3 ms. The longest stall was 698.6 ms. It did not repeat at the same time, and the traces did not establish a cause. Exported film cadence cannot be used to estimate real-time performance.

## Release handoff

The final two Chase runs used the shipped build with film encoding stopped. Both finished with 100% charge and 13 hits, including five in the air. The averages at 1920 × 1080 were 59.97 and 59.78 fps. A 278.8 ms stall occurred 67.3 s into the second pass. proof/expansion/checks/frame-times.json records all 12 traces. Timing and capture used different clocks.

The three films use recorded keyboard and mouse inputs. The duel finishes 3–2 after a 0–2 deficit. The capture clock initially froze an orange-to-blue menu transition. Replaced only the 90 menu pictures with another capture from the same build. Matched the encoded data and timestamps of all 6,996 subsequent pictures and 5,537 audio packets. The 25-second edit includes a single uninterrupted steal, jump and delivery. All five review videos were decoded in full. Masters are in proof/expansion/masters. The matching in-game photos, player, chapter controls, camera comparisons and four paint previews are in proof/expansion/index.html.

DUSTLINE-showcase.zip contains the offline HTML, short reel, three 4K game photos, controls and credits. The 14 files match their inputs. In Chrome the extracted file ran with the network disabled, finished Quick Run at 26.97 s with 40% charge and played sound. A separate offscreen WKWebView drew the Quick Run jump and cockpit and reached a result using the manual clock. This covered the WebGL surfaces and HUD only. A Firefox headless probe stalled before drawing. DUSTLINE-server.zip is the separate two-driver edition. No remote service was started.

## Gauntlet Loop — Waves 1–4 (Codex gpt-6.3-astra Persistent + Blind Judges)

Ran four full parallel subcomponent waves (21 disjoint Codex `gpt-6.3-astra` `persistent` worktree builders + 9 strictly anonymized blind A/B judges with Video Understanding across frames and 48 kHz stereo audio), compared against *Ad Astra*, *Deliver Us The Moon*, *Forza Horizon 5*, NASA Apollo 15/17 photography, and prior builds.

- **Gameplay & Physics:** Overdrive Boost (`Shift`) capacitor & surges, clean 4-wheel landing bonuses, near-miss rewards, combos, air-hit `hitstop`, sector splits/best splits, independent per-wheel micro-terrain articulation, Overdrive squat / braking dive / corner roll, `+15.6°` → `-10.2°` ballistic jump pitch (strictly preserving zero air-control), and 1.86–2.6 s multi-stage rival destabilization/recovery. Test suite expanded from 35 → **64/64 passing**.
- **Lighting, Materials & Post-FX:** 4-level Dual-Kawase HDR bloom with Karis weighting, AgX tone mapping, GPU exposure adaptation, Vogel-disk PCF shadows, gold visor/Kapton/brushed-metal PBR weathering, sculpted lunar ground-bounce in shadow, persistent side-specific rival lamp blackouts & scorch marks, and speed-sensitive peripheral motion blur.
- **World, Terrain & Geology:** Open lunar launch vista, unobstructed Earthrise, hard-vacuum lighting (no atmospheric sky cones, twin 28 m headlamps + road flood pools), highland/mare geological albedo contrast, terraced scarps, fractured buried talus boulders, cohesive DS-04 Dish collapse with full-rim framing, and Relay 06 orbital ignition beam.
- **VFX & Surface Interaction:** 49,152 GPU particles, 1,024 ballistic rooster-tail sheets, 512 camera-safe 3D tumbling basalt clods, organic irregular 3D tire berms & chevron grooves, hardware-anchored rival electrical arcs + cyan ground spill, and asymmetric per-wheel touchdown bursts.
- **Camera, Cockpit & HUD:** 2.24 s wheel-height launch sweep, hit-recovery dual-rover framing, vertical flight lag with landing-slope reveal, embodied cockpit gloves/helmet recoil, dual live rearview mirrors, live airborne OLED telemetry, directional threat wedge, and `?clean` capture mode.
- **Audio:** Torque-shifting electric drivetrain, chassis-conducted hydraulic suspension knocks (25 → 0 click bursts), `-30 dBFS` airborne freewheel/breathing presence with 16 dB vacuum drop and 19 dB staggered touchdown slam, close-range Doppler rival bass (`-11.6 dBFS`), distinct Hit 1/2/3 failure soundscapes, and wide stereo image (`-21.7 dB` → `-8.5 dB` side-to-mid).
- **Blind Showdown Scoreboard (v0.2.0 → Wave 4):**
  - **vs v0.2.0 Baseline:** `59.5` → **`76.8` 🏆 WIN (+17.3 pts)**
  - **Wave-over-wave blind streak:** W2 beat W1 (`70.3 vs 69.0`), W3 beat W2 (`76.5 vs 69.0`, +7.5), **W4 beat W3 (`76.8 vs 68.5`, +8.3, sweeping all 6/6 categories)**
  - **Dish Crater vs *Forza Horizon 5*:** `50.0` → **`76.2`** (**+26.2 pts**, single-digit gap `-9.8`, **blind Audio WIN `7.9 vs 7.4`**)
  - **Cockpit vs *Forza Horizon 5*:** **`65.0` vs `59.7` 🏆 BLIND WIN**
  - **Chase vs *Deliver Us The Moon*:** `57.0` → `69.5` (W3) / `68.7` (W4) (**blind Category WINS on Lunar Terrain `7.0 vs 6.9` & Vehicle Craft `7.7 vs 7.2`**)
  - **Chase vs *Ad Astra* ($100M film):** `57.5` (W1) → `69.5` (W3) / `68.7` (W4)
  - **Dish Still vs Real NASA Apollo 15 Photo:** `56.0` → **`68.2`** (**+12.2 pts**, Hardware Craft `7.8 vs 7.4` W3)
- **Final Release Verification:** **64/64 tests**, `check-ui.mjs` **0 issues / 0 errors**, native `1920×1080` live Chase locked at **60.00 FPS** across 4,690 frames (`16.7 ms` median, `17.4 ms` p95, `26.3 ms` worst frame, `rAF` max `16.8 ms`, zero downscaling), and fresh `npm run release` artifacts (`dist/`, `DUSTLINE.html` 22.89 MiB, `DUSTLINE-server.zip` 17.75 MiB).


