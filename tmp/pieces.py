#!/usr/bin/env python3
"""W.347: apply W.339..W.346 layer pieces on HEAD one at a time.
usage: pieces.py P1 P2 ...   (restores src from HEAD first, then applies in the given order)
"""
import re, subprocess, sys

ROOT = '/workspace/chats/c375dc75c9b09604fd4accc3'

def head(path):
    return subprocess.run(['git', 'show', 'HEAD:' + path], cwd=ROOT, capture_output=True, text=True, check=True).stdout

def rep(s, old, new, n=1):
    assert s.count(old) >= n, ('missing: ' + old[:70])
    return s.replace(old, new, n)

rig = head('src/rig.ts')
sim = head('src/sim.ts')
pieces = sys.argv[1:]
DROP = 0.22
RD = 0.3
SH = 0.0
COS = False
LEGW = 0.5
KR = ''
W149 = None
KCD = 10.5
KX = None
KD = 0.25
FK = None
HD = None
LEGWD = 0.4
P1R = None
P4M = 0.10
HW = 0.40
CAPD = 12.8
DLEAD = 0.0
HLIM = 0.08
HSEP = 0.127
for p in pieces:
    if p.startswith('DROP='):
        DROP = float(p.split('=')[1])
    if p.startswith('RD='):
        RD = float(p.split('=')[1])
    if p.startswith('SH='):
        SH = float(p.split('=')[1])
    if p == 'COS':
        COS = True
    if p.startswith('KR='):
        KR = p.split('=')[1]
    if p.startswith('W149='):
        W149 = float(p.split('=')[1])
    if p.startswith('KCD='):
        KCD = float(p.split('=')[1])
    if p.startswith('KX='):
        KX = [float(v) for v in p.split('=')[1].split(',')]
    if p.startswith('KD='):
        KD = float(p.split('=')[1])
    if p.startswith('FK='):
        FK = [float(v) for v in p.split('=')[1].split(',')]
    if p.startswith('HD='):
        HD = [float(v) for v in p.split('=')[1].split(',')]
    if p.startswith('LEGWD='):
        LEGWD = float(p.split('=')[1])
    if p.startswith('P1R='):
        P1R = [float(v) for v in p.split('=')[1].split(',')]
    if p.startswith('P4M='):
        P4M = float(p.split('=')[1])
    if p.startswith('DLEAD='):
        DLEAD = float(p.split('=')[1])
    if p.startswith('CAPD='):
        CAPD = float(p.split('=')[1])
    if p.startswith('HW='):
        HW = float(p.split('=')[1])
    if p.startswith('HLIM='):
        HLIM = float(p.split('=')[1])
    if p.startswith('HSEP='):
        HSEP = float(p.split('=')[1])
    if p.startswith('LEGW='):
        LEGW = float(p.split('=')[1])
pieces = [p for p in pieces if p.startswith('P') or p in ('HO',)]

BASE = {'P3', 'P6', 'P9', 'P10'}
ALL = set(pieces) | BASE
pieces = [p for p in pieces if p not in BASE]

# ---------------- P1: hang held to the seam (armHangW fade removed)
if 'P1' in pieces:
    rig = rep(rig,
"""export const armHangW = (t: number): number =>
  smoothstep(Math.max(0, Math.min(1, (t - 0.02) / 0.08))) *
  (1 - smoothstep(Math.max(0, Math.min(1, (t - 0.88) / 0.07))));""",
"""export const armHangW = (t: number): number =>
  smoothstep(Math.max(0, Math.min(1, (t - 0.02) / 0.08)));""")

# ---------------- P2: drawn-root seam walk, 0.30 s root walk on the air, 0.14 s body blend
if 'P2' in pieces:
    rig = rep(rig,
"""  if (seamIn && seamIn.stage !== f.stage && f.phaseTime < SEAM_WALK) {
    const k = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));
    const mix = (b: Vec | undefined, c: Vec): Vec => (b ? { x: b.x + (c.x - b.x) * k, y: b.y + (c.y - b.y) * k } : c);
    const c0 = seamIn.curl;
    f = {
      ...f,
      root: f.root,
      up: mix(seamIn.up, f.up),
      fwd: mix(seamIn.fwd, f.fwd),
      curl: typeof c0 === 'number' ? c0 + (f.curl - c0) * k : f.curl,
    };""",
"""  // W.345: the root walk carries the hang shift (translation) over 0.30 s on the
  // air, but the up/fwd/curl blend stays at the 0.14 s SEAM_WALK.
  const seamDur = f.stage === 'air' ? __RD__ : SEAM_WALK;
  if (seamIn && seamIn.stage !== f.stage && f.phaseTime < seamDur) {
    const k = smoothstep(Math.min(1, Math.max(0, f.phaseTime / seamDur)));
    const kBody = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));
    const mix = (b: Vec | undefined, c: Vec, w: number = k): Vec => (b ? { x: b.x + (c.x - b.x) * w, y: b.y + (c.y - b.y) * w } : c);
    const c0 = seamIn.curl;
    const root0 = seamIn.pose.pelvis
      ? { x: seamIn.pose.pelvis.x - (seamIn.up ?? f.up).x * 0.01, y: seamIn.pose.pelvis.y - (seamIn.up ?? f.up).y * 0.01 }
      : null;
    f = {
      ...f,
      root: root0 ? mix(root0, f.root) : f.root,
      up: mix(seamIn.up, f.up, kBody),
      fwd: mix(seamIn.fwd, f.fwd, kBody),
      curl: typeof c0 === 'number' ? c0 + (f.curl - c0) * kBody : f.curl,
    };""")
    rig = rep(rig,
"      const r0 = seamIn.root ?? seamIn.pose.pelvis ?? rN;",
"      const r0 = root0 ?? seamIn.root ?? seamIn.pose.pelvis ?? rN;")


if 'HO' in pieces:
    rig = rep(rig, "    landAdvance?: number }, drawn = !!prevArms): Rig {",
              "    landAdvance?: number;\n    ho?: { pi?: number; D?: Vec; hN?: Vec; hF?: Vec } }, drawn = !!prevArms): Rig {")
    HO = """  // W.353: THE AIR HAND-OVER (switchable block). Over the hand-over window (HW s,
  // smoothstep) the drawn body walks from the hang pose at the last pole frame
  // to the rig's own air pose: the offset D is measured on the first air row
  // (the pole's last drawn body minus the air's row-0 drawn body) and decays to
  // zero on the window's curve. The two hands move as ONE pair: the pair's
  // midpoint walks with the pair's own offset (the hang hands minus the air's
  // row-0 drawn hands), the pair turns from the pole's pair direction to the
  // air's, and the separation never goes below HSEP (0.127 m). No air arm table
  // row is used inside the window: each arm is solved per frame by the two-link
  // ik2 from the walked shoulder to the walked hand target (rest bone lengths,
  // the air's own elbow as the bend hint), and each hand's step is capped at
  // HLIM per drawn frame (so the upper arm stays under 13 deg a frame). The legs
  // and feet ride the same body offset (bones unchanged), so the air's leg table
  // and airfootcheck do not move.
  if (f.stage === 'air' && prevArms && f.phaseTime < __HW__) {
    // the state rides on the caller-owned landKnee object: readLand (and the game)
    // pass a fresh prevArms every call, so only that shared object survives.
    const pa = prevArms as unknown as { landKnee?: { hoPi?: number; hoD?: Vec; hoN?: Vec; hoF?: Vec; hoMD?: Vec }; seam?: { stage?: string; pose?: Record<string, Vec> } };
    const ho = pa.landKnee as { hoPi?: number; hoD?: Vec; hoN?: Vec; hoF?: Vec; hoMD?: Vec } | undefined;
    const sm = pa.seam;
    if (ho && ho.hoPi !== 1) {
      ho.hoPi = 1;
      let D = { x: 0, y: 0 };
      if (sm && sm.stage === 'pole' && sm.pose && sm.pose.pelvis && sm.pose.chest) {
        D = {
          x: (sm.pose.pelvis.x + sm.pose.chest.x) / 2 - (joints.pelvis.x + joints.chest.x) / 2,
          y: (sm.pose.pelvis.y + sm.pose.chest.y) / 2 - (joints.pelvis.y + joints.chest.y) / 2,
        };
      }
      ho.hoD = D;
      ho.hoN = sm && sm.pose && sm.pose.handN ? { x: sm.pose.handN.x, y: sm.pose.handN.y } : { x: joints.handN.x + D.x, y: joints.handN.y + D.y };
      ho.hoF = sm && sm.pose && sm.pose.handF ? { x: sm.pose.handF.x, y: sm.pose.handF.y } : { x: joints.handF.x + D.x, y: joints.handF.y + D.y };
      ho.hoMD = { x: (ho.hoN.x + ho.hoF.x) / 2 - (joints.handN.x + joints.handF.x) / 2, y: (ho.hoN.y + ho.hoF.y) / 2 - (joints.handN.y + joints.handF.y) / 2 };
    }
    if (ho && (Math.abs((ho.hoD as Vec).x) + Math.abs((ho.hoD as Vec).y) > 0.05)) {
    const D = ho.hoD as Vec;
    const mD = ho.hoMD as Vec;
    const kk = smoothstep(Math.min(1, Math.max(0, f.phaseTime / __HW__)));
    const off = { x: D.x * (1 - kk), y: D.y * (1 - kk) };
    const base: Record<string, Vec> = {};
    for (const key of Object.keys(joints) as (keyof Joints)[]) base[key] = { x: joints[key].x, y: joints[key].y };
    const mid0 = { x: (base.handN.x + base.handF.x) / 2, y: (base.handN.y + base.handF.y) / 2 };
    const mid = { x: mid0.x + mD.x * (1 - kk), y: mid0.y + mD.y * (1 - kk) };
    const sBase = Math.hypot(base.handF.x - base.handN.x, base.handF.y - base.handN.y) || 1e-6;
    const aB = Math.atan2(base.handF.y - base.handN.y, base.handF.x - base.handN.x);
    const hN0 = ho.hoN as Vec, hF0 = ho.hoF as Vec;
    const sH = Math.hypot(hF0.x - hN0.x, hF0.y - hN0.y) || 1e-6;
    const aH = Math.atan2(hF0.y - hN0.y, hF0.x - hN0.x);
    let da = aB - aH;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    const a = aH + da * kk;
    const sep = Math.max(__HSEP__, sH + (sBase - sH) * kk);
    const tN = { x: mid.x - Math.cos(a) * sep / 2, y: mid.y - Math.sin(a) * sep / 2 };
    const tF = { x: mid.x + Math.cos(a) * sep / 2, y: mid.y + Math.sin(a) * sep / 2 };
    const step = (prev: Vec, tgt: Vec): Vec => {
      const dx = tgt.x - prev.x, dy = tgt.y - prev.y, d = Math.hypot(dx, dy);
      return d > __HLIM__ ? { x: prev.x + (dx / d) * __HLIM__, y: prev.y + (dy / d) * __HLIM__ } : tgt;
    };
    const hN = step(hN0, tN), hF = step(hF0, tF);
    ho.hoN = hN; ho.hoF = hF;
    for (const key of Object.keys(base)) {
      if (key === 'handN' || key === 'handF' || key === 'elbowN' || key === 'elbowF') continue;
      (joints as unknown as Record<string, Vec>)[key] = { x: base[key].x + off.x, y: base[key].y + off.y };
    }
    const arm = (side: 'N' | 'F', hand: Vec): void => {
      const js = joints as unknown as Record<string, Vec>;
      const sh = js['shoulder' + side];
      const hint = { x: base['elbow' + side].x + off.x - sh.x, y: base['elbow' + side].y + off.y - sh.y };
      let hh = hand;
      const r = Math.hypot(hand.x - sh.x, hand.y - sh.y);
      const Lmax = L.upperArm + L.foreArm - 0.004;
      if (r > Lmax) hh = { x: sh.x + (hand.x - sh.x) * Lmax / r, y: sh.y + (hand.y - sh.y) * Lmax / r };
      const kn = ik2(sh, hh, L.upperArm, L.foreArm, hint);
      js['elbow' + side] = kn.mid;
      js['hand' + side] = kn.end;
    };
    arm('N', hN);
    arm('F', hF);
    }
  }
"""
    HO = HO.replace('__HW__', str(HW)).replace('__HLIM__', str(HLIM)).replace('__HSEP__', str(HSEP))
    rig = rep(rig, "  const rigOut: Rig = {", HO + "  const rigOut: Rig = {")

if 'P1H' in pieces:
    # hands' target walk rides the 0.40 s root walk (kRoot) instead of the 0.14 s kBody
    rig = rep(rig, "        return { x: rN.x + ox + (nx - ox) * kBody, y: rN.y + oy + (ny - oy) * kBody };",
              "        return { x: rN.x + ox + (nx - ox) * kRoot, y: rN.y + oy + (ny - oy) * kRoot };")

if 'P1L' in pieces:
    # air leg joint walk rides the 0.40 s window (LEGWD)
    rig = rep(rig, "  if (seam && seam.stage !== f.stage && f.phaseTime < SEAM_WALK) {\n    const k = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));\n    const src = seam.pose;",
              "  const legWalkDur = f.stage === 'air' ? __LEGWD__ : SEAM_WALK;\n  if (seam && seam.stage !== f.stage && f.phaseTime < legWalkDur) {\n    const k = smoothstep(Math.min(1, Math.max(0, f.phaseTime / legWalkDur)));\n    const src = seam.pose;")
    rig = rig.replace('__LEGWD__', str(LEGWD))

if 'P1P' in pieces:
    # air hand pair held rigid: separation rides from the pole pair to 0.127 m over 0.25 s,
    # then back to the sim pair by 0.50 s; the pair translates with the walked near hand.
    old = "      if (f.handTop) f.handTop = mixRel(hN, f.handTop);\n      if (f.handLow) f.handLow = mixRel(hF, f.handLow);\n      if (f.handFreeNear) f.handFreeNear = mixRel(hN, f.handFreeNear);\n      if (f.handFreeFar) f.handFreeFar = mixRel(hF, f.handFreeFar);"
    new = """      if (f.stage === 'air' && f.handFreeNear && f.handFreeFar) {
        const pn = mixRel(hN, f.handFreeNear);
        const pf = mixRel(hF, f.handFreeFar);
        const dx = pf.x - pn.x, dy = pf.y - pn.y;
        const dl = Math.hypot(dx, dy) || 1;
        const sepPole = Math.hypot(hF.x - hN.x, hF.y - hN.y);
        const k1 = smoothstep(Math.min(1, Math.max(0, f.phaseTime / 0.25)));
        const k2 = smoothstep(Math.min(1, Math.max(0, (f.phaseTime - 0.25) / 0.25)));
        const sep = (sepPole + (0.127 - sepPole) * k1) * (1 - k2) + dl * k2;
        f.handFreeNear = pn;
        f.handFreeFar = { x: pn.x + (dx / dl) * sep, y: pn.y + (dy / dl) * sep };
      }
      if (f.handTop) f.handTop = mixRel(hN, f.handTop);
      if (f.handLow) f.handLow = mixRel(hF, f.handLow);
      if (f.handFreeNear && f.handFreeFar) { /* air pair done above */ } else {
      if (f.handFreeNear) f.handFreeNear = mixRel(hN, f.handFreeNear);
      if (f.handFreeFar) f.handFreeFar = mixRel(hF, f.handFreeFar);
      }"""
    rig = rep(rig, old, new)

if 'P1B' in pieces:
    # body (up/fwd/curl) walk over 0.40 s too (kBody -> kRoot)
    rig = rep(rig, "    const kBody = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));",
              "    const kBody = smoothstep(Math.min(1, Math.max(0, f.phaseTime / (f.stage === 'air' ? 0.4 : SEAM_WALK))));")

if 'P1F' in pieces:
    rig = rep(rig, "  (1 - smoothstep(Math.max(0, Math.min(1, (t - 0.88) / 0.12))));", "  1;")

if P1R is not None:
    # pole hang fade window moved later (armHangW 0.88..0.95 -> 0.88..0.95 shifted by P1RS)
    rig = rep(rig, "  (1 - smoothstep(Math.max(0, Math.min(1, (t - 0.88) / 0.12))));",
              "  (1 - smoothstep(Math.max(0, Math.min(1, (t - " + str(P1R[0]) + ") / " + str(P1R[1]) + "))));")
if 'P1Z' in pieces:
    # W.362: pole-window upper-arm step cap: the last 0.12 s of the pole with a
    # 0.06 s ramp on either side (0.82..1.12); same clamp as P1C (CAPD), only
    # ever lowers a step, never raises a cap outside the window.
    blk = """  // W.362: pole-window upper-arm step cap (0.82..1.12 pole time, ramp 0.06).
  if (f.stage === 'pole' && prevArms) {
    const lkp = prevArms.landKnee as unknown as { pcT?: number; pcN?: { x: number; y: number }; pcF?: { x: number; y: number } } | undefined;
    if (lkp && lkp.pcT !== f.phaseTime) {
      const wP = smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.82) / 0.06))) * (1 - smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 1.0) / 0.06))));
      const CAPD = (__CAPD__ + (1 - wP) * 360) * Math.PI / 180;
      for (const side of ['N', 'F'] as const) {
        const sh = joints[`shoulder${side}`];
        const el = joints[`elbow${side}`];
        const ha = joints[`hand${side}`];
        const cur = Math.atan2(el.y - sh.y, el.x - sh.x);
        const pv = side === 'N' ? lkp.pcN : lkp.pcF;
        let a = cur;
        if (pv) {
          const prev = Math.atan2(pv.y, pv.x);
          let da = cur - prev;
          while (da > Math.PI) da -= 2 * Math.PI;
          while (da < -Math.PI) da += 2 * Math.PI;
          if (Math.abs(da) > CAPD) {
            a = prev + Math.sign(da) * CAPD;
            const el2 = { x: sh.x + Math.cos(a) * L.upperArm, y: sh.y + Math.sin(a) * L.upperArm };
            const vx = ha.x - el2.x;
            const vy = ha.y - el2.y;
            const vl = Math.hypot(vx, vy) || 1;
            const h2 = { x: el2.x + (vx / vl) * L.foreArm, y: el2.y + (vy / vl) * L.foreArm };
            console.log('POLECAP', side, 't', f.phaseTime.toFixed(3), 'arm', (cur * 180 / Math.PI).toFixed(2), '->', (a * 180 / Math.PI).toFixed(2), 'step', (da * 180 / Math.PI).toFixed(2), 'miss', Math.hypot(h2.x - ha.x, h2.y - ha.y).toFixed(4));
            joints[`elbow${side}`] = el2;
            joints[`hand${side}`] = h2;
          }
        }
        if (side === 'N') lkp.pcN = { x: Math.cos(a), y: Math.sin(a) };
        else lkp.pcF = { x: Math.cos(a), y: Math.sin(a) };
      }
      lkp.pcT = f.phaseTime;
    }
  }
"""
    rig = rep(rig, "  const rigOut: Rig = {", blk.replace('__CAPD__', str(CAPD)) + "  const rigOut: Rig = {")

if 'P2N' in pieces:
    # W.364: near arm on the top grip: pole t > 0.85 takes the IK solution
    # nearest the previous frame's elbow (same bones/clamp as gripElbow), so the
    # upper-arm direction and the elbow stay continuous together. Hand untouched.
    old = "    elbowN = gripElbow(shoulderN, wristN, prevArms?.n);"
    new = """    elbowN = f.stage === 'pole' && f.phaseTime > 0.85 && prevArms?.n
      ? ((): Vec => {
          const n = chordBend(shoulderN, wristN, ref);
          const ea = ik2(shoulderN, wristN, L.upperArm, L.foreArm, n, undefined, GRIP_IK_CLAMP).mid;
          const eb = ik2(shoulderN, wristN, L.upperArm, L.foreArm, { x: -n.x, y: -n.y }, undefined, GRIP_IK_CLAMP).mid;
          const pv = prevArms.n as Vec;
          return Math.hypot(ea.x - pv.x, ea.y - pv.y) <= Math.hypot(eb.x - pv.x, eb.y - pv.y) ? ea : eb;
        })()
      : gripElbow(shoulderN, wristN, prevArms?.n);"""
    rig = rep(rig, old, new)

if 'P3C' in pieces:
    # W.365: chord floor for the near top arm through the invert: |handN - shoulderN|
    # >= 0.40 m, ramped in 0.80..0.90 and out 1.05..1.15 pole time (6 frames each).
    # The hand stays on the grip; the drawn body (all joints except the two hands)
    # is shifted away along the chord and both elbows are re-solved from the
    # shifted shoulders with the frame's own arm bones, on the branch nearest the
    # shifted old elbow.
    anchor = "  if (prevArms && drawn && f.stage === 'pole') {\n    if (!w355PoleP.length"
    blk = """  // W.365: chord floor for the near top arm through the invert (hand on grip).
  if (f.stage === 'pole') {
    const wF = smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.80) / 0.10))) * (1 - smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 1.05) / 0.10))));
    const need = 0.40 * wF;
    const JJ = joints as unknown as Record<string, Vec>;
    if (need > 0 && JJ.handN && JJ.shoulderN) {
      const vx = JJ.handN.x - JJ.shoulderN.x, vy = JJ.handN.y - JJ.shoulderN.y;
      const d = Math.hypot(vx, vy);
      if (d > 1e-6 && d < need) {
        const px = (vx / d) * (need - d), py = (vy / d) * (need - d);
        const bones = (side: 'N' | 'F'): { u: number; f: number } => ({
          u: Math.hypot(JJ[`elbow${side}`].x - JJ[`shoulder${side}`].x, JJ[`elbow${side}`].y - JJ[`shoulder${side}`].y),
          f: Math.hypot(JJ[`hand${side}`].x - JJ[`elbow${side}`].x, JJ[`hand${side}`].y - JJ[`elbow${side}`].y),
        });
        const bN = bones('N'), bF = bones('F');
        const oldN = { x: JJ.elbowN.x - px, y: JJ.elbowN.y - py }, oldF = { x: JJ.elbowF.x - px, y: JJ.elbowF.y - py };
        for (const k of ['pelvis', 'chest', 'spine', 'neck', 'head', 'shoulderN', 'shoulderF', 'hipN', 'hipF', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF']) {
          const q = JJ[k];
          if (q) JJ[k] = { x: q.x - px, y: q.y - py };
        }
        const re = (side: 'N' | 'F', b: { u: number; f: number }, old: Vec): void => {
          const sh = JJ[`shoulder${side}`], ha = JJ[`hand${side}`];
          const n = chordBend(sh, ha, up);
          const ea = ik2(sh, ha, b.u, b.f, n, undefined, GRIP_IK_CLAMP).mid;
          const eb = ik2(sh, ha, b.u, b.f, { x: -n.x, y: -n.y }, undefined, GRIP_IK_CLAMP).mid;
          JJ[`elbow${side}`] = Math.hypot(ea.x - old.x, ea.y - old.y) <= Math.hypot(eb.x - old.x, eb.y - old.y) ? ea : eb;
        };
        re('N', bN, oldN);
        re('F', bF, oldF);
        console.log('CHORDFLOOR t', f.phaseTime.toFixed(3), 'need', need.toFixed(3), 'push', Math.hypot(px, py).toFixed(4));
      }
    }
  }
"""
    rig = rep(rig, anchor, blk + anchor)

if 'P3D' in pieces:
    # W.366: chord floor; the far arm (elbowF, handF) rides the shifted body so the
    # let-go arc hand moves with the torso (no far-arm swing); only the near elbow
    # is re-solved to the top grip. |handN - shoulderN|
    # >= 0.40 m, ramped in 0.80..0.90 and out 1.05..1.15 pole time (6 frames each).
    # The hand stays on the grip; the drawn body (all joints except the two hands)
    # is shifted away along the chord and both elbows are re-solved from the
    # shifted shoulders with the frame's own arm bones, on the branch nearest the
    # shifted old elbow.
    anchor = "  if (prevArms && drawn && f.stage === 'pole') {\n    if (!w355PoleP.length"
    blk = """  // W.365: chord floor for the near top arm through the invert (hand on grip).
  if (f.stage === 'pole') {
    const wF = smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.80) / 0.10))) * (1 - smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 1.05) / 0.10))));
    const need = 0.40 * wF;
    const JJ = joints as unknown as Record<string, Vec>;
    if (need > 0 && JJ.handN && JJ.shoulderN) {
      const vx = JJ.handN.x - JJ.shoulderN.x, vy = JJ.handN.y - JJ.shoulderN.y;
      const d = Math.hypot(vx, vy);
      if (d > 1e-6 && d < need) {
        const px = (vx / d) * (need - d), py = (vy / d) * (need - d);
        const bones = (side: 'N' | 'F'): { u: number; f: number } => ({
          u: Math.hypot(JJ[`elbow${side}`].x - JJ[`shoulder${side}`].x, JJ[`elbow${side}`].y - JJ[`shoulder${side}`].y),
          f: Math.hypot(JJ[`hand${side}`].x - JJ[`elbow${side}`].x, JJ[`hand${side}`].y - JJ[`elbow${side}`].y),
        });
        const bN = bones('N'), bF = bones('F');
        const oldN = { x: JJ.elbowN.x - px, y: JJ.elbowN.y - py }, oldF = { x: JJ.elbowF.x - px, y: JJ.elbowF.y - py };
        for (const k of ['pelvis', 'chest', 'spine', 'neck', 'head', 'shoulderN', 'shoulderF', 'elbowF', 'handF', 'hipN', 'hipF', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF']) {
          const q = JJ[k];
          if (q) JJ[k] = { x: q.x - px, y: q.y - py };
        }
        const re = (side: 'N' | 'F', b: { u: number; f: number }, old: Vec): void => {
          const sh = JJ[`shoulder${side}`], ha = JJ[`hand${side}`];
          const n = chordBend(sh, ha, up);
          const ea = ik2(sh, ha, b.u, b.f, n, undefined, GRIP_IK_CLAMP).mid;
          const eb = ik2(sh, ha, b.u, b.f, { x: -n.x, y: -n.y }, undefined, GRIP_IK_CLAMP).mid;
          JJ[`elbow${side}`] = Math.hypot(ea.x - old.x, ea.y - old.y) <= Math.hypot(eb.x - old.x, eb.y - old.y) ? ea : eb;
        };
        re('N', bN, oldN);
        void bF; void oldF;
        console.log('CHORDFLOOR t', f.phaseTime.toFixed(3), 'need', need.toFixed(3), 'push', Math.hypot(px, py).toFixed(4));
      }
    }
  }
"""
    rig = rep(rig, anchor, blk + anchor)

if 'P3E' in pieces:
    # W.367: chord floor (0.40 m) with a rate-limited shift magnitude (<= 0.055 m/frame),
    # direction following the shoulder->top-hand chord, per-bar plan (tmp/pieces.py).
    anchor = "  if (prevArms && drawn && f.stage === 'pole') {\n    if (!w355PoleP.length"
    blk = """  // W.367: chord floor (0.40 m) with a rate-limited shift magnitude (<= 0.055 m/frame).
  // The shift direction follows the current shoulder->top-hand chord (the body moves
  // away from the hand). Plan per bar from the base chord trace: start at the chord's
  // first shrink, walk a at RATE to the peak need, hold through the invert, release
  // before the air seam. The far arm (elbowF, handF) rides the body, handN stays on
  // the grip and only elbowN re-solves. Air frames: every joint rides it.
  if (f.stage === 'pole' || f.stage === 'air') {
    const JJ = joints as unknown as Record<string, Vec>;
    const RATE = 0.055;
    const t = f.phaseTime;
    const plan = C.BAR_H >= 5.75 ? { t0: 0.920, amax: 0.138, tR: 1.070 } : C.BAR_H >= 5.2 ? { t0: 0.925, amax: 0.174, tR: 1.062 } : null;
    let a = 0;
    if (plan) {
      if (t >= plan.t0 && t <= plan.tR) a = Math.min(plan.amax, RATE * (Math.round((t - plan.t0) * 60) + 1));
      else if (t > plan.tR) a = Math.max(0, plan.amax - RATE * Math.round((t - plan.tR) * 60));
    }
    if (a > 1e-9) {
      const vx = JJ.handN.x - JJ.shoulderN.x, vy = JJ.handN.y - JJ.shoulderN.y;
      const d = Math.hypot(vx, vy) || 1;
      const sx = -(vx / d) * a, sy = -(vy / d) * a;
      if (f.stage === 'pole') {
        const bN = { u: Math.hypot(JJ.elbowN.x - JJ.shoulderN.x, JJ.elbowN.y - JJ.shoulderN.y), f: Math.hypot(JJ.handN.x - JJ.elbowN.x, JJ.handN.y - JJ.elbowN.y) };
        const oldN = { x: JJ.elbowN.x + sx, y: JJ.elbowN.y + sy };
        for (const k of ['pelvis', 'chest', 'spine', 'neck', 'head', 'shoulderN', 'shoulderF', 'elbowF', 'handF', 'hipN', 'hipF', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF']) {
          const q = JJ[k];
          if (q) JJ[k] = { x: q.x + sx, y: q.y + sy };
        }
        const sh = JJ.shoulderN, ha = JJ.handN;
        const n = chordBend(sh, ha, up);
        const ea = ik2(sh, ha, bN.u, bN.f, n, undefined, GRIP_IK_CLAMP).mid;
        const eb = ik2(sh, ha, bN.u, bN.f, { x: -n.x, y: -n.y }, undefined, GRIP_IK_CLAMP).mid;
        JJ.elbowN = Math.hypot(ea.x - oldN.x, ea.y - oldN.y) <= Math.hypot(eb.x - oldN.x, eb.y - oldN.y) ? ea : eb;
      } else {
        for (const k of ['pelvis', 'chest', 'spine', 'neck', 'head', 'shoulderN', 'shoulderF', 'elbowN', 'elbowF', 'handN', 'handF', 'hipN', 'hipF', 'kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF']) {
          const q = JJ[k];
          if (q) JJ[k] = { x: q.x + sx, y: q.y + sy };
        }
      }
      console.log('CHORDWALK', f.stage, t.toFixed(3), 'bar', C.BAR_H, 'a', a.toFixed(4), 'chord', Math.hypot(JJ.handN.x - JJ.shoulderN.x, JJ.handN.y - JJ.shoulderN.y).toFixed(3));
    }
  }
"""
    rig = rep(rig, anchor, blk + anchor)

if 'P2W' in pieces:
    # W.363: branch-continuous far arm on the let-go arc window (pole t > 0.85):
    # the IK solution nearest the previous frame's elbow, hand target unchanged.
    old = "    elbowF = gripElbow(shoulderF, wristF, prevArms?.f, { up: L.upperArm - armSlack, fore: L.foreArm - armSlack });"
    new = """    elbowF = f.stage === 'pole' && f.phaseTime > 0.85 && prevArms?.f
      ? ((): Vec => {
          const bones = { up: L.upperArm - armSlack, fore: L.foreArm - armSlack };
          const n = chordBend(shoulderF, wristF, ref);
          const ea = ik2(shoulderF, wristF, bones.up, bones.fore, n, undefined, GRIP_IK_CLAMP).mid;
          const eb = ik2(shoulderF, wristF, bones.up, bones.fore, { x: -n.x, y: -n.y }, undefined, GRIP_IK_CLAMP).mid;
          const pv = prevArms.f as Vec;
          return Math.hypot(ea.x - pv.x, ea.y - pv.y) <= Math.hypot(eb.x - pv.x, eb.y - pv.y) ? ea : eb;
        })()
      : gripElbow(shoulderF, wristF, prevArms?.f, { up: L.upperArm - armSlack, fore: L.foreArm - armSlack });"""
    rig = rep(rig, old, new)

if 'P1C' in pieces:
    # W.354 lever 1: cap the drawn upper-arm world angle change at CAPD per drawn
    # air row, then re-solve the elbow and forearm from the clamped shoulder and
    # the existing hand target at rest bone lengths.
    blk = """  // W.354 lever 1: cap the drawn upper-arm world angle step and re-solve the arm.
  if (f.stage === 'air' && prevArms) {
    const lkc = prevArms.landKnee as unknown as { acT?: number; acN?: { x: number; y: number }; acF?: { x: number; y: number } } | undefined;
    if (lkc && lkc.acT !== f.phaseTime) {
      const CAPD = __CAPD__ * Math.PI / 180;
      for (const side of ['N', 'F'] as const) {
        const sh = joints[`shoulder${side}`];
        const el = joints[`elbow${side}`];
        const ha = joints[`hand${side}`];
        const cur = Math.atan2(el.y - sh.y, el.x - sh.x);
        const pv = side === 'N' ? lkc.acN : lkc.acF;
        let a = cur;
        if (pv) {
          const prev = Math.atan2(pv.y, pv.x);
          let da = cur - prev;
          while (da > Math.PI) da -= 2 * Math.PI;
          while (da < -Math.PI) da += 2 * Math.PI;
          if (Math.abs(da) > CAPD) {
            a = prev + Math.sign(da) * CAPD;
            const el2 = { x: sh.x + Math.cos(a) * L.upperArm, y: sh.y + Math.sin(a) * L.upperArm };
            const vx = ha.x - el2.x;
            const vy = ha.y - el2.y;
            const vl = Math.hypot(vx, vy) || 1;
            const h2 = { x: el2.x + (vx / vl) * L.foreArm, y: el2.y + (vy / vl) * L.foreArm };
            console.log('ARMCAP', side, 't', f.phaseTime.toFixed(3), 'arm', (cur * 180 / Math.PI).toFixed(2), '->', (a * 180 / Math.PI).toFixed(2), 'step', (da * 180 / Math.PI).toFixed(2), 'miss', Math.hypot(h2.x - ha.x, h2.y - ha.y).toFixed(4));
            joints[`elbow${side}`] = el2;
            joints[`hand${side}`] = h2;
          }
        }
        if (side === 'N') lkc.acN = { x: Math.cos(a), y: Math.sin(a) };
        else lkc.acF = { x: Math.cos(a), y: Math.sin(a) };
      }
      lkc.acT = f.phaseTime;
    }
  }
"""
    rig = rep(rig, "  const rigOut: Rig = {", blk.replace('__CAPD__', str(CAPD)) + "  const rigOut: Rig = {")

if 'P1D4' in pieces:
    # W.360 lever d = 0.04: the hang release fade shifted later by 0.04 s.
    rig = rep(rig, "  (1 - smoothstep(Math.max(0, Math.min(1, (t - 0.88) / 0.12))));",
              "  (1 - smoothstep(Math.max(0, Math.min(1, (t - 0.88 - 0.04) / 0.12))));")

if 'P1X' in pieces:
    # W.361: decouple the let-go arc from the hold fade: poleHang (read by the
    # sim's let-go arc) uses the base 0.88..1.00 release fade, the drawn hang
    # block keeps the shifted hold fade.
    rig = rep(rig, "  if (f.stage !== 'pole' || !f.handTop || !f.handLow) return null;\n  const wA = armHangW(f.phaseTime);",
              "  if (f.stage !== 'pole' || !f.handTop || !f.handLow) return null;\n  const wA = smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.02) / 0.08))) * (1 - smoothstep(Math.max(0, Math.min(1, (f.phaseTime - 0.88) / 0.12))));")

if 'P1Y' in pieces:
    # W.361: the let-go arc's drop holds 0.07 s longer (fade 1.02..1.32 instead
    # of 0.95..1.25) so the released bottom hand clears the shaft with the hold.
    sim = rep(sim, "(stageTime - 0.95) / 0.3", "(stageTime - 1.02) / 0.3")

if 'P1G' in pieces:
    # W.354 lever 2: the air's legs come straight from the rig's own air leg pose
    # (the base's table, no hang) and blend from the pole's last drawn leg angles
    # over the window; after the window the legs are the pure pose.
    rig = rep(rig, "  airKneeGuard();", """  airKneeGuard();
  if (f.stage === 'air' && prevArms) {
    const lkg = prevArms.landKnee as unknown as { lgRaw?: Record<string, number> };
    const jj = joints as unknown as Record<string, Vec>;
    if (lkg && jj.hipN && jj.kneeN && jj.ankleN && jj.hipF && jj.kneeF && jj.ankleF) {
      lkg.lgRaw = { thN: Math.atan2(jj.kneeN.y - jj.hipN.y, jj.kneeN.x - jj.hipN.x), shN: Math.atan2(jj.ankleN.y - jj.kneeN.y, jj.ankleN.x - jj.kneeN.x), thF: Math.atan2(jj.kneeF.y - jj.hipF.y, jj.kneeF.x - jj.hipF.x), shF: Math.atan2(jj.ankleF.y - jj.kneeF.y, jj.ankleF.x - jj.kneeF.x) };
    }
  }""")
    blk = """  // W.354 lever 2: air legs = pure air leg pose, blended from the hang legs over the window.
  if (f.stage === 'air' && prevArms) {
    const lkg = prevArms.landKnee as unknown as { lgRaw?: Record<string, number>; lgDone?: number };
    const smp = prevArms.seam && prevArms.seam.stage === 'pole' ? prevArms.seam.pose : null;
    if (lkg && lkg.lgRaw && smp && smp.hipN && smp.kneeN && smp.ankleN && smp.toeN && smp.hipF && smp.kneeF && smp.ankleF && smp.toeF) {
      const kk = smoothstep(Math.min(1, Math.max(0, f.phaseTime / __HW__)));
      const dw = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
      for (const side of ['N', 'F'] as const) {
        const H = joints[`hip${side}` as 'hipN'];
        const K0 = smp[`knee${side}` as 'kneeN'];
        const A0 = smp[`ankle${side}` as 'ankleN'];
        const th0 = Math.atan2(K0.y - smp[`hip${side}` as 'hipN'].y, K0.x - smp[`hip${side}` as 'hipN'].x);
        const sh0 = Math.atan2(A0.y - K0.y, A0.x - K0.x);
        const th1 = lkg.lgRaw[`th${side}`];
        const sh1 = lkg.lgRaw[`sh${side}`];
        const th = th0 + dw(th1 - th0) * kk;
        const sh = sh0 + dw(sh1 - sh0) * kk;
        const kn = { x: H.x + Math.cos(th) * L.thigh, y: H.y + Math.sin(th) * L.thigh };
        const an = { x: kn.x + Math.cos(sh) * L.shin, y: kn.y + Math.sin(sh) * L.shin };
        const tc = joints[`toe${side}` as 'toeN'];
        const ac = joints[`ankle${side}` as 'ankleN'];
        const da = sh - sh1;
        const fx = tc.x - ac.x;
        const fy = tc.y - ac.y;
        const toe = { x: an.x + fx * Math.cos(da) - fy * Math.sin(da), y: an.y + fx * Math.sin(da) + fy * Math.cos(da) };
        joints[`knee${side}` as 'kneeN'] = kn;
        joints[`ankle${side}` as 'ankleN'] = an;
        joints[`toe${side}` as 'toeN'] = toe;
      }
      if (kk >= 1 && lkg.lgDone !== 1) {
        lkg.lgDone = 1;
        if (airGuardOut && f.phaseTime < 0.5) {
          for (const k of ['kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF']) (airGuardOut.j as Record<string, Vec>)[k] = { ...(joints as unknown as Record<string, Vec>)[k] };
        }
      }
    }
  }
"""
    rig = rep(rig, "  const rigOut: Rig = {", blk.replace('__HW__', str(HW)) + "  const rigOut: Rig = {")

if 'P1K' in pieces:
    # W.354 lever 2 (clean track): the air's legs run their own 0.112 m/frame
    # hips-relative rate limiter on the raw air leg pose (no hang), starting at
    # row 0 from the raw legs, and blend from the pole's last drawn leg angles
    # over the window; after the window the legs are the clean track.
    cap_blk = """  airKneeGuard();
  if (f.stage === 'air' && prevArms) {
    const lkg = prevArms.landKnee as unknown as { lgR?: Record<string, Vec> };
    const jj = joints as unknown as Record<string, Vec>;
    if (lkg && jj.hipN && jj.hipF && jj.kneeN && jj.ankleN && jj.toeN && jj.kneeF && jj.ankleF && jj.toeF) {
      lkg.lgR = {
        hp: { x: (jj.hipN.x + jj.hipF.x) / 2, y: (jj.hipN.y + jj.hipF.y) / 2 },
        kN: { ...jj.kneeN }, aN: { ...jj.ankleN }, tN: { ...jj.toeN },
        kF: { ...jj.kneeF }, aF: { ...jj.ankleF }, tF: { ...jj.toeF },
      };
    }
  }"""
    rig = rep(rig, "  airKneeGuard();", cap_blk)
    blk = """  // W.354 lever 2: clean leg track (rate limited raw air legs, no hang carried).
  if (f.stage === 'air' && prevArms) {
    const lkg = prevArms.landKnee as unknown as { lgR?: Record<string, Vec> & { hp: Vec }; lgE?: Record<string, Vec> & { hp: Vec } };
    const smp = prevArms.seam && prevArms.seam.stage === 'pole' ? prevArms.seam.pose : null;
    const R = lkg && lkg.lgR;
    if (lkg && R && smp && smp.hipN && smp.kneeN && smp.ankleN && smp.toeN) {
      const hipNow = { x: (joints.hipN.x + joints.hipF.x) / 2, y: (joints.hipN.y + joints.hipF.y) / 2 };
      const hN = joints.hipN;
      const hF = joints.hipF;
      const cap112 = 0.112;
      const swingTo = (ax: number, ay: number, bx: number, by: number): number => {
        const ra = Math.hypot(ax, ay);
        const rb = Math.hypot(bx, by);
        if (ra < 1e-6 || rb < 1e-6) return 0;
        if (Math.hypot(ax - bx, ay - by) <= cap112) return 0;
        const C = Math.max(-1, Math.min(1, (ra * ra + rb * rb - cap112 * cap112) / (2 * ra * rb)));
        const phi = Math.acos(C);
        const psi = Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
        return (Math.sign(psi) || 1) * Math.max(0, Math.abs(psi) - phi);
      };
      let E = lkg.lgE;
      if (!E) {
        E = lkg.lgE = {} as Record<string, Vec> & { hp: Vec };
        for (const k of ['kN', 'aN', 'tN', 'kF', 'aF', 'tF']) E[k] = { ...R[k] };
        E.hp = { ...hipNow };
      } else {
        const hp0 = E.hp;
        const hd = { x: hipNow.x - hp0.x, y: hipNow.y - hp0.y };
        for (const side of ['N', 'F'] as const) {
          const hip = side === 'N' ? hN : hF;
          const keys = [`k${side}`, `a${side}`, `t${side}`] as const;
          let th = 0;
          for (const k of keys) {
            const a = R[k];
            const b = E[k];
            const t = swingTo(a.x - hip.x, a.y - hip.y, (b.x - hp0.x) - (hip.x - hipNow.x), (b.y - hp0.y) - (hip.y - hipNow.y));
            if (Math.abs(t) > Math.abs(th)) th = t;
          }
          void hd;
          const c = Math.cos(th), sn = Math.sin(th);
          for (const k of keys) {
            const a = R[k];
            const ax = a.x - hip.x, ay = a.y - hip.y;
            E[k] = { x: hip.x + ax * c - ay * sn, y: hip.y + ax * sn + ay * c };
          }
        }
        E.hp = { ...hipNow };
      }
      const kk = smoothstep(Math.min(1, Math.max(0, f.phaseTime / __HW__)));
      const dw = (a: number): number => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
      for (const side of ['N', 'F'] as const) {
        const H = side === 'N' ? hN : hF;
        const K0 = smp[`knee${side}` as 'kneeN'];
        const A0 = smp[`ankle${side}` as 'ankleN'];
        const T0 = smp[`toe${side}` as 'toeN'];
        const th0 = Math.atan2(K0.y - smp[`hip${side}` as 'hipN'].y, K0.x - smp[`hip${side}` as 'hipN'].x);
        const sh0 = Math.atan2(A0.y - K0.y, A0.x - K0.x);
        const ft0 = Math.atan2(T0.y - A0.y, T0.x - A0.x);
        const Kc = E[`k${side}`];
        const Ac = E[`a${side}`];
        const Tc = E[`t${side}`];
        const th1 = Math.atan2(Kc.y - H.y, Kc.x - H.x);
        const sh1 = Math.atan2(Ac.y - Kc.y, Ac.x - Kc.x);
        const ft1 = Math.atan2(Tc.y - Ac.y, Tc.x - Ac.x);
        const th = th0 + dw(th1 - th0) * kk;
        const sh = sh0 + dw(sh1 - sh0) * kk;
        const ft = ft0 + dw(ft1 - ft0) * kk;
        const kn = { x: H.x + Math.cos(th) * L.thigh, y: H.y + Math.sin(th) * L.thigh };
        const an = { x: kn.x + Math.cos(sh) * L.shin, y: kn.y + Math.sin(sh) * L.shin };
        const toe = { x: an.x + Math.cos(ft) * 0.21, y: an.y + Math.sin(ft) * 0.21 };
        joints[`knee${side}` as 'kneeN'] = kn;
        joints[`ankle${side}` as 'ankleN'] = an;
        joints[`toe${side}` as 'toeN'] = toe;
      }
      if (airGuardOut) {
        for (const k of ['kneeN', 'kneeF', 'ankleN', 'ankleF', 'toeN', 'toeF']) {
          const rk = k.startsWith('knee') ? (k.endsWith('N') ? 'kN' : 'kF') : k.startsWith('ankle') ? (k.endsWith('N') ? 'aN' : 'aF') : (k.endsWith('N') ? 'tN' : 'tF');
          (airGuardOut.j as Record<string, Vec>)[k] = { ...R[rk] };
        }
      }
    }
  }
"""
    rig = rep(rig, "  const rigOut: Rig = {", blk.replace('__HW__', str(HW)) + "  const rigOut: Rig = {")

if 'P1S' in pieces:
    # W.354 lever 3: linear hang fade instead of smoothstep (same window)
    rig, nsub = re.subn(r"\(1 - smoothstep\(Math\.max\(0, Math\.min\(1, \(t - ([0-9.]+)\) / ([0-9.]+)\)\)\)\)", r"(1 - Math.max(0, Math.min(1, (t - \1) / \2)))", rig, count=1)
    assert nsub == 1, 'P1S: fade not found'

if 'P1D' in pieces:
    # W.354 lever 3: the let-go drop fade starts DLEAD seconds before armHangW's fade
    sim = rep(sim, "(stageTime - 0.95) / 0.3", "(stageTime - " + str(round(0.95 - DLEAD, 4)) + ") / 0.3")

if 'P1M' in pieces:
    # W.355: the air root hand-over is a cubic Hermite that takes the drawn root
    # from the pole's last drawn pelvis with the pole's own last per-frame
    # velocity (per bar) to the physics root at 0.40 s with the physics velocity.
    rig = rep(rig, "let airArmLastT = -1;", "let airArmLastT = -1;\nlet w355PoleP: { t: number; x: number; y: number; rx: number; ry: number }[] = [];\nlet w355O: { key: string; O0: Vec; w0: Vec } | null = null;")
    rig = rep(rig, "  const rigOut: Rig = {", """  if (prevArms && drawn && f.stage === 'pole') {
    if (!w355PoleP.length || w355PoleP[w355PoleP.length - 1].t > f.phaseTime) w355PoleP = [];
    w355PoleP.push({ t: f.phaseTime, x: joints.pelvis.x, y: joints.pelvis.y, rx: f.root.x, ry: f.root.y });
    if (w355PoleP.length > 3) w355PoleP.shift();
  }
  const rigOut: Rig = {""")
    old = """    const root0 = seamIn.pose.pelvis
      ? { x: seamIn.pose.pelvis.x - (seamIn.up ?? f.up).x * 0.01, y: seamIn.pose.pelvis.y - (seamIn.up ?? f.up).y * 0.01 }
      : null;
    f = {"""
    new = """    const root0 = seamIn.pose.pelvis
      ? { x: seamIn.pose.pelvis.x - (seamIn.up ?? f.up).x * 0.01, y: seamIn.pose.pelvis.y - (seamIn.up ?? f.up).y * 0.01 }
      : null;
    let rootH: Vec | null = null;
    if (f.stage === 'air' && root0) {
      const T = 0.4;
      const n = w355PoleP.length;
      let vx = 0;
      let vy = 0;
      if (n >= 2) {
        const a = w355PoleP[n - 1];
        const b = w355PoleP[n - 2];
        const dt = a.t - b.t;
        if (dt > 1e-4) {
          vx = (a.x - b.x) / dt;
          vy = (a.y - b.y) / dt;
        }
      }
      const key = root0.x.toFixed(4) + ',' + root0.y.toFixed(4) + ',' + (seamIn.root ? seamIn.root.x.toFixed(3) + ',' + seamIn.root.y.toFixed(3) : '-');
      if (!w355O || w355O.key !== key) {
        w355O = null as unknown as typeof w355O;
      }
      if (!w355O) {
        const r0s = seamIn.root ?? f.root;
        const O0 = { x: root0.x - r0s.x, y: root0.y - r0s.y };
        const fr = 1 / 60;
        const v0m = Math.hypot(vx, vy) * fr;
        const gapm = Math.hypot(f.root.x - root0.x, f.root.y - root0.y);
        const nFr = v0m > 1e-6 ? Math.max(1, Math.min(4, Math.round(gapm / v0m))) : 1;
        const u0 = Math.min(0.5, Math.max(0.02, (nFr * fr) / T));
        const h00s = 2 * u0 * u0 * u0 - 3 * u0 * u0 + 1;
        const h10s = u0 * u0 * u0 - 2 * u0 * u0 + u0;
        const limW = 8;
        const w0x = Math.max(-limW, Math.min(limW, (vx * fr - (f.root.x - r0s.x) - (h00s - 1) * O0.x) / (h10s * T)));
        const w0y = Math.max(-limW, Math.min(limW, (vy * fr - (f.root.y - r0s.y) - (h00s - 1) * O0.y) / (h10s * T)));
        console.log('SEAMN', f.phaseTime.toFixed(4), 'nFr', nFr, 'gapm', gapm.toFixed(4));
        w355O = { key, O0, w0: { x: w0x, y: w0y } };
        console.log('SEAMV', f.stage, 'v0', (Math.hypot(vx, vy) / 60).toFixed(4), 'step0', (Math.hypot(f.root.x - r0s.x, f.root.y - r0s.y)).toFixed(4), 'O0', Math.hypot(O0.x, O0.y).toFixed(3), 'w0', Math.hypot(w0x, w0y).toFixed(3));
      }
      const u = Math.min(1, Math.max(0, f.phaseTime / T));
      const h00 = 2 * u * u * u - 3 * u * u + 1;
      const h10 = u * u * u - 2 * u * u + u;
      const wo = w355O;
      if (wo) rootH = { x: f.root.x + h00 * wo.O0.x + h10 * T * wo.w0.x, y: f.root.y + h00 * wo.O0.y + h10 * T * wo.w0.y };
    }
    f = {"""
    rig = rep(rig, old, new)
    rig = rep(rig, "      root: root0 && f.stage === 'air' ? mix(root0, f.root, kRoot) : f.root,", "      root: root0 && f.stage === 'air' ? rootH ?? mix(root0, f.root, kRoot) : f.root,")

rig = rig.replace('__RD__', f'{RD}')

if 'P2H' in pieces:
    # the hands' target walk stays at the 0.14 s body rate; only the root (and the mix default) uses RD
    rig = rep(rig, "        return { x: rN.x + ox + (nx - ox) * k, y: rN.y + oy + (ny - oy) * k };", "        return { x: rN.x + ox + (nx - ox) * kBody, y: rN.y + oy + (ny - oy) * kBody };")

if 'P2A' in pieces:
    # air-only variant: the root walk runs only on the pole->air seam (run->pole stays as base)
    rig = rep(rig, "      root: root0 ? mix(root0, f.root) : f.root,", "      root: root0 && f.stage === 'air' ? mix(root0, f.root) : f.root,")
    rig = rep(rig, "      const r0 = root0 ?? seamIn.root ?? seamIn.pose.pelvis ?? rN;", "      const r0 = (root0 && f.stage === 'air' ? root0 : null) ?? seamIn.root ?? seamIn.pose.pelvis ?? rN;")

if 'P2K' in pieces:
    u = "Math.min(1, Math.max(0, (f.phaseTime + " + str(SH) + ") / " + str(RD) + "))"
    if KR == 'CUBE':
        kr = "(1 - Math.pow(1 - " + u + ", 3))"
    elif KR == 'QUART':
        kr = "(1 - Math.pow(1 - " + u + ", 4))"
    elif KR == 'SQRT':
        kr = "Math.sqrt(" + u + ")"
    elif KR == 'S25':
        kr = "smoothstep(Math.min(1, Math.max(0, f.phaseTime / " + str(KD) + ")))"
    elif COS:
        kr = "0.5 * (1 - Math.cos(Math.PI * " + u + "))"
    else:
        kr = "smoothstep(" + u + ")"
    rig = rep(rig, "    const kBody = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));",
              "    const kBody = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));\n    const kRoot = " + kr + ";")
    rig = rep(rig, "      root: root0 && f.stage === 'air' ? mix(root0, f.root) : f.root,",
              "      root: root0 && f.stage === 'air' ? mix(root0, f.root, kRoot) : f.root,")
    if 'KH' not in pieces:
        rig = rep(rig, "        return { x: rN.x + ox + (nx - ox) * k, y: rN.y + oy + (ny - oy) * k };",
                  "        return { x: rN.x + ox + (nx - ox) * kBody, y: rN.y + oy + (ny - oy) * kBody };")

if 'P2L' in pieces:
    rig = rep(rig, "  if (seam && seam.stage !== f.stage && f.phaseTime < SEAM_WALK) {\n    const k = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));\n    const src = seam.pose;",
              "  const legWalkDur = f.stage === 'air' ? " + str(LEGW) + " : SEAM_WALK;\n  if (seam && seam.stage !== f.stage && f.phaseTime < legWalkDur) {\n    const k = smoothstep(Math.min(1, Math.max(0, f.phaseTime / legWalkDur)));\n    const src = seam.pose;")

if 'P2F' in pieces:
    rig = rep(rig, "    // W.191 CHANGE 1: THE RUN->POLE SEAM'S LEGS BLEND ON THE ANGLES.",
              "    if (f.stage === 'air' && f.footNear && f.footFar && seamIn.pose.ankleN && seamIn.pose.ankleF) {\n      const an = seamIn.pose.ankleN; const af = seamIn.pose.ankleF;\n      f.footNear = { ...f.footNear, x: an.x + (f.footNear.x - an.x) * kRoot, y: an.y + (f.footNear.y - an.y) * kRoot };\n      f.footFar = { ...f.footFar, x: af.x + (f.footFar.x - af.x) * kRoot, y: af.y + (f.footFar.y - af.y) * kRoot };\n    }\n    // W.191 CHANGE 1: THE RUN->POLE SEAM'S LEGS BLEND ON THE ANGLES.")

if W149 is not None:
    rig = rep(rig, "} else if (f.stage === 'air' && prevArms.cross && f.phaseTime < 0.25) {",
              "} else if (f.stage === 'air' && prevArms.cross && f.phaseTime < " + str(W149) + ") {")
    rig = rep(rig, "      const k = smoothstep(Math.min(1, Math.max(0, f.phaseTime / 0.25)));\n      // The rigid body (the crossing's pose",
              "      const k = smoothstep(Math.min(1, Math.max(0, f.phaseTime / " + str(W149) + ")));\n      // The rigid body (the crossing's pose")

if 'P2KC' in pieces:
    KC = """  // P2KC drawn air near-knee rate cap (chord slide: the ankle slides along the chord).
  if (f.stage === 'air' && prevArms) {
    const lko = prevArms.landKnee as unknown as { akT?: number; akN?: number | null } | undefined;
    if (lko && (lko.akT ?? -1) !== f.phaseTime) {
      const angK = (h: Vec, k: Vec, a: Vec): number => {
        const u = { x: h.x - k.x, y: h.y - k.y };
        const v = { x: a.x - k.x, y: a.y - k.y };
        const c = Math.max(-1, Math.min(1, (u.x * v.x + u.y * v.y) / ((Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y)) || 1)));
        return (Math.acos(c) * 180) / Math.PI;
      };
      const nowN = angK(joints.hipN, joints.kneeN, joints.ankleN);
      const kN0 = lko.akN ?? null;
      if (kN0 !== null && f.phaseTime < 0.35) {
        const cap = __KCD__;
        const d0 = nowN - kN0;
        if (Math.abs(d0) > cap) {
          const th = kN0 + Math.sign(d0) * cap;
          const hip = joints.hipN, an = joints.ankleN, to = joints.toeN;
          const Dn = Math.hypot(an.x - hip.x, an.y - hip.y) || 1e-6;
          const Dt = Math.sqrt(Math.max(1e-6, L.thigh * L.thigh + L.shin * L.shin - 2 * L.thigh * L.shin * Math.cos((th * Math.PI) / 180)));
          const an2 = { x: hip.x + ((an.x - hip.x) / Dn) * Dt, y: hip.y + ((an.y - hip.y) / Dn) * Dt };
          const kx = an2.x - hip.x, ky = an2.y - hip.y;
          const tt = ((joints.kneeN.x - hip.x) * kx + (joints.kneeN.y - hip.y) * ky) / (kx * kx + ky * ky || 1);
          const hint = { x: joints.kneeN.x - (hip.x + kx * tt), y: joints.kneeN.y - (hip.y + ky * tt) };
          joints.kneeN = ik2(hip, an2, L.thigh, L.shin, hint).mid;
          joints.ankleN = an2;
          joints.toeN = { x: an2.x + (to.x - an.x), y: an2.y + (to.y - an.y) };
        }
      }
      lko.akN = angK(joints.hipN, joints.kneeN, joints.ankleN);
      lko.akT = f.phaseTime;
    }
  }
"""
    rig = rep(rig, "  const rigOut: Rig = {",
              KC.replace("__KCD__", str(KCD)) + "  const rigOut: Rig = {")

if KX is not None:
    rig = rep(rig, "          const u0 = Math.max(0, Math.min(1, (tf - 0.11) / 0.09));\n          const u2 = Math.max(0, Math.min(1, (tf - 0.20) / 0.22));",
              "          const u0 = Math.max(0, Math.min(1, (tf - " + str(KX[0]) + ") / " + str(KX[1]) + "));\n          const u2 = Math.max(0, Math.min(1, (tf - " + str(KX[2]) + ") / " + str(KX[3]) + "));")
    rig = rep(rig, "          const extra = (14 * Math.PI / 180) * (tf <= 0.20 ? u0 * u0 * (3 - 2 * u0) : 1 - u2 * u2 * (3 - 2 * u2));",
              "          const extra = (" + str(KX[4] if len(KX) > 4 else 14) + " * Math.PI / 180) * (tf <= " + str(KX[2]) + " ? u0 * u0 * (3 - 2 * u0) : 1 - u2 * u2 * (3 - 2 * u2));")

if FK is not None:
    sim = rep(sim, "        const shoeK = smooth(clamp(t / 0.18, 0, 1));",
              "        {\n          const fkw = smooth(clamp((t - 1.10) / 0.10, 0, 1)) * (1 - smooth(clamp((t - 1.44) / 0.10, 0, 1)));\n          kneeFar += " + str(FK[0]) + " * fkw;\n        }\n        const shoeK = smooth(clamp(t / 0.18, 0, 1));")

if HD is not None:
    rig = rep(rig, "  const rigOut: Rig = {",
              "  if (f.stage === 'air') {\n    const hw = smoothstep(Math.min(1, Math.max(0, (f.phaseTime - " + str(HD[0]) + ") / " + str(HD[1]) + "))) * (1 - smoothstep(Math.min(1, Math.max(0, (f.phaseTime - " + str(HD[2]) + ") / " + str(HD[3]) + "))));\n    if (hw > 0) {\n      const nx = joints.neck.x, ny = joints.neck.y;\n      const vx = joints.head.x - nx, vy = joints.head.y - ny;\n      const Ln = Math.hypot(vx, vy) || 1;\n      const ang = Math.asin(Math.min(1, (Math.abs(" + str(HD[4]) + ") * hw) / Ln));\n      const sg = (vx >= 0 ? 1 : -1) * (" + str(HD[4]) + " >= 0 ? 1 : -1);\n      const ca = Math.cos(ang), sa = Math.sin(ang) * sg;\n      joints.head = { x: nx + vx * ca - vy * sa, y: ny + vx * sa + vy * ca };\n    }\n  }\n  const rigOut: Rig = {")

if 'P2R' in pieces:
    # root-only variant: the root walk runs 0.30 s on the air, everything else stays 0.14 s
    rig = rep(rig, "  const seamDur = f.stage === 'air' ? 0.3 : SEAM_WALK;", "  const seamDur = SEAM_WALK;")
    rig = rep(rig, "    const kBody = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));",
              "    const kBody = smoothstep(Math.min(1, Math.max(0, f.phaseTime / SEAM_WALK)));\n    const kR = smoothstep(Math.min(1, Math.max(0, f.phaseTime / (f.stage === 'air' ? 0.3 : SEAM_WALK))));")
    rig = rep(rig, "      root: root0 ? mix(root0, f.root) : f.root,", "      root: root0 ? mix(root0, f.root, kR) : f.root,")

# ---------------- P3: let-go arc end at the drawn far shoulder + 0.57 m
if 'P3' in pieces:
    sim = rep(sim,
"          const Tend = { x: g.f.x + f.fwd.x * 0.57, y: g.f.y + f.fwd.y * 0.57 };",
"""          const Sd = pd ? pd.S : g.f;
          const Tend = { x: Sd.x + f.fwd.x * 0.57, y: Sd.y + f.fwd.y * 0.57 };""")

# ---------------- P4: gripcheck fix: lgRa x0.97 + drop fade DROP
if 'P4' in pieces or 'P4G' in pieces:
    sim = rep(sim,
"    if (this.lgRa < 0) this.lgRa = Math.hypot(v0.x, v0.y) || 1e-6;",
"    if (this.lgRa < 0) this.lgRa = (Math.hypot(v0.x, v0.y) || 1e-6) * 0.97;")
    if 'P4A' not in pieces and 'P4N' in pieces or ('P4' in pieces and 'P4A' not in pieces):
        sim = rep(sim,
"    const dropK = smooth(clamp((stageTime - 0.72) / 0.12, 0, 1)) * (1 - smooth(clamp((stageTime - 0.95) / 0.13, 0, 1)));\n    const to = { x: Tend.x - up.x * 0.10 * dropK, y: Tend.y - up.y * 0.10 * dropK };",
f"    const dropK = smooth(clamp((stageTime - 0.72) / 0.12, 0, 1)) * (1 - smooth(clamp((stageTime - 0.95) / {DROP}, 0, 1)));\n    const to = {{ x: Tend.x - up.x * {P4M} * dropK, y: Tend.y - up.y * {P4M} * dropK }};")

# ---------------- P5: W.341 near-arm bearing ramp (near arm ramps on its own chord side)
if 'P5' in pieces:
    rig = rep(rig,
"      const rampT = rampK > 0 && side === 'F' ? airSeamAlpha(side) : 0;",
"""      // W.341: the near arm ramps on ITS OWN chord side at the seam.
      const rampT = rampK > 0 ? airSeamAlpha('F') : 0;""")
    rig = rep(rig,
"""        put = baseN;
        poleNearCarry = { S: put.S, E: put.E, t: f.time, side: put.side };""",
"""        const aBN = rampSignedAlpha(baseN.S, baseN.E, H);
        const rampFromN = useRampFrom(aBN);
        put = rampK > 0
          ? poleArmIK(J, C, side, H, kA, poleEdgeW(f.phaseTime), 0, null, s0n, 0, nc?.side, capN, poleReachExtra(f.phaseTime, 'N'), 0, rampT, rampK, rampFromN)
          : baseN;
        poleNearCarry = { S: baseN.S, E: baseN.E, t: f.time, side: baseN.side };""")

# ---------------- P6: near hand rotation 56.5 deg over rows 0..5.5 (seamWN)
if 'P6' in pieces:
    rig = rep(rig,
"    const seamW = prevArms ? Math.max(0, Math.min(1, (4.5 - kf) / 3)) : 0;",
"""    const seamW = prevArms ? Math.max(0, Math.min(1, (4.5 - kf) / 3)) : 0;
    // W.343: the near arm's bearing hand-over runs over kf 0..5.5 (the flat part of the near table).
    const seamWN = prevArms ? Math.max(0, Math.min(1, (5.5 - kf) / 5.5)) : 0;""")

# ---------------- rr line (P8 dip, P10 far chord cap)
rr_re = re.compile(r"      const rr = Math\.max\(Math\.abs\(uu - ff\) \+ 0\.004, Math\.min\(uu \+ ff - 0\.004, rIn\)\);\n|      let rr = Math\.max\(Math\.abs\(uu - ff\) \+ 0\.004, Math\.min\(uu \+ ff - 0\.004, rIn\)\);\n")
m = rr_re.search(rig)
assert m
rb = "      let rr = Math.max(Math.abs(uu - ff) + 0.004, Math.min(uu + ff - 0.004, rIn));\n"
if 'P10' in ALL:
    rb += "      // W.343: far chord capped at the 150 deg chord (0.5974 m).\n      if (side === 'F') rr = Math.min(rr, 0.5974);\n"
if 'P8' in pieces:
    sn = 'seamWN' if 'P6' in ALL else 'seamW'
    rb += "      // W.344: near chord dip to 0.52 m mid-swing (hand step under the guard, clears the far hand).\n      if (side === 'N' && " + sn + " > 0 && " + sn + " < 1) rr = Math.max(0.3, rr - 0.05 * Math.sin(Math.PI * (1 - " + sn + ")));\n"
if rb != m.group(0):
    rig = rig[:m.start()] + rb + rig[m.end():]

# ---------------- P7: near table sweep delayed to row 7.5
if 'P7' in pieces:
    rig = rep(rig,
"      const pDeg = (side === 'N' ? ",
"""      // W.346: the near table's own sweep starts at kf 7.5 instead of 6.
      let pNear = p.pN;
      if (kf > 5.5) {
        const sw = Math.min(1, Math.max(0, (kf - 5.5) / 2));
        const s3 = sw * sw * (3 - 2 * sw);
        pNear = W291_PN[5] + (p.pN - W291_PN[5]) * s3;
      }
      const pDeg = (side === 'N' ? """)

# ---------------- pDeg rewrite (P6 near rotation, P7 near delay)
pdeg_re = re.compile(r"      const pDeg = \(side === 'N' \? .* : p\.pF \+ dF \* seamW\);\n")
m = pdeg_re.search(rig)
assert m
nexpr = 'pNear' if 'P7' in pieces else 'p.pN'
sexpr = 'seamWN' if 'P6' in ALL else 'seamW'
new = f"      const pDeg = (side === 'N' ? {nexpr} + dN * {sexpr} : p.pF + dF * seamW);\n"
if new != m.group(0):
    rig = rig[:m.start()] + new + rig[m.end():]

# ---------------- P9: guard previous output on the first air row = the pole's last drawn hands and hips
if 'P9' in pieces:
    frl = """    // W.274 piece 4B: the guard measures the REAL drawn step (wall 60 Hz
    // row), while its roll window is decided on the pose row (same progress
    // window: authored f376..f404). The caps scale with the 1.6x pose speed.
    const fr = rowOf(f.time * 60 - 1);
"""
    assert rig.count(frl) == 1, rig.count(frl)
    rig = rep(rig, frl, frl + """    // W.346: on the first air row the guard's previous output is the pole's last
    // drawn hands and hips.
    {
      const sm = prevArms.seam as { stage?: string; pose?: Record<string, Vec> } | undefined;
      if (sm && sm.stage === 'pole' && sm.pose && (!airGuardPrev || airGuardPrev.fr !== fr - 1)) {
        const pj = {} as Record<string, Vec>;
        for (const k of ['handN', 'handF', 'hipN', 'hipF'] as const) if (sm.pose[k]) pj[k] = { ...sm.pose[k] };
        airGuardPrev = { fr: fr - 1, j: pj };
        airGuardOut = { fr: fr - 1, j: pj };
      }
    }
""")

open(ROOT + '/src/rig.ts', 'w').write(rig)
open(ROOT + '/src/sim.ts', 'w').write(sim)
print('applied:', ' '.join(pieces) if pieces else '(none)', 'DROP', DROP)
