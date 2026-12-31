# W.395 audit — run planted-foot drift and the air->land seam pelvis speed drop

Base: `5683382` (= c6f00a7 src = W.393), live bundle `index-DPtoNg4s.js`.
No source change shipped: both items were measured, trial patches were built
and measured, and both trials break gates that must keep their verdicts (or a
rule the brief forbids widening). `git diff src` is empty on the base tree.

Tools (new, committed): `tools/w395dump.ts` -> `audit/w395_run_table.json`
(286 drawn 60 Hz rows, renderer chain: joints, `footNear/footFar` sim targets
with `planted/ang`, leg hand-over, root, speed); `tools/w395land.ts` ->
`audit/w395_land_table.json` (4 bars: 240 Hz frame rows + 60 Hz drawn pelvis
rows across air->land). `tools/w395probe.ts` = one-bar drawn joint-step probe.
Gate sets: `tmp/gres/E1` (item 1 trial), `tmp/gres/E3` (item 2 trial).

## Item 1 — run planted-foot drift

Base drawn ball (toe joint) x drift per planted contact (sim `planted` rows):

| side | contacts (drift, m) |
|---|---|
| near | 0.019 0.098 0.152 0.174 0.216 0.239 0.222 0.261 0.185 0.192 0.197 |
| far  | 0.033 0.155 0.165 0.193 0.229 0.220 0.179 0.223 0.244 0.263 |

Drawn ball sits 0.15-0.24 m AHEAD of the sim's plant target (the governor lag):
the rig's `drawGovern` run caps (7.8 deg world bone angle, knee 12.3, ankle
5.9 per drawn tick) hold the leg back while the raw gait asks 20-30 deg/tick.
runcheck (base): foot slide (model) 29.74 cm, drawn ball skate 52.8 cm / 124
contact frames, lowest drawn sole -8.0 cm, contact 0.100..0.183 s; 10 facts FAIL.

Trial E1 (`src/rig.ts` drawGovern run leg): if the sim's foot target is
`planted`, follow `targetAng` exactly (no caps); swing keeps the caps.

- drawn ball drift per contact: **0.000-0.004 m** (ball 0.007-0.014 m behind
  the sim plant target; was 0.15-0.24 ahead and sliding).
- runcheck: foot slide 29.74 -> **7.76 cm** (one non-planted step); drawn
  skate 52.8 -> 39.5 cm (its contact rows include the swing approach);
  lowest sole -8.0 -> -2.6 cm; drawn knee extension 127-150 -> 140-152 (ok);
  trailing leg 0.198 -> 0.459 (ok). Same 8-10 FAIL facts -> rc stays 1.
- **motioncheck PASS -> FAIL**: `drawn joint jumps 19 cm in one frame relative
  to the hips (kneeN #1103)` = the strike frame pop (swing->plant hand-over:
  drawn ankle rel step 0.175, knee 0.193 at f96).
- w178glitch 4.60: angle pops 103 -> 175, joint pops 5 -> 9 (ankle interior
  steps 19-24 deg/tick when the foot pitch follows the raw stance roll).

And the reason it cannot be fixed: **motioncheck's drawn-joint rule is
relative to the hip midpoint, cap 0.12 m per drawn frame. The drawn run's hips
travel 0.140-0.153 m per 60 Hz tick** (speed 8.4-9.2 m/s; measured f90-103,
f275). A joint fixed on the track therefore moves 0.140-0.153 m relative to
the hips per tick > 0.12. In E1 the stance rows read ankle/toe rel step
0.140-0.153 and motioncheck reports the larger strike pop as its max. Zero
skate and motioncheck PASS are incompatible at the run's present speed; the
least a PASS motioncheck allows is a slide of (hip travel - 0.12) = 2-3 cm
per tick (~0.10 m per contact) - not "near zero", and it still needs the
strike-pop + ankle-pitch work. Not shipped. Open: needs either a motioncheck
rule that judges a track-planted joint in world terms (a gate rule change -
not taken) or a slower drawn run (speed must stay).

## Item 2 — air->land seam pelvis speed

Drawn pelvis speed (60 Hz renderer chain, m/s, `|dP|*60`) across the seam:

| bar | air tail | seam tick (land 0.017) | land 0.033..0.083 | land 0.100 |
|---|---|---|---|---|
| 4.60 | 11.63 9.94 2.03 | 1.79 | 3.62 3.61 3.62 3.55 | 0.49 |
| 4.90 | 9.97 8.90 6.39 | 1.89 | 3.81 3.81 3.81 3.75 | 0.46 |
| 5.50 | 9.91 10.05 7.32 | 1.99 | 4.00 4.01 4.00 3.94 | 0.40 |
| 6.00 | 10.32 10.47 8.82 | 2.03 | 4.10 4.10 4.09 4.03 | 0.35 |

W.392's 70-77 % = last air frame -> seam frame (4.90 70.4 %, 5.50 72.8 %,
6.00 77.0 %, 4.60 79.6 %). There is a second, worse cliff: land 0.083 ->
0.100 loses 86-91 % in one frame on every bar.

Where the loss comes from (all three found and measured):

1. `src/rig.ts` W.250 drawn AIR offset: the whole drawn air body is translated
   by `sv*clr*(0.4167,-0.9091)`, peak 0.188-0.192 m (4.60 f411, 4.90 f413,
   5.50 f418, 6.00 f420), and `clr` fades it to 0 as the root nears the mat.
   The drawn air pelvis therefore arrives at 10-11.6 m/s (faster than the root)
   and collapses to 2.0 m/s at the last air tick.
2. `src/landpose.ts` W.211 joint-position seam blend (t < 0.083): the whole
   pose (all 17 joints, the pelvis included) is a straight line from the seam
   pose to the pose at 0.083 with k = 11 %, 22 %, 33 %, 44 %, 56 %, 67 %, 78 %.
   The pelvis glides at a constant 3.6-4.1 m/s for five ticks and then hands
   over to the pose's own root (the mat sink), which at 0.083 is 95 % done
   (q ~ 5, tail 0.2-0.5 m/s) -> the 86-91 % cliff at 0.100.
3. Drawn root x: frozen at the seam x from the first land tick (air vx 4.0 m/s
   -> 0 in one frame: `cmVel.x*=0.3` then `landRootXFrozen`), then the pose's
   rootX key slides the body 0.056 m BACKWARD over 0.105-0.200 s at 0.77-0.82
   m/s.

### Trial E3 — the body rides the physical landing root

- `rig.ts`: W.250 air offset = 0 (air flies at the root's own speed 8.65 ->
  9.38 m/s, no overshoot; the seam pose itself is unchanged, its offset was
  0.000-0.002 at the last air tick).
- `landpose.ts`: W.211 joint blend off; for t < 0.083 the pelvis/chest/hips
  are buildJoints on the real root (`rootY = 0.990 - matSinkAt(t)`), the legs
  keep the authored world toe path with the chord = hip->foot distance
  (clamped to 0.896), the hands keep the world line seam hand -> 0.083 hand
  and the elbows are IK from the falling shoulder on the seam elbow's side.

Result bar 4.60: pelvis speed 8.65 8.74 8.82 8.96 9.10 9.24 9.38 | **6.23**
(-34 %) 4.53 2.82 1.68 0.94 | 0.49 0.24 0.20 -> the seam loss is 34 % instead
of 80 % and the 0.100 cliff is gone (0.94 -> 0.49 -> 0.24). Hand steps
0.051-0.075 (base 0.092/0.102), foot steps 0.003-0.044 (base 0.031/0.035),
elbow turn <= 5.9 deg (base 5.65), knee turn <= 5.3, rel joint step <= 0.112;
motioncheck PASS, landsteps 1 = 1, posecheck/landknee... see below.

Gates it breaks (all PASS at base):
- settlecheck FAIL: a joint turns 12.7 deg in one 60 Hz frame (elbowN at land
  0.03, want <= 6) - the near elbow absorbing a 10 cm/frame shoulder fall.
- landknee FAIL: a knee steps 11.2 deg in one 60 Hz frame; knee jumps 0.035 m
  at the mat's seam (target <= 0.03).
- landelbow FAIL (4): near hand 0.141 / 0.144 / 0.119 / 0.074 m above its own
  shoulder at land 0.017-0.067 (want <= 0.04) - the shoulder falls below the
  hand that is still 0.22 m above the foam at the seam (W.118 plant path).
- matcheck FAIL: mat's top 8.5 cm above the drawn skin at land 0.02 (thighN).
- w178glitch 4.60: 103 -> 107 angle pops, 5 -> 8 joint pops, +1 seam speed.

Cause of all four: the landing pose (angles, hand plant path 0.22 m -> foam in
6 frames, leg chord schedule, foam clearance) is a kinematic table authored on
the base's slow seam glide (pelvis 0.030 m in the first tick). Driving the
body at the real sink speed (0.117 m in the first tick, 95 % of the 0.30 m
sink by 0.083 s) moves the shoulders/hips 7-10 cm further than the authored
limb paths and foam clearance allow. A pure landpose/rig fix cannot both keep
the W.392 landing steps (hand 0.092/0.102, foot 0.031/0.035, elbow 5.65) and
the 6 deg/frame settlecheck elbow rule and land a body that is still doing
8.8 m/s: with the limbs riding the body the hand/foot steps go to 0.10-0.13
(landsteps caps 0.095/0.07), with the limbs held on their authored paths the
elbows/knees turn 11-13 deg a frame and the thigh goes into the foam.
Not shipped. Open: needs the early landing pose (t 0-0.10 s) re-authored
around the sink root - arms (plant + fold absorbing the fall), legs (knee
absorption), foam clearance - then refit to the landing gates.

## Verdict

- No source change; `src` = base c6f00a7. No rebuild, no new bundle: live
  stays `index-DPtoNg4s.js` (main `5683382`).
- Item 1: blocked by motioncheck's 0.12 m rel-to-hips drawn joint cap against
  a 0.140-0.153 m/tick hip travel. Item 2: blocked by the landing pose's
  authored early frames (4 PASS gates). Item 3 (far-arm lift + w178 bar 4.60
  headroom) not attempted: 1 and 2 are not done.
- No strips rendered: no fix held, so there is no before/after pair to show.
