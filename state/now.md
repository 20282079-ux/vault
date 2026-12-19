# now

## Current pass: W.274 piece 2 (fix) — run gait + run camera (on `fix/w274-one-chain`)
Branch `fix/w274-one-chain` (off `audit/w273-fresh-eyes`), not pushed. Cumulative
patch on top of `118a3c0`: `vault-w274-run.patch` (piece 1 + piece 2).

### Piece 2 changes
- `src/sim.ts` run gait: shorter stance (`0.183*(1-0.10*smooth((plantT-0.50)/0.30))`),
  plant +0.075 ahead, foot rolls about the planted ball (`plantX - L.foot*(cos-1)`),
  last-stride toe-off `lastLift` 0.12 m on the stance y and on the swing's start
  pose (toeLift) so the near knee no longer steps 0.675 rad at 4.66 s, SWING_KNEE
  early fold (w0k over u/0.12), intS early dorsiflex, drawn lean = 1.0 + 9.0*(speed/TOP)^2
  easing to 3.5 on plantT. Carry: `RUN_ARM_SWING` 0.055->0.09, `RUN_CARRY_TILT` 32->30,
  `RUN_CARRY_ROLL` 0.12->0.075, `RUN_CARRY_X0` 0.30->0.36, `RUN_CARRY_SLIDE` 0.14->0.15,
  drawn carry gap = 0.38 -> 0.44 over carry 0.20..1.00.
- `src/rig.ts`: run bones take `targetAng` directly (no run cap); W.264 leg keys
  removed; drawn carry gap lerp (same clock); the W.238 far-hand re-seat and the
  W.241 reach slide follow that gap.
- `src/camera.ts`: run is its own branch: pans on the hip with `poleBounds` plant
  framing blended over plantT, safe-fit clamp, 10% margins, run hold 0.065 min(W,H),
  fresh first-frame step cap 0.045, step cap 0.195; `PEAK_PAD_TOP` 0.4->0.9.
- `tools/runcheck.ts`: 4 new drawn-gait facts (knee extension, hip flexion, heel
  recovery, drawn arm and pole) with mutants.
- `tools/gripcheck.ts`: seat band 0.44(-0.08/+0.02) (drawn carry pair opens from 0.38).
- `tools/camcheck.ts` (piece 1): PAN_MAX 12, PAN_EXTRA 0.05, EDGE_SHARE 6%.

### Verified
- `npx tsc --noEmit` clean.
- runcheck PASS (9 facts + mutants); carrycheck PASS (trunk 0.101 m, late 0.144 m);
  gripcheck PASS; camcheck PASS (pan 11.7); chaincheck PASS; kneedir PASS (0.224).
- Full gates: `audit/gates-after4.txt` vs `audit/gates-base.txt`.
- Sequential 60 Hz strip to view: `audit/img/w274-run-strip.png` (19 cells, plant tick 287).

## Current pass: W.274 piece 1 (fix) — one cadence-independent pose chain + tool fixes

Branch `fix/w274-one-chain` (off `audit/w273-fresh-eyes` / `74670a6`). Not pushed.
Patch on top of `74670a6`: `vault-w274-one-chain.patch` (repo root).

### What changed
- `src/rig.ts`: `drawGovern` is cadence-independent (`TICK_EPS`, `tickOf`): one
  step per 60 Hz tick (`scale = 1`, returns zeros inside a tick); all authored
  frame lookups use `rowOf(f.time * 60 - 1)` (snap to an integer within 1e-4,
  continuous otherwise) instead of `Math.round(...)`; late-air W270 tables and
  the far-arm sweep interpolate on continuous time. `buildRig` tick cache
  (`tickRig`, `bareTick`, reset in `resetDrawLimit`): a tick returns the rig its
  first drawn build made (keyed by tick, not by stage, so a mid-tick stage
  change does not build a second row).
- `src/sim.ts`: `tickDraw` (off by default). On: `stepFixed` builds the
  canonical 60 Hz tick row (`tickFrame`, `tickRows`), `frame()` returns it for
  the whole tick, the release hand-over reads `tickRows`.
- `src/game.ts`: `sim.tickDraw = true`.
- `tools/w178glitch.ts`: `readVault` deep-clones frames and joints.
- `tools/runcheck.ts`: new facts `drawn foot contact` and `drawn foot skate`
  (drawn 60 Hz sole vs the track), with mutants.
- `tools/camcheck.ts`: fails on pan (`PAN_MAX` 12 m/s), surplus pan
  (`PAN_EXTRA` 0.05 m/frame, old 0.2), and a 6% frame-edge share on all four
  sides (old 3 px); one report per kind (not per shot).
- `tools/chaincheck.ts` (new, in `checks`): 60/120/144/240 Hz drawn chains match
  the 60 Hz row of every tick (18 joints, 1e-9 m), with 3 zeroing mutants.

### Verified
- `npx tsc --noEmit` clean.
- `chaincheck` PASS (120/144/240 Hz: 0.00e+0 m diff, 524 ticks, 0 stage/extra/missing).
- 60 Hz drawn chain == W.273 60 Hz chain (`audit/w273-60.json`, 5.4e-14 m, 524 rows).
- Sequential strips, one Renderer, `tickDraw` on: 60 Hz and 120 Hz sheets are
  byte-identical (`audit/img/w274-60.png`, `w274-120.png`).
- `w178glitch`: 156 problems before and after (unchanged).
- `runcheck`: 6 facts fail (4 true drawn-run facts + 2 new drawn-foot facts).
- `camcheck`: FAILS: pan 12.3+ m/s (max 21.3), surplus 0.08+ m, trail foot
  5.44% (min 0.4%), head 5.97% from top.
- Gate suite after: see `audit/gates-after2.txt` vs `audit/gates-base.txt`.
  New reds (all from measuring the real 60 Hz drawn chain): simcheck, posecheck,
  armcheck, runcheck, seamarm, seamwalk, letgoarm, airfootcheck, turncheck,
  camcheck; airshape/tuckcheck still red (different facts). No gate limit was
  changed; no frozen value was moved.

### Next action (piece 2)
Run gait + run camera (the newly red facts name the work), then pole, flight,
landing. Adapt the 240 Hz seam tools (seamwalk/seamarm/letgoarm/armcheck/
airfootcheck/posecheck) to sample the tick rows: they now see 60 Hz steps held
for 4 rows and compare a tick rig with non-tick sim targets.

### Audit artifacts (gitignored, `audit/`)
`walk.ts`, `tickwalk.ts`, `tickdiff.ts`, `cmp3.ts`, `snap.ts`, `w273-60.json`,
`camprobe.ts`, `strip.ts`, `gates.sh`, `gates-base.txt`, `gates-after2.txt`,
`base-tree/` (worktree at 74670a6), `img/`, report `AUDIT-W273.md`.

## W.274 piece 3 — the pole stage (uncommitted work of 2026-12-18, branch fix/w274-one-chain)

Changed (src/sim.ts, src/rig.ts):
- Drawn pole legs: the 60 Hz chain takes the sim's authored vaultLegAngles
  directly (W.260/W.262/W.265 pole leg keys deleted); takeoff support leg
  straight, free knee drives up, legs long/together by f324-332, knees open
  through the invert.
- Rise: the PASS V psi spring is replaced by a kinematic reference
  (RISE_V/riseS): cm vy 0.9 -> 6.4 -> 0.3 m/s, one smooth profile (no 9.0
  whip, no dead brake). POLE_TORQUE 1700 -> 1900 keeps phi at release 3.7 deg.
- Plant seam: the first pole frame carries the run's last drawn root + one
  60 Hz frame of the run's own root velocity (dx only; a y shift broke the
  hand seat at the plant). Pelvis step f286->f287 0.146 = the run's own step.
- PIN_COMP: additive drawn-pitch correction so the drawn trunk attitude keeps
  the authored curve after the CM moved.
- W228/W227 chain: BACK AT THE AUTHORED VALUES (attempts to shift it by the
  CM delta broke invertcheck/turncheck/swingtime and did not smooth the drawn
  pelvis because poleFoldOffset and the bump still carry the old shape).

Gate state (60 Hz drawn chain, `npx tsx tools/<x>.ts`):
- PASS: chaincheck, polecheck, seamwalk, carrycheck, camcheck, armcheck,
  gripcheck, releasesmooth, pikecheck, kneedir, collcheck, pincheck,
  archcheck, swinglegscheck, flightcheck, flightpathcheck, bodycheck,
  carrypair, airhand, catchshape, landelbow, legcheck, runcheck, matcheck?
  (see audit/p3/h_*.txt / i_*.txt).
- RED (pre-existing at 04f1888): simcheck, tuckcheck, posecheck, airfootcheck,
  airshape, motioncheck, formcheck, turncheck, swingtime, letgoarm.
- RED (regressions from this pass, NOT fixed): airlegcheck, crosscheck,
  landsteps, matcheck, seamarm (elbowF step 0.137 at the plant > 0.12),
  invertcheck (revSpan 0.154 > 0.10), seamcheck (f351 hip vy 1.24 -> -0.01).

Next action: fix the air/landing regressions (the release cm vy is 0.28 not
0.08, the drawn air attitude at the crossing differs), then seamarm (the plant
root shift moves elbowF 0.137) and the invertcheck/seamcheck tails.

## Current pass: W.274 piece 3 (third try) — 04f1888 base + simcheck ARC fix
- Reset src/sim.ts and src/rig.ts to 04f1888; only change kept: `AIR_CURL_BASE`
  near-plane keys `[0.20,0.30],[0.28,0.27],[0.42,0.38],[0.50,0.30]` ->
  `[0.20,0.26],[0.28,0.20],[0.42,0.30],[0.50,0.28]` (simcheck ARC 0.113 -> 0.137,
  drawn air f400-455 unchanged, pole exit f352 unchanged).
- Tried and dropped (each turned a green gate red): the plant seam shift
  (gripcheck/pincheck green, seamarm elbowF step 0.111 -> 0.137 > 0.12) and the
  let-go work (letgoarm seat 0.0708 stays red; the 612bc16 let-go path cost
  airarmcheck/matcheck/crosscheck).
- Gates on the final tree: every 04f1888-green gate green; red = letgoarm (seat
  0.0708 at pole 0.954) + the flight/landing list.
