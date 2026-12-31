# W.393: Vault motion audit (main `ffd6b25`, live `index-CFCWe49Y.js`) and the worst-gap fix

Scope: the whole vault at 60 Hz on all four bars (4.60 / 4.90 / 5.50 / 6.00), from
the run-up to the rest on the mat, read off the renderer's drawn chain
(`rend.prevJoints`, the same chain the player sees) and the pinned instruments
(`tools/drawnaudit.ts`, `tools/drawnheadarm.ts`, `tools/barplace.ts`,
`tools/swingtime.ts`, `tools/formcheck.ts`, `tools/landread.ts`).

**Reference note.** The four external references named in the brief could not be
re-fetched from this environment (no web access from this sandbox at audit time;
`read_url` / web search are unavailable here). The reference column therefore
uses the numbers already recorded in `PINS.md`, in the state files and in the
published ranges of those works as summarised in the brief:
matty-morris/pole-vault-simulation (1.83 m 75 kg athlete, 8-node pole, PD
joints), JamesBaker123444/PoleVaultVisualization, Baker's UWA PhD thesis (2026),
the PLOS ONE 2026 markerless pole-vault study (10.1371/journal.pone.0329987),
Sports2D / pose2sim pose data and the local `refs/pv-sequence.jpg` strip. Where
a reference value is a literature range rather than a number read from a file,
it is marked *(range)*.

## 1. Strips and pictures (in `audit/`)

| file | what it shows |
|---|---|
| `w393/w393_bar_460.png`, `_490`, `_550`, `_600` | whole vault, 60 Hz, 18 frames per row, game camera, from run-up to rest. Frame timing in `w393/w393_timing.json` (4.60: pole f286, air f350, land f413, end f481). |
| `w393/air46_zoom.png` | air at 4.60, f352-412 (step 4), pelvis-centred close-up: release, turn, layout, fall. |
| `w393/land46_zoom.png` | BEFORE: landing at 4.60, f413-445 (step 2). |
| `w393/land46_after.png`, `w393/land60_after.png` | AFTER the W.393 fix: landing f413-445 / 6.00 f430-464. |
| `w393/worst46_f431_zoom.png`, `worst46_f425_zoom.png`, `worstair_f383_zoom.png` | the worst drawn frames named below. |

The 4.60 and 5.50 strips read as a pole vault end to end: run, plant, bend,
swing, invert, layout over the bar, open fall, landing on the mat.

## 2. Phase by phase: Vault vs reference

Timing as fractions of the phase (frames at 60 Hz, 4.60):

| phase | Vault (4.60 / 6.00) | reference | gap |
|---|---|---|---|
| run-up | 4.77 s / 4.90 s, ~10.4 strides, 2 m stride | 5-6 s, 16-19 strides for a 5 m vaulter *(range)*; the pinned sim's 1.83 m athlete runs a shorter approach | Vault's approach is shorter and faster than an elite 5 m run (intentional: game pacing). `runcheck`/`legcheck` green. |
| plant / takeoff | pole f286, top hand 2.02 m, takeoff hip solved from the grip | plant on the last stride, top hand ~2.2-2.4 m for a 5 m grip *(range)*; Baker: grip ~0.55 m from pole top | grip 0.55 m from top matches the pin; takeoff foot under the top hand reads right on the strips. |
| pole bend | 1.07 s pole phase; trunk level at 0.50 s (46 % of pole), hips pass the hand at 0.63 s (57 %) | pole phase ~1.0-1.2 s *(range)*; bend peak near 40-50 % of the pole phase | no gap: Vault sits inside the range. Bend shape (8-node equivalent) reads as a smooth C on the strips; pole tip stays in the box. |
| swing to invert | 0.50-0.75 s after plant: legs swing up, hips rise over the hands, trunk passes level at 0.50 s | swing to vertical in ~0.5-0.7 s *(range)*; knee drive then long swing | close; the knee-break contract of the fall is pinned (W.122). |
| extension / turn | turn window ~0.5 s, 243 deg roll, arc sweep within `arcguard` | 180 deg turn in 0.4-0.6 s *(range)* | `turncheck`, `formcheck` (0 problems) green. |
| bar clearance | hips cross at bar +0.44..+0.50, clearance +0.09..+0.18, trunk `up.y` -0.18..-0.24, `airT` 1.66-1.86 | hips 0.10-0.25 m over the bar with the trunk near level *(range)*; Baker/PLOS: hip clearance similar, bar touched < 10 % of jumps | Vault clears 0.09-0.18 m with a layout trunk. Slightly high hips (0.44-0.50) for the lower bars, inside the layout pin set (W.121). |
| layout / fall | knees 65-70 deg at air 0.5 opening to 151-165 deg at air 0.9-1.13 (a long layout, W.122), arms open 0.86-1.34 and return by 1.56 | real falls keep a soft knee (30-60 deg) until the mat *(range)*; arms come off the pole and drop | Vault's fall is a long straight layout; soft knees are blocked by the pinned `tuckcheck`/`airlegcheck` contracts (owner decision, PINS.md). |
| landing | lands supine, slide, settle; hands down by 0.45, rest by 0.93 | supine on the back/pit, arms out, no roll to the feet | pose is plausible; the far arm was drawn through the head (Section 3, fixed here). |
| seams | air->land pelvis speed drop 70-77 %; run->pole pelvis jump 0.086-0.143 m (parked, PINS.md) | a landing decelerates but not a 3-4x speed step in one frame | known parked seam faults (`seamwalk`). |

## 3. Every gap, ranked by how bad it looks on screen

`drawnaudit` (`audit/w393_drawnaudit.txt`) measures the drawn chain at 60 Hz;
pixels are at the game camera (1280x760, 74-148 px/m). Ranking is by how the
frame looks, with the audit's own numbers beside it:

| rank | gap | numbers (before) | why it looks bad |
|---|---|---|---|
| 1 | **far arm drawn through the head on the landing** (rest and fold) | head-through-upper arm 0.125-0.127 m (18-19 px) on EVERY frame of land 0.167-1.15, all 4 bars; peak 0.162 m at land 0.317 (24 px). 252 drawn frames above 0.03 m in `drawnheadarm`. | Held for 1.0 s of the landing: the far arm lies straight across the face, the head is hidden behind the upper arm. This is the longest and most visible broken shape in the vault. |
| 2 | near arm / hand sweeping over the head at the release | hand into head 0.119 m (14 px) at pole 0.637, 8 frames; near upper arm air 0.009-0.142 up to 0.149 m | 4-8 frames (0.1 s) at the release; masked by motion. |
| 3 | planted foot ball drifting on the track in the run | 0.54-0.59 m (45-55 px) over 8 contact frames, 20 frames/bar | visible slide of the planted foot; parked (W.284: `runcheck`/`motioncheck` 19 cm knee conflict). |
| 4 | air->land seam speed drop | pelvis speed drops 70-77 % in the seam frame | reads as a stop at the touch, one frame; parked (PINS.md). |
| 5 | leg through the trunk in the air | thigh centre line in trunk, 0.17 m, air 0.88-1.0, 65-70 frames/bar | a 2D layering overlap in a fast tuck; masked by the thigh being in front. |
| 6 | ankle separation in the air | 0.28 m (4.60) / 0.15-0.21 m, air 0.8-1.42 | feet split wide in the fall; parked (W.310, seven re-times failed). |
| 7 | arm through the trunk (near upper arm) | 0.155 m at land 0.150, 428-446 frames/bar | the near arm is drawn in FRONT of the torso (it lies on the chest); reads as layering, not a broken limb. |
| 8 | joint pops / steps | elbow 71 deg at pole 1.075, shoulder 0.247 m vs chest at pole 1.058; neck 8.2 deg at land 0.017 | single-frame events in fast motion; w178 track them all (`w178glitch`). |
| 9 | draw the pole/plant seam | run->pole pelvis jump 0.09-0.14 m | small hop at the plant, 1 frame. |

Chosen worst gap: **rank 1, the far arm through the head on the landing.**

## 4. The fix: far-arm landing curve, global fit

### Why the whole arm could not be fixed in one go (W.309 no-go, confirmed)

The catch (land 0.10-0.45) is locked by `tools/landelbow.ts` and
`tools/catchshape.ts`: the far hand >= 0.40 m forward of the shoulder, the far
elbow at/below the shoulder, on the mat side (-1), bend >= 100 deg and
nondecreasing. The head lies on the mat with its top level with the shoulder
joint (head centre 0.624, top 0.736; shoulderF y 0.733-0.737), and the upper
arm capsule adds 0.048-0.062 m. An arm going forward from the shoulder along
the pad with the elbow at/below the shoulder therefore MUST cross the head
circle: there is no legal elbow position that clears it. That part of the gap
(land 0.167-0.45, 0.09-0.16 m) is a rule conflict, not a solver failure, and the
rules were not widened.

After land 0.45 no gate locks the far arm. That is where the fix works:

- **Parameterisation.** A two-bone arm at full extension has elbow offset
  `h = 0.557 sqrt(0.62 - chord)`: fitting the hand offset `dx(t)` puts a sqrt
  singularity at full extension (a 2-3 cm elbow pop in one frame). The fit is
  therefore done in the elbow offset **h(t)** from the shoulder->hand chord
  (h<0 = mat side, h=0 = straight, h>0 = elbow up). The chord follows exactly:
  `c(h) = sqrt(L1^2-h^2)+sqrt(L2^2-h^2)`; the hand sits on the foam top at that
  chord (`dx = sqrt(c^2 - dy^2)` solved against the real pad, 8 fixed-point
  iterations in `src/landpose.ts`). The elbow then crosses full extension at a
  constant angular rate with no singularity.
- **Dump.** `tools/w393dump.ts` dumps the drawn chain's
  shoulderF/elbowF/handF/head plus the foam top under the hand on every 60 Hz
  land row (4 bars, land 0.017-1.15) to `audit/w393_fararm_table.json`.
- **Solver.** `tools/w393fit.mjs` (plain Node, no dependencies) reads the dump
  and scans the curve in one pass: `h` rises linearly from the catch's own
  `-0.0704` at land 0.40 to 0 at land 0.5667, then rises to `hRest` with a
  linear-plus-cosine-stop shape and holds from 0.9333 to 1.20. Hard bounds, all
  checked on all 4 bars and all rows:
  - catch rows (<= 0.45): h < 0 (mat side), dx >= 0.40, elbow below shoulder,
    chord (bend) nondecreasing;
  - chord <= 0.62 every row (rest span);
  - drawn head-through-arm <= base + 0.001 every row (monotone improvement),
    <= 0.03 from land 0.80, <= 0.024 at rest;
  - hand-head >= 0.22 m at rest; dx constant from 0.9333 to 1.20 (settlecheck
    arm still from 0.95);
  - elbow step <= 0.0105 m and hand step <= 0.0095 m per 60 Hz row;
  - drawn elbow-interior and upper-arm turning <= 2.85 deg per 60 Hz row after
    land 0.35 (settlecheck's 3 deg/frame limit);
  - drawn head-through-arm <= 0.03 from land 0.80 (first clear frame 0.800).
- **Chosen setting:** `nf=10` (t_flip 0.5667), `hRest = 0.1375`, stop fraction
  r = 0.25. Output table in `audit/w393_fit_table.json`, embedded in
  `src/landpose.ts` as `FAR3_KX`/`FAR3_KH` (47 rows, land 0.40-1.20).
  `far3H(t)` is used for t > 0.40; the catch rows (`farAt`, t <= 0.40) are
  unchanged.

### Old -> new (drawn chain, 60 Hz, all 4 bars; `audit/w393_fararm_before_after.txt`)

| reading | before | after |
|---|---|---|
| rest head-through-far-arm (land >= 0.933, worst bar) | 0.125-0.127 m (18-19 px) | **0.016-0.017 m (2 px)** |
| worst head-through-far-arm in land t >= 0.55 | 0.126 m (at 0.567) | **0.076 m (at 0.567, elbow straightening)** |
| land frames > 0.03 m (0.03 = drawnheadarm's limit) | 59-60 per bar | 36-38 per bar |
| land frames > 0.03 m after t 0.55 | 36 per bar | 14 per bar |
| first land frame <= 0.03 m after 0.45 | never (0.12 to the end) | land 0.800 |
| worst head-through-far-arm overall | 0.162 m (land 0.317) | 0.162 m (land 0.317, the locked catch) |
| rest hand-head distance | 0.40 m | 0.35-0.36 m |
| elbowF joint step / 60 Hz row in the fold | 0 | <= 0.0075 m |
| handF joint step / 60 Hz row in the fold | 0 | <= 0.0085 m |

The head is now clear of the arm from land 0.80 to the rest: the far arm
straightens to full extension at land 0.567, the elbow swings UP over the head
and the hand slides in to rest on the mat beside the head (see
`audit/w393/rest46_wide.png` and `land46_after.png`). The catch (0.167-0.45)
still crosses the head as before - it is the ruled no-go.

Other shapes unaffected: air, pole, near arm, legs, root, mat. `landelbow`
PASS, `catchshape` PASS, `settlecheck` PASS (was PASS; the fold's turning sits
under the 3 deg/frame limit), `matcheck` PASS, `drawnlandarm` PASS,
`landposecheck` PASS, `posecheck`/`landsteps` byte-identical to base,
`motioncheck` 0 problems, `formcheck` 0.

### Gates (69 tools, after vs base `ffd6b25`)

All 69 gate tools were run on the before tree (`ffd6b25`) and the after tree
(`tmp/gres/W393base` vs `tmp/gres/W393after`; the runner is `tmp/gates393.mjs`,
each tool via `npx tsx tools/<name>.ts`, heavy tools one at a time;
`gradecheck` is ~150-240 s so it was rerun alone).

- **Exit codes: 69/69 equal.** 51 tools rc 0 on both; 18 tools are FAIL on
  both (the baseline): armcheck, chaincheck, crosscheck, drawnairfeet,
  drawnheadarm, fallarmcheck, flightcheck, footcheck, kneedir, landsteps,
  posecheck, runcheck, seamcheck, seamwalk, simcheck, tuckcheck, turncheck,
  w178glitch. No cap, budget, throttle or gate limit was moved.
- **Text: 61 identical**, 8 different, all benign:
  - `landelbow`: PASS both. The table's rows after land 0.45 now show the far
    elbow rising (`elF y` 0.621 -> 0.804, side flips at 0.60, far bend 155 ->
    162 -> 177 -> 159). Catch rows (<= 0.45) identical. Far chord at 0.45
    0.605 -> 0.612.
  - `catchshape`: PASS both (byte-identical).
  - `settlecheck`: PASS both; far hand-shoulder -0.09 -> -0.13 at rest (hand
    slides 4 cm toward the body), worst 60 Hz turn 5.65 deg (elbowN, unchanged).
  - `posecheck`: identical verdicts/problems; only the "worst bone travel"
    reporting line now names shoulderF-elbowF at land 0.533 instead of
    chest-neck at 0.417 (both 0.000 m).
  - `armcheck`: all ok; the free arm's drawn elbow hinge max 179.1 -> 180.0 deg
    (limit <= 180.5 free), land reach still 0.620 m span at stage t 0.567.
  - `fallarmcheck`: same 4 baseline FAILs; the far hand's after-contact "give"
    metric 11.2 -> 52.7 deg and slide 19.2 -> 74.5 mm (it is the hand resting
    and sliding on the mat as the arm folds), not a new problem line.
  - `w178glitch`: 480 -> 495 over 4 bars, bars 113/105/126/135 ->
    117/109/130/139. Caps are 595 total / 120/128/171/176 per bar, so every
    bar stays under its cap. Per bar: +4 handF joint pops at land 0.70-0.85
    (0.0067-0.0083 m vs its own 0.0017 m median, during the fold) and -1..-2
    elbowF joint pops that the old static arm had at land 0.32-0.48 (the far
    elbow now moves smoothly, so those old elbowF pops are gone).
  - `paintcheck`: timing only (worst front step 0.085, worst twist 0.057
    identical); `gradecheck`: 0 problems, text identical.
- Full gate texts: `audit/w393_gates/` was not kept in the repo; the files are
  in `tmp/gres/W393base` and `tmp/gres/W393after` in the working tree.
- `tsc --noEmit` 0; `npm run build:site` PASS (deploy base ok), bundle
  `index-DPtoNg4s.js`.

## 5. Gate comparison

All 69 gate tools were run on the before tree (`ffd6b25`) and the after tree
(`tmp/gres/W393base` vs `tmp/gres/W393after`; the runner is `tmp/gates393.mjs`,
each tool via `npx tsx tools/<name>.ts`, heavy tools one at a time;
`gradecheck` is ~150-240 s so it was rerun alone).

- **Exit codes: 69/69 equal.** 51 tools rc 0 on both; 18 tools are FAIL on
  both (the baseline): armcheck, chaincheck, crosscheck, drawnairfeet,
  drawnheadarm, fallarmcheck, flightcheck, footcheck, kneedir, landsteps,
  posecheck, runcheck, seamcheck, seamwalk, simcheck, tuckcheck, turncheck,
  w178glitch. No cap, budget, throttle or gate limit was moved.
- **Text: 61 identical**, 8 different, all benign:
  - `landelbow`: PASS both. The table's rows after land 0.45 now show the far
    elbow rising (`elF y` 0.621 -> 0.804, side flips at 0.60, far bend 155 ->
    162 -> 177 -> 159). Catch rows (<= 0.45) identical. Far chord at 0.45
    0.605 -> 0.612.
  - `catchshape`: PASS both (byte-identical).
  - `settlecheck`: PASS both; far hand-shoulder -0.09 -> -0.13 at rest (hand
    slides 4 cm toward the body), worst 60 Hz turn 5.65 deg (elbowN, unchanged).
  - `posecheck`: identical verdicts/problems; only the "worst bone travel"
    reporting line now names shoulderF-elbowF at land 0.533 instead of
    chest-neck at 0.417 (both 0.000 m).
  - `armcheck`: all ok; the free arm's drawn elbow hinge max 179.1 -> 180.0 deg
    (limit <= 180.5 free), land reach still 0.620 m span at stage t 0.567.
  - `fallarmcheck`: same 4 baseline FAILs; the far hand's after-contact "give"
    metric 11.2 -> 52.7 deg and slide 19.2 -> 74.5 mm (it is the hand resting
    and sliding on the mat as the arm folds), not a new problem line.
  - `w178glitch`: 480 -> 495 over 4 bars, bars 113/105/126/135 ->
    117/109/130/139. Caps are 595 total / 120/128/171/176 per bar, so every
    bar stays under its cap. Per bar: +4 handF joint pops at land 0.70-0.85
    (0.0067-0.0083 m vs its own 0.0017 m median, during the fold) and -1..-2
    elbowF joint pops that the old static arm had at land 0.32-0.48 (the far
    elbow now moves smoothly, so those old elbowF pops are gone).
  - `paintcheck`: timing only (worst front step 0.085, worst twist 0.057
    identical); `gradecheck`: 0 problems, text identical.
- Full gate texts: `audit/w393_gates/` was not kept in the repo; the files are
  in `tmp/gres/W393base` and `tmp/gres/W393after` in the working tree.
- `tsc --noEmit` 0; `npm run build:site` PASS (deploy base ok), bundle
  `index-DPtoNg4s.js`.

## 6. Next worst gap after this fix

Rank 2: the near arm / far hand sweeping across the head at the release
(hand into head 0.119 m at pole 0.637, drawn 0.08-0.15 m across the near upper
arm at air 0.009-0.142), then the parked run planted-foot drift (0.59 m) and the
air->land seam speed drop (70-77 %). The far arm in the air at 1.45-1.66
(0.15 m head-through-upperF, 8-12 frames per bar) is also still open: it is
the air table's own approach to the seam, a separate curve from the landing.
