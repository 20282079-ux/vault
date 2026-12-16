# now

Pass 3 on base 5f2c3b2, w-run1 worktree on 6bc199d.
`w178glitch` 264 (was 350): tip 153, angle 74, hand slides 20, joint pop 14,
seam position 3, bone length 0.
First line: the draw limiter saw 524 frames; this tool measured 524 - EQUAL.
Worst angle: f289 pole elbowN 92.9 -> 107.6 deg (14.70 deg).
Worst relative joint step: f263 run ankleN rel kneeN 0.168 m (pole 0.162 m,
air 0.036 m, land 0.036 m). hipN reversals >5 deg: 0; kneeF reversals >5 deg: 0.
Pole fold (5.50-5.75) now spans drawn frames 329-343 with largest angle step
13.3 deg; shoulder->hand chords run 0.61 -> 0.33 m through the release end.
Plant chest->shoulderF raw bone stays 0.169 m f274-281 (was 0.204 -> 0.179).
Pole tip worst relative-pelvis step 0.319 m f278 (unfixed).
Seams: run->pole offset .001 m; pole->air .000 m; air->land .000 m.
Green now: tsc 0, runcheck, armcheck, gripcheck, legcheck, posecheck 0,
tuckcheck, simcheck, matcheck, airlegcheck, airfootcheck, releasesmooth,
airshape, airarmcheck, landelbow, carrycheck, carrypair, letgoarm, invertcheck,
polecheck, flightcheck, airhand, pincheck, formcheck, archcheck, motioncheck 0.
FAIL/reds: seamcheck 1 position (f287 hand near .480) + 9 root-path steps
(PF late offset f340-347); turncheck 1 (hips dip 2 cm at air .992); swingtime 1
(hips pass top hand at 54% want >=55%); bodycheck 1 (neck past pole t0.81);
landsteps 4; crosscheck 14, kneedir 1, collcheck 11, catchshape 3,
flightpathcheck 6. Limits moved: none; added W.240 run governor allowances
(knee/hip up to 11 deg governor cap, reverse <=5 deg) and air interior cap 5 deg.
W.241 run torso slide keeps far shoulder reach with 0.169 m chest->shoulderF.
`stills/w197look.png` rendered and viewed (run 4.60/4.65, pole 5.50/5.60/5.70,
air 6.40, land 7.80). HipN/F reversals 0, kneeN/F reversals 0 (kneeF cap 5 deg).
