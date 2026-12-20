# context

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

## W.241 current branch state
- Branch `w-run1` on `6bc199d`; changed files `src/sim.ts`, `src/rig.ts` plus these state files.
- W.241 fold/reach/run pass is in `state/now.md`; `w178glitch` 264 (350 baseline); no limits loosened; remaining green-gate regressions and reds are named there.


## W.274 context
- Branch `w-run-w274` (base 118a3c0); commits 148ee3e, 4e84efa, 92fd079, 38319f8, 4e31375 + state.
- New tools: `tools/runprobe.ts` (60 Hz drawn chain probe: plants, slide, knee ranges, lean, hand offsets, largest joint step, camera pan/zoom, seam), `tools/runstrip.ts` (side strip renderer; env F0 F1 STEP COLS CW CH SCALE OUT; width = COLS*CW).
- Final strip: `audit/img/run-strip.png` (960 wide, f0..f284 every 2nd frame), crop `audit/img/run-strip-late.png`.
- tools/chaincheck.ts does not exist in this tree; seamwalk + runcheck + simcheck were the chain gates.
- Baseline failures left untouched (other chat's domain): motioncheck 9 (air/land), formcheck 1 (no-tap power floor).

## W.274b context
- Branch `w-run-w274`: 7cc068f camera ramp (RUN_LEAD 2.45, RUN_RAMP_S 4.3), c9cb5f1 swing Bezier + world foot pitch + drawnLift. State files updated.
- New strips: `audit/img/run-strip-w274b.png`, `audit/img/run-strip-w274b-late.png` (f270..f285).
- Worst run joint step 26.0 cm kneeN f281 (was 34.4 kneeN f282->f283); run camera max pan 15.3 cm/frame (f285), zoom 0.26%/frame (f118) at 1280x720; seamwalk plant seam 0.004 m (was 0.008).

## W.274c context
- bc5f377: RUN_CARRY_Y0 0.31 (pole-leg clearance 3.5 cm at thighF t=3.85), drawn root -2 cm on plantT 0.60..0.88. Worst run joint step 25.1 cm (kneeN f283; elbowF f279 25.1). Seam 0.004 m. Strips audit/img/run-strip-w274c.png, -late.png.
