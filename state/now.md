# now — VAULTR W.181 (the catch settled, the four strides, the pops)

## Goal

The owner: "the run is still bad and the athlete is glitching, do not stop working
until it looks exactly like mondo in every frame." W.181: the catch's rigid
numbers, the two gates the rigid pass cost, then the pops in order.

## Current step

The catch's drawn numbers are settled at **0.607 m chord and 156.3 deg far elbow**
(superseding 0.577 / 136.9, which needed a stretched chest-shoulder). The four
strides read 100.6 / 105.2 / 109.0 / 98.3 deg at the crossover and the knee reaches
1.01 m on all four. 2a passes on three strides of four. The whole glitch count is
554.

## Next action

2a's second stride: the toe-off -20.5, the recovery's lowest -21.8. Its cause is
the drawn thigh's early-swing dip; `SWING_THIGH`'s u 0.13 key at +2 deg may lift it
without touching 1a. Then the air->land seam's 0.089 m: the land's first frame must
be moved, not the seam.

## The W.181 numbers

- the catch: 0.607 m far chord, 156.3 deg far elbow, and the four that stayed:
  -0.045 ahead, 2.020 high, pair 0.440, 1.100 / 1.540. The near arm reads as one
  line from the shoulder to the hand in `stills/w181-catch.png`; the far arm is
  the folded one (the named 42.9 deg red).
- the run: 1a **100.6 105.2 109.0 98.3** (pass), 1b 0.190 0.163 0.153 0.211,
  1c 0.073 0.136 0.025 0.052 (the named plateau), 1d **1.01 m, 124-125 deg**
  (pass), 2a -20.1->-18.3, **-20.5->-21.8**, -20.8->-20.6, -21.0->-20.2 (3 of
  4), 2b 0.221 0.222 0.219 0.218, 3a 0.075-0.079, 3b 0.0000, 4a 0.045-0.068,
  4b 0.50, 5b the last stride 1.89 (the plateau), 6a 7.9-8.0, 6b 0.0,
  7a 3.95->3.81->3.82, 7b 0.94->2.02.
- the pop groups: hand slides 41 (unchanged; each printed with its time and
  "outside the 0.30-0.60 window"), the air->land seam 0.0966 m (was 0.089), the
  far forearm 31 -> elbowF-handF 31 (unchanged), angle pops 191 -> 223, tip 142
  (unchanged, classified below).
- the glitch count: **456** - angle pop 204, tip 142, joint pop 51, bone length
  35, hand slides 20, seam speed 2, limb 1, seam position 1.
- the release: f352, air t5.88 (the pole->air seam). The hands' distance from
  their release points: 0.0000, 0.0003, 0.0049, 0.0261, 0.0661, 0.1160, 0.1731,
  0.1722, 0.1339, 0.0948 m (smooth; it peaks at f358 and eases as the body turns).
- the bones 98 -> **35**: kneeF-ankleF 12 (0.0248 at f336), elbowN-handN 10
  (0.0080 at f284), elbowF-handF 8 (0.0126 at f270), kneeN-ankleN 5.
- the pole's clearance: **1.6 cm** near (t 1.40) and **0.0 cm** far (t 2.95) -
  the far thigh now touches the carried pole at the high knee. The red was
  1.1 cm; the knee's 1.01 m is kept, per the owner's call.
- the bundle: rebuilt in this commit.

## Do-not-move numbers (settled)

carry pair 0.380, slide 0.200, grip point (0.34 / 0.12), shaft 32 deg,
`GRIP_GAP` 0.44, the steady carry bands, **the catch: 0.607 / 156.3 (settled,
supersedes 0.577 / 136.9) plus the four that stayed**, the crossing CM 5.386 =
4.900 + 0.486, peak 5.392, the reds (the carry's 42.9 deg fold for 0.22 s,
gripcheck's 5.3 mm carry jump, the pole's clearance), 1c's 0.138 m, 5b's rise.
