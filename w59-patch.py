#!/usr/bin/env python3
"""PASS W.59: THE STANCE. The run only.

  * the pelvis rides 0.920-0.973 m (trough 0.920, p-p 0.053)
  * the strike lands 0.20 m ahead of the hip, so the drawn knee is 34-40 deg
    and the thigh 5-27 deg (was 44-49 / 31)
  * the swing's knee fold is 96-100 deg, so the swing ankle peaks at 0.436 m
    (was 0.591)
  * the support leg's chord never passes 0.879 m (was 0.883)
  * the stance is 0.15 of the stride: the foot is fixed in world x for its
    whole stance and the hip drives over it
"""
import sys

S = 'src/sim.ts'
PAIRS = [
    (S,
     "  return 0.975 - 0.025 * Math.cos(4 * Math.PI * (p - 0.06)) + 0.003 * Math.sin(2 * Math.PI * (p - 0.06));",
     "  return 0.975 - 0.025 * Math.cos(4 * Math.PI * (p - 0.02)) + 0.003 * Math.sin(2 * Math.PI * (p - 0.02));"),
    (S, "    const stance = 0.140;", "    const stance = 0.150;"),
    (S, "const PLANT_AHEAD = 0.13;", "const PLANT_AHEAD = 0.20;"),
    (S, "this.hipY += 0.0757 * easeIn", "this.hipY += 0.0757 * easeIn"),
    (S, "  [0.22, 24],\n  [0.32, 58],\n  [0.42, 78],\n  [0.52, 84],\n  [0.62, 66],\n  [0.72, 45],",
        "  [0.22, 22],\n  [0.32, 50],\n  [0.42, 64],\n  [0.52, 66],\n  [0.62, 58],\n  [0.72, 42],"),
    (S, "  [0.2, 110],\n  [0.28, 130],\n  [0.38, 136],\n  [0.5, 132],\n  [0.62, 124],\n  [0.72, 132],\n  [0.82, 110],",
        "  [0.2, 88],\n  [0.28, 98],\n  [0.38, 96],\n  [0.5, 98],\n  [0.62, 94],\n  [0.72, 100],\n  [0.82, 92],"),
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
