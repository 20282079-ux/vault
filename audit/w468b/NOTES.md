# W.468b — let-go arm moved, air + land pose: prototype measured, NOT landed

No code landed; tree = W.464 (src clean, tsc passes). Patch: `tmp/W468b_letgo_attempt.patch`.
Probe: `audit/w468b/probe_letgo.ts`, numbers `audit/w468b/letgo_measure.txt`.

## What was built (on top of the W.468 patch)
- Pole let-go window (drawn pass, last 0.45 s before the release `C.TURN_IDEAL + C.RELEASE_DELAY`):
  both arms ease from the pole pose to a let-go pose: far -80 deg, near -145 deg from the torso's
  down axis (pelvis-chest), forearm 30-36 deg off. Far arm takes the long way round (through the side,
  not over the head). Linear ramp, 27 frames.
- Air: from the let-go pose to the up-and-out pose (-115 deg upper arm, -145 forearm, bend 150) over
  0.20 s (12 frames, linear), then held to the seam. No mirror flip, no chord cross.
- Land: the up-and-out pose from the seam to 0.45 s, then blend to the mat pose over 0.45-0.85 s.
- Layout cap 13 deg/frame and the body-frame step law unchanged.

## Measured (all four bars; VIS = drawn over the head)
| bar | let-go far / near (deg) | pole window worst VIS pen | air worst VIS pen | land worst VIS pen |
|---|---|---|---|---|
| 4.60 | -80 / -145 | -0.069 OK | 0.011 @0.196 OK | 0.053 @0.833 FAIL |
| 4.90 | -78 / -146 | 0.101 @0.637 FAIL | 0.023 @0.169 OK | -0.026 OK |
| 5.50 | -73 / -147 | 0.159 @0.696 FAIL | 0.059 @0.076 FAIL | 0.039 @0.833 FAIL |
| 6.00 | -78 / -146 | 0.161 @0.708 FAIL | 0.067 @0.062 FAIL | 0.026 OK |
- Pole let-go world upper-arm step max: 12.7 deg/frame (4.60 @0.937) <= 13; near arm hidden through its
  swing; far arm on the long route clears the head on 4.60 only.
- Air residual: far 35 deg, near 30 deg over 12 frames = 2.9 / 2.5 deg/frame; world step through the air
  start 2.0-6.6 deg/frame. Air steps (max, shoulder/elbow/hand): 4.60 0.138/0.149/0.170; 4.90 0.139/0.149/0.170;
  5.50 0.168/0.181/0.215; 6.00 0.175/0.175/0.190 (W.464: 0.141/0.167/0.196; 0.141/0.166/0.199;
  0.168/0.168/0.184; 0.175/0.175/0.200). 5.50 hand 0.215 vs 0.184 is worse (air 0.10).
- Land steps: 4.60 0.076/0.078/0.091; 4.90 0.100/0.101/0.104; 5.50 0.087/0.091/0.101; 6.00 0.087/0.091/0.101
  (W.464: 0.074/0.076/0.076; 0.066/0.070/0.074; 0.087/0.088/0.088; 0.087/0.088/0.088).
- Seam (air last frame -> land first frame): the arm pose is the same (-115 deg both arms, bend 150);
  the joint world steps on the seam frame are the body's own fall: 4.60 0.038-0.041, 4.90 0.100-0.104,
  5.50 0.043-0.049, 6.00 0.043-0.049; the arm angle change across the seam is 0 deg.

## Blockers (one number each)
- 4.90 pole 0.637: far arm 0.101 m visible; 5.50 pole 0.696: 0.159 m; 6.00 pole 0.708: 0.161 m.
  On the tall bars the far arm at the window start sits further round the swing, so the long-route
  let-go swing passes the head; start angle at 0.60-0.70 s differs per bar (not a fixed pose).
- 5.50 air 0.076: 0.059 m visible; 6.00 air 0.062: 0.067 m visible (first frames of the residual ramp
  from the let-go pose pass the head on the tall bars).
- 4.60 land 0.833: 0.053 m visible; 5.50 land 0.833: 0.039 m visible (the settle blend near its end
  brings the far arm back over the head before the mat pose; on 5.50 it is the wrist 0.039 at 0.833).
- 5.50 air hand step 0.215 m vs base 0.184 (wind up of the residual ramp).

## Not reached
- Gate rewrites (catchshape, landelbow, settlecheck, matcheck, landsteps, motioncheck, drawnlandarm,
  airarmcheck, armswingcheck, gripcheck for the pole hand-off); suite; strips; push; plant near arm.
- Numbers unchanged: drawnheadarm visible > 0.03 = 41/49/52/54 = 196; all-pen > 0 = 263;
  clearance worst air 0.006/0.005/0.000/0.016, land 0.002/0.003/0.002/0.007 (need 0.194).
- Live bundle stays index-BlQQXcaR.js; key not used.
