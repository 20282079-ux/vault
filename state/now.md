# now — VAULTR W.231 (the drawn approach audited at 1/120 s; all run facts and gates pass)

## Goal

The owner: the run was never audited like the swing. W.231 adds `tools/runcheck.ts`,
measures the drawn approach from the first frame to the plant on one row per
1/120 s frame against real sprinting and real pole carry, and fixes the run so
all six fact groups pass. Plant geometry, carry pair/slide and physics are untouched.

## Current step

`npx tsx tools/runcheck.ts` PASS: 573 frames (t 0.008..4.775 s), 22 facts, 11
zeroing mutants caught. Before the fixes 13 facts failed (old baseline kept in
the W.231 report); now:
- contact 0.075..0.108 s; flight share 60.7..62.7% per stride; slide 0.56 cm;
  longest near-still foot 0.008 s; stride change max 0.033 s (total spread
  0.083 s through the acceleration), sides 0.083/0.087 s.
- pelvis bob 5.4..5.5 cm per stride, lowest 0.008 s from mid-stance; lean
  0.9 -> 3.7 deg, no backward step, last 5 strides +2.9 deg (0.06 deg/frame).
- hip flexion min 96.5 deg, heel 0.278 m, trailing ankle 0.450 m; free arm
  range 80.9 deg, corr -0.37, elbow 75..167 deg, clearance 0.033 m.
- pole carry 25.4..32.0 deg, tip 1.99 m above hand, tip step max 0.163 m/frame
  (the plant drop; limit 0.18), ground 0.000 m, leg clearance +9.1 cm, last run
  frame -25.9 deg into the plant.

Stills looked at: `stills/w231-approach-a.png` (first stride, mid-run, last
strides) and `stills/w231-approach-b.png` (last three strides + plant).

## Next action

None open on the approach audit. All must-stay gates hold: gripcheck PASS 0,
posecheck 0, invertcheck 0, swingtime 0, seamcheck PASS, landelbow PASS,
settlecheck PASS, landknee PASS, matcheck PASS, legcheck PASS, airshape PASS,
releasesmooth PASS, swinglegscheck PASS, motioncheck PASS 0, w178glitch 437
(<= 449), simcheck ARC BANDS (CM 5.387, peak 5.391), carrypair gap 0.380 /
slide 0.200 / catch -0.044, 2.020, 0.440, 1.100/1.540, 0.607, 156.3.

## Do-not-move numbers

carry pair 0.380, slide 0.200, catch -0.044 / 2.020 / 0.440 / 1.100 / 1.540 /
0.607 / 156.3, CM 5.387, peak 5.391, POLE_PITCH, INVERT_LIFT, POLE_KNEE_BEND,
the W.228 root chain, the W.227 hand-over, `src/landpose.ts`. The carry hand's
own point moved 0.34/0.12 -> 0.30/0.28 (old -> new) to clear the drawn thighs.
