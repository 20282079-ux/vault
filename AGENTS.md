# VAULTR — project rules

## Desktop only

- VAULTR is a desktop browser game. **Desktop is the only platform we design, test and fix for.**
- **Phones and tablets are out of scope.** Do not add or tune mobile/tablet layouts, touch ergonomics, safe areas or mobile breakpoints, and do not treat phone- or tablet-only findings as defects or blockers. Skip any change whose only benefit is a phone or tablet.
- `npm run camcheck` enforces this: its viewport list is desktop-only (laptop 16:9, 1440×900, 1080p, ultrawide). A framing or size failure there is a real desktop bug worth fixing; anything that only shows up on a phone is noise.
- Pointer/touch input that already works may stay, but it is not a requirement and must not drive design decisions.
