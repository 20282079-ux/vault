# W.466 — fourth path (far shoulder girdle offset): measured infeasible as specified, nothing landed

No code change. The tree is W.464 (source identical; the W.466 landpose block was reverted with `git checkout src/landpose.ts`).
Nothing pushed; live bundle stays `index-BlQQXcaR.js`. No new strips (no visual change).

## What was tried
A per-frame solver in `refineLand` (src/landpose.ts): lift the far shoulder `S` along the normal of its own
shoulder→hand chord by λ(t) (bisection on pen <= 0.020), rebuild `S` so |H−S| = chord exactly, recompute the
elbow from S with the branch's own (aE, hE), hand H unchanged (seat). `tsc` passed. In the drawn rig the block's
output is overwritten: the rigid-bone rest-length pass pins `chest -> shoulderF` to 0.169 m on every land row
(measured R = 0.169 for all four bars), and the drawn joints come back at the un-lifted shoulder.

## The numbers that stop it
1. **Shoulder circle radius = 0.169 m** (chest→shoulderF rest length). The user's "far shoulder circle" is this
   circle; the shoulder can rise at most ~0.17 m off the chest by rotating that bone.
2. **Solved λ is 2–3× the circle.** With the seat hand and the elbow rules, pen <= 0.03 needs the shoulder
   moved (0.03..0.05, +0.10..+0.19) m, and d >= 0.194 needs (0.05..0.06, +0.20..+0.40) m (q553/q554).
   Per-frame λ along the chord normal: 0.35–0.50 m at bar 4.6 land 0.15–0.28 (q557/q559); at λ >= chord the
   parametrisation degenerates (S ≈ H + λ·n).
3. **On the circle itself the gated land frames are infeasible** (`shoulder_circle.txt`, q560: shoulder angle
   free on R = 0.169 about the chest, hand free on/above the pad, chord 0.48..0.615, side −1, elbow <= S.y,
   elbow >= pad+0.050, far hand forward >= 0.405, pen <= 0.030):
   - 4.60: land 0.250, 0.283, 0.600 → NONE; 0.15 ok at −15° (shoulder down), 0.20 needs 41° and hand (−0.11,−0.10).
   - 4.90: all sampled frames feasible only with the shoulder DOWN at −15°..−19° and hand (−0.05..−0.08, −0.04..−0.05); 0.35 needs 15° and hand (−0.17,−0.05).
   - 5.50: land 0.283, 0.600 → NONE; 0.25 needs 114° and hand (−0.35,−0.12).
   - 6.00: land 0.600 → NONE; 0.283 needs 111° and hand (−0.37,−0.12).
   So even a free shoulder-on-circle + free hand cannot hold the seat and pen <= 0.03 on all crossing frames;
   where it is feasible the hand leaves its seat by 0.10–0.37 m and/or the shoulder sinks below the chest.
4. **Air mirror elbow** clears the air (mirror pen −0.019/−0.019/−0.023/−0.030) but the land mirror sits above
   the shoulder with side +1 (breaks catchshape/landelbow) and has pen +0.025..+0.030 at land 0.317–0.35
   (4.60/4.90/5.50/6.00). The mirror switch is a chord-normal flip: between the air mirror and the land side
   the elbow has to cross the chord and the head; no ramp can hold both. Exact frames/rates before dropping
   anything: none needed, nothing was switched.

## Current pose (unchanged from W.464) — the answer numbers
- drawnheadarm: visible > 0.03 m = 41/49/52/54 = 196; all-pen > 0 = 263 (W.464 audit). Not changed.
- 3D clearance (worst per bar, far upper-arm axis to head centre, d = 0.164 − pen):
  air: 4.60 0.006 (f409), 4.90 0.005 (f413), 5.50 0.000 (f422), 6.00 0.016 (f429);
  land: 4.60 0.002 (f431), 4.90 0.003 (f436), 5.50 0.002 (f443), 6.00 0.007 (f448).
  All short of the 0.194 m need (short by 0.178–0.194 m).
- Max per-frame drawn step (readLand, 60 Hz rows; before = after, source unchanged) — `steps.txt`:
  - 4.60 air sh 0.141@1.662 el 0.167@0.436 ha 0.196@1.502 | land sh 0.074@0.050 el 0.076@0.067 ha 0.076@0.033
  - 4.90 air sh 0.141@1.689 el 0.166@0.436 ha 0.199@1.502 | land sh 0.066@0.050 el 0.070@0.033 ha 0.074@0.033
  - 5.50 air sh 0.168@1.809 el 0.168@1.809 ha 0.184@1.489 | land sh 0.087@0.067 el 0.088@0.033 ha 0.088@0.050
  - 6.00 air sh 0.175@1.876 el 0.175@1.876 ha 0.200@1.502 | land sh 0.087@0.067 el 0.088@0.033 ha 0.088@0.050
- Suites: not re-run (source bit-identical to W.464; last results stand: w178glitch 439/124/126/149/153,
  parked settlecheck far calf 0.09, matcheck upperarmf 1.7 cm at 0.13, posecheck 2; 8 pre-existing fails unchanged).
- Long-open `shoulderF` 7.0 deg at 0.32: unchanged (no code touched it). My probe of the chest→shoulderF turn
  gives max 0.90/1.36/2.11/2.11 deg at land 0.033 and 0.11 deg at 0.32; the land upper-arm angle step max is
  5.1 deg at 0.317 (4.90). I could not reproduce the exact 7.0 print in this pass.

## What would actually move the needle (not built)
The far hand path itself in land 0.09–0.30 (the hand arrives on the far side of the head instead of through
it), which is a hand-seat change, not a girdle offset; or a head/neck pose change. Both are outside the
"hand stays in its seat / head unchanged" rules of this turn.
