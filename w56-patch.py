#!/usr/bin/env python3
"""PASS W.56: the swing knee folds lower (130/136/132/124 instead of
142/154/156/150), so the trail leg hangs closer to the track and the drawn
plant hand-over moves 0.092 m per frame instead of 0.131."""
import sys

S = 'src/sim.ts'
PAIRS = [
    (S,
     "  [0.28, 142],\n  [0.38, 154],\n  [0.5, 156],\n  [0.62, 150],",
     "  [0.28, 130],\n  [0.38, 136],\n  [0.5, 132],\n  [0.62, 124],"),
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
