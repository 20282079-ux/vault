# Fresh-eyes audit — Vault W.273 (source `118a3c0`)

Branch `audit/w273-fresh-eyes`. Diagnosis only: no source, gate or live-tree edit.

## How I looked

- Cloned the repo at `118a3c0`, `npm ci`, `npx tsc --noEmit` clean, ran the dev server (vite, port 3000), opened the live site `https://20282079-ux.github.io/vault/`, pressed `v` (perfect vault, bar 4.60) and captured stills.
- Built my own sequential walk (`audit/walk.ts`, not in the repo): every drawn 60 Hz row in order through one Renderer instance, frames deep-cloned (the repo's `tools/w178glitch.ts readVault()` does not clone, see RC7), optional game `Camera` at 1280×720. Strips in `audit/img/` (wide vault, run stride f196–227, run-plant, pole f286–351, air f352–454, land f455–523, close-ups of the seams and pops, game-camera strips for every stage).
- All numbers below are measured on that 60 Hz drawn chain (the one the live site draws), unless the text says 120/240 Hz.
- Frame map (524 drawn frames, 60 Hz): run f0–285 (0–4.77 s), pole f286–351 (4.78–5.87 s), air f352–454 (5.88–7.58 s), land f455–523 (7.60–8.73 s).

## 1. Root causes, ranked

### RC1 — The game draws one of two different animations: the 60 Hz "governor" chain, or the raw 120/240 Hz rig. Every gate checks the raw one.

Evidence:
- Same sim frame at t = 2.300: the sim's `footNear` knee is at y = 0.967 (high knee). The rig's drawn near knee: **y = 0.43, ankle (−26.34, 0.25)** when `buildRig` is called every 4 sim steps (60 Hz draw, the game), and **y = 0.95, ankle (−26.00, 0.64)** at 120 Hz and 240 Hz.
- Max drawn near-thigh flexion over the run: **57.0° at 60 Hz vs 101.8° at 120/240 Hz**.
- Cause: `drawGovern` (`src/rig.ts:810`, called at `rig.ts:4413`). It branches on the time between two `buildRig` calls:
  - `dt > 0 && dt < 0.012` (finer than ~83 Hz): returns the raw solved joints (only a 0.096 m leg-step ease for 240 Hz run). "Do not double-limit it."
  - otherwise (60 Hz draw): every bone is moved toward its target by per-drawn-frame caps. For the run (`rig.ts:957–1010`): hip interior 9.5°/frame, **thigh world 7.35°/frame, knee interior 6.0°/frame, shin world 7.65°/frame, ankle 6.0°/frame**, reversals capped at 5°/frame. The internal angles are stored in module state (`gvState.runInt`, `rig.ts:738–746`) and carried from call to call.
- The game renders every `requestAnimationFrame` (`src/game.ts:723` `this.render(dt)` every frame, sim in 1/240 s steps), so **the pose depends on the display refresh rate and on frame-time jitter**: a 60 Hz screen shows the capped chain; a 120/144 Hz screen shows the raw chain; a single frame faster than 12 ms switches the chain and rewrites `gvState.ang` with the raw angles, so the next governed frame continues from a different state.
- The late air (f380–f453) is even further from the sim: `W270_TOR..W270_FF` (`rig.ts:755–770`, 11 arrays × 74 rows, one row per 60 Hz frame, world-frame angles) **overwrite the torso, head, thighs, knee flexions, upper arms and forearms** for every drawn frame from f380 on, only when the chain is the 60 Hz chain (`w271Drawn`, `rig.ts:4412`; off at 120/240 Hz and for any non-ideal plant, `w271LowPlant`).
- Gates: `tools/runcheck.ts` steps the sim at 120 Hz and calls `buildRig` with no seam/draw-limit arguments → raw chain. `tools/w178glitch.ts` walks at 60 Hz → the governed chain, but reads `f.cm`/`f.footNear` aliased frames (RC7). So one gate measures the animation the game never shows, and the other measured a broken copy.

Consequence: the fixed-limit rules from previous rounds (run caps 6.0/7.35/6/5, neck/head 3.5, arm caps, etc.) **are part of the problem**: they are the reason the 60 Hz run looks flattened. They are not just protective numbers; they are what the player's screen runs.

Fix: one chain for all cadences (the drawn pose must be a function of sim time only). Remove the dt branch in `drawGovern`, apply the same rules at any cadence, and delete the 60 Hz-only `W270_*` tables in favour of a time-based pose. **Risk: high** — every gate that assumes either the governed or the raw chain will change its numbers.

### RC2 — The run itself (what Tomer called out first): the sim never plants a foot, never straightens a knee, never leans, and welds the arms and pole to the trunk.

Measured on the drawn 60 Hz chain, f120–265:

| Fact | Drawn | Real sprint (Duplantis) |
|---|---|---|
| Lowest foot per step above the track | **6–12 cm** (median 6–7 cm); no foot plants | 0 |
| Frames with near foot within 1 cm of the ground | 14 of 166 (almost all f273–285, the plant) | 0 |
| Frames with far foot within 1 cm | **0 of 166** (min 1.5 cm) | 0 |
| Flight / double-support by the low-foot test | 69 % flight / **0 % support** | ~30–40 % flight, contact every step |
| When the pointed toe "touches" (f209–210) | ankle moves **0.21 m forward in 2 frames** (6.3 m/s skate) | fixed on the ground |
| Toe-off range f273–278, f282–285 | ankle x moves 0.68 m, 0.45 m | — |
| Knee flexion range | **63–127° (N), 58–126° (F)** — never near straight | ~155–175° at toe-off to ~60–90° at heel recovery |
| Thigh range from straight down | −11..+53° (N), −8..+76° (F) | ~−25° extension to ~90–100° hip flexion |
| Closest ankle–hip distance (heel recovery) | **0.44 m** | ~0.25–0.30 m |
| Trunk angle (pelvis→chest) | **87.9–89.0° = 1–3.5° forward of vertical all run** | ~5–10° forward at top speed |
| Head–pelvis vertical offset | **0.722 m constant** (to 1 mm) | head bobs with the trunk |
| Pelvis bob | 5.5 cm, ~13-frame period | — |
| Carry | pole angle **31.0–32.0° constant**; handTop within 0.12–0.26 m x / 0.22–0.43 m y of the pelvis; handN–handF 0.42–0.45 m; elbow flex N 55–71°, F 126–164° | pole tip drops and rises with the arm swing; bottom hand pumps |

So the "run" is a high-knee drill in place: both feet hover, knees never open, the trunk is a rigid upright column, the arms hold the pole in a fixed vise. Nothing in it is a sprint. And the RC1 governor trims the visible knee lift further (57° max near thigh at 60 Hz).

Code: `src/sim.ts` `SWING_THIGH` (705), `SWING_KNEE` (772), `gaitHipY` (665), `runLeanAt` (800), run placement ~2669–2760, carry ~3072/3205; `src/rig.ts` run near-leg IK at 4226–4237 (re-solves the drawn leg to the same planted ankle), run governor 957–1010.

Fix: rebuild the run gait keys (contact, extension, heel recovery, trunk lean that grows with speed, hip bob with a trough at contact) and the carry arm swing. **Risk: high** — it touches `runcheck`, `carrycheck`, `carrypair`, `formcheck`, `motioncheck`, `posecheck`, `swingtime`, `flightcheck` and the frozen carry constants. But it is the phase Tomer named, and no gate currently has a "the foot is on the ground" fact (see section 4).

### RC3 — The camera: it rides the drawn body, so the runner is pushed to the left edge (3–4 % of the screen) for ~0.8 s, shrinks 40 %, and the camera wobbles every stride and lurches at each stage change.

Measured with the game's own `Camera` at 1280×720:
- Run: scale 164 → 98–118 px/m. Pelvis screen x: 29–30 % (f0–192) → 25 % (f190) → 16 % (f198) → 12 % (f204) → 6 % (f210) → **3–4 % (f222–234)** → 5 % (f240) → 11 % (f270) → 19 % (f282). The body is pressed against / clipped by the left edge for about 0.8 s.
- Camera speed during the run oscillates 3–16 m/s at stride frequency (largest step 0.349 m at f207, ~21 m/s; pelvis screen x wobbles 27–30 %).
- Pole: at `stageTime` = 0.15 the goal switches (`camera.ts` ~310–330 `plantBlend` / `grow`), camera speed jumps 3.4 → 8.9 m/s in one frame (**656 m/s² at f295**). Pelvis screen y climbs 71 % (f288) → 21 % (f342).
- Air: athlete screen x slides 22–24 % (f354–378) → 42 % (f426) → 51 % (f432) → 62 % (f450); top of the body at 9 % from the top edge (f366); camera y 3.2 → 2.8 → 4.7 (f402) → 2.9 (f438); zoom 99 → 113 → 99 → **142 (f432–438) → 121 (f438)** (17 % zoom-out in 6 frames).
- Land seam: camera speed 0.8 m/s (f454) → 9.5–12.4 m/s (f455–458).
- Cause: `cameraGoal` run branch (`src/camera.ts` ~300–330): the goal is at `sim.hipX + lead` blended toward the box corner `C.BOX_X + 0.35` with `plantBlend`, plus `fit` pads for the whole projected athlete box, plus the per-frame follow of the bob; `minH`/`padX` quantise the zoom. The camera follows the drawn body's center, so every drawn bob becomes a camera bob, and the plant blend shifts the runner to the edge before the zoom changes.
- `camcheck` passes because it only checks the safe box (4 %), zoom rate (1.8×/0.1 s) and pan ≤ bodyStep + 0.14; the 21 m/s pan is printed as a NOTE and ignored; a 3–4 % pelvis pass is legal as long as the drawn bounds (with limb radius) stay ≥ 4 %.

Fix: aim the run camera at a smoothed torso anchor (filtered, not the raw bob), shrink the `lead`/`plantBlend` travel, replace the `stageTime < 0.15` grow switch with a continuous goal, and lower the zoom range. **Risk: medium** — `camcheck`, small-window and phone stills.

### RC4 — The flight is a 1.7 s slow-motion authored pose, not a vault.

Evidence:
- `stepAir` (`src/sim.ts:4043–4062`): `phys = dt / AIR_DRAW` with `AIR_DRAW = 1.6` (`sim.ts:1105`) applied to both velocity and position → effective gravity **3.8 m/s²** (measured vy steps −3.7..−3.8) instead of 9.81. Constant vx 2.6 m/s. Air lasts **1.70 s** (f352–f454), CM y 5.31 → 5.39 (peak f358–363) → 1.12; a real 5.39 m vault takes about 1.0–1.1 s from release to the mat. That alone makes the whole flight read as floaty slow motion.
- Over the bar: trunk −104° (f352) → −128° (f372) → −167° (f396) → 180° (f411) → 19° (f454): 237° clockwise roll while drifting. The lowest body point at the bar plane (x = 1.85): 5.78 (f352 shin), 5.43 (f360), 5.03 (f372 pelvis), **4.94 (f381, neck — 4 cm over the 4.9 m bar)**, then 5.15 (f382). No `barHit`, but at a 4.9 m bar the neck visually grazes the bar, and at the live ladder base (4.60 m) the pass has 0.34 m of air; at the higher steps the clearance is threadbare.
- The pose the player sees: lying back over the bar with bent legs (f352–372), a tucked roll (f373–400), then **"seated in midair" with arms up (f405–f435)** and a flat back layout onto the mat. The reference photo (`refs/pv-sequence-small.jpg`) is an inverted vaulter with the takeoff leg up and the body by the pole, not a back-floating cannonball.
- Discontinuities in the drawn chain: **head 0.103 m in one frame at f380** (native pose → `W270` table takes over), **toeN 0.206 m at f395 / ankleN 0.153 m** (table knee unfolds: `W270_KNN` 76 → 70 → 64 → 58 and `W270_THN` 139.5 → 148.1 → 156.3 in three frames), toeF 0.183 m at f396, handF 0.099 m at f436. Bone spans stay 0.321–0.330 m (pelvis–chest) and 0.167–0.174 m (chest–shoulderN); seams pole→air 0.035 m, air→land 0.029 m.

Code: `Air` step `sim.ts:4043–4062`, `AIR_DRAW` `sim.ts:1105`, `W270_*` tables `rig.ts:755–770`, applied `rig.ts:4548–4620`.

Fix: drop the double scaling (use real g and normal time; if a "hang time" feel is wanted, raise the release height/velocity, not the clock), re-author the flight as a real clearance (hips at the bar, legs up, shoulders back, then the drop), and replace the tables with one continuous time function. **Risk: high** — `flightcheck`, `airshape`, `airlegcheck`, `airfootcheck`, `releasesmooth`, `letgoarm`, `turncheck`, and the frozen crossing/peak/ARC numbers (`5.387`, `5.391`, `ARC 0.129`, release f352).

### RC5 — The pole stage is an elevator lift with permanent bent knees, then a hand snap.

Evidence (f286–351):
- Pelvis y: 0.98 (f286) → 1.67 (f300) → 2.54 (f316) → 3.44 (f326) → 4.47 (f336) → 5.33 (f351). CM vertical speed 2.1 m/s (f294), dips to 1.2 (f303), then **9.0 m/s at f333**, and **0.1 m/s at f349–351**. It is a scripted curve (`W228_KNOTS`, `sim.ts:388`, `w228RootAt`, `sim.ts:520`): pulled up by the pole, then hard-braked to zero just before release.
- At the plant (f286) the takeoff knee is still **119° flexed** (far 89°): no takeoff leg extension. Feet leave the ground at f288–289, 0.04 s after plant.
- Knees stay flexed **99–135° for the whole pole phase** (f286–f345; minimum 99° at f339); they open to 152/154° only at f351, right at release. The thighs swing from 7° to 154° (f333) to −174° (f339). The trunk tips straight back from 4° to −144° (f324) and passes 149° at f336–339. The result is the "sitting on a rope with frog legs" read through the bend, rock-back and invert.
- Let-go: at f339 the far hand is 0.44 m from the top hand; it then closes to 0.41, 0.37, 0.32, 0.30, 0.21, 0.17, 0.13, **0.12 m (f346)**. The drawn far hand leaves the simulated low hand at ~f340 and slides up the shaft to the top hand: world step 0.18–0.19 m/frame at f342–343, far-elbow step 14.0° at f338, handF body-relative step 0.139 m at f343. So the lower arm crawls 0.4 m up the pole and the forearm flips from below the hand to above it in six frames.
- Run→pole seam: pelvis step 0.127 m at f285→f286 (all joints 0.128 m, so no relative pop, but the whole figure jumps). Top hand at plant is 2.02 m (fully extended); pole angle above the horizon 26.5° (f286) → 36.5° (f300) → 52.5° (f316) → 65° (f326) → 79° (f336) → 93.4° (f351); pole tip pinned at (0.42, −0.04) throughout.

Code: `stepPole` `sim.ts:3471`; the root chain `W228_KNOTS`/`w228RootAt`; `POLE_PITCH` `sim.ts:893`; `POLE_KNEE_BEND` `sim.ts:1482`; `INVERT_LIFT` `sim.ts:170`; drawn pole tables in `rig.ts`.

Fix: takeoff leg extension into the plant; open the knees through the swing and invert; smooth the vertical-speed profile (one continuous energy curve, not pull + brake); make the let-go a clean release (the lower hand opens and stays, not slides up the shaft). **Risk: high** — the frozen list covers W228 knots, `POLE_PITCH`, `INVERT_LIFT`, `POLE_KNEE_BEND` 10, the 0.10 hand-over, `letgoarm`, `polecheck`, `invertcheck`, `seamcheck`, `swingtime`.

### RC6 — The landing holds a dead pose for half a second, and the legs flip their bend side at the seam.

Evidence (f455–523, 1.14 s):
- Pelvis y 0.97 (f455) → 0.71 (f462) and constant after; pelvis x 5.56 → 5.51; head 1.13 → 0.66; mat dent 0.02 → 0.26 by f462; up vector 0.98, 0.20 (supine, head right).
- From f474 to f523 the pose barely moves; from **f495 to f523 (0.47 s) every joint is identical to the millimetre** (pelvis 5.51, 0.71; head 6.20, 0.66). `landpose.ts` rest rows at 0.900 and 1.200 are the same values (`landpose.ts:168–182`), and `LAND_KEY_TIMES` runs to 1.200 s while the land stage is 1.14 s, so the athlete lies frozen until `done` takes over.
- Knee-side flip: f452–f455 knees 173–177° with bend side −1 (both legs); f456 178/179° with side **+1**; then f457–f464 they flex 173 → 136° on side +1. The legs pass through the straight-leg singularity (178–179°) while the body's chest normal reverses as it lies back; the IK side hint follows and the knee pops to the other side of the hip–ankle line. Knee position moves only ~1 cm at f456 (5.06, 0.98 → 5.06, 0.97), so it reads as a small tick rather than a big flip, but it is a real joint-side reversal.
- Other landing steps: handN 0.054 m / elbowN 10.5° at f461, ankleF 8.6° at f458, shoulderN 8.4° at f467, toeF 0.037 m at f472, kneeN 0.036 m at f457. Mat dent max 0.26 m (limit 0.36) — the body rests in a 26 cm trough, which makes the settled pose look sunken.

Code: `src/landpose.ts` (keys, rest rows), land knee side hint `rig.ts:4159–4220`, foot draw-limit `rig.ts:1680–1705`, land stage length in `sim.ts`.

Fix: shorten the land stage / end it when the pose settles (remove the 0.5 s freeze), keep the knees from passing through 180° on the landing side, soften the arm settle. **Risk: medium** — `landpose.ts` is on the frozen list, `landsteps`, `landknee`, `landelbow`, `seamwalk`, `seamarm`.

### RC7 — The tools measure a different animation than the game, and one of them aliases live sim objects.

- `tools/w178glitch.ts readVault()` stores the sim's `Frame` objects without cloning. The sim reuses/mutates `cm`, `footNear`, `footFar`; once the `cmSeam` window ends (after f363) `f.cm = this.cmDraw ?? this.cm` points at the live `sim.cm`, so **every stored row from f363 on reports `cm = (5.75, 0.78)` (the final rest value)** instead of the ballistic CM. 12 tools read `.cm`; any of them that gets frames from `readVault` reads garbage for 160 of 524 rows.
- `tools/runcheck.ts` runs a 120 Hz sim + raw rig and reads contact/flight/slide from the sim's `planted` flags, not from the drawn feet: PASS 0 with "foot slide 0.56 cm, flight 60–65 %, lean 3.5°, hip flexion 99.7°, heel 0.314 m" while the drawn run has no contact at all, 57° hip flexion and 1–3.5° lean.
- `camcheck` PASS with a 21 m/s pan NOTE, a 3–4 % runner and a 656 m/s² step.
- `w178glitch` reports 153 tip jumps and 3 seam positions after the run loops and still counts as the baseline.

So the green board is not evidence about what the player sees. It is evidence about a 120 Hz raw rig with copied frames.

## 2. Phase-by-phase defect list

**Run (f0–285, 4.75 s) — the worst phase**
- Both feet hover 6–12 cm all run; no contact, no double support (RC2).
- A pointed toe grazes the ground at f209–210 and skates 0.21 m forward in 2 frames; same skate through the plant run f273–285 (0.68 m and 0.45 m).
- Knees never open past 127°; thighs never go back past −11°; ankle never comes within 0.44 m of the hip.
- Trunk 1–3.5° forward of vertical; head welded to the pelvis (0.722 m); arms and pole welded (pole 31–32°, no swing, elbows 55–71° / 126–164°).
- 60 Hz governor trims the near knee lift to 57° max thigh (RC1).
- Camera pulls the runner to 3–4 % screen x for about 0.8 s and shrinks the figure 40 %; camera speed swings 3–16 m/s at stride rate (RC3).
- No ground shadow/contact cue visible under the hovering feet adds to the float.

**Plant / takeoff (f283–300)**
- Takeoff knee 119° flexed at f286; feet off the ground by f288–289 (0.04 s).
- Whole-figure step 0.127 m at f285→f286 (run→pole seam).
- Camera: 656 m/s² jump at f295.
- Pole pitch starts already at 26.5° and the top hand is at 2.02 m (both arms fully up) — no drive/press phase.

**Pole bend / swing / invert / extension (f286–351)**
- Elevator lift: 9.0 m/s CM rise at f333, braked to 0.1 m/s at f349–351.
- Knees 99–135° flexed through the whole swing and invert; they open to 152/154° only at f351 (release).
- Trunk tips straight back to −144° by f324 while the legs are still tucked.
- Let-go hand crawls 0.44 → 0.12 m to the top hand over f339–346 (0.19 m/frame world step, elbow 14° step at f338, forearm flips side).
- Lowest drawn hand distance from the shaft chord 0.413 m at f351.
- Invert is reached at ~f326 (feet above pelvis) with frog legs (f326–343); the "extension" at the top is only 5 frames before release.

**Turn / clearance / drop (f352–454)**
- Air is slowed 1.6× (g 3.8 m/s²), lasting 1.70 s: floaty.
- Bar clearance at the neck 4 cm at a 4.9 m bar (f381); lowest point at the plane: 5.78 → 5.43 → 5.03 → 4.94 → 5.15.
- Body goes over the bar lying back and bent (f352–372), then rolls 237° (f352→f454).
- Head pop 0.103 m at f380 when the W270 table takes over; toeN 0.206 m / ankleN 0.153 m at f395 (knee unfold in the table), toeF 0.183 m at f396; handF 0.099 m at f436.
- Silhouette f405–f435 is a seated figure in midair (knees bent, arms up), not a vaulter falling.
- Camera slides the athlete 22 % → 62 % screen x, 9 % from the top edge at f366, zoom 99 → 142 → 121 in 6 frames at f432–438, camera y 3.2 → 4.7 → 2.9.

**Drop / landing (f455–523 + done)**
- Pelvis 0.97 → 0.71 in 7 frames, mat dent 0.26 m; body supine, head right.
- Pose frozen f495–f523 (0.47 s), nearly frozen from f474; `done` then holds it.
- Knee bend side flips at f456 (both legs, 177° side −1 → 178° side +1) at the straight-leg crossing.
- handN 0.054 m / elbowN 10.5° step at f461; ankleF 8.6° at f458; shoulderN 8.4° at f467.
- Camera lurches 0.8 → 12.4 m/s at f454–458.

**Rendering / camera / UI**
- Two pose chains depending on call cadence and monitor refresh rate; the same vault looks different on 60 Hz and 120/144 Hz screens (RC1).
- Frame-time jitter across 12 ms flips the governor branch for a frame and rewrites its state (RC1).
- The drawn late air is a 74-row hard-coded 60 Hz table; at 120 Hz the whole late air is the raw rig's different pose.
- Camera issues as in RC3.
- `f.cm` aliasing in `readVault` (RC7); gate blind spots (section 4).

## 3. Fixes: what each touches and rough risk

| # | Fix | Touches | Risk |
|---|---|---|---|
| 1 | One pose chain: make `drawGovern` cadence-independent (or delete the dt branch), make the late air a time function, delete the 60 Hz-only tables | `src/rig.ts` 810–1010, 4402–4620, 755–770; every tool that relies on raw-vs-governed numbers | **High** (wide gate churn) — do first or in parallel with 2, because every later look check must be on the real chain |
| 2 | Run gait rebuild: real contact/stance/flight, knee extension, heel recovery, trunk lean with speed, arm swing, pole tip motion | `src/sim.ts` `SWING_THIGH`/`SWING_KNEE`/`gaitHipY`/`runLeanAt` 665–800, 2669–2760, 3072–3250; `src/rig.ts` 4226–4237; run caps | **High** — `runcheck`, `carrycheck`, `carrypair`, `formcheck`, `motioncheck`, `posecheck`, `flightcheck`, `swingtime`, carry constants frozen (0.380/0.440, slide 0.200, 0.14, 0.30, 0.28, 0.06, 0.007) |
| 3 | Run camera: smoothed torso anchor, smaller lead/plantBlend travel, continuous pole goal, sane zoom range | `src/camera.ts` cameraGoal 300–330, fit/minH/padX, ZOOM_PER_100MS | Medium — `camcheck`, small-window and phone stills |
| 4 | Flight: remove the 1.6× double scaling (real g), re-author clearance pose and drop | `src/sim.ts` 1105, 4043–4062; `src/rig.ts` 755–770, 4548–4620 | **High** — `flightcheck`, `airshape`, `airlegcheck`, `airfootcheck`, `releasesmooth`, `letgoarm`, `turncheck`; frozen crossing 5.387 / peak 5.391 / ARC 0.129 / release f352 |
| 5 | Pole stage: takeoff extension, open knees through swing/invert, smooth vertical curve, clean let-go | `src/sim.ts` 388–560, 893, 1482, 3471; `src/rig.ts` pole tables | **High** — frozen W228 knots, `POLE_PITCH`, `INVERT_LIFT`, `POLE_KNEE_BEND`, hand-over 0.10, `letgoarm` seat facts |
| 6 | Landing: no 0.5 s freeze, no knee side flip at 178°, softer arm settle | `src/landpose.ts`; `src/rig.ts` 4159–4220; land length in `src/sim.ts` | Medium — `landpose.ts` frozen; `landsteps`, `landknee`, `landelbow`, `seamwalk`, `seamarm` |
| 7 | Tools: clone frames in `readVault`; add a "drawn foot on the ground" fact to `runcheck`; make `camcheck` fail on the 21 m/s pan / screen-edge pass; run the gates on the drawn 60 Hz chain | `tools/w178glitch.ts readVault`, `tools/runcheck.ts`, `tools/camcheck.ts`, other `.cm` readers | Low (tooling only) — do first so the next round measures the real animation |

## 4. Prior gates and constraints that are themselves part of the problem

- **The run caps (frozen "run knee 6.0, run arm 7.5, neck/head 3.5, far elbow 5.8, near arm 5.4/7.6, far chord 0.604") and the governor's per-frame caps (hip 9.5, thigh 7.35, knee 6, shin 7.65, ankle 6, reverse 5) are a real cause of what Tomer sees on a 60 Hz screen.** They exist to hide pops at 60 Hz but they flatten the sprint: drawn near thigh 57° vs 102° raw. They are tuned to a 60 Hz chain that the gates do not measure.
- **The 60 Hz/120 Hz split is the core design flaw**: `drawGovern` explicitly leaves the 120/240 Hz caller untouched, and the W270/W271 tables explicitly apply only to "the drawn 60 Hz chain". The gates are built on the untouched chain. A gate that passes on a different animation than the game is not protecting the look.
- **"Planted" is a sim flag, not a drawn fact.** `runcheck`'s contact, flight, slide and stride facts read `f.footNear.planted`. The sim foot plants; the drawn foot hovers. No gate asks "is the drawn foot on the ground".
- **The lean gate passes 1–3.5°** (accepted band); a sprinter is 5–10° forward. The band is the pose.
- **`w178glitch` tolerates 153 tip jumps and 3 seam positions**, and its frame copy aliases the live sim for 160 rows.
- **`camcheck` only enforces a 4 % safe box, a zoom rate and a pan limit tied to the body step**, so a 3–4 % pelvis pass, a 21 m/s pan and a 17 % zoom-out in 6 frames are all PASS.
- **The 1.6× time scaling in the air** is an authored constant, not a physical fact; the flight lasts 1.7 s.
- **Frozen numbers that are the cause (not to move in this turn):** the run caps above; `AIR_DRAW = 1.6`; the W228 root chain/knots (the 9.0 m/s pull and the brake); `POLE_KNEE_BEND = 10` (knees bent through the whole pole phase); `POLE_PITCH`; `INVERT_LIFT`; `src/landpose.ts` rest rows (the 0.47 s freeze); the carry pair and run carry constants (they lock the arms/pole: pole 31–32° constant). Every one of these is on the "do not move" list, so a real fix needs Tomer's sign-off to move them.

## 5. What I checked and what I did not

- Checked: typecheck clean; live site (perfect vault) stills; 60 Hz sequential drawn chain for all 524 frames (strips viewed); 120/240 Hz comparison for the run knee at t = 2.30; camera emulation at 1280×720; `runcheck` (PASS 0), `camcheck` (PASS), `w178glitch` (153 tip / 3 seam) earlier in this audit.
- Did not: re-run the full gate suite; test a real 120/144 Hz display (the refresh-rate effect is from the code path plus the 120 Hz rig measurement).
- The attached `vault.md` guide could not be read ("document unavailable"); findings use the repo's `refs/` photo and normal elite-vault reference points.

## 6. What I need from Tomer

1. Which display he watched on (60 Hz or 120/144 Hz laptop). It decides which of the two chains he saw; the report's numbers are for 60 Hz.
2. Permission to move the frozen numbers named in section 4 (run caps, `AIR_DRAW`, W228 knots, `POLE_KNEE_BEND`, landpose rest rows, carry constants) in the fix turn, with old/new values named.
3. A decision on order: (a) run first (RC1+RC2+RC3), then pole, then air/landing; or (b) one chain first (RC1), then all phases. My recommendation: one chain first (RC1) and the tool clone fix (RC7), then the run rebuild.
