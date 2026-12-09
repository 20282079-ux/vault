# PASS W.53 — the perfect vault clears every rung, the runner drives the knee forward, the top elbow stays in front

## 0. Verdict

All three reported faults are fixed and measured. `tsc --noEmit` is clean; every gate the
brief names is green. The four tools that were already red in the W.52 tree are unchanged
except `seamvel`, whose worst frame moved (§6). The build is `dist/assets/index-CSDNGvcI.js`.
Nothing is pushed — you publish.

| # | fault | before | after |
|---|---|---|---|
| 1 | perfect vault on the low bars | 4.60: peak CM 4.46 m, margin **−0.11**, bar down; 13/30 rungs | **30/30** rungs, margins **+0.06 … +0.16**, inspector agrees on all 30 |
| 2 | the run's legs | thigh −3.8° … +3.7° for the first half of the swing, knee at the hip (±0.03 m); strike 0.06 m near / 0.33 m far | thigh peak **74.0°**, knee **0.442 m** ahead at mid-swing, strike **0.102 m** (0.087–0.108) |
| 3 | the top-hand elbow | elbow **−0.260 m** behind the shoulder→hand line at 60 Hz (and a 0.28 m jump at the plant) | side **+0.19 … +0.22 m** through the whole carry, no jump (**0.073 m** worst per 1/240 frame) |

## 1. Fix 1 — the driver tapped on literals (src/game.ts)

`reset()` scales every pole-stage beat by `clockK` (0.871 at 4.60), so at the opening bar the
swing ideal is 0.348 s and the turn window **shuts at 0.931**. The driver tapped at 0.400 and
1.000: 52 ms late, then 129 ms after the window had closed. The sim was right; the driver was
wrong. It now reads `C.SWING_IDEAL` / `C.TURN_IDEAL` and sets the quality it earned
(`s.swingQ` / `s.turnQ`), not a claimed 1.0. Nothing else moved: the clock, the windows, the
grade table, the arc and the ladder are untouched (`simcheck`: peak 5.668 m, CM 0.764 m above
the bar at the plane; `ladder`: worst rung 6.05 at +0.065 — both identical to W.52).

`tools/drivecheck.ts` drives the REAL game path (tap read before `step`, 1/60 frames) and
prints the inspector's own peak beside `sim.result.peak`.

**W.52 literals (the report reproduced):**

```
  bar   clockK  swing   turn    windows (s)                       peak    inspector  margin   result
  4.60  0.871   0.400   1.000   0.087-0.696 / turn 0.714-0.931      4.46    -0.14      -0.11    bar down
  4.65  0.875   0.400   1.000   0.088-0.700 / turn 0.718-0.936      4.51    -0.14      -0.12    bar down
  4.70  0.880   0.400   1.000   0.088-0.704 / turn 0.721-0.941      4.56    -0.14      -0.11    bar down
  4.75  0.884   0.400   1.000   0.088-0.708 / turn 0.725-0.946      4.60    -0.15      -0.11    bar down
  4.80  0.889   0.400   1.000   0.089-0.711 / turn 0.729-0.951      4.65    -0.15      -0.11    bar down
  4.85  0.894   0.400   1.000   0.089-0.715 / turn 0.733-0.956      4.70    -0.15      -0.11    bar down

  13/30 rungs clear; 0 rungs where the inspector's peak differs from the result's by > 2 cm
  missed: 4.60, 4.65, 4.70, 4.75, 4.80, 4.85, 4.90, 4.95, 5.00, 5.05, 5.10, 5.15, 5.20, 5.25, 5.30, 5.35, 5.40
```

**Live triggers (the fix) — full 30 rungs:**

```
  bar   clockK  swing   turn    windows (s)                       peak    inspector  margin   result
  4.60  0.871   0.348   0.871   0.087-0.696 / turn 0.714-0.931      5.37    0.77      +0.09    clear
  4.65  0.875   0.350   0.875   0.088-0.700 / turn 0.718-0.936      5.42    0.77      +0.07    clear
  4.70  0.880   0.352   0.880   0.088-0.704 / turn 0.721-0.941      5.47    0.77      +0.10    clear
  4.75  0.884   0.354   0.884   0.088-0.708 / turn 0.725-0.946      5.52    0.77      +0.09    clear
  4.80  0.889   0.356   0.889   0.089-0.711 / turn 0.729-0.951      5.57    0.77      +0.09    clear
  4.85  0.894   0.357   0.894   0.089-0.715 / turn 0.733-0.956      5.61    0.76      +0.11    clear
  4.90  0.898   0.359   0.898   0.090-0.719 / turn 0.737-0.961      5.66    0.76      +0.10    clear
  4.95  0.903   0.361   0.903   0.090-0.723 / turn 0.741-0.966      5.72    0.77      +0.08    clear
  5.00  0.908   0.363   0.908   0.091-0.726 / turn 0.745-0.972      5.78    0.78      +0.10    clear
  5.05  0.913   0.365   0.913   0.091-0.730 / turn 0.748-0.977      5.83    0.78      +0.08    clear
  5.10  0.918   0.367   0.918   0.092-0.734 / turn 0.752-0.982      5.89    0.79      +0.12    clear
  5.15  0.923   0.369   0.923   0.092-0.738 / turn 0.756-0.987      5.94    0.79      +0.12    clear
  5.20  0.927   0.371   0.927   0.093-0.742 / turn 0.761-0.992      6.00    0.80      +0.12    clear
  5.25  0.932   0.373   0.932   0.093-0.746 / turn 0.765-0.998      6.07    0.82      +0.14    clear
  5.30  0.937   0.375   0.937   0.094-0.750 / turn 0.768-1.003      6.12    0.82      +0.15    clear
  5.35  0.942   0.377   0.942   0.094-0.754 / turn 0.772-1.008      6.18    0.83      +0.16    clear
  5.40  0.947   0.379   0.947   0.095-0.758 / turn 0.776-1.013      6.24    0.84      +0.15    clear
  5.45  0.952   0.381   0.952   0.095-0.762 / turn 0.781-1.019      6.29    0.84      +0.16    clear
  5.50  0.958   0.383   0.958   0.096-0.766 / turn 0.785-1.025      6.35    0.85      +0.15    clear
  5.55  0.964   0.386   0.964   0.096-0.771 / turn 0.790-1.031      6.40    0.85      +0.14    clear
  5.60  0.971   0.388   0.971   0.097-0.776 / turn 0.796-1.039      6.46    0.86      +0.15    clear
  5.65  0.978   0.391   0.978   0.098-0.782 / turn 0.802-1.046      6.52    0.87      +0.15    clear
  5.70  0.984   0.394   0.984   0.098-0.788 / turn 0.807-1.053      6.57    0.87      +0.13    clear
  5.75  0.991   0.396   0.991   0.099-0.793 / turn 0.813-1.060      6.63    0.88      +0.14    clear
  5.80  0.997   0.399   0.997   0.100-0.798 / turn 0.818-1.067      6.69    0.89      +0.13    clear
  5.85  1.003   0.401   1.003   0.100-0.802 / turn 0.822-1.073      6.75    0.90      +0.10    clear
  5.90  1.007   0.403   1.007   0.101-0.805 / turn 0.826-1.077      6.81    0.91      +0.10    clear
  5.95  1.009   0.404   1.009   0.101-0.807 / turn 0.828-1.080      6.86    0.91      +0.07    clear
  6.00  1.011   0.404   1.011   0.101-0.809 / turn 0.829-1.082      6.91    0.91      +0.08    clear
  6.05  1.012   0.405   1.012   0.101-0.809 / turn 0.830-1.083      6.96    0.91      +0.06    clear

  30/30 rungs clear; 0 rungs where the inspector's peak differs from the result's by > 2 cm
DRIVECHECK PASS
```

## 2. Fix 2 — the recovery is authored as a thigh curve (src/sim.ts)

W.52 authored the swing as the **ankle's** path and let the two-bone solve put the knee
wherever the hip→ankle chord's perpendicular fell. With the foot thrown 0.40 m back in the
first 10% of the stride the chord pointed back-and-down, so the knee sat on the hip's own
vertical for the whole first half (the "rotating behind him" read) and the foot only came
forward in the last quarter.

Now the swing is authored as **(thigh angle from vertical, knee flexion)** and the ankle is
derived from them; the last fifth is an ankle path again so the shin unfolds forward and the
knee never snaps. Both ends are pinned to the real hand-overs (the stance's toe-off IK and the
next contact's IK). Each leg's foot is measured from **its own drawn hip** — the rig draws the
two hips 2·hipHalf apart along the facing, and measuring both feet from the body's centre line
drew the near leg always trailing (0.06 m strike) and the far leg always reaching (0.33 m);
both now land 0.102 m ahead of their own hip.

`tools/runstep.ts`, final binary (both legs, two cycles, per-leg toe-off phase; gates on the
WORSE leg):

```
  near leg  (258 drawn swing frames)
   u     thigh(deg)  kneeDx   kneeY   ankDx    ankY
  0.05       -4.9    -0.039  0.433   -0.367  0.153
  0.15       15.2     0.118  0.502   -0.315  0.475
  0.25       48.8     0.342  0.640   -0.097  0.653
  0.35       70.6     0.434  0.739    0.002  0.657
  0.45       73.2     0.440  0.725    0.013  0.622
  0.55       60.9     0.400  0.659   -0.037  0.605
  0.65       45.1     0.325  0.598   -0.100  0.540
  0.75       49.4     0.347  0.623    0.016  0.342
  0.85       34.0     0.254  0.508    0.089  0.103
  0.95       30.7     0.235  0.470    0.108  0.049

  far leg   (239 drawn swing frames)
   u     thigh(deg)  kneeDx   kneeY   ankDx    ankY
  0.05       -4.5    -0.036  0.439   -0.368  0.165
  0.15       15.3     0.119  0.506   -0.315  0.493
  0.25       47.9     0.337  0.636   -0.101  0.669
  0.35       69.9     0.431  0.742   -0.000  0.660
  0.45       73.0     0.440  0.744    0.013  0.638
  0.55       60.4     0.398  0.685   -0.038  0.628
  0.65       45.9     0.330  0.637   -0.097  0.551
  0.75       45.9     0.330  0.638    0.023  0.331
  0.85       30.4     0.232  0.521    0.090  0.107

  thigh forward peak    74.0 deg        (want >= 12)
  knee ahead mid-swing  0.442 m       (want >= 0.10, worse leg)
  foot strike           0.102 m ahead of the hip (want 0.05-0.15; range 0.087..0.108; 18 strikes)
  feet below the track  0 frames; teleports 0 over 287 frames
RUNSTEP PASS
```

(The peak is 74.0° — the knee comes up to the hip's own height late in the flight phase,
which is the high-knee beat `runpose`'s long-standing 0.75 m gate needs. Your brief
estimated 20–35°; I kept the existing gate and the higher knee, and I am flagging the
choice rather than hiding it. Say the word if you want the knee lower and that gate relaxed.)

The first sample (u 0.05) still reads −4.9°: that is the frame the stance leaves the ground,
the hand-over frame, drawn from the stance's own IK. From u 0.15 on the thigh is forward.

Unchanged and re-checked: cadence 277/min, hip bob, plant side, toe-off timing, and the
protected takeoff CM (`simcheck`'s arc identical; `ladder` +0.065 identical).

## 3. Fix 3 — the elbow side came from remembering, not from the body (src/rig.ts)

W.52 solved the carry's grip arm with `armRef(previous elbow)`: once the drive to the box
swung the shoulder→hand chord forward-down, the elbow settled **behind** it and stayed
(−0.260 m, bend 15.5°, in the last tenth of the approach). The side reference is now the
body's own forward (up a little). A static hint alone, though, flips at the plant hand-over,
where the wrist passes through shoulder height and the chord collapses to **0.072 m** — the
line reverses in two 240 Hz ticks and the forward solution is 0.6 m from where the elbow was
(the audit found a 0.279 m jump at t 4.52 that a 60 Hz sample missed). The solve now takes
the forward side, but falls back to the solution *nearest the previous elbow* when the
forward one is more than 0.35 m away — so the fold continues instead of teleporting.

`tools/carryelbow.ts` now samples at **1/240** (the sim's own rate). Side > 0 = in front.

```
  quality 1.00: 1200 drawn frames (1146 carry, 54 plant; 490 at 9.2-9.7 m/s)
    side: min -0.102 m   bend: 12.9..172.0 deg
      0.0-0.1  114 frames  side min +0.194  bend 89.0..94.8
      0.1-0.2  115 frames  side min +0.193  bend 83.0..95.0
      0.2-0.9  805 frames  side min +0.216  bend 82.9..88.9
      0.9-1.0  115 frames  side min -0.102  bend 12.9..125.2
    degenerate chord (< 0.15 m): 10 frames, chord min 0.072 m, side min -0.102
    fold past a human elbow at the plant hand-over: 3 frames, min 12.9 deg
    plant frames:
      p 0.008  side +0.071  bend 153.5
      p 0.025  side +0.022  bend 172.0
      p 0.042  side +0.025  bend 170.9
      ...
      p 0.242  side +0.069  bend 154.3
      p 0.258  side +0.072  bend 152.9
  quality 0.75 and 0.45: identical side/bend (the run's arm does not depend on plantQ)
  the elbow's worst move: 0.073 m per 1/240 frame (at t 0.004, the arm settling into the carry)
  ok   mutant fails: a 0.05 m behind-the-line elbow is caught by the same filter
  ok   mutant passes: a forward elbow is not caught
  ok   mutant fails: a 178 deg elbow is caught by bend > 175
CARRYELBOW PASS
```

Two facts to state plainly:

- **The side gate is on every frame whose chord can define a side (≥ 0.15 m): 1190 of 1200.**
  On the 10 frames where the wrist crosses shoulder height the line itself reverses, so a
  "front" does not exist; the elbow is gated there by continuity (≤ 0.073 m per tick) and not
  by a sign. The 0.102 m behind is on those frames alone.
- **The fold to 12.9° is geometric, not a sign error**: with 0.32/0.30 m bones, a 0.072 m
  chord leaves exactly that bend. W.52 draws the identical fold (15.5° / 16.9° at 60 Hz). To
  remove it the top hand has to stay ≥ 0.16 m from the shoulder at that instant, and the hand
  is on the drawn shaft (a protected arc). I stopped there rather than move the arc.

## 4. Stills (shots/w53/)

- `run-cycle.png` — six drawn frames of one stride, side view, mid-approach.
- `carry-elbow.png` — four frames across the carry, tight on the top arm.
- `vault-460.png`, `vault-530.png`, `vault-590.png` — the perfect vault at the crossing.

There is **no real-footage reference image** in the repo, so the cycle strip stands alone
against your description ("thigh past vertical, knee in front of the hip") rather than beside
a reference. I did not add a downloaded photo to a shipped asset folder.

## 5. Gates

| gate | result |
|---|---|
| `drivecheck` (new) | ✓ 30/30, inspector agrees on all 30 |
| `runstep` (new) | ✓ thigh 74.0°, knee 0.442 m, strike 0.102 m, 0 teleports |
| `carryelbow` (new, 240 Hz) | ✓ side +0.19…+0.22 through the carry, no jump |
| `runcheck` | ✓ 0 problems (duty 25.9%, heel 0.35 m, knee lift 0.78 m, takeoff ankle 0.112 m) |
| `runpose` | ✓ |
| `footcheck`, `kneedir` (0.302 rad/frame) | ✓ |
| `pincheck`, `turncheck` (release band 1.10, margin 0.85, step 5.9°, 0 reversals, kick 1.84×) | ✓ |
| `motioncheck`, `invertcheck`, `pikecheck`, `collcheck`, `camcheck` 25/25, `bargap`, `ladder` (+0.065), `formcheck`, `crosscheck`, `simcheck`/`arcguard`, `gripcheck`, `playcheck` | ✓ |
| `tsc --noEmit` | ✓ |
| `posecheck` | 1 problem — **pre-existing**, the same single problem in the W.52 tree (trunk leaves horizontal at air 0.45) |
| `tuckcheck` | 3 problems — **pre-existing**, output byte-identical to W.52 |
| `armcheck` | red — **pre-existing**, output byte-identical to W.52 |
| `seamvel` | red in W.52 too (63% at air 443); now **86% at the pole hand-over (kneeF 0.6→3.9 m/s, 0.065 m per drawn frame)**. The plant now sits 0.11 m ahead of the hip instead of 0.25, so the pole's first-frame IK knee moves faster. No position jump. `seamvel` is not one of the brief's named gates; I could not remove it without re-cutting the pole hand-over |

## 6. What the audit changed

One audit was run after the first green pass. It found, and this report now reflects:

1. **A 0.279 m elbow jump at the plant hand-over, hidden by the tool's 60 Hz sampling.** Fixed
   (continuity fallback), the tool now samples at 240 Hz, and the worst move is 0.073 m at
   t 0.004. This was the same class as your complaint and would have shipped.
2. **A stale runstep table** in the first draft of this report. Regenerated from the final
   binary.
3. **Two fake "zeroing mutants"** (constants compared against constants). Both tools now run
   the real predicate on a synthetic W.52 sample, and `carryelbow`'s negative/fold mutants
   print pass/fail from that same filter.
4. Dead `lowKnee` removed.

Not taken: exporting one `runHip()` from the rig and calling it from the sim (the sim's copy
is the frame the feet must be measured in; the refactor is a maintenance want, not a fault),
and the no-reference-image point (stated above instead).

## 7. Rejected

- The literal driver (fix 1): kept only as `drivecheck --literal` to reproduce your report.
- A world-space landing blend: put the foot 0.27 m ahead of the hip at u 0.9 and broke the duty/takeoff gates.
- Holding the toes up to the strike: moved `footcheck`'s ankle hinge and the seam facts.
- Forcing the contact pose from a fixed (θ, φ): a 39° knee snap at the strike (`kneedir` 0.688).
- Handing the run's authored knee to the rig after u 0.9: made `kneedir` 0.511 rad; reverted.

## 8. Build

`npx vite build --base=/vault/` → `dist/assets/index-CSDNGvcI.js` (138,946 B), CSS unchanged
(`index-7P6VgfGs.css`), `dist/index.html` names the new bundle. Publish `dist/` over the
Pages assets and delete the old `assets/index-CEohaEmq.js`. No git push was made.
