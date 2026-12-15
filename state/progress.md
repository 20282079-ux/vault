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
