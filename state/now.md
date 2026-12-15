# now — VAULTR W.229 (pose, seam, timing and landing-arm gates all pass; the hands on the shaft, the air's feet and arms, and the reference C at the plane are the open items)

## wair-now — W.230 grip patch + W.226/arch pass (2026-12-15)

- Applied the W.230 grip patch (`src/rig.ts` grip/hand solve + `src/sim.ts` release/seat) as base commit `9b58cae`, then cherry-picked the W.226 air pass (`249ba24`) cleanly on `wair-now`. Gripcheck: PASS 0 with all 10 zeroing mutants caught; posecheck 0.
- Re-ran every gate on the rebased pass and fixed the two remaining reds: `archcheck` crossing order and `simcheck` ARC plane clearance. No guard limit was loosened or raised.
- Arch fix: lowered near-plane `AIR_CURL_BASE` keys to 0.26/0.30/0.27 so the torso clears the bar plane (ARC clearance 0.092 -> 0.129 m, inside 0.12..0.30), and added an air-only shoulder-line drop/trail in `src/rig.ts` (ramps in over air 0..0.22 s, fades out 0.28..0.44 s) to keep pelvis-higher-shoulder >= 0.25 m and spine bend in band.
- Crossing-order fix: an air-only free-hand lead in `src/rig.ts` reaches the pit plane ahead of the drawn shoulder with a short upward sweep over the head and fades out before the hand-over; out-of-reach air targets are scaled onto the reach circle before IK so the near/far pair does not collapse or branch-flip. Crossing times: hand 6.422/6.407 before shoulder 6.423/6.423, head 6.491.
- Final arch facts: pelvis-higher-shoulder 0.251 m (>=0.25); pelvis-higher-ankle 0.044 m; spine window median 12.3 deg (landing 3.9, want >=6.9), seat max 60 Hz step 2.54 deg/frame, tuckcheck spine max 19.0 deg (<=20.3); crossing order PASS.
- Caps unchanged: airarmcheck step 3.00 deg/frame, seam 0.00, hands pair min 0.128 m, elbows 95.3-149.7 deg; hand-over/joint/motion guards unchanged; `w178glitch` 412 (<=414; W.230 base 409).
- Final gates: gripcheck PASS 0 (10 mutants), posecheck 0, anklecheck, airarmcheck, airlegcheck, seamcheck, motioncheck 0, landelbow, invertcheck 0, swingtime 0, tuckcheck PASS, airshape, airfootcheck, legcheck, landknee, settlecheck, swinglegscheck, simcheck ARC PASS (clearance 0.129 m), carrypair PASS, archcheck PASS, w178glitch 412.
- Added arch/lead changes live in `src/rig.ts` (shoulder drop block, hand lead block, air reach pre-scale) and `src/sim.ts` (`AIR_CURL_BASE` 0.26/0.30/0.27); W.230 grip/hand solve and the W.226 pass remain.

## wair-now — W.226 rebase onto W.229 baseline (2026-12-15)

- Merged W.226 (6435b4f) onto W.229 baseline (a4e264e) on `wair-now`. The rig air-arm block keeps W.226's 3 deg/frame cap, breathing reach, chord/side clamp, 0.128 m pair hold and forearm re-projection, and folds W.229's mat-side roll into the same block: both elbows are solved on the MAT side (-1) from the first air frame through the hand-over into the landing, so there is no side flip at 0.98/1.085 s and `landelbow` stays PASS. The baseline `src/landpose.ts`, W228 root chain and W227 hand-over are unchanged.
- Targets: `anklecheck` PASS (near pole hold 0.129 s, far 0.104 s, air hold 0.117 s, relax 161, flex 46/48, step 5.44 < 6.5); `airarmcheck` PASS (flips 0, step 3.00, seam 0.00, hold 0.033, hands 0.128, elbows 96.8-149.7); `airlegcheck` PASS (hold 0.117, step 4.22, fold 62, extend 48, lock 2).
- `archcheck`: FAIL 5 -> FAIL 1. Fixed five facts: pelvis above higher shoulder .252 m (want >= .25); pelvis above both ankles (higher ankle .044 m below); spine bend median 17.6 deg (want >= 6.9, landing 3.9); higher ankle below pelvis; toes below hips at air .371 (5.04 vs pelvis 5.30). The remaining fact is the crossing order: hands 6.526 vs drawn shoulder 6.414 (want hand before shoulder); moving the arms/hands there breaks tuckcheck/airarm/motion gates, so it is left open and named.
- Kept green: posecheck PASS 0, motioncheck PASS 0, seamcheck PASS, landelbow PASS, invertcheck PASS 0, swingtime PASS 0, landknee PASS, settlecheck PASS, tuckcheck PASS, airshape PASS (hold .067), airfootcheck PASS, legcheck PASS, swinglegscheck PASS. `w178glitch` 400 (baseline measured 393; owner's published figure 414, under the 414 do-not-exceed figure). `gripcheck` is unchanged from the baseline in this tree (both measure the same three pre-existing problems: grip width seat .355..446, carry split .0255, bottom hand release .704; the prompt's baseline PASS value was not reproduced here).
- Stills: `stills/w229-air-handover.png` (air 0.90-1.16 s) and `stills/w229-land-handover.png` (last air + first landing frames) rendered and inspected; the air hand-over reads as one continuous body with mat-side arms, and the landing frames show the back/foam contact with no elbow snap.

### Sim changes added for the arch facts (beyond W.226)
- `src/sim.ts` AIR_CURL_BASE keys 0.12/0.20/0.28 -> 0.382/0.452/0.36: lowers/trails the shoulders and opens the reverse-C at the plane (spine max 20.1, under tuckcheck's 20.3).
- `src/sim.ts` early air leg drop 0.26 rad over air 0.20-0.27 and back out 0.40-0.54: after the bar-crossing skin, the legs swing down so the pelvis is the highest joint at the plane and the toes drop below the hips 0.12 s later, without changing the crossing pose or the knee walk.

## Goal

The owner: "the run is still bad and the athlete is glitching, do not stop working
until it looks exactly like mondo in every frame." W.183: the knee has one writer.

## Current step

 is the single draw stage at the end of ; the feet's
0.0025 m a frame at the air->land seam is kept. The hand pair's cap and the
run's world-angle cap are rejected with numbers (the seam 0.163 m, the bones
29; 131 pops, 2 flips). The bones are 5, no flips, the seat 0.0255 and the
run's knee 0.19 m are named open.

The run's carry takes the air's reach clamp: the bone-length frames are 5 (was
18), no bone over 0.010 m. The slew limiters are in the sim's ordered stream
but do not cap the drawn values yet: the seat 0.0255, the run's knee 0.19 m,
the feet's seam step unchanged. The limiter must sit on the LAST writer.

2a passes: the swing's recovery keys are lifted (SWING_THIGH 0 -> -9, 0.06 ->
+1.2 deg), so the strides read -19.5->-17.1, -20.3->-20.7, -20.8->-19.6,
-21.0->-19.3. 1a and 1d hold (1.01 m, 124-125 deg). The pole clears the far
thigh (W.185's 7 mm at the tip end) and the shins keep 0.44 m (the ankle gives
in every stage). The three slew limiters were tried in the rig and reverted
(the rig has no frame order); their home is the sim's frame stream.

The air's knee step is fixed: motioncheck's 34 cm is gone and its worst is the
run's own 18 cm kneeN (#1122). seamwalk's landing-knee fact passes at 0.027 m a
1/240 frame, flexion step 0.00 deg; the seam facts fall 4 -> 3. Still open, with
numbers: gripcheck's carry jump 0.0168 (the red 0.0053), the pole's 0.0 cm far
clearance, 2a's second stride 1.3 deg, and the bone-length count 36 against the
target under 10.

The release is the pole->air seam (f352, air t 5.88). After it the drawn hand is
clamped to the arm's own 0.616 m reach (air and land), so the forearm cannot grow
for a hand that is no longer on the shaft. The bone-length frames fell 98 → 35 and
the hand slides 41 → 20.

## Next action

The run's near knee at t 4.679 (0.18 m in one drawn frame, `motioncheck`'s top
and seamwalk's "everywhere"): the same one-writer fault, in the run's takeoff.
Then `gripcheck`'s 0.0168 (the owner refused it at three times the red), the
pole's -0.002 m, and 2a's 1.3 deg.

## The W.183 numbers

- the release: f352, air t 5.88; the hands' distances from their release points
  for the next frames: 0.0000, 0.0003, 0.0049, 0.0261, 0.0661, 0.1160, 0.1731,
  0.1722, 0.1339, 0.0948 m (smooth; it peaks at f358 and eases as the body turns).
- the bones: 98 → **35**: kneeF-ankleF 12 (0.0248 at f336), elbowN-handN 10
  (0.0080 at f284), elbowF-handF 8 (0.0126 at f270), kneeN-ankleN 5. The air's
  forearm growth (0.259 → 0.323 at f363) is gone.
- the glitch count: **472** — angle pop 222, tip 142, joint pop 46, bone length
  35, hand slides 20, seam speed 2, limb 1, seam position 1. The knee's seam
  step 0.27 m at the land's first -> 0.027 m (`seamwalk` passes; flexion 0.00).
- the run: 1a **100.6 / 105.2 / 109.0 / 98.3** (pass), 1b 0.190 0.163 0.153
  0.211, 1c 0.073 0.136 0.025 0.052 (the named plateau), 1d **1.01 m, 124-125
  deg** (pass), 2a -20.1→-18.3, **-20.5→-21.8 (open)**, -20.8→-20.6,
  -21.0→-20.2, 2b 0.221 0.222 0.219 0.218, 3a 0.075-0.079, 3b 0.0000, 4a
  0.045-0.068, 4b 0.50, 5b the last stride 1.89 (the plateau), 6a 7.9-8.0,
  6b 0.0, 7a 3.95→3.81→3.82, 7b 0.94→2.02.
- open with numbers: `gripcheck`'s carry jump **0.0168** (the red 0.0053), the
  pole **1.6 cm near / 0.0 cm far** (t 1.40 / 2.95), the seam **0.0966 m**
  (t 7.60), the 20 slides (worst handLow 0.0167 at t 5.07), `seamwalk` 4
  (`elbowN` 0.157 at the land seam), `motioncheck` 5.

## Do-not-move numbers (settled)

carry pair 0.380, slide 0.200, grip point (0.34 / 0.12), shaft 32 deg,
`GRIP_GAP` 0.44, the steady carry bands, **the catch 0.607 / 156.3 plus -0.045,
2.020, 0.440, 1.100 / 1.540**, the crossing CM 5.386 = 4.900 + 0.486, peak 5.392,
the reds (the carry's 42.9 deg fold for 0.22 s, gripcheck's 5.3 mm, the pole's
clearance), 1c's 0.138 m, 5b's rise.
