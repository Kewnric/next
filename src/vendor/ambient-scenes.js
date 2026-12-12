/* ============================================================
   AMBIENT-SCENES.JS — the fifteen canvas scenes behind the attempt panes
   ------------------------------------------------------------
   Copied from "Animated Theme Backgrounds.html" (Virtual Realm, Shadow
   Hunter, Crystal Saga; five scenes each, drawn for a 380 x 871 window).
   The scene code below is the original; only the engine around it changed:

   - It is all inside one function, so its short names (W, H, R, clamp, lerp,
     Stage, Engine, THEMES ...) never reach the app's one shared global scope.
   - A Stage draws into a canvas the size of the pane, with the scene scaled
     to cover it and centred (the sidebar is 380px wide, the scene's own
     width), and never more than AMB_SCENE_BUDGET device pixels a frame.
   - The loop runs only while a scene is on screen: a canvas that left the
     document is dropped, the loop stops when none are left, and it holds
     still while a blurred window covers the page (perfFreezeActive) and when
     the reader asks for reduced motion (one settled frame instead).
   - Prerendered pictures (islands, clouds, skylines) are released when their
     scene is no longer chosen, so trying all fifteen does not keep all
     fifteen in memory.

   js/ambient.js decides which pane gets which scene; it calls AmbScenes.

   In Next (the phone app) this is a copy of StudySession Pro's
   js/ambient-scenes.js with one change: the frame cap (window.AMB_FPS) in
   Engine.start. The page behind it defines perfFreezeActive.
   ============================================================ */
(function () {
/* ============ core: helpers, sprites, noise, engine ============ */
const W = 380, H = 871, TAU = Math.PI * 2, PR = 2;
const R = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const RI = (a, b) => Math.floor(R(a, b + 1));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 3);
const easeIn = (t) => Math.pow(clamp(t), 2.2);
const easeIO = (t) => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };

function mulberry(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h, pr = PR) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w * pr));
  c.height = Math.max(1, Math.ceil(h * pr));
  const x = c.getContext('2d');
  x.scale(pr, pr);
  return { c, x, w, h };
}
function off(w, h, fn, pr = PR) { const o = makeCanvas(w, h, pr); fn(o.x, w, h); return o; }
function blit(ctx, o, x, y, w = o.w, h = o.h) { ctx.drawImage(o.c, x, y, w, h); }

const ASSETS = new Map();
/* Which scene asked for each prerender, so a scene's pictures can be let go
   once it is no longer chosen (see releaseExcept below). */
let _assetOwner = null;
const _assetKeys = new Map();
function asset(key, fn) {
  if (_assetOwner) {
    if (!_assetKeys.has(_assetOwner)) _assetKeys.set(_assetOwner, new Set());
    _assetKeys.get(_assetOwner).add(key);
  }
  if (!ASSETS.has(key)) ASSETS.set(key, fn());
  return ASSETS.get(key);
}

/* radial glow sprite, color as "r,g,b" */
const _glow = new Map();
function glow(color, core = 0.12) {
  const key = color + '|' + core;
  if (_glow.has(key)) return _glow.get(key);
  const s = off(128, 128, (x) => {
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, `rgba(${color},1)`);
    g.addColorStop(core, `rgba(${color},0.55)`);
    g.addColorStop(0.45, `rgba(${color},0.14)`);
    g.addColorStop(1, `rgba(${color},0)`);
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  }, 1);
  _glow.set(key, s);
  return s;
}
function dot(ctx, spr, x, y, r, a = 1) { ctx.globalAlpha = a; ctx.drawImage(spr.c, x - r, y - r, r * 2, r * 2); }

/* soft blob (for smoke/fog), flatter falloff */
const _blob = new Map();
function blob(color, a0 = 1) {
  const key = color + '|' + a0;
  if (_blob.has(key)) return _blob.get(key);
  const s = off(128, 128, (x) => {
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, `rgba(${color},${a0})`);
    g.addColorStop(0.5, `rgba(${color},${a0 * 0.5})`);
    g.addColorStop(1, `rgba(${color},0)`);
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  }, 1);
  _blob.set(key, s);
  return s;
}

function sparkle(ctx, x, y, r, color, a) {
  ctx.globalAlpha = a;
  ctx.fillStyle = `rgb(${color})`;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
}

function mixRGB(a, b, t) { return [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)); }
function palAt(pal, u) {
  u = ((u % 1) + 1) % 1;
  const f = u * pal.length, i = Math.floor(f);
  return mixRGB(pal[i], pal[(i + 1) % pal.length], f - i).join(',');
}

function vignette(ctx, color, inner = 0.45, a = 0.85, cx = W / 2, cy = H / 2) {
  const g = ctx.createRadialGradient(cx, cy, H * inner * 0.5, cx, cy, H * 0.72);
  g.addColorStop(0, `rgba(${color},0)`);
  g.addColorStop(1, `rgba(${color},${a})`);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/* lightning via midpoint displacement */
function bolt(x1, y1, x2, y2, disp, detail = 5) {
  let pts = [[x1, y1], [x2, y2]];
  for (let k = 0; k < detail; k++) {
    const np = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
      const o = (Math.random() - 0.5) * disp;
      np.push([(ax + bx) / 2 - (dy / len) * o, (ay + by) / 2 + (dx / len) * o]);
      np.push(pts[i + 1]);
    }
    pts = np; disp *= 0.55;
  }
  return pts;
}
function pathPts(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
}
function drawBolt(ctx, pts, color, a = 1, w = 1.6) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.globalAlpha = 1;
  pathPts(ctx, pts);
  ctx.strokeStyle = `rgba(${color},${0.16 * a})`; ctx.lineWidth = w * 7; ctx.stroke();
  ctx.strokeStyle = `rgba(${color},${0.55 * a})`; ctx.lineWidth = w * 2.4; ctx.stroke();
  ctx.strokeStyle = `rgba(255,255,255,${0.95 * a})`; ctx.lineWidth = w * 0.8; ctx.stroke();
  ctx.restore();
}
/* bolt with a couple of branches */
function forkBolt(x1, y1, x2, y2, disp, branches = 2) {
  const main = bolt(x1, y1, x2, y2, disp);
  const out = [main];
  for (let b = 0; b < branches; b++) {
    const i = Math.floor(R(0.2, 0.7) * main.length);
    const [bx, by] = main[i];
    const ang = Math.atan2(y2 - y1, x2 - x1) + R(-0.9, 0.9);
    const len = Math.hypot(x2 - x1, y2 - y1) * R(0.2, 0.45);
    out.push(bolt(bx, by, bx + Math.cos(ang) * len, by + Math.sin(ang) * len, disp * 0.5, 4));
  }
  return out;
}

/* Perlin noise */
const Noise = (() => {
  const p = new Uint8Array(512), perm = [...Array(256).keys()], rnd = mulberry(1337);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [perm[i], perm[j]] = [perm[j], perm[i]]; }
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const grad = (h, x, y, z) => { h &= 15; const u = h < 8 ? x : y, v = h < 4 ? y : h === 12 || h === 14 ? x : z; return ((h & 1) ? -u : u) + ((h & 2) ? -v : v); };
  function n3(x, y, z) {
    const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
    const X = fx & 255, Y = fy & 255, Z = fz & 255;
    x -= fx; y -= fy; z -= fz;
    const u = fade(x), v = fade(y), w = fade(z);
    const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z, B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
    return lerp(
      lerp(lerp(grad(p[AA], x, y, z), grad(p[BA], x - 1, y, z), u), lerp(grad(p[AB], x, y - 1, z), grad(p[BB], x - 1, y - 1, z), u), v),
      lerp(lerp(grad(p[AA + 1], x, y, z - 1), grad(p[BA + 1], x - 1, y, z - 1), u), lerp(grad(p[AB + 1], x, y - 1, z - 1), grad(p[BB + 1], x - 1, y - 1, z - 1), u), v),
      w);
  }
  return { n3, n2: (x, y) => n3(x, y, 0.37) };
})();

/* soft cumulus strip, tileable horizontally */
function cloudStrip(w, h, seed, o) {
  const rnd = mulberry(seed);
  return off(w, h, (x) => {
    const puffs = [];
    const n = Math.round(o.n * 1.8);
    for (let i = 0; i < n; i++) {
      const r = lerp(o.rmin * 0.8, o.rmax * 0.85, Math.pow(rnd(), 1.5));
      puffs.push({ x: rnd() * w, y: h * (o.top ?? 0.5) + rnd() * h * 0.32 + (o.rmax - r) * 0.25, r });
    }
    puffs.sort((a, b) => a.y - b.y);
    if (o.base !== false) {
      const by = h * (o.baseY ?? 0.6);
      const g = x.createLinearGradient(0, by, 0, h);
      g.addColorStop(0, `rgba(${o.shade},0)`);
      g.addColorStop(0.4, `rgba(${o.shade},0.95)`);
      g.addColorStop(1, `rgba(${o.shade},1)`);
      x.fillStyle = g; x.fillRect(0, by, w, h - by);
    }
    const passes = [{ c: o.shade, dy: 0.12, k: 1, a: 1 }, { c: o.mid || o.light, dy: -0.1, k: 0.8, a: 0.8 }, { c: o.light, dy: -0.26, k: 0.55, a: 0.55 }];
    for (const pass of passes) {
      for (const p of puffs) {
        const sx = o.stretch ?? 1.8;
        for (const ox of [-w, 0, w]) {
          const cx = p.x + ox, cy = p.y + p.r * pass.dy, r = p.r * pass.k;
          if (cx + r * sx < 0 || cx - r * sx > w) continue;
          x.save(); x.translate(cx, cy); x.scale(sx, 1);
          const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
          g.addColorStop(0, `rgba(${pass.c},${pass.a})`);
          g.addColorStop(0.5, `rgba(${pass.c},${pass.a * 0.55})`);
          g.addColorStop(1, `rgba(${pass.c},0)`);
          x.fillStyle = g; x.beginPath(); x.arc(0, 0, r, 0, TAU); x.fill();
          x.restore();
        }
      }
    }
  });
}
function scrollStrip(ctx, strip, y, speed, t, a = 1, below) {
  const sw = strip.w;
  let x0 = -((t * speed) % sw);
  if (x0 > 0) x0 -= sw;
  ctx.globalAlpha = a;
  for (let x = x0; x < W; x += sw) blit(ctx, strip, x, y);
  if (below) { ctx.fillStyle = `rgb(${below})`; ctx.fillRect(0, y + strip.h - 1, W, H - y - strip.h + 2); }
}

/* star field prerender */
function starLayer(n, seed, yMax = H, opts = {}) {
  const rnd = mulberry(seed);
  return off(W, H, (x) => {
    for (let i = 0; i < n; i++) {
      const sx = rnd() * W, sy = Math.pow(rnd(), opts.bias || 1) * yMax;
      const r = Math.pow(rnd(), 3) * 1.3 + 0.25;
      const a = (0.25 + rnd() * 0.75) * (opts.fade ? 1 - sy / yMax : 1);
      x.fillStyle = `rgba(${opts.color || '235,240,255'},${a})`;
      x.beginPath(); x.arc(sx, sy, r, 0, TAU); x.fill();
    }
  });
}

/* ============ registry ============ */
const THEMES = [
  { id: 'realm', name: 'Virtual Realm', accent: '#5cc8ff', blurb: 'Sky worlds, sword skills and digital light.', scenes: [] },
  { id: 'hunter', name: 'Shadow Hunter', accent: '#8f7bff', blurb: 'System windows, gates and an army of shadows.', scenes: [] },
  { id: 'crystal', name: 'Crystal Saga', accent: '#f2c46d', blurb: 'Crystals, summons, airships and falling stars.', scenes: [] },
];
function scene(themeId, def) { THEMES.find((t) => t.id === themeId).scenes.push(def); }

/* ============ engine ============ */
/* Device pixels one stage may draw a frame. A pane at 1.25x is ~0.4M (the
   sidebar) to ~0.9M (a wide panel); past this the scene is drawn a little
   softer rather than costing more. */
const AMB_SCENE_BUDGET = 1100000;
/* With reduced motion a scene is drawn once, this far in, so it shows the
   place rather than its empty first frame (a circle not yet drawn). */
const AMB_SETTLE_SECONDS = 3;

class Stage {
  constructor(canvas, def, maxDpr = 1.5) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.def = def;
    this.maxDpr = maxDpr;
    this.t = 0;
    this.scale = 1;
    this.ox = 0;
    this.oy = 0;
    this.fresh = true;
    this.active = true;
    this.drawn = false;
    this.needsFit = true;
    this.empty = true;          // no size yet (or a collapsed pane): nothing to draw
    this.inst = null;
    this.ro = new ResizeObserver(() => { this.needsFit = true; Engine.start(); });
    this.ro.observe(canvas);
  }
  /* The canvas is the pane's size; the 380 x 871 scene is scaled to COVER it
     and centred, so what falls outside the pane is never drawn. (The original
     sized the canvas to the scene and let the page fit it.) */
  fit() {
    const cw = this.canvas.clientWidth, ch = this.canvas.clientHeight;
    this.needsFit = false;
    /* No size: wait for the ResizeObserver rather than asking every frame
       (reading the size can force a layout). */
    this.empty = cw < 2 || ch < 2;
    if (this.empty) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr, Math.sqrt(AMB_SCENE_BUDGET / (cw * ch)));
    const pw = Math.max(1, Math.round(cw * dpr)), ph = Math.max(1, Math.round(ch * dpr));
    if (pw !== this.canvas.width || ph !== this.canvas.height) {
      this.canvas.width = pw; this.canvas.height = ph;
      this.fresh = true; this.drawn = false;
    }
    this.scale = Math.max(pw / W, ph / H);
    this.ox = (pw - W * this.scale) / 2;
    this.oy = (ph - H * this.scale) / 2;
    return true;
  }
  reset() { this.ctx.setTransform(this.scale, 0, 0, this.scale, this.ox, this.oy); this.ctx.globalAlpha = 1; this.ctx.globalCompositeOperation = 'source-over'; }
  step(dt) {
    if (this.needsFit) this.fit();
    if (this.empty) return;
    if (!this.inst) {
      this.reset();
      _assetOwner = this.def.id;
      try { this.inst = this.def.make(this); } finally { _assetOwner = null; }
      const warm = this.def.warm || 0;
      for (let i = 0; i < warm * 30; i++) { this.t += 1 / 30; this.reset(); this.inst(this.t, 1 / 30); this.fresh = false; }
    }
    this.t += dt;
    this.reset();
    this.inst(this.t, dt);
    this.fresh = false;
    this.drawn = true;
  }
  /* One still frame a few seconds in, for reduced motion. */
  settle(sec) {
    if (this.needsFit) this.fit();
    if (this.empty) return;
    const n = this.inst ? 1 : Math.round(sec * 30);
    for (let i = 0; i < n; i++) this.step(1 / 30);
  }
  destroy() { this.ro.disconnect(); this.active = false; }
}

/* One loop for every pane. It runs only while there is something to draw:
   a canvas that has left the document is dropped, and with none left the loop
   stops (Engine.start wakes it). While a blurred window covers the page it
   holds every scene still (js/perf-freeze.js); with reduced motion each scene
   is drawn once and the loop sleeps until a pane is resized. */
const Engine = {
  stages: new Set(),
  paused: false,
  last: 0,
  raf: 0,
  add(s) { this.stages.add(s); this.start(); return s; },
  remove(s) { s.destroy(); this.stages.delete(s); },
  start() {
    if (this.raf || !this.stages.size) return;
    this.last = 0;
    const loop = (now) => {
      this.raf = 0;
      /* Next (the phone app): at most window.AMB_FPS frames a second, for the battery.
         `last` is left alone on a skipped frame, so the scene still moves at its speed. */
      const fps = window.AMB_FPS || 0;
      if (fps && this.last && now - this.last < 1000 / fps - 2) { this.raf = requestAnimationFrame(loop); return; }
      const dt = Math.min(0.05, (now - (this.last || now)) / 1000);
      this.last = now;
      const frozen = typeof perfFreezeActive === 'function' && perfFreezeActive();
      let more = false;
      for (const s of this.stages) {
        if (!s.canvas.isConnected) { this.remove(s); continue; }
        if (!s.active) continue;
        if (s.needsFit) s.fit();
        if (s.empty) continue;           // the ResizeObserver wakes the loop
        if (this.paused) {
          if (!s.drawn) s.settle(AMB_SETTLE_SECONDS);
        } else if (frozen) {
          if (!s.drawn) s.step(0);
          more = true;
        } else {
          s.step(dt);
          more = true;
        }
      }
      if (more) this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  },
};

/* ================= VIRTUAL REALM ================= */

/* ---------- 1. Skyward Isles ---------- */
function makeIsland(size, seed, o = {}) {
  const rnd = mulberry(seed);
  const w = size * 2.6, h = size * 2.9;
  const cx = w / 2, top = size * 0.62, rx = size * 1.05, ry = size * 0.24;
  const img = off(w, h, (x) => {
    // rocky underside
    const n = 16, pts = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n, px = cx - rx * Math.cos(Math.PI * u);
      const d = Math.sin(Math.PI * u);
      const py = top + size * (0.15 + 1.75 * Math.pow(d, 1.8)) * (0.72 + rnd() * 0.5);
      pts.push([px + (rnd() - 0.5) * size * 0.14, py]);
    }
    x.beginPath(); x.moveTo(cx - rx, top);
    pts.forEach((p) => x.lineTo(p[0], p[1]));
    x.lineTo(cx + rx, top); x.closePath();
    const g = x.createLinearGradient(0, top, 0, top + size * 2);
    g.addColorStop(0, '#8a6652'); g.addColorStop(0.3, '#5a4247'); g.addColorStop(1, '#1f1a33');
    x.fillStyle = g; x.fill();
    x.save(); x.clip();
    for (let i = 0; i < 14; i++) {
      x.strokeStyle = 'rgba(25,18,35,0.35)'; x.lineWidth = size * (0.015 + rnd() * 0.03);
      const sx = cx - rx + rnd() * rx * 2;
      x.beginPath(); x.moveTo(sx, top); x.lineTo(sx + (rnd() - 0.5) * size * 0.6, top + size * (0.5 + rnd() * 1.6)); x.stroke();
    }
    const hg = x.createLinearGradient(cx - rx, 0, cx + rx, 0);
    hg.addColorStop(0, 'rgba(10,5,30,0.35)'); hg.addColorStop(0.55, 'rgba(0,0,0,0)'); hg.addColorStop(1, 'rgba(255,170,120,0.32)');
    x.fillStyle = hg; x.fillRect(0, 0, w, h);
    x.restore();
    // hanging roots / vines
    for (let i = 0; i < 9; i++) {
      const r0 = cx - rx * 0.8 + rnd() * rx * 1.6;
      x.strokeStyle = 'rgba(70,110,60,0.85)'; x.lineWidth = 0.8 + rnd();
      x.beginPath(); x.moveTo(r0, top + size * 0.12);
      x.quadraticCurveTo(r0 + (rnd() - 0.5) * 10, top + size * 0.45, r0 + (rnd() - 0.5) * 8, top + size * (0.35 + rnd() * 0.7));
      x.stroke();
    }
    // grass cap and lip
    x.beginPath(); x.ellipse(cx, top, rx * 1.03, ry, 0, 0, TAU);
    const gg = x.createLinearGradient(0, top - ry, 0, top + ry);
    gg.addColorStop(0, '#b8e486'); gg.addColorStop(1, '#4a8a4a');
    x.fillStyle = gg; x.fill();
    x.beginPath();
    for (let i = 0; i <= 28; i++) {
      const u = i / 28, px = cx - rx * 1.03 + u * rx * 2.06;
      const k = Math.sqrt(Math.max(0, 1 - Math.pow((px - cx) / (rx * 1.03), 2)));
      const py = top + k * ry + rnd() * size * 0.07;
      i ? x.lineTo(px, py) : x.moveTo(px, py);
    }
    x.lineTo(cx + rx, top); x.lineTo(cx - rx, top); x.closePath();
    x.fillStyle = '#3c723f'; x.fill();
    // trees
    const nT = o.trees ?? 5;
    const trees = [];
    for (let i = 0; i < nT; i++) trees.push({ tx: cx - rx * 0.78 + rnd() * rx * 1.56, ty: top - ry * 0.35 + rnd() * ry * 0.7, s: size * (0.16 + rnd() * 0.15), kind: rnd() });
    trees.sort((a, b) => a.ty - b.ty);
    for (const { tx, ty, s, kind } of trees) {
      if (kind < 0.5) {
        x.fillStyle = '#2d5a3c'; x.beginPath(); x.moveTo(tx, ty - s * 2.3); x.lineTo(tx - s * 0.55, ty); x.lineTo(tx + s * 0.55, ty); x.closePath(); x.fill();
        x.fillStyle = 'rgba(255,190,140,0.28)'; x.beginPath(); x.moveTo(tx, ty - s * 2.3); x.lineTo(tx + s * 0.55, ty); x.lineTo(tx + s * 0.08, ty); x.closePath(); x.fill();
      } else {
        x.fillStyle = '#4a3428'; x.fillRect(tx - s * 0.07, ty - s * 0.9, s * 0.14, s * 0.9);
        for (let k = 0; k < 5; k++) {
          x.fillStyle = k < 3 ? '#3d7a46' : k < 4 ? '#5c9e55' : '#93cf6c';
          x.beginPath(); x.arc(tx + (rnd() - 0.5) * s * 0.7 + (k > 2 ? s * 0.12 : 0), ty - s * 1.15 - rnd() * s * 0.5 - (k > 2 ? s * 0.08 : 0), s * (0.42 - k * 0.04 + rnd() * 0.15), 0, TAU); x.fill();
        }
      }
    }
    if (o.tower) {
      const tx = cx + rx * 0.28, ty = top - ry * 0.15, tw = size * 0.22, th = size * 0.95;
      x.fillStyle = '#c9b8a8'; x.fillRect(tx - tw / 2, ty - th, tw, th);
      x.fillStyle = '#8f7e74'; x.fillRect(tx - tw / 2, ty - th, tw * 0.38, th);
      x.fillStyle = '#c9b8a8';
      for (let k = 0; k < 3; k++) x.fillRect(tx - tw / 2 + k * tw * 0.39, ty - th - tw * 0.24, tw * 0.22, tw * 0.25);
      x.fillStyle = '#ffd27a'; x.fillRect(tx - tw * 0.06, ty - th * 0.72, tw * 0.16, tw * 0.3);
      x.fillRect(tx - tw * 0.06, ty - th * 0.38, tw * 0.16, tw * 0.3);
      // banner
      x.strokeStyle = '#5a4a44'; x.lineWidth = 1; x.beginPath(); x.moveTo(tx, ty - th - tw * 0.24); x.lineTo(tx, ty - th - size * 0.4); x.stroke();
      x.fillStyle = '#5cc8ff'; x.beginPath(); x.moveTo(tx, ty - th - size * 0.4); x.lineTo(tx + size * 0.22, ty - th - size * 0.34); x.lineTo(tx, ty - th - size * 0.28); x.fill();
    }
    if (o.tint) {
      x.globalCompositeOperation = 'source-atop';
      x.fillStyle = `rgba(${o.tintColor},${o.tint})`; x.fillRect(0, 0, w, h);
      x.globalCompositeOperation = 'source-over';
    }
  });
  return Object.assign(img, { size, lipX: cx + rx * 0.62, lipY: top + ry * 0.75 });
}

scene('realm', {
  id: 'skyward-isles', name: 'Skyward Isles', line: 'Floating islands drift through a dawn sky above a sea of clouds.',
  make(S) {
    const ctx = S.ctx;
    const A = asset('isles', () => {
      const sky = off(W, H, (x) => {
        const g = x.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, '#0b1538'); g.addColorStop(0.25, '#22407f'); g.addColorStop(0.47, '#6a6db0');
        g.addColorStop(0.62, '#e2988f'); g.addColorStop(0.7, '#ffc398'); g.addColorStop(1, '#ffe7c8');
        x.fillStyle = g; x.fillRect(0, 0, W, H);
      }, 1);
      return {
        sky,
        stars: starLayer(120, 5, H * 0.42, { fade: true }),
        far: cloudStrip(760, 120, 11, { light: '255,205,200', mid: '226,170,190', shade: '160,128,182', n: 46, rmin: 12, rmax: 30 }),
        mid: cloudStrip(760, 160, 12, { light: '255,232,210', mid: '246,190,180', shade: '206,140,160', n: 40, rmin: 18, rmax: 44 }),
        near: cloudStrip(760, 230, 13, { light: '255,248,238', mid: '255,220,205', shade: '238,170,168', n: 36, rmin: 30, rmax: 72 }),
        isl: [
          makeIsland(26, 21, { tint: 0.62, tintColor: '190,150,190', trees: 3 }),
          makeIsland(34, 22, { tint: 0.5, tintColor: '170,140,195', trees: 4 }),
          makeIsland(58, 23, { tint: 0.28, tintColor: '160,130,190', trees: 5 }),
          makeIsland(96, 24, { tint: 0.05, tintColor: '160,130,190', trees: 7, tower: true }),
          makeIsland(74, 25, { tint: 0, trees: 6 }),
        ],
      };
    });
    const isles = [
      { i: 0, x: 70, y: 255, sp: 2.2, bob: 3, ph: 0 },
      { i: 1, x: 300, y: 330, sp: 3, bob: 4, ph: 1 },
      { i: 2, x: 285, y: 430, sp: 5, bob: 6, ph: 2, fall: true },
      { i: 3, x: 120, y: 520, sp: 6.5, bob: 8, ph: 3, fall: true },
      { i: 4, x: 360, y: 760, sp: 11, bob: 9, ph: 4, fall: true },
    ];
    const birds = Array.from({ length: 7 }, (_, k) => ({ ox: k * 14 + R(-4, 4), oy: Math.abs(k - 3) * 7 + R(-2, 2), ph: R(TAU) }));
    let flockX = -60;
    const motes = Array.from({ length: 46 }, () => ({ x: R(W), y: R(H), v: R(6, 18), r: R(0.8, 2.2), ph: R(TAU) }));
    const sun = { x: 270, y: 600 };
    const warm = glow('255,214,160'), white = glow('255,255,255');

    return (t, dt) => {
      blit(ctx, A.sky, 0, 0, W, H);
      ctx.globalAlpha = 0.55 + 0.25 * Math.sin(t * 0.3);
      blit(ctx, A.stars, 0, 0);
      // sun + rays
      ctx.globalCompositeOperation = 'lighter';
      dot(ctx, warm, sun.x, sun.y, 260, 0.55);
      dot(ctx, white, sun.x, sun.y, 48, 0.9);
      ctx.save(); ctx.translate(sun.x, sun.y); ctx.rotate(t * 0.02);
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * TAU, s = 0.07 + 0.04 * Math.sin(k * 3.1);
        ctx.globalAlpha = 0.05 + 0.035 * Math.sin(t * 0.6 + k);
        ctx.fillStyle = 'rgb(255,222,180)';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 900, a - s, a + s); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';

      const drawIsle = (d) => {
        const im = A.isl[d.i];
        d.x -= d.sp * dt;
        if (d.x < -im.w * 0.6) d.x = W + im.w * 0.6;
        const x = d.x - im.w / 2, y = d.y + Math.sin(t * 0.5 + d.ph) * d.bob - im.h * 0.25;
        if (d.fall) {
          const fx = x + im.lipX, fy = y + im.lipY, len = im.size * 2.4, fw = Math.max(2, im.size * 0.07);
          const g = ctx.createLinearGradient(0, fy, 0, fy + len);
          g.addColorStop(0, 'rgba(225,242,255,0.9)'); g.addColorStop(1, 'rgba(225,242,255,0)');
          ctx.globalAlpha = 1 - (d.i === 2 ? 0.3 : 0);
          ctx.fillStyle = g; ctx.fillRect(fx - fw / 2, fy, fw, len);
          ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 0.8;
          ctx.setLineDash([6, 10]); ctx.lineDashOffset = -t * 70;
          ctx.beginPath(); ctx.moveTo(fx - fw * 0.2, fy); ctx.lineTo(fx - fw * 0.2, fy + len * 0.8); ctx.stroke();
          ctx.lineDashOffset = -t * 90 + 7;
          ctx.beginPath(); ctx.moveTo(fx + fw * 0.25, fy); ctx.lineTo(fx + fw * 0.25, fy + len * 0.7); ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalCompositeOperation = 'lighter';
          dot(ctx, white, fx, fy + len * 0.55, im.size * 0.5, 0.12);
          ctx.globalCompositeOperation = 'source-over';
        }
        ctx.globalAlpha = 1;
        blit(ctx, im, x, y);
      };

      scrollStrip(ctx, A.far, 520, 4, t, 1, '160,128,182');
      drawIsle(isles[0]); drawIsle(isles[1]);
      scrollStrip(ctx, A.mid, 590, 8, t, 1, '206,140,160');
      drawIsle(isles[2]);
      // birds
      flockX += 18 * dt; if (flockX > W + 120) flockX = -120;
      ctx.strokeStyle = 'rgba(40,30,70,0.75)'; ctx.lineWidth = 1.2; ctx.globalAlpha = 1;
      for (const b of birds) {
        const bx = flockX + b.ox, by = 210 + b.oy + Math.sin(t * 0.7) * 10, f = Math.sin(t * 9 + b.ph) * 3;
        ctx.beginPath(); ctx.moveTo(bx - 4, by - f); ctx.quadraticCurveTo(bx - 2, by - 1, bx, by); ctx.quadraticCurveTo(bx + 2, by - 1, bx + 4, by - f); ctx.stroke();
      }
      drawIsle(isles[3]);
      scrollStrip(ctx, A.near, 680, 14, t, 1, '238,170,168');
      drawIsle(isles[4]);
      // motes
      ctx.globalCompositeOperation = 'lighter';
      for (const m of motes) {
        m.y -= m.v * dt; m.x += Math.sin(t * 0.8 + m.ph) * 6 * dt;
        if (m.y < -10) { m.y = H + 10; m.x = R(W); }
        dot(ctx, warm, m.x, m.y, m.r * 4, 0.35 + 0.35 * Math.sin(t * 2 + m.ph));
      }
      ctx.globalCompositeOperation = 'source-over';
      // top haze
      const g = ctx.createLinearGradient(0, 0, 0, 160);
      g.addColorStop(0, 'rgba(5,10,35,0.55)'); g.addColorStop(1, 'rgba(5,10,35,0)');
      ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(0, 0, W, 160);
    };
  },
});

/* ---------- 2. Data Dive ---------- */
scene('realm', {
  id: 'data-dive', name: 'Data Dive', line: 'A full-speed plunge down a tunnel of light rings and data streaks.',
  make(S) {
    const ctx = S.ctx;
    const zN = 0.5, zF = 26, fov = 230, speed = 7;
    const pal = [[90, 200, 255], [110, 140, 255], [180, 120, 255], [80, 255, 225]];
    const rings = Array.from({ length: 40 }, (_, i) => ({ z: zN + ((zF - zN) * i) / 40, rot: R(TAU), sides: pick([6, 6, 6, 8, 4]), h: R(), gate: i % 6 === 0 }));
    const newStreak = (init) => { const a = R(TAU), rr = R(0.25, 1.5); return { x: Math.cos(a) * rr, y: Math.sin(a) * rr * 1.6, z: init ? R(zN, zF) : zF, c: pick(['120,220,255', '170,140,255', '255,255,255', '80,180,255', '120,255,230']), px: null, py: null }; };
    const streaks = Array.from({ length: 240 }, () => newStreak(true));
    const bits = Array.from({ length: 60 }, () => ({ a: R(TAU), z: R(zN, zF), r: R(0.9, 1.3), s: R(1.5, 3) }));
    const core = glow('170,225,255'), cw = glow('255,255,255');
    let burst = 0, nextBurst = 4;
    const center = (k, vx, vy) => [lerp(W / 2, vx, k), lerp(H / 2, vy, k)];
    const kOf = (z) => clamp((z - zN) / (zF - zN));
    return (t, dt) => {
      const vx = W / 2 + Math.sin(t * 0.33) * 70 + Math.sin(t * 0.9) * 14;
      const vy = H * 0.46 + Math.cos(t * 0.26) * 110;
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = S.fresh ? '#02040e' : 'rgba(2,4,14,0.38)';
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      dot(ctx, core, vx, vy, 170 + 20 * Math.sin(t * 2), 0.42);
      dot(ctx, cw, vx, vy, 26, 0.9);
      // rings
      for (const r of rings) { r.z -= speed * dt; if (r.z < zN) { r.z += zF - zN; r.rot = R(TAU); r.sides = pick([6, 6, 8, 4]); r.h = R(); } }
      rings.sort((a, b) => b.z - a.z);
      ctx.lineJoin = 'round';
      for (const r of rings) {
        const s = fov / r.z, k = kOf(r.z), [cx, cy] = center(k, vx, vy);
        const a = Math.min(1, (1 - k) * 1.6) * clamp((r.z - zN) * 1.2);
        if (a <= 0.01) continue;
        const col = palAt(pal, r.h + t * 0.04);
        const rx = 1.3 * s, ry = 2.0 * s, rot = r.rot + t * 0.25;
        ctx.beginPath();
        for (let i = 0; i <= r.sides; i++) { const an = rot + (i / r.sides) * TAU; const px = cx + Math.cos(an) * rx, py = cy + Math.sin(an) * ry; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
        ctx.globalAlpha = 1;
        ctx.strokeStyle = `rgba(${col},${(r.gate ? 0.9 : 0.5) * a})`;
        ctx.lineWidth = Math.max(0.6, (r.gate ? 0.09 : 0.04) * s);
        ctx.stroke();
        if (r.gate) { ctx.strokeStyle = `rgba(${col},${0.15 * a})`; ctx.lineWidth = 0.4 * s; ctx.stroke(); }
        for (let i = 0; i < r.sides; i++) { const an = rot + (i / r.sides) * TAU; dot(ctx, core, cx + Math.cos(an) * rx, cy + Math.sin(an) * ry, 0.12 * s, 0.6 * a); }
      }
      // data bits on walls
      ctx.fillStyle = 'rgb(160,230,255)';
      for (const b of bits) {
        b.z -= speed * 1.15 * dt; if (b.z < zN) { b.z = zF; b.a = R(TAU); }
        const s = fov / b.z, k = kOf(b.z), [cx, cy] = center(k, vx, vy);
        const px = cx + Math.cos(b.a) * b.r * 1.3 * s, py = cy + Math.sin(b.a) * b.r * 2 * s;
        ctx.globalAlpha = 0.7 * (1 - k);
        const sz = Math.max(1, b.s * s * 0.03);
        ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz * 0.6);
      }
      // streaks
      ctx.lineCap = 'round';
      for (const p of streaks) {
        p.z -= speed * 2.2 * dt;
        if (p.z < 0.15) { Object.assign(p, newStreak(false)); continue; }
        const k = kOf(p.z), [cx, cy] = center(k, vx, vy);
        const sx = cx + (p.x * fov) / p.z, sy = cy + (p.y * fov) / p.z;
        if (p.px !== null) {
          ctx.globalAlpha = Math.min(1, (1 - k) * 1.3);
          ctx.strokeStyle = `rgb(${p.c})`; ctx.lineWidth = Math.min(3, 0.4 + 6 / p.z);
          ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(sx, sy); ctx.stroke();
        }
        p.px = sx; p.py = sy;
        if (sx < -50 || sx > W + 50 || sy < -50 || sy > H + 50) Object.assign(p, newStreak(false));
      }
      // shock burst
      if (t > nextBurst) { burst = 1; nextBurst = t + R(5, 8); }
      if (burst > 0) {
        const rr = (1 - burst) * 700;
        ctx.globalAlpha = burst * 0.8; ctx.strokeStyle = 'rgb(200,240,255)'; ctx.lineWidth = 3 + 10 * burst;
        ctx.beginPath(); ctx.ellipse(vx, vy, rr * 0.65, rr, 0, 0, TAU); ctx.stroke();
        dot(ctx, cw, vx, vy, 220, burst * 0.35);
        burst -= dt * 1.4;
      }
      ctx.globalCompositeOperation = 'source-over';
      vignette(ctx, '2,4,14', 0.5, 0.75, vx, vy);
    };
  },
});

/* ---------- 3. Blade Arts ---------- */
scene('realm', {
  id: 'blade-arts', name: 'Blade Arts', line: 'Glowing sword-skill arcs, combo strikes and showers of sparks.',
  make(S) {
    const ctx = S.ctx;
    const COLS = ['90,200,255', '255,170,60', '255,70,95', '175,115,255', '90,255,170'];
    const slashes = [], sparks = [], flashes = [];
    const embers = Array.from({ length: 80 }, () => ({ x: R(W), y: R(H), v: R(8, 30), r: R(0.6, 2), c: pick(['120,200,255', '255,180,90']), ph: R(TAU) }));
    const fog = Array.from({ length: 7 }, () => ({ x: R(W), y: R(H), r: R(140, 260), v: R(-6, 6) }));
    const fogSpr = blob('40,60,120', 0.5);
    let next = 0.1, shake = 0, queue = [];
    const HY = 640;
    const bg = asset('blade-bg', () => off(W, H, (x) => {
      const g = x.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#03040a'); g.addColorStop(0.55, '#0b1530'); g.addColorStop(0.735, '#16264f'); g.addColorStop(0.74, '#070b18'); g.addColorStop(1, '#020309');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      const hg = x.createRadialGradient(W / 2, HY, 0, W / 2, HY, 260);
      hg.addColorStop(0, 'rgba(90,170,255,0.35)'); hg.addColorStop(1, 'rgba(90,170,255,0)');
      x.save(); x.scale(1, 0.35); x.translate(0, HY / 0.35 - HY); x.fillStyle = hg; x.fillRect(0, 0, W, H / 0.35); x.restore();
      x.strokeStyle = 'rgba(110,190,255,0.12)'; x.lineWidth = 1;
      for (let i = -12; i <= 12; i++) { x.beginPath(); x.moveTo(W / 2 + i * 6, HY); x.lineTo(W / 2 + i * 70, H); x.stroke(); }
      for (let k = 1; k < 10; k++) { const y = HY + Math.pow(k / 9, 2.2) * (H - HY); x.globalAlpha = 0.5 + k * 0.05; x.beginPath(); x.moveTo(0, y); x.lineTo(W, y); x.stroke(); }
      x.globalAlpha = 1; x.fillStyle = 'rgba(140,210,255,0.5)'; x.fillRect(0, HY - 0.5, W, 1);
    }, 2));
    const ring = asset('blade-ring', () => off(320, 320, (x) => {
      x.translate(160, 160); x.strokeStyle = 'rgba(120,200,255,1)'; x.lineWidth = 1;
      x.beginPath(); x.arc(0, 0, 150, 0, TAU); x.stroke();
      x.beginPath(); x.arc(0, 0, 132, 0, TAU); x.stroke();
      for (let i = 0; i < 72; i++) { const a = (i / 72) * TAU, l = i % 6 === 0 ? 14 : 6; x.beginPath(); x.moveTo(Math.cos(a) * 132, Math.sin(a) * 132); x.lineTo(Math.cos(a) * (132 + l), Math.sin(a) * (132 + l)); x.stroke(); }
      x.setLineDash([18, 10]); x.beginPath(); x.arc(0, 0, 112, 0, TAU); x.stroke();
    }));
    function addSlash(col, big = false, ang) {
      const a = ang ?? R(TAU);
      const len = big ? R(520, 640) : R(260, 470);
      const cx = R(70, W - 70), cy = R(160, H - 160);
      const dx = Math.cos(a) * len / 2, dy = Math.sin(a) * len / 2;
      const p0 = [cx - dx, cy - dy], p1 = [cx + dx, cy + dy];
      const bend = (Math.random() < 0.5 ? -1 : 1) * len * R(0.12, 0.3);
      const c = [cx - Math.sin(a) * bend, cy + Math.cos(a) * bend];
      slashes.push({ p0, p1, c, col, age: 0, th: big ? R(26, 34) : R(12, 22), sparked: false, big });
    }
    function bez(s, u) {
      const v = 1 - u;
      return [v * v * s.p0[0] + 2 * v * u * s.c[0] + u * u * s.p1[0], v * v * s.p0[1] + 2 * v * u * s.c[1] + u * u * s.p1[1]];
    }
    function tang(s, u) {
      const x = 2 * (1 - u) * (s.c[0] - s.p0[0]) + 2 * u * (s.p1[0] - s.c[0]);
      const y = 2 * (1 - u) * (s.c[1] - s.p0[1]) + 2 * u * (s.p1[1] - s.c[1]);
      const l = Math.hypot(x, y) || 1; return [x / l, y / l];
    }
    function crescent(s, u0, u1, wMul) {
      const N = 28, L = [], Rr = [];
      for (let i = 0; i <= N; i++) {
        const u = lerp(u0, u1, i / N), [px, py] = bez(s, u), [tx, ty] = tang(s, u);
        const w = s.th * wMul * Math.pow(Math.sin(Math.PI * u), 0.9) * (0.35 + 0.65 * u);
        L.push([px - ty * w * 0.5, py + tx * w * 0.5]); Rr.push([px + ty * w * 0.5, py - tx * w * 0.5]);
      }
      ctx.beginPath(); ctx.moveTo(L[0][0], L[0][1]);
      for (const p of L) ctx.lineTo(p[0], p[1]);
      for (let i = Rr.length - 1; i >= 0; i--) ctx.lineTo(Rr[i][0], Rr[i][1]);
      ctx.closePath(); ctx.fill();
    }
    const gl = {};
    COLS.forEach((c) => (gl[c] = glow(c)));
    const wg = glow('255,255,255');
    return (t, dt) => {
      // spawn
      next -= dt;
      if (next <= 0) {
        const r = Math.random(), col = pick(COLS);
        if (r < 0.42) { addSlash(col); next = R(0.22, 0.45); }
        else if (r < 0.82) { const n = RI(3, 5), base = R(TAU); for (let i = 0; i < n; i++) queue.push({ at: t + i * 0.13, col, ang: base + (i % 2 ? Math.PI * 0.85 : 0) + R(-0.3, 0.3) }); next = R(0.6, 0.85); }
        else { const base = R(TAU); queue.push({ at: t, col, ang: base, big: true }); queue.push({ at: t + 0.09, col, ang: base + Math.PI / 2 + R(-0.2, 0.2), big: true, cross: true }); next = R(1.4, 1.9); }
      }
      queue = queue.filter((q) => { if (t >= q.at) { addSlash(q.col, q.big, q.ang); if (q.cross) { shake = 9; flashes.push({ x: W / 2, y: H / 2, a: 1, r: 260, c: q.col }); } return false; } return true; });

      ctx.save();
      if (shake > 0.2) { ctx.translate(R(-shake, shake), R(-shake, shake)); shake *= Math.pow(0.02, dt); }
      blit(ctx, bg, -12, -12, W + 24, H + 24);
      for (const f of fog) { f.x += f.v * dt; if (f.x < -f.r) f.x = W + f.r; if (f.x > W + f.r) f.x = -f.r; dot(ctx, fogSpr, f.x, f.y, f.r, 0.5); }
      ctx.save(); ctx.translate(W / 2, 400); ctx.rotate(t * 0.05); ctx.globalAlpha = 0.16; blit(ctx, ring, -160, -160);
      ctx.rotate(-t * 0.13); ctx.scale(0.62, 0.62); ctx.globalAlpha = 0.08; blit(ctx, ring, -160, -160); ctx.restore();
      ctx.globalCompositeOperation = 'lighter';
      for (const e of embers) {
        e.y -= e.v * dt; e.x += Math.sin(t + e.ph) * 5 * dt;
        if (e.y < -5) { e.y = H + 5; e.x = R(W); }
        dot(ctx, gl[e.c] || glow(e.c), e.x, e.y, e.r * 4, 0.5);
      }
      // slashes
      for (let i = slashes.length - 1; i >= 0; i--) {
        const s = slashes[i]; s.age += dt;
        const din = s.big ? 0.1 : 0.12;
        const u1 = easeOut(s.age / din), u0 = easeIn((s.age - din) / 0.42);
        const a = 1 - clamp((s.age - din - 0.15) / 0.55);
        const ghost = 1 - clamp((s.age - din) / 1.8);
        if (ghost <= 0) { slashes.splice(i, 1); continue; }
        ctx.globalAlpha = ghost * 0.5; ctx.fillStyle = `rgba(${s.col},0.22)`; crescent(s, 0, u1, 1.6);
        if (a <= 0) continue;
        if (!s.sparked && s.age > din * 0.8) {
          s.sparked = true;
          const n = s.big ? 46 : 24;
          for (let k = 0; k < n; k++) {
            const u = R(0.3, 1), [px, py] = bez(s, u), [tx, ty] = tang(s, u);
            const sp = R(120, s.big ? 620 : 420), sa = Math.atan2(ty, tx) + R(-0.9, 0.9);
            sparks.push({ x: px, y: py, vx: Math.cos(sa) * sp, vy: Math.sin(sa) * sp, life: R(0.35, 0.9), age: 0, col: s.col });
          }
          const [mx, my] = bez(s, 0.6);
          flashes.push({ x: mx, y: my, a: 1, r: s.big ? 200 : 110, c: s.col });
        }
        ctx.globalAlpha = a;
        ctx.fillStyle = `rgba(${s.col},0.16)`; crescent(s, u0, u1, 3.2);
        ctx.fillStyle = `rgba(${s.col},0.75)`; crescent(s, u0, u1, 1.25);
        ctx.fillStyle = 'rgba(255,255,255,0.95)'; crescent(s, u0, u1, 0.38);
        const [hx, hy] = bez(s, u1);
        if (u1 < 1) dot(ctx, wg, hx, hy, 30, a);
      }
      // sparks
      ctx.lineCap = 'round';
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i]; p.age += dt;
        if (p.age > p.life) { sparks.splice(i, 1); continue; }
        p.vx *= Math.pow(0.15, dt); p.vy = p.vy * Math.pow(0.15, dt) + 380 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        const k = 1 - p.age / p.life;
        ctx.globalAlpha = k;
        ctx.strokeStyle = `rgba(${p.col},1)`; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 0.8; ctx.stroke();
      }
      for (let i = flashes.length - 1; i >= 0; i--) {
        const f = flashes[i]; f.a -= dt * 2.6;
        if (f.a <= 0) { flashes.splice(i, 1); continue; }
        dot(ctx, gl[f.c] || glow(f.c), f.x, f.y, f.r * (1.4 - f.a * 0.4), f.a * 0.55);
        ctx.globalAlpha = f.a * 0.6; ctx.strokeStyle = `rgb(${f.c})`; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (1 - f.a) * 0.9, 0, TAU); ctx.stroke();
      }
      ctx.restore();
      vignette(ctx, '2,3,8', 0.55, 0.8);
    };
  },
});

/* ---------- 4. Shard Fall ---------- */
scene('realm', {
  id: 'shard-fall', name: 'Shard Fall', line: 'Glass polygons tumble in blue light, then crystals form and shatter.',
  make(S) {
    const ctx = S.ctx;
    const pal = ['130,215,255', '90,160,255', '200,235,255', '150,130,255'];
    const mkVerts = () => { const n = Math.random() < 0.75 ? 3 : 4, v = []; let a = R(TAU); for (let i = 0; i < n; i++) { a += TAU / n + R(-0.5, 0.5); const r = R(0.55, 1); v.push([Math.cos(a) * r, Math.sin(a) * r]); } return v; };
    const mkShard = (init) => { const z = R(0.35, 1.3); return { x: R(W), y: init ? R(-40, H) : R(-80, -20), z, size: R(6, 20) * z, rot: R(TAU), vr: R(-1.2, 1.2), fl: R(TAU), vf: R(0.8, 2.6), vy: R(18, 46) * z, vx: R(-6, 6), verts: mkVerts(), c: pick(pal), life: Infinity }; };
    const shards = Array.from({ length: 80 }, () => mkShard(true)).sort((a, b) => a.z - b.z);
    const frags = [];
    const bokeh = Array.from({ length: 22 }, () => ({ x: R(W), y: R(H), r: R(20, 70), v: R(-8, -2), a: R(0.04, 0.12), c: pick(pal) }));
    const gs = {}; pal.forEach((c) => (gs[c] = glow(c)));
    const wg = glow('255,255,255');
    let form = null, nextForm = 1.2, waves = [];
    const bg = asset('shard-bg', () => off(W, H, (x) => {
      const g = x.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#010412'); g.addColorStop(0.55, '#06204a'); g.addColorStop(1, '#0b3a78');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
    }, 1));
    function drawShard(p, extraA = 1) {
      const fx = Math.cos(p.fl);
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(Math.abs(fx) < 0.08 ? 0.08 : fx, 1);
      ctx.beginPath(); p.verts.forEach((v, i) => (i ? ctx.lineTo(v[0] * p.size, v[1] * p.size) : ctx.moveTo(v[0] * p.size, v[1] * p.size))); ctx.closePath();
      const face = Math.abs(fx);
      ctx.globalAlpha = (0.12 + 0.3 * face) * extraA * (0.5 + p.z * 0.5);
      ctx.fillStyle = `rgb(${p.c})`; ctx.fill();
      ctx.globalAlpha = (0.35 + 0.5 * face) * extraA; ctx.strokeStyle = 'rgba(230,248,255,0.9)'; ctx.lineWidth = 0.8 / Math.max(0.3, Math.abs(fx)); ctx.stroke();
      ctx.restore();
      const glint = Math.pow(face, 30);
      if (glint > 0.05) { ctx.globalCompositeOperation = 'lighter'; dot(ctx, wg, p.x, p.y, p.size * 2.4, glint * 0.8 * extraA); ctx.globalCompositeOperation = 'source-over'; }
    }
    function shatter(f) {
      const pts = [];
      for (let i = 0; i < f.n; i++) { const a = f.rot + (i / f.n) * TAU; pts.push([Math.cos(a) * f.r, Math.sin(a) * f.r * 1.5]); }
      for (let i = 0; i < f.n; i++) {
        const A = [0, 0], B = pts[i], C = pts[(i + 1) % f.n];
        const tris = [[A, B, C]];
        for (let d = 0; d < 2; d++) { const nt = []; for (const [a, b, c] of tris) { const ab = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], bc = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2], ca = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2]; nt.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]); } tris.splice(0, tris.length, ...nt); }
        for (const tri of tris) {
          const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
          const d = Math.hypot(cx, cy) || 1, sp = R(60, 240);
          frags.push({ x: f.x + cx, y: f.y + cy, z: 1, size: 1, verts: tri.map((v) => [v[0] - cx, v[1] - cy]), rot: 0, vr: R(-5, 5), fl: 0, vf: R(2, 7), vx: (cx / d) * sp, vy: (cy / d) * sp - 30, c: pick(pal), age: 0, life: R(2.5, 4.5) });
        }
      }
      waves.push({ x: f.x, y: f.y, a: 1 });
    }
    return (t, dt) => {
      blit(ctx, bg, 0, 0, W, H);
      // light beams
      ctx.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 4; k++) {
        const x0 = 40 + k * 95 + Math.sin(t * 0.2 + k) * 30, w0 = 30 + k * 8;
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, 'rgba(120,200,255,0.12)'); g.addColorStop(1, 'rgba(120,200,255,0)');
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 0.5 + k * 2);
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x0, 0); ctx.lineTo(x0 + w0, 0); ctx.lineTo(x0 + w0 * 3 - 140, H); ctx.lineTo(x0 - 140, H); ctx.closePath(); ctx.fill();
      }
      for (const b of bokeh) { b.y += b.v * dt; if (b.y < -b.r) { b.y = H + b.r; b.x = R(W); } dot(ctx, gs[b.c], b.x, b.y, b.r, b.a); }
      ctx.globalCompositeOperation = 'source-over';
      for (const p of shards) {
        p.y += p.vy * dt; p.x += p.vx * dt + Math.sin(t * 0.7 + p.fl) * 4 * dt; p.rot += p.vr * dt; p.fl += p.vf * dt;
        if (p.y > H + 30) Object.assign(p, mkShard(false));
        drawShard(p);
      }
      // forming crystal
      if (!form && t > nextForm) form = { x: R(90, W - 90), y: R(200, H - 260), r: R(38, 60), n: pick([4, 6, 6, 8]), rot: R(TAU), age: 0 };
      if (form) {
        form.age += dt;
        const g = easeOut(form.age / 0.8), pulse = 0.5 + 0.5 * Math.sin(form.age * 14);
        const col = '150,220,255';
        ctx.save(); ctx.translate(form.x, form.y);
        ctx.globalCompositeOperation = 'lighter';
        dot(ctx, gs['130,215,255'], 0, 0, form.r * 3, 0.4 * g + (form.age > 1.4 ? 0.3 * pulse : 0));
        ctx.beginPath();
        for (let i = 0; i <= form.n; i++) { const a = form.rot + (i / form.n) * TAU; const px = Math.cos(a) * form.r * g, py = Math.sin(a) * form.r * 1.5 * g; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
        ctx.globalAlpha = 0.25; ctx.fillStyle = `rgb(${col})`; ctx.fill();
        ctx.globalAlpha = 0.9; ctx.strokeStyle = 'rgb(220,245,255)'; ctx.lineWidth = 1.5; ctx.stroke();
        for (let i = 0; i < form.n; i++) { const a = form.rot + (i / form.n) * TAU; ctx.globalAlpha = 0.5 * g; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * form.r * g, Math.sin(a) * form.r * 1.5 * g); ctx.stroke(); }
        if (form.age > 1.3) {
          ctx.globalAlpha = 0.9; ctx.strokeStyle = 'rgb(255,255,255)'; ctx.lineWidth = 1;
          const cr = clamp((form.age - 1.3) / 0.6);
          for (let i = 0; i < 5; i++) { const a = form.rot * 3 + i * 1.3; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * form.r * cr * 0.9, Math.sin(a) * form.r * 1.4 * cr * 0.9); ctx.stroke(); }
        }
        ctx.restore();
        ctx.globalCompositeOperation = 'source-over';
        if (form.age > 2.0) { shatter(form); form = null; nextForm = t + R(2.5, 4); }
      }
      for (let i = frags.length - 1; i >= 0; i--) {
        const p = frags[i]; p.age += dt;
        if (p.age > p.life) { frags.splice(i, 1); continue; }
        p.vx *= Math.pow(0.35, dt); p.vy = p.vy * Math.pow(0.35, dt) + 40 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; p.fl += p.vf * dt;
        drawShard(p, 1 - easeIn(p.age / p.life));
      }
      ctx.globalCompositeOperation = 'lighter';
      for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i]; w.a -= dt * 1.3;
        if (w.a <= 0) { waves.splice(i, 1); continue; }
        const rr = (1 - w.a) * 260;
        ctx.globalAlpha = w.a; ctx.strokeStyle = 'rgb(190,235,255)'; ctx.lineWidth = 1 + 4 * w.a;
        ctx.beginPath(); ctx.ellipse(w.x, w.y, rr, rr * 1.2, 0, 0, TAU); ctx.stroke();
        dot(ctx, wg, w.x, w.y, 160, Math.pow(w.a, 3) * 0.7);
      }
      ctx.globalCompositeOperation = 'source-over';
      vignette(ctx, '1,3,15', 0.55, 0.7);
    };
  },
});

/* ---------- 5. Aurora Wings ---------- */
scene('realm', {
  id: 'aurora-wings', name: 'Aurora Wings', line: 'Winged fairy lights trace trails under an aurora over a still lake.',
  make(S) {
    const ctx = S.ctx, HZ = 600;
    const A = asset('aurora', () => {
      const sky = off(W, HZ, (x) => {
        const g = x.createLinearGradient(0, 0, 0, HZ);
        g.addColorStop(0, '#01030f'); g.addColorStop(0.55, '#06133a'); g.addColorStop(1, '#0e2c48');
        x.fillStyle = g; x.fillRect(0, 0, W, HZ);
      }, 1);
      const stars = starLayer(260, 31, HZ * 0.95, { bias: 1.4 });
      const mk = (top, mid, bot) => off(4, 160, (x) => {
        const g = x.createLinearGradient(0, 0, 0, 160);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.35, `rgba(${top},0.35)`); g.addColorStop(0.75, `rgba(${mid},0.75)`);
        g.addColorStop(0.93, `rgba(${bot},1)`); g.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = g; x.fillRect(0, 0, 4, 160);
      }, 1);
      const strips = [mk('120,70,255', '50,255,160', '200,255,220'), mk('255,80,200', '80,200,255', '220,240,255'), mk('100,120,255', '60,255,190', '190,255,230')];
      const land = off(W, 120, (x) => {
        const rnd = mulberry(77);
        x.fillStyle = '#0c1b36'; x.beginPath(); x.moveTo(0, 120);
        for (let px = 0; px <= W; px += 10) x.lineTo(px, 40 + Math.sin(px * 0.017) * 22 + Math.sin(px * 0.05) * 8 + rnd() * 4);
        x.lineTo(W, 120); x.closePath(); x.fill();
        x.fillStyle = '#060d1d'; x.beginPath(); x.moveTo(0, 120);
        for (let px = 0; px <= W; px += 8) x.lineTo(px, 72 + Math.sin(px * 0.023 + 2) * 16 + rnd() * 3);
        x.lineTo(W, 120); x.closePath(); x.fill();
        x.fillStyle = '#02050d';
        for (let px = -4; px < W + 4; px += R(5, 9)) { const th = 14 + rnd() * 22; x.beginPath(); x.moveTo(px, 121); x.lineTo(px + 4, 120 - th); x.lineTo(px + 8, 121); x.fill(); }
        x.fillRect(0, 112, W, 8);
      });
      return { sky, stars, strips, land };
    });
    const FC = ['120,255,210', '255,140,220', '255,220,120', '140,180,255', '160,255,140'];
    const fairies = Array.from({ length: 9 }, (_, i) => ({ c: FC[i % FC.length], ph: R(TAU), sx: R(0.15, 0.35), sy: R(0.2, 0.45), ax: R(110, 160), ay: R(100, 190), cy: R(260, 460), trail: [], w: R(16, 22) }));
    const ff = Array.from({ length: 26 }, () => ({ x: R(W), y: R(HZ - 20, HZ + 6), ph: R(TAU), v: R(0.6, 1.6) }));
    const fg = {}; FC.forEach((c) => (fg[c] = glow(c)));
    const wg = glow('255,255,255'), fly = glow('255,230,140');
    let shoot = null, nextShoot = 3;
    return (t, dt) => {
      blit(ctx, A.sky, 0, 0, W, HZ);
      ctx.globalAlpha = 1; blit(ctx, A.stars, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      // aurora curtains
      const bands = [{ y: 210, h: 150, s: 0 }, { y: 300, h: 120, s: 1 }, { y: 380, h: 95, s: 2 }];
      for (let b = 0; b < 3; b++) {
        const B = bands[b];
        for (let x = -4; x < W + 4; x += 3) {
          const y = B.y + Noise.n3(x * 0.0045 + b * 7, t * 0.06, b) * 140 + Math.sin(x * 0.012 + t * 0.25 + b) * 26;
          const h = B.h + Noise.n3(x * 0.011, t * 0.15 + b * 5, 2) * 110;
          const a = clamp(0.25 + Noise.n3(x * 0.03 - t * 0.35, b * 3, t * 0.1) * 1.2) * (b === 1 ? 0.6 : 0.85);
          if (a < 0.02 || h < 10) continue;
          ctx.globalAlpha = a;
          ctx.drawImage(A.strips[B.s].c, x, y - h, 3.6, h + 22);
        }
      }
      // shooting star
      if (!shoot && t > nextShoot) shoot = { x: R(60, W), y: R(30, 180), a: 0 };
      if (shoot) {
        shoot.a += dt * 1.6;
        const L = 90, hx = shoot.x - shoot.a * 260, hy = shoot.y + shoot.a * 110;
        const g = ctx.createLinearGradient(hx, hy, hx + L, hy - L * 0.42);
        g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = Math.sin(Math.PI * clamp(shoot.a)); ctx.strokeStyle = g; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + L, hy - L * 0.42); ctx.stroke();
        if (shoot.a >= 1) { shoot = null; nextShoot = t + R(4, 9); }
      }
      // fairies
      ctx.lineCap = 'round';
      for (const f of fairies) {
        const tt = t + f.ph * 10;
        const x = W / 2 + Math.sin(tt * f.sx + f.ph) * f.ax + Noise.n2(tt * 0.2, f.ph) * 80;
        const y = f.cy + Math.sin(tt * f.sy * 1.7 + f.ph * 2) * f.ay * 0.6 + Noise.n2(f.ph, tt * 0.2) * 70;
        f.trail.unshift([x, y]); if (f.trail.length > 34) f.trail.pop();
        for (let i = 1; i < f.trail.length; i++) {
          const k = 1 - i / f.trail.length;
          ctx.globalAlpha = k * 0.55; ctx.strokeStyle = `rgb(${f.c})`; ctx.lineWidth = 0.6 + k * 2.6;
          ctx.beginPath(); ctx.moveTo(f.trail[i - 1][0], f.trail[i - 1][1]); ctx.lineTo(f.trail[i][0], f.trail[i][1]); ctx.stroke();
        }
        const [px, py] = f.trail[Math.min(2, f.trail.length - 1)];
        const head = Math.atan2(y - py, x - px);
        const flap = 0.25 + 0.75 * Math.abs(Math.sin(t * 22 + f.ph * 5));
        ctx.save(); ctx.translate(x, y); ctx.rotate(head + Math.PI / 2);
        ctx.fillStyle = `rgba(${f.c},0.38)`; ctx.globalAlpha = 1;
        for (const sd of [-1, 1]) {
          ctx.save(); ctx.scale(sd * flap, 1);
          ctx.beginPath(); ctx.ellipse(f.w * 0.5, -f.w * 0.25, f.w * 0.55, f.w * 0.26, -0.5, 0, TAU); ctx.fill();
          ctx.beginPath(); ctx.ellipse(f.w * 0.38, f.w * 0.15, f.w * 0.36, f.w * 0.16, 0.5, 0, TAU); ctx.fill();
          ctx.restore();
        }
        ctx.restore();
        dot(ctx, fg[f.c], x, y, 22, 0.9);
        dot(ctx, wg, x, y, 5, 1);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1; blit(ctx, A.land, 0, HZ - 118);
      // reflection
      const sc = S.scale;
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 0.62;
      // In device pixels, so the stage's cover offset (S.ox, S.oy) is added here.
      ctx.translate(0, 2 * (S.oy + HZ * sc)); ctx.scale(1, -1);
      const RH = H - HZ;
      const rx = Math.round(S.ox), ry = Math.round(S.oy + (HZ - RH) * sc), rw = Math.round(W * sc), rh = Math.round(RH * sc);
      ctx.drawImage(S.canvas, rx, ry, rw, rh, rx, ry, rw, rh);
      ctx.restore();
      S.reset();
      const wg2 = ctx.createLinearGradient(0, HZ, 0, H);
      wg2.addColorStop(0, 'rgba(3,10,26,0.12)'); wg2.addColorStop(1, 'rgba(1,3,10,0.8)');
      ctx.fillStyle = wg2; ctx.fillRect(0, HZ, W, H - HZ);
      // ripples
      ctx.strokeStyle = 'rgba(160,220,255,0.12)'; ctx.lineWidth = 1;
      for (let i = 0; i < 26; i++) {
        const y = HZ + 6 + Math.pow(i / 26, 1.6) * (H - HZ - 10);
        const x = ((i * 97 + t * (10 + i)) % (W + 120)) - 60, len = 20 + i * 3;
        ctx.globalAlpha = 0.6 + 0.4 * Math.sin(t * 1.5 + i);
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y); ctx.stroke();
      }
      ctx.fillStyle = '#02050d'; ctx.globalAlpha = 1; ctx.fillRect(0, HZ - 1, W, 3);
      ctx.globalCompositeOperation = 'lighter';
      for (const f of ff) { const a = Math.max(0, Math.sin(t * f.v + f.ph)); dot(ctx, fly, f.x + Math.sin(t * 0.5 + f.ph) * 6, f.y - 4 + Math.cos(t * 0.7 + f.ph) * 3, 5, a * 0.8); }
      ctx.globalCompositeOperation = 'source-over';
    };
  },
});

/* ================= SHADOW HUNTER ================= */
const HFONT = (w, s) => `${w} ${s}px "Chakra Petch", "Segoe UI", system-ui, sans-serif`;

function glitchSlices(S, n = 4, maxShift = 10) {
  const ctx = S.ctx, sc = S.scale;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  for (let i = 0; i < n; i++) {
    // Anywhere on the canvas, which is the pane rather than the whole scene.
    const y = Math.floor(R(S.canvas.height)), h = Math.floor(R(4, 26) * sc), dx = Math.round(R(-maxShift, maxShift) * sc);
    if (y + h > S.canvas.height) continue;
    ctx.drawImage(S.canvas, 0, y, S.canvas.width, h, dx, y, S.canvas.width, h);
  }
  ctx.restore();
  S.reset();
}

/* ---------- 1. System Alert ---------- */
scene('hunter', {
  id: 'system-alert', name: 'System Alert', line: 'Holographic system windows announce level-ups, quests and warnings.',
  make(S) {
    const ctx = S.ctx, CX = 190, CY = 420, PW = 300;
    const BLUE = '90,185,255', RED = '255,72,96';
    const MSGS = [
      { title: 'LEVEL UP', icon: '!', lines: ['Your level has increased.'], big: 'LV 41  →  LV 42' },
      { title: 'SKILL ACQUIRED', icon: 'd', lines: ['[ Phantom Step ]   Rank S', 'Move unseen for 10 seconds.'] },
      { title: 'QUEST', icon: '!', lines: ['Clear the dungeon before', 'the timer reaches zero.'], timer: true },
      { title: 'STATUS', icon: 'd', stats: [['STR', 87], ['AGI', 92], ['INT', 64], ['VIT', 80], ['SENSE', 71]] },
      { title: 'WARNING', icon: '!', lines: ['A powerful presence is', 'approaching this area.'], red: true },
      { title: 'REWARD', icon: 'd', lines: ['+ 2,500 EXP', '+ 1 Skill Point', 'Item acquired: Moonlit Dagger'] },
    ];
    const DUR = 5.4;
    const A = asset('sys', () => {
      const bg = off(W, H, (x) => {
        const g = x.createRadialGradient(CX, CY, 0, CX, CY, 620);
        g.addColorStop(0, '#0b2250'); g.addColorStop(0.45, '#04102a'); g.addColorStop(1, '#010309');
        x.fillStyle = g; x.fillRect(0, 0, W, H);
      }, 1);
      const s = 16, hx = Math.sqrt(3) * s, rowH = 1.5 * s;
      const hex = off(W, H + rowH * 2, (x) => {
        x.strokeStyle = 'rgba(90,185,255,0.07)'; x.lineWidth = 1;
        for (let r = -1, y = 0; y < H + rowH * 3; r++, y = r * rowH) {
          for (let c = -1; c * hx < W + hx; c++) {
            const cx = c * hx + (r % 2 ? hx / 2 : 0), cy = r * rowH;
            x.beginPath();
            for (let i = 0; i <= 6; i++) { const a = Math.PI / 6 + (i / 6) * TAU; i ? x.lineTo(cx + Math.cos(a) * s, cy + Math.sin(a) * s) : x.moveTo(cx + Math.cos(a) * s, cy + Math.sin(a) * s); }
            x.stroke();
          }
        }
      });
      const ring = off(400, 400, (x) => {
        x.translate(200, 200); x.strokeStyle = 'rgb(90,185,255)';
        x.lineWidth = 1; x.beginPath(); x.arc(0, 0, 190, 0, TAU); x.stroke();
        x.lineWidth = 3; for (let i = 0; i < 6; i++) { x.beginPath(); x.arc(0, 0, 178, (i / 6) * TAU, (i / 6) * TAU + 0.6); x.stroke(); }
        x.lineWidth = 1; for (let i = 0; i < 120; i++) { const a = (i / 120) * TAU, l = i % 10 === 0 ? 10 : 4; x.beginPath(); x.moveTo(Math.cos(a) * 160, Math.sin(a) * 160); x.lineTo(Math.cos(a) * (160 + l), Math.sin(a) * (160 + l)); x.stroke(); }
        x.setLineDash([2, 6]); x.beginPath(); x.arc(0, 0, 140, 0, TAU); x.stroke();
      });
      const scan = off(W, H, (x) => { x.fillStyle = 'rgba(0,0,0,0.22)'; for (let y = 0; y < H; y += 3) x.fillRect(0, y, W, 1); }, 1);
      return { bg, hex, hexStep: rowH * 2, ring, scan };
    });
    const parts = Array.from({ length: 70 }, () => ({ x: R(W), y: R(H), v: R(12, 45), s: R(1, 2.6), ph: R(TAU) }));
    const GHOST = ['MP  1,240 / 1,240', 'HP  100%', 'FATIGUE  0', 'GOLD  12,400', 'SYNC  100%', 'EXP  86.4%', 'AREA  B-17', 'SIGNAL  STABLE'];
    const SLOTS = [[22, 84], [212, 128], [52, 206], [205, 590], [24, 660], [188, 742]];
    const ghosts = Array.from({ length: 6 }, (_, i) => mkGhost(i, true));
    function mkGhost(i, init) {
      const [sx, sy] = SLOTS[i];
      return { x: sx + R(-8, 8), y: sy + R(-6, 10), w: R(118, 145), h: R(38, 56), txt: pick(GHOST), age: init ? R(0, 7) : 0, life: R(6, 9), bars: RI(1, 3), i };
    }
    let msgI = 0, mAge = 0, glitchT = 0, nextGlitch = 2;
    const bg = glow('90,185,255'), rg = glow('255,72,96');
    function panelGeom(m) {
      const body = m.stats ? m.stats.length * 25 + 14 : m.lines.length * 25 + (m.big ? 46 : 0) + (m.timer ? 40 : 0) + 12;
      return { w: PW, h: 50 + body };
    }
    function drawPanel(m, age) {
      const col = m.red ? RED : BLUE;
      const g = panelGeom(m);
      let wF, hF, alpha = 1;
      if (age < 0.22) { wF = easeOut(age / 0.22); hF = 0; }
      else { wF = 1; hF = easeOut((age - 0.22) / 0.22); }
      const close = DUR - age;
      if (close < 0.5) {
        if (close < 0.28) { hF = Math.min(hF, easeOut(close / 0.28)); }
        alpha = Math.random() < 0.4 ? 0.35 : 1;
      }
      if (age < 0.12) alpha = Math.random() < 0.5 ? 0.3 : 1;
      const jx = m.red ? R(-1.5, 1.5) : 0;
      const w = g.w * wF, h = Math.max(2, g.h * hF), x0 = CX - w / 2 + jx, y0 = CY - h / 2;
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = alpha;
      ctx.fillStyle = m.red ? 'rgba(46,6,16,0.86)' : 'rgba(6,24,60,0.86)';
      ctx.fillRect(x0, y0, w, h);
      const ig = ctx.createLinearGradient(0, y0, 0, y0 + h);
      ig.addColorStop(0, `rgba(${col},0.24)`); ig.addColorStop(0.4, `rgba(${col},0.04)`); ig.addColorStop(1, `rgba(${col},0.12)`);
      ctx.fillStyle = ig; ctx.fillRect(x0, y0, w, h);
      ctx.globalCompositeOperation = 'lighter';
      dot(ctx, m.red ? rg : bg, CX, CY, 260, 0.22 * alpha);
      ctx.strokeStyle = `rgba(${col},0.22)`; ctx.lineWidth = 7; ctx.strokeRect(x0, y0, w, h);
      ctx.strokeStyle = `rgba(${col},0.95)`; ctx.lineWidth = 1.2; ctx.strokeRect(x0, y0, w, h);
      if (hF > 0.3) {
        ctx.strokeStyle = 'rgba(230,248,255,0.95)'; ctx.lineWidth = 2.4;
        const L = 16;
        for (const [cx, cy, sx, sy] of [[x0, y0, 1, 1], [x0 + w, y0, -1, 1], [x0, y0 + h, 1, -1], [x0 + w, y0 + h, -1, -1]]) {
          ctx.beginPath(); ctx.moveTo(cx + sx * L, cy - sy * 3); ctx.lineTo(cx - sx * 3, cy - sy * 3); ctx.lineTo(cx - sx * 3, cy + sy * L); ctx.stroke();
        }
      }
      if (hF < 1) return;
      // scan sweep
      const sy = y0 + ((age * 120) % h);
      ctx.fillStyle = `rgba(${col},0.18)`; ctx.fillRect(x0, sy, w, 2);
      // header
      const ix = x0 + 26, iy = y0 + 25;
      ctx.strokeStyle = `rgba(${col},1)`; ctx.lineWidth = 1.6;
      if (m.icon === '!') { ctx.beginPath(); ctx.arc(ix, iy, 11, 0, TAU); ctx.stroke(); ctx.fillStyle = 'rgb(235,248,255)'; ctx.fillRect(ix - 1.3, iy - 6.5, 2.6, 8); ctx.fillRect(ix - 1.3, iy + 3, 2.6, 2.6); }
      else { ctx.beginPath(); ctx.moveTo(ix, iy - 11); ctx.lineTo(ix + 11, iy); ctx.lineTo(ix, iy + 11); ctx.lineTo(ix - 11, iy); ctx.closePath(); ctx.stroke(); ctx.fillStyle = 'rgb(235,248,255)'; ctx.fillRect(ix - 2.5, iy - 2.5, 5, 5); }
      ctx.fillStyle = 'rgb(240,250,255)'; ctx.font = HFONT(700, 17); ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
      ctx.fillText(m.title, x0 + 46, iy + 1);
      if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
      ctx.strokeStyle = `rgba(${col},0.5)`; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x0 + 14, y0 + 48); ctx.lineTo(x0 + w - 14, y0 + 48); ctx.stroke();
      // body
      const typed = Math.floor((age - 0.45) * 48);
      let used = 0, y = y0 + 72;
      ctx.textAlign = 'center';
      if (m.stats) {
        m.stats.forEach(([k, v], i) => {
          const yy = y0 + 70 + i * 25, f = easeOut((age - 0.5 - i * 0.12) / 0.7);
          ctx.textAlign = 'left'; ctx.font = HFONT(600, 14); ctx.fillStyle = 'rgb(200,230,255)'; ctx.fillText(k, x0 + 24, yy);
          ctx.textAlign = 'right'; ctx.fillStyle = 'rgb(240,250,255)'; ctx.fillText(String(Math.round(v * f)), x0 + w - 22, yy);
          ctx.fillStyle = `rgba(${col},0.18)`; ctx.fillRect(x0 + 88, yy - 2, w - 150, 4);
          ctx.fillStyle = `rgba(${col},0.95)`; ctx.fillRect(x0 + 88, yy - 2, (w - 150) * (v / 100) * f, 4);
        });
        return;
      }
      ctx.font = HFONT(500, 15);
      for (const ln of m.lines) {
        const show = clamp(typed - used, 0, ln.length);
        used += ln.length;
        ctx.fillStyle = 'rgb(214,236,255)';
        ctx.fillText(ln.slice(0, show), CX + jx, y);
        y += 25;
      }
      if (m.big && typed > used) {
        ctx.font = HFONT(700, 24); ctx.fillStyle = 'rgb(245,252,255)';
        ctx.fillText(m.big, CX, y + 14);
        dot(ctx, bg, CX, y + 14, 90, 0.25);
      }
      if (m.timer && typed > used) {
        const rem = 3599 - (Math.floor(S.t) % 3600), mm = String(Math.floor(rem / 60)).padStart(2, '0'), ss = String(rem % 60).padStart(2, '0');
        ctx.font = HFONT(600, 13); ctx.fillStyle = `rgba(${col},1)`; ctx.fillText('TIME LEFT', CX, y + 4);
        ctx.font = HFONT(700, 22); ctx.fillStyle = 'rgb(245,252,255)'; ctx.fillText(`00:${mm}:${ss}`, CX, y + 26);
      }
    }
    function drawGhost(gh, dt) {
      gh.age += dt; gh.y -= 4 * dt;
      if (gh.age > gh.life) Object.assign(gh, mkGhost(gh.i, false));
      const a = Math.sin(Math.PI * clamp(gh.age / gh.life)) * 0.3;
      ctx.globalAlpha = a;
      ctx.strokeStyle = 'rgb(90,185,255)'; ctx.lineWidth = 1; ctx.strokeRect(gh.x, gh.y, gh.w, gh.h);
      ctx.fillStyle = 'rgba(90,185,255,0.08)'; ctx.fillRect(gh.x, gh.y, gh.w, gh.h);
      ctx.fillStyle = 'rgb(170,220,255)'; ctx.font = HFONT(600, 10); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(gh.txt, gh.x + 8, gh.y + 12);
      for (let b = 0; b < gh.bars; b++) { const bw = (gh.w - 16) * (0.4 + 0.5 * Math.abs(Math.sin(gh.age * 0.7 + b + gh.i))); ctx.fillRect(gh.x + 8, gh.y + 24 + b * 8, bw, 3); }
    }
    return (t, dt) => {
      blit(ctx, A.bg, 0, 0, W, H);
      ctx.globalAlpha = 1; blit(ctx, A.hex, 0, -((t * 6) % A.hexStep));
      // floor grid
      const HY = 700;
      ctx.strokeStyle = 'rgba(90,185,255,0.16)'; ctx.lineWidth = 1;
      for (let i = -10; i <= 10; i++) { ctx.beginPath(); ctx.moveTo(CX + i * 8, HY); ctx.lineTo(CX + i * 60, H); ctx.stroke(); }
      for (let k = 0; k < 8; k++) { const u = ((k + (t * 0.5) % 1) / 8), y = HY + Math.pow(u, 2.2) * (H - HY); ctx.globalAlpha = u; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      ctx.globalAlpha = 1;
      const fg = ctx.createLinearGradient(0, HY - 40, 0, HY + 20); fg.addColorStop(0, 'rgba(90,185,255,0)'); fg.addColorStop(0.7, 'rgba(90,185,255,0.18)'); fg.addColorStop(1, 'rgba(90,185,255,0)');
      ctx.fillStyle = fg; ctx.fillRect(0, HY - 40, W, 60);
      // rings
      ctx.globalCompositeOperation = 'lighter';
      ctx.save(); ctx.translate(CX, CY); ctx.rotate(t * 0.08); ctx.globalAlpha = 0.2; blit(ctx, A.ring, -200, -200);
      ctx.rotate(-t * 0.2); ctx.scale(0.7, 0.7); ctx.globalAlpha = 0.14; blit(ctx, A.ring, -200, -200); ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
      ghosts.forEach((g) => drawGhost(g, dt));
      ctx.globalCompositeOperation = 'lighter';
      for (const p of parts) {
        p.y -= p.v * dt; if (p.y < -4) { p.y = H + 4; p.x = R(W); }
        ctx.globalAlpha = 0.35 + 0.45 * Math.abs(Math.sin(t * 3 + p.ph));
        ctx.fillStyle = 'rgb(120,200,255)'; ctx.fillRect(p.x, p.y, p.s, p.s);
      }
      // panel
      mAge += dt;
      if (mAge > DUR) { mAge = 0; msgI = (msgI + 1) % MSGS.length; }
      const m = MSGS[msgI];
      drawPanel(m, mAge);
      ctx.globalCompositeOperation = 'source-over';
      if (m.red) { const p = 0.5 + 0.5 * Math.sin(t * 6); vignette(ctx, '120,0,20', 0.45, 0.35 + 0.25 * p); }
      // glitch
      if (t > nextGlitch) { glitchT = R(0.08, 0.2); nextGlitch = t + R(2.5, 5); }
      if (glitchT > 0 || DUR - mAge < 0.45) { glitchSlices(S, RI(2, 5), 9); glitchT -= dt; }
      ctx.globalAlpha = 0.28; blit(ctx, A.scan, 0, 0, W, H); ctx.globalAlpha = 1;
      vignette(ctx, '0,2,8', 0.55, 0.6);
    };
  },
});

/* ---------- 2. Blue Gate ---------- */
scene('hunter', {
  id: 'blue-gate', name: 'Blue Gate', line: 'A swirling portal tears open above a rain-soaked city at night.',
  make(S) {
    const ctx = S.ctx, GX = 190, GY = 318, RX = 112, RY = 160, CITY = 560;
    const A = asset('gate', () => {
      const rnd = mulberry(91);
      const sky = off(W, H, (x) => {
        const g = x.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, '#01030b'); g.addColorStop(0.4, '#06122e'); g.addColorStop(0.68, '#0d2552'); g.addColorStop(1, '#040a18');
        x.fillStyle = g; x.fillRect(0, 0, W, H);
      }, 1);
      const vortex = off(760, 760, (x) => {
        x.translate(380, 380);
        for (let i = 0; i < 170; i++) {
          const r = 150 + Math.pow(rnd(), 0.7) * 220, a = rnd() * TAU + r * 0.013, pr = 30 + rnd() * 55;
          const lit = clamp(1 - (r - 150) / 220);
          const c = mixRGB([12, 22, 52], [70, 140, 240], lit * 0.8).join(',');
          const px = Math.cos(a) * r, py = Math.sin(a) * r;
          const g = x.createRadialGradient(px, py, 0, px, py, pr);
          g.addColorStop(0, `rgba(${c},${0.32 + lit * 0.25})`); g.addColorStop(1, `rgba(${c},0)`);
          x.fillStyle = g; x.beginPath(); x.arc(px, py, pr, 0, TAU); x.fill();
        }
      });
      const city = off(W, H - CITY, (x) => {
        const ch = H - CITY;
        let bx = -10;
        while (bx < W + 10) {
          const bw = 18 + rnd() * 30, bh = 90 + rnd() * 150;
          x.fillStyle = '#0c1a3a'; x.fillRect(bx, ch - bh - 60, bw, bh + 60);
          bx += bw + rnd() * 4;
        }
        bx = -10;
        while (bx < W + 10) {
          const bw = 26 + rnd() * 44, bh = 60 + rnd() * 170 + (Math.abs(bx - GX) > 120 ? 40 : 0);
          const top = ch - bh;
          x.fillStyle = '#03060f'; x.fillRect(bx, top, bw, bh);
          if (rnd() < 0.3) { x.fillRect(bx + bw * 0.45, top - 18 - rnd() * 20, 2, 40); }
          for (let wy = top + 8; wy < ch - 6; wy += 9) for (let wx = bx + 4; wx < bx + bw - 5; wx += 7) {
            if (rnd() < 0.22) { x.fillStyle = rnd() < 0.6 ? `rgba(255,205,140,${0.4 + rnd() * 0.5})` : `rgba(140,200,255,${0.4 + rnd() * 0.5})`; x.fillRect(wx, wy, 3, 4); }
          }
          const lit = clamp(1 - Math.abs(bx + bw / 2 - GX) / 240);
          x.fillStyle = `rgba(120,200,255,${0.25 + 0.6 * lit})`; x.fillRect(bx, top, bw, 1.5);
          const side = bx + bw / 2 < GX ? bx + bw - 1.5 : bx;
          x.fillStyle = `rgba(90,170,255,${0.35 * lit})`; x.fillRect(side, top, 1.5, bh * 0.6);
          bx += bw + rnd() * 3;
        }
        const g = x.createLinearGradient(0, ch - 90, 0, ch);
        g.addColorStop(0, 'rgba(40,90,170,0)'); g.addColorStop(1, 'rgba(40,90,170,0.35)');
        x.fillStyle = g; x.fillRect(0, ch - 90, W, 90);
      });
      return { sky, vortex, city };
    });
    const parts = Array.from({ length: 170 }, () => ({ r: R(0.05, 1.1), a: R(TAU), s: R(1, 3.2) }));
    const rain = Array.from({ length: 150 }, () => ({ x: R(-40, W + 40), y: R(H), l: R(12, 26), v: R(650, 950) }));
    const debris = Array.from({ length: 24 }, () => mkDeb(true));
    function mkDeb(init) { return { a: R(TAU), d: init ? R(140, 470) : R(380, 480), rot: R(TAU), vr: R(-3, 3), s: R(2, 6), pts: Array.from({ length: 5 }, (_, i) => { const an = (i / 5) * TAU + R(-0.3, 0.3); return [Math.cos(an) * R(0.6, 1), Math.sin(an) * R(0.6, 1)]; }) }; }
    let bolts = [], nextBolt = 1.2, flash = 0, waves = [], nextWave = 1.5;
    const bg = glow('80,150,255'), wg = glow('220,245,255'), cg = glow('140,210,255');
    const rimPath = (t) => {
      const N = 96, pts = [];
      for (let i = 0; i < N; i++) {
        const th = (i / N) * TAU;
        const rr = 1 + 0.075 * Noise.n3(Math.cos(th) * 1.6, Math.sin(th) * 1.6, t * 0.7) + 0.018 * Math.sin(th * 23 + t * 9);
        pts.push([Math.cos(th) * RY * rr, Math.sin(th) * RY * rr]);
      }
      return pts;
    };
    return (t, dt) => {
      blit(ctx, A.sky, 0, 0, W, H);
      if (flash > 0) { ctx.fillStyle = `rgba(120,180,255,${flash * 0.18})`; ctx.fillRect(0, 0, W, H); flash -= dt * 4; }
      ctx.globalCompositeOperation = 'lighter';
      dot(ctx, bg, GX, GY, 420, 0.5 + 0.08 * Math.sin(t * 2));
      ctx.globalCompositeOperation = 'source-over';
      ctx.save(); ctx.translate(GX, GY); ctx.scale(1.05, 1.3); ctx.rotate(t * 0.06); ctx.globalAlpha = 0.85; blit(ctx, A.vortex, -380, -380); ctx.restore();
      // gate body
      const pts = rimPath(t);
      ctx.save(); ctx.translate(GX, GY); ctx.scale(RX / RY, 1);
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath();
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, RY);
      g.addColorStop(0, '#f2fcff'); g.addColorStop(0.12, '#a6e6ff'); g.addColorStop(0.36, '#3f8cff'); g.addColorStop(0.7, '#1631a6'); g.addColorStop(0.9, '#0a165e'); g.addColorStop(1, '#2d6dff');
      ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fill();
      ctx.save(); ctx.clip();
      ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      for (let k = 0; k < 7; k++) {
        ctx.beginPath();
        for (let r = 0.06; r <= 1.1; r += 0.03) { const th = (k / 7) * TAU + t * 1.1 + r * 4.4; const px = Math.cos(th) * r * RY, py = Math.sin(th) * r * RY; r === 0.06 ? ctx.moveTo(px, py) : ctx.lineTo(px, py); }
        ctx.strokeStyle = 'rgba(170,225,255,0.16)'; ctx.lineWidth = 16; ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 2; ctx.stroke();
      }
      for (const p of parts) {
        p.a += (0.5 + 2.2 * (1 - p.r)) * dt * 1.4; p.r -= dt * 0.16 * (0.3 + p.r);
        if (p.r < 0.04) { p.r = R(0.9, 1.1); p.a = R(TAU); }
        dot(ctx, cg, Math.cos(p.a) * p.r * RY, Math.sin(p.a) * p.r * RY, p.s * 2.2, 0.55 * (1 - p.r * 0.5));
      }
      ctx.restore();
      ctx.globalCompositeOperation = 'lighter';
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(90,170,255,0.2)'; ctx.lineWidth = 22; ctx.stroke();
      ctx.strokeStyle = 'rgba(130,210,255,0.6)'; ctx.lineWidth = 6; ctx.stroke();
      ctx.strokeStyle = 'rgba(240,252,255,0.95)'; ctx.lineWidth = 1.8; ctx.stroke();
      ctx.restore();
      ctx.globalCompositeOperation = 'lighter';
      dot(ctx, wg, GX, GY, 80 + 8 * Math.sin(t * 3), 0.75);
      // waves
      if (t > nextWave) { waves.push({ a: 1 }); nextWave = t + R(3, 4.5); }
      for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i]; w.a -= dt * 0.7; if (w.a <= 0) { waves.splice(i, 1); continue; }
        const s = 1 + (1 - w.a) * 1.6;
        ctx.globalAlpha = w.a * 0.6; ctx.strokeStyle = 'rgb(140,210,255)'; ctx.lineWidth = 2 + 6 * w.a;
        ctx.beginPath(); ctx.ellipse(GX, GY, RX * s, RY * s, 0, 0, TAU); ctx.stroke();
      }
      // lightning
      if (t > nextBolt) {
        const th = R(TAU), sx = GX + Math.cos(th) * RX, sy = GY + Math.sin(th) * RY;
        const L = R(90, 230), an = th + R(-0.6, 0.6);
        bolts.push({ segs: forkBolt(sx, sy, sx + Math.cos(an) * L, sy + Math.sin(an) * L * 1.2, 60, 2), life: R(0.16, 0.3), age: 0 });
        flash = 1; nextBolt = t + R(0.8, 2.6);
      }
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i]; b.age += dt; if (b.age > b.life) { bolts.splice(i, 1); continue; }
        const a = (1 - b.age / b.life) * (Math.random() < 0.3 ? 0.4 : 1);
        b.segs.forEach((s, k) => drawBolt(ctx, s, '120,190,255', a * (k ? 0.6 : 1), k ? 1 : 1.6));
      }
      ctx.globalCompositeOperation = 'source-over';
      // debris
      for (const d of debris) {
        d.d -= (20 + 3000 / d.d) * dt * 0.6; d.a += (18 / d.d) * dt * 3; d.rot += d.vr * dt;
        if (d.d < RY * 0.95) Object.assign(d, mkDeb(false));
        const x = GX + Math.cos(d.a) * d.d * (RX / RY) * 1.2, y = GY + Math.sin(d.a) * d.d;
        const s = d.s * clamp(d.d / 260, 0.4, 1);
        ctx.save(); ctx.translate(x, y); ctx.rotate(d.rot);
        ctx.beginPath(); d.pts.forEach((p, i) => (i ? ctx.lineTo(p[0] * s, p[1] * s) : ctx.moveTo(p[0] * s, p[1] * s))); ctx.closePath();
        ctx.globalAlpha = clamp((d.d - RY) / 60); ctx.fillStyle = '#081022'; ctx.fill();
        ctx.strokeStyle = 'rgba(140,210,255,0.8)'; ctx.lineWidth = 0.8; ctx.stroke(); ctx.restore();
      }
      ctx.globalAlpha = 1; blit(ctx, A.city, 0, CITY);
      if (flash > 0) { ctx.fillStyle = `rgba(150,200,255,${flash * 0.08})`; ctx.fillRect(0, CITY, W, H - CITY); }
      // rain
      ctx.strokeStyle = 'rgba(170,210,255,0.3)'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (const r of rain) {
        r.y += r.v * dt; r.x -= r.v * 0.15 * dt;
        if (r.y > H) { r.y = R(-40, -5); r.x = R(-20, W + 60); }
        ctx.moveTo(r.x, r.y); ctx.lineTo(r.x + r.l * 0.15, r.y - r.l);
      }
      ctx.stroke();
      vignette(ctx, '0,2,10', 0.55, 0.7, GX, GY + 80);
    };
  },
});

/* ---------- 3. Shadow Legion ---------- */
function soldierPath(ctx, v) {
  ctx.beginPath();
  ctx.moveTo(-0.24, 0);
  [[-0.19, -0.07], [-0.15, 0.012], [-0.1, -0.06], [-0.05, 0.015], [0, -0.07], [0.05, 0.015], [0.1, -0.06], [0.15, 0.012], [0.19, -0.07], [0.24, 0]].forEach((p) => ctx.lineTo(p[0], p[1]));
  ctx.quadraticCurveTo(0.2, -0.2, 0.16, -0.4);
  ctx.lineTo(0.215, -0.355); ctx.lineTo(0.258, -0.42); ctx.lineTo(0.255, -0.62);
  ctx.quadraticCurveTo(0.335, -0.69, 0.275, -0.772);
  ctx.lineTo(0.15, -0.795); ctx.lineTo(0.075, -0.805);
  if (v === 0) {
    ctx.lineTo(0.088, -0.87); ctx.quadraticCurveTo(0.088, -0.975, 0.02, -0.985); ctx.lineTo(0.004, -1.075); ctx.lineTo(-0.02, -0.985); ctx.quadraticCurveTo(-0.088, -0.975, -0.088, -0.87);
  } else if (v === 1) {
    ctx.lineTo(0.088, -0.87); ctx.lineTo(0.092, -0.925); ctx.quadraticCurveTo(0.18, -0.96, 0.16, -1.09); ctx.quadraticCurveTo(0.13, -0.985, 0.06, -0.975);
    ctx.quadraticCurveTo(0, -1.0, -0.06, -0.975); ctx.quadraticCurveTo(-0.13, -0.985, -0.16, -1.09); ctx.quadraticCurveTo(-0.18, -0.96, -0.092, -0.925); ctx.lineTo(-0.088, -0.87);
  } else {
    ctx.lineTo(0.115, -0.85); ctx.quadraticCurveTo(0.125, -0.98, 0.0, -1.05); ctx.quadraticCurveTo(-0.125, -0.98, -0.115, -0.85);
  }
  ctx.lineTo(-0.075, -0.805); ctx.lineTo(-0.15, -0.795); ctx.lineTo(-0.275, -0.772);
  ctx.quadraticCurveTo(-0.335, -0.69, -0.255, -0.62);
  ctx.lineTo(-0.258, -0.42); ctx.lineTo(-0.215, -0.355); ctx.lineTo(-0.16, -0.4);
  ctx.quadraticCurveTo(-0.2, -0.2, -0.24, 0);
  ctx.closePath();
}
function weaponPath(ctx, wpn) {
  ctx.beginPath();
  if (wpn === 1) { // spear
    ctx.rect(0.33, -1.16, 0.016, 1.18);
    ctx.moveTo(0.338, -1.3); ctx.lineTo(0.365, -1.16); ctx.lineTo(0.311, -1.16); ctx.closePath();
  } else if (wpn === 2) { // planted greatsword
    ctx.moveTo(-0.37, 0.03); ctx.lineTo(-0.395, -0.5); ctx.lineTo(-0.345, -0.5); ctx.closePath();
    ctx.rect(-0.45, -0.53, 0.16, 0.03); ctx.rect(-0.378, -0.66, 0.016, 0.13);
  }
}

scene('hunter', {
  id: 'shadow-legion', name: 'Shadow Legion', line: 'Rows of shadow soldiers rise from black pools, eyes burning violet.',
  make(S) {
    const ctx = S.ctx;
    const ROWS = [{ y: 498, s: 0.3, n: 8 }, { y: 556, s: 0.46, n: 6 }, { y: 652, s: 0.72, n: 4 }, { y: 812, s: 1.05, n: 2, xs: [62, 318] }];
    const UH = 175, ROWFILL = ['#1f0d36', '#130724', '#0a0415', '#040109'];
    const A = asset('legion', () => {
      const rnd = mulberry(55);
      const sky = off(W, H, (x) => {
        const g = x.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, '#040108'); g.addColorStop(0.42, '#140726'); g.addColorStop(0.56, '#2a0f45'); g.addColorStop(0.58, '#0d0418'); g.addColorStop(1, '#010003');
        x.fillStyle = g; x.fillRect(0, 0, W, H);
      }, 1);
      const moon = off(200, 200, (x) => {
        const g = x.createRadialGradient(92, 92, 10, 100, 100, 70);
        g.addColorStop(0, '#fbf6ff'); g.addColorStop(0.75, '#cdb8f5'); g.addColorStop(1, '#8f78c9');
        x.fillStyle = g; x.beginPath(); x.arc(100, 100, 70, 0, TAU); x.fill();
        for (let i = 0; i < 14; i++) { x.fillStyle = `rgba(80,60,130,${0.15 + rnd() * 0.2})`; x.beginPath(); x.arc(55 + rnd() * 90, 55 + rnd() * 90, 4 + rnd() * 12, 0, TAU); x.fill(); }
        x.globalCompositeOperation = 'source-atop';
        const s = x.createLinearGradient(30, 0, 170, 0); s.addColorStop(0, 'rgba(20,0,45,0.55)'); s.addColorStop(0.5, 'rgba(20,0,45,0)');
        x.fillStyle = s; x.fillRect(0, 0, 200, 200);
      });
      const fog = off(760, 90, (x) => {
        for (let i = 0; i < 70; i++) {
          const px = rnd() * 760, py = 45 + (rnd() - 0.5) * 40, r = 25 + rnd() * 45;
          for (const ox of [-760, 0, 760]) {
            const g = x.createRadialGradient(px + ox, py, 0, px + ox, py, r);
            g.addColorStop(0, 'rgba(90,40,150,0.22)'); g.addColorStop(1, 'rgba(90,40,150,0)');
            x.fillStyle = g; x.fillRect(px + ox - r, py - r, r * 2, r * 2);
          }
        }
      });
      const clouds = off(760, 220, (x) => {
        for (let i = 0; i < 50; i++) {
          const px = rnd() * 760, py = 40 + rnd() * 140, r = 30 + rnd() * 60;
          for (const ox of [-760, 0, 760]) {
            const g = x.createRadialGradient(px + ox, py, 0, px + ox, py, r);
            g.addColorStop(0, 'rgba(10,3,20,0.42)'); g.addColorStop(1, 'rgba(10,3,20,0)');
            x.fillStyle = g; x.fillRect(px + ox - r, py - r, r * 2, r * 2);
          }
        }
      });
      return { sky, moon, fog, clouds };
    });
    const sold = [];
    ROWS.forEach((row, ri) => {
      const sp = W / row.n;
      for (let i = 0; i < row.n; i++) {
        const standing = Math.random() < 0.7;
        sold.push({ ri, x: row.xs ? row.xs[i] : sp * (i + 0.5) + R(-sp * 0.15, sp * 0.15) + (ri % 2 ? sp * 0.2 : 0), v: RI(0, 2), w: pick([0, 0, 1, 2]), wide: R(0.9, 1.15),
          state: standing ? 'stand' : 'hidden', t0: -R(0, 6), dur: R(9, 16), blink: R(2, 6), ph: R(TAU) });
      }
    });
    const smoke = [], embers = [];
    let nextWave = 1.0, waves = [], skyBolt = null, nextSky = 3;
    const eyeG = glow('150,120,255'), eyeW = glow('235,230,255'), pg = glow('140,80,255');
    const smk = blob('22,6,38', 0.9);
    function puff(x, y, n, s) { for (let i = 0; i < n; i++) smoke.push({ x: x + R(-14, 14) * s, y: y - R(0, 10) * s, vx: R(-10, 10) * s, vy: -R(14, 40) * s, r: R(10, 22) * s, life: R(1.2, 2.4), age: 0 }); }
    return (t, dt) => {
      blit(ctx, A.sky, 0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      dot(ctx, pg, 190, 150, 260, 0.4);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1; blit(ctx, A.moon, 120, 80, 140, 140);
      scrollStrip(ctx, A.clouds, 60, 6, t, 1);
      ctx.globalCompositeOperation = 'lighter'; dot(ctx, glow('220,200,255'), 190, 150, 120, 0.4); ctx.globalCompositeOperation = 'source-over';
      // distant sky lightning
      if (t > nextSky) { const x = R(30, W - 30); skyBolt = { segs: forkBolt(x, -10, x + R(-60, 60), R(160, 300), 70, 2), age: 0 }; nextSky = t + R(4, 8); }
      if (skyBolt) {
        skyBolt.age += dt;
        const a = Math.max(0, 1 - skyBolt.age / 0.35) * (Math.random() < 0.3 ? 0.3 : 1);
        ctx.fillStyle = `rgba(110,60,200,${a * 0.12})`; ctx.fillRect(0, 0, W, 480);
        skyBolt.segs.forEach((s, k) => drawBolt(ctx, s, '170,120,255', a * (k ? 0.5 : 0.8), k ? 0.8 : 1.2));
        if (skyBolt.age > 0.35) skyBolt = null;
      }
      // waves of rising
      if (t > nextWave) {
        waves.push({ a: 1 });
        for (const s of sold) if (s.state === 'hidden') { const row = ROWS[s.ri]; const d = Math.hypot(s.x - 190, (row.y - 600) * 2); s.state = 'queued'; s.t0 = t + d / 420 + R(0, 0.3); }
        nextWave = t + R(7, 10);
      }
      ctx.globalCompositeOperation = 'lighter';
      for (let i = waves.length - 1; i >= 0; i--) {
        const w = waves[i]; w.a -= dt * 0.45; if (w.a <= 0) { waves.splice(i, 1); continue; }
        const r = (1 - w.a) * 520;
        ctx.globalAlpha = w.a * 0.7; ctx.strokeStyle = 'rgb(150,90,255)'; ctx.lineWidth = 1 + 3 * w.a;
        ctx.beginPath(); ctx.ellipse(190, 610, r, r * 0.2, 0, 0, TAU); ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over';
      scrollStrip(ctx, A.fog, 455, -8, t, 0.9);
      ROWS.forEach((row, ri) => {
        const unit = UH * row.s;
        for (const s of sold) {
          if (s.ri !== ri) continue;
          if (s.state === 'queued' && t >= s.t0) { s.state = 'rise'; s.t0 = t; puff(s.x, row.y, 8, row.s); }
          if (s.state === 'rise' && t - s.t0 > 1.7) { s.state = 'stand'; s.t0 = t; s.dur = R(9, 16); }
          if (s.state === 'stand' && t - s.t0 > s.dur) { s.state = 'fade'; s.t0 = t; }
          if (s.state === 'fade' && t - s.t0 > 1.5) { s.state = 'hidden'; }
          if (s.state === 'hidden' || s.state === 'queued') continue;
          const age = t - s.t0;
          let rise = 0, alpha = 1, pool = 0;
          if (s.state === 'rise') { rise = 1 - easeOut(age / 1.6); pool = clamp(age / 0.4); }
          else if (s.state === 'stand') pool = 1 - clamp(age / 1.2);
          else { alpha = 1 - age / 1.5; if (Math.random() < 0.5) puff(s.x + R(-0.15, 0.15) * unit, row.y - R(0.2, 0.9) * unit, 1, row.s); }
          if (pool > 0) {
            ctx.globalAlpha = pool;
            ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(s.x, row.y, unit * 0.42, unit * 0.07, 0, 0, TAU); ctx.fill();
            ctx.strokeStyle = 'rgba(160,100,255,0.8)'; ctx.lineWidth = 1; ctx.stroke();
            ctx.globalCompositeOperation = 'lighter'; dot(ctx, pg, s.x, row.y, unit * 0.5, pool * 0.25); ctx.globalCompositeOperation = 'source-over';
          }
          ctx.save();
          ctx.beginPath(); ctx.rect(s.x - unit, row.y - unit * 1.5, unit * 2, unit * 1.5 + 3); ctx.clip();
          const breathe = 1 + 0.01 * Math.sin(t * 1.6 + s.ph);
          ctx.translate(s.x, row.y + rise * unit * 1.1);
          ctx.scale(unit * s.wide, unit * breathe);
          ctx.globalAlpha = alpha;
          soldierPath(ctx, s.v); ctx.fillStyle = ROWFILL[ri]; ctx.fill();
          ctx.lineWidth = 1.3 / unit; ctx.strokeStyle = 'rgba(140,90,240,0.55)'; ctx.stroke();
          if (s.w) { weaponPath(ctx, s.w); ctx.fill(); ctx.stroke(); }
          ctx.restore();
          // eyes
          const blink = ((t + s.ph * 3) % s.blink) < 0.12 ? 0.1 : 1;
          const ey = row.y + rise * unit * 1.1 - unit * (s.v === 2 ? 0.915 : 0.9) * breathe;
          if (ey < row.y) {
            const ex = unit * 0.03 * s.wide;
            ctx.globalCompositeOperation = 'lighter';
            const ea = alpha * blink * (s.state === 'rise' ? clamp(age / 0.8) : 1);
            dot(ctx, eyeG, s.x - ex, ey, unit * 0.09 + 3, ea * 0.9); dot(ctx, eyeG, s.x + ex, ey, unit * 0.09 + 3, ea * 0.9);
            dot(ctx, eyeW, s.x - ex, ey, unit * 0.018 + 1, ea); dot(ctx, eyeW, s.x + ex, ey, unit * 0.018 + 1, ea);
            ctx.globalCompositeOperation = 'source-over';
          }
        }
        if (ri === 0) scrollStrip(ctx, A.fog, 520, 10, t + 30, 0.7);
        if (ri === 1) scrollStrip(ctx, A.fog, 600, -12, t + 60, 0.6);
        if (ri === 2) scrollStrip(ctx, A.fog, 720, 14, t + 10, 0.55);
      });
      // smoke
      for (let i = smoke.length - 1; i >= 0; i--) {
        const p = smoke[i]; p.age += dt; if (p.age > p.life) { smoke.splice(i, 1); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.r += 14 * dt;
        dot(ctx, smk, p.x, p.y, p.r, (1 - p.age / p.life) * 0.7);
      }
      if (embers.length < 60 && Math.random() < 0.6) embers.push({ x: R(W), y: R(480, H), v: R(15, 45), life: R(2, 4), age: 0, ph: R(TAU) });
      ctx.globalCompositeOperation = 'lighter';
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i]; e.age += dt; if (e.age > e.life) { embers.splice(i, 1); continue; }
        e.y -= e.v * dt; e.x += Math.sin(t * 2 + e.ph) * 10 * dt;
        dot(ctx, pg, e.x, e.y, 3, Math.sin(Math.PI * e.age / e.life) * 0.9);
      }
      ctx.globalCompositeOperation = 'source-over';
      vignette(ctx, '1,0,4', 0.62, 0.6, 190, 420);
    };
  },
});

/* ---------- 4. Crimson Rift ---------- */
scene('hunter', {
  id: 'crimson-rift', name: 'Crimson Rift', line: 'A red dungeon rift pulses like a heartbeat as ash drifts past.',
  make(S) {
    const ctx = S.ctx, Y0 = 100, Y1 = 790, N = 70;
    const jit = Array.from({ length: N + 1 }, () => [R(-1, 1), R(-1, 1)]);
    const cracks = Array.from({ length: 9 }, () => {
      const u = R(0.15, 0.85), side = Math.random() < 0.5 ? -1 : 1, y = lerp(Y0, Y1, u);
      const an = (side < 0 ? Math.PI : 0) + R(-0.7, 0.7);
      const L = R(60, 160);
      return { u, side, pts: bolt(0, 0, Math.cos(an) * L, Math.sin(an) * L, 30, 4), ph: R(TAU) };
    });
    const rocks = Array.from({ length: 11 }, () => ({ a: R(TAU), d: R(110, 200), y: R(150, 750), s: R(8, 22), rot: R(TAU), vr: R(-0.5, 0.5), va: R(0.05, 0.15) * (Math.random() < 0.5 ? -1 : 1), pts: Array.from({ length: 6 }, (_, i) => { const an = (i / 6) * TAU + R(-0.3, 0.3); return [Math.cos(an) * R(0.6, 1), Math.sin(an) * R(0.6, 1)]; }) }));
    const ash = Array.from({ length: 90 }, () => ({ x: R(W), y: R(H), v: R(15, 40), s: R(1, 3), rot: R(TAU), vr: R(-3, 3), ph: R(TAU) }));
    const embers = [];
    const mist = Array.from({ length: 10 }, () => ({ x: R(W), y: R(H), r: R(120, 220), v: R(-10, 10), ph: R(TAU) }));
    const mistS = blob('150,10,20', 0.35);
    let bolts = [], nextBolt = 1;
    const rg = glow('255,50,40'), og = glow('255,150,80'), wg = glow('255,230,210');
    const bg = asset('rift-bg', () => off(W, H, (x) => {
      const g = x.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#050102'); g.addColorStop(0.5, '#1a0306'); g.addColorStop(1, '#070102');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
    }, 1));
    const cxAt = (y, t) => 190 + Noise.n2(y * 0.008, t * 0.25) * 34;
    const beat = (t) => { const p = (t % 1.7) / 1.7; return Math.exp(-Math.pow((p - 0.05) / 0.045, 2)) + 0.65 * Math.exp(-Math.pow((p - 0.22) / 0.05, 2)); };
    function riftPoly(t, mul, pulse) {
      const L = [], Rr = [];
      for (let i = 0; i <= N; i++) {
        const u = i / N, y = lerp(Y0, Y1, u), cx = cxAt(y, t);
        const w = (38 + pulse * 16) * Math.pow(Math.sin(Math.PI * u), 0.75) * (0.85 + 0.15 * Math.sin(t * 2 + y * 0.03)) * mul;
        const j = 5 * mul * Math.sin(Math.PI * u);
        L.push([cx - w / 2 + jit[i][0] * j, y]); Rr.push([cx + w / 2 + jit[i][1] * j, y]);
      }
      ctx.beginPath(); ctx.moveTo(L[0][0], L[0][1]);
      for (const p of L) ctx.lineTo(p[0], p[1]);
      for (let i = Rr.length - 1; i >= 0; i--) ctx.lineTo(Rr[i][0], Rr[i][1]);
      ctx.closePath();
    }
    return (t, dt) => {
      const pulse = beat(t);
      if (Math.random() < dt * 2) { const i = RI(0, N); jit[i] = [R(-1, 1), R(-1, 1)]; }
      blit(ctx, bg, 0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      for (const m of mist) { m.x += m.v * dt; m.y -= 6 * dt; if (m.y < -m.r) m.y = H + m.r; if (m.x < -m.r) m.x = W + m.r; if (m.x > W + m.r) m.x = -m.r; dot(ctx, mistS, m.x, m.y, m.r, 0.5 + 0.3 * Math.sin(t * 0.5 + m.ph) + 0.2 * pulse); }
      dot(ctx, rg, 190, 445, 380, 0.35 + 0.25 * pulse);
      // cracks
      for (const c of cracks) {
        const y = lerp(Y0, Y1, c.u), cx = cxAt(y, t);
        ctx.save(); ctx.translate(cx + c.side * 12, y);
        pathPts(ctx, c.pts);
        ctx.lineJoin = 'round';
        const a = 0.35 + 0.4 * pulse + 0.15 * Math.sin(t * 3 + c.ph);
        ctx.strokeStyle = `rgba(255,60,40,${0.25 * a})`; ctx.lineWidth = 6; ctx.stroke();
        ctx.strokeStyle = `rgba(255,140,90,${0.8 * a})`; ctx.lineWidth = 1.2; ctx.stroke();
        ctx.restore();
      }
      ctx.globalCompositeOperation = 'source-over';
      // rocks behind? draw those with back angle first
      const drawRock = (r) => {
        const x = 190 + Math.cos(r.a) * r.d, z = Math.sin(r.a), s = r.s * (1 + z * 0.2);
        ctx.save(); ctx.translate(x, r.y + Math.sin(t * 0.6 + r.rot) * 6); ctx.rotate(r.rot);
        ctx.beginPath(); r.pts.forEach((p, i) => (i ? ctx.lineTo(p[0] * s, p[1] * s) : ctx.moveTo(p[0] * s, p[1] * s))); ctx.closePath();
        ctx.fillStyle = '#140405'; ctx.globalAlpha = 1; ctx.fill();
        ctx.clip();
        const dir = x < 190 ? 1 : -1;
        ctx.rotate(-r.rot);
        const g = ctx.createLinearGradient(dir * s, 0, -dir * s, 0);
        g.addColorStop(0, `rgba(255,80,50,${0.6 + 0.3 * pulse})`); g.addColorStop(0.5, 'rgba(255,60,40,0)');
        ctx.fillStyle = g; ctx.fillRect(-s * 2, -s * 2, s * 4, s * 4);
        ctx.restore();
      };
      for (const r of rocks) { r.a += r.va * dt; r.rot += r.vr * dt; }
      rocks.filter((r) => Math.sin(r.a) < 0).forEach(drawRock);
      // rift
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,40,30,${0.18 + 0.1 * pulse})`; riftPoly(t, 3.2, pulse); ctx.fill();
      ctx.fillStyle = `rgba(255,50,35,${0.45 + 0.2 * pulse})`; riftPoly(t, 1.5, pulse); ctx.fill();
      ctx.fillStyle = 'rgba(255,110,60,0.85)'; riftPoly(t, 0.9, pulse); ctx.fill();
      ctx.fillStyle = 'rgba(255,205,150,0.9)'; riftPoly(t, 0.38, pulse); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,240,0.9)'; riftPoly(t, 0.12, pulse); ctx.fill();
      dot(ctx, wg, cxAt(445, t), 445, 120, 0.25 + 0.3 * pulse);
      // bolts
      if (t > nextBolt) {
        const u = R(0.15, 0.85), y = lerp(Y0, Y1, u), side = Math.random() < 0.5 ? -1 : 1, an = (side < 0 ? Math.PI : 0) + R(-0.8, 0.8), L = R(80, 190);
        const sx = cxAt(y, t) + side * 14;
        bolts.push({ segs: forkBolt(sx, y, sx + Math.cos(an) * L, y + Math.sin(an) * L, 50, 2), age: 0, life: R(0.15, 0.28) });
        nextBolt = t + R(0.5, 1.6);
      }
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i]; b.age += dt; if (b.age > b.life) { bolts.splice(i, 1); continue; }
        const a = (1 - b.age / b.life) * (Math.random() < 0.3 ? 0.4 : 1);
        b.segs.forEach((s, k) => drawBolt(ctx, s, '255,70,50', a * (k ? 0.6 : 1), k ? 0.9 : 1.4));
      }
      // embers
      if (embers.length < 90) for (let k = 0; k < 2; k++) { const y = R(Y0 + 60, Y1 - 60); embers.push({ x: cxAt(y, t) + R(-10, 10), y, vx: R(-60, 60), vy: R(-50, -10), life: R(1.5, 3), age: 0 }); }
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i]; e.age += dt; if (e.age > e.life) { embers.splice(i, 1); continue; }
        e.x += e.vx * dt; e.y += e.vy * dt; e.vx *= 0.99;
        dot(ctx, og, e.x, e.y, 3.5, (1 - e.age / e.life) * 0.9);
      }
      ctx.globalCompositeOperation = 'source-over';
      rocks.filter((r) => Math.sin(r.a) >= 0).forEach(drawRock);
      // ash
      ctx.fillStyle = 'rgb(120,110,110)';
      for (const a of ash) {
        a.y += a.v * dt; a.x += Math.sin(t * 0.8 + a.ph) * 12 * dt; a.rot += a.vr * dt;
        if (a.y > H + 5) { a.y = -5; a.x = R(W); }
        ctx.save(); ctx.translate(a.x, a.y); ctx.rotate(a.rot); ctx.globalAlpha = 0.5; ctx.fillRect(-a.s / 2, -a.s / 4, a.s, a.s / 2); ctx.restore();
      }
      vignette(ctx, '12,0,2', 0.4 - 0.08 * pulse, 0.9);
    };
  },
});

/* ---------- 5. Abyssal Aura ---------- */
scene('hunter', {
  id: 'abyssal-aura', name: 'Abyssal Aura', line: 'Black-violet flames surge upward while glowing eyes open in the dark.',
  warm: 1.5,
  make(S) {
    const ctx = S.ctx, BX = 190, BY = 730;
    const flames = [], darks = [], sparks = [];
    const vg = glow('150,80,255'), fv = glow('120,40,255'), bg2 = glow('70,70,255'), wg = glow('235,225,255'), eg = glow('120,140,255');
    const dk = blob('6,0,14', 0.95);
    const floor = asset('aura-floor', () => off(W, 260, (x) => {
      const rnd = mulberry(4);
      const g = x.createLinearGradient(0, 0, 0, 260); g.addColorStop(0, '#0b0418'); g.addColorStop(1, '#010003');
      x.fillStyle = g; x.fillRect(0, 70, W, 190);
      x.save(); x.translate(BX, 120); x.scale(1, 0.24);
      for (let i = 0; i < 16; i++) {
        const an = (i / 16) * TAU + rnd() * 0.3, L = 160 + rnd() * 260;
        const pts = bolt(0, 0, Math.cos(an) * L, Math.sin(an) * L, 40, 4);
        pathPts(x, pts); x.lineJoin = 'round';
        x.strokeStyle = 'rgba(150,80,255,0.25)'; x.lineWidth = 10; x.stroke();
        x.strokeStyle = 'rgba(200,160,255,0.9)'; x.lineWidth = 2.5; x.stroke();
      }
      x.restore();
    }));
    const rocks = Array.from({ length: 12 }, () => ({ x: R(30, W - 30), y: R(250, 760), v: R(6, 18), s: R(4, 12), rot: R(TAU), vr: R(-0.6, 0.6), pts: Array.from({ length: 5 }, (_, i) => { const an = (i / 5) * TAU + R(-0.3, 0.3); return [Math.cos(an) * R(0.6, 1), Math.sin(an) * R(0.6, 1)]; }) }));
    let arcs = [], eye = { phase: 'closed', t0: 0, next: 2 };
    return (t, dt) => {
      ctx.fillStyle = '#030108'; ctx.fillRect(0, 0, W, H);
      const bgG = ctx.createRadialGradient(BX, 520, 0, BX, 520, 520);
      bgG.addColorStop(0, 'rgba(60,20,110,0.55)'); bgG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bgG; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1; blit(ctx, floor, 0, BY - 120);
      ctx.globalCompositeOperation = 'lighter';
      dot(ctx, vg, BX, BY, 220, 0.4 + 0.1 * Math.sin(t * 3));
      // spawn flames
      for (let k = 0; k < 7; k++) {
        const ox = R(-1, 1) * 100 * Math.sqrt(Math.random());
        flames.push({ x: BX + ox, y: BY + R(-8, 10), vx: R(-10, 10), vy: -R(110, 230), r: R(14, 26), life: R(1.4, 2.4), age: 0, c: Math.random() < 0.7 ? fv : bg2 });
      }
      if (Math.random() < 0.8) darks.push({ x: BX + R(-50, 50), y: BY - R(0, 20), vx: R(-8, 8), vy: -R(120, 220), r: R(8, 15), life: R(1.0, 1.8), age: 0 });
      // light flames
      for (let i = flames.length - 1; i >= 0; i--) {
        const f = flames[i]; f.age += dt; if (f.age > f.life) { flames.splice(i, 1); continue; }
        const k = f.age / f.life;
        f.vx += (Noise.n3(f.x * 0.02, f.y * 0.02, t) * 140 + (BX - f.x) * 0.9) * dt;
        f.x += f.vx * dt; f.y += f.vy * dt;
        const r = f.r * (0.6 + Math.sin(Math.PI * k) * 1.2) * (1 - k * 0.4);
        ctx.globalAlpha = Math.sin(Math.PI * Math.min(1, k * 1.4)) * 0.2;
        ctx.drawImage(f.c.c, f.x - r * 1.3, f.y - r * 2.6, r * 2.6, r * 4.4);
      }
      ctx.globalCompositeOperation = 'source-over';
      for (let i = darks.length - 1; i >= 0; i--) {
        const f = darks[i]; f.age += dt; if (f.age > f.life) { darks.splice(i, 1); continue; }
        const k = f.age / f.life;
        f.vx += (Noise.n3(f.x * 0.02, f.y * 0.02, t + 9) * 120 + (BX - f.x) * 1.1) * dt;
        f.x += f.vx * dt; f.y += f.vy * dt;
        const r = f.r * (0.7 + Math.sin(Math.PI * k) * 0.8);
        ctx.globalAlpha = Math.sin(Math.PI * k) * 0.5;
        ctx.drawImage(dk.c, f.x - r, f.y - r * 2.2, r * 2, r * 3.6);
      }
      ctx.globalCompositeOperation = 'lighter';
      // sparks
      for (let k = 0; k < 2; k++) sparks.push({ x: BX + R(-90, 90), y: BY - R(0, 40), vx: R(-30, 30), vy: -R(120, 320), life: R(0.8, 1.8), age: 0 });
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i]; p.age += dt; if (p.age > p.life) { sparks.splice(i, 1); continue; }
        p.vx += Noise.n2(p.y * 0.01, t) * 200 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
        dot(ctx, wg, p.x, p.y, 2.5, 1 - p.age / p.life);
        dot(ctx, vg, p.x, p.y, 7, (1 - p.age / p.life) * 0.5);
      }
      // electric arcs
      if (Math.random() < dt * 5) {
        const a = R(TAU), r0 = R(30, 110), y0 = R(330, 700);
        const x0 = BX + Math.cos(a) * r0 * 0.8;
        arcs.push({ segs: forkBolt(x0, y0, x0 + R(-70, 70), y0 + R(-90, 40), 30, 1), age: 0, life: R(0.08, 0.16) });
      }
      for (let i = arcs.length - 1; i >= 0; i--) { const b = arcs[i]; b.age += dt; if (b.age > b.life) { arcs.splice(i, 1); continue; } b.segs.forEach((s, k) => drawBolt(ctx, s, '160,130,255', (1 - b.age / b.life) * (k ? 0.6 : 1), k ? 0.7 : 1.1)); }
      // eyes
      const e = eye; let open = 0;
      if (e.phase === 'closed' && t > e.next) { e.phase = 'open'; e.t0 = t; }
      if (e.phase === 'open') {
        const a = t - e.t0;
        open = a < 0.5 ? easeOut(a / 0.5) : a < 3.8 ? 1 : 1 - easeIn((a - 3.8) / 0.5);
        if (a > 4.3) { e.phase = 'closed'; e.next = t + R(1.5, 3); }
      }
      if (open > 0.01) {
        const ey = 300;
        for (const sd of [-1, 1]) {
          const ex = BX + sd * 38;
          ctx.save(); ctx.translate(ex, ey); ctx.scale(1, open);
          ctx.beginPath(); ctx.moveTo(-22, 0); ctx.quadraticCurveTo(0, -10, 22 * 1.05, sd * 3); ctx.quadraticCurveTo(0, 8, -22, 0);
          ctx.fillStyle = 'rgba(190,200,255,0.95)'; ctx.globalAlpha = open; ctx.fill();
          ctx.restore();
          dot(ctx, eg, ex, ey, 60, 0.6 * open);
          dot(ctx, wg, ex, ey, 10, open);
          const lg = ctx.createLinearGradient(ex - 120, 0, ex + 120, 0);
          lg.addColorStop(0, 'rgba(120,140,255,0)'); lg.addColorStop(0.5, `rgba(170,180,255,${0.6 * open})`); lg.addColorStop(1, 'rgba(120,140,255,0)');
          ctx.globalAlpha = 1; ctx.fillStyle = lg; ctx.fillRect(ex - 120, ey - 1, 240, 2);
        }
      }
      ctx.globalCompositeOperation = 'source-over';
      // levitating rocks
      for (const r of rocks) {
        r.y -= r.v * dt; r.rot += r.vr * dt; if (r.y < 150) { r.y = 780; r.x = R(30, W - 30); }
        const a = clamp((r.y - 150) / 120) * clamp((780 - r.y) / 60);
        ctx.save(); ctx.translate(r.x, r.y); ctx.rotate(r.rot); ctx.globalAlpha = a;
        ctx.beginPath(); r.pts.forEach((p, i) => (i ? ctx.lineTo(p[0] * r.s, p[1] * r.s) : ctx.moveTo(p[0] * r.s, p[1] * r.s))); ctx.closePath();
        ctx.fillStyle = '#07030f'; ctx.fill(); ctx.strokeStyle = 'rgba(160,110,255,0.6)'; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
      }
      vignette(ctx, '1,0,4', 0.5, 0.85, BX, 520);
    };
  },
});

/* ================= CRYSTAL SAGA ================= */

function makeGlyph(x, s, rnd) {
  const n = 2 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const k = Math.floor(rnd() * 6);
    x.beginPath();
    if (k === 0) { const px = (rnd() - 0.5) * s; x.moveTo(px, -s * 0.7); x.lineTo(px, s * 0.7); }
    else if (k === 1) { x.moveTo(-s * 0.5, (rnd() - 0.5) * s); x.lineTo(s * 0.5, (rnd() - 0.5) * s); }
    else if (k === 2) { x.arc((rnd() - 0.5) * s * 0.5, (rnd() - 0.5) * s * 0.8, s * 0.22, 0, TAU); }
    else if (k === 3) { x.arc(0, 0, s * 0.5, rnd() * TAU, rnd() * TAU + 2); }
    else if (k === 4) { x.moveTo(-s * 0.4, s * 0.7); x.lineTo(0, -s * 0.7); x.lineTo(s * 0.4, s * 0.7); }
    else { x.moveTo(-s * 0.45, -s * 0.2); x.lineTo(s * 0.45, -s * 0.2); x.moveTo(0, -s * 0.2); x.lineTo(0, s * 0.7); }
    x.stroke();
  }
}
function runeRing(r1, r2, nGlyph, color, seed, extra) {
  const rnd = mulberry(seed), S2 = r1 + 14;
  return off(S2 * 2, S2 * 2, (x) => {
    x.translate(S2, S2);
    x.strokeStyle = `rgb(${color})`; x.fillStyle = `rgb(${color})`;
    x.shadowColor = `rgba(${color},0.9)`; x.shadowBlur = 8;
    x.lineWidth = 1.6; x.beginPath(); x.arc(0, 0, r1, 0, TAU); x.stroke();
    if (r2) { x.lineWidth = 1.2; x.beginPath(); x.arc(0, 0, r2, 0, TAU); x.stroke(); }
    x.lineWidth = 1.1;
    for (let i = 0; i < nGlyph; i++) {
      const a = (i / nGlyph) * TAU;
      x.save(); x.rotate(a); x.translate(0, -(r1 + r2) / 2); makeGlyph(x, (r1 - r2) * 0.55, rnd); x.restore();
    }
    if (extra) extra(x, rnd);
  });
}

/* ---------- 1. Crystal Sanctum ---------- */
function crystalMesh(n, r, h1, h2) {
  const v = [[0, -h1, 0]];
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU; v.push([Math.cos(a) * r, 0, Math.sin(a) * r]); }
  v.push([0, h2, 0]);
  const f = [];
  for (let i = 0; i < n; i++) { f.push([0, 1 + i, 1 + ((i + 1) % n)]); f.push([n + 1, 1 + ((i + 1) % n), 1 + i]); }
  return { v, f };
}
function drawCrystal(ctx, mesh, cx, cy, rotY, tilt, hue, am = 1) {
  const cr = Math.cos(rotY), sr = Math.sin(rotY), ct = Math.cos(tilt), st = Math.sin(tilt);
  const P = mesh.v.map(([x, y, z]) => { const x1 = x * cr - z * sr, z1 = x * sr + z * cr; return [x1, y * ct - z1 * st, y * st + z1 * ct]; });
  const L = [-0.45, -0.6, 0.66];
  const faces = mesh.f.map((f) => {
    const [a, b, c] = f.map((i) => P[i]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(...n) || 1; n = n.map((q) => q / len);
    const cen = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    if (n[0] * cen[0] + n[1] * cen[1] + n[2] * cen[2] < 0) n = n.map((q) => -q);
    return { pts: [a, b, c], n, z: cen[2] };
  }).sort((p, q) => p.z - q.z);
  ctx.lineJoin = 'round';
  for (const fc of faces) {
    const front = fc.n[2] > 0;
    const d = Math.max(0, fc.n[0] * L[0] + fc.n[1] * L[1] + fc.n[2] * L[2]);
    const light = 16 + 60 * d + 22 * Math.pow(d, 10);
    ctx.beginPath(); fc.pts.forEach((p, i) => (i ? ctx.lineTo(cx + p[0], cy + p[1]) : ctx.moveTo(cx + p[0], cy + p[1]))); ctx.closePath();
    const top = fc.pts.reduce((m, p) => (p[1] < m[1] ? p : m)), bot = fc.pts.reduce((m, p) => (p[1] > m[1] ? p : m));
    const g = ctx.createLinearGradient(cx + top[0], cy + top[1], cx + bot[0], cy + bot[1]);
    g.addColorStop(0, `hsla(${hue},90%,${Math.min(96, light + 14)}%,${(front ? 0.9 : 0.35) * am})`);
    g.addColorStop(1, `hsla(${hue + 15},85%,${light * 0.6}%,${(front ? 0.85 : 0.3) * am})`);
    ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fill();
    ctx.strokeStyle = `hsla(${hue},100%,88%,${(front ? 0.75 : 0.25) * am})`; ctx.lineWidth = 1; ctx.stroke();
  }
}

scene('crystal', {
  id: 'crystal-sanctum', name: 'Crystal Sanctum', line: 'A great crystal turns slowly above a glowing rune circle.',
  make(S) {
    const ctx = S.ctx, CX = 190, CY = 370, RY = 655;
    const A = asset('sanctum', () => ({
      bg: off(W, H, (x) => {
        const g = x.createRadialGradient(CX, CY, 0, CX, CY, 700);
        g.addColorStop(0, '#16235e'); g.addColorStop(0.4, '#080f36'); g.addColorStop(1, '#01020b');
        x.fillStyle = g; x.fillRect(0, 0, W, H);
        const f = x.createLinearGradient(0, RY - 60, 0, H); f.addColorStop(0, 'rgba(2,3,14,0)'); f.addColorStop(0.3, 'rgba(2,3,14,0.6)'); f.addColorStop(1, 'rgba(1,1,6,0.95)');
        x.fillStyle = f; x.fillRect(0, RY - 60, W, H);
      }, 1),
      stars: starLayer(180, 61, H * 0.7, { fade: true }),
      ring: runeRing(170, 148, 36, '140,210,255', 9, (x) => {
        x.lineWidth = 1.3;
        for (const off2 of [0, Math.PI]) { x.beginPath(); for (let i = 0; i <= 3; i++) { const a = off2 + (i / 3) * TAU - Math.PI / 2; i ? x.lineTo(Math.cos(a) * 140, Math.sin(a) * 140) : x.moveTo(Math.cos(a) * 140, Math.sin(a) * 140); } x.stroke(); }
        x.beginPath(); x.arc(0, 0, 70, 0, TAU); x.stroke();
        for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; x.beginPath(); x.arc(Math.cos(a) * 158, Math.sin(a) * 158, 2.5, 0, TAU); x.fill(); }
      }),
    }));
    const big = crystalMesh(6, 58, 145, 100), mini = crystalMesh(4, 10, 26, 16);
    const minis = Array.from({ length: 4 }, (_, k) => ({ ph: (k / 4) * TAU, spin: R(0.8, 1.6) }));
    const motes = Array.from({ length: 90 }, () => mkMote(true));
    function mkMote(init) { const a = R(TAU); return { a, r: R(40, 160), h: init ? R(0, 320) : 0, v: R(30, 70), s: R(1, 2.6), c: Math.random() < 0.7 ? '150,220,255' : '255,220,150' }; }
    const sparks = Array.from({ length: 26 }, () => ({ x: R(30, W - 30), y: R(80, 620), ph: R(TAU), s: R(3, 7), v: R(0.6, 1.6) }));
    const cg = glow('130,200,255'), wg = glow('255,255,255'), gg = glow('255,220,150');
    const mg = {}; ['150,220,255', '255,220,150'].forEach((c) => (mg[c] = glow(c)));
    return (t, dt) => {
      const hue = 205 + 18 * Math.sin(t * 0.12);
      const cy = CY + Math.sin(t * 0.8) * 10;
      blit(ctx, A.bg, 0, 0, W, H);
      ctx.globalAlpha = 0.8 + 0.2 * Math.sin(t * 0.7); blit(ctx, A.stars, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      // pillar
      const pg = ctx.createLinearGradient(CX - 70, 0, CX + 70, 0);
      pg.addColorStop(0, 'rgba(120,190,255,0)'); pg.addColorStop(0.5, `rgba(150,210,255,${0.16 + 0.05 * Math.sin(t * 1.3)})`); pg.addColorStop(1, 'rgba(120,190,255,0)');
      ctx.globalAlpha = 1; ctx.fillStyle = pg; ctx.fillRect(CX - 70, 0, 140, RY);
      // rays
      ctx.save(); ctx.translate(CX, cy);
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * TAU + t * 0.05, s = 0.035 + 0.02 * Math.sin(k * 2.7);
        ctx.globalAlpha = 0.05 + 0.03 * Math.sin(t + k);
        ctx.fillStyle = `hsl(${hue},90%,75%)`;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 800, a - s, a + s); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      dot(ctx, cg, CX, cy, 300, 0.4);
      // rune circle
      ctx.save(); ctx.translate(CX, RY); ctx.scale(1, 0.26); ctx.rotate(t * 0.12);
      ctx.globalAlpha = 0.85 + 0.15 * Math.sin(t * 2); blit(ctx, A.ring, -A.ring.w / 2, -A.ring.h / 2);
      ctx.rotate(-t * 0.3); ctx.scale(0.55, 0.55); ctx.globalAlpha = 0.7; blit(ctx, A.ring, -A.ring.w / 2, -A.ring.h / 2);
      ctx.restore();
      ctx.save(); ctx.translate(CX, RY); ctx.scale(1, 0.26); dot(ctx, cg, 0, 0, 200, 0.35); ctx.restore();
      // motes
      for (const m of motes) {
        m.h += m.v * dt; m.a += dt * 0.8; m.r *= Math.pow(0.85, dt);
        if (m.h > 330) Object.assign(m, mkMote(false));
        const x = CX + Math.cos(m.a) * m.r, y = RY + Math.sin(m.a) * m.r * 0.26 - m.h;
        dot(ctx, mg[m.c], x, y, m.s * 3, Math.sin(Math.PI * m.h / 330) * 0.8);
      }
      ctx.globalCompositeOperation = 'source-over';
      // minis behind
      const mpos = minis.map((m) => { const a = m.ph + t * 0.5; return { m, a, z: Math.sin(a), x: CX + Math.cos(a) * 150, y: cy + 40 + Math.sin(a) * 34 + Math.sin(t * 1.2 + m.ph) * 8 }; });
      mpos.filter((p) => p.z < 0).forEach((p) => drawCrystal(ctx, mini, p.x, p.y, t * p.m.spin, 0.3, hue + 30, 0.75 + 0.25 * p.z));
      drawCrystal(ctx, big, CX, cy, t * 0.45, 0.2, hue);
      ctx.globalCompositeOperation = 'lighter';
      dot(ctx, cg, CX, cy - 10, 110, 0.35 + 0.1 * Math.sin(t * 2.2));
      dot(ctx, wg, CX, cy - 20, 26, 0.5);
      ctx.globalCompositeOperation = 'source-over';
      mpos.filter((p) => p.z >= 0).forEach((p) => { drawCrystal(ctx, mini, p.x, p.y, t * p.m.spin, 0.3, hue + 30, 1); ctx.globalCompositeOperation = 'lighter'; dot(ctx, cg, p.x, p.y, 30, 0.35); ctx.globalCompositeOperation = 'source-over'; });
      ctx.globalCompositeOperation = 'lighter';
      for (const s of sparks) {
        const a = Math.pow(Math.max(0, Math.sin(t * s.v + s.ph)), 6);
        if (a < 0.02) continue;
        sparkle(ctx, s.x, s.y, s.s * a + 1, '220,240,255', a);
        dot(ctx, cg, s.x, s.y, s.s * 2.5, a * 0.4);
      }
      ctx.globalCompositeOperation = 'source-over';
      vignette(ctx, '1,2,10', 0.55, 0.7, CX, cy + 60);
    };
  },
});

/* ---------- 2. Spirit Stream ---------- */
scene('crystal', {
  id: 'spirit-stream', name: 'Spirit Stream', line: 'Rivers of green spirit energy braid upward through a dark cavern.',
  warm: 2.5,
  make(S) {
    const ctx = S.ctx;
    const COL = ['90,255,170', '90,255,170', '90,255,170', '80,225,255', '80,225,255', '255,240,170'];
    const mk = () => ({ x: R(-20, W + 20), y: R(-20, H + 20), age: 0, life: R(2, 6), c: pick(COL) });
    const P = Array.from({ length: 1100 }, mk);
    const orbs = Array.from({ length: 14 }, () => ({ x: R(W), y: R(H), r: R(6, 14), ph: R(TAU) }));
    const og = glow('120,255,190'), wg = glow('220,255,240');
    const walls = asset('cavern', () => off(W, H, (x) => {
      const rnd = mulberry(8);
      const side = (s) => {
        x.beginPath();
        const ex = s < 0 ? 0 : W;
        x.moveTo(ex, 0);
        for (let y = 0; y <= H; y += 16) {
          const d = 4 + 70 * Math.pow(Math.abs(Noise.n2(y * 0.006 + (s < 0 ? 0 : 50), 1.3)), 1.4) * 1.6 + rnd() * 5;
          x.lineTo(s < 0 ? d : W - d, y);
        }
        x.lineTo(ex, H); x.closePath();
        x.fillStyle = '#010605'; x.fill();
        x.strokeStyle = 'rgba(120,255,190,0.14)'; x.lineWidth = 1; x.stroke();
      };
      side(-1); side(1);
      for (let i = 0; i < 9; i++) {
        const sx = 30 + rnd() * (W - 60), w = 6 + rnd() * 12, h = 20 + rnd() * 50;
        x.beginPath(); x.moveTo(sx - w, 0); x.lineTo(sx + (rnd() - 0.5) * 6, h); x.lineTo(sx + w, 0); x.closePath();
        x.fillStyle = '#010605'; x.fill(); x.strokeStyle = 'rgba(120,255,190,0.18)'; x.lineWidth = 1; x.stroke();
      }
      x.beginPath(); x.moveTo(0, H);
      for (let px = 0; px <= W; px += 12) x.lineTo(px, H - 16 - Math.abs(Noise.n2(px * 0.02, 4)) * 44 - rnd() * 6);
      x.lineTo(W, H); x.closePath(); x.fillStyle = '#010605'; x.fill();
      x.strokeStyle = 'rgba(120,255,190,0.22)'; x.lineWidth = 1; x.stroke();
    }));
    let pulseY = H + 100;
    return (t, dt) => {
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = S.fresh ? '#010605' : 'rgba(1,6,6,0.06)';
      ctx.fillRect(0, 0, W, H);
      pulseY -= 160 * dt; if (pulseY < -200) pulseY = H + R(200, 700);
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round'; ctx.lineWidth = 1.2;
      const z = t * 0.05;
      for (const p of P) {
        const a = -Math.PI / 2 + Noise.n3(p.x * 0.006, p.y * 0.0022 + t * 0.06, z) * 2.4;
        const vx = Math.cos(a) * 85, vy = Math.sin(a) * 85 - 20;
        const nx = p.x + vx * dt, ny = p.y + vy * dt;
        p.age += dt;
        const boost = Math.exp(-Math.pow((p.y - pulseY) / 50, 2));
        ctx.globalAlpha = (0.42 + boost * 0.5) * Math.sin(Math.PI * clamp(p.age / p.life));
        ctx.strokeStyle = `rgb(${p.c})`;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(nx, ny); ctx.stroke();
        p.x = nx; p.y = ny;
        if (p.age > p.life || p.y < -20 || p.x < -30 || p.x > W + 30) Object.assign(p, mk(), Math.random() < 0.5 ? { y: H + R(0, 20) } : {});
      }
      for (const o of orbs) {
        const a = -Math.PI / 2 + Noise.n3(o.x * 0.006, o.y * 0.0022 + t * 0.06, z) * 2.4;
        o.x += Math.cos(a) * 22 * dt; o.y += (Math.sin(a) * 22 - 6) * dt;
        if (o.y < -30) { o.y = H + 30; o.x = R(40, W - 40); }
        const pu = 0.6 + 0.4 * Math.sin(t * 2 + o.ph);
        dot(ctx, og, o.x, o.y, o.r * 4 * pu, 0.12);
        dot(ctx, wg, o.x, o.y, o.r * 0.6, 0.5 * pu);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1; blit(ctx, walls, 0, 0, W, H);
    };
  },
});

/* ---------- 3. Summoning Rite ---------- */
scene('crystal', {
  id: 'summoning-rite', name: 'Summoning Rite', line: 'A golden summoning circle draws itself, charges and fires a pillar of light.',
  make(S) {
    const ctx = S.ctx, FX = 190, FY = 350, GX = 190, GY = 742, T = 13;
    const GOLD = '255,210,130', AZ = '140,205,255';
    const A = asset('summon', () => {
      const rings = [
        runeRing(168, 146, 40, GOLD, 3, (x) => { for (let i = 0; i < 36; i++) { const a = (i / 36) * TAU; x.beginPath(); x.arc(Math.cos(a) * 140, Math.sin(a) * 140, 1.4, 0, TAU); x.fill(); } }),
        off(300, 300, (x) => {
          x.translate(150, 150); x.strokeStyle = `rgb(${GOLD})`; x.shadowColor = `rgba(${GOLD},0.9)`; x.shadowBlur = 8; x.lineWidth = 1.5;
          for (const o of [0, Math.PI]) { x.beginPath(); for (let i = 0; i <= 3; i++) { const a = o + (i / 3) * TAU - Math.PI / 2; i ? x.lineTo(Math.cos(a) * 134, Math.sin(a) * 134) : x.moveTo(Math.cos(a) * 134, Math.sin(a) * 134); } x.stroke(); }
          x.setLineDash([10, 6]); x.beginPath(); x.arc(0, 0, 124, 0, TAU); x.stroke();
        }),
        runeRing(116, 88, 18, AZ, 5, (x) => {
          x.lineWidth = 1.3;
          for (const o of [0, Math.PI / 4]) { x.beginPath(); for (let i = 0; i <= 4; i++) { const a = o + (i / 4) * TAU; i ? x.lineTo(Math.cos(a) * 88, Math.sin(a) * 88) : x.moveTo(Math.cos(a) * 88, Math.sin(a) * 88); } x.stroke(); }
          for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; x.beginPath(); x.moveTo(Math.cos(a) * 60, Math.sin(a) * 60); x.lineTo(Math.cos(a) * 68, Math.sin(a) * 68); x.stroke(); }
          x.beginPath(); x.arc(0, 0, 60, 0, TAU); x.stroke();
        }),
        off(120, 120, (x) => {
          x.translate(60, 60); x.strokeStyle = `rgb(${GOLD})`; x.shadowColor = `rgba(${GOLD},1)`; x.shadowBlur = 10; x.lineWidth = 1.5;
          x.beginPath(); x.arc(0, 0, 44, 0, TAU); x.stroke();
          for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; x.beginPath(); x.arc(Math.cos(a) * 22, Math.sin(a) * 22, 22, a + Math.PI * 0.67, a + Math.PI * 1.33); x.stroke(); }
          x.beginPath(); x.arc(0, 0, 10, 0, TAU); x.stroke();
        }),
      ];
      const glyphs = Array.from({ length: 10 }, (_, i) => off(24, 24, (x) => { const rnd = mulberry(100 + i); x.translate(12, 12); x.strokeStyle = `rgb(${GOLD})`; x.shadowColor = `rgba(${GOLD},1)`; x.shadowBlur = 6; x.lineWidth = 1.4; makeGlyph(x, 12, rnd); }));
      const bg = off(W, H, (x) => {
        const g = x.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, '#040310'); g.addColorStop(0.55, '#110a2c'); g.addColorStop(1, '#1d1238');
        x.fillStyle = g; x.fillRect(0, 0, W, H);
      }, 1);
      return { rings, glyphs, bg, stars: starLayer(140, 13, H * 0.8, { fade: true }) };
    });
    const speeds = [0.08, -0.16, 0.26, -0.5];
    const ang = [0, 0, 0, 0];
    const motes = Array.from({ length: 70 }, () => mkM(true));
    function mkM(init) { return { a: R(TAU), r: R(30, 150), h: init ? R(0, 420) : 0, v: R(40, 90), s: R(1, 2.4) }; }
    const floaters = Array.from({ length: 12 }, () => ({ g: RI(0, 9), x: R(60, W - 60), y: R(GY - 300, GY), v: R(15, 30), age: R(0, 4), life: R(3, 5) }));
    const burst = [];
    const gg = glow(GOLD), ag = glow(AZ), wg = glow('255,250,235');
    let fired = -1, shock = 0;
    function drawRings(cx, cy, sy, sc, intensity, reveal, alphaBase) {
      ctx.save(); ctx.translate(cx, cy); ctx.scale(sc, sc * sy);
      A.rings.forEach((rg, k) => {
        ctx.save(); ctx.rotate(ang[k]);
        ctx.globalAlpha = alphaBase; blit(ctx, rg, -rg.w / 2, -rg.h / 2);
        const p = reveal[k];
        if (p > 0) {
          ctx.save();
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, rg.w, -Math.PI / 2 - ang[k], -Math.PI / 2 - ang[k] + p * TAU); ctx.closePath(); ctx.clip();
          ctx.globalAlpha = Math.min(1, intensity); blit(ctx, rg, -rg.w / 2, -rg.h / 2);
          if (intensity > 1) { ctx.globalAlpha = intensity - 1; blit(ctx, rg, -rg.w / 2, -rg.h / 2); }
          ctx.restore();
        }
        ctx.restore();
      });
      ctx.restore();
    }
    return (t, dt) => {
      const c = t % T, cyc = Math.floor(t / T);
      const reveal = [0, 1, 2, 3].map((k) => easeIO((c - k * 0.35) / 1.8));
      let inten = 0.9, spin = 1;
      if (c > 8.6 && c < 10) { const k = (c - 8.6) / 1.4; inten = 0.9 + k * 0.9; spin = 1 + k * 5; }
      else if (c >= 10) { const k = clamp((c - 10) / 2.5); inten = 1.8 - k * 1.4; spin = 6 - k * 5; }
      if (c >= 10 && fired !== cyc) {
        fired = cyc; shock = 1;
        for (let i = 0; i < 90; i++) { const a = R(TAU), sp = R(80, 380); burst.push({ x: FX, y: FY, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: R(0.8, 1.8), age: 0, c: Math.random() < 0.7 ? gg : ag }); }
      }
      for (let k = 0; k < 4; k++) ang[k] += speeds[k] * spin * dt;
      blit(ctx, A.bg, 0, 0, W, H);
      ctx.globalAlpha = 0.8; blit(ctx, A.stars, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      dot(ctx, gg, FX, FY, 260, 0.18 * inten);
      // ground circle + small pillars
      ctx.save(); ctx.translate(GX, GY); ctx.scale(1, 0.27); dot(ctx, gg, 0, 0, 230, 0.35 * inten); ctx.restore();
      drawRings(GX, GY, 0.27, 0.95, inten, reveal, 0.22);
      for (let i = 0; i < 6; i++) {
        const a = ang[0] * 2 + (i / 6) * TAU, px = GX + Math.cos(a) * 150, py = GY + Math.sin(a) * 150 * 0.27;
        const h = 120 + 50 * Math.sin(t * 2 + i), lg = ctx.createLinearGradient(0, py - h, 0, py);
        lg.addColorStop(0, `rgba(${GOLD},0)`); lg.addColorStop(1, `rgba(${GOLD},${0.35 * Math.min(1, inten)})`);
        ctx.globalAlpha = 1; ctx.fillStyle = lg; ctx.fillRect(px - 2, py - h, 4, h);
      }
      // frontal circle
      drawRings(FX, FY, 1, 1, inten, reveal, 0.18);
      dot(ctx, wg, FX, FY, 40 + 20 * inten, 0.45 * inten);
      // main pillar after firing
      if (c >= 10) {
        const k = (c - 10) / 2.2;
        if (k < 1) {
          const w = 70 * Math.sin(Math.PI * Math.min(1, k * 1.6)) + 6;
          const pg = ctx.createLinearGradient(GX - w, 0, GX + w, 0);
          pg.addColorStop(0, `rgba(${GOLD},0)`); pg.addColorStop(0.5, `rgba(255,250,230,${0.9 * (1 - k)})`); pg.addColorStop(1, `rgba(${GOLD},0)`);
          ctx.globalAlpha = 1; ctx.fillStyle = pg; ctx.fillRect(GX - w, 0, w * 2, GY);
          dot(ctx, wg, FX, FY, 260, 0.5 * (1 - k));
        }
      }
      if (shock > 0) {
        shock -= dt * 0.9;
        const rr = (1 - shock) * 420;
        ctx.globalAlpha = Math.max(0, shock); ctx.strokeStyle = `rgb(${GOLD})`; ctx.lineWidth = 2 + 6 * shock;
        ctx.beginPath(); ctx.arc(FX, FY, rr, 0, TAU); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(GX, GY, rr * 1.1, rr * 0.3, 0, 0, TAU); ctx.stroke();
      }
      for (let i = burst.length - 1; i >= 0; i--) {
        const b = burst[i]; b.age += dt; if (b.age > b.life) { burst.splice(i, 1); continue; }
        b.vx *= Math.pow(0.3, dt); b.vy = b.vy * Math.pow(0.3, dt) - 20 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
        dot(ctx, b.c, b.x, b.y, 6, 1 - b.age / b.life);
      }
      // spiral motes
      for (const m of motes) {
        m.h += m.v * dt * (0.6 + 0.4 * spin); m.a += dt * 1.2; m.r *= Math.pow(0.88, dt);
        if (m.h > 430) Object.assign(m, mkM(false));
        const x = GX + Math.cos(m.a) * m.r, y = GY + Math.sin(m.a) * m.r * 0.27 - m.h;
        dot(ctx, gg, x, y, m.s * 3, Math.sin(Math.PI * m.h / 430) * 0.85);
      }
      for (const f of floaters) {
        f.age += dt; f.y -= f.v * dt;
        if (f.age > f.life) Object.assign(f, { g: RI(0, 9), x: R(60, W - 60), y: R(GY - 120, GY), age: 0, life: R(3, 5) });
        ctx.globalAlpha = Math.sin(Math.PI * f.age / f.life) * 0.8;
        blit(ctx, A.glyphs[f.g], f.x - 12, f.y - 12);
      }
      ctx.globalCompositeOperation = 'source-over';
      vignette(ctx, '2,1,8', 0.55, 0.7, FX, 520);
    };
  },
});

/* ---------- 4. Sky Voyage ---------- */
function airship(ctx, x, y, s, t, lit = 1, tilt = 0, flip = false) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(tilt); ctx.scale(flip ? -s : s, s); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  const rim = `rgba(255,170,110,${0.85 * lit})`;
  ctx.strokeStyle = 'rgba(25,16,30,0.9)'; ctx.lineWidth = 0.9;
  for (const rx of [-46, -18, 14, 42]) { ctx.beginPath(); ctx.moveTo(rx, 24); ctx.lineTo(rx * 0.75, 40); ctx.stroke(); }
  // hull
  ctx.beginPath(); ctx.moveTo(-76, 36); ctx.quadraticCurveTo(-58, 64, -30, 64); ctx.lineTo(46, 64); ctx.quadraticCurveTo(68, 62, 72, 38); ctx.closePath();
  ctx.fillStyle = '#25182a'; ctx.fill();
  ctx.save(); ctx.clip();
  const hg = ctx.createLinearGradient(0, 40, 0, 66); hg.addColorStop(0, 'rgba(0,0,0,0)'); hg.addColorStop(1, `rgba(255,150,100,${0.45 * lit})`);
  ctx.fillStyle = hg; ctx.fillRect(-80, 30, 160, 40);
  ctx.restore();
  ctx.strokeStyle = rim; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(-76, 36); ctx.quadraticCurveTo(-58, 64, -30, 64); ctx.lineTo(46, 64); ctx.stroke();
  ctx.fillStyle = `rgba(255,214,140,${lit})`;
  for (let wx = -34; wx <= 40; wx += 11) ctx.fillRect(wx, 47, 4.5, 3.5);
  ctx.fillStyle = '#1d1322'; ctx.fillRect(-24, 26, 46, 11);
  ctx.fillStyle = `rgba(255,214,140,${0.9 * lit})`; for (let wx = -18; wx < 18; wx += 9) ctx.fillRect(wx, 29, 4, 4);
  // flag
  ctx.strokeStyle = '#1d1322'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-66, 37); ctx.lineTo(-66, 14); ctx.stroke();
  ctx.fillStyle = `rgba(200,60,80,${0.4 + 0.6 * lit})`; ctx.beginPath(); ctx.moveTo(-66, 14);
  for (let i = 1; i <= 6; i++) ctx.lineTo(-66 + i * 3.4, 15 + Math.sin(t * 6 - i * 0.9) * 1.6 + i * 0.3);
  for (let i = 6; i >= 0; i--) ctx.lineTo(-66 + i * 3.4, 22 + Math.sin(t * 6 - i * 0.9) * 1.6 + i * 0.3);
  ctx.closePath(); ctx.fill();
  // fins
  ctx.fillStyle = '#1d1426';
  ctx.beginPath(); ctx.moveTo(74, -8); ctx.lineTo(104, -36); ctx.lineTo(108, -26); ctx.lineTo(98, -4); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(74, 8); ctx.lineTo(104, 32); ctx.lineTo(108, 24); ctx.lineTo(98, 4); ctx.closePath(); ctx.fill();
  // envelope
  ctx.beginPath(); ctx.ellipse(0, 0, 96, 31, 0, 0, TAU);
  const eg = ctx.createLinearGradient(0, -31, 0, 31); eg.addColorStop(0, '#3a2a4c'); eg.addColorStop(1, '#1b1325');
  ctx.fillStyle = eg; ctx.fill();
  ctx.save(); ctx.clip();
  const rg = ctx.createRadialGradient(-70, 34, 0, -70, 34, 110); rg.addColorStop(0, `rgba(255,160,110,${0.75 * lit})`); rg.addColorStop(1, 'rgba(255,160,110,0)');
  ctx.fillStyle = rg; ctx.fillRect(-100, -35, 200, 70);
  ctx.strokeStyle = 'rgba(255,220,200,0.12)'; ctx.lineWidth = 1;
  for (let k = 1; k <= 4; k++) { ctx.beginPath(); ctx.ellipse(0, 0, 96 * k / 5, 31, 0, 0, TAU); ctx.stroke(); }
  ctx.beginPath(); ctx.moveTo(-96, 0); ctx.lineTo(96, 0); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = rim; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.ellipse(0, 0, 96, 31, 0, Math.PI * 0.45, Math.PI * 1.1); ctx.stroke();
  // engines + props
  ctx.fillStyle = '#20162a'; ctx.beginPath(); ctx.ellipse(32, 24, 13, 5, 0, 0, TAU); ctx.fill();
  const sp = t * 30;
  for (const [px, py, r] of [[46, 24, 8], [74, 46, 11]]) {
    ctx.fillStyle = 'rgba(255,220,200,0.18)'; ctx.beginPath(); ctx.ellipse(px, py, 2.2, r, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(30,20,35,0.9)'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(px, py - r * Math.cos(sp)); ctx.lineTo(px, py + r * Math.cos(sp)); ctx.stroke();
  }
  ctx.restore();
}

scene('crystal', {
  id: 'sky-voyage', name: 'Sky Voyage', line: 'An airship cruises over a sunset sea of clouds with propellers spinning.',
  make(S) {
    const ctx = S.ctx;
    const A = asset('voyage', () => {
      const rnd = mulberry(42);
      return {
        sky: off(W, H, (x) => {
          const g = x.createLinearGradient(0, 0, 0, H);
          g.addColorStop(0, '#120c31'); g.addColorStop(0.28, '#3a2463'); g.addColorStop(0.5, '#a3457c'); g.addColorStop(0.64, '#ff8c68'); g.addColorStop(0.74, '#ffcf8c'); g.addColorStop(1, '#ffe2b0');
          x.fillStyle = g; x.fillRect(0, 0, W, H);
        }, 1),
        stars: starLayer(110, 17, H * 0.35, { fade: true }),
        cirrus: off(760, 260, (x) => {
          for (let i = 0; i < 26; i++) {
            const cx = rnd() * 760, cy = 20 + rnd() * 220, rx = 60 + rnd() * 110, ry = 4 + rnd() * 7;
            for (const ox of [-760, 0, 760]) {
              x.save(); x.translate(cx + ox, cy); x.scale(1, ry / rx);
              const g = x.createRadialGradient(0, 0, 0, 0, 0, rx); g.addColorStop(0, `rgba(255,${150 + Math.floor(rnd() * 60)},150,0.45)`); g.addColorStop(1, 'rgba(255,170,150,0)');
              x.fillStyle = g; x.beginPath(); x.arc(0, 0, rx, 0, TAU); x.fill(); x.restore();
            }
          }
        }),
        far: cloudStrip(760, 120, 31, { light: '255,190,175', mid: '214,140,160', shade: '150,90,140', n: 46, rmin: 12, rmax: 30 }),
        mid: cloudStrip(760, 150, 32, { light: '255,175,150', mid: '220,130,150', shade: '120,70,130', n: 40, rmin: 18, rmax: 42 }),
        near: cloudStrip(760, 210, 33, { light: '255,196,170', mid: '206,128,150', shade: '112,62,124', n: 36, rmin: 28, rmax: 66 }),
      };
    });
    const puffs = [];
    const birds = Array.from({ length: 6 }, (_, k) => ({ ox: k * 12 + R(-3, 3), oy: Math.abs(k - 2.5) * 6, ph: R(TAU) }));
    const streaks = Array.from({ length: 12 }, () => ({ x: R(W), y: R(80, 560), l: R(40, 110), v: R(80, 160) }));
    const sg = glow('255,220,170'), pf = blob('255,225,210', 0.5), wg = glow('255,250,230');
    let puffT = 0;
    return (t, dt) => {
      blit(ctx, A.sky, 0, 0, W, H);
      ctx.globalAlpha = 0.7 + 0.3 * Math.sin(t * 0.5); blit(ctx, A.stars, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      dot(ctx, sg, 100, 606, 300, 0.55);
      dot(ctx, wg, 100, 606, 50, 1);
      ctx.globalCompositeOperation = 'source-over';
      scrollStrip(ctx, A.cirrus, 150, 5, t, 0.9);
      // distant ship
      const dx = -70 + ((t * 5 + 260) % (W + 140));
      airship(ctx, dx, 315 + Math.sin(t * 0.7) * 3, 0.3, t, 0.4, 0, true);
      scrollStrip(ctx, A.far, 586, 6, t, 1, '150,90,140');
      // main ship
      const span = W + 360, mx = W + 180 - ((t * 9 + 120) % span), my = 430 + Math.sin(t * 0.55) * 9;
      puffT -= dt;
      if (puffT <= 0) { puffT = 0.12; puffs.push({ x: mx + 76, y: my + 44, r: 4, age: 0, life: R(1.6, 2.4) }); puffs.push({ x: mx + 48, y: my + 24, r: 3, age: 0, life: R(1.2, 2) }); }
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i]; p.age += dt; if (p.age > p.life) { puffs.splice(i, 1); continue; }
        p.x += 30 * dt; p.y -= 6 * dt; p.r += 9 * dt;
        dot(ctx, pf, p.x, p.y, p.r, (1 - p.age / p.life) * 0.7);
      }
      airship(ctx, mx, my, 1, t, 1, Math.sin(t * 0.4) * 0.02);
      ctx.globalCompositeOperation = 'lighter';
      const blink = (t % 1.4) < 0.15 ? 1 : 0.15;
      dot(ctx, glow('255,80,80'), mx - 76, my + 36, 8, blink);
      ctx.globalCompositeOperation = 'source-over';
      scrollStrip(ctx, A.mid, 640, 11, t, 1, '120,70,130');
      // birds
      const bx0 = W + 60 - ((t * 22) % (W + 160));
      ctx.strokeStyle = 'rgba(50,25,60,0.8)'; ctx.lineWidth = 1.2; ctx.globalAlpha = 1;
      for (const b of birds) { const bx = bx0 + b.ox, by = 250 + b.oy + Math.sin(t * 0.6) * 12, f = Math.sin(t * 9 + b.ph) * 3; ctx.beginPath(); ctx.moveTo(bx - 4, by - f); ctx.quadraticCurveTo(bx - 2, by - 1, bx, by); ctx.quadraticCurveTo(bx + 2, by - 1, bx + 4, by - f); ctx.stroke(); }
      scrollStrip(ctx, A.near, 708, 18, t, 1, '112,62,124');
      // wind streaks
      ctx.strokeStyle = 'rgba(255,240,230,0.14)'; ctx.lineWidth = 1;
      for (const s of streaks) { s.x -= s.v * dt; if (s.x < -s.l) { s.x = W + R(0, 100); s.y = R(80, 560); } ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x + s.l, s.y); ctx.stroke(); }
      const g = ctx.createLinearGradient(0, 0, 0, 180); g.addColorStop(0, 'rgba(8,4,25,0.5)'); g.addColorStop(1, 'rgba(8,4,25,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, 180);
    };
  },
});

/* ---------- 5. Starfall ---------- */
scene('crystal', {
  id: 'starfall', name: 'Starfall', line: 'A meteor shower crosses twin moons above a ruined castle by the sea.',
  make(S) {
    const ctx = S.ctx, HZ = 610;
    const A = asset('starfall', () => {
      const rnd = mulberry(23);
      const sky = off(W, HZ, (x) => {
        const g = x.createLinearGradient(0, 0, 0, HZ);
        g.addColorStop(0, '#01020a'); g.addColorStop(0.6, '#081537'); g.addColorStop(1, '#14306a');
        x.fillStyle = g; x.fillRect(0, 0, W, HZ);
        x.save(); x.translate(W / 2, HZ * 0.45); x.rotate(-1.05);
        for (let i = 0; i < 26; i++) { const px = (rnd() - 0.5) * 1000, py = (rnd() - 0.5) * 70, r = 40 + rnd() * 70; const gg = x.createRadialGradient(px, py, 0, px, py, r); gg.addColorStop(0, `rgba(${rnd() < 0.5 ? '120,110,200' : '90,140,210'},0.16)`); gg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gg; x.fillRect(px - r, py - r, r * 2, r * 2); }
        for (let i = 0; i < 900; i++) { const px = (rnd() - 0.5) * 1000, py = (rnd() + rnd() + rnd() - 1.5) * 50; x.fillStyle = `rgba(230,235,255,${0.2 + rnd() * 0.6})`; x.fillRect(px, py, rnd() < 0.9 ? 0.7 : 1.4, rnd() < 0.9 ? 0.7 : 1.4); }
        for (let i = 0; i < 12; i++) { const px = (rnd() - 0.5) * 900, py = (rnd() - 0.5) * 20, r = 15 + rnd() * 30; const gg = x.createRadialGradient(px, py, 0, px, py, r); gg.addColorStop(0, 'rgba(2,4,14,0.55)'); gg.addColorStop(1, 'rgba(2,4,14,0)'); x.fillStyle = gg; x.fillRect(px - r, py - r, r * 2, r * 2); }
        x.restore();
      }, 2);
      const stars = starLayer(320, 24, HZ, { bias: 1.2 });
      const moon = off(120, 120, (x) => {
        const g = x.createRadialGradient(52, 50, 4, 60, 60, 52); g.addColorStop(0, '#fffdf0'); g.addColorStop(0.85, '#e8e0c6'); g.addColorStop(1, '#c9bf9f');
        x.fillStyle = g; x.beginPath(); x.arc(60, 60, 50, 0, TAU); x.fill();
        x.save(); x.clip();
        for (let i = 0; i < 16; i++) { x.fillStyle = `rgba(150,140,115,${0.12 + rnd() * 0.18})`; x.beginPath(); x.arc(20 + rnd() * 80, 20 + rnd() * 80, 3 + rnd() * 10, 0, TAU); x.fill(); }
        const sh = x.createLinearGradient(110, 0, 20, 0); sh.addColorStop(0, 'rgba(20,25,60,0.55)'); sh.addColorStop(0.4, 'rgba(20,25,60,0)'); x.fillStyle = sh; x.fillRect(0, 0, 120, 120);
        x.restore();
      });
      const land = off(W, 260, (x) => {
        x.fillStyle = '#03050d';
        x.beginPath(); x.moveTo(0, 260); x.lineTo(0, 90);
        x.lineTo(40, 86); x.lineTo(80, 96); x.lineTo(120, 92); x.lineTo(150, 112); x.lineTo(168, 150); x.lineTo(176, 196); x.lineTo(196, 214); x.lineTo(196, 260); x.closePath(); x.fill();
        const tower = (cx, base, w, h, broken) => {
          x.fillRect(cx - w / 2, base - h, w, h);
          if (broken) { x.beginPath(); x.moveTo(cx - w / 2, base - h); x.lineTo(cx - w * 0.2, base - h - 10); x.lineTo(cx, base - h - 3); x.lineTo(cx + w * 0.3, base - h - 14); x.lineTo(cx + w / 2, base - h); x.fill(); }
          else { x.beginPath(); x.moveTo(cx - w / 2 - 3, base - h); x.lineTo(cx, base - h - w * 1.6); x.lineTo(cx + w / 2 + 3, base - h); x.fill(); }
        };
        tower(30, 92, 22, 86, false); tower(66, 94, 16, 54, true); tower(98, 94, 26, 118, false); tower(128, 98, 14, 40, true);
        x.fillRect(20, 60, 120, 34);
        for (let i = 0; i < 8; i++) x.fillRect(22 + i * 15, 52, 8, 10);
        x.fillStyle = 'rgba(255,200,120,0.75)'; x.fillRect(96, 10, 3, 6); x.fillRect(28, 40, 3, 5);
        x.fillStyle = '#050a18'; x.beginPath(); x.moveTo(230, 220); x.quadraticCurveTo(300, 175, 380, 196); x.lineTo(380, 222); x.closePath(); x.fill();
      });
      return { sky, stars, moon, land };
    });
    const tw = Array.from({ length: 50 }, () => ({ x: R(W), y: R(HZ * 0.9), ph: R(TAU), v: R(0.5, 2), s: R(1.5, 4) }));
    const mets = [], bits = [];
    let nextM = 0.2, nextF = 3;
    const wg = glow('255,255,255'), bg = glow('150,190,255'), fg = glow('255,190,120'), mg = glow('230,230,200');
    function spawn(fire) {
      const a = Math.PI * 0.74 + R(-0.08, 0.08);
      mets.push({ x: R(60, W + 160), y: R(-60, fire ? 120 : 300), dx: Math.cos(a), dy: Math.sin(a), v: fire ? R(240, 320) : R(520, 900), L: fire ? R(200, 260) : R(60, 170), age: 0, life: fire ? R(2.2, 2.8) : R(0.5, 1.1), fire, w: fire ? 3 : R(0.8, 1.8) });
    }
    return (t, dt) => {
      blit(ctx, A.sky, 0, 0, W, HZ);
      ctx.globalAlpha = 1; blit(ctx, A.stars, 0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      for (const s of tw) { const a = Math.pow(0.5 + 0.5 * Math.sin(t * s.v + s.ph), 3); if (s.s > 3.2) sparkle(ctx, s.x, s.y, s.s * (0.6 + a), '230,240,255', a); else dot(ctx, bg, s.x, s.y, s.s * 1.5, a * 0.8); }
      dot(ctx, mg, 272, 168, 150, 0.22);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1; blit(ctx, A.moon, 212, 108);
      ctx.globalCompositeOperation = 'lighter';
      dot(ctx, glow('150,200,255'), 92, 248, 40, 0.4);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#bcd6ff'; ctx.beginPath(); ctx.arc(92, 248, 13, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(10,20,60,0.55)'; ctx.beginPath(); ctx.arc(97, 246, 12, 0, TAU); ctx.fill();
      // meteors
      if (t > nextM) { spawn(false); nextM = t + R(0.2, 0.8); }
      if (t > nextF) { spawn(true); nextF = t + R(5, 8); }
      ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      for (let i = mets.length - 1; i >= 0; i--) {
        const m = mets[i]; m.age += dt; if (m.age > m.life) { mets.splice(i, 1); continue; }
        m.x += m.dx * m.v * dt; m.y += m.dy * m.v * dt;
        const a = Math.sin(Math.PI * m.age / m.life), tx = m.x - m.dx * m.L, ty = m.y - m.dy * m.L;
        const col = m.fire ? '255,200,140' : '190,220,255';
        const g = ctx.createLinearGradient(m.x, m.y, tx, ty); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(0.2, `rgba(${col},${0.7 * a})`); g.addColorStop(1, `rgba(${col},0)`);
        ctx.globalAlpha = 1; ctx.strokeStyle = g; ctx.lineWidth = m.w;
        ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(tx, ty); ctx.stroke();
        if (m.fire) {
          ctx.lineWidth = m.w * 4; ctx.strokeStyle = `rgba(${col},${0.12 * a})`; ctx.stroke();
          dot(ctx, fg, m.x, m.y, 40, 0.6 * a); dot(ctx, wg, m.x, m.y, 7, a);
          if (Math.random() < 0.7) bits.push({ x: m.x, y: m.y, vx: R(-30, 30), vy: R(-10, 40), age: 0, life: R(0.5, 1.2) });
          ctx.globalAlpha = 0.05 * a; ctx.fillStyle = 'rgb(255,200,140)'; ctx.fillRect(0, 0, W, H);
        } else dot(ctx, wg, m.x, m.y, 4, a);
      }
      for (let i = bits.length - 1; i >= 0; i--) { const b = bits[i]; b.age += dt; if (b.age > b.life) { bits.splice(i, 1); continue; } b.x += b.vx * dt; b.y += b.vy * dt; dot(ctx, fg, b.x, b.y, 3, 1 - b.age / b.life); }
      ctx.globalCompositeOperation = 'source-over';
      // sea
      const sg = ctx.createLinearGradient(0, HZ, 0, H); sg.addColorStop(0, '#0f2552'); sg.addColorStop(0.3, '#071330'); sg.addColorStop(1, '#02050f');
      ctx.globalAlpha = 1; ctx.fillStyle = sg; ctx.fillRect(0, HZ, W, H - HZ);
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 80; i++) {
        const k = i / 80, y = HZ + 3 + Math.pow(k, 1.5) * (H - HZ - 6);
        const w = (6 + k * 50) * (0.4 + 0.6 * Math.abs(Math.sin(i * 7.3 + t * 0.9))), x = 272 + (Noise.n2(i * 0.37, t * 0.4) * (14 + k * 70)) - w / 2;
        ctx.globalAlpha = (0.12 + 0.4 * Math.abs(Math.sin(t * 1.3 + i * 2.1))) * (1 - k * 0.55);
        ctx.fillStyle = 'rgb(240,235,210)'; ctx.fillRect(x, y, w, 1.4);
      }
      for (let i = 0; i < 30; i++) {
        const y = HZ + 8 + ((i * 53) % (H - HZ - 10)), x = (i * 131 + t * 6) % W;
        ctx.globalAlpha = 0.1 + 0.15 * Math.sin(t * 2 + i); ctx.fillStyle = 'rgb(160,190,255)'; ctx.fillRect(x, y, 6 + (i % 4) * 4, 1);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1; blit(ctx, A.land, 0, HZ - 214);
      vignette(ctx, '0,1,6', 0.6, 0.6);
    };
  },
});

/* ============ what js/ambient.js uses ============ */
const _defs = new Map();
THEMES.forEach((th) => th.scenes.forEach((sc) => _defs.set(sc.id, sc)));

/* Reduced motion: one settled frame per pane, kept up to date if it changes. */
const _rm = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
Engine.paused = !!(_rm && _rm.matches);
if (_rm && _rm.addEventListener) {
  _rm.addEventListener('change', () => {
    Engine.paused = _rm.matches;
    Engine.stages.forEach((s) => { s.drawn = false; });
    Engine.start();
  });
}

function _stageOf(pin) {
  const cv = pin && pin.querySelector(':scope > canvas.amb-canvas');
  return cv ? { cv, st: cv._ambStage } : null;
}

window.AmbScenes = {
  /** The three themes and their scenes, for the picker. */
  themes: THEMES.map((th) => ({
    id: th.id, name: th.name, accent: th.accent, blurb: th.blurb,
    scenes: th.scenes.map((sc) => ({ id: sc.id, name: sc.name, line: sc.line })),
  })),
  has(id) { return _defs.has(id); },
  /** Put scene `id` in this .amb-pin, or keep the one already there (it is
      never restarted: a pane that re-renders keeps its pin). */
  mount(pin, id) {
    const def = _defs.get(id);
    if (!pin || !def) return null;
    const cur = _stageOf(pin);
    if (cur && cur.cv.dataset.scene === id) return cur.cv;
    if (cur) this.unmount(pin);
    const cv = document.createElement('canvas');
    cv.className = 'amb-canvas';
    cv.dataset.scene = id;
    cv.setAttribute('aria-hidden', 'true');
    pin.insertBefore(cv, pin.firstChild);
    cv._ambStage = Engine.add(new Stage(cv, def));
    return cv;
  },
  /** Take this pin's scene away, if it has one. */
  unmount(pin) {
    const cur = _stageOf(pin);
    if (!cur) return;
    if (cur.st) Engine.remove(cur.st);
    cur.cv.remove();
  },
  /** Let go of the prerendered pictures of every scene but `keepId` that no
      pane is showing. Islands, cloud strips and skylines are drawn once at
      twice the size and kept; fifteen scenes' worth adds up. */
  releaseExcept(keepId) {
    const live = new Set();
    Engine.stages.forEach((s) => { if (s.canvas.isConnected) live.add(s.def.id); });
    _assetKeys.forEach((keys, sceneId) => {
      if (sceneId === keepId || live.has(sceneId)) return;
      keys.forEach((k) => ASSETS.delete(k));
      _assetKeys.delete(sceneId);
    });
  },
};

})();
