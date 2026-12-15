# now — VAULTR W.179 (the classifier, the seven faults, the high knee)

## Goal

The owner: "the run is still bad and the athlete is glitching, do not stop working
until it looks exactly like mondo in every frame." W.179: make the glitch check
tell a pop from speed, then fix the faults it names, then raise the front-side
knee.

## Current step

The glitch check now classifies a pop against the joint's own motion (4x its own
+/-30 frame median, with a 4 mm / 6 deg floor) and prints the joint, the step,
the median and the ratio. The run's knee reaches 1.02-1.03 m with a 136 deg
thigh sweep; the far arm's hand-over walk no longer snaps. `stills/w179-run.png`
and `stills/w179-glitch.png` are rendered and looked at.

## Next action

The worst lines left, in order: the plant's hipN 115 -> 162 deg at f290 (own
median 6.1, x7.8 — the takeoff leg's fastest swing; unfixed), the run's kneeF
32 deg at f272 (x6.5, the swing's fold, real), the pole's elbowF 27 deg at f331
(x18 — the far arm's let-go fold), the 1156 bone-length frames (the rig's
deliberate 0.25 m carry forearm and the grip's slack), the 142 tip steps (the
carried pole's rotation, 0.05-0.32 m a frame), the 41 hand slides (the pole's
let-go, the hand leaving the shaft), the air->land pelvis 0.089 m seam, the air's
far forearm +0.058 m, the run's swing foot 0.31 m a frame.

## The W.179 numbers

- the stride: the knee 1.03/1.03/1.02/1.02 m, the thigh 136-137 deg, 13 of 15
  gates ok (1c 0.138 m the plateau, 5b 1.89 the carry's rise)
- the glitch count: 1795 (1156 bone, 248 joint pops, 204 angle pops, 142 tip,
  41 slides, 2 seam speed, 1 limb, 1 seam position), was 3684 with the W.178
  absolute thresholds
- the tip's distance to its plant point: 6.880 m at t 4.12 -> 0.082 m at t 4.77,
  the steps -0.069..-0.318 m, no step
- the bundle: dist/assets/index-BZTURWqw.js, 182221 B, sha256 cdfc33c2f25c08e

## Settled (W.179)

5a and 5c are DROPPED: both hands carry the pole at the fixed 0.380 pair, so the
hand is the arm's end and the arms cannot swing. See decisions.md.

## Do-not-move numbers (unchanged)

carry pair 0.380, slide 0.200, grip point (0.34 / 0.12), shaft 32 deg,
`GRIP_GAP` 0.44, the catch's six: -0.045, 2.020, 0.440, 0.577, 136.9 deg,
1.100 / 1.540; the crossing CM 5.386 = 4.900 + 0.486, peak 5.392.
