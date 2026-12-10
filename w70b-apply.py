#!/usr/bin/env python3
"""W.70b on w70: the contact fact gates the HEEL (the toe's sole is pinned by
footAng's floor at any ankle height, so gating it alone could not fail), and
the shoe's sole depth has one owner (SHOE_SOLE in sim.ts)."""
import sys

def patch(path, pairs):
    s = open(path).read()
    for old, new in pairs:
        if s.count(old) != 1:
            print(f'{path}: pattern {s.count(old)} for {old[:60]!r}')
            sys.exit(1)
        s = s.replace(old, new, 1)
    open(path, 'w').write(s)
    print(f'{path}: patched')

patch('src/sim.ts', [
("""/** seconds the takeoff foot blend takes to move the running feet into the
 *  plant stance; long enough that no foot has to whip across in a few frames */""",
 """/** PASS W.70: the drawn shoe's sole sits this far below the foot's line
 *  (render.ts: the sole slab at 0.72 * 0.082 m). One owner for the sim and the
 *  contact guard; the renderer's own copy is draw-only. */
export const SHOE_SOLE = 0.059;

/** seconds the takeoff foot blend takes to move the running feet into the
 *  plant stance; long enough that no foot has to whip across in a few frames */"""),
("""    // PASS W.70: the floor is the DRAWN sole's depth, not the joint capsule's
    // radius: the shoe's slab sits 0.059 m below the foot's line (render.ts),
    // so a 0.045 floor let the toe's sole dig 1.4 cm through the runway at the
    // ball strike (w70probe: -0.014 m).
    const minY = 0.059;""",
 """    // PASS W.70: the floor is the DRAWN sole's depth, not the joint capsule's
    // radius: a 0.045 floor let the toe's sole dig 1.4 cm through the runway at
    // the ball strike (w70probe: -0.014 m).
    const minY = SHOE_SOLE;"""),
])

patch('tools/runcheck.ts', [
("""import { VaultSim, C, type FootTarget } from '../src/sim';""",
 """import { VaultSim, C, SHOE_SOLE, type FootTarget } from '../src/sim';"""),
("""    const SHOE_H = 0.082 * 0.72;""",
 """    const SHOE_H = SHOE_SOLE;"""),
("""  if (r.strikeTouch > 0.01)
    problems.push(`plantQ ${q}: stance foot hovers ${(r.strikeTouch * 100).toFixed(1)} cm at contact (want the sole within 1 cm of the track)`);""",
 """  // the HEEL is the fact that can fail: the toe's sole is pinned to the track by
  // footAng's floor at any ankle height, so gating it alone was tautological
  // (the audit's mutant: STANCE_Y +3 cm still read toe 0.0). A sprint's contact
  // is a ball strike: the toe's sole touches and the heel is up, but a foot that
  // hovers lifts the heel with it.
  if (r.strikeHeel > 0.03)
    problems.push(`plantQ ${q}: the stance heel is ${(r.strikeHeel * 100).toFixed(1)} cm up at contact (want <= 3 cm: a ball strike, the toe's sole on the track)`);"""),
])
