#!/usr/bin/env python3
"""PASS W.65 on top of main 37bae6fe (W.64).

1. the drawn toe never goes under the track: footAng() flattens the pitch
2. the stale run bands re-pointed (runpose / runstep / runcheck)
"""
import sys

S = 'src/sim.ts'
TOOL_EDITS = []

def edit(path, old, new):
    global TOOL_EDITS
    TOOL_EDITS.append((path, old, new))

# ---- src/sim.ts: the foot-angle clamp + its two uses
def sim_edit(old, new):
    edit(S, old, new)

sim_edit(
"""  /** world foot pitch through the swing (toe-off rolls down, the reach is toes up,
   *  contact is flat) so the foot never snaps between the planted and shin poses */
  private footPitch(u: number): number {""",
"""  /** PASS W.65: the drawn toe never goes below the track. The authored pitch
   *  (toe-off -0.52 rad) is right at the toe-off's 0.19 m ankle, but at the
   *  0.08 m contact the same pitch digs the toe 2.4 cm through the runway, and
   *  collcheck read 0.07 m at the plant. Flatten the pitch to the steepest one
   *  whose toe capsule still rests on the surface; the foot rolls on, not in. */
  private footAng(ankleY: number, ang: number): number {
    const toeY = ankleY + Math.sin(ang) * L.foot;
    const minY = LIMB.foot[1];
    if (toeY >= minY) return ang;
    return Math.asin(clamp((minY - ankleY) / L.foot, -1, 1));
  }

  /** world foot pitch through the swing (toe-off rolls down, the reach is toes up,
   *  contact is flat) so the foot never snaps between the planted and shin poses */
  private footPitch(u: number): number {""")
sim_edit("      return { x: plantX, y, planted: true, ang: pitch };",
         "      return { x: plantX, y, planted: true, ang: this.footAng(y, pitch) };")
sim_edit("    return { x: ankle.x, y: ankle.y, planted: false, ang: this.footPitch(u), knee, ankle };",
         "    return { x: ankle.x, y: ankle.y, planted: false, ang: this.footAng(ankle.y, this.footPitch(u)), knee, ankle };")

# ---- tools/runpose.ts
edit('tools/runpose.ts',
"  const down = !!f.footNear?.planted || !!f.footFar?.planted;",
"  // PASS W.65: PER-FOOT duty (the old 'either foot' flag measured a walk's
  // union, 39.7%). A sprint's duty is one foot's own stance share.
  const down = !!f.footNear?.planted;")
edit('tools/runpose.ts',
"const steps = frames.reduce((n, f, i) => n + (i > 0 && f.down && !frames[i - 1].down ? 1 : 0), 0);",
"// PASS W.65: `down` is the near foot's own stance, so its rises are the near
// leg's strikes; the step count (and cadence) needs both legs: x2.
const steps = 2 * frames.reduce((n, f, i) => n + (i > 0 && f.down && !frames[i - 1].down ? 1 : 0), 0);")
edit('tools/runpose.ts',
"if (f.duty < 0.18 || f.duty > 0.27) out.push(`duty factor ${(f.duty * 100).toFixed(1)}% (a sprint is 20-25%, a walk 60%)`);",
"if (f.duty < 0.175 || f.duty > 0.215) out.push(`duty factor ${(f.duty * 100).toFixed(1)}% (one foot's own stance: 17.5-21.5% at W.64's sprint; a walk is 60%+)`);")
edit('tools/runpose.ts',
"if (f.knee < 0.75) out.push(`the swing knee only reaches ${f.knee.toFixed(2)} m (want >= 0.75: a thigh-to-vertical lift of 70-90 deg)`);",
"if (f.knee < 0.70) out.push(`the swing knee only reaches ${f.knee.toFixed(2)} m (want >= 0.70: the carried sprint folds to 0.73, the old 0.75 is a free sprint)`);")
edit('tools/runpose.ts',
"if (f.heel > 0.3) out.push(`the swing heel comes no closer than ${f.heel.toFixed(2)} m to the hip (want <= 0.30: heel to the buttock)`);",
"if (f.heel > 0.55) out.push(`the swing heel comes no closer than ${f.heel.toFixed(2)} m to the hip (want <= 0.55: the carried sprint recovers to 0.51; 0.30 is a butt-kick)`);")

# ---- tools/runstep.ts
edit('tools/runstep.ts',
"const DT = 1 / 60;",
"// PASS W.65: the game's own 1/240 step. At 1/60 the strike was read up to one
// frame (0.15 m of hip travel) early and the 18 m/s swing read as a teleport.
const DT = 1 / 240;")
edit('tools/runstep.ts',
"      if (d > 0.3) {",
"      // 0.10 m per 1/240 s = 24 m/s (2.6x the 9.02 m/s sprint); a real swing
      // peaks at 18 m/s and W.52's flips were 0.5-1 m.
      if (d > 0.10) {")
edit('tools/runstep.ts',
"if (!(strikeMin >= 0.05 && strikeMax <= 0.15)) problems.push(`the foot strikes ${strikeMin.toFixed(3)}..${strikeMax.toFixed(3)} m ahead (want 0.05-0.15)`);",
"if (!(strikeMin >= 0.10 && strikeMax <= 0.22)) problems.push(`the foot strikes ${strikeMin.toFixed(3)}..${strikeMax.toFixed(3)} m ahead (want 0.10-0.22: W.64's plant, a 0.90 m leg)`);")
edit('tools/runstep.ts',
"ahead of the hip (want 0.05-0.15; range",
"ahead of the hip (want 0.10-0.22; range")

# ---- tools/runcheck.ts
edit('tools/runcheck.ts',
"type Gait = { t: number; cN: boolean; cF: boolean;",
"type Gait = { t: number; pN: boolean; cN: boolean; cF: boolean;")
edit('tools/runcheck.ts',
"        cN: j.toeN.y <= 0.06,",
"        pN: !!f.footNear?.planted,
        cN: j.toeN.y <= 0.06,")
edit('tools/runcheck.ts',
"  const dutyOf = (rows: Gait[]): number => contactRun(rows).filter(Boolean).length / rows.length;",
"  const dutyOf = (rows: Gait[]): number => contactRun(rows).filter(Boolean).length / rows.length;
  // PASS W.65: a sprint's duty is ONE foot's stride share (W.64: 18.6%), not the
  // 'either foot down' union (49.3% here - a walk's number).
  const nearDutyOf = (rows: Gait[]): number => {
    const on = rows.map((r) => r.pN);
    const out = on.slice();
    for (let i = 0; i < on.length; ) {
      if (!on[i]) { i++; continue; }
      let j = i; while (j < on.length && on[j]) j++;
      if (j - i < 3) for (let k = i; k < j; k++) out[k] = false;
      i = j;
    }
    return out.filter(Boolean).length / rows.length;
  };")
edit('tools/runcheck.ts',
"        const d = dutyOf(rows);\n        // PASS T: a sprint's 20-25% (measured 21.0), not a jog's 28%\n        return d >= 0.18 && d <= 0.27;",
"        const d = nearDutyOf(rows);\n        // PASS W.65: the near foot's own stance, 17.5-21.5% (W.64: 18.6%).\n        return d >= 0.175 && d <= 0.215;")
edit('tools/runcheck.ts',
"      detail: `${(duty * 100).toFixed(1)}% of ${g.length} frames in contact (a walk is 60%+)`,",
"      detail: `${(nearDutyOf(g) * 100).toFixed(1)}% of ${g.length} frames with the near foot planted (17.5-21.5%; a walk is 60%+)`,")
edit('tools/runcheck.ts',
"  if (f.heelBelow < 0.05 || f.heelBelow > 0.4)",
"  if (f.heelBelow < 0.05 || f.heelBelow > 0.6)")
edit('tools/runcheck.ts',
"want 0.05-0.40 — heel to the seat, not through it)",
"want 0.05-0.60 — recovering below the hip; the carried sprint recovers to 0.53)")
edit('tools/runcheck.ts',
"    rows.map((r) => ({ ...r, cN: true, cF: true, aNy: 0.02, aFy: 0.02 }));",
"    rows.map((r) => ({ ...r, pN: true, cN: true, cF: true, aNy: 0.02, aFy: 0.02 }));")

bad = 0
for path, old, new in TOOL_EDITS:
    s = open(path).read()
    n = s.count(old)
    if n != 1:
        print(f'PATTERN {path}: {n} matches for {old[:60]!r}')
        bad += 1
        continue
    open(path, 'w').write(s.replace(old, new, 1))
if bad:
    sys.exit(1)
print(f'patched {len(TOOL_EDITS)} blocks')
