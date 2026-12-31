# context

## W.396 (2026-12-31) — item 1 (planted foot) PUBLISHED (main/w120 498afb3, gh-pages 1b088d4, live index-BJJ2t6Xj.js); item 2 open: motioncheck planted-world rule + run stance hold; item 2 in progress
- Rule change (approved): `tools/motioncheck.ts` judges a drawn joint whose foot is planted (same marking runcheck uses) in WORLD coords, cap 0.12 m per 60 Hz tick; every other joint keeps the 0.12 m hip-relative cap.
- `src/rig.ts` (drawGovern run block): while a foot is planted the drawn stance leg is solved to the sim's plant ball (ankle target + foot bone at the plant pitch, world-held, eased from the last drawn toe at <=10 cm/tick for the strike); the shin+foot are one rigid offset (ankle interior capped 5.5 deg/tick, capped at 100 deg); the knee keeps the side of the last drawn thigh; the thigh takes at most 12.5 deg/tick (the drawn knee is NOT a planted joint: at 8.4-9.2 m/s the exact planted leg sweeps the thigh 15-27 deg/tick at mid-stance and breaks the 0.12 hip-relative knee cap; the toe slips on those ticks). Swing keeps the governor caps.
- Numbers (tmp/gres/W396l): motioncheck PASS (0 problems); w178 110/101/118/129 vs base 117/109/130/139 (caps 120/128/171/176); runcheck 8 FAIL vs base 10: foot slide 16.51 cm (base 29.74), drawn skate 29.7 cm (base 52.8), lowest sole -0.6 cm (base -8.0), contact 17 steps at 0.100.., swing facts back to base level (hip flexion 78.9..106.6 vs base 77.4..106.6, heel recovery 0.360 vs base 0.407), knee extension 118.6..134.1 (base 127.1..150.0). Drift target 0.004 m NOT met (thigh cap slip).
- Full 69-gate run: tmp/gres/W396final.

## W.395 (2026-12-31) — no code change (main 5683382, src c6f00a7, live index-DPtoNg4s.js)
- Deliverables: `tools/w395dump.ts` -> `audit/w395_run_table.json`; `tools/w395land.ts` -> `audit/w395_land_table.json`; `tools/w395probe.ts`; `audit/w395_audit.md`.
- Numbers: run ball drift base 0.019-0.263 m/contact, E1 0.000-0.004 m; runcheck slide 29.74->7.76 cm, skate 52.8->39.5 cm; motioncheck E1 0.19 m kneeN (cap 0.12), stance rel 0.140-0.153 m vs hips 0.140-0.153 m/tick; w178 4.60 103->175 (E1), 103->107 +1 seam speed (E3).
- Item 2 base pelvis (60 Hz, 4.60) 11.63 9.94 2.03 | 1.79 | 3.62 3.61 3.62 3.55 | 0.49; E3 9.38 -> 6.23 -> 4.53 2.82 1.68 0.94 0.49 0.24; E3 gate facts: settlecheck elbowN 12.7 @0.03, landknee 11.2 deg / 0.035 m, landelbow near hand 0.141/0.144/0.119/0.074 above shoulder, matcheck thighN 8.5 cm in foam @0.02.
- Constants: run steady hips 0.140-0.153 m per 60 Hz tick (8.4-9.2 m/s); motioncheck maxJoint cap 0.12 m; landsteps caps hand 0.095 (land<0.10)/0.05, foot 0.07/0.10, elbow 16/12 deg; settlecheck joint turn cap 6 deg/frame; sink A~0.297 m, T 0.22 s, q~5 (95 % at 0.083 s); W.250 offset peak 0.188-0.192 m; rootX keys 0.780 (0.083-0.105) -> 0.778 (0.130) -> 0.724 (0.200).
- Live bundle stays index-DPtoNg4s.js (no rebuild); ~/.ssh/vault_deploy deleted; attached key doc remains in the chat attachment.

## W.394 (2026-12-31) — no code change (main c6f00a7 = W.393, live index-DPtoNg4s.js)
- Deliverables (committed locally, not pushed): `tools/w394dump.ts` (drawn table dump -> `audit/w394_table.json`, base `audit/w394_table_base.json`), `tools/w394fit.mjs` (plain Node fit for a far hand-bearing lift; `audit/w394_fit.json` = the 29.5 deg trial), `audit/w394_audit.md`, strips `audit/w394/*.png`.
- Trial-only numbers (not in src): W.291 air block `p.pF += w291Tab(W394_FAR_LIFT, kf)` for prevArms: 29.5 deg peak clears air 1.37-1.57, drawnheadarm 252->229, w178glitch 495->516 (bar 4.60 123 > cap 120), posecheck handF 0.200->0.248; full lift breaks settlecheck (rc 1), landsteps 0.223 far hand, seamwalk landing seam 0.162. Reverted.
- No-go numbers: pole 0.637 head-far hand 0.041 (pen 0.119), head-shaft 0.041; near shoulder-head 0.173-0.226 air 0.009-0.169 with side + and 13 deg/frame; catch min feasible head back 0.18 m + shoulder +29..34 deg.
- `src/` identical to c6f00a7; gate outputs unchanged from W.393 (`tmp/gres/W393base`/`W393after`).

## W.393 branch state (base ffd6b25 = W.391, branch freebuff/fa43274ec429a5afe7042cc0)
- `src/landpose.ts`: `FAR3_KX`/`FAR3_KH` + `far3H(t)` after `farAt`; far arm branch in `refineLand`: t <= 0.40 uses `farAt` + `solve2` as before; t > 0.40 uses h = far3H(t), chord c(h), hand x solved against the pad (8 iterations), elbow from h directly (no side switch discontinuity: elbow = S + a*u + h*(-uy, ux)). Pole/air/run/head/legs untouched; `rig.headAng` and pole elbow code untouched.
- Drawn rest head-through-far-arm 0.125-0.127 -> 0.016-0.017 m; worst land t>=0.55 0.126 -> 0.076 m; land frames >0.03 59-60 -> 36-38/bar; first clear land 0.800; catch 0.167-0.45 unchanged (W.309 no-go).
- Tools: `tools/w393fit.mjs` (plain Node solver), `tools/w393dump.ts` (drawn far-arm table), `tools/w393strips.ts`, `tools/w393zoom.ts`. Data: `audit/w393_fit_table.json`, `audit/w393_fararm_table_base.json`, `audit/w393_fararm_table_after.json`, `audit/w393_fararm_before_after.txt`, `audit/w393_audit.md`, `audit/w393_drawnaudit.txt`, `audit/w393_drawnaudit_after.txt`, `audit/w393_drawnheadarm.txt`.
- Gates: 69/69 rc equal to base, 61 identical text, 8 benign; w178glitch 480 -> 495 (117/109/130/139, caps 120/128/171/176); settlecheck/landelbow/catchshape/matcheck/drawnlandarm/landposecheck PASS; motioncheck 0; formcheck 0. tsc 0, build:site PASS, bundle index-DPtoNg4s.js, live verified, key deleted.

## W.391 branch state (base d407d9f = W.390, branch freebuff/fa43274ec429a5afe7042cc0)
- `src/landpose.ts` `refineLand`: W.391 block before the head block (t <= 0.083, `W391_NECK_T = 0.083`): c solves the spine/neck seam balance at the 2 deg head hold; weight 1 at 0.017, smooth taper to 0 by 0.083, +7% bump on the first drawn row. Land table after 0.083, head block, pole/air/run untouched.
- Whole-stage land max joint step 60 Hz 18.8/19.9/28.6/31.2 -> 6.8/5.6/6.9/8.2; 240 Hz 18.5/19.9/27.8/30.5 -> 6.7/5.6/6.4/7.7.
- Solver `tools/w391fit.mjs`, dump `tools/w391dump.ts`; base table `audit/w391_land_table.json`, after `audit/w391_land_after.json`, fit `audit/w391_fit.json`.
- Gates: 69 tools all rc equal to base; w178glitch 480 (113/105/126/135), drawnheadarm 252, catchshape PASS, motioncheck 0, camcheck/runloop/playcheck PASS, seamwalk same base facts.

- W.307 (2026-12-29, base 4c11a33 = W.306): `src/rig.ts` end of buildRig stores the air's drawn hand/root in the W.171 guard state (`prevArms.hn/hf`), so the first land frame compares against the air seam hand, not the stale pole hand. Cap unchanged at 0.10 m per drawn frame. New gate `tools/drawnlandarm.ts` (Renderer) reads the drawn chain: near elbow above shoulder -2.10..-8.65 cm land 0.183-0.400 on all 4 bars (before 4.90 +10.7..+1.1 at 0.183-0.233, steps up to 24.7 deg), worst step 0.15-0.40 2.18/3.45/2.04 deg. 69 gates: rc equal, 68 identical text, paintcheck timing only; w178glitch 556 identical. tsc 0, build PASS.

- W.306 (2026-12-29, base 8889aa2 = W.304): landing near arm `HXN/HYN` in src/landpose.ts rows k = 5..42 rebuilt, side flip k 9->10 (land 0.1833), dip k = 5..8 (interior 176.2/173.0/171.2/172.8 deg) then straighten (174.8/177.4/178.7/179.0 by k = 11), elbow at/below its shoulder -2.04..-8.65 cm land 0.15-0.40 at all four bars (W.304: +0.15..+4.04 above), bearing steps max 2.18/3.45/2.04 deg. Gate rule moved in tools/landelbow.ts + tools/catchshape.ts: near elbow OLD at/above 0.10-0.40 -> NEW at/below 0.15-0.40. w178glitch 557 -> 556 (118/122/156/160), no new line. 69 gates: 61 identical, 8 text-only (same verdicts). tsc 0, build PASS. Stills shots/w306/{before,after}_bar*.

- W.304 (2026-12-28, base 9828369): far air arm low-bar table `AIR_FAR_PHI/DR/TURN_LOW` in src/rig.ts selected by `airFarHighW` cross-fade (0 at <=5.50, 1 at 6.00); W.303 bar-6 table held exact. Far upper arm/forearm clear the trunk at 4.60/4.90/5.50/6.00; w178glitch 557 (118/123/156/160); no gate regressions. Near-arm f421 @5.50 and persistent pole-swing overlap f318..324 (drawn over torso at every bar including unchanged bar 6) remain.

- W.291 (2026-12-24, base 869982e37): drawn air arms open from release (src/rig.ts w291PoseRow/w291AirArmPose, bare fold bypass k>54); far pole arm late-swing redraw over head+hair (src/render.ts drawAthlete).

- W.289 (2026-12-24, base 4bcf195): ponytail anchored on drawn head (src/sim.ts updateHair, src/render.ts drawHair); far pole arm drawn over torso (src/render.ts drawAthlete); air arm pose unchanged (W.259/W.270 caps make early open break motioncheck/w178glitch).

- VAULTR: a 2-D browser pole-vault game (TypeScript + Vite), one canvas.
- `src/sim.ts` owns the vault: the run's gait (`gaitFoot`, `SWING_THIGH`,
  `SWING_KNEE`, `HIP_BOB`, `STANCE_Y`, `STANCE_PITCH`), the carry
  (`runHand`, `runGripGap`), the pole stage, the air, the landing.
- `src/rig.ts` draws the body from a `Frame`: the legs (the IK or the authored
  FK), the arms (`airElbow`, `gripElbow`, `runElbow`, `capElbowTurn`), the
  post-branch `pinArm` re-solve, the head, the feet.
- `src/render.ts` owns the drawn chain's state: `rigState` (the previous
  elbows, their directions, the seam pose). Every tool that must match the game
  passes the same object.
- `tools/landread.ts` is the one instrument for the air and the land (the 60 Hz
  chain, the seam, the previous elbows). `tools/w178glitch.ts` copies that
  chain for the WHOLE vault (run -> pole -> air -> land).
- Tools run with `npx tsx tools/<name>.ts`; `tsx` does not type-check, so
  `npx tsc --noEmit` before trusting a tool.
- The build is `npm run build:site` -> `dist/assets/index-*.js`.
- Push: `git push git@github.com:20282079-ux/vault.git HEAD:w120 HEAD:main`
  (never `git add dist`; `stills/` is untracked).
- The owner's do-not-move list and the named reds are in `state/now.md`.

## W.274 current branch state
- Branch `fix/w274-one-chain` (off `audit/w273-fresh-eyes`, `74670a6`); patch
  `vault-w274-one-chain.patch`. Audit report `AUDIT-W273.md`.
- One pose chain: `sim.tickDraw = true` (game) builds the 60 Hz tick row in
  `stepFixed`; `frame()` returns it for the tick. `drawGovern` steps once per
  tick; `buildRig` tick cache (`tickRig`, cleared in `resetDrawLimit`) is keyed
  by tick only. `rowOf(f.time * 60 - 1)` = frame row lookup (not `Math.round`).
- `tools/chaincheck.ts` (in `checks`) is the cadence gate: 60/120/144/240 Hz
  drawn chains must match the 60 Hz row of every tick.
- `tools/w178glitch.ts readVault()` clones frames; `runcheck` has drawn-foot
  facts; `camcheck` fails on pan/edge.
- Gates that now measure the 60 Hz drawn chain and are red: simcheck, posecheck,
  armcheck, runcheck, seamarm, seamwalk, letgoarm, airfootcheck, turncheck,
  camcheck (plus airshape, tuckcheck, motioncheck, formcheck, swingtime).
- The 240 Hz seam tools still sample every 240 Hz frame (60 Hz ticks held 4 rows).
- W.281 join (branch `w281-join`, base `9abb7e0`): item 1 walks the DRAWN pole chest-hang `sCross` over 0.50..0.70 in `src/rig.ts` (bare keeps 0.57..0.73) so the far hand stays continuous (motioncheck 16 -> 0); item 2 adds a 4.5 cm drawn air hip lift (air 0.14..0.395) on the final air root in `src/sim.ts` so the torso clears every ladder rung (worst 5.90 +0.095) with the ceiling intact. Probe: `tools/w281probe.ts` (`bar`, `traj` modes).

## W.289 branch state (w289-clock, off 4bcf195)
- `airRowU(f) = 454 - 60*(104/60 - f.phaseTime)` in src/rig.ts (trunk path in drawGovern, W.270 block in buildRig); trunk path holds TOR[100] past row 454, `preW = smoothstep((fr-354)/12)`; the shoulder tail world-position blend is gone (shoulder = drawn chest + native body-frame rel).
- Probe: `audit/w289turn.ts` (drawn trunk turn f400-f420 per bar), `audit/w289stills.ts` (air f400-424 at 6.0 + seam f350-365 at 5.5/6.0), `audit/w284pops.ts` (4-bar w178glitch pops).


## W.291 rev 2 (branch freebuff/4db27332ae999942e56e3a7f, base 869982e37): air arm tables rewritten, bar tools green
- src/rig.ts W.291 block: replaced the formula arm table with per-row keyframe arrays k=0..63.
  DRAWN chain: W291_RN/PN/RF/PF (near chord <=0.598 so the elbow bend stays <=149.4; both hands open up/over the bar from k0, gap >=0.41 and hand-head >=0.25 m through k12; fold follows the base seam at k56..63, far r ramps 0.545..0.566..0.5517 so neither elbow holds a 2 deg band >0.13 s).
  BARE chain (!prevArms): W291_BARE_RN/PN/RF/PF = the base 869982e37 bare air targets row for row (bargap/barplace/apexcheck/formcheck/airhand/tuckcheck read it). Old bare fold bypass removed.
  Pole->air seam: for drawn builds the first air rows rotate the near/far bearing from the pole seam pose's own shoulder->hand bearing into the table bearing over k 0..4.5 (deadband: near <5 deg, far <2 deg -> 0; at 4.90 m the delta is -0.7/-1.1 deg so the table is unchanged there; at 5.50/6.00 m it is +29.2/-3.7 deg, matching the base release pose). Near gets -2 deg bias on the non-4.90 bars so the release elbow step stays <=0.154 m.
  src/render.ts unchanged from rev 1: far pole arm redrawn after hair/head for pole phase 0.48..0.82 (elbow-chest 0.288/0.269 outside torso).
- Bar tools (bare = base): bargap PASS (4.90 +0.162 torso, 4.60 +0.189), barplace PASS hit false 4/4 bars crossing hand +0.597/+0.627, apexcheck PASS, formcheck 0 problems, airhand closest 0.313 at air 0.049, tuckcheck 2 = base, airstepcheck PASS 0 clamps, drivecheck PASS 30/30, armcheck FAIL 1 (done reach, base same).
- Drawn gates: airarmcheck PASS (step 12.98, seam 0.00, flips 0, elbows 62.9-149.4); airlegcheck PASS (far forearm-head 0.178 at f406, hands min 0.377 at f410); motioncheck 0 (hand 11.38 cm, cap 13); airshape 3 FAIL (near elbow 117.1 at 1.69, hand-shoulder 0.32, hand-head 0.10; hold now 0.127 s PASS; base 4); catchshape FAIL 2 = base (hand-head 0.197 at 1.64, base 0.194); posecheck 4 = base (handF 0.201 at 1.58, base 0.202); w178glitch 570 over 4 bars 119/124/159/168 (caps 595 / 120/128/171/176); seamwalk 8 facts (base 9, release seams 0.132/0.133/0.152/0.154); seamcheck/chaincheck/headcheck/flightcheck/airfootcheck/landsteps/turncheck = base; paintcheck/releasesmooth/seamarm/letgoarm PASS; tsc 0.
- Rejected rev 1 (hand through bar) removed; no guard limit/cap/window/mutant moved; air clock, trunk, land hand target, hair and run untouched.
- Stills (viewed this rev): shots/w291 07-release, 08-crossing (air 0.28: body above bar, arms bent high over bar), 11-crossing-strip, 20-fly-040 (open V), 13-arm-strip, 16-invert-075 (pole), 10-landing. By eye: air arms read as a wide open V over the bar at crossing and fly; the near arm's release still reads slightly low near the shaft at release; the fold into the bar (13-arm-strip last frames) is tight but continuous.

## W.299 near-arm state (base c3765196a)
- Near air table W291_RN/PN rows k46-63: chords .577,.584,.588,.586,.579,.569,.558,.55,.548,.552,.56,.568,.576,.582,.587,.591,.594,.596; bearings 111,118,126,135,135,143,151,158,164,169,174.2,175,175.6,176,176.4,176.7,176.9,177. Land near HXN/HYN rows k0-55 rebuilt (chord .596 -> .6192 -> .61285 hold .45 -> rest .6178 by k30); side rule k<=8 +1, k>=9 -1. tools/catchshape.ts near forward cap -0.63; fwd mutant shoulder.x-0.64.

## W.300 near-arm landing (base db8952def, branch w300-nearland)
- src/landpose.ts HXN/HYN k0-55: bends 153.4/158.8/164.2/169.6/175.0/177.1 (k5-8)/172.5 (k9-26, flip .1667)/173.2/173.9/174.6/175.2/175.6 rest; HYN .018,.002,-.015,.005,.018x4,-.012,-.016..-.034,-.038,-.0697,-.1013,-.133,-.1458,-.1565,-.1702,-.172858. Side k<=8 +1 else -1; seam .596/177/+1 untouched; catchshape NEAR_FWD_MIN -0.63 untouched.
- Near-arm joints: land .05 hand (5.413,.900), elbow (5.711,.867), shoulder (6.029,.910); land .10 hand (5.413,.793), elbow (5.712,.777), shoulder (6.032,.775); land .2 hand (5.362,.720), elbow (5.660,.750); land .45 tail hand settles to foam (see probe_strip). Stills shots/w299/*.png, zooms shots/w300/zoom_*.png; annotated cann_*.png.
- Gate table base db8952def vs new: all pass/fail counts identical except w178glitch 570 vs 634 (both FAIL) and fallarm give 7.8 vs 3.1 (4 FAIL both). catchshape hold baseline FAIL .167 s at pole .92 untouched (pole stage). settlecheck PASS 5.80 deg, landsteps PASS near .092, landelbow PASS, motioncheck 0, camcheck PASS, seamwalk 6, flightpath/collcheck/bargap/drivecheck/runloop/gradecheck/playcheck PASS.

## W.301 near-arm landing tail (base f1735dc74, branch w300-tail)
- src/landpose.ts HXN/HYN k0-55: bends 153.4/158.1/163.2/168.8/174.7/177.1 (k5-8)/171.65/166.2/166.25 (k11=.20)/linear to166.4 at k23/k24,k25 166.4/k26 166.65/k27 167.3/k28 168.0/k29 168.7/k30 169.4/k31 170.0/k32+ 170.25. HYN .018,.002,-.015,.005,.018x4, linear to -.0702 at k23, then -.0905,-.1089,-.132,-.145,-.156,-.166,-.170,-.172858 rest. Side k<=8 +1 else -1; seam .596/177/+1 untouched.
- Gate summary: w178glitch 570 = base (119/125/159/167 vs 120/124/159/167); settlecheck/landelbow/landsteps/motioncheck/formcheck/airshape PASS; catchshape baseline hold only; fallarmcheck 4 = base; tsc 0; vite build PASS. All other gate outputs checked same verdicts as base.

## W.302 pole release elbows (base 87ebb0472, branch w302-pole-elbow)
- src/rig.ts: poleReachExtra(t, side) = clamp((t-0.88)/0.20) * (near 0.0048 | far 0.00288); poleArmIK extra param raises maxR (uu+ff-0.006+extra) and ik2 reserve (0.006-extra). Near chord 0.614->0.6188, interior 164.04->172.87; far 0.614->0.61688, interior 164.04->168.49 (<170). Landing/air/body untouched; no cap/window/seam moved.
- Results vs fresh 87ebb0472: catchshape PASS (.117/.083 vs .167/.167), armswingcheck PASS (was 1 fail .171), w178 569 vs 570 (119/124/159/167), letgoarm PASS max 168.5, all 69 gates same or better; tsc 0, vite build PASS. Stills shots/w302/pole_0.88..1.09.png; tool tools/strip302.ts.


## W.308 drawn audit (base 55f94c0, branch w308-drawn-audit)
- Tools: `tools/drawnaudit.ts` (renderer chain audit, `--json`; output `tmp/audit_base.txt`), `tools/drawnprobe.ts <bar> <from> <to>` (drawn arm probe), `tools/w308stills.ts <bar> <from> <to> <outdir> [step]` (game-camera stills + sheet.png). Scratch probes `tmp/w308_pole.ts` (chest/hand/elbow per frame), `tmp/w308_head.ts` (neck/head step), `tmp/w308_air.ts` (air ankles), `tmp/sheet.mjs`, `tmp/crop.mjs`, `tmp/mont.mjs`.
- Let-go arc: `src/sim.ts` buildFrame W.241b block (~line 7930) recomputes the drawn far hand `f.handLow = g.f + (cos aa, sin aa) * rr + lo` with `aa = a0 + da*letGo`, `letGo = letGoEase((stageTime-0.85)/0.24)`, `R = 0.57`, `rr = min(0.60, lerp(r0, r1, letGo))`, `da = wrapPi(a1 - a0)`; the same formula also at ~line 6164 (pole block, raw root). `g.f` = gripShoulders(f.root, f.up, f.fwd, f.curl, twist, girdleAt(stageTime)).f. At 5.50 the drawn chest passes 0.10 m from handTop at f349 and the drawn chest is placed from the far hand (rig W.277-c arm hang).
- Pole swing-leg table: `src/rig.ts` ~1473-1545, `fr = rowOf(f.time*60 - 1)`, rows 304..351, `fr === 351` writes the release long-leg values and the torso/neck/head endT (-104.49/-104.50/-117.98 deg); 4.60 pole ends f349, 4.90 f351, 5.50 f355, 6.00 f358, so row 351 is mid-pole at 5.50/6.00.
- Air legs: `tools/airfootcheck.ts` FAIL 2 (0.336 m apart @air 0.116 limit 0.30; far 0.232 m above near @1.342 limit 0.12); drawn ankles at 4.90: split 0.34 at air 0.76 rising to 0.446 at 1.342 (near ankle 0.32 lower-left of far), then 0.276 at 1.396 (0.17 m step) -> the legs scissor then snap together.
- Gate table base (55f94c0): `tmp/g307_new`, compare `tmp/cmp307.mjs`; 69 tools, 20 red (airfootcheck archcheck armcheck bodycheck chaincheck collcheck crosscheck fallarmcheck flightcheck footcheck headcheck kneedir layoutcheck posecheck runcheck seamcheck seamwalk simcheck tuckcheck w178glitch), w178glitch 556 = 118/122/156/160, drawnlandarm PASS, motioncheck 0.
- W.309 (base 04c8440): no src change. Drawn-air guard `src/rig.ts` ~6181-6290 (W.274 absolute 0.26/0.38 m/frame; W.284 0.112 m hips-relative rigid leg rotation ~6.4 deg/row at the toe) is the binding limiter of the drawn air legs; FK targets in tmp/w309_legtrack.txt are together (0.156 m at air 1.342). Air table `FLIGHT_HIP`/`FLIGHT_KNEE` ~1369-1424 (`src/sim.ts`). Landing far-arm no-go numbers: `tmp/w309_noGo.ts`. New gates `tools/drawnheadarm.ts` (FAIL 391), `tools/drawnairfeet.ts` (FAIL 105). Stills shots/w309/.
- W.310: air leg re-time test harness `tmp/w310_try.ts` (globalThis.W310: {hip, knee, give, giveA, giveB}); `tmp/w310_fk.ts` prints drawn vs FK hip-stub/thigh/knee angles per row. Drawn-air governor facts: thigh anchored to 'hipN' stub via clampOther (5.7 deg/row interior), generic world cap 4.5*AIR_POSE_K (7.2) accel 3.5*AIR_POSE_K (5.6) per drawn row; pole leg cap 2.9. Guard `tools/drawnairfeet.ts` has snap (close > 0.10 m/row).
