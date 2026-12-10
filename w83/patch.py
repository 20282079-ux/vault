s = open('src/sim.ts').read()
const = open('/tmp/w83const.txt').read()
pump = open('/tmp/w83pump.txt').read()
a1 = "/** The same settle target in the air's +2PI branch"
a2 = "          kneeFar = lerp(kneeFar, 16 * D2R, legSplit);\n        }\n"
assert s.count(a1) == 1 and s.count(a2) == 1
s = s.replace(a1, const + a1, 1).replace(a2, a2 + pump, 1)
open('src/sim.ts', 'w').write(s)
j = open('package.json').read()
a3 = '"tuckcheck": "tsx tools/tuckcheck.ts",'
assert j.count(a3) == 1
open('package.json', 'w').write(j.replace(a3, a3 + '\n    "airlegcheck": "tsx tools/airlegcheck.ts",', 1))
print('patched')
