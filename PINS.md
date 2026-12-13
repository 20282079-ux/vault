# Pins

Baselines a later pass measures against. If a pin moves, say which pass moved
it and why.

## The pins relative to the bar

The pose pins are world numbers, so they move when the bar moves. The
bar-relative number is the one that must not. `posecheck` prints the pose pins
both ways on every run, and `simcheck` prints the flight pins both ways:

| pin | world, bar 4.90 | from the bar |
|---|---|---|
| crossing head | 5.213 | +0.313 |
| crossing hips | 5.598 | +0.698 |
| hand-head (a distance) | 0.368 | 0.368 |
| CM at the plane | 5.647 | +0.747 |
| peak | 5.648 | +0.748 |
| top hand at the release (60 Hz) | 4.907 at t 5.850 | +0.007 |

The hand-head pin was written down as **0.296**. It reads **0.368** today; the
pass that moved it is not recorded in this tree. It stays a pin that moved, not
a new baseline. The world top-hand time is the game's 60 Hz clock; `simcheck`
steps at 1/240 s, so it prints the hand's height and no time.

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

`posecheck` hand-head 0.368 (was 0.296 when it was pinned; the drawn free hand
is still off the face). The drawn free hand's nearest approach to the hair
points is 0.265 m at air 0.812 (no overlap, closed by the owner).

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
`seamcheck` (1 position step at 5.683, 1 hip-envelope fault at pole 1.058),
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

## The flight on the bar: the line that resists

The owner's decision is that the flight goes to the bar, not the bar to the
flight: at the crossing, top hand about bar + 0.15 m and hips about bar + 0.30
to 0.40 m, and at bar 4.60 the flight drops by roughly 0.85 m.

Measured at 60 Hz on the perfect vault, the drawn body's lowest point near the
bar (the capsule skin, not a joint centre) is:

| bar | hips at the crossing | top drawn hand at the crossing | drawn peak | lowest drawn part near the bar |
|---|---|---|---|---|
| 4.60 | +0.818 | +0.661 | +0.868 | **+0.372** (near upper arm, air 0.18) |
| 4.90 | +0.699 | -0.026 | +0.748 | **+0.171** (torso, air 0.30) |
| 5.30 | +0.836 | +0.495 | +0.878 | **+0.272** (near upper arm) |
| 5.90 | +0.805 | +0.470 | +0.866 | **+0.294** (near upper arm) |

So the flight is not one height over the bar: it is 0.17 over at 4.90 and 0.37
over at the opening bar, and the top hand at the crossing is above the bar at
three rungs and below it at 4.90. The drop that puts the hips at +0.35 at 4.60
is 0.47 m. Tried: a grip lowered 0.45 m on the pole with the stub grown so the
pole stays 4.90 m, **and** the apex aim lowered from bar + 0.75 to bar + 0.35
(the release pose and the crossing attitude left alone). Measured: hips +0.368,
margin **-0.003 m, bar down**. The 0.85 m the brief estimates puts the bar
**0.478 m inside the body** at its nearest part (0.85 - 0.372), or 0.415 m at
the torso's own worst frame (0.85 - 0.435).

A linear read of the clearance column gives the largest drop that keeps 0.15 m
of air: **0.222 / 0.021 / 0.122 / 0.144 m** at 4.60 / 4.90 / 5.30 / 5.90,
leaving the hips at **+0.596 / +0.678 / +0.714 / +0.661**. That is an estimate,
not a measured envelope: the pose re-solves as the flight drops, and the one
drop that was run (0.45 m at 4.60) measured a 0.006 m clearance, still clean.
A body scale of about 0.43 about the bar does reach hips +0.35 and a 0.16 m
clearance, but it draws a 0.78 m vaulter; an arc-only scale does not move the
clearance at all, because the 0.47 m from the hips to the lowest part is the
pose, not the arc. Both are rejected on the number.

The cause is the crossing pose, not the placement: the trunk hangs 56 deg
head-down at the plane, so the chest is 0.29 m below the hips and the near arm
0.37 m below them, and that whole silhouette has to pass the bar. A clean
crossing at hips +0.35 needs the torso about 0.2 m higher relative to the hips,
i.e. the crossing laid out near level (`up.y` about -0.2 instead of -0.83) and
the roll started from a flatter release. That reverses the roll through the
plane and re-bases `posecheck`'s crossing facts and `tuckcheck`'s chest-down
fact, which the owner's "keep the shape" rules out for this pass. Nothing was
published.
