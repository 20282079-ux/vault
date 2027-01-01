// Canvas renderer. Purely procedural: stadium, equipment, pole arc and athlete
// are all drawn from the simulation frame and the rig joints.

import { C, type Frame, type Vec, clamp, lerp, matSurfaceAt, matDentProfile, MAT_DENT_MAX } from './sim';
import { polePath, polePointOn, poleTop } from './pole';
import { buildRig, L, type Rig, LIMB , bendBy, armOrder, type PoleOrderState, type PoleOrder } from './rig';

export interface Cam {
  x: number;
  y: number;
  scale: number;
  shake: number;
}

export interface Ring {
  pos: Vec;
  /** the closing ring's current radius, from the timing quality right now */
  r: number;
  kind: 'run' | 'plant' | 'swing' | 'turn';
  label: string;
  /** the closing ring is inside the gold zone right now: this is the tap */
  inBand: boolean;
  /** the ideal beat has already gone by */
  late: boolean;
  /** the gold zone: tap while the closing ring is between these radii */
  bandIn: number;
  bandOut: number;
  /** the bright core of the zone (PERFECT+) */
  coreOut: number;
}

export interface SceneExtras {
  rings: Ring[];
  trail: Vec[];
  flash: number;
  resultFade: number;
  intro: number;
  slow: number;
  /** the clear/miss/new-bar confirmation halo around the crossbar */
  barGlow?: { tone: 'clear' | 'miss' | 'reset'; k: number };
}

export const PAL = {
  sky0: '#080f1c',
  sky1: '#15243c',
  sky2: '#34496a',
  glow: '#ffd9a0',
  stand: '#0d1828',
  standFar: '#16253a',
  ad: '#1b2a42',
  ground: '#111b2a',
  track: '#7d4034',
  runway: '#9b4f3d',
  runwayLight: '#b25c47',
  line: '#e9e1cd',
  mat: '#1f4b57',
  matTop: '#31707c',
  matSide: '#153640',
  metal: '#8b97a9',
  metalDark: '#5b6675',
  bar: '#f8eccd',
  skin: '#c98a63',
  skinDark: '#9d6847',
  skinLight: '#e3ab80',
  farSkin: '#8a6247',
  jersey: '#e2412e',
  jerseyDark: '#a82b1c',
  jerseyFar: '#9c3226',
  trim: '#f6f1e6',
  shorts: '#182238',
  shortsFar: '#121a2b',
  shoe: '#f4efe3',
  shoeFar: '#c9c5bb',
  shoeAccent: '#ffc64d',
  hair: '#241a19',
  hairFar: '#1a1313',
  pole: '#f8ecc9',
  poleEdge: '#d8c18a',
  poleDark: '#8f7c4a',
};

/** Unit vector from b to a (PASS W.78, render-local). */
const norm2 = (a: { x: number; y: number }, b: { x: number; y: number }): { x: number; y: number } => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
};

/** W.280 7.3: reference scale (CSS px per metre) at which the offscreen
 *  backdrop layers are painted. They are blitted at cam.scale / LAYER_REF, so
 *  a layer stays valid through the whole camera zoom and is only rebuilt on a
 *  canvas resize (or, for the sky, when the slow dusk bucket changes). */
const LAYER_REF = 200;
type LayerCanvas = HTMLCanvasElement | OffscreenCanvas;
interface Layer {
  c: LayerCanvas;
  /** CSS-pixel size of the layer */
  w: number;
  h: number;
}

export class Renderer {
  ctx: CanvasRenderingContext2D;
  W = 0;
  H = 0;
  dpr = 1;
  private cam: Cam = { x: 0, y: 2, scale: 120, shake: 0 };
  private time = 0;
  /** the drawn chest's roll for the athlete being drawn (+1 near side as
   *  modelled, 0 edge-on, -1 the far side); drives the body's shading sweep */
  private side = 1;
  private poleOrd: PoleOrderState = { tick: -1, overN: false, overF: false };
  /** W.463: the arm order used on the last drawn frame (tools/drawnheadarm.ts reads it). */
  lastArmOrder: PoleOrder | null = null;
  /** W.463: which arms were actually drawn AFTER the head on the last drawn frame. */
  lastDrawnOver: { N: boolean; F: boolean } = { N: false, F: false };
  /** W.464: the layer each arm was drawn in on the last drawn frame (0 torso, 1 head/hair, 2 over head). */
  lastArmLayer: { N: number; F: number } = { N: 0, F: 0 };
  // the last drawn elbows, so the arm IK keeps the elbow on its side from frame
  // to frame instead of flipping when the shoulder->hand chord crosses an axis
  /** W.94: the last frame before the current stage (the seam walk's source). */
  private seamRef?: { stage: string; pose: Record<string, { x: number; y: number }>; root?: { x: number; y: number }; up?: { x: number; y: number }; fwd?: { x: number; y: number }; curl?: number };
  private prevFrame?: Frame;
  private prevJoints?: Record<string, { x: number; y: number }>;
  /** W.473: the drawn pose the solver layer produced (the gates read this, not prevJoints) */
  drawnJoints?: Record<string, { x: number; y: number }>;
  /** W.147: the game's one persistent rig state (the arm hand-over and the
   *  drawn-hand guard's own memory live here, across frames). */
  private rigState: { n: { x: number; y: number }; f: { x: number; y: number }; hn?: { x: number; y: number }; hf?: { x: number; y: number }; hnPrev?: { x: number; y: number }; hfPrev?: { x: number; y: number }; dn?: { x: number; y: number }; df?: { x: number; y: number }; seam?: { stage: string; pose: Record<string, { x: number; y: number }>; root?: { x: number; y: number }; up?: { x: number; y: number }; fwd?: { x: number; y: number }; curl?: number } } = { n: { x: 0, y: 0 }, f: { x: 0, y: 0 } };
  private prevElbowN?: { x: number; y: number };
  private prevElbowF?: { x: number; y: number };
  /** PASS W.78: the drawn run elbows' previous directions from their shoulders,
   *  so the rig can cap their turn at the plant hand-over (see runElbow). */
  private prevElbowDirN?: { x: number; y: number };
  private prevElbowDirF?: { x: number; y: number };
  private prevStage?: string;
  /** W.280 7.2: the one rig built for the frame being drawn/updated this frame */
  private pendingRig?: { f: Frame; rig: Rig };
  /** per-draw colour pair cache (cleared at the top of draw) */
  private pc = new Map<string, string>();
  /** W.280 7.3: the screen-space vignette gradients, rebuilt only on resize */
  private vigGrad?: { w: number; h: number; dpr: number; g: CanvasGradient; wash: CanvasGradient };
  private ro?: ResizeObserver;
  private dprMq?: MediaQueryList;
  /** W.280 7.3: offscreen backdrop layers (sky, deck, grandstand+crowd, ad
   *  band, pit), keyed on the canvas size and DPR: a resize rebuilds them; a
   *  pan, zoom or animation only blits them. */
  private layers = new Map<string, Layer>();
  private layerOk: boolean | undefined;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2d context unavailable');
    this.ctx = ctx;
    this.resize();
    // W.280 5.3: the canvas own box changing (mobile URL bar, a CSS layout
    // change, a flex/grid resize) is observed directly, not only through the
    // window resize event. A DPR change with no resize event (browser zoom,
    // moving the window between monitors) is caught by the resolution media
    // query, which is re-armed at every resize.
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.resize());
      this.ro.observe(canvas);
    }
    this.watchDpr();
  }

  private onDprChange = (): void => {
    this.resize();
  };

  private watchDpr(): void {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    try {
      this.dprMq?.removeEventListener?.('change', this.onDprChange);
      this.dprMq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
      this.dprMq.addEventListener?.('change', this.onDprChange);
    } catch {
      this.dprMq = undefined;
    }
  }

  resize(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth || window.innerWidth || this.W || 1;
    const h = this.canvas.clientHeight || window.innerHeight || this.H || 1;
    const bw = Math.round(w * this.dpr);
    const bh = Math.round(h * this.dpr);
    if (this.canvas.width !== bw) this.canvas.width = bw;
    if (this.canvas.height !== bh) this.canvas.height = bh;
    this.W = w;
    this.H = h;
    this.vigGrad = undefined;
    this.layers.clear();
    this.watchDpr();
  }

  /** W.280 7.3: can this platform give us an offscreen 2D canvas? The Node
   *  paint stub has no document and no OffscreenCanvas: it falls back to the
   *  direct draw path (so paintcheck still counts every direct call). */
  private canLayer(): boolean {
    if (this.layerOk === undefined) {
      this.layerOk =
        (typeof OffscreenCanvas !== 'undefined') ||
        (typeof document !== 'undefined' && typeof document.createElement === 'function');
    }
    return this.layerOk;
  }

  /** Get or paint a cached layer of CSS size w x h, painted at the current DPR.
   *  `paint` runs with this.ctx set to the layer's context (and the caller may
   *  set a virtual this.cam around its own drawing, which getLayer restores).
   *  Returns null when no offscreen canvas is available: draw directly then. */
  private getLayer(id: string, wCss: number, hCss: number, paint: () => void): Layer | null {
    if (!this.canLayer()) return null;
    const dpr = this.dpr;
    const pw = Math.max(1, Math.ceil(wCss * dpr));
    const ph = Math.max(1, Math.ceil(hCss * dpr));
    const key = `${id}|${pw}x${ph}@${dpr}`;
    const hit = this.layers.get(key);
    if (hit) return hit;
    let c: LayerCanvas;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
      if (typeof OffscreenCanvas !== 'undefined') {
        c = new OffscreenCanvas(pw, ph);
        ctx = c.getContext('2d') as CanvasRenderingContext2D | null;
      } else {
        const el = document.createElement('canvas');
        el.width = pw;
        el.height = ph;
        c = el;
        ctx = el.getContext('2d');
      }
    } catch {
      this.layerOk = false;
      return null;
    }
    if (!ctx) {
      this.layerOk = false;
      return null;
    }
    const svCtx = this.ctx;
    const svCam = this.cam;
    try {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.ctx = ctx;
      paint();
    } catch {
      this.layerOk = false;
      return null;
    } finally {
      this.ctx = svCtx;
      this.cam = svCam;
    }
    const L: Layer = { c, w: pw / dpr, h: ph / dpr };
    this.layers.set(key, L);
    // bounded cache: the sky adds one entry per dusk bucket (2 s or more)
    while (this.layers.size > 16) {
      const k0 = this.layers.keys().next().value as string | undefined;
      if (!k0) break;
      this.layers.delete(k0);
    }
    return L;
  }

  /** Blit a tileable band layer across the screen. `x0` is where the layer's
   *  local x = 0 lands; the band wraps horizontally with its own width, so any
   *  parallax shift is covered without widening the layer. */
  private blitBand(L: Layer, x0: number, y: number, w: number, h: number): void {
    const ctx = this.ctx;
    if (!(w > 0)) return;
    let x = ((x0 % w) + w) % w - w;
    // at most a few tiles: w is >= 1.4 * W
    for (let i = 0; i < 8 && x < this.W; i++) {
      ctx.drawImage(L.c as CanvasImageSource, x, y, w, h);
      x += w;
    }
  }

  /** Height of the surface under `x`, from the sim's one surface rule. */
  private surfaceY(x: number): number {
    return matSurfaceAt(x);
  }

  private sx(x: number): number {
    return (x - this.cam.x) * this.cam.scale + this.W / 2;
  }
  private sy(y: number): number {
    return this.H / 2 - (y - this.cam.y) * this.cam.scale;
  }
  private px(v: number): number {
    return v * this.cam.scale;
  }

  draw(f: Frame, cam: Cam, ex: SceneExtras): void {
    const ctx = this.ctx;
    this.cam = cam;
    this.time = f.time;
    this.pc.clear();
    ctx.save();
    // absolute transform every frame: a stray save/restore can never compound
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.W, this.H);
    this.drawSky(f);
    this.drawStadium(f);
    this.drawGround(f);
    // a released pole lying on the foam is drawn behind the mat (a straight
    // shaft at the box's floor would otherwise read as passing through the
    // mat's face); a carried pole stays in front of the pit
    const lying = (f.stage === 'air' || f.stage === 'land' || f.stage === 'done') && f.tip.y < 1.1;
    if (lying) this.drawPole(f, ex);
    this.drawPit(f);
    this.drawBox(f);
    this.drawStandards(f, ex.barGlow);
    if (!lying) this.drawPole(f, ex);
    this.drawTrail(f, ex);
    this.drawRings(ex);
    // dust puffs sit behind the athlete: the landing kicks a cloud up around
    // the body, and drawing it after the athlete put beige discs over the bib
    // and hips of the one frame the landing pose is read from
    this.drawParticles(f);
    this.drawAthlete(f, ex);
    this.drawGrade(ex);
    this.drawVignette(f, ex);
    ctx.restore();
  }

  // ------------------------------------------------------------ backdrop --

  private drawSky(f: Frame): void {
    const ctx = this.ctx;
    // W.280 7.3: the sky is an offscreen layer. Its gradient depends only on
    // the canvas size and the very slow dusk (0.01 per 100 s), so it is
    // rebuilt on resize or when a 0.02 dusk bucket is crossed (>= 2 s), not
    // per frame.
    const dusk = 0.5 + 0.5 * Math.sin(this.time * 0.02);
    const duskQ = Math.round(dusk * 50);
    const paint = (): void => {
      const c = this.ctx;
      const g = c.createLinearGradient(0, 0, 0, this.H);
      g.addColorStop(0, PAL.sky0);
      g.addColorStop(0.42, PAL.sky1);
      g.addColorStop(0.78, mix(PAL.sky2, '#6d7488', 0.35 * dusk));
      g.addColorStop(1, '#0b1420');
      c.fillStyle = g;
      c.fillRect(0, 0, this.W, this.H);
    };
    const L = this.getLayer(`sky|${duskQ}`, this.W, this.H, paint);
    if (L) {
      ctx.drawImage(L.c as CanvasImageSource, 0, 0, this.W, this.H);
      return;
    }
    paint();
    void f;
  }

  private drawStadium(f: Frame): void {
    const ctx = this.ctx;
    const par = 0.25;
    const off = (f.root.x - this.cam.x) * this.cam.scale * par;
    const r = this.cam.scale / LAYER_REF;

    // ---- distant upper deck (parallax far). Cached band, blitted with the
    // parallax shift; the layer is painted at LAYER_REF so the blit width and
    // height scale with the camera zoom (W.280 7.3).
    {
      const roofH = this.H * 0.05;
      const wCss = this.W * 1.4;
      const hCss = roofH + (8.0 - 6.2) * LAYER_REF + 4;
      const paint = (): void => {
        const c = this.ctx;
        c.save();
        c.translate(this.W * 0.2, roofH);
        const deckBot = this.sy(6.2);
        const deckTop = this.sy(8.0);
        c.fillStyle = '#0b1220';
        c.fillRect(-this.W * 0.2, deckTop, this.W * 1.4, deckBot - deckTop);
        c.fillStyle = 'rgba(122,145,178,0.14)';
        c.fillRect(-this.W * 0.2, deckBot - 2, this.W * 1.4, 2);
        const deckL = -this.W * 0.2;
        const deckW = this.W * 1.4;
        const deckH = (deckBot - deckTop) * 0.9;
        for (let s = 0; s < 2; s++) {
          c.fillStyle = s ? 'rgba(255,226,178,0.35)' : 'rgba(170,190,220,0.12)';
          for (const d of DECK_DOTS) {
            if ((d.c > 0.7 ? 1 : 0) !== s) continue;
            c.fillRect(deckL + d.a * deckW, deckTop + d.b * deckH, 1.6, 1.6);
          }
        }
        // roof lip
        c.fillStyle = '#080e18';
        c.fillRect(-this.W * 0.2, deckTop - this.H * 0.05, this.W * 1.4, this.H * 0.05);
        c.fillStyle = 'rgba(200,215,240,0.10)';
        c.fillRect(-this.W * 0.2, deckTop - this.H * 0.05, this.W * 1.4, 1.5);
        c.restore();
      };
      const L = this.getLayer('deck', wCss, hCss, () => {
        // virtual camera: sy(y) = (8 - y) * LAYER_REF
        this.cam = { x: 0, y: 8.0 - this.H / (2 * LAYER_REF), scale: LAYER_REF, shake: 0 };
        paint();
      });
      if (L) {
        const w = L.w * r;
        const h = L.h * r;
        this.blitBand(L, -off * 0.3 - this.W * 0.2 * r, this.sy(8.0) - roofH * r, w, h);
      } else {
        // direct path: paint() draws in layer-local coords (origin shifted by
        // 0.2 W and the roof lip), so undo that shift and apply the parallax
        ctx.save();
        ctx.translate(-this.W * 0.2 - off * 0.3, -roofH);
        paint();
        ctx.restore();
      }
    }

    // ---- floodlight masts behind the main stand (world-anchored: dynamic)
    ctx.save();
    ctx.translate(-off * 0.3, 0);
    for (const tx of [-19, -3, 14, 29]) {
      const x = this.sx(tx);
      if (x < -this.W * 0.3 || x > this.W * 1.3) continue;
      const top = this.H * 0.06;
      const bot = this.sy(2.2);
      const gg = ctx.createLinearGradient(x, top, x, bot);
      gg.addColorStop(0, 'rgba(120,138,160,0.20)');
      gg.addColorStop(1, 'rgba(120,138,160,0.04)');
      ctx.strokeStyle = gg;
      ctx.lineWidth = Math.max(2, this.px(0.09));
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x + this.px(0.35), bot);
      ctx.stroke();
      // lamp array
      ctx.fillStyle = 'rgba(255,232,190,0.85)';
      for (let i = 0; i < 5; i++) ctx.fillRect(x - 9 + i * 4.5, top - 4, 3, 3);
      for (let i = 0; i < 4; i++) ctx.fillRect(x - 7 + i * 4.5, top + 1, 3, 3);
      const gl = ctx.createRadialGradient(x, top, 0, x, top, this.px(3.4));
      gl.addColorStop(0, 'rgba(255,220,165,0.22)');
      gl.addColorStop(0.45, 'rgba(255,208,150,0.07)');
      gl.addColorStop(1, 'rgba(255,200,140,0)');
      ctx.fillStyle = gl;
      ctx.fillRect(x - this.px(3.4), top - this.px(3.4), this.px(6.8), this.px(6.8));
    }
    ctx.restore();

    // ---- main grandstand + crowd (cached band; the crowd layout, tiers and
    // wall are static for a canvas size)
    {
      const wCss = this.W * 1.4;
      const hCss = (3.5 - 0.7) * LAYER_REF + 4;
      const paint = (): void => {
        const c = this.ctx;
        c.save();
        c.translate(this.W * 0.2, 0);
        const baseY = this.sy(1.35);
        const topY = this.sy(3.5);
        const bodyH = baseY - topY;
        const wg = c.createLinearGradient(0, topY, 0, baseY);
        wg.addColorStop(0, '#1a2436');
        wg.addColorStop(0.55, '#141d2b');
        wg.addColorStop(1, '#0e1621');
        c.fillStyle = wg;
        c.fillRect(-this.W * 0.2, topY, this.W * 1.4, bodyH);
        // tiers
        const tiers = 6;
        const tierH = bodyH / tiers;
        for (let i = 0; i < tiers; i++) {
          const y = topY + i * tierH;
          c.fillStyle = i % 2 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.10)';
          c.fillRect(-this.W * 0.2, y, this.W * 1.4, tierH);
          c.fillStyle = 'rgba(178,198,224,0.09)';
          c.fillRect(-this.W * 0.2, y + tierH - 1.5, this.W * 1.4, 1.5);
        }
        // crowd: precomputed layout, one fillStyle per tone bucket (W.280 7.3)
        for (let k = 0; k < CROWD_STYLES.length; k++) {
          const [style, big] = CROWD_STYLES[k];
          c.fillStyle = style;
          const sz = big ? 2.2 : 1.8;
          for (const d of CROWD_DOTS) {
            if (d.bucket !== k) continue;
            c.fillRect(-this.W * 0.2 + d.a * this.W * 1.4, topY + d.b * bodyH * 0.94, sz, sz);
          }
        }
        // front wall + rail
        const wallTop = this.sy(1.35);
        const wallBot = this.sy(0.7);
        c.fillStyle = '#0b1220';
        c.fillRect(-this.W * 0.2, wallTop, this.W * 1.4, wallBot - wallTop);
        c.fillStyle = 'rgba(190,208,232,0.14)';
        c.fillRect(-this.W * 0.2, wallTop, this.W * 1.4, 2);
        c.fillStyle = 'rgba(0,0,0,0.25)';
        c.fillRect(-this.W * 0.2, wallBot - 3, this.W * 1.4, 3);
        c.restore();
      };
      const L = this.getLayer('stand', wCss, hCss, () => {
        // virtual camera: sy(y) = (3.5 - y) * LAYER_REF
        this.cam = { x: 0, y: 3.5 - this.H / (2 * LAYER_REF), scale: LAYER_REF, shake: 0 };
        paint();
      });
      if (L) {
        this.blitBand(L, -off * 0.4 - this.W * 0.2 * r, this.sy(3.5), L.w * r, L.h * r);
      } else {
        ctx.save();
        ctx.translate(-this.W * 0.2 - off * 0.4, 0);
        paint();
        ctx.restore();
      }
    }

    // ad board behind the runway: a periodic hoarding band (period = one
    // repeat). One layer holds as many repeats as the screen needs, and the
    // parallax shift is wrapped by the blit; the text and blocks are painted
    // once, not 16 times a frame (W.280 7.3).
    {
      const adText = 'VAULTR  ·  POLE VAULT';
      const adHRef = Math.max(14, this.px(0.7));
      const adHref = Math.max(14, 0.7 * LAYER_REF);
      if (this.canLayer()) {
        // measure the repeat at the layer's own font (the layer paints at REF)
        ctx.font = `600 ${Math.round(adHref * 0.42)}px "Barlow Condensed", sans-serif`;
        const pitch = Math.max(150, ctx.measureText(adText).width + 34);
        const cols = Math.max(1, Math.ceil(this.W / pitch));
        const tileW = pitch * cols;
        const adL = this.getLayer(`ad|${Math.round(pitch)}|${cols}`, tileW, adHref, () => {
          const lc = this.ctx;
          lc.fillStyle = PAL.ad;
          lc.fillRect(0, 0, tileW, adHref);
          lc.fillStyle = 'rgba(255,255,255,0.045)';
          for (let i = 0; i < cols; i++) lc.fillRect(i * pitch + 30, 6, 74, adHref - 12);
          lc.fillStyle = 'rgba(232,201,106,0.18)';
          lc.font = `600 ${Math.round(adHref * 0.42)}px "Barlow Condensed", sans-serif`;
          lc.textAlign = 'center';
          for (let i = 0; i < cols; i++) lc.fillText(adText, i * pitch + 67, adHref * 0.66);
        });
        if (adL) this.blitBand(adL, -off * 0.6, this.sy(0.76), adL.w * r, adHref * r);
      } else {
        ctx.save();
        ctx.translate(-off * 0.6, 0);
        // sit the hoarding on the ground line (y≈0.06) so its lettering is not
        // swallowed by the track drawn after the stands
        const adY = this.sy(0.76);
        ctx.font = `600 ${Math.round(adHRef * 0.42)}px "Barlow Condensed", sans-serif`;
        // pitch follows the measured wordmark so repeats never collide at any zoom
        const pitch = Math.max(150, ctx.measureText(adText).width + 34);
        ctx.fillStyle = PAL.ad;
        ctx.fillRect(0, adY, this.W, adHRef);
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        for (let i = -2; i < 16; i++) ctx.fillRect(i * pitch + 30, adY + 6, 74, adHRef - 12);
        ctx.fillStyle = 'rgba(232,201,106,0.18)';
        ctx.textAlign = 'center';
        for (let i = -2; i < 16; i++) ctx.fillText(adText, i * pitch + 67, adY + adHRef * 0.66);
        ctx.restore();
      }
    }

    // floodlight towers (world-anchored: dynamic)
    for (const tx of [-14, 8, 26]) {
      const x = this.sx(tx) - off * 0.25;
      if (x < -this.W * 0.3 || x > this.W * 1.3) continue;
      const top = this.sy(9.2);
      const bot = this.sy(1.2);
      ctx.strokeStyle = 'rgba(160,178,200,0.16)';
      ctx.lineWidth = Math.max(2, this.px(0.07));
      ctx.beginPath();
      ctx.moveTo(x, bot);
      ctx.lineTo(x + this.px(0.3), top);
      ctx.stroke();
      // a head frame with a lamp bank, so a distant tower reads as a floodlight
      // instead of a bare second upright standing beside the standards
      const hx = x + this.px(0.3);
      const headW = Math.max(9, this.px(0.75));
      const headH = Math.max(6, this.px(0.42));
      ctx.strokeStyle = 'rgba(160,178,200,0.2)';
      ctx.lineWidth = Math.max(1.5, this.px(0.045));
      ctx.beginPath();
      ctx.moveTo(hx - headW / 2, top + headH);
      ctx.lineTo(hx + headW / 2, top + headH);
      ctx.lineTo(hx + headW / 2, top);
      ctx.lineTo(hx - headW / 2, top);
      ctx.closePath();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,224,174,0.75)';
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 2; j++) {
          ctx.fillRect(hx - headW / 2 + 2 + i * (headW / 3), top + 1.5 + j * (headH / 2), Math.max(2, headW / 4.5), Math.max(1.5, headH / 3.4));
        }
      }
      const gl = this.ctx.createRadialGradient(x, top, 0, x, top, this.px(2.4));
      gl.addColorStop(0, 'rgba(255,218,160,0.16)');
      gl.addColorStop(1, 'rgba(255,218,160,0)');
      ctx.fillStyle = gl;
      ctx.fillRect(x - this.px(2.4), top - this.px(2.4), this.px(4.8), this.px(4.8));
    }
  }

  private drawGround(f: Frame): void {
    const ctx = this.ctx;
    const y0 = this.sy(0);
    const g = ctx.createLinearGradient(0, y0, 0, this.H);
    g.addColorStop(0, '#20303f');
    g.addColorStop(0.25, PAL.track);
    g.addColorStop(1, '#4a2820');
    ctx.fillStyle = g;
    ctx.fillRect(0, y0, this.W, this.H - y0);

    // runway band with a soft top edge
    const runTop = this.sy(0.06);
    ctx.fillStyle = PAL.runway;
    ctx.fillRect(0, runTop, this.W, this.px(0.34));
    ctx.fillStyle = PAL.runwayLight;
    ctx.fillRect(0, runTop, this.W, Math.max(1, this.px(0.03)));
    ctx.fillStyle = 'rgba(0,0,0,0.16)';
    ctx.fillRect(0, runTop + this.px(0.34), this.W, Math.max(1, this.px(0.02)));

    // flat foreground: the track in front of the runway, no depth lines
    const fg = ctx.createLinearGradient(0, this.sy(-0.32), 0, this.H);
    fg.addColorStop(0, 'rgba(64,34,27,0.0)');
    fg.addColorStop(1, 'rgba(58,30,24,0.5)');
    ctx.fillStyle = fg;
    ctx.fillRect(0, this.sy(-0.32), this.W, this.H - this.sy(-0.32));

    // metric tape along the runway
    const tapeY = this.sy(0.075);
    ctx.fillStyle = 'rgba(240,234,219,0.72)';
    ctx.fillRect(0, tapeY, this.W, Math.max(1.5, this.px(0.035)));
    ctx.fillStyle = 'rgba(20,26,36,0.55)';
    const startX = Math.floor(this.cam.x - this.W / this.cam.scale / 2);
    for (let m = startX; m < startX + this.W / this.cam.scale + 2; m++) {
      const x = this.sx(m);
      const big = m % 5 === 0;
      ctx.fillRect(x, tapeY, Math.max(1, this.px(big ? 0.02 : 0.01)), this.px(big ? 0.07 : 0.045));
    }

    // start line
    const sx = this.sx(C.START_X);
    ctx.fillStyle = 'rgba(240,234,219,0.4)';
    ctx.fillRect(sx - this.px(0.02), this.sy(0.1), this.px(0.04), this.px(0.22));

    // shadow under the athlete
    if (f.stage === 'run') {
      const h = clamp(1 - (f.root.y - 1) / 2, 0.2, 1);
      const gx = this.sx(f.root.x);
      const gy = this.sy(0.02);
      const rg = ctx.createRadialGradient(gx, gy, 0, gx, gy, this.px(0.6));
      rg.addColorStop(0, `rgba(0,0,0,${0.36 * h})`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.ellipse(gx, gy, this.px(0.62), this.px(0.12), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawPit(f: Frame): void {
    // W.280 7.3: the mat is a cached layer at LAYER_REF, blitted at the camera's
    // scale and position. It is camera-independent in metre space, so it is
    // rebuilt only on resize. While the foam is dented (the body is sinking in,
    // about 0.3 s) the dent makes the top edge path dynamic: draw directly then.
    const dent = clamp(f.matDent, 0, MAT_DENT_MAX);
    if (dent <= 0.001) {
      const wCss = 2 * C.MAT_HALF * LAYER_REF + 2;
      const hCss = (C.MAT_TOP + 0.04) * LAYER_REF + 2;
      const L = this.getLayer('pit', wCss, hCss, () => {
        // virtual camera: sx(worldX) = (worldX - x0) * LAYER_REF, sy(y) = (MAT_TOP - y) * LAYER_REF
        this.cam = {
          x: C.MAT_X - C.MAT_HALF + this.W / (2 * LAYER_REF),
          y: C.MAT_TOP - this.H / (2 * LAYER_REF),
          scale: LAYER_REF,
          shake: 0,
        };
        this.paintPit(f);
      });
      if (L) {
        const r = this.cam.scale / LAYER_REF;
        this.ctx.drawImage(L.c as CanvasImageSource, this.sx(C.MAT_X - C.MAT_HALF), this.sy(C.MAT_TOP), L.w * r, L.h * r);
        return;
      }
    }
    this.paintPit(f);
  }

  /** The pit as a direct draw (also the paint routine of the cached layer). */
  private paintPit(f: Frame): void {
    const ctx = this.ctx;
    const x0 = this.sx(C.MAT_X - C.MAT_HALF);
    const x1 = this.sx(C.MAT_X + C.MAT_HALF);
    const top = this.sy(C.MAT_TOP);
    const bottom = this.sy(0);
    if (x1 < -40 || x0 > this.W + 40) return;
    const r = Math.min(10, this.px(0.09));
    const w = x1 - x0;

    // PASS W.90: THE MAT'S DRAWN TOP DIPS UNDER THE BODY. The dent is the real
    // sink in metres, centred on the drawn pelvis, flat under the whole body and
    // eased back to the mat's own top by 1.45 m - the same profile the rig's
    // foot targets use, so the feet stand on the foam the player sees. It
    // follows the body's lowest skin (the sim owns that), so the body reads as
    // sinking into the foam and never clips through the surface.
    const dent = clamp(f.matDent, 0, MAT_DENT_MAX);
    const worldX = (px: number): number => (px - this.W / 2) / this.cam.scale + this.cam.x;
    const dipAt = (px: number): number =>
      dent > 0.001 ? this.px(dent * matDentProfile(worldX(px) - f.root.x)) : 0;
    const SEGS = 60;

    // contact shadow on the track
    ctx.fillStyle = 'rgba(6,10,16,0.34)';
    ctx.fillRect(x0 + this.px(0.06), bottom - this.px(0.025), w - this.px(0.12), this.px(0.045));

    // padded body: one side profile in the pad teal, which separates it from
    // the sponsor hoarding standing behind it
    const g = ctx.createLinearGradient(x0, top, x1, top);
    g.addColorStop(0, PAL.matSide);
    g.addColorStop(0.35, PAL.mat);
    g.addColorStop(1, PAL.matSide);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(x0, top + dipAt(x0));
    for (let i = 1; i <= SEGS; i++) {
      const px = lerp(x0, x1, i / SEGS);
      ctx.lineTo(px, top + dipAt(px));
    }
    ctx.lineTo(x1, bottom);
    ctx.lineTo(x0, bottom);
    ctx.closePath();
    ctx.fill();

    // dark plinth along the track
    const plinth = Math.max(5, this.px(0.13));
    ctx.fillStyle = 'rgba(8,16,22,0.55)';
    roundRect(ctx, x0, bottom - plinth, w, plinth, r);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.fillRect(x0 + this.px(0.04), bottom - plinth, w - this.px(0.08), Math.max(1, this.px(0.012)));

    // landing surface: a thick light foam rim that actually gives under the
    // body. The band follows the dip at a constant thickness, so a 0.25 m sink
    // cannot invert it.
    const rimH = Math.max(6, this.px(0.13));
    ctx.fillStyle = PAL.matTop;
    ctx.beginPath();
    for (let i = 0; i <= SEGS; i++) {
      const px = lerp(x0, x1, i / SEGS);
      ctx.lineTo(px, top + dipAt(px));
    }
    for (let i = SEGS; i >= 0; i--) {
      const px = lerp(x0, x1, i / SEGS);
      ctx.lineTo(px, top + dipAt(px) + rimH);
    }
    ctx.closePath();
    ctx.fill();
    // the rim's lit lip follows the dip, so the compressed foam still catches light
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = Math.max(1, this.px(0.02));
    ctx.beginPath();
    ctx.moveTo(x0, top + dipAt(x0));
    for (let i = 1; i <= SEGS; i++) {
      const px = lerp(x0, x1, i / SEGS);
      ctx.lineTo(px, top + dipAt(px) + this.px(0.014));
    }
    ctx.stroke();
    if (dent > 0.005) {
      const dx = this.sx(f.root.x);
      const dw = this.px(0.95);
      const depth = clamp(dent / MAT_DENT_MAX, 0, 1);
      const dd = Math.max(2, this.px(0.5 * dent + 0.02));
      const dy = top + dipAt(dx) + this.px(0.012);
      const gd = ctx.createRadialGradient(dx, dy, 0, dx, dy, dw);
      gd.addColorStop(0, `rgba(6,16,20,${0.28 + 0.22 * depth})`);
      gd.addColorStop(0.7, `rgba(6,16,20,${0.12 + 0.1 * depth})`);
      gd.addColorStop(1, 'rgba(6,16,20,0)');
      ctx.fillStyle = gd;
      ctx.beginPath();
      ctx.ellipse(dx, dy, dw, dd, 0, 0, Math.PI * 2);
      ctx.fill();
      // the foam's crease catches the light on its far side
      ctx.strokeStyle = `rgba(255,255,255,${0.08 + 0.1 * depth})`;
      ctx.lineWidth = Math.max(1, this.px(0.014));
      ctx.beginPath();
      ctx.ellipse(dx, dy, dw * 0.86, dd * 0.8, 0, Math.PI * 0.05, Math.PI * 0.95);
      ctx.stroke();
    }

    // seams between foam blocks
    ctx.strokeStyle = 'rgba(6,12,18,0.22)';
    ctx.lineWidth = 1.5;
    for (let i = 1; i < 6; i++) {
      const x = lerp(x0, x1, i / 6);
      ctx.beginPath();
      ctx.moveTo(x, top + dipAt(x) + this.px(0.16));
      ctx.lineTo(x, bottom - plinth);
      ctx.stroke();
    }

    // cased end caps
    const capW = Math.max(3, this.px(0.05));
    for (const ex of [x0, x1 - capW]) {
      ctx.fillStyle = '#2b3a44';
      ctx.fillRect(ex, top + dipAt(ex), capW, bottom - (top + dipAt(ex)));
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(ex, top + dipAt(ex), Math.max(1, this.px(0.012)), bottom - (top + dipAt(ex)));
    }

    // small maker tag low on the near end, not a sponsor band across the face;
    // below a few pixels of letter height it would read as a smudge, so skip it
    const tagW = this.px(1.05);
    const tagShown = this.px(0.115) >= 5;
    const tagH = Math.max(8, this.px(0.2));
    const tagX = x0 + this.px(0.22);
    const tagY = top + this.px(0.28);
    if (tagShown) {
      ctx.fillStyle = 'rgba(8,16,22,0.4)';
      roundRect(ctx, tagX, tagY, tagW, tagH, 3);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.32)';
      ctx.font = `600 ${Math.max(7, this.px(0.115))}px "Barlow Condensed", sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('VAULTR', tagX + this.px(0.1), tagY + tagH / 2);
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'start';
    }

    void f;
  }

  private drawBox(f: Frame): void {
    const ctx = this.ctx;
    const x0 = this.sx(-0.18);
    const x1 = this.sx(0.62);
    const yTop = this.sy(0.0);
    const yBack = this.sy(-0.3);
    if (x1 < -50 || x0 > this.W + 50) return;

    // recessed interior
    ctx.beginPath();
    ctx.moveTo(x0, yTop);
    ctx.lineTo(x1 - this.px(0.1), yTop);
    ctx.lineTo(x1, yBack);
    ctx.lineTo(x0 + this.px(0.12), yBack);
    ctx.closePath();
    const g = ctx.createLinearGradient(x0, yTop, x1, yBack);
    g.addColorStop(0, '#2a2f36');
    g.addColorStop(1, '#0c1118');
    ctx.fillStyle = g;
    ctx.fill();

    // the planted pole presses the pad in as it lands: a dark squash that
    // recovers, so the equipment's only other contact is not inert
    const press = clamp(f.boxDent, 0, 1);
    if (press > 0.01) {
      const px = this.sx(C.BOX_X);
      const py = this.sy(C.BOX_Y);
      const rg = ctx.createRadialGradient(px, py, 0, px, py, this.px(0.3));
      rg.addColorStop(0, `rgba(4,8,12,${0.55 * press})`);
      rg.addColorStop(1, 'rgba(4,8,12,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.ellipse(px, py, this.px(0.3), Math.max(2, this.px(0.05) * press), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // metal rim
    ctx.strokeStyle = PAL.metal;
    ctx.lineWidth = Math.max(2, this.px(0.035));
    ctx.beginPath();
    ctx.moveTo(x0, yTop);
    ctx.lineTo(x1 - this.px(0.1), yTop);
    ctx.lineTo(x1, yBack);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = Math.max(1, this.px(0.012));
    ctx.beginPath();
    ctx.moveTo(x0, yTop + 2);
    ctx.lineTo(x1 - this.px(0.1), yTop + 2);
    ctx.stroke();

    // stop board
    ctx.fillStyle = '#3d4652';
    ctx.fillRect(x1 - this.px(0.06), yBack, this.px(0.08), Math.max(4, this.px(0.16)));
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(x1 - this.px(0.055), yBack, Math.max(1, this.px(0.02)), Math.max(4, this.px(0.16)));

    // plant marker glow
    if (f.stage === 'run' && f.carry > 0.55) {
      const a = 0.25 + 0.35 * Math.sin(this.time * 7);
      ctx.fillStyle = `rgba(232,201,106,${clamp(a, 0, 0.5)})`;
      ctx.beginPath();
      ctx.ellipse(this.sx(C.BOX_X), yTop, this.px(0.2), this.px(0.05), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawStandards(f: Frame, barGlow?: SceneExtras['barGlow']): void {
    const ctx = this.ctx;
    const bx = this.sx(C.BAR_X);
    if (bx < -this.W * 0.4 || bx > this.W * 1.4) return;
    const groundY = this.sy(0);
    const postTop = this.sy(C.BAR_H + 0.52);
    const postW = Math.max(5, this.px(0.075));

    // A side-on view looks straight down the crossbar: the near and far
    // standards line up into one upright, with the bar seen across the peg.
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.beginPath();
    ctx.ellipse(bx, groundY + 2, this.px(0.3), this.px(0.08), 0, 0, Math.PI * 2);
    ctx.fill();
    // base plate
    ctx.fillStyle = '#333d4a';
    roundRect(ctx, bx - this.px(0.17), groundY - this.px(0.09), this.px(0.34), this.px(0.1), 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(bx - this.px(0.17), groundY - this.px(0.09), this.px(0.34), Math.max(1, this.px(0.014)));
    // upright
    const g = ctx.createLinearGradient(bx - postW / 2, 0, bx + postW / 2, 0);
    g.addColorStop(0, '#3f4a58');
    g.addColorStop(0.42, PAL.metal);
    g.addColorStop(0.72, '#a7b3c2');
    g.addColorStop(1, '#4f5a68');
    ctx.fillStyle = g;
    ctx.fillRect(bx - postW / 2, postTop, postW, groundY - postTop);
    // height markers around the bar
    ctx.strokeStyle = 'rgba(20,28,38,0.35)';
    ctx.lineWidth = 1;
    for (let h = C.BAR_H - 0.5; h < C.BAR_H + 0.45; h += 0.1) {
      const my = this.sy(h);
      ctx.beginPath();
      ctx.moveTo(bx - postW * 0.5, my);
      ctx.lineTo(bx + postW * 0.5, my);
      ctx.stroke();
    }
    // bar rest peg sticking towards the camera
    ctx.fillStyle = '#39424f';
    ctx.fillRect(bx - this.px(0.055), this.sy(C.BAR_H) - this.px(0.018), this.px(0.11), Math.max(3, this.px(0.04)));
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(bx - this.px(0.055), this.sy(C.BAR_H) - this.px(0.018), this.px(0.11), Math.max(1, this.px(0.012)));

    // the clear/miss/new-bar confirmation: a soft halo on the crossbar, at
    // the bar's own height (a knocked bar carries the ember down with it)
    if (barGlow && barGlow.k > 0.01) {
      const gy = this.sy(f.barHit ? f.barY : C.BAR_H);
      const rgb = barGlow.tone === 'miss' ? '255,91,74' : '232,201,106';
      const a = clamp(barGlow.k, 0, 1);
      const halo = ctx.createRadialGradient(bx, gy, 0, bx, gy, this.px(0.8));
      halo.addColorStop(0, `rgba(${rgb},${(0.5 * a).toFixed(3)})`);
      halo.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = halo;
      ctx.fillRect(bx - this.px(0.9), gy - this.px(0.55), this.px(1.8), this.px(1.1));
      ctx.strokeStyle = `rgba(${rgb},${(0.45 * a).toFixed(3)})`;
      ctx.lineWidth = Math.max(2, this.px(0.025));
      ctx.beginPath();
      ctx.arc(bx, gy, this.px(0.3 + 0.14 * (1 - a)), 0, Math.PI * 2);
      ctx.stroke();
    }

    // crossbar: perpendicular to the runway, so it reads as a short bar resting
    // across the peg instead of a beam running along the runway
    const halfBar = this.px(C.STAND_W);
    const y = this.sy(C.BAR_H);
    const drawBar = (bx0: number, by0: number, tilt: number, alpha: number): void => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(bx0, by0);
      ctx.rotate(tilt);
      const sag = this.px(0.008);
      ctx.strokeStyle = PAL.bar;
      ctx.lineWidth = Math.max(3, this.px(0.05));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-halfBar, sag);
      ctx.quadraticCurveTo(0, sag + this.px(0.018), halfBar, sag);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = Math.max(1, this.px(0.013));
      ctx.beginPath();
      ctx.moveTo(-halfBar, sag - this.px(0.012));
      ctx.quadraticCurveTo(0, sag + this.px(0.004), halfBar, sag - this.px(0.012));
      ctx.stroke();
      ctx.restore();
    };
    if (!f.barHit) {
      // a brush past the bar shakes it: decayed in the sim, driven by how close
      // the body came, so a near miss reads as a physical touch
      const wob = f.barWobble;
      const shake = wob > 0.01 ? Math.sin(f.time * 47) * wob : 0;
      drawBar(bx + this.px(0.018 * shake), y + this.px(0.03 * shake), shake * 0.05, 1);
      if (wob > 0.25) {
        const k = (wob - 0.25) / 0.75;
        ctx.fillStyle = `rgba(255,255,255,${0.12 * k})`;
        ctx.beginPath();
        ctx.ellipse(bx, y, this.px(0.34), this.px(0.16), 0, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // the knocked bar is simulated: height and tumble come from the sim
      drawBar(bx, this.sy(f.barY), f.barRot, 1);
      const by = this.sy(f.barY);
      if (f.barY < C.MAT_TOP + 0.2) {
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.beginPath();
        ctx.ellipse(bx, by + this.px(0.06), this.px(0.4), this.px(0.045), 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawPole(f: Frame, ex: SceneExtras): void {
    const ctx = this.ctx;
    const N = 26;
    // W.170c: no clamp: the drawn bend may be up to 2 cm past straight and
    // polePath draws that as the reversed bow (a real pole whips past straight).
    const bend = f.bend;
    const tip = f.tip;
    const hand = f.poleHand;
    // both the released pole's topple and its unbending are simulated now, so
    // this is just the drawn state (no renderer-side timeline)
    const bendVis = bend;
    const path = polePath(tip, hand, bendVis, N);
    const pts = path.pts;
    // extension past the top hand: the pole above the hands is the same piece
    // of pole, so it continues the arc instead of hooking off on a tangent.
    // Kept in a separate point list so the grip bands stay indexed to the
    // box→hand path and mark the actual hands.
    const topPts = poleTop(tip, hand, bendVis, f.poleAbove ?? C.POLE_ABOVE, 5);
    const strokePts = [...pts, ...topPts.slice(1)];

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // ground shadow: project the pole onto whatever surface is under it. A pole
    // three metres up should not look pasted on the scene.
    const gshadow: Vec[] = [];
    for (const p of strokePts) {
      const floor = this.surfaceY(p.x);
      const h = Math.max(0, p.y - floor);
      gshadow.push({ x: p.x + h * 0.16, y: floor });
    }
    ctx.save();
    ctx.translate(0, this.px(0.06));
    ctx.strokeStyle = 'rgba(0,0,0,0.2)';
    ctx.lineWidth = Math.max(3, this.px(0.11));
    strokePath(ctx, gshadow, this);
    ctx.strokeStyle = 'rgba(0,0,0,0.1)';
    ctx.lineWidth = Math.max(5, this.px(0.2));
    strokePath(ctx, gshadow, this);
    ctx.restore();
    // contact darkening along the pole's own line
    ctx.strokeStyle = 'rgba(0,0,0,0.2)';
    ctx.lineWidth = Math.max(3.5, this.px(0.072));
    strokePath(ctx, strokePts, this);
    // body
    ctx.strokeStyle = PAL.pole;
    ctx.lineWidth = Math.max(2.6, this.px(0.05));
    strokePath(ctx, strokePts, this);
    // highlight
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = Math.max(1, this.px(0.016));
    strokeOffset(ctx, strokePts, this, this.px(0.018));
    // dark edge
    ctx.strokeStyle = 'rgba(143,124,74,0.45)';
    ctx.lineWidth = Math.max(1, this.px(0.01));
    strokeOffset(ctx, strokePts, this, -this.px(0.026));

    // grip tape bands
    const bandU = [1 - C.GRIP_GAP / C.GRIP, 1];
    for (const u of bandU) {
      const p = polePointOn(path, clamp(u, 0, 0.999));
      ctx.strokeStyle = 'rgba(40,44,52,0.65)';
      ctx.lineWidth = Math.max(2, this.px(0.075));
      ctx.beginPath();
      ctx.moveTo(this.sx(p.x) - 2, this.sy(p.y));
      ctx.lineTo(this.sx(p.x) + 2, this.sy(p.y));
      ctx.stroke();
    }
    // tip accent
    ctx.fillStyle = '#2b303a';
    ctx.beginPath();
    ctx.arc(this.sx(tip.x), this.sy(tip.y), Math.max(2, this.px(0.045)), 0, Math.PI * 2);
    ctx.fill();

    // subtle flex shimmer
    const shimmer = 0.05 + 0.04 * Math.sin(this.time * 9 + 1.2);
    ctx.strokeStyle = `rgba(255,244,206,${shimmer})`;
    ctx.lineWidth = Math.max(1, this.px(0.1));
    strokePath(ctx, strokePts, this);
    ctx.restore();

    void ex;
  }

  private drawTrail(f: Frame, ex: SceneExtras): void {
    if (ex.trail.length < 2) return;
    const ctx = this.ctx;
    ctx.save();
    // W.280 7.3: ONE path for the whole trail (was 6 alpha buckets / up to 70
    // discs): a single linear gradient along the trail fades its tail toward
    // the head in one fill.
    const n = ex.trail.length;
    const s = Math.max(1, this.px(0.045));
    const p0 = ex.trail[0];
    const p1 = ex.trail[n - 1];
    const g = ctx.createLinearGradient(this.sx(p0.x), this.sy(p0.y), this.sx(p1.x), this.sy(p1.y));
    g.addColorStop(0, 'rgba(232,201,106,0.02)');
    g.addColorStop(1, 'rgba(232,201,106,0.28)');
    ctx.fillStyle = g;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = ex.trail[i];
      const x = this.sx(p.x);
      const y = this.sy(p.y);
      ctx.moveTo(x + s, y);
      ctx.arc(x, y, s, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.restore();
    void f;
  }

  // ------------------------------------------------------------- athlete --

  /** W.280 7.2: the athlete's rig for `f`, built at most once per frame. The
   *  game asks for it before the camera update and the draw then reuses it. */
  athleteRig(f: Frame): Rig {
    if (this.pendingRig && this.pendingRig.f === f) return this.pendingRig.rig;
    const rig = this.buildAthleteRig(f);
    this.pendingRig = { f, rig };
    return rig;
  }

  private buildAthleteRig(f: Frame): Rig {
    if (f.stage === 'run' && this.prevStage !== 'run') {
      this.prevElbowN = undefined;
      this.prevElbowF = undefined;
      this.rigState.hn = undefined;
      this.rigState.hf = undefined;
      this.rigState.hnPrev = undefined;
      this.rigState.hfPrev = undefined;
      this.prevElbowDirN = undefined;
      this.prevElbowDirF = undefined;
    }
    if (this.prevStage !== undefined && this.prevStage !== f.stage && this.prevJoints && this.prevFrame) {
      this.seamRef = { stage: this.prevStage, pose: this.prevJoints, root: this.prevFrame.root, up: this.prevFrame.up, fwd: this.prevFrame.fwd, curl: this.prevFrame.curl };
    }
    this.prevFrame = f;
    this.prevStage = f.stage;
    // W.147: ONE PERSISTENT RIG STATE. The audit found this call built a fresh
    // object every frame, so buildRig's drawn-hand guard (its hn/hf state) could
    // never run in play. The game now owns one state object, updated in place.
    const havePrev = !!(this.prevElbowN && this.prevElbowF);
    if (havePrev) {
      this.rigState.n = this.prevElbowN!;
      this.rigState.f = this.prevElbowF!;
      this.rigState.dn = this.prevElbowDirN;
      this.rigState.df = this.prevElbowDirF;
    } else if (this.seamRef) {
      this.rigState.n = f.root;
      this.rigState.f = f.root;
    }
    this.rigState.seam = this.seamRef;
    const rig = buildRig(f, havePrev || this.seamRef ? this.rigState : undefined);
    // W.473: the rig state (seam pose, elbow chain) is the BASE pipeline's pose; the drawing
    // keeps rig.j (the solver's copy) and the gates read drawnJoints.
    this.drawnJoints = rig.j as unknown as Record<string, { x: number; y: number }>;
    const jb = (rig.jBase ?? rig.j) as unknown as Record<string, { x: number; y: number }>;
    this.prevJoints = jb;
    this.prevElbowN = jb.elbowN as { x: number; y: number };
    this.prevElbowF = jb.elbowF as { x: number; y: number };
    this.prevElbowDirN = norm2(jb.elbowN as { x: number; y: number }, jb.shoulderN as { x: number; y: number });
    this.prevElbowDirF = norm2(jb.elbowF as { x: number; y: number }, jb.shoulderF as { x: number; y: number });
    this.side = rig.front;
    return rig;
  }

  private drawAthlete(f: Frame, ex: SceneExtras): void {
    const rig = this.athleteRig(f);
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // ground shadow during the vault: cast onto the surface actually below the
    // athlete (the track over the runway, the mat over the pit), pushed along the
    // light and softer with height
    if (f.stage !== 'run') {
      const floor = this.surfaceY(f.root.x);
      const alt = Math.max(0, f.root.y - floor);
      const gx = this.sx(f.root.x + alt * 0.16);
      const gy = this.sy(floor + 0.012);
      const soft = 0.62 + alt * 0.22;
      const a = 0.34 * Math.exp(-alt / 4.2);
      const rg = ctx.createRadialGradient(gx, gy, 0, gx, gy, this.px(soft));
      rg.addColorStop(0, `rgba(0,0,0,${a})`);
      rg.addColorStop(0.6, `rgba(0,0,0,${a * 0.55})`);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.ellipse(gx, gy, this.px(soft), this.px(0.11 + alt * 0.012), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // the side nearer the camera goes on top, and it swaps when the chest rolls
    // past edge-on: at that moment both sides sit at the same depth, so the
    // hand-over is not visible (and the colours meet on the same mid tone)
    const last = this.side >= 0;
    // W.463: ONE occlusion owner for every stage (rig.armOrder): an arm that
    // overlaps the head disc and is nearer the camera along the view axis is
    // drawn AFTER the head; the other is drawn under it. The pole keeps its
    // dead band, ramp and want rule; run, air and land use a 0.01 m dead band
    // and the stage's seed order when there is no overlap. The same helper is
    // called by tools/drawnheadarm.ts, so the gate counts what is drawn.
    const ord = armOrder(this.poleOrd, Math.floor(f.phaseTime * 60 + 1e-6), rig.j, rig.fwd, rig.front, f.stage);
    this.lastArmOrder = ord;
    const over = (near: boolean): boolean => (near ? ord.overN : ord.overF);
    // W.463: three layers per arm. 0 = under the torso (the arm's base layer
    // when it is the far-from-camera arm, and the pole's "under" as before);
    // 1 = over the torso but under the hair/head (a camera-side arm in run,
    // air or land that the depth order puts behind the head -- it must not
    // jump behind the torso); 2 = over the head.
    const lateFar = f.stage === 'pole' && f.phaseTime > 0.48 && f.phaseTime < 0.82;
    const layer = (near: boolean): number => {
      // W.464 B: in the pole the camera-side arm (the `last` arm) is no longer
      // skipped when it is not over the head: it is drawn in the under-torso
      // layer, like the other arm there. The torso then covers its shoulder
      // seam; the over-torso-under-head layer put skin over the collar and the
      // jersey bottom instead (4.60 f300, f315 strips), so it is not used here.
      if (f.stage === 'pole') {
        if (over(near) || (lateFar && !near)) return 2;
        return 0;
      }
      if (over(near)) return 2;
      return near === last ? 1 : 0;
    };
    const lvF = layer(!last), lvN = layer(last);
    this.drawLeg(f, rig, !last);
    if (lvF === 0) this.drawArm(f, rig, !last);
    if (lvN === 0) this.drawArm(f, rig, last);
    this.drawTorso(f, rig);
    this.drawLeg(f, rig, last);
    this.drawShorts(rig, last);
    if (lvF === 1) this.drawArm(f, rig, !last);
    if (lvN === 1) this.drawArm(f, rig, last);
    this.drawHair(f, rig);
    this.drawHead(f, rig, true);
    if (lvF === 2) this.drawArm(f, rig, !last);
    if (lvN === 2) this.drawArm(f, rig, last);
    this.lastDrawnOver = {
      N: (last ? lvN : lvF) === 2,
      F: (last ? lvF : lvN) === 2,
    };
    this.lastArmLayer = { N: last ? lvN : lvF, F: last ? lvF : lvN };
    ctx.restore();
    void ex;
  }

  private skin(near: boolean): string {
    return this.pair(near, PAL.skin, PAL.farSkin);
  }

  /** A colour for a side of the body, cross-faded by the chest's roll: as the
   *  vaulter turns, `near` (the character's near side when upright) goes round
   *  the back and the other side comes forward. Both sides meet on the same
   *  mid tone exactly edge-on, so sweeping every palette entry with the same
   *  factor makes the roll read on the whole body (limbs, jersey, shorts,
   *  shoes, hair) instead of only on the bib. */
  private pair(near: boolean, nearCol: string, farCol: string): string {
    const key = (near ? 'n' : 'f') + nearCol + farCol;
    const hit = this.pc.get(key);
    if (hit !== undefined) return hit;
    const out = mix(nearCol, farCol, this.tone(near));
    this.pc.set(key, out);
    return out;
  }

  /** How much of the far palette a side has: 0 when it is the near side at the
   *  plant, 0.5 edge-on (both sides equally lit), 1 when it has rolled round
   *  to the far side at the top. */
  private tone(near: boolean): number {
    return near ? 0.5 - 0.5 * this.side : 0.5 + 0.5 * this.side;
  }

  private bodyPoint(rig: Rig, dx: number, dy: number): Vec {
    // the spine's arch: the same trail the rig bends the chest into, so the
    // drawn torso curves instead of staying a straight slab through the roll
    // W.178: the waist bow the rig adds through the fold, shaped to zero at the
    // pelvis and the chest so the torso keeps its two ends and only the middle
    // moves.
    const bow = (rig.spineBow ?? 0) * Math.sin(Math.PI * Math.min(1, Math.max(0, dy / 0.321)));
    const bend = bendBy(rig.curl, Math.max(0, dy)) - bow;
    return {
      x: rig.j.pelvis.x + rig.fwd.x * (dx + bend) + rig.up.x * dy,
      y: rig.j.pelvis.y + rig.fwd.y * (dx + bend) + rig.up.y * dy,
    };
  }

  private drawTorso(f: Frame, rig: Rig): void {
    const ctx = this.ctx;
    const j = rig.j;
    const up = rig.up;
    const fwd = rig.fwd;
    const w = (p: Vec): [number, number] => [this.sx(p.x), this.sy(p.y)];
    const hipN = w(j.hipN);
    const hipF = w(j.hipF);
    const waistN = w(this.bodyPoint(rig, 0.092, 0.15));
    const waistF = w(this.bodyPoint(rig, -0.092, 0.15));
    const chestN = w(this.bodyPoint(rig, 0.112, 0.34));
    const chestF = w(this.bodyPoint(rig, -0.112, 0.34));
    const shN = w(j.shoulderN);
    const shF = w(j.shoulderF);
    const neckN = w(this.bodyPoint(rig, 0.048, L.neckUp + 0.02));
    const neckF = w(this.bodyPoint(rig, -0.048, L.neckUp + 0.02));

    ctx.beginPath();
    ctx.moveTo(hipN[0], hipN[1]);
    ctx.quadraticCurveTo(waistN[0], waistN[1], chestN[0], chestN[1]);
    ctx.lineTo(shN[0], shN[1]);
    ctx.lineTo(neckN[0], neckN[1]);
    ctx.lineTo(neckF[0], neckF[1]);
    ctx.lineTo(shF[0], shF[1]);
    ctx.lineTo(chestF[0], chestF[1]);
    ctx.quadraticCurveTo(waistF[0], waistF[1], hipF[0], hipF[1]);
    ctx.closePath();

    // The vest is the biggest surface on the body, so its form shading has to
    // roll with the limbs: the lit rim moves from the near shoulder to the far
    // one as the chest turns, instead of staying on the same physical edge.
    const rimFar = mix(shade(PAL.jerseyFar, -0.12), shade(PAL.jersey, 0.14), this.tone(false));
    const rimNear = mix(shade(PAL.jersey, 0.14), shade(PAL.jerseyFar, -0.12), this.tone(true));
    const g = ctx.createLinearGradient(hipF[0], hipF[1], shN[0], shN[1]);
    g.addColorStop(0, rimFar);
    g.addColorStop(0.45, PAL.jersey);
    g.addColorStop(1, rimNear);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.32)';
    ctx.lineWidth = Math.max(1, this.px(0.012));
    ctx.stroke();

    // shoulder / chest form shadow, so the torso is not a flat slab
    ctx.save();
    ctx.clip();
    const sg = ctx.createRadialGradient(shN[0], shN[1], 0, shN[0], shN[1], this.px(0.55));
    sg.addColorStop(0, 'rgba(255,255,255,0.14)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, this.W, this.H);
    const dg = ctx.createLinearGradient(hipN[0], hipN[1], waistN[0], waistN[1]);
    dg.addColorStop(0, 'rgba(0,0,0,0.24)');
    dg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = dg;
    ctx.fillRect(0, 0, this.W, this.H);
    ctx.restore();

    // white side trim on both edges of the vest; the two alphas swap with the
    // roll so the bright trim travels round the body with the near side
    ctx.lineWidth = Math.max(1, this.px(0.014));
    for (const [pts, a] of [
      [[waistN, chestN, shN], 0.15 + 0.45 * (1 - this.tone(true))],
      [[waistF, chestF, shF], 0.15 + 0.45 * (1 - this.tone(false))],
    ] as [[[number, number], [number, number], [number, number]], number][]) {
      ctx.strokeStyle = `rgba(246,241,230,${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.quadraticCurveTo(pts[1][0], pts[1][1], pts[2][0], pts[2][1]);
      ctx.stroke();
    }

    // Bib, locked to the chest. Jerseys carry the number front and back, so it
    // squashes to a sliver as the chest passes edge-on but never blinks out:
    // the number is there for the whole vault and the *body's* shading sweep is
    // what reads as the turn.
    const bibFace = Math.abs(rig.front);
    const bib = this.bodyPoint(rig, 0.012 * rig.front, 0.29);
    ctx.save();
    ctx.translate(this.sx(bib.x), this.sy(bib.y));
    ctx.rotate(rig.bibAng);
    const bw = Math.max(1, this.px(0.13) * bibFace);
    const bh = this.px(0.092);
    ctx.fillStyle = 'rgba(250,246,236,0.95)';
    roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 2);
    ctx.fill();
    ctx.fillStyle = '#20293a';
    ctx.font = `700 ${Math.max(6, this.px(0.078))}px "Barlow Condensed", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.save();
    ctx.scale(Math.max(bibFace, 0.04), 1);
    ctx.fillText('07', 0, 0);
    ctx.restore();
    ctx.restore();
    void up;
    void fwd;
    void f;
  }

  // shorts are drawn after the legs so they always cover the top of the thighs
  private drawShorts(rig: Rig, near: boolean): void {
    const ctx = this.ctx;
    const w = (p: Vec): [number, number] => [this.sx(p.x), this.sy(p.y)];
    const waistN = w(this.bodyPoint(rig, 0.1, 0.17));
    const waistF = w(this.bodyPoint(rig, -0.1, 0.17));
    const hemN = w(this.bodyPoint(rig, 0.098, -0.16));
    const hemF = w(this.bodyPoint(rig, -0.098, -0.16));
    const crotch = w(this.bodyPoint(rig, 0, -0.2));

    ctx.beginPath();
    ctx.moveTo(waistN[0], waistN[1]);
    ctx.quadraticCurveTo(waistN[0] + (hemN[0] - waistN[0]) * 0.2, waistN[1] + (hemN[1] - waistN[1]) * 0.4, hemN[0], hemN[1]);
    ctx.quadraticCurveTo((hemN[0] + crotch[0]) / 2, crotch[1] + this.px(0.01), crotch[0], crotch[1]);
    ctx.quadraticCurveTo((hemF[0] + crotch[0]) / 2, crotch[1] + this.px(0.01), hemF[0], hemF[1]);
    ctx.quadraticCurveTo(waistF[0] + (hemF[0] - waistF[0]) * 0.2, waistF[1] + (hemF[1] - waistF[1]) * 0.4, waistF[0], waistF[1]);
    ctx.closePath();

    const base = this.pair(near, PAL.shorts, PAL.shortsFar);
    const g = ctx.createLinearGradient(waistF[0], waistF[1], waistN[0], waistN[1]);
    g.addColorStop(0, shade(base, -0.1));
    g.addColorStop(1, shade(base, 0.22));
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.34)';
    ctx.lineWidth = Math.max(1, this.px(0.01));
    ctx.stroke();

    // waistband
    const seam = 0.15 + 0.35 * (1 - this.tone(near));
    ctx.strokeStyle = `rgba(246,241,230,${seam.toFixed(3)})`;
    ctx.lineWidth = Math.max(1, this.px(0.016));
    ctx.beginPath();
    ctx.moveTo(waistN[0], waistN[1]);
    ctx.lineTo(waistF[0], waistF[1]);
    ctx.stroke();
  }

  /** Ponytail: tapered strokes along the verlet chain the sim integrates, so the
   *  hair has real follow-through and gravity instead of being drawn on. */
  private drawHair(f: Frame, rig: Rig): void {
    const pts = f.hair;
    if (!pts || pts.length < 3) return;
    const ctx = this.ctx;
    // W.289: the tie sits on the DRAWN head's nape. The sim anchors the chain on
    // the stateless drawn head; the render chain can tilt the head about the
    // pelvis (airTilt), so translate the whole chain once onto the drawn nape.
    const back = { x: -rig.front * rig.fwd.x, y: -rig.front * rig.fwd.y };
    const sm = (v: number): number => { const q = Math.max(0, Math.min(1, v)); return q * q * (3 - 2 * q); };
    const squash = sm((-back.y - 0.3) / 0.5);
    const out = 0.11 - 0.05 * squash;
    const ax = rig.j.head.x + back.x * out;
    const ay = rig.j.head.y + back.y * out;
    const hx = ax - pts[0].x, hy = ay - pts[0].y;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const hairBase = this.pair(true, PAL.hair, PAL.hairFar);
    for (let i = 1; i < pts.length; i++) {
      const t = i / (pts.length - 1);
      ctx.strokeStyle = i === 1 ? hairBase : shade(hairBase, -0.06 - 0.1 * t);
      ctx.lineWidth = this.px(0.085 * (1 - t * 0.45));
      ctx.beginPath();
      ctx.moveTo(this.sx(pts[i - 1].x + hx), this.sy(pts[i - 1].y + hy));
      ctx.lineTo(this.sx(pts[i].x + hx), this.sy(pts[i].y + hy));
      ctx.stroke();
    }
    // tie at the base of the tail
    ctx.fillStyle = 'rgba(219,86,86,0.9)';
    ctx.beginPath();
    ctx.arc(this.sx(pts[0].x + hx), this.sy(pts[0].y + hy), Math.max(1.2, this.px(0.026)), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawHead(f: Frame, rig: Rig, near: boolean): void {
    const ctx = this.ctx;
    const j = rig.j;
    const r = L.headR;
    const neckTop = {
      x: j.head.x - rig.up.x * 0.075,
      y: j.head.y - rig.up.y * 0.075,
    };
    // neck first, in world space, so it always joins the torso to the skull
    ctx.strokeStyle = this.skin(near);
    ctx.lineWidth = this.px(0.082);
    ctx.beginPath();
    ctx.moveTo(this.sx(j.neck.x), this.sy(j.neck.y));
    ctx.lineTo(this.sx(neckTop.x), this.sy(neckTop.y));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,0,0,0.2)';
    ctx.lineWidth = this.px(0.018);
    ctx.beginPath();
    ctx.moveTo(this.sx(j.neck.x + rig.fwd.x * 0.018), this.sy(j.neck.y + rig.fwd.y * 0.018));
    ctx.lineTo(this.sx(neckTop.x + rig.fwd.x * 0.018), this.sy(neckTop.y + rig.fwd.y * 0.018));
    ctx.stroke();

    ctx.save();
    ctx.translate(this.sx(j.head.x), this.sy(j.head.y));
    ctx.rotate(rig.headAng);
    // local: +x = face direction, -y = top of the head
    // The head turns with the chest, so a yaw reads here: edge-on it is a
    // sliver, and past 90 degrees the profile mirrors to the other side. A
    // picture-plane rotation cannot show this (it would spin the head), so the
    // face width is what carries the turn.
    const fx = (rig.front < 0 ? -1 : 1) * Math.max(Math.abs(rig.front), 0.1);
    ctx.scale(fx, 1);

    // skull
    const g = ctx.createRadialGradient(this.px(r * 0.25), -this.px(r * 0.3), this.px(0.01), 0, 0, this.px(r * 1.25));
    g.addColorStop(0, this.pair(near, PAL.skinLight, shade(PAL.farSkin, 0.12)));
    g.addColorStop(0.65, this.skin(near));
    g.addColorStop(1, this.pair(near, PAL.skinDark, shade(PAL.farSkin, -0.22)));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, this.px(r * 1.0), this.px(r * 1.14), 0, 0, Math.PI * 2);
    ctx.fill();

    // jaw
    ctx.beginPath();
    ctx.moveTo(this.px(r * 0.1), this.px(r * 0.5));
    ctx.quadraticCurveTo(this.px(r * 0.96), this.px(r * 0.52), this.px(r * 1.02), this.px(-r * 0.08));
    ctx.lineTo(this.px(r * 0.15), this.px(-r * 0.72));
    ctx.closePath();
    ctx.fillStyle = this.skin(near);
    ctx.fill();

    // nose
    ctx.beginPath();
    ctx.moveTo(this.px(r * 0.92), this.px(-r * 0.2));
    ctx.lineTo(this.px(r * 1.28), this.px(-r * 0.3));
    ctx.lineTo(this.px(r * 0.94), this.px(-r * 0.46));
    ctx.closePath();
    ctx.fillStyle = this.skin(near);
    ctx.fill();

    // hair: one clean cap over the top and back of the skull (the ponytail is
    // drawn separately), so the head reads as a profile, not a pile of circles
    ctx.fillStyle = this.pair(near, PAL.hair, PAL.hairFar);
    ctx.beginPath();
    ctx.ellipse(this.px(-r * 0.08), this.px(-r * 0.4), this.px(r * 0.94), this.px(r * 0.58), -0.1, Math.PI * 0.95, Math.PI * 2.02);
    ctx.fill();

    if (near) {
      // a single eye line under the brow, just behind the nose
      ctx.strokeStyle = 'rgba(32,24,22,0.85)';
      ctx.lineWidth = Math.max(1, this.px(r * 0.07));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(this.px(r * 0.4), this.px(-r * 0.12));
      ctx.lineTo(this.px(r * 0.62), this.px(-r * 0.16));
      ctx.stroke();
    }
    ctx.restore();
    void f;
  }

  private drawLeg(f: Frame, rig: Rig, near: boolean): void {
    const ctx = this.ctx;
    const j = rig.j;
    const hip = near ? j.hipN : j.hipF;
    const knee = near ? j.kneeN : j.kneeF;
    const ankle = near ? j.ankleN : j.ankleF;
    const footAng = near ? rig.footAngN : rig.footAngF;
    const skin = this.skin(near);
    const shorts = near ? PAL.shorts : PAL.shortsFar;
    const lp = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

    // thigh, with a quad bulge
    capsule(ctx, this.sx(hip.x), this.sy(hip.y), this.sx(knee.x), this.sy(knee.y), this.px(LIMB.thigh[0]), this.px(LIMB.thigh[1]), shade(skin, near ? 0.02 : -0.1), this.px(0.008), 'rgba(0,0,0,0.22)');
    const quadMid = lp(hip, knee, 0.5);
    capsule(ctx, this.sx(hip.x), this.sy(hip.y), this.sx(quadMid.x), this.sy(quadMid.y), this.px(0.04), this.px(0.026), shade(skin, 0.13), 0, null);
    // shorts leg, drawn over the top of the thigh
    const hem = lp(hip, knee, near ? 0.42 : 0.4);
    capsule(ctx, this.sx(hip.x), this.sy(hip.y), this.sx(hem.x), this.sy(hem.y), this.px(0.105), this.px(0.092), shorts, this.px(0.006), 'rgba(0,0,0,0.3)');

    // shin + calf
    capsule(ctx, this.sx(knee.x), this.sy(knee.y), this.sx(ankle.x), this.sy(ankle.y), this.px(LIMB.shin[0]), this.px(LIMB.shin[1]), shade(skin, near ? 0.03 : -0.09), this.px(0.008), 'rgba(0,0,0,0.24)');
    const calf = lp(knee, ankle, 0.28);
    capsule(ctx, this.sx(knee.x), this.sy(knee.y), this.sx(calf.x), this.sy(calf.y), this.px(0.05), this.px(0.048), shade(skin, near ? 0.1 : 0), 0, null);
    // knee joint, drawn OVER the shin: a disc 0.02 m larger than the thicker
    // capsule it joins, so the thigh/shin seam never shows a notch at the back
    // of the knee (the owner's "visible notch where the shin meets the thigh").
    // Draw-only; the collision shape keeps LIMB's radii.
    ctx.fillStyle = shade(skin, near ? 0.06 : -0.06);
    ctx.beginPath();
    ctx.arc(this.sx(knee.x), this.sy(knee.y), this.px(L.kneeCover), 0, Math.PI * 2);
    ctx.fill();

    // shoe: heel at the ankle, toe along the foot direction. A landing foot can
    // point back down the body (toes toward the runway) with its sole still on
    // the mat; that is a mirror across the foot's axis, not a rotation.
    const flip = f.legIK && (near ? !!f.footNear?.flip : !!f.footFar?.flip);
    ctx.save();
    ctx.translate(this.sx(ankle.x), this.sy(ankle.y));
    ctx.rotate(-footAng);
    if (flip) ctx.scale(1, -1);
    const fl = this.px(L.foot * 1.12);
    const fh = this.px(0.082);
    ctx.beginPath();
    ctx.moveTo(-fl * 0.18, -fh * 0.15);
    ctx.quadraticCurveTo(-fl * 0.26, fh * 0.72, fl * 0.2, fh * 0.78);
    ctx.quadraticCurveTo(fl * 0.9, fh * 0.72, fl, fh * 0.1);
    ctx.quadraticCurveTo(fl * 0.94, -fh * 0.42, fl * 0.5, -fh * 0.4);
    ctx.lineTo(-fl * 0.08, -fh * 0.45);
    ctx.closePath();
    ctx.fillStyle = this.pair(near, PAL.shoe, PAL.shoeFar);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.38)';
    ctx.lineWidth = Math.max(1, this.px(0.008));
    ctx.stroke();
    // sole + heel wedge
    ctx.fillStyle = 'rgba(38,42,50,0.82)';
    ctx.beginPath();
    ctx.moveTo(-fl * 0.16, fh * 0.45);
    ctx.lineTo(fl * 0.92, fh * 0.42);
    ctx.lineTo(fl * 0.92, fh * 0.72);
    ctx.lineTo(-fl * 0.14, fh * 0.72);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PAL.shoeAccent;
    ctx.lineWidth = Math.max(1.5, this.px(0.018));
    ctx.beginPath();
    ctx.moveTo(-fl * 0.05, fh * 0.2);
    ctx.lineTo(fl * 0.68, fh * 0.16);
    ctx.stroke();
    ctx.restore();
    void f;
  }

  private drawArm(f: Frame, rig: Rig, near: boolean): void {
    const ctx = this.ctx;
    const j = rig.j;
    const sh = near ? j.shoulderN : j.shoulderF;
    const el = near ? j.elbowN : j.elbowF;
    const ha = near ? j.handN : j.handF;
    const skin = this.skin(near);
    const lp = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

    // deltoid caps the shoulder joint and hides the seam with the jersey
    ctx.fillStyle = shade(skin, near ? 0.05 : -0.06);
    ctx.beginPath();
    ctx.arc(this.sx(sh.x), this.sy(sh.y), this.px(0.074), 0, Math.PI * 2);
    ctx.fill();

    capsule(ctx, this.sx(sh.x), this.sy(sh.y), this.sx(el.x), this.sy(el.y), this.px(LIMB.upperArm[0]), this.px(LIMB.upperArm[1]), shade(skin, near ? 0.03 : -0.09), this.px(0.007), 'rgba(0,0,0,0.22)');
    const bicep = lp(sh, el, 0.45);
    capsule(ctx, this.sx(sh.x), this.sy(sh.y), this.sx(bicep.x), this.sy(bicep.y), this.px(0.045), this.px(0.036), shade(skin, 0.1), 0, null);
    // elbow
    ctx.fillStyle = shade(skin, near ? 0.02 : -0.06);
    ctx.beginPath();
    ctx.arc(this.sx(el.x), this.sy(el.y), this.px(0.047), 0, Math.PI * 2);
    ctx.fill();
    capsule(ctx, this.sx(el.x), this.sy(el.y), this.sx(ha.x), this.sy(ha.y), this.px(LIMB.foreArm[0]), this.px(LIMB.foreArm[1]), shade(skin, near ? 0.05 : -0.07), this.px(0.007), 'rgba(0,0,0,0.22)');

    let gripAng: number;
    if (rig.gripping) {
      const a = near ? j.handN : j.handF;
      const b = near ? j.handF : j.handN;
      gripAng = Math.atan2(this.sy(b.y) - this.sy(a.y), this.sx(b.x) - this.sx(a.x));
    } else {
      gripAng = Math.atan2(this.sy(ha.y) - this.sy(el.y), this.sx(ha.x) - this.sx(el.x));
    }

    ctx.save();
    ctx.translate(this.sx(ha.x), this.sy(ha.y));
    ctx.rotate(gripAng);
    const hn = shade(skin, near ? 0.04 : -0.06);
    if (rig.gripping) {
      // palm laid along the pole, fingers curling over it
      ctx.fillStyle = hn;
      ctx.strokeStyle = 'rgba(0,0,0,0.34)';
      ctx.lineWidth = Math.max(1, this.px(0.007));
      roundRect(ctx, -this.px(0.055), -this.px(0.05), this.px(0.11), this.px(0.1), this.px(0.03));
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = shade(skin, 0.12);
      ctx.lineWidth = this.px(0.026);
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(this.px(0.012), i * this.px(0.028));
        ctx.lineTo(this.px(0.062), i * this.px(0.03) + this.px(0.004));
        ctx.stroke();
      }
      // thumb wraps the near side of the pole
      ctx.beginPath();
      ctx.moveTo(-this.px(0.03), -this.px(0.042));
      ctx.lineTo(this.px(0.03), -this.px(0.06));
      ctx.stroke();
    } else {
      // relaxed fist
      ctx.fillStyle = hn;
      ctx.strokeStyle = 'rgba(0,0,0,0.32)';
      ctx.lineWidth = Math.max(1, this.px(0.007));
      ctx.beginPath();
      ctx.ellipse(0, 0, this.px(0.048), this.px(0.042), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = shade(skin, 0.12);
      ctx.lineWidth = this.px(0.02);
      ctx.beginPath();
      ctx.moveTo(this.px(0.018), -this.px(0.03));
      ctx.lineTo(this.px(0.048), -this.px(0.012));
      ctx.stroke();
    }
    ctx.restore();
    void f;
  }

  // ------------------------------------------------------------- effects --

  private drawParticles(f: Frame): void {
    const ctx = this.ctx;
    for (const d of f.dust) {
      const a = clamp(d.life * 0.6, 0, 0.4);
      ctx.fillStyle = `rgba(214,190,158,${a})`;
      ctx.beginPath();
      ctx.arc(this.sx(d.x), this.sy(d.y), Math.max(1.5, this.px(0.06 + (1 - d.life) * 0.08)), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawRings(ex: SceneExtras): void {
    const ctx = this.ctx;
    for (const ring of ex.rings) {
      const x = this.sx(ring.pos.x);
      const y = this.sy(ring.pos.y);
      const r = this.px(ring.r);
      const bIn = this.px(ring.bandIn);
      const bOut = this.px(ring.bandOut);
      const bCore = this.px(ring.coreOut);
      const inBand = ring.inBand;
      const late = ring.late && !inBand;
      // once the ideal has gone by, the whole zone cools to ember: "too late"
      // has to be visible before the tap, not a surprise after it
      const zone = late ? '240,150,120' : inBand ? '159,224,176' : '255,226,150';
      ctx.save();

      // the gold zone: tap while the closing ring is inside it. The zone is the
      // real scoring window (q >= 0.68); the bright core is the PERFECT band.
      ctx.beginPath();
      ctx.arc(x, y, bOut, 0, Math.PI * 2);
      ctx.arc(x, y, bIn, 0, Math.PI * 2, true);
      ctx.fillStyle = `rgba(${zone},${inBand || late ? 0.26 : 0.2})`;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, bCore, 0, Math.PI * 2);
      ctx.arc(x, y, bIn, 0, Math.PI * 2, true);
      ctx.fillStyle = inBand ? 'rgba(190,255,205,0.42)' : late ? 'rgba(240,150,120,0.28)' : 'rgba(255,240,190,0.3)';
      ctx.fill();
      ctx.strokeStyle = inBand ? 'rgba(190,255,205,0.98)' : late ? 'rgba(240,150,120,0.9)' : 'rgba(255,226,150,0.92)';
      ctx.lineWidth = Math.max(1.5, this.px(0.012));
      ctx.beginPath();
      ctx.arc(x, y, bOut, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, bIn, 0, Math.PI * 2);
      ctx.stroke();
      // the PERFECT band's edge, drawn rather than implied: the inner zone is
      // the tap that scores PERFECT, and the top tick marks its centre line
      ctx.strokeStyle = inBand ? 'rgba(220,255,230,0.95)' : late ? 'rgba(245,175,150,0.8)' : 'rgba(255,240,190,0.88)';
      ctx.lineWidth = Math.max(1.2, this.px(0.009));
      ctx.beginPath();
      ctx.arc(x, y, bCore, 0, Math.PI * 2);
      ctx.stroke();
      const top = -Math.PI / 2;
      ctx.strokeStyle = inBand ? 'rgba(220,255,230,0.9)' : late ? 'rgba(245,175,150,0.75)' : 'rgba(255,240,190,0.8)';
      ctx.lineWidth = Math.max(1.2, this.px(0.01));
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(top) * bOut * 1.04, y + Math.sin(top) * bOut * 1.04);
      ctx.lineTo(x + Math.cos(top) * bOut * 1.2, y + Math.sin(top) * bOut * 1.2);
      ctx.moveTo(x + Math.cos(top) * bCore * 0.86, y + Math.sin(top) * bCore * 0.86);
      ctx.lineTo(x + Math.cos(top) * bCore * 1.1, y + Math.sin(top) * bCore * 1.1);
      ctx.stroke();

      // the closing ring: gold, green inside the zone, ember once the beat is gone
      if (r > this.px(0.05)) {
        if (inBand) {
          const pulse = 0.5 + 0.5 * Math.sin(this.time * 18);
          ctx.strokeStyle = `rgba(159,224,176,${0.16 + 0.16 * pulse})`;
          ctx.lineWidth = Math.max(5, this.px(0.07));
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.strokeStyle = inBand
          ? 'rgba(200,255,214,0.98)'
          : late
            ? 'rgba(240,150,120,0.95)'
            : 'rgba(255,226,150,0.95)';
        ctx.lineWidth = Math.max(2, this.px(inBand ? 0.03 : 0.022));
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // four ticks on the zone so the eye finds it at speed
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        ctx.strokeStyle = inBand ? 'rgba(200,255,214,0.7)' : late ? 'rgba(240,150,120,0.5)' : 'rgba(240,214,130,0.5)';
        ctx.lineWidth = Math.max(1, this.px(0.01));
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * bOut * 1.03, y + Math.sin(a) * bOut * 1.03);
        ctx.lineTo(x + Math.cos(a) * bOut * 1.16, y + Math.sin(a) * bOut * 1.16);
        ctx.stroke();
      }

      // the live call is the only word on screen; the turn ring sits high, so
      // its label goes below the zone to stay clear of the cue card
      const labelY =
        ring.kind === 'turn' ? y + bOut + this.px(0.18) : y - bOut - this.px(0.14);
      const label = inBand ? 'TAP' : late ? 'LATE' : ring.label;
      const size = Math.max(10, this.px(inBand || late ? 0.24 : 0.16));
      ctx.font = `700 ${size}px "Barlow Condensed", sans-serif`;
      ctx.textAlign = 'center';
      ctx.letterSpacing = '0.14em';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(6,12,20,0.85)';
      ctx.lineWidth = Math.max(2, size * 0.22);
      ctx.strokeText(label, x, labelY);
      ctx.fillStyle = inBand
        ? 'rgba(200,255,214,0.98)'
        : late
          ? 'rgba(245,170,140,0.95)'
          : 'rgba(255,233,163,0.92)';
      ctx.fillText(label, x, labelY);
      ctx.restore();
    }
  }

  private drawGrade(ex: SceneExtras): void {
    if (ex.flash <= 0) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = clamp(ex.flash, 0, 1);
    ctx.fillStyle = 'rgba(232,201,106,0.10)';
    ctx.fillRect(0, 0, this.W, this.H);
    ctx.restore();
  }

  private drawVignette(f: Frame, ex: SceneExtras): void {
    const ctx = this.ctx;
    // W.280 7.3: the screen-space vignette and light wash depend only on the
    // canvas size, so their gradients are built once per resize
    if (!this.vigGrad || this.vigGrad.w !== this.W || this.vigGrad.h !== this.H || this.vigGrad.dpr !== this.dpr) {
      const g = ctx.createRadialGradient(this.W / 2, this.H * 0.48, this.H * 0.3, this.W / 2, this.H * 0.5, this.H * 0.95);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(1, 'rgba(0,0,0,0.55)');
      const wash = ctx.createLinearGradient(0, 0, this.W, this.H);
      wash.addColorStop(0, 'rgba(255,208,150,0.05)');
      wash.addColorStop(0.45, 'rgba(255,208,150,0)');
      wash.addColorStop(1, 'rgba(30,60,110,0.08)');
      this.vigGrad = { w: this.W, h: this.H, dpr: this.dpr, g, wash };
    }
    ctx.fillStyle = this.vigGrad.g;
    ctx.fillRect(0, 0, this.W, this.H);

    // warm light wash from upper-left
    ctx.fillStyle = this.vigGrad.wash;
    ctx.fillRect(0, 0, this.W, this.H);

    if (ex.intro > 0) {
      ctx.fillStyle = `rgba(4,8,15,${ex.intro * 0.55})`;
      ctx.fillRect(0, 0, this.W, this.H);
    }
    if (ex.resultFade > 0) {
      ctx.fillStyle = `rgba(4,8,15,${ex.resultFade * 0.3})`;
      ctx.fillRect(0, 0, this.W, this.H);
    }

    // decision slow-motion: cool the edges so the stop feels deliberate
    if (ex.slow > 0.01) {
      const k = ex.slow;
      const sg = ctx.createRadialGradient(this.W / 2, this.H * 0.44, this.H * 0.24, this.W / 2, this.H * 0.5, this.H * 0.95);
      sg.addColorStop(0, 'rgba(0,0,0,0)');
      sg.addColorStop(1, `rgba(10,24,44,${0.34 * k})`);
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, this.W, this.H);
    }
    void f;
  }
}

// ---------------------------------------------------------------- helpers --

function strokePath(ctx: CanvasRenderingContext2D, pts: Vec[], r: Renderer): void {
  ctx.beginPath();
  ctx.moveTo(r['sx'](pts[0].x), r['sy'](pts[0].y));
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) / 2;
    const my = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(r['sx'](pts[i].x), r['sy'](pts[i].y), r['sx'](mx), r['sy'](my));
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(r['sx'](last.x), r['sy'](last.y));
  ctx.stroke();
}

function strokeOffset(ctx: CanvasRenderingContext2D, pts: Vec[], r: Renderer, off: number): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const l = Math.hypot(dx, dy) || 1;
    const nx = (-dy / l) * off;
    const ny = (dx / l) * off;
    const x = r['sx'](p.x) + nx;
    const y = r['sy'](p.y) + ny;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function capsule(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r1: number,
  r2: number,
  fill: string,
  strokeW: number,
  stroke: string | null,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l = Math.hypot(dx, dy) || 1;
  const nx = -dy / l;
  const ny = dx / l;
  ctx.beginPath();
  ctx.moveTo(x1 + nx * r1, y1 + ny * r1);
  ctx.lineTo(x2 + nx * r2, y2 + ny * r2);
  ctx.arc(x2, y2, r2, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
  ctx.lineTo(x1 - nx * r1, y1 - ny * r1);
  ctx.arc(x1, y1, r1, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke && strokeW > 0) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = strokeW;
    ctx.stroke();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Precomputed crowd layouts (W.280 7.3): the same deterministic dots the
 *  per-frame loops used to roll, so the stands are identical without calling
 *  rand() hundreds of times a frame. */
interface Dot {
  a: number;
  b: number;
  c: number;
  bucket: number;
}
const DECK_DOTS: Dot[] = [];
for (let i = 0; i < 120; i++) DECK_DOTS.push({ a: rand(i * 5 + 17), b: rand(i * 9 + 4), c: rand(i * 13 + 1), bucket: 0 });
const CROWD_STYLES: [string, boolean][] = [
  ['rgba(255,214,158,0.62)', true],
  ['rgba(198,214,236,0.26)', false],
  ['rgba(160,180,208,0.16)', false],
  ['rgba(120,140,170,0.10)', false],
];
const CROWD_DOTS: Dot[] = [];
for (let i = 0; i < 520; i++) {
  const w = rand(i * 11 + 3);
  CROWD_DOTS.push({ a: rand(i * 3 + 7), b: rand(i * 7 + 11), c: w, bucket: w > 0.94 ? 0 : w > 0.72 ? 1 : w > 0.4 ? 2 : 3 });
}

/** The colour helpers below feed each other (`shade(mix(a, b, t))`), so both
 *  parse every format they produce: #rrggbb, rgb(r,g,b) and rgba(r,g,b,a).
 *  W.280 7.3: parseCol results are cached in a map, and shade/mix memoize
 *  their palette combinations (bounded, so dynamically interpolated colours
 *  cannot grow the cache without end). */
const COL_CACHE = new Map<string, [number, number, number]>();
const SHADE_CACHE = new Map<string, string>();
const MIX_CACHE = new Map<string, string>();
const CACHE_MAX = 2048;
export function parseCol(c: string): [number, number, number] {
  const hit = COL_CACHE.get(c);
  if (hit) return hit;
  let out: [number, number, number];
  if (c.startsWith('rgb')) {
    const parts = c.slice(c.indexOf('(') + 1, c.lastIndexOf(')')).split(',').map(Number);
    if (parts.length < 3 || !parts.slice(0, 3).every(Number.isFinite)) {
      throw new Error('unreadable colour: ' + c);
    }
    out = [parts[0], parts[1], parts[2]];
  } else {
    const h = c.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      throw new Error('unreadable colour: ' + c);
    }
    out = [r, g, b];
  }
  if (COL_CACHE.size < CACHE_MAX) COL_CACHE.set(c, out);
  return out;
}

export function shade(col: string, amt: number): string {
  const key = col + '|' + amt;
  const hit = SHADE_CACHE.get(key);
  if (hit !== undefined) return hit;
  const [r, g, b] = parseCol(col);
  const f = (v: number) => Math.round(clamp(amt > 0 ? v + (255 - v) * amt : v * (1 + amt), 0, 255));
  const out = `rgb(${f(r)},${f(g)},${f(b)})`;
  if (SHADE_CACHE.size < CACHE_MAX) SHADE_CACHE.set(key, out);
  return out;
}

export function mix(a: string, b: string, t: number): string {
  const key = a + '|' + b + '|' + t;
  const hit = MIX_CACHE.get(key);
  if (hit !== undefined) return hit;
  const [ar, ag, ab] = parseCol(a);
  const [br, bg, bb] = parseCol(b);
  const out = `rgb(${Math.round(lerp(ar, br, t))},${Math.round(lerp(ag, bg, t))},${Math.round(lerp(ab, bb, t))})`;
  if (MIX_CACHE.size < CACHE_MAX) MIX_CACHE.set(key, out);
  return out;
}

function rand(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}
