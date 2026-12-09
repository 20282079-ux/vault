#!/usr/bin/env python3
"""PASS W.60: THE SPRINT. The run only.

  * the stance is 0.225 of the stride cycle = 0.096 s of contact (was 0.064)
  * the plant lands 0.30 m ahead of the hip and the foot's world x is fixed
    for the whole stance while the hip travels 0.86 m over it
  * the planted ankle is 0.10 m at touchdown (a ball strike), 0.055 flat at
    mid-stance and 0.22 at toe-off (heel high)
  * the pelvis rides 0.905-0.958 m with the trough at mid-stance
  * the swing's ankle path ends on the plant's own point, so the foot neither
    slides nor steps at the hand-over
"""
import sys

S = 'src/sim.ts'
PAIRS = [
    (S, "    const stance = 0.150;", "    const stance = 0.225;"),
    (S, "const PLANT_AHEAD = 0.20;", "const PLANT_AHEAD = 0.30;"),
    (S, """const STANCE_PITCH: [number, number][] = [
  [0, 0.20],
  [0.22, 0.03],
  [0.55, 0],
  [0.86, -0.26],
  [1, -0.52],
];
const stancePitch = (u: number): number => monoCubic(STANCE_PITCH, clamp(u, 0, 1));""",
        """const STANCE_PITCH: [number, number][] = [
  [0, -0.52],
  [0.3, -0.03],
  [0.7, -0.30],
  [1, -0.52],
];
const stancePitch = (u: number): number => monoCubic(STANCE_PITCH, clamp(u, 0, 1));
/** PASS W.60: the planted ankle's own height through the stance (m): 0.10 at
 *  touchdown (a ball strike), 0.055 flat at mid-stance, 0.22 at toe-off. The
 *  old height came from the pitch alone, which could not pass 0.185 m. */
const STANCE_Y: [number, number][] = [
  [0, 0.10],
  [0.3, 0.055],
  [0.7, 0.10],
  [1, 0.22],
];
const stanceY = (u: number): number => monoCubic(STANCE_Y, clamp(u, 0, 1));"""),
    (S, """      const pitch = stancePitch(su);
      const y = Math.max(LIMB.foot[0], LIMB.foot[1] - Math.sin(pitch) * L.foot);
      return { x: plantX, y, planted: true, ang: pitch };""",
        """      const pitch = stancePitch(su);
      const y = Math.max(LIMB.foot[0], stanceY(su));
      return { x: plantX, y, planted: true, ang: pitch };"""),
    (S, """  [0.84, 0.16],
  [0.94, 0.20],
  [1, 0.20],""", """  [0.84, -0.10],
  [0.94, -0.35],
  [1, -0.52],"""),
    (S, """  [0.94, 0.09],
  [1, PLANT_AHEAD],""", """  [0.94, 0.14],
  [1, PLANT_AHEAD],"""),
    (S, """  [0.93, 0.17],
  [0.97, 0.115],
  [1, 0.045],""", """  [0.93, 0.20],
  [0.97, 0.14],
  [1, 0.10],"""),
    (S, "  return 0.975 - 0.025 * Math.cos(4 * Math.PI * (p - 0.02)) + 0.003 * Math.sin(2 * Math.PI * (p - 0.02));",
        "  return 0.960 - 0.025 * Math.cos(4 * Math.PI * (p - 0.11)) + 0.003 * Math.sin(2 * Math.PI * (p - 0.11));"),
    (S, """      const k = lerp(wasKnee.x, ik.mid.x, 0.5);
      const ky = lerp(wasKnee.y, ik.mid.y, 0.5);""",
        """      const k = lerp(wasKnee.x, ik.mid.x, 0.9);
      const ky = lerp(wasKnee.y, ik.mid.y, 0.9);"""),
    (S, """    const toe = ikPose(this.runHipAt(cycle, stance, sg), {
      x: plantX,
      y: Math.max(LIMB.foot[0], LIMB.foot[1] - Math.sin(toePitch) * L.foot),
    });""",
        """    const toe = ikPose(this.runHipAt(cycle, stance, sg), {
      x: plantX,
      y: Math.max(LIMB.foot[0], stanceY(1)),
    });"""),
]

bad = 0
for path, old, new in PAIRS:
    s = open(path).read()
    n = s.count(old)
    if n != 1:
        print(f'PATTERN {path}: {n} matches for {old[:70]!r}')
        bad += 1
        continue
    open(path, 'w').write(s.replace(old, new, 1))
if bad:
    sys.exit(1)
print(f'patched {len(PAIRS)} blocks')
