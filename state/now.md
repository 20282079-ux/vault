# now — VAULTR W.180 (the rigid bones)

## Goal

The owner: "the run is still bad and the athlete is glitching, do not stop working
until it looks exactly like mondo in every frame." W.180: the bones are rigid, the
five open faults, the pole's clearance.

## Current step

Every bone in the drawn skeleton now holds its rest length on every frame: the
torso from its parents, the knees and both elbows from their exact two-bone
solves against the drawn hips/shoulders and the drawn hands/ankles. The stretch
count fell **1156 -> 108**. The remaining 108 are the frames where a hand or a
foot is further than the limb can reach: 71 at the elbows (the chord over
0.32+0.30) and 37 at the knees.

## The conflict to decide (rule 3 of W.180)

The rigid pass moved the catch's `carrypair` reading of the far chord and the far
elbow: **0.577 -> 0.607 m** and **136.9 -> 156.3 deg**. The cause is the
chest-shoulder rest length: the run draws 0.169 (2 x `L.shoulderHalf`), the
pole's rockback draws 0.185-0.199, and the rigid pass pulls the pole's shoulder
line in to 0.169, which lengthens the far shoulder-hand chord. The catch's other
four numbers are unchanged: the top hand -0.045 ahead, 2.020 high, pair 0.440,
from the butt 1.100 / 1.540. The two sets, as the rule asks:
- **0.577 / 136.9 deg** (the owner's do-not-move pair)
- **0.607 / 156.3 deg** (this pass's drawn catch)
The pass does not choose. To restore 0.577 the chest-shoulder bone must be
exempt from the rigid pass, which returns ~206 stretch frames (0.185 vs 0.169).

## The W.180 numbers

- the bones: 1156 -> **108**. Per bone: elbowN-handN 40 (worst 0.0305 at f393),
  elbowF-handF 31 (0.0188 at f402), kneeN-ankleN 19 (0.0119 at f383),
  kneeF-ankleF 18 (0.0248 at f336). The torso and the thigh are exact on every
  frame: chest-neck 0.169, neck-head 0.232, chest-shoulder 0.169, pelvis-hip
  0.083, hip-knee 0.460.
- the glitch count: 3684 (W.178 thresholds) -> 1598 (W.179) -> **537**: angle pop
  191, tip 142, bone 108, joint pop 51, slides 41, seam speed 2, limb 1, seam
  position 1.
- the five faults: the f288/f290 hipN wrap is GONE (no hipN line); the ankle/toe
  pops' worst fell 0.239 -> 0.0096 m; the 41 hand slides, the air->land 0.089 m
  seam and the air's forearm are still open.
- the run: 1a 94.1/101.4/106.4/**89.1** (9 of 10 gates ok; 1a misses by 0.9),
  2a fails (the toe-off -20.5 vs the recovery -22.2, the rigid knee moved the
  thigh), 1b 0.150/0.146/0.144/0.149, 1c 0.075/0.138/0.027/0.053 (the plateau),
  1d 1.01/1.00/1.00/1.00 m and 124/125/123/124 deg, 2b 0.222, 3a 0.075-0.079,
  3b 0, 4a 0.045-0.068, 4b 0.50, 6a 7.9-8.0, 6b 0, 7a 3.95->3.81->3.82,
  7b 0.94->2.02.
- `runcheck` 1 problem x3 plantQ: the pole 1.1 cm from the thighs (want 2.0) at
  t 1.42 near and 2.94 far. `motioncheck` 5 (a 33 cm kneeF at air #1783 - the
  kneeFold walk and the rigid knee disagree). `gripcheck` 4, `seamwalk` 3,
  `airarmcheck` 2, `headcheck` 3, `landelbow` 54.
- the bundle: rebuilt in this commit; the stills `stills/w180-run.png` and
  `stills/w180-glitch.png`.

## Do-not-move numbers (unchanged)

carry pair 0.380, slide 0.200, grip point (0.34 / 0.12), shaft 32 deg,
`GRIP_GAP` 0.44, the crossing CM 5.386 = 4.900 + 0.486, peak 5.392, the named
reds, 1c's 0.138 m. The catch's 0.577 / 136.9 deg: see the conflict above.
