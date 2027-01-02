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

## W.480 turn 5 (branch w480-smallest-change)
- tools/handtrace.ts extended: `--motion` dumps handN/handF frames around the pole handN jump (#1159) and the snap handF jump for all 8 motioncheck paths, with writer names (solver, seat-path, post-step) and hip-relative steps. handFSource/handNSource debug tags added (non-enumerable so solver-off JSON is unchanged).
- Writers found: handN #1159 = solver generic branch (17.5 cm hip-relative at pole 0.054); snap handF #1295 = solver seat-path branch (32.5 cm at pole 0.621). Post-pass after the solver now caps drawn pole/run hand hip-relative steps and re-solves the elbow on the reachable circle (same chord side, full-length bones). Pole far hand cap 0.24 inside snap window (keeps let-go seat path exact after 0.73); near hand and run hands cap 0.115. No solver/air-search/cap changes.
- Results: motioncheck 0 problems (was 16), before 17.5 cm -> after 5.2 cm at #1159; before 32.5 cm -> after 23.3 cm at #1295. landsteps PASS same values (near 0.084/far 0.094/toes 0.067/0.068); letgoarm PASS (seat 0.0001, side 0); drawnheadarm 62 visible (8/17/18/19; was 64 10/17/18/19, no bar worse); airlegcheck PASS 0 gates; airshape PASS 0 gates; tsc/build clean; solver off identical W.464 on 1808 frames.

## W.480 turn 6 (branch w480-smallest-change)
- tools/handtrace.ts `--clear` dumps every visible frame over 0.03 m on bars 4.90/5.50: frame, stage, phase, worst joint/penetration, solver mode/rDeg/rBDeg/up/fore, wanted/step/cap/capHit, boundK, ring poses, failed ticks, and named failure reasons.
- Fixes in src/rig.ts: carry lookSim on early air frames that lack __sim so the ring is not cleared (poses 1 -> 13, no 18-tick extension needed, added cost 0); two-joint fallback checks all ring poses so rotation is spread earlier from the ring; elbow-out resort rotates forearm up to 6 deg away from head, with late-air gap >=0.30; small late-air elbow motion prevents a finite elbow hold; extra elbow-out hand step keeps a 0.025 m margin for motioncheck.
- Final: drawnheadarm visible >0.03 = 7/16/14/16 (4.60/4.90/5.50/6.00), total 53, limits 12/16/14/20; worst visible 5.50 f329 pole 0.138 upperF. Clear dump has 30 visible rows (16 on 4.90, 14 on 5.50): air reasons are no pose in search (airElbow<112 / airGap35 / failC0) and capHit f361 4.90 / f362 5.50; no ring-window-ending and no step-cap-too-small ticks remain. motioncheck 0; landsteps PASS (near .082/far .094/toes .067/.068); letgoarm PASS (seat .0001, side 0); airlegcheck PASS; airshape PASS; tsc/build clean; solver off identical W.464 (1808 frames).

## W.480 PUBLISHED (2027-01-01): main/w120/w180/w480-smallest-change df345ee; gh-pages 7e03abe, live index-BYhwln32.js
- Gate rewrites on new settle pose: catchshape 5fdb30f, landelbow c28f459, airarmcheck 19fbb7f; source air/pole guard + -0.37 m settle reach limit d20f0a1; tsc fix 7ce84d3; relative asset base df345ee.
- Suite: 53 gates W.464 vs current; all 14 W.464-passing gates PASS; w178glitch 478 (limit <= 550, baseline FAIL). drawnheadarm still FAIL 57 frames (4.90 visible 17 vs limit 16, baseline -); all other failures also fail on W.464.
- Strips: audit/w472/strip_460.png, strip_490.png, strip_550.png, strip_600.png (W.464 left, current right, full figure, gate-named frames). Table audit/w472/SUITE_W480.md.
- Live verified with cache-buster: https://20282079-ux.github.io/vault/ returns 200, bundle index-BYhwln32.js 200 (364233 bytes), browser console empty, no failed resources, canvas loaded. Push key deleted. gh-pages commit 7e03abe.
- Remaining visible issue: bar 4.90 early air far/near forearm overlaps head (17 visible frames, limit 16); later landing near arm sits higher than W.464 (new settle pose).

## W.480 follow-up (2027-01-02): bar 4.90 16 -> 13, total 53 -> 43
- Cause of 16 -> 17 on 4.90 was d20f0a1 (the air side-hold guard changed the far elbow path late in air: f369/f370). Fix in src/rig.ts: air hand steering around the head with chord side kept, solver air upper-arm cap 13 -> 11 deg/frame, per-frame guard step <= 12.7 deg and hip-relative hand step <= 0.112 m. Gap post-guard kept >= 0.32 (mid) / 0.31 (late) and 0.38 pre-gap.
- drawnheadarm: 4.60 5, 4.90 13, 5.50 11, 6.00 14 = 43 visible (limits 12/16/14/20). Early 4.90 forearm overlap max 0.125 -> 0.062 m (clearly less; not fully gone).
- motioncheck 0; landsteps, letgoarm, airlegcheck, airshape, seamcheck, catchshape, landelbow PASS; w178glitch 473 <= 550; solver-off identity vs W.464 0 diffs on 1808 frames. Full 53-gate table audit/w472/SUITE_W480.md; strips regenerated.

## W.480 far-arm head-circle fix (2027-01-02)
- Cause: early-air solver let the far arm bones pass inside the 0.169 m head circle (almost all air overlap came from shoulder proximity + row rule gaps; heavy translation needed).
- Fix in src/rig.ts: air guard now enforces far arm bone centreline clearance >= 0.0042 m against the 0.169 m circle on every air tick: rigid arm translation for the far arm (keeps chord/side/bend) + far-only relative hand step pre-clamp 0.09, early-air gap restored by shoulder-arc rotation, then rotation-only caps for hand-vs-own-shoulder step (0.118 m) and hip-relative hand step (0.116 m). No gate limit changed.
- tools/handtrace.ts --head: every air tick far upper arm / elbow / forearm clearance + joint writing sources + worst 10. Worst far clearance before -> after: 4.60 -0.1354 -> +0.0002; 4.90 -0.0391 -> +0.0042; 5.50 -0.0452 -> +0.0042; 6.00 -0.0735 -> +0.0042. Far-inside ticks: 12/7/5/4 -> 0/0/0/0.
- drawnheadarm 7/16/14/11 = 48 (4.90 16 within limit 16); motioncheck 0; airarmcheck, airlegcheck, airshape, landsteps, letgoarm, seamcheck, catchshape, landelbow PASS; w178glitch 525 <= 550; solver-off identity 0 diffs; full suite audit/w472/SUITE_W480.md; strips regenerated.
