/* ============================================================
   SOUND.JS — three system chimes, synthesized (no audio files)
   ------------------------------------------------------------
   From "Elemental Sound Codex" (myexamples/Sounds), the Shadow Hunter
   "System" set: Quest arrived (a task starts), Daily quest complete (a
   task is done, or a step ticked), Notification (a deadline). Its engine,
   cut down to what these three use: tone, noise, FM bell, arpeggio,
   glitch, through a compressor and a short reverb.
   ============================================================ */
let C = null, bus = null, verbIn = null, B = 0;
const R = (a, b) => a + Math.random() * (b - a);
const mf = m => 440 * 2 ** ((m - 69) / 12);

function makeIR(c, dur, dec) {
  const r = c.sampleRate, n = Math.floor(r * dur), b = c.createBuffer(2, n, r);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++) { const f = i < r * 0.012 ? i / (r * 0.012) : 1; d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, dec) * f; }
  }
  return b;
}

function boot() {
  if (C) { if (C.state !== 'running') C.resume(); return true; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  C = new AC();
  const m = C.createGain(); m.gain.value = 0.8;
  const comp = C.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.25;
  bus = C.createGain(); bus.gain.value = 0.8;
  verbIn = C.createGain();
  const conv = C.createConvolver(); conv.buffer = makeIR(C, 3.2, 2.6);
  const wet = C.createGain(); wet.gain.value = 0.35;
  bus.connect(comp); verbIn.connect(conv); conv.connect(wet); wet.connect(comp); comp.connect(m); m.connect(C.destination);
  return true;
}

function env(o, T) {
  const a = o.a ?? 0.005, h = o.h || 0, d = o.d ?? 0.3, g = C.createGain(), pk = o.g ?? 0.3;
  g.gain.setValueAtTime(0.0001, T);
  g.gain.exponentialRampToValueAtTime(pk, T + a);
  if (h) g.gain.setValueAtTime(pk, T + a + h);
  g.gain.exponentialRampToValueAtTime(0.0001, T + a + h + d);
  return [g, T + a + h + d];
}
function filt(n, o, T, end) {
  if (!o.lp && !o.bp && !o.hp) return n;
  const f = C.createBiquadFilter();
  f.type = o.hp ? 'highpass' : o.bp ? 'bandpass' : 'lowpass';
  f.frequency.setValueAtTime(o.lp || o.bp || o.hp, T);
  if (o.ff) f.frequency.exponentialRampToValueAtTime(o.ff, end);
  f.Q.value = o.q ?? (o.bp ? 2 : 0.7);
  n.connect(f);
  return f;
}
function out(n, o, T, end) {
  let x = n;
  if (o.pan != null && C.createStereoPanner) { const p = C.createStereoPanner(); p.pan.setValueAtTime(Math.max(-1, Math.min(1, o.pan)), T); x.connect(p); x = p; }
  x.connect(bus);
  const v = o.v ?? 0.25;
  if (v > 0) { const s = C.createGain(); s.gain.value = v; x.connect(s); s.connect(verbIn); }
}
function tone(o) {
  const T = B + (o.t || 0), [g, end] = env(o, T), s = C.createOscillator();
  s.type = o.w || 'sine';
  s.frequency.setValueAtTime(o.f, T);
  const n = filt(s, o, T, end); n.connect(g); out(g, o, T, end);
  s.start(T); s.stop(end + 0.05);
}
function noise(o) {
  const T = B + (o.t || 0), [g, end] = env(o, T), r = C.sampleRate, buf = C.createBuffer(1, r, r), d = buf.getChannelData(0);
  for (let i = 0; i < r; i++) d[i] = Math.random() * 2 - 1;
  const s = C.createBufferSource(); s.buffer = buf; s.loop = true;
  const n = filt(s, o.lp || o.hp || o.bp ? o : { ...o, bp: 1200 }, T, end); n.connect(g); out(g, o, T, end);
  s.start(T); s.stop(end + 0.05);
}
function fm(o) {
  const T = B + (o.t || 0), [g, end] = env(o, T), car = C.createOscillator(), mod = C.createOscillator(), mg = C.createGain(), r = o.r || 2, mfq = o.f * r;
  car.frequency.setValueAtTime(o.f, T); mod.frequency.setValueAtTime(mfq, T);
  mg.gain.setValueAtTime((o.i ?? 2) * mfq, T); mg.gain.exponentialRampToValueAtTime(Math.max(1, (o.i2 ?? 0.1) * mfq), end);
  mod.connect(mg); mg.connect(car.frequency);
  const n = filt(car, o, T, end); n.connect(g); out(g, o, T, end);
  car.start(T); mod.start(T); car.stop(end + 0.05); mod.stop(end + 0.05);
}
const bell = o => fm({ t: o.t, f: o.f, r: o.r || 3.5, i: o.i || 1.5, i2: 0.05, d: o.d || 1.2, a: 0.002, g: o.g || 0.15, v: o.v ?? 0.5 });
const arp = (ns, o) => ns.forEach((m, i) => tone({ ...o, t: (o.t || 0) + i * (o.st || 0.08), f: mf(m) }));
const glitch = o => { for (let i = 0; i < (o.n || 10); i++) tone({ t: (o.t || 0) + i * (o.st || 0.03) + R(0, 0.01), f: R(o.lo || 300, o.hi || 3000), w: 'square', a: 0.001, d: R(0.01, 0.03), g: o.g || 0.06, lp: 5000, v: 0.05, pan: R(-0.6, 0.6) }); };

const RECIPES = {
  arrived: () => { glitch({ n: 6, lo: 1500, hi: 4000, st: 0.02, g: 0.04 }); arp([81, 88, 93], { t: 0.15, st: 0.08, w: 'triangle', d: 0.4, g: 0.08 }); },
  complete: () => { arp([76, 81, 84, 88], { st: 0.08, w: 'triangle', d: 0.4, g: 0.08 }); bell({ t: 0.35, f: mf(100), g: 0.08 }); },
  notice: () => { bell({ f: mf(93), r: 2, i: 0.8, d: 1.2, g: 0.13 }); tone({ t: 0.02, f: mf(100), d: 0.6, g: 0.03 }); noise({ hp: 6000, a: 0.001, d: 0.05, g: 0.05 }); },
  tick: () => { tone({ f: mf(88), w: 'triangle', d: 0.12, g: 0.06, v: 0.1 }); tone({ t: 0.05, f: mf(93), w: 'triangle', d: 0.18, g: 0.05, v: 0.1 }); },
};

/** Play one of: arrived, complete, notice, tick. Needs a tap first on the page (browsers' rule). */
export function chime(name) {
  try {
    if (!RECIPES[name] || !boot()) return;
    B = C.currentTime + 0.02;
    RECIPES[name]();
  } catch (_) { /* no sound is fine */ }
}

/** Wake the audio on the first tap, so a chime later can play. */
export function unlockAudio() { try { boot(); } catch (_) { /* fine */ } }
