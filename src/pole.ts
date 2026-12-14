// The drawn pole's geometry: one even circular arc of constant pole length
// from the box tip to the upper hand, sampled by arc length. Pure geometry, so
// the renderer and the audits can change the drawn pole without entering the
// simulator. The pole's full length and the small maths helpers come from the
// sim; only the functions below read them, so the import cycle is inert.
import { C, clamp, lerp, type Vec } from './sim';

/** A drawn pole: points evenly spaced by arc length from the box tip to the
 *  upper hand, plus its total length. */
export interface PolePath {
  pts: Vec[];
  len: number;
}

// The pole is clamped in the box and loaded at the hands. A real fibreglass
// pole does not stretch: it bends into ONE even arc, so the arc keeps its full
// length and the chord from the box to the hands shortens as the load builds.
// Drawing that arc (not a cubic whose ends run along the chord) puts curvature
// over the WHOLE pole: it leaves the box already curving, bows through the
// middle and turns back over the runway at the hands. The old cubic had zero
// curvature at the tip, so the lower half drew dead straight and the pole read
// as bending only in its top fifth.
const POLE_LUT = 40; // arc-length samples

/** Half the angle a pole of `length` subtends when its chord is `chord`:
 *  chord = length * sin(x) / x, solved for x in (0, PI]. */
function poleArcHalf(chord: number, length: number): number {
  const k = clamp(chord / length, 0, 1);
  if (k >= 1 - 1e-7) return 0;
  let lo = 1e-7;
  let hi = Math.PI;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (Math.sin(m) / m > k) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

/** The loaded pole's arc: centre, radius, bisector angle and half-angle. The
 *  belly always bulges toward the pit, whichever way the chord leans. */
function poleArc(tip: Vec, hand: Vec): { cx: number; cy: number; r: number; beta: number; half: number } | null {
  const dx = hand.x - tip.x;
  const dy = hand.y - tip.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-6) return null;
  const half = poleArcHalf(chord, C.GRIP);
  if (half < 1e-4) return null;
  // the chord normal toward the pit (positive x side), so the belly is at the mat
  let nx = -dy / chord;
  let ny = dx / chord;
  if (nx < 0) {
    nx = -nx;
    ny = -ny;
  }
  const r = chord / (2 * Math.sin(half));
  const off = r * Math.cos(half);
  const mx = (tip.x + hand.x) / 2;
  const my = (tip.y + hand.y) / 2;
  return { cx: mx - nx * off, cy: my - ny * off, r, beta: Math.atan2(ny, nx), half };
}

/**
 * The drawn pole: tip -> upper hand, one even circular arc whose length is the
 * full pole. The chord is the real tip-to-hand span; shortening it (the load)
 * bends the arc, so the whole pole bows and the base stays steep at every load.
 */
export function polePath(tip: Vec, hand: Vec, bend: number, n = 24): PolePath {
  const dx = hand.x - tip.x;
  const dy = hand.y - tip.y;
  const chord = Math.hypot(dx, dy);
  const pts: Vec[] = [];
  // W.170c: A POLE THAT HAS WHIPPED PAST STRAIGHT BOWS THE OTHER WAY. The arc
  // below only exists for a shortened chord (bend > 0); a pole that has passed
  // straight (bend < 0, up to 2 cm) used to be drawn as a dead straight line,
  // so the whip the sim had just made was invisible. The reversed bow is the
  // same sagitta mirrored across the chord, at the bend's own scale.
  if (bend < -1e-4 && chord > 1e-6) {
    const nx = -dy / chord;
    const ny = dx / chord;
    const amp = Math.min(0.12, Math.abs(bend) * 2.5);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const w = Math.sin(Math.PI * t) * amp;
      pts.push({ x: tip.x + dx * t + nx * w, y: tip.y + dy * t + ny * w });
    }
    return { pts, len: chord };
  }
  const arc = bend >= 1e-4 ? poleArc(tip, hand) : null;
  if (!arc) {
    for (let i = 0; i <= n; i++) pts.push({ x: tip.x + dx * (i / n), y: tip.y + dy * (i / n) });
    return { pts, len: chord };
  }
  // sample once by arc length, so callers can ask for a distance along the
  // pole (the grip gap and the lower hand ride the drawn curve exactly)
  const xs: number[] = [];
  const ys: number[] = [];
  const ls: number[] = [];
  let px = 0;
  let py = 0;
  let total = 0;
  for (let i = 0; i <= POLE_LUT; i++) {
    const g = -arc.half + (2 * arc.half * i) / POLE_LUT;
    const x = arc.cx + arc.r * Math.cos(arc.beta + g);
    const y = arc.cy + arc.r * Math.sin(arc.beta + g);
    if (i > 0) total += Math.hypot(x - px, y - py);
    px = x;
    py = y;
    xs.push(x);
    ys.push(y);
    ls.push(total);
  }
  const at = (sLen: number): Vec => {
    let i = 1;
    while (i < POLE_LUT && ls[i] < sLen) i++;
    const seg = ls[i] - ls[i - 1];
    const f = seg > 1e-9 ? (sLen - ls[i - 1]) / seg : 0;
    return { x: lerp(xs[i - 1], xs[i], f), y: lerp(ys[i - 1], ys[i], f) };
  };
  for (let i = 0; i <= n; i++) pts.push(at((total * i) / n));
  return { pts, len: total };
}

/** The section of pole above the upper hand: continues the arc's end tangent,
 *  so the piece above the grip is the same straight rod leaving the loaded pole. */
export function poleTop(tip: Vec, hand: Vec, bend: number, len: number, n = 5): Vec[] {
  const arc = bend >= 1e-4 ? poleArc(tip, hand) : null;
  let ux: number;
  let uy: number;
  if (arc) {
    const a = arc.beta + arc.half;
    ux = -Math.sin(a);
    uy = Math.cos(a);
  } else {
    const dx = hand.x - tip.x;
    const dy = hand.y - tip.y;
    const chord = Math.hypot(dx, dy) || 1;
    ux = dx / chord;
    uy = dy / chord;
  }
  const out: Vec[] = [];
  for (let i = 0; i <= n; i++) out.push({ x: hand.x + ux * len * (i / n), y: hand.y + uy * len * (i / n) });
  return out;
}

/** Point at arc-length fraction u along a sampled pole. */
export function polePointOn(path: PolePath, u: number): Vec {
  const n = path.pts.length - 1;
  const s = clamp(u, 0, 1) * n;
  const i = Math.min(n - 1, Math.floor(s));
  const f = s - i;
  return { x: lerp(path.pts[i].x, path.pts[i + 1].x, f), y: lerp(path.pts[i].y, path.pts[i + 1].y, f) };
}

/** Point on the pole at arc-length fraction u (0 tip .. 1 upper hand). */
export function polePoint(tip: Vec, hand: Vec, bend: number, u: number): Vec {
  return polePointOn(polePath(tip, hand, bend), u);
}
