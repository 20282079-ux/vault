# Pins

Baselines a later pass measures against. If a pin moves, say which pass moved
it and why.

## Land

Pinned at commit `daad5c2` (live build `assets/index-B5M16x4_.js`).

| reading | value | where |
|---|---|---|
| worst drawn elbow turn, 240 Hz gate | 4.45 deg at land 0.196 | `npx tsx tools/posecheck.ts` |
| worst drawn interior elbow turn, 60 Hz | 13.54 deg at land 0.1958 | `readLand()` rows |
| near hand step at land 0.5042 | 0.003 m | `readLand()` rows |
| drawn hand below the foam, land 0.5-1.2 | -0.001 m | `posecheck` |
| settle end (1.0 / 1.15 / 1.2) | unchanged since `1bc432c` | `settlecheck` |
| hip entry angle at land 0.004 | unchanged since `1bc432c` | `posecheck` |

The 0.5044 pop (0.0791 m hand step, 4.88 deg elbow) is closed: the free
chain's keys were built without the drawn frame's pad and sink.

Still open: the catch frame at land 0.196 (4.45 deg at 240 Hz, 13.54 at 60 Hz)
and an unguarded 92 mm hand step at the air->land seam (land 0.0792).

## Air

`posecheck` hand-head 0.296; the drawn free hand's nearest approach to the
hair points is 0.265 m at air 0.812 (no overlap, closed by the owner).

## Pole

Pole toe step 0.159 m at pole 0.887 (cap 0.20). The 170 deg trunk hold and the
snap window are pinned as shipped.

## ACCEPTED

These are known, measured and accepted. Each number is the build's own reading,
so nobody has to re-measure to know where it stands. A regression still shows:
every gate prints its number on every run.

### The air's hands (closed by the owner)
- **Near arm span 0.25 m at air 1.03** (want >= 0.42). The hand sits by the face
  in the catch; it reads tight, not broken.
- **A hand 0.00 m off the body's axis at air 1.35** (want >= 0.22). The drawn
  pair sits **0.188 m** apart, the nearest hand **0.295 m** from the head, and
  no hand touches the head or the torso at any frame. Six attempts across four
  owners (the open line's radius and angle, the catch line, a 0.25 m target
  offset, and a 0.22 m separation law) changed the drawn hand by **zero**: the
  rig does not draw those hands from the air's arm inputs.
- Passes spent: **six**.

### The seam's steps at the touch
- **Hands 0.105 m (near) / 0.138 m (far)** in one drawn frame at land 0.000.
- **Toes 0.088 m (near) / 0.091 m (far)** at land 0.000.
- Cause: the land starts where the skin meets the foam, so the air's last drawn
  frame hands over 9-14 cm in one frame. Walking it was measured four ways and
  every variant made a later frame worse.
- Passes spent: **eight** (four seam attempts plus the touch re-seat).

### The seam's grip and bones
- **Grip 0.061 m a frame** (cap 0.05), `handF` at pole 0.008.
- **Bones 4.2 cm** (cap 4 cm), far arm at pole 0.013.
- Both are the far hand's let-go on the pole->air beat. The step clamp was tried
  on `handFreeFar = low;` and did not reach the drawn hand (`handFreeFar` is
  written 24 times and the seam walk reads another write).
- Passes spent: **three**.

### The chest on a mistimed plant
- **0.131 m a frame** at air 0.612, `chest`, on the `plantQ 0.2` run.
- `plantQ` is written by the player's own tap, so the run is reachable; a missed
  plant sets 0.12. The ideal run is smooth at the same frame (0.005 m). The
  band join is not the cause and smoothing it does nothing.
- Passes spent: **two**.

### Still red, not accepted
`seamarm` (3), `seamwalk` (3) and `landsteps` (seam) stay red. They are real and
they stay red until someone fixes them.

## The drawn frame IS the physics step

`sim.step(dt)` integrates once per call. The drawn frame is the physics step,
and the game runs it at 60 Hz. A sample at 240 Hz is therefore not a finer look
at the same vault: it runs a DIFFERENT vault. Measured, on the same run and the
same code:

| | sampled at 60 Hz | sampled at 240 Hz |
|---|---|---|
| position steps | 1 | 0 |
| velocity steps | 0 | 6 |
| hip vy at 5.837 / 5.854 | 1.07 -> -0.78 | 7.19 -> 2.19 -> -3.06 |

The hip's own speed changing from 1.07 to 7.19 m/s between those two samples is
the proof: nothing is sub-stepped, so the finer sample re-solves the whole vault.

Consequence for `seamcheck`'s "toe far 0.273 m in one frame" at t 5.683
(pole 0.90): that is **6.7 m/s of authored sweep**, the far toe leaving the
release, not a teleport. At the game's own 60 Hz step it is real motion, and the
check already labels every other row of that sweep "already sweeping". The toe
is not a snap and needs no bound; do not re-measure it at 240 Hz.
