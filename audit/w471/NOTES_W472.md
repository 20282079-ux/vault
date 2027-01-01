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

## W.473 — solver is a DRAWING LAYER (landed, local commit)
- src/rig.ts: `jBase = { ...joints }` (the base pipeline's pose) and `jD = { ...joints }` (the drawn copy); the
  solver writes ONLY jD; Rig.j = jD (drawing, gates), Rig.jBase = base (state).
- src/render.ts: prevJoints / prevElbowN/F / elbow dirs = rig.jBase; new public `drawnJoints` = rig.j.
- tools/landread.ts, tools/motioncheck.ts: chain state (prevJoints, prevArms.n/f/hn/hf/dn/df, seam pose) = jBase;
  the measured/drawn pts stay rig.j. tools/drawnheadarm.ts reads rend.drawnJoints.
- Body (tmp/q580.ts, W.464 vs W.473): root and hip midpoint - 0 differences over the run f1125-1147 and the first
  21 pole frames (43 rows). motioncheck chain far-hand hip-relative step, first pole frames, 240 Hz (tmp/q579.ts):
  0.004: 7.8 (W.464 7.2), 0.021: 3.4 (0.4), 0.037: 0.4 (1.1), 0.054: 1.6 (3.3), 0.071: 10.3 (5.1), 0.087: 6.6 (4.5),
  0.104: 3.3 (1.5), 0.121: 8.1 (4.2) cm.
- tools/motioncheck.ts STILL FAILS: handF pole->pole #1163 (pole 0.071): its own samples show the drawn far hand
  moving 14.5 cm in world (hip midpoint 7.0 cm) -> 21 cm hip-relative. The solver's far arm in the pole lags the
  base grip pose (its 13 deg/frame cap + step budget), so the drawn far hand is not on the pole there.
- drawnheadarm (real gate, drawn copy): visible >0.03 = 0 all bars; hidden >0.03 = 0; flips 0; visible pen>0:
  4.60 1 frame (f355 air 0.142, pen 0.001), 4.90 1 frame (f357 air 0.142, pen 0.008), 5.50 0, 6.00 0.
- Clearance (tmp/q575.ts): cu pp 0.198/0.218/0.221/0.221; lg 0.233/0.232/0.232/0.232; air 0.170/0.160/0.194/0.159;
  land 0.205/0.204/0.196/0.195. Steps: pole e 0.190/0.188/0.222/0.223, h 0.198/0.247/0.280/0.252; air0 0.176/0.207/
  0.334/0.226; land e 0.075/0.101/0.091/0.091, h 0.088/0.104/0.101/0.101.
- Grip-pinned far arm on top of the drawing layer: tried and rejected - clearance collapses (lg 0.097/0.059/0.022/
  0.008, pp 0.185/0.066/0.067) because the pinned far arm cannot clear the head in the let-go.
- Not done: landsteps (hand 0.104), 10 gate rewrites, suite, strips, push.

## W.473b — far arm left at the base pose in the pole (tried, rejected)
- Rule tried: no solver writes to the far arm on any pole frame (state follows the base only); near arm = solver.
- motioncheck: the handF pole->pole jump moved to pole 0.054, 23 cm (the run->pole seam first-frame hand step: the
  run's drawn far hand is 0.24 m from the base grip because the run's near-arm lead... no: the far arm in the run
  is the base too; the seam's first pole frame hand vs the run's last drawn hand differs by 23.7 cm vs W.464's 7.2).
- drawnheadarm FAILS: bar 4.60/4.90/5.50/6.00 -> see tmp/gres/W473b; 6.00: 12 visible frames over 0.03 m, pole
  0.625-0.808, worst pen 0.161 m (upperF/foreF). The base far arm passes through the head in the let-go on the tall
  bars; the pole clearance drops to 0.004/0.003 m on 5.50/6.00. Not acceptable.
- Reverted: src/rig.ts = db55178 (drawing layer, far arm solved in the pole). No push.

## W.474 — 0.12 m hand-step budget rule (tried, rejected)
- Rule literal implementation: budget = max(0, 0.12 - base world hand step); the growth of the drawn hand's
  deviation from the BASE hand per frame capped at budget (two-bone re-solve to the clamped hand point).
- Result (src tmp run, tmp/q575.ts): clearance collapses. min upper-arm clearance pp/lg/air/land:
  4.60 0.030/0.005/0.023/0.100; 4.90 0.009/0.010/0.131/0.081; 5.50 0.019/0.020/0.009/0.094; 6.00 0.004/0.158/0.019/0.094 m.
  Also tried the simpler cap (total drawn hand step <= 0.12, land 0.094): pp 0.221/0.221/0.211/0.205 but lg 0.194/0.211/
  0.141/0.129 and air 0.091/0.160/0.043/0.057; with the let-go ramp started 0.15 s earlier (PW 0.60) even worse
  (4.6 air 0.023, 4.9 lg 0.002, 6.0 air 0.062).
- Cause: the solver's own hand motion needed to keep the head clear is larger than 0.12 m per frame: at the plant
  collapse the near arm must move ~0.35 m in 3 frames, and in the let-go the far arm must carry the hand around the
  head faster than the 0.12 m/frame budget allows. With the budget the head passes the arm (0.003-0.03 m clearance,
  visible pen up to 0.19 m). motioncheck's 0.12 m cap and the 0.194 m clearance cannot both hold on these bars.
- Reverted: src/rig.ts = db55178. No push. Live index-DITfKi30.js.
