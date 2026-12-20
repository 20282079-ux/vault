# now

W.274 RUN + RUN CAMERA pass, branch `w-run-w274` off main `118a3c0`.
Commits: 148ee3e (60 Hz drawn legs), 4e84efa (gait), 92fd079 (trunk lean),
38319f8 (carry swing), 4e31375 (camera follow), 8e730b4 (state),
7cc068f (W.274b camera: lead point rides the hip, plant approach is a ramp),
c9cb5f1 (W.274b run swing: world-space Bezier landing, spread the plant rise),
38fa2f6 (state), bc5f377 (W.274c carry hand +3 cm, drawn root -2 cm on the plant rise).
No push.

## W.274b camera (7cc068f), `src/camera.ts`
- Run lead point = `sim.hipX + RUN_LEAD` (2.45 m, matches the pole stage's
  first plant frame cx-hipX so the seam is continuous). The bar-widen x shift and
  the plantBlend are gone.
- `RUN_RAMP_S = 4.3` s linear time ramp over the run: the framing scale goes
  from the run framing to `min(framing.scale, sBar, sVert)` (the plant box and bar
  stay in the safe area; `safe = max(4, min(W,H)*0.04)`), zoom centre y to
  `(BAR_H+0.55 + BOX_Y-0.5)/2`. The plant still ends framed on the box: camcheck
  PASS.
- Probe (1280x720): run max pan **15.3 cm/frame** (9.2 m/s, f285; was 30.0 at
  f205), max zoom **0.26%/frame** at f118 (was 3.13% at f197). Steady f0..f170
  pan 15.0, zoom 0.26%. Per view max run zoom: 1024x768 0.37%, 1440x900 0.30%,
  1920x1080 0.26%, 2560x1080 0.15%; pan 15.3 all views. "run+plant" (incl. the
  pole stage) pan 16.4 cm/frame, zoom 3.44%/frame = the pole's own framing jump
  (capped at 3.5%, same as baseline).

## W.274b run swing (c9cb5f1), `src/sim.ts`
- The swing's landing is a world-space cubic Bezier from the folded pose
  (uS 0.62) to the next plant point: start tangent 1.12x the hip's travel,
  landing control point 0.30x (the target arrives at the plant with no speed, so
  the plant takes over without a jump: posecheck/ seamwalk 240 Hz).
- SWING_THIGH / SWING_KNEE re-tuned to near-constant rates (thigh peak 112 deg at
  u 0.62, knee 156 deg), toe-off offsets additive, swing foot pitch authored in
  world space (lerp of toe-off/contact pitch - 0.55*sin(pi u)^1.5).
- Leg-length clamp: `drawnLift = 0.06*smooth((plantT-0.72)/0.23)` keeps the
  swing target 6 cm extra inside the leg while the DRAWN root slides up onto the
  plant solve (arrive), so the takeoff leg no longer goes straight against the
  lifted rig hip.
- Worst drawn joint step in the run: **26.0 cm at kneeN f281** (f280->f281),
  was 34.4 cm at kneeN f282->f283. The last stride is now a plateau: kneeN 24.7
  (f280), 26.0 (f281), 25.9 (f282), 25.8 (f283), 23.3 (f284), 22.6 (f285);
  kneeF 24.7; ankles 24.0/23.6; toes 24.1/23.5. Body travel 15.3 cm/frame.
  This is ~1 cm above the "about 25 cm" target: the takeoff geometry (rig hip
  ~4 cm above the gait hip, chord 0.90 m) sets that floor for the drawn knee's
  bend angle.
- Seam: seamwalk plant seam **0.004 m** per 1/240 frame (kneeF t 4.7792; was
  0.008 m), release 0.021, landing 0.032. Seam f285 pose moved 4 mm; the frame
  boundary is unchanged (run ends f285, pole starts f286).
- Free hand at f282..f285 8.3 mm; thigh -31.6..112.8 deg; knee interior near
  swing 30.8..169.2, far 30.7..159.9; pole-leg clearance 0.5 cm (thighF t 3.85).

## W.274c (bc5f377), `src/sim.ts`
- `RUN_CARRY_Y0` 0.28 -> 0.31: the carry hand and the drawn shaft rise 3 cm.
  Pole-leg clearance 0.5 -> **3.5 cm** worst at thighF t=3.85 (f231). Carry
  angle 25.5..33.6 deg unchanged; carrycheck trunk clearance 0.123 m (was
  0.126, still >= 0.12); free hand at f282..f285 0.0 mm.
- Drawn root 2 cm lower over the plant rise: `root.y -= 0.02 * smooth((plantT
  - 0.50)/0.10) * (1 - smooth((plantT - 0.88)/0.12))` (f270..f283, fades out
  by f285 so the seam pose is unchanged). Worst drawn joint step 26.0 ->
  **25.1 cm at kneeN f283** (f282->f283); free elbow elbowF f279 also 25.1
  (was 23.8). Tried 2.5 cm (elbowF 25.1, kneeN 25.0) and a later fade (25.3):
  kept 2 cm with the 0.88 fade.
- Camera unchanged: run max pan 15.3 cm/frame, max zoom 0.26%/frame.

## Gates after bc5f377
tsc 0, posecheck 0, runcheck PASS (pole clearance 3.5 cm), camcheck PASS,
legcheck PASS, gripcheck PASS, carrycheck PASS, simcheck 0, kneedir 0,
seamwalk PASS (plant seam 0.004 m, everywhere 0.094 m). motioncheck 9 and
formcheck 1 = the baseline counts (air/land facts and the no-tap power floor,
other chat). No pinned number moved; no gate threshold changed. Strips:
`audit/img/run-strip-w274c.png` (f0..f284 every 2),
`audit/img/run-strip-w274c-late.png` (f265..f285 every 1, viewed).
