# W.394 audit — release hand / near arm, far arm in the air, catch window

Base: `main` c6f00a7 (W.393, live bundle `index-DPtoNg4s.js`). Branch
`freebuff/fa43274ec429a5afe7042cc0`. Everything below is measured on the drawn
(60 Hz renderer chain, `rend.prevJoints`) rows; dump `tools/w394dump.ts` →
`audit/w394_table.json` (base copy `audit/w394_table_base.json`), limbs
`upperArm 0.32 foreArm 0.30 hand 0.048 headR 0.112` (upper-arm radius 0.062→0.048,
forearm 0.045→0.03).

## 1. Release hand and near arm across the head

### 1a. The hand at pole 0.637 — blocked (no-go)

The hand that goes into the head is the far hand (`handF`, the top grip on the
planted pole). Drawn rows, worst row per bar:

| bar | pole t | head–handF | pen (0.160 − d) | head–pole shaft |
|---|---|---|---|---|
| 4.60 | 0.637 | 0.072 | 0.088 | 0.072 |
| 4.90 | 0.637 | 0.041 | **0.119** | 0.041 |
| 5.50 | 0.629 | 0.057 | 0.103 | 0.057 |
| 6.00 | 0.625 | 0.076 | 0.084 | 0.076 |

The seat `|handTop − handLow|` is 0.439 m on all bars (gripcheck wants
0.44 ± 0.02 and the hands on the shaft ≤ 0.02 m until close-off pole 0.70;
`tools/gripcheck.ts` reads the bare `buildRig(f)`, the drawn chain is the same
grip). So the far hand can move at most 0.02 m off the shaft → the hand pen can
drop from 0.119 to 0.099 at best, and the shaft itself passes 0.041 m from the
head centre (pen 0.112 − 0.041 = 0.071 m). Clearing needs the head ≥ 0.071 m
off the shaft or the top hand off the pole ~0.10 m earlier. The head pose
(`rig.headAng`) and the pole arm/elbow code are closed items, the gripcheck
seat is a gate rule. **No legal pole pose; unchanged.**

### 1b. Near upper arm through the head, air 0.009–0.169 — blocked (no-go)

Near shoulder → head centre, drawn rows (bar 4.90): t 0.009 d 0.221 b −132.4°,
0.036 0.188 −125.7°, 0.062 0.174 −113.6°, 0.089 0.173 −123.6°, 0.116 0.201
−154.7°, 0.142 0.226 −175.9°, 0.169 0.242 +171.4° (4.60 similar, d 0.187–0.243;
5.50/6.00: 0.390 at 0.009, 0.189 at 0.102/0.116).

With the elbow on the + side (`airarmcheck`: one side for the whole air, no
flips; `landelbow`: near side +1 through land 0.16; pole near ray −158.6° at
4.90, −159.6° 4.60, −129.4° 5.50, −129.3° 6.00) the upper-arm ray = hand
bearing + α(r), r ≤ 0.598 (elbow interior ≤ 150°). For the upper arm to clear
the head disc (headR + upper-arm radius = 0.160/0.170 m at the shoulder end)
the ray must point away from the head bearing:

- at 0.009 (d 0.221, b −132.4°): clear rays only −82.9° … −38.5° (bar 4.90).
  The pole release ray is −158.6°: the turn is **≥ 76° in one row**, cap 13°/frame
  (`airarmcheck`). The closest clear pose needs hand step ≥ 0.309 m and elbow
  step ≥ 0.40 m; `seamwalk` release seam caps a drawn joint at 0.16 m and the
  W.146/W.171 hand guard at 0.10 m/frame.
- at 0.062–0.089 (d 0.173–0.174): the elbow ray must sit inside ±23° of +66°
  (the bearing opposite the head — the head disc leaves only that cone).
- at 0.116 (d 0.201, b −154.7°): clear rays ≥ −98.9°; the pole ray can reach at
  most −158.6 + 3×13 = −119.6° → 21° short (hand step also 0.10–0.15 m/frame
  while it turns).
- 5.50/6.00: head 0.39 m away at 0.009 (clear pose exists at ray −114.7°, hand
  step 0.028 m, ray turn 14.7° — still just over the 13°/frame cap); the
  overlap rows 0.102–0.169 have head 0.189–0.219 m at b −102° … −157° and the
  ray cannot leave the forbidden arc within the 13°/frame turn from the pole
  ray.

**No legal near-arm sequence in early air for any bar within the gates
(airarmcheck 13°/frame, one elbow side, seamwalk 0.16 m seam, W.146 0.10 m).**
The 0.08–0.15 m read through air 0.009–0.142 stays; the same numbers that make
it blocked are in `tmp/w394_an.py` / the table above.

## 2. Far arm in the late air — fitted, measured, NOT kept (trial only)

Problem: `upperF` through the head air ~1.37–1.88 (worst 0.159 at 4.90 1.64,
0.162 at 5.50 1.78, 0.148 at 6.00 1.876). Geometry: far shoulder→head 0.233–0.241 m,
head bearing −17° … −49°, far hand bearing +1.5° … +27° (late air), far elbow
side −1 (same side as the pole seam and the land far elbow; `airarmcheck`
flip count 0), r 0.552–0.566. With side − the elbow ray = ph − α(r) ≤ ph, so
with the hand on its old spot the elbow always sweeps through the head.

Trial (fit in `tools/w394fit.mjs` on `audit/w394_table_base.json` → lift table
for the drawn far hand bearing in the W.291 air block, bare table untouched;
`audit/w394_fit.json` = the 29.5° fit), three curves tried:

1. full lift through the last air row (47.5° at k 63, far hand 0.44 m up):
   clears all of 1.37–1.88 but breaks the landing hand-over — `settlecheck`
   rc 0 → 1 (handF 0.22 m at land 0.12, shoulderF 24.5°), `landsteps` far-hand
   step 0.223 m at land 0.117 (cap 0.05), `seamwalk` a new landing-seam fact
   0.162 m (handF). Reason: the drawn land rows 0–0.12 start from the last air
   hand (W.171 guard); they need the base end-of-air pose.
2. rise ≤ 2.4°/row from k 45 to 29.5° at k 58, fade ≤ 5.9°/row back to 0 at
   k 63: clears air 1.37–1.57 (4.60/4.90: 0.033→−0.022 at 1.42, 0.093→0.002 at
   1.50, 0.118→0.014 at 1.53, 0.142→0.032 at 1.56; 5.50: 0.033→−0.025 at 1.44,
   0.107→0.004 at 1.54, 0.113→0.016 at 1.57; 6.00: 0.030→−0.025 at 1.42,
   0.100→0.000 at 1.53, 0.113→0.007 at 1.56), `drawnheadarm` outside-parked
   frames 252 → 229 (55/64/64/69 → 50/58/58/63). But `w178glitch` 495 → 516
   with **bar 4.60 123 over its 120 cap** (117/109/130/139 → 123/114/135/144;
   shoulderF angle pops at air 1.58–1.66, x6–8 of the local median) and
   `posecheck` worst air handF step 0.200 → 0.248 m at air 1.58.
3. low lift only (peak 16° at k 55, fade 2.0°/row, clears 1.37–1.47):
   `drawnheadarm` 252 → 241, `w178glitch` 495 → 513, bar 4.60 still **123 > 120**,
   `posecheck` handF 0.200 → 0.222 m at 1.50. A 2.7°/row-fade 18.9° variant gave
   drawn head-arm 237, w178 520, handF 0.221.

Every lift in this window breaks the w178 bar-4.60 cap and raises the
posecheck handF step, so the curve is **not kept**: `src/rig.ts` is unchanged
(W.394 has no source change, no publish). The trial is reproducible with
`tools/w394fit.mjs` + one line in the W.291 air block (`p.pF += ...` for
`prevArms` only); strips of the full-lift trial: `audit/w394/airfar90_before.png`
vs `audit/w394/airfar_after.png` (bar 4.90, f400–418 step 2) — the lifted arm
is visibly clear of the face at f404–f412, but those frames are the ones the
budget rejects.

Remaining gap (unchanged): far arm `upperF` through the head air 1.37–1.88
(0.10–0.16 m, the 1.58–1.88 tail is the landing hand-over's own tail).

## 3. Far-arm catch window, land 0.10–0.45 (0.162 m) — no-go, with numbers

Rules that block it: `catchshape` (far hand x − shoulderF.x ≥ 0.40, far elbow
y ≤ shoulderF y, far interior ≥ 100°, chord ≥ 0.475 and nondecreasing over
0.10–0.45 → chord ≥ r(0.10) = 0.522, sideF −1, headMat/headTouch/headAbove,
neckStep ≤ 3°, cut/visible/hold) and `landelbow` (fwdF ≥ 0.40, sideF −1,
bendF ≥ 100, nondecreasing), `matcheck` limbs above foam.

Search (`tmp/w394_catch.py`, bar 4.60, every catch row): head centre within
±0.15 m of its current mat spot (head centre = matTop(x)+0.112, x ±0.06 tried),
far shoulder on the chest 0.169 circle (±180°), sideF −1, far hand forward
0.40–0.62 resting on/≤0.05 above the pad, elbow at/below the shoulder and
≥ mat+0.03, bend ≥ 100°, `upperF`/`foreF` clear of the head (pen ≤ 0.03):

- **no feasible pose at any catch row** on bar 4.60, also with the head raised
  up to 0.40 m (head fixed, da 0/10/20°) — the head sits between the far
  shoulder and the only legal elbow arc (side −, bend ≥ 100 = chord ≤ 0.457
  ... 0.522 at 0.10); the upper arm crosses the head for every legal hand spot.
- minimum feasible (pen ≤ 0.03): head moved back **0.18 m toward the chest**
  (dxh −0.18) + far shoulder rotated **+29°…+34°** up about the chest + far hand
  forward 0.58–0.59 m; at dxh −0.30: shoulder +8°…+11°, hand forward 0.55–0.59.
  Moving the head 0.18 m back is a head-on-mat change outside the 0.15 m window
  and the shoulder turn (+29°) changes the shoulder line by 0.08 m, both also
  move the head facts `catchshape` reads for the 0.10–0.70 table (`above`,
  `skin-above`, `neckStep`). Catch stays at 0.162 m; no rule was widened.

## Files

- `tools/w394dump.ts` → `audit/w394_table.json` (after), `audit/w394_table_base.json`
  (base, unchanged copy of the W.393 tree state).
- `tools/w394fit.mjs` → `audit/w394_fit.json` (trial lift table, new W.291 PF
  values, per-row pen before/after). `src/` unchanged (trial line reverted).
- `tools/w394zoom` renders: `audit/w394/{pole90,airnear90,airfar90}_before.png`,
  `audit/w394/airfar_after.png`, `audit/w394/airfar90_after.png` (wide).
- Gate verdicts: unchanged from W.393 (`src/` is identical to c6f00a7, so every
  gate output equals `tmp/gres/W393base`/`W393after`); the trial subset runs
  (drawnheadarm, airarmcheck, airshape, catchshape, settlecheck, landsteps,
  landelbow, seamwalk, w178glitch, motioncheck, posecheck, armcheck, headcheck)
  were executed on the modified tree and then the tree was restored.
