# progress (append only)

## W.178 — the run's stride audit and the whole-vault glitch check

**What changed.** `tools/w178run.ts` (new): one row per contact for the last four
before the plant — the foot's x against the hip, the contact's own 240 Hz clock,
the hip's height and its peak's phase, the swing thigh and knee at the crossover,
the shin's drop, the heel-to-seat, the elbows, the hands, the lean, the head, the
arm swing — and the owner's fifteen gates as prints.

`tools/w178glitch.ts` (new): the whole drawn vault at 60 Hz through the
renderer's own chain (the persistent elbow state + the stage seam pose), with
the owner's seven checks, the worst ten printed. `tools/w178still.ts` (new): the
five worst frames drawn by the game's renderer to `stills/w178-glitch.png`.

`src/sim.ts`: the hip bob's phase inverted (the peak at mid-stance, p 0.095; the
old trough was there) and its amplitude 0.018 -> 0.045 m; the swing knee's keys
raised at the crossover (70 deg at u 0.10) and deepened in the recovery (158 at
0.36-0.52) for the heel; the stance 0.190 -> 0.180 (the toe-off's foot 0.57 m
behind the hip put the leg 0.026 m past its reach and the planted foot slid);
the plant 0.20 -> 0.16 -> 0.18 (0.16 passed the 0.12 m strike gate but failed
runcheck's flight gate; 0.18 keeps runcheck green and the far-side strike is
0.138 m).

**How it was checked.** `npx tsx tools/w178run.ts`: 12 of 15 gates ok —
1a 95.6/103.2/108.4/90.5, 1b 0.144/0.147/0.149/0.138, 2a no backward thigh,
2b 0.209/0.209/0.207/0.206, 3a 0.075/0.079/0.079/0.075 s, 3b 0.0000 m,
4a 0.045/0.045/0.045/0.068, 4b 0.50 all, 6a 7.9/8.0/8.0/7.6, 6b 0.0,
7a 3.95 -> 3.81 -> 3.82, 7b 0.94 -> 2.02 m. FAIL 1c (0.138), 5a (92-110),
5b (0.93-1.01), 5c (4 deg).

`npx tsx tools/w178glitch.ts`: the counts before the fixes were 1215 angle
steps, 1138 bone-length changes, 1030 joint pops, 142 tip jumps, 55 hand slides,
18 limb crossings, 2 seam-speed and 1 seam-position problems; after the run
fixes the worst ten are the pole's shoulderF 50.5 deg (f298, t 4.98), hipN 45.2
and 40.8 deg (f290/f288, t 4.85/4.82) and the run's knee 33-40 deg steps (the
swing fold and the stance's push-off).

`npx tsx tools/runcheck.ts`: PASS (was 1 problem while the plant was 0.16).
`runpose` PASS, `legcheck` PASS, `carrypair`/`carryshape` PASS, `simcheck` PASS,
`motioncheck` 5 (the kneeN 12 cm at the pole's #1147), `seamwalk` 2,
`gripcheck` 4, `airarmcheck` 2, `headcheck` 3, `landelbow` 54.

**What failed and why.** The arms' gates (5a/5b/5c) cannot pass while both hands
carry the pole at the fixed pair: the shoulder->hand chord 0.52 m sets the elbow
at 92-110 deg, the hands ride the hip's front (0.93-1.01 m) and the upper arm's
own angle moves 4 deg. `runstep`'s strike band 0.10-0.22 now prints 0.016..0.251:
the near/far `plantBias` is not the drawn hips' full spread. The knee's 33 deg
step at the contact is the swing's fold and the stance's push-off, both real
motion at 2400 deg/s.

## W.179 — the classifier, the seven faults, the high knee

**The tool.** `tools/w178glitch.ts`'s `analyze` was rebuilt: every drawn joint
and every drawn angle is compared with the median of its OWN steps over
f-30..f+30 (f left out) and flagged only above 4x and 0.004 m / 6 deg. The
joint's position is read in the pelvis's frame. The bone-length, tip, slide,
seam, NaN and trunk-crossing checks stay. The count fell from 3684 (the W.178
absolute limits; 1023 real-motion lines among them) to 1795: 1156 bone length,
248 joint pops, 204 angle pops, 142 tip, 41 slides, 2 seam speed, 1 limb, 1
seam position. The tool now also prints the tip's distance to its plant point
over the last 40 run frames, and `tools/w179still.ts` renders
`stills/w179-run.png` (the new stride) and `stills/w179-glitch.png` (the plant's
hand-over and the carry's tip).

**The fixes.**
1. The far arm's hand-over walk no longer snaps: `gripElbow`'s pole branch used
   to return the plant's own solution at `phaseTime >= ARM_HANDOVER`, jumping up
   to 0.28 m. It now walks at ARM_STEP until it arrives; the shoulderF's
   interior angle at pole t 4.98 fell from 106.8 -> 56.3 deg (x22.1) to no line.
2. The tip's path is continuous into the box: 6.880 m at t 4.12 -> 0.082 m at
   t 4.77, steps -0.069..-0.318 m, no step. The old "-4.225 m short" print was
   the HIP's x against the box, not the tip's.
3. The slide counter now needs the hand on the shaft: 55 -> 41.
4. The run's high knee: SWING_THIGH's peak 84 -> 104 deg, the knee 0.70 -> 1.03 m,
   the thigh's sweep 136 deg.

**What was checked.** `w178run`: 13 of 15 gates ok — 1a 95.5/103.1/108.3/90.4,
1b 0.160/0.156/0.155/0.159, 1d 1.03 m/136 deg ..., 2b 0.222/0.222/0.220/0.219,
3a 0.075/0.079/0.079/0.075, 3b 0, 4a 0.045/0.045/0.045/0.068, 4b 0.50,
6a 7.9-8.0, 6b 0, 7a 3.95 -> 3.81 -> 3.82, 7b 0.94 -> 2.02. FAIL 1c (0.075
0.138 0.027 0.053 — the plateau) and 5b (the last stride's hand 1.89, the rise
into the carry that 7b requires). `runpose`, `legcheck`, `simcheck`,
`carrypair` (the catch's six unchanged), `carryshape` PASS; `runcheck` 2 (the
pole 1.1 cm from the thigh), `motioncheck` 5, `gripcheck` 4, `seamwalk` 2,
`airarmcheck` 2, `headcheck` 3, `landelbow` 54 — the same named reds.
`npx tsc --noEmit` clean; `npm run build:site` ->
`dist/assets/index-BZTURWqw.js`, 182221 B, sha256 cdfc33c2f25c08e.

**What is not fixed (named with its number).** The plant's hipN 115 -> 162 deg
at f290 (own 6.1, x7.8) and 178 -> 134 at f288 (x6.4): the takeoff leg's fold
and unfold in 33 ms, not yet smoothed. The pole's elbowF 97 -> 70 at f331
(own 1.5, x18): the far arm's let-go fold. The air->land pelvis 0.089 m seam;
the air's far forearm +0.058 m at 5.98; the run's swing foot 0.31 m/frame (its
own median is 0.06-0.09, so it is the foot's real flight, not a snap).

**W.179b (the audit's fixes).** The joint's median now uses the joint's ABSOLUTE step, the owner's literal rule (the body-relative step gave the torso joints zero medians and fake x4425 ratios): the joint pops fell 248 -> 51 and the total 1795 -> 1598. The print now lists the pops worst-first by ratio, then the kept checks separately, with every ratio real (the tip and bone lines carried a hard-coded x0). The tip's median comes from one step series (was O(n^2)). `w178run` no longer prints the hip's x as "the tip". `runcheck` is 6, not 2 (corrected above). The phone numbers stand: 1156 bone, 204 angle, 142 tip, 51 joint, 41 slides, 2 seam speed, 1 limb, 1 seam position.

## W.180 — the rigid bones

**What changed.** `src/rig.ts` ends with a rigid pass: the torso's joints
(chest-neck, neck-head, chest-shoulder, pelvis-hip) are placed from their parents
at the rest lengths they hold in the run (0.169, 0.232, 0.169, 0.083), the feet
at 0.21, and the knees are the exact two-bone solves (0.460 / 0.440) for the
drawn hip and ankle. `tools/w178glitch.ts` now prints the per-bone stretch table
and the tip's distance to its plant point.

**The count.** The bone-length stretches fell **1156 -> 402** frames over 1 mm:
elbowN-handN 119 (worst 0.0349 at f366), shoulderN-elbowN 95 (0.0247 at f389),
shoulderF-elbowF 83 (0.0863 at f332), elbowF-handF 68 (0.0641 at f363), kneeN-
ankleN 19 (0.0119), kneeF-ankleF 18 (0.0248). The torso and the thigh are now
exact on every frame. The whole glitch count 1598 -> 781.

**What it cost.** 1a's fourth stride is 89.1 deg (was 90.4): the exact knee solve
moved the drawn knee. `motioncheck` draws a 33 cm kneeF step at the air seam
#1783 (W.100b's kneeFold walk and the rigid solve disagree). Both are named, open.

**Tried and reverted.** Solving the arms through the same exact IK flipped an arm
across the trunk for a frame (146 limb-through-torso lines, 1 before) and stepped
the land's far elbow 39 cm; the arms keep their own `pin`/`capElbowTurn` solvers.
Excluding the air from the leg solve raised the count 402 -> 514 without fixing
#1783.

**The five faults (W.179's list).** f288/f290's hip 44.7/47.0 deg: still open
(now 178->146 at f459, 31.9 deg, x24.3 at the land). The lower hand's slides 41:
still open. The air->land seam 0.089 m: still open. The air's far forearm 0.0647:
still open (elbowF-handF 68 frames). The ankle/toe pops 51: still open.

**Checked.** `runpose`, `legcheck`, `simcheck`, `carrypair` (the catch's six
unchanged), `carryshape` PASS; `runcheck` 1 problem x3 plantQ (the pole 1.1 cm
from the thigh), `motioncheck` 5, `gripcheck` 4, `seamwalk` 2, `airarmcheck` 2,
`headcheck` 3, `landelbow` 54. `stills/w180-run.png` and
`stills/w180-glitch.png` rendered.

## W.180b — the audit's fix: the elbows solve after the torso

The audit's top gap: the arms were 365 of the 402 stretches because `buildRig`
solved the elbows from the pre-projection shoulders. The elbows now solve in the
same rigid pass, AFTER the torso's projection, and with the bend's sign fixed:
the stretch count fell **402 -> 108** — elbowN-handN 40 (worst 0.0305 at f393),
elbowF-handF 31 (0.0188 at f402), kneeN-ankleN 19, kneeF-ankleF 18. The 146
limb-through-torso lines did not return (1), and the land's 39 cm elbow step is
gone from motioncheck (the air's kneeF 33 cm remains). The whole glitch count is
**537**. The pass moved the catch's far chord 0.577 -> 0.607 and its far elbow
136.9 -> 156.3 deg: reported in `state/now.md` as the owner's rule-3 conflict, not
chosen. `tools/w180probe.ts` is scratch and should be deleted.
