# Vault — full audit (W.280)

Base: `20282079-ux/vault` main at `722c294` (W.279c). Read-only audit: own checkout, `npm ci`, no source change, no push, no deploy.

How this was checked: read the source (`src/sim.ts`, `rig.ts`, `landpose.ts`, `render.ts`, `camera.ts`, `game.ts`, `run.ts`, `taps.ts`, `cues.ts`, `audio.ts`, `pole.ts`, `headkeys.ts`, `index.html`), ran `npx tsc --noEmit` and `vite build` (both pass), ran 45+ tools under `tools/` with `npx tsx`, and ran inline probes against `VaultSim`, `buildRig` and the release hand-over. Numbers below come from those runs. Anything not finished is marked **unproven**.

Every issue is tagged: **[BUG]** (wrong behaviour, scoring or tooling), **[VISUAL]** (drawn rig / pose / cosmetic), **[PERF]** (cost or lag).

---

## Summary

- Typecheck and production build pass.
- Baseline reds are confirmed: `motioncheck` 17, `formcheck` 1, `turncheck` 2, `w178glitch` 273.
- Beyond the baseline, five gates are red: `seamwalk` (2), `catchshape` (4), `landelbow` (32, exit 1), `flightpathcheck` (3), `settlecheck` (18), plus `runarmcheck` (3) and `armswingcheck` (4). `headhop` prints FAIL but exits 0.
- **The 5.5 m hand-over jump is real and bigger than noted: 0.124 m at 240 Hz, 0.153–0.155 m at 60 Hz.** It also exists at 4.9 m (0.034 m, hidden because it falls inside one 240 Hz step) and grows with bar height (0.090 m at 6.5 m).
- **The tallest bars are broken: a perfect vault clears 6.80 m, and `runloop` cleared 7.10 m.** The ladder has no ceiling, the grip stops at 6.15 m, and the drawn release root is extrapolated upward.
- **Timing barely matters at 4.9 m:** a vault with no taps at all still clears within 5 cm (margin −0.05 m).
- Performance: sim + rig only (no canvas) costs about 7.2 ms per 60 Hz frame on this VM; the full draw path in Node canvas was ~10.6 ms per frame over 324 frames. The wall-clock budget is tight and there is no adaptive quality.
- 5 tools (`drivecheck`, `gradecheck`, `playcheck`, `bargap`, `runloop`) did not finish inside the command time limit; they are reported as **unproven**, not as pass or fail.

**Issue count: 24 (bugs 9, visual 11, perf 4), plus 1 unproven gate item (6.5).** Item 3.4 overlaps 1.2, 2.3, 3.3 and 4.3 and is not counted. Some items mix categories; the tag gives the main one.

---

## 1. Physics, scoring and phase seams

### 1.1 Impossible heights clear: the ladder has no ceiling and the release root is extrapolated [BUG] — severity: highest
- **What is wrong.** With ideal taps, a vault clears 6.80 m (margin +0.009 m, "pelvis" part) and misses 7.00 m. `tools/runloop.ts` run 1 cleared every height up to **7.10 m** before 3 misses at 7.20. No real pole vaulter clears 6.30 m. The HUD and run card will happily record 6.80–7.10 m as a PB.
- **Measured (inline probe, 240 Hz, ideal taps, new `VaultSim` per bar):**

  | bar | grip | cleared | margin | margin part | release root step |
  |---|---|---|---|---|---|
  | 4.90 | 4.65 | yes | +0.137 | torso | 0.036 m |
  | 6.00 | 5.75 | yes | +0.079 | torso | 0.047 m |
  | 6.30 | 6.05 | yes | +0.013 | torso | 0.077 m |
  | 6.50 | 6.15 | yes | +0.057 | torso | 0.090 m |
  | 6.80 | 6.15 | yes | +0.009 | pelvis | 0.089 m |
  | 7.00 | 6.15 | no | −0.093 | pelvis | 0.088 m |

- **Root cause.** Three things combine above 6.05 m. (a) `src/run.ts:78` `nextBar` is `h + BAR_STEP` with no cap, and `run.ts:6` `BAR_STEP = 0.1`. (b) `src/sim.ts:8824` `gripFor` clamps at `6.15`, so above 6.40 m the pole is held lower and lower relative to the bar (at 6.80 m the bar is 0.65 m above the grip, not 0.25 m). (c) `src/sim.ts:7824–7826` computes the release root height as `ey = 5.3484133 + 0.9836 * dB` and the bar clearance is judged on the drawn body, so the drawn body rises almost 1 m per metre of bar while the solved grip has stopped moving. The plan's speed/timing tables also saturate at 6.05 m (`C.RUN_TOP = 9.70` at 6.10–7.20 in the probe).
- **Fix.** `src/run.ts` `nextBar`: cap the ladder (for example at 6.50 m, or end the run when the bar exceeds the plan's valid range). `src/sim.ts` `gripFor` and the plan tables: either extend them consistently or clamp `C.BAR_H` to the modelled range. Replace the linear `ey` extrapolation in `buildFrame` with the live solve root (see 1.2). Add a tool check that no bar above 6.30 m clears.

### 1.2 Pole-to-air hand-over: drawn root jumps up to 15 cm (and more at high bars) [VISUAL + BUG in margin] — severity: very high
- **What is wrong.** At the release the drawn root jumps forward/up in one frame. The jump is in the drawn root only (physics clears, no bar hit).
- **Measured (inline probe, 60 Hz root rows, pole last → air first):**
  - 5.50 m: pole last `(1.146, 5.925)` → air first `(1.531, 5.912)` = **0.153–0.155 m** in one 60 Hz frame. Normal pole/air root steps are 0.045–0.06 m.
  - 5.30 m: 0.115 m; 5.40 m: 0.119 m; 5.60 m: 0.137 m; 5.70–6.00 m: 0.048–0.055 m.
  - 240 Hz steps after 0.9 s: 4.60 0.039, 4.70 0.038, 4.80 0.038, 4.90 0.039, 5.00 0.054, 5.10 0.055, 5.20 0.057, 5.30 0.084, 5.40 0.092, 5.50 **0.124**, 5.60 0.106, 5.70 0.051, 5.80 0.048, 5.90 0.051, 6.00 0.055. The normal step is ~0.010 m; the jump is at window end `B`.
  - At 4.90 m the jump is 0.034 m at `B`, hidden inside a 240 Hz step but visible as a 0.036 m 60 Hz seam step.
  - At 6.50 m the seam step is 0.090 m; at 6.80 m 0.089 m.
- **Root cause.** `src/sim.ts` `buildFrame` lines 7801–7831. A Hermite cubic replaces the root from `A = C.TURN_IDEAL − 0.0525749` to `B = A + 1/6`, with its end point hard-coded as `ex = 1.2155757 + 0.0178*dB`, `ey = 5.3484133 + 0.9836*dB`. The cubic is continuous at `A` (`chainAtA`), but at `B` it hands back to the live base solve, which is not at `(ex, ey)`. The comment at 7797–7800 says the linear bar fit is "within 1.5 cm at 4.6 and 5.5" — it is not at 5.5 (the measured jump is 12.4 cm at 240 Hz) and the error grows with `dB`.
- **Fix.** `src/sim.ts` `buildFrame`: end the cubic on the real solve root at `B` (value and slope), or move the hand-over to the release frame and blend root + pose from the measured release root over a few frames (as `seamBlend` does for other seams). Remove the linear `dB` constants. Also re-measure the end point at every bar 4.60–6.00.

### 1.3 A vault with no timing taps still clears (margin −0.05 m) [BUG]
- **What is wrong.** `formcheck` (baseline red, 1): with no taps at all the vault peaks at 5.309 m and misses by only 0.05 m at the plane; the gate wants ≤ −0.50 m. The same tool reports a missed turn clears by +0.02 m and a missed swing misses by only −0.00 m ("bar down").
- **Root cause.** `src/sim.ts:3949–3952` (`release()`): `power = POWER_FLOOR + (1 − POWER_FLOOR) * bTaps` with `POWER_FLOOR = 0.20` (`sim.ts:364`), and `MISS_PEN = [0.015, 0.015, 0.295, 0.195]` only lowers the tap quality. The release pose and the swing/turn geometry do little when the tap is missed; the launch map is high enough that even 20% power almost clears 4.90 m.
- **Fix.** `src/sim.ts` `release()`: lower `POWER_FLOOR` and/or make missing the swing/turn change the release pose and `v.y` directly, not only through `bTaps`. Re-run `formcheck` to confirm the no-tap miss is ≥ 0.50 m.

### 1.4 The turn is clock-driven: a no-swing attempt still turns [BUG]
- **What is wrong.** `turncheck` (baseline red, 2): "brief item 4: a no-swing attempt must not turn — NOT IMPLEMENTED". The drawn turn yaw steps 19.5°/60 Hz frame at air 0.804 and settles 14.85°; the hips pass the top hand at 0.517 s and the trunk reaches 180° at 0.604 s.
- **Root cause.** `src/sim.ts` `stepPole` / `buildFrame` drive the turn from `stageTime` and `this.turnQ` only as a quality factor; there is no dependency on whether `swing()` was called. `formcheck` in the same repo says a no-tap vault must still be a plain miss, so the two tools disagree on the intended rule.
- **Fix.** Decide the rule once. If a missed swing must block the turn, gate the yaw (and the release pose) on `swingQ > 0` in `stepPole`/`buildFrame`; if not, fix the `turncheck` assertion and its comment. In either case, spread the yaw over the remaining pole time so the 60 Hz step falls under the 6.8° limit.

### 1.5 Release does not extend the legs; turn is too fast [VISUAL, with scoring effect]
- **What is wrong.** `turncheck`: at release the hips→toe length is 1.12 m against the "long" value 1.18 m (0.06 m short) and the knee is at 28°, i.e. the body leaves the pole still tucked. With `motioncheck`: the drawn turn steps 8.7–11.8°/frame (cap 6.8), drawn joint jumps of 22–46 cm relative to the hips (toeN/toeF/handN at air #1451/#1483/#1495), hand step 32.13 cm at air 0.447. Bar crossing order at 4.90 with ideal taps: pelvis 6.05 m, toes 5.88 m, head 1.00 m below the bar at the plane — the seat clears before the feet.
- **Root cause.** `src/sim.ts` `release()` and `stepAir` (from 4224) / `buildFrame` air branch: the release leg targets are still the tuck angles (release knee 28° in `releaseLegs`/`releaseCurl`), and the yaw + leg unfold happen through the air seam and the first air frames. The rigid release-to-air offsets produce the 20–46 cm joint jumps.
- **Fix.** `src/sim.ts` `release()`: extend both knees and reach the long hips→toe pose before the release frame, then keep the air’s first frames as an eased continuation instead of a new solve. Clamp the yaw rate per 60 Hz frame in the turn path. Check that the toes cross the bar before the pelvis in `motioncheck`.

---

## 2. Run-up, plant and arms

### 2.1 Arm swing and carry faults [VISUAL]
- **What is wrong.** `armswingcheck` (4 fails): bottom near arm flexes 119° at 0.30–0.55 s (want ≤ 33°); no-push phase 119° at 0.44–0.56 s (want ≤ 28°); far top arm folds 81° through plant/rock-back (want ≤ 30°); near elbow holds 0.17 s at pole 0.71 (want < 0.15 s). Holds: near 0.167 s, far 0.096 s.
- **Root cause.** `src/rig.ts` `buildRig` (from 2104) arm IK: the run/carry elbow side and reach targets let the near elbow fold to 119° and let the far elbow hold still; the fold-to-invert transition starts too early for the far arm.
- **Fix.** `src/rig.ts` `buildRig` arm section: keep the near arm straighter through the bottom and push-off of the arm swing, start the far-arm fold later (after plant), and move the near elbow continuously through the 0.71 s hold. Re-run `armswingcheck`.

### 2.2 Run arm and elbow steps [VISUAL]
- **What is wrong.** `runarmcheck` (3 gates): carry near elbow steps 0.060 m at 4.400 s (limit 0.03; 9 frames over); free far elbow steps 0.061 m at 4.467 s (6 frames over); the free elbow bends 37–93° (want 70–100°); chord minimum 0.043 m, held 0.146 s.
- **Root cause.** `src/rig.ts` elbow-walk / `easeElbow` code (around 385–450) and the run arm draw in `buildFrame`: the free elbow follows a chord that shrinks to 0.043 m, where the two-bone IK is ill-conditioned, so the elbow angle and position jump.
- **Fix.** Raise the chord floor for the run free arm, widen the elbow-walk step limit, and hold the carry near elbow through the last 0.1 s of the run (`rig.ts` `buildRig` run arm; `sim.ts` run arm targets). Re-run `runarmcheck`.

### 2.3 The plant is not penalised in the drawn turn, and the run→pole seam moves the pelvis [VISUAL]
- **What is wrong.** `motioncheck` (baseline): weak plant 0.6 and poor plant 0.45 both give drawn turn steps 8.7–9.3°/frame (want ≤ 6.8) and 22 cm joint jumps; `w178glitch`: the run→pole seam moves the pelvis 0.127 m at f286. `seamwalk` passes the plant seam itself (0.129 m ≤ 0.16) and the release seam (0.057 m).
- **Root cause.** `src/sim.ts` `seamBlend` (5133) and `buildFrame`: the turn yaw is not scaled by plant quality, and the first pole frame is blended from the run frame at 0.127 m.
- **Fix.** Scale the early turn by `c.plantQ`, and blend the run→pole root/pose over more than one 240 Hz step (`seamBlend`) so the pelvis step stays under 0.10 m.

---

## 3. Pole phase and air phase (drawn rig and shape)

### 3.1 Head hops up to 0.63 m in a single frame [VISUAL] — severity: high
- **What is wrong.** `headhop` prints `=== HEADHOP FAIL`: 15 rows over the cap in the authored window 0.50–0.92; max head-centre step 0.6269 m at pole 0.887 (cap 0.094, 6.69×); worst step/cap 8.63 at 0.687 (0.432 m vs 0.05); world step max 0.522 m at 0.687; 7 raw depth sign changes (0 after unwrapping); 1 row over the cap after 0.92 (0.0951 at 1.0208 vs 0.05).
- **Root cause.** `src/headkeys.ts` (authored head keys 0.47–1.04) and `src/rig.ts` `buildRig` head solve / `HEAD_KEYS`: the head interpolation has a step change at 0.687 and 0.887 relative to the chest, and the pocket solve runs after 0.92.
- **Fix.** Smooth the head keys between 0.50 and 1.04 in `src/headkeys.ts` (no discontinuity at 0.687/0.887) and start the pocket solve before 0.92 in `rig.ts`. Verify all 60 Hz head steps ≤ cap.

### 3.2 Bar-clearance shape: crown too high, hands too far from chest, knee bend in the swing [VISUAL, scoring effect]
- **What is wrong.** `flightpathcheck` (3 problems, exit 1): crown 0.37 m above the foam at contact (want 0.10–0.35); hands 0.39 m from the chest at contact (want ≤ 0.35); a drawn point is 0.05 m under the foam at contact; pole swing knee bend is 51° at st 0.55.
- **Root cause.** `src/sim.ts` `stepAir`/`buildFrame` air pose at landing (crown/arm fold) and the pole-swing leg targets; the last air frame does not match the landing seam.
- **Fix.** Fold the trunk and arms slightly more at contact in the air end pose, keep every drawn point above `padAt`, and straighten the swing legs in `stepPole`/`sim.ts` swing stage.

### 3.3 Everywhere elbow seam [VISUAL]
- **What is wrong.** `seamwalk` (2 facts): landing seam toeF 0.202 m at t 6.9167 (want ≤ 0.16); "everywhere" elbowN 0.490 m at t 5.417 (pole seam 0.637, ideal).
- **Root cause.** `src/landpose.ts` `buildJoints` (454) far toe placement; `src/rig.ts` `buildRig` elbow-walk over the pole phase (the elbow moves further than the seam tolerance in mid-pole).
- **Fix.** Bring the far toe to the pad at the landing seam in `landpose.ts`, and cap the elbow step through the pole in `rig.ts`. Add `seamwalk` to the release-blocking set.

### 3.4 Drawn rig glitch totals [VISUAL]
- **What is wrong.** `w178glitch`: 273 problems (baseline) — 132 angle pops (ankleN 9°/frame ×4 at f313–316, neck 7° at f309, elbowN 55.9° at f351 164→108, elbowF 65.2° at f351, shoulderF 82.2° at f324), 131 bone-length changes (elbowF→handF 0.246→0.172 m at f323 and others), 4 joint pops, 3 seam position (run→pole pelvis 0.127 m f286, air→land 0.046 m f416, pole→air 0.036 m f352 at 4.9), 2 limbs through torso (upperF f367, upperN f462), 1 seam speed air→land 0.0458 vs 0.0894 m/frame (49%).
- **Root cause.** Mixture of the arm elbow flips in `rig.ts` `buildRig` (the 55–82° elbow/shoulder pops at f324/f351), the `sim.ts` seam at f286/f352/f416, and limb IK pulling through the torso. These are the same families as 1.2, 2.3, 3.3 and 3.5; the counts overlap, so this item is not added to the issue total.
- **Fix.** Fix 1.2 (root seam), 2.3 (run→pole), 3.3 (land seam and elbow walk), and add elbow-side continuity at f324/f351 in `rig.ts` (keep the previous elbow side unless the new side is > 0.30 m away, as the comment at `rig.ts:442` describes).

---

## 4. Landing

### 4.1 Landing elbows: near elbow bends the wrong way and the hand stays above the shoulder [VISUAL] — severity: high
- **What is wrong.** `landelbow` (32 fails, exit 1): near elbow is on side +1 instead of −1 at land 0.20–0.25; near side crosses at land 0.271; near hand is 0.237 / 0.206 / 0.176 m above the shoulder at land 0.004–0.037 (want ≤ 0.04). `catchshape` (4 fails): near bend decreases 45.4→37.1° at land 0.20; the forearm crosses the trunk axis at land 0.20; head is 0.139 m above the mat at land 0.70 (want ≤ 0.02); near elbow holds 2° for 0.18 s at pole 0.72 (want ≤ 0.15); near fwd min 0.331 m.
- **Root cause.** `src/landpose.ts`: the seam copy at `landPose` 792–812 sets `sideN = sgn(handN − shoulderN, chNorm)` (sign can be +1) and `buildJoints` (454) copies that side; the `KEYS` table (122–180) holds elbowN at 129–140° with the near hand tucked toward the shoulder through 0.10–0.20, so the arm stays folded and the hand above the shoulder at the first frames; the rest keys keep the head at 194° (neck 180) so the head cannot reach the mat.
- **Fix.** `src/landpose.ts`: force `sideN = −1` for the near elbow in `landPose` and the seam blend, lower the near hand during 0.004–0.083 (hand keys), reduce `elbowN`/`shoulderN` so the near arm is straighter, and lower the rest `head`/`neck` keys so the head sits on the foam by 0.70. Re-run `landelbow` and `catchshape`.

### 4.2 Hands and calves float above the mat at rest; landing elbow pops [VISUAL]
- **What is wrong.** `settlecheck` (18 gates): hands are 0.19–0.23 m above the mat at land 0.45–0.54 (want ≤ 0.10, or ≤ 0.02 with skin); calves are 0.14 / 0.15 m above at rest 0.60 (want ≤ 0.09); elbowF steps 34.99° in one frame at land 0.00 (want ≤ 6°); elbowN steps 10° at land 0.40 (want ≤ 3°).
- **Root cause.** `src/landpose.ts` `buildJoints`: `handYN = padAt(c.nearHandX, root.x) + HAND_R + c.handSkin` uses the contact x, not the sliding drawn x (`xN`/`xF`), so as the hands slide to the rest x the y stays on the old pad point; and the rest `KEYS` angles (`shoulderN 131.5`, `elbowN 127`, `ankleN 178`) leave the calves above the foam. `elbowF 107` at the 0.083 key vs the air seam value causes the 35° step at land 0.00, and the near elbow hold comes from the 0.20→0.35 keys being almost identical.
- **Fix.** In `buildJoints`, compute both hands' y from `padAt(xN, root.x)` / `padAt(xF, root.x)` after the slide; lower the rest ankle/hip keys so the calves rest on the pad; blend the far elbow from the seam elbow over the first frames; make elbowN move between 0.20 and 0.35. Re-run `settlecheck`.

### 4.3 Air→land seam: toe hits the mat late and the body drops too fast [VISUAL]
- **What is wrong.** `seamwalk`: landing seam toeF 0.202 m (want ≤ 0.16). `w178glitch`: air→land seam position 0.046 m at f416 and seam speed 0.0458 m/frame vs 0.0894 m/frame before the seam (49% slower), i.e. the drawn fall slows almost by half at the hand-over. `flightpathcheck`: crown 0.37 m, hands 0.39 m, 0.05 m under the foam at contact (see 3.2).
- **Root cause.** `src/landpose.ts` `airSeamAtTick` (788) / `landPose` seam blend and `freeTriple50` (265) choose the last air air frame; the far toe is not seated on the pad at t = 0 and the sink function decelerates faster than the air fall.
- **Fix.** Seat the far toe on the pad at the landing seam and make the sink curve match the air's last vertical speed at t = 0. Re-run `seamwalk`, `w178glitch` and `flightpathcheck`.

---

## 5. Game shell, UI, audio

### 5.1 No footstep audio; SFX only on mistakes [BUG, minor]
- **What is wrong.** `src/game.ts` never calls `sfx.step` for a footstep: it is only called on a missed tap (`game.ts:634`, `game.ts:647`). The run has no stride sound, and `Sim`'s `onFootstrike` / `onTakeoff` / `onSwing` / `onRelease` / `onBarHit` / `onLand` / `onStrideCycle` callbacks are never wired in `game.ts` (grep shows no use outside `sim.ts`).
- **Fix.** Wire `onFootstrike` to a quiet step sound (or call it from the run update) and either wire or remove the unused callbacks in `sim.ts`.

### 5.2 Unused / dead code in the shipped bundle [BUG, minor]
- **What is wrong.** `src/sim.ts:175` `RUN_DRAW_LEAN_TOP` is marked unused; `sim.ts:798–799` `void LATE_DX; void LATE_Y;`; `sim.ts:3869` `void poleT`; `sim.ts:6140` `void lowArm; void ldx; ...`. Dev-only `?auto` still mode and the debug camera (`game.ts:967–974`, `render()` 1305–1311) are compiled into the production build (`dist/assets/index-*.js`, 275 kB).
- **Fix.** Delete the voided constants and the unused callback fields, and gate `?auto`/debug camera behind `import.meta.env.DEV`.

### 5.3 Resize / DPR handling only covers window resize [PERF/BUG, unproven on device]
- **What is wrong.** `src/game.ts:206` listens only to `window.resize` and calls `renderer.resize()`. `src/render.ts:125–126` reads `devicePixelRatio` (capped at 2) only at that moment. A DPR change without a resize event (browser zoom, moving the window between monitors in some browsers) or a canvas size change without a window resize (mobile URL bar, CSS layout change) leaves the canvas backing store stale (blurry or stretched). No ResizeObserver is used.
- **Fix.** In `Renderer`, use a `ResizeObserver` on the canvas and re-check `devicePixelRatio` on each resize; keep the DPR cap at 2. This was read from the code, not reproduced in a browser.

---

## 6. Tooling and gates

### 6.1 `headhop` exits 0 while printing FAIL [BUG, gate blind]
- **What is wrong.** `tools/headhop.ts:107` prints `=== HEADHOP FAIL` and nothing sets a non-zero exit code. Verified: `npx tsx tools/headhop.ts` → rc = 0 with FAIL. Any CI or `&&` chain treats it as a pass.
- **Fix.** At `tools/headhop.ts:107`, set `process.exitCode = ok ? 0 : 1` (or `process.exit(ok ? 0 : 1)`), like `ladder.ts:78` and `landelbow`.

### 6.2 `npm run checks` is not a real gate [BUG]
- **What is wrong.** `package.json:46` runs 22 tools. If run, it fails now on `seamwalk` (2), `catchshape` (4) and `landelbow` (32). It omits the red baseline gates `w178glitch`, `motioncheck`, `formcheck`, `turncheck`, and also omits `flightpathcheck`, `settlecheck`, `runarmcheck`, `armswingcheck`, `headhop`, `ladder`, `camcheck`, `gradecheck`, `playcheck`, `runloop`, `bargap`, `drivecheck` and the pure-PASS checks (`polecheck`, `bodycheck`, `paintcheck`, `cuecheck`, `airhand`, `invertcheck`, etc.). So "checks pass" is currently impossible and "checks fail" does not tell the whole story.
- **Fix.** Decide the blocking set, add the omitted gates to `package.json` `checks` (or a clear split: `checks` = green gates, `audit` = known reds), and make each tool exit non-zero on failure.

### 6.3 Gate looseness: high bars and mid-pole drawn glitches are not swept [BUG]
- **What is wrong.** `tools/w178glitch.ts`, `motioncheck.ts`, `formcheck.ts`, `turncheck.ts`, `seamcheck.ts` only run at the default bar 4.90 m (none sets `C.BAR_H`; `w178glitch` calls `sim.reset()` at line 86 with defaults). `tools/ladder.ts` sweeps 4.60–6.05 and checks only the clearance margin, so it misses the 0.09–0.12 m drawn root jumps at 5.3–5.6 m and the fake clears above 6.05 m. `ladder.ts:78` exits 0 when the worst margin is ≥ 0.05 m, while its own comment at line 73 gives the top rung's margin as 0.054 m (threshold is effectively at the measurement noise). `tools/runloop.ts` takes more than 90 s (did not finish; **unproven** as a gate inside CI limits).
- **Fix.** Parameterise `w178glitch`, `motioncheck`, `seamwalk`, `headhop`, `flightpathcheck` over bars (at least 4.60, 4.90, 5.50, 6.00), add a bar ceiling check to `ladder.ts` and raise its threshold to 0.08 m (or document 0.05). Split `runloop` into shorter runs or mark it manual-only.

### 6.4 Stale process notes [BUG, minor]
- **What is wrong.** `AGENTS.md:18` says "Current pass: W.274" while the code is W.279c and `state/now.md` has W.279 entries. The audit checkout's history and state files do not describe the current tree.
- **Fix.** Update `AGENTS.md` at the start of each pass (or delete the "current pass" line and point to `state/now.md`).

### 6.5 Unfinished gates — **unproven**
- `drivecheck`, `gradecheck`, `playcheck`, `bargap`, `runloop`: did not finish within the 5-minute command limit in this environment (`gradecheck` ran > 200 s with no output; `runloop` passed its first ladder run up to 7.10 m before timing out at 90 s with rc 124). Their pass/fail status is **unproven**. `camcheck` passed in an earlier run in this session.

---

## 7. Performance

### 7.1 Per-frame CPU is close to the 60 Hz budget before any drawing [PERF]
- **Measured (Node on the audit VM, ideal vault at 4.90 m, `tickDraw = true`):** average `sim.step` + `sim.frame()` = **1.444 ms per 240 Hz step**; average `buildRig` = **0.354 ms per call**. A 60 Hz frame does 4 sim steps + 4 `buildRig` calls = **7.19 ms** (and 5 rigs in inspect mode). The full draw path measured by `tools/paintcheck.ts` (324 frames, 5 stages, canvas in Node) took 3.43 s = **~10.6 ms per frame** including sim, rig and draw. That is on a fast machine; on a phone or a slower laptop the 16.7 ms budget is exceeded, which matches the owner's "laggy" report.
- **Root cause.** `sim.step` builds full frames several times per 240 Hz step (stepPole, checkBar, stepAir all build frames), and the renderer/camera rebuild the rig 4–5 times per frame (see 7.2).
- **Fix.** Measure in a real browser first (Performance panel; the numbers above are Node). Then: cache static scenery and crowd (7.3), compute one rig per frame (7.2), reduce `buildFrame` calls inside `step*` by reusing the frame across step + checkBar, and add a quality toggle/pause when the frame time is over budget.

### 7.2 The rig is rebuilt 4–5 times per frame [PERF]
- **What is wrong.** `src/camera.ts`: `athleteBounds()` calls `buildRig(f)` (line 191); it is called from `cameraGoal` (line 308), `bodyCentre` (line 266, called from `Camera.update` 535) and `hold` (line 137), plus `Camera.cut` (line 521). `Camera.update` therefore builds the rig 3 times per frame; `src/render.ts:845` `drawAthlete` builds it a 4th time; `src/game.ts:1093` `updateInspect` builds it a 5th time in inspect mode and also calls `getBoundingClientRect()` every frame (line 1291), forcing layout.
- **Fix.** Compute the rig once in `Game.render` and pass the joints (or a cached rig keyed by frame object) into `Camera.update`/`cameraGoal`/`athleteBounds` and `drawAthlete`; cache the inspect panel rect on resize.

### 7.3 Per-frame draw allocations and canvas work [PERF]
- **What is wrong.** `tools/paintcheck.ts` counts over 324 frames: **15,518 gradient stops (≈48/frame), 16,224 fills (≈50/frame), 19,783 strokes (≈61/frame), 6,500 text draws (≈20/frame)**. `src/render.ts:198–360` `drawStadium` draws the crowd as hundreds of `fillRect` calls with a `fillStyle` string set (and colours mixed with `mix`/`shade`/`parseCol`, which allocate strings and re-parse them every call) on every frame; tiers create a gradient per element (`render.ts:233`, `246`, `352`). `drawTrail` (826) draws up to 70 circles per frame; `drawSky`/`drawGround`/`drawPit` create gradients each frame.
- **Root cause.** No caching of static scenery or colour parsing; all colour helpers run per frame.
- **Fix.** Pre-render sky, stadium, crowd and pit to offscreen canvases once per resize (and redraw only on resize), cache `parseCol` results in a map, precompute the trail as one path, and only draw the crowd at all on resize/animation tick. Re-run `paintcheck` to confirm the same draw counts with the cache path exercised.

---

## Checked and found sound

- `npx tsc --noEmit` and `vite build` pass; production bundle 275 kB JS / 98 kB gzip; `build:site` has a base-path deploy guard.
- Perfect-vault margins across 4.60–6.00 m are all positive: +0.179, +0.175, +0.165, +0.160, +0.152, +0.147, +0.142, +0.141, +0.137, +0.141, +0.137, +0.126, +0.120, +0.115, +0.108 (worst +0.108 at 6.00). Clearance works across the ladder range.
- Passing gates (rc 0): matcheck, simcheck, tuckcheck, posecheck, armcheck, runcheck, legcheck, seamcheck, gripcheck, seamarm, carrycheck, letgoarm, airarmcheck, airlegcheck, airfootcheck, releasesmooth, airshape, landsteps, chaincheck, flightcheck, polecheck, bodycheck, paintcheck, cuecheck, airhand, invertcheck, polearmcheck, swinglegscheck, swingtime, pitchrate, apexcheck, barplace, landposecheck, footcheck, crosscheck, contactcheck, toestep, airstepcheck, foldtrace, kneedir, anklecheck, headcheck, spinecurve, camcheck, ladder.
- Fixed 240 Hz timestep with a 16-step catch-up guard and a 0.05 s dt clamp; each domain (cue, sim, UI, render) has its own try/catch so a throw does not freeze the renderer (`game.ts:690–729`).
- Audio is created lazily on first gesture, resumed on input, mute persists, and WebAudio failures are guarded.
- localStorage access is wrapped in try/catch (`run.ts:43–51`); PB parsing rejects non-finite/out-of-range values (`runloop` sabotage cases).
- `visibilitychange` pauses input/audio; canvas DPR is capped at 2; camera snaps to a fresh framing on resize/mode change (`game.ts:1269–1281`).
- Input is deduplicated: pointer and key paths share `tap()`, `lastTap` guards the run rhythm tap, and the inspector ignores play taps.
- Landing keys have a continuous rest ramp (no freeze) and the landing toe clipping in `landPose` (lines 836–842) keeps the sole out of the foam.
- Pole bend math (`src/pole.ts`) is a bounded circular-arc solve with bisection; no division-by-zero paths found.

## Not verified

- `drivecheck`, `gradecheck`, `playcheck`, `bargap`, `runloop` — did not finish inside the 5-minute limit (**unproven**).
- No browser run or device FPS profile: all timing numbers are from Node on this VM. The resize/DPR issue (5.3) is read from code only.
- Landing and air issues are proven by the repo's tools (`settlecheck`, `landelbow`, `catchshape`, `flightpathcheck`, `seamwalk`); they were not viewed by eye in a browser.
