# VAULTR — project rules

## Supported targets

- VAULTR is a browser game for landscape desktop windows from **1024×768** up (including ultrawide) **and** for a phone in portrait at **390×844** with touch. 1280×720 is a supported small window too.
- Desktop at 1440×900 and 1024×768 is the reference look: do not move, restyle or re-frame those layouts. Desktop changes belong in the phone/small-window blocks only.
- On a phone the canvas tap is the single control (tap to plant / swing / turn / continue), the HUD stays readable, and the result and summary cards must fit inside the visual viewport without scrolling.
- `npm run camcheck` covers the desktop viewports (1024×768, laptop 16:9, 1440×900, 1080p, ultrawide). A failure there is a real desktop bug. Phone framing is checked with the phone stills (390×844: title, clear confirmation, result card, run summary) plus 1280×720 title and summary.
- Touch input is part of the game on phones: keep the tap-to-play path working and do not regress it.

## Session state

This repo keeps its state in `state/`: `now.md` (current pass, findings, next
action), `progress.md` (one append-only entry per pass), `decisions.md`,
`context.md`. Read `state/now.md` first in a fresh session and update these
files at the end of every pass so no session depends on chat history.

Current pass: **W.274** — fresh-eyes audit of W.273 (`118a3c0`) on branch
`audit/w273-fresh-eyes`; report in `AUDIT-W273.md`; findings and next action in
`state/now.md`.
