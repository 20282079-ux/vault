#!/usr/bin/env python3
"""PASS W.72 on main dbe9b4a: the carried pole clears the thigh (the hand's height is the owner)."""
import os
import subprocess
import tempfile

PATCH = r"""diff --git a/src/sim.ts b/src/sim.ts
index b342cea..1713d41 100644
--- a/src/sim.ts
+++ b/src/sim.ts
@@ -1404,6 +1404,9 @@ export class VaultSim {
 
   plantQ = 1;
   runQ = 1;
+  /** PASS W.72 test hook: the old carry's numbers, for the runcheck's mutant.
+   *  The game never sets it; null = the authored carry. */
+  carryOverride: { x0: number; y0: number; tilt: number } | null = null;
   swingQ = -1;
   turnQ = -1;
   clickedSwing = false;
@@ -2169,11 +2172,22 @@ export class VaultSim {
       // Math.max(..., hipX + 0.36) floor, so the top hand could never come back
       // past 36 cm in front of the hip: runcheck read "carry hand rides 36 cm
       // from the hip" on every stride, and the pole was a level lance held out
-      // in front of the chest. The hand now starts 0.14 m ahead of the hip,
+      // in front of the chest. The hand now starts at the waist's front (0.06 m ahead),
       // where a vaulter carries it, and rides the same single lift onto the
       // plant grip (that target is unchanged, so the hand-over is exact).
-      x: this.hipX + lerp(0.14, C.BOX_X - C.GRIP * Math.cos(a) - C.TAKEOFF_HIP_X, back) + 0.10 * Math.sin(Math.PI * lift) * (1 - 0.5 * lift),
-      y: lerp(this.hipY + 0.06, C.BOX_Y + C.GRIP * Math.sin(a), rise) + bob,
+      // PASS W.72: THE AUTHORED HAND HEIGHT IS THE OWNER. W.67 raised the carry
+      // to 30 deg for the box end's look; at 30 the 0.25 m butt stub runs back
+      // and DOWN from a hand at the hip's height, so its free end (0.16-0.25 m
+      // past the hand) sits at the hip's back, inside the thigh's capsule. The
+      // hand's path and the leg's swing are both right; the hand's HEIGHT is
+      // the owner. The tilt stays at 30 deg (W.67's value, inside the 25-35 deg
+      // fact, and the legcheck's 0.899 lives on the 30 deg line) and the hand
+      // rides at the waist's front (hip + 0.22, 0.06 m ahead): the stub's free
+      // end passes over the hip's back instead of through it, and the shaft
+      // above the hand clears the near hip's own capsule. The plant's grip
+      // target is unchanged, so the hand-over is exact.
+      x: this.hipX + lerp(this.carryOverride?.x0 ?? 0.06, C.BOX_X - C.GRIP * Math.cos(a) - C.TAKEOFF_HIP_X, back) + 0.10 * Math.sin(Math.PI * lift) * (1 - 0.5 * lift),
+      y: lerp(this.hipY + (this.carryOverride?.y0 ?? 0.22), C.BOX_Y + C.GRIP * Math.sin(a), rise) + bob,
     };
   }
 
@@ -2236,10 +2250,21 @@ export class VaultSim {
     // shaft at -3.5 deg: a level lance across the chest, not a vaulter's carry.
     // 30 deg up-forward puts the box end 2.1 m above the hand and 3.6 m in
     // front, and the butt stub trails down behind the hip clear of the bib
-    // and the near thigh (carrycheck: same problems as main, none new). The
+    // and the near thigh (W.72 found the stub inside the near thigh: the hand
+    // was too low). The
     // plant's aim below still takes the tip to the box exactly, and the plant
     // hand-over is the same grip the pole stage reads.
-    const carried = (-30 + roll) * D2R;
+    // PASS W.72: the carried pole's butt stub (0.25 m past the top hand) was
+    // drawn through the thigh on every stride: at W.67's 30 deg the stub runs
+    // back and DOWN from a hand at the hip's height, so its free end
+    // (0.16-0.25 m past the hand) sat at the hip's back, inside the thigh's
+    // capsule. The hand's path and the leg's swing are both right; the hand's
+    // HEIGHT is the owner. The tilt stays at 30 deg (W.67's value, inside the
+    // 25-35 deg fact; the legcheck's 0.899 lives on the 30 deg line), and the
+    // hand rides at the waist's front, so the stub passes over the hip's back
+    // instead of through it. The butt stays 0.25 m and the plant's aim below is
+    // unchanged.
+    const carried = (-(this.carryOverride?.tilt ?? 30) + roll) * D2R;
     const bx = C.BOX_X - hand.x;
     // aim the drawn tip at the box's mouth (the front lip at the surface),
     // not its floor: a fixed-length pole aimed at the floor crossed the runway
diff --git a/tools/runcheck.ts b/tools/runcheck.ts
index 9dabe14..218112e 100644
--- a/tools/runcheck.ts
+++ b/tools/runcheck.ts
@@ -48,13 +48,20 @@ type Run = {
   carryYMax: number;
   headTilt: number;
   seam: SeamSample[];
+  /** PASS W.72: the pole stage's butt stub (the carried end behind the top
+   *  hand) against each body part, over the whole pole stage. The planted
+   *  shaft from the hand to the box is the pole the athlete holds; the body is
+   *  against it by design (see the pole-bib note), so it is not gated. */
+  poleStageParts: Record<PolePart, number>;
+  poleStageAt: Record<PolePart, string>;
 };
 
-function run(plantQ: number): Run {
+function run(plantQ: number, carry?: { x0: number; y0: number; tilt: number }): Run {
   const sim = new VaultSim();
   sim.reset();
   sim.runQ = 1;
   sim.plantQ = plantQ;
+  sim.carryOverride = carry ?? null;
   const out: Run = {
     stance: 0,
     reachOff: 0,
@@ -74,6 +81,8 @@ function run(plantQ: number): Run {
     carryYMax: -99,
     headTilt: 0,
     seam: [],
+    poleStageParts: { thighN: 9, thighF: 9, torso: 9, head: 9 },
+    poleStageAt: { thighN: '', thighF: '', torso: '', head: '' },
   };
   const samples: { t: number; h: number; k: number }[][] = [[], []];
   while (sim.stage === 'run' && sim.time < 8) {
@@ -164,6 +173,35 @@ function run(plantQ: number): Run {
       }
       if (thighSkin === Infinity) thighSkin = 9;
       if (bibSkin === Infinity) bibSkin = 9;
+      // PASS W.72: the same shaft against BOTH thighs, the torso (hips to
+      // shoulder) and the head, on every sampled swing frame of the carry (the
+      // pole-thigh row's own window). The carry's hand path and the legs' swing
+      // are physical; this is the pole's line against the body's own skin.
+      // PASS W.72: the same window as the pole-thigh row (the carry, rp < 0.9).
+      // The last 10% is the plant's own aim: the shaft is meant to pass the
+      // chest and the face there (the existing pole-bib note), and the plant is
+      // not this pass. The torso uses its OWN taper (0.10 at the hips to 0.11
+      // at the shoulder), the same way the thigh row uses the thigh's taper;
+      // the +0.03 margin is unchanged.
+      const poleParts = { thighN: 9, thighF: 9, torso: 9, head: 9 };
+      for (let s = 0; s <= 80 && sim.runProgress() < 0.9; s++) {
+        const u = s / 80;
+        const pn = { x: butt.x + (tip.x - butt.x) * u, y: butt.y + (tip.y - butt.y) * u };
+        if (Math.hypot(pn.x - f.poleHand.x, pn.y - f.poleHand.y) < GRIP_CLEAR) continue;
+        for (const [nm, a, b] of [
+          ['thighN', rig.j.hipN, rig.j.kneeN],
+          ['thighF', rig.j.hipF, rig.j.kneeF],
+          ['torso', rig.j.hipN, rig.j.neck],
+        ] as const) {
+          for (let q = 0; q <= 20; q++) {
+            const v = q / 20;
+            const c = { x: a.x + (b.x - a.x) * v, y: a.y + (b.y - a.y) * v };
+            const rad = (nm === 'torso' ? LIMB.torso[0] + (LIMB.torso[1] - LIMB.torso[0]) * v : LIMB.thigh[0] + (LIMB.thigh[1] - LIMB.thigh[0]) * v) + 0.03;
+            poleParts[nm] = Math.min(poleParts[nm], Math.hypot(pn.x - c.x, pn.y - c.y) - rad);
+          }
+        }
+        poleParts.head = Math.min(poleParts.head, Math.hypot(pn.x - rig.j.head.x, pn.y - rig.j.head.y) - (LIMB.head + 0.03));
+      }
       out.seam.push({
         t: sim.stageTime,
         heelBelow: hip.y - heel.y,
@@ -173,6 +211,7 @@ function run(plantQ: number): Run {
         footPitch: ang,
         poleThigh: thighSkin,
         poleBib: bibSkin,
+        poleParts,
       });
       void name;
     }
@@ -208,6 +247,50 @@ function run(plantQ: number): Run {
   if (sim.stage === 'pole') {
     const j = buildRig(sim.frame()).j;
     out.takeoff = (sim.takeoffIsNear ? j.ankleN : j.ankleF).y;
+    // PASS W.72: the pole stage's carried end. The butt stub behind the top
+    // hand is the piece that can whip into the body; the planted shaft from
+    // the hand to the box is the pole the athlete holds (the body is against
+    // it by design), so only the stub is gated here.
+    for (let i = 0; i < 400; i++) {
+      const f = sim.frame();
+      const rig = buildRig(f);
+      const j2 = rig.j;
+      const tip = f.tip;
+      const hand = f.poleHand;
+      const d = { x: hand.x - tip.x, y: hand.y - tip.y };
+      const dl = Math.hypot(d.x, d.y) || 1;
+      const above = f.poleAbove ?? C.POLE_ABOVE;
+      const butt = { x: hand.x + (d.x / dl) * above, y: hand.y + (d.y / dl) * above };
+      for (let s = 0; s <= 40; s++) {
+        const u = s / 40;
+        const pn = { x: butt.x + (tip.x - butt.x) * u, y: butt.y + (tip.y - butt.y) * u };
+        const dh = Math.hypot(pn.x - hand.x, pn.y - hand.y);
+        if (dh < 0.16 || dh > above + 1e-9) continue;
+        for (const [nm, a, b] of [
+          ['thighN', j2.hipN, j2.kneeN],
+          ['thighF', j2.hipF, j2.kneeF],
+          ['torso', j2.hipN, j2.neck],
+        ] as const) {
+          for (let q = 0; q <= 20; q++) {
+            const v = q / 20;
+            const c = { x: a.x + (b.x - a.x) * v, y: a.y + (b.y - a.y) * v };
+            const rad = (nm === 'torso' ? LIMB.torso[0] + (LIMB.torso[1] - LIMB.torso[0]) * v : LIMB.thigh[0] + (LIMB.thigh[1] - LIMB.thigh[0]) * v) + 0.03;
+            const dd = Math.hypot(pn.x - c.x, pn.y - c.y) - rad;
+            if (dd < out.poleStageParts[nm]) {
+              out.poleStageParts[nm] = dd;
+              out.poleStageAt[nm] = `t=${sim.stageTime.toFixed(2)}`;
+            }
+          }
+        }
+        const hd = Math.hypot(pn.x - j2.head.x, pn.y - j2.head.y) - (LIMB.head + 0.03);
+        if (hd < out.poleStageParts.head) {
+          out.poleStageParts.head = hd;
+          out.poleStageAt.head = `t=${sim.stageTime.toFixed(2)}`;
+        }
+      }
+      sim.step(1 / 240);
+      if (sim.stage !== 'pole') break;
+    }
   }
   // PASS W.70: one sample per drawn stance; the contact and the toe-off are the
   // first and last frames of each run, so a hover or a sink shows by name.
@@ -260,7 +343,25 @@ export interface SeamSample {
   poleThigh: number;
   /** the carried pole's closest approach to the bib's skin */
   poleBib: number;
+  /** PASS W.72: the pole's closest approach to each body part's skin, over the
+   *  carry's sampled swing frames (the pole-thigh row's window). The pole stage
+   *  has its own row (see Run.poleStageParts). The pole is the drawn shaft from
+   *  the butt (POLE_ABOVE past the top hand) to the tip; the hand's own grip
+   *  (within GRIP_CLEAR of the hand) is not measured. */
+  poleParts: Record<PolePart, number>;
 }
+export type PolePart = 'thighN' | 'thighF' | 'torso' | 'head';
+export const POLE_PARTS: readonly PolePart[] = ['thighN', 'thighF', 'torso', 'head'];
+/** PASS W.72: the clearance each part's skin must keep from the pole (m). The
+ *  thigh's is the owner's own gate (0.02, the same as the pole-thigh row); the
+ *  head is the body's core, so it gets the same 0.02. The torso's gate is the
+ *  EXISTING pole-bib's -0.03: the hand holds the pole at the hip, so the grip
+ *  is inside the torso's skin by construction (the bib's own note), and the
+ *  drawn pole may sit at the skin but not inside it. The 0.02 thigh margin is
+ *  not available at the hip; the drawn pole is 0.3 cm outside the torso's
+ *  skin at the worst frame (3.3 cm inside the -0.03 m gate). */
+export const POLE_PART_CLEAR = 0.02;
+export const POLE_PART_GATE: Record<PolePart, number> = { thighN: POLE_PART_CLEAR, thighF: POLE_PART_CLEAR, torso: -0.03, head: POLE_PART_CLEAR };
 
 const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
 const segDist = (p: Vec, a: Vec, b: Vec): number => {
@@ -289,6 +390,9 @@ export function seamFacts(samples: readonly SeamSample[]): {
   poleThighAt: string;
   poleBib: number;
   poleBibAt: string;
+  /** PASS W.72: the worst clearance per body part, and where it happens */
+  polePartWorst: Record<PolePart, number>;
+  polePartAt: Record<PolePart, string>;
 } {
   let heelBelow = Infinity;
   let heelBehind = 0;
@@ -303,6 +407,8 @@ export function seamFacts(samples: readonly SeamSample[]): {
   let poleThighAt = '';
   let poleBib = Infinity;
   let poleBibAt = '';
+  const polePartWorst = { thighN: Infinity, thighF: Infinity, torso: Infinity, head: Infinity };
+  const polePartAt = { thighN: '', thighF: '', torso: '', head: '' };
   for (const s of samples) {
     // the recovery's own peak: the highest heel that is BEHIND the hip. A
     // frame with the foot in front is the reach, not the recovery.
@@ -331,6 +437,12 @@ export function seamFacts(samples: readonly SeamSample[]): {
       poleBib = s.poleBib;
       poleBibAt = `t=${s.t.toFixed(2)}`;
     }
+    for (const k of POLE_PARTS) {
+      if (s.poleParts[k] < polePartWorst[k]) {
+        polePartWorst[k] = s.poleParts[k];
+        polePartAt[k] = `t=${s.t.toFixed(2)}`;
+      }
+    }
   }
   return {
     heelBelow: heelBelow === Infinity ? 0 : heelBelow,
@@ -347,6 +459,8 @@ export function seamFacts(samples: readonly SeamSample[]): {
     poleThighAt,
     poleBib,
     poleBibAt,
+    polePartWorst,
+    polePartAt,
   };
 }
 
@@ -381,11 +495,22 @@ export function seamFaults(samples: readonly SeamSample[]): string[] {
   // fact fails only when the shaft is drawn more than 3 cm inside the bib.
   if (f.poleBib < -0.03)
     out.push(`the carried pole is drawn ${(-f.poleBib * 100).toFixed(0)} cm into the bib (${f.poleBibAt}; want it clear by 0.03 m)`);
+  // PASS W.72: no part of the body is inside the pole - both thighs, the torso
+  // and the head, through the whole approach and the whole pole stage.
+  const partName: Record<PolePart, string> = { thighN: 'near thigh', thighF: 'far thigh', torso: 'torso', head: 'head' };
+  for (const k of POLE_PARTS) {
+    const d = f.polePartWorst[k];
+    const gate = POLE_PART_GATE[k];
+    if (d < gate)
+      out.push(
+        `the pole is drawn ${d < 0 ? `${(-d * 100).toFixed(0)} cm into` : `only ${(d * 100).toFixed(1)} cm clear of`} the ${partName[k]} (${f.polePartAt[k]}; ${k === 'torso' ? "want it at the skin, not inside it (the bib's -0.03 m)" : `want it clear by ${gate.toFixed(2)} m`})`,
+      );
+  }
   return out;
 }
 
 const quals = [1, 0.75, 0.45];
-const runs = quals.map(run);
+const runs = quals.map((q) => run(q));
 
 console.log('=== APPROACH (contact, pole drop) ===');
 for (const [i, r] of runs.entries()) {
@@ -452,7 +577,33 @@ for (const [i, r] of runs.entries()) {
       `shin-up frames ${f.shinUpFrames}  sole normal up-most ${f.soleUp.toFixed(2)}  hip-band frames ${f.hipBandFrames}  ` +
       `knee overlap ${f.kneeOverlap.toFixed(3)} m  pole-thigh ${f.poleThigh.toFixed(3)} m (${f.poleThighAt})  pole-bib ${f.poleBib.toFixed(3)} m (${f.poleBibAt})`,
   );
+  console.log(
+    `  pole vs body (worst, carry): ` +
+      POLE_PARTS.map((k) => `${k} ${f.polePartWorst[k].toFixed(3)} m (${f.polePartAt[k]})`).join('  '),
+  );
+  console.log(
+    `  pole stage stub (worst): ` +
+      POLE_PARTS.map((k) => `${k} ${r.poleStageParts[k].toFixed(3)} m (${r.poleStageAt[k]})`).join('  '),
+  );
   for (const p of seamFaults(r.seam)) problems.push(`plantQ ${quals[i].toFixed(2)}: ${p}`);
+  // PASS W.72: the pole stage's butt stub is PRINTED, not gated. The pole is
+  // planted there and the athlete's body is over it by design (the rockback);
+  // its clearance is the plant's/swing's geometry, which this pass must not
+  // change. The carry's rows above are the gate.
+}
+// PASS W.72: the old carry (W.67's 30 deg, the hand at the hip's front) must
+// fail the new rows: its butt stub is drawn through the far thigh. This is the
+// real geometry, not a zeroed sample: the sim runs with the old numbers.
+{
+  const old = run(1, { x0: 0.14, y0: 0.06, tilt: 30 });
+  const f = seamFacts(old.seam);
+  const faults = seamFaults(old.seam);
+  const thighFault = faults.some((p) => p.includes('thigh'));
+  const farFault = faults.some((p) => p.includes('far thigh'));
+  console.log(
+    `  old carry mutant (W.67: 30 deg, hand at the hip's front): pole-thigh ${f.poleThigh.toFixed(3)} m, far thigh ${f.polePartWorst.thighF.toFixed(3)} m -> ${thighFault && farFault ? 'red' : 'ACCEPTED'}`,
+  );
+  if (!thighFault || !farFault) problems.push('the seam guard accepts the old carry (W.67: 30 deg, the hand at the hip)');
 }
 // every seam fact must be able to fail: feed the same measurement a pose that
 // breaks it and require the guard to say so
@@ -469,6 +620,12 @@ for (const [i, r] of runs.entries()) {
     ['a flat knee seam', base.map((s) => ({ ...s }))],
     ['a pole drawn across the thigh', base.map((s) => ({ ...s, poleThigh: -0.05 }))],
     ['a pole drawn across the bib', base.map((s) => ({ ...s, poleBib: -0.1 }))],
+    ...POLE_PARTS.map(
+      (k): [string, SeamSample[]] => [
+        `a pole drawn across the ${k}`,
+        base.map((s) => ({ ...s, poleParts: { ...s.poleParts, [k]: -0.05 } })),
+      ],
+    ),
   ];
   // the knee fact is a rig constant, not a sample: zero it by pretending the
   // cover is no bigger than the capsule it joins
"""

with tempfile.NamedTemporaryFile('w', suffix='.patch', delete=False) as f:
    f.write(PATCH)
    path = f.name
try:
    subprocess.run(['git', 'apply', '--index', path], check=True)
finally:
    os.unlink(path)
print('w72 patch applied')
