#!/usr/bin/env python3
"""W.71b on w71: the open's arm angles go back to 3.72/5.06. The 3.45/4.85
change did nothing for posecheck (TRAIL 0.72 fixed the hand-to-head) and folded
the open hand onto the chest - tuckcheck's 0.16 m off the axis."""
import sys

S = 'src/sim.ts'
s = open(S).read()
old = 'const ARM_OPEN_N = { ang: 3.45, rad: 0.54 };\nconst ARM_OPEN_F = { ang: 4.85, rad: 0.45 };'
new = 'const ARM_OPEN_N = { ang: 3.72, rad: 0.54 };\nconst ARM_OPEN_F = { ang: 5.06, rad: 0.45 };'
if s.count(old) != 1:
    print(f'pattern {s.count(old)}')
    sys.exit(1)
open(S, 'w').write(s.replace(old, new, 1))
print('open reverted')
