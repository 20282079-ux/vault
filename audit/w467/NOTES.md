# W.467 — far hand path + chest twist (land) and air mirror elbow: measured, nothing landed

No code change. Tree = W.464 (HEAD source identical). Nothing pushed; live bundle stays `index-BlQQXcaR.js`.

## Limits used (from the user's message this turn)
- Far hand in land: seat 0.00 m -> may sit up to 0.35 m further out from the body midline and up to
  0.20 m further forward, still on the mat within the 1 cm depth rule (y = pad + HAND_R + 0.010).
- Chest twist air+land: 0 -> up to 12 deg, ramped <= 2 deg/frame.
- Everything else unchanged: head, neck, L.headR 0.112, PEN_MAX 0.03, steps, catchshape bend >= 100,
  landelbow side -1, far elbow <= shoulder, elbow >= foam + 0.048, chord <= 0.62.

## 1. Land: the far hand freedom does not clear the head
Scan (tools/landread.ts drawn rows, land 0.08..0.62, 4 bars; tmp/q563 -> `hand_freedom.txt`): for each
row, the far hand on the mat line (pad + 0.048 + 0.010) at x = current + d, d from 0 to +0.36 m
(forward = out from the midline on the mat), far elbow solved side -1, chord 0.30..0.62, far hand
>= 0.405 forward of the shoulder; accept only if pen <= 0.030 AND bend >= 100 deg AND elbow <= shoulder
AND elbow >= pad + 0.048.
- Feasible rows: 4.60 3/33, 4.90 19/33, 5.50 6/33, 6.00 7/33. NONE: 4.60 30/33 (land 0.133..0.617),
  4.90 14/33 (0.300..0.517), 5.50 27/33 (0.183..0.617), 6.00 26/33 (0.200..0.617).
- Best pen over ANY forward shift (constraints relaxed): the best shift is +0.00..+0.03 m on nearly every
  row; best pen stays 0.02 (4.60 0.133) to 0.15 (4.90 0.350), 0.04..0.13 (6.00 0.200..0.317).
- Why: the head centre sits 0.23 m from the far shoulder at about -20 deg; the upper arm from the shoulder
  must pass the head ball (headR 0.112 + arm 0.052 + 0.03 = 0.194 m). With the elbow <= shoulder and the
  elbow >= foam + 0.048 (foam ~0.60, head centre y ~0.61-0.62), the only clear corridor is elbow ABOVE the
  shoulder (+26 deg) or buried in the foam (-65 deg). Holding the hand on the mat and moving it along x
  turns the chord, not the upper-arm cone. So the 0.35 m out / 0.20 m forward freedom is not enough.
- The 12 deg chest twist moves the far shoulder about the chest by 0.169 * 2 sin(6 deg) ~ 0.035 m. The
  head is 0.23 m from the shoulder: the tangent cone (half-angle asin(0.194/0.195) ~ 84 deg) still has
  its upper edge above the shoulder and its lower edge under the foam; 0.035 m does not open a corridor.

## 2. Air: the mirror elbow fixes the late air but not the seam
Drawn air rows (renderer chain, 60 Hz; tmp/q566 -> `air_mirror_<bar>.txt`): pen now / pen with the mirror
elbow (reflection about the chord midpoint), chord, overF.
- pen > 0.03 now (visible): 4.60 15 (early 1: f359 air 0.249 pen 0.048; late 14: f382..f412),
  4.90 19 (early 3; late 16: ..f415), 5.50 19 (early 0; late 19: ..f424), 6.00 20 (early 0; late 20: ..f429).
- Mirror pen: all late frames <= 0.003 (worst -0.019 at 4.60 f409; -0.005 at 4.90 f415; -0.027 at 5.50 f424;
  -0.030 at 6.00 f429). Mirror pen on the EARLY frames is 0.08-0.16 (worse than now: 4.60 f356 0.161), so
  the mirror can only own the late air, and the early pen (4.60 f359 0.048; 4.90 3 frames) stays > 0.03.
- The last air frame before the seam is a visible late offender in every bar:
  4.60 f412 air 1.662 pen 0.126 (mirror 0.003); 4.90 f415 air 1.689 pen 0.137; 5.50 f424 air 1.809
  pen 0.154; 6.00 f429 air 1.876 pen 0.148. The land's first drawn frame (land 0.017) draws the far elbow
  from landPose: side -1, h -0.140, pen 0.023 (hidden from land 0.033).
- A chord cross needs the chord at 0.6198 m or more (|h| <= 0.0084 at 3 deg/frame, since h = 0.32 sin a).
  The drawn air reach clamp is min(reach, 0.596 + 0.0025 sin) (rig.ts ~5296), so the air chord cannot go
  above ~0.5985 without changing that clamp.
- Crossing sizes: elbow offset 2h = 2*0.14 = 0.28 m; elbow direction swing 2 asin(0.14/0.32) = 52 deg.
  At the rig's 3 deg/frame cap that is 18 frames (0.30 s); at the land's step caps (limb <= 0.05 m/frame)
  0.28/0.05 = 6 frames; at the seam cap (3 deg) 1 frame = 0.
- The only window that leaves the late air mirrored is after f412, i.e. land 0.017..0.10 (5 frames before
  landelbow's side -1 at 0.10): 52 deg / 5 = 10.4 deg/frame and 0.056 m/frame (over landsteps' 0.05 m),
  and the land's far hand (0.55 chord) would have to stretch to 0.62 (0.07 m) while on/above the mat.
  So the crossing cannot fit: the visible last air frame (pen 0.126..0.154) and the land side -1 at 0.10
  are 5 frames apart and the crossing needs 6 (rate cap 0.05 m/frame) to 18 (3 deg/frame).
- The air mirror placed in rig's air elbow solve (`airElbow(..., mirror)` at air >= 0.84) was tried and
  reverted: the later drawn-air passes (W.270/W.281 tables) own the far arm and the pen list was unchanged.

## 3. Numbers (unchanged from W.464)
- drawnheadarm: visible > 0.03 = 41/49/52/54 = 196; all-pen > 0 = 263. Near arm at the plant (run f282-f284,
  pole f286-f289, pen 0.06-0.146) is a run/pole pose fact; the land change does not touch it; still open.
- 3D clearance (far upper-arm axis to head centre, worst per bar; need 0.194 m):
  air 4.60 0.006 (f409), 4.90 0.005 (f413), 5.50 0.000 (f422), 6.00 0.016 (f429);
  land 4.60 0.002 (f431), 4.90 0.003 (f436), 5.50 0.002 (f443), 6.00 0.007 (f448).
- Max per-frame drawn step: unchanged (audit/w466/steps.txt).
- Suite: not re-run (source bit-identical to W.464).
- shoulderF 7.0 deg at 0.32: unchanged (no pose change).

## Exact limits and the one blocking number per case
- Land hand freedom used: 0.35 m out, 0.20 m forward, on the mat (pad + HAND_R + 0.010). Blocker: the
  upper-arm cone from the shoulder to the head ball (0.194 m; head centre 0.23 m from the shoulder,
  0.064 m above the mat line): elbow >= foam + 0.048 closes it while elbow <= shoulder caps it at 0 deg.
  Frames still infeasible: 4.60 land 0.133-0.617 (30 rows), 4.90 0.300-0.517 (14), 5.50 0.183-0.617 (27),
  6.00 0.200-0.617 (26).
- Air mirror: fixes 14/16/19/20 late frames; 1/3/0/0 early frames stay; the seam window (f412..land 0.10)
  is 5 frames vs 6 needed at 0.05 m/frame (elbow 0.28 m) and 18 at 3 deg/frame.
