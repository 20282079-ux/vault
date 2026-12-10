anchor = "    } else {\n      const refN = lyingArm"
block = open('/tmp/block.txt').read()
p = 'src/rig.ts'
s = open(p).read()
assert s.count(anchor) == 1, s.count(anchor)
open(p, 'w').write(s.replace(anchor, block + anchor, 1))
print('patched', len(block), 'bytes')
