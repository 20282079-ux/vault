#!/usr/bin/env python3
"""PASS W.58b: the free hand reaches for the shaft over plantT 0.30-1.00, not
0.55-1.00, so it moves 0.03 m per 1/240 s instead of the 0.05 m whip."""
import sys

S = 'src/sim.ts'
OLD = "      const toPole = smooth(clamp((this.plantT() - 0.55) / 0.45, 0, 1));"
NEW = """      // the reach for the shaft starts early enough that the hand moves
      // 0.03 m per 1/240 s, not the 0.05 m whip a 0.45-plantT blend gave
      const toPole = smooth(clamp((this.plantT() - 0.30) / 0.70, 0, 1));"""

s = open(S).read()
if s.count(OLD) != 1:
    print(f'PATTERN: {s.count(OLD)} matches')
    sys.exit(1)
open(S, 'w').write(s.replace(OLD, NEW, 1))
print('patched 1 block')
