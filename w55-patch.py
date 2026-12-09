#!/usr/bin/env python3
"""Applies the verified W.55 source change to the W.54b tree."""
import sys

PAIRS = []


def sub(path, old, new):
    PAIRS.append((path, old, new))


S = 'src/sim.ts'
R = 'src/rig.ts'
D = 'src/render.ts'

sub(D, "poleTop(tip, hand, bendVis, C.POLE_ABOVE, 5)",
    "poleTop(tip, hand, bendVis, f.poleAbove ?? C.POLE_ABOVE, 5)")
sub(R, "    const ref = norm(add(mul(fwd, 1), mul(up, 0.55)));",
    "    const ref = f.armBendNear && f.stage === 'run' ? norm(f.armBendNear) : norm(add(mul(fwd, 1), mul(up, 0.55)));")
sub(S, "  return 0.968 - 0.042 * Math.cos(4 * Math.PI * (p - 0.06)) + 0.008 * Math.sin(2 * Math.PI * (p - 0.06));",
    "  return 0.930 - 0.070 * Math.cos(4 * Math.PI * (p - 0.16)) + 0.008 * Math.sin(2 * Math.PI * (p - 0.16));")
sub(S, "  [0.32, 56],\n  [0.42, 73],\n  [0.52, 74],\n  [0.62, 62],",
    "  [0.32, 58],\n  [0.42, 78],\n  [0.52, 84],\n  [0.62, 66],")
sub(S, "const PLANT_AHEAD = 0.11;", "const PLANT_AHEAD = 0.14;")
sub(S, "  [0.28, 138],\n  [0.38, 150],\n  [0.5, 150],\n  [0.62, 145],",
    "  [0.28, 142],\n  [0.38, 154],\n  [0.5, 156],\n  [0.62, 150],")
sub(S, "  [0.9, 48],\n  [0.96, 52],\n  [1, 31],",
    "  [0.9, 40],\n  [0.96, 30],\n  [1, 8],")
sub(S, "  [0, 0],\n  [0.14, -0.52],\n  [0.55, -0.44],\n  [0.84, 0.16],\n  [0.94, 0.14],\n  [1, 0],\n];",
    "  [0, -0.52],\n  [0.14, -0.52],\n  [0.55, -0.44],\n  [0.84, 0.16],\n  [0.94, 0.20],\n  [1, 0.20],\n];\n"
    "const STANCE_PITCH: [number, number][] = [\n"
    "  [0, 0.20],\n  [0.22, 0.03],\n  [0.55, 0],\n  [0.86, -0.26],\n  [1, -0.52],\n];\n"
    "const stancePitch = (u: number): number => monoCubic(STANCE_PITCH, clamp(u, 0, 1));")
sub(S, "  poleHand: Vec;\n", "  poleHand: Vec;\n  poleAbove?: number;\n")
sub(S, "    const stance = 0.09;", "    const stance = 0.20;")
sub(S, "      // ankle height, so the sole sits on the track instead of through it\n      return { x: plantX, y: 0.045, planted: true, ang: 0 };",
    "      const su = p / stance;\n      const pitch = stancePitch(su);\n      const y = Math.max(LIMB.foot[0], LIMB.foot[1] - Math.sin(pitch) * L.foot);\n      return { x: plantX, y, planted: true, ang: pitch };")
sub(S, "    const toe = ikPose(this.runHipAt(cycle, stance, sg), { x: plantX, y: 0.045 });",
    "    const toePitch = stancePitch(1);\n    const toe = ikPose(this.runHipAt(cycle, stance, sg), { x: plantX, y: Math.max(LIMB.foot[0], LIMB.foot[1] - Math.sin(toePitch) * L.foot) });")
sub(S, "const carried = (-25 + roll) * D2R;", "const carried = (-55 + roll) * D2R;")
sub(S, "this.hipY += 0.0725 * easeIn", "this.hipY += 0.0429 * easeIn")
sub(S, "    let poleHand = this.handTop;", "    let poleHand = this.handTop;\n    let poleAbove = C.POLE_ABOVE;")
sub(S, "      handTop = p.hand;",
    "      handTop = p.hand;\n      poleAbove = lerp(0.05, C.POLE_ABOVE, smooth(clamp((this.plantT() - 0.97) / 0.03, 0, 1)));")
sub(S, "      x: this.hipX + lerp(-0.09, C.BOX_X - C.GRIP * Math.cos(a) - C.TAKEOFF_HIP_X, back) + 0.07 * Math.sin(Math.PI * lift) * (1 - 0.5 * lift),\n      y: lerp(this.hipY + 0.06, C.BOX_Y + C.GRIP * Math.sin(a), rise) + bob,",
    "      x: lerp(Math.max(this.hipX + lerp(0.26, C.BOX_X - C.GRIP * Math.cos(a) - C.TAKEOFF_HIP_X, back) + 0.10 * Math.sin(Math.PI * lift) * (1 - 0.5 * lift), this.hipX + 0.36),\n"
    "        this.hipX + lerp(0.26, C.BOX_X - C.GRIP * Math.cos(a) - C.TAKEOFF_HIP_X, back) + 0.10 * Math.sin(Math.PI * lift) * (1 - 0.5 * lift),\n"
    "        smooth(clamp((lerp(this.hipY + 0.16, C.BOX_Y + C.GRIP * Math.sin(a), rise) + bob - 1.5) / 0.25, 0, 1))),\n"
    "      y: lerp(this.hipY + 0.16, C.BOX_Y + C.GRIP * Math.sin(a), rise) + bob,")
sub(S, "      // arms carry the pole\n      thighNear = 0;",
    "      const hintUp = lerp(-2.0, 0.55, smooth(clamp((this.plantT() - 0.75) / 0.25, 0, 1)));\n"
    "      armBendNear = { x: fwd.x + up.x * hintUp, y: fwd.y + up.y * hintUp };\n"
    "      armBendFar = { ...armBendNear };\n"
    "      // arms carry the pole\n      thighNear = 0;")
sub(S, "      poleHand,\n", "      poleHand,\n      poleAbove,\n")
sub(S, "const w0 = smooth(clamp(u / 0.06, 0, 1));", "const w0 = smooth(clamp(u / 0.14, 0, 1));")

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
