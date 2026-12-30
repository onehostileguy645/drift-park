// audio.js — весь звук синтезируется: ни одного файла. Двигатель — заранее просчитанные циклы вспышек шести
// цилиндров на трёх оборотах; в игре они плавно смешиваются, поэтому тембр не «мультяшный» ни внизу, ни на отсечке
import { clamp, lerp, sstep, rng } from './util.js';

let A = null;
const BASES = [1700, 3400, 6000];

// Буфер из целого числа циклов двигателя (2 оборота = 6 вспышек), поэтому он закольцован без щелчка
function engineLoop(ctx, rpm, load) {
  const sr = ctx.sampleRate, cycles = 10, per = 120 / rpm, n = Math.round(cycles * per * sr), b = ctx.createBuffer(1, n, sr), d = b.getChannelData(0), r = rng(rpm + (load ? 1 : 7)), exh = new Float32Array(n);
  const cyl = [0, 4, 2, 5, 1, 3].map(k => ({ a: 0.82 + 0.3 * r(), t: k / 6 + (r() - 0.5) * 0.006, f: 0.94 + 0.12 * r() }));
  for (let c = 0; c < cycles; c++) for (const q of cyl) {
    const start = Math.round((c + q.t) * per * sr) + n, amp = q.a * (0.92 + 0.16 * r()), len = Math.min(n, Math.round(sr * 0.05)), f1 = 92 * q.f, f2 = 236 * q.f, f3 = 620 * q.f, rough = load ? 0.34 : 0.13; let lp = 0;
    for (let i = 0; i < len; i++) { const t = i / sr, e = Math.exp(-t * 62), w = r() * 2 - 1; lp += (w - lp) * 0.32; exh[(start + i) % n] += amp * ((Math.sin(6.283 * f1 * t) * 1.0 + Math.sin(6.283 * f2 * t + 0.4) * 0.62) * e + Math.sin(6.283 * f3 * t) * 0.3 * Math.exp(-t * 170) + lp * rough * Math.exp(-t * 105)) * (1 - Math.exp(-t * 2600)); }
  }
  const d1 = Math.round(sr * 0.0043), d2 = Math.round(sr * 0.0101); let hp = 0, prev = 0, mx = 0;   // отражения в трубе глушителя
  for (let i = 0; i < n; i++) { const x = exh[i] + 0.42 * exh[(i - d1 + n) % n] - 0.3 * exh[(i - d2 + n) % n], y = Math.tanh(x * (load ? 1.5 : 0.95)); hp = 0.996 * (hp + y - prev); prev = y; d[i] = hp; mx = Math.max(mx, Math.abs(hp)); }
  for (let i = 0; i < n; i++) d[i] /= mx; return b;
}
function noise(ctx, sec, tint) { const n = ctx.sampleRate * sec | 0, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); let l = 0, m = 0; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; l += (w - l) * tint; m += (w - m) * 0.0009; d[i] = tint < 1 ? (l - m) / Math.sqrt(tint) * 0.8 : w; } const f = 2000; for (let i = 0; i < f; i++) d[i] = lerp(d[n - f + i], d[i], i / f); return b; }
function street(ctx) {                                       // отклик улицы между домами: ранние отражения и короткий хвост
  const n = ctx.sampleRate * 1.3 | 0, b = ctx.createBuffer(2, n, ctx.sampleRate), r = rng(3); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let l = 0; for (let i = 0; i < n; i++) { const t = i / n; l += ((r() * 2 - 1) - l) * (0.5 - 0.42 * t); d[i] = l * Math.exp(-t * 6.5) * 0.35; } for (const ms of [23, 37, 54, 71, 96]) d[(ms + c * 5) * ctx.sampleRate / 1000 | 0] += 0.55 * Math.exp(-ms / 60) * (r() < 0.5 ? -1 : 1); } return b;
}

export function startAudio(volume) {
  if (A) { A.ctx.resume(); return; }
  const ctx = new (window.AudioContext || window.webkitAudioContext)(), out = ctx.createGain(), cp = ctx.createDynamicsCompressor(), wet = ctx.createGain(), rev = ctx.createConvolver(), dry = ctx.createGain();
  cp.threshold.value = -15; cp.ratio.value = 4; out.gain.value = volume; rev.buffer = street(ctx); wet.gain.value = 0.2; dry.connect(cp); dry.connect(rev); rev.connect(wet); wet.connect(cp); cp.connect(out); out.connect(ctx.destination);
  const G = (v, to = dry) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; }, F = (type, f, q, to) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
  const loop = (buf, to, rate = 1) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(0, Math.random() * buf.duration); return s; };
  const white = noise(ctx, 3, 1), pink = noise(ctx, 4, 0.12), brown = noise(ctx, 4, 0.02);

  const engine = G(0), cut = G(1, engine), lfo = ctx.createOscillator(), stut = ctx.createGain(); lfo.frequency.value = 15; stut.gain.value = 0; lfo.connect(stut); stut.connect(cut.gain); lfo.start();      // cut — отсечка: громкость мотора мягко качается
  const tone = F('lowpass', 1400, 0.6, cut), eng = BASES.flatMap(rpm => [true, false].map(load => { const g = G(0, tone), buf = engineLoop(ctx, rpm, load); return { rpm, load, buf, g: g.gain, s: loop(buf, g).playbackRate }; }));
  const whine = G(0), wo = ctx.createOscillator(), whoosh = G(0); wo.type = 'triangle'; wo.connect(whine); wo.start(); const turboF = F('bandpass', 3000, 2.5, whoosh); loop(white, turboF);
  const sq = G(0), sq1 = F('bandpass', 980, 14, sq), sq2 = F('bandpass', 1460, 18, sq), sqs = [loop(white, sq1, 0.9), loop(white, sq2, 1.1)], hiss = G(0), hissF = F('bandpass', 2600, 0.5, hiss); loop(white, hissF);
  const wind = G(0), windF = F('lowpass', 500, 0.4, wind); loop(pink, windF); const roll = G(0), rollF = F('lowpass', 190, 0.7, roll); loop(brown, rollF); const rain = G(0), rainF = F('highpass', 1500, 0.3, rain); loop(pink, rainF); const rainL = F('bandpass', 420, 0.4, rain); loop(pink, rainL, 0.8); const scr = G(0), scrF = F('bandpass', 2100, 0.8, scr); loop(white, scrF, 0.7); const town = G(0.05), townF = F('lowpass', 240, 0.3, town); loop(brown, townF, 0.6);
  A = { ctx, out, dry, loop, engine, cut, stut, tone, eng, whine, wo, whoosh, turboF, sq, sq1, sq2, sqs, hiss, hissF, wind, windF, roll, rollF, rain, scr, white, brown, G, F, boost: 0, fuel: 0, limit: 0, quiet: 0, gear: 1, pops: [] };
}
export function setVolume(v) { if (A) A.out.gain.setTargetAtTime(v, A.ctx.currentTime, 0.05); }
export const pauseAudio = on => { if (A) on ? A.ctx.suspend() : A.ctx.resume(); };

const to = (p, v, t = 0.04) => p.setTargetAtTime(v, A.ctx.currentTime, t);
function burst(buf, type, f0, f1, q, dur, vol, rate = 1) { const c = A.ctx, t = c.currentTime, s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter(); s.buffer = buf; s.playbackRate.value = rate; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(1e-4, t + dur); s.connect(f); f.connect(g); g.connect(A.dry); s.start(t, Math.random() * 2); s.stop(t + dur + 0.05); }
export const beep = (f, dur, vol) => { if (A) ping(f, dur, vol); };       // отсчёт до старта
function ping(f, dur, vol) { const c = A.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.72, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(1e-4, t + dur); o.connect(g); g.connect(A.dry); o.start(t); o.stop(t + dur + 0.02); }

// Насколько громко звучит чужая машина в d метрах от уха
const fade = d => 1 / (1 + (d / 8) ** 1.7);
export function hitSound(v, metal) {                         // удар: глухой «бум», хруст и звон металла
  if (!A || v < 0.8) return; const k = clamp(v / 14, 0.08, 1); burst(A.brown, 'lowpass', 260, 55, 0.8, 0.35, 2.2 * k); burst(A.white, 'bandpass', 1500 + 900 * k, 500, 0.7, 0.16 + 0.2 * k, 0.9 * k); if (metal) for (const f of [310, 523, 871, 1370]) ping(f * (0.9 + Math.random() * 0.25), 0.12 + 0.35 * k * Math.random(), 0.12 * k);
}
// Хлопок в выпуске: k — сила 0…1. Слабый — сухой треск, сильный — глухой «бум»; высота каждый раз чуть другая, иначе серия звучит как автомат
export function popSound(k = 0.6, d = 0) {
  if (!A) return; const v = 0.8 + Math.random() * 0.45, far = fade(d); if (far < 0.03) return; burst(A.white, 'lowpass', (700 + 900 * k) * v * (0.4 + 0.6 * far), 160, 0.9, 0.05 + 0.05 * k, (0.16 + 0.42 * k) * far, 0.55 * v); burst(A.brown, 'lowpass', (190 + 90 * k) * v, 52, 0.9, 0.1 + 0.1 * k, (0.5 + 1.1 * k) * far);
}
// Затвор щёлкает в своём контексте: игровой звук во время съёмки стоит на паузе
let cam; export function shutterSound(vol) {
  if (vol <= 0) return; cam ||= new (window.AudioContext || window.webkitAudioContext)(); cam.resume(); const b = noise(cam, 0.5, 1); for (const [t, f, v, d] of [[0, 3200, 0.5, 0.03], [0.06, 2100, 0.7, 0.05]]) { const s = cam.createBufferSource(), g = cam.createGain(), q = cam.createBiquadFilter(), at = cam.currentTime + 0.01 + t; s.buffer = b; q.type = 'bandpass'; q.frequency.value = f; q.Q.value = 0.9; g.gain.setValueAtTime(v * vol, at); g.gain.exponentialRampToValueAtTime(1e-4, at + d); s.connect(q); q.connect(g); g.connect(cam.destination); s.start(at); s.stop(at + d); }
}
export function shiftSound() { if (A) { burst(A.white, 'bandpass', 900, 300, 1, 0.05, 0.22); if (A.boost > 0.5) burst(A.white, 'bandpass', 4200, 1300, 1.6, 0.32, 0.16 * A.boost); } }

// Каждый кадр: c — состояние машины из физики
export function updateAudio(c, dt, { rain, wet, inside, scrape = 0 }) {
  if (!A) return 0; const rpm = clamp(c.rpm, 700, 7600), th = c.throttle * (c.shift > 0 ? 0.2 : 1), load = clamp(th * 1.1, 0.06, 1), sp = c.speed;
  for (const e of A.eng) { const i = BASES.indexOf(e.rpm), lo = BASES[i - 1] || 1, hi = BASES[i + 1] || 1e5, k = rpm < e.rpm ? (i ? sstep(lo * 1.05, e.rpm * 0.95, rpm) : 1) : i < 2 ? 1 - sstep(e.rpm * 1.05, hi * 0.95, rpm) : 1; to(e.s, rpm / e.rpm, 0.02); to(e.g, Math.sqrt(k) * (e.load ? Math.sqrt(load) : Math.sqrt(1 - load) * 0.55), 0.03); }
  to(A.engine.gain, (0.24 + 0.32 * load + 0.1 * sstep(2500, 6500, rpm)) * (inside ? 0.85 : 1)); to(A.tone.frequency, (650 + rpm * 0.32 + load * 2700) * (inside ? 0.55 : 1));
  const lift = A.boost - c.boost; if (lift > 0.05 && A.boost > 0.75 && th < 0.2) burst(A.white, 'bandpass', 3800, 1100, 1.4, 0.4, 0.2 * A.boost); A.boost = c.boost > A.boost ? c.boost : lerp(A.boost, c.boost, th < 0.2 ? 1 : 0.2);
  to(A.wo.frequency, 1900 + c.boost * 4200 + rpm * 0.5, 0.1); to(A.whine.gain, c.boost * c.boost * 0.012); to(A.turboF.frequency, 1500 + c.boost * 3000, 0.1); to(A.whoosh.gain, c.boost * 0.03);
  let slip = 0, spin = 0; const lead = c.T?.front === 1 ? 0 : 2; c.wheels.forEach((w, i) => { slip += clamp(w.slip / 9, 0, 1) * (w.off > 0 ? 0.5 : 1); if ((i & 2) === lead) spin += clamp((Math.abs(w.w) * 0.345 - Math.abs(w.vx)) / 14, 0, 1) / 2; }); slip /= 2.6; const dryK = 1 - wet * 0.72;
  to(A.sq.gain, clamp(slip * 1.5 - 0.12, 0, 1) * 0.95 * dryK * sstep(1, 5, sp + spin * 10), 0.05); const wob = Math.sin(performance.now() * 0.011) * 40 + Math.sin(performance.now() * 0.0047) * 60; to(A.sq1.frequency, 840 + slip * 260 - spin * 170 + wob, 0.06); to(A.sq2.frequency, 1280 + slip * 420 - spin * 230 + wob * 1.6, 0.06);
  to(A.hiss.gain, clamp(slip, 0, 1) * (0.07 + 0.16 * wet) + wet * sstep(4, 26, sp) * 0.075, 0.06); to(A.hissF.frequency, 1900 + sp * 50, 0.1);
  to(A.wind.gain, sstep(6, 45, sp) * 0.4 * (inside ? 0.6 : 1), 0.15); to(A.windF.frequency, 260 + sp * 22, 0.2); to(A.roll.gain, sstep(1, 28, sp) * 0.6, 0.1); to(A.rollF.frequency, 120 + sp * 4 + (c.wheels.some(w => w.off > 0.1) ? 160 : 0), 0.1); to(A.rain.gain, rain ? 0.17 : 0, 0.4);
  to(A.scr.gain, clamp(scrape, 0, 1) * 0.5, 0.03);
  return exhaust(c, dt, rpm);
}
// Выхлоп. Хлопает только то, что не догорело: заряд копится, пока мотор тянет на высоких оборотах, и тратится один раз — двумя-четырьмя
// затухающими хлопками после сброса газа или одним на переключении вверх. На отсечке выстрелов нет: там мотор лишь мягко захлёбывается.
// Возвращает силу хлопка в этом кадре (0 — тишина): по ней игра рисует пламя
function exhaust(c, dt, rpm) {
  const hot = c.throttle > 0.6 && rpm > 4200, held = c.rpm > 7150 && c.throttle > 0.7, up = c.gear > A.gear && !c.rev; A.gear = c.gear;
  A.limit = clamp(A.limit + (held ? dt * 4 : -dt * 7), 0, 1); to(A.stut.gain, 0.16 * A.limit, 0.05); to(A.cut.gain, 1 - 0.16 * A.limit, 0.05);
  A.fuel = clamp(A.fuel + (hot && !held ? dt * sstep(4200, 6200, rpm) * 0.9 : -dt * 0.35), 0, 1); A.quiet -= dt;
  if (A.quiet <= 0 && A.fuel > 0.3 && !A.pops.length) {
    if (up && rpm > 5600) { A.pops.push([0.03, 0.28 + 0.3 * A.fuel]); A.fuel *= 0.35; A.quiet = 1.6; }
    else if (c.throttle < 0.15 && rpm > 3800 && c.hand < 0.4) { const n = 1 + Math.round((0.6 + Math.random() * 1.6) * A.fuel); let t = 0.05; for (let i = 0; i < n; i++) { A.pops.push([t, (0.3 + 0.45 * A.fuel) * 0.72 ** i * (0.75 + Math.random() * 0.5)]); t += 0.11 + Math.random() * 0.2 + i * 0.05; } A.fuel = 0; A.quiet = 1.8; }
  }
  let loud = 0; A.pops = A.pops.filter(p => { if ((p[0] -= dt) > 0) return true; if (c.throttle < 0.5 || c.shift > 0) { popSound(p[1]); loud = Math.max(loud, p[1]); } return false; }); return loud;
}

// ---------------- голос соперника: три цикла мотора и визг шин ----------------
// Громкость и глухота зависят от расстояния, сторона — от того, где он относительно камеры, высота — от скорости сближения
export function voice() {
  let V = null;
  const make = () => {
    const pan = A.ctx.createStereoPanner(); pan.connect(A.dry); const out = A.G(0, pan), tone = A.F('lowpass', 1200, 0.6, out), sq = A.G(0, pan), sqF = A.F('bandpass', 1050, 11, sq), all = [A.loop(A.white, sqF, 0.92 + Math.random() * 0.16)];
    const eng = BASES.map(rpm => { const g = A.G(0, tone), s = A.loop(A.eng.find(e => e.load && e.rpm === rpm).buf, g); all.push(s); return { rpm, g: g.gain, s: s.playbackRate }; });
    return { pan: pan.pan, out: out.gain, tone: tone.frequency, sq: sq.gain, sqF: sqF.frequency, eng, stop() { for (const s of all) s.stop(); pan.disconnect(); } };
  };
  return {
    update(c, d, side, shift, wet) {
      if (!A) return; V ||= make(); const near = fade(d), rpm = clamp(c.rpm, 700, 7600), load = clamp(c.throttle * 1.1, 0.06, 1); let slip = 0; for (const w of c.wheels) slip += clamp(w.slip / 9, 0, 1) * (w.off > 0 ? 0.5 : 1) / 2.6;
      for (const e of V.eng) { const i = BASES.indexOf(e.rpm), k = rpm < e.rpm ? (i ? sstep(BASES[i - 1] * 1.05, e.rpm * 0.95, rpm) : 1) : i < 2 ? 1 - sstep(e.rpm * 1.05, BASES[i + 1] * 0.95, rpm) : 1; to(e.s, rpm / e.rpm * shift, 0.03); to(e.g, Math.sqrt(k), 0.04); }
      to(V.pan, clamp(side, -1, 1) * 0.8, 0.08); to(V.out, (0.14 + 0.36 * load + 0.1 * sstep(2500, 6500, rpm)) * near, 0.06); to(V.tone, (650 + rpm * 0.32 + load * 2400) * (0.3 + 0.7 * near), 0.06);
      to(V.sq, clamp(slip * 1.5 - 0.12, 0, 1) * 0.7 * (1 - wet * 0.72) * sstep(1, 5, c.speed) * near, 0.06); to(V.sqF, (880 + slip * 300) * shift, 0.08);
    },
    mute() { if (!V) return; const old = V; V = null; to(old.out, 0, 0.08); to(old.sq, 0, 0.08); setTimeout(old.stop, 500); },      // затихает и освобождает дорожки: молчащие тоже стоили бы процессору времени
  };
}
