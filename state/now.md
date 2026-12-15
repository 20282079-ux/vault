# now — VAULTR W.178 (the run + the glitches)

## Goal

The owner: "the run is still bad and the athlete is glitching, do not stop working
until it looks exactly like mondo in every frame." This pass is the run and the
glitches only. Route D stays refused; C stays a named red (bent arm 4.37-4.59,
lowest 42.9 deg).

## Current step

The run's stride audit exists (`tools/w178run.ts`) and 12 of its 15 gates pass.
The whole-vault glitch check exists (`tools/w178glitch.ts`) and the worst-ten
strip is rendered (`stills/w178-glitch.png`). The run's leg mechanics were
rebuilt; the arms are the named plateau.

## Next action

Open `tools/w178glitch.ts` and work the worst ten: the pole's shoulderF 50.5 deg
(f298, t 4.98) and hipN 45.2/40.8 deg (f290/f288, t 4.85/4.82) are the plant's
hand-over; the run's knee 33-40 deg steps are the swing fold and the stance's
push-off. `runstep`'s strike band still prints 0.016..0.251 m ahead (the gate
wants 0.10-0.22): the near/far `plantBias` needs the drawn hips' real spread.

## Do-not-move numbers

- carry pair 0.380 (`C.RUN_CARRY_GAP`), slide 0.200, grip point (0.34 / 0.12)
- shaft 32 deg, `GRIP_GAP` 0.44, the steady carry bands
- the catch's six: -0.045, 2.020, 0.440, 0.577, 136.9 deg, 1.100 / 1.540
- the crossing: CM 5.386 = 4.900 + 0.486, peak 5.392

## Named reds (accepted, not to fix)

- the carry's near-elbow fold 42.9 deg for 0.22 s
- gripcheck's 5.3 mm/frame carry jump
- headcheck: 3 gates (hand-head 0.218, torso 0.085, shoulder 0.041)
- landelbow 54 (the owner's W.119f/W.120 elbows-up pose contradicts the gate)
- airarmcheck 2 (4 chord crossings near-straight; the 5-150 range gate is stale
  against W.173's "a straight arm at the release is real")

## Run gates (w178run, the last four contacts)

ok 1a knee 90-110 at the crossover (95.6 103.2 108.4 90.5)
ok 1b the shin hangs (drop 0.144 0.147 0.149 0.138)
FAIL 1c touchdown <= 0.12 ahead (0.075 0.138 0.027 0.053) — the far-side 0.138
ok 2a no backward thigh rotation (-31.4->-22.2 ...)
ok 2b heel 0.18-0.30 (0.209 0.209 0.207 0.206)
ok 3a contact 0.07-0.11 s (0.075 0.079 0.079 0.075)
ok 3b the planted foot slides <= 0.01 (0.0000)
ok 4a hip 0.04-0.09 peak to peak (0.045 0.045 0.045 0.068)
ok 4b the hip highest at mid-stance (0.50 0.50 0.50 0.50)
FAIL 5a elbow 80-100 (92-110)
FAIL 5b hands hip..chin (0.93-1.01)
FAIL 5c arm swing 25-40 (4 deg) — the two-hand carry locks the arms
ok 6a lean 3-8 (7.9 8.0 8.0 7.6)
ok 6b the head bobs <= 3 (0.0)
ok 7a the last two strides shorten (3.95 -> 3.81 -> 3.82)
ok 7b the hands rise into the carry (0.94 -> 2.02 m)

## Commands

`cd w120 && npx tsx tools/w178run.ts`, `npx tsx tools/w178glitch.ts`,
`npx tsx tools/w178still.ts`, `npx tsc --noEmit`, `npm run build:site`.
