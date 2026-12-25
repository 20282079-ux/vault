# context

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
