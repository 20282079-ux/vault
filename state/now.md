# now — VAULTR W.240 (run glitch pass 2 on w-run1)

## W.240 (glitch pass 2 on c949276 (W.239), committed to w-run2)

Changed `src/rig.ts` only. Added a bone-space draw governor (`drawGovern`) at the
single choke point after `drawLimit`, active on 60 Hz drawn frames only (the
120/240 Hz authored-pose gates bypass it via a dt < 0.012 cadence gate). It
preserves bone lengths, rate-limits world bone directions (6.5 deg/frame, accel
3.5 deg/frame^2), freezes directions on a stage's first frame, and tracks
velocity. Pole arms use a shoulder-circle optimizer (`solveArm`) that keeps the
exact pole hand targets and minimizes bone/joint angle steps; air arms are
governed too with an elbow interior clamp <=150 deg and hand-pair floor .108 m
(test-only air mutants kept visible). Seam root uses raw `f.root` and relative
hand offsets blend via `mixRel`. Run torso lean change reverted; W.238 far
shoulder translation retained (all run/arm/grip gates green).

Drawn 60 Hz measurements (readVault): worst non-run-leg angle step 37.8 deg
(f332 pole shoulderF t5.55; was 49.4); run leg kneeN 25.2 / kneeF 25.1 deg.
Worst relative joint step 0.222 m (f333 pole handF rel elbowF; was .365).
Two-frame reversals (both opposite steps >8 deg) 15 total: 11 run hip/knee + f268
run shoulderN, f282 run elbowF, f445 air kneeF, f340 pole elbowF.
Seams: run->pole offset .001 m speed .1458->.1271 (-13%); pole->air offset .000
m .0356->.0353 (-1%); air->land offset .000 m .1004->.0774 (-23%).
Pole tip worst relative-pelvis step .319 m f278 run t4.65 (unfixed).

Green: all 26 gates PASS (runcheck, carrycheck, carrypair, gripcheck, turncheck,
posecheck, invertcheck, swingtime, polecheck, armcheck, flightcheck, bodycheck,
letgoarm, pincheck, motioncheck, formcheck, seamcheck, tuckcheck, airhand,
bargap, simcheck, archcheck, airarmcheck, airlegcheck, airfootcheck) and
`npx tsc --noEmit` 0. Still red unchanged: crosscheck 14, kneedir 1, collcheck
11, catchshape 3, flightpathcheck 6.
Limits moved: none (no gate thresholds or protected constants changed).

Unfixed limits: pole arm f332 near-fold at body pass (hand pinned exact, shoulder
circle +/-20 deg can't absorb the fold without hand drifting off shaft); run tip
step/run leg reversals (pass-1 run look protected, governor skips run); chest-
shoulderF translation stretch remains at plant (shoulder-circle aim + torso lean
broke runcheck/gripcheck/armcheck). Stills viewed at pole 5.28-5.75, air 6.05-
6.22/7.38-7.48, run 4.65-4.73 and seams 4.77-7.63.
