#!/usr/bin/env python3
"""PASS W.57: the vertical. Stance 0.20 -> 0.18 of the stride, the hip's bob
0.070 -> 0.040 (pelvis p-p 0.148 -> 0.085 m), and the toe's rise into the plant
retuned so the takeoff hip stays at 1.0486 m."""
import sys

S = 'src/sim.ts'
PAIRS = [
    (S, "    const stance = 0.20;", "    const stance = 0.18;"),
    (S,
     "  return 0.930 - 0.070 * Math.cos(4 * Math.PI * (p - 0.16)) + 0.008 * Math.sin(2 * Math.PI * (p - 0.16));",
     "  return 0.905 - 0.040 * Math.cos(4 * Math.PI * (p - 0.16)) + 0.005 * Math.sin(2 * Math.PI * (p - 0.16));"),
    (S, "this.hipY += 0.0429 * easeIn", "this.hipY += 0.1033 * easeIn"),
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
