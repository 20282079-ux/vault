# now — VAULTR W.180 (the rigid bones)

## Goal

The owner: "the run is still bad and the athlete is glitching, do not stop working
until it looks exactly like mondo in every frame." W.180: the bones are rigid, the
five open faults, and the pole's clearance.

## Current step

Every torso and leg bone now has its rest length on every frame (a final pass in
`buildRig`). The bone-length stretch count fell **1156 -> 402**. What is left is
the arms (337 frames, the `pin`/`armSlack` design) and the two legs' out-of-reach
frames (37). The pass cost 1a: the fourth stride's knee is 89.1 deg (was 90.4) and
`motioncheck`'s air seam draws a 33 cm knee step at #1783.

## Next action

The arms: `shoulderN-elbowN` 95 frames (0.384 -> 0.359 at f389) and
`elbowN-handN` 119 (0.308 -> 0.342 at f366) come from `gripElbow`'s `armSlack`
varying with `pushOpen`/`swingPull`; make it a constant per stage. The 33 cm knee
step at #1783: W.100b's `kneeFold` walk and the final rigid solve disagree on the
air's last frames; solve the knee only while `kneeFold` is 0. Then the five faults
(see progress.md), then the pole's clearance (1.1 cm; the gate wants 2.0).

## The W.180 numbers

- the bones: 1156 -> **402** frames over 1 mm. Per bone: elbowN-handN 119
  (worst 0.0349 at f366), shoulderN-elbowN 95 (0.0247 at f389), shoulderF-elbowF
  83 (0.0863 at f332), elbowF-handF 68 (0.0641 at f363), kneeN-ankleN 19
  (0.0119), kneeF-ankleF 18 (0.0248). The torso and the thigh bones are exact
  (chest-neck 0.169, neck-head 0.232, chest-shoulder 0.169, pelvis-hip 0.083,
  hip-knee 0.460 on every frame).
- the glitch count: 1598 -> **781** (bone 402, angle pop 181, tip 142, joint pop
  51, slides 41, seam speed 2, limb 1, seam position 1)
- the run: 1a 94.1/101.4/106.4/89.1 (FAIL by 0.9), 1b 0.150/0.146/0.144/0.149,
  1c 0.075/0.138/0.027/0.053 (the named plateau), 1d 1.01/1.00/1.00/1.00 m and
  124/125/123/124 deg, 2b 0.222/0.222/0.220/0.219, 3a 0.075-0.079, 3b 0,
  4a 0.045-0.068, 4b 0.50, 6a 7.9-8.0, 6b 0, 7a 3.95->3.81->3.82, 7b 0.94->2.02
- `runcheck` 1 problem x3 plantQ: the pole 1.1 cm from the thigh (want 2.0) at
  t 1.42 near, 2.94 far; `motioncheck` 5 (the 33 cm kneeF at #1783 newest);
  `gripcheck` 4, `seamwalk` 2, `airarmcheck` 2, `headcheck` 3, `landelbow` 54
- the bundle: to be rebuilt
- `carrypair`: the catch's six unchanged (-0.045, 2.020, 0.440, the far chord
  0.607, the far elbow 149.8, 1.100/1.540); `carryshape` pair min 0.376

## Do-not-move numbers (unchanged)

carry pair 0.380, slide 0.200, grip point (0.34 / 0.12), shaft 32 deg,
`GRIP_GAP` 0.44, the catch's six, the crossing CM 5.386 = 4.900 + 0.486, peak
5.392, the named reds, 1c's 0.138 m.
