# now

## W.470 (2027-01-01) — solver over run/pole/air/land; local commit, NOT pushed
- Solver in src/rig.ts (drawn pass): corridor around the head (upper arm 0.194, forearm 0.172), run+pole pre-phase with 10-frame look-ahead + 0.04 margin, let-go near -105 / far -80, air ramp, settle +20/-10. Patch tmp/W470_solver_plant.patch; probes audit/w470/probe_solver.ts, probe_steps.ts; notes audit/w470/NOTES.md.
- Result: visible pen > 0.03 = 0 on all 4 bars; pen > 0 frames 3/2/0/2 (4.6 run 4.750 pen 0.006, run 4.767 pen 0.014, air 0.169 pen 0.004; 4.9 air 0.142 0.000, 0.169 0.014; 6.0 air 0.009 0.015, 0.036 0.010).
- Min upper-arm clearance pp/lg/air/land: 4.6 0.152/0.233/0.170/0.205; 4.9 0.191/0.232/0.160/0.204; 5.5 0.207/0.228/0.194/0.196; 6.0 0.213/0.225/0.159/0.195. Air minima are where head-to-shoulder r < 0.194 (geometry limit).
- Seam 0.4/0.7/1.0/1.0 deg. Pole->air shoulder step 0.176/0.207/0.332/0.270 = W.464's own.
- Step excess vs W.464: 4.6 pole elbow +0.030, hand +0.017; 6.0 pole hand +0.006; land hand +0.008 (5.5, 6.0).
- Not done: 10 gate rewrites, suite, parked, w178glitch, strips, pushes, gh-pages. Live index-BlQQXcaR.js.
