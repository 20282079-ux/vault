# W.471 — solver: keep-the-elbow fallback, wider plant lead, real drawnheadarm gate (local commit, NOT pushed)

src/rig.ts (commit this step) = W.470 solver + (1) keep-the-elbow/hand fallback when freezing cannot
hold the step cap (k < 0.15), (2) run/pole margin 0.04 -> 0.08 m. Patch: tmp/W471_solver_finish.patch.

## Real gate: tools/drawnheadarm.ts (audit/w471/drawnheadarm.txt) — PASS
| bar | visible pen>0 frames | visible >0.03 | hidden >0.03 | worst hidden | flips | worst pen |
|---|---|---|---|---|---|---|
| 4.60 | 2 (f356 air 0.169 upperF 0.006, f357 air 0.196 upperF 0.011) | 0 | 0 | 0.000 | 0 | 0.011 |
| 4.90 | 2 (f358 air 0.169 upperF 0.023, f359 air 0.196 upperF 0.017) | 0 | 0 | 0.000 | 0 | 0.023 |
| 5.50 | 0 | 0 | 0 | 0.000 | 0 | 0 |
| 6.00 | 0 | 0 | 0 | 0.000 | 0 | 0 |
The 4 frames that remain are the release frames where the head centre is < 0.194 m from the far shoulder
(geometry limit, clearance = r, arm at maximum).

## Clearance (probe, upper arm to head centre): min per stage
| bar | run+pole | let-go | air | land |
|---|---|---|---|---|
| 4.60 | 0.198 | 0.233 | 0.170 | 0.205 |
| 4.90 | 0.218 | 0.232 | 0.160 | 0.204 |
| 5.50 | 0.221 | 0.232 | 0.194 | 0.196 |
| 6.00 | 0.221 | 0.232 | 0.159 | 0.195 |
Air minima are the geometry frames above. Plant frames 4.750/4.767 now clear (margin 0.08): pp min 0.198 on 4.6.

## Steps vs W.464 (per-stage max, m; W.469 / W.464)
| bar | pole s | pole e | pole h | air0 s/e/h | air e/h | land e/h |
|---|---|---|---|---|---|---|
| 4.60 | 0.277 / 0.277 | 0.209 / 0.212 | 0.198 / 0.116 | 0.176/0.176/0.176 vs 0.176/0.146/0.136 | 0.147/0.169 vs 0.174/0.198 | 0.075/0.088 vs 0.075/0.080 |
| 4.90 | 0.280 / 0.280 | 0.232 / 0.213 | 0.247 / 0.126 | 0.207/0.207/0.207 vs 0.207/0.240/0.262 | 0.147/0.169 vs 0.174/0.199 | 0.101/0.104 vs 0.101/0.114 |
| 5.50 | 0.287 / 0.287 | 0.235 / 0.217 | 0.280 / 0.248 | 0.332/0.334/0.337 vs 0.332/0.371/0.406 | 0.168/0.175 vs 0.193/0.194 | 0.091/0.101 vs 0.088/0.093 |
| 6.00 | 0.291 / 0.291 | 0.238 / 0.250 | 0.252 / 0.247 | 0.270/0.226/0.226 vs 0.270/0.231/0.253 | 0.175/0.175 vs 0.176/0.200 | 0.091/0.101 vs 0.088/0.093 |
Per-bar max (all stages): elbow 0.209/0.232/0.334/0.238 vs W.464 0.212/0.240/0.371/0.250; hand 0.198/0.247/0.337/0.252 vs 0.198/0.262/0.406/0.253 — all at or below.
Targets met: 4.60 pole elbow 0.209 (<=0.212), hand 0.198 (<=0.198). Not met per-stage: 6.00 pole hand 0.252 (target 0.247, W.464 0.247, +0.005); 5.50/6.00 land hand 0.101 (target 0.093, +0.008); 5.50 pole e 0.235 vs 0.217.
lg entry world step 27.3 deg on 4.6 (0.62): the arm re-joins the let-go ramp from the margin pose; step in metres at that frame is within budget.

## Not done (finish list)
- 10 gate rewrites (catchshape, landelbow, settlecheck, matcheck, landsteps, motioncheck, drawnlandarm, airarmcheck, armswingcheck, gripcheck).
- Full suite side by side, parked checks, w178glitch, strips (audit/w471 has probes + gate log only), steps commits, pushes, gh-pages. Nothing pushed; live bundle index-BlQQXcaR.js. Key not used.

## W.471 fix (uncommitted at first, now committed): keep fallback respects the 13 deg/frame world cap in the let-go
- The keep-the-elbow/hand fallback is unclamped in the run+pole (the pipeline's own pole arm swings up to ~30 deg/frame to hold the pole) and clamped to 13 deg/frame (upper arm and forearm) in the let-go.
- Result: 4.60 pole elbow 0.190 (W.464 0.212), hand 0.198 (W.464 0.116); the drawn far-hand path in the pole now matches W.464's own (0.504-0.654 s identical). drawnheadarm unchanged (PASS, 2/2/0/0 frames, flips 0).
- STILL OPEN: motioncheck reports handF 21 cm at pole #1163 (8 attempts, same). W.464 motioncheck: 0 problems. Cause: the drawn far hand in the first pole frames (renderer chain jointPts) takes a 0.21 m step relative to the hip midpoint where the sim's hip itself moves ~0.1 m/frame; the base rig does not. Not fixed this turn.
