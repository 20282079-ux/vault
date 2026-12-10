#!/usr/bin/env python3
"""PASS W.69: the last plant lands under the leg. The take-off foot is the far
leg's strike at the NEXT plant; its x came straight from runHipAt(cycle+1), so
at the takeoff the hip was 0.46 m behind it (a 0.95 m chord for a 0.90 m leg)
and the drawn ankle clamped 4.6 cm short. The last strike now lands 0.19 m back
and 0.048 m lower: the chord ~0.86 m, the drawn ankle 0.065 m, no clamp."""
import sys

S = 'src/sim.ts'
s = open(S).read()

OLD = '    const nextPlantX = plantAt(cycle + 1);'
NEW = '''    // PASS W.69: THE LAST PLANT LANDS UNDER THE LEG. The take-off foot is the
    // far leg's strike at the NEXT plant, and its x came straight from
    // runHipAt(cycle+1): at the takeoff the hip was 0.46 m behind it, a 0.95 m
    // chord for a 0.90 m leg, so the drawn ankle clamped 4.6 cm short and the
    // athlete read as hanging from the grip. The last plant now lands 0.19 m
    // back (the reach of every other strike) and 0.048 m lower (the flat foot),
    // so the chord is ~0.86 m and the drawn ankle 0.065 m. Only the final
    // swing's target moves: the bias is zero until plantT 0.80.
    const lastBack = 0.19 * smooth(clamp((this.plantT() - 0.80) / 0.18, 0, 1));
    const nextPlantX = plantAt(cycle + 1) - lastBack;'''
OLD2 = '    const plantY = Math.max(LIMB.foot[0], stanceY(0));'
NEW2 = '''    const plantY = Math.max(LIMB.foot[0], stanceY(0)) - 0.048 * (lastBack / 0.19);'''

bad = 0
for old, new in ((OLD, NEW), (OLD2, NEW2)):
    if s.count(old) != 1:
        print(f'PATTERN {s.count(old)} for {old[:50]!r}')
        bad += 1
        continue
    s = s.replace(old, new, 1)
if bad:
    sys.exit(1)
open(S, 'w').write(s)
print('patched 2 blocks')
