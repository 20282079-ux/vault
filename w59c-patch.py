#!/usr/bin/env python3
"""PASS W.59c: the swing's ankle path clears the track until the plant.

The audit of W.59 found the visible fault: from t 2.888 to 2.908 the near foot
was drawn at y 0.096 -> 0.046 while its x moved 0.29 m forward, then it
planted. The foot was on the track before it was planted and slid into place.
LATE_Y's tail (0.068 at u 0.97) is why. It now holds 0.17 / 0.115 and drops to
the plant only at u 1."""
import sys

S = 'src/sim.ts'
OLD = """  [0.93, 0.115],
  [0.97, 0.068],
  [1, 0.045],"""
NEW = """  [0.93, 0.17],
  [0.97, 0.115],
  [1, 0.045],"""

s = open(S).read()
if s.count(OLD) != 1:
    print(f'PATTERN: {s.count(OLD)} matches')
    sys.exit(1)
open(S, 'w').write(s.replace(OLD, NEW, 1))
print('patched 1 block')
