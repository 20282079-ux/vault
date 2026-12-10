# PASS W.68 — the plant and the take-off: what the numbers say

Base: main `b41a6c6` (W.67). I measured all three items, built a fix for the
first, then reverted it: the fix made the measurement pass by drawing a leg
longer than its bones. `src/sim.ts` on this branch is main's, exactly.

## 1. The take-off ankle (12.9 cm): BLOCKED, and the target is 2 cm
At the first pole frame the drawn hip is at **0.911 m**, the take-off foot's
target at **0.083 m** and **0.46 m behind** the hip: a **0.950 m chord for a
0.900 m leg**, and it grows to **1.019 m** over the blend's first 0.04 s. The rig
clamps the drawn ankle **4.6 cm short** (0.129 m). Your target is 0.025-0.065 m;
the leg cannot reach it at the plant's hip height.
I built the straight-leg hand-over (the knee on the chord's midpoint): the drawn
ankle went to **0.082 m** and runcheck to 6, but it drew a **0.95-1.02 m leg for
a 0.90 m one** (up to 13 cm of stretch, 13 frames, and no guard measures bone
length). Reverted.
The real levers, both off-limits: the plant's foot x (0.46 m behind the hip; the
run's plant derivation, W.64) or the plant's hip height (the pole stage's
grip/CM). Either would bring the chord to the stance's own 0.86-0.88 m.

## 2. The stance ankle (14.4 cm): BLOCKED
`runcheck` measures the planted foot's target against `ANKLE_Y = 0.045` (the
flat-foot ankle). The stance's own y is 0.08 at the contact and 0.19 at the
toe-off. A flat stance (0.045-0.057) puts the foot **out of the leg's reach** at
the run's hip (0.95-0.97): the drawn ankle clamps, the planted foot **slides
0.036 m**, and the strike flex drops to 22-38. `runflight` fails both. Measured,
not assumed.

## 3. pincheck: the plant and early pole already hold the pin
plant **0.540 m**, invert **0.465 m** against the 0.44 m target. The tool's
summary prints the **press** (0.210 m), which its own gate excludes. The one
failing row is **lastPinned 0.275 m** — the release, not the plant.

## Guards on this branch (main's sim)
runcheck 9, runflight PASS, kneedir PASS, runpose PASS, posecheck 4, runstep 1,
motioncheck/turncheck 0, tsc clean. Stills: `shots/w68/strides-12.png`,
`shots/w68/plant-10.png`.
