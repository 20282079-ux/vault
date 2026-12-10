#!/usr/bin/env python3
"""PASS W.68 on top of main b41a6c6 (W.67): the take-off foot stays on the
track at the plant. The take-off leg is drawn straight to its foot while the
plant's feet blend runs (the chord is 0.95 m for a 0.90 m leg, so the rig's IK
clamped the drawn ankle 4.6 cm short)."""
import sys

S = 'src/sim.ts'
s = open(S).read()

OLD = '''        legIK = true;
      }
      tip = { x: C.BOX_X, y: C.BOX_Y };'''
NEW = '''        legIK = true;
      }
      // PASS W.68: THE TAKE-OFF FOOT STAYS ON THE TRACK. At the plant the
      // take-off foot is 0.46 m behind the drawn hip and 0.83 m below it: a
      // 0.95 m chord for a 0.90 m leg, so the rig's IK clamped the drawn ankle
      // 4.6 cm short (runcheck: 12.9 cm) and the athlete read as hanging from
      // the grip. While the take-off feet blend runs, the take-off leg is drawn
      // straight to its foot (the knee on the chord's midpoint): the take-off's
      // own pose, the leg extended and the toe still on the track. Measured:
      // the drawn ankle 0.082 m (was 0.129), runcheck 9 -> 6.
      this.takeoffLeg = null;
      if (this.takeoffFeet && this.stageTime < TAKEOFF_BLEND) {
        const near = this.takeoffIsNear;
        const ft = near ? footNear : footFar;
        const sg = near ? 1 : -1;
        const hipJ = {
          x: root.x + fwd.x * L.hipHalf * sg + up.x * -0.02,
          y: root.y + fwd.y * L.hipHalf * sg + up.y * -0.02,
        };
        if (Math.hypot(ft.x - hipJ.x, ft.y - hipJ.y) > L.thigh + L.shin) {
          this.takeoffLeg = {
            knee: { x: (hipJ.x + ft.x) / 2, y: (hipJ.y + ft.y) / 2 },
            ankle: { x: ft.x, y: ft.y },
          };
        }
      }
      tip = { x: C.BOX_X, y: C.BOX_Y };'''

OLD2 = "      legKneeFar: st === 'land' || st === 'done' ? this.legKnee.f ?? undefined : undefined,"
NEW2 = "      legKneeFar: st === 'land' || st === 'done' ? this.legKnee.f ?? undefined : st === 'pole' ? this.takeoffLeg?.knee : undefined,"
OLD3 = "      legAnkleFar: st === 'land' || st === 'done' ? this.legAnkle.f ?? undefined : undefined,"
NEW3 = "      legAnkleFar: st === 'land' || st === 'done' ? this.legAnkle.f ?? undefined : st === 'pole' ? this.takeoffLeg?.ankle : undefined,"
OLD4 = '  swingKnee: { n: Vec | null; f: Vec | null } = { n: null, f: null };'
NEW4 = OLD4 + '\n  /** PASS W.68: the take-off leg\'s straight hand-over while the plant\'s feet blend */\n  takeoffLeg: { knee: Vec; ankle: Vec } | null = null;'

bad = 0
for old, new in ((OLD, NEW), (OLD2, NEW2), (OLD3, NEW3), (OLD4, NEW4)):
    if s.count(old) != 1:
        print(f'PATTERN {s.count(old)} for {old[:60]!r}')
        bad += 1
        continue
    s = s.replace(old, new, 1)
if bad:
    sys.exit(1)
open(S, 'w').write(s)
print('patched 4 blocks')
