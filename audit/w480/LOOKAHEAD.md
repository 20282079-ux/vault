# W.480 — rig split + exact T..T+12 look-ahead (branch w480-smallest-change)

## Piece 1 — split (commit 9b77ee2)

- `src/rig.ts`: `buildRig` is now a thin wrapper over
  - `baseRig(f, prevArms, drawn)` — the base pose for one tick, returns a `BasePose`
    (joints + the outputs the caller needs + a copy of the caller's `prevArms`);
  - `solveDrawn(base, state)` — runs the W.501 solver on a copy of the base joints
    and returns the drawn `Rig`.
- `W469S` moved into a solver-only state object (`SolverState`) passed to `solveDrawn`.
- `airNeckLim`, `tickRig`, `bareTick` moved from single variables to `tickStore`:
  `Map<number>` keyed by tick for the air neck limiter and the drawn tick cache,
  `Map<string>` keyed `tick:stage` for the first bare row. `resetDrawLimit` clears them.
- Identity check (tools/w480ident.ts, every joint of all 1808 frames on the four bars,
  joint arrays compared element by element):
  - solver off vs W.464 (ccb4cce): 0 joint differences, 1808/1808 frames;
  - solver on vs a25a309: 0 joint differences, 1808/1808 frames.

## Piece 2 — exact look-ahead ring (this commit)

- `src/sim.ts`: every `Frame` carries a non-enumerable `__sim`; `VaultSim.futureFrame(f, k)`
  returns the exact frame of tick T+k from a rolling shadow sim (a state clone stepped
  with the same 1/240 steps, swing/turn auto-triggered at their ideal beat, re-cloned
  when its frame disagrees with the real one).
- `src/rig.ts`: `ensureLook(base)` keeps the base poses of ticks T..T+12 in a ring buffer
  (`lookRing`). T is the real base pose; one new future tick is built per frame from the
  previous ring entry's saved module state and chained `prevArms` (the chain is advanced
  with each tick's own base elbow/shoulder/hand and the stage seam), in a sandbox that
  saves and restores all base-pipeline per-tick state. The tick-keyed store is swapped
  separately so the current tick's entries are never overwritten.
  The solver's free-arm look-ahead reads `head`, `shoulder`, `elbow`, `hand` of the real
  future base pose at each tick instead of projecting the head from the current velocity
  (the projection remains the fallback when no future frame exists).
- `resetDrawLimit` also clears the ring and the solver state, so each bar/attempt starts clean.

### Ring exactness (tools/w480look.ts, 4 bars)

1804 ticks; 1578 future poses were already in the ring when their tick arrived and
matched the real base head/shoulders; 6 ticks (0.3 %) disagreed (small: pole shoulder
1.5 mm, air 2 mm, first land frame ~2 cm because the land seam state is predicted) and
rebuilt the ring, 15 shadow re-clones. The rest are exact.

### Added cost per frame (tools/w480look.ts)

- look-ahead total (future frame steps + the one new future base pose + sandbox
  save/restore): **about 6.6 ms per drawn frame** on average over the four bars
  (one run: 4.60 7.05, 4.90 5.08, 5.50 6.30, 6.00 5.31 ms/frame; runs on this VM
  vary between 5.7 and 7.5 ms/frame).
- most of that is the shadow sim steps (4 x 1/240 per frame, ~5.7 ms/frame); one
  future base pose + sandbox save/restore is ~0.9 ms/frame.

## Gate table (before = a25a309, after = this commit)

| gate | before | after |
|---|---|---|
| drawnheadarm visible >0.03 m (per bar 4.6/4.9/5.5/6.0) | 28/34/34/31 = 127 (all pen>0 frames 63/58/60/65) | 30/37/33/31 = 131 (all pen>0 frames 66/65/64/58) |
| drawnheadarm hidden >0.03 m | 55 | 54 |
| airlegcheck | FAIL: 3 gates, 0 mutants | FAIL: 3 gates, 1 mutant |
| airshape | FAIL: 4 gates, 0 mutants | FAIL: 4 gates, 0 mutants |
| letgoarm | FAIL (seat worst 1.0068 m) | FAIL (seat worst 1.0068 m) |
| motioncheck | FAIL: 15 problems | FAIL: 20 problems |
| seamcheck | FAIL: 1 position step | PASS |
| landsteps | FAIL (toe step 0.067/0.068 over cap) | FAIL (same) |
| w178glitch | FAIL: 607 problems (168/153/131/155) | FAIL: 566 problems (168/141/120/137) |

`tsc --noEmit` and `npm run build` are clean. Solver off still equals W.464 on all
1808 frames (0 joint differences). No cap, step cap or tolerance was changed.

## W.480 turn 2 — retuned solver against the ring (commit pending)

### Target rule
For each arm and frame, the solver takes the ring poses of ticks T..T+12 and tries
one offset r from the base upper-arm angle at every tick (arm angle = base_k + r).
A candidate r holds when, at every ring tick, the upper arm keeps 0.194 m from the
head and the forearm (from the base hand aim, or the nearest forearm angle that
keeps 0.172 m from the head) keeps 0.172 m. It picks the smallest |r| that holds at
all ticks; ties go to the last direction. The target is today's base arm angle + r.
The velocity projection is removed. The pole hold-grip far arm scores its two elbow
sides by the worst clearance over the ring (the elbow side carries the clearance),
with the same hysteresis; the let-go/air arm uses the same offset rule. The step
budget follows the arm's offset from the base angle: r is spread at |r|/k over the
k frames before it binds (never above the step cap), the forearm keeps the 13 cm
hand-relative-shoulder rule, and the budget tightness shrinks the step smoothly
(binary search) instead of freezing to zero. The upper-arm cap is 13 deg/frame in
the air and 8.8 deg/frame in run/pole/land (the lower cap holds w178glitch and the
per-bar drawn arm counts); the elbow bend changes by at most 9 deg/frame.

### Tick cache fix (found this turn)
The tick-keyed rig/bare/airNeck caches were reused across sims: motioncheck's
variant configs start again at tick 0 and picked up the previous config's cached
rigs (hand 85 cm and ankle 213 cm jumps). baseRig now clears the tick store when
the frame's sim changes; future frames carry the real sim's __sim.

### Gates (a25a309 -> now)
- drawnheadarm visible >0.03 m: 28/34/34/31 = 127 -> 22/26/33/22 = 103; all pen>0 frames 63/58/60/65 -> 53/53/55/51; hidden >0.03: 55 -> 48.
- motioncheck: 15 -> 8 problems (the 7 drawn-hand-step problems are gone; the remaining 8 are the baseline start-of-run joint jump and pole hand jump).
- airlegcheck: 3 gates, 0 mutants -> 3 gates, 0 mutants.
- airshape: 4 gates, 0 mutants -> 1 gate, 0 mutants.
- letgoarm: FAIL seat 1.0068 m -> FAIL seat 1.2100 m.
- seamcheck: FAIL -> PASS.
- landsteps: FAIL -> FAIL (same).
- w178glitch: 607 -> 561 problems (140/136/140/145).
- tsc and npm run build clean; solver off equals W.464 on 1808 frames (0 joint differences).

### Cost (tools/w480look.ts, 4 bars)
Look-ahead ~6.2 ms per drawn frame (one run 7.14/6.17 ms on bars 4.6/4.9; 6.23 ms/frame
overall, of which shadow sim ~5.4 ms/frame). Ring: 1558 of 1584 ticks ahead and exact,
26 mismatches rebuilt.

## W.480 turn 3 (branch w480-smallest-change)
- Ring exact: the shadow replays the 1/240 s bare base builds (updateHair) per future tick before the drawn tick, keeps the tick-keyed air-neck history, and seeds each ring entry's prevArms from the base pose joints (the renderer's rigState overwrite). `tools/w480look.ts`: ahead 1584, mismatch 0.
- Let-go seat: far hand follows f.handLow (W.96 seat path) through the pole let-go; hand clamped to arm reach and blended with the 13 cm step cap, elbow recomputed on the chosen circle side from the actual hand so both bones keep exact length. `letgoarm`: PASS, seat 0.0001 m, bend 144.0..165.4 deg, side 0, steps 0.140 m.
- Land steps: predictive reach limiter over the ring + 0.094 m land hand budget + hand blend. `landsteps`: PASS, hand near/far 0.094/0.094 m, toes 0.067/0.068 m.
- drawnheadarm: two-joint fallback (upper arm + forearm, smallest total |rA|+|rB| over today's ring) when no single offset holds, plus a capped head-avoidance step that keeps each upper arm/forearm segment as far from the head as the geometry allows. Visible >0.03 m: 12/16/14/20 = 62 (limit 103; bar limits 22/26/33/22); hidden 48; flips 0.
- Gates (turn 2 -> now): letgoarm FAIL 1.21 m -> PASS; landsteps FAIL -> PASS; ring 1558/1584 -> 1584/1584 exact; drawnheadarm 103 -> 62 visible; motioncheck 8 -> 8 (same count; baseline run #1 hand jump and pole hand jump remain); seamcheck PASS; w178glitch 561 -> 550 (limit 561); tsc and npm run build clean; solver off = W.464 on 1808 frames (cmp identical). airlegcheck 2 gates / airshape 3 gates changed as side effects of the arm-step changes (not in this turn's acceptance list).
- No cap, tolerance or gate rule changed.
