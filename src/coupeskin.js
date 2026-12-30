// coupeskin.js — краска купе: стыки панелей, датчики парковки, пыль внизу и редкие царапины.
// Развёртка — четыре вида кузова: сбоку, сверху, спереди и сзади. Треугольник берёт тот вид, с которого его видно прямее,
// а каждая линия проведена по самому кузову и рисуется во всех видах сразу, поэтому на границах видов она не рвётся
import { lerp, rng, TAU } from './util.js';
import { canvas, canvasTex, relief } from './textures.js';
import { smooth } from './bodykit.js';
import { S, hit, FRONT, REAR, WY, RA } from './coupe.js';

const W = 4096, H = 1624, MM = 0.00142;                       // точка рисунка — 1,42 мм кузова
const VIEWS = [{ x: 4, y: 4, u: -2.44, v: 0.13, f: (x, y, z) => [z, y], n: [1, 0, 0] }, { x: 4, y: 914, u: -2.44, v: 0, f: (x, y, z) => [z, x], n: [0, 1, 0] }, { x: 3356, y: 4, u: 0, v: 0.13, f: (x, y) => [x, y], n: [0, 0, 1] }, { x: 3356, y: 660, u: 0, v: 0.13, f: (x, y) => [x, y], n: [0, 0, -1] }];
const px = (c, p) => { const V = VIEWS[c], [a, b] = V.f(...p); return [V.x + (a - V.u) / MM, V.y + (b - V.v) / MM]; };
export const chart = ([a, b, c]) => { const x = Math.abs(a), y = Math.abs(b), z = Math.abs(c); return x >= y && x >= z ? 0 : y >= z ? 1 : c > 0 ? 2 : 3; };
export const chartUV = (c, x, y, z) => { const [a, b] = px(c, [x, y, z]); return [a / W, 1 - b / H]; };
export const CLEAN = [3700 / W, 1 - 1500 / H];                // место без рисунка — для мелких деталей в цвет кузова

// линия по точкам вида → точки на кузове с нормалями
const trace = (view, pts, closed) => smooth(pts, closed, 0.015).map(p => { const q = hit[view](...p); return q && { p: q, n: S.normal(...q) }; }).filter(Boolean);
export function coupeSkin() {
  const hc = canvas(W, H), h = hc.getContext('2d', { willReadFrequently: true }), cc = canvas(W / 2, H / 2), g = cc.getContext('2d'), oc = canvas(W / 2, H / 2), m = oc.getContext('2d'), r = rng(5150);
  g.scale(0.5, 0.5); m.scale(0.5, 0.5); h.fillStyle = '#808080'; h.fillRect(0, 0, W, H); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); m.fillStyle = 'rgb(255,88,96)'; m.fillRect(0, 0, W, H);      // карта цвета чёрная там, где краска; в ORM: r — краска, g — шероховатость, b — металл
  for (const c of [h, g, m]) c.lineCap = c.lineJoin = 'round';
  const stroke = (l, closed, ...pens) => { const q = closed ? [...l, l[0]] : l; VIEWS.forEach((V, k) => { for (const [c, w, col] of pens) { c.beginPath(); let on = false; for (const { p, n } of q) { if (n[0] * V.n[0] + n[1] * V.n[1] + n[2] * V.n[2] < 0.3) { on = false; continue; } const a = px(k, p); if (on) c.lineTo(...a); else c.moveTo(...a); on = true; } c.lineWidth = w; c.strokeStyle = col; c.stroke(); } }); };
  const gap = (view, pts, closed, w = 3.4) => stroke(trace(view, pts, closed), closed, [h, w + 4, '#6e6e6e'], [h, w, '#1c1c1c'], ...[[2.6, 0.3], [1, 0.6], [-0.4, 0.95]].flatMap(([d, a]) => [[g, w + d, `rgba(5,5,6,${a})`], [m, w + d, `rgba(0,250,0,${a})`]]));      // края щели мягкие, иначе тонкая косая линия рябит

  gap('side', [[0.70, 0.912], [0.732, 0.876], [0.764, 0.838], [0.771, 0.797], [0.781, 0.684], [0.776, 0.434], [0.756, 0.29], [0.735, 0.262, 0], [0.4, 0.262], [0.1, 0.276], [-0.063, 0.29], [-0.206, 0.297], [-0.314, 0.307], [-0.407, 0.329], [-0.472, 0.372], [-0.529, 0.466], [-0.579, 0.61], [-0.597, 0.754], [-0.579, 0.862], [-0.545, 0.974]]);      // дверь
  gap('top', [[-0.02, 2.13], [0.2, 2.124], [0.37, 2.106], [0.53, 2.066], [0.66, 1.995], [0.75, 1.895], [0.805, 1.775], [0.828, 1.62], [0.832, 1.4], [0.824, 1.2], [0.806, 1.05], [0.785, 0.92], [0.763, 0.8], [0.752, 0.74]]);      // капот
  gap('side', [[1.862, 0.652], [1.835, 0.61], [1.8, 0.565], [1.76, 0.546]]);                                       // передний бампер — крыло
  gap('side', [[-2.05, 0.782], [-2.012, 0.752], [-1.965, 0.712], [-1.887, 0.69], [-1.79, 0.677], [-1.72, 0.656], [-1.67, 0.622]]);      // задний бампер — крыло
  gap('rear', [[-0.02, 0.634], [0.2, 0.634], [0.338, 0.636], [0.441, 0.649], [0.51, 0.676], [0.552, 0.737], [0.579, 0.818], [0.6, 0.9], [0.602, 0.955]]); gap('top', [[0.602, -2.27], [0.597, -2.1], [0.582, -1.97], [0.552, -1.89], [0.5, -1.872], [0.3, -1.9], [-0.02, -1.915]]);      // крышка багажника
  const disc = (view, x, y, R) => { const l = trace(view, Array.from({ length: 12 }, (_, i) => [x + R * Math.cos(i / 12 * TAU), y + R * Math.sin(i / 12 * TAU)]), true); stroke(l, true, [h, 3, '#4a4a4a'], [g, 2, 'rgba(5,5,6,.8)'], [m, 2, 'rgb(0,230,0)']); };
  for (const [x, y] of [[0.44, 0.522], [0.765, 0.5]]) disc('front', x, y, 0.0095); for (const [x, y] of [[0.3, 0.565], [0.655, 0.56]]) disc('rear', x, y, 0.0095);      // парктроники

  // пыль: пороги, низ бамперов и веер брызг за колёсами. Краска под ней почти не блестит
  const dirt = (k, p, rad, a) => { const [x, y] = px(k, p); for (const [c, col] of [[g, '70,64,57'], [m, '40,215,10']]) { const q = c.createRadialGradient(x, y, 0, x, y, rad); q.addColorStop(0, `rgba(${col},${a})`); q.addColorStop(1, `rgba(${col},0)`); c.fillStyle = q; c.fillRect(x - rad, y - rad, rad * 2, rad * 2); } };
  for (let i = 0; i < 1100; i++) dirt(0, [0, 0.17 + r() * r() * 0.26, lerp(-2.3, 2.2, r())], 10 + r() * 40, 0.018 + r() * 0.022);
  for (const a of [FRONT, REAR]) for (let i = 0; i < 520; i++) { const t = r(); dirt(0, [0, 0.2 + r() * r() * (0.42 - t * 0.2), a - RA - t * t * 0.5], 3 + r() * r() * 16, 0.035 + r() * 0.07); }
  for (const k of [2, 3]) for (let i = 0; i < 240; i++) dirt(k, [r() * 0.95, 0.16 + r() * r() * 0.3, 0], 8 + r() * 30, 0.02 + r() * 0.025);
  // волосяные царапины и сколы от камней на носу и у арок
  for (let i = 0; i < 40; i++) { const x = r() * 3340, y = r() * H, a = (r() - 0.5) * 0.5, l = 10 + r() * r() * 150; for (const [c, col] of [[g, `rgba(255,255,255,${0.04 + r() * 0.1})`], [m, 'rgba(190,130,90,.3)']]) { c.strokeStyle = col; c.lineWidth = 0.8 + r() * 0.6; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); } }
  for (let i = 0; i < 60; i++) { const q = r() * Math.PI, d = RA + 0.012 + r() * r() * 0.09, a = i & 1 ? FRONT : REAR, [x, y] = i < 30 ? px(0, [0, WY + Math.sin(q) * d, a + Math.cos(q) * d]) : px(2, [r() * 0.9, 0.24 + r() * 0.3, 0]), s = 0.8 + r() * r() * 1.2; g.fillStyle = '#2b2a2a'; m.fillStyle = 'rgb(0,215,0)'; for (const c of [g, m]) { c.beginPath(); c.ellipse(x, y, s, s * (0.5 + r() * 0.5), r() * 3, 0, 7); c.fill(); } }

  const orm = canvasTex(oc), t = { map: canvasTex(cc, true), normalMap: relief(hc, 1.7), roughnessMap: orm, metalnessMap: orm, clearcoatMap: orm }; return t;
}
