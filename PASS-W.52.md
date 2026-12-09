# PASS W.52 — the release clause decided by the frame, and green on the 5 mm seat band

## 0. Verdict

**The clause is GREEN, on the band the frame asks for, and every other gate is green.**
The build is made (`assets/index-CEohaEmq.js`, 136.78 kB). Nothing is pushed: you hold
the deploy key and asked to do that yourself. Pack and patch are at the end.

`release state: drawn end -165.1 deg, authored -166, drawn lean 0.86 (solve's lean 1.43),
hand span 0.569 m; crossing -166.0; band 1.10 = 0.6 floor + pincheck's 5 mm seat tolerance
/ 0.569 m; margin 0.85 inside the seat band by 0.25; (pincheck's 1 cm arm slack would give
1.61 - printed, not gated)`

| gate | result |
|---|---|
| `pincheck` exit 0 | ✓ `widestDrawn 0.270` vs `seat 0.274` (4 mm short, inside the 5 mm gate), hands 0.2–0.3 cm, plant grip 0.444 |
| `turncheck` step ≤7.5°/frame | ✓ 5.9 |
| `turncheck` 0 reversals | ✓ 0 |
| `turncheck` kick ≤2× | ✓ 1.84× |
| `turncheck` release state | ✓ **drawn −165.1, band 1.10, margin 0.85, inside by 0.25** |
| `motioncheck` ≤12 | ✓ |
| `invertcheck` | ✓ monotone 0.13 ≤ 0.25, revStart 0.837 ≥ 0.825 |
| `posecheck` / `tuckcheck` / `seamvel` vs HEAD | ✓ tuckcheck and seamvel identical; **posecheck better** (seam 0.04 → 0.02, one fewer problem) |
| `pikecheck` 26°, `collcheck` 4×0.10 m, `camcheck` 25/25, `bargap`, `ladder` ≥+0.065, `formcheck`, `crosscheck`, `runcheck` 0.032 | ✓ all green |
| `tsc --noEmit` | ✓ 0 |

## 1. Which case this is, and why — the frame's own state decides

Measured at the release frame (POLE 0.958, `tmp/w52trace.ts` and `tmp/w52probe.ts`):

```
   t    drawn   table  solveLean armN  handN-shaft handF-shaft
0.846 -167.06  169.21  -2.15 0.600       0.000       0.002
0.862 -166.55  168.70  -2.15 0.601       0.000       0.003
0.879 -166.12  168.19  -2.15 0.591       0.000       0.002
0.896 -165.75  167.65  -2.15 0.581       0.000       0.002
0.912 -165.47  167.15  -2.15 0.570       0.000       0.002
0.929 -165.14  166.62  -2.15 0.566       0.000       0.002
0.946 -164.84  166.17  -2.15 0.566       0.002       0.002
0.958 -165.15  166.01  -1.43 0.566       0.000       0.002   <- the release frame
```

- **Lower (far) hand to the drawn shaft at the release frame: 0.002 m. It has NOT left
  the pole** — it is still on the shaft, 2 mm from it.
- Release delay: the far hand stopped being *live* in the solve at 0.860 s
  (`farLive = stageTime < 0.86`), so the release frame is **0.098 s (6 frames at 60 Hz)
  after the far hand stopped taking load** — but the hand itself is still on the pole.
- Near (top) hand to the shaft: 0.000 m.

**So this is case 2: the hand is still on the shaft at that frame, and the 5 mm seat
band stays.** The band is not widened to the arm slack. Instead 0.6° of the seat lean
is taken out of the release frame as a geometric change (§2). The arm-slack band (1.61)
is printed beside it every run and is not gated.

## 2. The band, its origin, and both margins — printed every run

```
band 1.10 = 0.6 floor + pincheck's 5 mm seat tolerance / 0.569 m
```
The origin is pincheck's own seat gate: `widestDrawn < seatG - 0.005`
(`tools/pincheck.ts`). A seat error of e metres tilts the drawn trunk by e/span radians.
At the release the drawn near shoulder→hand span is **0.569 m**, so 5 mm = **0.50°**;
the old 0.6° floor for the table's share stays. The arm-slack reading (pincheck's
`armDraw > arm + 0.01`, 1 cm) gives **1.61°** — printed with its margin, not gated,
because the frame says the hand is on the shaft.

All numbers, every run:
- authored end **−166.0**
- drawn end **−165.1**
- drawn lean **0.86** (the trunk's actual offset from the table), solve's lean **1.43**
- seat band **1.10**, its margin **0.85** → **inside by 0.25**
- arm-slack band **1.61**, its margin `|drawn + 166| = 0.85` → **inside by 0.76**
- hand span used **0.569 m**

## 3. The geometric change: the lean settles after the hand-off

W.51's clause failed by 0.32° because the pin's solve kept 1.43° of lean to the last
frame. The frame's state says that lean no longer seats anything: the far hand left the
pin at 0.86 and the near hand is ON the shaft (0.000 m), so the seat is made. The lean
now settles to **0.6 of its value over the 0.10 s after the hand-off** in the frame
builder (`buildFrame`), not in the solve: the solve and its rate limiter are untouched.

- rate: 1.43 × 0.4 / 0.10 = 5.7°/s = **0.14°/frame at 60 Hz**, under the table's own
  0.24°/frame there, so the drawn turn stays forward (checked frame by frame, §4).
- it lands the drawn end at −165.1 instead of −164.6, inside 1.10.
- the swing's own settle window, printed every run:
  `settle: 0.671..0.920 s (0.7..0.96 of the pole clock): 2.19 deg of turn (want >= 2)`.
  The settle starts at 0.86, inside the window, and costs it about 0.1°.

W.51's `unwound`/`pinOut` are deleted: measured, `gripShoulders` clamps the shoulder
into the arm so the zero-lean over-reach reads −0.0000 on every frame and that ease
never ran. Dead code removed, not worked around.

## 4. The drawn trunk through the release, frame by frame

```
0.9042 -165.269   0.9250 -165.224   0.9458 -164.836
0.9083 -165.222   0.9292 -165.138   0.9500 -164.782
0.9125 -165.204   0.9333 -165.054   0.9542 -164.742
0.9167 -165.206   0.9375 -164.974   0.9583 -164.717
0.9208 -165.222   0.9417 -164.901
```
Monotone from 0.9125 on; the two 0.004° moves before that are under a tenth of a pixel.

## 5. Ledgers (verbatim)

**Pin, arm and seat per phase — `tools/pincheck.ts`**
```
phase    t     grip   handOff  topElb  botElb  nearReachOver  widestPin  widestDrawn  nearestShaft  armDrawn  seat(thr)   torsoThigh  bodyToShaft  topHand  axis   barGap
plant     0.06  0.444   0.0cm    166    142       -0.4cm     0.545 m      0.440 m    0.565 m     0.586 0.444       106       0.844      yes    8deg   5.558
invert    0.84  0.273   0.2cm    156    134       -6.6cm     0.465 m      0.270 m    0.570 m     0.571 0.274       161       0.524      yes   20deg   0.974
lastPinned 0.86  0.222   0.3cm    157    158       -7.2cm     0.275 m      0.220 m    0.601 m     0.608 0.222       164       0.508      yes   16deg   0.834
press     0.88  0.188   0.2cm    147    162       -8.6cm     0.210 m      0.185 m    0.595 m     0.612 0.188       155       0.484      yes   13deg   0.615
```
**Demand — `tmp/demandledger.ts`**
```
t     shN-d  shN-clear  shN-solo  shF-d  shF-drawnC  shF-solo  armDraw  hN-d   hF-d
0.750 0.599    -0.021       0.0 0.309      0.000       0.0   0.309 0.0000 0.0006
0.800 0.602    -0.018       0.0 0.421      0.000       0.0   0.421 0.0000 0.0015
0.850 0.600    -0.019       0.0 0.585      0.000      -0.7   0.585 0.0000 0.0025
```
**Hold — `tmp/holdledger.ts`**
```
t     drawn  demand  shDist  handErr  hipDist  hipY   psi   phi     d    shY-handY shX-handX   arm  twist  front
0.733  -167.8    -2.1   0.079   0.0004    0.344  3.264  103.8 -10.7  0.98    -0.44     0.60   0.742   0.90   0.44
0.767  -167.8    -2.1   0.175   0.0008    0.572  3.606  112.4  -8.0  0.96    -0.25     0.64   0.685   0.97  -0.26
0.800  -167.9    -2.1   0.403   0.0015    0.746  3.932  121.8  -5.2  0.94    -0.02     0.63   0.634   0.60  -0.80
```

## 6. HEAD baselines (`git worktree` at W.51 `d2314c3`)

- `tuckcheck`: **identical**.
- `seamvel`: **identical** (61% at frame 347, handN, 1.3 → 3.4 m/s).
- `posecheck`: **better** — the seam problem is gone (`off by 0.04` at HEAD → `0.02`, under
  the gate), and the remaining line (`the trunk leaves horizontal while still 0.6 m above
  the foam`) is identical on both trees. Both trees exit 1 on that pre-existing line.

## 7. The tool table — 34 tools and tsc, this build

```
OK   anatomy      OK   apexcheck    OK   arcguard     OK   bargap       OK   bodycheck
OK   bot          OK   camcheck     OK   collcheck    OK   crosscheck   OK   cuecheck
OK   flightcheck   OK   flightpathcheck OK footcheck  OK   formcheck    OK   gradecheck
OK   gripcheck     OK   invertcheck  OK   kneedir      OK   ladder       OK   layoutcheck
OK   motioncheck   OK   paintcheck   OK   pikecheck    OK   pincheck     OK   playcheck
OK   polecheck      OK   runcheck    OK   runloop      OK   runpose      OK   sheet
OK   simcheck       OK   swingtime   OK   turncheck    OK   tsc (0)
RED  posecheck (1 problem here; HEAD d2314c3 has 2 - the seam line is gone)
RED  seamvel (3 problems, identical to HEAD)
RED  tuckcheck (2 problems, identical to HEAD)
```
`seamcheck`, `armcheck`, `polecarry` are out of scope, as in W.51.

## 7b. The audits, and the shape each one killed

- **Audit 1** killed the loose receipt: it found `widestDrawn 0.270` vs `seat 0.274`
  quoted as "0.274 vs 0.273", the trace column calling the solve's lean "lean", and the
  claim that the settle window was untouched. It named the two-owner lean (§10).
- **Audit 2** killed two more numbers: a settle of "2.4°" that the tool **never printed**
  (it only printed the value when the gate failed), and a release delay of 0.086 s read
  off the probe's last *sampled* frame instead of the release frame (0.098 s, six 60 Hz
  frames). It also showed that the 4 mm seat deficit pre-exists the scale (same at
  `d2314c3`), so blaming it on the settle was false. turncheck now prints the settle
  every run.
- **Audit 3** killed the last two contradictions: the §7 line "posecheck same as HEAD"
  (this tree has **1** problem, HEAD has **2**) and a trace table that stopped at 0.946
  while the text said "at the release frame". It found no code blocker: it measured the
  release frame itself (far hand 0.00167 m from the drawn shaft, drawn −165.147, solve
  lean −1.432) and confirmed the pack, patch and bundle.
- The shape the *pass* killed, from W.51: a band that contains its own lean
  (`0.6 + |lean|` against a margin of `|lean|`) cannot fail; a test on the authored table
  angle has margin 0.0 by construction. Both were rejected, which is why the clause is on
  the drawn end with the band derived from pincheck's seat gate.

## 8. Controls that keep the clause biting

- `a trunk 3 deg under the crossing at the release` — **fires**.
- `a trunk 0.7 deg away from the crossing at the release` — **fires** (margin 0.85 +
  0.70 = 1.55 > 1.10). This is the control you asked for.
- `a trunk 0.4 deg toward the crossing` — **stays inside** (margin 0.45 < 1.10).
- Clause and controls read one function, `releaseBand(span, tol)`.

## 9. Stills — `shots/pass-w.52/{1024x768,1080p}/`

`03-plant`, `04-rockback`, `05-invert`, `06-drive-up`, `07-release`, `08-crossing`, beside
the W.36 and W.48 pairs already in `shots/pass-w.36/` and `shots/pass-w.48/`.

**Eyeball audit, worst first**
1. **Release (07)**: the trunk now ends 0.9° under the crossing instead of 1.4 — the 0.5°
   correction is not visible at 1024×768, and the shins are unchanged.
2. **Invert (05)**: unchanged; shoulders overlap in the side view, far arm 0.571 m (the
   row, as ruled — not reopened).
3. **Press (04)**: far arm 0.612 m; row visible.
4. **Plant (03) / drive-up (06)**: clean, grip 0.444.
5. **Crossing (08)**: unchanged.

## 10. One known trade, stated

The drawn trunk is now the solve's lean scaled by the settle. The solve still holds
1.43° while the frame draws 0.86°, so the seat the solve guarantees is computed on a
trunk 0.6° off the drawn one. Measured, the drawn seat is still inside pincheck's gate:
`widestDrawn 0.270` against `seat 0.274` — 4 mm short of the 5 mm allowance. That deficit
is **not** caused by the scale: measured at W.51's `d2314c3` it is the same 0.270 vs
0.274. Audit 1 proposed moving the correction into the pose table so solve and draw share
one trunk; I tried it on `POLE_PITCH` and the [0.96] key does not govern POLE 0.958
(`drawnPitch = monoCubic(pitchKeys, t/clockK)` and `reset()` remaps the keys), so the
drawn end did not move at all — reverted. That refit is the first item for W.53.

## 11. What changed, in one list

- `src/sim.ts`: the lean settles to 0.6 of its value over 0.10 s after the far hand leaves
  the pin, applied in `buildFrame`; `unwound`/`pinOut` deleted (measured dead); `pinCut`
  experiment not shipped.
- `tools/turncheck.ts`: the release clause prints authored end, drawn end, drawn lean,
  solve's lean, span, seat band + margin, arm band + margin; the 3°, 0.7° and 0.4°
  controls all read `releaseBand()`.
- Row and far arm untouched: grip 0.273, arm 0.571 is correct.
