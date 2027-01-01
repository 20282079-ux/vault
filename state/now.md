# now

## W.471 (2027-01-01) — solver: keep-the-elbow fallback + wider plant lead; real drawnheadarm PASS; local commit, NOT pushed
- tools/drawnheadarm.ts: visible >0.03 = 0 all bars; hidden >0.03 = 0; flips 0; visible pen>0 frames 2/2/0/0 (4.60 f356 0.006, f357 0.011; 4.90 f358 0.023, f359 0.017).
- Min upper-arm clear (run+pole / lg / air / land): 4.6 0.198/0.233/0.170/0.205; 4.9 0.218/0.232/0.160/0.204; 5.5 0.221/0.232/0.194/0.196; 6.0 0.221/0.232/0.159/0.195. Plant frames 4.750/4.767 now clear.
- Steps: per-bar max all at/below W.464. Per-stage over W.464: 6.0 pole hand 0.252 (+0.005), 5.5 pole elbow 0.235 (+0.018), 5.5/6.0 land hand 0.101 (+0.008).
- Not done: 10 gate rewrites, suite, parked, w178glitch, strips, pushes, gh-pages. Live index-BlQQXcaR.js.

## W.471 fix (same session): keep fallback clamped to 13 deg/frame in the let-go; 4.6 pole e 0.190 h 0.198; drawnheadarm PASS; motioncheck OPEN (handF 21 cm pole #1163, 8 attempts).

## W.471 PUBLISHED (2027-01-01): main/w120/wland 6d597b5 (ccb4cce..6d597b5), gh-pages 120d500 (index-DITfKi30.js), live verified with cache-buster (bundle 200, 338659 bytes). Push key deleted. OPEN: motioncheck handF 21 cm pole #1163 (8 attempts); gate rewrites not done; full suite/strips not done.

## W.472 attempt (2026-01-01): motioncheck/landsteps NOT fixed; src/rig.ts restored to 6d597b5 (shipped); no push. Notes audit/w471/NOTES_W472.md. Live index-DITfKi30.js.

## W.472b: grip-pinned far arm tried+rejected (motioncheck still red: the drawn hip midpoint itself shifts 0.2-0.3 m in the pole, 0.16 m/frame through the run->pole seam; pole/air steps worse). src=6d597b5. No push.

## W.472c (diagnosis only): run body = W.464 exactly; pole body identical until 0.037 then drifts to 0.28 m ONLY because the solver's arm override feeds back into the next buildRig (0 diffs when the override is off). Link not yet found. src=6d597b5, no push.

## W.473: solver = drawing layer (jD drawn copy, jBase state; render/landread/motioncheck state=base, drawnheadarm reads drawnJoints). Body = W.464 (0 diffs, 43 rows). motioncheck still red (handF pole #1163 21 cm; far arm lags the grip in the pole). drawnheadarm 1/1/0/0 pen frames, >0.03 = 0. Pinning rejected (clearance collapse). Not pushed.

## W.473b: far arm = base in the pole tried+rejected (drawnheadarm 6.00: 12 visible frames over 0.03, worst 0.161 m; motioncheck handF 23 cm at pole 0.054). src=db55178. No push.

## W.474: 0.12 m hand-step budget rule tried+rejected (clearance collapses: pp 0.004-0.030, lg 0.005-0.021 in the let-go; the solver needs >0.12 m per frame at the plant and in the let-go). src=db55178. No push.

## W.474 PUBLISHED: main/w120/wland 30fb3c1 (drawing layer db55178 + publish record 75c5d27), gh-pages 64a5e3f, live index-BTlSWVZp.js (200, 338773 bytes, cache-buster). Key deleted. OPEN: motioncheck handF 21 cm pole #1163; landsteps hand 0.104; gate rewrites, suite, strips not done.

## W.475: landsteps fixed by the pose (land hand budget 0.094): hand step 0.104 -> 0.094 (cap 0.095), landsteps PASS, drawnheadarm unchanged (1/1/0/0, >0.03 = 0). Gate rewrites (10), suite table and strips NOT done. motioncheck open (21 cm pole #1163) recorded in decisions.md.

## W.480 rollback + gate triage (branch w480-smallest-change, not pushed)
- gh-pages rolled back: commit 3988c59 restores the W.464 tree; live = index-BlQQXcaR.js (cache-buster verified, 200, 332846 bytes). Working branches untouched (main/w120/wland = 0e07c0a).
- Triage of the 3 old-target gates (failures at 0e07c0a):
  - catchshape: ALL 3 facts are old targets (far hand fwd 0.284 vs >=0.4; far elbow 0.311 above shoulder = elbow-height fact; near rest bend 150.0 vs >=170, new settle -20 gives 150). Pose fits new targets.
  - landelbow: 181 facts, every type is an old target: far elbow side/want -1 (mat-side) 22, far elbow above shoulder 22, near elbow above shoulder 16, near elbow side 16,0 early cross, far hand fwd >=0.4 22, near hand above shoulder 45, near rest bend >=170 14, near rest skin 14, hand rises 8. No pose-only fault found in the printed types.
  - airarmcheck: MIXED. Target: elbow 0.32 above shoulder at contact. POSE FAULTS: hands come within 0.000 m at air 1.32 (want > 0.1) - same fault as airlegcheck; elbow bend 162.8 > 150 (new bend target 15-150 also fails).
- Cause of the 0.000 m hand gap: the solver's far arm goes to a fixed let-go aim so that the two drawn hands meet in the air (letgoarm far hand 1.229 m off seat; airlegcheck gapMin 0.000 at f401; airarmcheck gap at air 1.32). Fix = smallest-change clamp in the solver (agent not yet done).

## W.480 restructure (branch w480-smallest-change, not pushed)
- Piece 1 (commit 9b77ee2): buildRig split into baseRig(f, prevArms) + solveDrawn(base, state); W469S in a solver state object; airNeckLim/tickRig/bareTick in a tick-keyed store. Identity: solver off = W.464 drawn joints, solver on = a25a309 drawn joints, 0 joint differences on 1808 frames x 4 bars.
- Piece 2: exact T..T+12 look-ahead ring (sim shadow frames via VaultSim.futureFrame; future base poses in a state sandbox with chained prevArms; solver reads real future head/shoulder/elbow/hand). resetDrawLimit now clears the ring and solver state.
- Ring: 1578/1584 ticks exact, 6 small mismatches (<=2 cm, rebuilt); added cost ~6.6 ms/drawn frame (5.7-7.5 on this VM), mostly the 4 shadow sim steps.
- Gates (a25a309 -> now): drawnheadarm 127 -> 131 visible >0.03; airlegcheck 3g/0m -> 3g/1m; airshape 4g/0m -> 4g/0m; letgoarm FAIL same; motioncheck 15 -> 20; seamcheck FAIL -> PASS; landsteps FAIL same; w178glitch 607 -> 566. Details audit/w480/LOOKAHEAD.md.

## W.480 turn 2 (branch w480-smallest-change)
- Solver retuned to one offset r over T..T+12 ring poses (no velocity projection); spread offset over frames left; smooth budget (binary search, no freeze); elbow bend <= 9 deg/frame; upper cap 13 deg air / 8.8 deg run-pole-land. Hold-grip elbow side scored over the ring. Tick store now cleared on sim change (fixed cross-config cache hits behind the motioncheck and airlegcheck regressions).
- Gates: drawnheadarm 103 visible (was 127) / 48 hidden (was 55); motioncheck 8 (was 15); airlegcheck 3 gates 0 mutants; airshape 1 gate 0 mutants; letgoarm FAIL 1.21 m; seamcheck PASS; landsteps FAIL same; w178glitch 561 (limit 566); tsc/build clean; solver-off = W.464.
- Cost 6.2 ms per drawn frame; ring exact 1558/1584 ticks, 26 mismatch rebuilds. Details audit/w480/LOOKAHEAD.md.

## W.480 turn 3 (branch w480-smallest-change, committed this pass)
- Ring exact 1584/1584 ticks (replay of substep bare base builds + renderer rigState chain seed + air-neck history). Let-go hand exact on f.handLow with elbow circle side and bone lengths exact (letgoarm PASS seat 0.0001 m, bend 144-165, side 0). Landsteps PASS hands 0.094/0.094, toes 0.067/0.068. drawnheadarm 62 visible (12/16/14/20), hidden 48, flips 0 via two-joint fallback + capped head-avoidance step. motioncheck 8, seamcheck PASS, w178glitch 550, tsc/build clean, solver off identical W.464 on 1808 frames. airlegcheck/airshape not in this turn's acceptance; side effects open. Details audit/w480/LOOKAHEAD.md.
