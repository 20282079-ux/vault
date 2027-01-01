# W.472 attempt — motioncheck/landsteps NOT fixed, no push

- Tried to fix motioncheck's handF 21 cm jump at pole #1163: (a) run/pole lead margin 0.08 -> run only, (b) look-ahead clamp gated to the run, (c) lead margin per side (near arm only), (d) pole ramp blend from the base pose over 8 frames, (e) keep fallback clamped to 13 deg/frame.
- Results: (b)+(c) lowered the pole clearance (cu pp 0.168/0.194/0.182/0.175, under 0.194 on 3 bars) -> rejected. (d) put the arm back on the base pole pose: hidden pen >0.03 2/3/1/2 frames and handN 29 cm at pole #1163 -> rejected. (a) pole e 0.212 (was 0.190), handF hip-relative step still ~20 cm at pole 0.054/0.071.
- Root cause found but not fixed: the drawn far hand in the first pole frames (motioncheck chain with the run->pole seam) wanders relative to the hip midpoint by 0.12-0.21 m per 240 Hz frame, while W.464's is 0.000-0.070 m. The base pole pose at the pole start is NOT clear of the head (cu 0.23-0.25 with the head passing), so the solver must move the arm there, and its 13 deg/frame + budget clamp leaves the hand off the grip during the seam blend frames.
- src/rig.ts restored to 6d597b5 (the shipped state). Live bundle stays index-DITfKi30.js.
- landsteps (hand 0.104 vs cap 0.095), the 10 gate rewrites, the full suite and the strips were not done.
- Probes: tmp/q578.ts (240 Hz drawn chain, first pole frames), tmp/q579.ts (same on the motioncheck chain with the seam).

## W.472b — grip-pinned far arm in the pole (tried, rejected)
- Implemented: in the pole (handFreeFar false) the far arm is solved as two bones with the hand pinned
  to the pipeline's grip point; the elbow takes the two circle solutions, scored by clearance (upper
  arm >= 0.194, forearm >= 0.172) and upper-arm world step <= 13 deg; the hand is written exactly at the
  grip point. Near arm unchanged.
- Result on the motioncheck chain (240 Hz, hip-relative handF step, first pole frames): still 14.1 cm @0.037,
  21.0 cm @0.054, 15.3 cm @0.071 (W.464: 1.1 / 3.3 / 5.1 cm). Frames >= 0.087 drop to 5.1-5.6 cm.
- Cause of the remainder (measured): the drawn HIP MIDPOINT itself differs from W.464 by 0.2-0.3 m in the
  pole (W.471 -2.91,0.97 vs W.464 -3.11,1.06 at 0.054; -2.86,0.93 vs -3.13,1.08 at 0.071) and steps
  0.15-0.16 m per 240 Hz frame through the run->pole seam blend. The hand step is NOT the fault: the drawn
  body is. The run's lead margin on the near arm shifts the drawn body at the end of the run (the body
  walk keeps the arm reachable), and the pole body inherits it through the seam pose.
- Also worse: pole elbow step 5.5 0.261, 6.0 0.301 (W.464 0.217 / 0.250); air elbow/hand up to 0.234.
- Rejected and reverted: src/rig.ts = 6d597b5 (shipped). No push; live bundle index-DITfKi30.js.

## W.472c — body fixed by construction: diagnosis only (no fix landed)
- Probe tmp/q580.ts prints the drawn root and hip midpoint for the run's last 22 frames (f1125-1147 at 240 Hz,
  the 60 Hz frames before the pole; the run row offset f270-f295 was wrong in the first try) and the first 21 pole
  frames, W.464 vs the solver: audit/w471/q580_base.txt, q580_now.txt, q580_off.txt.
- RUN: root and hip midpoint identical to W.464 on every frame (0 diffs).
- POLE: root identical on every frame; hip midpoint identical for 0.021-0.033, then differs: 0.037 8 cm,
  0.054 22 cm (W.471 -2.9079,0.9664 vs W.464 -3.1095,1.0590), 0.071 28 cm (W.471 -2.8616,0.9295 vs -3.1302,1.0802).
- With the solver's joint writes disabled (state still updated): 0 diffs over all 43 frames. So the drawn body
  moves ONLY because the solver's arm override feeds back into the next frame's buildRig. The link is one of the
  caller-owned prevArms fields (handN/F, elbowN/F, dn/df or seam.pose=prevJoints); prevArms.hn/hf are only read
  by the rate guard and seam.pose is not read in the pole, so the link is not yet identified.
- Not landed: a fix that keeps the body = W.464 while the solver still draws its arm. src/rig.ts = 6d597b5. No push.
