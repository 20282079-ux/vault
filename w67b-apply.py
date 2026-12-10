#!/usr/bin/env python3
"""PASS W.67b, on top of branch w67 (6d81d44): the last-stride seams.

  * the lift completes before the aim lands (the shaft no longer sweeps down
    through the chest at prog 0.92)
  * the free sprint arm swings 0.16 m forward of the far shoulder, not 0.10,
    so it clears the carrying hand at the hip
"""
import sys

S = 'src/sim.ts'
s = open(S).read()

OLD = '    const lift = smooth(clamp((e - 0.38) / 0.62, 0, 1));'
NEW = '''    // PASS W.67: the lift completes BEFORE the aim lands (was e 0.38-1, with the
    // tip already aimed by plantT 0.83): the hand is up at the plant's grip by
    // e 0.82, so the last of the aim tips the shaft down IN FRONT of the chest
    // instead of sweeping it through the torso at prog 0.92.
    const lift = smooth(clamp((e - 0.20) / 0.62, 0, 1));'''

OLD2 = '    const aim = smooth(clamp((this.plantT() - 0.28) / 0.55, 0, 1));'
NEW2 = '    const aim = smooth(clamp((this.plantT() - 0.45) / 0.55, 0, 1));'

OLD3 = '''        x: shF.x + fwd.x * (0.10 + 0.11 * sw) + up.x * -0.36,
        y: shF.y + fwd.y * (0.10 + 0.11 * sw) + up.y * -0.36,'''
NEW3 = '''        // PASS W.67: 0.16, not 0.10: with the carrying hand at the hip the free
        // hand came within 0.066 m of it (main 0.189). The sprint swing now
        // passes beside it.
        x: shF.x + fwd.x * (0.16 + 0.11 * sw) + up.x * -0.36,
        y: shF.y + fwd.y * (0.16 + 0.11 * sw) + up.y * -0.36,'''

bad = 0
for old, new in ((OLD, NEW), (OLD2, NEW2), (OLD3, NEW3)):
    if s.count(old) != 1:
        print(f'PATTERN {s.count(old)} for {old[:50]!r}')
        bad += 1
        continue
    s = s.replace(old, new, 1)
if bad:
    sys.exit(1)
open(S, 'w').write(s)
print('patched 3 blocks')
