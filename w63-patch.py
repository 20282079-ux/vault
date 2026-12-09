#!/usr/bin/env python3
"""PASS W.63: the swing's last third is a WORLD-SPACE path.

  * the ankle flies to the NEXT plant's own world point over the last 30% of
    the swing, and the knee is the two-bone solve for it
  * the plant is a world point on the stride's own x, not a function of the
    drawn hip (the lean eases into the plant over the last strides)
  * PLANT_AHEAD 0.30 -> 0.18, the touchdown ankle 0.08 m, the toe-off 0.19 m
  * the bob is re-phased so the hip is higher on the touchdown frame
"""
import sys

S = 'src/sim.ts'
PAIRS = [
    (S, "const PLANT_AHEAD = 0.30;", "const PLANT_AHEAD = 0.18;"),
    (S, """const STANCE_Y: [number, number][] = [
  [0, 0.10],
  [0.3, 0.055],
  [0.7, 0.10],
  [1, 0.22],
];""",
        """const STANCE_Y: [number, number][] = [
  [0, 0.08],
  [0.3, 0.055],
  [0.7, 0.10],
  [1, 0.19],
];"""),
    (S, "    const plantX = this.runHipAt(cycle, 0, sg).x + PLANT_AHEAD;",
        "    // PASS W.63: the plant is a WORLD point on the stride's own x, not a\n    // function of the drawn hip (the lean eases into the plant over the last\n    // strides, and a lean-derived plant drifted under the planted foot).\n    const plantX = C.START_X + cycle * 2 * C.STEP_LEN + PLANT_AHEAD;"),
    (S, """    const wl = smooth(clamp((u - 0.72) / 0.08, 0, 1));
    const ankle = {
      x: lerp(ankleA.x, hip.x + monoCubic(LATE_DX, u), wl),
      y: lerp(ankleA.y, monoCubic(LATE_Y, u), wl),
    };""",
        """    // PASS W.63: THE LAST THIRD IS A WORLD-SPACE PATH. The old tail was authored\n    // in the hip's frame (LATE_DX/LATE_Y), so its end moved with the hip and the\n    // foot had to slide into the plant whenever the plant sat close under the\n    // body. The ankle now flies to the NEXT plant's own world point over the\n    // last 30% of the swing, and the knee is the two-bone solve for it.\n    const nextPlantX = C.START_X + (cycle + 1) * 2 * C.STEP_LEN + PLANT_AHEAD;\n    const plantY = Math.max(LIMB.foot[0], stanceY(0));\n    const wl = smooth(clamp((u - 0.70) / 0.30, 0, 1));\n    const ankle = {\n      x: lerp(ankleA.x, nextPlantX, wl),\n      y: lerp(ankleA.y, plantY, wl),\n    };"""),
    (S, "  return 0.960 - 0.025 * Math.cos(4 * Math.PI * (p - 0.11)) + 0.003 * Math.sin(2 * Math.PI * (p - 0.11));",
        "  return 0.965 - 0.030 * Math.cos(4 * Math.PI * (p - 0.11)) + 0.003 * Math.sin(2 * Math.PI * (p - 0.11));"),
]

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
