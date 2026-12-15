# now — VAULTR W.229 (pose, seam, timing and landing-arm gates all pass; the hands on the shaft, the air's feet and arms, and the reference C at the plane are the open items)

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
