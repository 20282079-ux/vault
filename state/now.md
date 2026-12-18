# now

## Current pass: W.274 — fresh-eyes audit of W.273 (118a3c0), diagnosis only

Branch `audit/w273-fresh-eyes`. Report: `AUDIT-W273.md` (repo root).
Method: own sequential 60 Hz walk (`audit/walk.ts`, deep-cloned frames, game
`Camera` emulation) + strips viewed + numeric tables. No source, gate or live
tree edit in this pass.

### What is wrong (summary; details, frames and code lines in AUDIT-W273.md)

1. **Two pose chains.** `drawGovern` (`src/rig.ts:810`) runs its per-frame caps
   only when `buildRig` is called at ~60 Hz (game draw); at `dt < 0.012`
   (120/240 Hz) it returns the raw rig. The game draws every rAF, so the pose
   depends on monitor refresh rate. The late air f380–453 is a 60 Hz-only
   hard-coded table (`W270_*`, `rig.ts:755–770`). Gates: `runcheck` = 120 Hz raw
   chain; `w178glitch` = 60 Hz chain but aliased frames. Run caps (thigh 7.35,
   knee 6, shin 7.65, ankle 6, hip 9.5, reverse 5) cut drawn near thigh to 57°
   vs 102° raw at t=2.30 (near knee y 0.43 vs 0.95).
2. **Run (worst):** feet hover 6–12 cm every step, far foot 0/166 frames within
   1 cm; near foot 14/166 (plant only); flight 69 %, support 0 %; knees 58–127°
   never straight; thigh −11..+76°; heel recovery 0.44 m; trunk 1–3.5° from
   vertical; head–pelvis 0.722 m constant; pole 31–32° rigid with the trunk;
   toe skate 0.21 m/2 frames at f209–210.
3. **Camera:** runner at 3–4 % screen x for ~0.8 s (f222–234), zoom 164→98–118,
   camera speed 3–16 m/s at stride rate (max 0.349 m step f207), 656 m/s² at
   f295, air 22 %→62 % x, 9 % from top at f366, zoom 99→142→121 at f432–438,
   land lurch 0.8→12.4 m/s.
4. **Air:** `AIR_DRAW=1.6` double-scales (g 3.8 m/s²), air 1.70 s; neck 4.94 at
   the plane vs 4.9 bar (f381); roll 237°; head pop 0.103 m at f380 (table
   takes over), toeN 0.206 m at f395; "seated in midair" f405–435.
5. **Pole:** takeoff knee 119° at f286; knees 99–135° the whole pole phase;
   CM vy 9.0 m/s at f333 then 0.1 m/s at f349–351; let-go far hand crawls
   0.44→0.12 m to the top hand f339–346 (0.19 m/frame, elbow 14° at f338).
6. **Land:** pose frozen f495–523 (0.47 s); knee side flips at f456 (177° −1 →
   178° +1); handN 0.054 m / elbowN 10.5° at f461.
7. **Tools:** `readVault` aliases live sim `cm`/feet from f363 on (every row
   reads cm (5.75,0.78)); `runcheck` reads sim `planted` flags, not drawn feet;
   `camcheck` passes the 21 m/s pan as NOTE.

### Frozen numbers that are part of the cause (sign-off needed to move)

Run caps; `AIR_DRAW` 1.6; W228 root chain/knots; `POLE_KNEE_BEND` 10;
`POLE_PITCH`; `INVERT_LIFT`; `src/landpose.ts` rest rows; carry pair
0.380/0.440 and run carry constants (lock the arm/pole).

### Next action

Get Tomer's answers: display refresh rate, sign-off on frozen numbers, order of
fix. Recommended order: (1) one pose chain + clone fix in tools, (2) run gait +
run camera, (3) pole stage, (4) flight/landing.

### Audit artifacts (gitignored, in `audit/`)

`walk.ts` (60 Hz sequential walk, deep clone, optional game camera), `seq.ts`,
`gameseq.ts`, `measure.ts`/`run2.ts`/`cam.ts`/`poleleg.ts`/`handpop.ts`,
outputs `measure.out.txt`, `cam.out.txt`, strips in `audit/img/`.
Run: `npx tsx audit/measure.ts`, `npx tsx audit/cam.ts`,
`COLS=3 W=426 H=240 npx tsx audit/gameseq.ts out.png range:a:b:s`.
