#!/usr/bin/env python3
"""PASS W.71 on main 2081b04: the bar crossing - the legs lead with the toes up,
the trunk hangs head-down and follows, the knees keep a slight fold, and the
free hands stay clear of the face."""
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
("    const planeAtt = 132 * D2R;", "    const planeAtt = 150 * D2R;"),
("""      const u2 = clamp((turnU - FLAT_AT) / Math.max(1e-3, 0.44 - FLAT_AT), 0, 1);
      att = lerp(planeAtt, laid, u2);
      if (turnU > 0.44) {
        // one continuous roll from the plane to the mat: 168 deg over 0.50 of the
        // air, a hair under the 3.6 deg/frame the layout guard allows.
        const u3 = clamp((turnU - 0.44) / 0.50, 0, 1);""",
 """      const u2 = clamp((turnU - FLAT_AT) / Math.max(1e-3, 0.47 - FLAT_AT), 0, 1);
      att = lerp(planeAtt, laid, u2);
      if (turnU > 0.47) {
        // one continuous roll from the plane to the mat: 168 deg over 0.47 of the
        // air, a hair under the 3.6 deg/frame the layout guard allows.
        const u3 = clamp((turnU - 0.47) / 0.47, 0, 1);"""),
("""const FLIGHT_FLEX: readonly [number, number][] = [
  [0.0, 0.1],
  [0.5, 0.1],""",
 """const FLIGHT_FLEX: readonly [number, number][] = [
  [0.0, 0.0],
  [0.5, 0.0],"""),
("""const FLIGHT_KNEE: readonly [number, number][] = [
  [0.0, 4],
  [0.12, 12],
  [0.21, 16],
  [0.30, 20],""",
 """const FLIGHT_KNEE: readonly [number, number][] = [
  [0.0, 4],
  [0.12, 20],
  [0.21, 24],
  [0.30, 26],"""),
("""  [0.12, -24],
  [0.24, -30],
  [0.30, -27],
  [0.36, -16],
  [0.5, -4],""",
 """  [0.12, -18],
  [0.24, -12],
  [0.30, -14],
  [0.36, -12],
  [0.5, -4],"""),
("      const guardN = { ang: -2.96, rad: 0.30 };\n      const guardF = { ang: -3.06, rad: 0.28 };",
 "      const guardN = { ang: -2.75, rad: 0.35 };\n      const guardF = { ang: -2.85, rad: 0.33 };"),
("""        armRadN = lerp(lerp(lerp(Math.min(sN.rad, reach), flyRad, raise), guardN.rad, fold), ARM_OPEN_N.rad, open);
        armRadF = lerp(lerp(lerp(Math.min(sF.rad, reach), flyRad, raise), guardF.rad, fold), ARM_OPEN_F.rad, open);""",
 """        // PASS W.71: the fold's hand passes the head. The over-the-crown path
        // (the cleared one) still came within 0.24 m of the face; the radius
        // dips mid-fold so the hand travels close to its own shoulder while it
        // passes, and the elbow never hyperextends (the dip only shortens).
        const dip = 0.10 * Math.sin(Math.PI * fold) * (1 - open);
        armRadN = lerp(lerp(lerp(Math.min(sN.rad, reach), flyRad, raise), guardN.rad, fold), ARM_OPEN_N.rad, open) - dip;
        armRadF = lerp(lerp(lerp(Math.min(sF.rad, reach), flyRad, raise), guardF.rad, fold), ARM_OPEN_F.rad, open) - dip;"""),
("const ARM_OPEN_N = { ang: 3.72, rad: 0.54 };\nconst ARM_OPEN_F = { ang: 5.06, rad: 0.45 };",
 "const ARM_OPEN_N = { ang: 3.45, rad: 0.54 };\nconst ARM_OPEN_F = { ang: 4.85, rad: 0.45 };"),
("      const TRAIL = 0.62;", "      const TRAIL = 0.72;"),
])
