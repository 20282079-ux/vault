# W.472 attempt — motioncheck/landsteps NOT fixed, no push

- Tried to fix motioncheck's handF 21 cm jump at pole #1163: (a) run/pole lead margin 0.08 -> run only, (b) look-ahead clamp gated to the run, (c) lead margin per side (near arm only), (d) pole ramp blend from the base pose over 8 frames, (e) keep fallback clamped to 13 deg/frame.
- Results: (b)+(c) lowered the pole clearance (cu pp 0.168/0.194/0.182/0.175, under 0.194 on 3 bars) -> rejected. (d) put the arm back on the base pole pose: hidden pen >0.03 2/3/1/2 frames and handN 29 cm at pole #1163 -> rejected. (a) pole e 0.212 (was 0.190), handF hip-relative step still ~20 cm at pole 0.054/0.071.
- Root cause found but not fixed: the drawn far hand in the first pole frames (motioncheck chain with the run->pole seam) wanders relative to the hip midpoint by 0.12-0.21 m per 240 Hz frame, while W.464's is 0.000-0.070 m. The base pole pose at the pole start is NOT clear of the head (cu 0.23-0.25 with the head passing), so the solver must move the arm there, and its 13 deg/frame + budget clamp leaves the hand off the grip during the seam blend frames.
- src/rig.ts restored to 6d597b5 (the shipped state). Live bundle stays index-DITfKi30.js.
- landsteps (hand 0.104 vs cap 0.095), the 10 gate rewrites, the full suite and the strips were not done.
- Probes: tmp/q578.ts (240 Hz drawn chain, first pole frames), tmp/q579.ts (same on the motioncheck chain with the seam).
