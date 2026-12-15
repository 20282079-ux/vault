# VAULTR — project rules

## Supported targets

- VAULTR is a browser game for landscape desktop windows from **1024×768** up (including ultrawide) **and** for a phone in portrait at **390×844** with touch. 1280×720 is a supported small window too.
- Desktop at 1440×900 and 1024×768 is the reference look: do not move, restyle or re-frame those layouts. Desktop changes belong in the phone/small-window blocks only.
- On a phone the canvas tap is the single control (tap to plant / swing / turn / continue), the HUD stays readable, and the result and summary cards must fit inside the visual viewport without scrolling.
- `npm run camcheck` covers the desktop viewports (1024×768, laptop 16:9, 1440×900, 1080p, ultrawide). A failure there is a real desktop bug. Phone framing is checked with the phone stills (390×844: title, clear confirmation, result card, run summary) plus 1280×720 title and summary.
- Touch input is part of the game on phones: keep the tap-to-play path working and do not regress it.

## Session state

This repo keeps its state in `state/`: `now.md` (goal, current step, next action,
the do-not-move numbers and the named reds), `progress.md` (one append-only entry
per pass), `decisions.md`, `context.md`. Read `state/now.md` first in a fresh
session.

Current pass: **W.178** — the run's stride audit (`tools/w178run.ts`, 12 of 15
gates ok) and the whole-vault glitch check (`tools/w178glitch.ts`,
`tools/w178still.ts` -> `stills/w178-glitch.png`). The arms' gates are the named
plateau (the two-hand carry locks the arm); the plant's hand-over is the worst
drawn step left.
