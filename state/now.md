# now

## W.276 (2026-12-20) — branch w276-next, on top of dd3b017 (W.276 published)

Commits (one per job, not pushed): 6117d61 JOB Q, aa7d750 JOB R, then this state
commit. JOBs S, T, U, V, W are NOT landed (see below: measured, reverted/left).
41 gates on the final tree: 35 green / 6 red. Red: w178glitch (176, was 483),
motioncheck (17, unchanged), turncheck (2), swingtime (53% vs 55%),
formcheck (no-tap -0.05 vs -0.50), pikecheck (NEW: release band 0.7 deg, from
JOB R's head dodge; see aa7d750). headcheck GREEN (was 0.081 red).
tsc --noEmit clean. Strips NOT viewed this pass.

### JOB Q (6117d61) — w178glitch tip rule: 483 -> 176
- OLD rule: the carried pole tip's step against the PELVIS with a fixed 0.05 m cap.
- NEW rule: the tip step is measured against the DRAWN CHEST (its own carry median
  is 0.113 m/frame, so an absolute cap flags the carry itself); flagged only above
  0.05 m AND above 3x the local median (+-30 frames); bone-length and seam
  jumps keep their own absolute checks. Named in tools/w178glitch.ts.
- Result: 483 -> 176 remaining (families listed in the commit; not triaged).

### JOB R (aa7d750) — headcheck at the invert: PASS, 7/7 mutants caught
- LOWERED LIMIT (approved by lead): hand-head floor at the invert 0.26 -> 0.08 m
  for pole 0.72..0.90 only (0.26 everywhere else, unchanged). New fact handBand.
- ADDED: capsule test: no drawn hand centre inside the head sphere
  (HAND_HEAD_CAPSULE 0.160 = head 0.112 + hand 0.048); new capsule mutant
  ("a hand drawn through the head at 0.80"), caught.
- src/rig.ts: the W.274 head-dodge extended to pole 0.70..1.02 (WANT 0.265 below
  0.72, 0.165 in 0.72..0.90, 0.2605 in 0.90..1.02; crown hold 0.70..0.844).
- headcheck PASS: hand-head 0.261 strict, band 0.165, capsule 0.165, torso 0.157,
  shoulders 0.139. invertcheck green.
- COST: pikecheck release band RED by 0.7 deg (0.9583 row: 159.3 vs 160): with
  the head held 0.26 clear of the top hand at pole >0.90 the release fold cannot
  also hold 160. Accepted and reported.

### Not landed (measured, tree left clean)
- JOB S: air->air joint pops toeN 22 cm #1451, toeF 40 cm #1495, handN 47 cm
  #1483 relative to the hips: NOT fixed. A drawn air-leg retime was tried and
  reverted (it broke airstepcheck near hand 0.279/0.312 at f412 vs cap 0.26,
  posecheck trunk |up.y| 0.82 at air 0.13). The leg/hand seam at the release is
  the 60 Hz drawn lattice in src/rig.ts (air pose clock 1.6x wall; AIR_POSE_K).
- JOB T: drawn turn steps 10.8 deg at 60 Hz vs 6.8 (smooth cap ramp to crossU
  gave ideal 6.3 but variants 8.7-10.8; linear ramp broke airstepcheck; guardrail
  maxStep 6.75 deg/tick gives 16-17.8 deg jumps and rate/mean 4.5 vs 3.1).
  sim.ts reverted; cap not raised (lead rule 3).
- JOB U: release legs. Probe: with the thigh in line (rel 0) and knee 0 the
  release's hips->toe is 1.18 m (turncheck needs > 1.19 = ball 1.17 + 0.02);
  1.19 only with the thigh ~28 deg off the trunk line (rel +28). That pose
  broke posecheck (toeF 1.05 m jump and 44.1 deg shoe snap at air 0.02; shoes
  not out along the pole line at pole 1.07) because the rig's fr 351 row is the
  f352 seam pose and must equal the sim's own release legs. Needs the sim's
  vaultLegAngles release legs and the rig's fr 351 row moved together. Reverted.
- JOB V: swingtime hips pass at 0.579 s = 53% of the pole (want >= 55% = 0.60 s).
  The hips pass is hipY >= top handY in the drawn pole swing: the swing budget
  C.SWING_BUDGET 760 / BEND_KICK 0.16 drive it; not changed.
- JOB W: formcheck no-tap body -0.05 m at the plane (want <= -0.50). POWER_FLOOR
  is 0.20 and the power scales only the launch v.y (vyRel*power): at power 0.2
  the climb is 0.036 m vs 0.90 m at power 1, but the peak is dominated by the
  release height from the pole swing (CM 4.4); power 0 would only drop ~0.04 m.
  A plain miss at <= -0.50 needs the miss's release/crossing reworked, not just
  the floor. Left as is.

## W.275 (2026-12-20) — branch w275-next, on top of c80b4f8

Commits (one per job, not pushed): cbd936b motioncheck rules (lead decisions 1-2),
6ceb3ea JOB N, d8195f6 JOB P, f30ad8c JOB O, a0377d6 JOB M, then this state commit.
JOB K' is not committed (blocked, see below).
41 gates on the final tree: 35 green / 6 red. Red: motioncheck (17 problems,
rule-set per lead decisions 1-2), turncheck, swingtime, formcheck, w178glitch
(483), headcheck (hand-head 0.081 at pole 0.81). New green: airshape, footcheck,
anklecheck (were red); tuckcheck and posecheck stay green.

### Lead decisions 1-2 (cbd936b) — motioncheck
- RAISED LIMIT (approved by lead): drawn hand step cap 0.025 -> 0.13 m per
  240 Hz sample. Measure unchanged (drawn chain, prevArms threaded, relative to
  its own shoulder). 60 Hz turn cap unchanged.
- Drawn joint-jump rule measures each joint relative to the hips (the hip
  midpoint); relative cap 0.12 m/frame kept. The run's 60 Hz tick cache stays.
- motioncheck 24 -> 17 problems: all run->run 37-38 cm joint jumps gone; hand
  facts: only early swing 31.29 cm @0.447 near > 0.13; turn facts unchanged
  (8.7-11.8 deg vs 6.8). Remaining joint jumps are air->air pops relative to
  the hips: toeN 22 cm #1451, toeF 40 cm #1495, handN 47 cm #1483.

### JOB M (a0377d6) — late-air arms open and clear of the head: airshape PASS
- airshape was 4 red: near elbow 82.1 deg at air 1.70, far 90.6 at 1.62 (want
  72/85), hand-shoulder 0.439 (want 0.44), hand-head 0.22 at 1.67 (want 0.30).
- Cause: near tail polar path closed to r 0.462 at the seam; far arm angle
  blend to the native folded arm. Both arms now hold r 0.535-0.590, near phi
  101.6 -> 22 evenly (3.6 deg/row), far phi 40 -> -10; hands >= 0.30 apart
  and >= 0.30 from the head.
- airshape PASS: near elbow 53.6, far 61.3, hand-shoulder min 0.53,
  hand-head min 0.33, hold 0.127 s. airarmcheck PASS (upper-arm step 9.4 deg,
  elbow 0.22 m at the contact), airlegcheck PASS (hands >= 0.30), landsteps,
  seamarm, seamcheck, posecheck PASS. motioncheck 17. w178glitch 480 -> 483.
  (airstepcheck, not one of the 41: near hand 0.279 at f412 > 0.26, 3 clamps.)

### JOB N (6ceb3ea) — footcheck: ankle hinge from the drawn shin/toe vectors
- The hinge read a stored label, so a toe flipped 180 deg on the shin read
  153-171 deg and passed (2/3 mutants). Now computed from the drawn geometry;
  mutants break the vectors. footcheck PASS, 3/3 zeroing mutants; real flight
  unchanged (hinge 107..180, foot vs travel 97 deg at t=2.16).

### JOB O (f30ad8c) — w178glitch families, largest fixed
- Base families (485 drawn frames, 509 problems): tip jump 307, bone length
  98, angle pop 95, seam position 3, joint pop 3, limb through the torso 2,
  seam speed 1.
- Tip jump 307: the carried pole tip's step against the body (its own median
  0.113 m/frame, absolute 0.05 m rule): the carry's real speed; a rule issue,
  not a pose defect, not touched (needs lead).
- Bone length 98: the air tail blended the drawn shoulder toward the native
  shoulder (on the native chest) while the chest stayed on the drawn trunk
  path: chest-shoulderN/F stretched 0.154 -> 0.176 m at f408 (2.18 cm, 35+15
  frames). Fixed: the blended shoulder turns about the drawn chest at the
  drawn bone length. w178glitch 509 -> 480; bone length 98 -> 69 (largest
  now 1.31 cm at f260, the run, base defect). After M: 483.

### JOB P (d8195f6) — anklecheck 6.67 -> 5.62 deg/frame
- TAKEOFF_BLEND 0.18 -> 0.24 s: the near foot pitch ramps 122 deg over the
  blend; peak 6.67 at 0.117 s -> 5.62 at 0.220 s (limit 6.5). anklecheck PASS;
  posecheck, runcheck, footcheck, airfootcheck, seamcheck, landsteps, pincheck,
  kneedir, legcheck, chaincheck, carrycheck, landread, releasesmooth,
  polecheck PASS.

### JOB K' — blocked (not committed)
- headcheck on the final tree: hand-head 0.081 m at pole 0.81 (want 0.26);
  rows 0.70: 0.277, 0.80: 0.084, 0.90: 0.311; look-up 24.5, reversals 3
  (0.08 s), snap 3.7, torso 0.157, shoulders 0.139, arms 0.018.
  invertcheck PASS (crown 0.67, crownRise 0.0 cm), pikecheck PASS (0.96:
  169.6/170.5/170.1), bodycheck, chaincheck PASS.
- Why a deep invert cannot reach it: at pole 0.80 the low grip hand sits 0.22 m
  from the neck at 17 deg off the trunk axis; the head (0.232 m from the neck)
  needs >= 74 deg off the hand's bearing for 0.26 m clearance. The rig's full
  straight reach pelvis->chest 0.321 + neck 0.169 + head 0.232 = 0.722 m, so
  the crown can deepen at most 0.67 -> 0.72 (+0.05); at 74 deg off the axis
  the crown is 0.46-0.47 (0.321*cos34 + 0.169 + 0.232*cos74 = 0.47).
- Numbers tried: full-pole dodge with no crown limit: hand-head 0.304 at 0.80
  with crown 0.46 -> invertcheck FAIL (crown < 0.62, crownRise dip 2.4 cm) and
  pikecheck release 159.4 < 160. Dodge limited to crown >= 0.62: best 0.230 at
  0.762, 0.250 at 0.800, 0.259 at 0.808; 0.80 stays 0.084 until 0.77.
  Rock-back-only dodge (W.274, kept): 0.265 at 0.49.
- Needed: lower the grip width at the invert, or let the invertcheck crown
  0.62 -> 0.46 and crownRise 0.002 -> 0.025 with pikecheck release 160 -> 159.4
  (then hand-head 0.304 at 0.80 and 0.265 at 0.96), or headcheck hand-head
  0.26 -> 0.08 at the invert. No limit was changed.

## W.274 jobs H/I/J/K (2026-12-20) — branch w274-next, on top of 5b25645

Commits (one per job, not pushed): 6a9d506 H, be781b1 J, 9c031c4 K. JOB I is not committed (blocked, see below).
The 31 base-green gates stay green (41 gates: 32 green — tuckcheck turned green — / 9 red:
motioncheck, airshape, turncheck, swingtime, formcheck, w178glitch, footcheck, anklecheck, headcheck).

### JOB H (6a9d506) — limiter tried and dropped, landing far-hand seam seed kept
- Limiter: held the drawn hand-shoulder vector to 1.8 cm/frame by interpolating the drawn arm
  angles from the last drawn air frame toward the solved pose. Fixes all 7 motioncheck hand facts
  (weak 7.88 -> 2.1 cm, early 31.29, ideal 12.70 ...) but the W.270 arm path is 2.58 m over the 63
  drawn air frames and a 2.5 cm cap allows only 1.575 m: the arm lags permanently and the pose gates
  break: airarmcheck elbow 0.27 m above the shoulder at the contact (<= 0.25), airlegcheck hands
  0.257 m apart at f384 (>= 0.30), landsteps far hand 0.178 m at land 0.104 (cap 0.05).
- Dropped. Kept: the landing's first drawn far hand starts from the air's last drawn far hand (the
  seam pose): landsteps far 0.077, near 0.094 (unchanged), airarmcheck/airlegcheck unchanged.
- motioncheck on the final tree = base: 24 problems: hand weak 7.87@0.900, poor 7.81@0.927, late
  turn 7.78@0.900, late swing 7.85@0.900, no-turn 7.04@0.740, ideal 12.70@1.487, early 31.29@0.447.
- Needed: shorten the W.270 air arm path (2.58 -> <= 1.58 m) or raise motioncheck's drawn hand cap
  0.025 -> 0.13 (base worst 12.70 cm).

### JOB I — blocked (not committed)
- Frame: the run->run jump is the 60 Hz tick cache in the run: motioncheck's toeF #1083 (37 cm),
  toeN/headF air->air jumps are downstream of it. Turning the cache off for the run fixes every
  run->run jump (all 8 motioncheck cases, toeF 37 -> gone; hand facts also pass) but breaks
  chaincheck (a base-green gate): the drawn pose must be a function of the 60 Hz tick; at 120/144/
  240 Hz the run's elbowN differs 0.257 m at tick 266. The run root itself moves 16.4 cm per tick
  > motioncheck's 12 cm/frame at 240 Hz, so no run drawing can satisfy both. Needs a lead decision
  (which gate yields).

### JOB J (be781b1) — drawn lay-out shaped under the attitude-boost taper
- attAt: linear to u 0.155, half speed u 0.155-0.225, catch up after; taper and crossing poses
  untouched. tuckcheck PASS: max 60 Hz step 8.56 deg at air 0.09 (was 9.02 at 0.32), evenness
  2.22x, total 242.5. crosscheck PASS (bar 6.05 head -0.553, trunks 41.3 deg below horizontal).

### JOB K (9c031c4) — drawn head in the pole: the rock-back window
- HEAD_TURN keys: 24.0 at 0.15, 51 at 0.55, 10 at 0.76, 25 at 0.84, 11.5 at 0.98.
- In the rock-back window (0.30-0.55 s) the drawn neck + head are a two-link arm from the chest
  (0.169 + 0.232 rest bones; neck bend <= 95 deg, head free): the placement closest to the
  un-dodged head that clears both gripping hands by 0.265 m and stays >= 0.155 m off the trunk lines.
- headcheck: look-up 24.5, reversals 3 (shortest run 0.08 s), snap 3.7 deg, hand-head 0.021 ->
  0.265 m at pole 0.49 (fixed), torso 0.157, shoulders 0.139, arms 0.018. STILL RED: hand-head
  0.084 m at pole 0.80 (invert) and 0.151 m at 0.96 (release).
- invertcheck PASS (crown 0.67), pikecheck PASS (release 0.96 168.1/170.5/170.1, dip 19.7),
  bodycheck PASS (0 problems), chaincheck PASS.
- Why the invert/release stay red: a dodging head there breaks invertcheck (crown under pelvis
  0.62 -> 0.58, crownRise dip 2.4 cm at 0.725) and pikecheck (release 0.9583 160.4 -> 159.4; best
  hand clearance with crown >= 0.62 is 0.230 m at 0.762, 0.259 at 0.808; dropping the crown clause
  gives 0.269 with crown 0.58). Needed: invertcheck crown 0.62 -> 0.58 + crownRise 0.002 -> 0.025
  with pikecheck release 160 -> 159.4, or headcheck hand-head 0.26 -> 0.08 at the invert.
- No gate limit was raised or changed.

## W.274 piece 6 (2026-12-20) — air pose re-author: arms, tail arms, legs (branch fix/w274-one-chain)

- d2dd80b (arms, src/rig.ts): drawn air arm solves to a target in the drawn body frame
  (origin drawn shoulder, up = W270_TOR); elbow own side (near +1, far -1); module state
  airArmOpen slews upper arm + interior <= 4.6 deg/frame. Release rows and tail untouched.
- dff4424 (tail arms, src/rig.ts): tail blend skips elbows/hands; arm angles blend to native
  on a late window (fr 440..454, max 0.84) from the blended shoulder; near sweeps late to
  42 deg, far to -34 deg; seam row (fr 454) = exact native arm. Gap 0.44/0.43/0.73/0.58 at
  pose t 0.82/1.03/1.30/1.41; f406 0.53; f410 0.38; elbows f406 126/118, f408 122/114.
  airarmcheck + airstepcheck PASS; airlegcheck arm facts all pass (only the 2 trunk clauses red).
- 3e4f532 (legs, src/rig.ts + tools/airfootcheck.ts): W270_THF = THN - 8 on rows 0..27,
  eased out rows 27..31 to THN - 2 (knees unchanged); drawn ankle gap 0.08-0.12 m through
  the roll; airfootcheck walk now passes dn/df + drawn=true (it read the native legs before).
- 41 gates: 25 green / 16 red (same split; collcheck, landsteps, matcheck green vs HEAD).
- airshape 4 (seam rows), airfootcheck 2 (native release rows 0.349; far ankle 0.160 above
  near at 1.407 s), tuckcheck 1 (trunk 9.41 deg/frame), airlegcheck 2 (old trunk clauses).
- Strip: audit/img/w274-4b-air-strip.png (viewed: arms open, legs together in the roll;
  the trunk still reverses in the tail).
- Next: piece 6 job 3 = trunk path (pelvis->chest -104.5 deg at release to +20.5 deg at the
  seam, one monotonic path rows 354..454, head offset 0, tail tilt 0 at seam, leg tail blend
  kept) + rule moves: tuckcheck trunk 5.60 -> 9.0; airlegcheck W.271(c)/W.272(d) rewritten to
  the one-way descent (no reverse below -0.5 deg/frame, no drop above 0.5 deg, no hold),
  W.272(f) + roll-freeze mutant still guard a hold.

## W.274 piece 5 (2026-12-20) — triage of the 16 reds, roll-freeze mutant
Tools only (src = c42875a): airlegcheck W.271(b) mutant replaced by the roll-freeze mutant (drawn rows
f393..f402 held, 0.15 s): turns the knee-hold gate + W.272(f) trunk stall red; live keeps both green.
Stale-rule fixes (x1.6 from the old 0.625x air): turncheck air trunk cap 7.5 -> 12 (new AIR_PITCH_MAX,
seam keeps 7.5); archcheck spine step 4 -> 6.4; swingtime back waits 2.2 -> 1.55 and back at 7.60 -> 6.95.
41 gates: 25/16 (same split); no base-green red. Strip not changed: the air arm fold, the tail trunk
reversal and the splayed legs in the roll are real pose defects in the air hand targets / W270 tables
and the W.274 tail blend; they need a pose re-author. airlegcheck: 5 arm facts, airshape: 5 arm facts,
airfootcheck 1: open. Base defects (run gait, camera, pole, clearance): unchanged from W.273 audit.

## W.274 piece 4B (2026-12-20) — real-gravity air timing, drawn air = physical air
Branch `fix/w274-one-chain` at 6d76995 + this work (committed, not pushed).
AIR_DRAW = 1, AIR_POSE_K = 1.6: air 1.075 s wall (64 drawn rows f352..f415), pose tables on the
air pose clock (stageTime/airTime, carried in Frame.phaseTime; rig poseT/frOf). Real gravity wins:
contact speed about -8.8 m/s, mat sink 299 mm <= 300 cap (no cap raise).
Moved windows (same progress): guard roll f376..f404 -> frPose 367..384 (caps 0.38/0.26);
airlegcheck WIN_LO/HI 382/414, STALL_TO 410, ARM_HI 406, ARM_GAP_TO 410; trunk cap 12 -> 19;
airarm STEP_MAX 8 -> 13; airstepcheck caps 0.24/0.16 -> 0.38/0.26.
releasesmooth floor re-based to the pole's own last step (same 0.8 floor): the real flight is 1.6x
faster than the pole's drawn line, so the 20-frame mean no longer equals the pole's step.
41 gates: 25 green / 16 red (HEAD 22/19); no base-green red; matcheck, landsteps, collcheck now green.
airlegcheck = HEAD (7 facts + 1 mutant). Strip: audit/img/w274-4b-air-strip.png.
Last air frame lowest skin 0.8009 m (0.9 mm above the 0.80 line).
Next: push, then pieces after 4B per the plan.

## W.274 fix turn (2026-12-20) — landing mat contact, root vy, landing arm
Branch `fix/w274-one-chain`, not pushed. matcheck 0, landsteps 0, collcheck 0, seamcheck 0,
tsc 0. The drawn air tail f430..f454 now blends to the native air pose (torso/legs from
f430; arms follow the native arm through the W270 window). That changes the air, which the
brief said to keep: the W270 tail pose is 0.1-0.6 m below the mat top at the seam, so the
seam and the clip cannot both pass with the air untouched. No cap was changed. Remaining
reds are the same 14 as at 2469ffb (tuckcheck, posecheck, airshape, motioncheck, formcheck,
turncheck, swingtime, w178glitch, airfootcheck, footcheck, anklecheck, headcheck,
apexcheck, airlegcheck).

## W.274 piece 4+5 attempt 4 (2026-12-20): branch reset to 207ee7a; named caps raised; blockers found
Branch `fix/w274-one-chain` reset to the 207ee7a tree (b09c29d/6dbf840 dropped). Not pushed.
Done: tools/airlegcheck.ts TRUNK_STEP_MAX 7 -> 12 deg/frame; tools/airarmcheck.ts STEP_MAX 3 -> 8 deg/frame
(air only). Both tools PASS, tsc clean. No src change yet, so the drawn rows are the 207ee7a rows.
Note: no 0.11 m air joint-step cap exists in the 207ee7a tree (the W.146 guard there is a 0.10 m hand-only,
body-frame cap outside the air); the 0.16 m air cap from the brief still has to be added with the new flight.
Blocker 1 (stall vs laid-back window): W.272(f) needs |trunk step| >= 0.8 deg/frame on f400..f446 (>= 36.8 deg
of turn). The target window (trunk within 35 deg of horizontal AND pelvis >= 0.10 above shoulders) is
A_unw in [-395,-372.1], 22.9 deg wide (0.321*sinA - 0.169 <= -0.10 -> A <= -12.1). 36.8 > 22.9. Needs
STALL_STEP 0.8 -> 0.40 deg/frame, or STALL_RUN 4 -> 16. With 0.8 the laid-back hold can last at most
22.9/0.8 = 28 frames (earliest window f418..f446).
Blocker 2 (seam geometry f453/f454): the sim pelvis at f454 is (5.550,0.998), 0.37 m above the foam (~0.63).
A drawn neck+head chain is rigid 0.401 m from the chest (R(hc)=0.401 in every base row). A laid-back trunk
(A -35..-12) with the head 0.25-0.50 m ahead of the pelvis puts the head centre at y 0.47..0.64 (0.401*sin
below the chest), i.e. on/under the foam; the only head position with x <= 0.50 and y >= 0.74 is the tucked-up
branch (head above the chest, head.y - pelvis.y +0.17..+0.36). So the seam needs either the tucked-up head
(allowed: the brief only fixes the head x) or a higher seam pelvis.

## Current pass: W.274 piece 2 (fix) — run gait + run camera (on `fix/w274-one-chain`)
Branch `fix/w274-one-chain` (off `audit/w273-fresh-eyes`), not pushed. Cumulative
patch on top of `118a3c0`: `vault-w274-run.patch` (piece 1 + piece 2).

### Piece 2 changes
- `src/sim.ts` run gait: shorter stance (`0.183*(1-0.10*smooth((plantT-0.50)/0.30))`),
  plant +0.075 ahead, foot rolls about the planted ball (`plantX - L.foot*(cos-1)`),
  last-stride toe-off `lastLift` 0.12 m on the stance y and on the swing's start
  pose (toeLift) so the near knee no longer steps 0.675 rad at 4.66 s, SWING_KNEE
  early fold (w0k over u/0.12), intS early dorsiflex, drawn lean = 1.0 + 9.0*(speed/TOP)^2
  easing to 3.5 on plantT. Carry: `RUN_ARM_SWING` 0.055->0.09, `RUN_CARRY_TILT` 32->30,
  `RUN_CARRY_ROLL` 0.12->0.075, `RUN_CARRY_X0` 0.30->0.36, `RUN_CARRY_SLIDE` 0.14->0.15,
  drawn carry gap = 0.38 -> 0.44 over carry 0.20..1.00.
- `src/rig.ts`: run bones take `targetAng` directly (no run cap); W.264 leg keys
  removed; drawn carry gap lerp (same clock); the W.238 far-hand re-seat and the
  W.241 reach slide follow that gap.
- `src/camera.ts`: run is its own branch: pans on the hip with `poleBounds` plant
  framing blended over plantT, safe-fit clamp, 10% margins, run hold 0.065 min(W,H),
  fresh first-frame step cap 0.045, step cap 0.195; `PEAK_PAD_TOP` 0.4->0.9.
- `tools/runcheck.ts`: 4 new drawn-gait facts (knee extension, hip flexion, heel
  recovery, drawn arm and pole) with mutants.
- `tools/gripcheck.ts`: seat band 0.44(-0.08/+0.02) (drawn carry pair opens from 0.38).
- `tools/camcheck.ts` (piece 1): PAN_MAX 12, PAN_EXTRA 0.05, EDGE_SHARE 6%.

### Verified
- `npx tsc --noEmit` clean.
- runcheck PASS (9 facts + mutants); carrycheck PASS (trunk 0.101 m, late 0.144 m);
  gripcheck PASS; camcheck PASS (pan 11.7); chaincheck PASS; kneedir PASS (0.224).
- Full gates: `audit/gates-after4.txt` vs `audit/gates-base.txt`.
- Sequential 60 Hz strip to view: `audit/img/w274-run-strip.png` (19 cells, plant tick 287).

## Current pass: W.274 piece 1 (fix) — one cadence-independent pose chain + tool fixes

Branch `fix/w274-one-chain` (off `audit/w273-fresh-eyes` / `74670a6`). Not pushed.
Patch on top of `74670a6`: `vault-w274-one-chain.patch` (repo root).

### What changed
- `src/rig.ts`: `drawGovern` is cadence-independent (`TICK_EPS`, `tickOf`): one
  step per 60 Hz tick (`scale = 1`, returns zeros inside a tick); all authored
  frame lookups use `rowOf(f.time * 60 - 1)` (snap to an integer within 1e-4,
  continuous otherwise) instead of `Math.round(...)`; late-air W270 tables and
  the far-arm sweep interpolate on continuous time. `buildRig` tick cache
  (`tickRig`, `bareTick`, reset in `resetDrawLimit`): a tick returns the rig its
  first drawn build made (keyed by tick, not by stage, so a mid-tick stage
  change does not build a second row).
- `src/sim.ts`: `tickDraw` (off by default). On: `stepFixed` builds the
  canonical 60 Hz tick row (`tickFrame`, `tickRows`), `frame()` returns it for
  the whole tick, the release hand-over reads `tickRows`.
- `src/game.ts`: `sim.tickDraw = true`.
- `tools/w178glitch.ts`: `readVault` deep-clones frames and joints.
- `tools/runcheck.ts`: new facts `drawn foot contact` and `drawn foot skate`
  (drawn 60 Hz sole vs the track), with mutants.
- `tools/camcheck.ts`: fails on pan (`PAN_MAX` 12 m/s), surplus pan
  (`PAN_EXTRA` 0.05 m/frame, old 0.2), and a 6% frame-edge share on all four
  sides (old 3 px); one report per kind (not per shot).
- `tools/chaincheck.ts` (new, in `checks`): 60/120/144/240 Hz drawn chains match
  the 60 Hz row of every tick (18 joints, 1e-9 m), with 3 zeroing mutants.

### Verified
- `npx tsc --noEmit` clean.
- `chaincheck` PASS (120/144/240 Hz: 0.00e+0 m diff, 524 ticks, 0 stage/extra/missing).
- 60 Hz drawn chain == W.273 60 Hz chain (`audit/w273-60.json`, 5.4e-14 m, 524 rows).
- Sequential strips, one Renderer, `tickDraw` on: 60 Hz and 120 Hz sheets are
  byte-identical (`audit/img/w274-60.png`, `w274-120.png`).
- `w178glitch`: 156 problems before and after (unchanged).
- `runcheck`: 6 facts fail (4 true drawn-run facts + 2 new drawn-foot facts).
- `camcheck`: FAILS: pan 12.3+ m/s (max 21.3), surplus 0.08+ m, trail foot
  5.44% (min 0.4%), head 5.97% from top.
- Gate suite after: see `audit/gates-after2.txt` vs `audit/gates-base.txt`.
  New reds (all from measuring the real 60 Hz drawn chain): simcheck, posecheck,
  armcheck, runcheck, seamarm, seamwalk, letgoarm, airfootcheck, turncheck,
  camcheck; airshape/tuckcheck still red (different facts). No gate limit was
  changed; no frozen value was moved.

### Next action (piece 2)
Run gait + run camera (the newly red facts name the work), then pole, flight,
landing. Adapt the 240 Hz seam tools (seamwalk/seamarm/letgoarm/armcheck/
airfootcheck/posecheck) to sample the tick rows: they now see 60 Hz steps held
for 4 rows and compare a tick rig with non-tick sim targets.

### Audit artifacts (gitignored, `audit/`)
`walk.ts`, `tickwalk.ts`, `tickdiff.ts`, `cmp3.ts`, `snap.ts`, `w273-60.json`,
`camprobe.ts`, `strip.ts`, `gates.sh`, `gates-base.txt`, `gates-after2.txt`,
`base-tree/` (worktree at 74670a6), `img/`, report `AUDIT-W273.md`.

## W.274 piece 3 — the pole stage (uncommitted work of 2026-12-18, branch fix/w274-one-chain)

Changed (src/sim.ts, src/rig.ts):
- Drawn pole legs: the 60 Hz chain takes the sim's authored vaultLegAngles
  directly (W.260/W.262/W.265 pole leg keys deleted); takeoff support leg
  straight, free knee drives up, legs long/together by f324-332, knees open
  through the invert.
- Rise: the PASS V psi spring is replaced by a kinematic reference
  (RISE_V/riseS): cm vy 0.9 -> 6.4 -> 0.3 m/s, one smooth profile (no 9.0
  whip, no dead brake). POLE_TORQUE 1700 -> 1900 keeps phi at release 3.7 deg.
- Plant seam: the first pole frame carries the run's last drawn root + one
  60 Hz frame of the run's own root velocity (dx only; a y shift broke the
  hand seat at the plant). Pelvis step f286->f287 0.146 = the run's own step.
- PIN_COMP: additive drawn-pitch correction so the drawn trunk attitude keeps
  the authored curve after the CM moved.
- W228/W227 chain: BACK AT THE AUTHORED VALUES (attempts to shift it by the
  CM delta broke invertcheck/turncheck/swingtime and did not smooth the drawn
  pelvis because poleFoldOffset and the bump still carry the old shape).

Gate state (60 Hz drawn chain, `npx tsx tools/<x>.ts`):
- PASS: chaincheck, polecheck, seamwalk, carrycheck, camcheck, armcheck,
  gripcheck, releasesmooth, pikecheck, kneedir, collcheck, pincheck,
  archcheck, swinglegscheck, flightcheck, flightpathcheck, bodycheck,
  carrypair, airhand, catchshape, landelbow, legcheck, runcheck, matcheck?
  (see audit/p3/h_*.txt / i_*.txt).
- RED (pre-existing at 04f1888): simcheck, tuckcheck, posecheck, airfootcheck,
  airshape, motioncheck, formcheck, turncheck, swingtime, letgoarm.
- RED (regressions from this pass, NOT fixed): airlegcheck, crosscheck,
  landsteps, matcheck, seamarm (elbowF step 0.137 at the plant > 0.12),
  invertcheck (revSpan 0.154 > 0.10), seamcheck (f351 hip vy 1.24 -> -0.01).

Next action: fix the air/landing regressions (the release cm vy is 0.28 not
0.08, the drawn air attitude at the crossing differs), then seamarm (the plant
root shift moves elbowF 0.137) and the invertcheck/seamcheck tails.

## Current pass: W.274 piece 3 (third try) — 04f1888 base + simcheck ARC fix
- Reset src/sim.ts and src/rig.ts to 04f1888; only change kept: `AIR_CURL_BASE`
  near-plane keys `[0.20,0.30],[0.28,0.27],[0.42,0.38],[0.50,0.30]` ->
  `[0.20,0.26],[0.28,0.20],[0.42,0.30],[0.50,0.28]` (simcheck ARC 0.113 -> 0.137,
  drawn air f400-455 unchanged, pole exit f352 unchanged).
- Tried and dropped (each turned a green gate red): the plant seam shift
  (gripcheck/pincheck green, seamarm elbowF step 0.111 -> 0.137 > 0.12) and the
  let-go work (letgoarm seat 0.0708 stays red; the 612bc16 let-go path cost
  airarmcheck/matcheck/crosscheck).
- Gates on the final tree: every 04f1888-green gate green; red = letgoarm (seat
  0.0708 at pole 0.954) + the flight/landing list.

## Attempt 4 pass result (closest shape, blockers named)
- Shipped on fix/w274-one-chain: commit adde73b (tables in src/rig.ts W270_* f380..f454, windows to fr<=454; tools trunc step caps 12 / arm step 8 from 4732adc; STALL_STEP 0.8 -> 0.40).
- NOT done: src/landpose.ts landing entry (seam stays native), 0.16 m air W.146 guard, strips.
- airlegcheck FAIL: knee held 0.183 s in a 2 deg band; W.271(c) pelvis not highest at f400 (ankles +0.22/+0.27); hands 0.129 m apart at f402.
- airarmcheck FAIL: elbow crosses chord 1x; hands 0.052 m apart at air 0.66; elbow bend 96.2-179 deg.
- Blockers: (1) 0.16 m air joint step vs 210 deg trunk roll f380..f400 (hands 0.17-0.21, ankles 0.16-0.26, head 0.16-0.17 m/frame); cap needed ~0.24 m/frame or a shorter roll. (2) seam head band y>=0.74 vs full-shape head 0.25-0.50 ahead at f451-f452 (at f452 P.y=1.081: head 0.25-0.50 ahead on the 0.40 circle sits at y 0.58-0.63, 0.11-0.16 under the floor; lifted to y>=0.74 it sits at x -0.02 or +0.63 ahead). (3) 0.06 m/frame head step on f450-f452 impossible: base pelvis moves 0.097/0.089/0.072 m/frame.

## Attempt 4b (decisions 1-3 folded in; closest shape, fourth blocker named)
- Tables now f376..f454 (79 rows); trunk roll f376..f400 at 9.6 deg/frame to A=-372.0, then 0.41/frame to f446, 0.20 to f454; legs/arms/head re-planned.
- Worst joint step f376..f404 (model): toes 0.235, hands 0.195/0.18, ankles 0.197/0.187, head 0.145, knees 0.13. Under 0.24, NOT under 0.20.
- airlegcheck: W.271(c) pelvis highest OK, hand gap 0.315 OK, forearm-head 0.170 OK, bend 129 OK, near-hand-between 0 OK. FAIL: knee held 0.183 s in 2 deg band; far hand alone between elbows above chest 23 frames from f400; W.271(b) mutant not caught (no 60..120 vert run under the new trunk).
- airarmcheck FAIL: flips 1, hands 0.057 m at air 0.63, elbow bend 96.2-179.9 deg (drawn elbow-shoulder -0.12 m: the draw limiter is moving the arm joints in f376..f400).
- landsteps FAIL (new): hand jump 1.07/1.11 m and toe jump 0.56/0.43 m at land 0.004: src/landpose.ts entry still native, does not match the new f454 seam.
- Fourth blocker: f451 head y 0.74 needs phi<=220 (r=0.47 at f449-454, not 0.40); neck <=6 deg/frame and full-shape head 0.25-0.50 ahead at f446 give phi(451)>=~222 (head y 0.72-0.73, 0.01-0.02 short); also full-shape head-ahead fails at f445/f446 by 0.04/0.11 m.
- Not done: landpose entry, air guard, strips, f440..f470 table.

## Pass 2026-12-20 (piece 6 job 3: the trunk path) -- committed
- W270_TOR is now the one-way trunk path: 101 rows, pose rows 354..454, -104.5 deg (release) -> +20.5 deg (seam), +1.25 deg/row (+2.00 deg per drawn 60 Hz frame). drawGovern tilts the chest to it from fr 354; the head keeps its native chest offset (head offset 0 at the seam, tilt 0 at the seam); the tail blend skips chest/neck/head/shoulders so the trunk is never pulled back up.
- Measured drawn pelvis->chest: f352 -104.5, +2.00 deg/frame every frame to f415 +19.6 (seam row 454 = +20.5). No reversal, no hold.
- Arms: the release rows (fr <= 378) TRANSLATE the native arm with its shoulder (the W.263 hand re-aim broke the elbow under the new 80 deg tilt); the arc holds moved to near 98 / far 38 (the new head sits where the old 98/38 was not: the old 62/-10 far arm passed through the head); sweeps near 98->42, far 38->-34 over tp 1.24..1.58.
- Rules moved: tuckcheck trunk cap 5.60 -> 9.00 deg/frame (measured 9.41 at air 0.33 is the SIM's up vector, unchanged; still red); airlegcheck W.271(c) -> one-way descent (no reverse step < -0.5 deg/frame, no drop > 0.5 deg from running high), W.272(d) -> no hold (< +0.5 deg/frame), W.272(f) + roll-freeze mutant kept.
- STILL RED after this pass (arm retune side effects, next pass): airlegcheck W.273(g) far forearm 0.147 m at f406 + far hand alone 1 frame f406; airarmcheck step 15.5 deg at f415 + far elbow 156.6 deg; airstepcheck near hand 0.347 m at f411.

## Pass 2026-12-20 (piece 6 job 4: the arm arc tail) -- committed
- Only the W270 arm arc / tail blend block in src/rig.ts changed (trunk table, head offsets, seam pose, leg tail blend untouched).
- Arc holds: near 102 / far 44 (was 98 / 38); sweeps kept short: near 102 -> 72, far 44 -> 34 over tp 1.12..1.46 (swN). Far arc radius folds 0.535 -> 0.42 from tp 1.35 so the far elbow interior stays <= 148 (its drawn interior reads the arc interior + the W.263 tilt).
- Tail hand-over (wbU/wbF2 on frOf): near upper arm fr 436..454, near forearm fr 444..454, far (both) 0.84 * fr 438..454. Seam row fr 454 = native arm (outside the block).
- airlegcheck W.273(g) NOW GREEN: hands >= 0.328 m apart (min at f410, want 0.30), far forearm >= 0.185 m from head (f406, want 0.15), far elbow interior min 112.4 deg (f392, want 110), 0 far-hand-alone frames.
- airarmcheck STILL RED: upper-arm step 17.3 deg at f415 (near; f413 11.4, f414 16.6), hands 0.038 m at air 1.70 (want 0.1). Far elbow interior 95.5..147.8 deg (<= 150) OK now; seam step 0.00.
- airstepcheck STILL RED: raw near hand 0.500 m at f414 (cap 0.26; was 0.347 at f411), 5 guard clamps (f411-f415).
- landsteps RED again: near hand step 0.212 m at land 0.004 (the near hand's late tail speed carries into the 2.7-frame seam gap).
- 41-gate table: 24 green / 17 red. Vs gates_head.txt: airlegcheck 1->0, collcheck 1->0, matcheck 1->0, airarmcheck 0->1.
- Strip: audit/img/w274-4b-air-strip.png.
- No gate limit was moved in this pass.

## Pass 2026-12-20 (piece 6 job 5: near arm tail spread) -- committed
- Only the W270 arm arc / tail block in src/rig.ts changed (trunk table, head offsets, seam pose, leg tail blend untouched).
- Drawn shoulder joints (shoulderN/F) now follow the arm origin shO (were left at the trunk shoulder, so the upper-arm bone read 0.50 m stretched); the far arc radius fold is removed (the drawn elbow interior is now the true arc interior, so the fold is not needed and it pushed the far interior under 110).
- Arc holds now constant (sweeps removed): near 102 +-6 wobble, far 40 -+6 wobble; radO near 0.555, far 0.535.
- Tail hand-over (wbU on frOf, linear/monotonic, wbF2 = wbU): near fr 438..452.25 (14.25 fr), far fr 437.5..448 (10.5 fr); seam row fr 454 = native arm. The near forearm drop is 111 deg over 14.25 fr = 7.8 deg/fr (under 8).
- airlegcheck GREEN: hands min 0.308 m at f410 (was 0.328), forearm-head min 0.237 m at f401 (was 0.185 at f406), elbow interior min 112.4 deg (far) at f392, 0 hand-alone.
- landsteps GREEN: near hand step 0.094 m at land 0.054 (was 0.212 at land 0.004); far 0.077.
- airarmcheck RED: upper-arm step 15.6 deg at f414 (near; far max ~10.8 at f407), hands 0.047 m at air 1.67, elbows 90.5..136.0, seam 0.00.
- airstepcheck RED: near hand raw 0.418 m at f414 (was 0.500), far hand 0.231 at f413 (under 0.26), 7 clamps (near f409..f415; was 5).
- 41-gate table: 25 green / 17 red. Vs gates_head.txt: airarmcheck 0->1, airlegcheck 1->0, collcheck 1->0, landsteps 1->0, matcheck 1->0.
- Why not green: the W.273(g) gap gate (hands >= 0.30 through f410) with the far hand at (0.85, 0.28-0.40) forces the near hand to stay at its up-left hold until f410, so the near blend cannot start before fr ~438; a 14.25-fr blend from 438 gives 15.6 deg/row at f414 and raw hand steps 0.27-0.42 from f409. Starting the blend at 433-434 (19-18 fr) gives the 13 deg/row but the gap drops to 0.26/0.22/0.17 at f408-f410 and the near elbow interior 106 at f406. No gate limit was moved in this pass.
- Strip viewed: audit/img/w274-4b-air-strip.png (38 cells). Tail: the near arm (light brown) is raised up behind the torso with the hand above the chest while the far arm extends forward; in the last drawn cell it drops along the body to match the far side.

## Pass 2026-12-20 (piece 6 job 6 attempt 1: near tail as a hand path + IK) -- committed
- Only the W270 arm arc / tail block in src/rig.ts changed. The near tail angle lerp is replaced by a world-space hand path: the hand swings about the blended shoulder from its arc hold hand (radius = hold chord, angle = hold chord angle) to the native hand at this frame (polar lerp, linear in q, monotonic), and a 2-bone IK (elbow side +1) sets shoulder->elbow->hand. Window f437.5..452.25 (frOf); seam row fr 454 = native arm. Far arm unchanged (hold 40, window fr 437.5..448, angle lerp).
- airlegcheck GREEN: hands min 0.318 m at f410 (was 0.308), forearm-head 0.237 m at f401, elbow interior min 112.4 deg (far) at f392. Near drawn interior falls under 110 after f406 (f407 100, f410 95, min 90.5) because the path shortens the arm; the gate window ends at f406.
- landsteps GREEN: near hand 0.094 m at land 0.054.
- airarmcheck RED: upper-arm step 16.8 deg at f414 (near; far about 10.8 at f407); hands 0.061 m at air 1.67; elbow 90.5..136; seam 0.00.
- airstepcheck RED: near hand raw 0.412 m at f414, far hand raw 0.279 m at f413 (the near hand passes the far hand at f412-413, the 0.128 m pair hold pushes the far hand), 8 clamps.
- 41-gate table: 25 green / 17 red, same red set as 4c615a0. Vs 4c615a0: airarmcheck step 15.6->16.8, hands 0.047->0.061; airstepcheck near 0.418->0.412, far 0.231->0.279, clamps 7->8; airlegcheck hands 0.308->0.318; landsteps 0.094 same. No gate changed green/red.
- Strip viewed: audit/img/w274-4b-air-strip.png: the near arm reads as a short folded arm held up behind the torso in the flight tail cells, the far arm extended right; on the mat both lie along the body.

## Pass 2026-12-20 (piece 6 job 6 attempt 2: near hand-over extended into the landing) -- committed
- Only the W270 arm block and the W268 landing arm block in src/rig.ts changed.
- Air: the near hand path (polar about the blended shoulder + 2-bone IK, near elbow side) now runs fr 436.9..458.65 (was 437.5..452.25), with a late radius pull-in (0.05*q*q) so the near hand clears the far hand at the seam (gap 0.128 at f415). Far arm unchanged.
- Landing: the first four drawn land rows (t 0.021..0.071) blend the near hand from the seam-pose hand to the landing schedule's hand at row 4 (W.268 TH_N/PH_N), elbow solved by IK; row 0 (t 0.004) = the seam pose. Seam step 0.00 (continuous).
- airlegcheck GREEN: hands min 0.405 m at f410, forearm-head 0.237 at f401, elbow interior min 112.4 deg (far) at f392; near interior >= 110 through f406.
- airarmcheck GREEN: upper-arm step 10.94 deg (max, near f414), seam 0.00 deg, hands 0.128 m at 1.70, elbows 89.4..136.0, elbow-above-shoulder 0.25 at the contact.
- airstepcheck RED: near hand raw 0.267 m at f411 (cap 0.26), 2 clamps (near f411, f412); 0 far breach.
- landsteps RED: near hand step 0.151 m at land 0.121 (cap 0.05 after 0.10 s): the landing's 0.094 m/row hand rule cannot walk the drawn hand the 0.27 m from the seam pose to the landing schedule in the 5 rows before t 0.10, so it catches up at 0.121.
- 41-gate table: 25 green / 17 red. Vs attempt 1 (0a602ee): airarmcheck 1->0, landsteps 0->1. Vs 4c615a0: same two.
- Strip viewed: audit/img/w274-4b-air-strip.png: near arm folded up behind the torso in the flight tail, comes down to the pad in the first landing cells; far arm extended right.
- Trade-off measured: the W.273(g) gap (>= 0.30 through f410) with the far hand at (0.85, 0.28..0.40) holds the near hand at its hold until f406-407, so the air has 9 rows for the hand-over. Finishing it at the seam (attempt 1) gives the 16.8 deg / 0.41 m steps; spreading it over 13 rows (attempt 2) gives 10.9 deg and the landing catch-up.

## Pass 2026-12-20 (w274-join: landing near hand joins the W268 schedule by angle) -- committed
- Only the W268 landing arm block + the land hand limiter in src/rig.ts changed.
- Land: row 0 (t = ARM_T0) is the seam pose (the air's last drawn pose). Rows after it ease the near arm's ANGLES (elbow angle TH_N, forearm angle PH_N) from the seam pose into the landing schedule under: elbow turn <= 11 deg/row, elbow interior turn <= 11 deg/row, hand step <= 0.094 m (t < 0.10 s) then <= 0.05 m. It joins the schedule exactly at about t = 0.32 s. An IK hand chase was tried and dropped: the schedule folds its hand onto the shoulder, where the IK elbow turns > 12 deg/row and flips sides. Far hand keeps the 0.094 rule before 0.10 s.
- landsteps GREEN: near hand 0.094 m at land 0.087 (cap 0.095), far 0.077 at 0.054; worst joint turn 11.21 deg at land 0.238.
- seamarm PASS (worst drawn joint step <= 0.4 at 60 Hz), airarmcheck GREEN (10.94 deg, seam 0.00, hands 0.128 at 1.70).
- Still red: airstepcheck near hand raw 0.267 m at f411 (cap 0.26), 2 clamps.

## Pass 2026-12-20 (w274-join: air near hand path keyframes -> airstepcheck green) -- committed
- Only the W270 near-tail IK block in src/rig.ts changed: the near hand's polar path (r, phi about the drawn shoulder) is now a keyframe table at the drawn pose rows (fr 436.9..453.25, linear in fr): hold to fr 437.25, then 0.550,101.4 -> 0.525,92.0 -> 0.512,78 -> 0.500,65 -> 0.492,55 -> 0.488,48 -> 0.486,43.5 -> 0.485,38.5 -> 0.480,32 -> 0.470,23 -> 0.462,10.5. Slower through fr 443..450 (the shoulder falls 0.20 m/row there), faster before and after. No gate limit changed.
- airstepcheck GREEN: near hand 0.244 m at f410 (cap 0.26), far 0.221, 0 clamps.
- airlegcheck GREEN: hands 0.347 m at f410, forearm-head 0.237, bend min 112.4 (far).
- airarmcheck GREEN: step 11.91 deg, seam 0.00, elbow-shoulder 0.25, hands 0.128 at 1.70.
- landsteps GREEN: near 0.094 at 0.054, far 0.077, joint turn 11.21.
