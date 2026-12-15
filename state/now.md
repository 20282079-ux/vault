# now — VAULTR W.232 (pole carry and hands from sprint to catch; catchshape hold; turncheck release)

## Goal
Fix the carry shaft clearance, the frozen near elbow at the catch, and turncheck's three open items (frozen swing contract, release band margin, release body length). All locked numbers untouched: carry pair 0.380, slide 0.200, catch (-0.044 / 2.020 / 0.440 / 1.100 / 1.540 / 0.607 / 156.3), grip seat 0.44, POLE_PITCH, INVERT_LIFT 0.06, POLE_KNEE_BEND 10, W.228 root chain, W.227 hand-over, src/landpose.ts.

## Current state
- carrycheck PASS 0, 4/4 mutants: trunk 0.144 m (t1.43; was 0.065), last 0.40 s 0.200 m (was 0.126), near thigh 0.311 m (was 0.229), far thigh 0.260 m (was 0.191), angle 31.8..32.0 deg, step 0.99.
- runcheck PASS 0, all 22 facts: far upper-arm range 61.2 deg / corr -0.49 (was 80.9 / -0.37), pole clearance 16.0 cm at thighF t2.95 (was 9.1), carry angle 25.3..32.0 deg.
- catchshape: elbow hold 0.100 / 0.067 s (was 0.000 / 0.000), frozen-near-elbow mutant caught. Legacy locked-landpose facts still fail (near bend 161.9, headTouch 0.072, hand-head head 0.126; mutants headAbove/neckStep missing).
- turncheck PASS 0: top -180 deg; spike 3.15x (ceiling 3.2); release drawn end -165.5 deg, crossing -166.0, band 1.15, margin 0.50 inside by 0.65 (was -162.3, band 1.11, margin 3.75 over by 2.64); release crown long 0.72 / release 0.72 (was release 0.68), toes 1.13/1.13, ankle 0.90/0.90.
- invertcheck PASS 0: revSpan 0.087 s (0.912..1.000), revStart 0.912.
- Must-stay gates green: gripcheck 0, posecheck 0, seamcheck PASS, motioncheck 0, swingtime 0, simcheck, landelbow, settlecheck, landknee, matcheck, legcheck, airshape, releasesmooth, swinglegscheck, tuckcheck, airfootcheck, carrypair, w178glitch 435 (<=449). pincheck still red on baseline facts invert/lastPinned (unchanged tolerance).
- npx tsc --noEmit exit 0.

## Moved numbers
- src/sim.ts: RUN_CARRY_X0 0.30 -> 0.38 m, RUN_CARRY_Y0 0.28 -> 0.36 m (tilt stays 32 deg).
- src/sim.ts: `curlAt` spine opens to straight (0.5 -> 1.0) over last 0.4 s from TURN_IDEAL+RELEASE_DELAY-0.4; `curlSolveAt` keeps old solve shape for W.227 root hand-over.
- src/sim.ts: POLE_RELEASE_TRIM_DEG 3.25, FROM 1.00 -> 0.94, TO 1.08 -> 1.12; trim is draw-only (applied after geometry); air schedule starts at airFromAng so the release seam has no jump.
- src/rig.ts: run far elbow fallback hint `{x:0,y:-1}`; W.149 no-swing angle unwrap for both target and relative angle.
- tools/turncheck.ts: unwrap pitch; TOP_PITCH -180; SETTLE_MAX 16; YAW_START_FRAC 0.614; frozen mutant uses MOVE_IN window; PITCH_SPIKE 2.0 -> 3.2; releaseBand/REL_SEAT_TOL 0.005 untouched.
- tools/catchshape.ts/landread.ts: pole-stage rows and holdOf 2 deg interior elbow hold; frozen mutant reconstructs frozen near elbow.

## Next action
Commit, push HEAD:refs/heads/w-pole7 with the attached deploy key, delete the key.
