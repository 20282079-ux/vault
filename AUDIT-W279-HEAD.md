# AUDIT — the head path through the pole stage (pass 12, 2026-12-21)

## The problem

The drawn head hops between 60 Hz rows: up to 0.628 m per frame on the published
tree (`w277-c` `0c3d13c`), and it crosses the chest plane while an arm covers the
disc. `headhop` scores it. W.278 ships the depth painter order, which hides most
of it; the hop itself is still in the pose.

## What was tried and what it proved

| attempt | what it did | result |
|---|---|---|
| 3 | authored keys, hand-picked | max step 0.3768 at 0.887, 18 over cap |
| 4 | post-solve clamp in the body frame | worse (0.3452 at 0.521) |
| 12a | key table 0.55..1.05, calibrated against the printed offset | mechanism good, keys wrong: 0.2592 at 0.704 |
| 12b | hold one side of the chest plane, one crossing at 0.86 | unwrapped depth sign changes **0** (raw 3, the 0.80 flip was the `front` sign artifact) |
| 12c | window moved back to 0.50, blend-in 0.50..0.55 | the 0.5542 jump was the SOLVE's own hop at 0.52..0.54, not the key |
| 12d | dead-reckoned rate limit on the drawn head | works but lags: the head falls behind the pose and the key gap grows to 0.20 m |
| 12e | table fitted from the solve's own path (Hann smoothing + step-cap diffusion) | headhop PASS, but `headcheck` (torso line 0.118 at 0.47, arm line 0.001 at 0.72), `bodycheck` (head past the pole 1.14 m at 0.81) and `invertcheck` (crownUnderPelvis 0.37) all fail |
| 12f | same fit, window 0.50..1.05 so the release is authored too | release block clean (0 rows over cap), three gates still fail |

## The cause, measured

`tools/probehead.ts` records the solve's own `(dl, ph)` per pole row:
max |dl| step **2.47 rad** at 0.842, max |ph| step **6.33 rad** at 0.412, max
neck step 0.32 m. The solve picks its pocket per row from a global coarse scan
(19 x 60 seeds) plus a far-arm gap reward; when the reward tips, both the neck
direction and the head angle jump to the other pocket. Nothing about the head is
continuous, so no smoothing, clamp or rate limit can hold it: the smoothed path
walks through poses the floors forbid.

## The fix that fits the codebase

The pole stage already plans the far elbow azimuth this way: `audit/plan.ts`
runs a DP over the drawn 60 Hz pole ticks on a 3 deg grid and stores `AZ_PLAN`,
which the rig then walks. The head needs the same treatment, in two dimensions:

- state: (dl, ph) on a grid (dl 3 deg over the reachable band, ph 3 deg over
  0..360), one layer per 60 Hz pole tick, 0.50..1.05;
- transition cost: `HEAD_TUNE` step cap per row (0.05 m before 0.86, graded to
  0.15 by 0.92, back to 0.05 after 1.00) plus a small preference for the solve's
  own angle and for the far-arm disc gap;
- node cost: HARD infeasible if any floor is violated: hands >= 0.262, capsule
  >= 0.163, torso >= 0.150, shoulders >= 0.062, arm line >= 0.022, crown band,
  trunk <= 35 deg, pole side (neck >= 0.02 runway side, head >= 0.12);
- ends pinned to the solve's own pose at 0.50 and 1.05, so the blend stays
  seamless.

That is a plan file the rig reads, exactly like `AZ_PLAN`, and it is the only
route that keeps both the continuity gate and the floor gates green at once.

## What is on the branch now (`w277-headhop`)

- `src/headkeys.ts`: the authored key table, as its own module (generated).
- `tools/headfit.ts`: fits the table from the solve's path (smoothing + step-cap
  diffusion) and writes `src/headkeys.ts`.
- `tools/headsweep.ts`: sweeps `HEAD_TUNE` (anchor weight, far-gap reward, table
  on/off, rate-limit cap) and prints steps, sign changes, coverage conflicts.
- `tools/probehead.ts`: the solve's own `(dl, ph)` per row, the measurement above.
- `src/rig.ts`: `HEAD_TUNE`, the optional rate limiter (cap 0 by default = off),
  `HEAD_SOLVE_TRACE`.

Nothing here is published: `w277-c` and the live site stay at `0c3d13c` (W.278).

## Default state on the branch

`HEAD_TUNE.auth = false` and `HEAD_TUNE.cap = 0`, so the branch renders exactly
the W.278 pose. The fitted table in `src/headkeys.ts` is a work product, not a
shipping pose: it passes `headhop` and fails three floors (see 12e).

## Next

Build the DP planner (`audit/headplan.ts`), emit `HEAD_PLAN`, walk it in the rig
where the authored block is today, then run `headhop` plus the 41 gates. The
planner's feasibility test is the only new code it needs: the same margin
functions `keys.ts` was measuring with, in the drawn frame.

## 12g — the continuity penalty (measured, off by default)

`HEAD_TUNE.cont` adds a hard-ish penalty (1000/rad, below the 3000/m floors) for
any candidate further than `cont` from the previous row's `(dl, ph)`. Sweep, in
the solve, no table:

| cont (rad/row) | rows over cap | max step | at |
|---|---|---|---|
| off | 17 | 0.6284 | 0.887 |
| 0.04 | 12 | 0.4087 | 0.904 |
| 0.08 | 10 | 0.4118 | 0.904 |
| 0.15 | 12 | 0.4277 | 0.904 |

So continuity helps everywhere except the release: at 0.90..0.92 there is no
feasible placement within 0.4 m of the previous one (the arms leave the pole and
the trunk opens), which means the move is forced and has to be ANTICIPATED
earlier in the stage. That is a look-ahead problem, and it is exactly what a DP
over the rows solves and a greedy per-row choice cannot.

`cont` also raises the pose's distance from the solve (worst key gap 0.37 -> 0.48
in 0.55..0.90), so it is not a shipping setting on its own; it is the node
transition cost the DP needs.
