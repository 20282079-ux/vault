#!/usr/bin/env python3
"""PASS W.67: THE CARRIED POLE, on top of main 3559b0f (W.66).

Only runHand()'s x and runPole()'s carried angle change. The swing keys, the
stance, the plant derivation and the plant's aimed hand-over are untouched.
"""
import sys

S = 'src/sim.ts'
s = open(S).read()

OLD = """      x: lerp(Math.max(this.hipX + lerp(0.26, C.BOX_X - C.GRIP * Math.cos(a) - C.TAKEOFF_HIP_X, back) + 0.10 * Math.sin(Math.PI * lift) * (1 - 0.5 * lift), this.hipX + 0.36),
        this.hipX + lerp(0.26, C.BOX_X - C.GRIP * Math.cos(a) - C.TAKEOFF_HIP_X, back) + 0.10 * Math.sin(Math.PI * lift) * (1 - 0.5 * lift),
        smooth(clamp((lerp(this.hipY + 0.16, C.BOX_Y + C.GRIP * Math.sin(a), rise) + bob - 1.5) / 0.25, 0, 1))),"""
NEW = """      // PASS W.67: THE CARRY HAND IS AT THE HIP. The old x carried a
      // Math.max(..., hipX + 0.36) floor, so the top hand could never come back
      // past 36 cm in front of the hip: runcheck read "carry hand rides 36 cm
      // from the hip" on every stride, and the pole was a level lance held out
      // in front of the chest. The hand now starts 0.14 m ahead of the hip,
      // where a vaulter carries it, and rides the same single lift onto the
      // plant grip (that target is unchanged, so the hand-over is exact).
      x: this.hipX + lerp(0.14, C.BOX_X - C.GRIP * Math.cos(a) - C.TAKEOFF_HIP_X, back) + 0.10 * Math.sin(Math.PI * lift) * (1 - 0.5 * lift),"""
if s.count(OLD) != 1:
    print(f'PATTERN hand: {s.count(OLD)}')
    sys.exit(1)
s = s.replace(OLD, NEW, 1)

OLD2 = '    const carried = (4 + roll) * D2R;'
NEW2 = """    // PASS W.67: THE BOX END RIDES UP-FORWARD. runcheck read the carried
    // shaft at -3.5 deg: a level lance across the chest, not a vaulter's carry.
    // 30 deg up-forward puts the box end 2.1 m above the hand and 3.6 m in
    // front, and the butt stub trails down behind the hip clear of the bib
    // and the near thigh (carrycheck: same problems as main, none new). The
    // plant's aim below still takes the tip to the box exactly, and the plant
    // hand-over is the same grip the pole stage reads.
    const carried = (-30 + roll) * D2R;"""
if s.count(OLD2) != 1:
    print(f'PATTERN carried: {s.count(OLD2)}')
    sys.exit(1)
s = s.replace(OLD2, NEW2, 1)
open(S, 'w').write(s)
print('patched 2 blocks')
