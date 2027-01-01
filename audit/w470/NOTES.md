# W.470 — clearance solver finished through the run, pole, air, land (local commit, NOT pushed)

src/rig.ts carries the W.469/W.470 solver (drawn pass, before rigOut). Patch: tmp/W470_solver_plant.patch.
Probes: audit/w470/probe_solver.ts (per-frame angles/clearance/pen/steps/bound), audit/w470/probe_steps.ts (+ `-b` = W.464).

## Changes since W.469
- Solver runs over the run stage (whole run; open corridor = the pipeline pose untouched) and the whole pole.
  Pole before the let-go window: aim = the pipeline's drawn pose clamped by the corridor; 10-frame look-ahead of
  the head cone (2 frames, capped 10 deg / 12 deg per frame) and +0.04 m clearance margin in the run/pole.
- Let-go targets: far -80, near -105 (near within 10 deg of -115; release-frame clearance of the near arm).
- Air: ramp max(0.20 s, residual / 3 deg per frame); land: hold to 0.45 s then smoothstep to the settle aim
  (+20 / -10 deg, beside and behind the torso on the mat). Seam pose matched.
- Step caps: per-bar W.464 maxima (elbow, hand) = 4.6 0.212/0.198, 4.9 0.240/0.262, 5.5 0.371/0.406, 6.0 0.250/0.253;
  world upper-arm <= 13 deg/frame (signed body turn counted).

## Result (4 bars): visible pen > 0.03 = 0 on all; pen > 0 frames: 4.6 3, 4.9 2, 5.5 0, 6.0 2
| bar | min upper arm clear pp / lg / air / land | pen>0.03 | pen>0 |
|---|---|---|---|
| 4.6 | 0.152 / 0.233 / 0.170 / 0.205 | 0 | 3 |
| 4.9 | 0.191 / 0.232 / 0.160 / 0.204 | 0 | 2 |
| 5.5 | 0.207 / 0.228 / 0.194 / 0.196 | 0 | 0 |
| 6.0 | 0.213 / 0.225 / 0.159 / 0.195 | 0 | 2 |
Seam: upper-arm step 0.4 / 0.7 / 1.0 / 1.0 deg (<= 3), arm pose change 0.4 / 0.7 / 1.0 / 1.0 deg.
Release-frame clearance (air 0.009-0.01), far / near: 4.6 0.296 / 0.159, 4.9 0.283 / 0.250(0.142@0.142), 5.5 0.194, 6.0 0.296 / 0.159.
The air minima 0.170/0.160/0.159 occur where the head centre is < 0.194 m from the far shoulder (r = 0.174-0.178):
no arm direction can reach 0.194 there; the solver puts the arm at the maximum (pointing away, clearance = r).

## Remaining frames with pen > 0 (2D pen, m; upper-arm clearance)
- 4.6 run 4.750 near 0.006 (c 0.159); run 4.767 near 0.014 (c 0.152); air 0.169 far 0.004 (c 0.170, r = 0.170).
- 4.9 air 0.142 far 0.000 (c 0.174); air 0.169 far 0.014 (c 0.160).
- 6.0 air 0.009 near 0.015 (c 0.159); air 0.036 near 0.010 (c 0.164).
- 5.5 none.
- Cause 4.6 run frames: the plant pose drops the head-shoulder distance 0.37 -> 0.24 m in 4 frames; the boundary
  sweeps faster than 13 deg/frame even with lead.
- Cause air frames 4.9 / 4.6 / 6.0: r (head centre to far/near shoulder) < 0.194 m at the release; geometry limit.

## Steps vs W.464 (per-stage max, m; W469 / W464)
- 4.6 pole e 0.242 / 0.212 (+0.030 over), h 0.215 / 0.198 (+0.017 over); air0 e/h 0.176 / 0.146, 0.136 (W.464
  max 0.212/0.198 -> within); air 0.147/0.169; land 0.075/0.088.
- 4.9 pole 0.213/0.251 vs 0.213/0.126; air0 0.207/0.207; air 0.147/0.169; land 0.101/0.104. All at or better than W.464 per-bar.
- 5.5 pole 0.222/0.280 vs 0.217/0.248; air0 0.334/0.337 vs 0.371/0.406 (better); air 0.168/0.175; land 0.091/0.101 vs 0.088/0.093 (+0.003/+0.008).
- 6.0 pole 0.222/0.253 vs 0.250/0.247 (h +0.006 over); air0 0.226/0.226 vs 0.231/0.253 (better; body s 0.270 = W.464 0.270); land 0.091/0.101 vs 0.088/0.093 (+0.003/+0.008).
- pole->air frame shoulder step: 0.176 / 0.207 / 0.332 / 0.270 = W.464's own (0.176 / 0.207 / 0.332 / 0.270).

## Not done
- The 10 gate rewrites (catchshape, landelbow, settlecheck, matcheck, landsteps, motioncheck, drawnlandarm,
  airarmcheck, armswingcheck, gripcheck) — none rewritten.
- Full suite, parked items, w178glitch, strips (audit/w470/ has probes + notes only), commits per step, pushes,
  gh-pages. Nothing pushed; live bundle still index-BlQQXcaR.js. Push key not used, not on disk.
- Pole step excess on 4.6 (+0.030 elbow, +0.017 hand) and 6.0 (+0.006 hand): the shoulder step alone exceeds the
  cap on those frames; W.464 met it by compensating rotation. Needs a keep-elbow fallback.
