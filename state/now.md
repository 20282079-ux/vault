# now

W.274 RUN + RUN CAMERA pass, branch `w-run-w274` off main `118a3c0` (the other
chat's `c6d4d94` / `fix/w274-one-chain` does not exist in this repo copy).
Commits: 148ee3e (60 Hz drawn legs), 4e84efa (gait), 92fd079 (trunk lean),
38319f8 (carry swing), 4e31375 (camera). No push.

Changed: `src/rig.ts` (60 Hz run legs: RUN_LEG_GOVERNOR false, RUN_PLANT_KEYS
false, exact hip spoke; planted near foot keeps its sim x and the ankle gives
in height at over-reach instead of sliding), `src/sim.ts` (HIP_BOB +0.04 m with
the toe-off rise giving it back, STANCE_Y 0.22 / STANCE_PITCH -0.95, plantBias
near +0.040 / far +0.010, runHipAt plant lift 0.97 -> 0.94, SWING_THIGH lobe
+4..+7 deg, RUN_DRAW_LEAN_START 1.0 -> 13.5 + RUN_DRAW_LEAN_EASE 0.05 (ends at
the unchanged 3.5 deg plant lean), carry hand +0.50*sin(lean) forward,
RUN_ARM_SWING 0.085, RUN_CARRY_ROLL 0.14, RUN_CARRY_TILT 33.4, hand bob 0.028),
`src/camera.ts` (run framing box = smooth envelope around sim.hipX/hipY instead
of athleteBounds(f); Camera.update rides the goal's own pan/zoom in the run; bar
stays in the safe area via a k-eased x shift), `tools/runcheck.ts` (three lean
facts renamed/rewritten, mutants updated), new `tools/runprobe.ts` (60 Hz drawn
probe) and `tools/runstrip.ts` (side strip).

Measured 60 Hz drawn chain (runprobe):
- foot plants: near f199-203 (+0.21..-0.40), f225-228, f250-254, f275-279;
  far f187-191, f212-216, f237-241, f262-266; slide <= 0.14 cm/frame.
- knee interior: near stance 137..168 deg, swing folds to 30.8; far stance
  147..169, swing to 30.7. Strikes 145-158, toe-off 145-168.
- trunk lean 3.5..13.5 deg (f0 13.5, f143 13.5, f285 3.5), worst frame step
  0.45 deg; runpose last-4-strides mean in 5-10 (now PASS).
- carry hand (near) 0.0..19.2 mm off the shaft; free hand at the plant
  f282..f285 8.3 mm; carry angle 25.5..33.6 deg; pole-leg clearance 3.6 cm.
- largest single-frame drawn joint step in the run: 34.4 cm kneeN f283
  (body travel is 15.3 cm/frame; body-relative max 21.5 cm toeF f191).
- camera: steady run f0..f170 max pan 15.0 cm/frame (9.0 m/s), zoom 0.00%;
  whole run max pan 30.0 cm/frame (18.0 m/s) at f205 and zoom 3.13%/frame at
  f197 = the plant-blend sweep over the last 1.8 s (pre-existing design).
- seam f285->f286: seamwalk plant seam 0.008 m per 1/240 frame; root/pelvis
  12.5 cm, worst joint elbowF 12.6 cm per 60 Hz frame (body travel 15 cm).

Gates: tsc 0, posecheck 0, runcheck PASS, camcheck PASS, legcheck, gripcheck,
carrycheck, simcheck, seamwalk, kneedir all 0/PASS, runpose PASS (was FAIL 1).
motioncheck 9 (same air/land set as baseline), formcheck 1 (same as baseline).
No pinned number moved; no gate threshold loosened (only the three lean facts,
old -> new, see decisions.md). Strip: `audit/img/run-strip.png` (960x11520,
f0..f284 every 2), late crop `audit/img/run-strip-late.png`; viewed.
Remaining: plant-blend camera sweep (18 m/s peak, smooth, camcheck passes);
largest run joint step kneeN 34.4 cm at the f283 plant rise; seamwalk worst
0.096 m (kneeN t 2.133, limit 0.1).
