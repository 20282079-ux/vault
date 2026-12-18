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

## W.274 current branch state
- Branch `audit/w273-fresh-eyes` on `118a3c0` (W.273); only `AUDIT-W273.md` and the state files changed (source/gates untouched).
- Audit findings, root causes and the fix order are in `AUDIT-W273.md` and `state/now.md`.
- Own audit tools live in gitignored `audit/`: `walk.ts` (60 Hz sequential walk, deep clone, game camera), `seq.ts`, `gameseq.ts`, `measure.ts`, `cam.ts`, `poleleg.ts`, `handpop.ts`; outputs `audit/*.out.txt`, strips `audit/img/`.
- Two pose chains: `drawGovern` (`src/rig.ts:810`) only at ~60 Hz; raw rig at `dt<0.012`; `W270_*` tables (`rig.ts:755-770`) only at 60 Hz.
- `tools/w178glitch.ts readVault()` does not clone frames; `f.cm` aliases the live sim for rows f363+.

