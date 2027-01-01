# W.469 — clearance-constrained arm solver: prototype measured, NOT landed

Nothing shipped. Source stays W.464 (clean, tsc passes). Patch: `tmp/W469_solver_attempt.patch`.
Probe: `audit/w469/probe_solver.ts` (buildRig chain as tools/landread.ts). Numbers: `audit/w469/solver_measure.txt`.

## Built (drawn pass, src/rig.ts, before rigOut)
- Per-arm corridor around the head: upper-arm segment keeps >= 0.194 m from the head centre;
  forearm segment >= 0.172 m (headR 0.112 + forearm radius + margin; the 0.194 rule is the
  upper-arm axis). Corridor = circle minus the head cone (theta +- delta0, delta0 exact for
  the segment length). The AIM itself travels the corridor from the phase start pose to the
  phase goal, so it goes round the head on the side it came from (3 deg hysteresis on the
  side end); the arm follows the aim inside the corridor.
- Phases: pole before the let-go window (aim = pipeline's own drawn pose, clamped by the
  corridor); pole let-go window (last 0.45 s: aim -> far -80 / near -145, forearm -116 / -175);
  air (aim -> -115 / -145, bend 150, ramp max(0.20 s, residual/3 deg per frame)); land (hold
  to 0.45 s, then smoothstep to the settle aim: upper arm +20 deg, forearm -10 deg = beside
  and behind the torso on the mat; old target was the old mat pose 0.45-0.85 s).
- Rates: world upper-arm step <= 13 deg/frame (corridor step limited by the signed budget,
  the body's own turn counts); elbow/hand steps <= max(W.464 per-bar air max, shoulder step
  + 0.012) outside the pole.
- Old settle target: blend to the old mat pose (the pipeline arm pose at ~0.85 s; the pose
  that carries the 196 visible crossings). New target: upper arm +20 deg / forearm -10 deg
  from the down axis, held to the end, clearance >= 0.194 enforced.

## Measured (bar: min upper-arm clearance pp/lg/air/land; pen > 0.03 and > 0 frames over pp..land 1.10)
| bar | pp | lg | air | land | pen>0.03 | pen>0 | min upper-arm/forearm mixed c (lg/air/land) |
|---|---|---|---|---|---|---|---|
| 4.60 | 0.116 | 0.221 | 0.151 | 0.205 | 2 | 5 | 0.221 / 0.151 / 0.205 |
| 4.90 | 0.114 | 0.229 | 0.141 | 0.204 | 2 | 6 | 0.229 / 0.141 / 0.204 |
| 5.50 | 0.080 | 0.232 | 0.194 | 0.196 | 2 | 3 | 0.232 / 0.194 / 0.196 |
| 6.00 | 0.088 | 0.194 | 0.138 | 0.195 | 4 | 5 | 0.194 / 0.138 / 0.195 |
- The let-go window (lg) and the settle (land) hold the 0.194 upper-arm rule on all bars
  (min 0.194). Let-go output angles at the release: near -145/-143/-124/-129, far -80/-79/-75/-79.
- Seam: upper-arm world step 0.4/0.7/1.0/1.0 deg, angle change 0.4/0.7/1.0/1.0 deg (<= 3).
- Land steps (from W.464): 4.60 0.075/0.088 elbow/hand; 4.90 0.101/0.104 at 0.02 (seam body
  fall); 5.50 0.091/0.101; 6.00 0.091/0.101. Land shoulder is the body's own.
- Air steps: 4.60 0.176/0.176 at 0.01, 4.90 0.207/0.207 at 0.01 (pole->air launch frame:
  shoulder step 0.21/0.33 m in that frame); 5.50 0.334/0.336 at air -0.004; 6.00 0.257/0.257 at
  0.01. Inside the air the arm's own steps stay at the W.464 budget; the excess is the
  shoulder's own pole->air step (the arm cannot move less than the shoulder).
- airarmcheck/seam/flip: not run (no flip by construction: the corridor is one continuous
  coordinate).

## Still failing (one number each)
- pp (pole before the let-go window): min upper-arm clearance 0.116/0.114/0.080/0.088 at
  the pole start/early pole (base drawn arm at 0.004: near upper arm 0.124 m from the head
  centre, pen 0.040; the pipeline's pole pose starts inside the cone, exit takes ~3 frames
  at 13 deg/frame).
- air 0.01: min upper-arm clearance 0.151/0.141/0.194/0.138: the pole->air frame moves the
  head/shoulder geometry so the cone sweeps over the arm at the release; exit takes 1-3 frames.
- pen > 0: 5/6/3/5 frames over pp..land; see solver_measure.txt (-d for frame rows: angles,
  clearance, bound, corridor coordinates).
- Not reached: gate rewrites (10 named), plant near arm (run f282-f284, pole f286-f289),
  settlecheck/matcheck/posecheck/w178glitch/full suite, strips, commits, pushes.
  drawnheadarm still 196 visible / 263 all-pen at W.464.
