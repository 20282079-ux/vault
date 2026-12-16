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

