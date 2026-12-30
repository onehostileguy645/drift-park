// carbody.js — форма кузовов. Кузов и кабина — «лофт»: цепочка поперечных сечений вдоль машины. Каждое сечение —
// суперэллипс |x/a|^n + |y/b|^n = 1 (n = 2 — овал, n → ∞ — прямоугольник): борта почти плоские, а углы круглые
import * as THREE from 'three';
import { clamp, lerp, sstep, V3 } from './util.js';
import { canvas, canvasTex, relief } from './textures.js';
import { rng } from './util.js';

const PI = Math.PI, bump = (z, c, r) => Math.abs(z - c) < r ? Math.cos((z - c) / r * PI / 2) ** 2 : 0, cap = (u, k) => (1 - clamp(u, 0, 1) ** k) ** (1 / k);

// Форма по размерам. c — параметры, sculpt — выштамповки поверх гладкого сечения
export function makeShape(c) {
  const { ZF, ZR, CF, CR, arches, RA, w, hipF, hipR, hood, belt, deck, tail, sill, CZF, CZR, RF, RR, roof, cabW } = c;
  const body = z => {
    let W = (w + hipF * bump(z, arches[0], 0.8) + hipR * bump(z, arches[1], 0.9)) * (1 - 0.07 * sstep(arches[0] + 0.1, ZF, z) - 0.075 * sstep(arches[1] - 0.15, ZR, z)), yb = sill + 0.03 * sstep(arches[0] + 0.5, ZF, z) + c.diff * sstep(arches[1] - 0.45, ZR, z);
    let yt = z > CZF - 0.1 ? belt - (belt - hood) * ((z - CZF + 0.1) / (ZF - CZF + 0.1)) ** 1.8 : belt + (deck - belt) * sstep(CZR + 0.5, CZR - 0.2, z) + (tail - deck) * sstep(CZR, ZR + 0.1, z);
    for (const a of arches) { const d = Math.abs(z - a); if (d < RA) yb = Math.max(yb, 0.34 + Math.sqrt(RA * RA - d * d)); }       // арка: низ сечения поднимается по окружности
    let ys = Math.max(c.waist, yb + 0.05);
    const uf = (z - (ZF - CF)) / CF, ur = (ZR + CR - z) / CR;
    if (uf > 0 || ur > 0) {                                  // нос и корма: сечение стягивается к точке
      const f = uf > 0, u = f ? uf : ur, yc = f ? c.noseY : c.tailY, gt = cap(u, f ? c.kF : c.kR), gb = cap(u, f ? 3.4 : 2.6);
      W *= cap(u, f ? 3.3 : 3.6); yt = yc + (yt - yc) * gt; yb = yc + (yb - yc) * gb; ys = yc + (ys - yc) * (gt + gb) / 2;
    }
    return { w: Math.max(W, 1e-3), yt, ys, yb, nt: c.nt, nb: 5 };
  };
  const cabin = z => {                                       // лобовое стекло → крыша → заднее стекло
    let f = 1; if (z > RF) f = 1 - (1 - clamp((CZF - z) / (CZF - RF), 0, 1)) ** 1.75; else if (z < RR) f = 1 - (1 - clamp((z - CZR) / (RR - CZR), 0, 1)) ** c.back;
    return { w: cabW - 0.07 * sstep(RR, CZR, z) - 0.05 * sstep(RF, CZF, z), yt: belt - 0.06 + (roof - belt + 0.06) * f, ys: belt - 0.08, yb: belt - 0.13, nt: 4.4, nb: 2 };
  };
  const point = (S, t, p, z, cab) => {                       // точка сечения под полярным углом t: 0 — левый борт, π/2 — верх
    const q = Math.cos(t), s = Math.sin(t), n = s >= 0 ? S.nt : S.nb, r = (Math.abs(q) ** n + Math.abs(s) ** n) ** (-1 / n);
    p.x = S.w * r * q; p.y = s >= 0 ? S.ys + (S.yt - S.ys) * r * s : S.ys + (S.ys - S.yb) * r * s;
    if (cab) p.x *= 1 - c.tumble * clamp((p.y - S.ys) / Math.max(S.yt - S.ys, 0.02), 0, 1) ** 1.3; else if (c.sculpt) c.sculpt(p, z, S);
    return p;
  };
  const tmp = { x: 0, y: 0 }, inS = (S, x, y, z, cab) => {
    const h = y >= S.ys ? S.yt - S.ys : S.ys - S.yb; if (S.w < 0.01 || h < 1e-3) return false; const a = x / S.w, b = (y - S.ys) / h; point(S, Math.atan2(b, a), tmp, z, cab); return Math.hypot(a, b) <= Math.hypot(tmp.x / S.w, (tmp.y - S.ys) / h);
  };
  const inside = (x, y, z) => z < ZF && z > ZR && inS(body(z), x, y, z) || z < CZF && z > CZR && inS(cabin(z), x, y, z, true);
  const hit = (o, d, max = 1.6) => {                         // расстояние от точки до кузова вдоль луча: шаг 1 см, потом бисекция
    const at = t => inside(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t);
    for (let t = 0.01; t <= max; t += 0.01) if (at(t)) { let a = t - 0.01, b = t; for (let k = 0; k < 14; k++) { const m = (a + b) / 2; if (at(m)) b = m; else a = m; } return a; } return -1;
  };
  // место точки борта (z, y) или верха (x, z) на развёртке
  const uv = (z, a, b) => [(z - ZR) / (ZF - ZR), 0.5 + Math.atan2(b, a) / PI];
  const side = (z, y) => { const S = body(z), n = y >= S.ys ? S.nt : S.nb, b = clamp((y - S.ys) / (y >= S.ys ? S.yt - S.ys : S.ys - S.yb), -1, 1); return uv(z, (1 - Math.abs(b) ** n) ** (1 / n), b); };
  const top = (x, z) => { const S = body(z), a = clamp(Math.abs(x) / S.w, 0, 1); return uv(z, a, (1 - a ** S.nt) ** (1 / S.nt)); };
  return { ...c, body, cabin, point, inside, hit, side, top };
}

// Сетка «станция × угол». group раскладывает четырёхугольники по материалам (−1 — вырезать),
// границы материалов идут по линиям сетки, поэтому края стёкол ровные
export function loft(sh, zs, ts, cab, group, count, uvFn) {
  const nz = zs.length, nt = ts.length, p = { x: 0, y: 0 }, pos = [], uv = [], lists = Array.from({ length: count }, () => []);
  for (const z of zs) { const S = (cab ? sh.cabin : sh.body)(z); for (const t of ts) { sh.point(S, t, p, z, cab); pos.push(p.x, p.y, z); uv.push(...uvFn(p.x, p.y, z, t)); } }
  for (let i = 0; i < nz - 1; i++) for (let j = 0; j < nt - 1; j++) { const a = i * nt + j, g = group((zs[i] + zs[i + 1]) / 2, (ts[j] + ts[j + 1]) / 2, (pos[a * 3] + pos[(a + nt + 1) * 3]) / 2); if (g >= 0) lists[g].push(a, a + 1, a + nt, a + 1, a + nt + 1, a + nt); }
  const full = new THREE.BufferGeometry(); full.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); full.setIndex(lists.flat()); full.computeVertexNormals(); const N = full.attributes.normal;
  for (let i = 0; i < N.count; i++) { const j = i % nt; if (j === nt - 1) { const a = i - nt + 1, v = V3(N.getX(a) + N.getX(i), N.getY(a) + N.getY(i), N.getZ(a) + N.getZ(i)).normalize(); N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(i, v.x, v.y, v.z); } }   // сшиваем шов под днищем
  if (!cab) for (let i = 0; i < N.count; i++) { const z = pos[i * 3 + 2]; if (z > sh.ZF - 1e-3) N.setXYZ(i, 0, 0, 1); else if (z < sh.ZR + 1e-3) N.setXYZ(i, 0, 0, -1); }
  return lists.map(l => {                                    // у каждого материала своя геометрия, но нормали общие: на стыке нет излома
    const map = new Map(), P = [], Q = [], U = [], I = l.map(v => { if (!map.has(v)) { map.set(v, map.size); P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); Q.push(N.getX(v), N.getY(v), N.getZ(v)); U.push(uv[v * 2], uv[v * 2 + 1]); } return map.get(v); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Q, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); return g;
  });
}
export function ring(n, marks) {                             // углы сечения с точными отметками на границах материалов
  const ts = Array.from({ length: n + 1 }, (_, j) => -PI / 2 + j / n * PI * 2);
  for (const m of marks) { let k = 1; for (let j = 1; j < n; j++) if (Math.abs(ts[j] - m) < Math.abs(ts[k] - m)) k = j; ts[k] = m; } return ts;
}
export function stations(sh, step, caps) {                   // отметки по длине: гуще у носа, кормы и краёв арок
  const z = []; for (let k = 0; k <= caps; k++) { const s = 1 - Math.cos(k / caps * PI / 2); z.push(sh.ZR + sh.CR * s, sh.ZF - sh.CF * s); }
  for (let v = sh.ZR + sh.CR; v < sh.ZF - sh.CF; v += step) z.push(v); for (const a of sh.arches) z.push(a - sh.RA, a - sh.RA + 0.012, a + sh.RA - 0.012, a + sh.RA);
  return [...new Set(z.map(v => Math.round(v * 4000) / 4000))].sort((a, b) => a - b);
}
// Наклейка: сетка точек летит по лучам до кузова и ложится точно по его изгибу
export function decalGeometry(sh, c, d, w, h, flip = false, nx = 28, ny = 10, lift = 0.004) {
  const right = V3().crossVectors(V3(0, 1, 0), d.clone().negate()).normalize(), up = V3().crossVectors(d.clone().negate(), right), o = V3(), pos = [], uv = [], ok = [], I = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { o.copy(c).addScaledVector(right, (i / nx - 0.5) * w).addScaledVector(up, (j / ny - 0.5) * h).addScaledVector(d, -0.7); const t = sh.hit(o, d); ok.push(t >= 0); o.addScaledVector(d, Math.max(t, 0) - lift); pos.push(o.x, o.y, o.z); uv.push(flip ? 1 - i / nx : i / nx, j / ny); }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, e = a + nx + 1, f = e + 1; if (ok[a] && ok[b] && ok[e] && ok[f]) I.push(a, b, e, b, f, e); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}

// Карты кузова в развёртке «вдоль машины × вокруг сечения»: зазоры панелей, рёбра, грязь у порогов, царапины, сколы до ржавчины
export function bodyMaps(sh) {
  const W = 4096, H = 1024, hc = canvas(W, H), h = hc.getContext('2d', { willReadFrequently: true }), cc = canvas(W / 2, H / 2), g = cc.getContext('2d'), oc = canvas(W / 2, H / 2), m = oc.getContext('2d'), r = rng(5150);
  g.scale(0.5, 0.5); m.scale(0.5, 0.5); h.fillStyle = '#808080'; h.fillRect(0, 0, W, H); g.fillStyle = '#000'; g.fillRect(0, 0, W, H); m.fillStyle = 'rgb(255,88,96)'; m.fillRect(0, 0, W, H);
  const S = (z, y) => sh.side(z, y), T = (x, z) => sh.top(x, z), px = ([u, v]) => [u * W, (1 - v) * H];
  const path = (c, f, pts, close) => { c.beginPath(); pts.forEach((p, i) => { if (!i) return c.moveTo(...px(f(...p))); const q = pts[i - 1]; for (let k = 1; k <= 14; k++) c.lineTo(...px(f(lerp(q[0], p[0], k / 14), lerp(q[1], p[1], k / 14)))); }); if (close) c.closePath(); };
  const all = fn => [h, g, m].forEach(fn); all(c => { c.lineCap = c.lineJoin = 'round'; });
  const gap = (f, pts, close, w = 5) => { path(h, f, pts, close); h.lineWidth = w; h.strokeStyle = '#303030'; h.stroke(); path(g, f, pts, close); g.lineWidth = w; g.strokeStyle = 'rgba(6,6,7,.95)'; g.stroke(); path(m, f, pts, close); m.lineWidth = w; m.strokeStyle = 'rgb(0,250,0)'; m.stroke(); };
  const ridge = (f, pts, w, a) => { for (let k = 0; k < 14; k++) { path(h, f, pts); h.lineWidth = w * (1 - k / 14) + 1; h.strokeStyle = a > 0 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${-a})`; h.stroke(); } };
  const { ZF, ZR, CZF, CZR, belt, arches: [af, ar], RA } = sh;

  ridge(S, [[af + 0.1, belt - 0.12], [0.6, belt - 0.13], [-0.8, belt - 0.115], [ar - 0.35, belt - 0.07], [ZR + 0.3, belt - 0.06]], 90, 0.05); ridge(S, [[af - 0.5, 0.36], [0, 0.4], [ar + 0.52, 0.52]], 70, 0.045); ridge(S, [[af - 0.5, 0.52], [ar + 0.6, 0.6]], 150, -0.02);
  ridge(T, [[0.4, CZF + 0.12], [0.36, 1.5], [0.27, ZF - 0.35]], 46, 0.045);
  gap(T, [[0.72, CZF - 0.02], [0.72, CZF + 0.3], [0.68, 1.6], [0.6, ZF - 0.36], [0.4, ZF - 0.25], [0, ZF - 0.22]]);                             // капот
  gap(S, [[CZF - 0.2, belt - 0.02], [CZF - 0.25, 0.6], [CZF - 0.32, 0.27], [ar + 0.88, 0.27], [ar + 0.7, 0.52], [ar + 0.64, 0.78], [ar + 0.68, belt - 0.02]]);   // дверь
  gap(S, [[af + RA + 0.02, 0.56], [af + RA + 0.06, 0.7]]); gap(S, [[ar - RA - 0.01, 0.56], [ar - RA - 0.1, 0.66], [ZR + 0.3, 0.68]]); gap(T, [[0.66, CZR - 0.02], [0.68, ZR + 0.3]]); gap(S, [[ar + 0.1, belt - 0.05], [ar - 0.07, belt - 0.05], [ar - 0.07, belt - 0.19], [ar + 0.1, belt - 0.19]], true, 4);   // бамперы, багажник, лючок бензобака
  for (const s of [0]) { path(h, S, [[-0.42, 0.79], [-0.2, 0.79]]); h.lineWidth = 26; h.strokeStyle = 'rgba(0,0,0,.5)'; h.stroke(); }                                          // ниша дверной ручки
  for (let k = 0; k < 5; k++) { const z = 1.16 + k * 0.055; gap(T, [[0.45 - k * 0.012, z], [0.56 - k * 0.012, z + 0.02]], false, 11); }                      // жабры на капоте

  // грязь: пороги, низ дверей и веер брызг за колёсами
  const dirt = (x, y, rad, a) => { for (const [c, col] of [[g, '74,66,58'], [m, '0,235,0']]) { const q = c.createRadialGradient(x, y, 0, x, y, rad); q.addColorStop(0, `rgba(${col},${a})`); q.addColorStop(1, `rgba(${col},0)`); c.fillStyle = q; c.fillRect(x - rad, y - rad, rad * 2, rad * 2); } };
  for (let i = 0; i < 1500; i++) { const z = lerp(ZR, ZF, r()), y = 0.2 + r() * r() * 0.42, [x, v] = px(S(z, y)); dirt(x, v, 10 + r() * 46, 0.03 + r() * 0.035); }
  for (const a of [af, ar]) for (let i = 0; i < 900; i++) { const t = r(), z = a - RA - t * t * 0.55, y = 0.24 + r() * r() * (0.5 - t * 0.2), [x, v] = px(S(z, y)); dirt(x, v, 3 + r() * r() * 20, 0.06 + r() * 0.13); }
  // царапины и сколы: у колёс краска отбита до металла и ржавчины
  for (let i = 0; i < 260; i++) { const x = r() * W, y = r() * H, a = (r() - 0.5) * 0.5, l = 10 + r() * r() * 190; for (const [c, col] of [[g, `rgba(255,255,255,${0.1 + r() * 0.25})`], [m, 'rgba(120,170,90,.5)']]) { c.strokeStyle = col; c.lineWidth = 0.8 + r(); c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); } }
  for (let i = 0; i < 230; i++) { const a = r() < 0.5 ? af : ar, q = r() * PI, d = RA + 0.012 + r() * r() * 0.12, z = i < 150 ? a + Math.cos(q) * d : ZF - 0.12 - r() * 0.5, [x, y] = i < 150 ? px(S(z, 0.34 + Math.sin(q) * d)) : px(T(r() * 0.6, z)), s = 1 + r() * r() * (i < 150 ? 9 : 3); g.fillStyle = s > 4 ? '#5a3a26' : '#7c6f66'; m.fillStyle = 'rgb(0,215,0)'; for (const c of [g, m]) { c.beginPath(); c.ellipse(x, y, s, s * (0.5 + r() * 0.5), r() * 3, 0, 7); c.fill(); } if (s > 4) { g.fillStyle = 'rgba(120,66,34,.35)'; g.beginPath(); g.ellipse(x, y + s, s * 1.7, s * 2.2, 0, 0, 7); g.fill(); } h.fillStyle = 'rgba(70,70,70,.8)'; h.beginPath(); h.arc(x, y, s, 0, 7); h.fill(); }
  const orm = canvasTex(oc), col = canvasTex(cc, true), nrm = relief(hc, 1.7); for (const t of [orm, col, nrm]) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return { map: col, normalMap: nrm, roughnessMap: orm, metalnessMap: orm, clearcoatMap: orm };
}

// Машины у обочины: те же сечения, другие пропорции
const K = o => makeShape({ CF: 0.42, CR: 0.34, RA: 0.38, hipF: 0.03, hipR: 0.03, waist: 0.68, sill: 0.2, diff: 0.06, noseY: 0.48, tailY: 0.62, kF: 3.2, kR: 5, nt: 4.4, back: 2.2, tumble: 0.17, ...o });
export const PARKED_SHAPES = [
  K({ ZF: 2.28, ZR: -2.32, arches: [1.4, -1.34], w: 0.87, hood: 0.72, belt: 0.94, deck: 1.0, tail: 1.01, CZF: 0.98, CZR: -1.8, RF: 0.0, RR: -0.85, roof: 1.44, cabW: 0.78 }),     // седан
  K({ ZF: 2.02, ZR: -2.02, arches: [1.24, -1.24], w: 0.85, hood: 0.78, belt: 0.98, deck: 1.02, tail: 1.02, CZF: 0.98, CZR: -1.94, RF: 0.05, RR: -1.35, roof: 1.5, cabW: 0.78, back: 3 }),   // хэтчбек
  K({ ZF: 2.24, ZR: -2.26, arches: [1.36, -1.34], RA: 0.41, w: 0.91, hood: 0.92, belt: 1.12, deck: 1.16, tail: 1.16, waist: 0.8, sill: 0.27, noseY: 0.58, tailY: 0.75, CZF: 1.0, CZR: -2.16, RF: 0.1, RR: -1.7, roof: 1.7, cabW: 0.83, back: 3.4 }),   // кроссовер
];
