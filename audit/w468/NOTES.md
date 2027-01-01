# W.468 — arms up and out: prototype built, measured, reverted (air ramp blocks; land holds)

No code landed; tree = W.464 (src clean, tsc passes). Prototype patch: `tmp/W468_arm_upout_attempt.patch`.
Probe: `audit/w468/probe_arm_upout.ts` (renderer chain, both arms, pen + angle + step per frame).

## New rules used (as given)
- Far hand in land: >= 0.30 m above the mat line from the seam to land 0.45 s, then settle after 0.45 s.
- Far elbow height: free (above the shoulder allowed).
- Far elbow bend: 15-150 deg.
- Arm direction air + land: 95-135 deg from the torso's down axis (pelvis -> chest), up and out.
- Head, neck, L.headR, PEN_MAX, 1 cm depth, every rate/step cap unchanged.

## Prototype (what was built in `buildRig`, last pass, drawn-only)
Both arms: upper arm at 115 deg from the down axis on the away side, forearm at 145 deg (bend 150),
bone lengths 0.32/0.30 exact.
- Air: ramp from the let-go pose (captured at the first air frame) to the up-and-out pose over 0.30 s,
  then hold to the seam (one path, no flip, no chord cross).
- Land: the same pose from the seam to 0.45 s, then blend back to the mat pose over 0.45-0.85 s.

## Result on bar 4.60 (`q570.ts 4.6`)
- Land seam..0.45 s: visible far arm pen -0.060..-0.092 (was +0.023..+0.162), near -0.035..-0.057;
  angle -115 deg, bend 150 deg on every row. Settle 0.53-0.72: far pen -0.085..-0.025, near -0.053..-0.051;
  0.88-0.92: far pen 0.007..0.011 (visible, under 0.03), near -0.051.
- Max drawn step 60 Hz land: shoulder 0.076, elbow 0.078..0.079, hand 0.082..0.084 (W.464: 0.074/0.076/0.076)
  -> land steps hold at the old size (the extra 0.002 is the settle shoulder move).
- Air 0.25..1.66: pen <= -0.074 both arms, angle -115, bend 150 (the whole late air clears).
- Air let-go ramp 0.09..0.20: FAILS.
  f354 air 0.116: far pen 0.142 m VISIBLE (near 0.004), f355 0.142 far 0.013 V, f356 0.169 fine.
  The let-go arm sits at +111 deg (far) / +142 deg (near) from the down axis; the target is -115 deg
  (+134 deg far, +103 deg near). The torso itself turns ~10 deg/frame in the fall, so the world
  upper-arm step during the ramp is 14-21 deg/frame (measured 21 deg at air 0.15-0.20) against
  airarmcheck's 13 deg/frame cap. Spreading the ramp only moves the swing into the crossing frames.
- 4.90: same picture; air ramp step 0.20 elbowN / 0.297 handF at air 0.22-0.25; land visible pen clean.

## Why nothing shipped
- The land pose holds (pen <= -0.035 visible, steps at baseline), but the seam needs the air's last
  pose to be the land's first pose (seamcheck / airarmcheck SEAM_MAX 3 deg). Changing the land alone
  jumps both arms at the seam by 0.30-0.55 m.
- The air step fails in the let-go ramp: f354 (4.60, air 0.116) far pen 0.142 m visible and the
  14-21 deg/frame world upper-arm step against the 13 deg/frame cap. The blocker is the let-go arm
  angle (+111/+142 deg from the down axis) versus the clearing pose (-115 deg) while the torso turns
  ~10 deg/frame: the relative swing budget left for the arm is ~3 deg/frame (13 - 10), so 103-134 deg
  needs ~35-45 frames, but the crossing starts 8-12 frames after the let-go.
- Plant near arm (step 3) not reached.

## Numbers unchanged (W.464)
- drawnheadarm visible > 0.03 = 41/49/52/54 = 196; all-pen > 0 = 263.
- 3D clearance worst air 0.006/0.005/0.000/0.016, land 0.002/0.003/0.002/0.007 (need 0.194).
- Suite not re-run (source identical to W.464). Nothing pushed; key not used.
