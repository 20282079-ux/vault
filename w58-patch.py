#!/usr/bin/env python3
"""PASS W.58: THE SPRINT. The run only.

  * the pole is carried LEVEL (4 deg tip-down) in ONE hand at the hip, and the
    far arm swings in counter-phase (0.22 m of fore/aft travel)
  * the pelvis rides 0.920-0.973 m (was 0.835-0.920) and the support leg's
    chord never passes 0.876 m (was 0.896)
  * the stance is 0.14 of the stride and the strike lands 0.13 m ahead of the
    hip, so the drawn flight is 60% of the stride (was 37%)
"""
import sys

S = 'src/sim.ts'
OLD_ARM = """      const gap = this.runGripGap();
      handLow = { x: p.hand.x + dir.x * gap, y: p.hand.y + dir.y * gap };
      void shF;"""
NEW_ARM = """      const gap = this.runGripGap();
      // PASS W.58: ONE HAND CARRIES, THE OTHER SWINGS. The owner's probe of
      // W.57: the arms never move, a rigid two-hand lock at chest height. A
      // vaulter carries the pole in the top hand at the hip and sprints with
      // the other arm, so the far hand is free: it swings in counter-phase to
      // the near leg and reaches for the shaft only over the plant's beat.
      armMode = 'free';
      handLow = undefined;
      handFreeNear = p.hand;
      const ph = ((this.gaitCycle() % 1) + 1) % 1;
      const sw = -Math.cos(2 * Math.PI * ph);
      const swingHand = {
        x: shF.x + fwd.x * (0.10 + 0.11 * sw) + up.x * -0.36,
        y: shF.y + fwd.y * (0.10 + 0.11 * sw) + up.y * -0.36,
      };
      const toPole = smooth(clamp((this.plantT() - 0.55) / 0.45, 0, 1));
      const low = { x: p.hand.x + dir.x * gap, y: p.hand.y + dir.y * gap };
      handFreeFar = { x: lerp(swingHand.x, low.x, toPole), y: lerp(swingHand.y, low.y, toPole) };"""

PAIRS = [
    (S,
     "  return 0.905 - 0.040 * Math.cos(4 * Math.PI * (p - 0.16)) + 0.005 * Math.sin(2 * Math.PI * (p - 0.16));",
     "  return 0.975 - 0.025 * Math.cos(4 * Math.PI * (p - 0.06)) + 0.003 * Math.sin(2 * Math.PI * (p - 0.06));"),
    (S, "    const stance = 0.18;", "    const stance = 0.140;"),
    (S, "const PLANT_AHEAD = 0.14;", "const PLANT_AHEAD = 0.13;"),
    (S, "    const carried = (-55 + roll) * D2R;", "    const carried = (4 + roll) * D2R;"),
    (S, OLD_ARM, NEW_ARM),
    (S, "const plantSolve = gripShift(root, up, fwd, p.hand, handLow, 0, 0, twist, undefined);",
        "const plantSolve = gripShift(root, up, fwd, p.hand, low, 0, 0, twist, undefined);"),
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
