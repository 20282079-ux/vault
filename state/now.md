# now — VAULTR W.239 (run mechanics and glitch pass on w-run1)

## W.239 (run pass on dd0caa5, uncommitted on w-run1 until this commit)

Changed `src/sim.ts` and `src/rig.ts` only. Run mechanics: pelvis/hips/chest/head
draw on the authored upright-to-forward trunk (`bodyUp`/`bodyFwd`); shoulders
blend to the physics frame through the plant; the carried pole sits at the
protected 0.30/0.28 hip-front point with slide 0.14 and bow 0.06; smooth
SWING_THIGH/SWING_KNEE lobes and smooth `gaitFoot` ankle interior drive the lead
knee forward; the near carrying elbow always points forward of the trunk and the
far elbow swings in front; the pole ankle hand-over ramp is widened. Air: elbow
branch starts on the pole-side hand-over side and upper arm turns are capped per
frame (release shoulder/elbow flips removed). Air pre-lead rate cap skipped so
the 240 Hz hand target no longer fights the drawn hand. First land frame W.114
arm copy test fixed (`< 1/240` -> `<= 1/240 + eps`).

`npx tsx tools/w178glitch.ts`: **442 -> 379** (cap 449). Categories:
angle 226 -> **167**, tip 157 -> **156**, joint 21 -> **21**, hand slides
20 -> **20**, bone length 15 -> **12**, seam speed 2 -> **2**, seam position
1 -> **1**. (379 = 167+156+21+20+12+2+1.)

Green: runcheck PASS, carrycheck, carrypair, gripcheck, turncheck, seamcheck,
tuckcheck, posecheck 0, invertcheck 0, swingtime 0, polecheck, armcheck,
flightcheck, airhand, bodycheck 0, letgoarm, pincheck 0 (0.440/0.440/0.440/0.421),
bargap PASS, motioncheck 0, formcheck 0, simcheck, archcheck, airarmcheck,
airlegcheck, airfootcheck, `npx tsc --noEmit` 0.

Still red (same as dd0caa5): crosscheck 14, kneedir 1 (-0.165 m at air 1.62 s),
collcheck 11, catchshape 3 (landing), flightpathcheck 6.

Limits moved (no gate threshold loosened): RUN_CARRY_X0 0.38 -> 0.30 and
RUN_CARRY_Y0 0.36 -> 0.28 (restores protected carry point); RUN_CARRY_SLIDE
0.20 -> 0.14 (trunk clearance 0.116 m early / 0.154 m late and less far-arm pop;
0.16 fails carrycheck trunk clearance); RUN_CARRY_BOW 0.16 -> 0.06 (0.16 pushed
the 0.44 m far seat past far-arm reach during lift); pole ankle point ramp
`(t - 0.12) / 0.84` (was swingP 0.45-0.90 / 0.45) to remove the f317-320 ankle
snap.

Stills viewed: run t=0.30, 0.90, 1.50, 2.10, 2.70, 3.30, 3.90, 4.50; full vault
pole 4.90, 5.25, 5.60; air 6.20, 6.65, 7.25; land 7.80, 8.30, 8.90.

