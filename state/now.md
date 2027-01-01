# now

## W.469 (2027-01-01) — NOT LANDED: clearance-constrained arm solver prototype
- Built (drawn pass, before rigOut): corridor around the head (upper arm >= 0.194 m, forearm >= 0.172 m), corridor-travelling aim, 3 deg side hysteresis, world 13 deg/frame, elbow/hand budgets outside the pole, phases pp/lg/air/land, new settle aim (+20/-10 deg beside the torso). Patch tmp/W469_solver_attempt.patch; probe audit/w469/probe_solver.ts; numbers audit/w469/solver_measure.txt; notes audit/w469/NOTES.md.
- Holds: let-go window (min upper arm 0.221/0.229/0.232/0.194) and settle land (0.205/0.204/0.196/0.195); seam 0.4/0.7/1.0/1.0 deg; land elbow/hand steps 0.075-0.104.
- Fails: pole before the window (min upper arm 0.116/0.114/0.080/0.088; the pipeline's pole pose starts inside the cone, ~3 frame exit); first air frame (0.151/0.141/0.194/0.138; cone sweeps over the arm at the release); pen > 0 frames 5/6/3/5; air elbow/hand steps at the pole->air launch frame equal the shoulder step (0.176-0.336).
- Not reached: 10 gate rewrites, plant near arm, suite, strips, commit, push. Tree = W.464 (tsc clean).
