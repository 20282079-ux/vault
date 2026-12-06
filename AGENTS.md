# VAULTR — project rules

## Desktop only

- VAULTR is a desktop browser game. **Desktop is the only platform we design, test and fix for.**
- Supported window: landscape desktop browsers from **1024×768** up, including ultrawide. Anything narrower or portrait — phones, tablets, split-screen slivers — is best-effort; do not spend a turn on it.
- **Phones and tablets are out of scope.** Do not add or tune mobile/tablet layouts, touch ergonomics, safe areas or mobile breakpoints, and do not treat phone- or tablet-only findings as defects or blockers. Skip any change whose only benefit is a phone or tablet.
- This is a decision, not an omission: do not add phone/tablet screenshots, harnesses, viewports or checks back into the project, and do not "restore mobile support" as a cleanup.
- `npm run camcheck` covers desktop only: its viewport list (1024×768, laptop 16:9, 1440×900, 1080p, ultrawide) is the definition of "desktop" here. A failure there is a real desktop bug; phone framing is not tested and is not a defect.
- Pointer/touch input that already works may stay, but it is not a requirement and must not drive design decisions.
