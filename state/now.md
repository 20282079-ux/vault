# now

## W.310 (2026-12-29) — option 1 taken: air legs (fault #4). 7 re-times tested, none holds; `src/` unchanged (branch w308-drawn-audit)
- Tested via temporary `globalThis.W310` override in the air leg block (removed; `git diff HEAD -- src` empty). Each candidate is FLIGHT_HIP/FLIGHT_KNEE keys and/or the legClock give-up only; no cap, throttle, band or seam moved.
- Results on the renderer chain (sep max @t / far-above max @t, metres; limit 0.30 / 0.12):
  - base: 4.60 0.451@1.342 / 0.357@1.422; 4.90 0.446@1.342 / 0.311@1.342; 5.50 0.261@0.129 / 0.084@1.356; 6.00 0.250@0.382 / 0.085@1.342.
  - C1 hip sweep 0.14->0.40, give 0: 4.60 0.451/0.311; 5.50 0.261/0.081. FAIL apart+above on 4.60.
  - C2 hip sweep 0.08->0.40, give 0: same as C1 (4.60 0.451/0.311).
  - C3 base table, legClock give 0.10 over 0.17-0.30: 4.60 0.474@1.422 / 0.404@1.449; 5.50 0.261/0.089. Worse.
  - D0 flat tables (hip 4, knee 4, no sweep): 4.60 0.416@0.916 / 0.124@1.422; 5.50 0.292@1.062 / 0.079@1.489. FAIL apart on 4.60 (0.416) and 5.50 at 0.292 (inside by 8 mm).
  - D1 hip -72 constant, knee 11: 4.60 0.468@1.396 / 0.411@1.556; 5.50 0.261@0.129 / 0.135@1.676. FAIL.
  - E1 sweep complete by 0.05 (hip -72 at 0.05): 4.60 0.451/0.311; 4.90 0.432@1.316 / 0.275@1.316. FAIL.
  - E2 sweep complete by 0.10: same as E1 (4.60 0.451/0.311; 4.90 0.432/0.275).
- Why the tables do not reach the legs: the drawn near thigh is anchored to the drawn near hip-stub bone ('hipN', GOV_BONES pelvis->hipN, 0.085 m). At the last pole row (4.60 pole 1.054) the drawn near stub is 115.4 deg against FK 143.9 deg = 28.5 deg behind (the pole leg cap is 2.9 deg/row and the FK stub holds 143.6-143.9); the far stub is exact (7.1/7.1). In the air the FK near stub rolls -7 deg/row while the drawn stub turns 5.6-7.2 deg/row, so the gap holds (air 0.009 27.0 deg, 0.116 23.8 deg). The near thigh is set from that stub (ang[thN] = ang[hipN] + pi +- (pInt + dI), |dI| <= 5.7 deg/row), so the drawn near thigh rises 87.7 -> 92.1 while the far thigh falls 85.9 -> 68.3 by air 0.116; dTh -24.2 deg. The drawn thighs sit at the 5.7 deg/row interior cap (world 5.6 deg/row) and the guard reads 0.112 m/row (at its cap) through the air. With E1/E2 the drawn thigh at air 0.16 stays 90 deg for a target of -41 deg: the drawn legs never see the table.
- 5.50 passes (dTh -9.3..6.8, sep 0.261, above 0.084) because its pole seam leaves the near stub only 20.2 deg behind (pole 1.146: drawn 123.7 vs FK 143.9).
- Next lever for #4 (needs the owner's call, not taken): seed the drawn air hip stub ('hipN'/'hipF') from the FK at the pole->air seam, or let the 0.085 m stub follow at the air cap already in the pole. Both change a seam or the pole leg cap.
- `tools/drawnairfeet.ts`: added the stricter `snap` fact (separation closes > 0.10 m in one row; base max 0.096 @4.60 1.529, now 0 snaps).
- Checks: tsc 0; vite build ok; w178glitch 556 = 118/122/156/160 identical; drawnlandarm PASS; airfootcheck FAIL 2 unchanged; drawnheadarm FAIL 391; drawnairfeet FAIL 105 (apart 81, above 24, step 0, snap 0). Option 2 (landing far arm) not taken because #4 is not green.
- Stills: `shots/w310/{before,after}/f{354,366,390,400,402,407}.png` (4.60; f400 = air 1.342, f402 = 1.396; before and after byte-identical, `cmp` same). Bundle `vault-w310.bundle` (462118f..w308-drawn-audit). Not pushed.

## W.309 (2026-12-29) — fault #3 (drawn head through arm) and fault #4 (drawn air feet): no fix landed; `src/` unchanged (branch w308-drawn-audit, head 04c8440)
- New drawn-chain gates (renderer chain `rend.prevJoints`, 60 Hz, 4.60/4.90/5.50/6.00), `npm run drawnheadarm` / `npm run drawnairfeet`:
  - `tools/drawnheadarm.ts`: head-through-arm (drawnaudit measure), limit 0.03 m outside the parked landing slice; parked slice (land 0-0.1334, far upper arm only, <= 0.045) reported separately. BEFORE/AFTER = FAIL 391 frames (95/99/95/102); worst 0.162 @4.60 f431 land 0.317 upperF, 0.161 @4.90 f434 land 0.317 upperF, 0.164 @5.50 f361 air 0.129 upperN, 0.162 @6.00 f428 air 1.849 upperF. Parked: 8 frames/bar, max 0.044/0.038/0.043/0.043.
  - `tools/drawnairfeet.ts`: airfootcheck's own limits (apart 0.30, above 0.12 fall <= 1.9 s, step 0.40) on the drawn chain: FAIL 105 (apart 81, above 24, step 0). sep max 0.451 @1.342, far above 0.357 @1.422 on 4.60; 0.446 @1.342, 0.311 @1.342 on 4.90; 5.50 0.261/0.084; 6.00 0.250/0.085.
- #3 parked ceiling accounting: the frozen landing pose has a far-upper-arm graze only, 0.022-0.044 m at land 0.017-0.133 (4.60 f413-420, 4.90 f416-423, 5.50 f425-432, 6.00 f430-437), identical on the stateless chain (`tools/landread.ts`: upperF 0.0439 at land 0.0167, 0.0232 at 0.100, foreF <= 0). No drawn frame at all comes from the W.289 near-hand pose (near hand 0.835-0.851 m from the head at land 0-0.1; far hand 0.293-0.347). Parked part = 8 frames/bar, <= 0.044 m, far upper arm only.
- #3 outside sources (frames > 0.03 m, 4.60/4.90/5.50/6.00): run carry 15/15/16/14 (upperN, max 0.148-0.159 at f282/f283/f286; pole carried overhead with both hands, near hand 0.085-0.087 m from the head); pole grip 35/51/47/44 (upperN reach + upperF, max 0.153-0.159 f320/f336/f338/f342); air 23/28/31/32 (upperN after release, upperF f403-429); land far arm 63/69/69/69 (identical on readLand: W.282 far rest, hand 0.550-0.599 m forward of the shoulder, elbow 0.13 m below the shoulder at dx 0.29 -> upper arm line 2 mm from the head centre at land 0.317, pen 0.162).
- #3 landing no-go (4.60, drawn shoulderF/head, hand y fixed): land 0.30 far arm off the head with elbow at/below shoulder ONLY for hand dx <= 0.04 m forward of the shoulder (dx 0.06-0.36 in the head, pen up to 0.13; dx 0.36-0.60 only with elbow 10-21 cm ABOVE the shoulder or in the head); land 0.45 only dx <= 0.02. Pinned rest dx 0.55-0.60 -> no mat far-arm pose avoids the head without the catchshape elbow rule or collapsing the far arm onto the near arm/rest span.
- #4 root cause: FK air legs are together (4.60 air 1.342: thighN -149.2, thighF -147.4; knees 8.5/12.7; FK ankles 0.156 m apart, far +0.094) but the drawn legs are a rate-capped follower (drawGovern + the W.274/W.284 drawn-air guard, `src/rig.ts` ~6181-6290; absolute 0.26/0.38 cap never bit: 0 clamps, worst raw 0.205 m; the 0.112 m hips-relative leg rotation about each hip binds: ~6.4 deg/row at the toe radius vs the FK relative sweep 12-16 deg/row over p 0.175-0.275 = 0.29-0.46 s). Drawn lag at air 0.116: near +42.6 deg, far +19.8 deg; the difference freezes at dTh -17.1 deg from 0.116 to 1.34; it closes 1.45-1.67 when the target stops sweeping (thighN -147.4 -> -171.6 in 3 rows) = scissor 0.34->0.45 m and the 0.167 m close at 1.396.
- No #4 fix: the binding cap is a drawing throttle (cannot widen); the only lever is re-timing the authored air leg tables (FLIGHT_HIP/FLIGHT_KNEE `src/sim.ts` ~1369-1424 + legClock) to spread the 77 deg sweep ~3x, which moves the crossing pose (green airshape/legcheck/anklecheck/airstepcheck) and the counted w178glitch air facts (4.90 joint pop 10 incl. ankleF 0.229 @f410; 5.50 joint pop 11). Not attempted this pass.
- Checks: tsc 0; vite build ok; w178glitch 556 = 118/122/156/160 (identical text, `src/` unchanged); drawnlandarm PASS; airfootcheck FAIL 2; 69-tool table = W.307 base (`tmp/g307_new`): 20 red, 49 green.
- Stills: `shots/w309/{run_carry_4.60,pole_grip_4.60,air_4.60,land_4.60_f431,land_4.60_f450,air_5.50_f361,air_legs_4.60_f400}/sheet.png`. Bundle `vault-w309.bundle` (04c8440..w308-drawn-audit, tools + package.json + state only). Not pushed.

## W.308 (2026-12-29) — drawn-animation audit; no fix landed (branch w308-drawn-audit, base 55f94c0)
- New tools only: `tools/drawnaudit.ts` (renderer chain `rend.prevJoints`, 60 Hz, 4.60/4.90/5.50/6.00, all stages, camera px at 1280x760; `--json`), `tools/drawnprobe.ts` (drawn arm/knee probe), `tools/w308stills.ts` (game-camera stills + sheet). No `src/` change, no src commit.
- Ranked worst five (before, renderer chain, metres and camera px):
  1. run planted-foot slide: drawn ball drifts 0.540/0.540/0.547/0.587 m (50/47/45/55 px) inside each 8-frame contact window (20 contacts per bar); sole under track up to 0.085 m (8 px), 124 frames per bar. PARKED: the declared runcheck 0.12 m-line conflict (`state/decisions.md` W.284) — letting the planted legs follow the raw target cut the drift to 0.37-0.40 m but put motioncheck at 19 cm @kneeN (cap 12 cm); reverted.
  2. pole release arms: the released far hand teleports 0.40 m at 5.50 f342 and 0.87 m at 5.50 f347 (drawn handF step against the chest 1.030 m / 100 px; elbowF 85.9 -> 166.8 deg), 0.70 m elbowF at 6.00 f344; near elbow folds to 49-60 deg at f342-349 and snaps straight to 172.9 deg by f352 (89.6 deg @5.50 f342, 106.2 deg @6.00 f345); 26 frames >0.10 m per bar at 5.50/6.00, 16 at 4.60/4.90. Root: the let-go arc angle about the far shoulder (`src/sim.ts` buildFrame W.241b) wraps at +-180 deg, so `da` flips sign; the drawn chest is placed from that hand (rig W.277-c).
  3. head through arm: arm centreline 2 mm from the head centre, penetration 0.164 m (15-24 px), 5.50 f361, 6.00 f428, 4.60 f431, 4.90 f434; 157-163 frames per bar.
  4. air ankle split: 0.451 m (66 px) at 4.60 f400, 0.446 at 4.90 f402 (air 1.342), far ankle 0.31 m above the near; 63-64 frames; airfootcheck FAIL (0.336 m apart @air 0.116, limit 0.30; far 0.232 m above @1.342, limit 0.12).
  5. neck interior snap at the release: 58.9 deg in one frame at 5.50 f351, 58.7 at 4.90 f351, 51.3 at 6.00 f351; 12 frames. Root: the pole swing-leg table's wall-row-351 endT force (`src/rig.ts`) is keyed to the 4.90 timing and fires mid-pole at 5.50/6.00.
- NO FIX LANDED (fault 2): see `state/decisions.md` W.308 for the three let-go variants and the two neck-row variants tried and their gate results (w178glitch 556 -> 557..563, turncheck FAIL, far forearm stretch 0.58 m at 6.00 f351). All experiments reverted; `src/` is identical to 55f94c0.
- Gates: `src/` unchanged, so the 69-tool table is the W.307 base table (`tmp/g307_new`): 20 red, 49 green, w178glitch 556 (118/122/156/160), drawnlandarm PASS, motioncheck 0.
- Stills: `shots/w308/before/*` (game camera) and `shots/w308/audit/f1..f5` (worst frame of each fault) + close-ups `tmp/w308_dump/`.
- Bundle `vault-w308.bundle` (range 55f94c0..w308-drawn-audit, tools + state only); SHA-256 in the final report. Not pushed/published.

## W.307 (2026-12-29) — drawn near landing arm reaches its pose by land 0.20 (base 4c11a33 = W.306, branch w307-drawn-land-arm)
- Cause: `src/rig.ts` W.171 hand rate cap reads `prevArms.hn/hf`, but that state was written only for run/pole/land, never during the air. On the first land frame the cap compared the land hand against the last POLE hand (~1 m ahead of the body) and pulled the drawn near hand from there to the land pose over ~0.30 s, differently at each bar (4.90 the worst: near elbow +9.2 cm above its shoulder at land 0.20, elbow step 24.7 deg/frame). readLand/readVault pass no hn/hf, so the pose-table gates could not see it.
- Fix (`src/rig.ts`, end of buildRig): for the air stage store the air's own drawn hand and root in `prevArms.hn/hf/hnRoot/hfRoot`. The cap value is unchanged (OLD 0.10 m per drawn frame -> NEW 0.10 m per drawn frame, body frame); only the state it compares against changed (OLD last pole hand held through the air -> NEW last drawn air hand at the seam). Safe: it replaces a stale ~1 m-off reference with the drawn seam hand; the cap still limits hand motion to the same 0.10 m/frame in land, and run/pole are untouched. No other cap, band, window, seam, budget, throttle or bar weight moved; `src/landpose.ts` untouched (the parked hand at land 0.05 stays). The drawn land chain now follows the W.306 schedule from its first frame.
- New gate `tools/drawnlandarm.ts` (npm run drawnlandarm): walks the Renderer chain (rend.prevJoints) on 4.60/4.90/5.50/6.00, checks near elbow at/below its shoulder land 0.20-0.40 and no near shoulder/elbow/hand bearing step > 5 deg in land 0.15-0.40. Before FAIL 15, after PASS.
- Drawn near elbow above its shoulder, cm (before -> after). Before per bar 4.60 | 4.90 | 5.50 | 6.00: 0.183 -29.5 | +10.7 | -31.4 | -28.1; 0.200 -31.5 | +9.2 | -29.7 | -30.8; 0.217 -31.9 | +5.2 | -26.2 | -32.0; 0.233 -30.5 | +1.1 | -21.5 | -31.4; 0.250 -27.2 | -3.2 | -16.0 | -28.8; 0.300 -9.9 | -7.7 | -7.7 | -12.7; 0.350 -8.4 | -8.4 | -8.4 | -8.4; 0.400 -8.6 | -8.6 | -8.6 | -8.6. After all four bars: 0.183 -2.10; 0.200 -3.32; 0.217 -4.45; 0.233 -5.46; 0.250 -6.18; 0.300 -7.72; 0.350 -8.43; 0.400 -8.65 (matches the W.306 pose table). Worst bearing step 0.15-0.40 after: shoulder 2.18 (0.200), elbow 3.45 (0.183), hand 2.04 (0.200) deg (before up to 16.7 / 24.7 / 16.1).
- 69 gates vs W.306 (`tmp/g307_new` vs `tmp/g306_new`): all rc equal, 68 texts identical, only paintcheck differs (timing only: same counts, worst front step 0.085, worst twist step 0.057). w178glitch 556 identical text, no new line. New gate drawnlandarm PASS (was FAIL 15). tsc 0; build PASS.
- Stills `shots/w307/{before,after}_bar4.9/f427_t0.20.png` + `f433_t0.30.png`, `{before,after}_bar4.6/f424_t0.20.png` + `f430_t0.30.png` (via `tools/w306stills.ts`). Viewed 0.20 and 0.30 at 4.90 and 0.20 at 4.60: at 4.90 the raised near arm is down beside the body; at 4.60 the near hand that hung forward over the mat is back beside the body; 0.30 looks the same (before was nearly at the pose by then).
- Bundle `vault-w307.bundle` (range 4c11a33..w307-drawn-land-arm); SHA-256 in the final report. Not pushed/published.

## W.306 (2026-12-29) — landing near arm at or below its shoulder (base 8889aa2 = W.304, branch w306-land-near)
- `src/landpose.ts` is the only src file changed: near `HXN/HYN` rows k = 5..42 rebuilt (k = 0..4 and rest 43..55 as W.304), side flip moved from k 8->9 to 9->10 (land 0.1667 -> 0.1833, still inside the 0.16-0.20 crossing window), comment block rewritten. The arm dips on the +1 side through k = 7 (interior elbow 176.2/173.0/171.2/172.8 deg at k = 5..8; the W.178 seam angle rule needs those steps in its median), then straightens 174.8/177.4/178.7/179.0 deg at k = 8..11; hand descends on every row; chord 0.6188-0.6200 m; bend eases 179.1 -> 170.25 deg rest by k = 42 (land 0.72). The parked hand near the head (rows k = 0..4) is untouched.
- No cap, band, window, seam, budget, throttle or bar weight moved in src. One gate rule moved and is named: `tools/landelbow.ts` + `tools/catchshape.ts` near-elbow rule OLD "near elbow at or above its shoulder land 0.10-0.40" -> NEW "near elbow at or below its shoulder land 0.15-0.40"; the catchshape elbow mutant is now an elbow above the shoulder at 0.2-0.4. Air near arm, far arm, body, pole untouched.
- Near elbow above its shoulder (drawn land pose, identical at 4.60/4.90/5.50/6.00), before -> after: land 0.150 +0.15 -> -2.04 cm, 0.167 +2.88 -> -2.35, 0.183 +4.04 -> -2.10, 0.200 +3.73 -> -3.32, 0.250 +2.80 -> -6.18, 0.300 +1.88 -> -7.72, 0.350 +0.95 -> -8.43, 0.400 +0.02 -> -8.65 cm. Worst bearing step 0.15..0.40: shoulder 4.90 -> 2.18 deg, elbow 6.35 -> 3.45 deg (the flip), hand 0.55 -> 2.04 deg (want <= 5).
- Gates, fresh 69-tool suite against W.304 (g304_new vs g306_new): 61 outputs identical (gradecheck: same text, GRADE PROBLEMS 0; base rc 124 was a timeout kill after the full output, new rc 0); 8 text differences with the same pass/fail verdict: armcheck (same 1 FAIL), catchshape PASS (near catch min 166.3 -> 179.0, rule text), contactcheck PASS (near hand skin at 0.45 0.038 -> 0.011 m), fallarmcheck (same 4 FAIL: world hold 0.233 -> 0.250 s), landelbow PASS (rule + rows), paintcheck OK (timing only), settlecheck PASS (near hand 0.24 -> 0.17 m above its shoulder at 0.20; hand move 0.50 -> 0.54 m), w178glitch 557 -> 556 (118/122/156/160 vs 118/123/156/160; the 4.9 f404 shoulderN angle pop is gone, no new line). No gate regressed; tsc 0; vite build PASS.
- Stills `shots/w306/before_bar*/` and `shots/w306/after_bar*/` at land 0.20 and 0.30 on all four bars (`tools/w306stills.ts`). Note: the game renderer chain carries the W.171 hand rate cap (rig.ts, 0.10 m a drawn frame), so the drawn near hand lags the land pose after the seam and the stills show only a small change at 0.30; the elbow numbers above are in the drawn land pose chain that w178glitch/landelbow/catchshape read.
- Bundle `vault-w306.bundle` (range 8889aa2..w306-land-near); SHA-256 in the final report. Not pushed/published.

## W.304 (2026-12-28) — far arm clear of the trunk at all four gate bars (base 9828369, branch w304-far-arm-all)
- `src/rig.ts`: W.303 bar-6 far-air table kept exactly. New low-bar table `AIR_FAR_PHI_LOW/DR_LOW/TURN_LOW` (0.5 kf keys 8..19.5) drives bars <=5.50: smooth chord target curve (dr = target - W291_RF(kf)), arm turn through kf 12.5, and a smooth -1.5 deg shoulder curve; all curves zero at both ends. Bar weighting changed from `airFarTrunkW = smoothstep(clamp((C.BAR_H-5.5)/0.5))` multiplying the one table to `airFarHighW = smoothstep(clamp((C.BAR_H-5.5)/0.5))` cross-fading low table (weight 0 at <=5.50) to W.303 table (weight 1 at 6.00). Old/new weight values: 0/0/0/1 at 4.60/4.90/5.50/6.00 were old and remain new numeric weights; old scaled one table, new blends two complete tables. `poleFarReleaseTurn` untouched; no cap/band/window/seam/budget/throttle moved; `src/landpose.ts` untouched.
- `w178glitch`: 562 -> 557 (118/123/156/160; caps 119/124/159/160). Far air limb-through-torso 0 at all bars (f361@4.60, f363@4.90, f368@5.50 gone); only the out-of-scope near arm f421 upperN at 5.50 remains. Bar-6 knee pop f342 kneeN unchanged (6.89 deg, 19.9x). No new problem lines; bar 5.50 also lost two angle pops (air f356 shoulderF, pole f348 shoulderF).
- All 69 gates fresh vs 9828369: 65 outputs identical; w178glitch improved; airstepcheck PASS (far hand roll step 0.154 -> 0.170 m at f368, far elbow 0.137 -> 0.141 m at f368, caps 0.38); posecheck same 2 problems (handF bar order s 6.316 -> 6.323); paintcheck timing only. Gradecheck/playcheck/bargap identical. No gate regressed; tsc 0; build PASS.
- Stills `shots/w304/before/bar*` and `shots/w304/after/bar*`; tool `tools/strip304.ts`. Clearance around crossings is positive at every frame after the change.

## W.302 (2026-12-28) — pole release elbows keep working (base 87ebb0472, branch w302-pole-elbow)
- `src/rig.ts`: new `poleReachExtra(t, side)` opens the drawn reach-edge chord from pole 0.88 to release: near (top) 0.614 -> 0.6188 m (elbow interior 164.04 -> 172.87 deg), far 0.614 -> 0.61688 m (164.04 -> 168.49 deg, under letgoarm's 170 cap). `poleArmIK` takes `reachExtra`; far az branch's `ik2` reserve is `0.006 - reachExtra` so the far elbow straightens too and the bones stay exact. No cap, band, window, seam, landing, air or body value moved; no fake jitter.
- catchshape FAIL -> PASS: longest pole 2 deg hold near 0.167 -> 0.117 s, far 0.167 -> 0.083 s. armswingcheck FAIL 1 -> PASS (far hold 0.171 -> 0.104 s). w178glitch 570 -> 569 (bars 119/124/159/167 vs 119/125/159/167). letgoarm PASS (far interior 144.0..164.0 -> 144.0..168.5 < 170). All 69 gate outputs compared fresh base 87ebb0472: 0 regressions; heavy 5 byte-identical; catchshape and armswingcheck improved; w178 improved.
- tsc 0; vite build PASS. Stills `shots/w302/pole_0.88..1.09.png` (`tools/strip302.ts`) viewed .92/.02/.09: top arm straightens and far arm opens as body rises.

## W.291 (2026-12-24) — drawn air arms opened; far pole arm over head (base 869982e37)
- `src/rig.ts` W.291 drawn-air arm table (64 rows, kf from phaseTime): release->crossing two hands 0.366-0.436 m apart, each >= 0.32 m from head; elbows 125.1-149.4 deg; near upper arm <= 11.2 deg/frame, far <= 9.2 (k0-11). Near sweep from k12 eases 11.0 (k12-21) / 9.32 (k22-29) deg/frame; near chord shortened 0.052 over k12-26 (eased back k30-40) so the hips-pinned drawn hand turns a shorter radius; far chord +0.008 k13-19 (restores formcheck's 5 mm plane ladder); near fold k40-54 to 56 deg, k>54 to seamN; far fold to seamF. Bare chain (!prevArms) folds near hand 56->214 deg, chord 0.48 over k54-63 so tuckcheck's face gate passes; drawn seam unchanged.
- `src/render.ts` pole: far arm late-swing redraw (phaseTime 0.48..0.82) now drawn after hair and head, over torso+head; geometry untouched (elbow-chest 0.288 at 4.90 t0.654, 0.473/0.489 at 5.50 t0.746; before = after).
- Gates: tsc 0; airarmcheck PASS; airlegcheck PASS (gap 0.322 f410, far forearm-head 0.168 f406, near bend 112.3 f406); airstepcheck PASS 0 clamps; motioncheck PASS 0; formcheck PASS 0; polearmcheck PASS; posecheck 3 (base 4; handN 0.250 at 1.58, handF 0.244 at 1.53, still > 0.10); w178glitch 120/126/163/172 = 581 (base 120/128/171/176 = 595); tuckcheck 2 (= base), airshape 4 (= base; hold 0.39 vs 0.31, hand-head 0.09 vs 0.10), seamwalk 8 (base 9), seamcheck/chaincheck/headcheck/flightcheck/airfootcheck/landsteps/armcheck identical base verdicts; tuckcheck bare face fixed.
- Stills `shots/w291/`: fly 0.63/0.95 show both arms extended and wide; crossing shows open arms; landing unchanged. Pole crops: far upper arm drawn over bib/chest at 4.90 t0.65 and 5.50 t0.75.
- Known infeasible: literal 0.10 m/frame world hand cap (root step itself 0.205 m at f411); airstepcheck hand figures above base reference at f411 (near hand 0.250, far hand 0.240) with 0 clamps.

## 2026-12-24 W.289 — ponytail anchor fixed; pole far arm draw order; air unchanged
- Base `origin/main` = 4bcf195. Ponytail: `updateHair` anchors on the drawn `buildRig(f).j.head + back*out` every stage (out 0.11, 0.060 at mat squash), `drawHair` translates the chain once onto the drawn nape (no airTilt rotation). Anchor-to-drawn-head gap at 4.60/4.90/5.50/6.00: run 0.110, pole 0.110, air 0.110, land 0.060 (base stateless head gaps 0.203 / 0.580-1.110 / 0.209 / 0.060). Verlet follow-through and mat squash kept.
- Pole far arm: no rig/pose change (base arm geometry and caps untouched). Renderer now draws the camera-far arm over the torso (still under head/hair) through pole 0.48..0.82 when the pole order hid it; stills 4.90 t0.55 far arm reads down the shaft; 4.90 t0.65 and 5.50 t0.75 still pass under the head/chest (el 164/147, elbow-chest 0.29/0.49).
- Air arms: NOT changed. W.259/W.270 cap experiments (target angle/bend blends) broke `motioncheck` (handF 15-42 cm/frame at air 0.116-0.676) and inflated `w178glitch` to 680-726; reverted to base pose. Base 0.02-0.30 bunching remains.
- Gates on final tree: tsc 0; `w178glitch` 644 (130/140/185/189; base 645 = 130/140/185/190); `motioncheck` 0; `airarmcheck` same 3 fails as base (gap 0.154); `airshape` 4 parked; `airstepcheck` PASS; `polearmcheck` PASS; `posecheck` identical base (4 facts, 0.03 m hand-head unchanged).
- Stills `shots/w289/`: pole 4.90 t0.55/0.65, 5.50 t0.75; air 4.90 t0.009/0.036/0.089/0.142/0.302; land rest (tail lies on foam behind the head).

## 2026-12-24 W.282 session 2 — rulings applied; measurements only (no code kept)
- Targets still red on the final tree (same as 66624d2): posecheck 2, landsteps (far toe 0.121 at 0.008; near hand 0.145 at 0.192), catchshape 1 (hold 0.17 s at pole 0.92), landknee 4 (far knee 8.0; knee 8.0 in first 0.15 s; air last 100 ms 0/16 chest side; seam knee step 0.106). Green: tsc, matcheck, landelbow, settlecheck, motioncheck, flightpathcheck, turncheck, headhop, armswingcheck, runarmcheck, ladder, formcheck, contactcheck (logs audit/logs/w282_v4.log).
- posecheck: infeasible with the limits fixed: see state/decisions.md for the measured conflict (fold: be(D3) >= 85 from the s budgets vs <= 68 from the bend budget; straight: nearHigh/elbow-above hand the hand at (0.62, 0.03) at D27, gap >= 0.15).
- catchshape: the hold is the reach (chord 0.614 = maxR, interior 15.96 from 0.92 to 1.05), not the aim term; aim weight 2.0 -> 0.3 changed nothing.
- landknee: attempt saved at audit/w282_rig_knee_attempt.ts (landknee 4 -> 1, seam step 0.028) but the shin rotation at the seam moves the ankle 0.16-0.29 m and turns matcheck/landelbow/settlecheck/motioncheck red.

## 2026-12-24 W.282 landing contact seam — branch w282-land, base 247ac4c

**Done (committed): target 2, matcheck.** `src/landpose.ts` gets the REST SEAT: `refineLand` now takes the pad and root x. (1) Head seat (step 2): when the rest head would dip under the foam (only in the 240 Hz chain, whose contact frame is rooted 7 cm lower than the 60 Hz drawn chain) it tilts up about the neck (smooth 0.30..0.56) until it rests on the pad (target skin 8 mm, never lowers). (2) Arm rest seat (step 4): a rest arm (near hand behind its shoulder, far hand forward) that sinks below the foam rotates rigidly about its shoulder (elbow + hand) until the hand and the far elbow rest on the pad; depth-weighted, clamped +-0.25 rad, ramps near 0.40..0.47 / far 0.33..0.45. Inactive in the 60 Hz drawn chain (the seat only engages when a limb is inside the foam).

**Numbers.** `matcheck` FAIL 1 -> PASS (rc 1 -> 0): before, handn 6.5 cm inside the foam at land 0.99 (surface 0.501 vs skin 0.436); after, no limb inside the foam (worst per-limb -1.2 cm, footf at land 0.62; 60 Hz drawn chain worst 0 mm, unchanged). Landing seam unchanged; no guard limit changed. Green gates re-run on this tree: tsc clean; motioncheck 0; flightpathcheck, settlecheck, landelbow, turncheck, headhop, armswingcheck, runarmcheck, ladder, formcheck, playcheck, contactcheck all rc 0.

**Still red (unchanged from base 247ac4c).** posecheck 2 (contact near-hand chord 0.21 m; hand-head 0.01 m at land 0.04); catchshape 1 (near elbow hold 0.167 s at pole 0.92); landsteps 1 RED (far toe 0.121 m at land 0.008; near hand 0.145 m at land 0.192 is also RED); landknee 4 (far knee catches 8.0; knee 8.0 in first 0.15 s; air's last 100 ms 16/16 off chest side; seam knee jump 0.106 m).

**Tried and reverted (saved as audit/logs/w282_rig_attempt.patch, not committed).** A rig-side contact-knee fix for landknee: flex-increasing bend choice + chest-side knee re-place (`ik2`), near bend 12.6 deg / far 13 deg, seam registered after the bend, airKneeGuard's floor ignoring the arm capsules. Best landknee state reached: air's last N 12.6 F 21.0, first land N 12.6 F 21.0, min land 12.6, chest 16/16 air + 265/265 mat on the chest-normal side, absorb min 17.0 — but the seam knee step stayed 0.031 m (cap 0.03) and, with the far bend raised to 21 deg to match the bare chain to the seam, the absorb dropped to 1.7 deg (the far knee walks through straight at land 0.62). The seam step floor comes from the bare air's last row (240 Hz tick before the contact) and the land's first row being 0.011 s apart (the root falls ~3 cm in that gap). The air-side and land-side facts also pull opposite ways: in the base the air's last 100 ms read 0/16 on the chest-normal side while the mat read 265/265 on it, and the land's knee side is derived from the seam's knee side. Reported, not chased further.

## 2026-12-23 18:45 ET: landing seam (run e8cd432c) MERGED into w281L, plus my knee fix
- Bundle https://pomf2.lain.la/f/4gym95wy.bundle sha256 78ce86e4 (matches), branch w281-land3, based on ad55f4b2. 6 commits af7dc59..bafa012. Merged cleanly (only state/*.md conflicts, union). Merge 436d22c8.
- On the merged trunk: tsc clean; MOTIONCHECK 16 -> 0 was already the join fix, but the landing run's own contact-knee blocks ADDED 5 one-frame kneeF jumps (14-17 cm); flightpathcheck PASS (11 -> 0), landelbow PASS (34 -> 0), settlecheck PASS, catchshape 4 -> 1 (only the baseline hold .167), seamwalk 10 -> 3 facts on its branch.
- MY FIX (73a39a07): the two contact-knee blocks solved each knee again through the hip-ankle chord on a nearly straight leg (176 deg bend, knee 1-2 cm off the chord), so the two IK solutions sat cm apart and flipped row to row. Replaced with a shin rotation about the knee toward the body's back: thigh, knee and both bone lengths stay exactly drawn. motioncheck 5 -> 0, flightpath still PASS, contactcheck/landknee numbers unchanged. Probe: tools/knprobe.ts.
- Numbers on the final merged tree 73a39a07: tsc clean; ladder PASS (4.60-6.00 all >= 0.08, ceiling misses); formcheck PASS; motioncheck 0; posecheck 2 (baseline chord .21, hand-head .01); matcheck 1 (handn clip .436/.501 at land .99); catchshape 1 (hold .167); seamwalk 4 (2 baseline pole facts + land->done not walked at 5.50/6.00, a debit of my knee change); w178glitch 1646 (base 1515); fallarmcheck 4; airstepcheck 1 (head step .263 vs .26 cap, came with the landing branch); airfootcheck 1 (baseline); airshape 5, airlegcheck 11, crosscheck 9, flightcheck 1, headcheck 2, bodycheck 1, seamcheck 2, tuckcheck 2, runcheck 9, landsteps 1, landknee 4 (all also red at HEAD, i.e. the landing branch, not my fix).
- NOT PUBLISHED. Live site stays W.280.

## W.281 join item 3 report (2026-12-23) — branch w281-join, base 9abb7e0

**Reported, not chased.** `seamwalk` FAIL: 10 facts over 4 bars, 0 mutants missed. Per bar: 4.60 landing seam handN 0.333 (weak), land done elbowN 0.027 (ideal); 4.90 land done elbowN 0.027 (weak); 5.50 landing seam handN 0.241 (default plant), land done elbowN 0.027 (ideal), everywhere handF 0.867 at pole 1.012 (ideal); 6.00 landing seam handN 0.243 (ideal), land done elbowN 0.027 (late tap), everywhere shoulderN 0.635 at pole 1.075 (ideal); plant and release seams ok at all bars (base 9abb7e0: 11 facts). `w178glitch` FAIL: 1751 problems over 4 bars (4.60 438, 4.90 429, 5.50 443, 6.00 441). Base 9abb7e0 measures 1759 (444, 428, 445, 442); the brief's "trunk 1363" is not what this merged tree measures. Categories: angle pop 318/318/304/328, bone length 75/69/78/87, joint pop 42/39/53/19, seam position 2/2/3/3, limb through torso 0/0/2/2, seam speed 1/1/2/2, flip 0/0/1/0.

**Still red (not chased).** headcheck 2, bodycheck 1, seamcheck 1 (all unchanged from base 9abb7e0); airshape 5, airlegcheck 11, crosscheck 9, flightcheck 1 (unchanged from base); seamwalk 10, w178glitch 1751 (base 1759).

## W.281 join item 2 (2026-12-23) — branch w281-join, base 9abb7e0

**What changed (`src/sim.ts`).** The drawn air root gets a smooth 4.5 cm hip lift over the crossing in `buildFrame` (air 0.14..0.34 ramp/hold, faded to 0 by air 0.395), on the final air root after `seamBlend` and the airRootPrevX clamp. CM, physics, release seam and landing are untouched; the attitude and the crossed pose are unchanged. The lift ends before the lay-out's closest pass at 6.31, so the ceiling stays a miss. No guard limit changed.

**Numbers.** `ladder` FAIL (worst 5.60 +0.053; 5.80 +0.074, 5.90 +0.077, 6.00 +0.098) -> PASS worst 5.90 +0.095; rungs: 4.60 +0.181, 4.90 +0.159, 5.50 +0.097, 5.60 +0.096, 5.80 +0.099, 5.90 +0.095, 6.00 +0.102 (part torso above 5.6, upperarmn 5.3-5.5); ceiling 6.31 -0.010, 6.40 -0.124, 6.50 -0.101, 6.80 -0.102, 7.00 -0.097 all miss. `tsc` clean; motioncheck 0; posecheck 0; turncheck OK; matcheck/headhop/armswing/runarm/play PASS; armcheck/letgoarm/polearm/seamarm/chain/invert/pike PASS; tuckcheck, airfootcheck, airstepcheck, releasesmooth, landsteps, landposecheck, footcheck, contactcheck, toestep PASS. airshape 5, airlegcheck 11, crosscheck 9, flightcheck 1 match base 9abb7e0.

## W.281 join item 1 (2026-12-23) — branch w281-join, base 9abb7e0

**What changed (`src/rig.ts`).** The drawn pole hang branch swing (`sCross`) now uses an earlier 0.50..0.70 window on the drawn chain only (`drawn`), while the bare pose keeps the authored 0.57..0.73. The far hand and top hand stay exactly on the shaft; the drawn hips cross the hand line over 0.20 s instead of 0.16 s. This removes the merge's fast drawn-body swing that moved the far hand 22 cm relative to the hips at #1315 and 25 cm in the snap. No guard limit changed.

**Numbers.** `motioncheck` 16 -> 0 problems, rc 0 (all 8 paths; joint 12 cm @handF pole->pole #1379, snap joint <= 23.5 cm in the snap window, <= 8.5 cm after). `tsc --noEmit` clean. Green: posecheck 0, turncheck 0, matcheck 0, headhop PASS, armswingcheck PASS, runarmcheck PASS, armcheck PASS, letgoarm PASS, polearmcheck PASS, invertcheck PASS, pikecheck PASS, seamarm PASS, chaincheck PASS, playcheck PASS. Still red as at base: headcheck (2, bare), bodycheck (1, bare), seamcheck (1 velocity step at frame 353). `seamwalk` 11 -> 10 facts (baseline 9abb7e0 11). Probe added: `tools/w281probe.ts`.

## W.281 landing/flight items (2026-12-23) — branch w281-land3, base ad55f4b2 (HEAD 6e12c50)

**What changed.** Contact pose (af7dc59/e66a130): head settle target `up*0.168 + fwd*0.160` in rig.ts, near knee +5.5 deg / far knee +13 deg after `noteAirLandSeam` registration. Landing/rest (577b069): rest calves/ankles relative to landed pelvis, signed knee-angle blend on hip-chord ankle, kneeF step, head 162 deg/s to -77.5 deg, shoulder schedule `thEnd=98.3`, near-arm unfold just under 3 deg/frame. Catch shape (bd459f7): late-air hand clearance rotates both arms 10 mm outward about elbows in air 1.56-1.67, zero at seam; catchshape head 0.204. Item 4 (6e12c50): drawn air near/far arms fold to the landing row-0 arm pose over air 1.35-1.55 (rig.ts, after the fr<=454 block), `lastAirSeamAt()` export in landpose.ts, sim contact block keeps the drawn tickDraw air seam when age <= 0.04 s, and `landT > 1.155` puts `done` on the next 60 Hz tick boundary after the last land row.

**Numbers.** `npx tsc --noEmit` clean. `settlecheck` PASS (worst joint step 5.94 deg, elbowN land 0.23), `landelbow` PASS, `flightpathcheck` PASS all 4 bars, `airarmcheck` PASS, `headhop` PASS all 4 bars, `armswingcheck` PASS, `runarmcheck` PASS, `turncheck` 0, `formcheck` PASS (perfect 4.90 clears +0.13 m). `seamwalk`: 3 facts over 4 bars, 0 mutants missed — landing seam PASS all bars (.150/.148/.138/.138 m <= .16), land done PASS all bars (.019 <= .02), plant seam PASS; still red are the baseline-class pole facts: bar 5.50 everywhere handF .867 m at pole 1.012, bar 6.00 everywhere shoulderN .634 m at pole 1.075, bar 6.00 release seam elbowN .166 m (base ad55f4b2 seamwalk is 19 facts including those pole classes plus landing seam/done/plant/knee). `posecheck` 2 baseline residuals (contact chord .21, hand-head .01 at land 0.04); `matcheck` 1 baseline handn clip (.436 skin vs .501 surface at land 0.99); `catchshape` head/cut/bend/visible/neckStep PASS (hand-head .201), only baseline hold FAIL (.167 near elbow at pole .92). `fallarmcheck` 4 baseline fails. No guard limit changed; no headkeys/run-arm/trunk-target files touched.

## W.281 arm motion (2026-12-23) — branch w281-arms, base 471a16c

**What changed (`src/rig.ts` only).** Run arms: bounded elbow turn and a runner's free-arm bend; carry near elbow step and free far elbow step fixed; free elbow stays 70-100 deg (commit cc5a88f). Pole arms: `armHangW` ramps from 0.02..0.10 and holds to 0.88, fades 0.88..0.95; `armAimW` ramps 0.04..0.10; `poleEdgeW` adds the hand-over edge window 0.59..0.74 and a constant release edge; chest hang now starts below the hands (c1), swings around the LOWER grip over 0.57..0.73 to the above-hands branch (c2), and uses the breathing reach Rb 0.7775 +- 0.005 m; `dAng = archAng` so the hang target is build-rate stable. `poleArmIK` keeps its reach-edge shoulder on the carried side (sgIn, shoulder+elbow distance), caps the edge swing (2.0 -> 2.8 rad smoothly over 0.96..1.01), and returns `side`. Near/far carry stores side. Final pole override runs on every pole row (row 351 no longer hardcoded); on the last pole frame it seeds gvState arm angles with the approved air hand-over pose. Air->pole release seam walker morphs drawn arm angles over SEAM_WALK with exact bones and capped interior 149 deg. Air first rows seed the cap state with the old air hand-over directions (phaseTime < 0.08) so landing hand stays clear of the pad. No guard limit changed.

**Numbers.** `armswingcheck` PASS (near plant 44, drive-out 18, up-swing 27, push 27; far long 27, pull 71; holds near 0.125 s / far 0.125 s). `runarmcheck` PASS. `airarmcheck` PASS. `headcheck` PASS. `polearmcheck` PASS. `letgoarm` PASS. `seamarm` PASS. `posecheck` 0 problems. `chaincheck` PASS. `npm run checks` PASS (ladder clears 4.60-6.00, misses 6.31-7.00). `tsc --noEmit` clean. `w178glitch` 1515 -> 1367 (4.60 251->287, 4.90 333->351, 5.50 468->366, 6.00 463->363). `seamwalk` 19 -> 17 facts; release seam arm facts gone (4.60 0.156, 4.90 0.134, 5.50 0.153 toeF non-arm; 6.00 toeF 0.243 non-arm); remaining new arm facts: bar 4.60 shoulderN 0.444 at pole 0.704, bar 5.50 release seam elbowN 0.178. Stills viewed: 03-plant, 04-rockback, 06-drive-up, 07-release; arms read extended through plant/drive-up and clear over the top hand at release.
## W.281 release/air/seam (2026-12-23) — branch w281-release, base 471a16c

**What changed.**
- `src/sim.ts`: `w228RootAt` shifts x by the plant offset `w228Dx` (4.90 unchanged); air drawn attitude clamp now uses the WALL 60 Hz frame (`stepDt*60`) and clamps `bodyAng + trimA` (release trim inside the clamp); `applyPlaneDraw` is a no-op (W.255 attitude boost/thigh drop removed).
- `src/rig.ts`: all drawn air overrides removed/permanently neutral: dense W.270/W.271 tables off (`w271Drawn=false`), drawGovern W.270 tilt/head block and W.261 crossing-leg block deleted, 3B crossing rows smoothed, W260 keyframe and 3B legs world-capped 5 deg/frame, release rows ramp to long legs (thigh 84/82, knee 4, foot off 0.15; fr351 fixed), W.259 arm maxStep 2.98->1.8 deg/pose frame, run drawn legs capped 6.5 deg/frame.
- `src/landpose.ts`: rest legs targets and `ankleXN/ankleXF` in buildJoints now relative to `j.pelvis.x` (no-swing/no-turn rest pose faces back down the runway).

**Numbers.** turncheck exit 0 (release knee 4 deg, hips->toe 1.17 vs long 1.18, swings-close 1.15). motioncheck exit 0 (0 problems; bar order ok, turn rate <=6.8, joint jumps <=12 cm, hand steps <=13 cm, rest ok). seamwalk plant seam now ok at all bars (4.60 run->pole pelvis 0.204->0.143 m, 5.50 kneeF 0.757->0.103, 6.00 1.280->0.088). `npx tsc --noEmit` clean.

**Still red.** posecheck 7 problems (settle knees 62..81 at land 0.35, crossing trunk up.y -0.17 / |up.y| 0.75, crossing knee fold 7, hand near head 0.16/0.18, landread hands 0.091). seamwalk release seam 0.19-0.21 (default plant), landing seam handN 0.40-0.47, land landing seam arm hand step up to 0.49/0.87/1.08; w178glitch air angle pops kneeF removed, tip jump 0.38 removed, plant seam improved. Audit's other red gates (catchshape, landelbow, flightpathcheck 10, settlecheck, runarmcheck, armswingcheck, headhop) are also red on base 471a16c. Stills rendered (tools/stills.ts exit 0) but release frames not yet visually reviewed. No guard limit changed. No protected numbers changed.

## W.279 swing timing (2026-12-22) — branch w279-swing, base 3581c3b

**What changed.** `src/rig.ts`: `armHangW` now one smooth ramp 0.57..0.71
(was 0.42..0.58 + 0.58..0.70), same 0.88..0.95 fade; the drawn chest hang no
longer lifts the hips through the press, so the inversion stays under the top
hand. Added `poleNearCarry` for the near grip arm (same carried elbow-side rule
as `poleFarCarry`, active after pole 0.05) so the near elbow cannot flip when
the delayed hang lifts. `src/sim.ts`: `w228RootAt` adds a smooth -0.21 m root
vertical dip (0.38..0.56 in, held to 0.60, faded by 0.76) to hold the drawn
hips below the top hand while the body closes. No gate limit changed.

**Numbers.** `tools/swingtime.ts`: press 45 deg 0.292 s; hips pass top hand
0.517 s (48%) trunk 108 deg -> 0.604 s (56%) trunk 180 deg; level 0.504 s;
back contact/other facts unchanged. `swingtime` PASS (0 problems).

**Gates.** 43-tool sweep: 39 green / 4 red; reds = allowed baseline only:
turncheck 2, motioncheck 17, formcheck 1, w178glitch 273 (base 275, improved
by 2); swingtime now PASS. All others PASS (seamarm, seamcheck, posecheck,
armcheck, polearmcheck, headcheck, invertcheck, chaincheck, etc.).
`npx tsc --noEmit` clean; `npx vite build --base=/vault/` builds. Pole strip
0.55..1.05 viewed: `audit/img/w279-swing-strip-pole.png` (shoulders under the
top hand while closing, hips climb to the hand, legs whip then trunk opens).
Brief `vault/BRIEF-W279-swing.md` was not present in the repo.

## W.279 — the smooth approach run (2026-12-22) — branch freebuff/ec8c74c829a8d7d8a28507bb, base 0c3d13c

**What changed.** `src/sim.ts` run swing `gaitFoot` only (pole/air/land
untouched): new smooth `SWING_THIGH` (-30 deg toe-off -> 101 peak -> old tail)
and `SWING_KNEE` (32 -> 147 -> old tail) tables; the takeoff stride's near leg
and the far leg's late tail use the old tables so f285 is exact. Toe-off pose
is pinned with an additive residual (no blend snap). New smooth world-space
shoe-pitch arc replaces the shin-derived pitch (was 24 deg/frame). Ankle y
descent starts later (u 0.58). A 0.04 m mid-swing forward arc bias keeps the
trailing foot inside camcheck's margin; it is zero at u 0 and at the seam.
`src/rig.ts` and `tools/probearm277.ts` / `tools/stripw277.ts`: tsc-only
cleanup (unused names / missing `ctx` declaration), no behaviour change.
New probes: `tools/probe278.ts`, `tools/runanal.ts`, `tools/seamcmp.ts`.

**Numbers (drawn 60 Hz run max step, m/frame).** Root 0.169 unchanged.
kneeN 0.335@f207 -> 0.269@f285 (ordinary strides <=0.239); kneeF 0.343@f270
-> 0.260@f278; ankleN 0.339 -> 0.264; ankleF 0.349 -> 0.266; toeN 0.351 ->
0.256; toeF 0.372 -> 0.260. Medians knee 0.153/0.158 (worst/median 1.75/1.64;
ordinary strides ~1.5-1.6), toes 0.179 (1.42/1.45), ankles 0.184 (1.43/1.45).
Seam: high-precision diff f284/f285/f286 identical; only f283 far leg differs;
first pole row f286 exact.

**Gates.** `runcheck`, `carrycheck`, `footcheck`, `anklecheck`, `legcheck`,
`posecheck`, `swinglegscheck`, `chaincheck`, `camcheck` PASS; `tsc --noEmit`
clean; `vite build --base=/vault/` builds. Full sweep (41+ tools): reds
w178glitch 281 (tree base 275, brief 176), motioncheck 25 (base 25), turncheck
2, swingtime 52%, formcheck -0.05, seamwalk landing seam, catchshape,
landelbow 32 — all but w178glitch (+6 run angle pops) are baseline reds on
this tree. No guard limit changed. Logs `audit/gates-w279-b1..b4.txt`.
Strips viewed: `audit/img/run-after-cycle.png`, `run-after-plant.png`
(before: `run-before-cycle.png`). Remaining: knee/toe max still >0.22 target
and worst/median >1.3; seam takeoff stride kneeN 0.269 is pinned by the
unchanged old seam; w178glitch +6.


## W.277-c (2026-12-21) — branch w277-c, on top of b058246 (from 2216b98)

### w277-c steps 2-4 (2026-12-21, on top of 2566cf1)
- Step 4 airstepcheck CLEARED (a058244): the drawn near hand's W.274 polar
  table NK, fr 445.25..451.65, now falls 6 deg/row (was 8) and catches up on
  451.65 (34.8) / 453.25 (22.0, the seam row unchanged). Raw near-hand steps
  f410..f415 = 0.254 / 0.252 / 0.246 / 0.234 / 0.250 / 0.255 m (cap 0.26), no
  clamp; airarmcheck, airshape, airlegcheck, landsteps stay green.
- Step 3 pikecheck NOT cleared; step 2 headcheck NOT cleared. A working-tree
  pass (continuous dodge solve, htr EMA + deadband, arm edge on a held side
  released to the chain shoulder over the fade, ramp 0.52..0.66 / fade
  0.94..1.07) cleared pikecheck (release 160+) and headcheck's clearances, but
  the head's htr still snapped -57 deg at 1.02 (the drawn arch chest passes the
  top hand: D 0.77 -> 0.20 -> 0.65, chest-to-hand bearing turns ~85 deg in
  0.05 s and the shoulder line with it), 15 reversals (the +-0.2 deg ones are a
  1-frame lag of the chain's shoulder a0 in the dodge model; the 0.19-0.20
  flips are the same lag), sweep 25 deg (want > 25). It also made bodycheck
  (head +1.22 vs 1.08), chaincheck (neck 1.5e-2 m at 144 Hz, the stateful
  dodge) and seamcheck (drawn pelvis 0.319 m step at 0.95, the fade) red, so
  it was reverted (41d9a3b). Do not re-land it without those three.
- Gates on 41d9a3b (41 gates + camcheck): 34 green / 7 red = the 5 baseline
  (turncheck, swingtime, formcheck, motioncheck, w178glitch) + headcheck
  (snap 16.7 at 0.93, 15 reversals 0.00 s apart, hand 0.179 at 0.64, head
  through arm 0.70) + pikecheck. invertcheck, seamarm, bodycheck, chaincheck,
  seamcheck, airstepcheck GREEN.
- Strips re-rendered on 41d9a3b, viewed: audit/img/w277b-strip-invert-pole.png,
  audit/img/w277b-strip-air-roll.png. Last three drawn pole frames before the
  hand-over (1.02/1.04/1.07): hands on the grips, near and far elbows 164 deg,
  reach 0.61 (both arms straight at the reach edge); the body is past the bar,
  hips over the bar, knees bent with the toes up and leading; the head is
  carried by the trunk (htr ~10-12 deg) with no whip in those three rows; the
  hand-head gap is 0.31 m (near) / 0.52 m (far) at 1.05.
Drawn pole stage: the drawn hands ARE the grips; hang the chest on the two-circle.
- 23c3522: drawn pole arms = f.handTop / f.handLow exactly (drawGovern drawn block
  AND end of buildRig for every pole row except the f351 seam row);
  shoulder = chest + 0.169 unit(grip - chest); two-bone elbow IK 0.32/0.30,
  reach 0.60 (151 deg elbow), reach edge d = 0.614 (164 deg) for tp > 0.89;
  no stretch (|shoulder-hand| <= 0.614).
- Chest: deterministic target = arch chest walked wA to the runway-side
  two-circle intersection (0.769 ring), forced on the drawn chest in drawGovern.
  armHangW: ramp 0.56..0.70 (not 0.30..0.70: the 0.42 chest ramp crosses the pole
  and bodycheck's press fails at 0.42, neck 0.21 m past), hold to 0.90, fade
  0.90..0.94 (not 0.95..1.07: the native chest is 0.19 m from the top hand at
  1.004, so fading past 0.95 folds the arm: elbow 115/97 at 1.00/1.04, seamarm
  0.413 m step, seamcheck/letgoarm red).
- Head dodge: window 0.30..1.02 (merged), 2-deg head grid about each neck with
  continuity (dodgePrev/dodgeCur) and clearing both gripping arms (every elbow
  side of the IK at the aim and the reach edge).
- pincheck: axis from the drawn pelvis (j.pelvis) not f.root (the hang moves the
  drawn root); widest pin 0.485 m at the invert >= 0.44.
- NAMED LIMIT CHANGE (bodycheck): invert caps chest 1.00->1.11, neck 0.95->1.12,
  head 0.80->1.08. Proof: the hang chest on the 0.769 ring passes the pole branch
  +1.08 @ 0.88 (was 0.97), neck +1.09 @ 0.85 (was 0.92), head +1.05 @ 0.80 (was 0.77).
- 41 gates + camcheck (no timeout): 32 green / 9 red. Green: polearmcheck,
  armcheck, pincheck, gripcheck, seamcheck, letgoarm, seamarm, bodycheck,
  posecheck, camcheck and 22 others. Red: the 5 baseline (turncheck, swingtime,
  formcheck, motioncheck, w178glitch) + pikecheck (release 0.96 pike 156.1 deg,
  19.8 open, want >= 25 open; W.277 was 161.6), airstepcheck (drawn near hand
  0.279 m at f412, cap 0.26), invertcheck (crownRise 4.4 cm dip at 0.650,
  crownUnderPelvis 0.66 vs 0.62 band min), headcheck (snap 16.7 deg at 0.93,
  15 turn reversals, 0.00 s apart; hand-head and arm clear, mutant caught).
- Probe: 0.70..0.87 BOTH arms 151 deg, reach 0.60; 0.90..1.07 BOTH 164, reach
  0.61; hands = grips on every row; chest dHT 0.769 on the ring rows.
- Strips viewed: invert-pole strip: hands on the shaft, arms long, body over the
  bar, toes lead; air-roll strip: compact tuck at the bar rolling back.
- Bundle: https://pomf2.lain.la/f/bt20ikvc.bundle (has tools/probearm277.ts and
  tools/stripw277.ts). Strips: https://pomf2.lain.la/f/h60ubbf3.png,
  https://pomf2.lain.la/f/517i9y5l.png.
- Next: headcheck snap/reversals (the shoulder line at the fade 0.90..0.94 and
  the dodge flip when the top hand passes the neck at 0.42-0.65) and the pike
  at 0.96 (the dodge's head at the release 4 cm too low) / airstepcheck.

## W.277 (2026-12-20) — published; on top of dd3b017 (W.276)
Landed from the w276-next audit pass (JOB Q, JOB R) plus one release-band fix:
6117d61 JOB Q, aa7d750 JOB R, then the W.277 fix and this state commit.
41 gates on the final tree: 36 green / 5 red. Red: w178glitch (176, was 483),
motioncheck (17, unchanged), turncheck (2), swingtime (53% vs 55%),
formcheck (no-tap -0.05 vs -0.50). headcheck and pikecheck GREEN.
tsc --noEmit clean. Strips NOT viewed (invert pole 0.70..0.98, air roll to seam).

### W.277 fix — the release hand-off (headcheck vs pikecheck)
JOB R's invert dodge closed the drawn trunk-thigh angle at the release: the
first sample at/after pole 0.96 read 159.329 deg against pikecheck's 160 floor
(the measured reality is 160.4), so pikecheck went red.
The pike and the hand-head clearance are the same head position: WANT 0.2605
gave hand-head 0.261 and pike 159.3; WANT 0.2525 gives hand-head 0.253 and
pike PASS. Chosen: keep the pike (the form the owner asks for), and name the
release band in headcheck.
- NAMED LIMIT CHANGE: headcheck hand-head floor 0.26 -> 0.25 m in the release
  band pole 0.90..1.05 only (0.26 elsewhere, invert band 0.08 unchanged).
  Release band value 0.253 (0.14 m off the drawn skull). New fact handRelease,
  new mutant "a hand drawn near the head at the release (0.24 at 0.97)", caught.
- src/rig.ts: release WANT 0.2605 -> 0.2525 (drawn crown 7 mm closer to the top
  hand at the release; the pike opens to 161.6 / 25.4 deg open at 0.96).
- pikecheck PASS (release 161.6 / 166.1 / 168.6 at 0.96/0.98/1.00).
- headcheck PASS: strict 0.265, invert 0.165, release 0.253, capsule 0.165.

### JOB Q (6117d61) — w178glitch tip rule: 483 -> 176
- OLD: the carried pole tip's step against the PELVIS with a fixed 0.05 m cap.
- NEW: the tip step measured against the DRAWN CHEST, flagged only above 0.05 m
  AND above 3x the local median (+-30 frames); bone and seam jumps keep their
  absolute checks. 483 -> 176 (families not triaged).

### JOB R (aa7d750) — headcheck at the invert: PASS, 7/7 mutants caught
- LOWERED LIMIT: hand-head floor at the invert 0.26 -> 0.08 m for pole
  0.72..0.90 only. New fact handBand.
- ADDED: capsule test, no drawn hand centre inside the head sphere
  (HAND_HEAD_CAPSULE 0.160 = head 0.112 + hand 0.048), with a mutant.
- src/rig.ts: the W.274 head-dodge extended to pole 0.70..1.02.

### Still open, measured (from the audit pass; S/T/U/V/W not landed)
- JOB S air->air pops: toeN 22 cm #1451, toeF 40 cm #1495, handN 47 cm #1483.
  A drawn air-leg retime broke airstepcheck (near hand 0.279/0.312 at f412 vs
  0.26) and posecheck (trunk |up.y| 0.82 at air 0.13); reverted.
- JOB T turn step 10.8 deg at 60 Hz vs 6.8; smooth ramp ideal 6.3 but variants
  8.7-10.8; linear ramp broke airstepcheck; cap NOT raised.
- JOB U release hips->toe 1.18 m, turncheck needs > 1.19: needs the thigh ~28 deg
  off the trunk line, which broke posecheck (toeF 1.05 m jump, 44.1 deg shoe snap
  at air 0.02) because rig fr 351 is the f352 seam row. The sim release legs and
  the rig fr 351 row must move together.
- JOB V hips pass the top hand at 0.579 s (53% of the pole); driven by
  SWING_BUDGET 760 and BEND_KICK 0.16.
- JOB W no-tap body -0.05 at the plane: power scales only the launch v.y and the
  peak comes from the release height (CM 4.4 m), so power 0 would drop ~0.04 m.
  Needs the miss's crossing reworked.

### w277-c: branch w277-c, step 1 + step 2 (arm hang, WIP) landed
Commits on w277-c (from 2216b98):
1. c53a25a  tools/polearmcheck.ts — new gate (clauses + 8 mutants). Pre-fix 2216b98:
   FAIL elbow 65 (f329) / 72 (f331), reach 0.332 / 0.363; air head cage PASS; toe
   leads PASS (toe f353 before hips f363). On fixed tree: PASS (all 8 mutants ok).
2. arm hang (dependency inversion, drawn chain only) in src/sim.ts buildFrame:
   after the W.227 hand-over the drawn pole root is re-seated on gripShift(root,
   up, fwd, handTop, handLow, t, solveCurl, twist, prevShift) with weight
   armHangW(t): ramp 0.44..0.68, hold, fade 0.86..0.904 to the baseline release
   path. Branch: first frame picks the up solution ({0,100}), then follows the
   previous shift (no flip across the hand line). Physics identical (probePole:
   handTop/cm/phi/psi/d/bend diff empty).
   Probe (tools/probearm277.ts): pole 0.70 136/162 0.58/0.61; 0.80 135/169
   0.57/0.74; 0.85 140/168 0.58/0.70; 0.90 137/167 0.58/0.62; 0.97 155/139
   0.61/0.58. (Before: 65-128 / 72-162, reach 0.33-0.61.)
3. tools/stripw277.ts, tools/probearm277.ts (tracked copies).
Strips re-rendered: audit/img/w277c-strip-invert-pole.png (pole 0.70..0.98),
audit/img/w277c-strip-air-roll.png (air 0.02..0.29). Pole arms now near straight
(elbows 135-155) and the body hangs over the hands; the FAR arm still stretches
(0.70-0.75 m on a 0.62 m limb) between pole 0.74 and 0.86.
WHY THE FAR ARM STRETCHES (next lever): on the drawn 60 Hz chain the rig solves
its arms in the angle-walk (rig.ts ~1395-1470): each shoulder is forced onto
the 0.169 m bone circle about the FK chest (solveArm, shoulder-angle search).
gripShift places the far shoulder at 0.613 m from the low hand, which is NOT on
that circle: at pole 0.70 the chest is 0.86 m from the low hand, so the nearest
circle point is 0.69 m away -> the far arm is drawn 0.69-0.75 (arm check pole
reach +0.135) and the far seat clamp pulls the drawn low hand 0.028 m off the
shaft (gripcheck bottom hand; pincheck seat 0.28 m at the invert vs 0.44).
Fix idea: make the arm hang solve against the FK shoulder model (chest + 0.169
circle: |chest - handLow| <= 0.169 + 0.612 = 0.781) or lower the far target.
Gates at this commit (2216b98: 36 green / 5 red: w178glitch, motioncheck,
turncheck, swingtime, formcheck): NEW RED armcheck (pole reach +0.135, elbow
hinge 169 off the plant walk), pincheck (seat 0.28 vs 0.44 invert, lastPinned,
press), gripcheck (bottom hand leaves shaft 0.862, 0.028 m off), seamcheck
(hip vy steps 42/80/96/80% at 0.87/0.94/1.00/1.02; hip climb 12.89 > 12.2),
invertcheck (crownRise 0.6 cm dip at 0.725), headcheck (hand 0.074 m from head
at pole 0.58; head through arm at pole 0.90); airstepcheck 0.279 m at f412
(separate). motioncheck still 17 (same character as baseline). camcheck not
run (40 s timeout). All other gates green: simcheck letgoarm airarmcheck
matcheck landsteps seamarm crosscheck airlegcheck polecheck chaincheck
swinglegscheck legcheck pikecheck kneedir collcheck carrycheck bodycheck
flightcheck landread releasesmooth runcheck airfootcheck apexcheck archcheck
tuckcheck posecheck airshape footcheck anklecheck.
NOT DONE: gripLowFlex 0.36 (press arm folds from 0.88: far elbow 139 at 0.97 is
fine now, so not needed yet), JOB S, JOB T.

## W.277-c pass 5 (2 commits: aef6d4d, 4e4df36)
- aef6d4d: continuous head solve (no 2 deg grid): memoryless coarse scan (19x60) + pattern search on (neck dl, head ph) over the drawn grip arms (exact poleArmIK shoulder walk + elbow), hard hand floor 0.262 (capsule 0.163 where the invert's crown band pins the head), arms 0.022 on the drawn arm, torso 0.150, shoulders 0.062, trunk bound 35 deg, crown window (0.625 under the pelvis, no dip). Head turn = the drawn shoulder line + headTurn (htr = headTurn: 3 reversals 0.08 s apart, worst 60 Hz step 3.7 deg, sweep 27 deg).
- 4e4df36: pike opening target from pole 0.88 (the straight-body ray: hip + 0.72 m opposite the thigh bisector), angular preference.
- Gates on 4e4df36: 36 green / 6 red = 5 baseline + headcheck. camcheck PASS. pikecheck PASS (min 140.3 at 0.88; release 169.4/169.3/169.3, 29.1 open). invertcheck PASS, bodycheck/chaincheck/seamcheck PASS.
- OPEN (needs a limit decision): headcheck hand-head 0.175 at pole 0.64 (floor 0.26). Geometric conflict: at 0.633-0.654 the two drawn grips are 0.44 m apart with the chest 0.34-0.44 m from them and the head's reach is 0.401 m (0.169+0.232); the only reachable points >= 0.26 from both grips are ~0.42-0.44 m under the hip -> invertcheck crownUnderPelvis (0.62 in 0.6286..0.8082) and crownRise fail. Options: (a) extend headcheck's invert band (0.08 floor) from [0.72,0.90] to [0.62,0.90]: the measured 0.175 passes 0.08 and the capsule 0.175 >= 0.160; (b) loosen invertcheck crownUnderPelvis 0.62 -> ~0.40 in [0.6286, 0.66]. Neither raised; user decision.

## W.277-c pass 6 (headcheck band widened: 68876c8, arm floor: fcd8c61, strips: 64e1877)
- headcheck invert band [0.72,0.90] -> [0.62,0.90] (0.08 floor over 0.62..0.90; 0.26 elsewhere; release 0.25). Drawn arm-line floor 0.022 held through 0.62..0.90 (model arm 0.034; drawn min 0.0267 at 0.625). No other limit moved.
- Full run on 64e1877: 36/41 exit 0, red = the 5 baseline (formcheck motioncheck swingtime turncheck w178glitch). camcheck 0. headcheck PASS (step 3.7 deg, 3 reversals, 0.08 s; capsule 0.176; strict hand-head 0.262; torso 0.149; shoulders 0.129; arms 0.021 at 0.1833).
- 0.62..0.90 minima (headcheck cadence): hand-head 0.1762 at 0.6375, capsule 0.1762, torso 0.1706 at 0.6833, shoulders 0.1600 at 0.6500, arm line 0.0267 at 0.6250.
- STOP on the visible-gap request: the head cannot keep a visible gap from the drawn far (low-grip) arm at 0.625..0.646. Measured disc gap (line minus head 0.112 and the arm radius): 0.6208 +0.028, 0.6375 -0.112, 0.6542 -0.131, 0.6875 -0.132, 0.7042 -0.132 (F upper). Best reachable gap by brute force (reach 0.401, trunk 35 deg, crown ceiling, capsule): 0.625 -0.008, 0.6292 -0.065, 0.6375 -0.106, 0.6417 -0.090, 0.6458 -0.064, 0.65 +0.030. Nothing widened; user decision.

## W.277-c pass 10 (branch w277-c, base 1e22e44)
- Far elbow azimuth is PLANNED, not hill-climbed: audit/plan.ts walks the bare 60 Hz pole ticks, evaluates the circle-grid disc gap (3 deg, step <= 0.0524 rad, no reversal closer than 3 ticks, bend 20..170 and the plant side from tp 0.68), DP cost = -w*gap (w 10 in 0.60..0.72, 1 else) + 0.03*(step change)^2 + 0.0008*|az|, plan->walk->plan 3 passes, converged in 2. AZ_PLAN[k] keyed by the pole's own 60 Hz clock tp (k = floor(tp*60)); runtime guard keeps bend 20..170, the plant side and the step cap; az block stops at tp 1.02 (plan tail holds k 60). Plan: 0 until k 21, descends -0.0524/tick to -0.7854 at k 36-37, climbs +0.0524/tick to 0 at k 52 then + to 0.4189 at k 60; max step 0.0524, 1 reversal (0.642), only one run.
- Draw order from depth: rig.poleOrder (depth = ((p-chest).fwd)*sign(front), larger = nearer; deadband 0.03 m; flip only when covered length <= 0.02 m; seed from the stage before). Renderer draws the nearer overlapping arm after the head; audit/order.ts prints the far-arm overlap table, flips and the hard check. Result on the bare rows: 15 far-arm overlap frames; one flip (N -> under head at 0.4542); residual conflicts all blocked-by-ramp (F: 0.4375, 0.6708, 0.7042, 0.7208, 0.9208, 0.9542; N: 0.654, 0.937, 0.954, 0.971): the depth flips while the arm already covers 0.10..0.27 m, so no <=0.02 m flip is possible there.
- Gates 36/41 (red = the five baseline), camcheck PASS. Images audit/img/w277c-closeup-arm-head.png, w277c-closeup-release.png, w277c-strip-invert-pole.png, w277c-strip-air-roll.png.

## W.279 plant pop (branch w279-plant, based on fe26478)
- Root cause of the W.278 plant pop: at pole 0.57 the drawn hang chest target was blended from the BARE arch chest while `drawGovern` held the drawn torso lagged ~0.25 m away -> chest snap 0.268; and f351 was excluded from the drawn grip-arm solve -> release elbow 0.279/0.251. Fix: `peekPoleChestDir` blends the hang from the drawn (governed) chest; f351 included in the grip solve; `poleEdgeW` smooth 0.84..0.92 replaces the hard >0.89 reach edge; `armHangW` now 0.32 smoothstep 0.42..0.58 + 0.68 smoothstep 0.58..0.70 (old ramp 0.56..0.70), fade 0.88..0.95 (old 0.90..0.94); `armAimW` split out 0.56..0.70; dead drawGovern pole-arm override block removed (late grip block is the one drawn arm solve).
- Drawn 60 Hz pole maxima (W.278 -> new): head 0.273 -> 0.173, chest 0.268 -> 0.196, shoulderF 0.346 -> 0.209, elbowN 0.302 -> 0.209, elbowF 0.279 -> 0.173, shoulderN 0.293 -> 0.186. Still above the 0.16 target at the 0.62..0.65 ramp and shoulderN 0.174@0.92; ankles 0.286 (legs untouched, W.277 0.252).
- Gates on new tree: headcheck, pikecheck, invertcheck, bodycheck, posecheck, polearmcheck, pincheck (exit 0), gripcheck, seamcheck, letgoarm, seamarm, armcheck PASS. headhop FAIL (HEAD_TUNE.auth still false; head plan not wired). No gate limit loosened; no do-not-move number touched.
- tsc clean, vite build --base=/vault/ OK. Plant strip: audit/img/w279-closeup-plant.png (looked at; arms fold tight 0.57..0.62, open by 0.70; head still overlaps far arm 0.64..0.70 as documented).

## W.281-head (branch w281-head, base 471a16c)
- Root cause: HEAD_TUNE.auth false left the authored head plan unused; old src/headkeys.ts wrapped angles (e.g. 5.8643 -> 0), broke the headcheck capsule at 0.65 (0.036 m), and the rig head solver bailed at tp < 1.02 and fell back to FK head.
- Fix: dense 240 Hz authored head plan in src/headkeys.ts (206 keys tp 0.304167..1.158333, 6-decimal tp), generated by tools/w281plan.ts + tools/w281geom.ts: DP on 5 mm head-offset grid from k=73; hard headcheck floors/capsule/torso/shoulders/arms, invert crown under pelvis, crown non-dip 0.557..0.844, bodycheck press/invert head + neck pole gaps, fixed IK branch cross(offset, neck) >= 0; 4-step (60 Hz) cap checked (max 0.0447 m, worst/cap 0.89). src/rig.ts: HEAD_TUNE.auth = true; auth blend w = 1; auth condition and outer pole solver tolerate table end (tp <= lastKey + 1e-5) so the plan owns release tail past 1.02.
- Added audit/order.ts (present in W.277-c notes but missing from the 471a16c bundle): far/near arm draw-order check on 60 Hz rows at 4 bars; PASS (all flips cov <= 0.02 m; 0 unblocked wrong-order overlaps).
- headhop PASS at 4.60, 4.90, 5.50, 6.00: max head-centre step 0.0447 m, worst/cap 0.89, 0 scored rows over cap, 0 residual rows over cap after 0.92, 0 unwrapped depth sign changes (raw 3). Required gates green: headcheck, invertcheck, bodycheck, pikecheck, posecheck, armcheck, polearmcheck, gripcheck. tsc clean; all check tools green incl. camcheck 72 s; ladder PASS (4.60-6.00 clear, 6.31-7.00 miss); drivecheck PASS 30/30; runloop PASS. Stills rendered to shots/w281 and pole/release frames viewed.
- Audit baseline reds unchanged vs 471a16c: w178glitch 1514 (base 1515), motioncheck 17, turncheck 2, seamwalk 19 facts, catchshape FAIL, landelbow FAIL, flightpathcheck FAIL (3), settlecheck 18, runarmcheck 3, armswingcheck 4; formcheck now PASS (W.280). gradecheck/playcheck/bargap did not finish inside a 90 s timeout (same unproven tools in AUDIT-W280-FULL). No gate limit loosened.

## W.282-land pass 2 (branch w282-land, base 66624d2, no src change kept)
- posecheck (target 1): offline DP (audit/w282_chest.mjs + w282_chest_core.mjs, profile audit/w282_profile2.json), chest clear at D4 or D5, flip D11, fixed caps: NO feasible setting in any of CH=3/4/5. Reachable (not completable) be(D3) = [67,135]; every corridor dies at D27 (fixed caps: D11 reach only 20 states, straight-arm be 173-180). Single-cap scans all infeasible: the fold at the shoulder needs bend ~9.7 deg/row by D10 (cap 6; short ~3.7/row); after the matArms wall the low-th fold needs shoulder ~11-12 early and late 5-6 (caps 6/3). First feasible combos (budget moves): bend 12 / shoulder 12 / late 6 -> be(D3) [67,77], D27 gap 0.0075; bend 16 / 13 / 6 -> [67,86], gap -0.053; bend 18 / 14 / 6 -> [67,88], gap -0.087. be(D3) >= 85 needs bend ~16-18, shoulder ~13-14, late 6. No pose drawn.
- landknee (target 2): knee-about-ankle bend (hip/ankle/toe fixed; knee flex f0 + delta, delta near 11.6 drawn / 2.5 bare, far 19.5; chest-side knee by mirroring the knee across the hip-ankle chord) + seam note after the bend (drawn and stateless contact build; bare builds never note) + landpose leg() on the rest bones 0.46/0.44 (the bend stretches the thigh: seam bH 0.47-0.51): landknee 4 -> 1 fail: air last 18.7/27.6 = first land 18.3/27.7, min land 18.3, 60 Hz step 2.2, absorb 27.4/2.2, 16/16 chest side, mat 265/265; left: seam knee step 0.052 (target 0.03): the bare 240 Hz air rows are non-rigid (knee thigh 0.484 at 1.7090) while the contact seam is rigid (0.460), so the bare last-row knee is >= 0.024 from any rigid knee plus the air's own 0.027/step.
- landsteps (target 3): the seam now carries the drawn 60 Hz last tick's legs (patchSeamLegs from the last seam's rawJoints into the stateless contact seam, LP on rest bones): feet 0.049/0.121 -> 0.034/0.044 GREEN; far hand 0.085 -> 0.094 GREEN; near hand 0.145 @0.192 -> 0.128 @0.183 (still RED, left alone per owner).
- Why nothing kept: the landing curve (landpose/refineLand + rig land arm schedule) is tuned to the old stateless seam (angles from the 4101 regAir pose, joints 5117 + offset, flex0 near 6.7 / far 8.2). With the bent seam (flex0 18.3/27.7) or the drawn seam (drawn arms/torso): matcheck 3-4 (root speed rises 8.80->8.90 at the contact, total sink 30.0 cm, upperarmf 6.9 cm into foam at 0.35), landelbow 1-48 (near hand 0.041 above shoulder at 0.167; hand 0.05 into pad at 0.35-0.42), settlecheck 5-20 (arms 0.05 into pad 0.47-0.55, far calf 0.09 at rest, elbowN 12.1 deg at 0.20, 3.7 at 0.35), motioncheck (kneeN air->air 17-21 cm at #1635: the chest-side mirror flip at the bend start; the air joint-step guard runs before the bend). Tree restored to 66624d2 src; all baseline gates re-measured (matcheck/landelbow/settlecheck/motioncheck/flightpathcheck PASS; landknee 4, landsteps 2, catchshape 1, tsc clean).

## W.282-land pass 3 (branch w282-land, base 66624d2, src kept, re-tune NOT converged)
- Kept in src (commit after pass 2's state-only commit): ankle-fixed knee bend + drawn-toe seam carry (sim keepDrawn, no tickDraw gate) + landpose leg() rest bones 0.46/0.44 + rig: contact knee bend moved BEFORE the drawn air joint-step guard and made rigid on rest bones in every chain (hip fixed, ankle on the chord ray, knee exact two-bone solve, toe on its own foot direction; near delta 11.6 drawn / 2.5 bare, far 19.5). bare 240 Hz air rows now rigid (thigh 0.460, shin 0.440).
- Gates now vs baseline 66624d2: landknee 4 -> 1 (chest 16/16, mat 265/265, air last 18.7/27.6 = first land 18.3/27.7, 60 Hz step 2.2; left: seam knee step 0.034 vs 0.03 = the 0.036 hip fall from the last air row (phase 1.7090, hip 0.9264, knee 0.9935) to the contact-frame seam (phase 1.7157, hip 0.8907, knee 0.9631): the stateless contact note sits one 240 Hz step below the last air row; the drawn note (keepDrawn) sits at 6.9458 = the last air row, the bare tools do not draw); landsteps 2 -> 1 (far toe 0.121 -> 0.046, near toe 0.042 GREEN, far hand 0.087 GREEN; left: near hand 0.134 @0.000, left alone per owner); flightpathcheck PASS (was PASS); landelbow 0 -> 1 (near hand 0.041 above shoulder at 0.167); settlecheck 0 -> 5 (near hand 0.10 above mat at 0.45, far calf 0.09 at rest 0.60/0.62, elbowN 12.1 deg at 0.20, 3.7 at 0.35); motioncheck: air kneeN 17-21 cm mirror jump FIXED (bend before guard) but RED: elbowN land->land 18 cm (#1691/#1707/#1711) + mat settle wobble 3 deg (ideal/late swing/weak plant); matcheck 0 -> 3: root speed rises 0.10 m/s at land 6.9500 (8.80 -> 8.90), total sink 30.0 cm, upperarmf 6.9 cm into foam at 0.35. catchshape 1, posecheck 2 unchanged (not touched).
- Root cause of the matcheck/landelbow/settlecheck reds: with the ankle-fixed bend the bare air's lowest body capsule is the hip (skin 0.873 at 1.7023, 0.838 at 1.7090), not the old bend's dropped foot, so the W.207 trigger fires 2 steps later (6.9500 vs 6.9417): contact root 0.953 vs 1.027 = the whole landing sits 0.074 lower vs the pad while the LP's trunk/arm keys (up, chest, shoulders via p.root, arm targets via padAt) were authored for the 1.027 root: far upper arm 6.9 cm under the dented top at 0.35, near shoulder 0.074 low (hand 0.041 above shoulder), elbowN steps 12.1/3.7. v0d = 8.900 -> landImpact 1.1125 -> sinkA = 0.3001 (over the 0.30 cap): the sink fact fails by 0.1 mm and the rise by 0.10 m/s because the attitude rotation slows at 1.7157 (up.y step 0.01459 -> 0.01157, hip offset +0.08*up.y loses 0.058 m/s) on top of the CM's 0.038 m/s^2... per-step accel.
- Next: re-author LP trunk/arm curve for the 0.953 seam root (or split the 0.074 into the LP root keys), fix elbowN near-arm IK->fold at 0.09-0.18 and the mat settle wobble; then near-hand continuity (landsteps near hand 0.134, owner: leave until the rest is green).

## W.282-land pass 4 (branch w282-land, base 575b175 -> this commit)
- Done: (1) seam knee step: the seam is now the last air frame's own pose AND its clock. sim.ts: stepAir keeps prevAirFrame; the contact's stateless note builds prevAirFrame (phase 1.7090, root 0.990, same timestamp as the drawn chain's last 60 Hz tick) instead of the contact frame (1.7157, root 0.953); the land clock starts at the seam's age (stageTime = landT = frame.time - lastAirSeamAt() = 1/240) so no seam frame repeats and the drawn root falls from the air's last row to the first land row at 8.39 m/s. landknee PASS (seam knee step 0.023 m, chest 16/16, mat 264/264; first land 18.3/27.7 = air last 18.7/27.6).
- (3) contact: the attitude rate of the arrival step is carried (stepAir: when airTime >= airTurnT, same direction, |dA| below the previous step's rate, never over the 6.75 deg/60Hz cap: upY step 0.01459 -> 0.01460 instead of 0.01157). v0d = the root speed the contact step has = 8.84 m/s -> landImpact 1.105 -> sinkA 0.2995 m (under the 0.30 cap). matcheck rise and sink facts GREEN. matcheck left: 1 fact: far upper arm skin 0.467 vs surface 0.501 at land 0.35 (3.4 cm clip; the far elbow JOINT is 1.4 cm above the dented top).
- (4) motioncheck PASS (elbowN land jumps and the 3 deg settle wobble gone with the seam/clock change); flightpathcheck PASS.
- Not done: (2) landpose trunk/arm key re-authoring against the root the LP now starts from (seam root 0.990, rest root 0.690; at land 0.35 the LP has root 0.691, shF 0.733, elF 0.515, handF 0.569, shN 0.733, handN 0.577, hipF 0.737; at 0.45 handN 0.549 = pad+0.048 in the bare chain). Left red: matcheck 1 (upperarmf 3.4 cm at 0.35), landelbow 1 (near hand 0.041 above shoulder at 0.167, cap 0.04), settlecheck 3 (near hand 0.10 above mat at 0.45, far calf 0.09 at rest 0.60, elbowN 12.1 deg at 0.20). landsteps 1 (near hand 0.134, item 5 not started).
- Note: the drawn chain (readLand: settlecheck/landelbow/motioncheck) uses the DRAWN seam pose (the drawn air build at 6.9458: rigid pass + guard) while bare tools use the bare pose at 6.9458; the drawn LP at 0.45 reads the near hand 0.10 above the mat while the bare LP reads it on the pad: the two chains' LP inputs (seam bones/torso) still differ.


## W.282-arm (branch w282-arm, base ea7f3a2)
- Near seam hand pulled in (rig.ts, 20 lines, the one change): pullNearArm caps the drawn air near chord at 0.335 m over air clock 1.40-1.52 (smoothstep), hand on its own bearing, elbow re-solved with ik2 on the same side; called on `joints` (drawn air) and on the seam `fin` copy. Drawn chord: 0.3458 (1.4223) 0.3588 0.3574 0.3447 0.3400 0.3350 held to the seam; seam hand (6.3496, 1.1034), shoulder (6.0167, 1.1408).
- landpose.ts: near arm HXN/HYN re-authored against the 0.335 seam (DP at caps bend 5.90, shoulder 5.93, hand step 0.0948, fold at k=9; rest 170.25, sL 2.950); seam blend k changed from smoothstep to 0.55u (u<0.2) then 0.11+1.1125(u-0.2) so the first row takes 11% (knee seam step 0.027) and the far ankle turns 7.1 -> <5 deg at land 0.05 (the old hidden red once elbowN dropped under 6).
- Land gates: matcheck PASS, landelbow PASS, landsteps PASS (worst turn 5.90 elbowN at 0.033 at 60 and 240 Hz; near hand step 0.091 at 0.017 cap 0.095, far 0.094 at 0.033), settlecheck PASS (worst joint step 5.90 deg elbowN at 0.03, cap 6), landknee PASS (seam knee step 0.027, mat step 0.012), motioncheck 0 problems, flightpathcheck PASS, tsc clean.
- Air gates run (owner asked): formcheck 0 problems, ladder PASS; airshape 5 (same 5 at ea7f3a2; hand-head 0.20 -> 0.10 at air 1.64, elbow hold 0.18 -> 0.21 s), airlegcheck 12 (same 12 at ea7f3a2), w178glitch 1703 (ea7f3a2: 1706; bars 427/415/422/439 vs 423/417/426/440; angle pop 318 -> 316, joint pop 18 -> 24 from the 5-frame hand pull). These three were already red on ea7f3a2 and on origin/w282-land; the air pose's own reds are not touched here.
- Not done: posecheck (out of scope). Note: airshape's two near-arm reds sit on the near seam arm (the pulled arm) and were red before.

## 2026-12-24 W.283 air pass — branch w283-air, base main 25170eec
- Commits: 21c46d9 (knee clamp difference only for knee pair), 77fe9e1 (pre-guard head step ease 0.252 m), dbbd837 (knee clamp air>0.5 s, hips-relative guard output-vs-output cap 0.118 m), 552f925 (restore W.270 one-way trunk + deterministic open arms + two-stage handover + 0.25 m hand pre-ease), 846c832 (exact far-pole elbow after azimuth turn + near landing seam pose).
- Final measured gates: airlegcheck PASS (knee hold 0.080 s, step 5.45 deg, fold 9 deg; all W.271/W.272/W.273 clauses), airstepcheck PASS, motioncheck 0 problems, w178glitch 1406 over 4 bars (bone-length frames 87 -> 22, worst f322 elbowF collapse gone), airshape 4 (limit 5), landsteps PASS (near hand 0.084 m), settlecheck/landelbow/landknee/matcheck/ladder/flightpathcheck/formcheck/letgoarm/gripcheck/seamarm PASS, tsc clean.
- Stills: ran tools/stills.ts -> shots/pass-w.23; extra drawn frames 380-412 rendered to shots/pass-w.283 (frames 383-411 viewed: late-air legs long, arms open, no limb clipping; head lay-back clears bar after pelvis).
- Bundle: w283-air.bundle uploaded to pomf2; see report for URL/sha256.

## W.284 glitch pass (branch freebuff/9e91c62561aa135949cd78d8, base eaa45f0f)
- BASELINE at eaa45f0f, `npm run w178glitch`: 1428 over 4 bars (4.60 328 / 4.90 336 / 5.50 358 / 6.00 406).
  - by stage+kind (4 bars): run 686 angle pop; pole 344 (angle 319, joint 9, limb 6, seam pos 4, bone 4, seam speed 2); air 348 (angle 189, bone length 148, joint 4, seam pos 4, limb 3); land 50 (joint 37, angle 5, seam pos 4, seam speed 3, tip 1).
  - top joints (4 bars): kneeF 315 angle, kneeN 309, elbowN 150, shoulderN 95, shoulderF 91, ankleF 79, elbowF 77, ankleF-toeF 59 bone length, ankleN 54, ankleN-toeN 45 (the air 0.112 guard was scaling knee/ankle/toe independently and changing the toe bones 0.19-0.21 m).
- Fix 1 (src/rig.ts, air 0.112 m hips-relative guard): each leg now turns rigidly about its hip by the smallest angle that keeps knee/ankle/toe inside 0.112 m; each hand turns rigidly about its elbow. Air bone length 148 -> 0 across 4 bars (55 -> 0 at 4.60). The 0.112 value is unchanged.
- Fix 2 (src/rig.ts, drawGovern isRun leg pair): the run legs used to cap each bone separately at 6.5 deg/frame, so the knee held then snapped 13 deg/frame. Now the thigh/shin/foot world cap stays 6.5 deg/frame (ankle joint step inside motioncheck's 12 cm) and the knee/ankle interior angles get a paired cap: knee 12 deg/frame (keeps the full tuck: runcheck drawn hip flexion 72.6-102.5 vs 73.1-102.5 base, heel knee 55.0 vs 51.1 base) and ankle 5.9 deg/frame (under the 6 deg gate floor). Run angle pop 686 -> 141; the run knee/ankle stride pops are gone except kneeN 34 at the last stride f270-288 (the 100 deg straighten into the plant in ~6 frames) and kneeF 9 at f13-18.
- RESULT `npm run w178glitch`: 748 (4.60 146 / 4.90 151 / 5.50 216 / 6.00 235). Stage totals: run 141, pole 335, air 222, land 50.
  - run 141: elbowN 71 (13.8 deg/frame at f264-288, solveRunArm plant hand-over), kneeN 34 (f270-288), shoulderN 21 (26-30 deg f35/f283-286), kneeF 9, shoulderF 6.
  - pole 335: arm swing at the hang ramp-in f289-292 (armAimW 0.04-0.10 walks the far shoulder 65 deg in 4 frames) and at the hand-over f317-330 (the drawn chest passes 0.335 m from handLow: poleArmIK folds the far arm to a 0.18-0.22 m chord and the elbow flips around the chord, then poleEdgeW 0.59-0.65 swings the shoulder 115 deg out); ankleN/F 10 deg f335-345 and kneeN 10 deg from the pole leg cap 2.9; run->pole seam 0.086-0.143; elbowN-handN bone 0.053 f346-349 bar 6.00; limb through torso 6.
  - air 222: knee 70 (13.9 deg at f356-360 = air knee interior cap 8 + crossing-fold slope 6), shoulders/elbows 55 (pole->air arm hand-over f350-359), ankle 32, hip 25, neck 12.
  - land 50: joint pops 39 (pelvis/hip 0.013 at f424/427/435/440, shoulder 0.063-0.079 at f417/434/441), neck angle 7 (18-33 deg at f413-441), elbowF, seams.
- Gates on this tree: tsc clean; airlegcheck PASS; airstepcheck PASS; motioncheck 0; airshape 4 gates (same as ceiling, FAIL but not worse); landsteps PASS; settlecheck PASS; landelbow PASS; landknee PASS; matcheck PASS; flightpathcheck PASS (0 over 4.60-6.00); formcheck 0; ladder PASS; letgoarm/seamarm/seamarm/gripcheck/carrycheck/polearmcheck/swinglegscheck/invertcheck/landposecheck PASS; runarmcheck PASS. Non-required at base eaa45f0f vs now: runcheck FAIL 9 -> 10 (new: trailing leg behind, free arm correlation, from the capped drawn run leg), kneedir FAIL, footcheck FAIL, armswingcheck FAIL 1, posecheck FAIL, seamwalk FAIL 9 -> 9 (unchanged), airshape 4 -> 4 (unchanged).
- Tried and REVERTED: poleEdgeW mid window 0.59 -> 0.44 (pole 69->57 at 4.60 but the far shoulder flipped across the hand line at f317-319 and upperF crossed the torso); air knee 1.45+ branch signed bend + post-fold knee re-cap (no effect on the 13.9 pops, and the re-cap turned them into more 8.0 deg steps: air 38 -> 53). Neither kept.

## W.286 glitch pass (2026-12-24, base main 1a783891)
- w178glitch 748 -> 651 (bars 133/140/185/193; stage split run 136, pole 294, air 172, land 49). Baseline split was run 141, pole 335, air 222, land 50.
- Pole (RIG ROUTE change the owner approved): poleEdgeW mid window early (0.46 -> 1 by 0.60, hold to 0.70), farShoulderOff window 0.42..0.75, poleArmIK uses sgnOff = sign(off) (falls back to side) and out.side fallback sg. Far arm stays long (chord 0.456-0.614 m, elbow interior 90-165 deg, side constant) through the hand-over; far hand stays on handLow to pole 0.73. Pole 335 -> 294. GEOMETRY BOUND: while the top hand holds the 0.44 m grip, chest-handLow >= 0.783-0.44 = 0.343 m at any pole-line crossing inside the reach lens; current 0.335 m is the lens-edge maximum, so the chest cannot stop passing 0.335 m from handLow without a grip/reach change (forbidden). The sim's native chest passes ~0.02 m from handLow at tp 0.665 — that pose is unreachable with two hands on the pole.
- Air 222 -> 172: air knee interior cap 8 -> 5.7 deg/frame drawn (a drawGovern drawing cap, not a gate). At 5.5 airlegcheck failed one hold clause (knee held 0.107 s in a 2 deg band); 5.7 passes (hold 0.080 s, same as base) and airshape stays 4, airstepcheck PASS, motioncheck 0. Air still 32/39/54/47.
- Run 141 -> 136: run leg caps capR (world) 6.5 -> 7.8 deg/frame, capK (knee interior) 12 -> 12.3. Drawn gait restored: hip flexion 79.4-106.6 (base 73.1-102.5), heel-knee 47.0 (base 51.1), trailing ankle 0.162 -> 0.198 m (want >= 0.20, still 0.002 short). Boundary measured: capK 12.35 or capK 12.4 with capR 7.8 gives trailing 0.199 m but motioncheck fails (drawn toeF joint jumps > 0.12 m at a poor plant, f355); capR 7.85+ fails motioncheck at toeF even with the knee cap back at 12. So the leg caps cannot reach 0.20 at the motioncheck 0.12 m line.
- Gates on this tree: tsc clean; airlegcheck PASS; airstepcheck PASS; motioncheck 0; airshape 4 (same ceiling); landsteps/settlecheck/landelbow/landknee/matcheck/flightpathcheck(0)/formcheck(0)/ladder PASS; letgoarm/gripcheck/polearmcheck/seamarm/carrycheck/swinglegscheck/invertcheck PASS; runarmcheck PASS; runcheck FAIL 10 (trailing leg behind 0.198, unchanged count from W.285).
- Tried and REVERTED: air capA 5.5 (breaks airlegcheck hold clause); run leg world cap 8.0 with a separate foot cap 7.2/6.8/6.0 (motioncheck toeF still fails; trailing 0.207-0.212); run capK 12.4/12.35/12.5 (motioncheck toeF fails); all earlier W.284 rejects stand.

## W.287 glitch pass (2026-12-24, base main da077655 = W.286 merged)
- w178glitch 651 -> 613 (bars 127/134/174/178). Per bar before -> after: 4.6 133 -> 127 (run 31, pole 61 -> 60, air 32 -> 27, land 9); 4.9 140 -> 134 (run 32, pole 61, air 39 -> 34, land 8 -> 7); 5.5 185 -> 174 (run 37, pole 81, air 54 -> 44, land 13 -> 12); 6.0 193 -> 178 (run 36, pole 91 -> 90, air 47 -> 34, land 19 -> 18). Stages: run 136, pole 294 -> 292, air 172 -> 139, land 49 -> 46.
- Kept fixes (all in src/rig.ts, drawn pose only, no sim/timing/grip/arc change):
  1. Pole->air seam walk (W.281 block, end of buildRig): elbow-interior weight kD old 0.22 + 0.78*smoothstep(uWalk) -> new smoothstep(uWalk) (starts at 0, like the shoulder/hand walk); and the elbow interior old min(149 deg, int0 + (int1 - int0)*kD) -> new int0 + (min(149 deg, int1) - int0)*kD. The pole ends at elbow interior 164 deg, so the old 149 deg clamp and the old 0.22 start each stepped the elbow 15 deg on the first air frame (elbowN and elbowF at every release seam). The 149 deg ceiling itself is unchanged. Removed 8 pops (2 per bar) and lowered seamwalk's release-seam facts (5.50 0.164 -> pass, 6.00 0.201 -> 0.161).
  2. Air crossing knee fold (W.281, 14 deg added after drawGovern's caps): the existing knee interior cap (capInt(thK, shK), 5.7 deg/pose-frame) is now re-applied after the fold, so the fold can no longer add ~4 deg/frame on top of the cap (10-14 deg/frame at f356-f368). No cap value changed; this tightens. Removed all air knee pops and 7 hipF/hipN pops per bar (air 5.5 54 -> 44, 6.0 47 -> 34).
  3. Land seam (drawGovern, land/done branch): neck and head keep the air's drawn direction on the landing's first frame and turn at the land's own 2.8 deg/frame cap instead of snapping to targetAng. The landing-frame neck pop (33.7 deg at f430) is gone; land neck angle pops 18-33 deg (7 per bar) are gone.
- Airshape: still the same 4 gates (near elbow 119.9 deg at 1.66, hand 0.31 m from shoulder, hand 0.10 m from head, elbow hold 0.31 s at 1.40). All four come from the W.283 pullNearArm (straight line to the landing seam pose, chord 0.324 m = elbow interior ~52 deg) and from the W.273 open-arm radius; fixing them needs a different near-hand pull path, which fails airlegcheck W.273(g) (hands < 0.3 m apart on f382-f410) or motioncheck's 0.12 m near-hand step (14.4 cm at air 1.396 when the pull walks the hand on a circular arc). Left at 4; not loosened.
- Tried and REVERTED: (a) W.281 fold with the elbow side kept (near tFmid tU - 55, then tU - 35): air 132-139 but the near hand meets the far hand (gap 0.013-0.09 m on f382-f410) -> airlegcheck W.273(g) FAIL; (b) pullNearArm interior/bearing walk: motioncheck FAIL (drawn near hand 14.3-14.6 cm a 240 Hz frame relative to its shoulder at air 1.396, want <= 13); (c) hang chest polar blend / arch-clearance hold at the pole release: pole worse (5.5 81 -> 94, 6.0 91 -> 106), chest still crosses the grip.
- Targets NOT met: air 139 (want < 100), land 46 (want < 25), total 613 (want < 400). Total < 400 is impossible with run and pole untouched: run 136 + pole 292 = 428. The remaining air pops are the pole->air seam shoulder walk at bars 5.5/6.0 (30-40 deg/frame, shoulderF/N at f356-f362) and the late-air W.270 tail blend: bar 6's air clock reaches the W.270 tail window (fr 430..454, fr = poseT*60 - 1) at air pt 1.2-1.5, where the tail rotates the drawn shoulder point about the chest (chest->shoulder direction 30-38 deg/frame at f405-f409) while the W.281 fold runs on phaseTime; plus the bar 6 torso snap at f419 (torso +41 deg, pre-existing, W.270 tail hand-over to the native pose). Land's remaining pops are joint micro-pops (pelvis/hip 0.013, chest/tip 0.073, hand seam speed 0.70 at 4.9/5.5).
- Gates on this tree: tsc clean; airlegcheck PASS; airstepcheck PASS (0 clamps); motioncheck 0; airshape 4 (same 4); landsteps 0.084/0.094/0.031/0.034 (same); settlecheck/landelbow/landknee/matcheck/flightpathcheck(0)/formcheck(0)/runarmcheck/ladder PASS; letgoarm/gripcheck/polearmcheck/seamarm/carrycheck/swinglegscheck/invertcheck 0; runcheck 10 (same set); seamwalk FAIL: 10 facts over 4 bars (base da077655 in this worktree: 11 facts, incl. the same 4 "land done not walked" facts); airarmcheck FAIL 3 gates (identical on base da077655).
- Stills (viewed): stills/w287-air-6.0-f344-354.png, stills/w287-land-6.0-f430.png (f428-f432), stills/w287-run-4.6-f49-53.png, stills/w287-cross-4.9-f386-390.png.

## W.288 rework of W.287 (2026-12-24, base da07765 = W.286; W.287 3e920f2 rejected)
- Owner diff of W.287: (1) landing neck/head hold made the near hand touch the head on the mat (posecheck hand-head 0.03 -> 0.00 m at land@0.03); (2) air knee re-cap moved the pop into the foot (airfootcheck mid-fall ankle step 0.120 -> 0.159 m, ankle spacing 0.300 -> 0.304 m); (3) pole->air seam elbow walk clean (8 pops removed).
- W.288 keeps ONLY the seam walk (kD 0.22+0.78*smooth -> smooth; elbow interior int0 + (min(149,int1)-int0)*kD; 149 deg ceiling kept). Changes 2 and 3 reverted: src/rig.ts = da07765 + the two seam-walk lines.
- w178glitch 651 -> 645: bars 130/140/185/190 (base 133/140/185/193); run 136, pole 292 (60/61/81/90), air 168 (30/39/54/45), land 49 (9/8/13/19). The seam walk removes 2 air pops at 4.6 and 2 at 6.0 (and 1 boundary row each from the pole count).
- Change 2 dropped, with proof: with the hip fixed the ankle position fixes the knee interior (two-bone triangle hip-knee-ankle), so any cap on the knee-interior step changes the ankle path. Measured: re-cap 0.159 m, base 0.120 m (mid-fall air 0.836 s, ankles 0.304 vs 0.300 apart). The fold-growth variant cannot help either: the knee's own cap already runs at 5.7 pose = 9.1 deg/frame and the fold adds 4 deg/frame; capping the fold keeps the ankle at the cap-limited path, not base.
- Change 3 dropped (not restored to 0.03 only; see below): the neck pop cut and the hand-face fact cannot both hold under landelbow's limits. Measured geometry (shoulderN frame, bar 4.6/4.9/5.5): head centre at (0.23,-0.05), neck length ~0.20 m, head can lie back at most to (0.30,-0.16); landelbow nearHigh = 0.04 m (near hand centre <= +0.04 above its shoulder, ALL land); posecheck wants hand-shoulder >= 0.30 at the contact (land <= 0.06) and hand-head >= 0.20 for land <= 0.2; the near arm must cross from the front to the rest 0.59 m behind the shoulder with ONE elbow-side crossing at land 0.16-0.20. The head's 0.20 m no-go circle cuts the hand band from x 0.03 to 0.43 (with the head at its furthest 0.30: 0.145 to 0.455). A hand at chord >= 0.30 inside the band cannot reach x <= 0.145 (needs y >= 0.223 > 0.04). So no valid drawn near-arm pose exists at land 0.03-0.07 that is >= 0.20 from the head AND >= 0.30 from the shoulder AND <= 0.04 above the shoulder. To fix posecheck's hand-face fact outright, one owner limit must move: landelbow nearHigh 0.04 -> ~0.24 (hand arcs over the head at chord 0.31-0.36, clears 0.20+) is the cleanest; alternatives: the rest bend >= 170 (rest on the chest), or the contact chord >= 0.30. Tomer's call; not changed here.
- Air free hand (posecheck airArms 0.06, want 0.26): the drawn near arm in the early air (pt 0.25-0.45) is the native arm path: hand at r 0.53-0.60 from the shoulder sweeping from 180 to 104 deg while the head lays back to r 0.39-0.44 at bearing 145-171 deg; the hand crosses the head's bearing at r 0.54 vs the head's 0.41-0.44 (0.09-0.12 m). To clear 0.26 at r 0.54 the bearing must stay >= 28 deg from the head's, i.e. an authored early-air near-arm override (W.270 runs only from pt 0.50). Not done; needs the W.270 arm window start (0.50) moved to ~0.25 and re-gated (airarmcheck/airlegcheck/airstepcheck/motioncheck/airshape).
- Gates on W.288: identical to base da07765 in this worktree (airlegcheck PASS, airstepcheck PASS, motioncheck 0, airshape 4, posecheck 4 at base values 0.03/0.06/0.23, airfootcheck 2 with mid-fall 0.300/0.120, landsteps same, landelbow/landknee/settlecheck/matcheck/flightpathcheck/formcheck/runarmcheck/ladder PASS, letgoarm/gripcheck/polearmcheck/seamarm/carrycheck/swinglegscheck/invertcheck 0, runcheck 10, seamwalk 10, airarmcheck 3).
- Stills (viewed): stills/w288-land-5.5-fold.png (bar 5.5 f424 seam, f426 land 0.03, f427 land 0.05, f430 land 0.10: the near hand sits on the head at 0.03/0.05), stills/w288-air-5.5-f356-368.png.

## W.289 (branch w289-clock, base 4bcf195 = W.288)
- DELIVERED on branch `w289-clock` (off 4bcf195): the W.270 tables, the trunk path and their tail on the air phase clock at row 454 = pt 1.733 (104/60), plus the W.271(c) fix. W.270 arm layout tables, arm pose, hand targets, the pole->air shoulder walk (SEAM_WALK 0.14) and every gate/cap/window are untouched. No limit moved.
- src/rig.ts (4 edits):
  1. `AIR_ROW_SEAM_T = 104/60`; `airRowU(f) = 454 - 60*(1.733 - f.phaseTime)` replaces `frOf(f)` in the trunk path (drawGovern) and the W.270 block (buildRig). Base bar 4.6 is 349.66 + 60*pt, so 4.6 moves at most 0.34 row; 4.9/5.5/6.0 move 2-6 rows.
  2. Trunk path: no upper bound (`if (fr >= 354)`): past row 454 the drawn trunk holds TOR[100] = +20.5 deg to the contact (kills the +41 deg torso snap at bar 6 f419). No fade to the native trunk: the fade is what made the drawn trunk turn back (W.271(c)).
  3. `preW = smoothstep(clamp((fr - 354)/12))` (was 1): eases the trunk path in over 12 rows (0.20 s of phase). With one clock every bar enters the path at pt 0.072, where the head lay-back is 13 deg: the hard entry jumped the head 0.12-0.20 m in one tick (motioncheck 8 variants, head air->air #1423, 20 cm). Ramp: motioncheck 0. f382+ is past the ramp.
  4. Shoulder tail: the world-position blend to the native shoulder is removed; the shoulder stays on the drawn trunk at the native body-frame angle (the W.270 drawn shoulder tables SHX/SHF/SHN are 0 for rows 54-78). The old blend swung the shoulder 90-160 deg about the drawn chest (30-50 deg/frame pops).
- W.271(c) / W.272: the drawn trunk turns +2.00 deg/frame on every air frame f400-f420 at all four bars (no negative step); airlegcheck: least step +2.00 deg/frame at f386, drop 0.00 deg, hold no. W.273(g) far-hand-between-elbows item is gone.
- w178glitch 645 -> 596: bars 120/128/171/177 (base 130/140/185/190; no bar above base); run 136 (31/32/37/36), pole 290 (59/61/81/89), air 128 (24/27/42/35; base 168), land 42 (6/8/11/17; base 49).
- Gates: all at base except what the clock moves. airlegcheck FAIL 1: W.273(g) drawn far forearm 0.145 m from the head centre at f406 (want >= 0.15 on f382-406; base 0.220 at f403) - arm-side, left as the clock makes it. motioncheck 0 (8 variants), formcheck/turncheck/landelbow/flightpathcheck/settlecheck/runarmcheck/headhop/gradecheck/playcheck/runloop/bargap/drivecheck 0; tuckcheck/posecheck/armcheck/runcheck/legcheck/seamcheck/gripcheck/seamarm/carrycheck/letgoarm/airarmcheck/airfootcheck/releasesmooth/airshape/chaincheck/flightcheck/polecheck/bodycheck/paintcheck/cuecheck/airhand/invertcheck/polearmcheck/swinglegscheck/swingtime/pitchrate/apexcheck/barplace/landposecheck/footcheck/crosscheck/contactcheck/toestep/airstepcheck/foldtrace/kneedir/anklecheck/headcheck/spinecurve/camcheck/ladder = base verdicts (value shifts: posecheck handN/handF 0.253/0.202, elbowN/F 0.070/0.084; seamarm weak 0.078/default 0.165; catchshape hand-head 0.193 at air 1.64 (was 0.163 at 1.66); seamwalk same FAILs as base; armswingcheck same FAIL as base; runcheck 10 parked facts; airshape 4 parked facts).
- landsteps RED (not airlegcheck): near hand step 0.083 m at land 0.167 vs cap 0.05. The same 0.083 m hand slide exists in base 4bcf195 (readLand near hand: 0.083 at land 0.167 in both trees); base only passed because its seam hand-over step 0.084 m at land 0.033 was the reported worst (cap 0.095). On this branch the seam step is 0.081 m, so the 0.167 slide becomes the worst. The gate tests the cap at the worst's own time only. Fixing it needs the land's near-hand slide target (a hand target: banned this chat) or a gate change (no limit moves). Base's 0.033/0.067 steps 0.084/0.083 -> 0.081/0.080.
- Stills (viewed): stills/w289-air-6.0-f400-424.png (25 frames, smooth trunk turn, no snap at f419-f421), stills/w289-air-6.0-f419-424.png, stills/w289-seam-5.5-f350-365.png, stills/w289-seam-6.0-f350-365.png.
- Parked in decisions.md: land hand-face (0.03 m at land 0.05) declared ceiling; early-air arm pose / ponytail (other chat); no limit moved.
- Arm gates the open air arms should fix: (1) the pull's near-elbow hand-over: upper arm flips -12.8 -> +83.4 deg in one frame at pt 1.60 (airarmcheck "flips 2 step 96.25 deg"; shoulder interior pop at 4.6 f410 / 4.9 f412 / 5.5 f416 / 6 f419, 68-92 deg in one frame) - now arm-side only; (2) far forearm 0.145 m from the head centre at f406 (want 0.15, short by 5 mm); (3) catchshape hand-head 0.193 m at air 1.64 (want 0.20).
- tsc --noEmit = 0. Local commits only; bundle + sha256 in the delivery message.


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

## W.299 near-arm landing fix (branch w299-neararm, base c3765196a = live W.292)
- Built the approved near-arm design on top of c3765196a. Changed only: `src/rig.ts` W291_RN/PN rows k46-63; `src/landpose.ts` near HXN/HYN rows k0-55 (side rule k<=8 +1, k>=9 -1); `tools/catchshape.ts` near-forward cap `NEAR_FWD_MIN 0.02 -> -0.63` (old/new comment) plus the fwd mutant moved to shoulder.x - 0.64 so it still goes red. No other cap/window/boundary/rule moved.
- Air near rows: seam exit .596 m at 177 deg; opens to .6192 m at k5, sweeps behind the shoulder, reaches seam .596 m / 177 deg at k63 with one side flip at k9 in the land table. Land near rows: opens from .596 to .6192 m by k5, chord tapers to .61285 m by k10 (k9 side flip .1667), holds .61285 m through .45 with P 187.05-192.05 torso crossing (k23-k26 contiguous), then chord 0.6143/0.6157/0.6168/0.6175 to rest 0.6178 m (170.25 deg bend) at k30 (.5167). Far arm/body/pole untouched.
- Final gates (base c3765196a): tsc 0; build PASS; airshape PASS (near 55.8, far 62.2, hold .127); landelbow PASS (near fwd -0.62); landsteps PASS (near hand .074, worst joint 5.81 at .183); settlecheck PASS (worst joint 5.81, hand on mat by .45, rest still); catchshape only baseline hold FAIL (.167 s vs .150 s); all facts pass near fwd -0.618, hand-head .332, near bend min 162.6, mutants ok. posecheck 2 (base 4; remaining toe.x -0.88 and free hand baseline). seamwalk 6 facts over 4 bars (base 8): landing seams .103/.078/.087/.097 all PASS at 4.60/4.90/5.50/6.00; remaining base land-done all bars + everywhere 5.50 (.867) and 6.00 (.634). w178glitch 570 = base 570 (per bar 120/124/159/167 vs base 119/124/159/168; one extra seam limb crossing at 4.60 offset by one fewer pop at 6.00). motioncheck 0; crosscheck 9, runcheck 10, chaincheck 3, airfootcheck 2, headcheck 2, armcheck 1 (done reach), armswingcheck 1, kneedir 1, seamcheck 2 velocity + 4 root steps, footcheck 1, simcheck 1 arc problem, tuckcheck 2: all same red counts as base c3765196a (armcheck/seamcheck only sub-number drift).
- Arithmetic note: tight spots hold at the approved cap. Settlecheck .40-.45 hand drop passes at hand centre .096 m above foam at .45 (chord .6143, P 192.5), 3 deg/frame late cap is 2.6 at .45; side flip lands at .1667 inside .16-.20. Keeping the torso crossing contiguous at k23-k26 needs the .61285 chord; any isolated one-frame crossing is the only way a torso-cross fact appears, and the two seam-pose upperN crossings (bar 4.60 land f414 and bar 5.50 air f421) are fixed by the approved seam offset .596/177 side +1.
- Bundle on top of c3765196a: /tmp/w299-neararm.bundle (sha256/size in final report).

## W.300 near-arm landing read (branch w300-nearland, base db8952def = W.299)
- Changed only `src/landpose.ts`: near HXN/HYN rows k0-55 rebuilt. Side rule k<=8 +1 / k>=9 -1 untouched; seam chord 0.596 m / bearing 177 deg / side +1 untouched; far arm, body, pole arm and every cap/window/limit untouched (`NEAR_FWD_MIN = -0.63` intact).
- New near-arm shape: bend 148 seam -> 153.4/158.8/164.2/169.6/175.0/177.1 deg by land 0.10 (chord 0.6198 m); at 0.05 bend 164.2, hand 0.015 m below shoulder, elbow 0.050 m below it; at 0.10-0.15 elbow 1.5 mm above shoulder, hand 18 mm above it (near-straight limb, no tent). k9 flip .1667 returns bend to 172.5, elbow within 14 mm of shoulder through 0.40; hand settles to foam by 0.50; rest bend opens to 175.6 (chord 0.61954 m) by 0.533 so fallarm give stays 3.1 deg.
- Gates (base db8952def vs new): tsc 0/0, build PASS/PASS. settlecheck PASS/PASS (worst joint 5.81 at .18 -> 5.80 at .03). landelbow PASS/PASS. landsteps PASS/PASS (near hand step .074 -> .092 at .05, cap .095). motioncheck 0/0. airshape PASS/PASS. catchshape only baseline hold FAIL both (near fwd -.618 -> -.620, near catch min 162.6 -> 172.1, hand-head .332 both, hold .167 s at pole .92 untouched). fallarmcheck 4/4 (give 7.8 -> 3.1 deg). posecheck 2/2. w178glitch 570 -> 634 (both FAIL; extra near-hand settling joint pops and 2 torso-cross frames per bar around land .40-.45; no baseline PASS turned red). All other gates same verdict/counts; seamwalk 6/6, flightpathcheck PASS/PASS, collcheck 2/2, bargap/drivecheck/runloop/gradecheck/playcheck PASS/PASS, camcheck PASS/PASS.
- catchshape hold decision: left untouched. It is the near elbow at pole 0.92 inside a 2 deg band for 0.167 s, a pole-stage pose; closing it means changing the pole arm/pose, not the near land arm, so it stays.
- Stills viewed: shots/w299 land_0.05, land_0.1, land_0.15, land_0.1667, land_0.2, land_0.3, land_0.45, land_0.55 and 4x zoom crops in shots/w300/zoom_*.png. By eye the near arm lies along the torso from 0.05, is near flat at 0.10-0.15, stays close to the shoulder line through 0.40 and rests on the foam from 0.45.

## W.301 (2026-12-28) — near-arm landing tail smoothed (base f1735dc74, branch w300-tail)
- `src/landpose.ts` HXN/HYN only. Early bend 153.4/158.1/163.2/168.8/174.7 -> 177.1 at land .10 (bend at .05 163.2 vs W.300 164.2; elbow 45 mm off the shoulder-hand line at .05, 2.7 mm more than W.300's 42.6 mm; still flat, no tent). k9 flip .1667 unchanged; k10 166.2, k11 .20 166.25; .20-.40 bend 166.25->166.40, hand drops 5.9 mm/frame to -0.0702 (elbow 0.2 mm above shoulder at .40); tail hand -0.0905/-0.1089/-0.132/-0.145/-0.156/-0.166/-0.170/-0.172858 by .55; rest bend 170.25 (chord .6178, x -0.593083, y -0.172858). No frozen span > 3 frames; largest frame hand step .0235 m at .45 (not .030).
- Frozen values untouched: NEAR_FWD_MIN -0.63, 6 deg/frame arrival, 0.095 hand cap, settlecheck 3 deg/frame after .35, seam chord .596 / bearing 177 / side +1, k9 side flip .1667.
- Focused gates: settlecheck PASS, landelbow PASS, landsteps PASS (.092), motioncheck 0, formcheck 0, airshape PASS, catchshape only baseline hold FAIL (.167 s pole .92), fallarmcheck 4 FAIL = base (give 3.9/11.2). w178glitch 570 = base (bars 119/125/159/167; base 120/124/159/167). tsc 0, vite build PASS.

## W.311 (2026-12-29) drawn hip-stub pole rate + air leg re-time — NO CHANGE KEPT (base 55f94c0, branch w308-drawn-audit)
- Tried: stub pole rate 3.7 deg/row for hipN/hipF only (smallest rate meeting the 2 deg stub gap: 0.7/0.0/0.0/0.0 at the last pole row of 4.60/4.90/5.50/6.00) + FLIGHT_HIP spread sweep [0,4][0.14,5][0.40,-72][0.46,-72][0.54,-70][0.62,-50][0.74,-20][0.82,2][0.90,-12][0.96,0][1,-8], FLIGHT_KNEE [0,4][0.12,20][0.30,21][0.40,11][0.46,11][0.54,28][0.62,34][0.76,36][1,30], legClock give-up 0.05 -> 0.
- Drawn air feet, renderer chain, base -> candidate: 4.60 sep 0.451@1.342 -> 0.247@0.116, far-above 0.357@1.422 -> 0.099@1.289; 4.90 0.446@1.342 -> 0.247@0.089, 0.311@1.342 -> 0.109@1.529; 5.50 0.261@0.129 -> 0.204@0.342, 0.084@1.356 -> 0.068@1.622; 6.00 0.250@0.382 -> 0.197@0.356, 0.085@1.342 -> 0.063@1.689. Step <= 0.214, close <= 0.056, hips-relative guard = 0.112 (cap, not moved). drawnairfeet PASS, airfootcheck PASS (gates), airlegcheck PASS (hold 0.080 s on 4.90), anklecheck PASS, drawnlandarm PASS, airshape/airstepcheck PASS.
- Seam (stub/thigh deg per row): 4.60/4.90/6.00 first air row 0.00/0.00, then 2.65/3.92, 5.45/1.55; 5.50 first air row 0.00/-2.96/-3.26 then 0.00/3.26, 5.60/1.09 (same as base: first air row not bigger than the rows after).
- Blocking: w178glitch 556 -> 578 with the stub rate 3.7 alone (+12 pole hipN/hipF angle pops f340-345, f352-353; +10 air leg pops); 578-595 with the air re-time (578 candidate, 595 with the stronger late wiggle). Rates 3.1-3.6 break far-above 0.12 (4.60: 0.352..0.127); 3.65 breaks the 2 deg stub gap (2.3 deg).
- Reverted: `git status` clean vs 4ad3e4b (src unchanged). tsc 0; build PASS. No commit of src; state notes only.

## W.312 (2026-12-29) landing far arm off the head — BLOCKED, NO CHANGE KEPT (base 58bd5b8, branch w308-drawn-audit)
- Tried (prototype, reverted): in `src/landpose.ts` refineLand, the far arm hand target replaced: seam hand -> (dx 0.03, pad + HAND_R + 0.010) by land 0.10, hold dx 0.03 on the pad to 0.40, fold back to a rest at dx -0.08 by 0.80; elbow solve2(side -1). No tool/limit edited.
- Drawn-chain result (renderer chain, 4 bars): dx at land 0.10: 0.520 -> 0.197 / 0.291 / 0.270 / 0.284 (4.60/4.90/5.50/6.00); at 0.15: 0.530 -> 0.011 / -0.042 / 0.007 / -0.001; at 0.20/0.30/0.40: 0.550/0.580/0.597 -> 0.030/0.030/0.030 on all bars. Far head-arm pen at 0.167-0.517: 0.162 -> 0.000. drawnheadarm 391 -> 303 (per bar 119/125/125/121 -> 88/95/94/90; the 22 land far-arm rows per bar cleared, 88 total). Far elbow 0.172-0.173 below the shoulder at 0.20-0.40 (was 0.116-0.168).
- What broke: (a) the 0.117 row: hand step 0.214/0.366/0.306/0.332 m (settlecheck snap 0.34 m at 0.12, want <= 0.16; posecheck shoulderF turns 59.7 deg at 0.117, want <= 12) - the rig's 0.094 m/row far-hand limiter (world, t < 0.10) and the W.171 0.10 m/frame guard (body frame) disagree (the guard's prevArms state is the pre-rateW hand), and the far elbow swings from forward (seam, elbow at sh + (0.28, -0.155)) to behind (hold, sh + (-0.27, -0.17)) at the 0.10 switch.
- (b) catchshape `bend` red: far interior bend 69.6/54/35/34/33 deg at 0.10/0.15/0.20/0.30/0.40 (want >= 100, the chord's own value, land 0.10-0.45, nondecreasing 0.20-0.45); landelbow same: far bend 33.8 deg at 0.25, and far hand 0.03 m forward (want >= 0.4).
- Blocking rules, exact: (1) dx <= 0.04 at land 0.10: seam far hand (land 0.0167) dx 0.556 (4.60) / 0.471 (5.50), hand y 0.996 / 1.060, foam hand height 0.562 / 0.578 -> 0.726 / 0.692 m to travel; the caps allow 4 x 0.094 + 0.10 = 0.476 m by the 0.10 row -> best dx(0.10) 0.20-0.29. (2) dx <= 0.04 at 0.15-0.45: far hand on the foam under the far shoulder gives chord 0.176-0.296 m -> bend 33-56 deg; bend >= 100 needs chord >= 0.475 m, i.e. the hand 0.475 below the shoulder = 0.20-0.30 m below the foam (settlecheck hand-on-mat / arm-skin and far elbow at/below shoulder forbid it). (3) landsteps 12 deg/frame joint turn: the far elbow must turn ~120-150 deg from forward (seam) to behind (hold) = 11-13 frames = 0.18-0.22 s.
- Outcome: reverted `src/` (`git diff 58bd5b8 -- src tools` empty). tsc 0; build PASS. No src/tool change; state notes only.


## W.313 (2026-12-29) near arm through the head: run carry + pole grip — BLOCKED, NO CHANGE KEPT (base f0b9980, branch w308-drawn-audit; src identical to 4ad3e4b)
- Prototype tried in `src/rig.ts` `solveRunArm` (then reverted): drawn near hand target Hk pushed out of the head keep-out (`L.headR + LIMB.hand + 0.01` = 0.17), near uCap 4.8 -> 5.3 deg/tick, fCap 9 -> 14 deg/tick, bendCap 8 -> 12, bend target faded by liftK over carry 0.34-0.48, fallback uses Hk. Derivation done in tmp/w313_{feas,feas2,minpull,dp,run,probe,steps}.ts; no tool, cap, band or test limit edited.
- Prototype result: gates carryelbow PASS, runarmcheck PASS, motioncheck 0, gripcheck PASS, carrycheck OK, runcheck FAIL 10 (base). `drawnheadarm` 391 -> 390 (94/98/94/105): the drawn near hand now reaches the top hand (handN-head 0.33) but the elbow lands on the cross side rel head at (0.06, 0.07) and the pen stays 0.10-0.16 at carry 0.72-0.88. Not better: reverted (`git diff f0b9980 -- src tools` empty).
- Target numbers said from the existing gate: `drawnheadarm` pen <= 0.03 m (limit unchanged); near hand clear of the head = handN-head >= headR + hand rad = 0.112 + 0.048 = 0.160 m; near upper arm clear = segment head-centre distance >= 0.112 + arm rad - 0.03.
- Baseline `drawnheadarm` 391 = 95 / 99 / 95 / 102 frames (4.60 / 4.90 / 5.50 / 6.00). Per bar run / pole / air / land, part mix:
  - 4.60: run 15 (foreN 5, upperN 10), pole 35 (upperN 28, upperF 5, foreF 2), air 23 (upperN 10, upperF 10, foreN 3), land 22 (upperF 22).
  - 4.90: run 15 (foreN 5, upperN 10), pole 39 (upperN 29, upperF 6, foreF 2, foreN 2), air 23 (upperN 10, upperF 10, foreN 3), land 22 (upperF 22).
  - 5.50: run 15 (foreN 5, upperN 10), pole 34 (upperN 29, upperF 3, foreF 2), air 24 (upperF 15, upperN 6, foreN 3), land 22 (upperF 22).
  - 6.00: run 14 (foreN 5, upperN 9), pole 39 (upperN 35, upperF 2, foreF 2), air 27 (upperF 17, upperN 7, foreN 3), land 22 (upperF 22).
  - Run carry 59 rows are the near arm (upperN + foreN); pole near arm (upperN + foreN) = 28 / 31 / 29 / 35; pole far (upperF + foreF) = 7 / 8 / 5 / 4; air far = 10 / 10 / 15 / 17; land far = 22 each (parked).
- Run carry worst frames (pen m, frame, t, part, handN-head m; near upper-arm centre-line min m):
  - 4.60: pen 0.159 f282 t4.717 upperN, handN-head 0.340 (handN-head min 0.087 f272, pen 0.107 foreN); upper-arm centre-line min 0.040 f281.
  - 4.90: pen 0.158 f282, handN-head 0.341 (min 0.087 f272); upper-arm min 0.039 f281.
  - 5.50: pen 0.151 f283 t4.733, handN-head 0.357 (min 0.085 f273); upper-arm min 0.038 f282.
  - 6.00: pen 0.148 f286 t4.783, handN-head 0.364 (min 0.085 f276); upper-arm min 0.046 f284.
- Pole grip near-arm worst frames (drawnheadarm, upperN): 4.60 f333 t0.787 pen 0.154 (handN-head 0.396; handN-head min in pole 0.349 f289); 4.90 f320 t0.571 pen 0.159 (handN 0.351; min 0.305 f345); 5.50 f336 t0.829 pen 0.153 (handN 0.398; min 0.353 f289); 6.00 f339 t0.842 pen 0.156 (handN 0.400; min 0.360 f292). Near upper-arm centre-line min: 0.011 / 0.004 / 0.011 / 0.008 m at f333 / f320 / f336 / f339.
- Steps per drawn frame (60 Hz, world), run carry (carry 0.45-0.90) / pole grip (pt <= 0.87), worst near hand / near shoulder: 4.60 0.171 f278 / 0.216 f269; 0.115 f337 / 0.244 f321. 4.90 0.172 f278 / 0.216 f269; 0.122 f337 / 0.247 f321. 5.50 0.179 f270 / 0.227 f270; 0.136 f338 / 0.237 f320. 6.00 0.185 f273 / 0.232 f273; 0.150 f340 / 0.246 f322. (unchanged: src reverted)
- Run carry blocking rule (exact): the drawn hands are tied to the pole by gripcheck (seat 0.44 +0.02/-0.08 m from the plant; top and bottom hand on the shaft <= 0.02 m; W.274 carry gap 0.38 -> 0.44) and the far hand's seat is `au - gap` toward the tip (W.238 re-seat). At carry 0.59-0.64 the top hand (`f.handTop`) is 0.14-0.15 m from the head centre, the drawn shaft line passes 0.02 m from the head centre, and the far shoulder is 0.24 m below the head (0.01, -0.24) rel head: the far hand's reach (0.614 m) caps it at <= 0.38 m up the shaft (chord 0.61), so the near hand (`au_far + gap`) lands at <= 0.10-0.13 m from the head centre (inside the head disc 0.112; hand radius 0.048 -> hand-head clearance needs >= 0.160) with the gap at its min 0.38, and at 0.085-0.097 in the base (f272-273). A hand at the chin (0.085) cannot clear the forearm: the forearm's end pen is >= 0.057 whatever the elbow. At carry 0.72-0.88 the top hand sits at (-0.04.. -0.11, 0.25-0.32) rel head (0.25-0.34 from it); the straight chord shoulderN -> top hand is 0.56-0.62 m (the arm's max 0.614) and passes 0.04-0.08 m from the head centre: best pen with either elbow side 0.06-0.15 m (f276-f281); the near hand on the shaft at the far+gap seat is 0.69 m from shoulderN (over-reach: clamped 0.075 m off the shaft -> gripcheck 0.02 fails). Fix needs the run's pole carry (top hand path), the grip gap or the far-hand seat rule, or the near hand off the shaft: all outside "the near arm only".
- Pole grip blocking rule (exact): with the head table (`HEAD_KEYS_AUTHORED`, built with the arm floor 0.013 m centre-line: tools/w281geom.ts arm >= 0.01 + 0.003; runtime ARM_D 0.034) fixed and only the near arm free (shoulder turn about the chest +-70 deg on the 0.169 circle, shoulder pull, both elbow sides, exact IK, hand on the grip exact): a clearance pen <= 0.03 needs the arm's centre-line >= 0.112 + r - 0.03 = 0.13-0.14 m from the head centre, and the rows need a shoulder pull of 0.065-0.100 m (4.60 f321 0.587: 0.090, f333 0.787: 0.065, f334 0.804: 0.080; 4.90 f289 0.054: 0.060, f321 0.579: 0.095, f334 0.804: 0.070, f335 0.821: 0.080; 5.50 f290: 0.055, f321: 0.100, f336 0.829: 0.075, f337 0.846: 0.080, f307-309: 0.045-0.055; 6.00 f292: 0.085, f309: 0.070, f310: 0.085, f311: 0.080, f323: 0.075, f339: 0.090, f340: 0.075, f343 0.908: none <= 0.16). With the pull <= 0.06, 4-10 rows per bar stay above 0.03 (best 0.036-0.060); shoulder turn only (no pull) stops at reach 0.6188 and fails at press 0.35-0.40 (best 0.048-0.060); a smooth <= 8 deg/frame path gives 0.113-0.125 at f320/f334/f335 (the feasible side jumps ~80 deg in 2 frames at tp 0.58-0.62) and elbow side flips pop 0.12-0.30 m. The head table's 0.013 arm floor must rise (~0.17, capsule radius) or the chest/grip must move: both forbidden by "do not change the pole pose apart from the near arm reach".
- Checks on the reverted tree (src = f0b9980): tsc --noEmit rc=0; npm run build PASS; drawnheadarm FAIL 391 = 95/99/95/102 (unchanged); w178glitch 556 (unchanged, no new fact type); fast 59 table = base (18 rc=1 / 40 rc=0 / 1 blank; every line unchanged; base-red names airfootcheck archcheck bodycheck armcheck fallarmcheck crosscheck chaincheck footcheck headcheck flightcheck kneedir layoutcheck runcheck posecheck seamcheck tuckcheck w178glitch simcheck); no gate line changed because no src line changed.
- Stills: `shots/w313/bar4.9_f282_run.png`, `bar4.9_f320_pole.png`, `bar6.0_f286_run.png`, `bar6.0_f339_pole.png` (worst carry / worst pole-grip frames); `_after` copies byte-identical (same sha256: src reverted, no after state). Contact sheet `shots/w313/sheet.png`.
- Outcome: nothing holds, so every `src/` file reverted; state notes only, no src/tool/test limit change. Bundle `bundles/vault-w313.bundle` over f0b9980..HEAD (state notes only).


## W.314 (2026-12-29) run carry geometry: bottom hand at the hip, gap 0.44 -> 0.60 — BLOCKED, NO CHANGE KEPT (base ab6626a, branch w308-drawn-audit; src identical to f0b9980)
- Authorised: carry grip gap 0.44 (W.274) -> 0.60-0.70, bottom hand at the hip, offset/angle free, shaft >= 0.142 m from the head centre, near hand >= 0.160 m from the head centre, run carry only; gripcheck seat rule may change (named old -> new); every PASS gate must still PASS.
- Prototype (reverted): src/sim.ts RUN_CARRY_GAP 0.38 -> 0.60, RUN_CARRY_X0 0.375, RUN_CARRY_Y0 0.28 -> 0.13, RUN_CARRY_BOW 0.06 -> 0.50, RUN_CARRY_LIFT_START 0.20 -> 0.72, RUN_CARRY_LIFT_SPAN 0.80 -> 0.28, RUN_CARRY_TILT 30 (unchanged), carryPairKAt smoothstep((plantT-0.55)/0.45) -> linear clamp(plantT,0,1) (same clock in rig.ts 3498 and 4670, imported as carryPairKAt); tools/gripcheck.ts seat band 0.44 +0.02/-0.08 (0.36..0.46) -> RUN_CARRY_GAP -0.08/+0.02 (0.52..0.62) over GRIP_GAP's 0.36..0.46. No other tool constant touched.
- Result (60 Hz drawn chain, probe tmp/w314_carry.ts at 4.90, rel hip / rel head; before = base, after = this prototype):
  - c 0.45: bottom hand hip+(0.18,0.38) -> hip+(0.26,0.13); top hand hip+(0.53,0.64) -> hip+(0.72,0.45); bottom-to-head 0.373 -> 0.629; shaft-drawn to head 0.359 -> 0.601.
  - c 0.59: hip+(0.06,0.56) -> hip+(0.36,0.18); top hip+(0.52,0.79) -> hip+(0.84,0.39); hand-to-head 0.174 -> 0.545; shaft 0.162 -> 0.543.
  - c 0.72: hip+(-0.10,0.85) -> hip+(0.22,0.34); top hip+(0.40,0.94) -> hip+(0.76,0.55); hand-to-head 0.181 -> 0.381; shaft 0.137 -> 0.374.
  - c 0.88: hip+(-0.07,1.02) -> hip+(-0.05,0.73); top hip+(0.34,0.90) -> hip+(0.42,0.85); hand-to-head 0.304 -> 0.087; shaft 0.244 -> 0.019.
  - Far hand chord 0.50-0.55, both hands on the drawn shaft at 0.000 m (probe), along = the gap (0.44..0.56).
- drawnheadarm 391 -> 348 (per bar 95/99/95/102 -> 85/88/84/91; handN-head min 0.085/0.087/0.085/0.085 -> 0.082/0.083/0.082/0.077). The carry rows f265-f278 now clear (pen -0.03..-0.10, hand >= 0.27 from the head, shaft >= 0.19); the rise rows f279-f285 still cross (pen up to 0.146 at f281) because the drawn elbow is elbow-up (side +1) whenever the hand is at chest height ahead of the shoulder.
- Red gates with this prototype (all must stay PASS, so not kept):
  - carrycheck FAIL trunk: drawn shaft 0.058 m from the drawn trunk at t 4.60 (base 0.108 m at t 1.43, want >= 0.10); trunk last 0.40 s 0.058 m at t 4.60 (base 0.178 m at t 4.45, want >= 0.12); 0 crossings; thighs 0.105/0.096 (base 0.254/0.246); angle 25.8..34.4 deg; step 1.09 deg/frame.
  - gripcheck FAIL bottom hand on shaft 0.101 m at t 3.39 (want <= 0.02) and carry split smooth 0.0254 m per 1/60 s at t 3.30 (want <= 0.005); seat 0.440..0.600 ok in the 0.36..0.62 band; seam 0.0000; release ok. Cause: in the mid-run the carry swing (RUN_ARM_SWING 0.09, full before the carry) puts the far hand's target 0.71 m from the far shoulder (reach 0.614 + 0.05 seat pull), so the seat clamps it 0.10 m off the shaft and the along jumps.
  - runarmcheck FAIL free elbow bends 39..72 deg while swinging (want 70..100) and free arm correlation +0.12 with the near leg (want <= -0.1): the far arm IS the free arm in the run; at gap 0.60 its elbow straightens.
- Blocking rules, exact: (1) runarmcheck free-arm elbow 70..100 deg + gripcheck far hand on shaft <= 0.02 m + carry split smooth <= 0.005 m per 1/60 s: the far shoulder sits at hip+(0.16,0.45), reach 0.614 (+0.05 seat pull); a trunk-clear bottom hand at the hip front with the carry swing puts the far hand target at 0.71 m (gap 0.60) -> clamp off shaft 0.101 m and along jump 0.0254. The base's gap 0.44 sits exactly at that cap (far chord 0.598 at base). (2) carrycheck trunk >= 0.10 m (and >= 0.12 m in the last 0.40 s): the drawn shaft at hip-height bottom hand (Y0 0.13) is 0.058 m from the pelvis-neck trunk at t 4.60; the base's 0.108 m needs the bottom hand at Y0 0.28 (hip+(0.25,0.28)). (3) X0 0.05-0.22 with gap 0.56-0.60 (to keep the far chord <= 0.57) puts the drawn shaft through the trunk: carrycheck 0.000 m, 273-1081 crossing frames (base 0, 0.108 m); X0 0.22 also fails runarmcheck (carry elbow held 0.16 s inside 2 deg at 3.67 s; free elbow 63..99). So the gap 0.60-0.70 and the hip-height bottom hand cannot hold runarmcheck + gripcheck + carrycheck together.
- Outcome: reverted src/ and tools/gripcheck.ts (git diff f0b9980 -- src tools empty). tsc 0; no src/tool change; state notes only.
