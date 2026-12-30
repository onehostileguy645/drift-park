// textures.js — все материалы города рисуются попиксельно на Canvas при запуске: цвет, нормали и «ORM»
// (красный канал — где краска и работает color, зелёный — шероховатость, синий — металл)
import * as THREE from 'three';
import { TAU, rng, sstep, lerp, clamp } from './util.js';
import { tick } from './core.js';

const TN = 1024, TM = TN - 1, TT = TN * TN;
export const TEX = {};

// Плиточный fbm: сумма октав случайных решёток. Разные cx и cy дают полосы: потёки, волокна дерева
function fbm(cx, cy, oct, seed, gain = 0.5) {
  const r = rng(seed), out = new Float32Array(TT), X0 = new Int32Array(TN), X1 = new Int32Array(TN), FX = new Float32Array(TN);
  for (let o = 0, amp = 1; o < oct; o++, cx *= 2, cy *= 2, amp *= gain) {
    const W = Math.min(cx, TN), H = Math.min(cy, TN), g = new Float32Array(W * H);
    for (let i = 0; i < g.length; i++) g[i] = r() * amp;
    for (let x = 0; x < TN; x++) { const u = x * W / TN, i = u | 0, f = u - i; X0[x] = i; X1[x] = (i + 1) % W; FX[x] = f * f * (3 - 2 * f); }
    for (let y = 0, p = 0; y < TN; y++) {
      const v = y * H / TN, j = v | 0, t = v - j, fy = t * t * (3 - 2 * t), a = j * W, b = (j + 1) % H * W;
      for (let x = 0; x < TN; x++, p++) {
        const i0 = X0[x], i1 = X1[x], f = FX[x], s = g[a + i0] + (g[a + i1] - g[a + i0]) * f, q = g[b + i0] + (g[b + i1] - g[b + i0]) * f;
        out[p] += s + (q - s) * fy;
      }
    }
  }
  let lo = 1e9, hi = -1e9;
  for (let i = 0; i < TT; i++) { if (out[i] < lo) lo = out[i]; if (out[i] > hi) hi = out[i]; }
  for (let i = 0; i < TT; i++) out[i] = (out[i] - lo) / (hi - lo);
  return out;
}
// Ячейки Вороного: f — расстояние до центра камешка, e — до края ячейки (по нему идут трещины)
function worley(n, seed) {
  const r = rng(seed), P = Float32Array.from({ length: n * n * 2 }, r), f = new Float32Array(TT), e = new Float32Array(TT), id = new Float32Array(TT);
  for (let y = 0, p = 0; y < TN; y++) for (let x = 0; x < TN; x++, p++) {
    const u = x * n / TN, v = y * n / TN, i = u | 0, j = v | 0; let d1 = 9, d2 = 9, q1 = 0;
    for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) {
      const q = ((j + b + n) % n * n + (i + a + n) % n) * 2, dx = i + a + P[q] - u, dy = j + b + P[q + 1] - v, d = dx * dx + dy * dy;
      if (d < d1) { d2 = d1; d1 = d; q1 = q; } else if (d < d2) d2 = d;
    }
    f[p] = Math.sqrt(d1); e[p] = Math.sqrt(d2) - f[p]; id[p] = P[q1];
  }
  return { f, e, id };
}
// Маска, нарисованная кистью. Рисунок повторяем со сдвигом на плитку, чтобы края стыковались
export function mask(seed, draw) {
  const c = document.createElement('canvas'); c.width = c.height = TN;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.fillRect(0, 0, TN, TN); g.lineCap = g.lineJoin = 'round';
  for (const ox of [-TN, 0, TN]) for (const oy of [-TN, 0, TN]) { g.setTransform(1, 0, 0, 1, ox, oy); g.strokeStyle = g.fillStyle = '#fff'; g.globalAlpha = 1; draw(g, rng(seed)); }
  const d = g.getImageData(0, 0, TN, TN).data, m = new Float32Array(TT);
  for (let i = 0; i < TT; i++) m[i] = d[i * 4] / 255;
  return m;
}
function crack(g, r, x, y, len, a, w) {            // трещина: случайное блуждание с ответвлениями
  const side = []; g.lineWidth = w; g.beginPath(); g.moveTo(x, y);
  for (let i = 0; i < len; i++) {
    a += (r() - 0.5) * 0.9; x += Math.cos(a) * 9; y += Math.sin(a) * 9; g.lineTo(x, y);
    if (w > 0.9 && r() < 0.07) side.push([x, y, len * 0.4 | 0, a + (r() < 0.5 ? -0.9 : 0.9), w * 0.6]);
  }
  g.stroke(); side.forEach(s => crack(g, r, ...s));
}
export function canvasTex(c, srgb) {
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function imgTex(img, srgb) { const c = document.createElement('canvas'); c.width = c.height = TN; c.getContext('2d').putImageData(img, 0, 0); return canvasTex(c, srgb); }

// fn(o, p, x, y) описывает один пиксель: высота h, цвет r g b, шероховатость ro, металл me, краска pa
export function pbrSet(bump, fn) {
  const hgt = new Float32Array(TT), col = new ImageData(TN, TN), nrm = new ImageData(TN, TN), orm = new ImageData(TN, TN);
  const o = { h: 0, r: 0, g: 0, b: 0, ro: 1, me: 0, pa: 1 }, C = col.data, M = orm.data, N = nrm.data;
  for (let y = 0, p = 0, q = 0; y < TN; y++) for (let x = 0; x < TN; x++, p++, q += 4) {
    fn(o, p, x, y); hgt[p] = o.h;
    C[q] = o.r; C[q + 1] = o.g; C[q + 2] = o.b; M[q] = o.pa * 255; M[q + 1] = o.ro * 255; M[q + 2] = o.me * 255; C[q + 3] = M[q + 3] = 255;
  }
  for (let y = 0, q = 0; y < TN; y++) for (let x = 0; x < TN; x++, q += 4) {   // нормаль — наклон высоты
    const dx = (hgt[y * TN + (x - 1 & TM)] - hgt[y * TN + (x + 1 & TM)]) * bump, dy = (hgt[(y + 1 & TM) * TN + x] - hgt[(y - 1 & TM) * TN + x]) * bump, l = 127 / Math.hypot(dx, dy, 1);
    N[q] = 128 + dx * l; N[q + 1] = 128 + dy * l; N[q + 2] = 128 + l; N[q + 3] = 255;
  }
  const ormT = imgTex(orm);
  return { map: imgTex(col, true), normalMap: imgTex(nrm), roughnessMap: ormT, metalnessMap: ormT };
}

// нормали из яркости рисунка: буквы вывесок, люки и листья получают рельеф
export function relief(c, k = 2) {
  const w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data, o = new ImageData(w, h), N = o.data;
  const L = (x, y) => { const q = (clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)) * 4; return (d[q] * 0.3 + d[q + 1] * 0.6 + d[q + 2] * 0.1) / 255 * d[q + 3] / 255; };
  for (let y = 0, q = 0; y < h; y++) for (let x = 0; x < w; x++, q += 4) { const dx = (L(x - 1, y) - L(x + 1, y)) * k, dy = (L(x, y + 1) - L(x, y - 1)) * k, l = 127 / Math.hypot(dx, dy, 1); N[q] = 128 + dx * l; N[q + 1] = 128 + dy * l; N[q + 2] = 128 + l; N[q + 3] = 255; }
  const t = document.createElement('canvas'); t.width = w; t.height = h; t.getContext('2d').putImageData(o, 0, 0); return canvasTex(t);
}
export const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const tileOf = (set, m) => { for (const k in set) set[k].repeat.setScalar(1 / m); return set; };   // m — сколько метров покрывает текстура

export async function makeTextures() {
  await tick('Замешиваю асфальт…', 0.04);
  const A = fbm(4, 4, 8, 1), B = fbm(5, 5, 7, 2), C = fbm(18, 18, 6, 3), G = fbm(160, 160, 3, 4), S = fbm(56, 2, 6, 5), H = fbm(3, 110, 4, 6);
  const W1 = worley(150, 11), W2 = worley(52, 12);
  const cracks = mask(41, (g, r) => { for (let i = 0; i < 4; i++) crack(g, r, r() * TN, r() * TN, 60, r() * TAU, 2); });
  const tars = mask(44, (g, r) => { for (let i = 0; i < 2; i++) crack(g, r, r() * TN, r() * TN, 46, r() * TAU, 9); });
  const pits = mask(42, (g, r) => { for (let i = 0; i < 420; i++) { g.globalAlpha = 0.3 + r() * 0.7; g.beginPath(); g.arc(r() * TN, r() * TN, 0.8 + r() * r() * 4.5, 0, TAU); g.fill(); } });
  // асфальт: камешки щебня в битуме, трещины и залитые гудроном швы. Плитка 3 м
  TEX.asphalt = pbrSet(4.2, (o, p) => {
    const id = W1.id[p], st = 1 - sstep(0.22, 0.5, W1.f[p]), big = W2.id[p] > 0.55 ? 1 - sstep(0.14, 0.26, W2.f[p]) : 0, cr = cracks[p], tar = sstep(0.3, 0.6, tars[p]);
    const v = (0.6 + 0.42 * (id - 0.45) * st + 0.3 * (G[p] - 0.5) + 0.26 * (C[p] - 0.5) + 0.2 * (A[p] - 0.5) + big * 0.5 * (W2.id[p] - 0.72)) * (1 - 0.7 * cr);
    o.r = lerp(122 * v, 30, tar); o.g = lerp(120 * v, 30, tar); o.b = lerp(117 * v, 32, tar);
    o.h = lerp(0.42 + 0.2 * st * (0.4 + id * 0.6) + 0.12 * big + 0.05 * G[p] - cr * 0.3, 0.6 + 0.03 * C[p], tar); o.ro = lerp(0.94 - 0.14 * st * id, 0.42, tar); o.me = 0; o.pa = 1;
  });
  await tick('Кладу тротуарную плитку…', 0.09);
  const rs = rng(31), slab = Array.from({ length: 16 }, () => ({ v: 0.84 + rs() * 0.26, a: (rs() - 0.5) * 0.05, b: (rs() - 0.5) * 0.05, w: rs() }));
  const gum = mask(46, (g, r) => { for (let i = 0; i < 16; i++) { g.globalAlpha = 0.5 + r() * 0.5; g.beginPath(); g.ellipse(r() * TN, r() * TN, 4 + r() * 6, 3 + r() * 5, r() * 3, 0, TAU); g.fill(); } });
  // бетонные плиты 50×50 см, плитка 2 м
  TEX.paver = pbrSet(5, (o, p, x, y) => {
    const k = slab[(x >> 8) + (y >> 8) * 4], u = x & 255, v = y & 255, e = Math.min(u, 255 - u, v, 255 - v) + (C[p] - 0.5) * 5, seam = 1 - sstep(1, 4, e), bev = 1 - sstep(3, 9, e);
    const st = sstep(0.55, 0.72, B[p]), moss = seam * sstep(0.45, 0.6, A[p]), q = k.v * (0.86 + 0.3 * (C[p] - 0.5) + 0.34 * (G[p] - 0.5) + 0.2 * (A[p] - 0.5)) * (1 - 0.18 * st) * (1 - 0.62 * seam) * (1 - 0.45 * gum[p]) * (1 - 0.4 * cracks[p] * k.w);
    o.r = lerp(164 * q, 62, moss * 0.6); o.g = lerp(160 * q, 70, moss * 0.6); o.b = lerp(152 * q, 40, moss * 0.6);
    o.h = 0.5 + k.a * (u / 128 - 1) + k.b * (v / 128 - 1) + 0.05 * C[p] + 0.06 * G[p] - seam * 0.28 - bev * 0.05 - pits[p] * 0.05; o.ro = 0.86 - 0.08 * st + 0.1 * (G[p] - 0.5); o.me = 0; o.pa = 1;
  });
  TEX.granite = pbrSet(2.2, (o, p) => {
    const t = W2.id[p] * 0.45 + W1.id[p] * 0.55, v = 0.86 + 0.24 * (G[p] - 0.5) + 0.2 * (A[p] - 0.5) - 0.1 * pits[p];
    const c = t < 0.26 ? [64, 62, 64] : t < 0.6 ? [150, 147, 143] : [178, 166, 156]; o.r = c[0] * v; o.g = c[1] * v; o.b = c[2] * v; o.h = 0.5 + 0.06 * G[p] + 0.05 * C[p] - pits[p] * 0.1; o.ro = 0.62 + 0.2 * (C[p] - 0.5) + (t < 0.26 ? -0.12 : 0); o.me = 0; o.pa = 1;
  });
  await tick('Штукатурю стены, кладу кирпич…', 0.15);
  TEX.stucco = pbrSet(4, (o, p) => {                          // цвет стены задаёт сам дом
    const cr = cracks[p] * sstep(0.45, 0.6, B[p]), patch = sstep(0.6, 0.62, A[p] * 0.7 + B[p] * 0.3), leak = sstep(0.52, 0.78, S[p]) * sstep(0.4, 0.62, B[p]), v = (0.94 + 0.13 * (C[p] - 0.5) + 0.12 * (G[p] - 0.5) + 0.16 * (A[p] - 0.5) - 0.06 * patch) * (1 - 0.2 * leak) * (1 - 0.4 * cr);
    o.r = 226 * v; o.g = 224 * v; o.b = 219 * v * (1 - leak * 0.06); o.h = 0.5 + 0.09 * G[p] + 0.1 * C[p] + 0.03 * patch - cr * 0.2 - pits[p] * 0.04; o.ro = 0.93 + 0.1 * (G[p] - 0.5); o.me = 0; o.pa = 1;
  });
  const rb = rng(33), BR = Array.from({ length: 28 * 8 }, () => [rb(), rb(), rb()]);
  TEX.brick = pbrSet(5, (o, p, x, y) => {                     // 8 кирпичей на 28 рядов: плитка 2,08 м
    const fy = y * 28 / TN, row = fy | 0, u = (x / 128 + (row & 1) * 0.5) % 8, i = u | 0, k = BR[row * 8 + i], ex = Math.min(u - i, 1 - u + i) * 128, ey = Math.min(fy - row, 1 - fy + row) * TN / 28;
    const e = Math.min(ex, ey) + (C[p] - 0.5) * 3.4, on = sstep(1.7, 3.4, e), v = 0.72 + 0.5 * k[0] * 0.8 + 0.3 * (C[p] - 0.5) + 0.3 * (G[p] - 0.5), burnt = k[1] > 0.86 ? 0.55 : 1, salt = sstep(0.62, 0.8, B[p]) * 0.35;
    o.r = lerp(158 * (0.86 + 0.2 * (G[p] - 0.5)), lerp(150 * v * burnt, 186, salt), on); o.g = lerp(150 * 0.9, lerp((72 + 18 * k[2]) * v * burnt, 172, salt), on); o.b = lerp(138 * 0.9, lerp((54 + 16 * k[2]) * v * burnt, 160, salt), on);
    o.h = lerp(0.34 + 0.08 * G[p], 0.58 + 0.06 * k[1] + 0.07 * C[p] + 0.05 * G[p] - pits[p] * 0.08, on); o.ro = 0.9 + 0.1 * (G[p] - 0.5); o.me = 0; o.pa = 1;
  });
  TEX.panel = pbrSet(4, (o, p) => {                           // бетон с втопленной каменной крошкой
    const st = 1 - sstep(0.2, 0.44, W1.f[p]), id = W1.id[p], leak = sstep(0.5, 0.75, S[p]) * sstep(0.38, 0.6, B[p]), v = (0.84 + 0.34 * (id - 0.5) * st + 0.16 * (C[p] - 0.5) + 0.22 * (A[p] - 0.5)) * (1 - 0.3 * leak) * (1 - 0.35 * cracks[p]);
    o.r = 206 * v; o.g = 203 * v; o.b = 196 * v; o.h = 0.45 + 0.16 * st * (0.5 + id * 0.5) + 0.05 * G[p] - cracks[p] * 0.15; o.ro = 0.92; o.me = 0; o.pa = 1;
  });
  await tick('Крашу и ржавлю железо…', 0.21);
  const scr = mask(51, (g, r) => { for (let i = 0; i < 90; i++) { g.globalAlpha = 0.2 + r() * 0.8; g.lineWidth = 0.6 + r() * 1.4; const a = r() * TAU, l = 20 + r() * r() * 260, x = r() * TN, y = r() * TN; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); } });
  const rust = (o, p, k) => { const t = C[p] * 0.7 + G[p] * 0.4, v = 0.87 + 0.75 * (G[p] - 0.5) + 0.5 * (B[p] - 0.5); o.r = lerp(74, 158, t) * v; o.g = lerp(40, 88, t) * v; o.b = lerp(28, 44, t) * v; o.ro = 0.92; o.me = 0.12; o.h = k + 0.1 * G[p] + 0.08 * C[p]; o.pa = 0; };
  TEX.metal = pbrSet(3, (o, p) => {                           // крашеное железо: редкие сколы, вокруг них ржавый ореол
    const d = A[p] * 0.45 + C[p] * 0.55 - 0.27, on = sstep(0, 0.012, d), halo = 1 - sstep(0.012, 0.06, d); rust(o, p, 0.4);
    const v = 0.95 + 0.16 * (B[p] - 0.5) + 0.08 * (G[p] - 0.5), h = halo * 0.5, s = scr[p] * on * 0.7;
    o.r = lerp(o.r, lerp(222, 150, h) * v, on); o.g = lerp(o.g, lerp(222, 104, h) * v, on); o.b = lerp(o.b, lerp(222, 70, h) * v, on);
    o.ro = lerp(0.92, 0.44 + 0.3 * (C[p] - 0.5) + 0.3 * h, on) - s * 0.1; o.me = lerp(0.12, s * 0.8, on); o.h = lerp(o.h, 0.56 + 0.02 * G[p], on) - s * 0.03; o.pa = on * (1 - h) * (1 - s);
  });
  TEX.corr = pbrSet(5, (o, p, x) => {                         // крашеный гофрированный лист: контейнеры, ангары, склады. Плитка 1,2 м, шесть волн
    const u = (x * 6 / TN) % 1, w = sstep(0.06, 0.2, u) * (1 - sstep(0.5, 0.64, u)), d = A[p] * 0.45 + C[p] * 0.55 - 0.25, on = sstep(0, 0.012, d), halo = 1 - sstep(0.012, 0.05, d), run = sstep(0.62, 0.85, S[p]) * 0.3; rust(o, p, 0.1);
    const v = (0.92 + 0.16 * (B[p] - 0.5) + 0.08 * (G[p] - 0.5)) * (0.84 + 0.16 * w) * (1 - run); o.r = lerp(o.r, 224 * v, on); o.g = lerp(o.g, 222 * v * (1 - halo * 0.3), on); o.b = lerp(o.b, 218 * v * (1 - halo * 0.45), on); o.ro = lerp(0.92, 0.5 + 0.24 * (C[p] - 0.5) + 0.2 * run, on); o.me = 0; o.h = o.h * 0.1 + w * 6; o.pa = on * (1 - halo * 0.5);
  });
  TEX.iron = pbrSet(4, (o, p) => { rust(o, p, 0.4); const s = sstep(0.42, 0.6, A[p]); o.r = lerp(o.r, 62, s * 0.85); o.g = lerp(o.g, 60, s * 0.85); o.b = lerp(o.b, 60, s * 0.85); o.ro -= s * 0.3; o.me += s * 0.5; o.h -= pits[p] * 0.12; o.pa = 1; });
  TEX.steel = pbrSet(2, (o, p) => { const s = scr[p], v = 0.82 + 0.22 * (A[p] - 0.5) + 0.1 * (H[p] - 0.5) + s * 0.25; o.r = 172 * v; o.g = 174 * v; o.b = 178 * v; o.ro = 0.36 + 0.36 * (B[p] - 0.5) + 0.12 * (G[p] - 0.5) + 0.06 * H[p]; o.me = 1; o.h = 0.5 - s * 0.05 + 0.02 * H[p]; o.pa = 1; });
  TEX.plastic = pbrSet(1.6, (o, p) => { const s = scr[p], dirt = sstep(0.55, 0.75, B[p]) * 0.3, v = (0.95 + 0.08 * (A[p] - 0.5)) * (1 - dirt); o.r = 232 * v; o.g = 230 * v; o.b = 226 * v; o.ro = 0.48 + 0.16 * (C[p] - 0.5) + s * 0.2 + dirt * 0.5; o.me = 0; o.h = 0.5 + 0.03 * G[p] - s * 0.06; o.pa = 1; });
  await tick('Выращиваю кору и траву…', 0.27);
  const FB = fbm(2, 70, 5, 8), BK = fbm(22, 4, 6, 71), BL = fbm(200, 44, 3, 72);
  TEX.wood = pbrSet(4, (o, p, x, y) => {
    const i = y >> 8, ym = y & 255, w = (y + (A[p] - 0.5) * 70) & TM, f = FB[w * TN + (x + i * 271 & TM)], gap = ym < 5 || ym > 250 ? 1 : 0, old = sstep(0.4, 0.7, B[p]), v = (0.62 + 0.7 * f + 0.2 * (G[p] - 0.5)) * (0.86 + 0.09 * (i * 7 % 4)) * (1 - 0.8 * gap);
    o.r = lerp(150, 122, old) * v; o.g = lerp(106, 104, old) * v; o.b = lerp(68, 86, old) * v; o.ro = 0.78 - 0.14 * f; o.me = 0; o.pa = 1; o.h = 0.5 + 0.12 * f - gap * 0.4;
  });
  TEX.bark = pbrSet(9, (o, p) => { const k = 1 - Math.abs(BK[p] * 2 - 1), rg = sstep(0.35, 0.95, k), v = 0.5 + 0.55 * (1 - rg) + 0.4 * (G[p] - 0.5) + 0.3 * (C[p] - 0.5), ms = sstep(0.55, 0.7, B[p]) * 0.5; o.r = lerp(122, 92, ms) * v; o.g = lerp(108, 100, ms) * v; o.b = lerp(92, 60, ms) * v; o.h = 0.6 - 0.34 * rg + 0.08 * C[p]; o.ro = 0.95; o.me = 0; o.pa = 1; });
  const fallen = mask(73, (g, r) => { for (let i = 0; i < 90; i++) { g.globalAlpha = 0.4 + r() * 0.6; g.beginPath(); g.ellipse(r() * TN, r() * TN, 9 + r() * 8, 4 + r() * 5, r() * 3, 0, TAU); g.fill(); } });
  TEX.grass = pbrSet(7, (o, p) => { const b = BL[p], v = 0.5 + 0.8 * (b - 0.3) + 0.4 * (C[p] - 0.5), dry = sstep(0.45, 0.7, A[p]), f = fallen[p]; o.r = lerp(lerp(74, 124, dry) * v, 168 * (0.6 + 0.5 * G[p]), f); o.g = lerp(lerp(92, 112, dry) * v, 112 * (0.6 + 0.5 * G[p]), f); o.b = lerp(lerp(40, 58, dry) * v, 38, f); o.h = 0.4 + 0.3 * b + 0.12 * C[p] + f * 0.16; o.ro = 0.95; o.me = 0; o.pa = 1; });
  // общий шум для шейдеров: крупные пятна, зерно и микрорельеф вблизи
  const ns = new ImageData(TN, TN), D = ns.data;
  for (let y = 0, p = 0; y < TN; y++) for (let x = 0; x < TN; x++, p++) { D[p * 4] = A[p] * 255; D[p * 4 + 1] = (C[p] * 0.4 + G[p] * 0.6) * 255; D[p * 4 + 2] = 128 + (G[p] - G[y * TN + (x + 1 & TM)] + (C[p] - C[y * TN + (x + 3 & TM)]) * 0.6) * 400; D[p * 4 + 3] = 255; }
  TEX.noise = imgTex(ns); TEX.fields = { A, B, C, G, H, scr };
  tileOf(TEX.asphalt, 3); tileOf(TEX.paver, 2); tileOf(TEX.granite, 1.6); tileOf(TEX.stucco, 3); tileOf(TEX.brick, 2.08); tileOf(TEX.panel, 3.2); tileOf(TEX.grass, 2.4); tileOf(TEX.corr, 1.2);
  await tick('Развешиваю вывески…', 0.33); makeAtlases();
}

// ---------------- атласы: вывески, плакаты, люки, листва ----------------
export const SIGN = { shop: [], blade: [], poster: [] }, DECAL = {}, BOARD = {};
const FONT = 'Bahnschrift,"DIN Alternate","Arial Narrow",Arial,sans-serif';
function makeAtlases() {
  const SZ = 2048, c = canvas(SZ), g = c.getContext('2d'), r = rng(91);
  g.fillStyle = '#08090b'; g.fillRect(0, 0, SZ, SZ);
  const cell = (list, x, y, w, h, draw) => { list.push([x / SZ, 1 - (y + h) / SZ, w / SZ, h / SZ]); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); draw(w, h); g.restore(); };
  const text = (s, x, y, px, col, font = 700, max) => { g.font = `${font} ${px}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = col; g.fillText(s, x, y, max); };
  const shops = [['КОФЕ', '#e9d9b8', '#3a2417'], ['АПТЕКА', '#ffffff', '#0d7a4a'], ['ПРОДУКТЫ 24', '#fff4d8', '#b3261e'], ['ШИНОМОНТАЖ', '#ffd23f', '#1b1d22'], ['ЦВЕТЫ', '#ffe3ee', '#7a2350'], ['БАР «ПОЛНОЧЬ»', '#ff9f43', '#16121c'], ['КНИГИ', '#f4ecd8', '#23425c'], ['ПЕКАРНЯ', '#5a3216', '#f0dcb4'], ['РАМЕН', '#ffffff', '#c3331f'], ['БАРБЕРШОП', '#f2f2f2', '#22262b'], ['ОПТИКА', '#0f3a5c', '#dfeaf2'], ['ТКАНИ', '#ffffff', '#5b4b8a'], ['ХОЗТОВАРЫ', '#fdf1c7', '#31593b'], ['ПИЦЦА', '#fff3df', '#c4491d'], ['МЕБЕЛЬ', '#2a2622', '#e4d5bd'], ['ЧАСЫ', '#e8c77a', '#141414'], ['АВТОЗВУК', '#58d0ff', '#101820'], ['ДЕТСКИЙ МИР', '#ffffff', '#e08a1e'], ['ЛОМБАРД', '#ffe27a', '#6a1420'], ['ФОТО', '#ffffff', '#33373d'], ['СУШИ', '#ffffff', '#1f1f23'], ['ОБУВЬ', '#f6efe4', '#6b3f2a'], ['МАСТЕРСКАЯ', '#f2a541', '#23282c'], ['ГАСТРОНОМ', '#ffffff', '#264e86']];
  shops.forEach(([s, fg, bg], i) => cell(SIGN.shop, i % 4 * 512, (i >> 2) * 128, 512, 128, (w, h) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = fg; g.globalAlpha = 0.35; g.lineWidth = 3; g.strokeRect(9, 9, w - 18, h - 18); g.globalAlpha = 1; text(s, w / 2, h / 2 + 4, s.length > 10 ? 66 : 82, fg, 700, w - 44); }));
  [['ГОСТИНИЦА', '#ff5a4a'], ['КИНО', '#ffd23f'], ['24 ЧАСА', '#4ce0a0'], ['БИЛЬЯРД', '#59b6ff'], ['КАРАОКЕ', '#ff6ad5'], ['ТЕАТР', '#ffb066'], ['АПТЕКА', '#58ff9a'], ['ТАТУ', '#c58bff']].forEach(([s, col], i) => cell(SIGN.blade, i * 256, 768, 256, 768, (w, h) => { g.fillStyle = '#101216'; g.fillRect(0, 0, w, h); g.strokeStyle = col; g.lineWidth = 9; g.shadowColor = col; g.shadowBlur = 24; g.strokeRect(22, 22, w - 44, h - 44); const n = s.length, st = (h - 90) / n; [...s].forEach((q, k) => text(q, w / 2, 48 + st * (k + 0.5), Math.min(150, st * 1.02), col)); }));
  const ad = (draw) => (w, h) => { draw(w, h); g.fillStyle = 'rgba(255,255,255,.05)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(w * 0.5, 0); g.lineTo(w * 0.2, h); g.lineTo(0, h); g.fill(); };
  cell(SIGN.poster, 0, 1536, 1024, 512, ad((w, h) => { const q = g.createLinearGradient(0, 0, w, h); q.addColorStop(0, '#1a1030'); q.addColorStop(0.6, '#b0392a'); q.addColorStop(1, '#ffb04a'); g.fillStyle = q; g.fillRect(0, 0, w, h); g.fillStyle = '#0b0a12'; g.beginPath(); g.moveTo(0, h); g.lineTo(0, 400); g.bezierCurveTo(300, 330, 500, 470, w, 300); g.lineTo(w, h); g.fill(); g.strokeStyle = '#ffe2a8'; g.lineWidth = 5; for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(780, 640, 260 + i * 26, 3.5, 5.4); g.stroke(); } text('НОЧЬ ДРИФТА', 400, 170, 128, '#ffffff'); text('ГОРОДСКОЕ КОЛЬЦО · КАЖДУЮ СУББОТУ', 400, 270, 38, '#ffe2a8', 400); }));
  cell(SIGN.poster, 1024, 1536, 512, 512, ad((w, h) => { g.fillStyle = '#dfe6ea'; g.fillRect(0, 0, w, h); g.fillStyle = '#121417'; g.beginPath(); g.arc(256, 300, 150, 0, TAU); g.fill(); g.fillStyle = '#c9d0d4'; g.beginPath(); g.arc(256, 300, 92, 0, TAU); g.fill(); g.fillStyle = '#121417'; for (let i = 0; i < 5; i++) { g.save(); g.translate(256, 300); g.rotate(i * TAU / 5); g.fillRect(-13, -92, 26, 80); g.restore(); } text('ШИНЫ «ГОРИЗОНТ»', 256, 74, 56, '#c3331f', 700, 470); text('держат, пока не отпустишь', 256, 484, 30, '#33373d', 400); }));
  cell(SIGN.poster, 1536, 1536, 512, 512, ad((w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#0f3d57'); q.addColorStop(1, '#e8a25b'); g.fillStyle = q; g.fillRect(0, 0, w, h); g.fillStyle = '#ffe9c4'; g.beginPath(); g.arc(256, 330, 96, 0, TAU); g.fill(); g.fillStyle = '#0c2230'; for (let i = 0; i < 9; i++) g.fillRect(i * 60, 380 - (i * 37 % 90), 56, 200); text('ПОСЛЕДНИЙ', 256, 90, 76, '#ffffff'); text('ПОВОРОТ', 256, 164, 76, '#ffffff'); text('в кино с 28 декабря', 256, 482, 30, '#ffe9c4', 400); }));
  TEX.signs = canvasTex(c, true); TEX.signsN = relief(c, 1.4); for (const t of [TEX.signs, TEX.signsN]) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; }

  // указатели районов, ворота трассы и надписи на постройках: отдельный лист, потому что буквы крупные
  const bc = canvas(2048, 1024), bg = bc.getContext('2d'); bg.fillStyle = '#0b0c0e'; bg.fillRect(0, 0, 2048, 1024);
  const put = (name, x, y, w, h, draw) => { BOARD[name] = [x / 2048, 1 - (y + h) / 1024, w / 2048, h / 1024]; bg.save(); bg.beginPath(); bg.rect(x, y, w, h); bg.clip(); bg.translate(x, y); draw(w, h); bg.restore(); }, say = (s, x, y, px, col, max, w = 700) => { bg.font = `${w} ${px}px ${FONT}`; bg.textAlign = 'center'; bg.textBaseline = 'middle'; bg.fillStyle = col; bg.fillText(s, x, y, max); };
  const arrow = (x, y, a, s) => { bg.save(); bg.translate(x, y); bg.rotate(a); bg.fillStyle = '#fff'; bg.beginPath(); bg.moveTo(0, -s); bg.lineTo(s * 0.72, -s * 0.12); bg.lineTo(s * 0.24, -s * 0.12); bg.lineTo(s * 0.24, s); bg.lineTo(-s * 0.24, s); bg.lineTo(-s * 0.24, -s * 0.12); bg.lineTo(-s * 0.72, -s * 0.12); bg.fill(); bg.restore(); };
  [['port', 'ПОРТ', 0], ['air', 'АЭРОДРОМ', 0], ['sea', 'НАБЕРЕЖНАЯ', 0], ['track', 'АВТОДРОМ', 0], ['wood', 'СЕРПАНТИН', 0], ['neon', 'ВЫСОТКИ', 0], ['old', 'СТАРЫЙ ГОРОД', 0], ['tun', 'ТОННЕЛЬ 110 м', null]].forEach(([k, s, a], i) => put(k, i % 4 * 512, (i >> 2) * 160, 512, 160, (w, h) => { bg.fillStyle = '#0c3f86'; bg.fillRect(0, 0, w, h); bg.strokeStyle = '#fff'; bg.lineWidth = 6; bg.strokeRect(10, 10, w - 20, h - 20); if (a !== null) arrow(70, h / 2, a, 46); say(s, a === null ? w / 2 : w / 2 + 48, h / 2 + 5, 70, '#fff', a === null ? w - 60 : w - 160); }));
  put('start', 0, 320, 1536, 192, (w, h) => { const q = bg.createLinearGradient(0, 0, w, 0); q.addColorStop(0, '#c3331f'); q.addColorStop(1, '#f5a742'); bg.fillStyle = q; bg.fillRect(0, 0, w, h); for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) for (const s of [0, w - 192]) { bg.fillStyle = (i + j) & 1 ? '#111' : '#f4f4f4'; bg.fillRect(s + i * 32, j * 32, 32, 32); } say('DRIFT PARK', w / 2, h / 2 + 8, 150, '#fff', w - 440); });
  put('pier', 1536, 320, 512, 192, (w, h) => { bg.fillStyle = '#14101f'; bg.fillRect(0, 0, w, h); say('ПИРС', w / 2, h / 2 + 8, 150, '#ffd9a0', w - 40); }); put('store', 0, 512, 1024, 160, (w, h) => { bg.fillStyle = '#1d2a35'; bg.fillRect(0, 0, w, h); say('ГРУЗОВОЙ ТЕРМИНАЛ', w / 2, h / 2 + 6, 104, '#f5a742', w - 60); }); put('hangar', 1024, 512, 1024, 160, (w, h) => { bg.fillStyle = '#e8e4da'; bg.fillRect(0, 0, w, h); say('АЭРОКЛУБ «ВЕТЕР»', w / 2, h / 2 + 6, 108, '#1b3a5c', w - 60); });
  for (let i = 0; i < 4; i++) put('n' + (i + 1), i * 192, 672, 192, 192, (w, h) => { bg.fillStyle = '#e8e4da'; bg.fillRect(0, 0, w, h); say(String(i + 1), w / 2, h / 2 + 12, 170, '#1b3a5c'); });
  put('city', 768, 672, 1280, 192, (w, h) => { bg.fillStyle = '#0a0612'; bg.fillRect(0, 0, w, h); bg.shadowColor = '#ff2f9e'; bg.shadowBlur = 40; say('НОЧНОЙ КВАРТАЛ', w / 2, h / 2 + 8, 140, '#ffd3ec', w - 60); });
  TEX.boards = canvasTex(bc, true); TEX.boards.wrapS = TEX.boards.wrapT = THREE.ClampToEdgeWrapping;

  // мелочь на земле: люки, решётки, листья, масло
  const d = canvas(1024), q = d.getContext('2d'); let n = 0;
  const dec = (name, draw) => { const x = n % 4 * 256, y = (n >> 2) * 256; n++; DECAL[name] = [(x + 1) / 1024, 1 - (y + 255) / 1024, 254 / 1024, 254 / 1024]; q.save(); q.beginPath(); q.rect(x, y, 256, 256); q.clip(); q.translate(x, y); draw(); q.restore(); };
  const leaf = (x, y, s, a, col) => { q.save(); q.translate(x, y); q.rotate(a); q.fillStyle = col; q.beginPath(); q.moveTo(0, -s); q.bezierCurveTo(s * 0.8, -s * 0.5, s * 0.6, s * 0.5, 0, s); q.bezierCurveTo(-s * 0.6, s * 0.5, -s * 0.8, -s * 0.5, 0, -s); q.fill(); q.strokeStyle = 'rgba(60,34,12,.6)'; q.lineWidth = 1; q.beginPath(); q.moveTo(0, -s); q.lineTo(0, s * 1.3); q.stroke(); q.restore(); };
  const autumn = () => `hsl(${20 + r() * 34},${48 + r() * 34}%,${26 + r() * 26}%)`;
  dec('manhole', () => { q.fillStyle = '#26272a'; q.beginPath(); q.arc(128, 128, 122, 0, TAU); q.fill(); q.fillStyle = '#5a5a5c'; q.beginPath(); q.arc(128, 128, 110, 0, TAU); q.fill(); q.fillStyle = '#37383b'; for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) if (Math.hypot(i, j) < 8.2 && (i + j) & 1) q.fillRect(122 + i * 12, 122 + j * 12, 11, 11); q.fillStyle = '#1a1a1c'; q.fillRect(118, 34, 20, 10); q.fillRect(118, 212, 20, 10); });
  dec('drain', () => { q.fillStyle = '#4b4c4f'; q.fillRect(14, 56, 228, 144); q.fillStyle = '#0a0a0b'; for (let i = 0; i < 9; i++) q.fillRect(28 + i * 23, 70, 13, 116); });
  dec('pit', () => { q.fillStyle = '#3d3a37'; q.fillRect(6, 6, 244, 244); q.fillStyle = '#17120d'; for (let i = 0; i < 10; i++) { q.fillRect(18 + i * 22.4, 18, 12, 98); q.fillRect(18 + i * 22.4, 140, 12, 98); } q.beginPath(); q.arc(128, 128, 48, 0, TAU); q.fill(); });
  dec('leaves', () => { for (let i = 0; i < 46; i++) { const a = r() * TAU, l = Math.sqrt(r()) * 112; leaf(128 + Math.cos(a) * l, 128 + Math.sin(a) * l, 5 + r() * 6, r() * TAU, autumn()); } });
  dec('oil', () => { for (let i = 0; i < 40; i++) { const a = r() * TAU, l = r() * 54, x = 128 + Math.cos(a) * l, y = 128 + Math.sin(a) * l, s = 18 + r() * 38, z = q.createRadialGradient(x, y, 0, x, y, s); z.addColorStop(0, 'rgba(10,9,8,.2)'); z.addColorStop(1, 'rgba(10,9,8,0)'); q.fillStyle = z; q.fillRect(0, 0, 256, 256); } });
  dec('patch', () => { q.fillStyle = 'rgba(38,38,40,.92)'; q.fillRect(10, 26, 236, 204); for (let i = 0; i < 5200; i++) { const v = 34 + r() * 62 | 0; q.fillStyle = `rgba(${v},${v},${v},.5)`; q.fillRect(10 + r() * 235, 26 + r() * 203, 2, 2); } q.strokeStyle = 'rgba(16,16,18,.95)'; q.lineWidth = 7; q.strokeRect(12, 28, 232, 200); });
  TEX.decals = canvasTex(d, true); TEX.decalsN = relief(d, 2.5); for (const t of [TEX.decals, TEX.decalsN]) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;

  // ветки с листьями: 4 варианта на одной текстуре, фон прозрачный (цвет под прозрачностью тоже листовой — без тёмной каймы)
  const f = canvas(2048, 1024), e = f.getContext('2d');
  for (let k = 0; k < 4; k++) {
    e.save(); e.translate(k % 2 * 512, (k >> 1) * 512); e.beginPath(); e.rect(4, 4, 504, 504); e.clip();
    const twig = (x, y, a, l, w) => { const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l; e.strokeStyle = '#4a3a2a'; e.lineWidth = w; e.beginPath(); e.moveTo(x, y); e.lineTo(X, Y); e.stroke(); if (w > 1.4) for (let i = 0; i < 3; i++) { const t = 0.35 + r() * 0.6; twig(x + (X - x) * t, y + (Y - y) * t, a + (r() - 0.5) * 2, l * 0.6, w * 0.6); } for (let i = 0; i < 9; i++) { const t = r(), v = 118 + r() * 110, s = 13 + r() * 11; e.save(); e.translate(x + (X - x) * t + (r() - 0.5) * 34, y + (Y - y) * t + (r() - 0.5) * 34); e.rotate(r() * TAU); e.fillStyle = `rgb(${v},${v * (0.96 + r() * 0.08)},${v * 0.72})`; e.beginPath(); e.moveTo(0, -s); e.bezierCurveTo(s * 0.8, -s * 0.4, s * 0.55, s * 0.5, 0, s); e.bezierCurveTo(-s * 0.55, s * 0.5, -s * 0.8, -s * 0.4, 0, -s); e.fill(); e.strokeStyle = 'rgba(70,60,30,.45)'; e.lineWidth = 1.2; e.beginPath(); e.moveTo(0, -s); e.lineTo(0, s); e.stroke(); e.restore(); } };
    for (let i = 0; i < 4; i++) twig(256, 470, -Math.PI / 2 + (i - 1.5) * 0.5, 250, 5);
    e.restore();
  }
  // правая половина — еловые лапы: тёмная ветка, от неё под углом побеги, на побегах густая хвоя; кончики светлее
  for (let k = 0; k < 4; k++) {
    e.save(); e.translate(1024 + k % 2 * 512, (k >> 1) * 512); e.beginPath(); e.rect(4, 4, 504, 504); e.clip();
    const shoot = (x, y, a, l, w) => { const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l + l * 0.06; e.strokeStyle = '#3a2c1e'; e.lineWidth = w; e.beginPath(); e.moveTo(x, y); e.lineTo(X, Y); e.stroke(); for (let i = 0, n = l * 1.15 | 0; i < n; i++) { const q = i / n, s = i & 1 ? 1 : -1, b = a + s * (0.55 + r() * 0.45), m = (13 + r() * 9) * (1 - q * 0.45), g = 62 + r() * 46 + q * 44; e.strokeStyle = `rgb(${g * 0.62 | 0},${g | 0},${g * 0.55 | 0})`; e.lineWidth = 1.7 + r(); const px = x + (X - x) * q, py = y + (Y - y) * q; e.beginPath(); e.moveTo(px, py); e.lineTo(px + Math.cos(b) * m, py + Math.sin(b) * m); e.stroke(); } };
    const A0 = -Math.PI / 2; shoot(256, 500, A0, 470, 7); for (let i = 0; i < 15; i++) { const q = i / 15, y = 470 - q * 420, l = (205 + r() * 40) * (1 - q * 0.82) + 20; for (const s of [-1, 1]) shoot(256, y, A0 + s * (1.05 + r() * 0.16), l, 3.4); }
    e.restore();
  }
  const im = e.getImageData(0, 0, 2048, 1024), px = im.data; for (let i = 0; i < px.length; i += 4) if (px[i + 3] < 8) { const fir = (i >> 2) % 2048 > 1023; px[i] = fir ? 48 : 150; px[i + 1] = fir ? 78 : 146; px[i + 2] = fir ? 42 : 106; px[i + 3] = 1; } e.putImageData(im, 0, 0);
  TEX.leaves = canvasTex(f, true); TEX.leavesN = relief(f, 1.5);
}
