# now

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
