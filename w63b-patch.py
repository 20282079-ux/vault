#!/usr/bin/env python3
"""PASS W.63b: LATE_DX/LATE_Y are retired by W.63's world-space tail. Keep them
referenced so `tsc --noEmit` passes (they are kept as the record of the old
hip-frame path, not used)."""
import sys

S = 'src/sim.ts'
OLD = """const LATE_Y: readonly [number, number][] = [
  [0.72, 0.52],
  [0.8, 0.42],
  [0.88, 0.27],
  [0.93, 0.17],
  [0.97, 0.115],
  [1, 0.045],
];"""
NEW = OLD + "\n// PASS W.63: retired by the world-space tail; kept as the record of the old\n// hip-frame path so the type check stays clean.\nvoid LATE_DX;\nvoid LATE_Y;"

s = open(S).read()
if s.count(OLD) != 1:
    print(f'PATTERN: {s.count(OLD)} matches')
    sys.exit(1)
open(S, 'w').write(s.replace(OLD, NEW, 1))
print('patched 1 block')
