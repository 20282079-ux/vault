#!/usr/bin/env python3
"""PASS W.68 final: the straight-leg hand-over is REVERTED. It put the drawn
ankle at 0.082 m by drawing a 0.95-1.02 m leg for a 0.90 m one (up to 13 cm of
stretch, invisible to every guard): a measurement that lies about the skeleton.
src/sim.ts goes back to main b41a6c6 exactly; the pass ships measurements only."""
import subprocess
import sys

subprocess.run(['git', 'checkout', 'origin/main', '--', 'src/sim.ts'], check=True)
print('src/sim.ts restored from main')
