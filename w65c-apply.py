#!/usr/bin/env python3
"""PASS W.65c, applied on top of branch w65 (0ea6b388):
  * the drawn descent eased (kneedir 0.473 -> 0.355 rad/frame)
  * the toe-off-behind band 0.45-0.62 (runstep)
  * the flight-share band 57-67% on the sim's both-feet-off flag (runcheck)
"""
import sys

E = []


def edit(path, old, new):
    E.append((path, old, new))


edit('src/sim.ts', '''    const wl = smooth(clamp((u - 0.70) / 0.30, 0, 1));
    const ankle = {
      x: lerp(ankleA.x, nextPlantX, wl),
      y: lerp(ankleA.y, plantY, wl),
    };''', '''    const wl = smooth(clamp((u - 0.70) / 0.30, 0, 1));
    // PASS W.65: the descent is eased WIDER than the reach. The drawn knee was
    // still unfolding as the ankle dropped its last 6.7 cm in two frames at the
    // plant (an almost-straight leg in 8 ms: kneedir's 0.473 rad pop at
    // run 4.75 s). The foot now sinks onto the plant over the last 46% of the
    // swing while its x still arrives at u 1. Measured: 0.355 rad/frame.
    const wy = smooth(clamp((u - 0.54) / 0.46, 0, 1));
    const ankle = {
      x: lerp(ankleA.x, nextPlantX, wl),
      y: lerp(ankleA.y, plantY, wy),
    };''')

R = 'tools/runstep.ts'
edit(R, '  toeOffX: number | null;', '''  toeOffX: number | null;
  /** the ankle's offset behind the hip on this leg's last planted frame, m */
  toeOffBehind: number[];''')
edit(R, '    { toeOffX: null, prevPlanted: true, land: null, partial: true, rows: [] },\n    { toeOffX: null, prevPlanted: false, land: null, partial: true, rows: [] },',
'''    { toeOffX: null, toeOffBehind: [], prevPlanted: true, land: null, partial: true, rows: [] },
    { toeOffX: null, toeOffBehind: [], prevPlanted: false, land: null, partial: true, rows: [] },''')
edit(R, '      if (!planted && t.prevPlanted) t.toeOffX = sim.hipX;', '''      if (!planted && t.prevPlanted) {
        t.toeOffX = sim.hipX;
        // the ankle behind the hip on the last planted frame (0 = under it)
        t.toeOffBehind.push(hip.x - ankle.x);
      }''')
edit(R, 'const strikeMax = allStrikes.length ? Math.max(...allStrikes) : NaN;',
'''const strikeMax = allStrikes.length ? Math.max(...allStrikes) : NaN;
// PASS W.65: the toe-off-behind band the brief lists but no tool held.
const behind = [...d.legs[0].toeOffBehind, ...d.legs[1].toeOffBehind];
const behindMin = behind.length ? Math.min(...behind) : NaN;
const behindMax = behind.length ? Math.max(...behind) : NaN;''')
edit(R, "console.log(`  feet below the track  ${d.below} frames; teleports ${d.jumps} over ${d.frames} frames`);",
"console.log(`  toe-off ankle         ${Number.isNaN(behindMin) ? 'n/a' : `${behindMin.toFixed(3)}..${behindMax.toFixed(3)} m`} behind the hip (want 0.45-0.62; ${behind.length} toe-offs)`);\nconsole.log(`  feet below the track  ${d.below} frames; teleports ${d.jumps} over ${d.frames} frames`);")
edit(R, "if (d.below > 0) problems.push(`${d.below} drawn frames put a foot below the track`);",
"if (!(behindMin >= 0.45 && behindMax <= 0.62)) problems.push(`the toe-off ankle is ${behindMin.toFixed(3)}..${behindMax.toFixed(3)} m behind the hip (want 0.45-0.62)`);\nif (d.below > 0) problems.push(`${d.below} drawn frames put a foot below the track`);")

C = 'tools/runcheck.ts'
edit(C, 'type Gait = { t: number; pN: boolean; cN: boolean; cF: boolean;', 'type Gait = { t: number; pN: boolean; pF: boolean; cN: boolean; cF: boolean;')
edit(C, '        pN: !!f.footNear?.planted,', '        pN: !!f.footNear?.planted,\n        pF: !!f.footFar?.planted,')
edit(C, '    rows.map((r) => ({ ...r, pN: true, cN: true, cF: true, aNy: 0.02, aFy: 0.02 }));',
     '    rows.map((r) => ({ ...r, pN: true, pF: true, cN: true, cF: true, aNy: 0.02, aFy: 0.02 }));')
edit(C, '  const flights = flightsOf(g);', '''  // PASS W.65: the flight SHARE is the both-feet-off share of the approach on
  // the sim's own flags (W.64: 61.1% over the whole approach). A per-foot
  // complement (79%) would count single support as flight.
  const airborneOf = (rows: Gait[]): number => rows.filter((r) => !r.pN && !r.pF).length / rows.length;
  const flights = flightsOf(g);''')
edit(C, """    {
      key: 'heel recovery',""", """    {
      key: 'flight share',
      ok: (rows) => {
        const air = airborneOf(rows);
        return air >= 0.57 && air <= 0.67;
      },
      detail: `${(airborneOf(g) * 100).toFixed(1)}% of the approach airborne (want 57-67%: W.64's sprint; a walk is 0%)`,
    },
    {
      key: 'heel recovery',""")
edit(C, "    { key: 'heel recovery', label: 'no heel recovery (the ankle under the hip)',",
"    { key: 'flight share', label: 'a walk (both feet always down)', rows: walking(g) },\n    { key: 'heel recovery', label: 'no heel recovery (the ankle under the hip)',")

bad = 0
for path, old, new in E:
    s = open(path).read()
    n = s.count(old)
    if n != 1:
        print(f'PATTERN {path}: {n} matches for {old[:60]!r}')
        bad += 1
        continue
    open(path, 'w').write(s.replace(old, new, 1))
if bad:
    sys.exit(1)
print(f'patched {len(E)} blocks')
