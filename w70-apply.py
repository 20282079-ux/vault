#!/usr/bin/env python3
"""PASS W.70 on main 678902e: the stance contact is a sole fact, the reach guard
is in the tree, and the swing's authored ankle no longer reaches past the leg."""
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
("""  [0, -0.52],
  [0.14, -0.52],""",
 """  [0, -0.74],
  [0.14, -0.60],"""),
("""  [0.7, -0.30],
  [1, -0.52],""",
 """  [0.7, -0.30],
  [1, -0.74],"""),
("""    const minY = LIMB.foot[1];""",
 """    // PASS W.70: the floor is the DRAWN sole's depth, not the joint capsule's
    // radius: the shoe's slab sits 0.059 m below the foot's line (render.ts),
    // so a 0.045 floor let the toe's sole dig 1.4 cm through the runway at the
    // ball strike (w70probe: -0.014 m).
    const minY = 0.059;"""),
("""    const lastBack = 0.19 * smooth(clamp((this.plantT() - 0.80) / 0.18, 0, 1));""",
 """    const lastBack = 0.225 * smooth(clamp((this.plantT() - 0.80) / 0.18, 0, 1));"""),
("""    const plantY = Math.max(LIMB.foot[0], stanceY(0)) - 0.048 * (lastBack / 0.19);""",
 """    const plantY = Math.max(LIMB.foot[0], stanceY(0)) - 0.048 * (lastBack / 0.225);"""),
("""    const ikLate = ik2(hip, ankle, L.thigh, L.shin, chordBend(hip, ankle, { x: fwd.x, y: fwd.y }), 0.24);
    const knee = { x: lerp(kneeA.x, ikLate.mid.x, wl), y: lerp(kneeA.y, ikLate.mid.y, wl) };
    return { x: ankle.x, y: ankle.y, planted: false, ang: this.footAng(ankle.y, this.footPitch(u)), knee, ankle };""",
 """    // PASS W.70: IF THE POINT CANNOT REACH, MOVE THE POINT. The last swing's
    // target was 2.2 cm past the leg at run t 4.68 (legcheck: a drawn 0.922 m
    // leg), and the rig drew the authored point without solving it. The ankle
    // now slides toward the hip along x (its height kept, so the plant's strike
    // stays on the track) until the chord is the leg's own length.
    let ank = ankle;
    const dx0 = ankle.x - hip.x;
    const dy0 = ankle.y - hip.y;
    // 2.5 cm inside the bone length: the rig's drawn hip sits a little wider
    // than the gait's (its spread term), so a point at exactly 0.90 here draws
    // at 0.922 there (legcheck, run t 4.68). The point is moved, not stretched.
    const legLen = L.thigh + L.shin - 0.025;
    if (Math.hypot(dx0, dy0) > legLen) {
      const need = Math.sqrt(Math.max(0, legLen * legLen - dy0 * dy0));
      ank = { x: hip.x + Math.sign(dx0) * need, y: ankle.y };
    }
    const ikLate = ik2(hip, ank, L.thigh, L.shin, chordBend(hip, ank, { x: fwd.x, y: fwd.y }), 0.24);
    const knee = { x: lerp(kneeA.x, ikLate.mid.x, wl), y: lerp(kneeA.y, ikLate.mid.y, wl) };
    return { x: ank.x, y: ank.y, planted: false, ang: this.footAng(ank.y, this.footPitch(u)), knee, ankle: ank };"""),
])

patch('tools/runcheck.ts', [
("""const ANKLE_Y = 0.045;
""", ""),
("""  reachOff: number;
  heightOff: number;""",
 """  reachOff: number;
  /** PASS W.70: the drawn shoe's contact. strikeTouch = the lowest sole point
   *  at contact (m; <= 0.01 touches), offToe = the toe's sole at the toe-off,
   *  soleMin = the lowest sole point anywhere in a stance (>= -0.01). */
  strikeTouch: number;
  strikeHeel: number;
  offToe: number;
  soleMin: number;"""),
("""    reachOff: 0,
    heightOff: 0,""",
 """    reachOff: 0,
    strikeTouch: 99,
    strikeHeel: 99,
    offToe: -99,
    soleMin: 99,"""),
("""  while (sim.stage === 'run' && sim.time < 8) {""",
 """  const samples: { t: number; h: number; k: number }[][] = [[], []];
  while (sim.stage === 'run' && sim.time < 8) {"""),
("""      ['far', f.footFar ?? sim.footFar, rig.j.hipF],
    ];""",
 """      ['far', f.footFar ?? sim.footFar, rig.j.hipF],
    ];
    // PASS W.70: the drawn shoe's sole points (render.ts: the sole slab sits
    // 0.72 * 0.082 m below the foot's line, from -0.16 to +0.92 of L.foot*1.12)
    const SHOE_H = 0.082 * 0.72;
    const SHOE_L = 0.21 * 1.12;
    const soleY = (ank: { x: number; y: number }, a: number, lx: number): number =>
      ank.y + lx * Math.sin(a) - SHOE_H * Math.cos(a);
    feet.forEach(([, ft], i) => {
      if (!ft.planted) return;
      const a = ft.ang ?? Math.atan2(feet[i][2].y - ft.y, feet[i][2].x - ft.x);
      samples[i].push({ t: sim.stageTime, h: soleY(ft, a, -SHOE_L * 0.16), k: soleY(ft, a, SHOE_L * 0.92) });
    });"""),
("""        out.heightOff = Math.max(out.heightOff, Math.abs(ft.y - ANKLE_Y));
""", ""),
("""    out.takeoff = (sim.takeoffIsNear ? j.ankleN : j.ankleF).y;
  }
  return out;""",
 """    out.takeoff = (sim.takeoffIsNear ? j.ankleN : j.ankleF).y;
  }
  // PASS W.70: one sample per drawn stance; the contact and the toe-off are the
  // first and last frames of each run, so a hover or a sink shows by name.
  for (const foot of samples) {
    const runs: { t: number; h: number; k: number }[][] = [];
    let cur: { t: number; h: number; k: number }[] = [];
    let lastT = -1;
    for (const r of foot) {
      if (lastT >= 0 && r.t - lastT > 0.02) {
        if (cur.length >= 3) runs.push(cur);
        cur = [];
      }
      cur.push(r);
      lastT = r.t;
    }
    if (cur.length >= 3) runs.push(cur);
    for (const r of runs) {
      out.strikeTouch = Math.min(out.strikeTouch, Math.min(r[0].h, r[0].k));
      out.strikeHeel = Math.min(out.strikeHeel, r[0].h);
      out.offToe = Math.max(out.offToe, r[r.length - 1].k);
      for (const q of r) out.soleMin = Math.min(out.soleMin, q.h, q.k);
    }
  }
  return out;"""),
("""      `ankle off ${(r.heightOff * 100).toFixed(1)} cm  swing toe min ${r.minSwing.toFixed(2)} m  ` +""",
 """      `contact heel ${(r.strikeHeel * 100).toFixed(1)} cm toe ${(r.strikeTouch * 100).toFixed(1)} cm  ` +
      `toe-off ${(r.offToe * 100).toFixed(1)} cm  lowest sole ${(r.soleMin * 100).toFixed(1)} cm  swing toe min ${r.minSwing.toFixed(2)} m  ` +"""),
("""  if (r.heightOff > 0.012) problems.push(`plantQ ${q}: stance ankle ${(r.heightOff * 100).toFixed(1)} cm off the track height`);""",
 """  // PASS W.70: the stance fact is the DRAWN SHOE's contact, not the ankle's
  // height. The old 14.4 cm row compared the ankle to a constant 0.045 while
  // the foot rolls ball to toe; the drawn sole is what the viewer sees.
  if (r.strikeTouch > 0.01)
    problems.push(`plantQ ${q}: stance foot hovers ${(r.strikeTouch * 100).toFixed(1)} cm at contact (want the sole within 1 cm of the track)`);
  if (r.offToe > 0.01)
    problems.push(`plantQ ${q}: stance foot hovers ${(r.offToe * 100).toFixed(1)} cm at the toe-off (want the toe's sole within 1 cm)`);
  if (r.soleMin < -0.01)
    problems.push(`plantQ ${q}: stance sole sinks ${(-r.soleMin * 100).toFixed(1)} cm into the track (want >= -1 cm)`);"""),
])

patch('package.json', [
('    "runcheck": "tsx tools/runcheck.ts",\n', '    "runcheck": "tsx tools/runcheck.ts",\n    "legcheck": "tsx tools/legcheck.ts",\n'),
('npm run -s runcheck && npm run -s seamcheck', 'npm run -s runcheck && npm run -s legcheck && npm run -s seamcheck'),
])
